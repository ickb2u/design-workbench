import assert from 'node:assert/strict'
import { build } from 'esbuild'
import { existsSync, mkdirSync, readFileSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const ROOT = resolve(import.meta.dirname, '..')
const BUNDLE_DIR = join(ROOT, 'demo-output', '.bundle-eng-handoff')
const OUT_DIR = join(ROOT, 'demo-output', 'starbay-185-engineering-suite')
mkdirSync(BUNDLE_DIR, { recursive: true })
mkdirSync(OUT_DIR, { recursive: true })

async function loadTs(entryRel, name) {
  const out = join(BUNDLE_DIR, `${name}.mjs`)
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

const { exportDraftSealCad } = await loadTs('src/main/cad/draftsealBridge.ts', 'draftseal')
const { exportBlender, probeBlender } = await loadTs('src/main/blender/headlessRunner.ts', 'blender')

// 星河湾 185㎡ 18F 主卧 + 步入式衣帽间 + 卫浴接口全套家具场景
const scene = {
  schemaVersion: 1,
  sceneId: 'starbay-185-suite',
  revision: 3,
  coordinates: { unit: 'mm', handedness: 'right', plane: 'XY', up: '+Z', origin: 'local' },
  source: { assetId: 'plan_starbay_185', calibrationRevision: 1 },
  level: { levelId: '18F', elevationMm: 0 },
  vertices: [
    { vertexId: 'v1', xMm: 0, yMm: 0 },
    { vertexId: 'v2', xMm: 8600, yMm: 0 },
    { vertexId: 'v3', xMm: 8600, yMm: 6200 },
    { vertexId: 'v4', xMm: 4600, yMm: 6200 },
    { vertexId: 'v5', xMm: 0, yMm: 6200 },
    { vertexId: 'v6', xMm: 4600, yMm: 2600 },
    { vertexId: 'v7', xMm: 4600, yMm: 0 }
  ],
  walls: [
    { wallId: 'w-south-l', startVertexId: 'v1', endVertexId: 'v7', thicknessMm: 240, heightMm: 2900 },
    { wallId: 'w-south-r', startVertexId: 'v7', endVertexId: 'v2', thicknessMm: 240, heightMm: 2900 },
    { wallId: 'w-east', startVertexId: 'v2', endVertexId: 'v3', thicknessMm: 240, heightMm: 2900 },
    { wallId: 'w-north-e', startVertexId: 'v3', endVertexId: 'v4', thicknessMm: 240, heightMm: 2900 },
    { wallId: 'w-north-w', startVertexId: 'v4', endVertexId: 'v5', thicknessMm: 240, heightMm: 2900 },
    { wallId: 'w-west', startVertexId: 'v5', endVertexId: 'v1', thicknessMm: 240, heightMm: 2900 },
    { wallId: 'w-closet-divider', startVertexId: 'v4', endVertexId: 'v6', thicknessMm: 120, heightMm: 2900 },
    { wallId: 'w-closet-lower', startVertexId: 'v6', endVertexId: 'v7', thicknessMm: 120, heightMm: 2900 }
  ],
  openings: [
    { openingId: 'win-south', wallId: 'w-south-l', kind: 'window', startMm: 1000, endMm: 3400, bottomMm: 600, topMm: 2400 },
    { openingId: 'door-entry', wallId: 'w-west', kind: 'door', startMm: 2200, endMm: 3200, bottomMm: 0, topMm: 2200 },
    { openingId: 'door-closet', wallId: 'w-closet-lower', kind: 'door', startMm: 800, endMm: 1700, bottomMm: 0, topMm: 2200 }
  ],
  furnitureBoxes: [
    { furnitureId: 'furn_bed_1', name: '双人床 1.8m', positionMm: [2200, 4400, 540], sizeMm: [1800, 2000, 1080], orientationXyzw: [0, 0, 0, 1] },
    { furnitureId: 'furn_tv_1', name: '65 寸电视', positionMm: [2200, 300, 900], sizeMm: [1450, 80, 860], orientationXyzw: [0, 0, 0, 1] },
    { furnitureId: 'furn_wardrobe_1', name: '衣柜', positionMm: [6600, 5600, 1100], sizeMm: [2400, 600, 2200], orientationXyzw: [0, 0, 0, 1] },
    { furnitureId: 'furn_island_1', name: '岛台', positionMm: [6600, 3100, 460], sizeMm: [1600, 850, 920], orientationXyzw: [0, 0, 0, 1] },
    { furnitureId: 'furn_vanity_1', name: '双盆浴室柜', positionMm: [7600, 800, 425], sizeMm: [1200, 500, 850], orientationXyzw: [0, 0, 0, 1] },
    { furnitureId: 'furn_aircon_1', name: '挂机空调', positionMm: [3900, 5800, 2200], sizeMm: [900, 250, 320], orientationXyzw: [0, 0, 0, 1] }
  ],
  cameras: [
    {
      cameraId: 'camera-a',
      cameraRevision: 1,
      positionMm: [900, 900, 1600],
      orientationXyzw: [0, 0, 0, 1],
      projection: 'perspective',
      verticalFovDeg: 52,
      nearMm: 100,
      farMm: 20000
    }
  ]
}

// 1. 验证 CAD 侧：4 张全套国标施工图（平面 + 拆改 + 水电 + 吊顶）
const cadRes = await exportDraftSealCad(
  scene,
  OUT_DIR,
  '星河湾 185㎡ 18F 主卧套房全套施工图',
  undefined,
  ['plan', 'demolition', 'mep', 'ceiling']
)
assert.equal(cadRes.qaPassed, true, '平面图 DraftSeal QA 应通过')
assert.ok(existsSync(cadRes.dxfPath) && statSync(cadRes.dxfPath).size > 2000)
assert.ok(Array.isArray(cadRes.specialtySheets) && cadRes.specialtySheets.length === 3, '应生成 3 张专业衍生施工图')
for (const sheet of cadRes.specialtySheets) {
  assert.ok(existsSync(sheet.dxfPath) && statSync(sheet.dxfPath).size > 2000, `${sheet.kind}.dxf 未生成`)
  assert.ok(existsSync(sheet.previewPath) && statSync(sheet.previewPath).size > 5000, `${sheet.kind}_preview.png 未生成`)
  console.log(`✓ 专业施工图通过：${sheet.title} · ${(statSync(sheet.dxfPath).size / 1024).toFixed(1)} KB · 汇总=${JSON.stringify(sheet.summary)}`)
}
console.log(`✓ 4 张全套国标施工图实机交付目录：${cadRes.outputDir}`)

// 2. 验证模型侧：Blender 5.2.1 多格式 SU/D5 工程交付（.blend + .glb + .obj + .fbx + import_to_sketchup.rb）
const bProbe = await probeBlender()
if (!bProbe.available) {
  console.log(`⚠ 本机未检测到可用 Blender (${bProbe.reason})，跳过 Blender 实机导出验证`)
} else {
  const bRes = await exportBlender(scene, {
    projectId: 'starbay-185',
    sessionId: 1,
    outputDir: join(OUT_DIR, 'blender'),
    scriptPath: join(ROOT, 'scripts', 'blender_build_scene.py')
  })
  assert.equal(bRes.job.status, 'succeeded', `Blender 导出失败: ${JSON.stringify(bRes.job)}`)
  assert.ok('paths' in bRes)
  for (const key of ['blend', 'glb', 'obj', 'fbx', 'sketchupScript']) {
    const p = bRes.paths[key]
    assert.ok(p && existsSync(p) && statSync(p).size > 100, `缺失 SU/D5 交付文件: ${key}`)
  }
  const rbText = readFileSync(bRes.paths.sketchupScript, 'utf-8')
  assert.ok(rbText.includes('Sketchup.active_model'), 'SketchUp Ruby 脚本内容异常')
  console.log(
    `✓ SU/D5/Blender 多格式模型交付通过：.blend (${(statSync(bRes.paths.blend).size / 1024).toFixed(0)} KB) · .glb (${(statSync(bRes.paths.glb).size / 1024).toFixed(1)} KB) · .obj (${(statSync(bRes.paths.obj).size / 1024).toFixed(1)} KB) · .fbx (${(statSync(bRes.paths.fbx).size / 1024).toFixed(1)} KB) · import_to_sketchup.rb`
  )
}
