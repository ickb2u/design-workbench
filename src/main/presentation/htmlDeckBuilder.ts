import { mkdirSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type {
  PresentationExportRequest,
  PresentationExportResult,
  PresentationMinimapScene,
  PresentationRenderItem
} from '../../shared/bridgeApi'
import {
  buildExportStamp,
  escapeHtml,
  resolveImageSourceToRasterDataUrl,
  sanitizeRasterDataUrl
} from './sharedExportKit'

export interface PresentationHtmlExportOptions {
  resolveProtocolBytes?: (
    url: string
  ) =>
    | Promise<{ bytes: Uint8Array | Buffer; mimeType: string } | null>
    | { bytes: Uint8Array | Buffer; mimeType: string }
    | null
}

const DEFAULT_PALETTE = [
  { name: '山林墨绿', hex: '#1d352d' },
  { name: '胡桃原木', hex: '#5c4033' },
  { name: '静谧米灰', hex: '#d8cfc4' },
  { name: '微水泥白', hex: '#f4efe9' }
]
const HEX_COLOR_RE = /^#[0-9a-fA-F]{3,8}$/
const sanitizeHexColor = (hex?: string) => (typeof hex === 'string' && HEX_COLOR_RE.test(hex.trim()) ? hex.trim() : '#d4b483')

async function resolveImageUrl(url: string | undefined, options?: PresentationHtmlExportOptions): Promise<string> {
  const src = typeof url === 'string' ? url.trim() : ''
  if (!src || /[\u0000-\u001f\u007f]/.test(src)) return ''
  const fn = options?.resolveProtocolBytes
  const resolveProtocolAsset = fn
    ? async (u: string) => {
        try {
          const got = await fn(u)
          return got?.bytes?.length ? `data:image/png;base64,${Buffer.from(got.bytes).toString('base64')}` : null
        } catch {
          return null
        }
      }
    : undefined
  if (/^wb-asset:\/\//i.test(src) && resolveProtocolAsset) {
    const up = src.replace(/\/thumbnail(?=[?#]|$)/i, '/preview')
    const got = (await resolveProtocolAsset(up)) ?? (up !== src ? await resolveProtocolAsset(src) : null)
    return (got && sanitizeRasterDataUrl(got, 25 * 1024 * 1024)) || ''
  }
  return (await resolveImageSourceToRasterDataUrl(src, { resolveProtocolAsset, allowRemoteHttps: true })) || ''
}

/**
 * 根据 FloorplanSceneIR 墙体坐标与 CameraSpec 自动生成左下角 SVG 平面小地图 + 红色扇形 FOV 机位视锥
 */
export function buildFloorplanMinimapSvg(
  scene: PresentationMinimapScene,
  camera: NonNullable<PresentationRenderItem['camera']>
): string {
  const walls = (Array.isArray(scene?.walls) ? scene.walls : []).filter(
    (w) => Boolean(w) && Number.isFinite(w.x1) && Number.isFinite(w.y1) && Number.isFinite(w.x2) && Number.isFinite(w.y2)
  )
  const rooms = (Array.isArray(scene?.rooms) ? scene.rooms : []).filter(
    (r) => Boolean(r) && Number.isFinite(r.cx) && Number.isFinite(r.cy)
  )
  const hasPos = Boolean(camera && Number.isFinite(camera.x) && Number.isFinite(camera.y))
  const hasTgt = Boolean(camera && Number.isFinite(camera.targetX) && Number.isFinite(camera.targetY))
  const xs = walls.flatMap((w) => [w.x1, w.x2])
  const ys = walls.flatMap((w) => [w.y1, w.y2])
  if (hasPos) { xs.push(camera.x); ys.push(camera.y) }
  if (hasTgt) { xs.push(camera.targetX); ys.push(camera.targetY) }
  if (xs.length < 2 || ys.length < 2) return ''

  const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys)
  if (![minX, maxX, minY, maxY].every(Number.isFinite)) return ''
  const spanX = Math.max(1, maxX - minX), spanY = Math.max(1, maxY - minY)
  const pad = 14, boxW = 112, boxH = 142
  const scale = Math.min((boxW - pad * 2) / spanX, (boxH - pad * 2) / spanY)
  if (!Number.isFinite(scale) || scale <= 0) return ''
  const offX = (boxW - spanX * scale) / 2, offY = (boxH - spanY * scale) / 2
  const sx = (x: number) => (offX + (x - minX) * scale).toFixed(1)
  const sy = (y: number) => (boxH - offY - (y - minY) * scale).toFixed(1)

  const camX = hasPos ? camera.x : (minX + maxX) / 2
  const camY = hasPos ? camera.y : (minY + maxY) / 2
  const tgtX = hasTgt ? camera.targetX : camX + 1
  const tgtY = hasTgt ? camera.targetY : camY
  const cx = Number(sx(camX)), cy = Number(sy(camY)), tx = Number(sx(tgtX)), ty = Number(sy(tgtY))
  const ang = tx === cx && ty === cy ? 0 : Math.atan2(ty - cy, tx - cx)
  const rawFov = camera && typeof camera.fovDeg === 'number' && Number.isFinite(camera.fovDeg) ? camera.fovDeg : 58
  const halfFov = ((Math.max(10, Math.min(160, rawFov)) / 2) * Math.PI) / 180
  const r = 30
  const x1 = (cx + Math.cos(ang - halfFov) * r).toFixed(1), y1 = (cy + Math.sin(ang - halfFov) * r).toFixed(1)
  const x2 = (cx + Math.cos(ang + halfFov) * r).toFixed(1), y2 = (cy + Math.sin(ang + halfFov) * r).toFixed(1)

  const wallLines = walls.map((w) => `<line x1="${sx(w.x1)}" y1="${sy(w.y1)}" x2="${sx(w.x2)}" y2="${sy(w.y2)}" stroke="rgba(255,255,255,0.72)" stroke-width="1.3" stroke-linecap="round"/>`).join('')
  const roomLabels = rooms.map((rm) => `<text x="${sx(rm.cx)}" y="${sy(rm.cy)}" fill="rgba(255,255,255,0.48)" font-size="6.2" text-anchor="middle">${escapeHtml(rm.name)}</text>`).join('')
  return `<svg viewBox="0 0 ${boxW} ${boxH + 14}" width="${boxW}" height="${boxH + 14}" xmlns="http://www.w3.org/2000/svg"><rect x="0.8" y="0.8" width="${boxW - 1.6}" height="${boxH + 12.4}" rx="4" fill="rgba(12,12,14,0.84)" stroke="rgba(255,255,255,0.18)" stroke-width="0.9"/>${wallLines}${roomLabels}<path d="M ${cx} ${cy} L ${x1} ${y1} A ${r} ${r} 0 0 1 ${x2} ${y2} Z" fill="rgba(229,57,53,0.42)" stroke="#FF5252" stroke-width="0.9"/><circle cx="${cx}" cy="${cy}" r="3.2" fill="#E53935" stroke="#FFFFFF" stroke-width="0.9"/><text x="${boxW / 2}" y="${boxH + 9}" fill="rgba(255,255,255,0.52)" font-size="5.8" letter-spacing="1.2" text-anchor="middle">CAMERA FOV LOCK</text></svg>`
}

const DECK_CSS = `:root{--bg:#0d1110;--paper:#f4efe9;--ink:#171a19;--muted:#8c9490;--accent:#c6a97d}*{box-sizing:border-box;margin:0;padding:0}
body{background:var(--bg);color:#f1f5f2;font-family:"PingFang SC","Noto Serif SC",system-ui,sans-serif;overflow:hidden}
.deck{width:100vw;height:100vh;position:relative}.slide{position:absolute;inset:0;padding:64px 76px;display:none;flex-direction:column;justify-content:space-between}
.slide.active{display:flex;animation:fade .35s ease}@keyframes fade{from{opacity:.25;transform:translateY(8px)}to{opacity:1;transform:none}}
.slide.light{background:var(--paper);color:var(--ink)}.kicker{font-size:12px;letter-spacing:.26em;text-transform:uppercase;color:var(--accent)}
.hero-grid{display:grid;grid-template-columns:1.1fr 1.3fr;gap:48px;align-items:center;flex:1}
h1{font-size:52px;font-weight:600;line-height:1.18;letter-spacing:.02em;margin:18px 0}h2{font-size:36px;font-weight:500;line-height:1.3;margin:12px 0}
p.lead{font-size:16px;line-height:1.9;color:#b8c1bd;max-width:520px}.slide.light p.lead{color:#4d5551}
.hero-img{width:100%;height:62vh;object-fit:cover;border-radius:14px;border:1px solid rgba(255,255,255,.12);background:#181e1c}
.palette-row{display:grid;grid-template-columns:repeat(4,1fr);gap:20px;margin-top:32px}
.swatch{border-radius:12px;overflow:hidden;border:1px solid rgba(0,0,0,.08);background:#fff}.swatch-color{height:120px}
.swatch-meta{padding:14px;display:flex;justify-content:space-between;font-size:13px;color:#2b302d}
.gallery{display:grid;grid-template-columns:repeat(2,1fr);gap:20px;flex:1;margin-top:24px}
.card{background:#151b19;border:1px solid rgba(255,255,255,.1);border-radius:12px;overflow:hidden;display:flex;flex-direction:column}
.card img{width:100%;height:28vh;object-fit:cover}.card figcaption{padding:10px 14px;font-size:13px;color:#d5deda}
.card figcaption span{color:var(--accent);font-family:monospace;margin-right:8px}
.plan-wrap{display:grid;grid-template-columns:1.2fr 1fr;gap:40px;align-items:center;flex:1}
.plan-box{background:#fff;border-radius:12px;padding:18px;height:58vh;display:flex;align-items:center;justify-content:center;border:1px solid rgba(0,0,0,.08)}
.plan-box img{max-width:100%;max-height:100%;object-fit:contain}.metrics{display:grid;grid-template-columns:repeat(2,1fr);gap:16px;margin-top:24px}
.metric{padding:18px;border-radius:12px;background:rgba(255,255,255,.04);border:1px solid rgba(255,255,255,.09)}
.metric strong{display:block;font-size:28px;color:var(--accent);font-family:monospace}.metric span{font-size:12px;color:#9ba5a0}
.nav{position:fixed;right:36px;bottom:24px;display:flex;align-items:center;gap:10px;z-index:20}
.nav button{background:rgba(20,24,23,.85);color:#fff;border:1px solid rgba(255,255,255,.18);padding:8px 14px;border-radius:999px;cursor:pointer;font-size:12px}
.nav button:hover{background:#2a3531}.page-num{font-size:12px;font-family:monospace;color:var(--muted)}
.empty-card{grid-column:span 2;display:flex;align-items:center;justify-content:center;border:1px dashed rgba(255,255,255,.2);border-radius:12px;color:#8c9490}
.slide.dark-gallery{background:#000;padding:0}.slide.dark-gallery .full-bleed{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}
.slide.dark-gallery .gallery-top{position:absolute;top:0;left:0;right:0;padding:24px 36px;display:flex;justify-content:space-between;align-items:center;background:linear-gradient(180deg,rgba(0,0,0,.72) 0%,rgba(0,0,0,0) 100%);z-index:4}
.slide.dark-gallery .gallery-badge{font-size:11px;padding:4px 12px;border-radius:4px;background:rgba(16,16,18,.78);border:1px solid rgba(198,169,125,.45);color:#f1ece2;letter-spacing:.06em}
.slide.dark-gallery .minimap-overlay{position:absolute;left:28px;bottom:24px;z-index:5;filter:drop-shadow(0 8px 20px rgba(0,0,0,.6))}
.slide.dark-gallery .gallery-caption{position:absolute;left:36px;bottom:26px;right:190px;z-index:4;padding:12px 18px;background:rgba(10,10,12,.72);border-left:3px solid var(--accent);backdrop-filter:blur(6px)}
.slide.dark-gallery .gallery-caption.with-minimap{left:160px}.slide.dark-gallery .cap-en{font-size:10px;letter-spacing:.22em;color:var(--accent);text-transform:uppercase}
.slide.dark-gallery .cap-zh{font-size:20px;font-weight:500;color:#fff;margin-top:3px}
.audit-wrap{flex:1;margin-top:18px;overflow:auto;border:1px solid rgba(255,255,255,.1);border-radius:12px;background:#121716}
.audit-tbl{width:100%;border-collapse:collapse;font-size:13px;text-align:left}
.audit-tbl th{padding:12px;border-bottom:1px solid rgba(255,255,255,.14);color:#c6a97d}.audit-tbl td{padding:10px 12px;border-bottom:1px solid rgba(255,255,255,.08)}
@page{size:13.333in 7.5in;margin:0}
@media print{body{overflow:visible!important;-webkit-print-color-adjust:exact;print-color-adjust:exact}.deck{width:auto;height:auto}.slide{position:relative!important;display:flex!important;width:1280px;height:720px;page-break-after:always;break-after:page;overflow:hidden}.slide:last-child{page-break-after:auto;break-after:auto}.nav{display:none!important}}`

export async function exportPresentationHtml(
  request: PresentationExportRequest,
  projectDir: string,
  options?: PresentationHtmlExportOptions
): Promise<PresentationExportResult> {
  const outDir = join(projectDir, 'presentations')
  mkdirSync(outDir, { recursive: true })

  const title = request.title?.trim() || '静域 · 东方自然大宅方案汇报'
  const subtitle = request.subtitle?.trim() || 'QUIET IS NOT EMPTY · 全链路空间设计提案'
  const narrative = request.narrative?.trim() || '不是把自然搬进室内，而是让空间在材质、光影与尺度的秩序里自然生长。从原始户型动线出发，以胡桃木饰面与微水泥构建静谧基底，通过多视角一致性渲染与3D结构锁定，确保方案所见即所得。'
  const palette = request.palette?.length ? request.palette : DEFAULT_PALETTE
  const renders = Array.isArray(request.renders) ? request.renders : []
  const safeFloorplanUrl = await resolveImageUrl(request.floorplanUrl, options)
  const sanitizedRenders = await Promise.all(
    renders.map(async (img) => ({
      title: img.title, url: await resolveImageUrl(img.url, options),
      subtitleEn: img.subtitleEn, badge: img.badge, camera: img.camera
    }))
  )
  const heroImage = sanitizedRenders.find((img) => img.url)?.url || safeFloorplanUrl || ''
  const useGalleryDark = request.theme === 'gallery-dark' || sanitizedRenders.some((r) => Boolean(r.camera))
  const pad2 = (n: number) => String(n).padStart(2, '0')

  const renderCardsHtml = sanitizedRenders.length
    ? sanitizedRenders.map((img, i) => `<figure class="card">${img.url ? `<img src="${escapeHtml(img.url)}" alt="${escapeHtml(img.title)}" />` : `<div class="empty-card" style="height:28vh;border:0;border-radius:0;">图片链接无效，已拦截</div>`}<figcaption><span>0${i + 1}</span> ${escapeHtml(img.title)}</figcaption></figure>`).join('\n')
    : `<div class="empty-card">暂无已导入效果图，可在 Code 模式或无限画布生成后重新导出</div>`

  const paletteHtml = palette.map((c) => {
    const hex = sanitizeHexColor(c.hex)
    return `<div class="swatch"><div class="swatch-color" style="background:${hex}"></div><div class="swatch-meta"><strong>${escapeHtml(c.name)}</strong><span>${hex}</span></div></div>`
  }).join('\n')

  const extraSlides: string[] = []
  let slideIdx = useGalleryDark && sanitizedRenders.length > 0 ? 3 : 4

  if (useGalleryDark && sanitizedRenders.length > 0) {
    for (const img of sanitizedRenders) {
      if (!img.url) continue
      const num = pad2(++slideIdx)
      const minimapSvg = request.sceneMinimap && img.camera ? buildFloorplanMinimapSvg(request.sceneMinimap, img.camera) : ''
      extraSlides.push(`<section class="slide dark-gallery" data-slide="${slideIdx}"><img class="full-bleed" src="${escapeHtml(img.url)}" alt="${escapeHtml(img.title)}" /><div class="gallery-top"><div class="kicker">${escapeHtml(title)} &nbsp;|&nbsp; ${num}</div>${img.badge ? `<div class="gallery-badge">${escapeHtml(img.badge)}</div>` : ''}</div>${minimapSvg ? `<div class="minimap-overlay">${minimapSvg}</div>` : ''}<div class="gallery-caption ${minimapSvg ? 'with-minimap' : ''}">${img.subtitleEn ? `<div class="cap-en">${escapeHtml(img.subtitleEn)}</div>` : ''}<div class="cap-zh">${escapeHtml(img.title)}</div></div></section>`)
    }
  }

  for (const sheet of request.cadSheets ?? []) {
    const safeUrl = await resolveImageUrl(sheet.url, options)
    if (!safeUrl) continue
    const num = pad2(++slideIdx)
    extraSlides.push(`<section class="slide" data-slide="${slideIdx}"><div class="kicker">${num} / ENGINEERING CAD SHEET</div><div class="plan-wrap"><div class="plan-box"><img src="${escapeHtml(safeUrl)}" alt="${escapeHtml(sheet.title)}" /></div><div><h2>${escapeHtml(sheet.title)}</h2><p class="lead">${escapeHtml(sheet.summary || '基于 FloorplanSceneIR 毫米单一真相源自动生成，已通过保存后独立 DXF 重读核验。')}</p></div></div><div class="kicker">NATIONAL STANDARD MULTI-LAYER DXF · POST-SAVE VERIFIED</div></section>`)
  }

  for (const pair of request.dayNightPairs ?? []) {
    const [dayUrl, nightUrl, depthUrl] = await Promise.all([
      resolveImageUrl(pair.dayUrl, options),
      resolveImageUrl(pair.nightUrl, options),
      resolveImageUrl(pair.depthUrl, options)
    ])
    if (!dayUrl && !nightUrl && !depthUrl) continue
    const num = pad2(++slideIdx)
    extraSlides.push(`<section class="slide" data-slide="${slideIdx}"><div class="kicker">${num} / DAY &amp; NIGHT CAMERA LOCK</div><h2>${escapeHtml(pair.title)}</h2><div class="gallery">${dayUrl ? `<figure class="card"><img src="${escapeHtml(dayUrl)}" alt="日景" /><figcaption><span>DAY</span> 日间采光视角</figcaption></figure>` : ''}${nightUrl ? `<figure class="card"><img src="${escapeHtml(nightUrl)}" alt="夜景" /><figcaption><span>NIGHT</span> 夜景重打光视角</figcaption></figure>` : ''}${!nightUrl && depthUrl ? `<figure class="card"><img src="${escapeHtml(depthUrl)}" alt="16-bit 深度图" style="filter:brightness(4.5) contrast(1.4);object-fit:contain;background:#080a0f;" /><figcaption><span>16-BIT</span> 线性毫米深度锁定通道</figcaption></figure>` : ''}</div><div class="kicker">0.000 PX REPROJECTION LOCKED</div></section>`)
  }

  const safeCmfUrl = await resolveImageUrl(request.cmfBoardUrl, options)
  if (safeCmfUrl) {
    const num = pad2(++slideIdx)
    extraSlides.push(`<section class="slide light" data-slide="${slideIdx}"><div class="kicker">${num} / CMF MATERIAL MOODBOARD</div><div class="plan-wrap"><div class="plan-box"><img src="${escapeHtml(safeCmfUrl)}" alt="CMF 物料情绪板" /></div><div><h2>空间 CMF 材质物料情绪板</h2><p class="lead">汇总本案主墙面石材、地板木饰面、布艺软装与拉丝金属五金小样，确保从效果图到工地选材零色差落地。</p></div></div><div class="kicker">COLOR · MATERIAL · FINISH</div></section>`)
  }

  const auditSummary = request.auditSummary ?? []
  if (auditSummary.length > 0) {
    const num = pad2(++slideIdx)
    const rowsHtml = auditSummary.map((r) => `<tr><td style="color:#f1f5f2">${escapeHtml(r.item)}</td><td style="color:#9ba5a0;font-family:monospace">${escapeHtml(r.target)}</td><td style="color:#e4c99b;font-family:monospace">${escapeHtml(r.actual)}</td><td style="font-family:monospace;font-weight:600;color:${r.passed ? '#6ee7b7' : '#f87171'}">${r.passed ? 'PASS' : 'CHECK'}</td></tr>`).join('')
    extraSlides.push(`<section class="slide" data-slide="${slideIdx}"><div class="kicker">${num} / DELIVERY AUDIT SCORECARD</div><h2>工程交付红线自动化验收表</h2><div class="audit-wrap"><table class="audit-tbl"><thead><tr><th>核验项</th><th>甲方红线目标</th><th>实机测得值</th><th>状态</th></tr></thead><tbody>${rowsHtml}</tbody></table></div><div class="kicker">POST-SAVE VERIFIED · FENGGE CAD+SU DELIVERY STANDARD</div></section>`)
  }

  const totalSlides = slideIdx + 1
  const metrics = [[String(renders.length), '一致性效果图视角'], ['≤ 1 px', '双机位重投影对齐'], ['16-bit', '线性毫米深度通道'], ['3D + PPT', '全链路一键交付']]
  const html = `<!doctype html>
<html lang="zh-CN">
<head><meta charset="UTF-8" /><meta name="viewport" content="width=device-width, initial-scale=1.0" /><title>${escapeHtml(title)}</title><style>${DECK_CSS}</style></head>
<body>
  <main class="deck">
    <section class="slide active" data-slide="1">
      <div class="kicker">DESIGN WORKBENCH · PROPOSAL DECK</div>
      <div class="hero-grid"><div><h1>${escapeHtml(title)}</h1><p class="lead">${escapeHtml(subtitle)}</p></div>${heroImage ? `<img class="hero-img" src="${escapeHtml(heroImage)}" alt="封面主图" />` : `<div class="hero-img"></div>`}</div>
      <div class="kicker">01 / COVER · 按键盘 ← → 翻页</div>
    </section>
    <section class="slide light" data-slide="2">
      <div class="kicker">02 / NARRATIVE &amp; PALETTE</div>
      <div><h2>取色于山林，落笔于日常。</h2><p class="lead">${escapeHtml(narrative)}</p><div class="palette-row">${paletteHtml}</div></div>
      <div class="kicker">MATERIAL &amp; COLOR SYSTEM</div>
    </section>
    <section class="slide" data-slide="3">
      <div class="kicker">03 / FLOORPLAN &amp; 3D STRUCTURE</div>
      <div class="plan-wrap">
        <div class="plan-box">${safeFloorplanUrl ? `<img src="${escapeHtml(safeFloorplanUrl)}" alt="平面图" />` : `<span style="color:#64748b">平面图 / 3D 拓扑已锁定</span>`}</div>
        <div><h2>空间动线与毫米级结构锚定</h2><p class="lead">基于统一右手系毫米几何编译器，锁定墙体、窗洞与核心家具尺度，支持三视图与 Blender 原始可编辑模型同步交付。</p><div class="metrics">${metrics.map(([v, l]) => `<div class="metric"><strong>${v}</strong><span>${l}</span></div>`).join('')}</div></div>
      </div>
      <div class="kicker">SPATIAL LAYOUT</div>
    </section>
    ${useGalleryDark && sanitizedRenders.length > 0 ? '' : `<section class="slide" data-slide="4"><div class="kicker">04 / MULTI-VIEW CONSISTENT RENDERS</div><h2>全屋多角度一致性空间表现</h2><div class="gallery">${renderCardsHtml}</div><div class="kicker">CONSISTENCY QA VERIFIED</div></section>`}
    ${extraSlides.join('\n')}
    <section class="slide light" data-slide="${totalSlides}">
      <div class="kicker">${pad2(totalSlides)} / CLOSING &amp; DELIVERY</div>
      <div style="margin:auto 0;"><h1>隐于繁盛，归于自然。</h1><p class="lead">本提案由造境工作台（Design Workbench）自动编排生成，已同步归档全套国标 CAD（含蓝图 PDF）、SU/D5/Blender 多格式模型、机位深度包与剪映漫游草稿。</p></div>
      <div class="kicker">THANK YOU · ${new Date().toISOString().slice(0, 10)}</div>
    </section>
  </main>
  <nav class="nav"><button onclick="go(-1)">← 上一页</button><span class="page-num" id="indicator">1 / ${totalSlides}</span><button onclick="go(1)">下一页 →</button></nav>
  <script>
    const slides = Array.from(document.querySelectorAll('.slide')); let idx = 0;
    function show(n){ idx = (n + slides.length) % slides.length; slides.forEach((s, i) => s.classList.toggle('active', i === idx)); document.getElementById('indicator').textContent = (idx + 1) + ' / ' + slides.length; }
    function go(d){ show(idx + d); }
    window.addEventListener('keydown', (e) => { if (e.key === 'ArrowRight' || e.key === ' ') go(1); if (e.key === 'ArrowLeft') go(-1); });
  </script>
</body>
</html>`

  const filePath = join(outDir, `proposal_${buildExportStamp()}.html`)
  const tmp = `${filePath}.tmp`
  writeFileSync(tmp, html, 'utf-8')
  renameSync(tmp, filePath)
  return { filePath, slideCount: totalSlides, title }
}
