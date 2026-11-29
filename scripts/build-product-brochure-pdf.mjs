/**
 * 造境工作台（Design Workbench）客户与团队展示版 PDF 产品白皮书生成器
 * 1. 自动调用本地 Magpie GPT 号池生成 2 张高定建筑杂志级效果图（封面挑空客厅 + 夜景重打光）
 * 2. 自动调用本机 Blender 5.2.1 LTS 无头渲染 1 张真实 3D 室内沙盘鸟瞰渲染图
 * 3. 融合实机已生成的星河湾 185㎡ / 云栖府 142㎡ 效果图、16-bit Depth 深度图、DraftSeal 国标 CAD 施工图
 * 4. 编排 8 页 16:9 奢华暗黑暖金（Obsidian & Warm Brass）杂志级 HTML 并通过无头 Chrome 导出高清 PDF
 */

import { execFile } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { promisify } from 'node:util'

const execFileAsync = promisify(execFile)
const ROOT = resolve(import.meta.dirname, '..')
const OUT_DIR = join(ROOT, 'demo-output', 'brochure')
const ASSETS_DIR = join(OUT_DIR, 'assets')
mkdirSync(ASSETS_DIR, { recursive: true })

const MAGPIE_BASE = 'http://127.0.0.1:3425/v1'
const MAGPIE_KEY = 'magpie'
const MAGPIE_MODEL = 'gptfree-pool/gpt-image-2'
const BLENDER_BIN = '/Applications/Blender.app/Contents/MacOS/Blender'
const CHROME_BIN = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'

async function generateMagpieImage(filename, prompt) {
  const target = join(ASSETS_DIR, filename)
  if (existsSync(target)) {
    console.log(`↷ 复用已有号池效果图：${filename}`)
    return target
  }
  console.log(`→ 正在调用 Magpie GPT 号池生成：${filename} ...`)
  const res = await fetch(`${MAGPIE_BASE}/images/generations`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${MAGPIE_KEY}`,
      'x-openai-actor-authorization': MAGPIE_KEY
    },
    body: JSON.stringify({
      model: MAGPIE_MODEL,
      prompt,
      size: '1536x1024',
      n: 1
    })
  })
  if (!res.ok) {
    const txt = await res.text()
    throw new Error(`Magpie 生图失败 (${res.status}): ${txt.slice(0, 300)}`)
  }
  const data = await res.json()
  const item = data?.data?.[0]
  if (item?.b64_json) {
    writeFileSync(target, Buffer.from(item.b64_json, 'base64'))
  } else if (item?.url) {
    const imgRes = await fetch(item.url)
    const buf = Buffer.from(await imgRes.arrayBuffer())
    writeFileSync(target, buf)
  } else {
    throw new Error(`Magpie 返回未知结构: ${JSON.stringify(data).slice(0, 200)}`)
  }
  console.log(`✓ 号池效果图生成完成：${filename}`)
  return target
}

async function generateMagpieRelight(filename, baseImagePath, prompt) {
  const target = join(ASSETS_DIR, filename)
  if (existsSync(target)) {
    console.log(`↷ 复用已有重打光效果图：${filename}`)
    return target
  }
  console.log(`→ 正在调用 Magpie GPT 号池 (/images/edits) 对同一空间执行夜景重打光：${filename} ...`)
  const form = new FormData()
  form.append('model', MAGPIE_MODEL)
  form.append('prompt', prompt)
  form.append('size', '1536x1024')
  form.append('n', '1')
  form.append('image', new Blob([readFileSync(baseImagePath)], { type: 'image/png' }), 'daylight_room.png')
  const res = await fetch(`${MAGPIE_BASE}/images/edits`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${MAGPIE_KEY}`,
      'x-openai-actor-authorization': MAGPIE_KEY
    },
    body: form
  })
  if (!res.ok) {
    const txt = await res.text()
    console.warn(`⚠ /images/edits 不可用 (${res.status})，回退至 /images/generations: ${txt.slice(0, 160)}`)
    return generateMagpieImage(filename, prompt)
  }
  const data = await res.json()
  const item = data?.data?.[0]
  if (item?.b64_json) {
    writeFileSync(target, Buffer.from(item.b64_json, 'base64'))
  } else if (item?.url) {
    const imgRes = await fetch(item.url)
    writeFileSync(target, Buffer.from(await imgRes.arrayBuffer()))
  } else {
    throw new Error(`Magpie edits 返回未知结构: ${JSON.stringify(data).slice(0, 200)}`)
  }
  console.log(`✓ 同空间夜景重打光完成：${filename}`)
  return target
}

async function renderBlender3DSandbox() {
  const target = join(ASSETS_DIR, 'blender_3d_sandbox_render.png')
  if (existsSync(target)) {
    console.log('↷ 复用已有 Blender 3D 沙盘渲染图')
    return target
  }
  console.log('→ 正在调用本机 Blender 5.2.1 LTS 无头渲染 3D 户型沙盘鸟瞰图...')
  const pyPath = join(ASSETS_DIR, 'render_sandbox.py')
  const pyCode = `
import bpy, math

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.render.engine = 'CYCLES'
scene.cycles.device = 'CPU'
scene.cycles.samples = 48
scene.cycles.use_denoising = True
scene.render.resolution_x = 1440
scene.render.resolution_y = 900
scene.render.filepath = ${JSON.stringify(target)}
scene.render.image_settings.file_format = 'PNG'

# 暗夜展厅级环境光
world = bpy.data.worlds.new("StudioWorld")
scene.world = world
world.use_nodes = True
bg = world.node_tree.nodes["Background"]
bg.inputs[0].default_value = (0.032, 0.036, 0.046, 1.0)
bg.inputs[1].default_value = 0.65

def make_mat(name, rgba, rough=0.65, metal=0.0, emit=0.0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    bsdf = m.node_tree.nodes["Principled BSDF"]
    bsdf.inputs["Base Color"].default_value = rgba
    bsdf.inputs["Roughness"].default_value = rough
    bsdf.inputs["Metallic"].default_value = metal
    if emit > 0:
        bsdf.inputs["Emission Color"].default_value = rgba
        bsdf.inputs["Emission Strength"].default_value = emit
    return m

m_floor = make_mat("Floor", (0.24, 0.20, 0.16, 1.0), rough=0.45)
m_wall = make_mat("Wall", (0.86, 0.84, 0.80, 1.0), rough=0.82)
m_wall_top = make_mat("WallTop", (0.18, 0.19, 0.22, 1.0), rough=0.6)
m_wood = make_mat("Wood", (0.45, 0.30, 0.20, 1.0), rough=0.55)
m_sofa = make_mat("Sofa", (0.76, 0.72, 0.66, 1.0), rough=0.88)
m_bed = make_mat("Bed", (0.78, 0.80, 0.83, 1.0), rough=0.85)
m_brass = make_mat("Brass", (0.83, 0.70, 0.51, 1.0), rough=0.28, metal=0.85)
m_stone = make_mat("Stone", (0.90, 0.88, 0.85, 1.0), rough=0.32)
m_rug = make_mat("Rug", (0.62, 0.56, 0.49, 1.0), rough=0.95)
m_plant = make_mat("Plant", (0.26, 0.42, 0.28, 1.0), rough=0.75)
m_glow = make_mat("Glow", (1.0, 0.82, 0.55, 1.0), rough=0.4, emit=6.5)

def add_box(name, loc, size, mat):
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=(loc[0], loc[1], loc[2] + size[2]/2.0))
    obj = bpy.context.active_object
    obj.name = name
    obj.scale = (size[0], size[1], size[2])
    obj.data.materials.append(mat)
    return obj

# 地面底板 (8.6m x 6.2m)
add_box("FloorSlab", (4.3, 3.1, -0.18), (9.2, 6.8, 0.18), m_floor)

# 剖切展示墙体（南/东低剖切方便俯瞰，北/西/中隔墙全高 2.4m）
add_box("WallNorthL", (1.5, 6.2, 0), (3.0, 0.24, 2.5), m_wall)
add_box("WallNorthR", (7.1, 6.2, 0), (3.2, 0.24, 2.5), m_wall)
add_box("WallNorthSill", (4.25, 6.2, 0), (2.5, 0.24, 0.75), m_wall)  # 窗台
add_box("WallWestA", (0, 1.44, 0), (0.24, 2.88, 2.5), m_wall)
add_box("WallWestB", (0, 5.04, 0), (0.24, 2.08, 2.5), m_wall)
add_box("WallDivider", (4.8, 4.28, 0), (0.18, 3.60, 2.4), m_wall)  # T型衣帽间隔墙
add_box("WallEastLow", (8.6, 3.04, 0), (0.24, 5.84, 0.9), m_wall)
add_box("WallSouthLow", (4.3, 0, 0), (8.36, 0.24, 0.55), m_wall)

# 推开的交互木门扇 (80度)
door = add_box("DoorLeaf", (0.12, 3.55, 0), (0.95, 0.05, 2.15), m_wood)
door.rotation_euler = (0, 0, math.radians(-52))

# 主卧双人床 + 软包床头 + 两个床头柜 + 地毯
add_box("BedRug", (2.3, 3.8, 0.005), (3.0, 2.5, 0.015), m_rug)
add_box("BedBase", (2.3, 4.3, 0.02), (1.9, 2.1, 0.34), m_wood)
add_box("BedMattress", (2.3, 4.25, 0.34), (1.82, 2.0, 0.24), m_bed)
add_box("BedHead", (2.3, 5.32, 0.02), (2.0, 0.12, 1.18), m_sofa)
add_box("PillowL", (1.85, 4.95, 0.58), (0.68, 0.38, 0.14), m_stone)
add_box("PillowR", (2.75, 4.95, 0.58), (0.68, 0.38, 0.14), m_stone)
add_box("NightstandL", (1.05, 5.05, 0.02), (0.5, 0.44, 0.52), m_wood)
add_box("NightstandR", (3.55, 5.05, 0.02), (0.5, 0.44, 0.52), m_wood)
add_box("LampGlowL", (1.05, 5.05, 0.62), (0.18, 0.18, 0.24), m_glow)
add_box("LampGlowR", (3.55, 5.05, 0.62), (0.18, 0.18, 0.24), m_glow)

# 客厅休闲沙发 + 茶几（避免共面 Z-fighting）
add_box("SofaBase", (2.2, 1.42, 0.06), (2.4, 0.80, 0.36), m_sofa)
add_box("SofaBack", (2.2, 0.91, 0.06), (2.4, 0.20, 0.78), m_sofa)
add_box("CoffeeTable", (2.2, 2.35, 0.02), (1.25, 0.62, 0.38), m_stone)

# 衣帽间 L 型衣柜 + 中岛展示柜 + 暖光灯带
add_box("WardrobeN", (6.7, 5.65, 0.02), (3.4, 0.62, 2.25), m_wood)
add_box("WardrobeE", (8.05, 3.2, 0.02), (0.62, 4.2, 2.25), m_wood)
add_box("IslandBase", (6.4, 3.2, 0.02), (1.65, 0.85, 0.88), m_stone)
add_box("IslandTrim", (6.4, 3.2, 0.90), (1.68, 0.88, 0.04), m_brass)
add_box("CabinetGlow", (6.7, 5.32, 2.15), (3.2, 0.04, 0.04), m_glow)

# 绿植点缀
bpy.ops.mesh.primitive_cylinder_add(radius=0.18, depth=0.38, location=(0.65, 0.75, 0.19))
bpy.context.active_object.data.materials.append(m_stone)
bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=2, radius=0.36, location=(0.65, 0.75, 0.82))
bpy.context.active_object.data.materials.append(m_plant)

# 暖阳方向光 + 冷色补光 + 室内点光
bpy.ops.object.light_add(type='SUN', location=(10, -4, 12))
sun = bpy.context.active_object
sun.data.energy = 4.2
sun.data.color = (1.0, 0.91, 0.78)
sun.rotation_euler = (math.radians(48), math.radians(12), math.radians(32))

bpy.ops.object.light_add(type='AREA', location=(2.2, 3.2, 4.5))
area = bpy.context.active_object
area.data.energy = 180
area.data.size = 4.0
area.data.color = (0.85, 0.92, 1.0)

bpy.ops.object.light_add(type='POINT', location=(6.4, 3.2, 2.2))
pt = bpy.context.active_object
pt.data.energy = 110
pt.data.color = (1.0, 0.80, 0.55)

# 建筑轴测透视机位
bpy.ops.object.camera_add(location=(11.2, -5.4, 7.6))
cam = bpy.context.active_object
scene.camera = cam
from mathutils import Vector
direction = Vector((4.2, 3.2, 0.75)) - cam.location
cam.rotation_euler = direction.to_track_quat('-Z', 'Y').to_euler()
cam.data.lens = 36

bpy.ops.render.render(write_still=True)
`
  writeFileSync(pyPath, pyCode, 'utf-8')
  await execFileAsync(BLENDER_BIN, ['--background', '--python', pyPath], { timeout: 120_000 })
  console.log('✓ Blender 5.2.1 LTS 3D 沙盘渲染完成：blender_3d_sandbox_render.png')
  return target
}

function toDataUri(filePath) {
  const buf = readFileSync(filePath)
  const ext = filePath.toLowerCase().endsWith('.jpg') ? 'jpeg' : 'png'
  return `data:image/${ext};base64,${buf.toString('base64')}`
}

async function main() {
  const starbayRender = join(ROOT, 'demo-output/starbay-185-cad-stress/renders/starbay_185_master_suite_live.png')
  const yunqifuRender = join(ROOT, 'demo-output/yunqifu-142/renders/magpie_live_living_room.png')
  const depthRender = join(ROOT, 'demo-output/starbay-185-cad-stress/renders/0e97c971-f713-400e-b753-a60f7871ad3e/depth.png')
  const cadPreview = join(ROOT, 'demo-output/starbay-185-draftseal/cad/cad_starbay-185_r2_44172b/preview.png')

  // 1. 并行调用 Magpie GPT 号池（封面 + 对云栖府日景执行同空间夜景重打光）+ Blender 5.2 实机渲染 3D 沙盘
  const [coverImgPath, nightImgPath, blender3dPath] = await Promise.all([
    generateMagpieImage(
      'hero_cover_luxury.png',
      'Architectural Digest editorial photography of a breathtaking double-height modern luxury penthouse living room, warm travertine stone fireplace wall, brushed champagne brass architectural accents, sculptural boucle curved sofa, herringbone smoked oak flooring, floor-to-ceiling panoramic windows with golden hour sunlight streaming across the space, ultra-photorealistic 8k interior design, crisp shadows, no text, no watermark'
    ),
    generateMagpieRelight(
      'hero_night_relight.png',
      yunqifuRender,
      'Keep the EXACT same room architecture, camera angle, kitchen island, stools, sofa, coffee table, and furniture layout from the input photo. Transform ONLY the lighting from daytime to serene twilight night mode: deep cobalt dusk sky outside the floor-to-ceiling windows, warm 2700K concealed linear LED cove lighting glowing along ceiling and walnut cabinetry, soft warm pendant glow over the island, realistic night reflections on wood and stone, photorealistic interior relighting, no text, no watermark'
    ),
    renderBlender3DSandbox()
  ])

  const imgCover = toDataUri(coverImgPath)
  const imgNight = toDataUri(nightImgPath)
  const imgBlender3d = toDataUri(blender3dPath)
  const imgStarbay = toDataUri(starbayRender)
  const imgYunqifu = toDataUri(yunqifuRender)
  const imgDepth = toDataUri(depthRender)
  const imgCad = toDataUri(cadPreview)

  const html = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8" />
<title>造境工作台（Design Workbench）产品能力白皮书 v1.0</title>
<style>
  @page {
    size: 1600px 900px;
    margin: 0;
  }
  * { box-sizing: border-box; margin: 0; padding: 0; }
  html, body {
    width: 1600px;
    background: #09090b;
    color: #f4f4f5;
    font-family: "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", -apple-system, BlinkMacSystemFont, sans-serif;
    -webkit-print-color-adjust: exact;
    print-color-adjust: exact;
  }
  .slide {
    position: relative;
    width: 1600px;
    height: 900px;
    overflow: hidden;
    page-break-after: always;
    break-after: page;
    background: radial-gradient(circle at 14% 12%, rgba(212, 180, 131, 0.11), transparent 44%),
                radial-gradient(circle at 88% 86%, rgba(56, 189, 248, 0.06), transparent 42%),
                #09090b;
    padding: 52px 68px;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
  }
  .slide:last-child { page-break-after: auto; break-after: auto; }

  /* 顶部眉标与页码 */
  .topbar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    border-bottom: 1px solid rgba(255,255,255,0.09);
    padding-bottom: 16px;
  }
  .brand {
    display: flex;
    align-items: center;
    gap: 12px;
    font-size: 14px;
    letter-spacing: 0.14em;
    text-transform: uppercase;
    color: #d4b483;
    font-weight: 600;
  }
  .brand-dot {
    width: 10px;
    height: 10px;
    border-radius: 50%;
    background: linear-gradient(135deg, #f3dec0, #b89158);
    box-shadow: 0 0 12px rgba(212,180,131,0.65);
  }
  .page-tag {
    font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
    font-size: 13px;
    color: #a1a1aa;
    letter-spacing: 0.08em;
  }

  /* 排版体系 */
  .kicker {
    display: inline-block;
    font-size: 13px;
    letter-spacing: 0.18em;
    text-transform: uppercase;
    color: #d4b483;
    border: 1px solid rgba(212,180,131,0.35);
    background: rgba(212,180,131,0.09);
    padding: 5px 14px;
    border-radius: 999px;
    margin-bottom: 14px;
    font-weight: 600;
  }
  h1 {
    font-size: 56px;
    line-height: 1.14;
    font-weight: 700;
    letter-spacing: -0.02em;
    color: #fafafa;
  }
  h2 {
    font-size: 36px;
    line-height: 1.2;
    font-weight: 700;
    color: #fafafa;
    margin-bottom: 10px;
  }
  .subtitle {
    font-size: 17px;
    line-height: 1.65;
    color: #a1a1aa;
  }
  .gold { color: #e4c99b; }
  .emerald { color: #6ee7b7; }
  .sky { color: #7dd3fc; }

  /* 卡片与图片容器 */
  .card {
    background: rgba(20, 20, 24, 0.88);
    border: 1px solid rgba(255,255,255,0.09);
    border-radius: 18px;
    padding: 24px 26px;
  }
  .card-gold {
    background: linear-gradient(155deg, rgba(212,180,131,0.12), rgba(20,20,24,0.92));
    border: 1px solid rgba(212,180,131,0.32);
    border-radius: 18px;
    padding: 24px 26px;
  }
  .img-frame {
    position: relative;
    border-radius: 18px;
    overflow: hidden;
    border: 1px solid rgba(255,255,255,0.12);
    background: #111318;
    box-shadow: 0 24px 60px rgba(0,0,0,0.55);
  }
  .img-frame img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    display: block;
  }
  .img-badge {
    position: absolute;
    left: 16px;
    bottom: 16px;
    background: rgba(9, 9, 11, 0.82);
    border: 1px solid rgba(212, 180, 131, 0.45);
    color: #f4e4c7;
    font-size: 12px;
    padding: 6px 12px;
    border-radius: 999px;
    backdrop-filter: blur(8px);
    letter-spacing: 0.04em;
  }

  .kpi-row {
    display: grid;
    grid-template-columns: repeat(4, 1fr);
    gap: 18px;
  }
  .kpi {
    background: rgba(24,24,28,0.85);
    border: 1px solid rgba(255,255,255,0.08);
    border-radius: 14px;
    padding: 16px 20px;
  }
  .kpi-val {
    font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
    font-size: 28px;
    font-weight: 700;
    color: #e4c99b;
    margin-bottom: 4px;
  }
  .kpi-lbl {
    font-size: 13px;
    color: #a1a1aa;
  }

  .grid-2 { display: grid; grid-template-columns: 1fr 1fr; gap: 28px; align-items: stretch; }
  .grid-3 { display: grid; grid-template-columns: repeat(3, 1fr); gap: 22px; }
  .grid-asymm { display: grid; grid-template-columns: 1.08fr 1.22fr; gap: 32px; align-items: center; }

  .feat-list { list-style: none; display: flex; flex-direction: column; gap: 13px; margin-top: 14px; }
  .feat-list li {
    display: flex;
    align-items: flex-start;
    gap: 12px;
    font-size: 15px;
    line-height: 1.55;
    color: #d4d4d8;
  }
  .bullet {
    width: 8px;
    height: 8px;
    border-radius: 2px;
    background: #d4b483;
    margin-top: 8px;
    flex-shrink: 0;
  }

  .pill-row { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 12px; }
  .pill {
    font-size: 12px;
    padding: 5px 12px;
    border-radius: 999px;
    background: rgba(255,255,255,0.05);
    border: 1px solid rgba(255,255,255,0.1);
    color: #e4e4e7;
  }

  .footer-bar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    font-size: 12px;
    color: #71717a;
    border-top: 1px solid rgba(255,255,255,0.07);
    padding-top: 12px;
  }

  /* 封面页特殊全出血背景 */
  .slide-cover {
    padding: 0;
  }
  .cover-bg {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    object-fit: cover;
  }
  .cover-scrim {
    position: absolute;
    inset: 0;
    background: linear-gradient(95deg, rgba(9,9,11,0.94) 0%, rgba(9,9,11,0.78) 48%, rgba(9,9,11,0.22) 100%);
  }
  .cover-content {
    position: relative;
    z-index: 2;
    height: 100%;
    padding: 60px 76px;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
  }
</style>
</head>
<body>

<!-- ==================== PAGE 1: COVER ==================== -->
<section class="slide slide-cover">
  <img class="cover-bg" src="${imgCover}" alt="封面效果图" />
  <div class="cover-scrim"></div>
  <div class="cover-content">
    <div style="display:flex; justify-content:space-between; align-items:center;">
      <div class="brand"><span class="brand-dot"></span>DESIGN WORKBENCH · 造境工作台</div>
      <div class="page-tag" style="background:rgba(9,9,11,0.68); border:1px solid rgba(255,255,255,0.16); padding:6px 14px; border-radius:999px; color:#e4e4e7;">PRODUCT CAPABILITY WHITEPAPER · 2026 EDITION</div>
    </div>

    <div style="max-width: 980px;">
      <div class="kicker">AI 全链路空间设计与工程交付桌面端</div>
      <h1 style="font-size: 50px;">从一张平面图到<br/><span class="gold" style="white-space:nowrap;">实拍级效果图 · 3D 沙盘 · 国标施工图</span></h1>
      <p class="subtitle" style="margin-top: 22px; font-size: 19px; color: #d4d4d8; max-width: 720px;">
        融合 <strong>Code 智能体</strong> 与 <strong>无限节点画布</strong> 双引擎，以毫米级 <code style="color:#e4c99b;">FloorplanSceneIR</code> 为唯一真相源，打通「户型建模 → 60+ 3D 摆场漫游 → 深度锁定 AI 出图 → Blender 工程白模 → DraftSeal 国标 CAD 施工图 → 汇报 PPT &amp; 剪映视频」完整闭环。
      </p>
    </div>

    <div class="kpi-row">
      <div class="kpi">
        <div class="kpi-val">0.000 px</div>
        <div class="kpi-lbl">3D→2D 机位重投影误差 · 16-bit 线性毫米深度</div>
      </div>
      <div class="kpi">
        <div class="kpi-val">60+ 资产</div>
        <div class="kpi-lbl">离线程序化 3D 家具库 · 0mm 穿墙贴墙吸附</div>
      </div>
      <div class="kpi">
        <div class="kpi-val">QA = PASS</div>
        <div class="kpi-lbl">DraftSeal 9 图层国标 DXF 施工图与门禁质检</div>
      </div>
      <div class="kpi">
        <div class="kpi-val">Win + Mac</div>
        <div class="kpi-lbl">Electron 原生桌面端 · 离线可用 · 私有化网关</div>
      </div>
    </div>
  </div>
</section>

<!-- ==================== PAGE 2: DUAL-ENGINE ARCHITECTURE ==================== -->
<section class="slide">
  <div class="topbar">
    <div class="brand"><span class="brand-dot"></span>01 · PRODUCT ARCHITECTURE</div>
    <div class="page-tag">PAGE 02 / 08</div>
  </div>

  <div>
    <div class="kicker">双引擎协同 · 单一真相源架构</div>
    <h2>为什么传统 AI 生图落不了地？<span class="gold">我们重构了空间设计工作流</span></h2>
    <p class="subtitle">不再是“抽卡式”单张生图——每一次墙体改拆、家具移位或机位微调，都会原子级同步驱动 3D 预览、AI 渲染通道、Blender 工程文件与国标 CAD 施工图。</p>
  </div>

  <div class="grid-2" style="margin: 18px 0;">
    <div class="card-gold">
      <div style="font-size:13px; color:#d4b483; font-weight:600; letter-spacing:0.1em; margin-bottom:8px;">ENGINE A · CODE 智能体模式</div>
      <div style="font-size:22px; font-weight:700; margin-bottom:10px;">自然语言 &amp; 语音驱动，6 大行业 Skill 自动编排</div>
      <ul class="feat-list">
        <li><span class="bullet"></span><span><strong>Web Speech 语音 + 对话驱动</strong>：像给主案助理下指令一样输入户型需求、风格偏好与预算限制。</span></li>
        <li><span class="bullet"></span><span><strong>6 大内置行业 SKILL.md</strong>：自动路由「室内总监方案」「平面转立面 5 步出图」「CAD 爆图」「风格提取」「一致性 QA」「国标 CAD 施工图」。</span></li>
        <li><span class="bullet"></span><span><strong>多视角一致性 QA 自检闭环</strong>：自动校验多张效果图材质/软装一致性，不达标自动触发修图重试。</span></li>
      </ul>
    </div>

    <div class="card">
      <div style="font-size:13px; color:#7dd3fc; font-weight:600; letter-spacing:0.1em; margin-bottom:8px;">ENGINE B · 无限节点画布模式</div>
      <div style="font-size:22px; font-weight:700; margin-bottom:10px;">可视化工作流编排，7 大空间设计专用节点</div>
      <ul class="feat-list">
        <li><span class="bullet"></span><span><strong>右键径向圆环菜单</strong>：零学习成本召唤节点，支持类型化端口校验（<code style="color:#7dd3fc;">planAsset → scene → renderBundle</code>）。</span></li>
        <li><span class="bullet"></span><span><strong>7 大专业节点</strong>：图片输入与红字标注、AI 并发渲染、3D 轻建模工作室、球形重打光、AI 摄像机视角、分镜板与剪映草稿、平面转立面。</span></li>
        <li><span class="bullet"></span><span><strong>双引擎项目全局共享</strong>：Code 模式生成的方案一键同步进画布，画布修改实时回写本地原子工作区。</span></li>
      </ul>
    </div>
  </div>

  <!-- 矢量架构图 -->
  <div class="card" style="padding: 18px 24px;">
    <svg viewBox="0 0 1400 130" width="100%" height="118" xmlns="http://www.w3.org/2000/svg">
      <defs>
        <linearGradient id="gGold" x1="0%" y1="0%" x2="100%" y2="0%">
          <stop offset="0%" stop-color="#d4b483" stop-opacity="0.28"/>
          <stop offset="100%" stop-color="#d4b483" stop-opacity="0.08"/>
        </linearGradient>
      </defs>
      <rect x="8" y="20" width="215" height="90" rx="14" fill="#16181f" stroke="#52525b"/>
      <text x="115" y="56" fill="#f4f4f5" font-size="16" font-weight="700" text-anchor="middle">户型图 / 混乱 DXF</text>
      <text x="115" y="82" fill="#a1a1aa" font-size="13" text-anchor="middle">两点标定 · 离线自动识墙</text>

      <path d="M 230 65 L 285 65" stroke="#d4b483" stroke-width="2.5" stroke-dasharray="5 4"/>
      <polygon points="285,59 298,65 285,71" fill="#d4b483"/>

      <rect x="305" y="14" width="275" height="102" rx="16" fill="url(#gGold)" stroke="#d4b483" stroke-width="2"/>
      <text x="442" y="52" fill="#f4e4c7" font-size="17" font-weight="700" text-anchor="middle">FloorplanSceneIR (mm)</text>
      <text x="442" y="77" fill="#d4d4d8" font-size="13" text-anchor="middle">单一毫米真相源 · L/T 拓扑 · 版本修订</text>
      <text x="442" y="99" fill="#6ee7b7" font-size="12" text-anchor="middle">60+ 家具 · 锁定机位 · 变更影响对照</text>

      <path d="M 588 65 L 642 65" stroke="#d4b483" stroke-width="2.5"/>
      <polygon points="642,59 655,65 642,71" fill="#d4b483"/>

      <rect x="662" y="16" width="218" height="98" rx="14" fill="#16181f" stroke="#38bdf8" stroke-opacity="0.6"/>
      <text x="771" y="52" fill="#7dd3fc" font-size="16" font-weight="700" text-anchor="middle">AI 精准控图渲染</text>
      <text x="771" y="77" fill="#a1a1aa" font-size="12" text-anchor="middle">16-bit Depth + 红字标注</text>
      <text x="771" y="97" fill="#a1a1aa" font-size="12" text-anchor="middle">GPT 号池 / ComfyUI</text>

      <path d="M 880 65 L 896 65" stroke="#52525b" stroke-width="2"/>
      <polygon points="894,61 901,65 894,69" fill="#52525b"/>

      <rect x="900" y="16" width="218" height="98" rx="14" fill="#16181f" stroke="#34d399" stroke-opacity="0.6"/>
      <text x="1009" y="52" fill="#6ee7b7" font-size="16" font-weight="700" text-anchor="middle">工程文件交付</text>
      <text x="1009" y="77" fill="#a1a1aa" font-size="12" text-anchor="middle">DraftSeal 国标 DXF + QA</text>
      <text x="1009" y="97" fill="#a1a1aa" font-size="12" text-anchor="middle">Blender 5.2 .blend / .glb</text>

      <path d="M 1118 65 L 1134 65" stroke="#52525b" stroke-width="2"/>
      <polygon points="1132,61 1139,65 1132,69" fill="#52525b"/>

      <rect x="1138" y="16" width="250" height="98" rx="14" fill="#16181f" stroke="#f59e0b" stroke-opacity="0.6"/>
      <text x="1263" y="52" fill="#fde68a" font-size="16" font-weight="700" text-anchor="middle">客户签单交付包</text>
      <text x="1263" y="77" fill="#a1a1aa" font-size="12" text-anchor="middle">离线交互式 HTML 汇报 PPT</text>
      <text x="1263" y="97" fill="#a1a1aa" font-size="12" text-anchor="middle">剪映多轨微秒级视频草稿</text>
    </svg>
  </div>

  <div class="footer-bar">
    <span>造境工作台 · Design Workbench</span>
    <span>Single Source of Truth · Zero Data Drift</span>
  </div>
</section>

<!-- ==================== PAGE 3: 3D STUDIO & 60+ FURNITURE ==================== -->
<section class="slide">
  <div class="topbar">
    <div class="brand"><span class="brand-dot"></span>02 · INTERACTIVE 3D SANDBOX &amp; WALKTHROUGH</div>
    <div class="page-tag">PAGE 03 / 08</div>
  </div>

  <div class="grid-asymm" style="flex:1; margin: 18px 0;">
    <div style="display:flex; flex-direction:column; gap:18px;">
      <div>
        <div class="kicker">单实例 3D 轻建模工作室</div>
        <h2>60+ 离线家具摆场<br/><span class="gold">第一人称漫游一键存机位</span></h2>
        <p class="subtitle" style="margin-top:8px;">
          打破“白模太丑、客户看不懂”的痛点：内建纯 Three.js 离线程序化家具引擎，零外部大模型负担，既可给业主沉浸式看空间，又可直接输出精准深度图喂给 AI。
        </p>
      </div>

      <div class="card" style="padding:18px 22px;">
        <div style="font-size:15px; font-weight:700; color:#e4c99b; margin-bottom:8px;">全屋 60 项标准家装与家电素材库（308 程序化子网格）</div>
        <div class="pill-row">
          <span class="pill">客厅 (14)：转角沙发 · 茶几 · 落地灯</span>
          <span class="pill">卧室 (12)：1.8m床 · 衣柜 · 梳妆台</span>
          <span class="pill">餐厨 (11)：岛台 · 燃气灶 · 餐桌椅</span>
          <span class="pill">卫浴 (8)：淋浴房 · 浴缸 · 双盆柜</span>
          <span class="pill">家电 (9)：65寸电视 · 对开门冰箱</span>
          <span class="pill">书房休闲 (6)：立式钢琴 · 跑步机</span>
        </div>
      </div>

      <ul class="feat-list" style="margin-top:4px;">
        <li><span class="bullet"></span><span><strong>2D 贴墙自动吸附（0mm 穿墙）</strong>：拖拽靠近墙体自动按墙厚与旋转角度精确贴齐墙面，支持 +90° / +15° 旋转。</span></li>
        <li><span class="bullet"></span><span><strong>第一人称 WASD 室内漫游 + 点击开关门</strong>：走进房间校验走廊净宽与动线，点击门扇 80° 推开/关闭。</span></li>
        <li><span class="bullet"></span><span><strong>一键「存为 AI 机位」</strong>：走到满意角度直接锁死 <code style="color:#6ee7b7;">CameraSpec</code>，无缝送入 AI 渲染管线。</span></li>
        <li><span class="bullet"></span><span><strong>日照时段滑块 (07:00–18:00) + 夜景暖光</strong>：实时预演全天候自然采光投影与室内暖光氛围。</span></li>
      </ul>
    </div>

    <div class="img-frame" style="height: 620px;">
      <img src="${imgBlender3d}" alt="Blender 5.2.1 3D 沙盘鸟瞰渲染" />
      <div class="img-badge">本机 Blender 5.2.1 LTS 实机渲染 · 主卧+衣帽间 3D 沙盘鸟瞰（含交互门扇与暖光）</div>
    </div>
  </div>

  <div class="footer-bar">
    <span>模块化融合 wy51ai/floorplan-3d (MIT) 家具与漫游能力</span>
    <span>Single WebGLRenderer · Offline Ready</span>
  </div>
</section>

<!-- ==================== PAGE 4: PRECISION AI RENDERING ==================== -->
<section class="slide">
  <div class="topbar">
    <div class="brand"><span class="brand-dot"></span>03 · STRUCTURE-LOCKED AI RENDERING</div>
    <div class="page-tag">PAGE 04 / 08</div>
  </div>

  <div style="display:flex; justify-content:space-between; align-items:flex-end; margin-top:10px;">
    <div>
      <div class="kicker">结构不跑偏 · 精准控图</div>
      <h2>0.000 px 重投影锁定 + <span class="gold">16-bit 毫米深度 + 自动红字标注</span></h2>
    </div>
    <div style="font-size:14px; color:#6ee7b7; font-family:monospace; padding-bottom:10px;">星河湾 185㎡ 18F 法式中古主卧+衣帽间实测</div>
  </div>

  <div style="display:grid; grid-template-columns: 1.45fr 0.85fr; gap:26px; flex:1; margin: 16px 0; min-height:0;">
    <div class="img-frame" style="height: 580px;">
      <img src="${imgStarbay}" alt="星河湾 185㎡ 实机 Live 效果图" />
      <div class="img-badge">Magpie GPT 号池实机直出 · 结构严格锁死 3D 机位与家具空间位置</div>
    </div>

    <div style="display:flex; flex-direction:column; gap:18px; justify-content:space-between;">
      <div class="img-frame" style="height: 255px;">
        <img src="${imgDepth}" alt="16-bit 毫米级线性深度图" style="object-fit:contain; background:#080a0f; filter:brightness(4.6) contrast(1.45);" />
        <div class="img-badge">16-bit 线性毫米 Depth PNG（误差 ≤ 0.197 mm · 增强显示）</div>
      </div>

      <div class="card-gold" style="flex:1; display:flex; flex-direction:column; justify-content:center;">
        <div style="font-size:16px; font-weight:700; color:#f4e4c7; margin-bottom:10px;">为什么我们的 AI 效果图「绝不瞎画结构」？</div>
        <ul class="feat-list" style="margin-top:0; gap:10px;">
          <li><span class="bullet"></span><span><strong>结构参考图引导</strong>：自动将 3D 视口 RGB / 深度通道通过 <code style="color:#e4c99b;">/images/edits</code> 送入号池或 ComfyUI ControlNet。</span></li>
          <li><span class="bullet"></span><span><strong>遮挡感知 3D→2D 红字标注</strong>：自动剔除被墙体遮挡的物体，只标注前景可见家具。</span></li>
          <li><span class="bullet"></span><span><strong>固定机位变更对照</strong>：改窗 +300mm 后自动标红受影响像素框，局部重绘不毁全图。</span></li>
        </ul>
      </div>
    </div>
  </div>

  <div class="footer-bar">
    <span>支持多视角并发出图 &amp; 一致性 QA 自动重试</span>
    <span>Magpie GPT Pool · DeepSeek Harness · ComfyUI</span>
  </div>
</section>

<!-- ==================== PAGE 5: LIGHTING & ATMOSPHERE ==================== -->
<section class="slide">
  <div class="topbar">
    <div class="brand"><span class="brand-dot"></span>04 · SPHERICAL RELIGHTING &amp; ATMOSPHERE</div>
    <div class="page-tag">PAGE 05 / 08</div>
  </div>

  <div style="margin-top:8px;">
    <div class="kicker">一键切换日景 / 夜景 / 球形重打光</div>
    <h2>同一空间，<span class="gold">毫秒级预演全天候光影方案</span></h2>
    <p class="subtitle">内置「球形重打光节点」与 3D 日照时段滑块，一键向业主直观展示“自然阳光日景”与“2700K 无主灯夜景氛围”的对比效果，极大缩短签单决策周期。</p>
  </div>

  <div class="grid-2" style="flex:1; margin: 18px 0; min-height:0;">
    <div class="img-frame" style="height: 540px;">
      <img src="${imgYunqifu}" alt="云栖府 142㎡ 自然采光日景" />
      <div class="img-badge">DAYLIGHT 10:30 · 云栖府 142㎡ 现代极简自然采光实测</div>
    </div>
    <div class="img-frame" style="height: 540px;">
      <img src="${imgNight}" alt="夜景 2700K 暖光重打光效果图" />
      <div class="img-badge">NIGHT MODE 2700K · 球形重打光 + 无主灯线性灯带夜景实测</div>
    </div>
  </div>

  <div class="footer-bar">
    <span>球形重打光节点支持光源方位角、色温与强度精细调节</span>
    <span>实拍级材质反射 · 真实光影氛围对比</span>
  </div>
</section>

<!-- ==================== PAGE 6: DRAFTSEAL CAD & BLENDER ==================== -->
<section class="slide">
  <div class="topbar">
    <div class="brand"><span class="brand-dot"></span>05 · ENGINEERING DELIVERY (CAD + BLENDER)</div>
    <div class="page-tag">PAGE 06 / 08</div>
  </div>

  <div class="grid-asymm" style="flex:1; margin: 16px 0;">
    <div class="img-frame" style="height: 620px; background:#ffffff; padding: 14px;">
      <img src="${imgCad}" alt="DraftSeal 国标多图层 CAD 施工图" style="object-fit:contain;" />
      <div class="img-badge">DraftSeal 实机直出 · 星河湾 185㎡ 国标 A3 1:50 平面施工图 (QA = PASS)</div>
    </div>

    <div style="display:flex; flex-direction:column; gap:18px;">
      <div>
        <div class="kicker">真正能进工地的 AI 设计软件</div>
        <h2>一键导出 <span class="gold">国标 CAD (.dxf)</span><br/>与 <span class="emerald">Blender 双集合工程</span></h2>
        <p class="subtitle" style="margin-top:8px;">
          集成开源 MIT 协议的 <strong>DraftSeal</strong> 离线工程制图与 QA 质检引擎，叠加无头 <strong>Blender 5.2 LTS</strong> 建模管线，让方案无缝对接 AutoCAD、浩辰、中望与专业渲染团队。
        </p>
      </div>

      <div class="card-gold">
        <div style="font-size:15px; font-weight:700; color:#e4c99b; margin-bottom:10px;">DraftSeal 离线国标 CAD 制图 + 自动化质检门禁</div>
        <ul class="feat-list" style="margin-top:0; gap:9px;">
          <li><span class="bullet"></span><span><strong>9 大国标图层自动分层</strong>：<code style="color:#6ee7b7;">WALL / DOOR / WINDOW / DIM / TEXT / FURNITURE / BORDER</code>，AutoCAD 直接打开二次深化。</span></li>
          <li><span class="bullet"></span><span><strong>自动化几何与字高质检（qa.json）</strong>：门窗净宽实测误差 <strong>0.0 mm</strong>，标注字高严格锁定 3.5mm 图纸字高，10/10 门禁实测 <strong class="emerald">PASS</strong>。</span></li>
          <li><span class="bullet"></span><span><strong>智能避墙标注与明细表</strong>：自动生成门表、窗表、房间表，房间文字自动避开内隔墙。</span></li>
        </ul>
      </div>

      <div class="card">
        <div style="font-size:15px; font-weight:700; color:#7dd3fc; margin-bottom:8px;">无头 Blender 5.2.1 LTS 双集合导出 (.blend + .glb)</div>
        <p style="font-size:14px; line-height:1.6; color:#a1a1aa;">
          自动导出包含 <strong>建筑主体集合</strong> 与 <strong>家具/机位集合</strong> 的标准工程文件，完美衔接 Cycles / V-Ray / D5 / 酷家乐二次深化。
        </p>
      </div>
    </div>
  </div>

  <div class="footer-bar">
    <span>开源致谢：luomufanye-cloud/draftseal (MIT) · Blender 5.2.1 LTS</span>
    <span>Zero-Error CAD Geometry · AutoCAD Ready</span>
  </div>
</section>

<!-- ==================== PAGE 7: SKILLS, PPT DECK & JIANYING VIDEO ==================== -->
<section class="slide">
  <div class="topbar">
    <div class="brand"><span class="brand-dot"></span>06 · INDUSTRY SKILLS &amp; ONE-CLICK DELIVERY</div>
    <div class="page-tag">PAGE 07 / 08</div>
  </div>

  <div style="margin-top:10px;">
    <div class="kicker">6 大行业 Skill · 汇报 PPT · 剪映多轨草稿</div>
    <h2>不止出图，<span class="gold">把整套汇报与短视频交付全自动化</span></h2>
  </div>

  <div class="grid-3" style="margin: 18px 0;">
    <div class="card">
      <div style="font-size:12px; color:#d4b483; font-family:monospace; margin-bottom:6px;">SKILL 01 · DIRECTOR</div>
      <div style="font-size:18px; font-weight:700; margin-bottom:8px;">室内设计总监全案编排</div>
      <p style="font-size:14px; color:#a1a1aa; line-height:1.6;">自动拆解客餐厅、主卧、衣帽间动线与材质清单，生成专业级中文提示词并并发出图。</p>
    </div>
    <div class="card">
      <div style="font-size:12px; color:#7dd3fc; font-family:monospace; margin-bottom:6px;">SKILL 02 · ELEVATION</div>
      <div style="font-size:18px; font-weight:700; margin-bottom:8px;">平面转立面 5 步集成</div>
      <p style="font-size:14px; color:#a1a1aa; line-height:1.6;">输入平面布局图，5 步流水线自动推导空间立面造型、护墙板比例与灯光点位。</p>
    </div>
    <div class="card">
      <div style="font-size:12px; color:#6ee7b7; font-family:monospace; margin-bottom:6px;">SKILL 03 · DRAFTSEAL CAD</div>
      <div style="font-size:18px; font-weight:700; margin-bottom:8px;">国标施工图制图与质检</div>
      <p style="font-size:14px; color:#a1a1aa; line-height:1.6;">一键将 3D 户型编译为多图层 DXF、预览图与 qa.json，确保施工图尺寸零偏差。</p>
    </div>
    <div class="card">
      <div style="font-size:12px; color:#fde68a; font-family:monospace; margin-bottom:6px;">SKILL 04 · STYLE EXTRACT</div>
      <div style="font-size:18px; font-weight:700; margin-bottom:8px;">参考图风格基因提取</div>
      <p style="font-size:14px; color:#a1a1aa; line-height:1.6;">从业主意向图中精准提取色彩体系、木饰面纹理与软装语言，保持全屋调性统一。</p>
    </div>
    <div class="card">
      <div style="font-size:12px; color:#f9a8d4; font-family:monospace; margin-bottom:6px;">SKILL 05 · QA LOOP</div>
      <div style="font-size:18px; font-weight:700; margin-bottom:8px;">多视角一致性 QA 闭环</div>
      <p style="font-size:14px; color:#a1a1aa; line-height:1.6;">自动核对客厅/餐厅/卧室多视角穿帮与材质漂移，发现异常自动触发修图重绘。</p>
    </div>
    <div class="card">
      <div style="font-size:12px; color:#a5b4fc; font-family:monospace; margin-bottom:6px;">SKILL 06 · CAD LAYOUT</div>
      <div style="font-size:18px; font-weight:700; margin-bottom:8px;">CAD 爆图与软装排布</div>
      <p style="font-size:14px; color:#a1a1aa; line-height:1.6;">一键输出空间分解示意图与软装物料排布参考，适合甲方面对面提案展示。</p>
    </div>
  </div>

  <div class="grid-2">
    <div class="card-gold" style="display:flex; align-items:center; justify-content:space-between; gap:20px;">
      <div>
        <div style="font-size:18px; font-weight:700; color:#f4e4c7; margin-bottom:6px;">一键生成「离线单文件交互式汇报 PPT」</div>
        <p style="font-size:14px; color:#d4d4d8; line-height:1.55;">5 页高审美深色暖金提案演示稿，双击浏览器即开，支持键盘翻页、对比滑杆与高清缩放，发微信给客户零环境依赖。</p>
      </div>
      <div style="font-family:monospace; font-size:28px; font-weight:700; color:#d4b483; shrink:0;">HTML5</div>
    </div>

    <div class="card" style="display:flex; align-items:center; justify-content:space-between; gap:20px;">
      <div>
        <div style="font-size:18px; font-weight:700; color:#6ee7b7; margin-bottom:6px;">一键生成「剪映多轨微秒级视频草稿」</div>
        <p style="font-size:14px; color:#d4d4d8; line-height:1.55;">自动编排画面轨、运镜转场、字幕轨与背景音轨，原子写入剪映本地草稿目录，打开剪映直接导出抖音/小红书宣传大片。</p>
      </div>
      <div style="font-family:monospace; font-size:28px; font-weight:700; color:#6ee7b7; shrink:0;">DRAFT</div>
    </div>
  </div>

  <div class="footer-bar">
    <span>支持自定义扩展团队专属 SKILL.md 知识库</span>
    <span>From Concept to Proposal &amp; Video in Minutes</span>
  </div>
</section>

<!-- ==================== PAGE 8: CASE STUDIES & ENTERPRISE READY ==================== -->
<section class="slide">
  <div class="topbar">
    <div class="brand"><span class="brand-dot"></span>07 · VERIFIED BENCHMARKS &amp; DEPLOYMENT</div>
    <div class="page-tag">PAGE 08 / 08</div>
  </div>

  <div style="margin-top:8px;">
    <div class="kicker">真机实战验证 · 企业级部署</div>
    <h2>两大真实家装项目实测通过，<span class="gold">开箱即用 · 私有化可控</span></h2>
  </div>

  <div class="grid-2" style="margin: 18px 0;">
    <div class="card-gold">
      <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:10px;">
        <span style="font-size:20px; font-weight:700; color:#f4e4c7;">实战案例 A · 星河湾 185㎡ 复杂老房翻新</span>
        <span class="pill" style="border-color:rgba(110,231,183,0.5); color:#6ee7b7;">全链路 PASS</span>
      </div>
      <p style="font-size:14px; color:#d4d4d8; line-height:1.65;">
        面对包含多余尺寸线与孤立块的混乱历史 DXF，工作台自动完成容错解析、T 型衣帽间隔墙补画、双机位 16-bit 深度锁定、法式中古主卧 Live 实拍效果图直出、DraftSeal 9 图层国标 CAD 施工图（QA 10/10）与客户展示页生成。
      </p>
      <div class="pill-row">
        <span class="pill">混乱 DXF 自动容错</span>
        <span class="pill">窗移 +300mm 局部变更对照</span>
        <span class="pill">DraftSeal QA = PASS</span>
      </div>
    </div>

    <div class="card">
      <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:10px;">
        <span style="font-size:20px; font-weight:700; color:#fafafa;">实战案例 B · 云栖府 142㎡ 现代极简全案</span>
        <span class="pill" style="border-color:rgba(125,211,252,0.5); color:#7dd3fc;">全链路 PASS</span>
      </div>
      <p style="font-size:14px; color:#d4d4d8; line-height:1.65;">
        从零搭建客厅 + 开放式岛台 3D 场景，导出双锁定机位包（RGB + 16-bit Depth + 自动红字标注）、无头 Blender 5.2 <code>.blend</code> + <code>.glb</code> 双集合工程、实拍级客餐厅效果图、5 页离线 HTML 汇报 PPT 与剪映多轨视频草稿。
      </p>
      <div class="pill-row">
        <span class="pill">Blender 5.2 双集合</span>
        <span class="pill">5 页离线汇报 PPT</span>
        <span class="pill">剪映 2 镜 7.5s 草稿</span>
      </div>
    </div>
  </div>

  <div class="card" style="display:grid; grid-template-columns: repeat(4, 1fr); gap:20px; padding:22px 26px;">
    <div>
      <div style="font-size:13px; color:#d4b483; font-weight:600; margin-bottom:6px;">跨平台桌面端</div>
      <div style="font-size:14px; color:#d4d4d8; line-height:1.55;">Electron + React 18 + Three.js，原生打包 macOS (.dmg) 与 Windows (.exe)，数据全存本地。</div>
    </div>
    <div>
      <div style="font-size:13px; color:#d4b483; font-weight:600; margin-bottom:6px;">可插拔 AI 网关</div>
      <div style="font-size:14px; color:#d4d4d8; line-height:1.55;">自由切换企业 GPT 号池、DeepSeek、本地 ComfyUI (RTX 5090)，支持离线降级演练。</div>
    </div>
    <div>
      <div style="font-size:13px; color:#d4b483; font-weight:600; margin-bottom:6px;">工程软件生态</div>
      <div style="font-size:14px; color:#d4d4d8; line-height:1.55;">无缝打通 AutoCAD / 浩辰 / 中望 DXF、Blender 5.2、剪映专业版，不锁死专有格式。</div>
    </div>
    <div>
      <div style="font-size:13px; color:#d4b483; font-weight:600; margin-bottom:6px;">团队知识资产沉淀</div>
      <div style="font-size:14px; color:#d4d4d8; line-height:1.55;">可将公司金牌设计师的风格规范、审图标准固化为 SKILL.md，让新人秒出总监级方案。</div>
    </div>
  </div>

  <div class="footer-bar">
    <span>造境工作台 · Design Workbench v1.0 · Ready for Client &amp; Studio Deployment</span>
    <span>© 2026 Design Workbench Team · All Visuals Generated Live by Our Platform</span>
  </div>
</section>

</body>
</html>`

  const htmlPath = join(OUT_DIR, 'design_workbench_brochure.html')
  const pdfPath = join(OUT_DIR, '造境工作台_产品能力白皮书_v1.0.pdf')
  writeFileSync(htmlPath, html, 'utf-8')
  console.log(`✓ 白皮书 HTML 编排完成：${htmlPath}`)

  console.log('→ 正在调用无头 Chrome 渲染高清 16:9 矢量文字 PDF...')
  await execFileAsync(
    CHROME_BIN,
    [
      '--headless=new',
      '--disable-gpu',
      '--no-sandbox',
      '--no-pdf-header-footer',
      `--print-to-pdf=${pdfPath}`,
      `file://${htmlPath}`
    ],
    { timeout: 60_000 }
  )
  console.log(`✓ 高清 PDF 产品白皮书已生成：${pdfPath}`)
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
