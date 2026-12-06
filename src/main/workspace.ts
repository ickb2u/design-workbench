import { createHash, randomUUID } from 'node:crypto'
import { constants, createReadStream } from 'node:fs'
import { copyFile, lstat, mkdir, open, readFile, realpath, rename, rm, stat } from 'node:fs/promises'
import { basename, extname, join, resolve } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import {
  ASSET_CATEGORIES, type AssetCategory, type AssetPreview, type BlenderExportResult, type ImportedDxf,
  type LocalAsset, type ProjectInfo, type ProjectSession, type ProjectSnapshot, type RenderChannelPayload, type RenderChannelType
} from '../shared/bridgeApi'
import {
  DXF_MM_PER_UNIT, applyScenePatch, validateFloorplanSceneIR, validatePlanAsset, validatePlanAssetRef,
  validateRenderBundle, validateRenderBundleRef, validateSceneRef,
  type ExportJob, type FloorplanSceneIR, type PlanAsset, type PlanAssetRef, type RenderBundle,
  type RenderBundleRef, type ScenePatch, type SceneRef
} from '../shared/sceneContract'
import { parseDxfModelSpace, type DxfParseResult } from '../shared/geometry/dxfParser'
import { readBitmapSource, readDxfSource, validateRenderChannelBytes } from './assetFiles'
import { exportBlender, type BlenderExportOptions } from './blender/headlessRunner'

export const ASSET_PREVIEW_SCHEME = 'workbench-asset'
export const NL_PARAMETRIC_ASSET_ID = 'nl_parametric_prompt'

const INDEX_FILE = 'project.index.json'
const CANVAS_FILE = 'canvas.workbench.json'
const STORAGE_ID = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/
const FORMATS: Readonly<Record<string, PlanAsset['format']>> = { '.png': 'png', '.jpg': 'jpeg', '.jpeg': 'jpeg', '.webp': 'webp', '.dxf': 'dxf' }
const BITMAP_MIME = { png: 'image/png', jpeg: 'image/jpeg', webp: 'image/webp' } as const
const MAX_DXF_BYTES = 16 * 1024 * 1024

interface IndexedAsset { id: string; name: string; category: AssetCategory; extension: string; createdAt: string }
interface IndexedScene { sceneId: string; revision: number; storageId: string }
interface IndexedBundle { ref: RenderBundleRef; storageId: string; channelAssetIds: string[] }
interface ProjectIndex { schemaVersion: 1; projectId: string; assets: IndexedAsset[]; plans: PlanAsset[]; scenes: IndexedScene[]; bundles: IndexedBundle[] }
interface ActiveProject {
  project: ProjectInfo; index: ProjectIndex
  blenderJobs: Map<string, { job: ExportJob; controller: AbortController }>
  blenderControllers: Set<AbortController>
}
type WorkspaceBlenderOptions = Pick<BlenderExportOptions, 'scriptPath' | 'executableCandidates' | 'timeoutMs' | 'probeTimeoutMs'>

async function readJson(path: string): Promise<unknown> {
  try {
    if (!(await lstat(path)).isFile()) throw new Error(`Expected a regular file: ${basename(path)}`)
    return JSON.parse(await readFile(path, 'utf8'))
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return undefined
    throw err
  }
}

async function publishFile<T>(path: string, stage: (tmp: string) => Promise<T>): Promise<T> {
  const tmp = `${path}.${randomUUID()}.tmp`
  try {
    const res = await stage(tmp)
    const h = await open(tmp, 'r+')
    try { await h.sync() } finally { await h.close() }
    await rename(tmp, path)
    return res
  } catch (err) {
    await rm(tmp, { force: true })
    throw err
  }
}

async function writeExclusive(path: string, content: string | Uint8Array): Promise<void> {
  await publishFile(path, async (tmp) => {
    const h = await open(tmp, 'wx')
    try { await h.writeFile(content) } finally { await h.close() }
  })
}

async function writeJson(path: string, data: unknown): Promise<void> {
  const json = JSON.stringify(data, null, 2)
  if (json === undefined) throw new Error('Expected a JSON payload')
  await writeExclusive(path, json)
}

async function digestFile(path: string): Promise<string> {
  const hash = createHash('sha256')
  for await (const chunk of createReadStream(path)) hash.update(chunk)
  return hash.digest('hex')
}

async function projectFolder(directory: string, category: AssetCategory | 'scenes'): Promise<string> {
  if (category !== 'scenes' && !ASSET_CATEGORIES.includes(category)) throw new Error('Unknown asset category')
  const path = join(directory, category)
  await mkdir(path, { recursive: true })
  if (!(await lstat(path)).isDirectory()) throw new Error(`Expected a project directory: ${category}`)
  return path
}

const storageId = (id: string): string => { if (!STORAGE_ID.test(id)) throw new Error('Invalid project storage ID'); return id }
const channelFilename = (type: RenderChannelType): string => (type === 'annotations' ? 'annotations.json' : `${type}.png`)
const bundleRef = ({ projectId, bundleId, sceneId, sceneRevision, cameraId, cameraRevision }: RenderBundleRef): RenderBundleRef =>
  ({ projectId, bundleId, sceneId, sceneRevision, cameraId, cameraRevision })

function decodeDxf(bytes: Buffer): string {
  try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes) } catch {
    const code = /^[\t ]*9[\t ]*\r?\n[\t ]*\$DWGCODEPAGE[\t ]*\r?\n[\t ]*3[\t ]*\r?\n[\t ]*ANSI_(\d+)[\t ]*\r?$/m.exec(bytes.subarray(0, 65536).toString('latin1'))?.[1]
    const encMap: Record<string, string> = { '932': 'shift_jis', '936': 'gbk', '949': 'euc-kr', '950': 'big5' }
    const enc = code && (encMap[code] ?? `windows-${code}`)
    if (!enc) throw new Error('DXF uses an unknown text encoding. Save it as a UTF-8 text DXF.')
    try { return new TextDecoder(enc, { fatal: true }).decode(bytes) } catch { throw new Error(`Cannot decode the declared DXF text encoding: ${enc}`) }
  }
}

function referenceCanvasAssets(payload: unknown, assets: IndexedAsset[]): unknown {
  if (!payload || typeof payload !== 'object' || !('nodes' in payload) || !Array.isArray(payload.nodes)) return payload
  const ids = new Set(assets.map(({ id }) => id))
  const nodes = (payload.nodes as unknown[]).map((n) => {
    if (!n || typeof n !== 'object' || !('data' in n) || !n.data || typeof n.data !== 'object' ||
        !('assetId' in n.data) || typeof n.data.assetId !== 'string' || !ids.has(n.data.assetId)) return n
    const { previewUrl, filePath, ...data } = n.data as Record<string, unknown>
    return { ...n, data }
  })
  return { ...payload, nodes }
}

export class WorkspaceManager {
  private active?: ActiveProject
  private queue: Promise<unknown> = Promise.resolve()

  constructor(private readonly initialDir: string, private readonly blender?: WorkspaceBlenderOptions) {}

  private enqueue<T>(op: () => Promise<T>): Promise<T> {
    const next = this.queue.then(op)
    this.queue = next.catch(() => {})
    return next
  }

  private async openProject(dir: string, sessionId: number): Promise<ActiveProject> {
    await mkdir(dir, { recursive: true })
    const projectDir = await realpath(resolve(dir)), path = join(projectDir, INDEX_FILE)
    const existing = (await readJson(path)) as ProjectIndex | null | undefined
    let index: ProjectIndex
    if (existing !== undefined) {
      if (!existing || existing.schemaVersion !== 1 || !STORAGE_ID.test(existing.projectId) ||
          ![existing.assets, existing.plans, existing.scenes, existing.bundles].every(Array.isArray)) {
        throw new Error('Unsupported or invalid project.index.json')
      }
      index = existing
    } else {
      index = { schemaVersion: 1, projectId: randomUUID(), assets: [], plans: [], scenes: [], bundles: [] }
      await writeJson(path, index)
    }
    return { project: { projectDir, projectName: basename(projectDir), projectId: index.projectId, sessionId }, index, blenderJobs: new Map(), blenderControllers: new Set() }
  }

  private checkSession(active: ActiveProject, s: ProjectSession): void {
    if (!s || s.projectId !== active.project.projectId || s.sessionId !== active.project.sessionId) throw new Error('Stale project session')
  }

  private async context(s?: ProjectSession): Promise<ActiveProject> {
    this.active ??= await this.openProject(this.initialDir, 1)
    if (s !== undefined) this.checkSession(this.active, s)
    return this.active
  }

  private withSession<T>(s: ProjectSession, op: (a: ActiveProject) => Promise<T>): Promise<T> {
    return this.enqueue(async () => { const a = await this.context(); this.checkSession(a, s); return op(a) })
  }

  private checkProject(a: ActiveProject, pid: string): void {
    if (pid !== a.project.projectId) throw new Error('Reference belongs to a different project')
  }

  private async writeIndex(a: ActiveProject, index: ProjectIndex, rollbackPath?: string, recursive = false): Promise<void> {
    try { await writeJson(join(a.project.projectDir, INDEX_FILE), index); a.index = index }
    catch (err) { if (rollbackPath) await rm(rollbackPath, { recursive, force: true }); throw err }
  }

  private async loadCanvas(a: ActiveProject): Promise<unknown | null> {
    try { return (await readJson(join(a.project.projectDir, CANVAS_FILE))) ?? null }
    catch (err) { if (err instanceof SyntaxError) return null; throw err }
  }

  private localAsset(a: ActiveProject, { id, name, category, createdAt, extension }: IndexedAsset): LocalAsset {
    const { projectId, sessionId } = a.project, format = FORMATS[extension]
    return {
      id, name, category, createdAt,
      ...(format ? { planAssetRef: { projectId, assetId: id } } : {}),
      ...(format && format !== 'dxf' ? { previewUrl: `${ASSET_PREVIEW_SCHEME}://${projectId}/${sessionId}/${id}/thumbnail` } : {})
    }
  }

  private latestScene(a: ActiveProject, sceneId: string): IndexedScene | undefined {
    for (let i = a.index.scenes.length - 1; i >= 0; i--) if (a.index.scenes[i].sceneId === sceneId) return a.index.scenes[i]
  }

  private findPlan(a: ActiveProject, assetId: string, rev?: number): PlanAsset | undefined {
    for (let i = a.index.plans.length - 1; i >= 0; i--) {
      const p = a.index.plans[i]
      if (p.assetId === assetId && (rev === undefined || p.calibration.revision === rev)) return p
    }
  }

  private async snapshot(a: ActiveProject): Promise<ProjectSnapshot> {
    const revs = new Map(a.index.scenes.map(({ sceneId, revision }) => [sceneId, revision])), { projectId } = a.project
    return {
      project: { ...a.project }, canvas: await this.loadCanvas(a),
      assets: a.index.assets.map((x) => this.localAsset(a, x)),
      scenes: Array.from(revs, ([sceneId, sceneRevision]) => ({ projectId, sceneId, sceneRevision })),
      renderBundles: a.index.bundles.map(({ ref }) => ({ ref: bundleRef(ref), status: revs.get(ref.sceneId) === ref.sceneRevision ? 'current' : 'stale' }))
    }
  }

  getInfo(): Promise<ProjectInfo> { return this.enqueue(async () => ({ ...(await this.context()).project })) }
  assertSession(s: ProjectSession): Promise<void> { return this.withSession(s, async () => {}) }
  getSnapshot(s?: ProjectSession): Promise<ProjectSnapshot> { return this.enqueue(async () => this.snapshot(await this.context(s))) }
  loadCanvasState(s: ProjectSession): Promise<unknown | null> { return this.withSession(s, (a) => this.loadCanvas(a)) }
  getBitmapPath(ref: PlanAssetRef, s: ProjectSession) { return this.withSession(s, (a) => this.bitmapPath(a, ref)) }
  importFiles(filePaths: string[], cat: AssetCategory, s: ProjectSession): Promise<LocalAsset[]> { return this.withSession(s, (a) => this.importFilesActive(a, filePaths, cat)) }
  listBlenderJobs(s: ProjectSession): Promise<ExportJob[]> { return this.withSession(s, async (a) => Array.from(a.blenderJobs.values(), ({ job }) => structuredClone(job))) }

  selectProjectDir(dir: string, s: ProjectSession): Promise<ProjectSnapshot> {
    return this.withSession(s, async (prev) => {
      const next = await this.openProject(dir, prev.project.sessionId + 1), snap = await this.snapshot(next)
      this.active = next
      for (const c of prev.blenderControllers) c.abort('Project session changed')
      return snap
    })
  }

  private async importFilesActive(a: ActiveProject, filePaths: string[], cat: AssetCategory): Promise<LocalAsset[]> {
    const folder = await projectFolder(a.project.projectDir, cat)
    const index: ProjectIndex = { ...a.index, assets: [...a.index.assets], plans: [...a.index.plans] }
    const imported: LocalAsset[] = [], published: string[] = []
    try {
      for (const src of filePaths) {
        const ext = extname(src).toLowerCase(), format = FORMATS[ext]
        if (!format && ext !== '.dwg') throw new Error('Unsupported import format')
        const id = randomUUID(), path = join(folder, id + ext)
        let plan: PlanAsset | undefined
        await publishFile(path, async (tmp) => {
          await copyFile(src, tmp, constants.COPYFILE_EXCL)
          if (!format) return
          const [source, sourceSha256] = await Promise.all([format === 'dxf' ? readDxfSource(tmp) : readBitmapSource(tmp, format), digestFile(tmp)])
          plan = validatePlanAsset({ schemaVersion: 1, assetId: id, format, source, sourceSha256, calibration: { revision: 0, status: 'uncalibrated' } })
        })
        published.push(path)
        const asset = { id, name: basename(src), category: cat, extension: ext, createdAt: new Date().toISOString() }
        index.assets.push(asset)
        if (plan) index.plans.push(plan)
        imported.push(this.localAsset(a, asset))
      }
      await this.writeIndex(a, index)
    } catch (err) {
      await Promise.all(published.map((p) => rm(p, { force: true })))
      throw err
    }
    return imported
  }

  /** Atomic deduplicated import inside a single withSession critical section (TLA-02). */
  importFilesIfMissingByName(filePaths: string[], cat: AssetCategory, s: ProjectSession): Promise<{ imported: LocalAsset[]; skippedCount: number; totalAssets: number }> {
    return this.withSession(s, async (a) => {
      const existing = new Set(a.index.assets.map((x) => x.name)), missing: string[] = []
      let skippedCount = 0
      for (const p of filePaths) {
        const name = basename(p)
        if (existing.has(name)) { skippedCount++; continue }
        existing.add(name); missing.push(p)
      }
      const imported = missing.length > 0 ? await this.importFilesActive(a, missing, cat) : []
      return { imported, skippedCount, totalAssets: a.index.assets.length }
    })
  }

  importDxf(filePath: string, s: ProjectSession): Promise<ImportedDxf> {
    return this.withSession(s, async (a) => {
      if (extname(filePath).toLowerCase() !== '.dxf') throw new Error('Expected a DXF file')
      const st = await stat(filePath)
      if (!st.isFile() || st.size > MAX_DXF_BYTES) throw new Error('Expected a DXF file of at most 16 MiB')
      const id = randomUUID(), path = join(await projectFolder(a.project.projectDir, 'floorplans'), id + '.dxf')
      const imported = await publishFile(path, async (tmp): Promise<{ plan: PlanAsset; parsed: DxfParseResult }> => {
        await copyFile(filePath, tmp, constants.COPYFILE_EXCL)
        if ((await stat(tmp)).size > MAX_DXF_BYTES) throw new Error('DXF file exceeds 16 MiB')
        const bytes = await readFile(tmp), parsed = parseDxfModelSpace(decodeDxf(bytes), id)
        const scale = parsed.units === 'unitless' ? undefined : DXF_MM_PER_UNIT[parsed.units]
        const plan = validatePlanAsset({
          schemaVersion: 1, assetId: id, format: 'dxf', sourceSha256: createHash('sha256').update(bytes).digest('hex'),
          source: { kind: 'dxf', space: 'model', units: parsed.units },
          calibration: scale === undefined
            ? { status: 'uncalibrated', revision: 0, reason: 'DXF units are missing or unsupported. Calibrate using two points.' }
            : { status: 'confirmed', revision: 0, sourceToWorld: [scale, 0, 0, scale, 0, 0], basis: { type: 'dxf-units', units: parsed.units } }
        })
        return { plan, parsed }
      })
      const asset: IndexedAsset = { id, name: basename(filePath), category: 'floorplans', extension: '.dxf', createdAt: new Date().toISOString() }
      await this.writeIndex(a, { ...a.index, assets: [...a.index.assets, asset], plans: [...a.index.plans, structuredClone(imported.plan)] }, path)
      return { asset: this.localAsset(a, asset), ...imported }
    })
  }

  saveCanvasState(payload: unknown, s: ProjectSession): Promise<boolean> {
    return this.withSession(s, async ({ project, index }) => { await writeJson(join(project.projectDir, CANVAS_FILE), referenceCanvasAssets(payload, index.assets)); return true })
  }

  readPlanAsset(ref: PlanAssetRef, s: ProjectSession): Promise<PlanAsset | null> {
    return this.withSession(s, async (a) => {
      validatePlanAssetRef(ref); this.checkProject(a, ref.projectId)
      const plan = this.findPlan(a, ref.assetId, ref.calibrationRevision)
      return plan ? structuredClone(validatePlanAsset(plan)) : null
    })
  }

  savePlanAsset(asset: PlanAsset, s: ProjectSession): Promise<PlanAssetRef> {
    return this.withSession(s, async (a) => {
      validatePlanAsset(asset)
      const latest = this.findPlan(a, asset.assetId)
      if (!latest) throw new Error('Import the plan source before saving calibration')
      if (asset.format !== latest.format || asset.sourceSha256 !== latest.sourceSha256 || !isDeepStrictEqual(asset.source, latest.source)) throw new Error('Plan source metadata is immutable')
      if (asset.calibration.revision !== latest.calibration.revision + 1) throw new Error('Calibration revision must follow the current revision')
      await this.writeIndex(a, { ...a.index, plans: [...a.index.plans, structuredClone(asset)] })
      return { projectId: a.project.projectId, assetId: asset.assetId, calibrationRevision: asset.calibration.revision }
    })
  }

  private async bitmapPath(a: ActiveProject, ref: PlanAssetRef) {
    validatePlanAssetRef(ref); this.checkProject(a, ref.projectId)
    const asset = a.index.assets.find(({ id }) => id === ref.assetId), plan = this.findPlan(a, ref.assetId, ref.calibrationRevision)
    if (!asset || !plan || plan.source.kind !== 'bitmap' || plan.format === 'dxf') return null
    if (FORMATS[asset.extension] !== plan.format) throw new Error('Indexed plan format mismatch')
    const path = join(await projectFolder(a.project.projectDir, asset.category), storageId(asset.id) + asset.extension)
    if (!(await lstat(path)).isFile()) throw new Error('Expected a regular plan source file')
    return { path, mimeType: BITMAP_MIME[plan.format], width: plan.source.width, height: plan.source.height }
  }

  readAssetPreview(ref: PlanAssetRef, s: ProjectSession): Promise<AssetPreview | null> {
    return this.withSession(s, async (a) => {
      const bm = await this.bitmapPath(a, ref)
      return bm ? { bytes: new Uint8Array(await readFile(bm.path)), mimeType: bm.mimeType } : null
    })
  }

  private async readIndexedScene(a: ActiveProject, rec: IndexedScene): Promise<FloorplanSceneIR> {
    const sc = validateFloorplanSceneIR(await readJson(join(await projectFolder(a.project.projectDir, 'scenes'), storageId(rec.storageId) + '.json')))
    if (sc.sceneId !== rec.sceneId || sc.revision !== rec.revision) throw new Error('Indexed scene identity mismatch')
    return sc
  }

  private async writeScene(a: ActiveProject, scene: FloorplanSceneIR): Promise<SceneRef> {
    let plans = a.index.plans
    if (!this.findPlan(a, scene.source.assetId, scene.source.calibrationRevision)) {
      if (scene.source.assetId === NL_PARAMETRIC_ASSET_ID && !a.index.assets.some((x) => x.id === scene.source.assetId)) {
        plans = [...plans, validatePlanAsset({
          schemaVersion: 1, assetId: scene.source.assetId, format: 'dxf',
          sourceSha256: createHash('sha256').update(`design-workbench:${scene.source.assetId}:v1`).digest('hex'),
          source: { kind: 'dxf', space: 'model', units: 'mm' },
          calibration: { revision: scene.source.calibrationRevision, status: 'confirmed', sourceToWorld: [1, 0, 0, 1, 0, 0], basis: { type: 'dxf-units', units: 'mm' } }
        })]
      } else throw new Error('Scene source or calibration revision is missing')
    }
    const sid = randomUUID(), path = join(await projectFolder(a.project.projectDir, 'scenes'), sid + '.json')
    await writeJson(path, scene)
    await this.writeIndex(a, { ...a.index, plans, scenes: [...a.index.scenes, { sceneId: scene.sceneId, revision: scene.revision, storageId: sid }] }, path)
    return { projectId: a.project.projectId, sceneId: scene.sceneId, sceneRevision: scene.revision }
  }

  /** Linearizable scene persistence (TLA-01). */
  saveScene(scene: FloorplanSceneIR, s: ProjectSession): Promise<SceneRef> {
    return this.withSession(s, async (a) => {
      validateFloorplanSceneIR(scene)
      const latest = this.latestScene(a, scene.sceneId)
      if (!latest) return this.writeScene(a, scene)
      if (scene.revision < latest.revision) throw new Error('Stale scene revision: reload latest scene revision before saving')
      if (scene.revision === latest.revision) {
        if (isDeepStrictEqual(JSON.parse(JSON.stringify(scene)), await this.readIndexedScene(a, latest))) {
          return { projectId: a.project.projectId, sceneId: latest.sceneId, sceneRevision: latest.revision }
        }
        return this.writeScene(a, { ...scene, revision: latest.revision + 1 })
      }
      return this.writeScene(a, scene)
    })
  }

  saveParametricScene(scene: FloorplanSceneIR, s: ProjectSession): Promise<SceneRef> {
    return this.withSession(s, async (a) => {
      validateFloorplanSceneIR(scene)
      if (scene.source.assetId !== NL_PARAMETRIC_ASSET_ID) throw new Error(`Parametric scene must use reserved assetId "${NL_PARAMETRIC_ASSET_ID}"`)
      if (a.index.assets.some((x) => x.id === scene.source.assetId)) throw new Error('Parametric scene assetId collides with an existing project asset')
      if (this.latestScene(a, scene.sceneId)) throw new Error('Existing scenes must be edited with a ScenePatch')
      return this.writeScene(a, scene)
    })
  }

  readScene(ref: SceneRef, s: ProjectSession): Promise<FloorplanSceneIR | null> {
    return this.withSession(s, async (a) => {
      validateSceneRef(ref); this.checkProject(a, ref.projectId)
      const rec = a.index.scenes.find(({ sceneId, revision }) => sceneId === ref.sceneId && revision === ref.sceneRevision)
      return rec ? this.readIndexedScene(a, rec) : null
    })
  }

  commitScenePatch(sceneId: string, patch: ScenePatch, s: ProjectSession): Promise<SceneRef> {
    return this.withSession(s, async (a) => {
      const rec = this.latestScene(a, sceneId)
      if (!rec) throw new Error('Scene does not exist')
      return this.writeScene(a, applyScenePatch(await this.readIndexedScene(a, rec), patch))
    })
  }

  async exportBlender(scene: FloorplanSceneIR, s: ProjectSession): Promise<BlenderExportResult> {
    if (!this.blender) throw new Error('Blender export script is unavailable')
    const { active, lockedScene, outputDir, controller } = await this.withSession(s, async (a) => {
      validateFloorplanSceneIR(scene)
      const rec = a.index.scenes.find(({ sceneId, revision }) => sceneId === scene.sceneId && revision === scene.revision)
      if (!rec) throw new Error('Save this scene revision before exporting to Blender')
      const lockedScene = await this.readIndexedScene(a, rec)
      if (!isDeepStrictEqual(JSON.parse(JSON.stringify(scene)), lockedScene)) throw new Error('Scene does not match its saved revision')
      if (this.findPlan(a, lockedScene.source.assetId, lockedScene.source.calibrationRevision)?.calibration.status !== 'confirmed') {
        throw new Error('Confirm plan calibration before exporting to Blender')
      }
      const outputDir = join(await projectFolder(a.project.projectDir, 'models3d'), 'blender'), controller = new AbortController()
      a.blenderControllers.add(controller)
      return { active: a, lockedScene, outputDir, controller }
    })
    try {
      const res = await exportBlender(lockedScene, {
        ...this.blender, outputDir, signal: controller.signal, projectId: active.project.projectId, sessionId: active.project.sessionId,
        onJobStatus: (job) => active.blenderJobs.set(job.jobId, { job, controller }),
        beforePublish: (commit) => this.withSession(s, async () => { controller.signal.throwIfAborted(); await commit(); active.blenderControllers.delete(controller) })
      })
      if (!('manifest' in res)) return res
      return this.enqueue(async () => ({ ...res, disposition: active === this.active && this.latestScene(active, scene.sceneId)?.revision === scene.revision ? 'current' : 'historical' }))
    } finally { active.blenderControllers.delete(controller) }
  }

  cancelBlenderExport(jobId: string, s: ProjectSession): Promise<boolean> {
    return this.withSession(s, async (a) => {
      const rec = a.blenderJobs.get(jobId)
      if (!rec || !a.blenderControllers.has(rec.controller) || rec.controller.signal.aborted || (rec.job.status !== 'queued' && rec.job.status !== 'running')) return false
      rec.controller.abort('Cancelled by user'); return true
    })
  }

  private async readBundleRecord(a: ActiveProject, ref: RenderBundleRef) {
    validateRenderBundleRef(ref); this.checkProject(a, ref.projectId)
    const rec = a.index.bundles.find((r) => r.ref.bundleId === ref.bundleId)
    if (!rec) return null
    const directory = join(await projectFolder(a.project.projectDir, 'renders'), storageId(rec.storageId))
    if (!(await lstat(directory)).isDirectory()) throw new Error('Expected a regular render bundle directory')
    const bundle = validateRenderBundle(await readJson(join(directory, 'bundle.json')))
    if (!isDeepStrictEqual(bundleRef(bundle), bundleRef(ref))) throw new Error('Render bundle ID, revision or camera does not match the reference')
    if (!ref.allowHistorical && this.latestScene(a, bundle.sceneId)?.revision !== bundle.sceneRevision) {
      throw new Error('Scene has been updated; use a current bundle or explicitly select the historical bundle')
    }
    return { bundle, directory }
  }

  private async readChannel(dir: string, bundle: RenderBundle, ch: RenderBundle['channels'][number]) {
    const path = join(dir, channelFilename(ch.type))
    if (!(await lstat(path)).isFile()) throw new Error(`Render channel ${ch.type} is not a regular file`)
    const bytes = new Uint8Array(await readFile(path))
    validateRenderChannelBytes(ch, bytes, bundle)
    return { bytes, mimeType: ch.type === 'annotations' ? 'application/json' : 'image/png' }
  }

  saveRenderBundle(bundle: RenderBundle, payloads: RenderChannelPayload[], s: ProjectSession): Promise<RenderBundleRef> {
    return this.withSession(s, async (a) => {
      validateRenderBundle(bundle); this.checkProject(a, bundle.projectId)
      for (const type of ['rgb', 'depth'] as const) if (!bundle.channels.some((c) => c.type === type)) throw new Error(`Missing required render channel: ${type}`)
      const rec = a.index.scenes.find(({ sceneId, revision }) => sceneId === bundle.sceneId && revision === bundle.sceneRevision)
      if (!rec) throw new Error('Render bundle scene revision does not exist')
      const scene = await this.readIndexedScene(a, rec)
      if (scene.cameras.find((c) => c.cameraId === bundle.cameraId)?.cameraRevision !== bundle.cameraRevision) throw new Error('Render bundle camera revision does not exist')
      if (this.findPlan(a, scene.source.assetId, scene.source.calibrationRevision)?.calibration.status !== 'confirmed') throw new Error('Confirm plan calibration before publishing a render bundle')
      if (!Array.isArray(payloads) || payloads.length !== bundle.channels.length) throw new Error('Render channel payload count mismatch')
      const channels = bundle.channels.map((channel) => {
        const p = payloads.find(({ assetId }) => assetId === channel.assetId)
        if (!(p?.bytes instanceof Uint8Array)) throw new Error(`Missing bytes for channel ${channel.type}`)
        validateRenderChannelBytes(channel, p.bytes, bundle)
        return { channel, bytes: p.bytes }
      })
      const ref = bundleRef(bundle)
      if (a.index.bundles.some((r) => r.ref.bundleId === bundle.bundleId)) {
        const existing = await this.readBundleRecord(a, { ...ref, allowHistorical: true })
        if (!existing || !isDeepStrictEqual(existing.bundle, bundle)) throw new Error('Render bundle ID is immutable')
        for (const ch of existing.bundle.channels) await this.readChannel(existing.directory, existing.bundle, ch)
        return ref
      }
      const existingIds = new Set([...a.index.assets.map(({ id }) => id), ...a.index.bundles.flatMap(({ channelAssetIds }) => channelAssetIds)])
      const channelAssetIds = bundle.channels.map(({ assetId }) => assetId)
      if (channelAssetIds.some((id) => existingIds.has(id))) throw new Error('Render channel asset ID is already indexed')

      const sid = randomUUID(), dir = join(await projectFolder(a.project.projectDir, 'renders'), sid), tmp = dir + '.tmp'
      await mkdir(tmp)
      try {
        for (const { channel, bytes } of channels) {
          await writeExclusive(join(tmp, channelFilename(channel.type)), bytes)
          await this.readChannel(tmp, bundle, channel)
        }
        await writeJson(join(tmp, 'bundle.json'), bundle)
        await rename(tmp, dir)
        await this.writeIndex(a, { ...a.index, bundles: [...a.index.bundles, { ref: bundleRef(ref), storageId: sid, channelAssetIds }] }, dir, true)
      } finally { await rm(tmp, { recursive: true, force: true }) }
      return ref
    })
  }

  readRenderBundle(ref: RenderBundleRef, s: ProjectSession): Promise<RenderBundle | null> {
    return this.withSession(s, async (a) => {
      const r = await this.readBundleRecord(a, ref)
      if (!r) return null
      for (const ch of r.bundle.channels) await this.readChannel(r.directory, r.bundle, ch)
      return r.bundle
    })
  }

  readRenderChannel(ref: RenderBundleRef, type: RenderChannelType, s: ProjectSession): Promise<AssetPreview | null> {
    return this.withSession(s, async (a) => {
      const r = await this.readBundleRecord(a, ref), ch = r?.bundle.channels.find((c) => c.type === type)
      return r && ch ? this.readChannel(r.directory, r.bundle, ch) : null
    })
  }
}
