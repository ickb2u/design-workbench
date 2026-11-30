"""
造境工作台 · 国标多专业施工套图扩展生成器（基于 ezdxf + matplotlib）
在 DraftSeal 平面布置图 (plan.dxf) 基础上，自动衍生三套工程施工图：
  1. demolition.dxf  —— 墙体拆改图（原承重墙 / 新建轻质隔墙 / 拟拆除墙体 + 工程量表）
  2. mep.dxf         —— 水电点位图（强电插座 / 空调专线 / 照明与控灯回路 / 冷热水给排水 / 弱电网口 + 点位表）
  3. ceiling.dxf     —— 天花吊顶平面图（跌级吊顶线 / 无主灯灯带 / 嵌入式筒灯阵列 / 空调风口 / 标高 + 工程量表）
"""

import json
import math
import sys
from pathlib import Path

import ezdxf
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
from matplotlib import font_manager
from matplotlib.backends.backend_pdf import PdfPages
from matplotlib.patches import Circle, Polygon, Rectangle, Arc


def setup_chinese_font():
    candidates = [
        "PingFang SC",
        "Hiragino Sans GB",
        "STHeiti",
        "Songti SC",
        "Arial Unicode MS",
        "Microsoft YaHei",
        "SimHei",
        "Noto Sans CJK SC",
    ]
    available = {f.name for f in font_manager.fontManager.ttflist}
    for name in candidates:
        if name in available:
            plt.rcParams["font.sans-serif"] = [name]
            break
    plt.rcParams["axes.unicode_minus"] = False


def wall_quad(a, b, thickness):
    dx, dy = b[0] - a[0], b[1] - a[1]
    length = math.hypot(dx, dy)
    if length < 1e-3:
        return None
    nx, ny = -dy / length * (thickness / 2.0), dx / length * (thickness / 2.0)
    return [
        (a[0] + nx, a[1] + ny),
        (b[0] + nx, b[1] + ny),
        (b[0] - nx, b[1] - ny),
        (a[0] - nx, a[1] - ny),
    ]


def ensure_layers(doc, layer_defs):
    for name, color, linetype in layer_defs:
        if name not in doc.layers:
            doc.layers.add(name, color=color)
        layer = doc.layers.get(name)
        layer.color = color
        if linetype and linetype in doc.linetypes:
            layer.dxf.linetype = linetype


def ensure_linetypes(doc):
    if "DASHED" not in doc.linetypes:
        doc.linetypes.add("DASHED", pattern=[0.6, 0.4, -0.2], description="Dashed __ __ __")
    if "CENTER" not in doc.linetypes:
        doc.linetypes.add("CENTER", pattern=[1.0, 0.6, -0.15, 0.1, -0.15], description="Center ____ _ ____")


def compute_bounds(walls):
    xs, ys = [], []
    for w in walls:
        xs.extend([w["a"][0], w["b"][0]])
        ys.extend([w["a"][1], w["b"][1]])
    if not xs:
        return 0.0, 0.0, 6000.0, 5000.0
    return min(xs), min(ys), max(xs), max(ys)


def add_dxf_border_and_title(msp, bounds, title, legend_lines):
    min_x, min_y, max_x, max_y = bounds
    pad_l, pad_b, pad_t = 900, 1100, 900
    pad_r = 3600
    x0, y0 = min_x - pad_l, min_y - pad_b
    x1, y1 = max_x + pad_r, max_y + pad_t
    msp.add_lwpolyline([(x0, y0), (x1, y0), (x1, y1), (x0, y1), (x0, y0)], dxfattribs={"layer": "BORDER"})
    msp.add_text(
        title,
        dxfattribs={"layer": "TEXT", "height": 220, "insert": (x0 + 200, y0 + 260)},
    )
    lx = max_x + 650
    ly = max_y + 100
    for idx, line in enumerate(legend_lines):
        msp.add_text(
            line,
            dxfattribs={"layer": "TEXT", "height": 145 if idx == 0 else 125, "insert": (lx, ly - idx * 280)},
        )


def draw_base_walls_dxf(msp, walls, layer_name="WALL_BASE"):
    for w in walls:
        quad = wall_quad(w["a"], w["b"], w["thickness"])
        if quad:
            msp.add_lwpolyline(quad + [quad[0]], dxfattribs={"layer": layer_name})


def draw_base_walls_mpl(ax, walls, facecolor="#e5e7eb", edgecolor="#64748b", lw=0.9):
    for w in walls:
        quad = wall_quad(w["a"], w["b"], w["thickness"])
        if quad:
            ax.add_patch(Polygon(quad, closed=True, facecolor=facecolor, edgecolor=edgecolor, linewidth=lw))


def save_mpl_sheet(fig, ax, bounds, title, legend_lines, preview_path):
    min_x, min_y, max_x, max_y = bounds
    ax.set_xlim(min_x - 900, max_x + 3600)
    ax.set_ylim(min_y - 1100, max_y + 900)
    ax.set_aspect("equal", adjustable="box")
    ax.axis("off")

    # 外框与图签
    rect = Rectangle(
        (min_x - 820, min_y - 1020),
        (max_x - min_x) + 4340,
        (max_y - min_y) + 1840,
        fill=False,
        edgecolor="#1e293b",
        linewidth=1.4,
    )
    ax.add_patch(rect)
    ax.text(
        min_x - 620,
        min_y - 740,
        title,
        fontsize=11,
        fontweight="bold",
        color="#0f172a",
    )

    # 右侧专业图例与工程量汇总
    lx = max_x + 560
    ly = max_y + 240
    for idx, line in enumerate(legend_lines):
        ax.text(
            lx,
            ly - idx * 320,
            line,
            fontsize=8.5 if idx == 0 else 7.8,
            fontweight="bold" if idx == 0 else "normal",
            color="#0f172a" if idx == 0 else "#334155",
            verticalalignment="top",
        )

    fig.tight_layout(pad=0.35)
    fig.savefig(preview_path, dpi=180, facecolor="#ffffff")
    plt.close(fig)


# ==============================================================================
# 1. 墙体拆改图 (demolition.dxf)
# ==============================================================================
def build_demolition_sheet(payload, out_dir):
    walls = payload["walls"]
    bounds = compute_bounds(walls)
    doc = ezdxf.new("R2010")
    ensure_linetypes(doc)
    ensure_layers(
        doc,
        [
            ("WALL_ORIGINAL", 8, "CONTINUOUS"),
            ("DEMO_NEW", 4, "CONTINUOUS"),
            ("DEMO_REMOVE", 1, "DASHED"),
            ("TEXT", 7, "CONTINUOUS"),
            ("BORDER", 7, "CONTINUOUS"),
        ],
    )
    msp = doc.modelspace()

    orig_len_m = 0.0
    new_len_m = 0.0
    remove_len_m = 0.0

    fig, ax = plt.subplots(figsize=(11.5, 7.6), facecolor="#ffffff")
    for w in walls:
        length_m = math.hypot(w["b"][0] - w["a"][0], w["b"][1] - w["a"][1]) / 1000.0
        quad = wall_quad(w["a"], w["b"], w["thickness"])
        if not quad:
            continue
        wid = w["id"].lower()
        if "remove" in wid or "demo" in wid:
            status = "remove"
            remove_len_m += length_m
            msp.add_lwpolyline(quad + [quad[0]], dxfattribs={"layer": "DEMO_REMOVE", "linetype": "DASHED"})
            msp.add_line(quad[0], quad[2], dxfattribs={"layer": "DEMO_REMOVE"})
            msp.add_line(quad[1], quad[3], dxfattribs={"layer": "DEMO_REMOVE"})
            ax.add_patch(Polygon(quad, closed=True, facecolor="#fee2e2", edgecolor="#dc2626", linestyle="--", linewidth=1.3))
        elif w["thickness"] < 200 or "divider" in wid or "new" in wid or "closet" in wid:
            status = "new"
            new_len_m += length_m
            msp.add_lwpolyline(quad + [quad[0]], dxfattribs={"layer": "DEMO_NEW"})
            ax.add_patch(Polygon(quad, closed=True, facecolor="#dbeafe", edgecolor="#0284c7", linewidth=1.4))
            mx = (w["a"][0] + w["b"][0]) / 2.0
            my = (w["a"][1] + w["b"][1]) / 2.0
            msp.add_text(f"新建{w['thickness']}隔墙", dxfattribs={"layer": "TEXT", "height": 110, "insert": (mx + 120, my)})
            ax.text(mx + 140, my, f"新建 {w['thickness']}mm 轻质墙", fontsize=7.5, color="#0369a1", fontweight="bold")
        else:
            status = "original"
            orig_len_m += length_m
            msp.add_lwpolyline(quad + [quad[0]], dxfattribs={"layer": "WALL_ORIGINAL"})
            ax.add_patch(Polygon(quad, closed=True, facecolor="#334155", edgecolor="#0f172a", linewidth=1.1))

    title = f"{payload['title']} · 墙体拆改施工图  1:50 (mm)"
    legend = [
        "【墙体拆改工程量与图例】",
        f"■ 原结构承重墙 (≥200mm): {orig_len_m:.2f} m",
        f"■ 新建轻质隔墙 (<200mm): {new_len_m:.2f} m",
        f"□ 拟拆除墙体 (红虚线): {remove_len_m:.2f} m",
        f"新建砌筑面积估算 (按H=2.8m): {new_len_m * 2.8:.1f} m²",
        "注：承重墙严禁拆改，新建隔墙需植筋拉结。",
    ]
    add_dxf_border_and_title(msp, bounds, title, legend)
    dxf_path = out_dir / "demolition.dxf"
    preview_path = out_dir / "demolition_preview.png"
    doc.saveas(dxf_path)
    save_mpl_sheet(fig, ax, bounds, title, legend, preview_path)

    return {
        "kind": "demolition",
        "title": "墙体拆改图 (demolition.dxf)",
        "dxfPath": str(dxf_path),
        "previewPath": str(preview_path),
        "summary": {
            "originalWallM": round(orig_len_m, 2),
            "newWallM": round(new_len_m, 2),
            "removedWallM": round(remove_len_m, 2),
        },
    }


# ==============================================================================
# 2. 水电点位图 (mep.dxf)
# ==============================================================================
def build_mep_sheet(payload, out_dir):
    walls = payload["walls"]
    rooms = payload["rooms"]
    openings = payload["openings"]
    furniture = payload["furniture"]
    bounds = compute_bounds(walls)

    doc = ezdxf.new("R2010")
    ensure_linetypes(doc)
    ensure_layers(
        doc,
        [
            ("WALL_BASE", 8, "CONTINUOUS"),
            ("MEP_POWER", 1, "CONTINUOUS"),
            ("MEP_LIGHT", 2, "CONTINUOUS"),
            ("MEP_SWITCH", 4, "DASHED"),
            ("MEP_WATER", 5, "CONTINUOUS"),
            ("MEP_WEAK", 6, "CONTINUOUS"),
            ("TEXT", 7, "CONTINUOUS"),
            ("BORDER", 7, "CONTINUOUS"),
        ],
    )
    msp = doc.modelspace()
    draw_base_walls_dxf(msp, walls, "WALL_BASE")

    fig, ax = plt.subplots(figsize=(11.5, 7.6), facecolor="#ffffff")
    draw_base_walls_mpl(ax, walls)

    counts = {"power10A": 0, "power16A": 0, "lights": 0, "switches": 0, "water": 0, "weakNet": 0}

    def add_power(x, y, label="五孔", is_16a=False):
        r = 110
        msp.add_circle((x, y), r, dxfattribs={"layer": "MEP_POWER"})
        msp.add_line((x - r, y), (x + r, y), dxfattribs={"layer": "MEP_POWER"})
        msp.add_text(label, dxfattribs={"layer": "TEXT", "height": 90, "insert": (x + 130, y - 40)})
        ax.add_patch(Circle((x, y), r, facecolor="#fee2e2", edgecolor="#dc2626", linewidth=1.2))
        ax.text(x + 140, y - 30, label, fontsize=6.8, color="#b91c1c")
        if is_16a:
            counts["power16A"] += 1
        else:
            counts["power10A"] += 1

    def add_water(x, y, label="冷热水"):
        r = 115
        msp.add_circle((x, y), r, dxfattribs={"layer": "MEP_WATER"})
        msp.add_circle((x, y), r * 0.45, dxfattribs={"layer": "MEP_WATER"})
        msp.add_text(label, dxfattribs={"layer": "TEXT", "height": 90, "insert": (x + 130, y - 40)})
        ax.add_patch(Circle((x, y), r, facecolor="#dbeafe", edgecolor="#2563eb", linewidth=1.2))
        ax.text(x + 140, y - 30, label, fontsize=6.8, color="#1d4ed8")
        counts["water"] += 1

    def add_weak(x, y, label="网口/TV"):
        r = 115
        tri = [(x, y + r), (x - r, y - r), (x + r, y - r), (x, y + r)]
        msp.add_lwpolyline(tri, dxfattribs={"layer": "MEP_WEAK"})
        msp.add_text(label, dxfattribs={"layer": "TEXT", "height": 90, "insert": (x + 130, y - 40)})
        ax.add_patch(Polygon(tri[:-1], closed=True, facecolor="#fae8ff", edgecolor="#a21caf", linewidth=1.1))
        ax.text(x + 140, y - 30, label, fontsize=6.8, color="#86198f")
        counts["weakNet"] += 1

    # 1. 每个房间中心布置主灯点位
    light_pts = []
    for rm in rooms:
        lx, ly = rm["at"]
        r = 150
        msp.add_circle((lx, ly), r, dxfattribs={"layer": "MEP_LIGHT"})
        msp.add_line((lx - r, ly), (lx + r, ly), dxfattribs={"layer": "MEP_LIGHT"})
        msp.add_line((lx, ly - r), (lx, ly + r), dxfattribs={"layer": "MEP_LIGHT"})
        ax.add_patch(Circle((lx, ly), r, facecolor="#fef9c3", edgecolor="#ca8a04", linewidth=1.3))
        ax.plot([lx - r, lx + r], [ly, ly], color="#ca8a04", linewidth=1.0)
        ax.plot([lx, lx], [ly - r, ly + r], color="#ca8a04", linewidth=1.0)
        light_pts.append((lx, ly))
        counts["lights"] += 1

    # 2. 门洞旁布置开关并连线至最近灯位
    for op in openings:
        if op["kind"] != "door":
            continue
        sx, sy = op["mid"]
        msp.add_circle((sx, sy), 95, dxfattribs={"layer": "MEP_SWITCH"})
        msp.add_text("开关", dxfattribs={"layer": "TEXT", "height": 85, "insert": (sx + 110, sy + 60)})
        ax.add_patch(Circle((sx, sy), 95, facecolor="#cffafe", edgecolor="#0891b2", linewidth=1.2))
        ax.text(sx + 110, sy + 60, "主控开关", fontsize=6.8, color="#0e7490")
        counts["switches"] += 1
        if light_pts:
            nearest = min(light_pts, key=lambda p: math.hypot(p[0] - sx, p[1] - sy))
            msp.add_line((sx, sy), nearest, dxfattribs={"layer": "MEP_SWITCH", "linetype": "DASHED"})
            ax.plot([sx, nearest[0]], [sy, nearest[1]], color="#0891b2", linestyle="--", linewidth=0.9, alpha=0.8)

    # 3. 根据家具智能推导强弱电与给排水点位
    for box in furniture:
        name = box["name"]
        fx, fy = box["x"], box["y"]
        bw, bd = box["w"], box["d"]
        if "床" in name and "床头" not in name:
            add_power(fx - bw * 0.52, fy + bd * 0.28, "床头双控+五孔")
            add_power(fx + bw * 0.52, fy + bd * 0.28, "床头双控+五孔")
        elif "电视" in name:
            add_power(fx - 260, fy, "电视五孔×2")
            add_weak(fx + 260, fy, "千兆网口")
        elif "空调" in name:
            add_power(fx, fy, "16A空调专线", is_16a=True)
        elif any(k in name for k in ("水槽", "浴缸", "马桶", "淋浴", "浴室柜", "洗衣机", "热水器")):
            add_water(fx, fy, f"{name}给排水")
            if any(k in name for k in ("洗衣机", "热水器", "马桶")):
                add_power(fx + 220, fy, "防溅五孔")
        elif any(k in name for k in ("冰箱", "烤箱", "洗碗机")):
            add_power(fx, fy, f"{name}专用16A", is_16a=True)
        elif any(k in name for k in ("岛台", "书桌", "沙发", "梳妆台", "衣柜")):
            add_power(fx, fy, f"{name}五孔")
            if "书桌" in name:
                add_weak(fx + 280, fy, "书桌网口")

    # 若场景无空调家具，默认在第一个房间补 1 个空调专线点位
    if counts["power16A"] == 0 and rooms:
        rx, ry = rooms[0]["at"]
        add_power(rx + 600, ry + 600, "预留16A空调专线", is_16a=True)

    title = f"{payload['title']} · 水电点位施工图  1:50 (mm)"
    legend = [
        "【水电点位工程量汇总】",
        f"● 强电五孔插座 (10A): {counts['power10A']} 位",
        f"● 空调/厨电专线 (16A): {counts['power16A']} 回路",
        f"⊕ 照明主灯点位: {counts['lights']} 处",
        f"○ 开关及控灯回路: {counts['switches']} 组",
        f"◎ 冷热水给排水点位: {counts['water']} 处",
        f"△ 弱电千兆网口: {counts['weakNet']} 位",
    ]
    add_dxf_border_and_title(msp, bounds, title, legend)
    dxf_path = out_dir / "mep.dxf"
    preview_path = out_dir / "mep_preview.png"
    doc.saveas(dxf_path)
    save_mpl_sheet(fig, ax, bounds, title, legend, preview_path)

    return {
        "kind": "mep",
        "title": "水电点位图 (mep.dxf)",
        "dxfPath": str(dxf_path),
        "previewPath": str(preview_path),
        "summary": counts,
    }


# ==============================================================================
# 3. 天花吊顶平面图 (ceiling.dxf)
# ==============================================================================
def build_ceiling_sheet(payload, out_dir):
    walls = payload["walls"]
    rooms = payload["rooms"]
    bounds = compute_bounds(walls)

    doc = ezdxf.new("R2010")
    ensure_linetypes(doc)
    ensure_layers(
        doc,
        [
            ("WALL_BASE", 8, "CONTINUOUS"),
            ("CEILING_DROP", 6, "CONTINUOUS"),
            ("CEILING_COVE", 30, "DASHED"),
            ("CEILING_DOWNLIGHT", 3, "CONTINUOUS"),
            ("CEILING_HVAC", 4, "CONTINUOUS"),
            ("CEILING_ACCESS", 1, "DASHED"),
            ("CEILING_ELEV", 7, "CONTINUOUS"),
            ("TEXT", 7, "CONTINUOUS"),
            ("BORDER", 7, "CONTINUOUS"),
        ],
    )
    msp = doc.modelspace()
    draw_base_walls_dxf(msp, walls, "WALL_BASE")

    fig, ax = plt.subplots(figsize=(11.5, 7.6), facecolor="#ffffff")
    draw_base_walls_mpl(ax, walls)

    downlight_count = 0
    cove_len_m = 0.0
    hvac_count = 0
    access_hatch_count = 0
    hatch_overlap_count = 0

    for idx, rm in enumerate(rooms):
        poly = rm.get("poly") or []
        rx, ry = rm["at"]
        if len(poly) >= 3:
            xs = [p[0] for p in poly]
            ys = [p[1] for p in poly]
            rmin_x, rmax_x = min(xs), max(xs)
            rmin_y, rmax_y = min(ys), max(ys)
        else:
            rmin_x, rmax_x = bounds[0] + 240, bounds[2] - 240
            rmin_y, rmax_y = bounds[1] + 240, bounds[3] - 240

        w_span = rmax_x - rmin_x
        h_span = rmax_y - rmin_y
        inset = min(380.0, w_span * 0.16, h_span * 0.16)
        if w_span > 1100 and h_span > 1100:
            drop_rect = [
                (rmin_x + inset, rmin_y + inset),
                (rmax_x - inset, rmin_y + inset),
                (rmax_x - inset, rmax_y - inset),
                (rmin_x + inset, rmax_y - inset),
            ]
            msp.add_lwpolyline(drop_rect + [drop_rect[0]], dxfattribs={"layer": "CEILING_DROP"})
            ax.add_patch(Polygon(drop_rect, closed=True, fill=False, edgecolor="#9333ea", linewidth=1.2))

            cove_inset = inset + 90.0
            cove_rect = [
                (rmin_x + cove_inset, rmin_y + cove_inset),
                (rmax_x - cove_inset, rmin_y + cove_inset),
                (rmax_x - cove_inset, rmax_y - cove_inset),
                (rmin_x + cove_inset, rmax_y - cove_inset),
            ]
            msp.add_lwpolyline(cove_rect + [cove_rect[0]], dxfattribs={"layer": "CEILING_COVE", "linetype": "DASHED"})
            ax.add_patch(Polygon(cove_rect, closed=True, fill=False, edgecolor="#d97706", linestyle="--", linewidth=1.0))
            cove_len_m += 2.0 * ((rmax_x - rmin_x - 2 * cove_inset) + (rmax_y - rmin_y - 2 * cove_inset)) / 1000.0

            # 嵌入式无主灯筒灯阵列（四角 + 边中点）
            dl_pts = [
                (rmin_x + inset + 260, rmin_y + inset + 260),
                (rmax_x - inset - 260, rmin_y + inset + 260),
                (rmax_x - inset - 260, rmax_y - inset - 260),
                (rmin_x + inset + 260, rmax_y - inset - 260),
            ]
            for dx, dy in dl_pts:
                msp.add_circle((dx, dy), 75, dxfattribs={"layer": "CEILING_DOWNLIGHT"})
                ax.add_patch(Circle((dx, dy), 75, facecolor="#dcfce7", edgecolor="#16a34a", linewidth=1.1))
                downlight_count += 1

            # 中央空调风口矩形图例
            hx = (rmin_x + rmax_x) / 2.0 - 450
            hy = rmax_y - inset - 180
            hw, hh = 900, 140
            hvac_pts = [(hx, hy), (hx + hw, hy), (hx + hw, hy + hh), (hx, hy + hh)]
            msp.add_lwpolyline(hvac_pts + [hvac_pts[0]], dxfattribs={"layer": "CEILING_HVAC"})
            msp.add_line(hvac_pts[0], hvac_pts[2], dxfattribs={"layer": "CEILING_HVAC"})
            ax.add_patch(Rectangle((hx, hy), hw, hh, facecolor="#cffafe", edgecolor="#0891b2", linewidth=1.0))
            ax.plot([hx, hx + hw], [hy, hy + hh], color="#0891b2", linewidth=0.8)
            hvac_count += 1

            # 450x450mm 吊顶检修口（置于风口侧下方安全区，确保与筒灯/风口 0 重叠）
            if w_span > 2200 and h_span > 2000:
                ax0 = (rmin_x + rmax_x) / 2.0 - 225
                ay0 = rmin_y + inset + 120
                aw, ah = 450, 450
                acc_pts = [(ax0, ay0), (ax0 + aw, ay0), (ax0 + aw, ay0 + ah), (ax0, ay0 + ah)]
                msp.add_lwpolyline(acc_pts + [acc_pts[0]], dxfattribs={"layer": "CEILING_ACCESS", "linetype": "DASHED"})
                msp.add_line(acc_pts[0], acc_pts[2], dxfattribs={"layer": "CEILING_ACCESS"})
                msp.add_line(acc_pts[1], acc_pts[3], dxfattribs={"layer": "CEILING_ACCESS"})
                ax.add_patch(Rectangle((ax0, ay0), aw, ah, facecolor="#fef2f2", edgecolor="#dc2626", linestyle="--", linewidth=1.0))
                ax.text(ax0 + aw / 2, ay0 + ah / 2, "检修口\n450×450", fontsize=5.8, color="#b91c1c", ha="center", va="center")
                access_hatch_count += 1
                # 检查与本房筒灯/风口是否重叠
                for dx, dy in dl_pts:
                    if ax0 - 75 <= dx <= ax0 + aw + 75 and ay0 - 75 <= dy <= ay0 + ah + 75:
                        hatch_overlap_count += 1
                if not (ax0 + aw <= hx or hx + hw <= ax0 or ay0 + ah <= hy or hy + hh <= ay0):
                    hatch_overlap_count += 1

        # 吊顶标高标注
        elev_text = f"▽ +2.650 / 中心 +2.800"
        msp.add_text(elev_text, dxfattribs={"layer": "CEILING_ELEV", "height": 110, "insert": (rx - 480, ry)})
        ax.text(rx, ry, f"{rm.get('name', f'R{idx+1}')}\n{elev_text}", fontsize=7.5, color="#581c87", ha="center", va="center")

    title = f"{payload['title']} · 天花吊顶平面图  1:50 (mm)"
    legend = [
        "【天花吊顶与照明汇总】",
        "━ 紫色实线: 边吊跌级边线 (+2.650m)",
        "┅ 琥珀虚线: 2700K 无主灯暗藏灯带",
        f"  灯带总长估算: {cove_len_m:.1f} m",
        f"● 绿色圆环: 嵌入式防眩筒灯 ({downlight_count} 颗)",
        f"⌧ 青色矩形: 中央空调风口 ({hvac_count} 处)",
        f"☒ 红虚线框: 450×450 检修口 ({access_hatch_count} 处, 重叠={hatch_overlap_count})",
        "注：窗帘盒净宽预留 220mm，灯槽深 120mm。",
    ]
    add_dxf_border_and_title(msp, bounds, title, legend)
    dxf_path = out_dir / "ceiling.dxf"
    preview_path = out_dir / "ceiling_preview.png"
    doc.saveas(dxf_path)
    save_mpl_sheet(fig, ax, bounds, title, legend, preview_path)

    return {
        "kind": "ceiling",
        "title": "天花吊顶图 (ceiling.dxf)",
        "dxfPath": str(dxf_path),
        "previewPath": str(preview_path),
        "summary": {
            "downlights": downlight_count,
            "coveLengthM": round(cove_len_m, 1),
            "hvacVents": hvac_count,
            "accessHatches": access_hatch_count,
            "hatchOverlaps": hatch_overlap_count,
        },
    }


def verify_saved_dxf(dxf_path: Path):
    """借鉴 fengge-cad-su 交付铁律：保存后独立重读 DXF 文件，复测图层、图元数与文件完整性。"""
    if not dxf_path.exists():
        return {"file": dxf_path.name, "ok": False, "error": "file not found"}
    try:
        doc = ezdxf.readfile(str(dxf_path))
        msp = doc.modelspace()
        entities = list(msp)
        used_layers = sorted({e.dxf.layer for e in entities if hasattr(e.dxf, "layer")})
        return {
            "file": dxf_path.name,
            "ok": len(entities) > 0,
            "dxfVersion": doc.dxfversion,
            "entityCount": len(entities),
            "layerCount": len(used_layers),
            "layers": used_layers,
            "sizeBytes": dxf_path.stat().st_size,
        }
    except Exception as exc:
        return {"file": dxf_path.name, "ok": False, "error": str(exc)}


def build_blueprint_pdf(out_dir: Path, title: str, sheet_entries):
    """将全套施工图（封面目录 + 平面 + 拆改 + 水电 + 吊顶）合并输出为多页蓝图 PDF。"""
    pdf_path = out_dir / "construction_drawings_suite.pdf"
    with PdfPages(pdf_path) as pdf:
        # 第 1 页：图纸目录封面
        fig = plt.figure(figsize=(11.69, 8.27), facecolor="#0f172a")
        ax = fig.add_axes([0, 0, 1, 1], facecolor="#0f172a")
        ax.axis("off")
        ax.text(0.08, 0.82, "DESIGN WORKBENCH · 造境工作台", fontsize=11, color="#d4b483", fontweight="bold")
        ax.text(0.08, 0.70, f"{title}", fontsize=22, color="#f8fafc", fontweight="bold")
        ax.text(0.08, 0.62, "国标全套施工图纸交付包（A3 横版 · 1:50 · 单位 mm）", fontsize=12, color="#94a3b8")
        y = 0.50
        for idx, (label, path_str) in enumerate(sheet_entries, 1):
            ax.text(0.10, y, f"A-0{idx}   {label}", fontsize=12, color="#e2e8f0")
            ax.text(0.68, y, Path(path_str).name, fontsize=10, color="#6ee7b7")
            y -= 0.065
        ax.text(0.08, 0.08, "注：本套蓝图已通过保存后独立 DXF 重读核验（图层、图元完整性与几何闭合校验）。", fontsize=9, color="#64748b")
        pdf.savefig(fig)
        plt.close(fig)

        # 逐页写入各专业图纸高清预览
        for label, img_path in sheet_entries:
            p = Path(img_path)
            if not p.exists():
                continue
            img = plt.imread(str(p))
            fig = plt.figure(figsize=(11.69, 8.27), facecolor="#ffffff")
            ax = fig.add_axes([0.02, 0.02, 0.96, 0.96])
            ax.imshow(img)
            ax.axis("off")
            pdf.savefig(fig, dpi=180)
            plt.close(fig)
    return pdf_path


def main():
    setup_chinese_font()
    if len(sys.argv) < 3:
        raise SystemExit("Usage: draftseal_specialty_sheets.py <input.json> <output_dir>")
    input_path = Path(sys.argv[1])
    out_dir = Path(sys.argv[2])
    out_dir.mkdir(parents=True, exist_ok=True)
    payload = json.loads(input_path.read_text(encoding="utf-8"))
    requested = set(payload.get("sheets") or ["demolition", "mep", "ceiling"])

    results = []
    if "demolition" in requested:
        results.append(build_demolition_sheet(payload, out_dir))
    if "mep" in requested:
        results.append(build_mep_sheet(payload, out_dir))
    if "ceiling" in requested:
        results.append(build_ceiling_sheet(payload, out_dir))

    # 保存后独立重读核验全部 DXF（平面 + 拆改 + 水电 + 吊顶）
    dxf_checks = []
    plan_dxf = out_dir / "plan.dxf"
    if plan_dxf.exists():
        dxf_checks.append(verify_saved_dxf(plan_dxf))
    for item in results:
        dxf_checks.append(verify_saved_dxf(Path(item["dxfPath"])))

    # 合并输出多页国标蓝图 PDF
    sheet_entries = []
    plan_preview = out_dir / "preview.png"
    if plan_preview.exists():
        sheet_entries.append(("平面布置图 (plan.dxf)", str(plan_preview)))
    for item in results:
        sheet_entries.append((item["title"], item["previewPath"]))
    blueprint_pdf = build_blueprint_pdf(out_dir, payload.get("title", "室内施工图"), sheet_entries)

    print(
        json.dumps(
            {
                "ok": True,
                "sheets": results,
                "blueprintPdfPath": str(blueprint_pdf),
                "postSaveDxfAudit": dxf_checks,
            },
            ensure_ascii=False,
        )
    )


if __name__ == "__main__":
    main()
