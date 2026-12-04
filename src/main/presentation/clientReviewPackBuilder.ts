import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  DEFAULT_STUDIO_BRAND,
  type StudioBrandProfile
} from '../../shared/sop/studioToolkitTypes'
import {
  detectImageMimeFromMagic,
  fetchSafePublicHttpsImage
} from '../security/safeHttpsImageFetch'

const MAX_LOCAL_IMAGE_BYTES = 25 * 1024 * 1024

function escapeHtml(text: string): string {
  return String(text ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
    .replace(/\u2028/g, '&#8232;')
    .replace(/\u2029/g, '&#8233;')
}

function safeJsonForScript(data: unknown): string {
  return JSON.stringify(data)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029')
}

function safeFileName(raw: string): string {
  return (
    (raw || '方案审图批注')
      .replace(/[^\w\u4e00-\u9fa5-]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 32) || '方案审图批注'
  )
}

function readValidatedLocalImage(filePath: string): string | null {
  try {
    if (!existsSync(filePath)) return null
    const st = statSync(filePath)
    if (!st.isFile() || st.size === 0 || st.size > MAX_LOCAL_IMAGE_BYTES) return null
    const buf = readFileSync(filePath)
    if (buf.length === 0) return null
    const mime = detectImageMimeFromMagic(buf)
    if (!mime) return null
    return `data:${mime};base64,${buf.toString('base64')}`
  } catch {
    return null
  }
}

function validateDataUrlImage(raw: string): string | null {
  const match = raw.match(/^data:image\/[a-z0-9+.-]+;base64,([A-Za-z0-9+/=\s]+)$/i)
  if (!match || !match[1]) return null
  try {
    const buf = Buffer.from(match[1].replace(/\s+/g, ''), 'base64')
    if (buf.length === 0 || buf.length > MAX_LOCAL_IMAGE_BYTES) return null
    const mime = detectImageMimeFromMagic(buf)
    if (!mime) return null
    return `data:${mime};base64,${buf.toString('base64')}`
  } catch {
    return null
  }
}

export interface ClientReviewPackOptions {
  resolveProtocolBytes?: (
    u: string
  ) =>
    | Promise<{ bytes: Uint8Array | Buffer; mimeType: string } | null>
    | { bytes: Uint8Array | Buffer; mimeType: string }
    | null
}

async function resolveRenderImageDataUrl(
  rawUrl: string | undefined,
  options?: ClientReviewPackOptions
): Promise<string | null> {
  if (typeof rawUrl !== 'string') return null
  const trimmed = rawUrl.trim()
  if (!trimmed || /[\u0000-\u001f\u007f]/.test(trimmed)) return null

  if (/^data:/i.test(trimmed)) {
    return validateDataUrlImage(trimmed)
  }

  if (/^(?:workbench-asset|wb-asset):\/\//i.test(trimmed)) {
    if (!options?.resolveProtocolBytes) return null
    try {
      const upgraded = trimmed.replace(/\/thumbnail(\?.*)?$/, '/preview$1')
      let fetched = await options.resolveProtocolBytes(upgraded)
      if ((!fetched || fetched.bytes.length === 0) && upgraded !== trimmed) {
        fetched = await options.resolveProtocolBytes(trimmed)
      }
      if (!fetched || fetched.bytes.length === 0) return null
      const buf = Buffer.from(fetched.bytes)
      if (buf.length > MAX_LOCAL_IMAGE_BYTES) return null
      const mime = detectImageMimeFromMagic(buf)
      if (!mime) return null
      return `data:${mime};base64,${buf.toString('base64')}`
    } catch {
      return null
    }
  }

  if (/^file:\/\//i.test(trimmed)) {
    try {
      return readValidatedLocalImage(fileURLToPath(trimmed))
    } catch {
      return null
    }
  }

  if (/^https:\/\//i.test(trimmed)) {
    try {
      const fetched = await fetchSafePublicHttpsImage(trimmed, MAX_LOCAL_IMAGE_BYTES)
      return `data:${fetched.mimeType};base64,${fetched.bytes.toString('base64')}`
    } catch {
      return null
    }
  }

  // Reject http:// and any other non-drive protocol schemes (javascript:, ftp:, etc.)
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed) && !/^[a-zA-Z]:[\\/]/.test(trimmed)) {
    return null
  }

  return readValidatedLocalImage(trimmed)
}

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
  const brand: StudioBrandProfile = {
    ...DEFAULT_STUDIO_BRAND,
    ...(request.brandProfile || {})
  }

  const inputRenders = Array.isArray(request.renders) ? request.renders : []
  const resolvedRenders: Array<{
    index: number
    title: string
    roomTag: string
    notes: string
    dataUrl: string
  }> = []

  for (let i = 0; i < inputRenders.length; i++) {
    const item = inputRenders[i]
    const dataUrl = await resolveRenderImageDataUrl(item?.url, options)
    if (!dataUrl) continue
    resolvedRenders.push({
      index: resolvedRenders.length,
      title: (typeof item?.title === 'string' && item.title.trim()) || `空间效果图 ${resolvedRenders.length + 1}`,
      roomTag: (typeof item?.roomTag === 'string' && item.roomTag.trim()) || '',
      notes: (typeof item?.notes === 'string' && item.notes.trim()) || '',
      dataUrl
    })
  }

  if (resolvedRenders.length === 0) {
    throw new Error('至少需要 1 张有效图片（PNG/JPEG/WebP/GIF）才能生成业主审图与批注页')
  }

  const safeLogo = brand.logoDataUrl ? validateDataUrlImage(brand.logoDataUrl.trim()) || '' : ''
  const isIvory = brand.defaultTheme === 'ivory'

  const payloadJson = safeJsonForScript({
    projectTitle,
    studioName: brand.studioName || DEFAULT_STUDIO_BRAND.studioName,
    leadDesigner: brand.leadDesigner || DEFAULT_STUDIO_BRAND.leadDesigner,
    renders: resolvedRenders,
    quickTags: [
      '把吊灯换成极简长条线灯',
      '整体色温调暖更柔和',
      '柜门材质/配色微调',
      '增加封闭防尘收纳',
      '软装家具款式或尺寸调整'
    ]
  })

  const html = `<!doctype html>
<html lang="zh-CN" data-theme="${isIvory ? 'ivory' : 'obsidian'}">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,viewport-fit=cover" />
<title>${escapeHtml(projectTitle)} · 业主审图与点位批注</title>
<style>
  :root{
    --bg:#0f1014;
    --surface:#181a20;
    --surface-2:#20232b;
    --line:rgba(255,255,255,.11);
    --ink:#f5efe4;
    --ink-2:rgba(245,239,228,.74);
    --ink-3:rgba(245,239,228,.48);
    --brass:#dfb974;
    --brass-deep:#b78c43;
    --brass-soft:rgba(223,185,116,.14);
    --brass-border:rgba(223,185,116,.38);
    --ok:#36b37e;
    --ok-soft:rgba(54,179,126,.16);
    --revise:#ef5350;
    --revise-soft:rgba(239,83,80,.16);
    --shadow:0 14px 36px rgba(0,0,0,.35);
  }
  html[data-theme="ivory"]{
    --bg:#f8f5ef;
    --surface:#ffffff;
    --surface-2:#f2ece1;
    --line:#e5dccf;
    --ink:#1f1d1a;
    --ink-2:#5b5349;
    --ink-3:#8b8175;
    --brass:#a88246;
    --brass-deep:#86632d;
    --brass-soft:rgba(168,130,70,.12);
    --brass-border:rgba(168,130,70,.36);
    --ok:#22865a;
    --ok-soft:rgba(34,134,90,.12);
    --revise:#d13b3b;
    --revise-soft:rgba(209,59,59,.11);
    --shadow:0 10px 28px rgba(46,34,16,.07);
  }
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
  .toast.show{opacity:1;transform:translateX(-50%) translateY(0)}
</style>
</head>
<body>
<div class="toast" id="toast" role="status" aria-live="polite"></div>

<main class="wrap">
  <header class="header">
    <div class="brand">
      ${
        safeLogo
          ? `<img class="brand-logo" src="${escapeHtml(safeLogo)}" alt="${escapeHtml(brand.studioName)}" />`
          : `<div class="brand-badge" aria-hidden="true">${escapeHtml((brand.studioName || '造').slice(0, 1))}</div>`
      }
      <div>
        <div class="studio-name">${escapeHtml(brand.studioName || DEFAULT_STUDIO_BRAND.studioName)}</div>
        <div class="proj-title">${escapeHtml(projectTitle)}</div>
        <div class="meta-line">
          <span>主案：${escapeHtml(brand.leadDesigner || DEFAULT_STUDIO_BRAND.leadDesigner)}</span>
          ${brand.contactPhone ? `<span>电话：${escapeHtml(brand.contactPhone)}</span>` : ''}
          ${brand.wechatId ? `<span>微信：${escapeHtml(brand.wechatId)}</span>` : ''}
          <span>点击图片任意位置即可定点红点批注</span>
        </div>
      </div>
    </div>
    <div class="stats-pill" id="statsPill">正在加载方案...</div>
  </header>

  <div class="thumb-strip" id="thumbStrip"></div>

  <section class="stage-card">
    <div class="stage-head">
      <div class="stage-title-wrap">
        <span class="stage-index" id="stageIndex">1 / 1</span>
        <span class="stage-title" id="stageTitle"></span>
        <span class="stage-tag" id="stageTag" style="display:none"></span>
      </div>
      <div class="nav-btns">
        <button type="button" class="nav-btn" id="btnPrev">← 上一张</button>
        <button type="button" class="nav-btn" id="btnNext">下一张 →</button>
      </div>
    </div>

    <div class="stage-hint">
      <span>✦ 审图提示：直接轻点下方效果图任意细节处，即可放下红色编号批注点并写下修改意见</span>
      <span id="stagePinCount">0 个批注点</span>
    </div>

    <div class="stage-viewport">
      <div class="pin-surface" id="pinSurface">
        <img id="stageImg" alt="" draggable="false" />
        <div id="pinLayer"></div>
      </div>
    </div>

    <div class="pin-composer" id="pinComposer">
      <div class="composer-head">
        <span id="composerTitle">添加修改批注点</span>
        <span id="composerCoord"></span>
      </div>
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

      <div class="pin-list-head">
        <span>本张图点位批注清单</span>
        <span style="font-size:11px;font-weight:400;color:var(--ink-3)">点选编号可高亮对应位置</span>
      </div>
      <div class="pin-list" id="pinList"></div>

      <div class="field-box">
        <label for="imageComment">单张效果图补充说明（选填）</label>
        <input id="imageComment" type="text" maxlength="400" placeholder="例：整体色调非常满意，仅微调局部灯光与抱枕配色即可" />
      </div>
    </div>
  </section>

  <section class="overall-card">
    <div class="pin-list-head"><span>全屋审图总评与进度总览</span></div>
    <div class="overall-grid">
      <div class="field-box">
        <label for="reviewerName">审图人称呼（选填）</label>
        <input id="reviewerName" type="text" maxlength="40" placeholder="例：林女士" />
      </div>
      <div class="field-box">
        <label for="overallNote">全屋整体审图意见（选填）</label>
        <textarea id="overallNote" maxlength="1000" placeholder="可补充整体氛围偏好、优先修改顺序或下次沟通时间..."></textarea>
      </div>
    </div>
    <div class="summary-list" id="summaryList"></div>
  </section>

  <section class="receipt-panel" id="receiptPanel">
    <div class="pin-list-head" style="margin-bottom:8px">
      <span>审图批注回执文本（可直接发送给设计师一键导入工作台）</span>
      <button type="button" class="nav-btn" id="btnSelectReceipt">全选文本</button>
    </div>
    <textarea id="receiptText" readonly></textarea>
  </section>
</main>

<div class="sticky-bar">
  <div class="sticky-inner">
    <button type="button" class="cta-main" id="btnCopyReview">✦ 复制审图批注回执（发回设计师一键导入工作台）</button>
    <button type="button" class="cta-sub" id="btnDownloadJson">下载回执 (.json)</button>
  </div>
</div>

<script id="dw-review-payload" type="application/json">${payloadJson}</script>
<script>
(function () {
  var dataEl = document.getElementById('dw-review-payload');
  var DATA = JSON.parse(dataEl ? dataEl.textContent || '{}' : '{}');
  var RENDERS = Array.isArray(DATA.renders) ? DATA.renders : [];
  var QUICK_TAGS = Array.isArray(DATA.quickTags) ? DATA.quickTags : [];

  var feedback = [];
  for (var i = 0; i < RENDERS.length; i++) {
    feedback.push({
      index: RENDERS[i].index,
      title: RENDERS[i].title,
      status: 'pending',
      comment: '',
      pins: []
    });
  }

  var activeIdx = 0;
  var activePinIdx = -1;
  var pendingPin = null;
  var toastTimer = null;

  function showToast(msg) {
    var el = document.getElementById('toast');
    if (!el) return;
    el.textContent = msg;
    el.classList.add('show');
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(function () {
      el.classList.remove('show');
    }, 2600);
  }

  function clampPct(n) {
    if (typeof n !== 'number' || !isFinite(n)) return 50;
    return Math.round(Math.max(0, Math.min(100, n)) * 10) / 10;
  }

  function clearChildren(node) {
    while (node && node.firstChild) {
      node.removeChild(node.firstChild);
    }
  }

  function statusLabel(st) {
    if (st === 'approved') return '✓ 同意定稿';
    if (st === 'revise') return '✎ 需局部修改';
    return '待审阅';
  }

  function renderStats() {
    var approved = 0;
    var revise = 0;
    var pinTotal = 0;
    for (var i = 0; i < feedback.length; i++) {
      if (feedback[i].status === 'approved') approved++;
      if (feedback[i].status === 'revise') revise++;
      pinTotal += feedback[i].pins.length;
    }
    var pill = document.getElementById('statsPill');
    if (!pill) return;
    clearChildren(pill);
    var s1 = document.createElement('span');
    s1.textContent = '定稿 ' + approved + ' / ' + feedback.length;
    var s2 = document.createElement('span');
    s2.textContent = '需修改 ' + revise;
    var s3 = document.createElement('strong');
    s3.textContent = '批注点 ' + pinTotal + ' 个';
    pill.appendChild(s1);
    pill.appendChild(s2);
    pill.appendChild(s3);
  }

  function renderThumbs() {
    var strip = document.getElementById('thumbStrip');
    if (!strip) return;
    clearChildren(strip);
    for (var i = 0; i < RENDERS.length; i++) {
      (function (idx) {
        var r = RENDERS[idx];
        var fb = feedback[idx];
        var btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'thumb-card' + (idx === activeIdx ? ' active' : '');

        var imgWrap = document.createElement('div');
        imgWrap.className = 'thumb-img-wrap';
        var img = document.createElement('img');
        img.src = r.dataUrl;
        img.alt = r.title;
        imgWrap.appendChild(img);

        var st = document.createElement('span');
        st.className = 'thumb-status ' + fb.status;
        st.textContent = fb.status === 'approved' ? '✓ 定稿' : fb.status === 'revise' ? '✎ 需改' : '待审';
        imgWrap.appendChild(st);

        if (fb.pins.length > 0) {
          var pc = document.createElement('span');
          pc.className = 'thumb-pins';
          pc.textContent = '#' + fb.pins.length;
          imgWrap.appendChild(pc);
        }

        var title = document.createElement('div');
        title.className = 'thumb-title';
        title.textContent = (idx + 1) + '. ' + r.title;

        btn.appendChild(imgWrap);
        btn.appendChild(title);
        btn.addEventListener('click', function () {
          selectRender(idx);
        });
        strip.appendChild(btn);
      })(i);
    }
  }

  function renderSummaryList() {
    var list = document.getElementById('summaryList');
    if (!list) return;
    clearChildren(list);
    for (var i = 0; i < feedback.length; i++) {
      (function (idx) {
        var fb = feedback[idx];
        var row = document.createElement('div');
        row.className = 'summary-row';
        row.addEventListener('click', function () {
          selectRender(idx);
          window.scrollTo({ top: 0, behavior: 'smooth' });
        });

        var left = document.createElement('span');
        left.textContent = (idx + 1) + '. ' + fb.title + (fb.pins.length > 0 ? '（' + fb.pins.length + ' 处红点批注）' : '');

        var badge = document.createElement('span');
        badge.className = 'status-chip ' + fb.status;
        badge.textContent = statusLabel(fb.status);

        row.appendChild(left);
        row.appendChild(badge);
        list.appendChild(row);
      })(i);
    }
  }

  function renderPinsOverlay() {
    var layer = document.getElementById('pinLayer');
    if (!layer) return;
    clearChildren(layer);
    var fb = feedback[activeIdx];
    if (!fb) return;

    for (var i = 0; i < fb.pins.length; i++) {
      (function (pinIdx) {
        var p = fb.pins[pinIdx];
        var dot = document.createElement('button');
        dot.type = 'button';
        dot.className = 'pin-dot' + (pinIdx === activePinIdx ? ' active' : '');
        dot.style.left = p.xPct + '%';
        dot.style.top = p.yPct + '%';
        dot.textContent = '#' + (pinIdx + 1);
        dot.title = p.note;
        dot.addEventListener('click', function (ev) {
          ev.stopPropagation();
          activePinIdx = pinIdx;
          renderPinsOverlay();
          renderPinList();
        });
        layer.appendChild(dot);
      })(i);
    }

    if (pendingPin) {
      var draft = document.createElement('div');
      draft.className = 'pin-dot draft';
      draft.style.left = pendingPin.xPct + '%';
      draft.style.top = pendingPin.yPct + '%';
      draft.textContent = '+';
      layer.appendChild(draft);
    }
  }

  function renderPinList() {
    var list = document.getElementById('pinList');
    var countEl = document.getElementById('stagePinCount');
    if (!list) return;
    clearChildren(list);
    var fb = feedback[activeIdx];
    var pins = fb ? fb.pins : [];
    if (countEl) countEl.textContent = pins.length + ' 个批注点';

    if (pins.length === 0) {
      var empty = document.createElement('div');
      empty.className = 'empty-pins';
      empty.textContent = '暂无点位批注。轻点上方效果图任意位置即可快速添加红点修改意见。';
      list.appendChild(empty);
      return;
    }

    for (var i = 0; i < pins.length; i++) {
      (function (pinIdx) {
        var p = pins[pinIdx];
        var item = document.createElement('div');
        item.className = 'pin-item' + (pinIdx === activePinIdx ? ' highlight' : '');

        var left = document.createElement('div');
        left.className = 'pin-item-left';
        left.style.cursor = 'pointer';
        left.addEventListener('click', function () {
          activePinIdx = pinIdx;
          renderPinsOverlay();
          renderPinList();
        });

        var badge = document.createElement('span');
        badge.className = 'pin-badge';
        badge.textContent = '#' + (pinIdx + 1);

        var body = document.createElement('div');
        var note = document.createElement('div');
        note.className = 'pin-note-text';
        note.textContent = p.note;
        var coord = document.createElement('div');
        coord.className = 'pin-coord';
        coord.textContent = '坐标：X ' + p.xPct + '% · Y ' + p.yPct + '%';
        body.appendChild(note);
        body.appendChild(coord);

        left.appendChild(badge);
        left.appendChild(body);

        var del = document.createElement('button');
        del.type = 'button';
        del.className = 'pin-del';
        del.textContent = '× 删除';
        del.addEventListener('click', function () {
          fb.pins.splice(pinIdx, 1);
          activePinIdx = -1;
          refreshAll();
          showToast('已删除批注点 #' + (pinIdx + 1));
        });

        item.appendChild(left);
        item.appendChild(del);
        list.appendChild(item);
      })(i);
    }
  }

  function closeComposer() {
    pendingPin = null;
    var comp = document.getElementById('pinComposer');
    if (comp) comp.classList.remove('show');
    renderPinsOverlay();
  }

  function openComposer(xPct, yPct) {
    pendingPin = { xPct: xPct, yPct: yPct };
    var comp = document.getElementById('pinComposer');
    var titleEl = document.getElementById('composerTitle');
    var coordEl = document.getElementById('composerCoord');
    var inp = document.getElementById('pinNoteInput');
    var fb = feedback[activeIdx];
    var nextNum = fb ? fb.pins.length + 1 : 1;
    if (titleEl) titleEl.textContent = '新增红点批注 #' + nextNum;
    if (coordEl) coordEl.textContent = 'X ' + xPct + '% · Y ' + yPct + '%';
    if (inp) inp.value = '';
    if (comp) comp.classList.add('show');
    renderPinsOverlay();
    if (inp) inp.focus();
  }

  function confirmPendingPin() {
    if (!pendingPin) return;
    var inp = document.getElementById('pinNoteInput');
    var note = inp && typeof inp.value === 'string' ? inp.value.trim() : '';
    if (!note) {
      showToast('请输入该红点的具体修改意见');
      if (inp) inp.focus();
      return;
    }
    var fb = feedback[activeIdx];
    if (!fb) return;
    fb.pins.push({
      xPct: clampPct(pendingPin.xPct),
      yPct: clampPct(pendingPin.yPct),
      note: note
    });
    if (fb.status === 'pending') {
      fb.status = 'revise';
    }
    activePinIdx = fb.pins.length - 1;
    pendingPin = null;
    var comp = document.getElementById('pinComposer');
    if (comp) comp.classList.remove('show');
    refreshAll();
    showToast('✓ 已添加批注点 #' + fb.pins.length);
  }

  function renderQuickTags() {
    var box = document.getElementById('quickTags');
    if (!box) return;
    clearChildren(box);
    for (var i = 0; i < QUICK_TAGS.length; i++) {
      (function (tag) {
        var btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'qtag';
        btn.textContent = '+ ' + tag;
        btn.addEventListener('click', function () {
          var inp = document.getElementById('pinNoteInput');
          if (!inp) return;
          inp.value = inp.value.trim() ? inp.value.trim() + '；' + tag : tag;
          inp.focus();
        });
        box.appendChild(btn);
      })(QUICK_TAGS[i]);
    }
  }

  function renderStage() {
    var r = RENDERS[activeIdx];
    var fb = feedback[activeIdx];
    if (!r || !fb) return;

    var idxEl = document.getElementById('stageIndex');
    var titleEl = document.getElementById('stageTitle');
    var tagEl = document.getElementById('stageTag');
    var imgEl = document.getElementById('stageImg');
    var noteEl = document.getElementById('designerNote');
    var commentEl = document.getElementById('imageComment');
    var btnApprove = document.getElementById('btnApprove');
    var btnRevise = document.getElementById('btnRevise');
    var btnPrev = document.getElementById('btnPrev');
    var btnNext = document.getElementById('btnNext');

    if (idxEl) idxEl.textContent = (activeIdx + 1) + ' / ' + RENDERS.length;
    if (titleEl) titleEl.textContent = r.title;
    if (tagEl) {
      if (r.roomTag) {
        tagEl.textContent = r.roomTag;
        tagEl.style.display = 'inline-block';
      } else {
        tagEl.style.display = 'none';
      }
    }
    if (imgEl) {
      imgEl.src = r.dataUrl;
      imgEl.alt = r.title;
    }
    if (noteEl) {
      if (r.notes) {
        noteEl.textContent = '设计师说明：' + r.notes;
        noteEl.style.display = 'block';
      } else {
        noteEl.style.display = 'none';
      }
    }
    if (commentEl) commentEl.value = fb.comment || '';
    if (btnApprove) btnApprove.classList.toggle('active', fb.status === 'approved');
    if (btnRevise) btnRevise.classList.toggle('active', fb.status === 'revise');
    if (btnPrev) btnPrev.disabled = activeIdx <= 0;
    if (btnNext) btnNext.disabled = activeIdx >= RENDERS.length - 1;

    renderPinsOverlay();
    renderPinList();
  }

  function refreshAll() {
    renderStats();
    renderThumbs();
    renderStage();
    renderSummaryList();
  }

  function selectRender(idx) {
    if (idx < 0 || idx >= RENDERS.length) return;
    activeIdx = idx;
    activePinIdx = -1;
    pendingPin = null;
    var comp = document.getElementById('pinComposer');
    if (comp) comp.classList.remove('show');
    refreshAll();
  }

  function buildReviewReceiptObject() {
    var reviewerEl = document.getElementById('reviewerName');
    var overallEl = document.getElementById('overallNote');
    var reviewerName = reviewerEl && typeof reviewerEl.value === 'string' ? reviewerEl.value.trim() : '';
    var overallNote = overallEl && typeof overallEl.value === 'string' ? overallEl.value.trim() : '';

    var items = [];
    for (var i = 0; i < feedback.length; i++) {
      var fb = feedback[i];
      var cleanPins = [];
      for (var j = 0; j < fb.pins.length; j++) {
        cleanPins.push({
          xPct: clampPct(fb.pins[j].xPct),
          yPct: clampPct(fb.pins[j].yPct),
          note: fb.pins[j].note
        });
      }
      var entry = {
        index: fb.index,
        title: fb.title,
        status: fb.status,
        pins: cleanPins
      };
      if (fb.comment && fb.comment.trim()) {
        entry.comment = fb.comment.trim();
      }
      items.push(entry);
    }

    var receipt = {
      version: 1,
      projectTitle: DATA.projectTitle || '设计方案审图',
      submittedAt: new Date().toISOString(),
      items: items
    };
    if (reviewerName) receipt.reviewerName = reviewerName;
    if (overallNote) receipt.overallNote = overallNote;
    return receipt;
  }

  function buildReceiptCopyText(receipt) {
    var lines = [];
    lines.push('【' + (DATA.studioName || '设计事务所') + ' · 业主审图批注回执】');
    lines.push('项目：' + receipt.projectTitle);
    if (receipt.reviewerName) lines.push('审图人：' + receipt.reviewerName);
    for (var i = 0; i < receipt.items.length; i++) {
      var it = receipt.items[i];
      var pinDesc = it.pins.length > 0 ? '，红点批注 ' + it.pins.length + ' 处' : '';
      lines.push((i + 1) + '. ' + it.title + '：' + statusLabel(it.status) + pinDesc);
      for (var j = 0; j < it.pins.length; j++) {
        lines.push('   - #' + (j + 1) + ' (' + it.pins[j].xPct + '%, ' + it.pins[j].yPct + '%) ' + it.pins[j].note);
      }
      if (it.comment) lines.push('   补充：' + it.comment);
    }
    if (receipt.overallNote) lines.push('整体意见：' + receipt.overallNote);
    lines.push('');
    lines.push('[DW_REVIEW_V1]');
    lines.push(JSON.stringify(receipt));
    lines.push('[/DW_REVIEW_V1]');
    return lines.join('\\n');
  }

  function fallbackCopy(text) {
    var ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', 'readonly');
    ta.style.position = 'fixed';
    ta.style.top = '-9999px';
    ta.style.left = '-9999px';
    document.body.appendChild(ta);
    ta.focus();
    ta.select();
    try { ta.setSelectionRange(0, text.length); } catch (e) {}
    var ok = false;
    try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
    document.body.removeChild(ta);
    return ok;
  }

  var surface = document.getElementById('pinSurface');
  if (surface) {
    surface.addEventListener('click', function (ev) {
      var img = document.getElementById('stageImg');
      if (!img) return;
      var rect = img.getBoundingClientRect();
      if (!rect || rect.width <= 0 || rect.height <= 0) return;
      var xPct = clampPct(((ev.clientX - rect.left) / rect.width) * 100);
      var yPct = clampPct(((ev.clientY - rect.top) / rect.height) * 100);
      openComposer(xPct, yPct);
    });
  }

  var btnConfirmPin = document.getElementById('btnConfirmPin');
  if (btnConfirmPin) btnConfirmPin.addEventListener('click', confirmPendingPin);

  var btnCancelPin = document.getElementById('btnCancelPin');
  if (btnCancelPin) btnCancelPin.addEventListener('click', closeComposer);

  var pinInput = document.getElementById('pinNoteInput');
  if (pinInput) {
    pinInput.addEventListener('keydown', function (ev) {
      if (ev.key === 'Enter') {
        ev.preventDefault();
        confirmPendingPin();
      } else if (ev.key === 'Escape') {
        closeComposer();
      }
    });
  }

  var btnApprove = document.getElementById('btnApprove');
  if (btnApprove) {
    btnApprove.addEventListener('click', function () {
      var fb = feedback[activeIdx];
      if (!fb) return;
      fb.status = fb.status === 'approved' ? 'pending' : 'approved';
      refreshAll();
      showToast(fb.status === 'approved' ? '✓ 已标记为同意此版定稿' : '已恢复为待审阅');
    });
  }

  var btnRevise = document.getElementById('btnRevise');
  if (btnRevise) {
    btnRevise.addEventListener('click', function () {
      var fb = feedback[activeIdx];
      if (!fb) return;
      fb.status = fb.status === 'revise' ? 'pending' : 'revise';
      refreshAll();
      showToast(fb.status === 'revise' ? '✎ 已标记为需局部修改，可点击图片放红点批注' : '已恢复为待审阅');
    });
  }

  var imgComment = document.getElementById('imageComment');
  if (imgComment) {
    imgComment.addEventListener('input', function () {
      var fb = feedback[activeIdx];
      if (fb) fb.comment = imgComment.value;
    });
  }

  var btnPrev = document.getElementById('btnPrev');
  if (btnPrev) btnPrev.addEventListener('click', function () { selectRender(activeIdx - 1); });

  var btnNext = document.getElementById('btnNext');
  if (btnNext) btnNext.addEventListener('click', function () { selectRender(activeIdx + 1); });

  var btnCopyReview = document.getElementById('btnCopyReview');
  if (btnCopyReview) {
    btnCopyReview.addEventListener('click', function () {
      var receipt = buildReviewReceiptObject();
      var text = buildReceiptCopyText(receipt);
      var panel = document.getElementById('receiptPanel');
      var ta = document.getElementById('receiptText');
      if (ta) ta.value = text;
      if (panel) panel.classList.add('show');

      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        navigator.clipboard.writeText(text).then(
          function () { showToast('✓ 已复制审图批注回执，可直接发回微信给设计师'); },
          function () {
            var ok = fallbackCopy(text);
            showToast(ok ? '✓ 已复制审图批注回执' : '已生成回执，请在下方文本框全选复制');
          }
        );
      } else {
        var ok = fallbackCopy(text);
        showToast(ok ? '✓ 已复制审图批注回执，可直接发回微信给设计师' : '已生成回执，请在下方文本框全选复制');
      }
    });
  }

  var btnDownloadJson = document.getElementById('btnDownloadJson');
  if (btnDownloadJson) {
    btnDownloadJson.addEventListener('click', function () {
      var receipt = buildReviewReceiptObject();
      var text = buildReceiptCopyText(receipt);
      var panel = document.getElementById('receiptPanel');
      var ta = document.getElementById('receiptText');
      if (ta) ta.value = text;
      if (panel) panel.classList.add('show');

      var jsonStr = JSON.stringify(receipt, null, 2);
      var blob = new Blob([jsonStr], { type: 'application/json;charset=utf-8' });
      var url = URL.createObjectURL(blob);
      var a = document.createElement('a');
      a.href = url;
      a.download = (DATA.projectTitle || '审图批注') + '_审图回执.json';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
      showToast('✓ 已下载审图回执 (.json)');
    });
  }

  var btnSelectReceipt = document.getElementById('btnSelectReceipt');
  if (btnSelectReceipt) {
    btnSelectReceipt.addEventListener('click', function () {
      var ta = document.getElementById('receiptText');
      if (!ta) return;
      ta.focus();
      ta.select();
      try { ta.setSelectionRange(0, ta.value.length); } catch (e) {}
      showToast('已全选回执文本');
    });
  }

  renderQuickTags();
  refreshAll();
})();
</script>
</body>
</html>`

  const outDir = join(projectDir, 'presentations')
  mkdirSync(outDir, { recursive: true })
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)
  const rand = Math.random().toString(36).slice(2, 6).padEnd(4, '0')
  const htmlPath = join(outDir, `业主审图与批注页_${safeFileName(projectTitle)}_${stamp}_${rand}.html`)
  writeFileSync(htmlPath, html, 'utf8')

  return {
    htmlPath,
    bytes: statSync(htmlPath).size,
    imageCount: resolvedRenders.length
  }
}
