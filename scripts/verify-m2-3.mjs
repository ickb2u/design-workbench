import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { once } from 'node:events'
import { appendFile, mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { setTimeout as sleep } from 'node:timers/promises'
import { deflateSync } from 'node:zlib'
import { build } from 'esbuild'

const root = fileURLToPath(new URL('..', import.meta.url))
const temp = await mkdtemp(join(tmpdir(), 'workbench-m2-3-'))
const scriptPath = join(root, 'scripts/blender_build_scene.py')
const profile = {
  profileId: 'm2-3', version: '1', width: 640, height: 360, pixelAspectRatio: 1,
  imageOrigin: 'top-left', pixelCenter: 'half-pixel', occlusion: 'opaque-with-openings'
}
const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex')

function camera(cameraId, x, yaw = 0) {
  const q = Math.SQRT1_2
  const c = Math.cos(yaw / 2)
  const s = Math.sin(yaw / 2)
  return {
    cameraId, cameraRevision: 2, positionMm: [x, 0, 1450],
    orientationXyzw: [q * c, q * s, q * s, q * c], projection: 'perspective',
    verticalFovDeg: 55, nearMm: 100, farMm: 16000
  }
}

function makeScene(assetId) {
  return {
    schemaVersion: 1, sceneId: 'm2-3-asymmetric', revision: 1,
    source: { assetId, calibrationRevision: 0 },
    coordinates: { unit: 'mm', handedness: 'right', plane: 'XY', up: '+Z', origin: 'local' },
    level: { levelId: 'ground', elevationMm: 0 },
    vertices: [['a', -3000, 4000], ['t', -1450, 4000], ['b', 2900, 4000], ['c', 2900, 6500], ['d', -1450, 5650]]
      .map(([vertexId, xMm, yMm]) => ({ vertexId, xMm, yMm })),
    walls: [
      ['west', 'a', 't', 180, 2850], ['main-wall', 't', 'b', 180, 2850],
      ['l-return', 'b', 'c', 150, 2850], ['t-branch', 't', 'd', 130, 2600]
    ].map(([wallId, startVertexId, endVertexId, thicknessMm, heightMm]) =>
      ({ wallId, startVertexId, endVertexId, thicknessMm, heightMm })),
    openings: [{ openingId: 'main-window', wallId: 'main-wall', kind: 'window',
      startMm: 1500, endMm: 2200, bottomMm: 900, topMm: 2100 }],
    furnitureBoxes: [{ furnitureId: 'screen', name: 'Screen', positionMm: [1000, 1750, 1500],
      orientationXyzw: [0, 0, 0, 1], sizeMm: [710, 280, 2350] }],
    cameras: [camera('visible-camera', -200), camera('screened-camera', 1450, 0.08)]
  }
}

function dxf(unit) {
  const groups = [
    [0, 'SECTION'], [2, 'HEADER'], ...(unit === undefined ? [] : [[9, '$INSUNITS'], [70, unit]]), [0, 'ENDSEC'],
    [0, 'SECTION'], [2, 'TABLES'], [0, 'TABLE'], [2, 'LAYER'], [70, 1],
    [0, 'LAYER'], [2, 'DeclaredOnly'], [70, 0], [0, 'ENDTAB'], [0, 'ENDSEC'],
    [0, 'SECTION'], [2, 'ENTITIES'],
    [0, 'LINE'], [5, '10'], [8, 'Walls'], [10, 0], [20, 0], [11, 320], [21, 0],
    [0, 'LWPOLYLINE'], [5, '11'], [8, 'Partitions'], [90, 3], [70, 1],
    [10, 20], [20, 10], [10, 200], [20, 10], [10, 200], [20, 100], [42, 0.5],
    [0, 'INSERT'], [5, '12'], [8, 'Furniture'], [2, 'Chair'],
    [0, 'ARC'], [8, 'Curves'], [0, 'SPLINE'], [8, 'Curves'], [0, 'XREF'], [8, 'External'],
    [0, 'LINE'], [67, 1], [8, 'Paper'], [10, 0], [20, 0], [11, 20], [21, 0],
    [0, 'ENDSEC'], [0, 'EOF']
  ]
  return groups.flat().join('\r\n') + '\r\n'
}

async function verifyDxf(api, workspace, session) {
  const parsed = api.parseDxfModelSpace(dxf(5), 'dxf-fixture')
  assert.equal(parsed.units, 'cm')
  assert.deepEqual(new Set(parsed.layers), new Set(['DeclaredOnly', 'Walls', 'Partitions', 'Furniture', 'Curves', 'External', 'Paper']))
  assert.equal(parsed.segments.length, 3)
  assert.deepEqual(parsed.segments.map(({ entityType }) => entityType), ['LINE', 'LWPOLYLINE', 'LWPOLYLINE'])
  assert.ok(parsed.diagnostics.some(({ code, entityType }) => code === 'unsupported-entity' && entityType === 'INSERT'))
  assert.ok(parsed.diagnostics.some(({ code, entityType }) => code === 'external-reference' && entityType === 'XREF'))
  assert.ok(parsed.diagnostics.some(({ code }) => code === 'curved-segment'))
  const proposals = api.filterDxfWallProposals(parsed, ['walls'])
  assert.deepEqual(proposals.map(({ sourceSegment }) => sourceSegment), [[[0, 0], [320, 0]]])
  assert.equal(api.filterDxfWallProposals(parsed, ['Partitions'], 2).length, 2)
  assert.equal(api.filterDxfWallProposals(parsed, [], 0).length, 0)
  assert.equal(api.parseDxfModelSpace(dxf(), 'unitless').units, 'unitless')
  assert.throws(() => api.parseDxfModelSpace('0\nSECTION\n2\nENTITIES\n', 'bad-dxf'), /DXF/)

  const sourcePath = join(temp, 'floor plan.dxf')
  await writeFile(sourcePath, dxf(5))
  const result = await workspace.importDxf(sourcePath, session)
  assert.equal(result.plan.calibration.status, 'confirmed')
  assert.deepEqual(result.plan.calibration.sourceToWorld, [10, 0, 0, 10, 0, 0])
  assert.equal(result.plan.sourceSha256, sha256(dxf(5)))
  for (const proposal of result.parsed.proposals) api.validateWallProposal(proposal, result.plan)
  assert.deepEqual(await workspace.readPlanAsset(result.asset.planAssetRef, session), result.plan)
  await writeFile(sourcePath, dxf())
  const unitless = await workspace.importDxf(sourcePath, session)
  assert.equal(unitless.plan.calibration.status, 'uncalibrated')
  await workspace.savePlanAsset({
    ...unitless.plan,
    calibration: { revision: 1, status: 'confirmed', sourceToWorld: [2, 0, 0, 2, 0, 0],
      basis: { type: 'two-point', sourcePoints: [[0, 0], [100, 0]], distanceMm: 200 } }
  }, session)
  await writeFile(sourcePath, '0\nSECTION\n')
  await assert.rejects(workspace.importDxf(sourcePath, session), /DXF/)
  assert.equal((await workspace.getSnapshot(session)).assets.length, 2)
  assert.equal((await readdir(join(session.projectDir, 'floorplans'))).length, 2)
  console.log('✓ DXF 模型空间直段、图层筛选、诊断、单位和两点标定，损坏文件无残留')
  return result.plan.assetId
}

function verifyDiff(api, prev, next) {
  const byCamera = prev.cameras.map((spec) => {
    const diff = api.computeCameraImpactDiff(prev, next, spec, profile)
    const changed = diff.components.find(({ entityId }) => entityId === 'main-window')
    assert.equal(diff.prevSceneRevision, prev.revision)
    assert.equal(diff.nextSceneRevision, next.revision)
    assert.equal(diff.cameraRevision, spec.cameraRevision)
    assert.ok(changed?.summary && diff.summary)
    return changed
  })
  const [visible, screened] = byCamera
  assert.equal(visible.status, 'visible-changed')
  assert.ok(visible.changedPixelCount > 100)
  const { x, y, width, height } = visible.changedBBoxPx
  assert.ok(x >= 0 && y >= 0 && x + width <= profile.width && y + height <= profile.height)
  assert.ok(visible.changedPixelCount <= width * height)
  assert.equal(screened.status, 'occluded')
  assert.equal(screened.changedPixelCount, 0)
  assert.equal(screened.changedBBoxPx, null)
  const offscreen = api.computeCameraImpactDiff(prev, next, camera('offscreen', 20000), profile)
  assert.equal(offscreen.components.find(({ entityId }) => entityId === 'main-window').status, 'out-of-frame')
  const slight = structuredClone(next)
  slight.openings[0].startMm = prev.openings[0].startMm + 0.001
  slight.openings[0].endMm = prev.openings[0].endMm + 0.001
  const uncertain = api.computeCameraImpactDiff(prev, slight, prev.cameras[0], profile)
  assert.equal(uncertain.components.find(({ entityId }) => entityId === 'main-window').status, 'undetermined')
  assert.deepEqual(api.computeCameraImpactDiff(prev, prev, prev.cameras[0], profile).components, [])
  console.log(`✓ 主窗横移 300 mm，${visible.changedPixelCount} 个像素变化，包围框 ${JSON.stringify(visible.changedBBoxPx)}，另一机位遮挡，另测出画和证据不足`)
}

function onePixelPng(depth) {
  const chunk = (type, bytes) => {
    const name = Buffer.from(type)
    const size = Buffer.alloc(4)
    size.writeUInt32BE(bytes.length)
    let crc = 0xffffffff
    for (const byte of Buffer.concat([name, bytes])) {
      crc ^= byte
      for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0)
    }
    const checksum = Buffer.alloc(4)
    checksum.writeUInt32BE((crc ^ 0xffffffff) >>> 0)
    return Buffer.concat([size, name, bytes, checksum])
  }
  const header = Buffer.alloc(13)
  header.writeUInt32BE(1, 0)
  header.writeUInt32BE(1, 4)
  header[8] = depth ? 16 : 8
  header[9] = depth ? 0 : 2
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', header),
    chunk('IDAT', deflateSync(Buffer.from(depth ? [0, 0x0f, 0x46] : [0, 180, 180, 180]))),
    chunk('IEND', Buffer.alloc(0))
  ])
}

async function saveLightweightBundles(api, workspace, session, scene) {
  const refs = []
  for (const { cameraId, cameraRevision } of scene.cameras) {
    const bytes = [onePixelPng(false), onePixelPng(true)]
    const channels = ['rgb', 'depth'].map((type, i) => ({
      type, encoding: i ? 'linear-mm-gray16-png' : 'srgb-png', width: 1, height: 1,
      assetId: `${cameraId}-${type}`, sha256: sha256(bytes[i])
    }))
    const bundle = {
      schemaVersion: 1, projectId: session.projectId, sceneId: scene.sceneId, sceneRevision: scene.revision,
      bundleId: `bundle-${cameraId}`, cameraId, cameraRevision,
      renderProfile: { ...profile, width: 1, height: 1 }, compilerVersion: api.GEOMETRY_COMPILER_VERSION,
      backend: { id: 'lightweight', version: '1' }, channels
    }
    refs.push(await workspace.saveRenderBundle(bundle, channels.map(({ assetId }, i) => ({ assetId, bytes: bytes[i] })), session))
  }
  return refs
}

async function verifyMagpie({ ModelGateway }) {
  const received = []
  const server = createServer(async (req, res) => {
    const chunks = []
    for await (const chunk of req) chunks.push(chunk)
    const body = JSON.parse(Buffer.concat(chunks))
    received.push({ url: req.url, method: req.method, headers: req.headers, body })
    const write = (status, data) => res.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(data))
    if (body.prompt === 'timeout') {
      res.writeHead(200, { 'Content-Type': 'application/json' }).write('{"data":')
      return
    }
    if (body.prompt === 'reject') return write(429, { error: { message: 'fixture quota exhausted' } })
    if (body.prompt === 'bad image') return write(200, { data: [{ url: 'javascript:alert(1)' }] })
    write(200, { data: [{ b64_json: 'aW1hZ2U=' }, { url: 'https://example.test/image.png' }] })
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const endpoint = `http://127.0.0.1:${server.address().port}/v1/`
  try {
    const gateway = new ModelGateway(undefined, 700)
    assert.equal(gateway.getConfig().mode, 'mock')
    gateway.updateConfig({ gptPoolEndpoint: endpoint })
    const request = { prompt: 'sunlit studio', count: 2, ratio: '16:9', model: 'Nano Banana 2 / GPT Image', nodeType: 'render' }
    const mock = await gateway.generateImages(request)
    assert.equal(mock.simulationStatus, 'simulated')
    assert.equal(received.length, 0)
    assert.equal((await gateway.testMagpieImage('one image')).status, 'succeeded')
    gateway.updateConfig({ mode: 'live' })
    const result = await gateway.generateImages(request)
    assert.equal(result.simulationStatus, 'live')
    assert.deepEqual(result.images.map(({ url }) => url), ['data:image/png;base64,aW1hZ2U=', 'https://example.test/image.png'])
    assert.equal(received[1].url, '/v1/images/generations')
    assert.equal(received[1].method, 'POST')
    assert.equal(received[1].headers.authorization, 'Bearer magpie')
    assert.equal(received[1].headers['x-openai-actor-authorization'], 'magpie')
    assert.deepEqual(received[1].body, { model: 'gptfree-pool/gpt-image-2', prompt: request.prompt, n: 2, size: '16:9' })
    await assert.rejects(gateway.generateImages({ ...request, prompt: 'reject' }), /HTTP 429.*fixture quota exhausted/)
    assert.match((await gateway.testMagpieImage('bad image')).error, /invalid image/)
    assert.match((await gateway.testMagpieImage('timeout')).error, /timed out/)
  } finally {
    server.closeAllConnections()
    await new Promise((resolve) => server.close(resolve))
  }
  console.log('✓ Magpie mock 隔离，live 请求头和响应，HTTP 错误及响应体超时')
}

async function verifyBlenderFailures(api, scene) {
  const outputDir = join(temp, 'failed-exports')
  const absent = [join(temp, 'missing-blender')]
  const probed = await api.probeBlender({ executableCandidates: absent })
  assert.equal(probed.available, false)
  assert.equal(probed.reason, 'blender-not-found')
  const failedCli = join(temp, 'blender-failed')
  const stalledCli = join(temp, 'blender-stalled')
  const emptyCli = join(temp, 'blender-empty')
  for (const [path, run] of [
    [failedCli, 'console.error("fixture build failed"); process.exitCode = 1'],
    [stalledCli, 'setInterval(() => {}, 1000)'],
    [emptyCli, 'process.exitCode = 0']
  ]) {
    await writeFile(path, `#!/usr/bin/env node\nif (process.argv.includes("--version")) console.log("Blender 5.2.1 LTS"); else { ${run} }\n`, { mode: 0o755 })
  }
  const options = { scriptPath, projectId: 'fixture-project', sessionId: 1, outputDir, timeoutMs: 400 }
  for (const [candidates, code] of [
    [absent, 'blender-not-found'],
    [[failedCli], 'blender-exit'],
    [[stalledCli], 'blender-timeout'],
    [[emptyCli], 'blender-invalid-artifact']
  ]) {
    const statuses = []
    const report = await api.exportBlender(scene, {
      ...options, executableCandidates: candidates, onJobStatus: (job) => statuses.push(job.status)
    })
    api.validateExportJob(report.job)
    assert.equal(report.job.status, 'failed')
    assert.equal(report.job.failure.code, code, JSON.stringify(report.job))
    assert.equal(statuses.at(0), 'queued')
    assert.equal(statuses.at(-1), 'failed')
    if (candidates !== absent) assert.ok(statuses.includes('running'))
    assert.equal('manifest' in report, false)
  }
  const controller = new AbortController()
  const cancelled = await api.exportBlender(scene, {
    ...options, executableCandidates: [stalledCli], signal: controller.signal,
    onJobStatus: (job) => { if (job.status === 'running') setTimeout(() => controller.abort('fixture cancel'), 40) }
  })
  api.validateExportJob(cancelled.job)
  assert.equal(cancelled.job.status, 'cancelled')
  await mkdir(outputDir, { recursive: true })
  assert.deepEqual(await readdir(outputDir), [])
  console.log('✓ Blender 缺失、非零退出、超时、无效产物及取消均返回作业状态，无半成品发布')
  return stalledCli
}

async function verifyWorkspaceCancellation(api, executable) {
  const folder = join(temp, 'cancel-workspace')
  const workspace = new api.WorkspaceManager(folder, { scriptPath, executableCandidates: [executable], timeoutMs: 8000 })
  const session = await workspace.getInfo()
  const input = join(temp, 'cancel-fixture.dxf')
  await writeFile(input, dxf(4))
  const asset = await workspace.importDxf(input, session)
  const scene = makeScene(asset.plan.assetId)
  scene.rooms = undefined
  scene.level.elevationMm = -0
  await workspace.saveScene(scene, session)
  const changed = structuredClone(scene)
  changed.openings[0].endMm += 50
  await assert.rejects(workspace.exportBlender(changed, session), /saved revision/)
  async function runningJob() {
    for (let i = 0; i < 120; i++) {
      const job = (await workspace.listBlenderJobs(session)).find(({ status }) => status === 'running')
      if (job) return job
      await sleep(20)
    }
    throw new Error('No running Blender job')
  }
  const pending = workspace.exportBlender(scene, session)
  const job = await runningJob()
  assert.equal(await workspace.cancelBlenderExport(job.jobId, session), true)
  assert.equal((await pending).job.status, 'cancelled')
  assert.equal(await workspace.cancelBlenderExport(job.jobId, session), false)
  const switching = workspace.exportBlender(scene, session)
  await runningJob()
  const next = await workspace.selectProjectDir(join(temp, 'switched-project'), session)
  assert.equal((await switching).job.status, 'cancelled')
  assert.deepEqual(await workspace.listBlenderJobs(next.project), [])
  await assert.rejects(workspace.listBlenderJobs(session), /Stale project session/)
  const exportDir = join(folder, 'models3d', 'blender')
  await mkdir(exportDir, { recursive: true })
  assert.deepEqual(await readdir(exportDir), [])
  console.log('✓ Blender 后台作业可显式取消，切换项目取消旧会话并隔离状态')
}

async function verifyAtomicPublication(api, scene) {
  const executable = join(temp, 'blender-valid-fixture')
  const outputDir = join(temp, 'successful-exports')
  await writeFile(executable, `#!/usr/bin/env node
const assert = require('node:assert/strict')
const { readFileSync, writeFileSync } = require('node:fs')
const { join } = require('node:path')
const { createHash } = require('node:crypto')
if (process.argv[2] === '--version') {
  console.log('Blender 99.0.0 fixture')
  process.exit(0)
}
const args = process.argv.slice(2)
assert.deepEqual(args.slice(0, 5), ['--background', '--factory-startup', '--disable-autoexec', '--python-exit-code', '1'])
const [input, output] = args.slice(args.indexOf('--') + 1)
const { scene, geometry, manifest } = JSON.parse(readFileSync(input, 'utf8'))
const ids = [...new Set(geometry.triangles.map(({ entityId }) => entityId))]
const extras = (entityId) => ({ entityId, sceneId: scene.sceneId, revision: scene.revision })
const nodes = ids.map((entityId, mesh) => ({ mesh, extras: extras(entityId) }))
const { width, height } = manifest.request.renderProfile
const cameras = scene.cameras.map((spec, camera) => {
  const [px, py, pz] = spec.positionMm
  const [x, y, z, w] = spec.orientationXyzw
  nodes.push({
    camera, translation: [px / 1000, pz / 1000, -py / 1000],
    rotation: [x - w, y + z, z - y, w + x].map((v) => v * Math.SQRT1_2),
    extras: { ...extras(spec.cameraId), cameraRevision: spec.cameraRevision }
  })
  return { type: 'perspective', perspective: { aspectRatio: width / height, yfov: spec.verticalFovDeg * Math.PI / 180,
    znear: spec.nearMm / 1000, zfar: spec.farMm / 1000 } }
})
const json = Buffer.from(JSON.stringify({
  asset: { version: '2.0' }, nodes, cameras, meshes: ids.map(() => ({ primitives: [{}] }))
}))
const padding = Buffer.alloc((4 - json.length % 4) % 4, 0x20)
const header = Buffer.alloc(20)
header.write('glTF', 0)
header.writeUInt32LE(2, 4)
header.writeUInt32LE(20 + json.length + padding.length, 8)
header.writeUInt32LE(json.length + padding.length, 12)
header.write('JSON', 16)
const artifacts = { blend: Buffer.from('BLENDER17-01v0500fixture'), glb: Buffer.concat([header, json, padding]) }
manifest.artifacts = Object.entries(artifacts).map(([kind, bytes]) => {
  writeFileSync(join(output, 'scene.' + kind), bytes)
  return { kind, assetId: kind + '-' + manifest.jobId, sha256: createHash('sha256').update(bytes).digest('hex'), sizeBytes: bytes.length }
})
writeFileSync(join(output, 'manifest.json'), JSON.stringify(manifest))
`, { mode: 0o755 })
  const statuses = []
  const options = { scriptPath, projectId: 'fixture-project', sessionId: 1, outputDir, executableCandidates: [executable] }
  const first = await api.exportBlender(scene, {
    ...options, onJobStatus: (job) => statuses.push(job.status),
    beforePublish: async (commit) => {
      const entries = await readdir(outputDir)
      assert.equal(entries.length, 1)
      assert.ok(entries[0].startsWith('.blender-'))
      await commit()
    }
  })
  assert.equal(first.job.status, 'succeeded', JSON.stringify(first.job))
  assert.deepEqual(statuses, ['queued', 'running', 'succeeded'])
  assert.deepEqual((await readdir(first.directory)).sort(), ['manifest.json', 'scene.blend', 'scene.glb'])
  const reused = await api.exportBlender(scene, options)
  assert.equal(reused.reused, true)
  assert.equal(reused.directory, first.directory)
  assert.equal(reused.job.manifestId, first.job.manifestId)
  await appendFile(first.paths.blend, 'modified')
  const fresh = await api.exportBlender(scene, options)
  assert.equal(fresh.job.status, 'succeeded', JSON.stringify(fresh.job))
  assert.notEqual(fresh.directory, first.directory)
  const declinedDir = join(temp, 'declined-exports')
  const declined = await api.exportBlender(scene, { ...options, outputDir: declinedDir, beforePublish: async () => {} })
  assert.equal(declined.job.status, 'cancelled')
  assert.deepEqual(await readdir(declinedDir), [])
  assert.equal((await readdir(outputDir)).length, 2)
  console.log('✓ Blender 替身验证原子发布、清单复用、修改后重新导出及拒绝发布')
}

const inspectBlender = String.raw`
import bpy
import json
import math
import sys
from mathutils import Vector
from mathutils.bvhtree import BVHTree
from bpy_extras.object_utils import world_to_camera_view

with open(sys.argv[sys.argv.index("--") + 1], encoding="utf-8") as stream:
    inputs = json.load(stream)
scene = bpy.context.scene
editable = bpy.data.collections["Collection_EditableScene"]
proxy = bpy.data.collections["Collection_RenderProxy"]
default_view = bpy.context.view_layer

def layer_has(view, collection):
    def find(layer):
        if layer.collection == collection:
            return not layer.exclude
        return any(find(child) for child in layer.children)
    return find(view.layer_collection)

assert layer_has(default_view, editable) and not layer_has(default_view, proxy)
validation, = [view for view in scene.view_layers if layer_has(view, proxy) and not layer_has(view, editable)]
assert scene.camera is not None
cameras = {ob["entityId"]: ob for ob in scene.objects if ob.type == "CAMERA"}
assert set(cameras) == set(inputs["projections"])
for camera_id, checks in inputs["projections"].items():
    camera = cameras[camera_id]
    assert all(camera.lock_location) and all(camera.lock_rotation) and all(camera.lock_scale)
    for position, expected in checks:
        uv = world_to_camera_view(scene, camera, Vector(position))
        pixel = (uv.x * 640, (1 - uv.y) * 360)
        assert math.dist(pixel, expected) <= 1, (camera_id, pixel, expected)

for ob in scene.objects:
    assert ob["sceneId"] == inputs["sceneId"] and ob["revision"] == inputs["revision"] and ob["entityId"]

wall, = [ob for ob in editable.objects if ob.get("entityId") == "main-wall"]
wall_proxy, = [ob for ob in proxy.objects if ob.get("entityId") == "main-wall"]
cutter, = [ob for ob in editable.objects if ob.get("entityId") == "main-window"]
modifier, = wall.modifiers
assert modifier.type == "BOOLEAN" and modifier.operation == "DIFFERENCE" and modifier.object == cutter
assert cutter.hide_render

def depth_at(obj, x):
    depsgraph = bpy.context.evaluated_depsgraph_get()
    inverse = obj.matrix_world.inverted()
    origin = inverse @ Vector((x, 0, 1.5))
    direction = inverse.to_3x3() @ Vector((0, 1, 0))
    position, *_ = BVHTree.FromObject(obj, depsgraph).ray_cast(origin, direction)
    return None if position is None else (obj.matrix_world @ position).y

assert depth_at(wall, .45) is None
assert abs(depth_at(wall, .15) - 3.91) <= .002
bpy.context.window.view_layer = validation
assert depth_at(wall_proxy, .45) is None
assert abs(depth_at(wall_proxy, .15) - 3.91) <= .002
bpy.context.window.view_layer = default_view

cutter.location.x += .3
bpy.context.view_layer.update()
assert abs(depth_at(wall, .45) - 3.91) <= .002
assert depth_at(wall, .95) is None
bpy.ops.wm.save_as_mainfile(filepath=inputs["edited"])
bpy.ops.wm.open_mainfile(filepath=inputs["edited"], load_ui=True)
wall, = [ob for ob in bpy.data.collections["Collection_EditableScene"].objects if ob.get("entityId") == "main-wall"]
assert abs(depth_at(wall, .45) - 3.91) <= .002
assert depth_at(wall, .95) is None

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=inputs["glb"])
meshes = [ob for ob in bpy.context.scene.objects if ob.type == "MESH"]
mesh_ids = [ob.get("entityId") for ob in meshes]
assert sorted(mesh_ids) == sorted(inputs["meshIds"]), mesh_ids
world_bounds = [ob.matrix_world @ Vector(corner) for ob in meshes for corner in ob.bound_box]
for axis in range(3):
    assert abs(min(c[axis] for c in world_bounds) - inputs["bounds"][0][axis]) < 0.002
    assert abs(max(c[axis] for c in world_bounds) - inputs["bounds"][1][axis]) < 0.002
imported_cameras = [ob for ob in bpy.context.scene.objects if ob.type == "CAMERA"]
assert len(imported_cameras) == len(inputs["projections"])
for ob in imported_cameras:
    spec = inputs["cameras"][ob["entityId"]]
    assert math.dist(ob.matrix_world.translation, spec["position"]) < .002
    direction = ob.matrix_world.to_quaternion() @ Vector((0, 0, -1))
    assert math.dist(direction, spec["forward"]) < .0001
`

async function verifyRealBlender(api, workspace, session, scene, historicalScene) {
  const probe = await api.probeBlender()
  const result = await workspace.exportBlender(scene, session)
  api.validateExportJob(result.job)
  async function assertNoPublication() {
    const outputDir = join(session.projectDir, 'models3d', 'blender')
    await mkdir(outputDir, { recursive: true })
    assert.deepEqual(await readdir(outputDir), [])
    assert.deepEqual((await workspace.listBlenderJobs(session)).map(({ status }) => status), ['failed'])
    assert.deepEqual((await workspace.getSnapshot(session)).renderBundles.map(({ status }) => status), ['stale', 'stale'])
  }
  if (!probe.available) {
    assert.equal(result.job.status, 'failed')
    assert.equal(result.job.failure.code, probe.reason)
    await assertNoPublication()
    console.log(`✓ Blender 实机降级 · ${probe.reason} · ${probe.message}`)
    return
  }
  if (result.job.status === 'failed' && result.job.failure.code === 'blender-exit') {
    const started = spawnSync(probe.executablePath, [
      '--background', '--factory-startup', '--disable-autoexec',
      '--python-exit-code', '1', '--python-expr', 'print("M2_3_BLENDER_STARTUP_OK")'
    ], { encoding: 'utf8', timeout: 15_000 })
    const exit = started.status ?? started.signal
    if (!started.error && exit && !started.stdout.includes('M2_3_BLENDER_STARTUP_OK') &&
        result.job.failure.message.startsWith(`Blender exited with ${exit}`)) {
      await assertNoPublication()
      console.log(`✓ Blender 实机降级 · ${probe.version} · ${probe.platform}/${probe.arch} · ${exit}（独立启动也在执行 Python 前失败）`)
      return
    }
  }
  assert.equal(result.job.status, 'succeeded', JSON.stringify(result.job))
  assert.equal(result.disposition, 'current')
  api.validateArtifactManifest(result.manifest)
  assert.equal(result.manifest.request.sceneRevision, scene.revision)
  assert.equal(result.manifest.request.cameraRevision, scene.cameras[0].cameraRevision)
  assert.equal(result.job.manifestId, result.manifest.manifestId)
  assert.deepEqual((await workspace.listBlenderJobs(session)).map(({ status }) => status), ['succeeded'])
  assert.deepEqual(JSON.parse(await readFile(result.paths.manifest, 'utf8')), result.manifest)
  for (const artifact of result.manifest.artifacts) {
    const bytes = await readFile(result.paths[artifact.kind])
    assert.equal(bytes.length, artifact.sizeBytes)
    assert.equal(sha256(bytes), artifact.sha256)
  }
  const compiled = api.compileFloorplanScene(scene)
  const meshIds = [...new Set(compiled.triangles.map(({ entityId }) => entityId))]
  const points = compiled.triangles.flatMap(({ verticesMm }) => verticesMm)
  const bounds = [Math.min, Math.max].map((aggregate) => [0, 1, 2].map((axis) =>
    aggregate(...points.map((point) => point[axis])) / 1000))
  const projections = Object.fromEntries(scene.cameras.map((spec) => [
    spec.cameraId, [[350, 3910, 900], [1050, 4090, 2100], [2825, 6500, 2850]]
      .map((point) => [point.map((mm) => mm / 1000), api.projectWorldToPixel(point, spec, profile).pixelCenter])
  ]))
  const inputs = {
    sceneId: scene.sceneId, revision: scene.revision, glb: result.paths.glb,
    edited: join(temp, 'window moved.blend'), bounds, meshIds, projections,
    cameras: Object.fromEntries(scene.cameras.map((spec) => [spec.cameraId, {
      position: spec.positionMm.map((mm) => mm / 1000),
      forward: api.quaternionAxes(spec.orientationXyzw)[2].map((v) => -v)
    }]))
  }
  const inspection = join(temp, 'check_artifacts.py')
  const inputPath = join(temp, 'inspect.json')
  await writeFile(inspection, inspectBlender)
  await writeFile(inputPath, JSON.stringify(inputs))
  const checked = spawnSync(probe.executablePath, [
    '--background', '--factory-startup', '--disable-autoexec', result.paths.blend,
    '--python-exit-code', '1', '--python', inspection, '--', inputPath
  ], { encoding: 'utf8', timeout: 90_000 })
  assert.equal(checked.status, 0, `${checked.error ?? ''}\n${checked.stdout}\n${checked.stderr}`)
  const reuse = await workspace.exportBlender(scene, session)
  assert.equal(reuse.reused, true)
  assert.equal(reuse.directory, result.directory)
  const old = await workspace.exportBlender(historicalScene, session)
  assert.equal(old.job.status, 'succeeded', JSON.stringify(old.job))
  assert.equal(old.disposition, 'historical')
  assert.notEqual(old.directory, result.directory)
  console.log(`✓ Blender ${probe.version} · ${probe.platform}/${probe.arch} · 双集合与相机、≤1 px 投影、≤2 mm 深度、Cutter 修改重开、GLB 米制与单套几何、缓存和历史修订`)
  console.log(`  ${result.manifest.artifacts.map(({ kind, sizeBytes }) => `${kind} ${sizeBytes} B`).join(' · ')}`)
}

try {
  const entry = join(temp, 'entry.mjs')
  await build({
    absWorkingDir: root,
    stdin: {
      contents: [
        'src/shared/sceneContract.ts', 'src/shared/geometry/compiler.ts', 'src/shared/geometry/cameraMath.ts',
        'src/shared/geometry/diffImpact.ts', 'src/shared/geometry/dxfParser.ts', 'src/main/blender/headlessRunner.ts',
        'src/main/workspace.ts', 'src/main/gateway.ts'
      ].map((path) => `export * from "./${path}"`).join('\n'),
      resolveDir: root, loader: 'ts'
    },
    bundle: true, platform: 'node', format: 'esm', outfile: entry
  })
  const api = await import(pathToFileURL(entry).href)
  const workspace = new api.WorkspaceManager(join(temp, 'blender workspace'), { scriptPath })
  const session = await workspace.getInfo()
  const assetId = await verifyDxf(api, workspace, session)
  const prev = makeScene(assetId)
  const patch = {
    schemaVersion: 1, baseRevision: prev.revision,
    operations: [{ type: 'putOpening', opening: { ...prev.openings[0], startMm: 1800, endMm: 2500 } }]
  }
  const next = api.applyScenePatch(prev, patch)
  verifyDiff(api, prev, next)
  await workspace.saveScene(prev, session)
  const oldBundles = await saveLightweightBundles(api, workspace, session, prev)
  await workspace.commitScenePatch(prev.sceneId, patch, session)
  assert.deepEqual((await workspace.getSnapshot(session)).renderBundles.map(({ status }) => status), ['stale', 'stale'])
  for (const ref of oldBundles) {
    await assert.rejects(workspace.readRenderBundle(ref, session), /historical/)
    assert.equal((await workspace.readRenderBundle({ ...ref, allowHistorical: true }, session)).bundleId, ref.bundleId)
  }
  console.log('✓ 两个旧轻轨机位包均待更新，历史包可显式读取')
  const stalledCli = await verifyBlenderFailures(api, next)
  await verifyWorkspaceCancellation(api, stalledCli)
  await verifyAtomicPublication(api, next)
  await verifyRealBlender(api, workspace, session, next, prev)
  await verifyMagpie(api)
} finally {
  await rm(temp, { recursive: true, force: true })
}
