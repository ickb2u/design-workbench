/**
 * 基于 nexu-io/openmotion (GSAP 3.14.2 + CSS 3D Camera Rig + Multi-Cursor Canvas Choreography)
 * 驱动本机 Chrome CDP 逐帧精确 seek (`gsap.globalTimeline.time(t)`) 渲染 30 秒 1080p 产品发布大片！
 */

import { spawn, execFileSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, statSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

const ROOT = resolve(import.meta.dirname, '..')
const OPENMOTION_GSAP =
  '/Users/mac/.gemini/antigravity/brain/014981b2-417b-4f8c-a554-0a95689ec4f2/scratch/openmotion/template-library/product-promo/vendor/gsap-3.14.2/dist/gsap.min.js'
const VILLA_DIR = join(ROOT, 'demo-output', 'villa-1f-challenge')
const WORK_DIR = join(ROOT, 'demo-output', 'promo-openmotion')
const ASSETS_DIR = join(WORK_DIR, 'assets')
const BGM_WAV = join(ROOT, 'demo-output', 'promo-30s', 'classical_synced_master.wav')
const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const FFMPEG = '/opt/homebrew/bin/ffmpeg'

mkdirSync(ASSETS_DIR, { recursive: true })
copyFileSync(OPENMOTION_GSAP, join(WORK_DIR, 'gsap.min.js'))

// Copy real workbench assets locally for instant Chrome file:// loading
const assetMap = {
  'plan.png': join(VILLA_DIR, 'source_1f_plan.png'),
  'wb_rec.png': join(VILLA_DIR, 'whitebox', '01_reception_whitebox.png'),
  'wb_din.png': join(VILLA_DIR, 'whitebox', '02_dining_whitebox.png'),
  'wb_kit.png': join(VILLA_DIR, 'whitebox', '03_kitchen_whitebox.png'),
  'wb_bed.png': join(VILLA_DIR, 'whitebox', '05_guest_bedroom_whitebox.png'),
  'r_rec.png': join(VILLA_DIR, 'renders', '01_reception.png'),
  'r_din.png': join(VILLA_DIR, 'renders', '02_dining.png'),
  'r_kit.png': join(VILLA_DIR, 'renders', '03_kitchen.png'),
  'r_bed.png': join(VILLA_DIR, 'renders', '05_guest_bedroom.png'),
  'r_fyd.png': join(VILLA_DIR, 'renders', '07_front_courtyard.png'),
  'r_day.png': join(VILLA_DIR, 'renders', '08a_backyard_day.png'),
  'r_dsk.png': join(VILLA_DIR, 'renders', '08b_backyard_dusk.png'),
  'grid_2x2.png': join(ROOT, 'demo-output', 'workshop-grid-verify', 'contact_sheet_2x2.png')
}
for (const [dst, src] of Object.entries(assetMap)) {
  if (!existsSync(src)) throw new Error(`Missing asset: ${src}`)
  copyFileSync(src, join(ASSETS_DIR, dst))
}

const html = `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8"/>
<meta name="viewport" content="width=1920, height=1080"/>
<title>造境工作台 · OpenMotion 30s Launch Film</title>
<script src="./gsap.min.js"></script>
<style>
  * { margin:0; padding:0; box-sizing:border-box; }
  html, body {
    width:1920px; height:1080px; overflow:hidden;
    background:#07070a;
    color:#f5f4f0;
    font-family:-apple-system, "PingFang SC", "Helvetica Neue", sans-serif;
    -webkit-font-smoothing:antialiased;
  }
  .stage {
    position:relative; width:1920px; height:1080px; overflow:hidden;
    perspective:1500px;
    background:
      radial-gradient(900px 600px at 22% 18%, rgba(212,180,131,0.13), transparent 65%),
      radial-gradient(800px 520px at 82% 80%, rgba(94,234,212,0.08), transparent 65%),
      #07070a;
  }
  .dot-grid {
    position:absolute; inset:-120px;
    background-image:radial-gradient(rgba(255,255,255,0.11) 1.2px, transparent 1.2px);
    background-size:32px 32px;
    opacity:0.45;
  }
  .scene {
    position:absolute; inset:0; width:1920px; height:1080px;
    opacity:0; pointer-events:none;
    transform-style:preserve-3d;
  }

  /* ===== SCENE 1: OpenMotion Kinetic Intro ===== */
  #s1 { display:flex; flex-direction:column; align-items:center; justify-content:center; }
  .s1-halo {
    position:absolute; width:680px; height:680px; border-radius:50%;
    background:radial-gradient(circle, rgba(212,180,131,0.28) 0%, rgba(212,180,131,0.04) 45%, transparent 70%);
    filter:blur(24px); transform:scale(0.6); opacity:0;
  }
  .s1-logo-box {
    width:96px; height:96px; border-radius:24px;
    background:linear-gradient(145deg, rgba(32,28,22,0.95), rgba(14,14,18,0.95));
    border:1.5px solid rgba(212,180,131,0.65);
    box-shadow:0 24px 60px rgba(0,0,0,0.65), 0 0 40px rgba(212,180,131,0.22);
    display:flex; align-items:center; justify-content:center;
    font-size:44px; font-weight:600; color:#e6cb9c; letter-spacing:2px;
    transform:scale(0.5) rotate(-10deg); opacity:0;
  }
  .s1-mask { overflow:hidden; margin-top:26px; }
  .s1-title {
    font-size:88px; font-weight:600; letter-spacing:8px; line-height:1.12;
    background:linear-gradient(180deg, #ffffff 0%, #e7d3ad 100%);
    -webkit-background-clip:text; -webkit-text-fill-color:transparent;
    transform:translateY(115%);
  }
  .s1-sub {
    font-size:28px; color:#b8b4aa; letter-spacing:4px; font-weight:300;
    transform:translateY(115%); margin-top:6px;
  }
  .s1-pills { display:flex; gap:14px; margin-top:34px; }
  .s1-pill {
    padding:9px 20px; border-radius:999px;
    background:rgba(24,22,20,0.85); border:1px solid rgba(212,180,131,0.45);
    color:#ebd5ac; font-size:16px; letter-spacing:1px;
    opacity:0; transform:translateY(22px);
  }

  /* ===== Shared macOS Glass App Window (3D Rigged) ===== */
  .app-rig {
    position:absolute; left:70px; top:52px; width:1780px; height:930px;
    border-radius:20px;
    background:rgba(13,13,17,0.94);
    border:1px solid rgba(212,180,131,0.28);
    box-shadow:0 40px 110px rgba(0,0,0,0.78), inset 0 1px 0 rgba(255,255,255,0.08);
    overflow:hidden;
    transform-style:preserve-3d;
  }
  .app-bar {
    height:56px; padding:0 22px;
    background:rgba(18,18,23,0.96);
    border-bottom:1px solid rgba(255,255,255,0.08);
    display:flex; align-items:center; justify-content:space-between;
  }
  .dots { display:flex; gap:9px; align-items:center; }
  .dot { width:12px; height:12px; border-radius:50%; }
  .brand-mini { margin-left:18px; font-size:17px; font-weight:600; color:#f5f4f0; letter-spacing:2px; }
  .brand-mini span { color:#d4b483; font-size:12px; letter-spacing:3px; margin-left:8px; font-weight:400; }
  .seg-bar {
    display:flex; gap:4px; padding:4px; border-radius:999px;
    background:#17171d; border:1px solid rgba(255,255,255,0.08);
  }
  .seg { padding:6px 20px; border-radius:999px; font-size:14px; color:#9a9aa6; }
  .seg.active { background:#d4b483; color:#09090b; font-weight:600; }
  .bar-actions { display:flex; gap:10px; }
  .bar-btn {
    padding:6px 14px; border-radius:8px; font-size:13px; color:#d4d4dc;
    background:#1b1b22; border:1px solid rgba(255,255,255,0.09);
  }
  .bar-btn.hi { background:rgba(212,180,131,0.2); border-color:#d4b483; color:#f3ddb1; font-weight:600; }

  /* Floating OpenMotion Multi-Cursor */
  .om-cursor {
    position:absolute; z-index:40; pointer-events:none;
    display:flex; align-items:flex-start; gap:4px;
    filter:drop-shadow(0 8px 16px rgba(0,0,0,0.55));
  }
  .om-cursor-tag {
    margin-top:16px; padding:4px 10px; border-radius:999px;
    font-size:13px; font-weight:600; color:#09090b; white-space:nowrap;
  }

  /* Bottom Floating Story Pill */
  .story-pill {
    position:absolute; left:50%; bottom:22px; transform:translateX(-50%);
    padding:10px 28px; border-radius:999px;
    background:rgba(16,15,14,0.88); backdrop-filter:blur(12px);
    border:1px solid rgba(212,180,131,0.45);
    color:#f3ddb1; font-size:20px; letter-spacing:1px; white-space:nowrap;
    box-shadow:0 12px 32px rgba(0,0,0,0.55);
  }

  /* ===== SCENE 2: 3D Studio + Floorplan Dual-Screen ===== */
  .s2-body { display:grid; grid-template-columns:410px 1fr 310px; height:874px; }
  .s2-left { padding:22px; background:#121217; border-right:1px solid rgba(255,255,255,0.07); display:flex; flex-direction:column; gap:16px; }
  .s2-plan-box {
    position:relative; height:320px; border-radius:12px; background:#f2f0ec;
    border:1.5px solid rgba(212,180,131,0.5); overflow:hidden;
    display:flex; align-items:center; justify-content:center; padding:10px;
  }
  .s2-plan-box img { max-height:100%; max-width:100%; object-fit:contain; }
  .scan-laser {
    position:absolute; left:0; right:0; top:0; height:3px;
    background:linear-gradient(90deg, transparent, #ef4444, #fca5a5, #ef4444, transparent);
    box-shadow:0 0 18px #ef4444;
  }
  .slider-card { background:#181820; border:1px solid rgba(255,255,255,0.08); border-radius:12px; padding:14px 16px; }
  .slider-row { display:flex; justify-content:space-between; font-size:14px; margin-bottom:10px; }
  .slider-track { height:8px; border-radius:999px; background:#2b2b36; position:relative; }
  .slider-fill { height:100%; border-radius:999px; background:linear-gradient(90deg, #b7945c, #f0d7a7); width:35%; }
  .slider-knob {
    position:absolute; top:50%; left:35%; transform:translate(-50%,-50%);
    width:18px; height:18px; border-radius:50%; background:#fff; border:2.5px solid #d4b483;
    box-shadow:0 0 14px rgba(212,180,131,0.8);
  }
  .s2-center { position:relative; padding:22px; display:flex; flex-direction:column; gap:14px; }
  .vp-frame {
    position:relative; flex:1; border-radius:14px; overflow:hidden;
    border:1.5px solid rgba(212,180,131,0.45); background:#0c0c10;
  }
  .vp-img { position:absolute; inset:0; width:100%; height:100%; object-fit:cover; opacity:0; }
  .vp-hud-tl {
    position:absolute; left:18px; top:18px; padding:8px 16px; border-radius:8px;
    background:rgba(12,12,16,0.82); backdrop-filter:blur(8px);
    border:1px solid rgba(212,180,131,0.45); color:#f2d9aa; font-size:15px;
  }
  .vp-hud-tr {
    position:absolute; right:18px; top:18px; padding:8px 16px; border-radius:8px;
    background:rgba(16,42,32,0.86); border:1px solid #34d399; color:#6ee7b7; font-size:14px;
  }
  .cam-strip { display:grid; grid-template-columns:repeat(4,1fr); gap:10px; }
  .cam-pill {
    padding:10px 14px; border-radius:9px; background:#181820; border:1px solid rgba(255,255,255,0.08);
    font-size:14px; color:#9a9aa6; text-align:center;
  }
  .cam-pill.active { background:rgba(212,180,131,0.18); border-color:#d4b483; color:#f3ddb1; font-weight:600; }
  .s2-right { padding:22px; background:#121217; border-left:1px solid rgba(255,255,255,0.07); display:flex; flex-direction:column; gap:12px; }
  .furn-item {
    padding:10px 14px; border-radius:9px; background:#181820; border:1px solid rgba(52,211,153,0.32);
    display:flex; justify-content:space-between; font-size:13px; color:#e6e6ec;
  }

  /* ===== SCENE 3: 4-Stage Integrated Multi-Column Workflow ===== */
  .s3-stagebar {
    height:62px; padding:0 24px; background:#14141a; border-bottom:1px solid rgba(255,255,255,0.08);
    display:flex; align-items:center; justify-content:space-between;
  }
  .stage-pills { display:flex; gap:10px; }
  .st-pill {
    padding:8px 18px; border-radius:9px; font-size:14px;
    background:#1d1d26; border:1px solid rgba(255,255,255,0.09); color:#9a9aa6;
  }
  .st-pill.active { background:#d4b483; color:#09090b; font-weight:700; box-shadow:0 0 24px rgba(212,180,131,0.45); }
  .st-pill.done { background:rgba(16,58,42,0.85); border-color:#34d399; color:#6ee7b7; }
  .s3-cols { display:grid; grid-template-columns:repeat(4,1fr); gap:16px; padding:18px 24px; height:812px; }
  .rm-col {
    background:#15151c; border:1px solid rgba(255,255,255,0.09); border-radius:14px;
    padding:14px; display:flex; flex-direction:column; gap:12px;
  }
  .rm-plan {
    position:relative; height:225px; border-radius:10px; background:#f2f0ec; overflow:hidden;
    display:flex; align-items:center; justify-content:center; padding:6px;
  }
  .rm-plan img { max-height:100%; max-width:100%; object-fit:contain; }
  .rm-arrow-svg { position:absolute; inset:0; width:100%; height:100%; }
  .rm-render-box {
    position:relative; flex:1; border-radius:10px; overflow:hidden;
    border:1.5px solid rgba(212,180,131,0.35); background:#0c0c10;
  }
  .rm-render-box img { position:absolute; inset:0; width:100%; height:100%; object-fit:cover; }
  .rm-wipe-top { clip-path:inset(0 100% 0 0); }
  .rm-wipe-line {
    position:absolute; top:0; bottom:0; left:0%; width:3px;
    background:#f3ddb1; box-shadow:0 0 18px #f3ddb1; opacity:0;
  }

  /* ===== SCENE 4: Infinite Node Canvas (OpenMotion Style) ===== */
  .s4-canvas { position:relative; width:1780px; height:874px; overflow:hidden; }
  .node-card {
    position:absolute; border-radius:16px;
    background:rgba(20,20,27,0.92); backdrop-filter:blur(16px);
    border:1.5px solid rgba(212,180,131,0.45);
    box-shadow:0 24px 64px rgba(0,0,0,0.62);
    padding:16px;
  }
  .node-img-wrap {
    position:relative; border-radius:10px; overflow:hidden; margin-top:10px;
    border:1px solid rgba(255,255,255,0.1);
  }
  .node-img-wrap img { width:100%; height:100%; object-fit:cover; display:block; }

  /* ===== SCENE 5: Isometric Delivery Fan-Out & Audit ===== */
  .s5-grid { display:grid; grid-template-columns:820px 1fr; gap:26px; padding:26px; height:874px; }
  .audit-card {
    background:#14141b; border:1px solid rgba(212,180,131,0.35); border-radius:16px;
    padding:24px; display:flex; flex-direction:column; gap:14px;
  }
  .audit-row {
    padding:15px 18px; border-radius:12px; background:#1b1b24;
    border:1px solid rgba(52,211,153,0.3);
    display:flex; justify-content:space-between; align-items:center;
    opacity:0; transform:translateX(-24px);
  }
  .pass-badge {
    padding:5px 14px; border-radius:999px; background:rgba(16,68,48,0.9);
    border:1px solid #34d399; color:#6ee7b7; font-size:13px; font-weight:700;
  }
  .fan-stage {
    position:relative; perspective:1200px; display:flex; align-items:center; justify-content:center;
  }
  .iso-card {
    position:absolute; width:460px; border-radius:16px; overflow:hidden;
    background:#16161e; border:1.5px solid rgba(212,180,131,0.5);
    box-shadow:0 30px 70px rgba(0,0,0,0.72);
    opacity:0;
  }
  .iso-card img { width:100%; height:270px; object-fit:cover; display:block; }
  .iso-cap { padding:14px 18px; font-size:15px; color:#f3ddb1; font-weight:600; }

  /* ===== SCENE 6: Grand Finale ===== */
  #s6 { display:flex; flex-direction:column; align-items:center; justify-content:center; }
  .s6-bg { position:absolute; inset:0; width:100%; height:100%; object-fit:cover; opacity:0.2; filter:blur(12px) saturate(1.1); }
  .s6-card {
    position:relative; z-index:2; text-align:center;
    padding:68px 110px; border-radius:26px;
    background:rgba(13,13,18,0.88); backdrop-filter:blur(20px);
    border:1.5px solid rgba(212,180,131,0.55);
    box-shadow:0 40px 120px rgba(0,0,0,0.8), 0 0 80px rgba(212,180,131,0.16);
    transform:scale(0.88); opacity:0;
  }
</style>
</head>
<body>
<div class="stage">
  <div class="dot-grid" id="bg-grid"></div>

  <!-- SCENE 1: 0.0 - 3.2s OpenMotion Kinetic Logo Intro -->
  <section class="scene" id="s1">
    <div class="s1-halo"></div>
    <div class="s1-logo-box">境</div>
    <div class="s1-mask"><div class="s1-title">造 境 工 作 台</div></div>
    <div class="s1-mask"><div class="s1-sub">一张平面图 · 5 分钟交付可落地空间全案</div></div>
    <div class="s1-pills">
      <div class="s1-pill">真 3D 毫米建模</div>
      <div class="s1-pill">4 阶段集成流</div>
      <div class="s1-pill">2×2 宫格同生一致</div>
      <div class="s1-pill">国标 CAD &amp; 12 区 BOM</div>
    </div>
  </section>

  <!-- SCENE 2: 3.2 - 9.0s 3D Studio + Live Ceiling/Daylight Sliders -->
  <section class="scene" id="s2">
    <div class="app-rig" id="s2-rig">
      <div class="app-bar">
        <div class="dots">
          <div class="dot" style="background:#ff5f56"></div>
          <div class="dot" style="background:#ffbd2e"></div>
          <div class="dot" style="background:#27c93f"></div>
          <div class="brand-mini">造境 <span>STUDIO</span></div>
        </div>
        <div class="seg-bar">
          <div class="seg">智能体</div>
          <div class="seg active">双屏协同</div>
          <div class="seg">无限画布</div>
        </div>
        <div class="bar-actions">
          <div class="bar-btn">4 阶段集成流</div>
          <div class="bar-btn">资产包 &amp; BOM</div>
          <div class="bar-btn">成果库</div>
          <div class="bar-btn hi">导出提案 PPT</div>
        </div>
      </div>
      <div class="s2-body">
        <div class="s2-left">
          <div style="font-size:15px;color:#ebd5ac;font-weight:600;">① 原始平面图解析 · 自动建 3D</div>
          <div class="s2-plan-box">
            <img src="./assets/plan.png" alt="plan"/>
            <div class="scan-laser" id="s2-laser"></div>
          </div>
          <div class="slider-card">
            <div class="slider-row"><span>全局层高实时调节</span><span id="s2-h-val" style="color:#f0d7a7;font-family:monospace;">2,800 mm</span></div>
            <div class="slider-track"><div class="slider-fill" id="s2-h-fill"></div><div class="slider-knob" id="s2-h-knob"></div></div>
          </div>
          <div class="slider-card">
            <div class="slider-row"><span>物理日照时段模拟</span><span id="s2-d-val" style="color:#5eead4;font-family:monospace;">09:00</span></div>
            <div class="slider-track"><div class="slider-fill" id="s2-d-fill" style="background:#5eead4;width:25%"></div><div class="slider-knob" id="s2-d-knob" style="left:25%;border-color:#5eead4"></div></div>
          </div>
          <div style="margin-top:auto;padding:12px 16px;border-radius:10px;background:#d4b483;color:#09090b;text-align:center;font-weight:700;font-size:15px;" id="s2-cta">
            锁定 3D 机位 · 一键直出效果图
          </div>
        </div>
        <div class="s2-center">
          <div class="vp-frame">
            <img class="vp-img" id="vp-0" src="./assets/wb_rec.png"/>
            <img class="vp-img" id="vp-1" src="./assets/wb_din.png"/>
            <img class="vp-img" id="vp-2" src="./assets/wb_kit.png"/>
            <img class="vp-img" id="vp-3" src="./assets/wb_bed.png"/>
            <div class="vp-hud-tl" id="vp-label">CAM 01 · 会客厅 3D 白模（FOV 58°）</div>
            <div class="vp-hud-tr">Blender 5.2.1 实时同步 · 0mm 穿墙</div>
          </div>
          <div class="cam-strip">
            <div class="cam-pill active" id="cp-0">CAM 01 · 会客厅</div>
            <div class="cam-pill" id="cp-1">CAM 02 · 8座餐厅</div>
            <div class="cam-pill" id="cp-2">CAM 03 · U型明厨</div>
            <div class="cam-pill" id="cp-3">CAM 05 · 一层客卧</div>
          </div>
        </div>
        <div class="s2-right">
          <div style="font-size:15px;color:#fff;font-weight:600;">60+ 家具库 · 贴墙自动吸附</div>
          <div class="furn-item"><span>L型模块沙发 · 3400mm</span><span style="color:#34d399">✓ 0mm</span></div>
          <div class="furn-item"><span>8座黑白根圆桌 · Ø1600</span><span style="color:#34d399">✓ 0mm</span></div>
          <div class="furn-item"><span>U型定制橱柜 · 600mm</span><span style="color:#34d399">✓ 模数</span></div>
          <div class="furn-item"><span>双跑悬挑楼梯 + 电梯井</span><span style="color:#34d399">✓ 闭合</span></div>
          <div class="furn-item"><span>客卧通顶衣柜 · 600mm</span><span style="color:#34d399">✓ 模数</span></div>
          <div style="margin-top:auto;padding:14px;border-radius:10px;background:#181820;border:1px solid rgba(255,255,255,0.08);font-size:12px;color:#9a9aa6;line-height:1.7;">
            同步导出工程 5 件套：<br/>
            <span style="color:#ebd5ac">.blend · .glb · .obj · .fbx · SU.rb</span>
          </div>
        </div>
      </div>
    </div>
    <!-- OpenMotion Multi-Cursor -->
    <div class="om-cursor" id="cur-s2-1" style="left:260px;top:490px;">
      <svg width="24" height="24" viewBox="0 0 24 24"><path d="M2 2 L19 14 L11 15 L7 22 Z" fill="#fff" stroke="#000" stroke-width="1.5"/></svg>
      <div class="om-cursor-tag" style="background:#d4b483;">主案设计师</div>
    </div>
    <div class="om-cursor" id="cur-s2-2" style="left:1100px;top:360px;">
      <svg width="24" height="24" viewBox="0 0 24 24"><path d="M2 2 L19 14 L11 15 L7 22 Z" fill="#fff" stroke="#000" stroke-width="1.5"/></svg>
      <div class="om-cursor-tag" style="background:#5eead4;">AI 3D 引擎</div>
    </div>
    <div class="story-pill">01 · 平面 / DXF 一键建真 3D：实时调层高、家具 0mm 贴墙吸附、WASD 锁定精准机位</div>
  </section>

  <!-- SCENE 3: 9.0 - 16.0s 4-Stage Integrated Workflow + Live Red Arrow + 4-Col Wipes -->
  <section class="scene" id="s3">
    <div class="app-rig" id="s3-rig">
      <div class="app-bar">
        <div class="dots">
          <div class="dot" style="background:#ff5f56"></div>
          <div class="dot" style="background:#ffbd2e"></div>
          <div class="dot" style="background:#27c93f"></div>
          <div class="brand-mini">造境 <span>4 阶段集成工作流</span></div>
        </div>
        <div class="stage-pills">
          <div class="st-pill active" id="st-0">① 批量白模</div>
          <div class="st-pill" id="st-1">② 软装体量深化</div>
          <div class="st-pill" id="st-2">③ 排除布局风格渲染</div>
          <div class="st-pill" id="st-3">④ 反 CG / GI 精修</div>
        </div>
        <div class="bar-actions"><div class="bar-btn hi">以图 1 同步全局配置</div></div>
      </div>
      <div class="s3-cols">
        <div class="rm-col">
          <div style="display:flex;justify-content:space-between;align-items:center;"><strong style="font-size:16px;">图 1 · 会客厅</strong><span style="font-size:12px;padding:3px 9px;border-radius:6px;background:rgba(239,68,68,0.2);color:#fca5a5;border:1px solid #ef4444;">↗ 画红箭头</span></div>
          <div class="rm-plan">
            <img src="./assets/plan.png"/>
            <svg class="rm-arrow-svg" viewBox="0 0 360 225">
              <defs><marker id="ah1" viewBox="0 0 10 10" refX="7" refY="5" markerWidth="6" markerHeight="6" orient="auto"><path d="M0 1 L10 5 L0 9 Z" fill="#ef4444"/></marker></defs>
              <line class="red-arrow-line" x1="185" y1="168" x2="232" y2="74" stroke="#ef4444" stroke-width="5" stroke-dasharray="120" stroke-dashoffset="120" marker-end="url(#ah1)"/>
              <circle cx="185" cy="168" r="6" fill="#ef4444" stroke="#fff" stroke-width="2"/>
            </svg>
          </div>
          <div style="font-size:12px;color:#ebd5ac;background:#1c1c26;padding:8px 10px;border-radius:8px;">覆写：烟熏橡木 + 黑白根奢石</div>
          <div class="rm-render-box">
            <img src="./assets/wb_rec.png"/>
            <img class="rm-wipe-top" src="./assets/r_rec.png"/>
            <div class="rm-wipe-line"></div>
          </div>
        </div>
        <div class="rm-col">
          <div style="display:flex;justify-content:space-between;align-items:center;"><strong style="font-size:16px;">图 2 · 8座餐厅</strong><span style="font-size:12px;color:#9a9aa6;">已锁定朝向</span></div>
          <div class="rm-plan">
            <img src="./assets/plan.png"/>
            <svg class="rm-arrow-svg" viewBox="0 0 360 225">
              <line class="red-arrow-line" x1="195" y1="165" x2="145" y2="85" stroke="#ef4444" stroke-width="5" stroke-dasharray="120" stroke-dashoffset="120" marker-end="url(#ah1)"/>
              <circle cx="195" cy="165" r="6" fill="#ef4444" stroke="#fff" stroke-width="2"/>
            </svg>
          </div>
          <div style="font-size:12px;color:#ebd5ac;background:#1c1c26;padding:8px 10px;border-radius:8px;">覆写：暖棕鞍革餐椅 + 环形吊灯</div>
          <div class="rm-render-box">
            <img src="./assets/wb_din.png"/>
            <img class="rm-wipe-top" src="./assets/r_din.png"/>
            <div class="rm-wipe-line"></div>
          </div>
        </div>
        <div class="rm-col">
          <div style="display:flex;justify-content:space-between;align-items:center;"><strong style="font-size:16px;">图 3 · U型明厨</strong><span style="font-size:12px;color:#9a9aa6;">已锁定朝向</span></div>
          <div class="rm-plan">
            <img src="./assets/plan.png"/>
            <svg class="rm-arrow-svg" viewBox="0 0 360 225">
              <line class="red-arrow-line" x1="165" y1="150" x2="165" y2="62" stroke="#ef4444" stroke-width="5" stroke-dasharray="120" stroke-dashoffset="120" marker-end="url(#ah1)"/>
              <circle cx="165" cy="150" r="6" fill="#ef4444" stroke="#fff" stroke-width="2"/>
            </svg>
          </div>
          <div style="font-size:12px;color:#ebd5ac;background:#1c1c26;padding:8px 10px;border-radius:8px;">覆写：冷灰岩板 + 江南庭院窗景</div>
          <div class="rm-render-box">
            <img src="./assets/wb_kit.png"/>
            <img class="rm-wipe-top" src="./assets/r_kit.png"/>
            <div class="rm-wipe-line"></div>
          </div>
        </div>
        <div class="rm-col">
          <div style="display:flex;justify-content:space-between;align-items:center;"><strong style="font-size:16px;">图 4 · 一层客卧</strong><span style="font-size:12px;color:#34d399;">补齐遗漏空间</span></div>
          <div class="rm-plan">
            <img src="./assets/plan.png"/>
            <svg class="rm-arrow-svg" viewBox="0 0 360 225">
              <line class="red-arrow-line" x1="210" y1="182" x2="132" y2="128" stroke="#ef4444" stroke-width="5" stroke-dasharray="120" stroke-dashoffset="120" marker-end="url(#ah1)"/>
              <circle cx="210" cy="182" r="6" fill="#ef4444" stroke="#fff" stroke-width="2"/>
            </svg>
          </div>
          <div style="font-size:12px;color:#ebd5ac;background:#1c1c26;padding:8px 10px;border-radius:8px;">覆写：暖微水泥 + 柔和晨光纱帘</div>
          <div class="rm-render-box">
            <img src="./assets/wb_bed.png"/>
            <img class="rm-wipe-top" src="./assets/r_bed.png"/>
            <div class="rm-wipe-line"></div>
          </div>
        </div>
      </div>
    </div>
    <div class="om-cursor" id="cur-s3" style="left:280px;top:310px;">
      <svg width="24" height="24" viewBox="0 0 24 24"><path d="M2 2 L19 14 L11 15 L7 22 Z" fill="#fff" stroke="#000" stroke-width="1.5"/></svg>
      <div class="om-cursor-tag" style="background:#ef4444;color:#fff;">画红箭头 · 批量出图</div>
    </div>
    <div class="story-pill">02 · 4 阶段集成工作流：现场画红箭头 → 白模深化 → 排除布局风格渲染 → 一键反 CG 色彩渗透精修</div>
  </section>

  <!-- SCENE 4: 16.0 - 22.0s Infinite Node Canvas + 2x2 Grid + Locked Day/Dusk -->
  <section class="scene" id="s4">
    <div class="app-rig" id="s4-rig">
      <div class="app-bar">
        <div class="dots">
          <div class="dot" style="background:#ff5f56"></div>
          <div class="dot" style="background:#ffbd2e"></div>
          <div class="dot" style="background:#27c93f"></div>
          <div class="brand-mini">造境 <span>无限节点画布</span></div>
        </div>
        <div class="seg-bar">
          <div class="seg">智能体</div>
          <div class="seg">双屏协同</div>
          <div class="seg active">无限画布</div>
        </div>
        <div class="bar-actions"><div class="bar-btn hi">2×2 宫格同生 · 省 70% 成本</div></div>
      </div>
      <div class="s4-canvas">
        <svg style="position:absolute;inset:0;width:100%;height:100%;pointer-events:none;">
          <path id="wire1" d="M 488 370 C 570 370, 570 370, 648 370" fill="none" stroke="#d4b483" stroke-width="3.5" stroke-dasharray="180" stroke-dashoffset="180"/>
          <path id="wire2" d="M 1078 370 C 1150 370, 1150 410, 1218 410" fill="none" stroke="#5eead4" stroke-width="3.5" stroke-dasharray="220" stroke-dashoffset="220"/>
        </svg>

        <div class="node-card" id="n1" style="left:58px;top:170px;width:430px;">
          <div style="font-size:17px;font-weight:600;color:#f3ddb1;">多视角 2×2 宫格同生节点</div>
          <div style="font-size:12px;color:#9a9aa6;margin-top:3px;">一次同框锁定 4 视角木石色温与跨镜家具</div>
          <div class="node-img-wrap" style="height:260px;"><img src="./assets/grid_2x2.png"/></div>
        </div>

        <div class="node-card" id="n2" style="left:648px;top:170px;width:430px;border-color:rgba(52,211,153,0.5);">
          <div style="font-size:17px;font-weight:600;color:#6ee7b7;">自动宫格切分 + 2K 放大</div>
          <div style="font-size:12px;color:#9a9aa6;margin-top:3px;">自动裁边去黑缝 · Lanczos 锐化输出 1536×1024</div>
          <div class="node-img-wrap" style="height:260px;"><img src="./assets/r_rec.png"/></div>
        </div>

        <div class="node-card" id="n3" style="left:1218px;top:160px;width:500px;border-color:rgba(94,234,212,0.55);">
          <div style="font-size:17px;font-weight:600;color:#5eead4;">同机位日夜重打光节点</div>
          <div style="font-size:12px;color:#9a9aa6;margin-top:3px;">99.9% 像素锁定 · 5500K 午后日景 → 2700K 蓝调黄昏</div>
          <div class="node-img-wrap" style="height:310px;">
            <img src="./assets/r_day.png" style="position:absolute;inset:0;"/>
            <img id="dusk-wipe" src="./assets/r_dsk.png" style="position:absolute;inset:0;clip-path:inset(0 100% 0 0);"/>
            <div id="dusk-bar" style="position:absolute;top:0;bottom:0;left:0%;width:3px;background:#5eead4;box-shadow:0 0 18px #5eead4;"></div>
          </div>
          <div style="margin-top:12px;display:flex;justify-content:space-between;font-size:13px;color:#ebd5ac;">
            <span>像素几何偏移：0.00 px</span>
            <span id="dusk-pct">2700K 蓝调时刻</span>
          </div>
        </div>
      </div>
    </div>
    <div class="story-pill">03 · 无限节点画布：2×2 宫格同生（省 70% 成本）→ 自动切分放大 → 同机位日转蓝调黄昏</div>
  </section>

  <!-- SCENE 5: 22.0 - 26.8s Isometric Delivery Fan-Out & 100% Audit -->
  <section class="scene" id="s5">
    <div class="app-rig" id="s5-rig">
      <div class="app-bar">
        <div class="dots">
          <div class="dot" style="background:#ff5f56"></div>
          <div class="dot" style="background:#ffbd2e"></div>
          <div class="dot" style="background:#27c93f"></div>
          <div class="brand-mini">造境 <span>工程交付红线体检 &amp; 一键打包</span></div>
        </div>
        <div class="bar-actions"><div class="bar-btn hi">全部 6 项红线 100% PASS</div></div>
      </div>
      <div class="s5-grid">
        <div class="audit-card">
          <div style="font-size:22px;font-weight:600;color:#fff;margin-bottom:4px;">自动化工程验收门禁（零漏图 · 零错别字）</div>
          <div class="audit-row"><div><div style="font-size:16px;font-weight:600;">DraftSeal 4 张国标 CAD 施工套图</div><div style="font-size:12px;color:#9a9aa6;margin-top:3px;">平面 / 拆改 / 水电 / 吊顶 · 保存后 4/4 DXF 独立重读</div></div><div class="pass-badge">PASS</div></div>
          <div class="audit-row"><div><div style="font-size:16px;font-weight:600;">全屋 12 区家具 BOM &amp; 水电点位 Excel</div><div style="font-size:12px;color:#9a9aa6;margin-top:3px;">63 个水电点位 · MakeNest 600mm 定制柜体模数核查</div></div><div class="pass-badge">PASS</div></div>
          <div class="audit-row"><div><div style="font-size:16px;font-weight:600;">空间清单 vs 效果图覆盖率 &amp; 拼写质检</div><div style="font-size:12px;color:#9a9aa6;margin-top:3px;">8/8 全空间 100% 覆盖 · 自动拦截 DINNING / BACKYAR</div></div><div class="pass-badge">PASS</div></div>
          <div class="audit-row"><div><div style="font-size:16px;font-weight:600;">暗黑画廊商业提案 PDF + 3MB 微信版</div><div style="font-size:12px;color:#9a9aa6;margin-top:3px;">左下角自动叠加 SVG 平面小地图与精准红色 FOV 视锥</div></div><div class="pass-badge">PASS</div></div>
          <div class="audit-row"><div><div style="font-size:16px;font-weight:600;">SU / D5 / Blender 5 格式 + 60s 剪映漫游草稿</div><div style="font-size:12px;color:#9a9aa6;margin-top:3px;">.blend / .glb / .obj / .fbx / SU.rb · 离线资产包自主升级</div></div><div class="pass-badge">PASS</div></div>
        </div>
        <div class="fan-stage">
          <div class="iso-card" id="iso-1"><img src="./assets/r_kit.png"/><div class="iso-cap">U 型明厨 · 暗黑画廊提案 PDF（3MB 微信版）</div></div>
          <div class="iso-card" id="iso-2"><img src="./assets/r_fyd.png"/><div class="iso-cap">前庭院归家汀步 · 补齐人工遗漏空间</div></div>
          <div class="iso-card" id="iso-3"><img src="./assets/r_dsk.png"/><div class="iso-cap">后花园蓝调黄昏 · 60s 剪映漫游草稿同步交付</div></div>
        </div>
      </div>
    </div>
    <div class="story-pill">04 · 一键交付全套工程成果：国标 CAD、12 区 BOM 水电表、3MB 微信 PDF 与 60s 漫游视频</div>
  </section>

  <!-- SCENE 6: 26.8 - 30.0s OpenMotion Grand Finale -->
  <section class="scene" id="s6">
    <img class="s6-bg" src="./assets/r_rec.png"/>
    <div class="s6-card" id="s6-card">
      <div style="font-size:16px;letter-spacing:5px;color:#d4b483;text-transform:uppercase;">DESIGN WORKBENCH  ·  MAC &amp; WINDOWS</div>
      <div style="font-size:82px;font-weight:600;letter-spacing:10px;margin:18px 0;background:linear-gradient(180deg,#fff,#e8d2a7);-webkit-background-clip:text;-webkit-text-fill-color:transparent;">造 境 工 作 台</div>
      <div style="font-size:26px;color:#e5dfd3;font-weight:300;letter-spacing:2px;">平面 → 真 3D → 多视角效果图 → 国标 CAD → BOM 清单 → 提案 PDF</div>
      <div style="font-size:17px;color:#9a9aa6;margin-top:24px;letter-spacing:2px;">19 行业技能  ·  6 套工作坊  ·  4 阶段集成流  ·  5 分钟全案交付</div>
    </div>
  </section>
</div>

<script>
  const tl = gsap.timeline({ paused: true });

  // ===== SCENE 1 (0.0 - 3.2s) =====
  tl.set('#s1', { opacity: 1 }, 0)
    .to('.s1-halo', { opacity: 1, scale: 1.15, duration: 1.2, ease: 'power3.out' }, 0)
    .to('.s1-logo-box', { opacity: 1, scale: 1, rotation: 0, duration: 0.85, ease: 'back.out(1.6)' }, 0.08)
    .to('.s1-title', { y: '0%', duration: 0.75, ease: 'power4.out' }, 0.35)
    .to('.s1-sub', { y: '0%', duration: 0.7, ease: 'power3.out' }, 0.65)
    .to('.s1-pill', { opacity: 1, y: 0, stagger: 0.1, duration: 0.55, ease: 'back.out(1.4)' }, 1.05)
    .to('#s1', { opacity: 0, scale: 1.06, duration: 0.45, ease: 'power2.in' }, 2.75);

  // ===== SCENE 2 (3.2 - 9.0s) =====
  tl.set('#s2', { opacity: 1 }, 3.1)
    .fromTo('#s2-rig', { opacity: 0, scale: 0.9, rotateX: 8, y: 40 }, { opacity: 1, scale: 1, rotateX: 0, y: 0, duration: 0.85, ease: 'power4.out' }, 3.15)
    .fromTo('#s2-laser', { y: 0 }, { y: 316, duration: 1.6, repeat: 3, ease: 'none' }, 3.2)
    // Viewport camera sequence
    .set('#vp-0', { opacity: 1 }, 3.15)
    .to('#s2-h-fill', { width: '82%', duration: 1.8, ease: 'power2.inOut' }, 3.9)
    .to('#s2-h-knob', { left: '82%', duration: 1.8, ease: 'power2.inOut', onUpdate: function() {
      const p = this.progress();
      document.getElementById('s2-h-val').textContent = Math.round(2800 + p * 600).toLocaleString() + ' mm';
    }}, 3.9)
    .to('#cur-s2-1', { left: 375, top: 492, duration: 1.8, ease: 'power2.inOut' }, 3.9)
    .to('#s2-d-fill', { width: '78%', duration: 1.4, ease: 'power2.inOut' }, 5.6)
    .to('#s2-d-knob', { left: '78%', duration: 1.4, ease: 'power2.inOut', onUpdate: function() {
      const hr = 9 + this.progress() * 7.5;
      document.getElementById('s2-d-val').textContent = String(Math.floor(hr)).padStart(2,'0') + ':' + String(Math.floor((hr%1)*60)).padStart(2,'0');
    }}, 5.6)
    // Switch 3D cameras smoothly
    .to('#vp-1', { opacity: 1, duration: 0.35 }, 5.1)
    .to('#cur-s2-2', { left: 860, top: 820, duration: 0.9, ease: 'power3.inOut' }, 5.0)
    .to('#vp-2', { opacity: 1, duration: 0.35 }, 6.4)
    .to('#cur-s2-2', { left: 1120, top: 820, duration: 0.9, ease: 'power3.inOut' }, 6.3)
    .to('#vp-3', { opacity: 1, duration: 0.35 }, 7.6)
    .to('#cur-s2-1', { left: 260, top: 875, duration: 0.9, ease: 'power3.out' }, 7.5)
    .to('#s2-cta', { scale: 1.04, boxShadow: '0 0 32px rgba(212,180,131,0.7)', duration: 0.35, yoyo: true, repeat: 1 }, 8.3)
    .to('#s2', { opacity: 0, duration: 0.4 }, 8.7);

  // ===== SCENE 3 (9.0 - 16.0s) =====
  tl.set('#s3', { opacity: 1 }, 8.95)
    .fromTo('#s3-rig', { opacity: 0, scale: 0.92, rotateY: -6 }, { opacity: 1, scale: 1, rotateY: 0, duration: 0.75, ease: 'power4.out' }, 9.0)
    // Draw live red camera arrows!
    .to('.red-arrow-line', { strokeDashoffset: 0, stagger: 0.14, duration: 0.9, ease: 'power2.out' }, 9.5)
    .to('#cur-s3', { left: 325, top: 242, duration: 0.85, ease: 'power2.out' }, 9.5)
    // Stage progression + simultaneous 4-column whitebox -> photorealistic laser wipes!
    .call(() => {
      document.getElementById('st-0').className = 'st-pill done';
      document.getElementById('st-1').className = 'st-pill active';
    }, [], 11.1)
    .call(() => {
      document.getElementById('st-1').className = 'st-pill done';
      document.getElementById('st-2').className = 'st-pill active';
    }, [], 12.2)
    .to('#cur-s3', { left: 1180, top: 76, duration: 0.8, ease: 'power3.inOut' }, 11.4)
    .set('.rm-wipe-line', { opacity: 1 }, 12.2)
    .to('.rm-wipe-top', { clipPath: 'inset(0 0% 0 0)', stagger: 0.18, duration: 1.6, ease: 'power2.inOut' }, 12.3)
    .to('.rm-wipe-line', { left: '100%', stagger: 0.18, duration: 1.6, ease: 'power2.inOut' }, 12.3)
    .call(() => {
      document.getElementById('st-2').className = 'st-pill done';
      document.getElementById('st-3').className = 'st-pill active';
    }, [], 14.3)
    .to('#cur-s3', { left: 1365, top: 76, duration: 0.65, ease: 'power3.inOut' }, 14.1)
    .to('#s3', { opacity: 0, duration: 0.4 }, 15.7);

  // ===== SCENE 4 (16.0 - 22.0s) =====
  tl.set('#s4', { opacity: 1 }, 15.95)
    .fromTo('#s4-rig', { opacity: 0, scale: 0.94, y: 24 }, { opacity: 1, scale: 1, y: 0, duration: 0.7, ease: 'power4.out' }, 16.0)
    .fromTo('#n1', { opacity: 0, y: 30 }, { opacity: 1, y: 0, duration: 0.55, ease: 'back.out(1.4)' }, 16.2)
    .to('#wire1', { strokeDashoffset: 0, duration: 0.75, ease: 'power2.out' }, 16.6)
    .fromTo('#n2', { opacity: 0, y: 30 }, { opacity: 1, y: 0, duration: 0.55, ease: 'back.out(1.4)' }, 17.0)
    .to('#wire2', { strokeDashoffset: 0, duration: 0.75, ease: 'power2.out' }, 17.4)
    .fromTo('#n3', { opacity: 0, y: 30 }, { opacity: 1, y: 0, duration: 0.55, ease: 'back.out(1.4)' }, 17.8)
    // Locked-camera Day -> Dusk wipe inside Node 3!
    .to('#dusk-wipe', { clipPath: 'inset(0 0% 0 0)', duration: 2.4, ease: 'power2.inOut' }, 18.5)
    .to('#dusk-bar', { left: '100%', duration: 2.4, ease: 'power2.inOut' }, 18.5)
    .to('#s4', { opacity: 0, duration: 0.4 }, 21.7);

  // ===== SCENE 5 (22.0 - 26.8s) =====
  tl.set('#s5', { opacity: 1 }, 21.95)
    .fromTo('#s5-rig', { opacity: 0, scale: 0.94 }, { opacity: 1, scale: 1, duration: 0.65, ease: 'power3.out' }, 22.0)
    .to('.audit-row', { opacity: 1, x: 0, stagger: 0.32, duration: 0.48, ease: 'power3.out' }, 22.3)
    .fromTo('#iso-1', { opacity: 0, x: -60, y: -150, rotateY: -22, rotateX: 8, scale: 0.85 }, { opacity: 1, x: -80, y: -180, rotateY: -12, rotateX: 4, scale: 0.92, duration: 0.85, ease: 'power3.out' }, 22.5)
    .fromTo('#iso-2', { opacity: 0, x: 80, y: 0, rotateY: -20, rotateX: 6, scale: 0.85 }, { opacity: 1, x: 70, y: -10, rotateY: -10, rotateX: 3, scale: 0.96, duration: 0.85, ease: 'power3.out' }, 23.0)
    .fromTo('#iso-3', { opacity: 0, x: -40, y: 170, rotateY: -18, rotateX: 6, scale: 0.85 }, { opacity: 1, x: -50, y: 175, rotateY: -8, rotateX: 2, scale: 1.0, duration: 0.85, ease: 'power3.out' }, 23.5)
    .to('#s5', { opacity: 0, duration: 0.45 }, 26.4);

  // ===== SCENE 6 (26.8 - 30.0s) =====
  tl.set('#s6', { opacity: 1 }, 26.75)
    .to('#s6-card', { opacity: 1, scale: 1, duration: 0.9, ease: 'power4.out' }, 26.8)
    .to('#s6', { opacity: 0, duration: 0.5 }, 29.5);

  // Deterministic seek API for OpenMotion Chrome CDP frame capture
  window.__seek = (t) => {
    tl.time(t, false);
  };
</script>
</body>
</html>`

const htmlPath = join(WORK_DIR, 'index.html')
writeFileSync(htmlPath, html, 'utf-8')
console.log('✓ OpenMotion GSAP 3.14.2 30s Launch HTML 已生成:', htmlPath)

// Launch headless Chrome with CDP remote debugging on port 9229
const PORT = 9229
const chromeProc = spawn(
  CHROME,
  [
    '--headless=new',
    '--disable-gpu',
    '--no-sandbox',
    `--remote-debugging-port=${PORT}`,
    '--window-size=1920,1080',
    '--force-device-scale-factor=1',
    '--hide-scrollbars',
    `file://${htmlPath}`
  ],
  { stdio: 'ignore' }
)

async function waitForWs() {
  for (let i = 0; i < 40; i++) {
    try {
      const res = await fetch(`http://127.0.0.1:${PORT}/json/list`)
      const list = await res.json()
      const page = list.find((t) => t.type === 'page' && t.webSocketDebuggerUrl)
      if (page) return page.webSocketDebuggerUrl
    } catch {}
    await new Promise((r) => setTimeout(r, 200))
  }
  throw new Error('Chrome CDP 未启动')
}

const wsUrl = await waitForWs()
const ws = new WebSocket(wsUrl)
await new Promise((res, rej) => {
  ws.addEventListener('open', res, { once: true })
  ws.addEventListener('error', rej, { once: true })
})

let msgId = 0
const pending = new Map()
ws.addEventListener('message', (ev) => {
  const msg = JSON.parse(String(ev.data))
  if (msg.id && pending.has(msg.id)) {
    const { resolve: r, reject: j } = pending.get(msg.id)
    pending.delete(msg.id)
    if (msg.error) j(new Error(msg.error.message))
    else r(msg.result)
  }
})
function cdp(method, params = {}) {
  const id = ++msgId
  ws.send(JSON.stringify({ id, method, params }))
  return new Promise((r, j) => pending.set(id, { resolve: r, reject: j }))
}

await cdp('Emulation.setDeviceMetricsOverride', {
  width: 1920,
  height: 1080,
  deviceScaleFactor: 1,
  mobile: false
})
await new Promise((r) => setTimeout(r, 600)) // wait for images/fonts

const MP4_1080 = join(ROOT, 'demo-output', 'promo-30s', '造境工作台_OpenMotion30秒宣传片_1080p.mp4')
const MP4_WX = join(ROOT, 'demo-output', 'promo-30s', '造境工作台_OpenMotion30秒宣传片_微信版.mp4')

const ff = spawn(
  FFMPEG,
  [
    '-y',
    '-f', 'image2pipe',
    '-vcodec', 'mjpeg',
    '-r', '30',
    '-i', '-',
    '-i', BGM_WAV,
    '-map', '0:v:0',
    '-map', '1:a:0',
    '-c:v', 'libx264',
    '-preset', 'medium',
    '-crf', '18',
    '-pix_fmt', 'yuv420p',
    '-c:a', 'aac',
    '-ar', '44100',
    '-b:a', '192k',
    '-movflags', '+faststart',
    '-shortest',
    MP4_1080
  ],
  { stdio: ['pipe', 'ignore', 'ignore'] }
)

const TOTAL_FRAMES = 900 // 30s @ 30fps
console.log('→ 正在通过 Chrome CDP + OpenMotion GSAP 3.14.2 逐帧渲染 900 帧 (1920×1080 @ 30fps)...')
const t0 = Date.now()

for (let f = 0; f < TOTAL_FRAMES; f++) {
  const sec = (f / 30).toFixed(4)
  await cdp('Runtime.evaluate', { expression: `window.__seek(${sec})` })
  const { data } = await cdp('Page.captureScreenshot', { format: 'jpeg', quality: 94 })
  const buf = Buffer.from(data, 'base64')
  if (!ff.stdin.write(buf)) {
    await new Promise((r) => ff.stdin.once('drain', r))
  }
  if (f % 150 === 0 && f > 0) {
    console.log(`  进度：${f}/${TOTAL_FRAMES} 帧 (${((Date.now() - t0) / 1000).toFixed(1)}s)`)
  }
}

ff.stdin.end()
await new Promise((res, rej) => ff.on('close', (c) => (c === 0 ? res() : rej(new Error(`ffmpeg exit ${c}`)))))
ws.close()
chromeProc.kill()

execFileSync(FFMPEG, [
  '-y', '-i', MP4_1080,
  '-vf', 'scale=1280:720',
  '-c:v', 'libx264', '-preset', 'medium', '-crf', '23', '-pix_fmt', 'yuv420p',
  '-c:a', 'aac', '-ar', '44100', '-b:a', '128k', '-movflags', '+faststart',
  MP4_WX
])

console.log(`✓ OpenMotion 1080p 宣传片完成：${MP4_1080} (${(statSync(MP4_1080).size / 1024 / 1024).toFixed(2)} MB)`)
console.log(`✓ OpenMotion 720p 微信版完成：${MP4_WX} (${(statSync(MP4_WX).size / 1024 / 1024).toFixed(2)} MB)`)
console.log(`🎉 总耗时 ${((Date.now() - t0) / 1000).toFixed(1)} 秒！`)
