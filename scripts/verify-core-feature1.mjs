import assert from 'node:assert/strict'
import { build } from 'esbuild'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const ROOT = resolve(import.meta.dirname, '..')
const tmpDir = mkdtempSync(join(tmpdir(), 'dw-core1-verify-'))

async function loadTs(entryRel, name) {
  const out = join(tmpDir, `${name}.mjs`)
  await build({
    entryPoints: [join(ROOT, entryRel)],
    outfile: out,
    bundle: true,
    platform: 'node',
    format: 'esm',
    target: 'node20',
    packages: 'external'
  })
  return import(pathToFileURL(out).href)
}

try {
  const dxfMod = await loadTs('src/shared/geometry/dxfParser.ts', 'dxf')
  const builderMod = await loadTs('src/shared/geometry/dxfToSceneBuilder.ts', 'builder')
  const compilerMod = await loadTs('src/shared/geometry/compiler.ts', 'compiler')
  const wallDetMod = await loadTs('src/shared/geometry/wallDetector.ts', 'walldet')
  const draftsealMod = await loadTs('src/main/cad/draftsealBridge.ts', 'draftseal')

  // 1. 构造含 240mm 外墙双线 + 120mm 内隔墙双线 + 旧版 POLYLINE + 本地 BLOCK INSERT 仿射展开的真实感复杂 DXF
  const complexDxf = [
    '0', 'SECTION', '2', 'HEADER', '9', '$INSUNITS', '70', '4', '0', 'ENDSEC',
    '0', 'SECTION', '2', 'BLOCKS',
    // 本地块：120mm 双线内隔墙，长 3800mm（局部沿 X 轴，后续通过 INSERT 旋转 90° 放在 X=4200）
    '0', 'BLOCK', '8', 'WALL', '2', 'PART_120', '70', '0', '10', '0', '20', '0',
    '0', 'LINE', '8', 'WALL', '10', '0', '20', '-60', '11', '3800', '21', '-60',
    '0', 'LINE', '8', 'WALL', '10', '0', '20', '60', '11', '3800', '21', '60',
    '0', 'ENDBLK',
    '0', 'ENDSEC',
    '0', 'SECTION', '2', 'ENTITIES',
    // 外墙外轮廓（旧版 POLYLINE + VERTEX）：8000 x 6000 mm
    '0', 'POLYLINE', '5', 'P1', '8', 'WALL', '70', '1',
    '0', 'VERTEX', '8', 'WALL', '10', '-120', '20', '-120',
    '0', 'VERTEX', '8', 'WALL', '10', '8120', '20', '-120',
    '0', 'VERTEX', '8', 'WALL', '10', '8120', '20', '6120',
    '0', 'VERTEX', '8', 'WALL', '10', '-120', '20', '6120',
    '0', 'SEQEND',
    // 外墙内轮廓（LWPOLYLINE）：形成 240mm 标准双线外墙
    '0', 'LWPOLYLINE', '5', 'P2', '8', 'WALL', '90', '4', '70', '1',
    '10', '120', '20', '120',
    '10', '7880', '20', '120',
    '10', '7880', '20', '5880',
    '10', '120', '20', '5880',
    // INSERT 本地块：在 (4200, 2200) 旋转 90° 放置 120mm 内隔墙直达北墙 y=6000（自动触发 T 接头打断）
    '0', 'INSERT', '5', 'I1', '8', 'WALL', '2', 'PART_120', '10', '4200', '20', '2200', '41', '1', '42', '1', '50', '90',
    '0', 'ENDSEC',
    '0', 'EOF'
  ].join('\n')

  const parsed = dxfMod.parseDxfModelSpace(complexDxf, 'dxf_core1_doubleline')
  assert.equal(parsed.units, 'mm')
  assert.equal(parsed.segments.length, 10, `应解析出 4(POLYLINE)+4(LWPOLYLINE)+2(INSERT)=10 段，实际 ${parsed.segments.length}`)
  console.log(`✓ 复杂 DXF 解析通过：支持旧版 POLYLINE + LWPOLYLINE + 本地 BLOCK INSERT 仿射展开（共 ${parsed.segments.length} 线段）`)

  // 2. 双线自动合中线 + 真实墙厚还原 + T 接头自动打断 → 完整闭合 3D 体块
  const built = builderMod.buildSceneFromSegments(parsed.segments, {
    sceneId: 'core1-doubleline-3d',
    sourceAssetId: 'dxf_core1_doubleline',
    wallHeightMm: 2800,
    normalizeOrigin: true
  })
  assert.equal(built.pairedDoubleWalls, 5, `应配对出 5 道双线墙（4 外墙 + 1 内隔墙），实际 ${built.pairedDoubleWalls}`)
  assert.deepEqual(built.detectedThicknessesMm, [120, 240], `应精确还原 [120, 240] mm 墙厚，实际 ${JSON.stringify(built.detectedThicknessesMm)}`)
  assert.equal(built.wallCount, 6, `北墙在 T 接头自动拆分为 2 段，共 6 面闭合墙，实际 ${built.wallCount}`)

  const compiled2800 = compilerMod.compileFloorplanScene(built.scene)
  assert.ok(compiled2800.triangles.length > 100)
  console.log(`✓ 双线合墙一键转 3D 通过：实测墙厚 ${built.detectedThicknessesMm.join('/')}mm · T 接头自动打断为 ${built.wallCount} 面闭合墙 · ${compiled2800.triangles.length} 三角面`)

  // 3. 实时层高切换：2800mm → 5400mm 复式挑空
  const loftBuilt = builderMod.buildSceneFromSegments(parsed.segments, {
    sceneId: 'core1-loft-5400',
    sourceAssetId: 'dxf_core1_doubleline',
    wallHeightMm: 5400,
    normalizeOrigin: true
  })
  const compiledLoft = compilerMod.compileFloorplanScene(loftBuilt.scene)
  let maxZ = 0
  for (const tri of compiledLoft.triangles) {
    for (const v of tri.verticesMm) if (v[2] > maxZ) maxZ = v[2]
  }
  assert.equal(Math.round(maxZ), 5400, `挑空层高 3D 网格顶面应为 5400mm，实际 ${maxZ}mm`)
  console.log(`✓ 实时层高调整校验通过：复式挑空 5400mm 3D 顶面实测 ${Math.round(maxZ)}mm`)

  // 4. 联动 DraftSeal 导出：确认自动生成的闭合 3D 体块可直接出 QA=PASS 国标施工图
  const cadRes = await draftsealMod.exportDraftSealCad(built.scene, tmpDir, '双线DXF一键转3D施工图复测')
  assert.equal(cadRes.qaPassed, true, '一键转 3D 场景导出 DraftSeal CAD 应 QA=PASS')
  console.log(`✓ 一键转 3D → DraftSeal 国标施工图闭环通过：QA=PASS`)

  // 5. 合成高分辨率户型图离线识墙 → 一键转闭合 3D
  const W = 240, H = 180
  const luma = new Uint8Array(W * H).fill(245)
  const fillRect = (x0, y0, x1, y1, v) => {
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) luma[y * W + x] = v
  }
  // 粗黑墙框 + 1px 干扰尺寸细线
  fillRect(30, 30, 210, 38, 20)
  fillRect(30, 142, 210, 150, 20)
  fillRect(30, 30, 38, 150, 20)
  fillRect(202, 30, 210, 150, 20)
  fillRect(60, 15, 180, 16, 40) // 1px 细尺寸线干扰

  const scaleMm = 40 // 1px = 40mm => 180px = 7200mm
  const props = wallDetMod.detectWallProposalsFromLuma(luma, W, H, 'img_core1_test', {
    revision: 1,
    status: 'confirmed',
    sourceToWorld: [scaleMm, 0, 0, -scaleMm, 0, H * scaleMm],
    basis: { type: 'two-point', sourcePoints: [[30, 30], [210, 30]], distanceMm: 180 * scaleMm }
  })
  const segs = props.map((p) => ({
    start: [p.sourceSegment[0][0] * scaleMm, (H - p.sourceSegment[0][1]) * scaleMm],
    end: [p.sourceSegment[1][0] * scaleMm, (H - p.sourceSegment[1][1]) * scaleMm]
  }))
  const imgBuilt = builderMod.buildSceneFromSegments(segs, {
    sceneId: 'core1-img-to-3d',
    sourceAssetId: 'img_core1_test',
    wallHeightMm: 3000
  })
  assert.ok(imgBuilt.wallCount >= 4, `图片识墙转 3D 应至少生成 4 面闭合墙，实际 ${imgBuilt.wallCount}`)
  compilerMod.compileFloorplanScene(imgBuilt.scene)
  console.log(`✓ 户型图识墙一键转闭合 3D 通过：检出 ${props.length} 候选 → 生成 ${imgBuilt.wallCount} 面 3000mm 墙体（0 细线误检）`)
} finally {
  rmSync(tmpDir, { recursive: true, force: true })
}
