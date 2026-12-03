import { createHash, randomUUID } from 'node:crypto'
import { constants, createReadStream } from 'node:fs'
import { copyFile, lstat, mkdir, open, readFile, realpath, rename, rm, stat } from 'node:fs/promises'
import { basename, extname, join, resolve } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import {
  ASSET_CATEGORIES,
  type AssetCategory,
  type AssetPreview,
  type BlenderExportResult,
  type ImportedDxf,
  type LocalAsset,
  type ProjectInfo,
  type ProjectSession,
  type ProjectSnapshot,
  type RenderChannelPayload,
  type RenderChannelType
} from '../shared/bridgeApi'
import {
  DXF_MM_PER_UNIT,
  applyScenePatch,
  validateFloorplanSceneIR,
  validatePlanAsset,
  validatePlanAssetRef,
  validateRenderBundle,
  validateRenderBundleRef,
  validateSceneRef,
  type ExportJob,
  type FloorplanSceneIR,
  type PlanAsset,
  type PlanAssetRef,
  type RenderBundle,
  type RenderBundleRef,
  type ScenePatch,
  type SceneRef
} from '../shared/sceneContract'
import { parseDxfModelSpace, type DxfParseResult } from '../shared/geometry/dxfParser'
import { readBitmapSource, readDxfSource, validateRenderChannelBytes } from './assetFiles'
import { exportBlender, type BlenderExportOptions } from './blender/headlessRunner'

/** Registered custom protocol scheme for project asset previews: workbench-asset:// */
export const ASSET_PREVIEW_SCHEME = 'workbench-asset'
export const NL_PARAMETRIC_ASSET_ID = 'nl_parametric_prompt'

const INDEX_FILE = 'project.index.json'
const CANVAS_FILE = 'canvas.workbench.json'
const STORAGE_ID = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/
const FORMATS: Readonly<Record<string, PlanAsset['format']>> = {
  '.png': 'png', '.jpg': 'jpeg', '.jpeg': 'jpeg', '.webp': 'webp', '.dxf': 'dxf'
}
const BITMAP_MIME = { png: 'image/png', jpeg: 'image/jpeg', webp: 'image/webp' } as const
const MAX_DXF_BYTES = 16 * 1024 * 1024

interface IndexedAsset {
  id: string
  name: string
  category: AssetCategory
  extension: string
  createdAt: string
}

interface IndexedScene {
  sceneId: string
  revision: number
  storageId: string
}

interface IndexedBundle {
  ref: RenderBundleRef
  storageId: string
  channelAssetIds: string[]
}

interface ProjectIndex {
  schemaVersion: 1
  projectId: string
  assets: IndexedAsset[]
  plans: PlanAsset[]
  scenes: IndexedScene[]
  bundles: IndexedBundle[]
}

interface ActiveProject {
  project: ProjectInfo
  index: ProjectIndex
  blenderJobs: Map<string, { job: ExportJob; controller: AbortController }>
  blenderControllers: Set<AbortController>
}

type WorkspaceBlenderOptions = Pick<BlenderExportOptions, 'scriptPath' | 'executableCandidates' | 'timeoutMs' | 'probeTimeoutMs'>

function isNotFound(error: unknown): boolean {
  return (error as NodeJS.ErrnoException).code === 'ENOENT'
}

async function readJson(path: string): Promise<unknown> {
  try {
    if (!(await lstat(path)).isFile()) throw new Error(`Expected a regular file: ${basename(path)}`)
    return JSON.parse(await readFile(path, 'utf8'))
  } catch (error) {
    if (isNotFound(error)) return undefined
    throw error
  }
}

async function publishFile<T>(path: string, stage: (temporary: string) => Promise<T>): Promise<T> {
  const temporary = `${path}.${randomUUID()}.tmp`
  try {
    const result = await stage(temporary)
    const handle = await open(temporary, 'r+')
    try {
      await handle.sync()
    } finally {
      await handle.close()
    }
    await rename(temporary, path)
    return result
  } catch (error) {
    await rm(temporary, { force: true })
    throw error
  }
}

async function writeJson(path: string, data: unknown): Promise<void> {
  const json = JSON.stringify(data, null, 2)
  if (json === undefined) throw new Error('Expected a JSON payload')
  await publishFile(path, async (temporary) => {
    const handle = await open(temporary, 'wx')
    try {
      await handle.writeFile(json)
    } finally {
      await handle.close()
    }
  })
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

function storageId(id: string): string {
  if (!STORAGE_ID.test(id)) throw new Error('Invalid project storage ID')
  return id
}

function channelFilename(type: RenderChannelType): string {
  return type === 'annotations' ? 'annotations.json' : `${type}.png`
}

function decodeDxf(bytes: Buffer): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    const codePage = /^[\t ]*9[\t ]*\r?\n[\t ]*\$DWGCODEPAGE[\t ]*\r?\n[\t ]*3[\t ]*\r?\n[\t ]*ANSI_(\d+)[\t ]*\r?$/m
      .exec(bytes.subarray(0, 65536).toString('latin1'))?.[1]
    const encodings: Record<string, string> = { '932': 'shift_jis', '936': 'gbk', '949': 'euc-kr', '950': 'big5' }
    const encoding = codePage && (encodings[codePage] ?? `windows-${codePage}`)
    if (!encoding) throw new Error('DXF uses an unknown text encoding. Save it as a UTF-8 text DXF.')
    try {
      return new TextDecoder(encoding, { fatal: true }).decode(bytes)
    } catch {
      throw new Error(`Cannot decode the declared DXF text encoding: ${encoding}`)
    }
  }
}

function bundleRef(bundle: RenderBundleRef): RenderBundleRef {
  const { projectId, bundleId, sceneId, sceneRevision, cameraId, cameraRevision } = bundle
  return { projectId, bundleId, sceneId, sceneRevision, cameraId, cameraRevision }
}

function referenceCanvasAssets(payload: unknown, assets: IndexedAsset[]): unknown {
  if (payload === null || typeof payload !== 'object' || !('nodes' in payload) || !Array.isArray(payload.nodes)) {
    return payload
  }
  const assetIds = new Set(assets.map(({ id }) => id))
  const nodes = (payload.nodes as unknown[]).map((node) => {
    if (node === null || typeof node !== 'object' || !('data' in node) ||
        node.data === null || typeof node.data !== 'object' || !('assetId' in node.data) ||
        typeof node.data.assetId !== 'string' || !assetIds.has(node.data.assetId)) return node
    const { previewUrl, filePath, ...data } = node.data as Record<string, unknown>
    return { ...node, data }
  })
  return { ...payload, nodes }
}

export class WorkspaceManager {
  private active?: ActiveProject
  private queue: Promise<unknown> = Promise.resolve()

  constructor(private readonly initialDir: string, private readonly blender?: WorkspaceBlenderOptions) {}

  private enqueue<T>(operation: () => Promise<T>): Promise<T> {
    const next = this.queue.then(operation)
    this.queue = next.catch(() => {})
    return next
  }

  private async openProject(dir: string, sessionId: number): Promise<ActiveProject> {
    await mkdir(dir, { recursive: true })
    const projectDir = await realpath(resolve(dir))
    const path = join(projectDir, INDEX_FILE)
    const existing = await readJson(path) as ProjectIndex | null | undefined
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
    return {
      project: { projectDir, projectName: basename(projectDir), projectId: index.projectId, sessionId },
      index, blenderJobs: new Map(), blenderControllers: new Set()
    }
  }

  private async context(session?: ProjectSession): Promise<ActiveProject> {
    this.active ??= await this.openProject(this.initialDir, 1)
    if (session !== undefined) this.checkSession(this.active, session)
    return this.active
  }

  private checkSession(active: ActiveProject, session: ProjectSession): void {
    if (!session || session.projectId !== active.project.projectId || session.sessionId !== active.project.sessionId) {
      throw new Error('Stale project session')
    }
  }

  private withSession<T>(session: ProjectSession, operation: (active: ActiveProject) => Promise<T>): Promise<T> {
    return this.enqueue(async () => {
      const active = await this.context()
      this.checkSession(active, session)
      return operation(active)
    })
  }

  private checkProject(active: ActiveProject, projectId: string): void {
    if (projectId !== active.project.projectId) throw new Error('Reference belongs to a different project')
  }

  private async writeIndex(active: ActiveProject, index: ProjectIndex): Promise<void> {
    await writeJson(join(active.project.projectDir, INDEX_FILE), index)
    active.index = index
  }

  private async loadCanvas(active: ActiveProject): Promise<unknown | null> {
    try {
      return (await readJson(join(active.project.projectDir, CANVAS_FILE))) ?? null
    } catch (error) {
      if (error instanceof SyntaxError) return null
      throw error
    }
  }

  private localAsset(active: ActiveProject, asset: IndexedAsset): LocalAsset {
    const { id, name, category, createdAt, extension } = asset
    const { projectId, sessionId } = active.project
    const format = FORMATS[extension]
    return {
      id, name, category, createdAt,
      ...(format ? { planAssetRef: { projectId, assetId: id } } : {}),
      ...(format && format !== 'dxf'
        ? { previewUrl: `${ASSET_PREVIEW_SCHEME}://${projectId}/${sessionId}/${id}/thumbnail` }
        : {})
    }
  }

  private latestScene(active: ActiveProject, sceneId: string): IndexedScene | undefined {
    const { scenes } = active.index
    for (let index = scenes.length - 1; index >= 0; index--) {
      if (scenes[index].sceneId === sceneId) return scenes[index]
    }
  }

  private async snapshot(active: ActiveProject): Promise<ProjectSnapshot> {
    const revisions = new Map(active.index.scenes.map(({ sceneId, revision }) => [sceneId, revision]))
    const { projectId } = active.project
    return {
      project: { ...active.project },
      canvas: await this.loadCanvas(active),
      assets: active.index.assets.map((asset) => this.localAsset(active, asset)),
      scenes: Array.from(revisions, ([sceneId, sceneRevision]) => ({ projectId, sceneId, sceneRevision })),
      renderBundles: active.index.bundles.map(({ ref }) => ({
        ref: bundleRef(ref),
        status: revisions.get(ref.sceneId) === ref.sceneRevision ? 'current' : 'stale'
      }))
    }
  }

  getInfo(): Promise<ProjectInfo> {
    return this.enqueue(async () => ({ ...(await this.context()).project }))
  }

  assertSession(session: ProjectSession): Promise<void> {
    return this.withSession(session, async () => {})
  }

  selectProjectDir(dir: string, session: ProjectSession): Promise<ProjectSnapshot> {
    return this.withSession(session, async (previous) => {
      const next = await this.openProject(dir, previous.project.sessionId + 1)
      const snapshot = await this.snapshot(next)
      this.active = next
      for (const controller of previous.blenderControllers) controller.abort('Project session changed')
      return snapshot
    })
  }

  getSnapshot(session?: ProjectSession): Promise<ProjectSnapshot> {
    return this.enqueue(async () => this.snapshot(await this.context(session)))
  }

  private async importFilesActive(
    active: ActiveProject,
    filePaths: string[],
    category: AssetCategory
  ): Promise<LocalAsset[]> {
    const folder = await projectFolder(active.project.projectDir, category)
    const index: ProjectIndex = { ...active.index, assets: [...active.index.assets], plans: [...active.index.plans] }
    const imported: LocalAsset[] = []
    const published: string[] = []
    try {
      for (const sourcePath of filePaths) {
        const extension = extname(sourcePath).toLowerCase()
        const format = FORMATS[extension]
        if (!format && extension !== '.dwg') throw new Error('Unsupported import format')
        const id = randomUUID()
        const path = join(folder, id + extension)
        let plan: PlanAsset | undefined
        await publishFile(path, async (temporary) => {
          await copyFile(sourcePath, temporary, constants.COPYFILE_EXCL)
          if (!format) return
          const [source, sourceSha256] = await Promise.all([
            format === 'dxf' ? readDxfSource(temporary) : readBitmapSource(temporary, format),
            digestFile(temporary)
          ])
          plan = validatePlanAsset({
            schemaVersion: 1, assetId: id, format, source, sourceSha256,
            calibration: { revision: 0, status: 'uncalibrated' }
          })
        })
        published.push(path)
        const asset = { id, name: basename(sourcePath), category, extension, createdAt: new Date().toISOString() }
        index.assets.push(asset)
        if (plan) index.plans.push(plan)
        imported.push(this.localAsset(active, asset))
      }
      await this.writeIndex(active, index)
    } catch (error) {
      await Promise.all(published.map((path) => rm(path, { force: true })))
      throw error
    }
    return imported
  }

  importFiles(filePaths: string[], category: AssetCategory, session: ProjectSession): Promise<LocalAsset[]> {
    return this.withSession(session, (active) => this.importFilesActive(active, filePaths, category))
  }

  /**
   * Atomically import only files whose basename is not already indexed in the active project.
   * Runs deduplication check + file copy + index persistence inside a single `withSession` (`enqueue`)
   * critical section, eliminating TOCTOU duplicate imports under concurrent calls (TLA-02).
   */
  importFilesIfMissingByName(
    filePaths: string[],
    category: AssetCategory,
    session: ProjectSession
  ): Promise<{ imported: LocalAsset[]; skippedCount: number; totalAssets: number }> {
    return this.withSession(session, async (active) => {
      const existingNames = new Set(active.index.assets.map((asset) => asset.name))
      const missingPaths: string[] = []
      let skippedCount = 0
      for (const filePath of filePaths) {
        const fileName = basename(filePath)
        if (existingNames.has(fileName)) {
          skippedCount++
          continue
        }
        existingNames.add(fileName)
        missingPaths.push(filePath)
      }
      if (missingPaths.length === 0) {
        return {
          imported: [],
          skippedCount,
          totalAssets: active.index.assets.length
        }
      }
      const imported = await this.importFilesActive(active, missingPaths, category)
      return {
        imported,
        skippedCount,
        totalAssets: active.index.assets.length
      }
    })
  }

  importDxf(filePath: string, session: ProjectSession): Promise<ImportedDxf> {
    return this.withSession(session, async (active) => {
      if (extname(filePath).toLowerCase() !== '.dxf') throw new Error('Expected a DXF file')
      const sourceInfo = await stat(filePath)
      if (!sourceInfo.isFile() || sourceInfo.size > MAX_DXF_BYTES) throw new Error('Expected a DXF file of at most 16 MiB')
      const folder = await projectFolder(active.project.projectDir, 'floorplans')
      const id = randomUUID()
      const path = join(folder, id + '.dxf')
      const imported = await publishFile(path, async (temporary): Promise<{ plan: PlanAsset; parsed: DxfParseResult }> => {
        await copyFile(filePath, temporary, constants.COPYFILE_EXCL)
        if ((await stat(temporary)).size > MAX_DXF_BYTES) throw new Error('DXF file exceeds 16 MiB')
        const bytes = await readFile(temporary)
        const parsed = parseDxfModelSpace(decodeDxf(bytes), id)
        const { units } = parsed
        const scale = units === 'unitless' ? undefined : DXF_MM_PER_UNIT[units]
        const plan = validatePlanAsset({
          schemaVersion: 1, assetId: id, format: 'dxf',
          sourceSha256: createHash('sha256').update(bytes).digest('hex'),
          source: { kind: 'dxf', space: 'model', units },
          calibration: scale === undefined
            ? { status: 'uncalibrated', revision: 0, reason: 'DXF units are missing or unsupported. Calibrate using two points.' }
            : { status: 'confirmed', revision: 0, sourceToWorld: [scale, 0, 0, scale, 0, 0], basis: { type: 'dxf-units', units } }
        })
        return { plan, parsed }
      })
      const asset: IndexedAsset = {
        id, name: basename(filePath), category: 'floorplans', extension: '.dxf', createdAt: new Date().toISOString()
      }
      try {
        await this.writeIndex(active, {
          ...active.index, assets: [...active.index.assets, asset], plans: [...active.index.plans, structuredClone(imported.plan)]
        })
      } catch (error) {
        await rm(path, { force: true })
        throw error
      }
      return { asset: this.localAsset(active, asset), ...imported }
    })
  }

  saveCanvasState(payload: unknown, session: ProjectSession): Promise<boolean> {
    return this.withSession(session, async ({ project, index }) => {
      await writeJson(join(project.projectDir, CANVAS_FILE), referenceCanvasAssets(payload, index.assets))
      return true
    })
  }

  loadCanvasState(session: ProjectSession): Promise<unknown | null> {
    return this.withSession(session, (active) => this.loadCanvas(active))
  }

  private findPlan(active: ActiveProject, assetId: string, revision?: number): PlanAsset | undefined {
    const { plans } = active.index
    for (let index = plans.length - 1; index >= 0; index--) {
      const plan = plans[index]
      if (plan.assetId === assetId && (revision === undefined || plan.calibration.revision === revision)) return plan
    }
  }

  readPlanAsset(ref: PlanAssetRef, session: ProjectSession): Promise<PlanAsset | null> {
    return this.withSession(session, async (active) => {
      validatePlanAssetRef(ref)
      this.checkProject(active, ref.projectId)
      const plan = this.findPlan(active, ref.assetId, ref.calibrationRevision)
      return plan ? structuredClone(validatePlanAsset(plan)) : null
    })
  }

  savePlanAsset(asset: PlanAsset, session: ProjectSession): Promise<PlanAssetRef> {
    return this.withSession(session, async (active) => {
      validatePlanAsset(asset)
      const latest = this.findPlan(active, asset.assetId)
      if (!latest) throw new Error('Import the plan source before saving calibration')
      if (asset.format !== latest.format || asset.sourceSha256 !== latest.sourceSha256 ||
          !isDeepStrictEqual(asset.source, latest.source)) {
        throw new Error('Plan source metadata is immutable')
      }
      if (asset.calibration.revision !== latest.calibration.revision + 1) {
        throw new Error('Calibration revision must follow the current revision')
      }
      await this.writeIndex(active, { ...active.index, plans: [...active.index.plans, structuredClone(asset)] })
      return { projectId: active.project.projectId, assetId: asset.assetId, calibrationRevision: asset.calibration.revision }
    })
  }

  private async bitmapPath(active: ActiveProject, ref: PlanAssetRef) {
    validatePlanAssetRef(ref)
    this.checkProject(active, ref.projectId)
    const asset = active.index.assets.find(({ id }) => id === ref.assetId)
    const plan = this.findPlan(active, ref.assetId, ref.calibrationRevision)
    if (!asset || !plan || plan.source.kind !== 'bitmap' || plan.format === 'dxf') return null
    const format = FORMATS[asset.extension]
    if (format !== plan.format) throw new Error('Indexed plan format mismatch')
    const folder = await projectFolder(active.project.projectDir, asset.category)
    const path = join(folder, storageId(asset.id) + asset.extension)
    if (!(await lstat(path)).isFile()) throw new Error('Expected a regular plan source file')
    return { path, mimeType: BITMAP_MIME[plan.format], width: plan.source.width, height: plan.source.height }
  }

  getBitmapPath(ref: PlanAssetRef, session: ProjectSession) {
    return this.withSession(session, (active) => this.bitmapPath(active, ref))
  }

  readAssetPreview(ref: PlanAssetRef, session: ProjectSession): Promise<AssetPreview | null> {
    return this.withSession(session, async (active) => {
      const bitmap = await this.bitmapPath(active, ref)
      if (!bitmap) return null
      return { bytes: new Uint8Array(await readFile(bitmap.path)), mimeType: bitmap.mimeType }
    })
  }

  private async readIndexedScene(active: ActiveProject, record: IndexedScene): Promise<FloorplanSceneIR> {
    const folder = await projectFolder(active.project.projectDir, 'scenes')
    const scene = validateFloorplanSceneIR(await readJson(join(folder, storageId(record.storageId) + '.json')))
    if (scene.sceneId !== record.sceneId || scene.revision !== record.revision) throw new Error('Indexed scene identity mismatch')
    return scene
  }

  private createParametricPlanAsset(assetId: string, calibrationRevision: number): PlanAsset {
    return validatePlanAsset({
      schemaVersion: 1,
      assetId,
      format: 'dxf',
      sourceSha256: createHash('sha256').update(`design-workbench:${assetId}:v1`).digest('hex'),
      source: { kind: 'dxf', space: 'model', units: 'mm' },
      calibration: {
        revision: calibrationRevision,
        status: 'confirmed',
        sourceToWorld: [1, 0, 0, 1, 0, 0],
        basis: { type: 'dxf-units', units: 'mm' }
      }
    })
  }

  private async writeScene(
    active: ActiveProject,
    scene: FloorplanSceneIR
  ): Promise<SceneRef> {
    let plans = active.index.plans
    if (!this.findPlan(active, scene.source.assetId, scene.source.calibrationRevision)) {
      if (
        scene.source.assetId === NL_PARAMETRIC_ASSET_ID &&
        !active.index.assets.some((a) => a.id === scene.source.assetId)
      ) {
        plans = [...plans, this.createParametricPlanAsset(scene.source.assetId, scene.source.calibrationRevision)]
      } else {
        throw new Error('Scene source or calibration revision is missing')
      }
    }
    const storageId = randomUUID()
    const folder = await projectFolder(active.project.projectDir, 'scenes')
    const path = join(folder, storageId + '.json')
    await writeJson(path, scene)
    try {
      const scenes = [...active.index.scenes, { sceneId: scene.sceneId, revision: scene.revision, storageId }]
      await this.writeIndex(active, { ...active.index, plans, scenes })
    } catch (error) {
      await rm(path, { force: true })
      throw error
    }
    return { projectId: active.project.projectId, sceneId: scene.sceneId, sceneRevision: scene.revision }
  }

  saveScene(scene: FloorplanSceneIR, session: ProjectSession): Promise<SceneRef> {
    return this.withSession(session, async (active) => {
      validateFloorplanSceneIR(scene)
      const latest = this.latestScene(active, scene.sceneId)
      if (!latest) {
        return this.writeScene(active, scene)
      }
      if (scene.revision < latest.revision) {
        throw new Error('Stale scene revision: reload latest scene revision before saving')
      }
      if (scene.revision === latest.revision) {
        const current = await this.readIndexedScene(active, latest)
        if (isDeepStrictEqual(JSON.parse(JSON.stringify(scene)), current)) {
          return {
            projectId: active.project.projectId,
            sceneId: latest.sceneId,
            sceneRevision: latest.revision
          }
        }
        const nextRevision = latest.revision + 1
        return this.writeScene(active, { ...scene, revision: nextRevision })
      }
      return this.writeScene(active, scene)
    })
  }

  saveParametricScene(scene: FloorplanSceneIR, session: ProjectSession): Promise<SceneRef> {
    return this.withSession(session, async (active) => {
      validateFloorplanSceneIR(scene)
      if (scene.source.assetId !== NL_PARAMETRIC_ASSET_ID) {
        throw new Error(`Parametric scene must use reserved assetId "${NL_PARAMETRIC_ASSET_ID}"`)
      }
      if (active.index.assets.some((a) => a.id === scene.source.assetId)) {
        throw new Error('Parametric scene assetId collides with an existing project asset')
      }
      if (this.latestScene(active, scene.sceneId)) throw new Error('Existing scenes must be edited with a ScenePatch')
      return this.writeScene(active, scene)
    })
  }

  readScene(ref: SceneRef, session: ProjectSession): Promise<FloorplanSceneIR | null> {
    return this.withSession(session, async (active) => {
      validateSceneRef(ref)
      this.checkProject(active, ref.projectId)
      const record = active.index.scenes.find(({ sceneId, revision }) =>
        sceneId === ref.sceneId && revision === ref.sceneRevision)
      return record ? this.readIndexedScene(active, record) : null
    })
  }

  commitScenePatch(sceneId: string, patch: ScenePatch, session: ProjectSession): Promise<SceneRef> {
    return this.withSession(session, async (active) => {
      const record = this.latestScene(active, sceneId)
      if (!record) throw new Error('Scene does not exist')
      const current = await this.readIndexedScene(active, record)
      return this.writeScene(active, applyScenePatch(current, patch))
    })
  }

  async exportBlender(scene: FloorplanSceneIR, session: ProjectSession): Promise<BlenderExportResult> {
    const blender = this.blender
    if (!blender) throw new Error('Blender export script is unavailable')
    const { active, lockedScene, outputDir, controller } = await this.withSession(session, async (active) => {
      validateFloorplanSceneIR(scene)
      const record = active.index.scenes.find(({ sceneId, revision }) =>
        sceneId === scene.sceneId && revision === scene.revision)
      if (!record) throw new Error('Save this scene revision before exporting to Blender')
      const lockedScene = await this.readIndexedScene(active, record)
      if (!isDeepStrictEqual(JSON.parse(JSON.stringify(scene)), lockedScene)) {
        throw new Error('Scene does not match its saved revision')
      }
      if (this.findPlan(active, lockedScene.source.assetId, lockedScene.source.calibrationRevision)?.calibration.status !== 'confirmed') {
        throw new Error('Confirm plan calibration before exporting to Blender')
      }
      const outputDir = join(await projectFolder(active.project.projectDir, 'models3d'), 'blender')
      const controller = new AbortController()
      active.blenderControllers.add(controller)
      return { active, lockedScene, outputDir, controller }
    })
    try {
      // Wait for the subprocess outside the workspace queue so the project can switch or cancel.
      const result = await exportBlender(lockedScene, {
        ...blender, outputDir, signal: controller.signal,
        projectId: active.project.projectId, sessionId: active.project.sessionId,
        onJobStatus: (job) => active.blenderJobs.set(job.jobId, { job, controller }),
        beforePublish: (commit) => this.withSession(session, async () => {
          controller.signal.throwIfAborted()
          await commit()
          active.blenderControllers.delete(controller)
        })
      })
      if (!('manifest' in result)) return result
      return this.enqueue(async () => {
        const current = active === this.active && this.latestScene(active, scene.sceneId)?.revision === scene.revision
        return { ...result, disposition: current ? 'current' : 'historical' }
      })
    } finally {
      active.blenderControllers.delete(controller)
    }
  }

  listBlenderJobs(session: ProjectSession): Promise<ExportJob[]> {
    return this.withSession(session, async (active) => Array.from(active.blenderJobs.values(), ({ job }) => structuredClone(job)))
  }

  cancelBlenderExport(jobId: string, session: ProjectSession): Promise<boolean> {
    return this.withSession(session, async (active) => {
      const record = active.blenderJobs.get(jobId)
      if (!record || !active.blenderControllers.has(record.controller) || record.controller.signal.aborted ||
          (record.job.status !== 'queued' && record.job.status !== 'running')) return false
      record.controller.abort('Cancelled by user')
      return true
    })
  }

  private async readBundleRecord(active: ActiveProject, ref: RenderBundleRef) {
    validateRenderBundleRef(ref)
    this.checkProject(active, ref.projectId)
    const record = active.index.bundles.find((record) => record.ref.bundleId === ref.bundleId)
    if (!record) return null
    const directory = join(await projectFolder(active.project.projectDir, 'renders'), storageId(record.storageId))
    if (!(await lstat(directory)).isDirectory()) throw new Error('Expected a regular render bundle directory')
    const bundle = validateRenderBundle(await readJson(join(directory, 'bundle.json')))
    if (!isDeepStrictEqual(bundleRef(bundle), bundleRef(ref))) throw new Error('Render bundle ID, revision or camera does not match the reference')
    if (!ref.allowHistorical && this.latestScene(active, bundle.sceneId)?.revision !== bundle.sceneRevision) {
      throw new Error('Scene has been updated; use a current bundle or explicitly select the historical bundle')
    }
    return { bundle, directory }
  }

  private async readChannel(directory: string, bundle: RenderBundle, channel: RenderBundle['channels'][number]) {
    const path = join(directory, channelFilename(channel.type))
    if (!(await lstat(path)).isFile()) throw new Error(`Render channel ${channel.type} is not a regular file`)
    const bytes = new Uint8Array(await readFile(path))
    validateRenderChannelBytes(channel, bytes, bundle)
    const mimeType = channel.type === 'annotations' ? 'application/json' : 'image/png'
    return { bytes, mimeType }
  }

  saveRenderBundle(bundle: RenderBundle, payloads: RenderChannelPayload[], session: ProjectSession): Promise<RenderBundleRef> {
    return this.withSession(session, async (active) => {
      validateRenderBundle(bundle)
      this.checkProject(active, bundle.projectId)
      for (const type of ['rgb', 'depth'] as const) {
        if (!bundle.channels.some((channel) => channel.type === type)) throw new Error(`Missing required render channel: ${type}`)
      }
      const record = active.index.scenes.find(({ sceneId, revision }) =>
        sceneId === bundle.sceneId && revision === bundle.sceneRevision)
      if (!record) throw new Error('Render bundle scene revision does not exist')
      const scene = await this.readIndexedScene(active, record)
      const camera = scene.cameras.find((camera) => camera.cameraId === bundle.cameraId)
      if (camera?.cameraRevision !== bundle.cameraRevision) throw new Error('Render bundle camera revision does not exist')
      if (this.findPlan(active, scene.source.assetId, scene.source.calibrationRevision)?.calibration.status !== 'confirmed') {
        throw new Error('Confirm plan calibration before publishing a render bundle')
      }

      if (!Array.isArray(payloads) || payloads.length !== bundle.channels.length) throw new Error('Render channel payload count mismatch')
      const channels = bundle.channels.map((channel) => {
        const payload = payloads.find(({ assetId }) => assetId === channel.assetId)
        if (!(payload?.bytes instanceof Uint8Array)) throw new Error(`Missing bytes for channel ${channel.type}`)
        validateRenderChannelBytes(channel, payload.bytes, bundle)
        return { channel, bytes: payload.bytes }
      })
      const ref = bundleRef(bundle)
      if (active.index.bundles.some((record) => record.ref.bundleId === bundle.bundleId)) {
        const existing = await this.readBundleRecord(active, { ...ref, allowHistorical: true })
        if (!existing || !isDeepStrictEqual(existing.bundle, bundle)) throw new Error('Render bundle ID is immutable')
        for (const channel of existing.bundle.channels) await this.readChannel(existing.directory, existing.bundle, channel)
        return ref
      }
      const existingAssetIds = new Set([
        ...active.index.assets.map(({ id }) => id),
        ...active.index.bundles.flatMap(({ channelAssetIds }) => channelAssetIds)
      ])
      const channelAssetIds = bundle.channels.map(({ assetId }) => assetId)
      if (channelAssetIds.some((assetId) => existingAssetIds.has(assetId))) {
        throw new Error('Render channel asset ID is already indexed')
      }

      const storageId = randomUUID()
      const directory = join(await projectFolder(active.project.projectDir, 'renders'), storageId)
      const temporary = directory + '.tmp'
      await mkdir(temporary)
      try {
        for (const { channel, bytes } of channels) {
          await publishFile(join(temporary, channelFilename(channel.type)), async (path) => {
            const handle = await open(path, 'wx')
            try {
              await handle.writeFile(bytes)
            } finally {
              await handle.close()
            }
          })
          await this.readChannel(temporary, bundle, channel)
        }
        await writeJson(join(temporary, 'bundle.json'), bundle)
        await rename(temporary, directory)
        try {
          const bundles = [...active.index.bundles, { ref: bundleRef(ref), storageId, channelAssetIds }]
          await this.writeIndex(active, { ...active.index, bundles })
        } catch (error) {
          await rm(directory, { recursive: true, force: true })
          throw error
        }
      } finally {
        await rm(temporary, { recursive: true, force: true })
      }
      return ref
    })
  }

  readRenderBundle(ref: RenderBundleRef, session: ProjectSession): Promise<RenderBundle | null> {
    return this.withSession(session, async (active) => {
      const result = await this.readBundleRecord(active, ref)
      if (!result) return null
      for (const channel of result.bundle.channels) await this.readChannel(result.directory, result.bundle, channel)
      return result.bundle
    })
  }

  readRenderChannel(ref: RenderBundleRef, type: RenderChannelType, session: ProjectSession): Promise<AssetPreview | null> {
    return this.withSession(session, async (active) => {
      const result = await this.readBundleRecord(active, ref)
      const channel = result?.bundle.channels.find((channel) => channel.type === type)
      return result && channel ? this.readChannel(result.directory, result.bundle, channel) : null
    })
  }
}
