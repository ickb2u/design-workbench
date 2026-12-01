/**
 * 生成 Apple HIG 规范 1024×1024 造境工作台 macOS / Windows 图标 (build/icon.png + build/icon.icns)
 */
import { execFileSync, spawn } from 'node:child_process'
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

const ROOT = resolve(import.meta.dirname, '..')
const BUILD_DIR = join(ROOT, 'build')
const ICONSET_DIR = join(BUILD_DIR, 'icon.iconset')
const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
mkdirSync(BUILD_DIR, { recursive: true })
mkdirSync(ICONSET_DIR, { recursive: true })

const svgHtml = `<!doctype html>
<html>
<body style="margin:0;width:1024px;height:1024px;background:transparent;display:flex;align-items:center;justify-content:center;overflow:hidden;">
<svg width="860" height="860" viewBox="0 0 128 128" fill="none" xmlns="http://www.w3.org/2000/svg" style="filter:drop-shadow(0 18px 26px rgba(0,0,0,0.45));">
  <defs>
    <linearGradient id="sq" x1="16" y1="8" x2="112" y2="122" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#272730"/>
      <stop offset="48%" stop-color="#131319"/>
      <stop offset="100%" stop-color="#08080B"/>
    </linearGradient>
    <radialGradient id="gl" cx="0" cy="0" r="1" gradientUnits="userSpaceOnUse" gradientTransform="translate(64 38) rotate(90) scale(64)">
      <stop offset="0%" stop-color="#E8CB96" stop-opacity="0.38"/>
      <stop offset="65%" stop-color="#D4B483" stop-opacity="0.09"/>
      <stop offset="100%" stop-color="#09090C" stop-opacity="0"/>
    </radialGradient>
    <linearGradient id="br" x1="28" y1="22" x2="100" y2="106" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#FCECCD"/>
      <stop offset="50%" stop-color="#DAB986"/>
      <stop offset="100%" stop-color="#9A743B"/>
    </linearGradient>
    <linearGradient id="wl" x1="30" y1="42" x2="64" y2="96" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#FFFFFF" stop-opacity="0.18"/>
      <stop offset="100%" stop-color="#FFFFFF" stop-opacity="0.03"/>
    </linearGradient>
    <linearGradient id="wr" x1="98" y1="42" x2="64" y2="96" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#E8CDA0" stop-opacity="0.28"/>
      <stop offset="100%" stop-color="#D4B483" stop-opacity="0.04"/>
    </linearGradient>
    <linearGradient id="rm" x1="64" y1="4" x2="64" y2="124" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#FFFFFF" stop-opacity="0.34"/>
      <stop offset="45%" stop-color="#D4B483" stop-opacity="0.28"/>
      <stop offset="100%" stop-color="#FFFFFF" stop-opacity="0.07"/>
    </linearGradient>
  </defs>
  <rect x="4" y="4" width="120" height="120" rx="28" fill="url(#sq)"/>
  <rect x="4" y="4" width="120" height="120" rx="28" fill="url(#gl)"/>
  <rect x="4.75" y="4.75" width="118.5" height="118.5" rx="27.25" stroke="url(#rm)" stroke-width="1.5"/>
  <path d="M64 102L28 81.5L64 61L100 81.5L64 102Z" fill="#D4B483" fill-opacity="0.08" stroke="#D4B483" stroke-opacity="0.34" stroke-width="1.3"/>
  <path d="M28 45L64 25V61L28 81.5V45Z" fill="url(#wl)"/>
  <path d="M100 45L64 25V61L100 81.5V45Z" fill="url(#wr)"/>
  <path d="M64 23L100 43.5V82.5L64 103L28 82.5V43.5L64 23Z" stroke="url(#br)" stroke-width="3.2" stroke-linejoin="round"/>
  <path d="M28 43.5L64 64L100 43.5" stroke="url(#br)" stroke-width="2.4" stroke-opacity="0.76" stroke-linejoin="round"/>
  <path d="M46 92V58.5L64 48L82 58.5V92" stroke="#FFFFFF" stroke-opacity="0.94" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>
  <line x1="64" y1="23" x2="64" y2="48" stroke="url(#br)" stroke-width="2.2" stroke-linecap="round"/>
  <circle cx="64" cy="64" r="4.6" fill="url(#br)"/>
  <circle cx="64" cy="64" r="8.8" stroke="#F9E9C8" stroke-opacity="0.36" stroke-width="1.2"/>
</svg>
</body>
</html>`

const htmlPath = join(BUILD_DIR, '.icon_stage.html')
const png1024 = join(BUILD_DIR, 'icon.png')
writeFileSync(htmlPath, svgHtml, 'utf-8')

const PORT = 9241
const chrome = spawn(
  CHROME,
  [
    '--headless=new',
    '--disable-gpu',
    '--no-sandbox',
    `--remote-debugging-port=${PORT}`,
    '--window-size=1024,1024',
    '--force-device-scale-factor=1',
    `file://${htmlPath}`
  ],
  { stdio: 'ignore' }
)

let wsUrl = ''
for (let i = 0; i < 30; i++) {
  try {
    const r = await fetch(`http://127.0.0.1:${PORT}/json/list`)
    const l = await r.json()
    const p = l.find((t) => t.type === 'page' && t.webSocketDebuggerUrl)
    if (p) {
      wsUrl = p.webSocketDebuggerUrl
      break
    }
  } catch {}
  await new Promise((r) => setTimeout(r, 150))
}
if (!wsUrl) throw new Error('Chrome CDP icon rasterizer failed')

const ws = new WebSocket(wsUrl)
await new Promise((res, rej) => {
  ws.addEventListener('open', res, { once: true })
  ws.addEventListener('error', rej, { once: true })
})
let mid = 0
const pend = new Map()
ws.addEventListener('message', (ev) => {
  const m = JSON.parse(String(ev.data))
  if (m.id && pend.has(m.id)) {
    const { r, j } = pend.get(m.id)
    pend.delete(m.id)
    m.error ? j(new Error(m.error.message)) : r(m.result)
  }
})
const cdp = (method, params = {}) =>
  new Promise((r, j) => {
    const id = ++mid
    pend.set(id, { r, j })
    ws.send(JSON.stringify({ id, method, params }))
  })

await cdp('Emulation.setDeviceMetricsOverride', { width: 1024, height: 1024, deviceScaleFactor: 1, mobile: false })
await cdp('Emulation.setDefaultBackgroundColorOverride', { color: { r: 0, g: 0, b: 0, a: 0 } })
await new Promise((r) => setTimeout(r, 250))
const { data } = await cdp('Page.captureScreenshot', { format: 'png' })
writeFileSync(png1024, Buffer.from(data, 'base64'))
ws.close()
chrome.kill()

const sizes = [
  ['icon_16x16.png', 16],
  ['icon_16x16@2x.png', 32],
  ['icon_32x32.png', 32],
  ['icon_32x32@2x.png', 64],
  ['icon_128x128.png', 128],
  ['icon_128x128@2x.png', 256],
  ['icon_256x256.png', 256],
  ['icon_256x256@2x.png', 512],
  ['icon_512x512.png', 512],
  ['icon_512x512@2x.png', 1024]
]
for (const [name, px] of sizes) {
  execFileSync('/usr/bin/sips', ['-z', String(px), String(px), png1024, '--out', join(ICONSET_DIR, name)])
}
execFileSync('/usr/bin/iconutil', ['-c', 'icns', ICONSET_DIR, '-o', join(BUILD_DIR, 'icon.icns')])
rmSync(ICONSET_DIR, { recursive: true, force: true })
rmSync(htmlPath, { force: true })
console.log('✓ 生成 macOS/Win 透明 squircle 图标完成：build/icon.png & build/icon.icns')
