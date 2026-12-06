import { mkdirSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { StudioBrandProfile } from '../../shared/sop/studioToolkitTypes'
import {
  buildExportStamp,
  escapeHtml,
  resolveBrandContext,
  resolveImageSourceToRasterDataUrl,
  safeFileName,
  safeJsonForScript,
  sanitizeRasterDataUrl
} from './sharedExportKit'

const esc = (s: unknown) => escapeHtml(s).replace(/\u2028/g, '&#8232;').replace(/\u2029/g, '&#8233;')

export interface ClientReviewPackOptions {
  resolveProtocolBytes?: (
    u: string
  ) =>
    | Promise<{ bytes: Uint8Array | Buffer; mimeType: string } | null>
    | { bytes: Uint8Array | Buffer; mimeType: string }
    | null
}

async function resolveRenderImageDataUrl(rawUrl: string | undefined, options?: ClientReviewPackOptions): Promise<string | null> {
  const src = typeof rawUrl === 'string' ? rawUrl.trim() : ''
  if (!src || /[\u0000-\u001f\u007f]/.test(src)) return null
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
    return got ? sanitizeRasterDataUrl(got, 25 * 1024 * 1024) : null
  }
  return resolveImageSourceToRasterDataUrl(src, { resolveProtocolAsset, allowRemoteHttps: true })
}

const REVIEW_CSS = `:root{--bg:#0f1014;--surface:#181a20;--surface-2:#20232b;--line:rgba(255,255,255,.11);--ink:#f5efe4;--ink-2:rgba(245,239,228,.74);--ink-3:rgba(245,239,228,.48);--brass:#dfb974;--brass-deep:#b78c43;--brass-soft:rgba(223,185,116,.14);--brass-border:rgba(223,185,116,.38);--ok:#36b37e;--ok-soft:rgba(54,179,126,.16);--revise:#ef5350;--revise-soft:rgba(239,83,80,.16);--shadow:0 14px 36px rgba(0,0,0,.35)}
html[data-theme="ivory"]{--bg:#f8f5ef;--surface:#ffffff;--surface-2:#f2ece1;--line:#e5dccf;--ink:#1f1d1a;--ink-2:#5b5349;--ink-3:#8b8175;--brass:#a88246;--brass-deep:#86632d;--brass-soft:rgba(168,130,70,.12);--brass-border:rgba(168,130,70,.36);--ok:#22865a;--ok-soft:rgba(34,134,90,.12);--revise:#d13b3b;--revise-soft:rgba(209,59,59,.11);--shadow:0 10px 28px rgba(46,34,16,.07)}
*{box-sizing:border-box;-webkit-tap-highlight-color:transparent}
html,body{margin:0;padding:0;background:var(--bg);color:var(--ink);font-family:-apple-system,BlinkMacSystemFont,'PingFang SC','Hiragino Sans GB','Microsoft YaHei',sans-serif;line-height:1.5;-webkit-font-smoothing:antialiased}
body{padding-bottom:118px}
.wrap{max-width:1040px;margin:0 auto;padding:16px 14px 28px}
.header{background:var(--surface);border:1px solid var(--brass-border);border-radius:18px;padding:16px 18px;box-shadow:var(--shadow);margin-bottom:14px;display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:12px}
.brand{display:flex;align-items:center;gap:12px;min-width:0}
.brand-logo{width:44px;height:44px;border-radius:11px;object-fit:contain;background:#fff;padding:3px;border:1px solid var(--line);flex-shrink:0}
.brand-badge{width:44px;height:44px;border-radius:11px;background:var(--brass-soft);border:1px solid var(--brass-border);color:var(--brass);font-size:18px;font-weight:700;display:flex;align-items:center;justify-content:center;flex-shrink:0}
.studio-name{font-size:15px;font-weight:700;color:var(--brass);letter-spacing:.4px}
.proj-title{font-size:18px;font-weight:700;color:var(--ink);margin-top:2px;word-break:break-word}
.meta-line{font-size:12px;color:var(--ink-3);margin-top:3px;display:flex;flex-wrap:wrap;gap:6px 14px}
.stats-pill{display:flex;align-items:center;gap:10px;padding:8px 13px;border-radius:999px;background:var(--surface-2);border:1px solid var(--line);font-size:12px;color:var(--ink-2);flex-wrap:wrap}
.stats-pill strong{color:var(--brass)}
.thumb-strip{display:flex;gap:10px;overflow-x:auto;padding:4px 2px 10px;margin-bottom:12px;scrollbar-width:thin}
.thumb-card{flex:0 0 144px;border-radius:12px;border:2px solid var(--line);background:var(--surface);overflow:hidden;cursor:pointer;transition:all .16s ease;padding:0;text-align:left;color:var(--ink);font-family:inherit;position:relative}
.thumb-card.active{border-color:var(--brass);box-shadow:0 0 0 3px var(--brass-soft)}
.thumb-img-wrap{position:relative;height:82px;background:#0a0b0e;overflow:hidden}
.thumb-img-wrap img{width:100%;height:100%;object-fit:cover;display:block}
.thumb-status{position:absolute;top:6px;right:6px;padding:2px 7px;border-radius:999px;font-size:10px;font-weight:700;background:rgba(15,16,20,.82);color:#e5dfd5;border:1px solid rgba(255,255,255,.16)}
.thumb-status.approved{background:var(--ok);color:#fff;border-color:transparent}
.thumb-status.revise{background:var(--revise);color:#fff;border-color:transparent}
.thumb-pins{position:absolute;bottom:6px;left:6px;padding:1px 6px;border-radius:999px;font-size:10px;font-weight:700;background:rgba(239,83,80,.92);color:#fff}
.thumb-title{padding:6px 8px;font-size:12px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.stage-card{background:var(--surface);border:1px solid var(--line);border-radius:18px;overflow:hidden;box-shadow:var(--shadow);margin-bottom:14px}
.stage-head{padding:14px 16px;border-bottom:1px solid var(--line);display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:10px}
.stage-title-wrap{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.stage-index{padding:3px 9px;border-radius:999px;background:var(--brass-soft);border:1px solid var(--brass-border);color:var(--brass);font-size:12px;font-weight:700}
.stage-title{font-size:16px;font-weight:700}
.stage-tag{padding:2px 8px;border-radius:999px;background:var(--surface-2);color:var(--ink-2);font-size:11px}
.nav-btns{display:flex;gap:6px}
.nav-btn{min-height:36px;padding:6px 12px;border-radius:10px;border:1px solid var(--line);background:var(--surface-2);color:var(--ink);font-size:12px;font-weight:600;cursor:pointer}
.nav-btn:disabled{opacity:.4;cursor:not-allowed}
.stage-hint{padding:8px 16px;background:var(--brass-soft);color:var(--ink-2);font-size:12px;display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap}
.stage-viewport{padding:14px;background:rgba(0,0,0,.22);display:flex;align-items:center;justify-content:center;min-height:240px}
html[data-theme="ivory"] .stage-viewport{background:#ede6da}
.pin-surface{position:relative;display:inline-block;max-width:100%;line-height:0;cursor:crosshair;border-radius:10px;overflow:hidden;box-shadow:0 8px 26px rgba(0,0,0,.28);user-select:none}
.pin-surface img{display:block;max-width:100%;max-height:64vh;width:auto;height:auto;pointer-events:none}
.pin-dot{position:absolute;transform:translate(-50%,-50%);min-width:26px;height:26px;padding:0 6px;border-radius:999px;background:#e53935;border:2px solid #fff;color:#fff;font-size:11px;font-weight:700;display:flex;align-items:center;justify-content:center;box-shadow:0 3px 10px rgba(0,0,0,.45);cursor:pointer;z-index:5;transition:transform .15s}
.pin-dot:hover,.pin-dot.active{transform:translate(-50%,-50%) scale(1.18);background:#ff1744;z-index:8}
.pin-dot.draft{background:#f59e0b;animation:pulse 1.1s infinite}
@keyframes pulse{0%{box-shadow:0 0 0 0 rgba(245,158,11,.65)}70%{box-shadow:0 0 0 12px rgba(245,158,11,0)}100%{box-shadow:0 0 0 0 rgba(245,158,11,0)}}
.pin-composer{display:none;padding:14px 16px;border-top:1px solid var(--brass-border);background:var(--surface-2)}
.pin-composer.show{display:block}
.composer-head{font-size:13px;font-weight:700;color:var(--brass);margin-bottom:8px;display:flex;align-items:center;justify-content:space-between}
.quick-tags{display:flex;flex-wrap:wrap;gap:6px;margin-bottom:10px}
.qtag{padding:5px 10px;border-radius:999px;border:1px solid var(--line);background:var(--surface);color:var(--ink-2);font-size:12px;cursor:pointer;font-family:inherit}
.qtag:hover{border-color:var(--brass-border);color:var(--brass)}
.composer-row{display:flex;gap:8px;flex-wrap:wrap}
.composer-row input{flex:1;min-width:200px;min-height:42px;padding:8px 12px;border-radius:10px;border:1px solid var(--line);background:var(--surface);color:var(--ink);font-size:14px;font-family:inherit;outline:none}
.composer-row input:focus{border-color:var(--brass)}
.btn-ok-sm{min-height:42px;padding:8px 16px;border-radius:10px;border:none;background:var(--revise);color:#fff;font-size:13px;font-weight:700;cursor:pointer}
.btn-ghost-sm{min-height:42px;padding:8px 14px;border-radius:10px;border:1px solid var(--line);background:transparent;color:var(--ink-2);font-size:13px;cursor:pointer}
.stage-controls{padding:14px 16px;border-top:1px solid var(--line);display:flex;flex-direction:column;gap:12px}
.designer-note{font-size:12px;color:var(--ink-2);padding:9px 12px;border-radius:10px;background:var(--surface-2);border-left:3px solid var(--brass)}
.decision-row{display:flex;flex-wrap:wrap;gap:10px}
.decision-btn{flex:1;min-width:150px;min-height:46px;padding:10px 14px;border-radius:12px;border:1px solid var(--line);background:var(--surface-2);color:var(--ink);font-size:14px;font-weight:700;cursor:pointer;transition:all .16s ease}
.decision-btn.approve.active{background:var(--ok);border-color:var(--ok);color:#fff;box-shadow:0 6px 16px rgba(54,179,126,.28)}
.decision-btn.revise.active{background:var(--revise);border-color:var(--revise);color:#fff;box-shadow:0 6px 16px rgba(239,83,80,.28)}
.pin-list-head{font-size:13px;font-weight:700;color:var(--ink-2);display:flex;justify-content:space-between;align-items:center}
.pin-list{display:flex;flex-direction:column;gap:8px}
.pin-item{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:10px 12px;border-radius:11px;border:1px solid var(--line);background:var(--surface-2)}
.pin-item.highlight{border-color:var(--revise);background:var(--revise-soft)}
.pin-item-left{display:flex;align-items:flex-start;gap:9px;min-width:0}
.pin-badge{padding:2px 7px;border-radius:999px;background:var(--revise);color:#fff;font-size:11px;font-weight:700;flex-shrink:0}
.pin-note-text{font-size:13px;color:var(--ink);word-break:break-word}
.pin-coord{font-size:11px;color:var(--ink-3);margin-top:2px}
.pin-del{padding:5px 10px;border-radius:8px;border:1px solid var(--line);background:transparent;color:var(--ink-2);font-size:12px;cursor:pointer;flex-shrink:0}
.pin-del:hover{border-color:var(--revise);color:var(--revise)}
.empty-pins{font-size:12px;color:var(--ink-3);padding:8px 0}
.field-box{display:flex;flex-direction:column;gap:6px}
.field-box label{font-size:12px;font-weight:600;color:var(--ink-2)}
.field-box input,.field-box textarea{width:100%;padding:10px 12px;border-radius:10px;border:1px solid var(--line);background:var(--surface-2);color:var(--ink);font-size:14px;font-family:inherit;outline:none}
.field-box textarea{min-height:72px;resize:vertical}
.field-box input:focus,.field-box textarea:focus{border-color:var(--brass)}
.overall-card{background:var(--surface);border:1px solid var(--line);border-radius:18px;padding:16px;box-shadow:var(--shadow);margin-bottom:14px;display:flex;flex-direction:column;gap:12px}
.overall-grid{display:grid;grid-template-columns:220px 1fr;gap:12px}
@media(max-width:640px){.overall-grid{grid-template-columns:1fr}}
.summary-list{display:flex;flex-direction:column;gap:6px;padding-top:6px;border-top:1px dashed var(--line)}
.summary-row{display:flex;align-items:center;justify-content:space-between;gap:8px;font-size:12px;padding:6px 10px;border-radius:9px;background:var(--surface-2);cursor:pointer}
.status-chip{padding:2px 8px;border-radius:999px;font-size:11px;font-weight:700}
.status-chip.approved{background:var(--ok-soft);color:var(--ok)}
.status-chip.revise{background:var(--revise-soft);color:var(--revise)}
.status-chip.pending{background:var(--brass-soft);color:var(--brass)}
.receipt-panel{display:none;background:var(--surface);border:1px solid var(--brass-border);border-radius:16px;padding:14px;margin-bottom:14px}
.receipt-panel.show{display:block}
.receipt-panel textarea{width:100%;min-height:150px;padding:10px;border-radius:10px;border:1px solid var(--line);background:var(--surface-2);color:var(--ink);font-size:12px;font-family:ui-monospace,SFMono-Regular,Menlo,monospace}
.sticky-bar{position:fixed;left:0;right:0;bottom:0;background:rgba(15,16,20,.92);border-top:1px solid var(--line);backdrop-filter:blur(12px);padding:10px 14px calc(10px + env(safe-area-inset-bottom));z-index:40}
html[data-theme="ivory"] .sticky-bar{background:rgba(248,245,239,.95)}
.sticky-inner{max-width:1040px;margin:0 auto;display:flex;gap:8px}
.cta-main{flex:1;min-height:48px;border:none;border-radius:12px;background:linear-gradient(135deg,#e5c27c,#bc9042);color:#14120e;font-size:15px;font-weight:800;cursor:pointer;padding:10px 14px;box-shadow:0 6px 18px rgba(188,144,66,.28)}
.cta-sub{min-height:48px;padding:10px 14px;border-radius:12px;border:1px solid var(--brass-border);background:var(--surface);color:var(--brass);font-size:13px;font-weight:700;cursor:pointer;white-space:nowrap}
.toast{position:fixed;top:16px;left:50%;transform:translateX(-50%) translateY(-14px);opacity:0;pointer-events:none;background:#161411;color:#f5dfb1;border:1px solid var(--brass-border);padding:10px 16px;border-radius:999px;font-size:13px;font-weight:600;z-index:80;transition:all .2s ease;max-width:90vw;text-align:center}
.toast.show{opacity:1;transform:translateX(-50%) translateY(0)}`

export async function exportClientReviewPack(
  request: {
    projectTitle: string
    brandProfile?: StudioBrandProfile
    renders: Array<{ title: string; roomTag?: string; notes?: string; url: string }>
  },
  projectDir: string,
  options?: ClientReviewPackOptions
): Promise<{ htmlPath: string; bytes: number; imageCount: number }> {
  const projectTitle = request.projectTitle?.trim() || '住宅全案设计方案审图'
  const brand = resolveBrandContext(request.brandProfile)
  const inputRenders = Array.isArray(request.renders) ? request.renders : []
  const resolvedRenders: Array<{ index: number; title: string; roomTag: string; notes: string; dataUrl: string }> = []

  for (let i = 0; i < inputRenders.length; i++) {
    const item = inputRenders[i]
    const dataUrl = await resolveRenderImageDataUrl(item?.url, options)
    if (!dataUrl) continue
    resolvedRenders.push({
      index: i,
      title: (typeof item?.title === 'string' && item.title.trim()) || `空间效果图 ${i + 1}`,
      roomTag: (typeof item?.roomTag === 'string' && item.roomTag.trim()) || '',
      notes: (typeof item?.notes === 'string' && item.notes.trim()) || '',
      dataUrl
    })
  }
  if (resolvedRenders.length === 0) {
    throw new Error('至少需要 1 张有效图片（PNG/JPEG/WebP/GIF）才能生成业主审图与批注页')
  }

  const payloadJson = safeJsonForScript({
    projectTitle,
    studioName: brand.studioName,
    leadDesigner: brand.leadDesigner,
    renders: resolvedRenders,
    quickTags: ['把吊灯换成极简长条线灯', '整体色温调暖更柔和', '柜门材质/配色微调', '增加封闭防尘收纳', '软装家具款式或尺寸调整']
  })

  const html = `<!doctype html>
<html lang="zh-CN" data-theme="${brand.defaultTheme}">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,viewport-fit=cover" />
<title>${esc(projectTitle)} · 业主审图与点位批注</title>
<style>${REVIEW_CSS}</style>
</head>
<body>
<div class="toast" id="toast" role="status" aria-live="polite"></div>
<main class="wrap">
  <header class="header">
    <div class="brand">
      ${brand.logoDataUrl ? `<img class="brand-logo" src="${esc(brand.logoDataUrl)}" alt="${esc(brand.studioName)}" />` : `<div class="brand-badge" aria-hidden="true">${esc(brand.studioName.slice(0, 1))}</div>`}
      <div>
        <div class="studio-name">${esc(brand.studioName)}</div>
        <div class="proj-title">${esc(projectTitle)}</div>
        <div class="meta-line">
          <span>主案：${esc(brand.leadDesigner)}</span>
          ${brand.contactPhone ? `<span>电话：${esc(brand.contactPhone)}</span>` : ''}
          ${brand.wechatId ? `<span>微信：${esc(brand.wechatId)}</span>` : ''}
          <span>点击图片任意位置即可定点红点批注</span>
        </div>
      </div>
    </div>
    <div class="stats-pill" id="statsPill">正在加载方案...</div>
  </header>
  <div class="thumb-strip" id="thumbStrip"></div>
  <section class="stage-card">
    <div class="stage-head">
      <div class="stage-title-wrap"><span class="stage-index" id="stageIndex">1 / 1</span><span class="stage-title" id="stageTitle"></span><span class="stage-tag" id="stageTag" style="display:none"></span></div>
      <div class="nav-btns"><button type="button" class="nav-btn" id="btnPrev">← 上一张</button><button type="button" class="nav-btn" id="btnNext">下一张 →</button></div>
    </div>
    <div class="stage-hint"><span>✦ 审图提示：直接轻点下方效果图任意细节处，即可放下红色编号批注点并写下修改意见</span><span id="stagePinCount">0 个批注点</span></div>
    <div class="stage-viewport"><div class="pin-surface" id="pinSurface"><img id="stageImg" alt="" draggable="false" /><div id="pinLayer"></div></div></div>
    <div class="pin-composer" id="pinComposer">
      <div class="composer-head"><span id="composerTitle">添加修改批注点</span><span id="composerCoord"></span></div>
      <div class="quick-tags" id="quickTags"></div>
      <div class="composer-row">
        <input id="pinNoteInput" type="text" maxlength="200" placeholder="输入具体修改意见，例如：把吊灯换成极简长条线灯" />
        <button type="button" class="btn-ok-sm" id="btnConfirmPin">确认添加批注</button>
        <button type="button" class="btn-ghost-sm" id="btnCancelPin">取消</button>
      </div>
    </div>
    <div class="stage-controls">
      <div class="designer-note" id="designerNote" style="display:none"></div>
      <div class="decision-row">
        <button type="button" class="decision-btn approve" id="btnApprove">✓ 同意此版定稿</button>
        <button type="button" class="decision-btn revise" id="btnRevise">✎ 需局部修改</button>
      </div>
      <div class="pin-list-head"><span>本张图点位批注清单</span><span style="font-size:11px;font-weight:400;color:var(--ink-3)">点选编号可高亮对应位置</span></div>
      <div class="pin-list" id="pinList"></div>
      <div class="field-box"><label for="imageComment">单张效果图补充说明（选填）</label><input id="imageComment" type="text" maxlength="400" placeholder="例：整体色调非常满意，仅微调局部灯光与抱枕配色即可" /></div>
    </div>
  </section>
  <section class="overall-card">
    <div class="pin-list-head"><span>全屋审图总评与进度总览</span></div>
    <div class="overall-grid">
      <div class="field-box"><label for="reviewerName">审图人称呼（选填）</label><input id="reviewerName" type="text" maxlength="40" placeholder="例：林女士" /></div>
      <div class="field-box"><label for="overallNote">全屋整体审图意见（选填）</label><textarea id="overallNote" maxlength="1000" placeholder="可补充整体氛围偏好、优先修改顺序或下次沟通时间..."></textarea></div>
    </div>
    <div class="summary-list" id="summaryList"></div>
  </section>
  <section class="receipt-panel" id="receiptPanel">
    <div class="pin-list-head" style="margin-bottom:8px"><span>审图批注回执文本（可直接发送给设计师一键导入工作台）</span><button type="button" class="nav-btn" id="btnSelectReceipt">全选文本</button></div>
    <textarea id="receiptText" readonly></textarea>
  </section>
</main>
<div class="sticky-bar"><div class="sticky-inner"><button type="button" class="cta-main" id="btnCopyReview">✦ 复制审图批注回执（发回设计师一键导入工作台）</button><button type="button" class="cta-sub" id="btnDownloadJson">下载回执 (.json)</button></div></div>
<script id="dw-review-payload" type="application/json">${payloadJson}</script>
<script>
(function () {
  var $ = function (id) { return document.getElementById(id); };
  var clear = function (n) { while (n && n.firstChild) n.removeChild(n.firstChild); };
  var el = function (tag, cls, txt, parent) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (txt !== undefined) n.textContent = txt;
    if (parent) parent.appendChild(n);
    return n;
  };
  var on = function (id, ev, fn) { var n = $(id); if (n) n.addEventListener(ev, fn); };
  var DATA = JSON.parse(($('dw-review-payload') && $('dw-review-payload').textContent) || '{}');
  var RENDERS = Array.isArray(DATA.renders) ? DATA.renders : [];
  var QUICK_TAGS = Array.isArray(DATA.quickTags) ? DATA.quickTags : [];
  var feedback = RENDERS.map(function (r) { return { index: r.index, title: r.title, status: 'pending', comment: '', pins: [] }; });
  var activeIdx = 0, activePinIdx = -1, pendingPin = null, toastTimer = null;

  var showToast = function (msg) {
    var t = $('toast'); if (!t) return;
    t.textContent = msg; t.classList.add('show');
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.classList.remove('show'); }, 2600);
  };
  var clampPct = function (n) { return typeof n === 'number' && isFinite(n) ? Math.round(Math.max(0, Math.min(100, n)) * 10) / 10 : 50; };
  var statusLabel = function (st) { return st === 'approved' ? '✓ 同意定稿' : st === 'revise' ? '✎ 需局部修改' : '待审阅'; };
  var stripMarkers = function (v) { return typeof v === 'string' ? v.replace(/\\[(\\/?DW_REVIEW_V1)\\]/gi, '［$1］') : ''; };

  function renderStats() {
    var approved = 0, revise = 0, pins = 0;
    feedback.forEach(function (f) { if (f.status === 'approved') approved++; if (f.status === 'revise') revise++; pins += f.pins.length; });
    var pill = $('statsPill'); if (!pill) return; clear(pill);
    el('span', '', '定稿 ' + approved + ' / ' + feedback.length, pill);
    el('span', '', '需修改 ' + revise, pill);
    el('strong', '', '批注点 ' + pins + ' 个', pill);
  }
  function renderThumbs() {
    var strip = $('thumbStrip'); if (!strip) return; clear(strip);
    RENDERS.forEach(function (r, idx) {
      var fb = feedback[idx], btn = el('button', 'thumb-card' + (idx === activeIdx ? ' active' : ''), undefined, strip);
      btn.type = 'button';
      var wrap = el('div', 'thumb-img-wrap', undefined, btn);
      var img = el('img', '', undefined, wrap); img.src = r.dataUrl; img.alt = r.title;
      el('span', 'thumb-status ' + fb.status, fb.status === 'approved' ? '✓ 定稿' : fb.status === 'revise' ? '✎ 需改' : '待审', wrap);
      if (fb.pins.length > 0) el('span', 'thumb-pins', '#' + fb.pins.length, wrap);
      el('div', 'thumb-title', (idx + 1) + '. ' + r.title, btn);
      btn.addEventListener('click', function () { selectRender(idx); });
    });
  }
  function renderSummaryList() {
    var list = $('summaryList'); if (!list) return; clear(list);
    feedback.forEach(function (fb, idx) {
      var row = el('div', 'summary-row', undefined, list);
      row.addEventListener('click', function () { selectRender(idx); window.scrollTo({ top: 0, behavior: 'smooth' }); });
      el('span', '', (idx + 1) + '. ' + fb.title + (fb.pins.length ? '（' + fb.pins.length + ' 处红点批注）' : ''), row);
      el('span', 'status-chip ' + fb.status, statusLabel(fb.status), row);
    });
  }
  function renderPinsOverlay() {
    var layer = $('pinLayer'), fb = feedback[activeIdx]; if (!layer || !fb) return; clear(layer);
    fb.pins.forEach(function (p, pinIdx) {
      var dot = el('button', 'pin-dot' + (pinIdx === activePinIdx ? ' active' : ''), '#' + (pinIdx + 1), layer);
      dot.type = 'button'; dot.style.left = p.xPct + '%'; dot.style.top = p.yPct + '%'; dot.title = p.note;
      dot.addEventListener('click', function (ev) { ev.stopPropagation(); activePinIdx = pinIdx; renderPinsOverlay(); renderPinList(); });
    });
    if (pendingPin) {
      var d = el('div', 'pin-dot draft', '+', layer); d.style.left = pendingPin.xPct + '%'; d.style.top = pendingPin.yPct + '%';
    }
  }
  function renderPinList() {
    var list = $('pinList'), fb = feedback[activeIdx], pins = fb ? fb.pins : []; if (!list) return; clear(list);
    if ($('stagePinCount')) $('stagePinCount').textContent = pins.length + ' 个批注点';
    if (!pins.length) { el('div', 'empty-pins', '暂无点位批注。轻点上方效果图任意位置即可快速添加红点修改意见。', list); return; }
    pins.forEach(function (p, pinIdx) {
      var item = el('div', 'pin-item' + (pinIdx === activePinIdx ? ' highlight' : ''), undefined, list);
      var left = el('div', 'pin-item-left', undefined, item); left.style.cursor = 'pointer';
      left.addEventListener('click', function () { activePinIdx = pinIdx; renderPinsOverlay(); renderPinList(); });
      el('span', 'pin-badge', '#' + (pinIdx + 1), left);
      var body = el('div', '', undefined, left);
      el('div', 'pin-note-text', p.note, body);
      el('div', 'pin-coord', '坐标：X ' + p.xPct + '% · Y ' + p.yPct + '%', body);
      var del = el('button', 'pin-del', '× 删除', item); del.type = 'button';
      del.addEventListener('click', function () { fb.pins.splice(pinIdx, 1); activePinIdx = -1; refreshAll(); showToast('已删除批注点 #' + (pinIdx + 1)); });
    });
  }
  function closeComposer() { pendingPin = null; if ($('pinComposer')) $('pinComposer').classList.remove('show'); renderPinsOverlay(); }
  function openComposer(xPct, yPct) {
    pendingPin = { xPct: xPct, yPct: yPct };
    var fb = feedback[activeIdx], inp = $('pinNoteInput');
    if ($('composerTitle')) $('composerTitle').textContent = '新增红点批注 #' + (fb ? fb.pins.length + 1 : 1);
    if ($('composerCoord')) $('composerCoord').textContent = 'X ' + xPct + '% · Y ' + yPct + '%';
    if (inp) inp.value = '';
    if ($('pinComposer')) $('pinComposer').classList.add('show');
    renderPinsOverlay(); if (inp) inp.focus();
  }
  function confirmPendingPin() {
    if (!pendingPin) return;
    var inp = $('pinNoteInput'), note = inp && typeof inp.value === 'string' ? inp.value.trim() : '';
    if (!note) { showToast('请输入该红点的具体修改意见'); if (inp) inp.focus(); return; }
    var fb = feedback[activeIdx]; if (!fb) return;
    fb.pins.push({ xPct: clampPct(pendingPin.xPct), yPct: clampPct(pendingPin.yPct), note: note });
    if (fb.status === 'pending') fb.status = 'revise';
    activePinIdx = fb.pins.length - 1; pendingPin = null;
    if ($('pinComposer')) $('pinComposer').classList.remove('show');
    refreshAll(); showToast('✓ 已添加批注点 #' + fb.pins.length);
  }
  function renderStage() {
    var r = RENDERS[activeIdx], fb = feedback[activeIdx]; if (!r || !fb) return;
    if ($('stageIndex')) $('stageIndex').textContent = (activeIdx + 1) + ' / ' + RENDERS.length;
    if ($('stageTitle')) $('stageTitle').textContent = r.title;
    var tag = $('stageTag'); if (tag) { tag.textContent = r.roomTag || ''; tag.style.display = r.roomTag ? 'inline-block' : 'none'; }
    var img = $('stageImg'); if (img) { img.src = r.dataUrl; img.alt = r.title; }
    var note = $('designerNote'); if (note) { note.textContent = r.notes ? '设计师说明：' + r.notes : ''; note.style.display = r.notes ? 'block' : 'none'; }
    if ($('imageComment')) $('imageComment').value = fb.comment || '';
    if ($('btnApprove')) $('btnApprove').classList.toggle('active', fb.status === 'approved');
    if ($('btnRevise')) $('btnRevise').classList.toggle('active', fb.status === 'revise');
    if ($('btnPrev')) $('btnPrev').disabled = activeIdx <= 0;
    if ($('btnNext')) $('btnNext').disabled = activeIdx >= RENDERS.length - 1;
    renderPinsOverlay(); renderPinList();
  }
  function refreshAll() { renderStats(); renderThumbs(); renderStage(); renderSummaryList(); }
  function selectRender(idx) {
    if (idx < 0 || idx >= RENDERS.length) return;
    activeIdx = idx; activePinIdx = -1; pendingPin = null;
    if ($('pinComposer')) $('pinComposer').classList.remove('show');
    refreshAll();
  }
  function buildReceiptObject() {
    var rev = $('reviewerName') ? stripMarkers($('reviewerName').value.trim()) : '';
    var ov = $('overallNote') ? stripMarkers($('overallNote').value.trim()) : '';
    var items = feedback.map(function (fb) {
      var e = {
        index: fb.index, title: stripMarkers(fb.title), status: fb.status,
        pins: fb.pins.map(function (p) { return { xPct: clampPct(p.xPct), yPct: clampPct(p.yPct), note: stripMarkers(p.note) }; })
      };
      if (fb.comment && fb.comment.trim()) e.comment = stripMarkers(fb.comment.trim());
      return e;
    });
    var rec = { version: 1, projectTitle: stripMarkers(DATA.projectTitle || '设计方案审图'), submittedAt: new Date().toISOString(), items: items };
    if (rev) rec.reviewerName = rev;
    if (ov) rec.overallNote = ov;
    return rec;
  }
  function buildReceiptText(rec) {
    var lines = ['【' + stripMarkers(DATA.studioName || '设计事务所') + ' · 业主审图批注回执】', '项目：' + rec.projectTitle];
    if (rec.reviewerName) lines.push('审图人：' + rec.reviewerName);
    rec.items.forEach(function (it, i) {
      lines.push((i + 1) + '. ' + it.title + '：' + statusLabel(it.status) + (it.pins.length ? '，红点批注 ' + it.pins.length + ' 处' : ''));
      it.pins.forEach(function (p, j) { lines.push('   - #' + (j + 1) + ' (' + p.xPct + '%, ' + p.yPct + '%) ' + p.note); });
      if (it.comment) lines.push('   补充：' + it.comment);
    });
    if (rec.overallNote) lines.push('整体意见：' + rec.overallNote);
    lines.push('', '[DW_REVIEW_V1]', JSON.stringify(rec), '[/DW_REVIEW_V1]');
    return lines.join('\\n');
  }
  function fallbackCopy(text) {
    var ta = el('textarea'); ta.value = text; ta.setAttribute('readonly', 'readonly');
    ta.style.cssText = 'position:fixed;top:-9999px;left:-9999px';
    document.body.appendChild(ta); ta.focus(); ta.select();
    try { ta.setSelectionRange(0, text.length); } catch (e) {}
    var ok = false; try { ok = document.execCommand('copy'); } catch (e) {}
    document.body.removeChild(ta); return ok;
  }
  function showReceipt(rec) {
    var text = buildReceiptText(rec);
    if ($('receiptText')) $('receiptText').value = text;
    if ($('receiptPanel')) $('receiptPanel').classList.add('show');
    return text;
  }

  on('pinSurface', 'click', function (ev) {
    var img = $('stageImg'), rect = img && img.getBoundingClientRect();
    if (!rect || rect.width <= 0 || rect.height <= 0) return;
    openComposer(clampPct(((ev.clientX - rect.left) / rect.width) * 100), clampPct(((ev.clientY - rect.top) / rect.height) * 100));
  });
  on('btnConfirmPin', 'click', confirmPendingPin);
  on('btnCancelPin', 'click', closeComposer);
  on('pinNoteInput', 'keydown', function (ev) { if (ev.key === 'Enter') { ev.preventDefault(); confirmPendingPin(); } else if (ev.key === 'Escape') closeComposer(); });
  on('btnApprove', 'click', function () {
    var fb = feedback[activeIdx]; if (!fb) return;
    fb.status = fb.status === 'approved' ? 'pending' : 'approved'; refreshAll();
    showToast(fb.status === 'approved' ? '✓ 已标记为同意此版定稿' : '已恢复为待审阅');
  });
  on('btnRevise', 'click', function () {
    var fb = feedback[activeIdx]; if (!fb) return;
    fb.status = fb.status === 'revise' ? 'pending' : 'revise'; refreshAll();
    showToast(fb.status === 'revise' ? '✎ 已标记为需局部修改，可点击图片放红点批注' : '已恢复为待审阅');
  });
  on('imageComment', 'input', function () { var fb = feedback[activeIdx]; if (fb && $('imageComment')) fb.comment = $('imageComment').value; });
  on('btnPrev', 'click', function () { selectRender(activeIdx - 1); });
  on('btnNext', 'click', function () { selectRender(activeIdx + 1); });
  on('btnCopyReview', 'click', function () {
    var text = showReceipt(buildReceiptObject());
    var fbCopy = function () { showToast(fallbackCopy(text) ? '✓ 已复制审图批注回执，可直接发回微信给设计师' : '已生成回执，请在下方文本框全选复制'); };
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      navigator.clipboard.writeText(text).then(function () { showToast('✓ 已复制审图批注回执，可直接发回微信给设计师'); }, fbCopy);
    } else fbCopy();
  });
  on('btnDownloadJson', 'click', function () {
    var rec = buildReceiptObject(); showReceipt(rec);
    var url = URL.createObjectURL(new Blob([JSON.stringify(rec, null, 2)], { type: 'application/json;charset=utf-8' })), a = el('a');
    a.href = url; a.download = (DATA.projectTitle || '审图批注') + '_审图回执.json';
    document.body.appendChild(a); a.click(); document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
    showToast('✓ 已下载审图回执 (.json)');
  });
  on('btnSelectReceipt', 'click', function () {
    var ta = $('receiptText'); if (!ta) return;
    ta.focus(); ta.select(); try { ta.setSelectionRange(0, ta.value.length); } catch (e) {}
    showToast('已全选回执文本');
  });
  var qtBox = $('quickTags');
  if (qtBox) QUICK_TAGS.forEach(function (tag) {
    var b = el('button', 'qtag', '+ ' + tag, qtBox); b.type = 'button';
    b.addEventListener('click', function () { var inp = $('pinNoteInput'); if (!inp) return; inp.value = inp.value.trim() ? inp.value.trim() + '；' + tag : tag; inp.focus(); });
  });
  refreshAll();
})();
</script>
</body>
</html>`

  const outDir = join(projectDir, 'presentations')
  mkdirSync(outDir, { recursive: true })
  const htmlPath = join(outDir, `业主审图与批注页_${safeFileName(projectTitle, '方案审图批注')}_${buildExportStamp()}.html`)
  writeFileSync(htmlPath, html, 'utf8')
  return { htmlPath, bytes: statSync(htmlPath).size, imageCount: resolvedRenders.length }
}
