import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { PanoramaTourExportRequest, PanoramaTourExportResult } from '../../shared/bridgeApi'
import { DEFAULT_STUDIO_BRAND, type StudioBrandProfile } from '../../shared/sop/studioToolkitTypes'
import { detectImageMimeFromMagic, fetchSafePublicHttpsImage } from '../security/safeHttpsImageFetch'

function safeFileName(raw: string): string {
  return (
    (raw || '720全景漫游展厅')
      .replace(/[^\w\u4e00-\u9fa5-]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 32) || '720全景漫游展厅'
  )
}

function escapeHtml(s: string): string {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
    .replace(/\u2028/g, '&#8232;')
    .replace(/\u2029/g, '&#8233;')
}

function validateBrandLogoDataUrl(raw?: string): string {
  if (typeof raw !== 'string') return ''
  const trimmed = raw.trim()
  const match = trimmed.match(/^data:image\/[a-z0-9+.-]+;base64,([A-Za-z0-9+/=\s]+)$/i)
  if (!match || !match[1]) return ''
  try {
    const buf = Buffer.from(match[1].replace(/\s+/g, ''), 'base64')
    if (buf.length === 0 || buf.length > 5 * 1024 * 1024) return ''
    const mime = detectImageMimeFromMagic(buf)
    if (!mime) return ''
    return `data:${mime};base64,${buf.toString('base64')}`
  } catch {
    return ''
  }
}

function readLocalImageFile(localPath: string): string | null {
  try {
    if (!existsSync(localPath) || !statSync(localPath).isFile()) return null
    const buf = readFileSync(localPath)
    if (buf.length === 0) return null
    const mime = detectImageMimeFromMagic(buf)
    if (!mime) return null
    return `data:${mime};base64,${buf.toString('base64')}`
  } catch {
    return null
  }
}

async function resolveImageDataUrl(
  rawUrl: string,
  resolveProtocolBytes?: (url: string) => Promise<{ bytes: Uint8Array; mimeType: string } | null>
): Promise<string | null> {
  const src = typeof rawUrl === 'string' ? rawUrl.trim() : ''
  if (!src) return null
  if (/^data:image\//i.test(src)) return src
  if (/^file:\/\//i.test(src)) {
    try {
      return readLocalImageFile(fileURLToPath(src))
    } catch {
      return null
    }
  }
  if (/^https:\/\//i.test(src)) {
    try {
      const fetched = await fetchSafePublicHttpsImage(src)
      return `data:${fetched.mimeType};base64,${fetched.bytes.toString('base64')}`
    } catch {
      return null
    }
  }
  if (/^http:\/\//i.test(src)) {
    return null
  }
  if (resolveProtocolBytes && /^[a-z0-9-]+:\/\//i.test(src)) {
    try {
      const upgraded = src.replace(/\/thumbnail(\?.*)?$/, '/preview$1')
      let fetched = await resolveProtocolBytes(upgraded)
      if ((!fetched || fetched.bytes.length === 0) && upgraded !== src) {
        fetched = await resolveProtocolBytes(src)
      }
      if (fetched && fetched.bytes.length > 0) {
        const buf = Buffer.from(fetched.bytes)
        const mime = detectImageMimeFromMagic(buf)
        if (!mime) return null
        return `data:${mime};base64,${buf.toString('base64')}`
      }
    } catch {
      return null
    }
    return null
  }
  return readLocalImageFile(src)
}

/**
 * 导出零外链、零服务器、单文件离线可分享的「720° VR 交互式看房展厅 (.html)」
 * - 自动识别 2:1 全景图（真 360°×180° 球面 WebGL 自由拖拽旋转）与 16:9 建筑效果图（沉浸式广角弧幕环视投影）
 * - WebGL 不可用时自动优雅降级为 2D 平移/缩放看房舞台，房间缩略条与户型雷达热点全部正常工作
 * - 内置右下角户型雷达小地图与可点击房间热点跳转、自动巡航、滚轮缩放、手机触控拖拽、全屏演示
 */
export async function exportOfflinePanoramaTour(
  request: PanoramaTourExportRequest,
  projectDir: string,
  options?: {
    resolveProtocolBytes?: (url: string) => Promise<{ bytes: Uint8Array; mimeType: string } | null>
  }
): Promise<PanoramaTourExportResult> {
  const scenes: Array<{
    id: string
    name: string
    subtitle: string
    x: number
    y: number
    dataUrl: string
  }> = []

  const inputScenes = Array.isArray(request.scenes) ? request.scenes : []
  const totalInput = Math.max(1, inputScenes.length)
  for (let i = 0; i < inputScenes.length; i++) {
    const sc = inputScenes[i]
    const dataUrl = await resolveImageDataUrl(sc?.url || '', options?.resolveProtocolBytes)
    if (!dataUrl) continue
    const fallbackX = 0.2 + (0.6 * i) / Math.max(1, totalInput - 1)
    const fallbackY = i % 2 === 0 ? 0.36 : 0.64
    scenes.push({
      id: (typeof sc?.id === 'string' && sc.id) || `room_${i + 1}`,
      name: (typeof sc?.name === 'string' && sc.name) || `空间视角 ${i + 1}`,
      subtitle: (typeof sc?.subtitle === 'string' && sc.subtitle) || '按住鼠标或手指自由环视 · 滚轮缩放细节',
      x: typeof sc.x === 'number' && Number.isFinite(sc.x) ? Math.max(0.04, Math.min(0.96, sc.x)) : fallbackX,
      y: typeof sc.y === 'number' && Number.isFinite(sc.y) ? Math.max(0.04, Math.min(0.96, sc.y)) : fallbackY,
      dataUrl
    })
  }

  if (scenes.length === 0) {
    throw new Error('至少需要 1 张有效效果图或全景图才能生成 720° VR 看房展厅')
  }

  const floorplanDataUrl = request.floorplanUrl
    ? await resolveImageDataUrl(request.floorplanUrl, options?.resolveProtocolBytes)
    : null

  const title = request.projectTitle?.trim() || '全屋 720° VR 交互看房展厅'
  const brand: StudioBrandProfile = {
    ...DEFAULT_STUDIO_BRAND,
    ...(request.brandProfile || {})
  }
  const studioName = brand.studioName?.trim() || DEFAULT_STUDIO_BRAND.studioName
  const leadDesigner = brand.leadDesigner?.trim() || DEFAULT_STUDIO_BRAND.leadDesigner
  const contactPhone = brand.contactPhone?.trim() || ''
  const wechatId = brand.wechatId?.trim() || ''
  const safeLogo = validateBrandLogoDataUrl(brand.logoDataUrl)
  const studioMetaLine = [
    studioName,
    leadDesigner ? `主案：${leadDesigner}` : ''
  ]
    .filter(Boolean)
    .join(' · ')
  const watermarkLine = [
    studioName,
    leadDesigner ? `主案 ${leadDesigner}` : '',
    contactPhone ? `Tel ${contactPhone}` : '',
    wechatId ? `微信 ${wechatId}` : ''
  ]
    .filter(Boolean)
    .join(' · ')

  const payloadJson = JSON.stringify({ title, floorplanDataUrl, scenes })
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029')

  const html = `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no" />
<title>${escapeHtml(title)} · ${escapeHtml(studioName)} · 720° VR 看房展厅</title>
<style>
  *{box-sizing:border-box;margin:0;padding:0;-webkit-user-select:none;user-select:none}
  html,body{width:100%;height:100%;overflow:hidden;background:#0d0e12;color:#f5efe4;font-family:-apple-system,BlinkMacSystemFont,'PingFang SC','Microsoft YaHei',sans-serif}
  #stage{position:fixed;inset:0;width:100%;height:100%;cursor:grab;touch-action:none}
  #stage:active{cursor:grabbing}
  #stage2d{position:fixed;inset:0;width:100%;height:100%;overflow:hidden;background:#0d0e12;display:none;align-items:center;justify-content:center;cursor:grab;touch-action:none}
  #stage2d:active{cursor:grabbing}
  #stage2dImg{max-width:none;max-height:none;width:100%;height:100%;object-fit:contain;transform-origin:center center;will-change:transform;pointer-events:none}
  .error-banner{position:fixed;top:84px;left:50%;transform:translateX(-50%);padding:10px 16px;border-radius:10px;background:rgba(127,29,29,.88);border:1px solid rgba(248,113,113,.55);color:#fee2e2;font-size:12px;z-index:30;display:none;max-width:85vw;text-align:center;backdrop-filter:blur(8px)}
  .hud-top{position:fixed;top:18px;left:20px;right:20px;display:flex;align-items:center;justify-content:space-between;pointer-events:none;z-index:20}
  .brand-pill{pointer-events:auto;display:flex;align-items:center;gap:12px;padding:10px 16px;border-radius:14px;background:rgba(13,15,20,.76);border:1px solid rgba(226,192,120,.34);backdrop-filter:blur(12px)}
  .brand-logo{width:34px;height:34px;object-fit:contain;border-radius:7px;background:rgba(255,255,255,.06);padding:2px;flex-shrink:0}
  .bar{width:3px;height:28px;border-radius:2px;background:#e2c078;flex-shrink:0}
  .brand-studio{font-size:10.5px;font-weight:600;color:#e2c078;letter-spacing:.6px;margin-bottom:2px}
  .brand-title{font-size:15px;font-weight:600;letter-spacing:.8px}
  .brand-sub{font-size:11px;color:rgba(245,239,228,.65);margin-top:2px}
  .brand-watermark{position:fixed;top:72px;right:20px;padding:5px 11px;border-radius:999px;background:rgba(13,15,20,.68);border:1px solid rgba(226,192,120,.26);font-size:11px;color:rgba(245,239,228,.78);backdrop-filter:blur(8px);pointer-events:none;z-index:20;max-width:52vw;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  .ctrl-group{pointer-events:auto;display:flex;align-items:center;gap:8px}
  .btn{padding:8px 13px;border-radius:10px;background:rgba(13,15,20,.78);border:1px solid rgba(255,255,255,.14);color:#f5efe4;font-size:12px;cursor:pointer;backdrop-filter:blur(10px);transition:.18s}
  .btn:hover{border-color:rgba(226,192,120,.65);color:#f6dfaa}
  .btn.active{background:linear-gradient(135deg,#e9c983,#c69a47);color:#121317;font-weight:600;border-color:transparent}
  .hud-bottom{position:fixed;left:20px;right:20px;bottom:20px;display:flex;align-items:flex-end;justify-content:space-between;gap:16px;pointer-events:none;z-index:20}
  .room-strip{pointer-events:auto;display:flex;gap:8px;overflow-x:auto;max-width:calc(100vw - 280px);padding:8px;border-radius:14px;background:rgba(13,15,20,.76);border:1px solid rgba(255,255,255,.12);backdrop-filter:blur(12px)}
  .room-chip{position:relative;flex:0 0 112px;height:68px;border-radius:9px;overflow:hidden;border:2px solid transparent;cursor:pointer;transition:.2s}
  .room-chip.active{border-color:#e2c078;box-shadow:0 0 14px rgba(226,192,120,.45)}
  .room-chip img{width:100%;height:100%;object-fit:cover;display:block}
  .room-chip span{position:absolute;inset:auto 0 0 0;padding:3px 6px;background:linear-gradient(transparent,rgba(0,0,0,.85));font-size:10px;color:#fff;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  .minimap{pointer-events:auto;width:214px;border-radius:14px;background:rgba(13,15,20,.82);border:1px solid rgba(226,192,120,.35);backdrop-filter:blur(12px);overflow:hidden}
  .minimap-head{padding:8px 12px;font-size:11px;font-weight:600;color:#f3d99d;display:flex;justify-content:space-between;border-bottom:1px solid rgba(255,255,255,.08)}
  .minimap-body{position:relative;height:156px;background:#0a0b0e}
  .minimap-body img{width:100%;height:100%;object-fit:contain;opacity:.85}
  .hotspot{position:absolute;width:22px;height:22px;border-radius:50%;transform:translate(-50%,-50%);background:rgba(15,17,22,.88);border:2px solid #e2c078;color:#f7e2b2;font-size:10px;font-weight:700;display:flex;align-items:center;justify-content:center;cursor:pointer;transition:.2s}
  .hotspot.active{background:#ef4444;border-color:#fff;color:#fff;box-shadow:0 0 0 6px rgba(239,68,68,.32);transform:translate(-50%,-50%) scale(1.16)}
  .mode-badge{position:fixed;bottom:106px;left:20px;padding:5px 11px;border-radius:999px;background:rgba(13,15,20,.72);border:1px solid rgba(255,255,255,.12);font-size:11px;color:rgba(245,239,228,.78);pointer-events:none;z-index:20}
  @media(max-width:720px){.minimap{display:none}.room-strip{max-width:100%}.brand-watermark{display:none}}
</style>
</head>
<body>
<canvas id="stage"></canvas>
<div id="stage2d"><img id="stage2dImg" alt="" draggable="false" /></div>
<div class="error-banner" id="errorBanner" role="alert"></div>

<div class="hud-top">
  <div class="brand-pill">
    ${safeLogo ? `<img class="brand-logo" src="${safeLogo}" alt="${escapeHtml(studioName)}" />` : '<div class="bar"></div>'}
    <div>
      <div class="brand-studio">${escapeHtml(studioMetaLine)}</div>
      <div class="brand-title" id="projTitle">${escapeHtml(title)}</div>
      <div class="brand-sub" id="roomSubtitle">720° 沉浸式看房 · 拖拽环视 / 滚轮缩放</div>
    </div>
  </div>
  <div class="ctrl-group">
    <button class="btn active" id="btnAuto">自动环视</button>
    <button class="btn" id="btnReset">复位视角</button>
    <button class="btn" id="btnFull">全屏</button>
  </div>
</div>

<div class="brand-watermark">${escapeHtml(watermarkLine)}</div>
<div class="mode-badge" id="modeBadge">载入空间全景...</div>

<div class="hud-bottom">
  <div class="room-strip" id="roomStrip"></div>
  <div class="minimap" id="minimapBox">
    <div class="minimap-head"><span>户型雷达跳转</span><span id="roomCount"></span></div>
    <div class="minimap-body" id="minimapBody"></div>
  </div>
</div>

<script>
const TOUR = ${payloadJson};
const canvas = document.getElementById('stage');
const stage2d = document.getElementById('stage2d');
const stage2dImg = document.getElementById('stage2dImg');
const errorBanner = document.getElementById('errorBanner');
const roomStrip = document.getElementById('roomStrip');
const minimapBody = document.getElementById('minimapBody');
const roomSubtitle = document.getElementById('roomSubtitle');
const modeBadge = document.getElementById('modeBadge');
const btnAuto = document.getElementById('btnAuto');
document.getElementById('roomCount').textContent = TOUR.scenes.length + ' 视角';

let activeIdx = 0;
let autoSpin = true;
let yaw = 0, pitch = 0, fov = 68;
let targetYaw = 0, targetPitch = 0, targetFov = 68;
let panX = 0, panY = 0, zoom = 1;
let targetPanX = 0, targetPanY = 0, targetZoom = 1;
let is360 = false;
let imgRatio = 16/9;
let dragging = false, lastX = 0, lastY = 0;

const vsSrc = \`
attribute vec2 aPos;
varying vec2 vUv;
void main(){ vUv = aPos * 0.5 + 0.5; gl_Position = vec4(aPos, 0.0, 1.0); }
\`;
const fsSrc = \`
precision highp float;
varying vec2 vUv;
uniform sampler2D uTex;
uniform float uYaw;
uniform float uPitch;
uniform float uFov;
uniform float uAspect;
uniform float uIs360;
uniform float uImgAspect;
const float PI = 3.14159265359;

void main(){
  vec2 ndc = vUv * 2.0 - 1.0;
  float tanHalf = tan(radians(uFov) * 0.5);
  vec3 dir = normalize(vec3(ndc.x * uAspect * tanHalf, ndc.y * tanHalf, 1.0));

  float cp = cos(uPitch), sp = sin(uPitch);
  dir = vec3(dir.x, dir.y * cp - dir.z * sp, dir.y * sp + dir.z * cp);
  float cy = cos(uYaw), sy = sin(uYaw);
  dir = vec3(dir.x * cy + dir.z * sy, dir.y, -dir.x * sy + dir.z * cy);

  float lon = atan(dir.x, dir.z);
  float lat = asin(clamp(dir.y, -1.0, 1.0));

  vec2 uv;
  if (uIs360 > 0.5) {
    uv = vec2(lon / (2.0 * PI) + 0.5, 0.5 - lat / PI);
  } else {
    float spanH = radians(108.0);
    float spanV = spanH / max(1.1, uImgAspect);
    uv = vec2(lon / spanH + 0.5, 0.5 - lat / spanV);
  }
  vec2 clamped = clamp(uv, 0.002, 0.998);
  vec4 col = texture2D(uTex, clamped);
  if (uIs360 < 0.5 && (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0)) {
    float edge = max(max(-uv.x, uv.x - 1.0), max(-uv.y, uv.y - 1.0));
    col.rgb *= max(0.18, 1.0 - edge * 4.5);
  }
  gl_FragColor = col;
}
\`;

function initWebGL() {
  let gl = null;
  try {
    gl = canvas.getContext('webgl', { antialias: true }) || canvas.getContext('experimental-webgl', { antialias: true });
  } catch {
    return null;
  }
  if (!gl) return null;

  function compile(type, src) {
    const s = gl.createShader(type);
    if (!s) return null;
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
      gl.deleteShader(s);
      return null;
    }
    return s;
  }

  const vs = compile(gl.VERTEX_SHADER, vsSrc);
  const fs = compile(gl.FRAGMENT_SHADER, fsSrc);
  if (!vs || !fs) return null;
  const prog = gl.createProgram();
  if (!prog) return null;
  gl.attachShader(prog, vs);
  gl.attachShader(prog, fs);
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
    gl.deleteProgram(prog);
    return null;
  }
  gl.useProgram(prog);

  const buf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1,-1, 1,-1, -1,1, 1,1]), gl.STATIC_DRAW);
  const aPos = gl.getAttribLocation(prog, 'aPos');
  gl.enableVertexAttribArray(aPos);
  gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);

  const tex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);

  const rawMax = gl.getParameter(gl.MAX_TEXTURE_SIZE);
  const maxTexSize = (typeof rawMax === 'number' && rawMax > 0) ? rawMax : 4096;

  return {
    gl,
    tex,
    maxTexSize,
    uYaw: gl.getUniformLocation(prog, 'uYaw'),
    uPitch: gl.getUniformLocation(prog, 'uPitch'),
    uFov: gl.getUniformLocation(prog, 'uFov'),
    uAspect: gl.getUniformLocation(prog, 'uAspect'),
    uIs360: gl.getUniformLocation(prog, 'uIs360'),
    uImgAspect: gl.getUniformLocation(prog, 'uImgAspect')
  };
}

const webgl = initWebGL();
const useFallback2d = !webgl;

if (useFallback2d) {
  canvas.style.display = 'none';
  stage2d.style.display = 'flex';
}

function resize() {
  if (!webgl) return;
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  canvas.width = Math.floor(window.innerWidth * dpr);
  canvas.height = Math.floor(window.innerHeight * dpr);
  webgl.gl.viewport(0, 0, canvas.width, canvas.height);
}
window.addEventListener('resize', resize);
resize();

// 渲染底部缩略条与右下角户型雷达热点（纯 DOM 构造，零 innerHTML XSS 风险）
if (TOUR.floorplanDataUrl) {
  const fp = document.createElement('img');
  fp.src = TOUR.floorplanDataUrl;
  fp.alt = '平面户型图';
  minimapBody.appendChild(fp);
}
TOUR.scenes.forEach((sc, idx) => {
  const chip = document.createElement('div');
  chip.className = 'room-chip';
  const chipImg = document.createElement('img');
  chipImg.src = sc.dataUrl;
  chipImg.alt = sc.name;
  const chipLabel = document.createElement('span');
  chipLabel.textContent = (idx + 1) + '. ' + sc.name;
  chip.appendChild(chipImg);
  chip.appendChild(chipLabel);
  chip.onclick = () => selectRoom(idx);
  roomStrip.appendChild(chip);

  const dot = document.createElement('div');
  dot.className = 'hotspot';
  dot.style.left = (sc.x * 100) + '%';
  dot.style.top = (sc.y * 100) + '%';
  dot.textContent = String(idx + 1);
  dot.title = sc.name;
  dot.onclick = () => selectRoom(idx);
  minimapBody.appendChild(dot);
});

function clampPan2d() {
  const maxX = Math.max(80, window.innerWidth * 0.45 * Math.max(0.5, targetZoom - 0.6));
  const maxY = Math.max(60, window.innerHeight * 0.45 * Math.max(0.5, targetZoom - 0.6));
  targetPanX = Math.max(-maxX, Math.min(maxX, targetPanX));
  targetPanY = Math.max(-maxY, Math.min(maxY, targetPanY));
}

function selectRoom(idx) {
  const sc = TOUR.scenes[idx];
  if (!sc) return;
  activeIdx = idx;
  errorBanner.style.display = 'none';
  roomSubtitle.textContent = sc.name + ' · ' + sc.subtitle;
  [...roomStrip.children].forEach((el, i) => el.classList.toggle('active', i === idx));
  [...minimapBody.querySelectorAll('.hotspot')].forEach((el, i) => el.classList.toggle('active', i === idx));

  const img = new Image();
  img.onerror = () => {
    if (activeIdx !== idx) return;
    errorBanner.textContent = '⚠ 当前视角图片解码失败，请切换其他空间视角或重新导出';
    errorBanner.style.display = 'block';
    modeBadge.textContent = '⚠ 当前视角图片加载失败';
  };
  img.onload = () => {
    if (activeIdx !== idx) return;
    errorBanner.style.display = 'none';
    imgRatio = img.naturalWidth / Math.max(1, img.naturalHeight);
    is360 = imgRatio >= 1.92 && imgRatio <= 2.12;
    if (webgl) {
      let uploadSource = img;
      if (img.naturalWidth > webgl.maxTexSize || img.naturalHeight > webgl.maxTexSize) {
        const scale = Math.min(webgl.maxTexSize / img.naturalWidth, webgl.maxTexSize / img.naturalHeight);
        const off = document.createElement('canvas');
        off.width = Math.max(1, Math.floor(img.naturalWidth * scale));
        off.height = Math.max(1, Math.floor(img.naturalHeight * scale));
        const ctx2d = off.getContext('2d');
        if (ctx2d) {
          ctx2d.drawImage(img, 0, 0, off.width, off.height);
          uploadSource = off;
        }
      }
      webgl.gl.bindTexture(webgl.gl.TEXTURE_2D, webgl.tex);
      webgl.gl.texImage2D(webgl.gl.TEXTURE_2D, 0, webgl.gl.RGBA, webgl.gl.RGBA, webgl.gl.UNSIGNED_BYTE, uploadSource);
      targetYaw = 0; targetPitch = 0; targetFov = is360 ? 74 : 58;
      modeBadge.textContent = is360
        ? '🌐 真 720° 球面全景模式 · 360° 无限拖拽环视'
        : '🏛 沉浸式 120° 建筑弧幕看房 · 拖拽环视 / 滚轮放大材质细节';
    } else {
      stage2dImg.src = sc.dataUrl;
      stage2dImg.alt = sc.name;
      targetPanX = 0; targetPanY = 0; targetZoom = 1;
      panX = 0; panY = 0; zoom = 1;
      modeBadge.textContent = '🖼 2D 兼容环视模式（WebGL 不可用）· 拖拽平移 / 滚轮缩放';
    }
  };
  img.src = sc.dataUrl;
}

const activeStage = useFallback2d ? stage2d : canvas;
activeStage.addEventListener('pointerdown', (e) => {
  dragging = true;
  lastX = e.clientX;
  lastY = e.clientY;
  try { activeStage.setPointerCapture(e.pointerId); } catch {}
});
activeStage.addEventListener('pointermove', (e) => {
  if (!dragging) return;
  const dx = e.clientX - lastX, dy = e.clientY - lastY;
  lastX = e.clientX; lastY = e.clientY;
  if (useFallback2d) {
    targetPanX += dx;
    targetPanY += dy;
    clampPan2d();
  } else {
    targetYaw -= dx * 0.0036;
    targetPitch += dy * 0.0032;
    const maxYaw = is360 ? 999 : 0.42;
    const maxPitch = is360 ? 1.35 : 0.24;
    targetYaw = Math.max(-maxYaw, Math.min(maxYaw, targetYaw));
    targetPitch = Math.max(-maxPitch, Math.min(maxPitch, targetPitch));
  }
});
activeStage.addEventListener('pointerup', () => { dragging = false; });
activeStage.addEventListener('pointercancel', () => { dragging = false; });
activeStage.addEventListener('wheel', (e) => {
  e.preventDefault();
  if (useFallback2d) {
    targetZoom = Math.max(1, Math.min(3.5, targetZoom - e.deltaY * 0.0015));
    clampPan2d();
  } else {
    targetFov = Math.max(28, Math.min(90, targetFov + e.deltaY * 0.04));
  }
}, { passive: false });

btnAuto.onclick = () => { autoSpin = !autoSpin; btnAuto.classList.toggle('active', autoSpin); };
document.getElementById('btnReset').onclick = () => {
  if (useFallback2d) {
    targetPanX = 0; targetPanY = 0; targetZoom = 1;
  } else {
    targetYaw = 0; targetPitch = 0; targetFov = is360 ? 74 : 58;
  }
};
document.getElementById('btnFull').onclick = () => {
  if (!document.fullscreenElement) document.documentElement.requestFullscreen?.();
  else document.exitFullscreen?.();
};

let autoDir = 1;
function frame() {
  if (useFallback2d) {
    if (autoSpin && !dragging && targetZoom > 1.02) {
      targetPanX += 0.35 * autoDir;
      const limit = Math.max(40, window.innerWidth * 0.25);
      if (targetPanX > limit) autoDir = -1;
      if (targetPanX < -limit) autoDir = 1;
    }
    panX += (targetPanX - panX) * 0.14;
    panY += (targetPanY - panY) * 0.14;
    zoom += (targetZoom - zoom) * 0.14;
    stage2dImg.style.transform = 'translate3d(' + panX.toFixed(1) + 'px,' + panY.toFixed(1) + 'px,0) scale(' + zoom.toFixed(3) + ')';
  } else if (webgl) {
    if (autoSpin && !dragging) {
      if (is360) {
        targetYaw += 0.0018;
      } else {
        targetYaw += 0.0011 * autoDir;
        if (targetYaw > 0.30) autoDir = -1;
        if (targetYaw < -0.30) autoDir = 1;
      }
    }
    yaw += (targetYaw - yaw) * 0.12;
    pitch += (targetPitch - pitch) * 0.12;
    fov += (targetFov - fov) * 0.12;

    webgl.gl.uniform1f(webgl.uYaw, yaw);
    webgl.gl.uniform1f(webgl.uPitch, pitch);
    webgl.gl.uniform1f(webgl.uFov, fov);
    webgl.gl.uniform1f(webgl.uAspect, canvas.width / Math.max(1, canvas.height));
    webgl.gl.uniform1f(webgl.uIs360, is360 ? 1.0 : 0.0);
    webgl.gl.uniform1f(webgl.uImgAspect, imgRatio);
    webgl.gl.drawArrays(webgl.gl.TRIANGLE_STRIP, 0, 4);
  }
  requestAnimationFrame(frame);
}

selectRoom(0);
requestAnimationFrame(frame);
</script>
</body>
</html>`

  const outDir = join(projectDir, 'presentations')
  mkdirSync(outDir, { recursive: true })
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)
  const rand = Math.random().toString(36).slice(2, 6).padEnd(4, '0')
  const htmlPath = join(outDir, `${safeFileName(title)}_720全景VR展厅_${stamp}_${rand}.html`)
  writeFileSync(htmlPath, html, 'utf8')

  return {
    htmlPath,
    sceneCount: scenes.length,
    bytes: statSync(htmlPath).size
  }
}
