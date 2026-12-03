import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { PanoramaTourExportRequest, PanoramaTourExportResult } from '../../shared/bridgeApi'

function safeFileName(raw: string): string {
  return (
    (raw || '720全景漫游展厅')
      .replace(/[^\w\u4e00-\u9fa5-]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 32) || '720全景漫游展厅'
  )
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

async function resolveImageDataUrl(
  rawUrl: string,
  resolveProtocolBytes?: (url: string) => Promise<{ bytes: Uint8Array; mimeType: string } | null>
): Promise<string | null> {
  const src = (rawUrl || '').trim()
  if (!src) return null
  if (src.startsWith('data:image/')) return src
  if (resolveProtocolBytes && /^[a-z0-9-]+:\/\//i.test(src)) {
    const fetched = await resolveProtocolBytes(src.replace(/\/thumbnail(\?.*)?$/, '/preview$1'))
    if (fetched && fetched.bytes.length > 0) {
      const mime = fetched.mimeType.includes('jpeg') ? 'image/jpeg' : 'image/png'
      return `data:${mime};base64,${Buffer.from(fetched.bytes).toString('base64')}`
    }
  }
  if (existsSync(src)) {
    const mime = /\.jpe?g$/i.test(src) ? 'image/jpeg' : 'image/png'
    return `data:${mime};base64,${readFileSync(src).toString('base64')}`
  }
  return null
}

/**
 * 导出零外链、零服务器、单文件离线可分享的「720° VR 交互式看房展厅 (.html)」
 * - 自动识别 2:1 全景图（真 360°×180° 球面 WebGL 自由拖拽旋转）与 16:9 建筑效果图（沉浸式广角弧幕环视投影）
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

  const totalInput = Math.max(1, request.scenes.length)
  for (let i = 0; i < request.scenes.length; i++) {
    const sc = request.scenes[i]
    const dataUrl = await resolveImageDataUrl(sc.url, options?.resolveProtocolBytes)
    if (!dataUrl) continue
    scenes.push({
      id: sc.id || `room_${i + 1}`,
      name: sc.name || `空间视角 ${i + 1}`,
      subtitle: sc.subtitle || '按住鼠标或手指自由环视 · 滚轮缩放细节',
      x: typeof sc.x === 'number' ? sc.x : 0.2 + (0.6 * i) / Math.max(1, totalInput - 1),
      y: typeof sc.y === 'number' ? sc.y : i % 2 === 0 ? 0.36 : 0.64,
      dataUrl
    })
  }

  if (scenes.length === 0) {
    throw new Error('至少需要 1 张有效效果图或全景图才能生成 720° VR 看房展厅')
  }

  const floorplanDataUrl = request.floorplanUrl
    ? await resolveImageDataUrl(request.floorplanUrl, options?.resolveProtocolBytes)
    : null

  const title = request.projectTitle || '全屋 720° VR 交互看房展厅'
  const payloadJson = JSON.stringify({ title, floorplanDataUrl, scenes }).replace(/<\/script/gi, '<\\/script')

  const html = `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no" />
<title>${escapeHtml(title)} · 720° VR 看房展厅</title>
<style>
  *{box-sizing:border-box;margin:0;padding:0;-webkit-user-select:none;user-select:none}
  html,body{width:100%;height:100%;overflow:hidden;background:#0d0e12;color:#f5efe4;font-family:-apple-system,BlinkMacSystemFont,'PingFang SC','Microsoft YaHei',sans-serif}
  #stage{position:fixed;inset:0;width:100%;height:100%;cursor:grab;touch-action:none}
  #stage:active{cursor:grabbing}
  .hud-top{position:fixed;top:18px;left:20px;right:20px;display:flex;align-items:center;justify-content:space-between;pointer-events:none;z-index:20}
  .brand-pill{pointer-events:auto;display:flex;align-items:center;gap:12px;padding:10px 16px;border-radius:14px;background:rgba(13,15,20,.76);border:1px solid rgba(226,192,120,.34);backdrop-filter:blur(12px)}
  .bar{width:3px;height:18px;border-radius:2px;background:#e2c078}
  .brand-title{font-size:15px;font-weight:600;letter-spacing:.8px}
  .brand-sub{font-size:11px;color:rgba(245,239,228,.65);margin-top:2px}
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
  @media(max-width:720px){.minimap{display:none}.room-strip{max-width:100%}}
</style>
</head>
<body>
<canvas id="stage"></canvas>

<div class="hud-top">
  <div class="brand-pill">
    <div class="bar"></div>
    <div>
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
const gl = canvas.getContext('webgl', { antialias: true });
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
let is360 = false;
let imgRatio = 16/9;
let dragging = false, lastX = 0, lastY = 0;

// WebGL 球面/弧幕全景着色器（支持 360° 全景无缝球面 + 16:9 效果图无畸变沉浸弧幕环视！）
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

  // Pitch rotation (X)
  float cp = cos(uPitch), sp = sin(uPitch);
  dir = vec3(dir.x, dir.y * cp - dir.z * sp, dir.y * sp + dir.z * cp);
  // Yaw rotation (Y)
  float cy = cos(uYaw), sy = sin(uYaw);
  dir = vec3(dir.x * cy + dir.z * sy, dir.y, -dir.x * sy + dir.z * cy);

  float lon = atan(dir.x, dir.z); // -PI..PI
  float lat = asin(clamp(dir.y, -1.0, 1.0)); // -PI/2..PI/2

  vec2 uv;
  if (uIs360 > 0.5) {
    uv = vec2(lon / (2.0 * PI) + 0.5, 0.5 - lat / PI);
  } else {
    // 针对 16:9 建筑效果图采用 120° 沉浸弧幕投影，四周柔和延展不穿帮
    float spanH = radians(108.0);
    float spanV = spanH / max(1.1, uImgAspect);
    uv = vec2(lon / spanH + 0.5, 0.5 - lat / spanV);
  }
  vec2 clamped = clamp(uv, 0.002, 0.998);
  vec4 col = texture2D(uTex, clamped);
  // 超出弧幕边缘做柔和暗角渐变
  if (uIs360 < 0.5 && (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0)) {
    float edge = max(max(-uv.x, uv.x - 1.0), max(-uv.y, uv.y - 1.0));
    col.rgb *= max(0.18, 1.0 - edge * 4.5);
  }
  gl_FragColor = col;
}
\`;

function compile(type, src){
  const s = gl.createShader(type);
  gl.shaderSource(s, src); gl.compileShader(s);
  return s;
}
const prog = gl.createProgram();
gl.attachShader(prog, compile(gl.VERTEX_SHADER, vsSrc));
gl.attachShader(prog, compile(gl.FRAGMENT_SHADER, fsSrc));
gl.linkProgram(prog);
gl.useProgram(prog);

const buf = gl.createBuffer();
gl.bindBuffer(gl.ARRAY_BUFFER, buf);
gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1,-1, 1,-1, -1,1, 1,1]), gl.STATIC_DRAW);
const aPos = gl.getAttribLocation(prog, 'aPos');
gl.enableVertexAttribArray(aPos);
gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);

const uYaw = gl.getUniformLocation(prog, 'uYaw');
const uPitch = gl.getUniformLocation(prog, 'uPitch');
const uFov = gl.getUniformLocation(prog, 'uFov');
const uAspect = gl.getUniformLocation(prog, 'uAspect');
const uIs360 = gl.getUniformLocation(prog, 'uIs360');
const uImgAspect = gl.getUniformLocation(prog, 'uImgAspect');

const tex = gl.createTexture();
gl.bindTexture(gl.TEXTURE_2D, tex);
gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);

function resize(){
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  canvas.width = Math.floor(window.innerWidth * dpr);
  canvas.height = Math.floor(window.innerHeight * dpr);
  gl.viewport(0, 0, canvas.width, canvas.height);
}
window.addEventListener('resize', resize);
resize();

// 渲染底部缩略条与右下角户型雷达热点
if (TOUR.floorplanDataUrl) {
  const fp = document.createElement('img');
  fp.src = TOUR.floorplanDataUrl;
  minimapBody.appendChild(fp);
}
TOUR.scenes.forEach((sc, idx) => {
  const chip = document.createElement('div');
  chip.className = 'room-chip';
  chip.innerHTML = '<img src="'+sc.dataUrl+'" /><span>'+(idx+1)+'. '+sc.name+'</span>';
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

function selectRoom(idx){
  activeIdx = idx;
  const sc = TOUR.scenes[idx];
  roomSubtitle.textContent = sc.name + ' · ' + sc.subtitle;
  [...roomStrip.children].forEach((el, i) => el.classList.toggle('active', i === idx));
  [...minimapBody.querySelectorAll('.hotspot')].forEach((el, i) => el.classList.toggle('active', i === idx));

  const img = new Image();
  img.onload = () => {
    imgRatio = img.naturalWidth / Math.max(1, img.naturalHeight);
    is360 = imgRatio >= 1.92 && imgRatio <= 2.12;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
    targetYaw = 0; targetPitch = 0; targetFov = is360 ? 74 : 58;
    modeBadge.textContent = is360
      ? '🌐 真 720° 球面全景模式 · 360° 无限拖拽环视'
      : '🏛 沉浸式 120° 建筑弧幕看房 · 拖拽环视 / 滚轮放大材质细节';
  };
  img.src = sc.dataUrl;
}

canvas.addEventListener('pointerdown', (e) => { dragging = true; lastX = e.clientX; lastY = e.clientY; canvas.setPointerCapture(e.pointerId); });
canvas.addEventListener('pointermove', (e) => {
  if (!dragging) return;
  const dx = e.clientX - lastX, dy = e.clientY - lastY;
  lastX = e.clientX; lastY = e.clientY;
  targetYaw -= dx * 0.0036;
  targetPitch += dy * 0.0032;
  const maxYaw = is360 ? 999 : 0.42;
  const maxPitch = is360 ? 1.35 : 0.24;
  targetYaw = Math.max(-maxYaw, Math.min(maxYaw, targetYaw));
  targetPitch = Math.max(-maxPitch, Math.min(maxPitch, targetPitch));
});
canvas.addEventListener('pointerup', () => { dragging = false; });
canvas.addEventListener('wheel', (e) => {
  e.preventDefault();
  targetFov = Math.max(28, Math.min(90, targetFov + e.deltaY * 0.04));
}, { passive: false });

btnAuto.onclick = () => { autoSpin = !autoSpin; btnAuto.classList.toggle('active', autoSpin); };
document.getElementById('btnReset').onclick = () => { targetYaw = 0; targetPitch = 0; targetFov = is360 ? 74 : 58; };
document.getElementById('btnFull').onclick = () => {
  if (!document.fullscreenElement) document.documentElement.requestFullscreen?.();
  else document.exitFullscreen?.();
};

let autoDir = 1;
function frame(){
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

  gl.uniform1f(uYaw, yaw);
  gl.uniform1f(uPitch, pitch);
  gl.uniform1f(uFov, fov);
  gl.uniform1f(uAspect, canvas.width / Math.max(1, canvas.height));
  gl.uniform1f(uIs360, is360 ? 1.0 : 0.0);
  gl.uniform1f(uImgAspect, imgRatio);
  gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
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
  const htmlPath = join(outDir, `${safeFileName(title)}_720全景VR展厅_${stamp}.html`)
  writeFileSync(htmlPath, html, 'utf8')

  return {
    htmlPath,
    sceneCount: scenes.length,
    bytes: statSync(htmlPath).size
  }
}
