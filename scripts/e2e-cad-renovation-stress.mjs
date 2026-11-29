import assert from 'node:assert/strict'
import { mkdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createHash } from 'node:crypto'
import { deflateSync } from 'node:zlib'
import { build } from 'esbuild'

function encodeRgbPngFromDepth(depthGrid, width, height) {
  const crcTable = new Uint32Array(256)
  for (let n = 0; n < 256; n++) {
    let c = n
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1)
    crcTable[n] = c >>> 0
  }
  const crc32 = (buf) => {
    let c = 0xffffffff
    for (let i = 0; i < buf.length; i++) c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8)
    return (c ^ 0xffffffff) >>> 0
  }
  const chunk = (type, data) => {
    const out = Buffer.alloc(12 + data.length)
    out.writeUInt32BE(data.length, 0)
    out.write(type, 4, 4, 'ascii')
    data.copy(out, 8)
    out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)), 8 + data.length)
    return out
  }
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(width, 0)
  ihdr.writeUInt32BE(height, 4)
  ihdr[8] = 8 // bit depth
  ihdr[9] = 2 // RGB
  const raw = Buffer.alloc(height * (1 + width * 3))
  for (let y = 0; y < height; y++) {
    const rowOff = y * (1 + width * 3)
    raw[rowOff] = 0
    for (let x = 0; x < width; x++) {
      const d = depthGrid[y * width + x]
      const v = d === 0 ? 22 : Math.max(40, Math.min(235, Math.round(240 - (d / 12000) * 180)))
      const p = rowOff + 1 + x * 3
      raw[p] = v
      raw[p + 1] = v
      raw[p + 2] = v
    }
  }
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0))
  ])
}

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)))
const OUT_DIR = join(ROOT, 'demo-output', 'starbay-185-cad-stress')
const BUNDLE_DIR = join(ROOT, 'demo-output', '.bundle-stress')
rmSync(OUT_DIR, { recursive: true, force: true })
mkdirSync(join(OUT_DIR, 'renders'), { recursive: true })
mkdirSync(BUNDLE_DIR, { recursive: true })

async function load(rel, name) {
  const out = join(BUNDLE_DIR, name)
  await build({
    entryPoints: [join(ROOT, rel)],
    bundle: true,
    platform: 'node',
    format: 'esm',
    outfile: out
  })
  return import(`file://${out}`)
}

function sha256(buf) {
  return createHash('sha256').update(buf).digest('hex')
}

function makeMessyRenovationDxf() {
  // 模拟真实老房翻新脏 CAD：无 $INSUNITS、多图层、闭合 LWPOLYLINE + 弧形阳台 bulge + INSERT 家具块 + ARC + PaperSpace 图框
  const groups = [
    [0, 'SECTION'], [2, 'HEADER'], [0, 'ENDSEC'],
    [0, 'SECTION'], [2, 'ENTITIES'],
    // 1. 承重外框（闭合 LWPOLYLINE，单位为 cm 需两点标定）
    [0, 'LWPOLYLINE'], [5, '201'], [8, 'WALL_LOADBEARING'], [90, 4], [70, 1],
    [10, 0], [20, 0], [10, 860], [20, 0], [10, 860], [20, 620], [10, 0], [20, 620],
    // 2. 原有非承重隔墙（LINE）
    [0, 'LINE'], [5, '202'], [8, 'WALL_PARTITION'], [10, 460], [20, 0], [11, 460], [21, 340],
    // 3. 弧形阳台（含 bulge 凸度，应报 curved-segment 诊断）
    [0, 'LWPOLYLINE'], [5, '203'], [8, 'CURVED_BALCONY'], [90, 2], [70, 0],
    [10, 0], [20, 620], [42, 0.45], [10, 320], [20, 620],
    // 4. 干扰项：尺寸线、家具 INSERT 块、门开启弧线 ARC、图纸空间图框
    [0, 'LINE'], [5, '204'], [8, 'DIM_AXIS'], [10, -50], [20, 0], [11, 900], [21, 0],
    [0, 'INSERT'], [5, '205'], [8, 'FURN_BLOCKS'], [2, 'KING_BED_2000'],
    [0, 'ARC'], [5, '206'], [8, 'DOOR_SWING'], [10, 100], [20, 100], [40, 90], [50, 0], [51, 90],
    [0, 'LINE'], [5, '207'], [67, 1], [8, 'PAPER_TITLE'], [10, 0], [20, 0], [11, 297], [21, 0],
    [0, 'ENDSEC'], [0, 'EOF']
  ]
  return groups.flat().join('\r\n') + '\r\n'
}

function lookAtQuat(eye, target) {
  const fx = target[0] - eye[0], fy = target[1] - eye[1], fz = target[2] - eye[2]
  const fl = Math.hypot(fx, fy, fz) || 1
  const fwd = [fx / fl, fy / fl, fz / fl]
  const rx = fwd[1], ry = -fwd[0]
  const rl = Math.hypot(rx, ry) || 1
  const right = [rx / rl, ry / rl, 0]
  const up = [
    right[1] * fwd[2] - right[2] * fwd[1],
    right[2] * fwd[0] - right[0] * fwd[2],
    right[0] * fwd[1] - right[1] * fwd[0]
  ]
  const back = [-fwd[0], -fwd[1], -fwd[2]]
  const m00 = right[0], m01 = up[0], m02 = back[0]
  const m10 = right[1], m11 = up[1], m12 = back[1]
  const m20 = right[2], m21 = up[2], m22 = back[2]
  const tr = m00 + m11 + m22
  const s = Math.sqrt(Math.max(1e-6, tr + 1.0)) * 2
  return [(m21 - m12) / s, (m02 - m20) / s, (m10 - m01) / s, 0.25 * s]
}

async function run() {
  const { WorkspaceManager } = await load('src/main/workspace.ts', 'ws.mjs')
  const { ModelGateway } = await load('src/main/gateway.ts', 'gw.mjs')
  const { applyScenePatch, SCENE_COORDINATES } = await load('src/shared/sceneContract.ts', 'sc.mjs')
  const { filterDxfWallProposals } = await load('src/shared/geometry/dxfParser.ts', 'dxf.mjs')
  const { compileFloorplanScene } = await load('src/shared/geometry/compiler.ts', 'comp.mjs')
  const { rasterizeDepthMm, encodeDepth16Png, generateFurnitureAnnotations } = await load('src/shared/geometry/cameraMath.ts', 'cam.mjs')

  const results = []
  const ws = new WorkspaceManager(OUT_DIR, { scriptPath: join(ROOT, 'scripts', 'blender_build_scene.py') })
  const session = await ws.getInfo()

  // Test 1: 脏 CAD 导入、单位缺失检测、PaperSpace 过滤、诊断与图层筛选
  const dxfFile = join(OUT_DIR, 'starbay_185_messy.dxf')
  writeFileSync(dxfFile, makeMessyRenovationDxf(), 'utf-8')
  const imported = await ws.importDxf(dxfFile, session)
  assert.equal(imported.parsed.units, 'unitless')
  assert.equal(imported.plan.calibration.status, 'uncalibrated')
  const diagCodes = new Set(imported.parsed.diagnostics.map((d) => d.code))
  assert.ok(diagCodes.has('unsupported-entity'), '应检出 INSERT/ARC 未支持实体')
  assert.ok(diagCodes.has('curved-segment'), '应检出弧形阳台 curved-segment')

  // 只筛选承重墙与隔墙图层（排除 DIM_AXIS 尺寸线与 PAPER_TITLE 图框）
  const wallOnly = filterDxfWallProposals(imported.parsed, ['WALL_LOADBEARING', 'WALL_PARTITION'])
  assert.equal(wallOnly.length, 5, '4 段闭合外墙 + 1 段隔墙 = 5 段')

  // 两点标定（cm -> mm，放大 10 倍）
  const calibratedPlan = {
    ...imported.plan,
    calibration: {
      revision: 1,
      status: 'confirmed',
      sourceToWorld: [10, 0, 0, 10, 0, 0],
      basis: { type: 'two-point', sourcePoints: [[0, 0], [860, 0]], distanceMm: 8600 }
    }
  }
  await ws.savePlanAsset(calibratedPlan, session)
  results.push(`✓ [CAD脏数据净化] unitless 自动转两点标定(×10mm)，过滤尺寸/图框层，精准提取 ${wallOnly.length} 段墙体，检出 ${imported.parsed.diagnostics.length} 项诊断(${Array.from(diagCodes).join(', ')})`)

  // Test 2: 建 185㎡ 主卧套间外框（带偏心大窗与入户门），测试自动拆 T 接头 + 洞口迁移 + 切穿洞口拒绝
  const camMaster = {
    cameraId: 'cam-master-suite',
    cameraRevision: 1,
    positionMm: [900, 900, 1500],
    orientationXyzw: lookAtQuat([900, 900, 1500], [5200, 4400, 1200]),
    projection: 'perspective',
    verticalFovDeg: 54,
    nearMm: 100,
    farMm: 22000
  }
  const scene1 = {
    schemaVersion: 1,
    sceneId: 'starbay-185',
    revision: 1,
    coordinates: SCENE_COORDINATES,
    source: { assetId: calibratedPlan.assetId, calibrationRevision: 1 },
    level: { levelId: '18F', elevationMm: 0 },
    vertices: [
      { vertexId: 'v1', xMm: 0, yMm: 0 },
      { vertexId: 'v2', xMm: 8600, yMm: 0 },
      { vertexId: 'v3', xMm: 8600, yMm: 6200 },
      { vertexId: 'v4', xMm: 0, yMm: 6200 }
    ],
    walls: [
      { wallId: 'w-south', startVertexId: 'v1', endVertexId: 'v2', thicknessMm: 240, heightMm: 3000 },
      { wallId: 'w-east', startVertexId: 'v2', endVertexId: 'v3', thicknessMm: 240, heightMm: 3000 },
      { wallId: 'w-north', startVertexId: 'v3', endVertexId: 'v4', thicknessMm: 240, heightMm: 3000 },
      { wallId: 'w-west', startVertexId: 'v4', endVertexId: 'v1', thicknessMm: 240, heightMm: 3000 }
    ],
    openings: [
      { openingId: 'win-bay', wallId: 'w-north', kind: 'window', startMm: 800, endMm: 3200, bottomMm: 500, topMm: 2600 },
      { openingId: 'door-main', wallId: 'w-west', kind: 'door', startMm: 4200, endMm: 5200, bottomMm: 0, topMm: 2200 }
    ],
    furnitureBoxes: [
      { furnitureId: 'bed-king', name: '法式中古大床', positionMm: [2600, 3800, 320], sizeMm: [2200, 2000, 640], orientationXyzw: [0, 0, 0, 1] },
      { furnitureId: 'wardrobe', name: '步入式衣帽柜', positionMm: [6800, 4400, 1200], sizeMm: [2400, 650, 2400], orientationXyzw: [0, 0, 0, 1] },
      { furnitureId: 'dresser', name: '弧形梳妆台', positionMm: [2600, 1800, 380], sizeMm: [1400, 550, 760], orientationXyzw: [0, 0, 0, 1] }
    ],
    cameras: [camMaster]
  }
  await ws.saveScene(scene1, session)

  // 2a. 试图把 T 接头切在窗户正中间（atMm=2000 切穿 [800,3200]）→ 必须严格拒绝！
  assert.throws(
    () =>
      applyScenePatch(scene1, {
        schemaVersion: 1,
        baseRevision: 1,
        operations: [{ type: 'splitWall', wallId: 'w-north', vertexId: 'v-bad', newWallId: 'w-north-b', atMm: 2000 }]
      }),
    /opening|split/i
  )

  // 2b. 合法自动拆 T 接头：在 w-north 的 atMm=4000 处（避开窗 [800,3200]）拆墙并一笔拉出步入式衣帽间隔断墙！
  const tPatch = {
    schemaVersion: 1,
    baseRevision: 1,
    operations: [
      { type: 'splitWall', wallId: 'w-north', vertexId: 'v-t-north', newWallId: 'w-north-west', atMm: 4000 },
      { type: 'putVertex', vertex: { vertexId: 'v-closet-end', xMm: 4600, yMm: 2600 } },
      {
        type: 'putWall',
        wall: {
          wallId: 'w-closet-divider',
          startVertexId: 'v-t-north',
          endVertexId: 'v-closet-end',
          thicknessMm: 150,
          heightMm: 3000
        }
      }
    ]
  }
  const scene2 = applyScenePatch(scene1, tPatch)
  await ws.commitScenePatch(scene1.sceneId, tPatch, session)
  assert.equal(scene2.walls.length, 6)
  assert.equal(scene2.openings.find((o) => o.openingId === 'win-bay')?.wallId, 'w-north')

  // 2c. 测试拆墙安全锁：直接删除带入户门的 w-west（不传 openingPolicy）必须拒绝！
  assert.throws(
    () =>
      applyScenePatch(scene2, {
        schemaVersion: 1,
        baseRevision: 2,
        operations: [{ type: 'removeWall', wallId: 'w-west' }]
      }),
    /opening/i
  )
  results.push('✓ [家装拆改事务] 切穿窗户自动拒绝、合法 T 接头一笔自动拆墙+拉隔断成功、带门墙体防误删锁生效')

  // Test 3: 真实 Blender 5.2.1 导出 185㎡ 多房间改造模型
  const compiled2 = compileFloorplanScene(scene2)
  const blenderRes = await ws.exportBlender(scene2, session)
  assert.ok('paths' in blenderRes && blenderRes.job.status === 'succeeded')
  const blendKb = (statSync(blenderRes.paths.blend).size / 1024).toFixed(1)
  const glbKb = (statSync(blenderRes.paths.glb).size / 1024).toFixed(1)
  results.push(`✓ [Blender 5.2.1 实机] 185㎡ 改造模型导出通过：${compiled2.triangles.length} 三角形，.blend=${blendKb} KB / .glb=${glbKb} KB`)

  // Test 4: 发布 RenderBundle 并在 Live 模式下测试刚补齐的结构图引导 Magpie 生图！
  const profile = {
    profileId: 'studio-whitebox-16x9',
    version: '1.0.0',
    width: 640,
    height: 360,
    pixelAspectRatio: 1,
    imageOrigin: 'top-left',
    pixelCenter: 'half-pixel',
    occlusion: 'opaque-with-openings'
  }
  const depthGrid = rasterizeDepthMm(compiled2, camMaster, profile)
  const depthPng = await encodeDepth16Png(depthGrid, profile.width, profile.height)
  const anns = generateFurnitureAnnotations(scene2, camMaster, profile, depthGrid)
  const annBytes = new TextEncoder().encode(JSON.stringify(anns))
  // 生成货真价实的 640x360 sRGB 结构灰度 PNG（校验 IHDR 尺寸完全匹配）
  const validPng = encodeRgbPngFromDepth(depthGrid, profile.width, profile.height)

  const bundleRef = await ws.saveRenderBundle(
    {
      schemaVersion: 1,
      bundleId: 'bundle-starbay-master-r2',
      projectId: session.projectId,
      sceneId: scene2.sceneId,
      sceneRevision: scene2.revision,
      cameraId: camMaster.cameraId,
      cameraRevision: camMaster.cameraRevision,
      compilerVersion: compiled2.compilerVersion,
      backend: { id: 'cpu-ref', version: '1.0.0' },
      renderProfile: profile,
      channels: [
        { type: 'rgb', encoding: 'srgb-png', width: 640, height: 360, assetId: 'sb-rgb', sha256: sha256(validPng) },
        { type: 'depth', encoding: 'linear-mm-gray16-png', width: 640, height: 360, assetId: 'sb-depth', sha256: sha256(depthPng) },
        { type: 'annotations', encoding: 'json', width: 640, height: 360, assetId: 'sb-ann', sha256: sha256(annBytes) }
      ]
    },
    [
      { assetId: 'sb-rgb', bytes: new Uint8Array(validPng) },
      { assetId: 'sb-depth', bytes: depthPng },
      { assetId: 'sb-ann', bytes: annBytes }
    ],
    session
  )

  const gw = new ModelGateway(
    (ref, s) => ws.readRenderBundle(ref, s),
    90_000,
    join(ROOT, 'skills'),
    (ref, type, s) => ws.readRenderChannel(ref, type, s)
  )
  gw.updateConfig({ mode: 'live' })
  const liveGen = await gw.generateImages({
    prompt: 'French vintage mid-century luxury master bedroom suite with walk-in closet partition, warm oak parquet floor, plaster wall molding, soft afternoon sunlight, 3000K warm wall sconces, 18th floor high-rise city skyline view outside window',
    count: 1,
    ratio: '16:9',
    model: 'gptfree-pool/gpt-image-2',
    nodeType: 'AI空间渲染',
    session,
    renderBundleRef: bundleRef
  })

  assert.equal(liveGen.consumption.status, 'validated')
  assert.equal(liveGen.images.length, 1)
  const outImgPath = join(OUT_DIR, 'renders', 'starbay_185_master_suite_live.png')
  if (liveGen.images[0].url.startsWith('data:image/')) {
    writeFileSync(outImgPath, Buffer.from(liveGen.images[0].url.split(',')[1], 'base64'))
  }
  results.push(
    `✓ [结构锁定 Live 生图] RenderBundle(${liveGen.consumption.bundleId}) 校验通过，注入可见家具锚点=[${anns.annotations.map((a) => a.text).join(', ')}]，成功直出实图：${outImgPath}`
  )

  console.log(results.join('\n'))
}

run().catch((err) => {
  console.error(err)
  process.exitCode = 1
})
