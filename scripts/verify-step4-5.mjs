import assert from 'node:assert/strict'
import http from 'node:http'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)))
const tempDir = mkdtempSync(join(tmpdir(), 'step45-verify-'))

async function bundleAndImport(entryRel, outName) {
  const outFile = join(tempDir, outName)
  await build({
    entryPoints: [join(ROOT, entryRel)],
    bundle: true,
    platform: 'node',
    format: 'esm',
    outfile: outFile
  })
  return import(`file://${outFile}`)
}

async function run() {
  const { exportJianyingDraft } = await bundleAndImport('src/main/video/jianyingDraft.ts', 'jy.mjs')
  const { exportPresentationHtml } = await bundleAndImport('src/main/presentation/htmlDeckBuilder.ts', 'deck.mjs')
  const { probeComfyUI } = await bundleAndImport('src/main/comfyui/comfyClient.ts', 'comfy.mjs')

  const projectDir = join(tempDir, 'DemoProject')

  // 1. 验证剪映草稿生成
  const tinyPngDataUrl =
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='
  const jy = exportJianyingDraft(
    {
      draftName: '四层别墅漫游成片',
      shots: [
        { id: 's1', title: '客厅主视角', prompt: 'dolly in', imageUrl: tinyPngDataUrl, durationSec: 3.5 },
        { id: 's2', title: '餐厅联动', prompt: 'pan left', imageUrl: tinyPngDataUrl, durationSec: 4.0 }
      ],
      includeHuman: true,
      bgmTitle: '东方静谧钢琴曲'
    },
    projectDir
  )
  assert.equal(jy.shotCount, 2)
  assert.equal(jy.totalDurationSec, 7.5)
  assert.ok(existsSync(jy.draftContentPath))
  assert.ok(existsSync(jy.draftMetaPath))
  const content = JSON.parse(readFileSync(jy.draftContentPath, 'utf-8'))
  assert.equal(content.duration, 7_500_000)
  assert.equal(content.tracks.length, 3) // video + text + audio
  assert.equal(content.materials.videos.length, 2)
  assert.ok(existsSync(content.materials.videos[0].path))
  console.log(`✓ 剪映草稿原子生成与多轨微秒时间轴通过 (${jy.shotCount} 镜 / ${jy.totalDurationSec}s)`)

  // 2. 验证高审美 HTML 交互式方案汇报 PPT 生成
  const deck = exportPresentationHtml(
    {
      title: '听雨园 · 现代东方宅院',
      subtitle: 'QUIET IS NOT EMPTY',
      floorplanUrl: tinyPngDataUrl,
      renders: [
        { title: '客厅主景', url: tinyPngDataUrl },
        { title: '庭院水景', url: tinyPngDataUrl }
      ]
    },
    projectDir
  )
  assert.equal(deck.slideCount, 5)
  assert.ok(existsSync(deck.filePath))
  const html = readFileSync(deck.filePath, 'utf-8')
  assert.ok(html.includes('听雨园 · 现代东方宅院'))
  assert.ok(html.includes('ArrowRight'))
  assert.ok(html.includes('山林墨绿'))
  assert.ok(html.includes('客厅主景'))
  console.log(`✓ 离线单文件高审美交互式 HTML 汇报 PPT 生成通过 (${deck.slideCount} 页)`)

  // 3. 验证 ComfyUI 算力网关探测（本地模拟 /system_stats + 无效地址降级）
  const server = http.createServer((req, res) => {
    if (req.url === '/system_stats') {
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(
        JSON.stringify({
          system: { comfyui_version: '0.3.26', os: 'darwin' },
          devices: [{ name: 'NVIDIA GeForce RTX 5090', type: 'cuda' }]
        })
      )
      return
    }
    res.writeHead(404)
    res.end()
  })
  await new Promise((r) => server.listen(0, '127.0.0.1', r))
  const port = server.address().port
  try {
    const ok = await probeComfyUI(`http://127.0.0.1:${port}`)
    assert.equal(ok.available, true)
    assert.equal(ok.version, '0.3.26')
    assert.equal(ok.deviceName, 'NVIDIA GeForce RTX 5090')
    const bad = await probeComfyUI('ftp://invalid-endpoint')
    assert.equal(bad.available, false)
    console.log(`✓ ComfyUI 网关探测与离线降级通过 (${ok.deviceName})`)
  } finally {
    server.close()
  }
}

run()
  .catch((err) => {
    console.error(err)
    process.exitCode = 1
  })
  .finally(() => {
    rmSync(tempDir, { recursive: true, force: true })
  })
