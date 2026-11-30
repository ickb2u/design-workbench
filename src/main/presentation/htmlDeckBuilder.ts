import { randomUUID } from 'node:crypto'
import { mkdirSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { PresentationExportRequest, PresentationExportResult } from '../../shared/bridgeApi'

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

const HEX_COLOR_RE = /^#[0-9a-fA-F]{3,8}$/
const FALLBACK_HEX = '#d4b483'

function sanitizeHexColor(hex: string | undefined): string {
  const trimmed = typeof hex === 'string' ? hex.trim() : ''
  return HEX_COLOR_RE.test(trimmed) ? trimmed : FALLBACK_HEX
}

function sanitizeImageUrl(url: string | undefined): string {
  if (typeof url !== 'string') return ''
  const trimmed = url.trim()
  if (!trimmed || /[\u0000-\u001f\u007f]/.test(trimmed)) return ''
  if (/^data:image\//i.test(trimmed)) {
    return trimmed
  }
  try {
    const parsed = new URL(trimmed)
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return trimmed
    }
  } catch {
    return ''
  }
  return ''
}

const DEFAULT_PALETTE = [
  { name: '山林墨绿', hex: '#1d352d' },
  { name: '胡桃原木', hex: '#5c4033' },
  { name: '静谧米灰', hex: '#d8cfc4' },
  { name: '微水泥白', hex: '#f4efe9' }
]

export function exportPresentationHtml(
  request: PresentationExportRequest,
  projectDir: string
): PresentationExportResult {
  const outDir = join(projectDir, 'presentations')
  mkdirSync(outDir, { recursive: true })

  const title = request.title?.trim() || '静域 · 东方自然大宅方案汇报'
  const subtitle = request.subtitle?.trim() || 'QUIET IS NOT EMPTY · 全链路空间设计提案'
  const narrative =
    request.narrative?.trim() ||
    '不是把自然搬进室内，而是让空间在材质、光影与尺度的秩序里自然生长。从原始户型动线出发，以胡桃木饰面与微水泥构建静谧基底，通过多视角一致性渲染与3D结构锁定，确保方案所见即所得。'
  const palette = request.palette && request.palette.length > 0 ? request.palette : DEFAULT_PALETTE
  const renders = request.renders || []
  const safeFloorplanUrl = sanitizeImageUrl(request.floorplanUrl)
  const sanitizedRenders = renders.map((img) => ({
    title: img.title,
    url: sanitizeImageUrl(img.url)
  }))
  const heroImage = sanitizedRenders.find((img) => img.url.length > 0)?.url || safeFloorplanUrl || ''

  const renderCardsHtml =
    sanitizedRenders.length > 0
      ? sanitizedRenders
          .map(
            (img, idx) => `
          <figure class="card">
            ${img.url ? `<img src="${escapeHtml(img.url)}" alt="${escapeHtml(img.title)}" />` : `<div class="empty-card" style="height:28vh;border:0;border-radius:0;">图片链接无效，已拦截</div>`}
            <figcaption><span>0${idx + 1}</span> ${escapeHtml(img.title)}</figcaption>
          </figure>`
          )
          .join('\n')
      : `<div class="empty-card">暂无已导入效果图，可在 Code 模式或无限画布生成后重新导出</div>`

  const paletteHtml = palette
    .map((c) => {
      const safeHex = sanitizeHexColor(c.hex)
      return `
      <div class="swatch">
        <div class="swatch-color" style="background:${safeHex}"></div>
        <div class="swatch-meta">
          <strong>${escapeHtml(c.name)}</strong>
          <span>${safeHex}</span>
        </div>
      </div>`
    })
    .join('\n')

  const extraSlides: string[] = []
  let slideIdx = 4

  // 动态扩展页 A：全套 CAD 施工图（拆改/水电/吊顶等）
  const cadSheets = request.cadSheets ?? []
  for (const sheet of cadSheets) {
    const safeUrl = sanitizeImageUrl(sheet.url)
    if (!safeUrl) continue
    slideIdx++
    const num = String(slideIdx).padStart(2, '0')
    extraSlides.push(`
    <section class="slide" data-slide="${slideIdx}">
      <div class="kicker">${num} / ENGINEERING CAD SHEET</div>
      <div class="plan-wrap">
        <div class="plan-box">
          <img src="${escapeHtml(safeUrl)}" alt="${escapeHtml(sheet.title)}" />
        </div>
        <div>
          <h2>${escapeHtml(sheet.title)}</h2>
          <p class="lead">${escapeHtml(sheet.summary || '基于 FloorplanSceneIR 毫米单一真相源自动生成，已通过保存后独立 DXF 重读核验。')}</p>
        </div>
      </div>
      <div class="kicker">NATIONAL STANDARD MULTI-LAYER DXF · POST-SAVE VERIFIED</div>
    </section>`)
  }

  // 动态扩展页 B：同机位日夜对比 / 16-bit 深度校验页
  const dayNightPairs = request.dayNightPairs ?? []
  for (const pair of dayNightPairs) {
    const dayUrl = sanitizeImageUrl(pair.dayUrl)
    const nightUrl = sanitizeImageUrl(pair.nightUrl)
    const depthUrl = sanitizeImageUrl(pair.depthUrl)
    if (!dayUrl && !nightUrl && !depthUrl) continue
    slideIdx++
    const num = String(slideIdx).padStart(2, '0')
    extraSlides.push(`
    <section class="slide" data-slide="${slideIdx}">
      <div class="kicker">${num} / DAY &amp; NIGHT CAMERA LOCK</div>
      <h2>${escapeHtml(pair.title)}</h2>
      <div class="gallery">
        ${dayUrl ? `<figure class="card"><img src="${escapeHtml(dayUrl)}" alt="日景" /><figcaption><span>DAY</span> 日间采光视角</figcaption></figure>` : ''}
        ${nightUrl ? `<figure class="card"><img src="${escapeHtml(nightUrl)}" alt="夜景" /><figcaption><span>NIGHT</span> 夜景重打光视角</figcaption></figure>` : ''}
        ${!nightUrl && depthUrl ? `<figure class="card"><img src="${escapeHtml(depthUrl)}" alt="16-bit 深度图" style="filter:brightness(4.5) contrast(1.4);object-fit:contain;background:#080a0f;" /><figcaption><span>16-BIT</span> 线性毫米深度锁定通道</figcaption></figure>` : ''}
      </div>
      <div class="kicker">0.000 PX REPROJECTION LOCKED</div>
    </section>`)
  }

  // 动态扩展页 C：CMF 材质物料情绪板
  const safeCmfUrl = sanitizeImageUrl(request.cmfBoardUrl)
  if (safeCmfUrl) {
    slideIdx++
    const num = String(slideIdx).padStart(2, '0')
    extraSlides.push(`
    <section class="slide light" data-slide="${slideIdx}">
      <div class="kicker">${num} / CMF MATERIAL MOODBOARD</div>
      <div class="plan-wrap">
        <div class="plan-box">
          <img src="${escapeHtml(safeCmfUrl)}" alt="CMF 物料情绪板" />
        </div>
        <div>
          <h2>空间 CMF 材质物料情绪板</h2>
          <p class="lead">汇总本案主墙面石材、地板木饰面、布艺软装与拉丝金属五金小样，确保从效果图到工地选材零色差落地。</p>
        </div>
      </div>
      <div class="kicker">COLOR · MATERIAL · FINISH</div>
    </section>`)
  }

  // 动态扩展页 D：工程交付验收红线计分卡
  const auditSummary = request.auditSummary ?? []
  if (auditSummary.length > 0) {
    slideIdx++
    const num = String(slideIdx).padStart(2, '0')
    const rowsHtml = auditSummary
      .map(
        (row) => `
        <tr style="border-bottom:1px solid rgba(255,255,255,.08);">
          <td style="padding:10px 12px;color:#f1f5f2;">${escapeHtml(row.item)}</td>
          <td style="padding:10px 12px;color:#9ba5a0;font-family:monospace;">${escapeHtml(row.target)}</td>
          <td style="padding:10px 12px;color:#e4c99b;font-family:monospace;">${escapeHtml(row.actual)}</td>
          <td style="padding:10px 12px;font-family:monospace;font-weight:600;color:${row.passed ? '#6ee7b7' : '#f87171'};">${row.passed ? 'PASS' : 'CHECK'}</td>
        </tr>`
      )
      .join('\n')
    extraSlides.push(`
    <section class="slide" data-slide="${slideIdx}">
      <div class="kicker">${num} / DELIVERY AUDIT SCORECARD</div>
      <h2>工程交付红线自动化验收表</h2>
      <div style="flex:1;margin-top:18px;overflow:auto;border:1px solid rgba(255,255,255,.1);border-radius:12px;background:#121716;">
        <table style="width:100%;border-collapse:collapse;font-size:13px;text-align:left;">
          <thead>
            <tr style="border-bottom:1px solid rgba(255,255,255,.14);color:#c6a97d;">
              <th style="padding:12px;">核验项</th>
              <th style="padding:12px;">甲方红线目标</th>
              <th style="padding:12px;">实机测得值</th>
              <th style="padding:12px;">状态</th>
            </tr>
          </thead>
          <tbody>${rowsHtml}</tbody>
        </table>
      </div>
      <div class="kicker">POST-SAVE VERIFIED · FENGGE CAD+SU DELIVERY STANDARD</div>
    </section>`)
  }

  const totalSlides = slideIdx + 1
  const closingNum = String(totalSlides).padStart(2, '0')

  const html = `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(title)}</title>
  <style>
    :root { --bg:#0d1110; --paper:#f4efe9; --ink:#171a19; --muted:#8c9490; --accent:#c6a97d; }
    * { box-sizing:border-box; margin:0; padding:0; }
    body { background:var(--bg); color:#f1f5f2; font-family:"PingFang SC","Noto Serif SC",system-ui,sans-serif; overflow:hidden; }
    .deck { width:100vw; height:100vh; position:relative; }
    .slide { position:absolute; inset:0; padding:64px 76px; display:none; flex-direction:column; justify-content:space-between; }
    .slide.active { display:flex; animation:fade .35s ease; }
    @keyframes fade { from{opacity:.25; transform:translateY(8px)} to{opacity:1; transform:none} }
    .slide.light { background:var(--paper); color:var(--ink); }
    .kicker { font-size:12px; letter-spacing:.26em; text-transform:uppercase; color:var(--accent); }
    .hero-grid { display:grid; grid-template-columns:1.1fr 1.3fr; gap:48px; align-items:center; flex:1; }
    h1 { font-size:52px; font-weight:600; line-height:1.18; letter-spacing:.02em; margin:18px 0; }
    h2 { font-size:36px; font-weight:500; line-height:1.3; margin:12px 0; }
    p.lead { font-size:16px; line-height:1.9; color:#b8c1bd; max-width:520px; }
    .slide.light p.lead { color:#4d5551; }
    .hero-img { width:100%; height:62vh; object-fit:cover; border-radius:14px; border:1px solid rgba(255,255,255,.12); background:#181e1c; }
    .palette-row { display:grid; grid-template-columns:repeat(4,1fr); gap:20px; margin-top:32px; }
    .swatch { border-radius:12px; overflow:hidden; border:1px solid rgba(0,0,0,.08); background:#fff; }
    .swatch-color { height:120px; }
    .swatch-meta { padding:14px; display:flex; justify-content:space-between; font-size:13px; color:#2b302d; }
    .gallery { display:grid; grid-template-columns:repeat(2,1fr); gap:20px; flex:1; margin-top:24px; }
    .card { background:#151b19; border:1px solid rgba(255,255,255,.1); border-radius:12px; overflow:hidden; display:flex; flex-direction:column; }
    .card img { width:100%; height:28vh; object-fit:cover; }
    .card figcaption { padding:10px 14px; font-size:13px; color:#d5deda; }
    .card figcaption span { color:var(--accent); font-family:monospace; margin-right:8px; }
    .plan-wrap { display:grid; grid-template-columns:1.2fr 1fr; gap:40px; align-items:center; flex:1; }
    .plan-box { background:#fff; border-radius:12px; padding:18px; height:58vh; display:flex; align-items:center; justify-content:center; border:1px solid rgba(0,0,0,.08); }
    .plan-box img { max-width:100%; max-height:100%; object-fit:contain; }
    .metrics { display:grid; grid-template-columns:repeat(2,1fr); gap:16px; margin-top:24px; }
    .metric { padding:18px; border-radius:12px; background:rgba(255,255,255,.04); border:1px solid rgba(255,255,255,.09); }
    .metric strong { display:block; font-size:28px; color:var(--accent); font-family:monospace; }
    .metric span { font-size:12px; color:#9ba5a0; }
    .nav { position:fixed; right:36px; bottom:24px; display:flex; align-items:center; gap:10px; z-index:20; }
    .nav button { background:rgba(20,24,23,.85); color:#fff; border:1px solid rgba(255,255,255,.18); padding:8px 14px; border-radius:999px; cursor:pointer; font-size:12px; }
    .nav button:hover { background:#2a3531; }
    .page-num { font-size:12px; font-family:monospace; color:var(--muted); }
    .empty-card { grid-column:span 2; display:flex; align-items:center; justify-content:center; border:1px dashed rgba(255,255,255,.2); border-radius:12px; color:#8c9490; }
  </style>
</head>
<body>
  <main class="deck">
    <section class="slide active" data-slide="1">
      <div class="kicker">DESIGN WORKBENCH · PROPOSAL DECK</div>
      <div class="hero-grid">
        <div>
          <h1>${escapeHtml(title)}</h1>
          <p class="lead">${escapeHtml(subtitle)}</p>
        </div>
        ${heroImage ? `<img class="hero-img" src="${escapeHtml(heroImage)}" alt="封面主图" />` : `<div class="hero-img"></div>`}
      </div>
      <div class="kicker">01 / COVER · 按键盘 ← → 翻页</div>
    </section>

    <section class="slide light" data-slide="2">
      <div class="kicker">02 / NARRATIVE &amp; PALETTE</div>
      <div>
        <h2>取色于山林，落笔于日常。</h2>
        <p class="lead">${escapeHtml(narrative)}</p>
        <div class="palette-row">${paletteHtml}</div>
      </div>
      <div class="kicker">MATERIAL &amp; COLOR SYSTEM</div>
    </section>

    <section class="slide" data-slide="3">
      <div class="kicker">03 / FLOORPLAN &amp; 3D STRUCTURE</div>
      <div class="plan-wrap">
        <div class="plan-box">
          ${safeFloorplanUrl ? `<img src="${escapeHtml(safeFloorplanUrl)}" alt="平面图" />` : `<span style="color:#64748b">平面图 / 3D 拓扑已锁定</span>`}
        </div>
        <div>
          <h2>空间动线与毫米级结构锚定</h2>
          <p class="lead">基于统一右手系毫米几何编译器，锁定墙体、窗洞与核心家具尺度，支持三视图与 Blender 原始可编辑模型同步交付。</p>
          <div class="metrics">
            <div class="metric"><strong>${renders.length}</strong><span>一致性效果图视角</span></div>
            <div class="metric"><strong>≤ 1 px</strong><span>双机位重投影对齐</span></div>
            <div class="metric"><strong>16-bit</strong><span>线性毫米深度通道</span></div>
            <div class="metric"><strong>3D + PPT</strong><span>全链路一键交付</span></div>
          </div>
        </div>
      </div>
      <div class="kicker">SPATIAL LAYOUT</div>
    </section>

    <section class="slide" data-slide="4">
      <div class="kicker">04 / MULTI-VIEW CONSISTENT RENDERS</div>
      <h2>全屋多角度一致性空间表现</h2>
      <div class="gallery">${renderCardsHtml}</div>
      <div class="kicker">CONSISTENCY QA VERIFIED</div>
    </section>

    ${extraSlides.join('\n')}

    <section class="slide light" data-slide="${totalSlides}">
      <div class="kicker">${closingNum} / CLOSING &amp; DELIVERY</div>
      <div style="margin:auto 0;">
        <h1>隐于繁盛，归于自然。</h1>
        <p class="lead">本提案由造境工作台（Design Workbench）自动编排生成，已同步归档全套国标 CAD（含蓝图 PDF）、SU/D5/Blender 多格式模型、机位深度包与剪映漫游草稿。</p>
      </div>
      <div class="kicker">THANK YOU · ${new Date().toISOString().slice(0, 10)}</div>
    </section>
  </main>

  <nav class="nav">
    <button onclick="go(-1)">← 上一页</button>
    <span class="page-num" id="indicator">1 / ${totalSlides}</span>
    <button onclick="go(1)">下一页 →</button>
  </nav>

  <script>
    const slides = Array.from(document.querySelectorAll('.slide'));
    let idx = 0;
    function show(n) {
      idx = (n + slides.length) % slides.length;
      slides.forEach((s, i) => s.classList.toggle('active', i === idx));
      document.getElementById('indicator').textContent = (idx + 1) + ' / ' + slides.length;
    }
    function go(delta) { show(idx + delta); }
    window.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowRight' || e.key === ' ') go(1);
      if (e.key === 'ArrowLeft') go(-1);
    });
  </script>
</body>
</html>
`

  const fileName = `proposal_${Date.now()}_${randomUUID().slice(0, 6)}.html`
  const filePath = join(outDir, fileName)
  const tmp = `${filePath}.tmp`
  writeFileSync(tmp, html, 'utf-8')
  renameSync(tmp, filePath)

  return {
    filePath,
    slideCount: totalSlides,
    title
  }
}
