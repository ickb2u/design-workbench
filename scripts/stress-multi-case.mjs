import { build } from 'esbuild'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const ROOT = resolve(import.meta.dirname, '..')
const WORK_DIR = mkdtempSync(join(tmpdir(), 'dw-stress-multi-'))
const BUNDLE_DIR = join(WORK_DIR, 'bundles')
const OUT_DIR = join(WORK_DIR, 'outputs')
mkdirSync(BUNDLE_DIR, { recursive: true })
mkdirSync(OUT_DIR, { recursive: true })

const DRAFTSEAL_ROOT = join(ROOT, 'vendor', 'draftseal')

async function loadTs(entryRel) {
  const out = join(BUNDLE_DIR, entryRel.replace(/[^\w]+/g, '_') + '.mjs')
  await build({
    entryPoints: [join(ROOT, entryRel)],
    outfile: out,
    bundle: true,
    platform: 'node',
    format: 'esm',
    target: 'node20'
  })
  return import(pathToFileURL(out).href)
}

const report = {
  case1: { checks: [], bugs: [] },
  case2: { checks: [], bugs: [] },
  case3: { checks: [], bugs: [] },
  round2: { checks: [], bugs: [] }
}

function logCheck(bucket, name, pass, detail) {
  const mark = pass ? 'PASS' : 'FAIL'
  bucket.checks.push({ name, pass, detail })
  console.log(`  [${mark}] ${name}: ${detail}`)
}

function logBug(bucket, title, repro, actual, expected) {
  bucket.bugs.push({ title, repro, actual, expected })
  console.log(`  >>> BUG FOUND: ${title}`)
  console.log(`      Repro:    ${repro}`)
  console.log(`      Actual:   ${actual}`)
  console.log(`      Expected: ${expected}`)
}

// Geometry helpers for OBB penetration & point-in-polygon verification
function obbCorners2D(cx, cy, w, d, yawDeg) {
  const rad = (yawDeg * Math.PI) / 180
  const c = Math.cos(rad)
  const s = Math.sin(rad)
  const hw = w / 2
  const hd = d / 2
  const local = [
    [-hw, -hd],
    [hw, -hd],
    [hw, hd],
    [-hw, hd]
  ]
  return local.map(([lx, ly]) => [cx + lx * c - ly * s, cy + lx * s + ly * c])
}

function distPointToSeg(px, py, ax, ay, bx, by) {
  const dx = bx - ax
  const dy = by - ay
  const lenSq = dx * dx + dy * dy
  if (lenSq < 1e-9) return Math.hypot(px - ax, py - ay)
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lenSq))
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy))
}

function obbWallPenetrationMm(cx, cy, w, d, yawDeg, scene) {
  const vMap = new Map(scene.vertices.map((v) => [v.vertexId, v]))
  const corners = obbCorners2D(cx, cy, w, d, yawDeg)
  // Sample points along edges + corners
  const samples = [...corners]
  for (let i = 0; i < 4; i++) {
    const a = corners[i]
    const b = corners[(i + 1) % 4]
    for (let k = 1; k <= 7; k++) {
      const t = k / 8
      samples.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t])
    }
  }
  const penetrations = []
  for (const wall of scene.walls) {
    const a = vMap.get(wall.startVertexId)
    const b = vMap.get(wall.endVertexId)
    if (!a || !b) continue
    const halfT = wall.thicknessMm / 2
    let minD = Infinity
    for (const [px, py] of samples) {
      const d = distPointToSeg(px, py, a.xMm, a.yMm, b.xMm, b.yMm)
      if (d < minD) minD = d
    }
    const pen = halfT - minD
    if (pen > 1.5) {
      penetrations.push({ wallId: wall.wallId, penetrationMm: Number(pen.toFixed(1)) })
    }
  }
  return penetrations
}

function pointInPolygon(x, y, poly) {
  let inside = false
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i]
    const [xj, yj] = poly[j]
    const intersect = yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi
    if (intersect) inside = !inside
  }
  return inside
}

try {
  const contractMod = await loadTs('src/shared/sceneContract.ts')
  const compilerMod = await loadTs('src/shared/geometry/compiler.ts')
  const camMathMod = await loadTs('src/shared/geometry/cameraMath.ts')
  const dxfMod = await loadTs('src/shared/geometry/dxfParser.ts')
  const catalogMod = await loadTs('src/renderer/src/components/studio3d/furnitureCatalog.ts')
  const meshMod = await loadTs('src/renderer/src/components/studio3d/furnitureMeshBuilder.ts')
  const helpersMod = await loadTs('src/renderer/src/components/studio3d/studioHelpers.ts')
  const draftsealMod = await loadTs('src/main/cad/draftsealBridge.ts')
  const htmlDeckMod = await loadTs('src/main/presentation/htmlDeckBuilder.ts')
  const jianyingMod = await loadTs('src/main/video/jianyingDraft.ts')
  const THREE = await import('three')

  const probe = await draftsealMod.probeDraftSeal(DRAFTSEAL_ROOT)
  console.log(`DraftSeal probe: available=${probe.available} version=${probe.version ?? 'n/a'} ezdxf=${probe.ezdxfVersion ?? 'n/a'}`)

  // =========================================================================
  // INSTANCE 1: 48㎡ Ultra-Compact L-Shaped Bachelor Apartment
  // =========================================================================
  console.log('\n================ INSTANCE 1: 48㎡ 极小紧凑 L 型单身公寓 ================')
  // Outer L: (0,0)-(8000,0)-(8000,4000)-(4000,4000)-(4000,8000)-(0,8000) => 32 + 16 = 48㎡
  const lPolygon = [
    [0, 0],
    [8000, 0],
    [8000, 4000],
    [4000, 4000],
    [4000, 8000],
    [0, 8000]
  ]
  const case1Scene = {
    schemaVersion: 1,
    sceneId: 'apt-48-l-compact',
    revision: 1,
    coordinates: contractMod.SCENE_COORDINATES,
    source: { assetId: 'apt-48-plan', calibrationRevision: 1 },
    level: { levelId: '12F', elevationMm: 0 },
    vertices: [
      { vertexId: 'v1', xMm: 0, yMm: 0 },
      { vertexId: 'v2s', xMm: 2200, yMm: 0 },
      { vertexId: 'v2', xMm: 8000, yMm: 0 },
      { vertexId: 'v3', xMm: 8000, yMm: 4000 },
      { vertexId: 'v4', xMm: 4000, yMm: 4000 },
      { vertexId: 'v5', xMm: 4000, yMm: 8000 },
      { vertexId: 'v6', xMm: 0, yMm: 8000 },
      { vertexId: 'vw1', xMm: 0, yMm: 1200 },
      { vertexId: 'vw2', xMm: 0, yMm: 2800 },
      { vertexId: 'vb-corner', xMm: 2200, yMm: 2800 },
      { vertexId: 'v-stub-end', xMm: 950, yMm: 1200 }
    ],
    walls: [
      { wallId: 'w-south-bath', startVertexId: 'v1', endVertexId: 'v2s', thicknessMm: 200, heightMm: 2700 },
      { wallId: 'w-south-main', startVertexId: 'v2s', endVertexId: 'v2', thicknessMm: 200, heightMm: 2700 },
      { wallId: 'w-east', startVertexId: 'v2', endVertexId: 'v3', thicknessMm: 200, heightMm: 2700 },
      { wallId: 'w-inner-h', startVertexId: 'v3', endVertexId: 'v4', thicknessMm: 200, heightMm: 2700 },
      { wallId: 'w-inner-v', startVertexId: 'v4', endVertexId: 'v5', thicknessMm: 200, heightMm: 2700 },
      { wallId: 'w-north', startVertexId: 'v5', endVertexId: 'v6', thicknessMm: 200, heightMm: 2700 },
      { wallId: 'w-west-upper', startVertexId: 'v6', endVertexId: 'vw2', thicknessMm: 200, heightMm: 2700 },
      { wallId: 'w-west-mid', startVertexId: 'vw2', endVertexId: 'vw1', thicknessMm: 200, heightMm: 2700 },
      { wallId: 'w-west-lower', startVertexId: 'vw1', endVertexId: 'v1', thicknessMm: 200, heightMm: 2700 },
      // Narrow 100mm partition walls
      { wallId: 'w-bath-n', startVertexId: 'vw2', endVertexId: 'vb-corner', thicknessMm: 100, heightMm: 2700 },
      { wallId: 'w-bath-e', startVertexId: 'vb-corner', endVertexId: 'v2s', thicknessMm: 100, heightMm: 2700 },
      // Narrow 80mm shower stub
      { wallId: 'w-shower-stub', startVertexId: 'vw1', endVertexId: 'v-stub-end', thicknessMm: 80, heightMm: 2700 }
    ],
    openings: [
      { openingId: 'door-entry', wallId: 'w-south-main', kind: 'door', startMm: 400, endMm: 1300, bottomMm: 0, topMm: 2100 },
      { openingId: 'win-south', wallId: 'w-south-main', kind: 'window', startMm: 2600, endMm: 4600, bottomMm: 800, topMm: 2250 },
      { openingId: 'win-east', wallId: 'w-east', kind: 'window', startMm: 900, endMm: 2500, bottomMm: 800, topMm: 2250 },
      { openingId: 'win-north', wallId: 'w-north', kind: 'window', startMm: 800, endMm: 2800, bottomMm: 750, topMm: 2250 },
      { openingId: 'door-bath', wallId: 'w-bath-e', kind: 'door', startMm: 800, endMm: 1600, bottomMm: 0, topMm: 2050 }
    ],
    furnitureBoxes: [],
    cameras: []
  }

  // 1.1 Validate & compile L-shape IR
  try {
    contractMod.validateFloorplanSceneIR(case1Scene)
    const compiled1 = compilerMod.compileFloorplanScene(case1Scene)
    logCheck(report.case1, 'L-shape IR validate & compile', true, `triangles=${compiled1.triangles.length}`)
  } catch (e) {
    logCheck(report.case1, 'L-shape IR validate & compile', false, e.message)
  }

  // 1.2 Furniture wall-snapping tests (0°, 90°, 45°, inner corner, stub extension, deep overlap, NaN)
  // 1.2a: 90° rotated 1.5m bed (1500x2000) near east wall (x=8000, t=200 => inner=7900, halfProj=2000/2=1000 => target x=6900)
  {
    const res = catalogMod.snapFurnitureToWalls(6800, 2000, [1500, 2000, 1080], 90, case1Scene, 260)
    const pens = obbWallPenetrationMm(res.xMm, res.yMm, 1500, 2000, 90, case1Scene)
    const ok = res.snapped && res.wallId === 'w-east' && res.xMm === 6900 && pens.length === 0
    logCheck(report.case1, '90° rotated bed snap to east wall', ok, `res=${JSON.stringify(res)} pens=${JSON.stringify(pens)}`)
  }

  // 1.2b: 45° rotated desk (1200x600) near south wall (y=0, t=200 => inner=100, halfProj=(1200+600)*sqrt(2)/4=636.4 => target y=736)
  {
    const res = catalogMod.snapFurnitureToWalls(5000, 820, [1200, 600, 750], 45, case1Scene, 260)
    const pens = obbWallPenetrationMm(res.xMm, res.yMm, 1200, 600, 45, case1Scene)
    const ok = res.snapped && res.wallId === 'w-south-main' && Math.abs(res.yMm - 736) <= 1 && pens.length === 0
    logCheck(report.case1, '45° rotated desk snap to south wall', ok, `res=${JSON.stringify(res)} pens=${JSON.stringify(pens)}`)
  }

  // 1.2c: 45° rotated sofa (2400x900) placed in inner L-corner near (4600, 3200) — check if snapping to one wall penetrates the perpendicular wall!
  {
    // w-inner-h is y=4000 (x=4000..8000, t=200 => inner y=3900).
    // For 45° sofa [2400, 900], halfProj = (2400+900)*sqrt(2)/4 = 1166.7mm => target y = 3900 - 1167 = 2733.
    // Put center at (4700, 2900): close to w-inner-h (y=4000), but x=4700 - 1167 = 3533 < 4000! Wait: w-inner-v is x=4000 (y=4000..8000),
    // so let's test the NE corner of the lower wing: near (6900, 2900) where BOTH w-east (x=8000) and w-inner-h (y=4000) meet!
    const res = catalogMod.snapFurnitureToWalls(6850, 2850, [2400, 900, 850], 45, case1Scene, 260)
    const pens = obbWallPenetrationMm(res.xMm, res.yMm, 2400, 900, 45, case1Scene)
    logCheck(report.case1, '45° rotated sofa near 90° corner (w-east & w-inner-h)', pens.length === 0, `res=${JSON.stringify(res)} pens=${JSON.stringify(pens)}`)
    if (res.snapped && pens.length > 0) {
      logBug(
        report.case1,
        '2D 贴墙吸附仅约束单面最近墙，角落处吸附后家具 OBB 穿透相邻垂直墙体',
        '48㎡ L 型户型中，将 45° 旋转三人沙发 [2400,900,850] 放在角落 (6850, 2850) 调用 snapFurnitureToWalls',
        `吸附至 ${res.wallId} 后中心=(${res.xMm}, ${res.yMm})，穿透相邻墙体: ${JSON.stringify(pens)}`,
        '吸附应同时检查并约束相邻垂直墙体（双墙角吸附），保证 0mm 穿墙'
      )
    }
  }

  // 1.2d: Furniture placed 150mm beyond end of w-shower-stub (ends at x=950, y=1200) -> snapping to wall extension in mid-air!
  {
    const res = catalogMod.snapFurnitureToWalls(1100, 1650, [600, 600, 850], 0, case1Scene, 260)
    const snappedToAirStub = res.snapped && res.wallId === 'w-shower-stub'
    logCheck(report.case1, 'Snap beyond stub wall endpoint (along=len+150mm)', !snappedToAirStub, `res=${JSON.stringify(res)}`)
    if (snappedToAirStub) {
      logBug(
        report.case1,
        'snapFurnitureToWalls 允许沿墙体延长线超出端点 200mm 吸附，导致家具在悬空区域误吸附到短隔断墙',
        '在短隔断墙 w-shower-stub (0,1200)->(950,1200) 端点外 150mm 处 (1100, 1650) 放置 600x600 洗衣机调用 snapFurnitureToWalls',
        `snapped=true, wallId=${res.wallId}, 吸附到 (${res.xMm}, ${res.yMm})（家具实际在墙端之外悬空）`,
        'along 投影检查应基于家具边缘与墙体实际区间的重叠（或禁止中心点超出墙端后误吸短墙延长线）'
      )
    }
  }

  // 1.2e: Furniture already deeply overlapping a wall (signedDist = 150mm < targetDist = 550mm => gap=400 > 260)
  {
    const res = catalogMod.snapFurnitureToWalls(5000, 150, [2400, 900, 850], 0, case1Scene, 260)
    const pens = obbWallPenetrationMm(res.xMm, res.yMm, 2400, 900, 0, case1Scene)
    logCheck(report.case1, 'Deep wall penetration auto-eject on snap', res.snapped && pens.length === 0, `res=${JSON.stringify(res)} pens=${JSON.stringify(pens)}`)
    if (!res.snapped && pens.length > 0) {
      logBug(
        report.case1,
        '家具拖入墙体较深时（穿墙深度 > snapThresholdMm），snapFurnitureToWalls 放弃吸附并允许严重穿墙',
        '将三人沙发 [2400,900,850] 拖至距南墙中心线 150mm 处 (5000, 150)，调用 snapFurnitureToWalls(..., 260)',
        `snapped=false，保持原位 (5000, 150)，穿墙深度 ${pens[0].penetrationMm}mm`,
        '当 |signedDist| < targetDist（已发生穿墙）时应始终推回至墙表面，而非因 gap > threshold 放任穿墙'
      )
    }
  }

  // 1.2f: NaN inputs to snapFurnitureToWalls
  {
    const resNanYaw = catalogMod.snapFurnitureToWalls(5000, 600, [2400, 900, 850], NaN, case1Scene, 260)
    const resNanPos = catalogMod.snapFurnitureToWalls(NaN, 600, [2400, 900, 850], 0, case1Scene, 260)
    const hasNan = Number.isNaN(resNanYaw.xMm) || Number.isNaN(resNanYaw.yMm) || Number.isNaN(resNanPos.xMm)
    logCheck(report.case1, 'NaN input guard in snapFurnitureToWalls', !hasNan, `nanYaw=${JSON.stringify(resNanYaw)} nanPos=${JSON.stringify(resNanPos)}`)
  }

  // 1.3 DraftSeal CAD export for 48㎡ L-shaped apartment
  if (probe.available) {
    try {
      const spec1 = draftsealMod.compileSceneToDraftSealSpec(case1Scene, '48㎡ 极小紧凑 L 型单身公寓平面图')
      const roomAt = spec1.rooms[0].at
      const insideL = pointInPolygon(roomAt[0], roomAt[1], lPolygon)
      logCheck(report.case1, 'DraftSeal L-shape room label inside apartment polygon', insideL, `roomAt=${JSON.stringify(roomAt)} insideL=${insideL}`)
      if (!insideL) {
        logBug(
          report.case1,
          'DraftSeal 房间标签采样点仅在全局包围盒内求最大墙距，L 型等凹多边形户型的房间标签被放到户型室外空腔',
          '对 48㎡ L 型单身公寓（外轮廓含 [4000..8000]x[4000..8000] 凹缺口）调用 compileSceneToDraftSealSpec / exportDraftSealCad',
          `rooms[0].at = [${roomAt[0]}, ${roomAt[1]}]，位于 L 型户型室外缺口区域（pointInPolygon=false）`,
          '房间标签坐标必须位于闭合室内多边形内部（需做射线法室内判定并按真实房间分区标注）'
        )
      }

      const res1 = await draftsealMod.exportDraftSealCad(
        case1Scene,
        join(OUT_DIR, 'case1'),
        '48㎡ 极小紧凑 L 型单身公寓施工平面图',
        DRAFTSEAL_ROOT
      )
      const qaRaw1 = existsSync(res1.qaPath) ? JSON.parse(readFileSync(res1.qaPath, 'utf-8')) : null
      const dxfSize = existsSync(res1.dxfPath) ? statSync(res1.dxfPath).size : 0
      logCheck(
        report.case1,
        'DraftSeal CAD export (48㎡ L-shape)',
        existsSync(res1.dxfPath) && dxfSize > 0,
        `dxf=${(dxfSize / 1024).toFixed(1)}KB qaPassed=${res1.qaPassed} qaIssueCount=${res1.qaIssueCount} qaKeys=${qaRaw1 ? Object.keys(qaRaw1).join(',') : 'none'}`
      )
      console.log(`    [INFO] Case 1 qa.json:`, JSON.stringify(qaRaw1))
      // Check if bridge mis-parsed qa.json!
      if (qaRaw1) {
        const realFailures = Array.isArray(qaRaw1.checks)
          ? qaRaw1.checks.filter((c) => c.passed === false || c.ok === false || c.status === 'fail' || c.status === 'error')
          : []
        const realPassed = qaRaw1.passed ?? qaRaw1.ok ?? (realFailures.length === 0)
        if (realPassed === false && res1.qaPassed === true) {
          logBug(
            report.case1,
            'draftsealBridge 解析 qa.json 字段不匹配，实际 QA 未通过却返回 qaPassed=true',
            '导出 48㎡ L 型公寓后对比 qa.json 与 exportDraftSealCad 返回值',
            `qaPassed=${res1.qaPassed}, qaIssueCount=${res1.qaIssueCount}`,
            `与 qa.json 真实结果一致 (${JSON.stringify(qaRaw1).slice(0, 200)})`
          )
        }
      }
    } catch (e) {
      logCheck(report.case1, 'DraftSeal CAD export (48㎡ L-shape)', false, e.message)
      logBug(report.case1, '48㎡ L 型公寓 DraftSeal CAD 导出异常', '调用 exportDraftSealCad', e.message, '成功生成 plan.dxf / preview.png / qa.json')
    }
  }

  // =========================================================================
  // INSTANCE 2: 220㎡ Large 4-Bedroom Old House Renovation
  // =========================================================================
  console.log('\n================ INSTANCE 2: 220㎡ 大平层 4 室老房翻新 ================')
  // Outer shell: 16000mm x 13800mm = 220.8㎡
  let case2Scene = {
    schemaVersion: 1,
    sceneId: 'flat-220-4br-reno',
    revision: 1,
    coordinates: contractMod.SCENE_COORDINATES,
    source: { assetId: 'flat-220-dxf', calibrationRevision: 1 },
    level: { levelId: '6F', elevationMm: 0 },
    vertices: [
      { vertexId: 'v-sw', xMm: 0, yMm: 0 },
      { vertexId: 'v-se', xMm: 16000, yMm: 0 },
      { vertexId: 'v-ne', xMm: 16000, yMm: 13800 },
      { vertexId: 'v-nw', xMm: 0, yMm: 13800 }
    ],
    walls: [
      { wallId: 'w-south', startVertexId: 'v-sw', endVertexId: 'v-se', thicknessMm: 240, heightMm: 3000 },
      { wallId: 'w-east', startVertexId: 'v-se', endVertexId: 'v-ne', thicknessMm: 240, heightMm: 3000 },
      { wallId: 'w-north', startVertexId: 'v-ne', endVertexId: 'v-nw', thicknessMm: 240, heightMm: 3000 },
      { wallId: 'w-west', startVertexId: 'v-nw', endVertexId: 'v-sw', thicknessMm: 240, heightMm: 3000 }
    ],
    openings: [
      // Place an opening on w-south BEFORE splitting so we test opening relocation during splitWall!
      { openingId: 'win-south-living', wallId: 'w-south', kind: 'window', startMm: 6200, endMm: 9800, bottomMm: 600, topMm: 2500 },
      { openingId: 'win-north-bed2', wallId: 'w-north', kind: 'window', startMm: 11800, endMm: 14200, bottomMm: 800, topMm: 2400 }
    ],
    furnitureBoxes: [],
    cameras: []
  }

  // 2.1 Continuous splitWall + T-junctions + 4-way cross junctions via applyScenePatch
  try {
    // Patch 1: Split outer walls continuously (south x=5200 & x=10800, north x=10800 & x=5200, west y=7000, east y=7000)
    case2Scene = contractMod.applyScenePatch(case2Scene, {
      schemaVersion: 1,
      baseRevision: case2Scene.revision,
      operations: [
        { type: 'splitWall', wallId: 'w-south', vertexId: 'v-s1', newWallId: 'w-south-2', atMm: 5200 },
        { type: 'splitWall', wallId: 'w-south-2', vertexId: 'v-s2', newWallId: 'w-south-3', atMm: 5600 },
        { type: 'splitWall', wallId: 'w-north', vertexId: 'v-n1', newWallId: 'w-north-2', atMm: 5200 },
        { type: 'splitWall', wallId: 'w-north-2', vertexId: 'v-n2', newWallId: 'w-north-3', atMm: 5600 },
        { type: 'splitWall', wallId: 'w-east', vertexId: 'v-e1', newWallId: 'w-east-2', atMm: 7000 },
        { type: 'splitWall', wallId: 'w-west', vertexId: 'v-w1', newWallId: 'w-west-2', atMm: 6800 }
      ]
    })

    // Verify win-south-living relocated onto w-south-2 with startMm=1000, endMm=4600
    const relocatedWin = case2Scene.openings.find((o) => o.openingId === 'win-south-living')
    const relocatedOk = relocatedWin && relocatedWin.wallId === 'w-south-2' && relocatedWin.startMm === 1000 && relocatedWin.endMm === 4600
    logCheck(report.case2, 'Continuous splitWall & opening relocation', relocatedOk, `win-south-living=${JSON.stringify(relocatedWin)}`)

    // Patch 2: Add interior partition walls forming 6 rooms (multiple T-junctions + 2 four-way junctions at (5200,7000) and (10800,7000))
    case2Scene = contractMod.applyScenePatch(case2Scene, {
      schemaVersion: 1,
      baseRevision: case2Scene.revision,
      operations: [
        { type: 'putVertex', vertex: { vertexId: 'v-c1', xMm: 5200, yMm: 7000 } },
        { type: 'putVertex', vertex: { vertexId: 'v-c2', xMm: 10800, yMm: 7000 } },
        // Vertical partition walls (150mm)
        { type: 'putWall', wall: { wallId: 'w-int-v1-s', startVertexId: 'v-s1', endVertexId: 'v-c1', thicknessMm: 150, heightMm: 3000 } },
        { type: 'putWall', wall: { wallId: 'w-int-v1-n', startVertexId: 'v-c1', endVertexId: 'v-n2', thicknessMm: 150, heightMm: 3000 } },
        { type: 'putWall', wall: { wallId: 'w-int-v2-s', startVertexId: 'v-s2', endVertexId: 'v-c2', thicknessMm: 150, heightMm: 3000 } },
        { type: 'putWall', wall: { wallId: 'w-int-v2-n', startVertexId: 'v-c2', endVertexId: 'v-n1', thicknessMm: 150, heightMm: 3000 } },
        // Horizontal partition walls (150mm)
        { type: 'putWall', wall: { wallId: 'w-int-h-w', startVertexId: 'v-w1', endVertexId: 'v-c1', thicknessMm: 150, heightMm: 3000 } },
        { type: 'putWall', wall: { wallId: 'w-int-h-mid', startVertexId: 'v-c1', endVertexId: 'v-c2', thicknessMm: 150, heightMm: 3000 } },
        { type: 'putWall', wall: { wallId: 'w-int-h-e', startVertexId: 'v-c2', endVertexId: 'v-e1', thicknessMm: 150, heightMm: 3000 } },
        // Interior doors (keeping solid wall sections for occlusion test!)
        { type: 'putOpening', opening: { openingId: 'door-master', wallId: 'w-int-v1-s', kind: 'door', startMm: 5200, endMm: 6100, bottomMm: 0, topMm: 2150 } },
        { type: 'putOpening', opening: { openingId: 'door-study', wallId: 'w-int-v2-s', kind: 'door', startMm: 5200, endMm: 6100, bottomMm: 0, topMm: 2150 } },
        { type: 'putOpening', opening: { openingId: 'door-kitchen', wallId: 'w-int-h-mid', kind: 'door', startMm: 2200, endMm: 3200, bottomMm: 0, topMm: 2150 } }
      ]
    })

    // Patch 3: Add 12 furniture items across rooms
    const cat = (name) => catalogMod.FURNITURE_CATALOG.find((i) => i.name === name)
    const furnList = [
      // Living room (center-south: x=5200..10800, y=0..7000) — VISIBLE from living room camera
      { id: 'f01_living_sofa', item: cat('三人沙发'), x: 8000, y: 4500, yaw: 0 },
      { id: 'f02_living_table', item: cat('茶几'), x: 8000, y: 3200, yaw: 0 },
      { id: 'f03_living_tvstand', item: cat('电视柜'), x: 8000, y: 5800, yaw: 0 },
      { id: 'f04_living_lamp', item: cat('落地灯'), x: 6400, y: 4600, yaw: 0 },
      { id: 'f05_living_armchair', item: cat('单人沙发'), x: 9600, y: 3600, yaw: -30 },
      // Master Bedroom (SW: x=0..5200, y=0..7000) — COMPLETELY OCCLUDED by w-int-v1-s (x=5200)
      { id: 'f06_master_bed', item: cat('双人床 1.8m'), x: 2400, y: 3200, yaw: 0 },
      { id: 'f07_master_wardrobe', item: cat('衣柜'), x: 2400, y: 6200, yaw: 0 },
      { id: 'f08_master_nightstand', item: cat('床头柜'), x: 1100, y: 3200, yaw: 0 },
      // Study (SE: x=10800..16000, y=0..7000) — COMPLETELY OCCLUDED by w-int-v2-s (x=10800)
      { id: 'f09_study_desk', item: cat('长书桌'), x: 13500, y: 2800, yaw: 0 },
      { id: 'f10_study_bookshelf', item: cat('大书架'), x: 15000, y: 3500, yaw: 90 },
      // Bedroom 3 (NE: x=10800..16000, y=7000..13800) — COMPLETELY OCCLUDED behind 2 partition walls
      { id: 'f11_bed3_bed', item: cat('单人床'), x: 13500, y: 10500, yaw: 0 },
      // Bedroom 2 (NW: x=0..5200, y=7000..13800) — COMPLETELY OCCLUDED behind 2 partition walls
      { id: 'f12_bed2_bed', item: cat('双人床 1.5m'), x: 2500, y: 10500, yaw: 0 }
    ]

    case2Scene = contractMod.applyScenePatch(case2Scene, {
      schemaVersion: 1,
      baseRevision: case2Scene.revision,
      operations: furnList.map((f) => ({
        type: 'putFurnitureBox',
        furnitureBox: {
          ...catalogMod.createFurnitureBoxFromCatalog(f.item, f.x, f.y, f.yaw),
          furnitureId: f.id
        }
      }))
    })

    const compiled2 = compilerMod.compileFloorplanScene(case2Scene)
    logCheck(report.case2, '220㎡ complex topology (T + 4-way + 12 furniture) compile', true, `walls=${case2Scene.walls.length} triangles=${compiled2.triangles.length}`)

    // 2.2 First-person walk latched camera: Living room looking North
    const walkCamNorth = helpersMod.cameraSpecFromWalkState([8000, 1200, 1600], Math.PI / 2, -0.1, 'cam-walk-north')
    const depthNorth = camMathMod.rasterizeDepthMm(compiled2, walkCamNorth, helpersMod.STUDIO_RENDER_PROFILE)
    const annNorth = camMathMod.generateFurnitureAnnotations(case2Scene, walkCamNorth, helpersMod.STUDIO_RENDER_PROFILE, depthNorth)
    const annotatedIdsNorth = annNorth.annotations.map((a) => a.entityId)
    const occludedIds = ['f06_master_bed', 'f07_master_wardrobe', 'f08_master_nightstand', 'f09_study_desk', 'f10_study_bookshelf', 'f11_bed3_bed', 'f12_bed2_bed']
    const falsePosNorth = annotatedIdsNorth.filter((id) => occludedIds.includes(id))
    logCheck(
      report.case2,
      'Walk camera North: living room visible & occluded rooms NOT labeled',
      annotatedIdsNorth.length >= 3 && falsePosNorth.length === 0,
      `annotated=[${annotatedIdsNorth.join(', ')}] falsePositives=[${falsePosNorth.join(', ')}]`
    )

    // 2.3 First-person walk latched camera: Living room looking straight WEST through solid wall at Master Bed
    const walkCamWest = helpersMod.cameraSpecFromWalkState([6400, 3200, 1500], Math.PI, -0.05, 'cam-walk-west-wall')
    const depthWest = camMathMod.rasterizeDepthMm(compiled2, walkCamWest, helpersMod.STUDIO_RENDER_PROFILE)
    const annWest = camMathMod.generateFurnitureAnnotations(case2Scene, walkCamWest, helpersMod.STUDIO_RENDER_PROFILE, depthWest)
    const annotatedIdsWest = annWest.annotations.map((a) => a.entityId)
    const leakedMaster = annotatedIdsWest.filter((id) => id.startsWith('f06_') || id.startsWith('f07_') || id.startsWith('f08_'))
    logCheck(
      report.case2,
      'Walk camera West facing solid partition wall: Master Bed strictly occluded',
      leakedMaster.length === 0,
      `annotated=[${annotatedIdsWest.join(', ')}] leakedMaster=[${leakedMaster.join(', ')}]`
    )
    if (leakedMaster.length > 0) {
      logBug(
        report.case2,
        '隔墙完全遮挡的卧室家具被误标红字',
        '机位 [6400,3200,1500] 朝西正对实体隔墙 w-int-v1-s，主卧家具位于墙后',
        `误标家具: ${leakedMaster.join(', ')}`,
        '被实体隔墙完全遮挡的家具标注集合应为空'
      )
    }

    // 2.4 Extreme pitch in cameraSpecFromWalkState (pitch = +Math.PI/2, looking straight up)
    try {
      const camZenith = helpersMod.cameraSpecFromWalkState([8000, 3500, 1600], 0, Math.PI / 2, 'cam-walk-zenith')
      contractMod.validateCameraSpec(camZenith)
      const qNorm = Math.hypot(...camZenith.orientationXyzw)
      logCheck(report.case2, 'Walk camera extreme pitch (+90° zenith)', Math.abs(qNorm - 1) <= 1e-6, `q=${JSON.stringify(camZenith.orientationXyzw)}`)
    } catch (e) {
      logCheck(report.case2, 'Walk camera extreme pitch (+90° zenith)', false, e.message)
      logBug(
        report.case2,
        'cameraSpecFromWalkState / lookAtQuaternionScene 在俯仰角 ±90° 时产生奇异矩阵/非法四元数导致崩溃',
        '调用 cameraSpecFromWalkState([8000, 3500, 1600], 0, Math.PI / 2, "cam-walk-zenith") 并校验 validateCameraSpec',
        `抛出异常: ${e.message}`,
        '应限制 pitchRad 范围（如 [-89°, +89°]）或退化时切换备用 up 轴，确保始终输出合法单位四元数'
      )
    }

    // 2.5 DraftSeal CAD export for 220㎡ 4-bedroom apartment
    if (probe.available) {
      try {
        const spec2 = draftsealMod.compileSceneToDraftSealSpec(case2Scene, '220㎡ 大平层 4 室老房翻新施工平面图')
        // Check min distance of room label to any wall
        let minLabelWallDist = Infinity
        for (const w of spec2.walls) {
          const d = distPointToSeg(spec2.rooms[0].at[0], spec2.rooms[0].at[1], w.axis[0][0], w.axis[0][1], w.axis[1][0], w.axis[1][1])
          if (d < minLabelWallDist) minLabelWallDist = d
        }
        const res2 = await draftsealMod.exportDraftSealCad(
          case2Scene,
          join(OUT_DIR, 'case2'),
          '220㎡ 大平层 4 室老房翻新施工平面图',
          DRAFTSEAL_ROOT
        )
        const qaRaw2 = existsSync(res2.qaPath) ? JSON.parse(readFileSync(res2.qaPath, 'utf-8')) : null
        const dxfSize2 = existsSync(res2.dxfPath) ? statSync(res2.dxfPath).size : 0
        logCheck(
          report.case2,
          'DraftSeal CAD export (220㎡ 4BR)',
          existsSync(res2.dxfPath) && dxfSize2 > 0 && res2.qaPassed,
          `dxf=${(dxfSize2 / 1024).toFixed(1)}KB qaPassed=${res2.qaPassed} qaIssueCount=${res2.qaIssueCount} labelWallDist=${minLabelWallDist.toFixed(0)}mm roomsCount=${spec2.rooms.length}`
        )
        console.log(`    [INFO] Case 2 qa.json:`, JSON.stringify(qaRaw2))
        if (!res2.qaPassed || (qaRaw2 && qaRaw2.ok === false)) {
          logBug(
            report.case2,
            '220㎡ 大平层导出 DraftSeal CAD 因硬编码 A3 1:50 图幅/比例或标注布局触发 QA 失败',
            '对 16000mm × 13800mm (220㎡) 4 室户型调用 exportDraftSealCad',
            `qaPassed=${res2.qaPassed}, qaIssueCount=${res2.qaIssueCount}, qa.json=${JSON.stringify(qaRaw2)}`,
            '应根据户型包围盒动态选择图幅与比例（如 A3 1:100 或 A2 1:50），并使 QA 通过'
          )
        }
        if (spec2.rooms.length === 1) {
          logCheck(report.case2, 'DraftSeal multi-room label generation', false, `220㎡ 6-room floorplan only emitted ${spec2.rooms.length} room label ("${spec2.rooms[0].name}")`)
        }
      } catch (e) {
        logCheck(report.case2, 'DraftSeal CAD export (220㎡ 4BR)', false, e.message)
        logBug(report.case2, '220㎡ 4 室大平层 DraftSeal CAD 导出崩溃', '调用 exportDraftSealCad', e.message, '成功导出且 QA 通过')
      }
    }
  } catch (e) {
    logCheck(report.case2, 'Instance 2 pipeline', false, e.message)
  }

  // =========================================================================
  // INSTANCE 3: Harsh Boundary & Error Recovery Stress Test
  // =========================================================================
  console.log('\n================ INSTANCE 3: 恶劣边界与异常恢复压测 ================')

  // 3A. Ultra-short wall (50mm long, 240mm thick in a 90° corner)
  {
    const shortWallScene = {
      schemaVersion: 1,
      sceneId: 'short-wall-test',
      revision: 1,
      coordinates: contractMod.SCENE_COORDINATES,
      source: { assetId: 'short-wall', calibrationRevision: 1 },
      level: { levelId: '1F', elevationMm: 0 },
      vertices: [
        { vertexId: 'v1', xMm: 0, yMm: 0 },
        { vertexId: 'v2', xMm: 50, yMm: 0 },
        { vertexId: 'v3', xMm: 50, yMm: 3000 }
      ],
      walls: [
        { wallId: 'w-tiny', startVertexId: 'v1', endVertexId: 'v2', thicknessMm: 240, heightMm: 2800 },
        { wallId: 'w-tall', startVertexId: 'v2', endVertexId: 'v3', thicknessMm: 240, heightMm: 2800 }
      ],
      openings: [],
      furnitureBoxes: [],
      cameras: []
    }
    let irValid = false
    try {
      contractMod.validateFloorplanSceneIR(shortWallScene)
      irValid = true
    } catch (e) {
      logCheck(report.case3, 'Ultra-short wall (50mm, t=240mm) IR validation', true, `Rejected at IR: ${e.message}`)
    }
    if (irValid) {
      try {
        compilerMod.compileFloorplanScene(shortWallScene)
        logCheck(report.case3, 'Ultra-short wall (50mm, t=240mm) compile', true, 'Compiled')
      } catch (e) {
        logCheck(report.case3, 'Ultra-short wall (50mm, t=240mm) IR vs compiler consistency', false, `IR passed but compiler threw: ${e.message}`)
        logBug(
          report.case3,
          '极短墙体（长 50mm < 拐角斜接退距 120mm）通过了 validateFloorplanSceneIR 却在 compileFloorplanScene 崩溃',
          '构造 50mm 长、240mm 厚且与垂直墙成 90° 拐角的场景，依次调用 validateFloorplanSceneIR 和 compileFloorplanScene',
          `validateFloorplanSceneIR 通过，随后 compileFloorplanScene 抛出: ${e.message}`,
          'validateFloorplanSceneIR 应拦截墙长小于拐角斜接净距的退化墙体（或在编译期降级处理），避免契约校验与编译器不一致'
        )
      }
    }
  }

  // 3B. Out-of-bounds / overlapping openings
  {
    const baseRect = {
      schemaVersion: 1,
      sceneId: 'opening-edge',
      revision: 1,
      coordinates: contractMod.SCENE_COORDINATES,
      source: { assetId: 'op-test', calibrationRevision: 1 },
      level: { levelId: '1F', elevationMm: 0 },
      vertices: [
        { vertexId: 'v1', xMm: 0, yMm: 0 },
        { vertexId: 'v2', xMm: 4000, yMm: 0 }
      ],
      walls: [
        { wallId: 'w1', startVertexId: 'v1', endVertexId: 'v2', thicknessMm: 240, heightMm: 2800 }
      ],
      openings: [],
      furnitureBoxes: [],
      cameras: []
    }
    const badOpeningCases = [
      { label: 'negative startMm', openings: [{ openingId: 'o1', wallId: 'w1', kind: 'door', startMm: -50, endMm: 900, bottomMm: 0, topMm: 2100 }] },
      { label: 'endMm > wallLength', openings: [{ openingId: 'o1', wallId: 'w1', kind: 'window', startMm: 3500, endMm: 4500, bottomMm: 800, topMm: 2200 }] },
      { label: 'topMm > wallHeight', openings: [{ openingId: 'o1', wallId: 'w1', kind: 'window', startMm: 1000, endMm: 2000, bottomMm: 800, topMm: 3100 }] },
      {
        label: 'overlapping openings',
        openings: [
          { openingId: 'o1', wallId: 'w1', kind: 'window', startMm: 1000, endMm: 2200, bottomMm: 800, topMm: 2200 },
          { openingId: 'o2', wallId: 'w1', kind: 'door', startMm: 1800, endMm: 2800, bottomMm: 0, topMm: 2100 }
        ]
      }
    ]
    let allCaught = true
    for (const c of badOpeningCases) {
      try {
        contractMod.validateFloorplanSceneIR({ ...baseRect, openings: c.openings })
        allCaught = false
        logCheck(report.case3, `Bad opening (${c.label}) rejected`, false, 'UNEXPECTEDLY ACCEPTED')
      } catch (e) {
        logCheck(report.case3, `Bad opening (${c.label}) rejected`, true, e.message)
      }
    }
    void allCaught
  }

  // 3C. Unclosed polygon (U-shape 3 walls) -> compile + DraftSeal CAD export
  {
    const unclosedScene = {
      schemaVersion: 1,
      sceneId: 'unclosed-u-shape',
      revision: 1,
      coordinates: contractMod.SCENE_COORDINATES,
      source: { assetId: 'u-shape', calibrationRevision: 1 },
      level: { levelId: '1F', elevationMm: 0 },
      vertices: [
        { vertexId: 'v1', xMm: 0, yMm: 0 },
        { vertexId: 'v2', xMm: 5000, yMm: 0 },
        { vertexId: 'v3', xMm: 5000, yMm: 4000 },
        { vertexId: 'v4', xMm: 0, yMm: 4000 }
      ],
      walls: [
        { wallId: 'w1', startVertexId: 'v1', endVertexId: 'v2', thicknessMm: 240, heightMm: 2800 },
        { wallId: 'w2', startVertexId: 'v2', endVertexId: 'v3', thicknessMm: 240, heightMm: 2800 },
        { wallId: 'w3', startVertexId: 'v3', endVertexId: 'v4', thicknessMm: 240, heightMm: 2800 }
      ],
      openings: [],
      furnitureBoxes: [],
      cameras: []
    }
    try {
      const compU = compilerMod.compileFloorplanScene(unclosedScene)
      logCheck(report.case3, 'Unclosed U-polygon IR & compile', true, `triangles=${compU.triangles.length}`)
      if (probe.available) {
        const resU = await draftsealMod.exportDraftSealCad(unclosedScene, join(OUT_DIR, 'case3-unclosed'), '未闭合 U 型墙体测试', DRAFTSEAL_ROOT)
        const qaU = existsSync(resU.qaPath) ? JSON.parse(readFileSync(resU.qaPath, 'utf-8')) : null
        logCheck(report.case3, 'Unclosed U-polygon DraftSeal export', existsSync(resU.dxfPath), `qaPassed=${resU.qaPassed} qaIssueCount=${resU.qaIssueCount}`)
        console.log(`    [INFO] Unclosed U qa.json:`, JSON.stringify(qaU))
      }
    } catch (e) {
      logCheck(report.case3, 'Unclosed U-polygon compile/DraftSeal', false, e.message)
    }
  }

  // 3D. Empty scene DraftSeal CAD export
  {
    const emptyScene = {
      schemaVersion: 1,
      sceneId: 'empty-scene-test',
      revision: 1,
      coordinates: contractMod.SCENE_COORDINATES,
      source: { assetId: 'empty-plan', calibrationRevision: 1 },
      level: { levelId: '1F', elevationMm: 0 },
      vertices: [],
      walls: [],
      openings: [],
      furnitureBoxes: [],
      cameras: []
    }
    try {
      contractMod.validateFloorplanSceneIR(emptyScene)
      const compE = compilerMod.compileFloorplanScene(emptyScene)
      logCheck(report.case3, 'Empty scene IR & compile', true, `triangles=${compE.triangles.length}`)
    } catch (e) {
      logCheck(report.case3, 'Empty scene IR & compile', false, e.message)
    }
    if (probe.available) {
      try {
        const resE = await draftsealMod.exportDraftSealCad(emptyScene, join(OUT_DIR, 'case3-empty'), '空场景导出测试', DRAFTSEAL_ROOT)
        logCheck(report.case3, 'Empty scene DraftSeal CAD export rejected cleanly', false, `Unexpectedly succeeded: dxf=${existsSync(resE.dxfPath)}`)
      } catch (e) {
        const isFriendly = /墙体/.test(e.message) && !/Command failed:/.test(e.message)
        logCheck(report.case3, 'Empty scene DraftSeal CAD export rejected cleanly', isFriendly, e.message)
        if (!isFriendly) {
          logBug(
            report.case3,
            '空场景（0 堵墙）导出 DraftSeal CAD 未做前置校验，直接调用 Python 子进程报错崩溃',
            '对 vertices=[], walls=[], openings=[] 的合法 FloorplanSceneIR 调用 exportDraftSealCad',
            `抛出底层子进程异常: ${e.message.slice(0, 260)}`,
            'exportDraftSealCad 应在调用 DraftSeal 前校验 scene.walls.length > 0 并返回清晰友好的中文业务提示错误'
          )
        }
      }
    }
  }

  // 3E. Corrupted & extreme coordinate DXF parsing (dxfParser.ts)
  {
    const dxfCases = [
      { name: 'empty string', text: '', expectThrow: true },
      { name: 'binary NUL byte', text: '0\nSECTION\0\n0\nEOF\n', expectThrow: true },
      { name: 'missing EOF', text: '0\nSECTION\n2\nENTITIES\n0\nENDSEC\n', expectThrow: true },
      { name: 'invalid group code 9999', text: '9999\nFOO\n0\nEOF\n', expectThrow: true },
      { name: 'unterminated 102 appData', text: '0\nSECTION\n2\nENTITIES\n102\n{ACAD_REACTORS\n0\nENDSEC\n0\nEOF\n', expectThrow: true },
      {
        name: 'NaN / non-numeric coords & 3D LINE & bulge & unknown $INSUNITS',
        text: [
          '0', 'SECTION', '2', 'HEADER', '9', '$INSUNITS', '70', '99', '0', 'ENDSEC',
          '0', 'SECTION', '2', 'ENTITIES',
          '0', 'LINE', '8', 'WALL', '10', 'abc', '20', '0', '11', '100', '21', '0',
          '0', 'LINE', '8', 'WALL', '10', '0', '20', '0', '30', '0', '11', '100', '21', '0', '31', '500',
          '0', 'LWPOLYLINE', '8', 'WALL', '90', '2', '70', '0', '10', '0', '20', '0', '42', '0.5', '10', '100', '20', '0',
          '0', 'LINE', '8', 'WALL', '10', '0', '20', '0', '11', '1000', '21', '0',
          '0', 'ENDSEC', '0', 'EOF'
        ].join('\n'),
        expectThrow: false
      },
      {
        name: 'extreme coordinates (-1e308 to +1e308)',
        text: [
          '0', 'SECTION', '2', 'ENTITIES',
          '0', 'LINE', '8', 'WALL', '10', '-1e308', '20', '0', '11', '1e308', '21', '0',
          '0', 'ENDSEC', '0', 'EOF'
        ].join('\n'),
        expectThrow: false,
        checkExtreme: true
      },
      {
        name: 'chinese/space assetId in parseDxfModelSpace',
        text: [
          '0', 'SECTION', '2', 'ENTITIES',
          '0', 'LINE', '8', 'WALL', '10', '0', '20', '0', '11', '1000', '21', '0',
          '0', 'ENDSEC', '0', 'EOF'
        ].join('\n'),
        assetId: '户型图 1.dxf',
        expectThrow: false,
        checkAssetId: true
      }
    ]

    for (const c of dxfCases) {
      try {
        const res = dxfMod.parseDxfModelSpace(c.text, c.assetId || 'dxf_test_1')
        if (c.expectThrow) {
          logCheck(report.case3, `DXF [${c.name}]`, false, 'Expected throw, but succeeded')
        } else {
          logCheck(report.case3, `DXF [${c.name}]`, true, `segments=${res.segments.length} diags=${res.diagnostics.length} proposals=${res.proposals.length}`)
        }
      } catch (e) {
        if (c.expectThrow) {
          logCheck(report.case3, `DXF [${c.name}]`, true, `Threw cleanly: ${e.message}`)
        } else {
          logCheck(report.case3, `DXF [${c.name}]`, false, `Unexpected throw: ${e.message}`)
          if (c.checkExtreme) {
            logBug(
              report.case3,
              'DXF 含极端坐标（如 -1e308 到 +1e308）时 parseDxfModelSpace 未过滤溢出线段，导致 validateWallProposal 崩溃整个解析流程',
              '向 parseDxfModelSpace 传入含 LINE (-1e308,0)->(1e308,0) 的 DXF 文本',
              `整体解析抛出异常: ${e.message}`,
              '对坐标差/长度溢出 Infinity 的异常图元应记录 invalid-geometry diagnostic 并跳过，而不应中断整个 DXF 解析'
            )
          }
          if (c.checkAssetId) {
            logBug(
              report.case3,
              'DXF 解析在 assetId 含中文/空格/点号（如文件名 "户型图 1.dxf"）时直接抛错',
              '调用 parseDxfModelSpace(validDxf, "户型图 1.dxf")',
              `抛出异常: ${e.message}`,
              'parseDxfModelSpace 应对非标准 assetId 做明确前置校验或规范化，避免在解析末尾 validateWallProposal 才失败'
            )
          }
        }
      }
    }
  }

  // 3F. htmlDeckBuilder.ts special characters & XSS / CSS injection
  {
    const evilReq = {
      title: `项目<script>alert("xss")</script> 'single' "double" / \\`,
      subtitle: `<img src=x onerror=alert(1)>`,
      narrative: `说明</p><script>alert(2)</script> 'quote'`,
      floorplanUrl: `javascript:alert('fp')`,
      palette: [
        { name: `胡桃木'"><script>`, hex: `#111; background-image: url(javascript:alert(3))` }
      ],
      renders: [
        { title: `视角1 <script>alert(4)</script>`, url: `javascript:alert('img')` },
        { title: `视角2 'quote'`, url: `https://example.com/a.png' onerror='alert(5)` }
      ]
    }
    const deckRes = htmlDeckMod.exportPresentationHtml(evilReq, join(OUT_DIR, 'case3-deck'))
    const html = readFileSync(deckRes.filePath, 'utf-8')
    const hasRawScriptTag = html.includes('<script>alert(')
    const hasJavascriptHref = html.includes('src="javascript:')
    const hasCssInjection = html.includes('background:#111; background-image:')
    const hasUnescapedSingleQuote = html.includes(`'single'`)
    logCheck(
      report.case3,
      'htmlDeckBuilder HTML <script> tag escaping',
      !hasRawScriptTag,
      `hasRawScriptTag=${hasRawScriptTag}`
    )
    logCheck(
      report.case3,
      'htmlDeckBuilder URL protocol sanitization (javascript:)',
      !hasJavascriptHref,
      `hasJavascriptHref=${hasJavascriptHref}`
    )
    logCheck(
      report.case3,
      'htmlDeckBuilder palette.hex CSS injection guard',
      !hasCssInjection,
      `hasCssInjection=${hasCssInjection}`
    )
    if (hasJavascriptHref || hasCssInjection) {
      logBug(
        report.case3,
        'htmlDeckBuilder 未校验图片 URL 协议（允许 javascript:）且未校验 palette.hex 格式（存在 CSS 注入风险），同时 escapeHtml 未转义单引号',
        '向 exportPresentationHtml 传入 floorplanUrl="javascript:alert(\'fp\')"、renders[0].url="javascript:alert(\'img\')" 及 palette[0].hex="#111; background-image: url(javascript:alert(3))"',
        `生成 HTML 中原样输出 src="javascript:..."=${hasJavascriptHref}、style="background:#111; background-image:..."=${hasCssInjection}、未转义单引号=${hasUnescapedSingleQuote}`,
        'escapeHtml 应补充单引号 &#39; 转义；图片 URL 仅允许 https:/http:/data:image/ 协议；palette.hex 应严格匹配 /^#[0-9a-fA-F]{3,8}$/'
      )
    }
  }

  // 3G. jianyingDraft.ts special characters, long name, negative/tiny shot duration
  {
    const evilDraftReq = {
      draftName: `<script>alert("xss")</script> / ..\\..\\etc/passwd "quotes" 'single'`,
      shotDurationSec: 3.5,
      bgmTitle: `BGM "test" <tag> / \\`,
      shots: [
        { id: 's1', title: `镜头1 <script>"'\\/\n换行`, prompt: 'p1', durationSec: 3.0 },
        { id: 's2', title: `负时长镜头`, prompt: 'p2', durationSec: -5 },
        { id: 's3', title: `极短时长镜头`, prompt: 'p3', durationSec: 0.1 }
      ]
    }
    const jyRes = jianyingMod.exportJianyingDraft(evilDraftReq, join(OUT_DIR, 'case3-jy'))
    const draftContent = JSON.parse(readFileSync(jyRes.draftContentPath, 'utf-8'))
    const draftMeta = JSON.parse(readFileSync(jyRes.draftMetaPath, 'utf-8'))
    const escapedPathTraversal = jyRes.draftDir.startsWith(join(OUT_DIR, 'case3-jy', 'videos', 'jianying_drafts'))
    logCheck(report.case3, 'jianyingDraft path traversal & special chars JSON validity', escapedPathTraversal && draftMeta.draft_id === jyRes.draftId, `draftDir=${jyRes.draftDir} totalDurationSec=${jyRes.totalDurationSec}`)

    const hasNegativeDur = draftContent.duration < 0 || draftContent.materials.videos.some((v) => v.duration <= 0)
    const textTrack = draftContent.tracks.find((t) => t.type === 'text')
    const videoTrack = draftContent.tracks.find((t) => t.type === 'video')
    const textOverflowsVideo = textTrack.segments.some((ts, i) => ts.target_timerange.duration > videoTrack.segments[i].target_timerange.duration)
    logCheck(report.case3, 'jianyingDraft shot duration bounds (negative / tiny)', !hasNegativeDur && !textOverflowsVideo, `totalDurationUs=${draftContent.duration} hasNegativeDur=${hasNegativeDur} textOverflowsVideo=${textOverflowsVideo}`)
    if (hasNegativeDur || textOverflowsVideo) {
      logBug(
        report.case3,
        'jianyingDraft 未校验单个分镜 durationSec 下限，负时长导致整条时间轴 duration 为负且字幕轨时长越界覆盖后续分镜',
        '向 exportJianyingDraft 传入 shots 含 durationSec=-5 与 durationSec=0.1',
        `draft_content.json 中总时长 duration=${draftContent.duration}us (${jyRes.totalDurationSec}s)，视频轨出现负时长片段，且 0.1s 镜头的字幕片段长达 800,000us (0.8s) 超过视频片段`,
        '每个分镜 durationSec 应做下限钳位（如 Math.max(0.5, Number.isFinite(d) ? d : default)），且字幕片段时长不得超过所属视频分镜时长'
      )
    }

    // Long draftName (>255 bytes -> ENAMETOOLONG on macOS/Linux)
    try {
      jianyingMod.exportJianyingDraft({
        draftName: '极长项目名称测试_'.repeat(30),
        shots: [{ id: 's1', title: '镜头1', prompt: 'p', durationSec: 2 }]
      }, join(OUT_DIR, 'case3-jy-long'))
      logCheck(report.case3, 'jianyingDraft ultra-long draftName (270 CJK chars)', true, 'Succeeded')
    } catch (e) {
      logCheck(report.case3, 'jianyingDraft ultra-long draftName (270 CJK chars)', false, e.message)
      logBug(
        report.case3,
        'jianyingDraft 未截断超长 draftName，目录名超过文件系统 255 字节上限触发 ENAMETOOLONG 崩溃',
        '向 exportJianyingDraft 传入 270 个汉字的 draftName',
        `mkdirSync 抛出异常: ${e.message}`,
        'safeName 应按字节/字符截断（例如最多 48 字符）后再拼接 draftId 创建目录'
      )
    }
  }

  // =========================================================================
  // ROUND 2 ADVERSARIAL REGRESSION & STRESS CHECKS
  // =========================================================================
  console.log('\n================ ROUND 2: 对抗加压与专项回归 ================')

  // R2-1: All 60 catalog furniture items at yaw=0/45/90/180 -> local +Y after root.quaternion MUST equal world (0,1,0)
  {
    const yaws = [0, 45, 90, 180]
    let tested = 0
    const bad = []
    for (const item of catalogMod.FURNITURE_CATALOG) {
      for (const yaw of yaws) {
        const box = catalogMod.createFurnitureBoxFromCatalog(item, 2500, 2200, yaw)
        const root = meshMod.buildProceduralFurnitureMesh(box, false)
        const up = new THREE.Vector3(0, 1, 0).applyQuaternion(root.quaternion)
        tested++
        if (Math.abs(up.x) > 1e-5 || Math.abs(up.y - 1) > 1e-5 || Math.abs(up.z) > 1e-5) {
          bad.push({ name: item.name, yaw, up: [Number(up.x.toFixed(4)), Number(up.y.toFixed(4)), Number(up.z.toFixed(4))] })
        }
      }
    }
    logCheck(report.round2, `60 furniture × 4 yaws local +Y === world (0,1,0)`, bad.length === 0, `tested=${tested} bad=${bad.length}`)
    if (bad.length > 0) {
      logBug(
        report.round2,
        '3D 程序化家具局部 +Y 经 root.quaternion 变换后偏离世界 +Y (0,1,0)',
        `遍历 60 项家具 × yaw=[0,45,90,180]`,
        `异常 ${bad.length} 项，示例: ${JSON.stringify(bad.slice(0, 3))}`,
        '所有家具局部 +Y 变换后应严格等于 (0, 1, 0)'
      )
    }
  }

  // R2-2: cameraMath.ts depth clamping at farMm=120000 (large villa) and farMm=65535 (max uint16 boundary)
  {
    const villaScene = {
      schemaVersion: 1,
      sceneId: 'villa-100m-depth',
      revision: 1,
      coordinates: contractMod.SCENE_COORDINATES,
      source: { assetId: 'villa-plan', calibrationRevision: 1 },
      level: { levelId: '1F', elevationMm: 0 },
      vertices: [
        { vertexId: 'v1', xMm: 0, yMm: 0 },
        { vertexId: 'v2', xMm: 20000, yMm: 0 },
        { vertexId: 'v3', xMm: 20000, yMm: 95000 },
        { vertexId: 'v4', xMm: 0, yMm: 95000 }
      ],
      walls: [
        { wallId: 'w-south', startVertexId: 'v1', endVertexId: 'v2', thicknessMm: 240, heightMm: 4000 },
        { wallId: 'w-east', startVertexId: 'v2', endVertexId: 'v3', thicknessMm: 240, heightMm: 4000 },
        { wallId: 'w-north', startVertexId: 'v3', endVertexId: 'v4', thicknessMm: 240, heightMm: 4000 },
        { wallId: 'w-west', startVertexId: 'v4', endVertexId: 'v1', thicknessMm: 240, heightMm: 4000 }
      ],
      openings: [],
      furnitureBoxes: [],
      cameras: []
    }
    const compiledVilla = compilerMod.compileFloorplanScene(villaScene)

    // Test A: farMm = 120000 (120m villa)
    const camVilla120k = {
      ...helpersMod.cameraSpecFromWalkState([10000, 1000, 1600], Math.PI / 2, 0, 'cam-villa-120k'),
      farMm: 120000
    }
    try {
      const depth120k = camMathMod.rasterizeDepthMm(compiledVilla, camVilla120k, helpersMod.STUDIO_RENDER_PROFILE)
      let maxVal = 0
      let nonZero = 0
      let centerVal = depth120k[Math.floor(helpersMod.STUDIO_RENDER_PROFILE.height / 2) * helpersMod.STUDIO_RENDER_PROFILE.width + Math.floor(helpersMod.STUDIO_RENDER_PROFILE.width / 2)]
      for (let i = 0; i < depth120k.length; i++) {
        if (depth120k[i] > 0) nonZero++
        if (depth120k[i] > maxVal) maxVal = depth120k[i]
      }
      const clampedOk = maxVal === 65535 && centerVal === 65535 && nonZero > 0
      logCheck(report.round2, 'cameraMath 16-bit depth clamp at farMm=120000 (94m wall)', clampedOk, `nonZero=${nonZero} maxVal=${maxVal} centerVal=${centerVal}`)
      if (!clampedOk) {
        logBug(
          report.round2,
          '大别墅 farMm=120000 下 16-bit 深度未正确钳位在 65535',
          '对 95m 长大别墅场景以 farMm=120000 调用 rasterizeDepthMm',
          `maxVal=${maxVal}, centerVal=${centerVal}, nonZero=${nonZero}`,
          '超过 65535mm 的远墙深度应严格钳位在 65535，不发生 uint16 回绕'
        )
      }
    } catch (e) {
      logCheck(report.round2, 'cameraMath 16-bit depth clamp at farMm=120000 (94m wall)', false, `Threw: ${e.message}`)
      logBug(
        report.round2,
        'sceneContract.ts validateCameraSpec 硬性拒绝 farMm > 65535，导致大别墅 farMm=120000 机位在进入 rasterizeDepthMm 深度钳位前即抛错崩溃',
        '构造 farMm=120000 的 CameraSpec 调用 rasterizeDepthMm(compiledVilla, camVilla120k, profile)',
        `cameraModel() 调用 validateCameraSpec 抛出: ${e.message}`,
        '若支持 >65.5m 大别墅远裁剪面，应放宽 CameraSpec.farMm 上限（或与文档/深度编码协议对齐），并在 rasterizeDepthMm 中钳位至 65535'
      )
    }

    // Test B: farMm = 65535 boundary (wall at 65535mm) — verify no uint16 wraparound to 0
    const villa65k = {
      ...villaScene,
      sceneId: 'villa-65k-boundary',
      vertices: [
        { vertexId: 'v1', xMm: 0, yMm: 0 },
        { vertexId: 'v2', xMm: 20000, yMm: 0 },
        { vertexId: 'v3', xMm: 20000, yMm: 66654 },
        { vertexId: 'v4', xMm: 0, yMm: 66654 }
      ]
    }
    const compiled65k = compilerMod.compileFloorplanScene(villa65k)
    const cam65k = {
      ...helpersMod.cameraSpecFromWalkState([10000, 1000, 1600], Math.PI / 2, 0, 'cam-villa-65k'),
      farMm: 65535
    }
    const depth65k = camMathMod.rasterizeDepthMm(compiled65k, cam65k, helpersMod.STUDIO_RENDER_PROFILE)
    const center65k = depth65k[Math.floor(helpersMod.STUDIO_RENDER_PROFILE.height / 2) * helpersMod.STUDIO_RENDER_PROFILE.width + Math.floor(helpersMod.STUDIO_RENDER_PROFILE.width / 2)]
    logCheck(report.round2, 'cameraMath 16-bit depth at farMm=65535 boundary (no wrap to 0)', center65k >= 65500 && center65k <= 65535, `centerDepthMm=${center65k}`)
  }

  // R2-3: DraftSeal room_areas_m2 & qaPassed=true across Starbay 185㎡ / 48㎡ L-shape / 220㎡ 6-room
  if (probe.available) {
    const starbayScene = {
      schemaVersion: 1,
      sceneId: 'starbay-185-r2',
      revision: 2,
      coordinates: contractMod.SCENE_COORDINATES,
      source: { assetId: 'starbay-dxf', calibrationRevision: 1 },
      level: { levelId: '18F', elevationMm: 0 },
      vertices: [
        { vertexId: 'v1', xMm: 0, yMm: 0 },
        { vertexId: 'v2', xMm: 8600, yMm: 0 },
        { vertexId: 'v3', xMm: 8600, yMm: 6200 },
        { vertexId: 'v4', xMm: 0, yMm: 6200 },
        { vertexId: 'v-t-north', xMm: 4600, yMm: 6200 },
        { vertexId: 'v-closet-end', xMm: 4600, yMm: 2600 }
      ],
      walls: [
        { wallId: 'w-south', startVertexId: 'v1', endVertexId: 'v2', thicknessMm: 240, heightMm: 3000 },
        { wallId: 'w-east', startVertexId: 'v2', endVertexId: 'v3', thicknessMm: 240, heightMm: 3000 },
        { wallId: 'w-north', startVertexId: 'v3', endVertexId: 'v-t-north', thicknessMm: 240, heightMm: 3000 },
        { wallId: 'w-north-west', startVertexId: 'v-t-north', endVertexId: 'v4', thicknessMm: 240, heightMm: 3000 },
        { wallId: 'w-west', startVertexId: 'v4', endVertexId: 'v1', thicknessMm: 240, heightMm: 3000 },
        { wallId: 'w-closet-divider', startVertexId: 'v-t-north', endVertexId: 'v-closet-end', thicknessMm: 150, heightMm: 3000 }
      ],
      openings: [
        { openingId: 'win-bay', wallId: 'w-north', kind: 'window', startMm: 800, endMm: 3200, bottomMm: 500, topMm: 2600 },
        { openingId: 'door-main', wallId: 'w-west', kind: 'door', startMm: 4200, endMm: 5200, bottomMm: 0, topMm: 2200 }
      ],
      furnitureBoxes: [],
      cameras: []
    }

    const cadSuite = [
      { label: '星河湾 185㎡', scene: starbayScene, out: 'r2-starbay', minRooms: 1 },
      { label: '48㎡ L 型公寓', scene: case1Scene, out: 'r2-apt48', minRooms: 2 },
      { label: '220㎡ 6 室大平层', scene: case2Scene, out: 'r2-flat220', minRooms: 6 }
    ]

    for (const item of cadSuite) {
      const res = await draftsealMod.exportDraftSealCad(item.scene, join(OUT_DIR, item.out), `${item.label} R2 验收`, DRAFTSEAL_ROOT)
      const manifest = existsSync(res.manifestPath) ? JSON.parse(readFileSync(res.manifestPath, 'utf-8')) : null
      const dxfText = existsSync(res.dxfPath) ? readFileSync(res.dxfPath, 'utf-8') : ''
      const hasPlaceholderArea = dxfText.includes('面积待核实')
      const areas = manifest?.room_areas_m2 ?? manifest?.plan?.room_areas_m2 ?? null
      const areaEntries = areas && typeof areas === 'object' ? Object.entries(areas) : []
      const allPositive = areaEntries.length >= item.minRooms && areaEntries.every(([, v]) => typeof v === 'number' && v > 0)
      const ok = res.qaPassed === true && res.qaIssueCount === 0 && allPositive && !hasPlaceholderArea
      logCheck(
        report.round2,
        `DraftSeal [${item.label}] room_areas_m2 & qaPassed`,
        ok,
        `qaPassed=${res.qaPassed} issues=${res.qaIssueCount} placeholder=${hasPlaceholderArea} room_areas_m2=${JSON.stringify(areas)}`
      )
      if (!ok) {
        logBug(
          report.round2,
          `DraftSeal [${item.label}] 面积表或 QA 验收未达标`,
          `对 ${item.label} 调用 exportDraftSealCad 并检查 manifest.json / plan.dxf / qa.json`,
          `qaPassed=${res.qaPassed}, issues=${res.qaIssueCount}, hasPlaceholderArea=${hasPlaceholderArea}, room_areas_m2=${JSON.stringify(areas)}`,
          `qaPassed=true, issues=0, 无「面积待核实」, 且 room_areas_m2 含 >=${item.minRooms} 个真实正面积`
        )
      }
    }
  }

  // Summary
  console.log('\n================ STRESS TEST SUMMARY ================')
  const allBugs = [...report.case1.bugs, ...report.case2.bugs, ...report.case3.bugs, ...report.round2.bugs]
  console.log(`Case 1: ${report.case1.checks.filter((c) => c.pass).length}/${report.case1.checks.length} checks passed, ${report.case1.bugs.length} bugs`)
  console.log(`Case 2: ${report.case2.checks.filter((c) => c.pass).length}/${report.case2.checks.length} checks passed, ${report.case2.bugs.length} bugs`)
  console.log(`Case 3: ${report.case3.checks.filter((c) => c.pass).length}/${report.case3.checks.length} checks passed, ${report.case3.bugs.length} bugs`)
  console.log(`Round 2: ${report.round2.checks.filter((c) => c.pass).length}/${report.round2.checks.length} checks passed, ${report.round2.bugs.length} bugs`)
  console.log(`Total REAL BUGS found: ${allBugs.length}`)
} finally {
  rmSync(WORK_DIR, { recursive: true, force: true })
}
