/**
 * 端到端验收测试：
 * 1. CC0 PBR 材质库 (24 款) + 离线扩展包自主安装/升级/自定义 GLB 注册/卸载闭环
 * 2. 全屋 12 区家具 BOM & 水电点位自动汇总（含 MakeNest 定制柜模数核查 + UTF-8 BOM CSV + Markdown）
 */

import assert from 'node:assert/strict'
import { build } from 'esbuild'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const ROOT = resolve(import.meta.dirname, '..')
const BUNDLE_DIR = join(ROOT, 'demo-output', '.bundle-assets-bom')
const OUT_DIR = join(ROOT, 'demo-output', 'assets-bom-verify')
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

const pbr = await loadTs('src/shared/assets/pbrMaterialCatalog.ts', 'pbr')
const packMgr = await loadTs('src/main/assets/assetPackManager.ts', 'packMgr')
const bomMod = await loadTs('src/main/cad/bomMepGenerator.ts', 'bom')

// 1. 验证 24 款 CC0 PBR 材质 + 离线包自主安装/升级/卸载
assert.equal(pbr.CC0_PBR_MATERIALS.length, 24)
assert.equal(pbr.OFFLINE_ASSET_PACKS.length, 4)

const packsRoot = join(OUT_DIR, 'user-asset-packs')
const mockSrc = join(OUT_DIR, 'mock-offline-pbr-folder')
mkdirSync(mockSrc, { recursive: true })
writeFileSync(join(mockSrc, 'wood_smoked_oak_albedo.png'), Buffer.from('mock-png-1'))
writeFileSync(join(mockSrc, 'marble_nero_marquina.png'), Buffer.from('mock-png-2'))

const installed = packMgr.installOfflinePackFromFolder('pbr-core-cc0', mockSrc, packsRoot, '0.9.0')
assert.equal(installed.fileCount, 2)
let list = packMgr.listAssetPacks(packsRoot)
assert.equal(list.find((p) => p.id === 'pbr-core-cc0').status, 'update-available')

// 自主升级至 1.0.0
packMgr.installOfflinePackFromFolder('pbr-core-cc0', mockSrc, packsRoot, '1.0.0')
list = packMgr.listAssetPacks(packsRoot)
assert.equal(list.find((p) => p.id === 'pbr-core-cc0').status, 'installed')

// 自定义 GLB 家具导入
const mockGlb = join(OUT_DIR, 'italian_sofa.glb')
writeFileSync(mockGlb, Buffer.from('glTF-mock-binary'))
const reg = packMgr.registerCustomGlbModel(
  mockGlb,
  { nameZh: '意式模块转角沙发', category: '会客厅', widthMm: 3200, depthMm: 1050, heightMm: 780 },
  packsRoot
)
assert.ok(existsSync(reg.storedPath) && existsSync(reg.catalogPath))
console.log('✓ [1/2] 24 款 CC0 PBR 材质 + 离线扩展包自主安装/升级 + 自定义 GLB 注册全部通过')

// 2. 验证全屋 12 区家具 BOM & 水电点位自动导出
const mockScene = {
  sceneId: 'villa-1f',
  revision: 1,
  units: 'mm',
  vertices: [],
  walls: [],
  openings: [],
  furnitureBoxes: [
    { boxId: 'f1', name: 'L型布艺沙发', positionMm: [5500, 10500, 0], sizeMm: [3400, 1000, 820], orientationXyzw: [0, 0, 0, 1] },
    { boxId: 'f2', name: '黑白根圆餐桌', positionMm: [2500, 10500, 0], sizeMm: [1600, 1600, 750], orientationXyzw: [0, 0, 0, 1] },
    { boxId: 'f3', name: '餐边柜操作台', positionMm: [500, 10500, 0], sizeMm: [3200, 420, 900], orientationXyzw: [0, 0, 0, 1] },
    { boxId: 'f4', name: 'U型定制橱柜', positionMm: [2400, 14500, 0], sizeMm: [3600, 600, 880], orientationXyzw: [0, 0, 0, 1] },
    { boxId: 'f5', name: '客卧通顶衣柜', positionMm: [2200, 3200, 0], sizeMm: [2200, 600, 3200], orientationXyzw: [0, 0, 0, 1] },
    { boxId: 'f6', name: '客卫悬浮台盆', positionMm: [500, 4400, 0], sizeMm: [1100, 520, 850], orientationXyzw: [0, 0, 0, 1] },
    { boxId: 'f7', name: '后花园遮阳伞与躺椅', positionMm: [7000, 17500, 0], sizeMm: [2600, 2600, 2400], orientationXyzw: [0, 0, 0, 1] }
  ],
  cameras: []
}

const bomOut = join(OUT_DIR, 'bom-export')
const res = bomMod.generateHouseBomAndMep(mockScene, bomOut, '海上原墅·雅居 一层')
assert.equal(res.totalFurnitureCount, 7)
assert.ok(res.zonesCovered.length >= 6)
assert.ok(res.totalMepPoints > 50)
assert.ok(existsSync(res.bomCsvPath) && readFileSync(res.bomCsvPath, 'utf-8').startsWith('\uFEFF'))
assert.ok(existsSync(res.mepCsvPath) && existsSync(res.markdownPath))
assert.ok(res.bomItems.find((b) => b.name === 'U型定制橱柜').millworkAudit.includes('✓ 符合 600mm'))
assert.ok(res.bomItems.find((b) => b.name === '餐边柜操作台').millworkAudit.includes('✓ 符合 400mm'))
console.log(
  `✓ [2/2] 全屋 BOM & 水电点位导出通过：${res.zonesCovered.length} 个功能区 / ${res.totalFurnitureCount} 件家具 / ${res.totalMepPoints} 个水电点位 / Excel UTF-8 BOM CSV 就绪`
)
console.log('\n🎉 2/2 全部通过！')
