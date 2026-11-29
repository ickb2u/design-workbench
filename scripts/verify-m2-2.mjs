import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { deflateSync, inflateSync } from 'node:zlib'
import { build } from 'esbuild'

const root = fileURLToPath(new URL('..', import.meta.url))
const profile = {
  profileId: 'reference', version: '1', width: 480, height: 360, pixelAspectRatio: 1,
  imageOrigin: 'top-left', pixelCenter: 'half-pixel', occlusion: 'opaque-with-openings'
}
const elevationMm = 125
const wallFrontY = 1310
const wallBackY = 1490
const windowCorners = [1150, 1750].flatMap((x) =>
  [wallFrontY, wallBackY].flatMap((y) => [985, 2195].map((z) => [x, y, z])))
const cornerProbes = [
  [-3250, wallFrontY, 2905],
  [2870, wallFrontY, 2905],
  [185, wallBackY, 2625],
  [315, wallBackY, 2625],
  ...windowCorners
]
const sub = (a, b) => a.map((value, index) => value - b[index])
const dot = (a, b) => a.reduce((sum, value, index) => sum + value * b[index], 0)
const cross = ([a, b, c], [x, y, z]) => [b * z - c * y, c * x - a * z, a * y - b * x]

function makeCamera(cameraId, positionMm, yaw, tilt, verticalFovDeg) {
  const s = Math.sin(yaw / 2)
  const c = Math.cos(yaw / 2)
  const a = Math.sin(tilt / 2)
  const b = Math.cos(tilt / 2)
  return {
    spec: {
      cameraId, cameraRevision: 3, positionMm, verticalFovDeg,
      orientationXyzw: [c * a, s * a, s * b, c * b],
      projection: 'perspective', nearMm: 200, farMm: 18000
    },
    right: [Math.cos(yaw), Math.sin(yaw), 0],
    up: [-Math.sin(yaw) * Math.cos(tilt), Math.cos(yaw) * Math.cos(tilt), Math.sin(tilt)],
    forward: [-Math.sin(yaw) * Math.sin(tilt), Math.cos(yaw) * Math.sin(tilt), -Math.cos(tilt)],
    focal: profile.height / (2 * Math.tan(verticalFovDeg * Math.PI / 360))
  }
}

const cameras = [
  makeCamera('camera-a', [-450, -3800, 1775], 0, Math.PI / 2, 55),
  makeCamera('camera-b', [600, -3250, 1910], 0.105, Math.PI / 2 - 0.09, 57)
]

function makeBox(furnitureId, positionMm, sizeMm, yaw) {
  return {
    yaw,
    box: { furnitureId, name: furnitureId, positionMm, sizeMm,
      orientationXyzw: [0, 0, Math.sin(yaw / 2), Math.cos(yaw / 2)] }
  }
}

const boxes = [
  makeBox('visible', [-375, -400, 1150], [620, 420, 760], 0.21),
  makeBox('partial', [1580, 1920, 1500], [1070, 430, 1120], -0.17),
  makeBox('hidden', [-1450, 2450, 1350], [680, 450, 800], 0.30),
  makeBox('offscreen', [12000, 800, 1100], [600, 500, 860], 0)
]

const scene = {
  schemaVersion: 1, sceneId: 'm2-2-asymmetric', revision: 7,
  source: { assetId: 'floorplan', calibrationRevision: 1 },
  coordinates: { unit: 'mm', handedness: 'right', plane: 'XY', up: '+Z', origin: 'local' },
  level: { levelId: 'ground', elevationMm },
  vertices: [
    ['a', -3250, 1400], ['t', 250, 1400], ['b', 2800, 1400], ['c', 2800, 4380], ['d', 250, 3700]
  ].map(([vertexId, xMm, yMm]) => ({ vertexId, xMm, yMm })),
  walls: [
    ['west-wall', 'a', 't', 180, 2780], ['east-wall', 't', 'b', 180, 2780],
    ['l-return', 'b', 'c', 140, 2780], ['t-branch', 't', 'd', 130, 2500]
  ].map(([wallId, startVertexId, endVertexId, thicknessMm, heightMm]) =>
    ({ wallId, startVertexId, endVertexId, thicknessMm, heightMm })),
  openings: [
    { openingId: 'offset-window', wallId: 'east-wall', kind: 'window',
      startMm: 900, endMm: 1500, bottomMm: 860, topMm: 2070 },
    { openingId: 'door', wallId: 'west-wall', kind: 'door',
      startMm: 650, endMm: 1350, bottomMm: 0, topMm: 2100 }
  ],
  furnitureBoxes: boxes.map(({ box }) => box),
  cameras: cameras.map(({ spec }) => spec)
}

function verifyClosedSurface(triangles, label) {
  const keyFor = (point) => point.map((value) => Math.round(value * 1e6)).join(',')
  const edges = new Map()
  const faces = new Set()
  let signedVolume = 0
  for (const { verticesMm: [a, b, c] } of triangles) {
    signedVolume += dot(a, cross(b, c)) / 6
    const points = [a, b, c].map(keyFor)
    const face = [...points].sort().join('|')
    assert.ok(!faces.has(face), `${label} duplicate face ${face}`)
    faces.add(face)
    for (let index = 0; index < 3; index++) {
      const from = points[index]
      const to = points[(index + 1) % 3]
      const key = [from, to].sort().join('|')
      const [count, winding] = edges.get(key) ?? [0, 0]
      edges.set(key, [count + 1, winding + (from < to ? 1 : -1)])
    }
  }
  assert.ok(edges.size > 0 && signedVolume > 0, `${label} must enclose positive volume`)
  for (const [edge, state] of edges) {
    assert.deepEqual(state, [2, 0], `${label} open or inconsistently wound edge ${edge}`)
  }
  return signedVolume
}

function verifyCompiler({ compileFloorplanScene, toThreeGlTFPosition }, { validateMeshArtifact }) {
  const geometry = compileFloorplanScene(scene)
  const wallIds = new Set(scene.walls.map(({ wallId }) => wallId))
  const wallTriangles = geometry.triangles.filter(({ entityId }) => wallIds.has(entityId))
  for (const { entityId, faceTag, verticesMm: [a, b, c] } of geometry.triangles) {
    assert.ok(entityId && faceTag && [a, b, c].every((vertex) => vertex.every(Number.isFinite)))
    assert.ok(Math.hypot(...cross(sub(b, a), sub(c, a))) > 1e-8, `degenerate face on ${entityId}`)
  }
  const expectedWallVolume = (6050 * 180 + 2980 * 140) * 2780 + (2300 - 90) * 130 * 2500
    - (600 * 1210 + 700 * 2100) * 180
  const wallVolume = verifyClosedSurface(wallTriangles, 'cut wall exterior')
  assert.ok(Math.abs(wallVolume - expectedWallVolume) < 1,
    `wall exterior encloses ${wallVolume} mm³, expected ${expectedWallVolume} mm³`)
  for (const { entityId, triangles } of geometry.blenderEditable.walls) {
    assert.ok(wallIds.has(entityId))
    verifyClosedSurface(triangles, `uncut Blender wall ${entityId}`)
  }
  assert.equal(geometry.blenderEditable.walls.length, scene.walls.length)
  assert.equal(geometry.blenderEditable.cutters.length, scene.openings.length)
  const window = geometry.blenderEditable.cutters.find(({ entityId }) => entityId === 'offset-window')
  assert.ok(window && window.wallId === 'east-wall' && window.kind === 'window')
  assert.deepEqual(window.positionMm, [1450, 1400, 1590])
  assert.equal(window.sizeMm[0], 600)
  assert.ok(window.sizeMm[1] >= 180)
  assert.equal(window.sizeMm[2], 1210)
  const slabTriangles = geometry.triangles.filter(({ entityId }) =>
    !wallIds.has(entityId) && !boxes.some(({ box }) => box.furnitureId === entityId))
  assert.ok(slabTriangles.flatMap(({ verticesMm }) => verticesMm).every(([, , z]) =>
    z === elevationMm || z === elevationMm - 150))
  verifyClosedSurface(slabTriangles, 'floor slab')
  for (const point of cornerProbes) {
    assert.ok(wallTriangles.some(({ verticesMm }) =>
      verticesMm.some((vertex) => Math.hypot(...sub(point, vertex)) < 1e-6)),
    `missing compiled wall or opening corner [${point}]`)
  }
  assert.deepEqual(toThreeGlTFPosition([1250, -400, 2700]), [1.25, 2.7, 0.4])
  const { compilerVersion, geometryHash, triangles, blenderEditable, coordinates } = geometry
  assert.equal(geometryHash, createHash('sha256').update(JSON.stringify([compilerVersion, triangles, blenderEditable])).digest('hex'))
  const labelsByEntity = new Map()
  for (const { entityId, faceTag } of triangles) {
    const labels = labelsByEntity.get(entityId) ?? []
    labels.push(faceTag)
    labelsByEntity.set(entityId, labels)
  }
  validateMeshArtifact({
    schemaVersion: 1, projectId: 'verification', sceneId: scene.sceneId, sceneRevision: scene.revision,
    assetId: 'mesh', sha256: '0'.repeat(64), geometryHash, compilerVersion, coordinates,
    components: Array.from(labelsByEntity, ([entityId, faceLabels]) => ({ entityId, faceLabels }))
  })
  const cameraEdit = { ...scene, revision: 8, cameras: [scene.cameras[1]] }
  assert.equal(compileFloorplanScene(cameraEdit).geometryHash, geometry.geometryHash)
  assert.deepEqual(compileFloorplanScene(structuredClone(scene)), geometry)
  const updated = structuredClone(scene)
  updated.openings[0].startMm += 70
  updated.openings[0].endMm += 70
  assert.notEqual(compileFloorplanScene(updated).geometryHash, geometry.geometryHash)
  verifyMiterLimits(compileFloorplanScene)
  console.log(`✓ 闭合墙体网格、L/T 接头体积、门窗和 Blender 规格，共 ${geometry.triangles.length} 个三角形`)
  return geometry
}

function verifyMiterLimits(compile) {
  const [main, branch] = scene.walls
  const join = {
    ...scene,
    walls: [
      { ...main, startVertexId: 'joint', endVertexId: 'main-tip', thicknessMm: 200 },
      { ...branch, startVertexId: 'joint', endVertexId: 'branch-tip', thicknessMm: 100 }
    ],
    vertices: [
      { vertexId: 'joint', xMm: 0, yMm: 0 },
      { vertexId: 'main-tip', xMm: 8000, yMm: 0 },
      { vertexId: 'branch-tip', xMm: -8000, yMm: 40 }
    ],
    openings: [],
    furnitureBoxes: []
  }
  const wallFaces = candidate => compile(candidate).triangles.filter(face => face.faceTag !== 'slab')
  verifyClosedSurface(wallFaces(join), 'shallow unequal-width bend')
  const angle = 6.1
  const clearance = (50 + 100 * Math.abs(Math.cos(angle))) / Math.abs(Math.sin(angle))
  join.vertices[2].xMm = 8000 * Math.cos(angle)
  join.vertices[2].yMm = 8000 * Math.sin(angle)
  join.openings = [{
    ...scene.openings[0], wallId: main.wallId, startMm: clearance, endMm: clearance + 600
  }]
  verifyClosedSurface(wallFaces(join), 'window exactly at miter clearance')
  join.openings.push({
    ...join.openings[0], openingId: 'corner-touch', startMm: clearance + 600, endMm: clearance + 1200,
    bottomMm: join.openings[0].topMm, topMm: 2450
  })
  assert.throws(() => wallFaces(join), /non-manifold opening at station/)
}

function referenceProjection(view, point) {
  const offset = sub(point, view.spec.positionMm)
  const depth = dot(offset, view.forward)
  return [profile.width / 2 + view.focal * dot(offset, view.right) / depth,
    profile.height / 2 - view.focal * dot(offset, view.up) / depth]
}

function referenceRay(view, x, y) {
  const u = (x - profile.width / 2) / view.focal
  const v = (profile.height / 2 - y) / view.focal
  return view.forward.map((component, axis) => component + u * view.right[axis] + v * view.up[axis])
}

function multiplyMatrix(matrix, vector) {
  return vector.map((_, row) => vector.reduce((sum, value, column) => sum + matrix[column * 4 + row] * value, 0))
}

function verifyCamera(math, geometry, view) {
  const { spec } = view
  const { viewMatrix, projectionMatrix } = math.createCameraMatrices(spec, profile)
  let maxProjectionError = 0
  let maxDepthError = 0
  for (const point of cornerProbes) {
    const [x, y] = referenceProjection(view, point)
    const projected = math.projectWorldToPixel(point, spec, profile)
    assert.ok(projected?.inFrame, `${spec.cameraId} reference point out of frame [${point}]`)
    const clip = multiplyMatrix(projectionMatrix, multiplyMatrix(viewMatrix, [...point, 1]))
    const matrixX = (1 + clip[0] / clip[3]) * profile.width / 2
    const matrixY = (1 - clip[1] / clip[3]) * profile.height / 2
    maxProjectionError = Math.max(maxProjectionError, Math.hypot(matrixX - x, matrixY - y),
      Math.hypot(projected.pixelCenter[0] - x, projected.pixelCenter[1] - y))
  }
  assert.ok(maxProjectionError <= 1, `${spec.cameraId} projection error ${maxProjectionError}px`)
  for (const [depth, ndcZ] of [[spec.nearMm, -1], [spec.farMm, 1]]) {
    const clip = multiplyMatrix(projectionMatrix, [0, 0, -depth, 1])
    assert.ok(Math.abs(clip[2] / clip[3] - ndcZ) < 1e-9)
  }

  const depthMmGrid = math.rasterizeDepthMm(geometry, spec, profile)
  assert.ok(depthMmGrid instanceof Uint16Array && depthMmGrid.length === profile.width * profile.height)
  assert.equal(depthMmGrid[0], 0, 'unused image corner must carry depth sentinel 0')
  for (const target of [[560, wallFrontY, 700], [560, wallFrontY, 2150], [2190, wallFrontY, 1470]]) {
    const [x, y] = referenceProjection(view, target).map(Math.floor)
    const ray = referenceRay(view, x + 0.5, y + 0.5)
    const expected = (wallFrontY - spec.positionMm[1]) / ray[1]
    const error = Math.abs(depthMmGrid[y * profile.width + x] - expected)
    maxDepthError = Math.max(maxDepthError, error)
    assert.ok(error <= 2, `${spec.cameraId} wall plane at [${x},${y}] depth error ${error.toFixed(3)}mm`)
  }
  const doorTarget = [-2230, wallFrontY, 1250]
  const [dx, dy] = referenceProjection(view, doorTarget).map(Math.floor)
  const doorRay = referenceRay(view, dx + 0.5, dy + 0.5)
  const firstWallDepth = (wallBackY - spec.positionMm[1]) / doorRay[1]
  const throughDoor = depthMmGrid[dy * profile.width + dx]
  assert.ok(throughDoor === 0 || throughDoor > firstWallDepth + 10, `${spec.cameraId} door is sealed`)
  console.log(`✓ ${spec.cameraId} 最大重投影误差 ${maxProjectionError.toFixed(6)} px，最大平面深度误差 ${maxDepthError.toFixed(3)} mm`)
  return depthMmGrid
}

function verifyDepthClipping(math, geometry) {
  const view = { ...profile, width: 32, height: 24 }
  const camera = { ...scene.cameras[0], positionMm: [0, 0, 0], orientationXyzw: [0, 0, 0, 1],
    verticalFovDeg: 90, nearMm: 100, farMm: 350 }
  const verticesMm = [[-100, -100, -20], [400, -100, -270], [-150, 400, -600]]
  const triangle = { entityId: 'clipping-plane', faceTag: 'wall-side', verticesMm }
  const depth = math.rasterizeDepthMm({ ...geometry, triangles: [triangle] }, camera, view)
  const [a, b, c] = verticesMm
  const ab = sub(b, a)
  const ac = sub(c, a)
  const fromA = a.map((coordinate) => -coordinate)
  const planeNormal = cross(ab, ac)
  let inside = 0
  let nearClipped = 0
  let farClipped = 0
  // Independent ray/plane intersection followed by the triangle's edge tests.
  for (let j = 0; j < view.height; j++) {
    for (let i = 0; i < view.width; i++) {
      const direction = [(i + 0.5 - view.width / 2) / 12, (view.height / 2 - j - 0.5) / 12, -1]
      const distance = -dot(planeNormal, fromA) / dot(planeNormal, direction)
      const point = direction.map((coordinate) => distance * coordinate)
      const inTriangle = distance > 0 && [[a, b], [b, c], [c, a]].every(([start, stop]) =>
        dot(cross(sub(stop, start), sub(point, start)), planeNormal) >= 0)
      const sample = depth[j * view.width + i]
      if (inTriangle && distance >= camera.nearMm && distance <= camera.farMm) {
        assert.ok(Math.abs(sample - distance) <= 2, `clipped triangle depth at ${i},${j}`)
        inside++
      } else {
        assert.equal(sample, 0, `out-of-frustum/background pixel ${i},${j}`)
        if (inTriangle && distance < camera.nearMm) nearClipped++
        if (inTriangle && distance > camera.farMm) farClipped++
      }
    }
  }
  assert.ok(inside > 0 && nearClipped > 0 && farClipped > 0, 'fixture must exercise both clipping planes')
}

function boxRayTest(view, feature) {
  const { box, yaw } = feature
  const cos = Math.cos(yaw)
  const sin = Math.sin(yaw)
  const rotate = ([x, y, z]) => [cos * x + sin * y, -sin * x + cos * y, z]
  const origin = rotate(sub(view.spec.positionMm, box.positionMm))
  const halfSize = box.sizeMm.map((length) => length / 2)
  return (ray) => {
    const direction = rotate(ray)
    let entry = -Infinity
    let exit = Infinity
    for (let axis = 0; axis < 3; axis++) {
      if (Math.abs(direction[axis]) < 1e-12) {
        if (Math.abs(origin[axis]) > halfSize[axis]) return null
        continue
      }
      const a = (-halfSize[axis] - origin[axis]) / direction[axis]
      const b = (halfSize[axis] - origin[axis]) / direction[axis]
      entry = Math.max(entry, Math.min(a, b))
      exit = Math.min(exit, Math.max(a, b))
    }
    return entry <= exit && entry >= view.spec.nearMm && entry <= view.spec.farMm ? entry : null
  }
}

function verifyAnnotations(math, contract, view, depthMmGrid) {
  const document = math.generateFurnitureAnnotations(scene, view.spec, profile, depthMmGrid)
  contract.validateRenderAnnotations(document)
  assert.equal(document.sceneId, scene.sceneId)
  assert.equal(document.sceneRevision, scene.revision)
  assert.equal(document.cameraId, view.spec.cameraId)
  assert.equal(document.cameraRevision, view.spec.cameraRevision)
  assert.deepEqual(document.annotations.map(({ entityId }) => entityId).sort(), ['partial', 'visible'])
  assert.deepEqual(math.generateFurnitureAnnotations(scene, view.spec, profile, depthMmGrid), document)
  assert.deepEqual(math.generateFurnitureAnnotations(scene, view.spec, profile,
    new Uint16Array(depthMmGrid.length)).annotations, [])
  for (const feature of boxes) {
    const { furnitureId } = feature.box
    const intersect = boxRayTest(view, feature)
    let matching = 0
    let blocked = 0
    let misses = 0
    for (let j = 0; j < profile.height; j++) {
      for (let i = 0; i < profile.width; i++) {
        const expected = intersect(referenceRay(view, i + 0.5, j + 0.5))
        if (expected === null) continue
        const sample = depthMmGrid[j * profile.width + i]
        if (sample && Math.abs(sample - expected) <= 2) matching++
        else if (sample && sample < expected - 2) blocked++
        else misses++
      }
    }
    const label = `${view.spec.cameraId}/${furnitureId}: ${matching} matching, ${blocked} blocked, ${misses} missing`
    assert.equal(misses, 0, label)
    if (furnitureId === 'visible') assert.ok(matching > 100 && blocked === 0, label)
    if (furnitureId === 'partial') assert.ok(matching > 100 && blocked > 100, label)
    if (furnitureId === 'hidden') assert.ok(matching === 0 && blocked > 100, label)
    if (furnitureId === 'offscreen') assert.ok(matching === 0 && blocked === 0, label)
    const anchor = document.annotations.find(({ entityId }) => entityId === furnitureId)
    if (anchor) {
      assert.equal(anchor.text, feature.box.name)
      const [x, y] = anchor.pixelCenter
      assert.ok(x >= 0.5 && y >= 0.5 && x < profile.width && y < profile.height)
      const sample = depthMmGrid[Math.floor(y) * profile.width + Math.floor(x)]
      const expected = intersect(referenceRay(view, x, y))
      assert.ok(expected !== null && sample && Math.abs(sample - expected) <= 2, label)
      for (const [di, dj] of [[0, -1], [0, 1], [-1, 0], [1, 0]]) {
        assert.notEqual(intersect(referenceRay(view, x + di, y + dj)), null, 'anchor at box silhouette')
      }
    }
  }
  console.log(`✓ ${view.spec.cameraId} 独立射线验证可见、部分遮挡、完全遮挡和出画四类家具`)
}

function pngChunk(kind, data = Buffer.alloc(0)) {
  const chunk = Buffer.alloc(data.length + 12)
  chunk.writeUInt32BE(data.length)
  chunk.write(kind, 4, 'ascii')
  data.copy(chunk, 8)
  let crc = 0xffffffff
  for (const byte of chunk.subarray(4, -4)) {
    crc ^= byte
    for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0)
  }
  chunk.writeUInt32BE((crc ^ 0xffffffff) >>> 0, chunk.length - 4)
  return chunk
}

async function verifyDepthPng(math, depthMmGrid) {
  const bytes = Buffer.from(await math.encodeDepth16Png(depthMmGrid, profile.width, profile.height))
  assert.deepEqual([...bytes.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10])
  assert.equal(bytes.toString('ascii', 12, 16), 'IHDR')
  assert.equal(bytes.readUInt32BE(16), profile.width)
  assert.equal(bytes.readUInt32BE(20), profile.height)
  assert.deepEqual([...bytes.subarray(24, 29)], [16, 0, 0, 0, 0])
  const idat = []
  for (let cursor = 8; cursor < bytes.length;) {
    const length = bytes.readUInt32BE(cursor)
    if (bytes.toString('ascii', cursor + 4, cursor + 8) === 'IDAT') {
      idat.push(bytes.subarray(cursor + 8, cursor + 8 + length))
    }
    cursor += 12 + length
  }
  assert.equal(inflateSync(Buffer.concat(idat)).length, profile.height * (1 + 2 * profile.width))
  const decoded = await math.decodeDepth16Png(bytes)
  assert.deepEqual(decoded, { width: profile.width, height: profile.height, depthMmGrid })

  // Independently encode the full sample range, with PNG Sub and Up filters.
  const header = Buffer.from([0, 0, 0, 3, 0, 0, 0, 2, 16, 0, 0, 0, 0])
  const scanlines = Buffer.from([1, 0, 0, 0, 1, 255, 254, 2, 1, 0, 1, 2, 1, 1])
  const compressed = deflateSync(scanlines)
  const external = Buffer.concat([bytes.subarray(0, 8), pngChunk('IHDR', header),
    pngChunk('IDAT', compressed.subarray(0, 5)), pngChunk('IDAT', compressed.subarray(5)), pngChunk('IEND')])
  assert.deepEqual(await math.decodeDepth16Png(external),
    { width: 3, height: 2, depthMmGrid: Uint16Array.of(0, 1, 65535, 256, 259, 0) })
  const corrupted = Buffer.from(external)
  corrupted[29] ^= 1
  await assert.rejects(async () => math.decodeDepth16Png(corrupted))
  console.log('✓ 16-bit 灰度 PNG 无损往返，独立 Sub/Up 滤波样件通过')
}

function verifyWallDetector({ detectWallProposalsFromLuma }, { validateWallProposal }) {
  const width = 420
  const height = 290
  const image = new Uint8Array(width * height).fill(245)
  const fill = (x, y, w, h, value) => {
    for (let row = y; row < y + h; row++) image.fill(value, row * width + x, row * width + x + w)
  }
  for (let i = 1; i < 100; i++) fill((i * 97) % width, (i * 67) % height, 1, 1, 35)
  fill(35, 36, 333, 16, 28)
  fill(352, 36, 16, 202, 28)
  fill(50, 130, 206, 2, 55)
  fill(50, 143, 206, 2, 55)
  fill(42, 272, 280, 1, 18)
  const calibration = { revision: 7, status: 'confirmed', sourceToWorld: [10, 0, 0, -10, 0, 2900],
    basis: { type: 'two-point', sourcePoints: [[0, 0], [100, 0]], distanceMm: 1000 } }
  const plan = { schemaVersion: 1, assetId: 'synthetic-bitmap', format: 'png', sourceSha256: '0'.repeat(64),
    source: { kind: 'bitmap', width, height, page: 0, orientation: 1 }, calibration }
  const detect = () => detectWallProposalsFromLuma(image, width, height, plan.assetId, calibration)
  const proposals = detect()
  assert.deepEqual(detect(), proposals)
  assert.equal(new Set(proposals.map(({ proposalId }) => proposalId)).size, proposals.length)
  const detects = (axis, track, minLength, rank) => proposals.some((proposal) => {
    const { sourceSegment: [a, b], confidence } = proposal
    return rank.includes(confidence) && Math.abs(a[1 - axis] - track) <= 3
      && Math.abs(b[1 - axis] - track) <= 3 && Math.abs(a[axis] - b[axis]) >= minLength
  })
  for (const proposal of proposals) {
    validateWallProposal(proposal, plan)
    assert.equal(proposal.status, 'pending')
    const { x, y, width: w, height: h } = proposal.evidence.region
    assert.ok(x >= 0 && y >= 0 && x + w <= width && y + h <= height)
    for (const [px, py] of proposal.sourceSegment) {
      assert.ok(px >= x && px <= x + w && py >= y && py <= y + h, 'evidence excludes segment')
    }
  }
  assert.ok(detects(0, 44, 270, ['high']), 'filled horizontal wall missing')
  assert.ok(detects(1, 360, 155, ['high']), 'filled vertical wall missing')
  assert.ok(detects(0, 137.5, 165, ['high', 'medium']), 'parallel outlines missing')
  assert.ok(!detects(0, 272.5, 200, ['high']), 'dimension line promoted to high confidence')
  console.log(`✓ 合成户型图检出实心和双线墙候选，共 ${proposals.length} 项，高置信尺寸细线误检为 0`)
}

const tempDir = await mkdtemp(join(tmpdir(), 'workbench-m2-2-'))
try {
  await build({
    absWorkingDir: root,
    entryPoints: {
      compiler: 'src/shared/geometry/compiler.ts',
      cameraMath: 'src/shared/geometry/cameraMath.ts',
      wallDetector: 'src/shared/geometry/wallDetector.ts',
      sceneContract: 'src/shared/sceneContract.ts'
    },
    outdir: tempDir, outExtension: { '.js': '.mjs' }, bundle: true, platform: 'node', format: 'esm'
  })
  const [compiler, math, detector, contract] = await Promise.all(
    ['compiler', 'cameraMath', 'wallDetector', 'sceneContract'].map((entry) =>
      import(pathToFileURL(join(tempDir, `${entry}.mjs`)).href)))
  contract.validateFloorplanSceneIR(scene)
  const geometry = verifyCompiler(compiler, contract)
  verifyDepthClipping(math, geometry)
  for (const view of cameras) {
    const depthMmGrid = verifyCamera(math, geometry, view)
    verifyAnnotations(math, contract, view, depthMmGrid)
    await verifyDepthPng(math, depthMmGrid)
  }
  verifyWallDetector(detector, contract)
} finally {
  await rm(tempDir, { recursive: true, force: true })
}
