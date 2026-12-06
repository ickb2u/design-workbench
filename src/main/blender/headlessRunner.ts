import { spawn } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { constants, createReadStream, existsSync } from 'node:fs'
import { access, lstat, mkdir, mkdtemp, open, readFile, readdir, realpath, rename, rm, writeFile } from 'node:fs/promises'
import { delimiter, isAbsolute, join, resolve } from 'node:path'
import type { BlenderExportResult, BlenderProbeResult } from '../../shared/bridgeApi'
import { compileFloorplanScene, GEOMETRY_COMPILER_VERSION, quaternionAxes, toThreeGlTFPosition, type CompiledSceneGeometry } from '../../shared/geometry/compiler'
import {
  validateArtifactManifest, validateExportJob, validateFloorplanSceneIR, validateRenderProfile,
  type ArtifactManifest, type CameraSpec, type ExportJob, type ExportSpec, type FloorplanSceneIR, type QuaternionXyzw, type RenderProfile
} from '../../shared/sceneContract'

const APP_BLENDER = '/Applications/Blender.app/Contents/MacOS/Blender'
const PROBE_TIMEOUT_MS = 5_000, EXPORT_TIMEOUT_MS = 120_000, LOG_LIMIT = 16_384
const BLENDER_PROFILE: RenderProfile = {
  profileId: 'studio-whitebox-16x9', version: '1.0.0', width: 640, height: 360,
  pixelAspectRatio: 1, imageOrigin: 'top-left', pixelCenter: 'half-pixel', occlusion: 'opaque-with-openings'
}
const FORMATS: ExportSpec['formats'] = ['blend', 'glb']

export interface BlenderRunnerOptions { signal?: AbortSignal; executableCandidates?: readonly string[]; probeTimeoutMs?: number }
export interface BlenderExportOptions extends BlenderRunnerOptions {
  projectId: string; sessionId: number; outputDir: string; scriptPath: string; timeoutMs?: number
  renderProfile?: RenderProfile; onJobStatus?: (job: ExportJob) => void; beforePublish?: (commit: () => Promise<void>) => Promise<void>
}
interface GlbNode {
  mesh?: number; camera?: number; translation?: number[]; rotation?: QuaternionXyzw
  extras?: { entityId?: string; sceneId?: string; revision?: number; cameraRevision?: number }
}

class BlenderError extends Error { constructor(readonly code: string, message: string) { super(message) } }

const msgOf = (err: unknown): string => (err instanceof Error ? err.message : String(err))
const sha256 = (data: string | Buffer): string => createHash('sha256').update(data).digest('hex')
const closeEnough = (a: number, b: number): boolean => Math.abs(a - b) <= Math.max(1e-5, Math.abs(b) * 1e-7)
const canonicalJson = (v: unknown): string =>
  JSON.stringify(v, (_k, e: unknown) => (e && typeof e === 'object' && !Array.isArray(e) ? Object.fromEntries(Object.keys(e).sort().map((k) => [k, (e as Record<string, unknown>)[k]])) : e))

function checkCancelled(signal?: AbortSignal): void {
  if (signal?.aborted) throw new BlenderError('blender-cancelled', (signal.reason === undefined ? '' : msgOf(signal.reason).trim()) || 'Blender export cancelled')
}

function runCli(exe: string, args: readonly string[], timeoutMs: number, signal?: AbortSignal): Promise<string> {
  checkCancelled(signal)
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 2_147_483_647) throw new Error('Invalid Blender CLI timeout')
  return new Promise((resolve, reject) => {
    const usePg = process.platform !== 'win32'
    const child = spawn(exe, args, { stdio: ['ignore', 'pipe', 'pipe'], detached: usePg, windowsHide: true })
    let stdout = '', stderr = '', failure: BlenderError | undefined, killTimer: NodeJS.Timeout | undefined
    const kill = (sig: NodeJS.Signals) => {
      if (child.pid === undefined) return
      try { if (usePg) process.kill(-child.pid, sig); else child.kill(sig) } catch (e) { if ((e as NodeJS.ErrnoException).code !== 'ESRCH') child.kill(sig) }
    }
    const stop = (err: BlenderError) => { if (!failure) { failure = err; kill('SIGTERM'); killTimer = setTimeout(() => kill('SIGKILL'), 250) } }
    const abort = () => { try { checkCancelled(signal) } catch (e) { stop(e as BlenderError) } }
    const timer = setTimeout(() => stop(new BlenderError('blender-timeout', `Blender timed out after ${timeoutMs} ms`)), timeoutMs)
    signal?.addEventListener('abort', abort, { once: true })
    if (signal?.aborted) abort()
    child.stdout.setEncoding('utf8').on('data', (c) => { stdout = (stdout + c).slice(-LOG_LIMIT) })
    child.stderr.setEncoding('utf8').on('data', (c) => { stderr = (stderr + c).slice(-LOG_LIMIT) })
    child.on('error', (err) => { failure ??= new BlenderError('blender-exit', msgOf(err)) })
    child.on('close', (code, exitSignal) => {
      clearTimeout(timer); clearTimeout(killTimer); signal?.removeEventListener('abort', abort)
      if (failure) reject(failure)
      else if (code === 0) resolve(stdout)
      else {
        const details = [stderr.trim(), stdout.trim()].filter(Boolean).join('\n').slice(-LOG_LIMIT)
        reject(new BlenderError('blender-exit', `Blender exited with ${code ?? exitSignal}${details ? `\n${details}` : ''}`))
      }
    })
  })
}

export async function probeBlender(options: BlenderRunnerOptions = {}): Promise<BlenderProbeResult> {
  const host = { platform: process.platform, arch: process.arch }
  const name = process.platform === 'win32' ? 'blender.exe' : 'blender'
  const pathCands = (process.env.PATH ?? '').split(delimiter).filter(isAbsolute).map((d) => join(d, name))
  const candidates = options.executableCandidates ?? (process.platform === 'darwin' ? [APP_BLENDER, ...pathCands] : pathCands)
  let failure: Extract<BlenderProbeResult, { available: false }> | undefined
  try {
    const checked = new Set<string>()
    for (const candidate of candidates) {
      checkCancelled(options.signal)
      let executablePath: string
      try {
        executablePath = await realpath(resolve(candidate))
        if (!(await lstat(executablePath)).isFile() || checked.has(executablePath)) continue
        checked.add(executablePath)
        await access(executablePath, constants.X_OK)
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code !== 'ENOENT') failure ??= { ...host, available: false, reason: 'blender-probe-failed', message: msgOf(err) }
        continue
      }
      try {
        const version = /^Blender (\d+\.\d+[^\r\n]*)/m.exec(await runCli(executablePath, ['--version'], options.probeTimeoutMs ?? PROBE_TIMEOUT_MS, options.signal))?.[1].trim()
        if (!version) throw new Error('The executable did not report a Blender version')
        return { ...host, available: true, executablePath, version }
      } catch (err) {
        if (err instanceof BlenderError && err.code === 'blender-cancelled') throw err
        failure ??= { ...host, available: false, reason: err instanceof BlenderError && err.code === 'blender-timeout' ? 'blender-probe-timeout' : 'blender-probe-failed', message: msgOf(err) }
      }
    }
    checkCancelled(options.signal)
    return failure ?? { ...host, available: false, reason: 'blender-not-found', message: 'No Blender executable found in the local installation or PATH' }
  } catch (err) {
    return { ...host, available: false, reason: 'blender-cancelled', message: msgOf(err) }
  }
}

function artifactPaths(dir: string): Extract<BlenderExportResult, { manifest: ArtifactManifest }>['paths'] {
  const opt = (k: 'obj' | 'mtl' | 'fbx' | 'sketchupScript', n: string) => { const p = join(dir, n); return existsSync(p) ? { [k]: p } : {} }
  return {
    blend: join(dir, 'scene.blend'), glb: join(dir, 'scene.glb'), manifest: join(dir, 'manifest.json'),
    ...opt('obj', 'scene.obj'), ...opt('mtl', 'scene.mtl'), ...opt('fbx', 'scene.fbx'), ...opt('sketchupScript', 'import_to_sketchup.rb')
  }
}

function matchesCameraPose(node: GlbNode, camera: CameraSpec): boolean {
  const pos = node.translation ?? [0, 0, 0], quat = node.rotation ?? [0, 0, 0, 1]
  if (pos.length !== 3 || !toThreeGlTFPosition(camera.positionMm).every((c, i) => closeEnough(pos[i], c))) return false
  if (quat.length !== 4 || !closeEnough(Math.hypot(...quat), 1)) return false
  const axes = quaternionAxes(quat)
  return quaternionAxes(camera.orientationXyzw).every(([x, y, z], i) => closeEnough(axes[i][0], x) && closeEnough(axes[i][1], z) && closeEnough(axes[i][2], -y))
}

async function validateGlb(file: Awaited<ReturnType<typeof open>>, size: number, header: Buffer, scene: FloorplanSceneIR, geometry: CompiledSceneGeometry, profile: RenderProfile): Promise<void> {
  if (header.toString('ascii', 0, 4) !== 'glTF' || header.readUInt32LE(4) !== 2 || header.readUInt32LE(8) !== size || header.toString('ascii', 16, 20) !== 'JSON') throw new Error('Invalid GLB header')
  const jsonSize = header.readUInt32LE(12)
  if (jsonSize < 4 || jsonSize % 4 !== 0 || jsonSize > size - 20) throw new Error('Invalid GLB JSON chunk length')
  const json = Buffer.alloc(jsonSize)
  if ((await file.read(json, 0, jsonSize, 20)).bytesRead !== jsonSize) throw new Error('Incomplete GLB JSON')
  const { asset, nodes, meshes, cameras } = JSON.parse(json.toString('utf8')) as {
    asset?: { version?: string }; nodes?: GlbNode[]; meshes?: Array<{ primitives?: unknown[] }>
    cameras?: Array<{ type: string; perspective?: { aspectRatio: number; yfov: number; znear: number; zfar: number } }>
  }
  const proxyIds = new Set(geometry.triangles.map((t) => t.entityId)), cameraById = new Map(scene.cameras.map((c) => [c.cameraId, c]))
  if (asset?.version !== '2.0' || !nodes || (meshes?.length ?? 0) !== proxyIds.size || cameras?.length !== cameraById.size || nodes.length !== proxyIds.size + cameraById.size) throw new Error('Unexpected GLB proxy contents')
  const meshIdx = new Set<number>(), camIdx = new Set<number>()
  for (const node of nodes) {
    const { mesh, camera, extras } = node
    if (!extras?.entityId || extras.sceneId !== scene.sceneId || extras.revision !== scene.revision) throw new Error('Missing GLB entity or scene metadata')
    if (mesh !== undefined && camera === undefined) {
      if (!Number.isInteger(mesh) || mesh < 0 || mesh >= (meshes?.length ?? 0) || meshIdx.has(mesh) || !proxyIds.delete(extras.entityId) || !meshes?.[mesh]?.primitives?.length) throw new Error('Unexpected, empty or duplicate GLB proxy mesh')
      meshIdx.add(mesh); continue
    }
    if (camera === undefined || mesh !== undefined || camIdx.has(camera)) throw new Error('Unexpected GLB scene node')
    const spec = cameraById.get(extras.entityId), { perspective, type } = cameras[camera] ?? {}
    if (!spec || spec.cameraRevision !== extras.cameraRevision || type !== 'perspective' || !perspective || !matchesCameraPose(node, spec) ||
        !closeEnough(perspective.aspectRatio, profile.width / profile.height) || !closeEnough(perspective.yfov, (spec.verticalFovDeg * Math.PI) / 180) ||
        !closeEnough(perspective.znear, spec.nearMm / 1000) || !closeEnough(perspective.zfar, spec.farMm / 1000)) throw new Error('GLB camera differs from the locked IR')
    camIdx.add(camera); cameraById.delete(extras.entityId)
  }
}

async function verifyPackage(dir: string, spec: ExportSpec, scene: FloorplanSceneIR, geometry: CompiledSceneGeometry, signal: AbortSignal | undefined, newJobId?: string): Promise<ArtifactManifest> {
  try {
    checkCancelled(signal)
    const paths = artifactPaths(dir)
    if (!(await lstat(paths.manifest)).isFile()) throw new Error('Expected a regular manifest file')
    const manifest = validateArtifactManifest(JSON.parse(await readFile(paths.manifest, 'utf8')))
    if (manifest.specHash !== spec.specHash || canonicalJson(manifest.request) !== canonicalJson(spec.request) ||
        canonicalJson(manifest.formats) !== canonicalJson(spec.formats) || manifest.artifacts.length !== FORMATS.length ||
        (newJobId !== undefined && manifest.jobId !== newJobId)) throw new Error('Artifact manifest differs from the locked export')
    for (const kind of ['blend', 'glb'] as const) {
      const entry = manifest.artifacts.find((a) => a.kind === kind), st = await lstat(paths[kind])
      if (!entry || !st.isFile() || st.size < 20 || st.size !== entry.sizeBytes) throw new Error(`Invalid ${kind} size or type`)
      const h = await open(paths[kind], newJobId ? 'r+' : 'r')
      try {
        const hdr = Buffer.alloc(20)
        if ((await h.read(hdr, 0, 20, 0)).bytesRead !== 20) throw new Error(`Incomplete ${kind} header`)
        if (kind === 'blend' && hdr.toString('ascii', 0, 7) !== 'BLENDER') throw new Error('Invalid Blender file signature')
        if (kind === 'glb') await validateGlb(h, st.size, hdr, scene, geometry, spec.request.renderProfile)
        if (newJobId) await h.sync()
      } finally { await h.close() }
      const digest = createHash('sha256')
      for await (const chunk of createReadStream(paths[kind], { signal })) digest.update(chunk)
      if (digest.digest('hex') !== entry.sha256.toLowerCase()) throw new Error(`Invalid ${kind} checksum`)
    }
    if (newJobId) { const h = await open(paths.manifest, 'r+'); try { await h.sync() } finally { await h.close() } }
    return manifest
  } catch (err) { checkCancelled(signal); throw new BlenderError('blender-invalid-artifact', msgOf(err)) }
}

export async function exportBlender(scene: FloorplanSceneIR, options: BlenderExportOptions): Promise<BlenderExportResult> {
  const snapshot = structuredClone(validateFloorplanSceneIR(scene)), primaryCamera = snapshot.cameras[0]
  if (!primaryCamera) throw new Error('A saved camera is required for Blender export')
  const renderProfile = structuredClone(validateRenderProfile(options.renderProfile ?? BLENDER_PROFILE))
  const scriptPath = resolve(options.scriptPath)
  const [probe, script] = await Promise.all([probeBlender(options), readFile(scriptPath).catch(() => undefined)])
  const request: ExportSpec['request'] = {
    schemaVersion: 1, projectId: options.projectId, sceneId: snapshot.sceneId, sceneRevision: snapshot.revision,
    cameraId: primaryCamera.cameraId, cameraRevision: primaryCamera.cameraRevision, renderProfile, compilerVersion: GEOMETRY_COMPILER_VERSION,
    backend: { id: 'blender-headless', version: probe.available ? probe.version : 'unavailable' }, channels: []
  }
  const spec: ExportSpec = { request, formats: [...FORMATS], specHash: sha256(canonicalJson([request, FORMATS, snapshot, script && sha256(script), probe.platform, probe.arch])) }
  const job = { ...spec, schemaVersion: 1, jobId: randomUUID(), sessionId: options.sessionId } as const
  const notify = (s: ExportJob) => options.onJobStatus?.(structuredClone(s))
  notify(validateExportJob({ ...job, status: 'queued' }))
  let staging: string | undefined

  try {
    checkCancelled(options.signal); notify({ ...job, status: 'running' })
    if (!probe.available) throw new BlenderError(probe.reason, probe.message)
    if (!script) throw new Error(`The bundled Blender script is missing or unreadable: ${scriptPath}`)
    const geometry = compileFloorplanScene(snapshot), outputDir = resolve(options.outputDir)
    await mkdir(outputDir, { recursive: true })
    if (!(await lstat(outputDir)).isDirectory()) throw new Error('Expected a Blender export directory')

    const publish = async (commit: () => Promise<void>) => {
      let committed = false
      const runCommit = async () => { checkCancelled(options.signal); await commit(); committed = true }
      if (options.beforePublish) await options.beforePublish(runCommit); else await runCommit()
      if (!committed) throw new BlenderError('blender-cancelled', 'The project closed before publishing the Blender export')
    }
    const success = (dir: string, manifest: ArtifactManifest, reused = false): BlenderExportResult => {
      const terminal = { ...job, status: 'succeeded', manifestId: manifest.manifestId } as const
      notify(terminal)
      return { job: terminal, manifest, directory: dir, paths: artifactPaths(dir), ...(reused ? { reused: true } : {}) }
    }

    const prefix = `${spec.specHash}-`
    for (const entry of await readdir(outputDir, { withFileTypes: true })) {
      if (!entry.isDirectory() || !entry.name.startsWith(prefix)) continue
      const dir = join(outputDir, entry.name)
      const manifest = await verifyPackage(dir, spec, snapshot, geometry, options.signal).catch((e) => (e instanceof BlenderError && e.code === 'blender-invalid-artifact' ? undefined : Promise.reject(e)))
      if (manifest) { await publish(async () => {}); return success(dir, manifest, true) }
    }

    checkCancelled(options.signal)
    const stage = await mkdtemp(join(outputDir, '.blender-')); staging = stage
    const input = join(stage, 'input.json'), stagedScript = join(stage, 'blender_build_scene.py')
    await writeFile(input, JSON.stringify({ scene: snapshot, geometry, manifest: { ...spec, schemaVersion: 1, manifestId: randomUUID(), jobId: job.jobId } }), { flag: 'wx' })
    await writeFile(stagedScript, script, { flag: 'wx' })
    await runCli(probe.executablePath, ['--background', '--factory-startup', '--disable-autoexec', '--python-exit-code', '1', '--python', stagedScript, '--', input, stage], options.timeoutMs ?? EXPORT_TIMEOUT_MS, options.signal)
    await rm(input); await rm(stagedScript)
    const manifest = await verifyPackage(stage, spec, snapshot, geometry, options.signal, job.jobId)
    const directory = join(outputDir, `${prefix}${job.jobId}`)
    await publish(async () => { await rename(stage, directory); staging = undefined })
    return success(directory, manifest)
  } catch (err) {
    const code = err instanceof BlenderError ? err.code : 'blender-export-failed', message = msgOf(err)
    const terminal = options.signal?.aborted || code === 'blender-cancelled' ? { ...job, status: 'cancelled' as const, reason: message } : { ...job, status: 'failed' as const, failure: { code, message } }
    notify(terminal); return { job: terminal }
  } finally {
    if (staging) await rm(staging, { recursive: true, force: true, maxRetries: 3 }).catch((e) => console.error('Could not clean Blender export staging:', msgOf(e)))
  }
}
