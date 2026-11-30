"""
造境工作台（Design Workbench）30 秒「软件实机操作演示」大片 · 纯代码渲染引擎
彻底告别静态效果图堆砌，以 1:1 真实软件 UI（Obsidian & Warm Brass 桌面端界面）为核心舞台，
通过动态鼠标指针、点击波纹、实时打字、参数拉杆、红箭头绘制、节点贝塞尔连线与 4 列工作台联动，
在 30 秒内有机串联起软件全部核心能力：
  00:00–04.5s  Act 1 · 造境 STUDIO 启动：导入平面图 + 19 技能/6 工作坊模板 + 一句话「建 3D」
  04.5–10.0s   Act 2 · 3D 工作室实操：实时拖动层高(2800→3400mm) + 60 家具贴墙吸附 + 多机位白模锁定
  10.0–16.5s   Act 3 · 「4 阶段集成流」多列批处理：现场画红箭头 → 白模 → 软装深化 → 风格渲染 → 反 CG 精修
  16.5–21.5s   Act 4 · 无限节点画布：贝塞尔数据流连线（2×2 宫格同生 → 自动切分 → 节点内日转蓝调黄昏）
  21.5–26.5s   Act 5 · 交付体检与一键打包：国标 4 张 CAD + 12 区 BOM/水电 Excel + 3MB 微信 PDF + SU/Blender + 剪映
  26.5–30.0s   Finale · 造境 STUDIO 品牌定版（Mac & Windows）
"""

import math
import os
import subprocess
from PIL import Image, ImageDraw, ImageEnhance, ImageFilter, ImageFont, ImageOps

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
VILLA_DIR = os.path.join(ROOT, "demo-output", "villa-1f-challenge")
WB_DIR = os.path.join(VILLA_DIR, "whitebox")
R_DIR = os.path.join(VILLA_DIR, "renders")
OUT_DIR = os.path.join(ROOT, "demo-output", "promo-30s")
os.makedirs(OUT_DIR, exist_ok=True)

FFMPEG = "/opt/homebrew/bin/ffmpeg"
FONT_ZH = "/System/Library/Fonts/STHeiti Medium.ttc"
FONT_EN = "/System/Library/Fonts/Supplemental/Arial Unicode.ttf"
BGM_WAV = os.path.join(OUT_DIR, "classical_bgm.wav")

W, H, FPS, TOTAL_SEC = 1920, 1080, 30, 30
TOTAL_FRAMES = FPS * TOTAL_SEC  # 900 frames

# Palette (Exact Design Workbench Obsidian & Warm Brass)
BG_WALLPAPER = (8, 8, 11)
APP_BG = (11, 11, 14)
HEADER_BG = (15, 15, 19)
PANEL_BG = (19, 19, 24)
CARD_BG = (25, 25, 32)
BORDER = (44, 44, 54)
BRASS = (212, 180, 131)
BRASS_HI = (242, 219, 176)
WHITE = (245, 245, 247)
MUTED = (152, 152, 166)
GREEN = (52, 211, 153)
RED = (239, 68, 68)
CYAN = (94, 234, 212)


def font(sz: int, en: bool = False):
    p = FONT_EN if en and os.path.exists(FONT_EN) else FONT_ZH
    return ImageFont.truetype(p, sz)


F_HERO = font(74)
F_TITLE = font(34)
F_H2 = font(26)
F_UI = font(20)
F_SM = font(17)
F_XS = font(14)
F_MONO = font(16, en=True)


def ease_out(t: float) -> float:
    t = max(0.0, min(1.0, t))
    return 1.0 - (1.0 - t) ** 3


def ease_io(t: float) -> float:
    t = max(0.0, min(1.0, t))
    return 4 * t * t * t if t < 0.5 else 1 - ((-2 * t + 2) ** 3) / 2


def lerp(a: float, b: float, t: float) -> float:
    return a + (b - a) * max(0.0, min(1.0, t))


def fit(path: str, size) -> Image.Image:
    return ImageOps.fit(Image.open(path).convert("RGB"), size, method=Image.Resampling.LANCZOS)


def draw_cursor(draw: ImageDraw.ImageDraw, x: int, y: int, click_pulse: float = 0.0):
    if click_pulse > 0.01:
        r = int(10 + click_pulse * 28)
        draw.ellipse([x - r, y - r, x + r, y + r], outline=BRASS_HI, width=3)
    pts = [(x, y), (x, y + 26), (x + 7, y + 20), (x + 13, y + 31), (x + 17, y + 29), (x + 11, y + 18), (x + 20, y + 18)]
    draw.polygon(pts, fill=WHITE, outline=(10, 10, 14))


def draw_app_shell(
    draw: ImageDraw.ImageDraw,
    active_mode: str = "split",
    highlight_btn: str = "",
    subtitle_pill: str = "",
):
    # Outer desktop stage + rounded macOS app window
    wx0, wy0, wx1, wy1 = 46, 36, W - 46, H - 72
    draw.rounded_rectangle([wx0, wy0, wx1, wy1], radius=16, fill=APP_BG, outline=(58, 54, 46), width=2)
    # Header bar
    draw.rounded_rectangle([wx0, wy0, wx1, wy0 + 62], radius=16, fill=HEADER_BG)
    draw.rectangle([wx0, wy0 + 42, wx1, wy0 + 62], fill=HEADER_BG)
    draw.line([(wx0, wy0 + 62), (wx1, wy0 + 62)], fill=BORDER, width=1)

    # macOS traffic lights
    for i, c in enumerate([(255, 95, 86), (255, 189, 46), (39, 201, 63)]):
        cx = wx0 + 26 + i * 22
        draw.ellipse([cx - 6, wy0 + 25, cx + 6, wy0 + 37], fill=c)

    # Brand
    draw.rounded_rectangle([wx0 + 104, wy0 + 15, wx0 + 136, wy0 + 47], radius=7, fill=(28, 25, 22), outline=BRASS, width=1)
    draw.text((wx0 + 113, wy0 + 21), "境", font=F_UI, fill=BRASS)
    draw.text((wx0 + 148, wy0 + 19), "造境", font=F_H2, fill=WHITE)
    draw.text((wx0 + 206, wy0 + 24), "STUDIO", font=F_MONO, fill=MUTED)

    # Center 3-state segmented control
    sx = W // 2 - 195
    draw.rounded_rectangle([sx, wy0 + 13, sx + 390, wy0 + 49], radius=18, fill=(22, 22, 28), outline=BORDER, width=1)
    tabs = [("code", "智能体"), ("split", "双屏协同"), ("canvas", "无限画布")]
    for i, (tid, lbl) in enumerate(tabs):
        tx0 = sx + 5 + i * 127
        if tid == active_mode:
            draw.rounded_rectangle([tx0, wy0 + 17, tx0 + 123, wy0 + 45], radius=14, fill=BRASS)
            draw.text((tx0 + 30, wy0 + 21), lbl, font=F_SM, fill=(10, 10, 12))
        else:
            draw.text((tx0 + 30, wy0 + 21), lbl, font=F_SM, fill=MUTED)

    # Right action buttons
    btns = [
        ("integrated", "4 阶段集成流", 136),
        ("bom", "资产包 & BOM", 138),
        ("outputs", "成果库", 84),
        ("deck", "导出全案包", 122),
    ]
    rx = wx1 - 18
    for bid, blbl, bw in reversed(btns):
        bx0 = rx - bw
        is_hi = bid == highlight_btn
        fill = (52, 43, 28) if is_hi else (24, 24, 30)
        outline = BRASS_HI if is_hi else BORDER
        draw.rounded_rectangle([bx0, wy0 + 15, rx, wy0 + 47], radius=8, fill=fill, outline=outline, width=2 if is_hi else 1)
        draw.text((bx0 + 14, wy0 + 21), blbl, font=F_SM, fill=BRASS_HI if is_hi else WHITE)
        rx = bx0 - 10

    # Bottom story caption bar outside app window
    if subtitle_pill:
        bb = draw.textbbox((0, 0), subtitle_pill, font=F_UI)
        tw = bb[2] - bb[0]
        px0 = (W - tw) // 2 - 28
        draw.rounded_rectangle([px0, H - 56, px0 + tw + 56, H - 14], radius=21, fill=(20, 19, 17), outline=BRASS, width=1)
        draw.text((px0 + 28, H - 46), subtitle_pill, font=F_UI, fill=BRASS_HI)


def draw_bezier_wire(draw: ImageDraw.ImageDraw, p0, p3, pulse_t: float, color=BRASS):
    x0, y0 = p0
    x3, y3 = p3
    cx1, cy1 = x0 + (x3 - x0) * 0.45, y0
    cx2, cy2 = x0 + (x3 - x0) * 0.55, y3
    pts = []
    for i in range(28):
        t = i / 27.0
        mt = 1.0 - t
        x = mt**3 * x0 + 3 * mt**2 * t * cx1 + 3 * mt * t**2 * cx2 + t**3 * x3
        y = mt**3 * y0 + 3 * mt**2 * t * cy1 + 3 * mt * t**2 * cy2 + t**3 * y3
        pts.append((x, y))
    draw.line(pts, fill=color, width=3)
    # Animated glowing data packet traveling along wire
    pt = pulse_t % 1.0
    mt = 1.0 - pt
    px = mt**3 * x0 + 3 * mt**2 * pt * cx1 + 3 * mt * pt**2 * cx2 + pt**3 * x3
    py = mt**3 * y0 + 3 * mt**2 * pt * cy1 + 3 * mt * pt**2 * cy2 + pt**3 * y3
    draw.ellipse([px - 6, py - 6, px + 6, py + 6], fill=BRASS_HI, outline=WHITE, width=2)


def main():
    print("→ [1/3] 预加载素材并准备 1:1 软件交互界面渲染...")
    plan_small = ImageOps.contain(Image.open(os.path.join(VILLA_DIR, "source_1f_plan.png")).convert("RGB"), (420, 560), method=Image.Resampling.LANCZOS)
    plan_col = ImageOps.contain(Image.open(os.path.join(VILLA_DIR, "source_1f_plan.png")).convert("RGB"), (360, 210), method=Image.Resampling.LANCZOS)

    wb_rec = fit(os.path.join(WB_DIR, "01_reception_whitebox.png"), (940, 620))
    wb_din = fit(os.path.join(WB_DIR, "02_dining_whitebox.png"), (940, 620))
    wb_kit = fit(os.path.join(WB_DIR, "03_kitchen_whitebox.png"), (940, 620))
    wb_bed = fit(os.path.join(WB_DIR, "05_guest_bedroom_whitebox.png"), (940, 620))

    col_wbs = [
        fit(os.path.join(WB_DIR, "01_reception_whitebox.png"), (388, 225)),
        fit(os.path.join(WB_DIR, "02_dining_whitebox.png"), (388, 225)),
        fit(os.path.join(WB_DIR, "03_kitchen_whitebox.png"), (388, 225)),
        fit(os.path.join(WB_DIR, "05_guest_bedroom_whitebox.png"), (388, 225)),
    ]
    col_rls = [
        fit(os.path.join(R_DIR, "01_reception.png"), (388, 225)),
        fit(os.path.join(R_DIR, "02_dining.png"), (388, 225)),
        fit(os.path.join(R_DIR, "03_kitchen.png"), (388, 225)),
        fit(os.path.join(R_DIR, "05_guest_bedroom.png"), (388, 225)),
    ]

    grid_2x2 = fit(os.path.join(ROOT, "demo-output", "workshop-grid-verify", "contact_sheet_2x2.png"), (390, 260))
    node_rec = fit(os.path.join(R_DIR, "01_reception.png"), (390, 260))
    node_day = fit(os.path.join(R_DIR, "08a_backyard_day.png"), (440, 290))
    node_dsk = fit(os.path.join(R_DIR, "08b_backyard_dusk.png"), (440, 290))
    deliv_kit = fit(os.path.join(R_DIR, "03_kitchen.png"), (420, 260))
    deliv_fyd = fit(os.path.join(R_DIR, "07_front_courtyard.png"), (420, 260))
    outro_bg = ImageEnhance.Brightness(fit(os.path.join(R_DIR, "01_reception.png"), (W, H)).filter(ImageFilter.GaussianBlur(10))).enhance(0.24)

    mp4_1080 = os.path.join(OUT_DIR, "造境工作台_30秒软件实机演示_1080p.mp4")
    mp4_wechat = os.path.join(OUT_DIR, "造境工作台_30秒软件实机演示_微信版.mp4")

    print("→ [2/3] 正在逐帧代码渲染 900 帧「造境 STUDIO 软件实机操作演示」(1080p @ 30fps)...")
    cmd = [
        FFMPEG, "-y",
        "-f", "rawvideo", "-vcodec", "rawvideo",
        "-s", f"{W}x{H}", "-pix_fmt", "rgb24", "-r", str(FPS), "-i", "-",
        "-i", BGM_WAV,
        "-map", "0:v:0", "-map", "1:a:0",
        "-c:v", "libx264", "-preset", "medium", "-crf", "18", "-pix_fmt", "yuv420p",
        "-c:a", "aac", "-ar", "44100", "-b:a", "192k", "-af", "volume=+18dB,alimiter=limit=0.92",
        "-movflags", "+faststart", "-shortest",
        mp4_1080,
    ]
    proc = subprocess.Popen(cmd, stdin=subprocess.PIPE, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)

    for f in range(TOTAL_FRAMES):
        sec = f / FPS
        frame = Image.new("RGB", (W, H), BG_WALLPAPER)
        draw = ImageDraw.Draw(frame)

        # ==================================================================
        # ACT 1 (0.0s - 4.5s): 双屏智能体 · 上传平面图 + 工作坊模板 + 一句话建 3D
        # ==================================================================
        if sec < 4.5:
            p = sec / 4.5
            draw_app_shell(draw, active_mode="split", subtitle_pill="01 · 智能体双屏：上传平面/DXF，选择工作坊模板，一句话自动解析建 3D")

            # Left Code Agent Panel
            draw.rectangle([48, 100, 760, H - 74], fill=PANEL_BG)
            draw.line([(760, 100), (760, H - 74)], fill=BORDER, width=1)
            draw.text((74, 122), "工作坊一键流水线（6 套模板 · 19 行业技能）", font=F_UI, fill=BRASS_HI)
            presets = [
                ("4 视角宫格同生 · 切分放大", "2×2 省 70% 成本", True),
                ("别墅全案一键交付流", "3D+出图+3MB PDF", False),
                ("三图同参精准控图", "结构+风格+材质", False),
                ("同机位日景 → 蓝调黄昏", "99.9% 像素锁定", False),
            ]
            for i, (pt, pb, sel) in enumerate(presets):
                col_i, row_i = i % 2, i // 2
                bx = 74 + col_i * 334
                by = 162 + row_i * 96
                is_active = sel and p > 0.25
                draw.rounded_rectangle([bx, by, bx + 320, by + 84], radius=10, fill=(32, 29, 24) if is_active else CARD_BG, outline=BRASS if is_active else BORDER, width=2 if is_active else 1)
                draw.text((bx + 14, by + 16), pt, font=F_SM, fill=WHITE)
                draw.text((bx + 14, by + 48), pb, font=F_XS, fill=BRASS if is_active else MUTED)

            # Live typing prompt box
            full_prompt = "按《一层平面图.pdf》按 3400mm 层高建 3D，出全屋 8 区一致效果图 + 施工图 + 提案 PDF"
            chars = int(min(len(full_prompt), max(0, (p - 0.12) * 1.5) * len(full_prompt)))
            draw.rounded_rectangle([74, 384, 734, 514], radius=12, fill=(14, 14, 18), outline=BRASS if p > 0.3 else BORDER, width=2)
            draw.text((92, 404), full_prompt[:chars] + ("|" if (f // 8) % 2 == 0 else ""), font=F_SM, fill=WHITE)
            # "建 3D" & "发送" buttons
            btn3d_hi = p > 0.58
            draw.rounded_rectangle([518, 464, 618, 502], radius=8, fill=BRASS if btn3d_hi else (34, 34, 42), outline=BRASS, width=1)
            draw.text((542, 473), "建 3D", font=F_SM, fill=(10, 10, 12) if btn3d_hi else BRASS_HI)
            draw.rounded_rectangle([628, 464, 720, 502], radius=8, fill=(34, 34, 42))
            draw.text((654, 473), "执行", font=F_SM, fill=WHITE)

            # Live Agent Progress Logs
            logs = [
                (0.35, "✓ 已加载技能：dxf-to-3d / multiview-grid-workshop"),
                (0.55, "✓ 识别 8 大功能区（会客厅/8座餐厅/U型厨/客卧/客卫/庭院）"),
                (0.75, "✓ 毫米级墙体闭合完成（3,400mm 层高 · 0mm 穿模校验）"),
            ]
            for idx, (thr, txt) in enumerate(logs):
                if p >= thr:
                    ly = 544 + idx * 46
                    draw.rounded_rectangle([74, ly, 734, ly + 36], radius=8, fill=(20, 32, 27), outline=(45, 110, 82), width=1)
                    draw.text((90, ly + 8), txt, font=F_SM, fill=GREEN)

            # Right Panel: Live floorplan import + laser scan
            draw.text((800, 122), "原始平面图解析 · 自动识别墙体/门窗/家具坐标系", font=F_UI, fill=WHITE)
            px, py = 1040, 178
            pw, ph = plan_small.size
            draw.rounded_rectangle([px - 18, py - 18, px + pw + 18, py + ph + 44], radius=12, fill=(244, 242, 238), outline=BRASS, width=2)
            frame.paste(plan_small, (px, py))
            draw.text((px + 10, py + ph + 10), "一层平面图.pdf  ·  1:1 坐标系已锁定", font=F_SM, fill=(40, 40, 44))
            sy = py + int(((sec * 0.7) % 1.0) * ph)
            draw.line([(px, sy), (px + pw, sy)], fill=RED, width=3)

            # Animated cursor moving to "建 3D" and clicking
            cx = int(lerp(240, 568, ease_io(min(1.0, p * 1.5))))
            cy = int(lerp(210, 482, ease_io(min(1.0, p * 1.5))))
            click_p = max(0.0, 1.0 - abs(p - 0.65) * 8)
            draw_cursor(draw, cx, cy, click_p)

        # ==================================================================
        # ACT 2 (4.5s - 10.0s): 3D 工作室实操（层高拉杆 + 家具吸附 + 多机位锁定）
        # ==================================================================
        elif sec < 10.0:
            t2 = sec - 4.5
            p = t2 / 5.5
            draw_app_shell(draw, active_mode="split", subtitle_pill="02 · 内置 3D 工作室：实时调层高、60 款家具 0mm 贴墙吸附、WASD 漫游锁机位")

            # Left 2D/Asset Catalog Sidebar
            draw.rectangle([48, 100, 410, H - 74], fill=PANEL_BG)
            draw.line([(410, 100), (410, H - 74)], fill=BORDER, width=1)
            draw.text((70, 122), "3D 工作室 · 家具与参数", font=F_UI, fill=BRASS_HI)

            # Animated Ceiling Height Slider (2800 -> 3400 mm)
            h_val = int(lerp(2800, 3400, ease_io(min(1.0, p * 2.2))))
            draw.rounded_rectangle([70, 166, 386, 256], radius=10, fill=CARD_BG, outline=BRASS, width=1)
            draw.text((86, 180), "全局层高实时调节", font=F_SM, fill=WHITE)
            draw.text((280, 180), f"{h_val} mm", font=F_MONO, fill=BRASS_HI)
            draw.rounded_rectangle([86, 218, 366, 228], radius=5, fill=(45, 45, 56))
            knob_x = int(lerp(140, 290, (h_val - 2800) / 600.0))
            draw.rounded_rectangle([86, 218, knob_x, 228], radius=5, fill=BRASS)
            draw.ellipse([knob_x - 9, 214, knob_x + 9, 232], fill=WHITE, outline=BRASS, width=2)

            # Animated Daylight Slider (09:00 -> 16:30)
            hr = lerp(9.0, 16.5, ease_io(max(0.0, (p - 0.25) / 0.5)))
            draw.rounded_rectangle([70, 274, 386, 364], radius=10, fill=CARD_BG, outline=BORDER, width=1)
            draw.text((86, 288), "物理日照时段模拟", font=F_SM, fill=WHITE)
            draw.text((296, 288), f"{int(hr):02d}:{int((hr % 1) * 60):02d}", font=F_MONO, fill=CYAN)
            draw.rounded_rectangle([86, 326, 366, 336], radius=5, fill=(45, 45, 56))
            dkx = int(lerp(110, 325, (hr - 9.0) / 7.5))
            draw.rounded_rectangle([86, 326, dkx, 336], radius=5, fill=CYAN)
            draw.ellipse([dkx - 9, 322, dkx + 9, 340], fill=WHITE, outline=CYAN, width=2)

            # 60+ Furniture Snapping Cards
            draw.text((70, 392), "60+ 家具库（0mm 贴墙吸附）", font=F_SM, fill=MUTED)
            f_items = ["L型模块沙发 · 3400×1000", "8座黑白根圆餐桌 · Ø1600", "U型定制橱柜 · 600mm 进深", "双跑悬挑楼梯 + 电梯井", "客卧通顶衣柜 · 600mm"]
            for i, fi in enumerate(f_items):
                fy = 426 + i * 52
                draw.rounded_rectangle([70, fy, 386, fy + 42], radius=8, fill=CARD_BG, outline=GREEN if i < 3 else BORDER, width=1)
                draw.text((86, fy + 11), fi, font=F_SM, fill=WHITE)
                draw.text((342, fy + 12), "✓", font=F_SM, fill=GREEN)

            # One-click Capture & Export Button
            cap_hi = p > 0.72
            draw.rounded_rectangle([70, 720, 386, 774], radius=10, fill=BRASS if cap_hi else (38, 34, 26), outline=BRASS_HI, width=2)
            draw.text((104, 736), "锁定 3D 机位 · 直出效果图", font=F_UI, fill=(10, 10, 12) if cap_hi else BRASS_HI)
            draw.text((74, 796), "同步导出：.blend / .glb / .obj / .fbx / SU.rb", font=F_XS, fill=MUTED)

            # Center/Right Live 3D Viewport cycling 4 cameras
            wbs = [(wb_rec, "CAM 01 · 会客厅 (FOV 58°)"), (wb_din, "CAM 02 · 8座餐厅 (FOV 56°)"), (wb_kit, "CAM 03 · U型明厨 (FOV 58°)"), (wb_bed, "CAM 05 · 一层客卧 (FOV 58°)")]
            cam_idx = min(3, int(p * 4))
            cur_wb, cam_lbl = wbs[cam_idx]
            vx, vy = 446, 134
            draw.rounded_rectangle([vx - 4, vy - 4, vx + 944, vy + 624], radius=12, fill=(18, 18, 22), outline=BRASS, width=2)
            frame.paste(cur_wb, (vx, vy))
            # 3D HUD overlay inside viewport
            draw.rounded_rectangle([vx + 18, vy + 18, vx + 370, vy + 58], radius=8, fill=(12, 12, 16), outline=BRASS, width=1)
            draw.text((vx + 32, vy + 27), cam_lbl, font=F_SM, fill=BRASS_HI)
            draw.rounded_rectangle([vx + 680, vy + 18, vx + 920, vy + 58], radius=8, fill=(12, 12, 16), outline=GREEN, width=1)
            draw.text((vx + 696, vy + 27), f"层高 {h_val}mm · 0mm 穿墙", font=F_SM, fill=GREEN)

            # Camera switcher strip below 3D viewport
            for i, (_, cl) in enumerate(wbs):
                cx0 = vx + i * 238
                sel = i == cam_idx
                draw.rounded_rectangle([cx0, vy + 644, cx0 + 226, vy + 694], radius=8, fill=(40, 35, 25) if sel else CARD_BG, outline=BRASS if sel else BORDER, width=2 if sel else 1)
                draw.text((cx0 + 14, vy + 659), cl.split(" (")[0], font=F_SM, fill=BRASS_HI if sel else MUTED)

            # Right-side 3D camera inspector card
            ix = 1420
            draw.rounded_rectangle([ix, 134, W - 74, 830], radius=12, fill=PANEL_BG, outline=BORDER, width=1)
            draw.text((ix + 20, 156), "WASD 第一人称机位", font=F_UI, fill=WHITE)
            draw.text((ix + 20, 198), "相机坐标：(5.10, 7.90, 1.42) m", font=F_SM, fill=MUTED)
            draw.text((ix + 20, 232), "视场角：58°  ·  24mm 移轴", font=F_SM, fill=MUTED)
            draw.text((ix + 20, 266), "重投影误差：0.000 px", font=F_SM, fill=GREEN)
            draw.line([(ix + 20, 314), (W - 94, 314)], fill=BORDER, width=1)
            draw.text((ix + 20, 336), "已保存工程交接包", font=F_UI, fill=BRASS_HI)
            for j, ext in enumerate(["✓ villa_1f_scene.blend", "✓ villa_1f_scene.glb", "✓ villa_1f_scene.fbx", "✓ import_to_sketchup.rb", "✓ 6 机位深度/白模包"]):
                draw.text((ix + 24, 384 + j * 44), ext, font=F_SM, fill=WHITE)

            # Cursor dragging height slider then clicking capture
            if p < 0.55:
                draw_cursor(draw, knob_x, 223, 0.0)
            else:
                tp = (p - 0.55) / 0.45
                draw_cursor(draw, int(lerp(knob_x, 228, ease_io(tp))), int(lerp(223, 748, ease_io(tp))), max(0.0, 1.0 - abs(p - 0.8) * 10))

        # ==================================================================
        # ACT 3 (10.0s - 16.5s): 「4 阶段集成流」多列工作台实操（画红箭头 → 4 步出图）
        # ==================================================================
        elif sec < 16.5:
            t3 = sec - 10.0
            p = t3 / 6.5
            draw_app_shell(draw, active_mode="split", highlight_btn="integrated", subtitle_pill="03 · 4 阶段集成工作流：现场画红箭头 → 批量白模 → 软装深化 → 排除布局风格渲染 → 反 CG 精修")

            # Batch stage bar inside integrated workspace
            draw.rectangle([48, 100, W - 48, 166], fill=(18, 18, 24))
            draw.line([(48, 166), (W - 48, 166)], fill=BORDER, width=1)
            draw.text((76, 120), "家装平面图 · 4 阶段集成工作流（多列批处理）", font=F_UI, fill=WHITE)

            stage_idx = 0 if p < 0.28 else (1 if p < 0.52 else (2 if p < 0.78 else 3))
            stages = ["① 批量结构白模", "② 软装体量深化", "③ 风格渲染（排除布局）", "④ 反 CG / 色彩渗透精修"]
            sx = 860
            for i, st in enumerate(stages):
                bw = 232
                is_cur = i == stage_idx
                is_done = i < stage_idx
                fill = BRASS if is_cur else ((20, 44, 34) if is_done else CARD_BG)
                outline = BRASS_HI if is_cur else (GREEN if is_done else BORDER)
                draw.rounded_rectangle([sx, 114, sx + bw, 152], radius=8, fill=fill, outline=outline, width=2 if is_cur else 1)
                draw.text((sx + 16, 123), st, font=F_SM, fill=(10, 10, 12) if is_cur else (GREEN if is_done else MUTED))
                sx += bw + 12

            # 4 Room Columns side-by-side
            col_titles = ["图 1 · 会客厅", "图 2 · 8座餐厅", "图 3 · U型明厨", "图 4 · 一层客卧"]
            col_overrides = ["烟熏橡木 + 黑白根奢石", "暖棕鞍革餐椅 + 环形吊灯", "冷灰岩板 + 江南窗景", "微水泥 + 柔和晨光"]
            for i in range(4):
                cx0 = 72 + i * 448
                cy0 = 188
                draw.rounded_rectangle([cx0, cy0, cx0 + 428, H - 96], radius=12, fill=PANEL_BG, outline=BRASS if i == 0 and stage_idx == 0 else BORDER, width=2 if i == 0 and stage_idx == 0 else 1)
                draw.text((cx0 + 18, cy0 + 16), col_titles[i], font=F_UI, fill=WHITE)
                draw.rounded_rectangle([cx0 + 306, cy0 + 12, cx0 + 410, cy0 + 42], radius=6, fill=(58, 22, 24) if (i == 0 and p < 0.35) else CARD_BG, outline=RED if (i == 0 and p < 0.35) else BORDER, width=1)
                draw.text((cx0 + 318, cy0 + 18), "↗ 画红箭头", font=F_XS, fill=(255, 160, 160) if (i == 0 and p < 0.35) else MUTED)

                # Top slot: Floorplan + animated red camera arrow drawing!
                draw.rounded_rectangle([cx0 + 18, cy0 + 54, cx0 + 410, cy0 + 272], radius=8, fill=(242, 240, 236))
                frame.paste(plan_col, (cx0 + 34, cy0 + 58))
                # Draw animated red camera sightline arrow on all columns
                arr_p = ease_out(min(1.0, p * 4.5))
                ax1, ay1 = cx0 + 210, cy0 + 210
                ax2 = int(lerp(ax1, cx0 + 265 - i * 25, arr_p))
                ay2 = int(lerp(ay1, cy0 + 112, arr_p))
                draw.line([(ax1, ay1), (ax2, ay2)], fill=RED, width=5)
                draw.ellipse([ax1 - 7, ay1 - 7, ax1 + 7, ay1 + 7], fill=RED, outline=WHITE, width=2)
                if arr_p > 0.6:
                    draw.polygon([(ax2, ay2 - 8), (ax2 - 9, ay2 + 10), (ax2 + 9, ay2 + 10)], fill=RED)
                draw.rounded_rectangle([cx0 + 24, cy0 + 236, cx0 + 210, cy0 + 264], radius=4, fill=(18, 18, 22))
                draw.text((cx0 + 32, cy0 + 242), "红箭头朝向：向北平视", font=F_XS, fill=BRASS_HI)

                # Middle metadata pill
                draw.rounded_rectangle([cx0 + 18, cy0 + 286, cx0 + 410, cy0 + 344], radius=8, fill=CARD_BG)
                draw.text((cx0 + 30, cy0 + 294), "单列材质覆写（排除布局）：", font=F_XS, fill=MUTED)
                draw.text((cx0 + 30, cy0 + 316), col_overrides[i], font=F_SM, fill=BRASS_HI)

                # Bottom Live Output Slot: Morphs from Whitebox -> Photorealistic Render via vertical wipe!
                ox, oy = cx0 + 20, cy0 + 362
                draw.rounded_rectangle([ox - 2, oy - 2, ox + 390, oy + 227], radius=8, fill=(12, 12, 16), outline=GREEN if stage_idx >= 2 else BORDER, width=2)
                if p < 0.45:
                    frame.paste(col_wbs[i], (ox, oy))
                    tag_txt = "① 结构白模锁定中..." if p < 0.28 else "② 软装体量深化完成"
                else:
                    wp = ease_io(min(1.0, (p - 0.45) / 0.30))
                    sw = int(388 * wp)
                    frame.paste(col_wbs[i], (ox, oy))
                    if sw > 0:
                        frame.paste(col_rls[i].crop((0, 0, sw, 225)), (ox, oy))
                    if 0 < sw < 388:
                        draw.line([(ox + sw, oy), (ox + sw, oy + 225)], fill=BRASS_HI, width=4)
                    tag_txt = "③ 风格渲染完成" if stage_idx == 2 else "④ 反 CG / 色彩渗透 GI ✓"
                draw.rounded_rectangle([ox + 10, oy + 186, ox + 260, oy + 216], radius=5, fill=(12, 12, 16))
                draw.text((ox + 18, oy + 193), tag_txt, font=F_XS, fill=GREEN if stage_idx >= 2 else BRASS_HI)

                # Bottom action strip
                draw.rounded_rectangle([cx0 + 18, cy0 + 602, cx0 + 410, cy0 + 642], radius=8, fill=(22, 42, 34) if stage_idx == 3 else CARD_BG, outline=GREEN if stage_idx == 3 else BORDER, width=1)
                draw.text((cx0 + 108, cy0 + 612), "✓ 已入库 · 双击灯箱放大" if stage_idx == 3 else "等待反 CG 精修...", font=F_SM, fill=GREEN if stage_idx == 3 else MUTED)

            # Cursor draws red arrow on Col 1, then clicks Stage 3 & Stage 4
            if p < 0.32:
                draw_cursor(draw, ax2, ay2, 0.0)
            elif p < 0.65:
                draw_cursor(draw, 1460, 134, max(0.0, 1.0 - abs(p - 0.50) * 10))
            else:
                draw_cursor(draw, 1705, 134, max(0.0, 1.0 - abs(p - 0.78) * 10))

        # ==================================================================
        # ACT 4 (16.5s - 21.5s): 无限节点画布（2×2 宫格同生 + 日转蓝调黄昏节点联动）
        # ==================================================================
        elif sec < 21.5:
            t4 = sec - 16.5
            p = t4 / 5.0
            draw_app_shell(draw, active_mode="canvas", subtitle_pill="04 · 无限节点画布：2×2 多视角宫格同生（省 70% 成本）→ 自动切分 → 像素锁定日转蓝调黄昏")

            # Dot-grid infinite canvas background
            for gx in range(74, W - 64, 36):
                for gy in range(120, H - 90, 36):
                    draw.ellipse([gx - 1, gy - 1, gx + 1, gy + 1], fill=(42, 42, 52))

            # Animated glowing Bezier wires connecting 3 nodes
            draw_bezier_wire(draw, (530, 370), (680, 370), sec * 0.9, BRASS)
            draw_bezier_wire(draw, (1120, 370), (1260, 440), sec * 0.9 + 0.35, CYAN)

            # Node 1: 2x2 Multi-View Contact Sheet Grid
            n1x, n1y = 100, 190
            draw.rounded_rectangle([n1x, n1y, n1x + 430, n1y + 390], radius=14, fill=PANEL_BG, outline=BRASS, width=2)
            draw.text((n1x + 18, n1y + 16), "多视角 2×2 宫格同生节点", font=F_UI, fill=BRASS_HI)
            draw.text((n1x + 18, n1y + 46), "一次渲染锁定 4 视角木石/光影 · 省 70% 成本", font=F_XS, fill=MUTED)
            frame.paste(grid_2x2, (n1x + 20, n1y + 76))
            draw.rounded_rectangle([n1x + 20, n1y + 346, n1x + 410, n1y + 376], radius=6, fill=(22, 40, 32))
            draw.text((n1x + 34, n1y + 353), "✓ 1548×1036 联系表拼图就绪", font=F_XS, fill=GREEN)

            # Node 2: Auto-Split & Lanczos Upscale
            n2x, n2y = 680, 190
            draw.rounded_rectangle([n2x, n2y, n2x + 440, n2y + 390], radius=14, fill=PANEL_BG, outline=GREEN, width=2)
            draw.text((n2x + 18, n2y + 16), "自动宫格切分 + 2K 放大节点", font=F_UI, fill=WHITE)
            draw.text((n2x + 18, n2y + 46), "精准裁边去黑缝 · Lanczos 锐化 1536×1024", font=F_XS, fill=MUTED)
            frame.paste(node_rec, (n2x + 24, n2y + 76))
            draw.rounded_rectangle([n2x + 24, n2y + 346, n2x + 414, n2y + 376], radius=6, fill=(22, 40, 32))
            draw.text((n2x + 38, n2y + 353), "✓ 已拆分 4 张独立高清大图", font=F_XS, fill=GREEN)

            # Node 3: Live Locked-Camera Day -> Dusk Blue Hour Relight Node!
            n3x, n3y = 1260, 220
            draw.rounded_rectangle([n3x, n3y, n3x + 490, n3y + 460], radius=14, fill=PANEL_BG, outline=CYAN, width=2)
            draw.text((n3x + 20, n3y + 16), "同机位日夜重打光节点", font=F_UI, fill=CYAN)
            draw.text((n3x + 20, n3y + 46), "99.9% 像素锁定 · 5500K 午后 → 2700K 蓝调黄昏", font=F_XS, fill=MUTED)
            wp = ease_io(min(1.0, max(0.0, (p - 0.15) / 0.70)))
            sx = int(440 * wp)
            ix, iy = n3x + 24, n3y + 78
            frame.paste(node_day, (ix, iy))
            if sx > 0:
                frame.paste(node_dsk.crop((0, 0, sx, 290)), (ix, iy))
            draw.line([(ix + sx, iy), (ix + sx, iy + 290)], fill=BRASS_HI, width=4)
            draw.ellipse([ix + sx - 12, iy + 133, ix + sx + 12, iy + 157], fill=BRASS_HI, outline=(10, 10, 14), width=2)
            draw.text((ix + 12, iy + 258), "2700K 蓝调黄昏" if wp > 0.35 else "5500K 午后日景", font=F_SM, fill=WHITE)
            draw.rounded_rectangle([ix, iy + 306, ix + 440, iy + 354], radius=8, fill=CARD_BG)
            draw.text((ix + 18, iy + 320), f"光影进度：{int(wp * 100)}%   ·   几何偏移：0.00 px", font=F_SM, fill=BRASS_HI)

            # Floating Canvas Shortcut Bar at bottom of canvas
            draw.rounded_rectangle([W // 2 - 330, H - 134, W // 2 + 330, H - 96], radius=19, fill=(18, 18, 22), outline=BORDER, width=1)
            draw.text((W // 2 - 300, H - 125), "右键/双击 添加节点  ·  滚轮 缩放  ·  空格+拖拽 平移  ·  Shift+点击 多选", font=F_SM, fill=MUTED)

            # Cursor dragging the Day/Dusk slider handle inside Node 3!
            draw_cursor(draw, ix + sx, iy + 145, 0.0)

        # ==================================================================
        # ACT 5 (21.5s - 26.5s): 工程交付红线体检 & 全套商业成果一键打包
        # ==================================================================
        elif sec < 26.5:
            t5 = sec - 21.5
            p = t5 / 5.0
            draw_app_shell(draw, active_mode="code", highlight_btn="deck", subtitle_pill="05 · 工程交付红线体检 + 一键打包：国标 CAD、12 区 BOM 水电、3MB 微信 PDF、剪映草稿")

            # Left: Delivery Audit Scorecard animating green PASS badges
            draw.rounded_rectangle([84, 134, 920, H - 108], radius=14, fill=PANEL_BG, outline=BRASS, width=2)
            draw.text((112, 160), "全链路工程交付自动化体检（100% 达标放行）", font=F_H2, fill=WHITE)
            checks = [
                ("01 · DraftSeal 4 张国标 CAD 施工套图", "平面/拆改/水电/吊顶 · 保存后 4/4 DXF 独立重读", "PASS"),
                ("02 · 全屋 12 区家具 BOM & 水电点位 Excel", "63 个水电点位 · 衣柜/橱柜 600mm 定制模数核验", "PASS"),
                ("03 · 平面房间清单 vs 效果图覆盖率对账", "8 / 8 全空间 100% 覆盖（零遗漏房间）", "PASS"),
                ("04 · 中英文图纸标注拼写质检", "0 处错别字（自动拦截 DINNING / BACKYAR）", "PASS"),
                ("05 · 暗黑画廊商业提案 PDF（含 SVG 小地图）", "37.95 MB 无损原版 + 2.98 MB 微信直传版", "PASS"),
                ("06 · 3D 工程交接 & 60s 漫游视频草稿", ".blend/.glb/.fbx/SU.rb + 剪映多轨草稿包", "PASS"),
            ]
            for i, (ct, cd, st) in enumerate(checks):
                if p >= i * 0.11:
                    cy = 224 + i * 114
                    draw.rounded_rectangle([112, cy, 892, cy + 96], radius=10, fill=CARD_BG, outline=(42, 92, 72), width=1)
                    draw.text((134, cy + 16), ct, font=F_UI, fill=WHITE)
                    draw.text((134, cy + 52), cd, font=F_SM, fill=MUTED)
                    draw.rounded_rectangle([780, cy + 28, 870, cy + 66], radius=8, fill=(18, 62, 44), outline=GREEN, width=1)
                    draw.text((800, cy + 37), st, font=F_SM, fill=GREEN)

            # Right: Deliverables Showcase Stack
            rx = 960
            draw.rounded_rectangle([rx, 134, W - 84, H - 108], radius=14, fill=PANEL_BG, outline=BORDER, width=1)
            draw.text((rx + 26, 160), "一键产出商业交付包（点击即可发微信 / 进工地）", font=F_H2, fill=BRASS_HI)
            frame.paste(deliv_kit, (rx + 26, 224))
            draw.rounded_rectangle([rx + 26, 484, rx + 446, 524], radius=0, fill=(14, 14, 18))
            draw.text((rx + 40, 494), "暗黑画廊 PDF · 含左下角自动 SVG 机位视锥", font=F_SM, fill=BRASS_HI)

            frame.paste(deliv_fyd, (rx + 464, 224))
            draw.rounded_rectangle([rx + 464, 484, rx + 884, 524], radius=0, fill=(14, 14, 18))
            draw.text((rx + 478, 494), "前庭院/客卧/客卫 · 100% 补齐无遗漏", font=F_SM, fill=GREEN)

            # BOM / MEP Mini Table preview
            draw.rounded_rectangle([rx + 26, 548, rx + 884, H - 134], radius=10, fill=(14, 14, 18), outline=BORDER, width=1)
            draw.text((rx + 46, 566), "全屋家具 BOM & 水电点位表（UTF-8 BOM Excel 直开）", font=F_UI, fill=WHITE)
            rows = [
                ("会客厅", "L型模块沙发 · 3400×1000×820mm", "开关×4 / 五孔×8 / 16A×1"),
                ("餐厅", "黑白根圆餐桌 + 餐边柜 420mm ✓", "开关×2 / 五孔×5 / 给水×1"),
                ("厨房", "U型定制橱柜 · 600mm 标准模数 ✓", "开关×2 / 五孔×6 / 16A×2"),
                ("客卧", "通顶定制衣柜 · 600mm 标准模数 ✓", "开关×2 / 五孔×5 / 网口×1"),
            ]
            for j, (rz, rn, rm) in enumerate(rows):
                ry = 612 + j * 56
                draw.line([(rx + 46, ry - 6), (rx + 864, ry - 6)], fill=(34, 34, 42), width=1)
                draw.text((rx + 46, ry + 6), rz, font=F_SM, fill=BRASS_HI)
                draw.text((rx + 150, ry + 6), rn, font=F_SM, fill=WHITE)
                draw.text((rx + 560, ry + 6), rm, font=F_SM, fill=CYAN)

        # ==================================================================
        # FINALE (26.5s - 30.0s): 品牌定版
        # ==================================================================
        else:
            p = (sec - 26.5) / 3.5
            ep = ease_out(min(1.0, p * 1.8))
            frame = outro_bg.copy()
            draw = ImageDraw.Draw(frame)
            draw.rounded_rectangle([240, 230, W - 240, H - 230], radius=20, fill=(13, 13, 17), outline=BRASS, width=2)
            dy = int((1.0 - ep) * 26)

            def center_txt(y, text, fnt, col):
                bb = draw.textbbox((0, 0), text, font=fnt)
                draw.text(((W - (bb[2] - bb[0])) // 2, y), text, font=fnt, fill=col)

            center_txt(305 + dy, "DESIGN WORKBENCH  ·  MAC & WINDOWS 轻量安装包", F_UI, BRASS)
            center_txt(375 + dy, "造 境 工 作 台", F_HERO, WHITE)
            center_txt(495 + dy, "从平面图到 3D、多视角效果图、国标 CAD、BOM 清单与提案 PDF", F_H2, BRASS_HI)
            center_txt(560 + dy, "19 行业技能  ·  6 套工作坊流水线  ·  4 阶段集成流  ·  离线资产包自主升级", F_UI, MUTED)
            center_txt(690 + dy, "一念为章，万象由生  ·  5 分钟交付可落地全案", F_UI, BRASS)

        # Smooth fade in/out
        if f < 12:
            frame = ImageEnhance.Brightness(frame).enhance(f / 12.0)
        elif f > TOTAL_FRAMES - 18:
            frame = ImageEnhance.Brightness(frame).enhance(max(0.0, (TOTAL_FRAMES - f) / 18.0))

        proc.stdin.write(frame.tobytes())

    proc.stdin.close()
    ret = proc.wait()
    if ret != 0:
        raise RuntimeError(f"FFmpeg failed: {ret}")

    print("→ [3/3] 同步压缩 720p 微信分享版...")
    subprocess.run(
        [
            FFMPEG, "-y", "-i", mp4_1080,
            "-vf", "scale=1280:720",
            "-c:v", "libx264", "-preset", "medium", "-crf", "23", "-pix_fmt", "yuv420p",
            "-c:a", "aac", "-ar", "44100", "-b:a", "128k", "-movflags", "+faststart",
            mp4_wechat,
        ],
        check=True,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )
    print(f"✓ 1080p 软件实机演示版：{mp4_1080} ({os.path.getsize(mp4_1080)/1024/1024:.2f} MB)")
    print(f"✓ 720p 微信分享版：{mp4_wechat} ({os.path.getsize(mp4_wechat)/1024/1024:.2f} MB)")


if __name__ == "__main__":
    main()
