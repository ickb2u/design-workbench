/**
 * 全链路实测验证：
 * 1. 多视角 2×2 宫格拼图 (composeContactSheetGrid) + 一致性提示词 + 自动切分高清放大 (splitContactSheetGrid)
 * 2. 交付体检器新增双门禁：房间覆盖率对账 (checkRoomRenderCoverage) + 中英文标注拼写校验 (checkAnnotationTypos)
 * 3. 暗黑画廊级提案导出 (exportPresentationHtml theme:'gallery-dark') + 自动左下角 SVG 平面小地图 & 红色 FOV 视锥
 * 4. 微信分享级 PDF 自动瘦身 (compressPdfForWeChat)
 */

import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { build } from 'esbuild'
import { existsSync, mkdirSync, readFileSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { promisify } from 'node:util'

const execFileAsync = promisify(execFile)
const ROOT = resolve(import.meta.dirname, '..')
const BUNDLE_DIR = join(ROOT, 'demo-output', '.bundle-workshop-verify')
const OUT_DIR = join(ROOT, 'demo-output', 'workshop-grid-verify')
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

const gridShared = await loadTs('src/shared/workflow/multiViewGrid.ts', 'gridShared')
const presetsMod = await loadTs('src/shared/workflow/workshopPresets.ts', 'presets')
const gridProc = await loadTs('src/main/workflow/gridProcessor.ts', 'gridProc')
const auditor = await loadTs('src/main/cad/deliveryAuditor.ts', 'auditor')
const deckMod = await loadTs('src/main/presentation/htmlDeckBuilder.ts', 'deck')
const pdfComp = await loadTs('src/main/presentation/pdfCompressor.ts', 'pdfComp')

// 1. 验证工作坊 6 套模板
assert.equal(presetsMod.WORKSHOP_PRESETS.length, 6, '工作坊应包含 6 套一键模板')
console.log(`✓ [1/5] 工作坊模板库检查通过：${presetsMod.WORKSHOP_PRESETS.length} 套一键流水线模板`)

// 2. 验证 2×2 多视角宫格拼图 + 一致性提示词 + 自动切分高清放大
const wbDir = join(ROOT, 'demo-output', 'villa-1f-challenge', 'whitebox')
const inputs = [
  join(wbDir, '01_reception_whitebox.png'),
  join(wbDir, '02_dining_whitebox.png'),
  join(wbDir, '03_kitchen_whitebox.png'),
  join(wbDir, '05_guest_bedroom_whitebox.png')
]
for (const p of inputs) assert.ok(existsSync(p), `缺少白模输入文件: ${p}`)

const gridPath = join(OUT_DIR, 'contact_sheet_2x2.png')
const composed = await gridProc.composeContactSheetGrid(inputs, gridPath, '2x2')
assert.ok(existsSync(gridPath) && statSync(gridPath).size > 20_000)
assert.equal(composed.spec.totalWidth, 1548)
assert.equal(composed.spec.totalHeight, 1036)

const prompt = gridShared.buildMultiViewConsistencyPrompt(
  [
    { id: '1', title: '会客厅', roomName: 'Reception' },
    { id: '2', title: '餐厅', roomName: 'Dining' },
    { id: '3', title: '厨房', roomName: 'Kitchen' },
    { id: '4', title: '客卧', roomName: 'Guest Bedroom' }
  ],
  {
    styleName: '意式轻奢 × 新江南静谧',
    materials: '烟熏橡木、黑白根奢石、哑光深灰石灰岩、香槟古铜',
    lightingMood: '3000K 隐藏式线性洗墙 + 5500K 自然庭院天光',
    exteriorContext: '江南庭院绿植与粉墙黛瓦'
  },
  '2x2'
)
assert.ok(prompt.includes('2x2 four-panel') && prompt.includes('Panel 4 (Guest Bedroom'))

const splitDir = join(OUT_DIR, 'split_panels')
const splitRes = await gridProc.splitContactSheetGrid(gridPath, splitDir, '2x2', {
  upscaleWidth: 1536,
  upscaleHeight: 1024,
  filePrefixes: ['01_reception', '02_dining', '03_kitchen', '05_guest_bedroom']
})
assert.equal(splitRes.outputPaths.length, 4)
const { stdout: dimOut } = await execFileAsync('/usr/bin/sips', [
  '-g',
  'pixelWidth',
  '-g',
  'pixelHeight',
  splitRes.outputPaths[0]
])
assert.ok(dimOut.includes('pixelWidth: 1536') && dimOut.includes('pixelHeight: 1024'))
console.log(
  `✓ [2/5] 2×2 宫格拼图 (${composed.spec.totalWidth}×${composed.spec.totalHeight}) → 自动切分放大 4 张 (1536×1024) 全部通过`
)

// 3. 验证房间覆盖率对账 & 中英文标注拼写校验门禁
const badCoverage = auditor.checkRoomRenderCoverage(
  ['客卧室', '餐厅', '玄关', '厨房', '客卫', '会客厅'],
  ['餐厅', '玄关', '厨房', '会客厅']
)
assert.equal(badCoverage.passed, false)
assert.ok(badCoverage.detail.includes('客卧室') && badCoverage.detail.includes('客卫'))

const goodCoverage = auditor.checkRoomRenderCoverage(
  ['客卧室', '餐厅', '玄关', '厨房', '客卫', '会客厅'],
  ['一层客卧室', '8人圆桌餐厅', '归家玄关', 'U型厨房', '一层客卫', '会客厅全景']
)
assert.equal(goodCoverage.passed, true)

const badTypos = auditor.checkAnnotationTypos(['DINNING ROOM', 'BACKYAR', '从新搭配', '调空区域'])
assert.equal(badTypos.passed, false)
assert.equal(badTypos.actual, '4 处')

const cleanTypos = auditor.checkAnnotationTypos(['DINING ROOM', 'BACKYARD', '重新搭配', '挑空区域'])
assert.equal(cleanTypos.passed, true)
console.log(`✓ [3/5] 交付体检双门禁验证通过：精准拦截遗漏房间与 4 处拼写错漏，干净输入 100% PASS`)

// 4. 验证暗黑画廊模式 + 自动左下角 SVG 平面小地图 & 红色 FOV 机位视锥
const dataUri = (p) => `data:image/png;base64,${readFileSync(p).toString('base64')}`
const deckRes = deckMod.exportPresentationHtml(
  {
    title: '海上原墅·雅居 · 暗黑画廊自动小地图实测',
    theme: 'gallery-dark',
    sceneMinimap: {
      walls: [
        { x1: 0, y1: 0, x2: 9600, y2: 0 },
        { x1: 9600, y1: 0, x2: 9600, y2: 15800 },
        { x1: 9600, y1: 15800, x2: 0, y2: 15800 },
        { x1: 0, y1: 15800, x2: 0, y2: 0 },
        { x1: 4600, y1: 7400, x2: 4600, y2: 15800 }
      ],
      rooms: [
        { name: '会客厅', cx: 7100, cy: 10800 },
        { name: '餐厅', cx: 2300, cy: 10500 }
      ]
    },
    renders: [
      {
        title: '会客厅全景 · 采光井引景',
        subtitleEn: 'RECEPTION ROOM',
        badge: '2×2 宫格锁定',
        url: dataUri(splitRes.outputPaths[0]),
        camera: { x: 5100, y: 7900, targetX: 7600, targetY: 13800, fovDeg: 58 }
      },
      {
        title: '餐厅与餐边操作台',
        subtitleEn: 'DINING ROOM',
        badge: '2×2 宫格锁定',
        url: dataUri(splitRes.outputPaths[1]),
        camera: { x: 4700, y: 8700, targetX: 1500, targetY: 11400, fovDeg: 56 }
      }
    ]
  },
  OUT_DIR
)
const deckHtml = readFileSync(deckRes.filePath, 'utf-8')
assert.ok(deckHtml.includes('class="slide dark-gallery"'))
assert.ok(deckHtml.includes('minimap-overlay'))
assert.ok(deckHtml.includes('CAMERA FOV LOCK'))
assert.ok(deckHtml.includes('#FF5252'))
console.log(`✓ [4/5] 暗黑画廊提案与自动 SVG 平面小地图 + 红色 FOV 视锥生成通过 (${deckRes.slideCount} 页)`)

// 5. 验证微信分享级 PDF 自动压缩器
const srcPdf = join(ROOT, 'demo-output', 'villa-1f-challenge', '海上原墅·雅居_一层AI设计概念方案_v1.0.pdf')
const outPdf = join(OUT_DIR, 'wechat_compressed_test.pdf')
const compRes = await pdfComp.compressPdfForWeChat(srcPdf, outPdf, 180)
assert.equal(compRes.compressed, true)
assert.ok(compRes.compressedBytes < 4 * 1024 * 1024, `压缩后应小于 4MB，实际 ${compRes.compressedBytes}`)
console.log(
  `✓ [5/5] 微信 PDF 瘦身器验证通过：${(compRes.originalBytes / 1024 / 1024).toFixed(2)} MB → ${(compRes.compressedBytes / 1024 / 1024).toFixed(2)} MB (压缩比 ${(compRes.ratio * 100).toFixed(1)}%)`
)

console.log('\n🎉 5/5 全部通过！橙绘宫格工作坊 + 暗黑画廊小地图 + 交付双门禁 + 微信 PDF 瘦身器已实装就绪。')
