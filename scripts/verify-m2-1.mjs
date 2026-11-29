import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdir, mkdtemp, open, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { deflateSync } from 'node:zlib'
import { build } from 'esbuild'

const root = fileURLToPath(new URL('..', import.meta.url))
const tempDir = await mkdtemp(join(tmpdir(), 'workbench-m2-1-'))

function sha256(bytes) {
  return createHash('sha256').update(bytes).digest('hex')
}

function pngChunk(type, data = Buffer.alloc(0)) {
  const chunk = Buffer.alloc(data.length + 12)
  chunk.writeUInt32BE(data.length)
  chunk.write(type, 4, 'ascii')
  data.copy(chunk, 8)
  let crc = 0xffffffff
  for (const byte of chunk.subarray(4, -4)) {
    crc ^= byte
    for (let bit = 0; bit < 8; bit++) {
      crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0)
    }
  }
  chunk.writeUInt32BE((crc ^ 0xffffffff) >>> 0, chunk.length - 4)
  return chunk
}

function makePng(bitDepth, colorType, scanlines) {
  const header = Buffer.alloc(13)
  header.writeUInt32BE(2, 0)
  header.writeUInt32BE(2, 4)
  header[8] = bitDepth
  header[9] = colorType
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk('IHDR', header),
    ...(colorType === 2 ? [pngChunk('sRGB', Buffer.from([0]))] : []),
    pngChunk('IDAT', deflateSync(scanlines)),
    pngChunk('IEND')
  ])
}

const rgbPng = makePng(8, 2, Buffer.from([
  0, 180, 180, 180, 215, 215, 215,
  0, 240, 240, 240, 150, 150, 150
]))
const depthScanlines = Buffer.alloc(10)
for (const [offset, depthMm] of [[1, 0], [3, 1200], [6, 2800], [8, 65000]]) {
  depthScanlines.writeUInt16BE(depthMm, offset)
}
const depthPng = makePng(16, 0, depthScanlines)

function camera(cameraId, positionMm) {
  return {
    cameraId,
    cameraRevision: 1,
    positionMm,
    orientationXyzw: [0, 0, 0, 1],
    projection: 'perspective',
    verticalFovDeg: 60,
    nearMm: 1,
    farMm: 65535
  }
}

function makeScene(assetId) {
  return {
    schemaVersion: 1,
    sceneId: 'scene-asymmetric-lt',
    revision: 1,
    source: { assetId, calibrationRevision: 1 },
    coordinates: { unit: 'mm', handedness: 'right', plane: 'XY', up: '+Z', origin: 'local' },
    level: { levelId: 'level-1', elevationMm: 0 },
    vertices: [
      { vertexId: 'a', xMm: 0, yMm: 0 },
      { vertexId: 't', xMm: 3400, yMm: 0 },
      { vertexId: 'b', xMm: 5100, yMm: 0 },
      { vertexId: 'c', xMm: 5100, yMm: 3300 },
      { vertexId: 'd', xMm: 3400, yMm: 1800 }
    ],
    walls: [
      { wallId: 'long-wall', startVertexId: 'a', endVertexId: 't', thicknessMm: 180, heightMm: 2800 },
      { wallId: 'short-wall', startVertexId: 't', endVertexId: 'b', thicknessMm: 180, heightMm: 2800 },
      { wallId: 'l-return', startVertexId: 'b', endVertexId: 'c', thicknessMm: 150, heightMm: 2800 },
      { wallId: 't-branch', startVertexId: 't', endVertexId: 'd', thicknessMm: 120, heightMm: 2800 }
    ],
    openings: [{
      openingId: 'offset-window', wallId: 'long-wall', kind: 'window',
      startMm: 2200, endMm: 2850, bottomMm: 900, topMm: 2100
    }],
    furnitureBoxes: [],
    cameras: [camera('camera-a', [1200, 1750, 1600]), camera('camera-b', [4200, 2200, 1650])]
  }
}

function patch(scene, ...operations) {
  return { schemaVersion: 1, baseRevision: scene.revision, operations }
}

function verifyTopology({ applyScenePatch, validateFloorplanSceneIR, validatePortConnection }) {
  const scene = makeScene('plan-a')
  const original = structuredClone(scene)
  validateFloorplanSceneIR(scene)
  validatePortConnection('renderBundle', 'renderBundle')
  assert.throws(() => validatePortConnection('planAsset', 'scene'))

  const lCorner = {
    ...scene,
    vertices: scene.vertices.filter(({ vertexId }) => vertexId !== 't'),
    walls: [{ ...scene.walls[0], endVertexId: 'b' }, scene.walls[2]]
  }
  const withTJunction = applyScenePatch(lCorner, patch(lCorner,
    { type: 'splitWall', wallId: 'long-wall', atMm: 3400, vertexId: 't', newWallId: 'short-wall' },
    { type: 'putWall', wall: scene.walls[3] }
  ))
  assert.equal(withTJunction.walls.filter(({ startVertexId, endVertexId }) => [startVertexId, endVertexId].includes('t')).length, 3)
  assert.deepEqual(withTJunction.openings, scene.openings)

  const reversed = applyScenePatch(scene, patch(scene, { type: 'reverseWall', wallId: 'long-wall' }))
  assert.equal(reversed.revision, 2)
  assert.deepEqual(reversed.walls.find(({ wallId }) => wallId === 'long-wall'), {
    ...scene.walls[0], startVertexId: 't', endVertexId: 'a'
  })
  assert.deepEqual(reversed.openings[0], { ...scene.openings[0], startMm: 550, endMm: 1200 })

  const split = applyScenePatch(reversed, patch(reversed, {
    type: 'splitWall', wallId: 'long-wall', atMm: 450,
    vertexId: 'split', newWallId: 'split-wall'
  }))
  assert.equal(split.revision, 3)
  assert.deepEqual(split.openings[0], {
    ...scene.openings[0], wallId: 'split-wall', startMm: 100, endMm: 750
  })

  const rejected = patch(scene,
    { type: 'reverseWall', wallId: 'long-wall' },
    { type: 'splitWall', wallId: 'long-wall', atMm: 800, vertexId: 'bad-split', newWallId: 'bad-wall' }
  )
  assert.throws(() => applyScenePatch(scene, rejected), /opening|split/i)
  assert.throws(() => applyScenePatch(reversed, rejected), /revision/i)
  assert.throws(() => applyScenePatch(split, patch(split, { type: 'removeWall', wallId: 'split-wall' })), /opening/i)

  const removed = applyScenePatch(split, patch(split, {
    type: 'removeWall', wallId: 'split-wall', openingPolicy: 'remove'
  }))
  assert.equal(removed.openings.length, 0)
  assert.ok(!removed.walls.some(({ wallId }) => wallId === 'split-wall'))

  for (const [name, change] of [
    ['left-handed coordinates', (invalid) => { invalid.coordinates.handedness = 'left' }],
    ['non-millimetre units', (invalid) => { invalid.coordinates.unit = 'm' }],
    ['multiple levels', (invalid) => { invalid.levels = [invalid.level, { ...invalid.level, levelId: 'level-2' }] }],
    ['missing vertex', (invalid) => { invalid.walls[0].endVertexId = 'unknown' }],
    ['zero-length wall', (invalid) => { invalid.walls[0].endVertexId = 'a' }],
    ['overlapping walls', (invalid) => { invalid.walls.push({ ...invalid.walls[0], wallId: 'overlap' }) }],
    ['opening outside host', (invalid) => { invalid.openings[0].endMm = 3401 }],
    ['opening colliding with the T junction', (invalid) => { invalid.openings[0].endMm = 3395 }],
    ['opening without host', (invalid) => { invalid.openings[0].wallId = 'unknown' }],
    ['overlapping openings', (invalid) => { invalid.openings.push({ ...invalid.openings[0], openingId: 'overlap' }) }],
    ['crossing walls', (invalid) => {
      invalid.vertices.push({ vertexId: 'cross-start', xMm: 1000, yMm: -800 })
      invalid.vertices.push({ vertexId: 'cross-end', xMm: 1000, yMm: 800 })
      invalid.walls.push({
        ...invalid.walls[0], wallId: 'crossing', startVertexId: 'cross-start', endVertexId: 'cross-end'
      })
    }]
  ]) {
    const invalid = structuredClone(scene)
    change(invalid)
    assert.throws(() => validateFloorplanSceneIR(invalid), `Accepted ${name}`)
  }
  assert.deepEqual(scene, original)
}

async function verifyReplacement(path, write) {
  const before = await readFile(path)
  const original = await open(path, 'r')
  try {
    const originalStat = await original.stat()
    await write()
    const replacementStat = await stat(path)
    assert.equal(originalStat.dev, replacementStat.dev)
    assert.notEqual(originalStat.ino, replacementStat.ino)
    assert.deepEqual(await original.readFile(), before)
    assert.notDeepEqual(await readFile(path), before)
  } finally {
    await original.close()
  }
}

try {
  const compiled = join(tempDir, 'checks.mjs')
  await build({
    stdin: {
      contents: `
        export * from './src/shared/sceneContract.ts'
        export { WorkspaceManager } from './src/main/workspace.ts'
        export { ModelGateway } from './src/main/gateway.ts'
      `,
      resolveDir: root
    },
    bundle: true,
    platform: 'node',
    format: 'esm',
    outfile: compiled
  })
  const api = await import(pathToFileURL(compiled).href)
  verifyTopology(api)
  console.log('✓ 单层毫米契约、L/T 拓扑、墙体反向与拆分迁移、事务拒绝、端口校验')

  const projectA = join(tempDir, 'ProjectA')
  const projectB = join(tempDir, 'ProjectB')
  await mkdir(projectA)
  const canvasPath = join(projectA, 'canvas.workbench.json')
  const indexPath = join(projectA, 'project.index.json')
  const originalCanvas = {
    nodes: [{ id: 'legacy', type: 'imageInput', data: { imageUrl: `data:image/png;base64,${rgbPng.toString('base64')}`, customKey: [1, false] } }],
    edges: [],
    viewport: { x: 4, y: 7, zoom: 1.3 },
    customExtension: { value: null }
  }
  await writeFile(canvasPath, JSON.stringify(originalCanvas))
  const workspace = new api.WorkspaceManager(projectA)
  const sessionA = await workspace.getInfo()
  const initial = await workspace.getSnapshot(sessionA)
  assert.deepEqual(initial.canvas, originalCanvas)
  assert.deepEqual(await workspace.loadCanvasState(sessionA), originalCanvas)

  const changedCanvas = { ...originalCanvas, viewport: { x: 8, y: 13, zoom: 2.1 } }
  await verifyReplacement(canvasPath, () => workspace.saveCanvasState(changedCanvas, sessionA))
  assert.deepEqual(await workspace.loadCanvasState(sessionA), changedCanvas)
  const circular = {}
  circular.self = circular
  await assert.rejects(() => workspace.saveCanvasState(circular, sessionA))
  assert.deepEqual(await workspace.loadCanvasState(sessionA), changedCanvas)
  console.log('✓ 旧画布字段无损重开、同卷替换和失败后保留旧画布')

  const fixturePath = join(tempDir, 'floorplan.png')
  await writeFile(fixturePath, rgbPng)
  let imported
  await verifyReplacement(indexPath, async () => {
    [imported] = await workspace.importFiles([fixturePath], 'floorplans', sessionA)
  })
  assert.match(imported.previewUrl, /^workbench-asset:/)
  const assetRef = { projectId: sessionA.projectId, assetId: imported.id }
  assert.deepEqual(imported.planAssetRef, assetRef)
  const preview = await workspace.readAssetPreview(assetRef, sessionA)
  assert.equal(preview.mimeType, 'image/png')
  assert.deepEqual(Buffer.from(preview.bytes), rgbPng)
  const importedPlan = await workspace.readPlanAsset(assetRef, sessionA)
  assert.equal(importedPlan.assetId, imported.id)
  assert.equal(importedPlan.sourceSha256, sha256(rgbPng))
  assert.equal(importedPlan.calibration.status, 'uncalibrated')
  assert.equal(importedPlan.source.width, 2)
  assert.equal(importedPlan.source.height, 2)
  const boundNode = { id: 'bound', data: { assetId: imported.id, title: 'Imported plan' } }
  await workspace.saveCanvasState({
    ...changedCanvas, nodes: [...changedCanvas.nodes, {
      ...boundNode, data: { ...boundNode.data, previewUrl: imported.previewUrl, filePath: fixturePath }
    }]
  }, sessionA)
  assert.deepEqual((await workspace.loadCanvasState(sessionA)).nodes, [...changedCanvas.nodes, boundNode])
  await workspace.saveCanvasState(changedCanvas, sessionA)

  const calibratedPlan = {
    ...importedPlan,
    calibration: {
      revision: 1,
      status: 'confirmed',
      sourceToWorld: [1000, 0, 0, -1000, 0, 0],
      basis: { type: 'two-point', sourcePoints: [[0, 0], [1, 0]], distanceMm: 1000 }
    }
  }
  await workspace.savePlanAsset(calibratedPlan, sessionA)
  assert.deepEqual(await workspace.readPlanAsset(assetRef, sessionA), calibratedPlan)

  const scene = makeScene(imported.id)
  const sceneRef = await workspace.saveScene(scene, sessionA)
  assert.deepEqual(await workspace.readScene(sceneRef, sessionA), scene)

  const [rgbId, depthId] = ['rgb-image', 'depth-image']
  const bundle = {
    schemaVersion: 1,
    bundleId: 'bundle-a',
    projectId: sessionA.projectId,
    sceneId: scene.sceneId,
    sceneRevision: scene.revision,
    cameraId: scene.cameras[0].cameraId,
    cameraRevision: scene.cameras[0].cameraRevision,
    renderProfile: {
      profileId: 'white-model', version: '1', width: 2, height: 2, pixelAspectRatio: 1,
      imageOrigin: 'top-left', pixelCenter: 'half-pixel', occlusion: 'opaque-with-openings'
    },
    compilerVersion: 'test-1',
    backend: { id: 'test', version: '1' },
    channels: [
      { type: 'rgb', encoding: 'srgb-png', width: 2, height: 2, assetId: rgbId, sha256: sha256(rgbPng) },
      { type: 'depth', encoding: 'linear-mm-gray16-png', width: 2, height: 2, assetId: depthId, sha256: sha256(depthPng) }
    ]
  }

  const payloads = [{ assetId: rgbId, bytes: rgbPng }, { assetId: depthId, bytes: depthPng }]
  const indexBeforeFailure = await readFile(indexPath)
  await assert.rejects(() => workspace.saveRenderBundle(
    { ...bundle, channels: [bundle.channels[0]] }, [payloads[0]], sessionA
  ), /depth/i)
  await assert.rejects(() => workspace.saveRenderBundle(bundle, [
    { assetId: rgbId, bytes: rgbPng }, { assetId: depthId, bytes: rgbPng }
  ], sessionA), /sha|digest|hash|depth/i)
  const wrongDepth = { ...bundle, channels: [bundle.channels[0], { ...bundle.channels[1], sha256: sha256(rgbPng) }] }
  await assert.rejects(() => workspace.saveRenderBundle(wrongDepth, [
    { assetId: rgbId, bytes: rgbPng }, { assetId: depthId, bytes: rgbPng }
  ], sessionA), /depth/i)
  assert.deepEqual(await readFile(indexPath), indexBeforeFailure)

  let bundleRef
  await verifyReplacement(indexPath, async () => {
    bundleRef = await workspace.saveRenderBundle(bundle, payloads, sessionA)
  })
  assert.deepEqual(await workspace.readRenderBundle(bundleRef, sessionA), bundle)
  const storedDepth = await workspace.readRenderChannel(bundleRef, 'depth', sessionA)
  assert.deepEqual(Buffer.from(storedDepth.bytes), depthPng)
  console.log('✓ PNG 导入、标定写入、场景与机位包重读、索引替换和失败回滚')

  const request = {
    prompt: 'render', count: 1, ratio: '1:1', model: 'mock', nodeType: 'AI', session: sessionA
  }
  const gateway = new api.ModelGateway((ref, session) => workspace.readRenderBundle(ref, session))
  assert.equal(gateway.getConfig().mode, 'mock')
  assert.equal(gateway.getConfig().gptPoolEndpoint, 'http://127.0.0.1:3425/v1')
  const generated = await gateway.generateImages({ ...request, renderBundleRef: bundleRef })
  assert.equal(generated.simulationStatus, 'simulated')
  assert.equal(generated.images.length, 1)
  assert.equal(generated.consumption.status, 'validated')
  assert.equal(generated.consumption.bundleId, bundle.bundleId)
  assert.deepEqual(generated.consumption.channels.map(({ assetId }) => assetId).sort(), [depthId, rgbId])

  const independentGateway = new api.ModelGateway(() => bundle)
  const wrongIdentities = [
    { bundleId: 'other-bundle' }, { sceneRevision: 99 }, { cameraId: 'different-camera' }, { cameraRevision: 99 }
  ]
  await Promise.all(wrongIdentities.map(async (wrongIdentity) => {
    const rejected = await independentGateway.generateImages({
      ...request, renderBundleRef: { ...bundleRef, ...wrongIdentity }
    })
    assert.equal(rejected.consumption.status, 'rejected')
    assert.equal(rejected.images.length, 0)
  }))
  const missingDepth = new api.ModelGateway(() => ({ ...bundle, channels: [bundle.channels[0]] }))
  const missingChannel = await missingDepth.generateImages({ ...request, renderBundleRef: bundleRef })
  assert.equal(missingChannel.consumption.status, 'rejected')
  assert.match(missingChannel.consumption.reason, /depth/i)
  assert.equal(missingChannel.images.length, 0)
  const withoutBundle = await gateway.generateImages(request)
  assert.equal(withoutBundle.consumption.status, 'not-requested')
  assert.equal(withoutBundle.images.length, 1)
  const agentResult = await gateway.runAgentTask({ prompt: 'verify simulated output' })
  assert.equal(agentResult.simulationStatus, 'simulated')
  assert.doesNotMatch(agentResult.steps.join('\n'), /96%/)
  console.log('✓ 模拟消费者校验机位包身份、修订和 RGB / Depth 必需通道')

  const oldGeneration = gateway.generateImages({ ...request, renderBundleRef: bundleRef })
  const switchProject = workspace.selectProjectDir(projectB, sessionA)
  const staleSave = assert.rejects(() => workspace.saveCanvasState(changedCanvas, sessionA), /session|project/i)
  const staleBundleWrite = assert.rejects(() => workspace.saveRenderBundle(bundle, payloads, sessionA), /session|project/i)
  const { project: sessionB } = await switchProject
  await Promise.all([staleSave, staleBundleWrite])
  assert.notEqual(sessionB.projectId, sessionA.projectId)
  assert.ok(sessionB.sessionId > sessionA.sessionId)
  const discardedGeneration = await oldGeneration
  assert.equal(discardedGeneration.consumption.status, 'rejected')
  assert.equal(discardedGeneration.images.length, 0)
  assert.match(discardedGeneration.consumption.reason, /session|project/i)
  const snapshotB = await workspace.getSnapshot(sessionB)
  assert.equal(snapshotB.canvas, null)
  assert.deepEqual(snapshotB.assets, [])
  const blockedCanvasPath = join(projectB, 'canvas.workbench.json')
  await mkdir(blockedCanvasPath)
  const beforeFailedRename = (await readdir(projectB)).sort()
  await assert.rejects(() => workspace.saveCanvasState({ nodes: [], edges: [] }, sessionB))
  assert.ok((await stat(blockedCanvasPath)).isDirectory())
  assert.deepEqual((await readdir(projectB)).sort(), beforeFailedRename)

  const { project: reopened } = await workspace.selectProjectDir(projectA, sessionB)
  assert.equal(reopened.projectId, sessionA.projectId)
  assert.ok(reopened.sessionId > sessionB.sessionId)
  await assert.rejects(() => workspace.saveCanvasState(originalCanvas, sessionA), /session/i)
  const snapshotA = await workspace.getSnapshot(reopened)
  assert.deepEqual(snapshotA.canvas, changedCanvas)
  assert.ok(snapshotA.assets.some(({ id }) => id === imported.id))
  assert.deepEqual(await workspace.readScene(sceneRef, reopened), scene)
  assert.deepEqual(await workspace.readRenderBundle(bundleRef, reopened), bundle)
  assert.deepEqual(snapshotA.renderBundles, [{ ref: bundleRef, status: 'current' }])
  console.log('✓ 切项目及重开原项目后拒绝旧会话，重新加载已发布资产')

  const moveWindow = patch(scene, {
    type: 'putOpening', opening: { ...scene.openings[0], startMm: 2500, endMm: 3150 }
  })
  const updatedSceneRef = await workspace.commitScenePatch(scene.sceneId, moveWindow, reopened)
  const updatedScene = await workspace.readScene(updatedSceneRef, reopened)
  assert.equal(updatedScene.revision, 2)
  assert.equal(updatedScene.openings[0].startMm, 2500)
  await assert.rejects(() => workspace.commitScenePatch(scene.sceneId, moveWindow, reopened), /revision/i)
  assert.deepEqual(await workspace.readScene(sceneRef, reopened), scene)
  const staleBundle = await gateway.generateImages({ ...request, session: reopened, renderBundleRef: bundleRef })
  assert.equal(staleBundle.consumption.status, 'rejected')
  assert.equal(staleBundle.images.length, 0)
  const historical = await gateway.generateImages({
    ...request, session: reopened, renderBundleRef: { ...bundleRef, allowHistorical: true }
  })
  assert.equal(historical.consumption.status, 'validated')
  assert.equal(historical.consumption.sceneRevision, 1)
  assert.deepEqual((await workspace.getSnapshot(reopened)).renderBundles, [{ ref: bundleRef, status: 'stale' }])
  const lateBundle = {
    ...bundle,
    bundleId: 'bundle-late',
    channels: bundle.channels.map((channel) => ({ ...channel, assetId: `${channel.assetId}-late` }))
  }
  const lateRef = await workspace.saveRenderBundle(
    lateBundle, payloads.map((payload) => ({ ...payload, assetId: `${payload.assetId}-late` })), reopened
  )
  assert.equal(lateRef.allowHistorical, undefined)
  await assert.rejects(() => workspace.readRenderBundle(lateRef, reopened), /historical/i)
  assert.deepEqual(await workspace.readRenderBundle({ ...lateRef, allowHistorical: true }, reopened), lateBundle)
  console.log('✓ 场景修订按基准提交，过期机位包仅允许显式历史消费')
} finally {
  await rm(tempDir, { recursive: true, force: true })
}
