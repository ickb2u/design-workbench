/**
 * 造境工作台（Design Workbench）75 秒「小白友好 · 全功能深度演示」OpenMotion 宣传片
 * 基于 nexu-io/openmotion (GSAP 3.14.2 + Chrome CDP 逐帧精确 seek)
 * 8 大章节完整讲透：痛点破局 → 零门槛界面 → 真 3D 毫米建模 → 4 阶段集成流画红箭头 → 无限画布宫格&日夜对比 → CC0 资产包与 12 区 BOM 水电 → 自动化体检与全套交付 → 总结号召
 */

import { spawn, execFileSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, statSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

const ROOT = resolve(import.meta.dirname, '..')
const OPENMOTION_GSAP =
  '/Users/mac/.gemini/antigravity/brain/014981b2-417b-4f8c-a554-0a95689ec4f2/scratch/openmotion/template-library/product-promo/vendor/gsap-3.14.2/dist/gsap.min.js'
const VILLA_DIR = join(ROOT, 'demo-output', 'villa-1f-challenge')
const WORK_DIR = join(ROOT, 'demo-output', 'promo-75s')
const ASSETS_DIR = join(WORK_DIR, 'assets')
const BGM_WAV = join(WORK_DIR, 'classical_75s_master.wav')
const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const FFMPEG = '/opt/homebrew/bin/ffmpeg'

mkdirSync(ASSETS_DIR, { recursive: true })
copyFileSync(OPENMOTION_GSAP, join(WORK_DIR, 'gsap.min.js'))

const assetMap = {
  'plan.png': join(VILLA_DIR, 'source_1f_plan.png'),
  'wb_rec.png': join(VILLA_DIR, 'whitebox', '01_reception_whitebox.png'),
  'wb_din.png': join(VILLA_DIR, 'whitebox', '02_dining_whitebox.png'),
  'wb_kit.png': join(VILLA_DIR, 'whitebox', '03_kitchen_whitebox.png'),
  'wb_bed.png': join(VILLA_DIR, 'whitebox', '05_guest_bedroom_whitebox.png'),
  'r_rec.png': join(VILLA_DIR, 'renders', '01_reception.png'),
  'r_din.png': join(VILLA_DIR, 'renders', '02_dining.png'),
  'r_kit.png': join(VILLA_DIR, 'renders', '03_kitchen.png'),
  'r_foy.png': join(VILLA_DIR, 'renders', '04_foyer.png'),
  'r_bed.png': join(VILLA_DIR, 'renders', '05_guest_bedroom.png'),
  'r_bth.png': join(VILLA_DIR, 'renders', '06_powder_room.png'),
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
<title>造境工作台 · 75s 全功能产品介绍宣传片</title>
<script src="./gsap.min.js"></script>
<style>
  * { margin:0; padding:0; box-sizing:border-box; }
  html, body {
    width:1920px; height:1080px; overflow:hidden;
    background:#07070a; color:#f5f4f0;
    font-family:-apple-system, "PingFang SC", "Helvetica Neue", sans-serif;
    -webkit-font-smoothing:antialiased;
  }
  .stage {
    position:relative; width:1920px; height:1080px; overflow:hidden; perspective:1600px;
    background:
      radial-gradient(950px 600px at 18% 18%, rgba(212,180,131,0.12), transparent 65%),
      radial-gradient(850px 550px at 85% 82%, rgba(94,234,212,0.08), transparent 65%),
      #07070a;
  }
  .dot-grid {
    position:absolute; inset:-80px;
    background-image:radial-gradient(rgba(255,255,255,0.10) 1.2px, transparent 1.2px);
    background-size:32px 32px; opacity:0.42;
  }
  .scene { position:absolute; inset:0; width:1920px; height:1080px; opacity:0; transform-style:preserve-3d; }

  /* Progress & Chapter Rail (Top Edge) */
  .progress-rail { position:absolute; top:0; left:0; right:0; height:4px; background:rgba(255,255,255,0.08); z-index:90; }
  .progress-fill { height:100%; width:0%; background:linear-gradient(90deg, #b7945c, #f2dbb0, #5eead4); }

  /* Shared Glass App Window */
  .app-rig {
    position:absolute; left:68px; top:48px; width:1784px; height:918px;
    border-radius:20px; background:rgba(13,13,17,0.95);
    border:1px solid rgba(212,180,131,0.3);
    box-shadow:0 40px 110px rgba(0,0,0,0.8), inset 0 1px 0 rgba(255,255,255,0.08);
    overflow:hidden; transform-style:preserve-3d;
  }
  .app-bar {
    height:56px; padding:0 22px; background:rgba(18,18,23,0.97);
    border-bottom:1px solid rgba(255,255,255,0.08);
    display:flex; align-items:center; justify-content:space-between;
  }
  .dots { display:flex; gap:9px; align-items:center; }
  .dot { width:12px; height:12px; border-radius:50%; }
  .brand-mini { margin-left:16px; font-size:17px; font-weight:600; letter-spacing:2px; }
  .brand-mini span { color:#d4b483; font-size:12px; letter-spacing:3px; margin-left:8px; font-weight:400; }
  .seg-bar { display:flex; gap:4px; padding:4px; border-radius:999px; background:#16161c; border:1px solid rgba(255,255,255,0.08); }
  .seg { padding:6px 20px; border-radius:999px; font-size:14px; color:#9a9aa6; }
  .seg.active { background:#d4b483; color:#09090b; font-weight:600; }
  .bar-actions { display:flex; gap:10px; }
  .bar-btn { padding:6px 14px; border-radius:8px; font-size:13px; color:#d4d4dc; background:#1b1b22; border:1px solid rgba(255,255,255,0.09); }
  .bar-btn.hi { background:rgba(212,180,131,0.22); border-color:#d4b483; color:#f3ddb1; font-weight:600; }

  /* Beginner-Friendly Bottom Step Banner */
  .step-banner {
    position:absolute; left:50%; bottom:18px; transform:translateX(-50%); z-index:60;
    padding:12px 32px; border-radius:999px;
    background:rgba(15,14,13,0.92); backdrop-filter:blur(14px);
    border:1.5px solid rgba(212,180,131,0.5);
    display:flex; align-items:center; gap:16px; white-space:nowrap;
    box-shadow:0 14px 36px rgba(0,0,0,0.65);
  }
  .step-num { padding:4px 12px; border-radius:999px; background:#d4b483; color:#09090b; font-size:14px; font-weight:700; }
  .step-txt { font-size:21px; color:#f7f4ec; font-weight:500; letter-spacing:0.5px; }

  /* Floating Cursor */
  .om-cursor { position:absolute; z-index:55; pointer-events:none; display:flex; align-items:flex-start; gap:5px; filter:drop-shadow(0 8px 16px rgba(0,0,0,0.6)); }
  .om-tag { margin-top:16px; padding:5px 12px; border-radius:999px; font-size:13px; font-weight:700; color:#09090b; white-space:nowrap; }

  /* ===== CH 1: Pain Points -> Solution ===== */
  #c1 { display:flex; flex-direction:column; align-items:center; justify-content:center; padding:80px; }
  .c1-badge { padding:8px 22px; border-radius:999px; background:rgba(212,180,131,0.15); border:1px solid rgba(212,180,131,0.5); color:#f0d7a7; font-size:16px; letter-spacing:3px; opacity:0; }
  .c1-h1 { font-size:80px; font-weight:600; letter-spacing:6px; margin-top:24px; background:linear-gradient(180deg,#fff,#e8d3ab); -webkit-background-clip:text; -webkit-text-fill-color:transparent; opacity:0; transform:translateY(36px); }
  .c1-sub { font-size:28px; color:#b8b5ac; margin-top:14px; letter-spacing:2px; font-weight:300; opacity:0; }
  .pain-grid { display:grid; grid-template-columns:repeat(3, 460px); gap:24px; margin-top:56px; }
  .pain-card { padding:28px; border-radius:18px; background:rgba(20,20,27,0.9); border:1px solid rgba(255,255,255,0.1); opacity:0; transform:translateY(30px); }
  .pain-old { font-size:16px; color:#f87171; text-decoration:line-through; opacity:0.85; }
  .pain-new { font-size:24px; color:#6ee7b7; font-weight:600; margin-top:12px; }
  .pain-desc { font-size:15px; color:#a1a1aa; margin-top:10px; line-height:1.6; }

  /* ===== CH 2: Zero-Barrier UI & Workshop Presets ===== */
  .c2-body { display:grid; grid-template-columns:760px 1fr; height:862px; }
  .c2-left { padding:26px; background:#111116; border-right:1px solid rgba(255,255,255,0.07); display:flex; flex-direction:column; gap:16px; }
  .persona-row { display:flex; gap:8px; flex-wrap:wrap; }
  .p-chip { padding:7px 14px; border-radius:999px; background:#191922; border:1px solid rgba(255,255,255,0.08); font-size:13px; color:#a1a1aa; }
  .p-chip.active { background:rgba(212,180,131,0.2); border-color:#d4b483; color:#f3ddb1; font-weight:600; }
  .ws-grid { display:grid; grid-template-columns:1fr 1fr; gap:12px; }
  .ws-card { padding:16px; border-radius:12px; background:#181820; border:1px solid rgba(255,255,255,0.08); }
  .ws-card.active { background:rgba(212,180,131,0.12); border-color:#d4b483; box-shadow:0 0 28px rgba(212,180,131,0.18); }
  .prompt-box { margin-top:auto; padding:18px; border-radius:14px; background:#0c0c10; border:1.5px solid rgba(212,180,131,0.5); }
  .c2-right { padding:28px; display:flex; flex-direction:column; gap:18px; background:#0d0d11; }
  .callout-box { padding:18px 22px; border-radius:14px; background:rgba(212,180,131,0.1); border-left:4px solid #d4b483; }

  /* ===== CH 3: True 3D Studio ===== */
  .c3-body { display:grid; grid-template-columns:390px 1fr 310px; height:862px; }
  .c3-left { padding:20px; background:#121217; border-right:1px solid rgba(255,255,255,0.07); display:flex; flex-direction:column; gap:14px; }
  .plan-box { position:relative; height:310px; border-radius:12px; background:#f2f0ec; padding:10px; display:flex; align-items:center; justify-content:center; overflow:hidden; border:1.5px solid #d4b483; }
  .plan-box img { max-height:100%; max-width:100%; object-fit:contain; }
  .laser { position:absolute; left:0; right:0; top:0; height:3px; background:#ef4444; box-shadow:0 0 18px #ef4444; }
  .sl-card { background:#181820; border:1px solid rgba(255,255,255,0.08); border-radius:12px; padding:14px; }
  .sl-track { height:8px; border-radius:999px; background:#2b2b36; position:relative; margin-top:10px; }
  .sl-fill { height:100%; border-radius:999px; background:#d4b483; width:30%; }
  .sl-knob { position:absolute; top:50%; left:30%; transform:translate(-50%,-50%); width:18px; height:18px; border-radius:50%; background:#fff; border:2.5px solid #d4b483; }
  .vp-wrap { position:relative; flex:1; border-radius:14px; overflow:hidden; border:1.5px solid rgba(212,180,131,0.45); background:#0c0c10; }
  .vp-img { position:absolute; inset:0; width:100%; height:100%; object-fit:cover; opacity:0; }

  /* ===== CH 4: 4-Stage Integrated Workflow ===== */
  .stage-pills { display:flex; gap:10px; }
  .st-pill { padding:7px 16px; border-radius:8px; font-size:13px; background:#1d1d26; border:1px solid rgba(255,255,255,0.09); color:#9a9aa6; }
  .st-pill.active { background:#d4b483; color:#09090b; font-weight:700; }
  .st-pill.done { background:rgba(16,58,42,0.85); border-color:#34d399; color:#6ee7b7; }
  .c4-cols { display:grid; grid-template-columns:repeat(4,1fr); gap:16px; padding:18px 22px; height:862px; }
  .rm-col { background:#15151c; border:1px solid rgba(255,255,255,0.09); border-radius:14px; padding:14px; display:flex; flex-direction:column; gap:10px; }
  .rm-plan { position:relative; height:225px; border-radius:10px; background:#f2f0ec; overflow:hidden; display:flex; align-items:center; justify-content:center; padding:6px; }
  .rm-plan img { max-height:100%; max-width:100%; object-fit:contain; }
  .rm-render { position:relative; flex:1; border-radius:10px; overflow:hidden; border:1.5px solid rgba(212,180,131,0.35); background:#0c0c10; }
  .rm-render img { position:absolute; inset:0; width:100%; height:100%; object-fit:cover; }
  .rm-wipe { clip-path:inset(0 100% 0 0); }
  .rm-bar { position:absolute; top:0; bottom:0; left:0%; width:3px; background:#f3ddb1; box-shadow:0 0 16px #f3ddb1; opacity:0; }

  /* ===== CH 5: Infinite Node Canvas ===== */
  .c5-canvas { position:relative; width:1784px; height:862px; overflow:hidden; }
  .n-card { position:absolute; border-radius:16px; background:rgba(20,20,27,0.94); border:1.5px solid rgba(212,180,131,0.45); box-shadow:0 24px 64px rgba(0,0,0,0.62); padding:16px; }
  .n-img { position:relative; border-radius:10px; overflow:hidden; margin-top:10px; border:1px solid rgba(255,255,255,0.1); }
  .n-img img { width:100%; height:100%; object-fit:cover; display:block; }

  /* ===== CH 6: CC0 PBR Asset Packs & 12-Zone BOM ===== */
  .c6-grid { display:grid; grid-template-columns:820px 1fr; gap:24px; padding:24px; height:862px; }
  .swatch-grid { display:grid; grid-template-columns:repeat(4,1fr); gap:12px; margin-top:14px; }
  .sw-card { padding:12px; border-radius:10px; background:#181820; border:1px solid rgba(255,255,255,0.08); }
  .sw-color { height:48px; border-radius:7px; margin-bottom:8px; border:1px solid rgba(255,255,255,0.12); }
  .bom-tbl { width:100%; border-collapse:collapse; margin-top:14px; font-size:14px; }
  .bom-tbl th, .bom-tbl td { padding:13px 12px; border-bottom:1px solid rgba(255,255,255,0.08); text-align:left; }
  .bom-tbl th { color:#d4b483; font-weight:600; font-size:13px; }

  /* ===== CH 7: Delivery Audit & Isometric Fan ===== */
  .c7-grid { display:grid; grid-template-columns:830px 1fr; gap:26px; padding:24px; height:862px; }
  .a-row { padding:16px 18px; border-radius:12px; background:#1b1b24; border:1px solid rgba(52,211,153,0.32); display:flex; justify-content:space-between; align-items:center; opacity:0; transform:translateX(-24px); }
  .pass-tag { padding:5px 14px; border-radius:999px; background:rgba(16,68,48,0.92); border:1px solid #34d399; color:#6ee7b7; font-size:13px; font-weight:700; }
  .iso-stage { position:relative; perspective:1200px; display:flex; align-items:center; justify-content:center; }
  .iso-card { position:absolute; width:470px; border-radius:16px; overflow:hidden; background:#16161e; border:1.5px solid rgba(212,180,131,0.52); box-shadow:0 30px 70px rgba(0,0,0,0.75); opacity:0; }
  .iso-card img { width:100%; height:265px; object-fit:cover; display:block; }

  /* ===== CH 8: Finale ===== */
  #c8 { display:flex; flex-direction:column; align-items:center; justify-content:center; }
  .kpi-row { display:grid; grid-template-columns:repeat(3, 340px); gap:24px; margin-top:38px; }
  .kpi-box { padding:24px; border-radius:16px; background:rgba(20,20,26,0.88); border:1px solid rgba(212,180,131,0.4); text-align:center; opacity:0; transform:translateY(24px); }
</style>
</head>
<body>
<div class="stage">
  <div class="dot-grid"></div>
  <div class="progress-rail"><div class="progress-fill" id="prog"></div></div>

  <!-- CH 1 (0.0 - 7.5s): 痛点对比与破局 -->
  <section class="scene" id="c1">
    <div class="c1-badge">DESIGN WORKBENCH  ·  小白也能轻松驾驭的全案 AI 设计工作台</div>
    <div class="c1-h1">造 境 工 作 台</div>
    <div class="c1-sub">不再拼凑十几个工具 · 一张平面图，5 分钟交付产品级全案</div>
    <div class="pain-grid">
      <div class="pain-card">
        <div class="pain-old">传统痛点：不会建模、改图慢、熬夜 3 天</div>
        <div class="pain-new">✓ 一句话 / 传平面自动建真 3D</div>
        <div class="pain-desc">自动识别 DXF 与平面图墙体，实时拉层高、60+ 家具 0mm 贴墙吸附，小白零建模基础也能出精准透视。</div>
      </div>
      <div class="pain-card">
        <div class="pain-old">传统痛点：不会写提示词、多角度风格飘</div>
        <div class="pain-new">✓ 6 套工作坊模板 + 2×2 宫格同生</div>
        <div class="pain-desc">画个红箭头即可 4 阶段自动出图，多房间同框渲染锁定材质与光影，告别 AI 抽卡，成本直降 70%。</div>
      </div>
      <div class="pain-card">
        <div class="pain-old">传统痛点：只有效果图，落不了工地</div>
        <div class="pain-new">✓ CAD + BOM + 提案 PDF 一键齐发</div>
        <div class="pain-desc">同步输出 4 张国标 CAD 施工图、12 区家具水电 Excel、3MB 微信画廊 PDF、SU/Blender 模型与 60s 剪映草稿。</div>
      </div>
    </div>
  </section>

  <!-- CH 2 (7.5 - 16.0s): 极简零门槛界面与工作坊模板 -->
  <section class="scene" id="c2">
    <div class="app-rig" id="c2-rig">
      <div class="app-bar">
        <div class="dots"><div class="dot" style="background:#ff5f56"></div><div class="dot" style="background:#ffbd2e"></div><div class="dot" style="background:#27c93f"></div><div class="brand-mini">造境 <span>STUDIO</span></div></div>
        <div class="seg-bar"><div class="seg active">智能体</div><div class="seg">双屏协同</div><div class="seg">无限画布</div></div>
        <div class="bar-actions"><div class="bar-btn">4 阶段集成流</div><div class="bar-btn">资产包 &amp; BOM</div><div class="bar-btn">成果库</div><div class="bar-btn hi">导出提案 PPT</div></div>
      </div>
      <div class="c2-body">
        <div class="c2-left">
          <div style="font-size:15px;color:#ebd5ac;font-weight:600;">第 1 步 · 选择设计师人设（自动注入专业审美，免写长提示词）</div>
          <div class="persona-row">
            <div class="p-chip active" id="p-1">意式极简豪宅主案</div>
            <div class="p-chip">法式中古美学总监</div>
            <div class="p-chip">宋氏原木侘寂学者</div>
            <div class="p-chip">商业空间与庭院顾问</div>
          </div>
          <div style="font-size:15px;color:#ebd5ac;font-weight:600;margin-top:4px;">第 2 步 · 点选工作坊一键模板（内置 19 个行业标准 Skill）</div>
          <div class="ws-grid">
            <div class="ws-card active" id="ws-1"><div style="font-size:15px;font-weight:600;">别墅全案一键交付流</div><div style="font-size:12px;color:#a1a1aa;margin-top:5px;">平面 → 3D → 宫格出图 → 3MB 微信 PDF</div></div>
            <div class="ws-card"><div style="font-size:15px;font-weight:600;">4 视角宫格同生 · 切分放大</div><div style="font-size:12px;color:#a1a1aa;margin-top:5px;">一次锁定全屋木石光影 · 省 70% 成本</div></div>
            <div class="ws-card"><div style="font-size:15px;font-weight:600;">毛坯 / 旧房一键软装精装</div><div style="font-size:12px;color:#a1a1aa;margin-top:5px;">锁定原房梁柱窗洞 · 1 分钟出对比</div></div>
            <div class="ws-card"><div style="font-size:15px;font-weight:600;">三图同参精准控图</div><div style="font-size:12px;color:#a1a1aa;margin-top:5px;">结构底图 + 氛围参考 + 真实材质小样</div></div>
          </div>
          <div class="prompt-box">
            <div style="font-size:13px;color:#9a9aa6;margin-bottom:8px;">第 3 步 · 像微信聊天一样说需求，点「建 3D」或「发送」即可自动编排：</div>
            <div style="font-size:17px;color:#fff;min-height:48px;" id="c2-typed"></div>
            <div style="display:flex;justify-content:flex-end;gap:10px;margin-top:12px;">
              <div id="c2-btn3d" style="padding:8px 22px;border-radius:9px;background:#d4b483;color:#09090b;font-weight:700;font-size:15px;">建 3D</div>
              <div style="padding:8px 20px;border-radius:9px;background:#252530;color:#fff;font-size:15px;">全自动执行</div>
            </div>
          </div>
        </div>
        <div class="c2-right">
          <div style="font-size:24px;font-weight:600;color:#fff;">为什么小白设计师 3 分钟就能上手？</div>
          <div class="callout-box"><div style="font-size:18px;font-weight:600;color:#f3ddb1;">① 双屏协同，所见即所得</div><div style="font-size:14px;color:#c7c4bc;margin-top:6px;">左侧自然语言智能体自动调用 19 个行业技能，右侧实时预览 3D、画布与成果，无需任何代码或复杂参数。</div></div>
          <div class="callout-box"><div style="font-size:18px;font-weight:600;color:#f3ddb1;">② 全程自动化进度反馈 + 质检门禁</div><div style="font-size:14px;color:#c7c4bc;margin-top:6px;">每一步都有清晰状态提示，自动核查家具穿墙、房间漏图与图纸错别字，不达标自动修正。</div></div>
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:14px;margin-top:auto;">
            <img src="./assets/r_rec.png" style="width:100%;height:260px;object-fit:cover;border-radius:12px;border:1px solid rgba(212,180,131,0.4);"/>
            <img src="./assets/r_kit.png" style="width:100%;height:260px;object-fit:cover;border-radius:12px;border:1px solid rgba(212,180,131,0.4);"/>
          </div>
        </div>
      </div>
    </div>
    <div class="om-cursor" id="cur-c2" style="left:220px;top:240px;">
      <svg width="24" height="24" viewBox="0 0 24 24"><path d="M2 2 L19 14 L11 15 L7 22 Z" fill="#fff" stroke="#000" stroke-width="1.5"/></svg>
      <div class="om-tag" style="background:#d4b483;">零门槛三步上手</div>
    </div>
    <div class="step-banner"><span class="step-num">STEP 1</span><span class="step-txt">极简界面 · 选人设、点工作坊模板、像聊天一样提需求，3 分钟零门槛上手</span></div>
  </section>

  <!-- CH 3 (16.0 - 25.5s): 核心优势① 真 3D 毫米建模 -->
  <section class="scene" id="c3">
    <div class="app-rig" id="c3-rig">
      <div class="app-bar">
        <div class="dots"><div class="dot" style="background:#ff5f56"></div><div class="dot" style="background:#ffbd2e"></div><div class="dot" style="background:#27c93f"></div><div class="brand-mini">造境 <span>3D 毫米工作室</span></div></div>
        <div class="seg-bar"><div class="seg">智能体</div><div class="seg active">双屏协同</div><div class="seg">无限画布</div></div>
        <div class="bar-actions"><div class="bar-btn hi">Blender / SU / D5 5 格式同步</div></div>
      </div>
      <div class="c3-body">
        <div class="c3-left">
          <div style="font-size:14px;color:#ebd5ac;font-weight:600;">真实客户《一层平面图.pdf》激光解析</div>
          <div class="plan-box"><img src="./assets/plan.png"/><div class="laser" id="c3-laser"></div></div>
          <div class="sl-card">
            <div style="display:flex;justify-content:space-between;font-size:14px;"><span>全局层高实时调节</span><span id="c3-hv" style="color:#f3ddb1;font-family:monospace;">2,800 mm</span></div>
            <div class="sl-track"><div class="sl-fill" id="c3-hf"></div><div class="sl-knob" id="c3-hk"></div></div>
          </div>
          <div class="sl-card">
            <div style="display:flex;justify-content:space-between;font-size:14px;"><span>物理日照时段模拟</span><span id="c3-dv" style="color:#5eead4;font-family:monospace;">09:00</span></div>
            <div class="sl-track"><div class="sl-fill" id="c3-df" style="background:#5eead4;width:20%"></div><div class="sl-knob" id="c3-dk" style="left:20%;border-color:#5eead4"></div></div>
          </div>
          <div id="c3-cta" style="margin-top:auto;padding:13px;border-radius:10px;background:#d4b483;color:#09090b;text-align:center;font-weight:700;font-size:15px;">锁定当前 3D 机位 · 直出效果图</div>
        </div>
        <div style="padding:20px;display:flex;flex-direction:column;gap:12px;">
          <div class="vp-wrap">
            <img class="vp-img" id="c3-v0" src="./assets/wb_rec.png"/>
            <img class="vp-img" id="c3-v1" src="./assets/wb_din.png"/>
            <img class="vp-img" id="c3-v2" src="./assets/wb_kit.png"/>
            <img class="vp-img" id="c3-v3" src="./assets/wb_bed.png"/>
            <div style="position:absolute;left:18px;top:18px;padding:8px 16px;border-radius:8px;background:rgba(12,12,16,0.85);border:1px solid #d4b483;color:#f3ddb1;font-size:14px;">真实 Blender 5.2.1 白模透视 · 100% 忠于平面尺寸</div>
            <div style="position:absolute;right:18px;top:18px;padding:8px 16px;border-radius:8px;background:rgba(16,42,32,0.88);border:1px solid #34d399;color:#6ee7b7;font-size:14px;">0mm 家具穿墙校验 ✓</div>
          </div>
          <div style="display:grid;grid-template-columns:repeat(4,1fr);gap:10px;">
            <div style="padding:10px;border-radius:8px;background:#1c1b18;border:1px solid #d4b483;color:#f3ddb1;text-align:center;font-size:13px;">CAM 01 · 会客厅</div>
            <div style="padding:10px;border-radius:8px;background:#181820;border:1px solid rgba(255,255,255,0.08);color:#c7c4bc;text-align:center;font-size:13px;">CAM 02 · 8座餐厅</div>
            <div style="padding:10px;border-radius:8px;background:#181820;border:1px solid rgba(255,255,255,0.08);color:#c7c4bc;text-align:center;font-size:13px;">CAM 03 · U型明厨</div>
            <div style="padding:10px;border-radius:8px;background:#181820;border:1px solid rgba(255,255,255,0.08);color:#c7c4bc;text-align:center;font-size:13px;">CAM 05 · 一层客卧</div>
          </div>
        </div>
        <div style="padding:20px;background:#121217;border-left:1px solid rgba(255,255,255,0.07);display:flex;flex-direction:column;gap:12px;">
          <div style="font-size:15px;font-weight:600;color:#fff;">为什么真 3D 是最大护城河？</div>
          <div style="font-size:13px;color:#a1a1aa;line-height:1.65;">普通 AI 生图只能“猜”空间，墙体门窗经常跑偏；造境先建毫米级真 3D，再用白模锁定视角出图，确保<strong style="color:#f3ddb1;">尺寸精准、可进工地</strong>。</div>
          <div style="padding:12px;border-radius:10px;background:#181820;border:1px solid rgba(52,211,153,0.3);font-size:13px;color:#6ee7b7;line-height:1.8;">
            ✓ 支持 DXF 双线合墙还原墙厚<br/>
            ✓ 60+ 家具贴墙自动吸附<br/>
            ✓ 80° 互动开门 &amp; WASD 漫游<br/>
            ✓ 导出 .blend/.glb/.fbx/SU.rb
          </div>
        </div>
      </div>
    </div>
    <div class="om-cursor" id="cur-c3" style="left:200px;top:495px;">
      <svg width="24" height="24" viewBox="0 0 24 24"><path d="M2 2 L19 14 L11 15 L7 22 Z" fill="#fff" stroke="#000" stroke-width="1.5"/></svg>
      <div class="om-tag" style="background:#5eead4;">实时调层高与机位</div>
    </div>
    <div class="step-banner"><span class="step-num">STEP 2</span><span class="step-txt">核心优势① · 平面/DXF 一键建真 3D：拉层高、家具 0mm 吸附、WASD 锁定精准相机</span></div>
  </section>

  <!-- CH 4 (25.5 - 37.5s): 核心优势② 4 阶段集成工作流 -->
  <section class="scene" id="c4">
    <div class="app-rig" id="c4-rig">
      <div class="app-bar">
        <div class="dots"><div class="dot" style="background:#ff5f56"></div><div class="dot" style="background:#ffbd2e"></div><div class="dot" style="background:#27c93f"></div><div class="brand-mini">造境 <span>4 阶段集成工作流</span></div></div>
        <div class="stage-pills">
          <div class="st-pill active" id="c4-s0">① 批量白模</div>
          <div class="st-pill" id="c4-s1">② 软装体量深化</div>
          <div class="st-pill" id="c4-s2">③ 排除布局风格渲染</div>
          <div class="st-pill" id="c4-s3">④ 反 CG / GI 精修</div>
        </div>
        <div class="bar-actions"><div class="bar-btn hi">双击图片 · 全屏滚轮灯箱</div></div>
      </div>
      <div class="c4-cols">
        <div class="rm-col">
          <div style="display:flex;justify-content:space-between;align-items:center;"><strong style="font-size:16px;">图 1 · 会客厅</strong><span style="font-size:12px;padding:3px 9px;border-radius:6px;background:rgba(239,68,68,0.2);color:#fca5a5;border:1px solid #ef4444;">↗ 内置画红箭头</span></div>
          <div class="rm-plan"><img src="./assets/plan.png"/><svg style="position:absolute;inset:0;width:100%;height:100%;" viewBox="0 0 360 225"><defs><marker id="ma" viewBox="0 0 10 10" refX="7" refY="5" markerWidth="6" markerHeight="6" orient="auto"><path d="M0 1 L10 5 L0 9 Z" fill="#ef4444"/></marker></defs><line class="c4-arr" x1="185" y1="168" x2="232" y2="74" stroke="#ef4444" stroke-width="5" stroke-dasharray="120" stroke-dashoffset="120" marker-end="url(#ma)"/><circle cx="185" cy="168" r="6" fill="#ef4444" stroke="#fff" stroke-width="2"/></svg></div>
          <div style="font-size:12px;color:#ebd5ac;background:#1c1c26;padding:8px 10px;border-radius:8px;">单列覆写：烟熏橡木 + 黑白根奢石</div>
          <div class="rm-render"><img src="./assets/wb_rec.png"/><img class="rm-wipe" src="./assets/r_rec.png"/><div class="rm-bar"></div></div>
        </div>
        <div class="rm-col">
          <div style="display:flex;justify-content:space-between;align-items:center;"><strong style="font-size:16px;">图 2 · 8座餐厅</strong><span style="font-size:12px;color:#6ee7b7;">自动识别朝向</span></div>
          <div class="rm-plan"><img src="./assets/plan.png"/><svg style="position:absolute;inset:0;width:100%;height:100%;" viewBox="0 0 360 225"><line class="c4-arr" x1="195" y1="165" x2="145" y2="85" stroke="#ef4444" stroke-width="5" stroke-dasharray="120" stroke-dashoffset="120" marker-end="url(#ma)"/><circle cx="195" cy="165" r="6" fill="#ef4444" stroke="#fff" stroke-width="2"/></svg></div>
          <div style="font-size:12px;color:#ebd5ac;background:#1c1c26;padding:8px 10px;border-radius:8px;">单列覆写：暖棕鞍革餐椅 + 环形吊灯</div>
          <div class="rm-render"><img src="./assets/wb_din.png"/><img class="rm-wipe" src="./assets/r_din.png"/><div class="rm-bar"></div></div>
        </div>
        <div class="rm-col">
          <div style="display:flex;justify-content:space-between;align-items:center;"><strong style="font-size:16px;">图 3 · U型明厨</strong><span style="font-size:12px;color:#6ee7b7;">自动识别朝向</span></div>
          <div class="rm-plan"><img src="./assets/plan.png"/><svg style="position:absolute;inset:0;width:100%;height:100%;" viewBox="0 0 360 225"><line class="c4-arr" x1="165" y1="150" x2="165" y2="62" stroke="#ef4444" stroke-width="5" stroke-dasharray="120" stroke-dashoffset="120" marker-end="url(#ma)"/><circle cx="165" cy="150" r="6" fill="#ef4444" stroke="#fff" stroke-width="2"/></svg></div>
          <div style="font-size:12px;color:#ebd5ac;background:#1c1c26;padding:8px 10px;border-radius:8px;">单列覆写：冷灰岩板 + 江南窗景</div>
          <div class="rm-render"><img src="./assets/wb_kit.png"/><img class="rm-wipe" src="./assets/r_kit.png"/><div class="rm-bar"></div></div>
        </div>
        <div class="rm-col">
          <div style="display:flex;justify-content:space-between;align-items:center;"><strong style="font-size:16px;">图 4 · 一层客卧</strong><span style="font-size:12px;color:#34d399;">补齐人工遗漏</span></div>
          <div class="rm-plan"><img src="./assets/plan.png"/><svg style="position:absolute;inset:0;width:100%;height:100%;" viewBox="0 0 360 225"><line class="c4-arr" x1="210" y1="182" x2="132" y2="128" stroke="#ef4444" stroke-width="5" stroke-dasharray="120" stroke-dashoffset="120" marker-end="url(#ma)"/><circle cx="210" cy="182" r="6" fill="#ef4444" stroke="#fff" stroke-width="2"/></svg></div>
          <div style="font-size:12px;color:#ebd5ac;background:#1c1c26;padding:8px 10px;border-radius:8px;">单列覆写：暖微水泥 + 晨光纱帘</div>
          <div class="rm-render"><img src="./assets/wb_bed.png"/><img class="rm-wipe" src="./assets/r_bed.png"/><div class="rm-bar"></div></div>
        </div>
      </div>
    </div>
    <div class="om-cursor" id="cur-c4" style="left:280px;top:310px;">
      <svg width="24" height="24" viewBox="0 0 24 24"><path d="M2 2 L19 14 L11 15 L7 22 Z" fill="#fff" stroke="#000" stroke-width="1.5"/></svg>
      <div class="om-tag" style="background:#ef4444;color:#fff;">画红箭头 · 4步批量出图</div>
    </div>
    <div class="step-banner"><span class="step-num">STEP 3</span><span class="step-txt">核心优势② · 4 阶段集成流：画红箭头定视角 → 白模深化 → 排除布局上材质 → 反 CG 精修</span></div>
  </section>

  <!-- CH 5 (37.5 - 47.5s): 核心优势③ 无限画布多视角宫格 & 日夜重打光 -->
  <section class="scene" id="c5">
    <div class="app-rig" id="c5-rig">
      <div class="app-bar">
        <div class="dots"><div class="dot" style="background:#ff5f56"></div><div class="dot" style="background:#ffbd2e"></div><div class="dot" style="background:#27c93f"></div><div class="brand-mini">造境 <span>无限节点画布</span></div></div>
        <div class="seg-bar"><div class="seg">智能体</div><div class="seg">双屏协同</div><div class="seg active">无限画布</div></div>
        <div class="bar-actions"><div class="bar-btn hi">多视角绝对一致 · 成本降 70%</div></div>
      </div>
      <div class="c5-canvas">
        <svg style="position:absolute;inset:0;width:100%;height:100%;pointer-events:none;">
          <path id="c5-w1" d="M 488 370 C 570 370, 570 370, 648 370" fill="none" stroke="#d4b483" stroke-width="3.5" stroke-dasharray="180" stroke-dashoffset="180"/>
          <path id="c5-w2" d="M 1078 370 C 1150 370, 1150 400, 1218 400" fill="none" stroke="#5eead4" stroke-width="3.5" stroke-dasharray="220" stroke-dashoffset="220"/>
        </svg>
        <div class="n-card" id="c5-n1" style="left:58px;top:165px;width:430px;">
          <div style="font-size:17px;font-weight:600;color:#f3ddb1;">① 2×2 多视角宫格同生</div>
          <div style="font-size:12px;color:#9a9aa6;margin-top:3px;">4 个房间一次同框渲染，木石纹理与色温 100% 统一</div>
          <div class="n-img" style="height:260px;"><img src="./assets/grid_2x2.png"/></div>
        </div>
        <div class="n-card" id="c5-n2" style="left:648px;top:165px;width:430px;border-color:#34d399;">
          <div style="font-size:17px;font-weight:600;color:#6ee7b7;">② 自动切分 + 2K 高清放大</div>
          <div style="font-size:12px;color:#9a9aa6;margin-top:3px;">自动去黑缝裁边，Lanczos 锐化拆成 4 张独立大图</div>
          <div class="n-img" style="height:260px;"><img src="./assets/r_rec.png"/></div>
        </div>
        <div class="n-card" id="c5-n3" style="left:1218px;top:155px;width:500px;border-color:#5eead4;">
          <div style="font-size:17px;font-weight:600;color:#5eead4;">③ 同机位日景 → 蓝调黄昏重打光</div>
          <div style="font-size:12px;color:#9a9aa6;margin-top:3px;">99.9% 像素锁定几何不变 · 一键切换 5500K / 2700K 光影</div>
          <div class="n-img" style="height:310px;">
            <img src="./assets/r_day.png" style="position:absolute;inset:0;"/>
            <img id="c5-dusk" src="./assets/r_dsk.png" style="position:absolute;inset:0;clip-path:inset(0 100% 0 0);"/>
            <div id="c5-bar" style="position:absolute;top:0;bottom:0;left:0%;width:3px;background:#5eead4;box-shadow:0 0 18px #5eead4;"></div>
          </div>
          <div style="margin-top:10px;display:flex;justify-content:space-between;font-size:13px;color:#ebd5ac;">
            <span>伞骨 / 躺椅 / 砖缝偏移：0.00 px</span><span>一键双光影提案</span>
          </div>
        </div>
      </div>
    </div>
    <div class="step-banner"><span class="step-num">STEP 4</span><span class="step-txt">核心优势③ · 无限节点画布：2×2 宫格同生省 70% 成本 + 99.9% 锁定日转蓝调黄昏</span></div>
  </section>

  <!-- CH 6 (47.5 - 55.5s): CC0 PBR 材质资产包 + 12 区 BOM 水电清单 -->
  <section class="scene" id="c6">
    <div class="app-rig" id="c6-rig">
      <div class="app-bar">
        <div class="dots"><div class="dot" style="background:#ff5f56"></div><div class="dot" style="background:#ffbd2e"></div><div class="dot" style="background:#27c93f"></div><div class="brand-mini">造境 <span>CC0 资产包中心 &amp; 12 区 BOM 水电清单</span></div></div>
        <div class="bar-actions"><div class="bar-btn hi">Mac / Win 轻量包 · 离线资产自主升级</div></div>
      </div>
      <div class="c6-grid">
        <div style="background:#14141b;border:1px solid rgba(255,255,255,0.08);border-radius:16px;padding:22px;">
          <div style="font-size:20px;font-weight:600;color:#f3ddb1;">24 款 CC0 建筑级 PBR 材质 + 4 套按需离线包</div>
          <div style="font-size:13px;color:#9a9aa6;margin-top:6px;">基础安装包小巧秒装，同事可自主导入 ambientCG / Poly Haven 材质包与自定义 .glb 家具模型</div>
          <div class="swatch-grid">
            <div class="sw-card"><div class="sw-color" style="background:#4A3C31"></div><div style="font-size:13px;">烟熏直纹橡木</div><div style="font-size:11px;color:#8b8b96;">ambientCG</div></div>
            <div class="sw-card"><div class="sw-color" style="background:#1E1D1A"></div><div style="font-size:13px;">黑白根奢石</div><div style="font-size:11px;color:#8b8b96;">ambientCG</div></div>
            <div class="sw-card"><div class="sw-color" style="background:#D9CEBC"></div><div style="font-size:13px;">罗马米黄洞石</div><div style="font-size:11px;color:#8b8b96;">ambientCG</div></div>
            <div class="sw-card"><div class="sw-color" style="background:#D8D2C5"></div><div style="font-size:13px;">暖米灰微水泥</div><div style="font-size:11px;color:#8b8b96;">ambientCG</div></div>
            <div class="sw-card"><div class="sw-color" style="background:#DFD9CE"></div><div style="font-size:13px;">燕麦粗麻雪尼尔</div><div style="font-size:11px;color:#8b8b96;">CC0 Fabric</div></div>
            <div class="sw-card"><div class="sw-color" style="background:#B7AA88"></div><div style="font-size:13px;">拉丝香槟古铜</div><div style="font-size:11px;color:#8b8b96;">CC0 Metal</div></div>
            <div class="sw-card"><div class="sw-color" style="background:#6C7072"></div><div style="font-size:13px;">江南青石汀步</div><div style="font-size:11px;color:#8b8b96;">CC0 Stone</div></div>
            <div class="sw-card"><div class="sw-color" style="background:#1A4331"></div><div style="font-size:13px;">深森墨绿漆</div><div style="font-size:11px;color:#8b8b96;">CC0 Plaster</div></div>
          </div>
          <div style="margin-top:20px;padding:14px 16px;border-radius:12px;background:#1a1a23;border:1px solid rgba(52,211,153,0.3);font-size:13px;color:#6ee7b7;">
            ✓ 支持一键复制 AI 材质控图词，直接联动「三图同参」指哪换哪
          </div>
        </div>
        <div style="background:#14141b;border:1px solid rgba(212,180,131,0.35);border-radius:16px;padding:22px;">
          <div style="font-size:20px;font-weight:600;color:#fff;">全屋 12 区家具 BOM &amp; 水电点位自动汇总（Excel 直开）</div>
          <div style="font-size:13px;color:#9a9aa6;margin-top:6px;">从 3D 场景直接算量，自动按 MakeNest 标准核查 600mm / 400mm 定制柜体模数</div>
          <table class="bom-tbl">
            <thead><tr><th>功能区</th><th>家具 / 定制件</th><th>精确尺寸 (mm)</th><th>模数核查</th><th>水电点位</th></tr></thead>
            <tbody>
              <tr><td style="color:#f3ddb1">会客厅</td><td>L型模块沙发</td><td>3400×1000×820</td><td style="color:#6ee7b7">✓ 标准尺度</td><td style="color:#5eead4">开关4 · 五孔8 · 16A×1</td></tr>
              <tr><td style="color:#f3ddb1">餐厅</td><td>餐边柜操作台</td><td>3200×420×900</td><td style="color:#6ee7b7">✓ 符合 400mm</td><td style="color:#5eead4">开关2 · 五孔5 · 给水1</td></tr>
              <tr><td style="color:#f3ddb1">厨房</td><td>U型定制橱柜</td><td>3600×600×880</td><td style="color:#6ee7b7">✓ 符合 600mm</td><td style="color:#5eead4">五孔6 · 16A×2 · 地漏1</td></tr>
              <tr><td style="color:#f3ddb1">客卧</td><td>通顶定制衣柜</td><td>2200×600×3200</td><td style="color:#6ee7b7">✓ 符合 600mm</td><td style="color:#5eead4">双控2 · 五孔5 · 网口1</td></tr>
              <tr><td style="color:#f3ddb1">客卫</td><td>悬浮大理石台盆</td><td>1100×520×850</td><td style="color:#6ee7b7">✓ 干湿分离</td><td style="color:#5eead4">防溅3 · 给水3 · 地漏2</td></tr>
              <tr><td style="color:#f3ddb1">后花园</td><td>遮阳伞与躺椅</td><td>2600×2600×2400</td><td style="color:#6ee7b7">✓ 户外尺度</td><td style="color:#5eead4">IP65防水×2 · 地漏2</td></tr>
            </tbody>
          </table>
          <div style="margin-top:24px;display:flex;gap:12px;">
            <div style="padding:10px 18px;border-radius:9px;background:#d4b483;color:#09090b;font-weight:700;font-size:14px;">✓ 已导出 全屋家具BOM清单.csv</div>
            <div style="padding:10px 18px;border-radius:9px;background:#1f2e28;border:1px solid #34d399;color:#6ee7b7;font-size:14px;">✓ 已导出 全屋水电点位表.csv（共 63 点位）</div>
          </div>
        </div>
      </div>
    </div>
    <div class="step-banner"><span class="step-num">STEP 5</span><span class="step-txt">从方案延伸到落地 · 24 款 CC0 PBR 材质 + 一键算清全屋 12 区家具 BOM 与水电点位</span></div>
  </section>

  <!-- CH 7 (55.5 - 67.0s): 产品级交付红线体检与全套成果 -->
  <section class="scene" id="c7">
    <div class="app-rig" id="c7-rig">
      <div class="app-bar">
        <div class="dots"><div class="dot" style="background:#ff5f56"></div><div class="dot" style="background:#ffbd2e"></div><div class="dot" style="background:#27c93f"></div><div class="brand-mini">造境 <span>产品级工程交付体检 &amp; 全套成果包</span></div></div>
        <div class="bar-actions"><div class="bar-btn hi">全部 5 大类成果 · 100% 达标放行</div></div>
      </div>
      <div class="c7-grid">
        <div style="background:#14141b;border:1px solid rgba(212,180,131,0.35);border-radius:16px;padding:24px;display:flex;flex-direction:column;gap:14px;">
          <div style="font-size:21px;font-weight:600;color:#fff;">自动拦截人工常见低级失误，确保交付 100% 专业</div>
          <div class="a-row"><div><div style="font-size:16px;font-weight:600;">DraftSeal 4 张国标 CAD 施工套图</div><div style="font-size:12px;color:#9a9aa6;margin-top:3px;">平面 / 拆改 / 水电 / 吊顶 · 保存后 4/4 DXF 独立重读核验</div></div><div class="pass-tag">PASS</div></div>
          <div class="a-row"><div><div style="font-size:16px;font-weight:600;">平面空间清单 vs 效果图覆盖率对账</div><div style="font-size:12px;color:#9a9aa6;margin-top:3px;">自动补齐客卧 / 客卫 / 前庭院 · 8/8 全空间 100% 覆盖</div></div><div class="pass-tag">PASS</div></div>
          <div class="a-row"><div><div style="font-size:16px;font-weight:600;">中英文标注拼写 &amp; 机位方向自动核验</div><div style="font-size:12px;color:#9a9aa6;margin-top:3px;">0 处错别字 · 左下角 SVG 小地图视锥 100% 与 3D 相机一致</div></div><div class="pass-tag">PASS</div></div>
          <div class="a-row"><div><div style="font-size:16px;font-weight:600;">暗黑画廊商业提案 PDF（含 3MB 微信直传版）</div><div style="font-size:12px;color:#9a9aa6;margin-top:3px;">无损大屏版 + 3MB 手机秒开版同步输出，发微信直接签单</div></div><div class="pass-tag">PASS</div></div>
          <div class="a-row"><div><div style="font-size:16px;font-weight:600;">3D 工程 5 格式 + 60s 剪映漫游草稿包</div><div style="font-size:12px;color:#9a9aa6;margin-top:3px;">.blend/.glb/.obj/.fbx/SU.rb + 剪映多轨草稿一键导入</div></div><div class="pass-tag">PASS</div></div>
        </div>
        <div class="iso-stage">
          <div class="iso-card" id="c7-i1"><img src="./assets/r_kit.png"/><div style="padding:12px 16px;font-size:14px;color:#f3ddb1;font-weight:600;">U 型明厨实拍 · 暗黑画廊提案 PDF（3MB 微信版）</div></div>
          <div class="iso-card" id="c7-i2"><img src="./assets/r_fyd.png"/><div style="padding:12px 16px;font-size:14px;color:#6ee7b7;font-weight:600;">前庭院归家汀步 · 100% 补齐漏出空间</div></div>
          <div class="iso-card" id="c7-i3"><img src="./assets/r_dsk.png"/><div style="padding:12px 16px;font-size:14px;color:#5eead4;font-weight:600;">后花园蓝调黄昏 · 同步交付 60s 剪映漫游视频</div></div>
        </div>
      </div>
    </div>
    <div class="step-banner"><span class="step-num">STEP 6</span><span class="step-txt">产品级交付闭环 · 5 项红线自动体检 100% PASS，CAD / BOM / 3MB 微信 PDF / 剪映一键打包</span></div>
  </section>

  <!-- CH 8 (67.0 - 75.0s): 总结与行动号召 -->
  <section class="scene" id="c8">
    <img src="./assets/r_rec.png" style="position:absolute;inset:0;width:100%;height:100%;object-fit:cover;opacity:0.18;filter:blur(14px);"/>
    <div style="position:relative;z-index:2;text-align:center;">
      <div style="font-size:17px;letter-spacing:5px;color:#d4b483;">DESIGN WORKBENCH  ·  MAC &amp; WINDOWS</div>
      <div style="font-size:88px;font-weight:600;letter-spacing:10px;margin:16px 0;background:linear-gradient(180deg,#fff,#e8d3ab);-webkit-background-clip:text;-webkit-text-fill-color:transparent;">造 境 工 作 台</div>
      <div style="font-size:28px;color:#e5dfd3;font-weight:300;letter-spacing:2px;">让每一位设计师，都能在 5 分钟内交付大师级空间全案</div>
      <div class="kpi-row">
        <div class="kpi-box"><div style="font-size:46px;font-weight:600;color:#f3ddb1;">3天 → 5分钟</div><div style="font-size:15px;color:#a1a1aa;margin-top:8px;">从平面图到全套可落地交付</div></div>
        <div class="kpi-box"><div style="font-size:46px;font-weight:600;color:#6ee7b7;">100% 覆盖</div><div style="font-size:15px;color:#a1a1aa;margin-top:8px;">真 3D 锁定 + 自动拦截漏图与错字</div></div>
        <div class="kpi-box"><div style="font-size:46px;font-weight:600;color:#5eead4;">19 技能 · 6 模板</div><div style="font-size:15px;color:#a1a1aa;margin-top:8px;">零提示词门槛 · 离线资产包自主升级</div></div>
      </div>
    </div>
  </section>
</div>

<script>
  const tl = gsap.timeline({ paused: true });
  tl.to('#prog', { width: '100%', duration: 75, ease: 'none' }, 0);

  // CH 1 (0.0 - 7.5s)
  tl.set('#c1', { opacity: 1 }, 0)
    .to('.c1-badge', { opacity: 1, duration: 0.7 }, 0.1)
    .to('.c1-h1', { opacity: 1, y: 0, duration: 0.85, ease: 'power4.out' }, 0.35)
    .to('.c1-sub', { opacity: 1, duration: 0.7 }, 0.85)
    .to('.pain-card', { opacity: 1, y: 0, stagger: 0.35, duration: 0.75, ease: 'back.out(1.3)' }, 1.4)
    .to('#c1', { opacity: 0, scale: 1.04, duration: 0.5 }, 7.0);

  // CH 2 (7.5 - 16.0s)
  const samplePrompt = '按客户《一层平面图.pdf》搭建 3,400mm 层高 3D 模型，按意式轻奢风格批量出全屋 8 区一致效果图 + 施工图 + 3MB 微信提案 PDF';
  tl.set('#c2', { opacity: 1 }, 7.4)
    .fromTo('#c2-rig', { opacity: 0, scale: 0.92, rotateX: 6 }, { opacity: 1, scale: 1, rotateX: 0, duration: 0.8, ease: 'power4.out' }, 7.5)
    .to('#cur-c2', { left: 260, top: 380, duration: 1.2, ease: 'power2.inOut' }, 8.6)
    .to({}, { duration: 3.2, onUpdate: function() {
      const n = Math.floor(this.progress() * samplePrompt.length);
      document.getElementById('c2-typed').textContent = samplePrompt.slice(0, n) + (n < samplePrompt.length ? '|' : '');
    }}, 10.6)
    .to('#cur-c2', { left: 660, top: 855, duration: 1.0, ease: 'power3.inOut' }, 13.5)
    .to('#c2-btn3d', { scale: 1.08, boxShadow: '0 0 32px rgba(212,180,131,0.8)', duration: 0.35, yoyo: true, repeat: 1 }, 14.5)
    .to('#c2', { opacity: 0, duration: 0.45 }, 15.6);

  // CH 3 (16.0 - 25.5s)
  tl.set('#c3', { opacity: 1 }, 15.95)
    .fromTo('#c3-rig', { opacity: 0, scale: 0.93 }, { opacity: 1, scale: 1, duration: 0.75, ease: 'power4.out' }, 16.0)
    .fromTo('#c3-laser', { y: 0 }, { y: 306, duration: 1.8, repeat: 4, ease: 'none' }, 16.1)
    .set('#c3-v0', { opacity: 1 }, 16.0)
    .to('#c3-hf', { width: '84%', duration: 2.2, ease: 'power2.inOut' }, 17.0)
    .to('#c3-hk', { left: '84%', duration: 2.2, ease: 'power2.inOut', onUpdate: function() {
      document.getElementById('c3-hv').textContent = Math.round(2800 + this.progress() * 600).toLocaleString() + ' mm';
    }}, 17.0)
    .to('#cur-c3', { left: 365, top: 495, duration: 2.2, ease: 'power2.inOut' }, 17.0)
    .to('#c3-df', { width: '78%', duration: 1.8, ease: 'power2.inOut' }, 19.6)
    .to('#c3-dk', { left: '78%', duration: 1.8, ease: 'power2.inOut', onUpdate: function() {
      const hr = 9 + this.progress() * 7.5;
      document.getElementById('c3-dv').textContent = String(Math.floor(hr)).padStart(2,'0') + ':' + String(Math.floor((hr%1)*60)).padStart(2,'0');
    }}, 19.6)
    .to('#c3-v1', { opacity: 1, duration: 0.4 }, 18.6)
    .to('#c3-v2', { opacity: 1, duration: 0.4 }, 20.6)
    .to('#c3-v3', { opacity: 1, duration: 0.4 }, 22.4)
    .to('#cur-c3', { left: 260, top: 865, duration: 1.0, ease: 'power3.out' }, 23.2)
    .to('#c3-cta', { scale: 1.04, duration: 0.3, yoyo: true, repeat: 1 }, 24.4)
    .to('#c3', { opacity: 0, duration: 0.45 }, 25.1);

  // CH 4 (25.5 - 37.5s)
  tl.set('#c4', { opacity: 1 }, 25.45)
    .fromTo('#c4-rig', { opacity: 0, scale: 0.93, rotateY: -5 }, { opacity: 1, scale: 1, rotateY: 0, duration: 0.8, ease: 'power4.out' }, 25.5)
    .to('.c4-arr', { strokeDashoffset: 0, stagger: 0.2, duration: 1.1, ease: 'power2.out' }, 26.3)
    .to('#cur-c4', { left: 325, top: 242, duration: 1.0, ease: 'power2.out' }, 26.3)
    .call(() => { document.getElementById('c4-s0').className = 'st-pill done'; document.getElementById('c4-s1').className = 'st-pill active'; }, [], 28.6)
    .call(() => { document.getElementById('c4-s1').className = 'st-pill done'; document.getElementById('c4-s2').className = 'st-pill active'; }, [], 30.6)
    .to('#cur-c4', { left: 1180, top: 74, duration: 1.0, ease: 'power3.inOut' }, 29.8)
    .set('.rm-bar', { opacity: 1 }, 31.0)
    .to('.rm-wipe', { clipPath: 'inset(0 0% 0 0)', stagger: 0.25, duration: 2.0, ease: 'power2.inOut' }, 31.1)
    .to('.rm-bar', { left: '100%', stagger: 0.25, duration: 2.0, ease: 'power2.inOut' }, 31.1)
    .call(() => { document.getElementById('c4-s2').className = 'st-pill done'; document.getElementById('c4-s3').className = 'st-pill active'; }, [], 34.4)
    .to('#cur-c4', { left: 1365, top: 74, duration: 0.8, ease: 'power3.inOut' }, 34.0)
    .to('#c4', { opacity: 0, duration: 0.45 }, 37.1);

  // CH 5 (37.5 - 47.5s)
  tl.set('#c5', { opacity: 1 }, 37.45)
    .fromTo('#c5-rig', { opacity: 0, scale: 0.94 }, { opacity: 1, scale: 1, duration: 0.75, ease: 'power4.out' }, 37.5)
    .fromTo('#c5-n1', { opacity: 0, y: 30 }, { opacity: 1, y: 0, duration: 0.6, ease: 'back.out(1.4)' }, 37.9)
    .to('#c5-w1', { strokeDashoffset: 0, duration: 0.9, ease: 'power2.out' }, 38.6)
    .fromTo('#c5-n2', { opacity: 0, y: 30 }, { opacity: 1, y: 0, duration: 0.6, ease: 'back.out(1.4)' }, 39.4)
    .to('#c5-w2', { strokeDashoffset: 0, duration: 0.9, ease: 'power2.out' }, 40.1)
    .fromTo('#c5-n3', { opacity: 0, y: 30 }, { opacity: 1, y: 0, duration: 0.6, ease: 'back.out(1.4)' }, 40.9)
    .to('#c5-dusk', { clipPath: 'inset(0 0% 0 0)', duration: 3.6, ease: 'power2.inOut' }, 42.0)
    .to('#c5-bar', { left: '100%', duration: 3.6, ease: 'power2.inOut' }, 42.0)
    .to('#c5', { opacity: 0, duration: 0.45 }, 47.1);

  // CH 6 (47.5 - 55.5s)
  tl.set('#c6', { opacity: 1 }, 47.45)
    .fromTo('#c6-rig', { opacity: 0, scale: 0.94, y: 24 }, { opacity: 1, scale: 1, y: 0, duration: 0.8, ease: 'power4.out' }, 47.5)
    .fromTo('.sw-card', { opacity: 0, scale: 0.88 }, { opacity: 1, scale: 1, stagger: 0.08, duration: 0.45, ease: 'back.out(1.4)' }, 48.1)
    .to('#c6', { opacity: 0, duration: 0.45 }, 55.1);

  // CH 7 (55.5 - 67.0s)
  tl.set('#c7', { opacity: 1 }, 55.45)
    .fromTo('#c7-rig', { opacity: 0, scale: 0.94 }, { opacity: 1, scale: 1, duration: 0.75, ease: 'power3.out' }, 55.5)
    .to('.a-row', { opacity: 1, x: 0, stagger: 0.62, duration: 0.55, ease: 'power3.out' }, 56.1)
    .fromTo('#c7-i1', { opacity: 0, x: -60, y: -155, rotateY: -22, scale: 0.85 }, { opacity: 1, x: -75, y: -175, rotateY: -12, scale: 0.92, duration: 0.9, ease: 'power3.out' }, 56.6)
    .fromTo('#c7-i2', { opacity: 0, x: 80, y: 0, rotateY: -20, scale: 0.85 }, { opacity: 1, x: 70, y: -8, rotateY: -10, scale: 0.96, duration: 0.9, ease: 'power3.out' }, 57.5)
    .fromTo('#c7-i3', { opacity: 0, x: -40, y: 170, rotateY: -18, scale: 0.85 }, { opacity: 1, x: -50, y: 172, rotateY: -8, scale: 1.0, duration: 0.9, ease: 'power3.out' }, 58.4)
    .to('#c7', { opacity: 0, duration: 0.45 }, 66.6);

  // CH 8 (67.0 - 75.0s)
  tl.set('#c8', { opacity: 1 }, 66.95)
    .fromTo('#c8', { scale: 0.95 }, { scale: 1, duration: 1.1, ease: 'power3.out' }, 67.0)
    .to('.kpi-box', { opacity: 1, y: 0, stagger: 0.25, duration: 0.75, ease: 'back.out(1.4)' }, 67.8)
    .to('#c8', { opacity: 0, duration: 0.8 }, 74.2);

  window.__seek = (t) => { tl.time(t, false); };
</script>
</body>
</html>`

const htmlPath = join(WORK_DIR, 'index.html')
writeFileSync(htmlPath, html, 'utf-8')
console.log('✓ 75s OpenMotion HTML5 全功能宣传片工程已生成:', htmlPath)

const PORT = 9231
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

await cdp('Emulation.setDeviceMetricsOverride', { width: 1920, height: 1080, deviceScaleFactor: 1, mobile: false })
await new Promise((r) => setTimeout(r, 700))

const MP4_1080 = join(WORK_DIR, '造境工作台_75秒全功能产品宣传片_1080p.mp4')
const MP4_WX = join(WORK_DIR, '造境工作台_75秒全功能产品宣传片_微信版.mp4')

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

const TOTAL_FRAMES = 2250 // 75s @ 30fps
console.log('→ 正在通过 Chrome CDP + OpenMotion GSAP 3.14.2 逐帧渲染 2,250 帧 (75 秒 1080p @ 30fps)...')
const t0 = Date.now()

for (let f = 0; f < TOTAL_FRAMES; f++) {
  const sec = (f / 30).toFixed(4)
  await cdp('Runtime.evaluate', { expression: `window.__seek(${sec})` })
  const { data } = await cdp('Page.captureScreenshot', { format: 'jpeg', quality: 92 })
  const buf = Buffer.from(data, 'base64')
  if (!ff.stdin.write(buf)) {
    await new Promise((r) => ff.stdin.once('drain', r))
  }
  if (f % 300 === 0 && f > 0) {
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

console.log(`✓ 75s 1080p 原片：${MP4_1080} (${(statSync(MP4_1080).size / 1024 / 1024).toFixed(2)} MB)`)
console.log(`✓ 75s 720p 微信版：${MP4_WX} (${(statSync(MP4_WX).size / 1024 / 1024).toFixed(2)} MB)`)
console.log(`🎉 总耗时 ${((Date.now() - t0) / 1000).toFixed(1)} 秒！`)
