import assert from 'node:assert/strict'
import { build } from 'esbuild'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const ROOT = resolve(import.meta.dirname, '..')
const tmpDir = mkdtempSync(join(tmpdir(), 'dw-fp3d-verify-'))

async function loadTs(entryRel) {
  const out = join(tmpDir, entryRel.replace(/[^\w]+/g, '_') + '.mjs')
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

try {
  const catalogMod = await loadTs('src/renderer/src/components/studio3d/furnitureCatalog.ts')
  const meshMod = await loadTs('src/renderer/src/components/studio3d/furnitureMeshBuilder.ts')
  const helpersMod = await loadTs('src/renderer/src/components/studio3d/studioHelpers.ts')
  const contractMod = await loadTs('src/shared/sceneContract.ts')
  const compilerMod = await loadTs('src/shared/geometry/compiler.ts')
  const camMathMod = await loadTs('src/shared/geometry/cameraMath.ts')

  // 1. 验证 60 项家具目录完整性与 6 大分类
  assert.equal(catalogMod.FURNITURE_CATALOG.length, 60, '家具库应包含 60 项标准家装与家电素材')
  assert.equal(catalogMod.FURNITURE_CATEGORIES.length, 6, '应包含 6 大空间分类')
  for (const item of catalogMod.FURNITURE_CATALOG) {
    assert.ok(item.widthMm > 0 && item.depthMm > 0 && item.heightMm > 0, `无效尺寸: ${item.name}`)
  }
  console.log(`✓ 60 项离线家具与家电目录校验通过（${catalogMod.FURNITURE_CATEGORIES.join(' / ')}）`)

  // 2. 验证 60 项家具均可无报错构建程序化 Three.js 几何体
  let totalMeshes = 0
  for (const item of catalogMod.FURNITURE_CATALOG) {
    const box = catalogMod.createFurnitureBoxFromCatalog(item, 2500, 2200, 90)
    const group = meshMod.buildProceduralFurnitureMesh(box, false)
    let count = 0
    group.traverse((obj) => {
      if (obj.isMesh) count++
    })
    assert.ok(count > 0, `${item.name} (${item.type}) 未生成 Mesh`)
    totalMeshes += count
  }
  console.log(`✓ 全部 60 项家具程序化 Three.js 建模通过（累计生成 ${totalMeshes} 个子网格，零外部模型依赖）`)

  // 3. 验证 2D 贴墙自动吸附精度（0mm 穿墙）
  const starter = helpersMod.createStarterFloorplanScene('scene_fp3d', 'plan_fp3d', 1, 2800)
  // 南墙在 y=0, thickness=240 => 内墙面在 y = +120mm；放一张深 900mm 的三人沙发（半深 450mm），期望贴墙中心 y = 120 + 450 = 570mm
  const snapRes = catalogMod.snapFurnitureToWalls(2400, 680, [2400, 900, 850], 0, starter, 260)
  assert.equal(snapRes.snapped, true, '靠近南墙 110mm 时应触发贴墙吸附')
  assert.equal(snapRes.wallId, 'w-south')
  assert.equal(snapRes.yMm, 570, `期望贴墙中心 y=570mm，实际 ${snapRes.yMm}mm`)
  console.log(`✓ 2D 贴墙自动吸附校验通过（南墙厚 240mm + 沙发半深 450mm → 精确贴齐 y=${snapRes.yMm}mm，0mm 穿墙）`)

  // 4. 验证可交互门扇开关组（关门 0° vs 推开 80°）
  const closedDoors = meshMod.buildInteractiveDoorsGroup(starter, new Set())
  const openDoors = meshMod.buildInteractiveDoorsGroup(starter, new Set(['door-entry']))
  assert.equal(closedDoors.children.length, 1)
  assert.ok(
    Math.abs(openDoors.children[0].rotation.y - closedDoors.children[0].rotation.y - Math.PI * 0.44) < 1e-4,
    '门扇开启角应准确旋转 80°'
  )
  console.log('✓ 3D 可交互门扇开关校验通过（点击铰链旋转 80°）')

  // 5. 验证第一人称漫游视角一键锁存为标准 CameraSpec，并完整走通深度图与红字标注
  const walkCam = helpersMod.cameraSpecFromWalkState([1200, 1100, 1600], 0.55, -0.08, 'camera-walk-1')
  const patched = contractMod.applyScenePatch(starter, {
    schemaVersion: 1,
    baseRevision: starter.revision,
    operations: [{ type: 'putCamera', camera: walkCam }]
  })
  contractMod.validateFloorplanSceneIR(patched)
  const compiled = compilerMod.compileFloorplanScene(patched)
  const depth = camMathMod.rasterizeDepthMm(compiled, walkCam, helpersMod.STUDIO_RENDER_PROFILE)
  const ann = camMathMod.generateFurnitureAnnotations(patched, walkCam, helpersMod.STUDIO_RENDER_PROFILE, depth)
  assert.ok(ann.annotations.length > 0, '漫游锁存机位应能自动检出前景可见家具并生成红字标注')
  console.log(`✓ 第一人称漫游视角一键锁存 AI 机位通过：${walkCam.cameraId}（自动检出 ${ann.annotations.length} 项可见家具红字标注）`)
} finally {
  rmSync(tmpDir, { recursive: true, force: true })
}
