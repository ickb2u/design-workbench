"""
造境工作台（Design Workbench）30 秒 1080p 产品演示大片 · 纯代码渲染引擎
- 1920x1080 @ 30fps（精确 900 帧 = 30.0s）
- 全部采用本机真实产出素材（原始平面图 + Blender 5.2.1 3D 白模 + 9.5/10 级实拍效果图 + 99.9% 锁定日夜双景）
- 纯 NumPy 合成高级极简建筑氛围配乐（Am9 -> Fmaj7 -> Cmaj9 -> G6 柔和钢琴/垫音 + 转场微光音效）
- 同步输出 1080p 高清原版 & 720p 微信分享版 MP4
"""

import math
import os
import subprocess
import wave
import numpy as np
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

W, H, FPS, TOTAL_SEC = 1920, 1080, 30, 30
TOTAL_FRAMES = FPS * TOTAL_SEC  # 900 frames

# Colors (Obsidian & Warm Brass)
BG_DARK = (11, 11, 14)
BRASS = (212, 180, 131)
BRASS_BRIGHT = (240, 216, 171)
WHITE = (246, 245, 242)
MUTED = (168, 166, 160)
RED_FOV = (239, 68, 68)


def load_font(size: int, en: bool = False):
    path = FONT_EN if en and os.path.exists(FONT_EN) else FONT_ZH
    return ImageFont.truetype(path, size)


F_HERO = load_font(86)
F_H1 = load_font(58)
F_H2 = load_font(40)
F_SUB = load_font(28)
F_BADGE = load_font(22)
F_KICKER = load_font(20, en=True)
F_SMALL = load_font(18)


def ease_out_cubic(t: float) -> float:
    t = max(0.0, min(1.0, t))
    return 1.0 - (1.0 - t) ** 3


def ease_in_out_cubic(t: float) -> float:
    t = max(0.0, min(1.0, t))
    return 4 * t * t * t if t < 0.5 else 1 - ((-2 * t + 2) ** 3) / 2


def load_fit(path: str, size=(W, H)) -> Image.Image:
    im = Image.open(path).convert("RGB")
    return ImageOps.fit(im, size, method=Image.Resampling.LANCZOS)


def ken_burns(img: Image.Image, progress: float, start_scale=1.0, end_scale=1.08, dx=0.0, dy=0.0) -> Image.Image:
    s = start_scale + (end_scale - start_scale) * progress
    cw, ch = int(W / s), int(H / s)
    cx = int((W - cw) * (0.5 + dx * progress))
    cy = int((H - ch) * (0.5 + dy * progress))
    cx = max(0, min(W - cw, cx))
    cy = max(0, min(H - ch, cy))
    return img.crop((cx, cy, cx + cw, cy + ch)).resize((W, H), Image.Resampling.BILINEAR)


def draw_top_hud(draw: ImageDraw.ImageDraw, kicker: str, badge: str, alpha_scale: float = 1.0):
    if alpha_scale <= 0.02:
        return
    # Top subtle dark gradient bar
    draw.rectangle([0, 0, W, 86], fill=(10, 10, 13))
    draw.line([(0, 86), (W, 86)], fill=(65, 58, 46), width=1)
    draw.text((54, 28), kicker, font=F_KICKER, fill=BRASS)
    if badge:
        bbox = draw.textbbox((0, 0), badge, font=F_BADGE)
        bw = bbox[2] - bbox[0] + 34
        bx = W - 54 - bw
        draw.rounded_rectangle([bx, 22, W - 54, 62], radius=6, fill=(28, 25, 21), outline=BRASS, width=1)
        draw.text((bx + 17, 29), badge, font=F_BADGE, fill=BRASS_BRIGHT)


def draw_bottom_caption(draw: ImageDraw.ImageDraw, tag_en: str, title_zh: str, with_minimap: bool = False):
    left = 230 if with_minimap else 54
    draw.rounded_rectangle([left, H - 142, left + 760, H - 42], radius=8, fill=(14, 14, 18), outline=(72, 64, 50), width=1)
    draw.rectangle([left, H - 142, left + 6, H - 42], fill=BRASS)
    draw.text((left + 26, H - 126), tag_en, font=F_KICKER, fill=BRASS)
    draw.text((left + 26, H - 94), title_zh, font=F_H2, fill=WHITE)


def draw_minimap(draw: ImageDraw.ImageDraw, cam_xy, tgt_xy):
    mx, my, mw, mh = 54, H - 238, 152, 196
    draw.rounded_rectangle([mx, my, mx + mw, my + mh], radius=8, fill=(14, 14, 18), outline=(90, 82, 68), width=1)
    # Simplified crisp 1F villa plan outline
    draw.rectangle([mx + 22, my + 24, mx + 76, my + 162], outline=(210, 210, 210), width=2)
    draw.rectangle([mx + 76, my + 48, mx + 132, my + 124], outline=(210, 210, 210), width=2)
    draw.line([(mx + 22, my + 62), (mx + 76, my + 62)], fill=(150, 150, 150), width=1)
    draw.line([(mx + 22, my + 104), (mx + 76, my + 104)], fill=(150, 150, 150), width=1)
    draw.line([(mx + 22, my + 134), (mx + 76, my + 134)], fill=(150, 150, 150), width=1)
    # Red FOV cone
    cx = mx + int(cam_xy[0] * mw)
    cy = my + int(cam_xy[1] * mh)
    tx = mx + int(tgt_xy[0] * mw)
    ty = my + int(tgt_xy[1] * mh)
    ang = math.atan2(ty - cy, tx - cx)
    r = 42
    p1 = (cx + int(math.cos(ang - 0.45) * r), cy + int(math.sin(ang - 0.45) * r))
    p2 = (cx + int(math.cos(ang + 0.45) * r), cy + int(math.sin(ang + 0.45) * r))
    draw.polygon([(cx, cy), p1, p2], fill=(190, 42, 42), outline=(255, 95, 95))
    draw.ellipse([cx - 5, cy - 5, cx + 5, cy + 5], fill=RED_FOV, outline=WHITE, width=2)
    draw.text((mx + 22, my + mh - 24), "1F FOV LOCK", font=F_SMALL, fill=MUTED)


def synthesize_ambient_bgm(wav_path: str):
    """生成 30 秒温暖极简建筑氛围配乐（柔和和弦铺底 + 场景转场轻脆提示音）"""
    sr = 44100
    n = sr * TOTAL_SEC
    t = np.linspace(0, TOTAL_SEC, n, endpoint=False)
    audio = np.zeros(n, dtype=np.float64)

    # 4 chords x 7.5s: Am9 -> Fmaj7 -> Cmaj9 -> G6
    chords = [
        (0.0, 7.5, [220.0, 261.63, 329.63, 392.0, 493.88]),
        (7.5, 15.0, [174.61, 220.0, 261.63, 329.63, 392.0]),
        (15.0, 22.5, [130.81, 196.0, 246.94, 293.66, 329.63]),
        (22.5, 30.0, [196.0, 246.94, 293.66, 329.63, 392.0]),
    ]
    for s0, s1, freqs in chords:
        i0, i1 = int(s0 * sr), int(s1 * sr)
        seg_t = t[i0:i1] - s0
        dur = s1 - s0
        env = np.minimum(seg_t / 1.2, 1.0) * np.minimum((dur - seg_t) / 1.5, 1.0)
        pad = np.zeros_like(seg_t)
        for idx, f in enumerate(freqs):
            detune = 1.0 + (idx - 2) * 0.0012
            pad += (0.14 / len(freqs)) * (
                np.sin(2 * np.pi * f * detune * seg_t)
                + 0.28 * np.sin(2 * np.pi * (f * 2.0) * seg_t)
            )
        # Subtle warm bass pulse
        bass = 0.08 * np.sin(2 * np.pi * (freqs[0] * 0.5) * seg_t) * (0.75 + 0.25 * np.sin(2 * np.pi * 0.5 * seg_t))
        audio[i0:i1] += (pad + bass) * env

    # Subtle crystalline bell accents at scene beats
    beats = [0.4, 4.5, 9.5, 13.0, 16.5, 21.5, 26.5]
    beat_freqs = [523.25, 659.25, 783.99, 659.25, 880.0, 783.99, 1046.5]
    for bt, bf in zip(beats, beat_freqs):
        i0 = int(bt * sr)
        i1 = min(n, i0 + int(1.8 * sr))
        st = np.linspace(0, (i1 - i0) / sr, i1 - i0, endpoint=False)
        chime = 0.09 * np.sin(2 * np.pi * bf * st) * np.exp(-st * 3.2)
        audio[i0:i1] += chime

    # Master fade in/out & soft limit
    master_env = np.minimum(t / 0.8, 1.0) * np.minimum((TOTAL_SEC - t) / 1.8, 1.0)
    audio = np.tanh(audio * master_env * 1.4) * 0.82
    pcm = (audio * 32767).astype(np.int16)
    stereo = np.column_stack([pcm, pcm]).ravel()

    with wave.open(wav_path, "wb") as wf:
        wf.setnchannels(2)
        wf.setsampwidth(2)
        wf.setframerate(sr)
        wf.writeframes(stereo.tobytes())


def main():
    print("→ [1/3] 预加载真实别墅工程素材 & 合成 30s 极简建筑配乐...")
    wav_path = os.path.join(OUT_DIR, "promo_bgm.wav")
    synthesize_ambient_bgm(wav_path)

    plan_raw = Image.open(os.path.join(VILLA_DIR, "source_1f_plan.png")).convert("RGB")
    plan_card = ImageOps.contain(plan_raw, (580, 820), method=Image.Resampling.LANCZOS)

    wb_rec = load_fit(os.path.join(WB_DIR, "01_reception_whitebox.png"))
    wb_din = load_fit(os.path.join(WB_DIR, "02_dining_whitebox.png"))
    wb_kit = load_fit(os.path.join(WB_DIR, "03_kitchen_whitebox.png"))
    wb_bed = load_fit(os.path.join(WB_DIR, "05_guest_bedroom_whitebox.png"))

    r_rec = load_fit(os.path.join(R_DIR, "01_reception.png"))
    r_din = load_fit(os.path.join(R_DIR, "02_dining.png"))
    r_kit = load_fit(os.path.join(R_DIR, "03_kitchen.png"))
    r_foy = load_fit(os.path.join(R_DIR, "04_foyer.png"))
    r_bed = load_fit(os.path.join(R_DIR, "05_guest_bedroom.png"))
    r_bth = load_fit(os.path.join(R_DIR, "06_powder_room.png"))
    r_fyd = load_fit(os.path.join(R_DIR, "07_front_courtyard.png"))
    r_day = load_fit(os.path.join(R_DIR, "08a_backyard_day.png"))
    r_dsk = load_fit(os.path.join(R_DIR, "08b_backyard_dusk.png"))

    # Pre-scale 2x2 thumbnails for fast compositing
    wb_quad = [
        (wb_rec.resize((880, 420), Image.Resampling.LANCZOS), "CAM 01 · 会客厅 3D 白模"),
        (wb_din.resize((880, 420), Image.Resampling.LANCZOS), "CAM 02 · 8座餐厅 3D 白模"),
        (wb_kit.resize((880, 420), Image.Resampling.LANCZOS), "CAM 03 · U型明厨 3D 白模"),
        (wb_bed.resize((880, 420), Image.Resampling.LANCZOS), "CAM 05 · 一层客卧 3D 白模"),
    ]
    deliv_quad = [
        (r_bed.resize((860, 390), Image.Resampling.LANCZOS), "01 · 补齐人工遗漏空间（客卧/客卫/前院）"),
        (r_bth.resize((860, 390), Image.Resampling.LANCZOS), "02 · 4 阶段集成流 + 反 CG 色彩渗透精修"),
        (r_foy.resize((860, 390), Image.Resampling.LANCZOS), "03 · DraftSeal 4 张国标 CAD + 12 区 BOM"),
        (r_fyd.resize((860, 390), Image.Resampling.LANCZOS), "04 · 暗黑画廊 PDF（3MB 微信直传）+ 剪映草稿"),
    ]
    outro_bg = ImageEnhance.Brightness(r_rec.filter(ImageFilter.GaussianBlur(8))).enhance(0.28)

    mp4_1080 = os.path.join(OUT_DIR, "造境工作台_30秒产品演示大片_1080p.mp4")
    mp4_wechat = os.path.join(OUT_DIR, "造境工作台_30秒产品演示_微信版.mp4")

    print("→ [2/3] 正在逐帧代码渲染 900 帧 (1920x1080 @ 30fps) 并实时编码 H.264...")
    cmd = [
        FFMPEG, "-y",
        "-f", "rawvideo", "-vcodec", "rawvideo",
        "-s", f"{W}x{H}", "-pix_fmt", "rgb24", "-r", str(FPS), "-i", "-",
        "-i", wav_path,
        "-map", "0:v:0", "-map", "1:a:0",
        "-c:v", "libx264", "-preset", "medium", "-crf", "18", "-pix_fmt", "yuv420p",
        "-c:a", "aac", "-b:a", "192k",
        "-movflags", "+faststart", "-shortest",
        mp4_1080,
    ]
    proc = subprocess.Popen(cmd, stdin=subprocess.PIPE, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)

    for f in range(TOTAL_FRAMES):
        sec = f / FPS
        frame = Image.new("RGB", (W, H), BG_DARK)
        draw = ImageDraw.Draw(frame)

        # ------------------------------------------------------------------
        # SCENE 1 (0.0s - 4.5s): Opening Hook + Original Floorplan Scan
        # ------------------------------------------------------------------
        if sec < 4.5:
            p = sec / 4.5
            ep = ease_out_cubic(min(1.0, p * 1.8))
            # Subtle architectural grid lines
            for gx in range(0, W, 96):
                draw.line([(gx, 0), (gx, H)], fill=(20, 20, 24), width=1)
            for gy in range(0, H, 96):
                draw.line([(0, gy), (W, gy)], fill=(20, 20, 24), width=1)

            # Left kinetic typography
            y_off = int((1.0 - ep) * 45)
            draw.text((110, 245 + y_off), "DESIGN WORKBENCH  ·  AI ARCHITECTURAL STUDIO", font=F_KICKER, fill=BRASS)
            draw.text((110, 305 + y_off), "一张原始平面图", font=F_HERO, fill=WHITE)
            draw.text((110, 412 + y_off), "5 分钟，交付全案。", font=F_HERO, fill=BRASS_BRIGHT)
            draw.text((110, 540 + y_off), "平面 / DXF  →  真 3D 建模  →  多视角一致效果图  →  CAD & 提案 PDF", font=F_SUB, fill=MUTED)

            # Pills
            pills = ["Blender 5.2.1 真 3D 锁定", "2×2 宫格同生一致", "4 阶段反 CG 精修", "12 区 BOM & 国标 CAD"]
            px = 110
            for idx, txt in enumerate(pills):
                if p > 0.22 + idx * 0.08:
                    bb = draw.textbbox((0, 0), txt, font=F_BADGE)
                    pw = bb[2] - bb[0] + 32
                    draw.rounded_rectangle([px, 625, px + pw, 671], radius=6, fill=(24, 22, 20), outline=BRASS, width=1)
                    draw.text((px + 16, 635), txt, font=F_BADGE, fill=BRASS_BRIGHT)
                    px += pw + 16

            # Right: Original 1F floorplan with animated scanning laser
            card_x = 1200 + int((1.0 - ep) * 90)
            card_y = 130
            cw, ch = plan_card.size
            draw.rounded_rectangle([card_x - 16, card_y - 16, card_x + cw + 16, card_y + ch + 46], radius=12, fill=(242, 240, 236), outline=BRASS, width=2)
            frame.paste(plan_card, (card_x, card_y))
            draw.text((card_x + 8, card_y + ch + 10), "真实客户输入：海上原墅·雅居 一层平面图.pdf", font=F_SMALL, fill=(45, 42, 38))
            scan_y = card_y + int(((sec * 0.55) % 1.0) * ch)
            draw.line([(card_x, scan_y), (card_x + cw, scan_y)], fill=RED_FOV, width=4)
            draw.line([(card_x, scan_y - 2), (card_x + cw, scan_y - 2)], fill=(255, 190, 190), width=1)

        # ------------------------------------------------------------------
        # SCENE 2 (4.5s - 9.5s): Blender 5.2.1 4-Camera 3D Whitebox Grid
        # ------------------------------------------------------------------
        elif sec < 9.5:
            p = (sec - 4.5) / 5.0
            draw_top_hud(draw, "STEP 01  ·  CAD / FLOORPLAN TO TRUE 3D MASSING", "Blender 5.2.1 Cycles · 3,400mm 真实层高")
            positions = [(64, 118), (976, 118), (64, 568), (976, 568)]
            for idx, ((img, label), (bx, by)) in enumerate(zip(wb_quad, positions)):
                appear = ease_out_cubic(min(1.0, max(0.0, (p - idx * 0.12) / 0.35)))
                dy = int((1.0 - appear) * 40)
                draw.rounded_rectangle([bx - 4, by + dy - 4, bx + 884, by + dy + 424], radius=10, fill=(24, 24, 28), outline=(76, 68, 54), width=1)
                frame.paste(img, (bx, by + dy))
                draw.rectangle([bx, by + dy + 374, bx + 880, by + dy + 420], fill=(12, 12, 16))
                draw.text((bx + 18, by + dy + 384), label, font=F_BADGE, fill=BRASS_BRIGHT)
                draw.text((bx + 685, by + dy + 386), "LOCKED FOV", font=F_SMALL, fill=MUTED)

        # ------------------------------------------------------------------
        # SCENE 3 (9.5s - 16.5s): Whitebox -> Photorealistic Wipe + Kitchen & Dining Cuts
        # ------------------------------------------------------------------
        elif sec < 16.5:
            t3 = sec - 9.5
            if t3 < 3.6:
                # Dramatic laser wipe: Blender Whitebox -> Photorealistic Reception
                wp = ease_in_out_cubic(min(1.0, max(0.0, (t3 - 0.35) / 2.4)))
                split_x = int(W * wp)
                kb_wb = ken_burns(wb_rec, t3 / 3.6, 1.0, 1.05)
                kb_rl = ken_burns(r_rec, t3 / 3.6, 1.0, 1.05)
                frame.paste(kb_wb, (0, 0))
                if split_x > 0:
                    frame.paste(kb_rl.crop((0, 0, split_x, H)), (0, 0))
                draw = ImageDraw.Draw(frame)
                draw.line([(split_x, 86), (split_x, H)], fill=BRASS_BRIGHT, width=5)
                draw_top_hud(draw, "STEP 02  ·  3D WHITEBOX LOCKED AI RENDERING", "几何 1:1 锁定 · 零穿模零漂移")
                draw_minimap(draw, (0.52, 0.56), (0.78, 0.25))
                draw_bottom_caption(draw, "RECEPTION ROOM  ·  WHITEBOX → PHOTOREALISTIC", "会客厅全景 · 白模直出 AD 杂志级实拍质感", with_minimap=True)
            elif t3 < 5.3:
                # Kitchen 9.5/10 showcase
                kp = (t3 - 3.6) / 1.7
                frame = ken_burns(r_kit, kp, 1.0, 1.06, dx=0.02, dy=-0.01)
                draw = ImageDraw.Draw(frame)
                draw_top_hud(draw, "MULTI-VIEW CONSISTENCY  ·  UNIFIED CMF PALETTE", "烟熏橡木 × 黑白根奢石 × 江南自然窗景")
                draw_minimap(draw, (0.28, 0.38), (0.28, 0.14))
                draw_bottom_caption(draw, "COURTYARD VIEW KITCHEN  ·  9.5 / 10 QA", "U 型花园明厨 · 告别过曝死白窗", with_minimap=True)
            else:
                # Dining 9.2/10 showcase
                dp = (t3 - 5.3) / 1.7
                frame = ken_burns(r_din, dp, 1.0, 1.06, dx=-0.02, dy=0.0)
                draw = ImageDraw.Draw(frame)
                draw_top_hud(draw, "MULTI-VIEW CONSISTENCY  ·  CROSS-ROOM CONTINUITY", "4 阶段反 CG / 色彩渗透 GI 精修")
                draw_minimap(draw, (0.48, 0.52), (0.20, 0.34))
                draw_bottom_caption(draw, "DINING ROOM & WINE VITRINE  ·  9.2 / 10 QA", "8 座圆桌餐厅 · 全屋材质光影高度统一", with_minimap=True)

        # ------------------------------------------------------------------
        # SCENE 4 (16.5s - 21.5s): Locked-Camera Day -> Dusk Blue Hour Wipe
        # ------------------------------------------------------------------
        elif sec < 21.5:
            t4 = sec - 16.5
            wp = ease_in_out_cubic(min(1.0, max(0.0, (t4 - 0.5) / 3.0)))
            split_x = int(W * wp)
            kb_day = ken_burns(r_day, t4 / 5.0, 1.0, 1.05)
            kb_dsk = ken_burns(r_dsk, t4 / 5.0, 1.0, 1.05)
            frame.paste(kb_day, (0, 0))
            if split_x > 0:
                frame.paste(kb_dsk.crop((0, 0, split_x, H)), (0, 0))
            draw = ImageDraw.Draw(frame)
            draw.line([(split_x, 86), (split_x, H)], fill=BRASS_BRIGHT, width=5)
            draw_top_hud(draw, "STEP 03  ·  LOCKED-CAMERA DAY & BLUE HOUR RELIGHTING", "99.9% 像素级几何锁定 · 5500K → 2700K")
            draw_minimap(draw, (0.54, 0.22), (0.86, 0.08))
            draw_bottom_caption(draw, "BACKYARD TERRACE & LIGHT-WELL  ·  DAY vs DUSK", "后花园露台 · 同机位一键日转蓝调黄昏", with_minimap=True)

        # ------------------------------------------------------------------
        # SCENE 5 (21.5s - 26.5s): Full-Stack Delivery Wall (4 Cards)
        # ------------------------------------------------------------------
        elif sec < 26.5:
            p = (sec - 21.5) / 5.0
            draw_top_hud(draw, "STEP 04  ·  ONE-CLICK COMMERCIAL DELIVERY SUITE", "100% 空间覆盖 · 3MB 微信 PDF · 剪映 60s 草稿")
            positions = [(78, 122), (982, 122), (78, 560), (982, 560)]
            for idx, ((img, label), (bx, by)) in enumerate(zip(deliv_quad, positions)):
                appear = ease_out_cubic(min(1.0, max(0.0, (p - idx * 0.1) / 0.35)))
                dy = int((1.0 - appear) * 35)
                draw.rounded_rectangle([bx - 4, by + dy - 4, bx + 864, by + dy + 394], radius=10, fill=(22, 22, 26), outline=BRASS, width=1)
                frame.paste(img, (bx, by + dy))
                draw.rectangle([bx, by + dy + 336, bx + 860, by + dy + 390], fill=(12, 12, 16))
                draw.text((bx + 20, by + dy + 350), label, font=F_BADGE, fill=WHITE)

        # ------------------------------------------------------------------
        # SCENE 6 (26.5s - 30.0s): Grand Finale Lockup
        # ------------------------------------------------------------------
        else:
            p = (sec - 26.5) / 3.5
            ep = ease_out_cubic(min(1.0, p * 1.8))
            frame = outro_bg.copy()
            draw = ImageDraw.Draw(frame)
            draw.rounded_rectangle([260, 250, W - 260, H - 250], radius=18, fill=(13, 13, 17), outline=BRASS, width=2)
            dy = int((1.0 - ep) * 28)

            def draw_centered(y, text, font, fill):
                bb = draw.textbbox((0, 0), text, font=font)
                tw = bb[2] - bb[0]
                draw.text(((W - tw) // 2, y), text, font=font, fill=fill)

            draw_centered(325 + dy, "DESIGN WORKBENCH  ·  MAC & WINDOWS", F_KICKER, BRASS)
            draw_centered(390 + dy, "造 境 工 作 台", F_HERO, WHITE)
            draw_centered(515 + dy, "平面 → 真 3D → 多视角效果图 → 国标 CAD → 提案 PDF → 漫游视频", F_SUB, BRASS_BRIGHT)
            draw_centered(585 + dy, "19 个行业技能 · 6 套工作坊模板 · 4 阶段集成流 · 5 分钟全案交付", F_BADGE, MUTED)
            draw_centered(700 + dy, "QUIET IS NOT EMPTY  ·  一念为章，万象由生", F_KICKER, BRASS)

        # Smooth fade-in at start & fade-out at end
        if f < 15:
            frame = ImageEnhance.Brightness(frame).enhance(f / 15.0)
        elif f > TOTAL_FRAMES - 20:
            frame = ImageEnhance.Brightness(frame).enhance(max(0.0, (TOTAL_FRAMES - f) / 20.0))

        proc.stdin.write(frame.tobytes())

    proc.stdin.close()
    ret = proc.wait()
    if ret != 0:
        raise RuntimeError(f"FFmpeg 编码失败 (exit {ret})")

    print("→ [3/3] 同步压缩 720p 微信分享版 MP4...")
    subprocess.run(
        [
            FFMPEG, "-y", "-i", mp4_1080,
            "-vf", "scale=1280:720",
            "-c:v", "libx264", "-preset", "medium", "-crf", "24", "-pix_fmt", "yuv420p",
            "-c:a", "aac", "-b:a", "128k", "-movflags", "+faststart",
            mp4_wechat,
        ],
        check=True,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )

    s1 = os.path.getsize(mp4_1080) / (1024 * 1024)
    s2 = os.path.getsize(mp4_wechat) / (1024 * 1024)
    print(f"✓ 1080p 高清原版：{mp4_1080} ({s1:.2f} MB)")
    print(f"✓ 720p 微信分享版：{mp4_wechat} ({s2:.2f} MB)")


if __name__ == "__main__":
    main()
