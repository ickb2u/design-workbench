import { spawn } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { constants, createReadStream, existsSync } from 'node:fs'
import { access, lstat, mkdir, mkdtemp, open, readFile, readdir, realpath, rename, rm, writeFile } from 'node:fs/promises'
import { delimiter, isAbsolute, join, resolve } from 'node:path'
import type { BlenderExportResult, BlenderProbeResult } from '../../shared/bridgeApi'
import {
  compileFloorplanScene, GEOMETRY_COMPILER_VERSION, quaternionAxes, toThreeGlTFPosition, type CompiledSceneGeometry
} from '../../shared/geometry/compiler'
import {
  validateArtifactManifest, validateExportJob, validateFloorplanSceneIR, validateRenderProfile,
  type ArtifactManifest, type CameraSpec, type ExportJob, type ExportSpec, type FloorplanSceneIR,
  type QuaternionXyzw, type RenderProfile
} from '../../shared/sceneContract'

const APP_BLENDER = '/Applications/Blender.app/Contents/MacOS/Blender'
const PROBE_TIMEOUT_MS = 5_000
const EXPORT_TIMEOUT_MS = 120_000
const LOG_LIMIT = 16_384
const BLENDER_PROFILE: RenderProfile = {
  profileId: 'studio-whitebox-16x9', version: '1.0.0', width: 640, height: 360,
  pixelAspectRatio: 1, imageOrigin: 'top-left', pixelCenter: 'half-pixel', occlusion: 'opaque-with-openings'
}
const FORMATS: ExportSpec['formats'] = ['blend', 'glb']

export interface BlenderRunnerOptions {
  signal?: AbortSignal
  /** Candidate executables, in preference order. Omit to use local installation discovery. */
  executableCandidates?: readonly string[]
  probeTimeoutMs?: number
}

export interface BlenderExportOptions extends BlenderRunnerOptions {
  projectId: string
  sessionId: number
  outputDir: string
  scriptPath: string
  timeoutMs?: number
  renderProfile?: RenderProfile
  onJobStatus?: (job: ExportJob) => void
  beforePublish?: (commit: () => Promise<void>) => Promise<void>
}

class BlenderError extends Error {
  constructor(readonly code: string, message: string) {
    super(message)
  }
}

const messageOf = (error: unknown): string => error instanceof Error ? error.message : String(error)

function checkCancelled(signal?: AbortSignal): void {
  if (signal?.aborted) {
    const reason = signal.reason
    const message = reason === undefined ? '' : messageOf(reason).trim()
    throw new BlenderError('blender-cancelled', message || 'Blender export cancelled')
  }
}

function runCli(executable: string, args: readonly string[], timeoutMs: number, signal?: AbortSignal): Promise<string> {
  checkCancelled(signal)
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 2_147_483_647) {
    throw new Error('Invalid Blender CLI timeout')
  }
  return new Promise((resolve, reject) => {
    const useProcessGroup = process.platform !== 'win32'
    const child = spawn(executable, args, { stdio: ['ignore', 'pipe', 'pipe'], detached: useProcessGroup, windowsHide: true })
    let stdout = ''
    let stderr = ''
    let failure: BlenderError | undefined
    let killTimer: NodeJS.Timeout | undefined

    function kill(killSignal: NodeJS.Signals): void {
      if (child.pid === undefined) return
      try {
        if (useProcessGroup) process.kill(-child.pid, killSignal)
        else child.kill(killSignal)
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ESRCH') child.kill(killSignal)
      }
    }

    function stop(error: BlenderError): void {
      if (failure) return
      failure = error
      kill('SIGTERM')
      killTimer = setTimeout(() => kill('SIGKILL'), 250)
    }

    function abort(): void {
      try { checkCancelled(signal) } catch (error) { stop(error as BlenderError) }
    }

    const timer = setTimeout(() => stop(new BlenderError('blender-timeout', `Blender timed out after ${timeoutMs} ms`)), timeoutMs)
    signal?.addEventListener('abort', abort, { once: true })
    if (signal?.aborted) abort()
    child.stdout.setEncoding('utf8').on('data', chunk => { stdout = (stdout + chunk).slice(-LOG_LIMIT) })
    child.stderr.setEncoding('utf8').on('data', chunk => { stderr = (stderr + chunk).slice(-LOG_LIMIT) })
    child.on('error', error => { failure ??= new BlenderError('blender-exit', messageOf(error)) })
    child.on('close', (code, exitSignal) => {
      clearTimeout(timer)
      clearTimeout(killTimer)
      signal?.removeEventListener('abort', abort)
      if (failure) reject(failure)
      else if (code === 0) resolve(stdout)
      else {
        const details = [stderr.trim(), stdout.trim()].filter(Boolean).join('\n').slice(-LOG_LIMIT)
        reject(new BlenderError('blender-exit', `Blender exited with ${code ?? exitSignal}${details ? `\n${details}` : ''}`))
      }
    })
  })
}

function defaultCandidates(): string[] {
  const name = process.platform === 'win32' ? 'blender.exe' : 'blender'
  const pathCandidates = (process.env.PATH ?? '').split(delimiter).filter(isAbsolute).map(directory => join(directory, name))
  return process.platform === 'darwin' ? [APP_BLENDER, ...pathCandidates] : pathCandidates
}

export async function probeBlender(options: BlenderRunnerOptions = {}): Promise<BlenderProbeResult> {
  const host = { platform: process.platform, arch: process.arch }
  let failure: Extract<BlenderProbeResult, { available: false }> | undefined
  try {
    const checked = new Set<string>()
    for (const candidate of options.executableCandidates ?? defaultCandidates()) {
      checkCancelled(options.signal)
      let executablePath: string
      try {
        executablePath = await realpath(resolve(candidate))
        if (!(await lstat(executablePath)).isFile() || checked.has(executablePath)) continue
        checked.add(executablePath)
        await access(executablePath, constants.X_OK)
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
          failure ??= { ...host, available: false, reason: 'blender-probe-failed', message: messageOf(error) }
        }
        continue
      }
      try {
        const output = await runCli(executablePath, ['--version'], options.probeTimeoutMs ?? PROBE_TIMEOUT_MS, options.signal)
        const version = /^Blender (\d+\.\d+[^\r\n]*)/m.exec(output)?.[1].trim()
        if (!version) throw new Error('The executable did not report a Blender version')
        return { ...host, available: true, executablePath, version }
      } catch (error) {
        if (error instanceof BlenderError && error.code === 'blender-cancelled') throw error
        const reason = error instanceof BlenderError && error.code === 'blender-timeout'
          ? 'blender-probe-timeout' : 'blender-probe-failed'
        failure ??= { ...host, available: false, reason, message: messageOf(error) }
      }
    }
    checkCancelled(options.signal)
    return failure ?? {
      ...host, available: false, reason: 'blender-not-found',
      message: 'No Blender executable found in the local installation or PATH'
    }
  } catch (error) {
    return { ...host, available: false, reason: 'blender-cancelled', message: messageOf(error) }
  }
}

function canonicalJson(value: unknown): string {
  return JSON.stringify(value, (_key, entry: unknown) => {
    if (entry === null || typeof entry !== 'object' || Array.isArray(entry)) return entry
    return Object.fromEntries(Object.keys(entry).sort().map(key => [key, (entry as Record<string, unknown>)[key]]))
  })
}

const sha256 = (data: string | Buffer): string => createHash('sha256').update(data).digest('hex')

function artifactPaths(directory: string): Extract<BlenderExportResult, { manifest: ArtifactManifest }>['paths'] {
  const obj = join(directory, 'scene.obj')
  const mtl = join(directory, 'scene.mtl')
  const fbx = join(directory, 'scene.fbx')
  const sketchupScript = join(directory, 'import_to_sketchup.rb')
  return {
    blend: join(directory, 'scene.blend'),
    glb: join(directory, 'scene.glb'),
    manifest: join(directory, 'manifest.json'),
    ...(existsSync(obj) ? { obj } : {}),
    ...(existsSync(mtl) ? { mtl } : {}),
    ...(existsSync(fbx) ? { fbx } : {}),
    ...(existsSync(sketchupScript) ? { sketchupScript } : {})
  }
}

interface GlbNode {
  mesh?: number
  camera?: number
  translation?: number[]
  rotation?: QuaternionXyzw
  extras?: { entityId?: string; sceneId?: string; revision?: number; cameraRevision?: number }
}

function matchesCameraPose(node: GlbNode, camera: CameraSpec): boolean {
  const expectedPosition = toThreeGlTFPosition(camera.positionMm)
  const position = node.translation ?? [0, 0, 0]
  if (position.length !== 3 || !expectedPosition.every((coordinate, i) => closeEnough(position[i], coordinate))) return false
  const quaternion = node.rotation ?? [0, 0, 0, 1]
  if (quaternion.length !== 4 || !closeEnough(Math.hypot(...quaternion), 1)) return false
  const axes = quaternionAxes(quaternion)
  return quaternionAxes(camera.orientationXyzw).every(([x, y, z], i) => {
    const [actualX, actualY, actualZ] = axes[i]
    return closeEnough(actualX, x) && closeEnough(actualY, z) && closeEnough(actualZ, -y)
  })
}

async function validateGlb(file: Awaited<ReturnType<typeof open>>, size: number, header: Buffer,
  scene: FloorplanSceneIR, geometry: CompiledSceneGeometry, profile: RenderProfile): Promise<void> {
  if (header.toString('ascii', 0, 4) !== 'glTF' || header.readUInt32LE(4) !== 2 || header.readUInt32LE(8) !== size ||
      header.toString('ascii', 16, 20) !== 'JSON') throw new Error('Invalid GLB header')
  const jsonSize = header.readUInt32LE(12)
  if (jsonSize < 4 || jsonSize % 4 !== 0 || jsonSize > size - 20) throw new Error('Invalid GLB JSON chunk length')
  const json = Buffer.alloc(jsonSize)
  if ((await file.read(json, 0, jsonSize, 20)).bytesRead !== jsonSize) throw new Error('Incomplete GLB JSON')
  const { asset, nodes, meshes, cameras } = JSON.parse(json.toString('utf8')) as {
    asset?: { version?: string }
    nodes?: GlbNode[]
    meshes?: Array<{ primitives?: unknown[] }>
    cameras?: Array<{ type: string; perspective?: { aspectRatio: number; yfov: number; znear: number; zfar: number } }>
  }
  const proxyIds = new Set(geometry.triangles.map(triangle => triangle.entityId))
  const cameraById = new Map(scene.cameras.map(camera => [camera.cameraId, camera]))
  if (asset?.version !== '2.0' || !nodes || (meshes?.length ?? 0) !== proxyIds.size || cameras?.length !== cameraById.size ||
      nodes.length !== proxyIds.size + cameraById.size) throw new Error('Unexpected GLB proxy contents')
  const meshIndices = new Set<number>()
  const cameraIndices = new Set<number>()
  for (const node of nodes) {
    const { mesh, camera, extras } = node
    if (!extras?.entityId || extras.sceneId !== scene.sceneId || extras.revision !== scene.revision) {
      throw new Error('Missing GLB entity or scene metadata')
    }
    if (mesh !== undefined && camera === undefined) {
      if (!Number.isInteger(mesh) || mesh < 0 || mesh >= (meshes?.length ?? 0) || meshIndices.has(mesh) ||
          !proxyIds.delete(extras.entityId) || !meshes?.[mesh]?.primitives?.length) {
        throw new Error('Unexpected, empty or duplicate GLB proxy mesh')
      }
      meshIndices.add(mesh)
      continue
    }
    if (camera === undefined || mesh !== undefined || cameraIndices.has(camera)) throw new Error('Unexpected GLB scene node')
    const spec = cameraById.get(extras.entityId)
    const { perspective, type } = cameras[camera] ?? {}
    if (!spec || spec.cameraRevision !== extras.cameraRevision || type !== 'perspective' || !perspective ||
        !matchesCameraPose(node, spec) ||
        !closeEnough(perspective.aspectRatio, profile.width / profile.height) ||
        !closeEnough(perspective.yfov, spec.verticalFovDeg * Math.PI / 180) ||
        !closeEnough(perspective.znear, spec.nearMm / 1000) ||
        !closeEnough(perspective.zfar, spec.farMm / 1000)) throw new Error('GLB camera differs from the locked IR')
    cameraIndices.add(camera)
    cameraById.delete(extras.entityId)
  }
}

const closeEnough = (actual: number, expected: number): boolean =>
  Math.abs(actual - expected) <= Math.max(1e-5, Math.abs(expected) * 1e-7)

async function verifyPackage(directory: string, spec: ExportSpec, scene: FloorplanSceneIR, geometry: CompiledSceneGeometry,
  signal: AbortSignal | undefined, newJobId?: string): Promise<ArtifactManifest> {
  try {
    checkCancelled(signal)
    const paths = artifactPaths(directory)
    if (!(await lstat(paths.manifest)).isFile()) throw new Error('Expected a regular manifest file')
    const manifest = validateArtifactManifest(JSON.parse(await readFile(paths.manifest, 'utf8')))
    if (manifest.specHash !== spec.specHash || canonicalJson(manifest.request) !== canonicalJson(spec.request) ||
        canonicalJson(manifest.formats) !== canonicalJson(spec.formats) || manifest.artifacts.length !== FORMATS.length ||
        (newJobId !== undefined && manifest.jobId !== newJobId)) throw new Error('Artifact manifest differs from the locked export')
    for (const kind of ['blend', 'glb'] as const) {
      const entry = manifest.artifacts.find(artifact => artifact.kind === kind)
      const stat = await lstat(paths[kind])
      if (!entry || !stat.isFile() || stat.size < 20 || stat.size !== entry.sizeBytes) throw new Error(`Invalid ${kind} size or type`)
      const handle = await open(paths[kind], newJobId ? 'r+' : 'r')
      try {
        const header = Buffer.alloc(20)
        if ((await handle.read(header, 0, header.length, 0)).bytesRead !== header.length) throw new Error(`Incomplete ${kind} header`)
        if (kind === 'blend' && header.toString('ascii', 0, 7) !== 'BLENDER') throw new Error('Invalid Blender file signature')
        if (kind === 'glb') await validateGlb(handle, stat.size, header, scene, geometry, spec.request.renderProfile)
        if (newJobId) await handle.sync()
      } finally {
        await handle.close()
      }
      const digest = createHash('sha256')
      for await (const chunk of createReadStream(paths[kind], { signal })) digest.update(chunk)
      if (digest.digest('hex') !== entry.sha256.toLowerCase()) throw new Error(`Invalid ${kind} checksum`)
    }
    if (newJobId) {
      const handle = await open(paths.manifest, 'r+')
      try { await handle.sync() } finally { await handle.close() }
    }
    return manifest
  } catch (error) {
    checkCancelled(signal)
    throw new BlenderError('blender-invalid-artifact', messageOf(error))
  }
}

export async function exportBlender(scene: FloorplanSceneIR, options: BlenderExportOptions): Promise<BlenderExportResult> {
  const snapshot = structuredClone(validateFloorplanSceneIR(scene))
  const primaryCamera = snapshot.cameras[0]
  if (!primaryCamera) throw new Error('A saved camera is required for Blender export')
  const renderProfile = structuredClone(validateRenderProfile(options.renderProfile ?? BLENDER_PROFILE))
  const scriptPath = resolve(options.scriptPath)
  const [probe, script] = await Promise.all([probeBlender(options), readFile(scriptPath).catch(() => undefined)])
  const request: ExportSpec['request'] = {
    schemaVersion: 1, projectId: options.projectId, sceneId: snapshot.sceneId, sceneRevision: snapshot.revision,
    cameraId: primaryCamera.cameraId, cameraRevision: primaryCamera.cameraRevision,
    renderProfile, compilerVersion: GEOMETRY_COMPILER_VERSION,
    backend: { id: 'blender-headless', version: probe.available ? probe.version : 'unavailable' },
    channels: []
  }
  const spec: ExportSpec = {
    request, formats: [...FORMATS],
    specHash: sha256(canonicalJson([request, FORMATS, snapshot, script && sha256(script), probe.platform, probe.arch]))
  }
  const job = { ...spec, schemaVersion: 1, jobId: randomUUID(), sessionId: options.sessionId } as const
  function notify(status: ExportJob): void { options.onJobStatus?.(structuredClone(status)) }
  notify(validateExportJob({ ...job, status: 'queued' }))
  let staging: string | undefined
  try {
    checkCancelled(options.signal)
    notify({ ...job, status: 'running' })
    if (!probe.available) throw new BlenderError(probe.reason, probe.message)
    if (!script) throw new Error(`The bundled Blender script is missing or unreadable: ${scriptPath}`)
    const geometry = compileFloorplanScene(snapshot)
    const outputDir = resolve(options.outputDir)
    await mkdir(outputDir, { recursive: true })
    if (!(await lstat(outputDir)).isDirectory()) throw new Error('Expected a Blender export directory')

    async function publish(commit: () => Promise<void>): Promise<void> {
      let committed = false
      async function commitIfActive(): Promise<void> {
        checkCancelled(options.signal)
        await commit()
        committed = true
      }
      if (options.beforePublish) await options.beforePublish(commitIfActive)
      else await commitIfActive()
      if (!committed) throw new BlenderError('blender-cancelled', 'The project closed before publishing the Blender export')
    }

    function success(directory: string, manifest: ArtifactManifest, reused = false): BlenderExportResult {
      const terminal = { ...job, status: 'succeeded', manifestId: manifest.manifestId } as const
      notify(terminal)
      return { job: terminal, manifest, directory, paths: artifactPaths(directory), ...(reused ? { reused: true } : {}) }
    }

    const prefix = `${spec.specHash}-`
    for (const entry of await readdir(outputDir, { withFileTypes: true })) {
      if (!entry.isDirectory() || !entry.name.startsWith(prefix)) continue
      const directory = join(outputDir, entry.name)
      const manifest = await verifyPackage(directory, spec, snapshot, geometry, options.signal).catch(error => {
        if (error instanceof BlenderError && error.code === 'blender-invalid-artifact') return undefined
        throw error
      })
      if (manifest) {
        await publish(async () => {})
        return success(directory, manifest, true)
      }
    }

    checkCancelled(options.signal)
    const stage = await mkdtemp(join(outputDir, '.blender-'))
    staging = stage
    const input = join(stage, 'input.json')
    const stagedScript = join(stage, 'blender_build_scene.py')
    const manifestSeed = { ...spec, schemaVersion: 1, manifestId: randomUUID(), jobId: job.jobId } as const
    await writeFile(input, JSON.stringify({ scene: snapshot, geometry, manifest: manifestSeed }), { flag: 'wx' })
    await writeFile(stagedScript, script, { flag: 'wx' })
    await runCli(probe.executablePath, [
      '--background', '--factory-startup', '--disable-autoexec', '--python-exit-code', '1',
      '--python', stagedScript, '--', input, stage
    ], options.timeoutMs ?? EXPORT_TIMEOUT_MS, options.signal)
    await rm(input)
    await rm(stagedScript)
    const manifest = await verifyPackage(stage, spec, snapshot, geometry, options.signal, job.jobId)
    const directory = join(outputDir, `${prefix}${job.jobId}`)
    await publish(async () => {
      await rename(stage, directory)
      staging = undefined
    })
    return success(directory, manifest)
  } catch (error) {
    const code = error instanceof BlenderError ? error.code : 'blender-export-failed'
    const message = messageOf(error)
    const terminal = options.signal?.aborted || code === 'blender-cancelled'
      ? { ...job, status: 'cancelled' as const, reason: message }
      : { ...job, status: 'failed' as const, failure: { code, message } }
    notify(terminal)
    return { job: terminal }
  } finally {
    if (staging) {
      await rm(staging, { recursive: true, force: true, maxRetries: 3 }).catch(error => {
        console.error('Could not clean Blender export staging:', messageOf(error))
      })
    }
  }
}
