import { mkdirSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { PanoramaTourExportRequest, PanoramaTourExportResult } from '../../shared/bridgeApi'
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
const clampCoord = (v: unknown, fb: number) =>
  typeof v === 'number' && Number.isFinite(v) ? Math.max(0.04, Math.min(0.96, v)) : fb

async function resolveTourImage(
  rawUrl: string | undefined,
  resolveProtocolBytes?: (url: string) => Promise<{ bytes: Uint8Array; mimeType: string } | null>
): Promise<string | null> {
  const src = typeof rawUrl === 'string' ? rawUrl.trim() : ''
  if (!src || /[\u0000-\u001f\u007f]/.test(src)) return null
  const resolveProtocolAsset = resolveProtocolBytes
    ? async (u: string) => {
        try {
          const got = await resolveProtocolBytes(u)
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

const PANO_CSS = `*{box-sizing:border-box;margin:0;padding:0;-webkit-user-select:none;user-select:none}
html,body{width:100%;height:100%;overflow:hidden;background:#0d0e12;color:#f5efe4;font-family:-apple-system,BlinkMacSystemFont,'PingFang SC','Microsoft YaHei',sans-serif}
#stage,#stage2d{position:fixed;inset:0;width:100%;height:100%;cursor:grab;touch-action:none}
#stage:active,#stage2d:active{cursor:grabbing}
#stage2d{overflow:hidden;background:#0d0e12;display:none;align-items:center;justify-content:center}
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
@media(max-width:720px){.minimap,.brand-watermark{display:none}.room-strip{max-width:100%}}`

/**
 * 导出零外链、零服务器、单文件离线可分享的「720° VR 交互式看房展厅 (.html)」
 */
export async function exportOfflinePanoramaTour(
  request: PanoramaTourExportRequest,
  projectDir: string,
  options?: {
    resolveProtocolBytes?: (url: string) => Promise<{ bytes: Uint8Array; mimeType: string } | null>
  }
): Promise<PanoramaTourExportResult> {
  const inputScenes = Array.isArray(request.scenes) ? request.scenes : []
  const totalInput = Math.max(1, inputScenes.length)
  const scenes: Array<{ id: string; name: string; subtitle: string; x: number; y: number; dataUrl: string }> = []

  for (let i = 0; i < inputScenes.length; i++) {
    const sc = inputScenes[i]
    const dataUrl = await resolveTourImage(sc?.url, options?.resolveProtocolBytes)
    if (!dataUrl) continue
    scenes.push({
      id: (typeof sc?.id === 'string' && sc.id) || `room_${i + 1}`,
      name: (typeof sc?.name === 'string' && sc.name) || `空间视角 ${i + 1}`,
      subtitle: (typeof sc?.subtitle === 'string' && sc.subtitle) || '按住鼠标或手指自由环视 · 滚轮缩放细节',
      x: clampCoord(sc?.x, 0.2 + (0.6 * i) / Math.max(1, totalInput - 1)),
      y: clampCoord(sc?.y, i % 2 === 0 ? 0.36 : 0.64),
      dataUrl
    })
  }
  if (scenes.length === 0) throw new Error('至少需要 1 张有效效果图或全景图才能生成 720° VR 看房展厅')

  const floorplanDataUrl = request.floorplanUrl
    ? await resolveTourImage(request.floorplanUrl, options?.resolveProtocolBytes)
    : null
  const title = request.projectTitle?.trim() || '全屋 720° VR 交互看房展厅'
  const brand = resolveBrandContext(request.brandProfile)
  const studioMetaLine = [brand.studioName, brand.leadDesigner ? `主案：${brand.leadDesigner}` : ''].filter(Boolean).join(' · ')
  const watermarkLine = [
    brand.studioName,
    brand.leadDesigner ? `主案 ${brand.leadDesigner}` : '',
    brand.contactPhone ? `Tel ${brand.contactPhone}` : '',
    brand.wechatId ? `微信 ${brand.wechatId}` : ''
  ].filter(Boolean).join(' · ')
  const payloadJson = safeJsonForScript({ title, floorplanDataUrl, scenes })

  const html = `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no" />
<title>${esc(title)} · ${esc(brand.studioName)} · 720° VR 看房展厅</title>
<style>${PANO_CSS}</style>
</head>
<body>
<canvas id="stage"></canvas>
<div id="stage2d"><img id="stage2dImg" alt="" draggable="false" /></div>
<div class="error-banner" id="errorBanner" role="alert"></div>
<div class="hud-top">
  <div class="brand-pill">
    ${brand.logoDataUrl ? `<img class="brand-logo" src="${brand.logoDataUrl}" alt="${esc(brand.studioName)}" />` : '<div class="bar"></div>'}
    <div>
      <div class="brand-studio">${esc(studioMetaLine)}</div>
      <div class="brand-title" id="projTitle">${esc(title)}</div>
      <div class="brand-sub" id="roomSubtitle">720° 沉浸式看房 · 拖拽环视 / 滚轮缩放</div>
    </div>
  </div>
  <div class="ctrl-group">
    <button class="btn active" id="btnAuto">自动环视</button>
    <button class="btn" id="btnReset">复位视角</button>
    <button class="btn" id="btnFull">全屏</button>
  </div>
</div>
<div class="brand-watermark">${esc(watermarkLine)}</div>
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
const $ = (id) => document.getElementById(id);
const canvas = $('stage'), stage2d = $('stage2d'), stage2dImg = $('stage2dImg'), errorBanner = $('errorBanner');
const roomStrip = $('roomStrip'), minimapBody = $('minimapBody'), roomSubtitle = $('roomSubtitle'), modeBadge = $('modeBadge'), btnAuto = $('btnAuto');
$('roomCount').textContent = TOUR.scenes.length + ' 视角';

let activeIdx = 0, autoSpin = true, yaw = 0, pitch = 0, fov = 68, targetYaw = 0, targetPitch = 0, targetFov = 68;
let panX = 0, panY = 0, zoom = 1, targetPanX = 0, targetPanY = 0, targetZoom = 1, is360 = false, imgRatio = 16 / 9;
let dragging = false, lastX = 0, lastY = 0, autoDir = 1;

const vsSrc = 'attribute vec2 aPos;varying vec2 vUv;void main(){vUv=aPos*0.5+0.5;gl_Position=vec4(aPos,0.0,1.0);}';
const fsSrc = 'precision highp float;varying vec2 vUv;uniform sampler2D uTex;uniform float uYaw,uPitch,uFov,uAspect,uIs360,uImgAspect;const float PI=3.14159265359;void main(){vec2 ndc=vUv*2.0-1.0;float t=tan(radians(uFov)*0.5);vec3 d=normalize(vec3(ndc.x*uAspect*t,ndc.y*t,1.0));float cp=cos(uPitch),sp=sin(uPitch),cy=cos(uYaw),sy=sin(uYaw);d=vec3(d.x,d.y*cp-d.z*sp,d.y*sp+d.z*cp);d=vec3(d.x*cy+d.z*sy,d.y,-d.x*sy+d.z*cy);float lon=atan(d.x,d.z),lat=asin(clamp(d.y,-1.0,1.0));float sh=radians(108.0),sv=sh/max(1.1,uImgAspect);vec2 uv=uIs360>0.5?vec2(lon/(2.0*PI)+0.5,0.5-lat/PI):vec2(lon/sh+0.5,0.5-lat/sv);vec4 c=texture2D(uTex,clamp(uv,0.002,0.998));if(uIs360<0.5&&(uv.x<0.0||uv.x>1.0||uv.y<0.0||uv.y>1.0)){float e=max(max(-uv.x,uv.x-1.0),max(-uv.y,uv.y-1.0));c.rgb*=max(0.18,1.0-e*4.5);}gl_FragColor=c;}';

function initWebGL() {
  let gl = null;
  try { gl = canvas.getContext('webgl', { antialias: true }) || canvas.getContext('experimental-webgl', { antialias: true }); } catch { return null; }
  if (!gl) return null;
  const compile = (type, src) => {
    const s = gl.createShader(type);
    if (!s) return null;
    gl.shaderSource(s, src); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) { gl.deleteShader(s); return null; }
    return s;
  };
  const vs = compile(gl.VERTEX_SHADER, vsSrc), fs = compile(gl.FRAGMENT_SHADER, fsSrc);
  const prog = vs && fs ? gl.createProgram() : null;
  if (!prog) return null;
  gl.attachShader(prog, vs); gl.attachShader(prog, fs); gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) { gl.deleteProgram(prog); return null; }
  gl.useProgram(prog);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  const aPos = gl.getAttribLocation(prog, 'aPos');
  gl.enableVertexAttribArray(aPos); gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);
  const tex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  const rawMax = gl.getParameter(gl.MAX_TEXTURE_SIZE);
  const loc = (n) => gl.getUniformLocation(prog, n);
  return { gl, tex, maxTexSize: typeof rawMax === 'number' && rawMax > 0 ? rawMax : 4096, uYaw: loc('uYaw'), uPitch: loc('uPitch'), uFov: loc('uFov'), uAspect: loc('uAspect'), uIs360: loc('uIs360'), uImgAspect: loc('uImgAspect') };
}

const webgl = initWebGL(), useFallback2d = !webgl;
if (useFallback2d) { canvas.style.display = 'none'; stage2d.style.display = 'flex'; }
function resize() {
  if (!webgl) return;
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  canvas.width = Math.floor(window.innerWidth * dpr); canvas.height = Math.floor(window.innerHeight * dpr);
  webgl.gl.viewport(0, 0, canvas.width, canvas.height);
}
window.addEventListener('resize', resize); resize();

if (TOUR.floorplanDataUrl) {
  const fp = document.createElement('img'); fp.src = TOUR.floorplanDataUrl; fp.alt = '平面户型图'; minimapBody.appendChild(fp);
}
TOUR.scenes.forEach((sc, idx) => {
  const chip = document.createElement('div'); chip.className = 'room-chip';
  const ci = document.createElement('img'); ci.src = sc.dataUrl; ci.alt = sc.name;
  const cl = document.createElement('span'); cl.textContent = (idx + 1) + '. ' + sc.name;
  chip.appendChild(ci); chip.appendChild(cl); chip.onclick = () => selectRoom(idx); roomStrip.appendChild(chip);

  const dot = document.createElement('div'); dot.className = 'hotspot';
  dot.style.left = (sc.x * 100) + '%'; dot.style.top = (sc.y * 100) + '%';
  dot.textContent = String(idx + 1); dot.title = sc.name; dot.onclick = () => selectRoom(idx); minimapBody.appendChild(dot);
});

function clampPan2d() {
  const mx = Math.max(80, window.innerWidth * 0.45 * Math.max(0.5, targetZoom - 0.6));
  const my = Math.max(60, window.innerHeight * 0.45 * Math.max(0.5, targetZoom - 0.6));
  targetPanX = Math.max(-mx, Math.min(mx, targetPanX)); targetPanY = Math.max(-my, Math.min(my, targetPanY));
}

function selectRoom(idx) {
  const sc = TOUR.scenes[idx]; if (!sc) return;
  activeIdx = idx; errorBanner.style.display = 'none';
  roomSubtitle.textContent = sc.name + ' · ' + sc.subtitle;
  [...roomStrip.children].forEach((e, i) => e.classList.toggle('active', i === idx));
  [...minimapBody.querySelectorAll('.hotspot')].forEach((e, i) => e.classList.toggle('active', i === idx));
  const img = new Image();
  img.onerror = () => {
    if (activeIdx !== idx) return;
    errorBanner.textContent = '⚠ 当前视角图片解码失败，请切换其他空间视角或重新导出';
    errorBanner.style.display = 'block'; modeBadge.textContent = '⚠ 当前视角图片加载失败';
  };
  img.onload = () => {
    if (activeIdx !== idx) return;
    errorBanner.style.display = 'none';
    imgRatio = img.naturalWidth / Math.max(1, img.naturalHeight);
    is360 = imgRatio >= 1.92 && imgRatio <= 2.12;
    if (webgl) {
      let src = img;
      if (img.naturalWidth > webgl.maxTexSize || img.naturalHeight > webgl.maxTexSize) {
        const s = Math.min(webgl.maxTexSize / img.naturalWidth, webgl.maxTexSize / img.naturalHeight);
        const off = document.createElement('canvas');
        off.width = Math.max(1, Math.floor(img.naturalWidth * s)); off.height = Math.max(1, Math.floor(img.naturalHeight * s));
        const ctx = off.getContext('2d'); if (ctx) { ctx.drawImage(img, 0, 0, off.width, off.height); src = off; }
      }
      webgl.gl.bindTexture(webgl.gl.TEXTURE_2D, webgl.tex);
      webgl.gl.texImage2D(webgl.gl.TEXTURE_2D, 0, webgl.gl.RGBA, webgl.gl.RGBA, webgl.gl.UNSIGNED_BYTE, src);
      targetYaw = 0; targetPitch = 0; targetFov = is360 ? 74 : 58;
      modeBadge.textContent = is360 ? '🌐 真 720° 球面全景模式 · 360° 无限拖拽环视' : '🏛 沉浸式 120° 建筑弧幕看房 · 拖拽环视 / 滚轮放大材质细节';
    } else {
      stage2dImg.src = sc.dataUrl; stage2dImg.alt = sc.name;
      targetPanX = targetPanY = panX = panY = 0; targetZoom = zoom = 1;
      modeBadge.textContent = '🖼 2D 兼容环视模式（WebGL 不可用）· 拖拽平移 / 滚轮缩放';
    }
  };
  img.src = sc.dataUrl;
}

const activeStage = useFallback2d ? stage2d : canvas;
activeStage.addEventListener('pointerdown', (e) => { dragging = true; lastX = e.clientX; lastY = e.clientY; try { activeStage.setPointerCapture(e.pointerId); } catch {} });
activeStage.addEventListener('pointermove', (e) => {
  if (!dragging) return;
  const dx = e.clientX - lastX, dy = e.clientY - lastY; lastX = e.clientX; lastY = e.clientY;
  if (useFallback2d) { targetPanX += dx; targetPanY += dy; clampPan2d(); }
  else {
    const my = is360 ? 999 : 0.42, mp = is360 ? 1.35 : 0.24;
    targetYaw = Math.max(-my, Math.min(my, targetYaw - dx * 0.0036));
    targetPitch = Math.max(-mp, Math.min(mp, targetPitch + dy * 0.0032));
  }
});
activeStage.addEventListener('pointerup', () => { dragging = false; });
activeStage.addEventListener('pointercancel', () => { dragging = false; });
activeStage.addEventListener('wheel', (e) => {
  e.preventDefault();
  if (useFallback2d) { targetZoom = Math.max(1, Math.min(3.5, targetZoom - e.deltaY * 0.0015)); clampPan2d(); }
  else targetFov = Math.max(28, Math.min(90, targetFov + e.deltaY * 0.04));
}, { passive: false });

btnAuto.onclick = () => { autoSpin = !autoSpin; btnAuto.classList.toggle('active', autoSpin); };
$('btnReset').onclick = () => {
  if (useFallback2d) { targetPanX = 0; targetPanY = 0; targetZoom = 1; }
  else { targetYaw = 0; targetPitch = 0; targetFov = is360 ? 74 : 58; }
};
$('btnFull').onclick = () => { if (!document.fullscreenElement) document.documentElement.requestFullscreen?.(); else document.exitFullscreen?.(); };

function frame() {
  if (useFallback2d) {
    if (autoSpin && !dragging && targetZoom > 1.02) {
      targetPanX += 0.35 * autoDir;
      const lim = Math.max(40, window.innerWidth * 0.25);
      if (targetPanX > lim) autoDir = -1; else if (targetPanX < -lim) autoDir = 1;
    }
    panX += (targetPanX - panX) * 0.14; panY += (targetPanY - panY) * 0.14; zoom += (targetZoom - zoom) * 0.14;
    stage2dImg.style.transform = 'translate3d(' + panX.toFixed(1) + 'px,' + panY.toFixed(1) + 'px,0) scale(' + zoom.toFixed(3) + ')';
  } else if (webgl) {
    if (autoSpin && !dragging) {
      if (is360) targetYaw += 0.0018;
      else { targetYaw += 0.0011 * autoDir; if (targetYaw > 0.3) autoDir = -1; else if (targetYaw < -0.3) autoDir = 1; }
    }
    yaw += (targetYaw - yaw) * 0.12; pitch += (targetPitch - pitch) * 0.12; fov += (targetFov - fov) * 0.12;
    webgl.gl.uniform1f(webgl.uYaw, yaw); webgl.gl.uniform1f(webgl.uPitch, pitch); webgl.gl.uniform1f(webgl.uFov, fov);
    webgl.gl.uniform1f(webgl.uAspect, canvas.width / Math.max(1, canvas.height));
    webgl.gl.uniform1f(webgl.uIs360, is360 ? 1.0 : 0.0); webgl.gl.uniform1f(webgl.uImgAspect, imgRatio);
    webgl.gl.drawArrays(webgl.gl.TRIANGLE_STRIP, 0, 4);
  }
  requestAnimationFrame(frame);
}
selectRoom(0); requestAnimationFrame(frame);
</script>
</body>
</html>`

  const outDir = join(projectDir, 'presentations')
  mkdirSync(outDir, { recursive: true })
  const htmlPath = join(outDir, `${safeFileName(title, '720全景漫游展厅')}_720全景VR展厅_${buildExportStamp()}.html`)
  writeFileSync(htmlPath, html, 'utf8')
  return { htmlPath, sceneCount: scenes.length, bytes: statSync(htmlPath).size }
}
