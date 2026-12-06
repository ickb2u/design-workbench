import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  Check, Download, Image as ImageIcon, Layers, Loader2, Moon, Palette, PenLine,
  RotateCcw, Search, Sparkles, Sun, SwatchBook, Upload, Wand2, X
} from 'lucide-react'
import { CC0_PBR_MATERIALS, type MaterialCategory, type PbrMaterialSpec } from '../../../shared/assets/pbrMaterialCatalog'
import { RAL_ARCHITECTURAL_COLORS, type RalColorGroup, type RalColorSpec } from '../../../shared/assets/ralColorCatalog'
import { STYLE_BIBLE_PRESETS } from '../../../shared/assets/fixtureStyleCatalog'
import { DEFAULT_STUDIO_BRAND, type StudioBrandProfile } from '../../../shared/sop/studioToolkitTypes'
import { useWorkbenchStore } from '../store/useWorkbenchStore'
import { hexToRgb, mulberry32, readFileAsDataUrl, truncateText } from '../utils/uiHelpers'

// ============================================================================
// Types, Constants & Architectural Presets
// ============================================================================

export type MoodboardTheme = 'obsidian' | 'ivory'
export type SwatchTextureKind = 'wood' | 'stone' | 'plaster' | 'fabric' | 'metal' | 'glass' | 'terrazzo' | 'cabinet'

export interface MoodboardSwatchSlot {
  id: string; name: string; brandModel: string; spec: string
  colorHex: string; textureKind: SwatchTextureKind; catalogId?: string; imageUrl?: string
}

export interface MoodboardRalChip { code: string; nameZh: string; hex: string; usage?: string }

interface MoodboardPreset {
  id: string; label: string; theme: MoodboardTheme; spaceName: string; subtitle: string; lightingNote: string
  swatches: [MoodboardSwatchSlot, MoodboardSwatchSlot, MoodboardSwatchSlot, MoodboardSwatchSlot]
  ralChips: [MoodboardRalChip, MoodboardRalChip, MoodboardRalChip, MoodboardRalChip]
}

export interface MoodboardStudioModalProps { open?: boolean; onClose?: () => void }

const CANVAS_W = 1920
const CANVAS_H = 1080
const MAX_UPLOAD_BYTES = 15 * 1024 * 1024
const FONT_STACK = '"PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", -apple-system, sans-serif'
const FONT_MONO = '"SF Mono", "JetBrains Mono", ui-monospace, monospace'

const MATERIAL_CATEGORIES: Array<'全部' | MaterialCategory> = [
  '全部', '木饰面与地板', '石材与岩板', '墙面与微水泥', '布艺与皮革', '金属与玻璃', '定制柜体与门板', '庭院户外'
]
const RAL_GROUPS: Array<'全部' | RalColorGroup> = [
  '全部', '白与暖奶油', '高级灰与炭黑', '原木咖与陶土', '森绿与静谧蓝', '点缀与金属漆'
]
const TEXTURE_KIND_LABELS: Array<{ id: SwatchTextureKind; label: string }> = [
  { id: 'wood', label: '木纹实木' }, { id: 'stone', label: '奢石大理石' },
  { id: 'plaster', label: '微水泥艺术漆' }, { id: 'fabric', label: '织物皮革' },
  { id: 'metal', label: '拉丝金属' }, { id: 'glass', label: '长虹压花玻' },
  { id: 'terrazzo', label: '水磨石颗粒' }, { id: 'cabinet', label: '肤感哑光漆' }
]

const inferTextureKind = (mat: PbrMaterialSpec): SwatchTextureKind => {
  if (/terrazzo|pebble|gravel/.test(mat.id)) return 'terrazzo'
  if (mat.id.startsWith('glass-') || mat.id.includes('tea-glass')) return 'glass'
  if (mat.metalness >= 0.4 || mat.id.startsWith('metal-')) return 'metal'
  const map: Partial<Record<MaterialCategory, SwatchTextureKind>> = {
    '木饰面与地板': 'wood', '石材与岩板': 'stone', '庭院户外': 'stone',
    '墙面与微水泥': mat.id.includes('leather') ? 'fabric' : 'plaster',
    '布艺与皮革': 'fabric', '金属与玻璃': 'metal',
    '定制柜体与门板': mat.id.includes('cane') ? 'fabric' : mat.id.includes('sintered') ? 'stone' : 'cabinet'
  }
  return map[mat.category] ?? 'plaster'
}

const mkSwatch = (
  id: string, name: string, brandModel: string, spec: string,
  catalogId: string, fallbackHex: string, textureKind: SwatchTextureKind
): MoodboardSwatchSlot => ({
  id, name, brandModel, spec, catalogId, textureKind,
  colorHex: CC0_PBR_MATERIALS.find((m) => m.id === catalogId)?.baseColor ?? fallbackHex
})

const mkRal = (code: string, nameZh: string, hex: string): MoodboardRalChip => {
  const hit = RAL_ARCHITECTURAL_COLORS.find((r) => r.code === code)
  return hit ? { code: hit.code, nameZh: hit.nameZh, hex: hit.hex, usage: hit.usage } : { code, nameZh, hex }
}

const MOODBOARD_PRESETS: MoodboardPreset[] = [
  {
    id: 'preset-light-french', label: '轻法式客餐厅', theme: 'ivory',
    spaceName: '客餐厅 · 轻法式温柔静谧',
    subtitle: '法式 PU 雕花护墙 · 暖橡鱼骨拼 · 爵士白大理石 · 拉丝香槟铜',
    lightingNote: '3000K 暖白主光 · 2700K 镜前/柜内灯带 · Ra≥95 无频闪',
    swatches: [
      mkSwatch('sw-1', '暖橡木人字拼地板', '圣象 / 原木暖橡 F-08', '15mm · 哑光拉丝 · 订货周期 15 天', 'wood-warm-oak-chevron', '#C5A680', 'wood'),
      mkSwatch('sw-2', '法式 PU 雕花石膏护墙', '立邦蛋壳光 + PU 线脚 M-12', '哑光防污罩面 · 现场拼装周期 7 天', 'wall-french-molding', '#F2EFE9', 'plaster'),
      mkSwatch('sw-3', '鱼肚白 / 爵士白大理石', '意大利卡拉卡塔 · 柔光大板', '20mm · 1600×2800mm · 周期 20 天', 'stone-calacatta-white', '#EFECE6', 'stone'),
      mkSwatch('sw-4', '拉丝香槟古铜收口条', '304 真空镀钛 / 拉丝香槟金', '3mm 极窄收口 · 抗指纹工艺 · 10 天', 'metal-champagne-bronze', '#B7AA88', 'metal')
    ],
    ralChips: [mkRal('RAL 9001', '法式奶油白', '#EFE9DB'), mkRal('RAL 1013', '珍珠贝壳白', '#E6DFCE'), mkRal('RAL 7044', '丝绸暖灰', '#BDBAB0'), mkRal('RAL 1036', '香槟珠光金', '#947B4F')]
  },
  {
    id: 'preset-italian-bedroom', label: '意式静奢主卧', theme: 'obsidian',
    spaceName: '主卧套房 · 意式静奢暗调松弛',
    subtitle: '烟熏直纹橡木 · 竖纹哑光皮革硬包 · 暖棕鞍革 · 茶玻背光展示柜',
    lightingNote: '2700K 床头雪花石壁灯 · 衣柜/踢脚感应微光 · 全域防眩 UGR<16',
    swatches: [
      mkSwatch('sw-1', '烟熏深灰直纹橡木', '科定 KD / 烟熏橡木 K-6188', '3.6mm 天然木皮 · 开放哑光漆 · 12 天', 'wood-smoked-oak', '#4A3C31', 'wood'),
      mkSwatch('sw-2', '竖纹哑光皮革硬包护墙', '纳帕超纤哑光皮 · 45mm 模数', '阻燃高弹基座 · 定制加工周期 18 天', 'wall-fluted-leather-panel', '#3C3936', 'fabric'),
      mkSwatch('sw-3', '暖棕鞍革头层牛皮', '意大利半苯胺鞍革 S-04', '1.8mm 厚度 · 植鞣环保 · 周期 25 天', 'fabric-taupe-leather', '#7A5B47', 'fabric'),
      mkSwatch('sw-4', '茶色铝框玻璃背光展示门', '极窄 18mm 黑钛铝框 + 5mm 茶玻', '内置 3000K 隐藏层板灯 · 周期 20 天', 'cab-tea-glass-display', '#4E433A', 'glass')
    ],
    ralChips: [mkRal('RAL 7021', '黑灰曜石', '#2E3235'), mkRal('RAL 7006', '卡其暖褐', '#766A5E'), mkRal('RAL 1019', '大象灰米', '#A39682'), mkRal('RAL 5008', '暮色深灰蓝', '#2C3843')]
  },
  {
    id: 'preset-wabi-tea', label: '原木侘寂茶室', theme: 'ivory',
    spaceName: '茶室静区 · 原木侘寂自然光影',
    subtitle: '手工稻草泥微水泥 · 罗马米黄洞石 · 原生白橡木 · 透气藤编门板',
    lightingNote: '2700K 宣纸云朵漫射暖光 · 低位洗墙灯槽 · 保留自然天光过渡',
    swatches: [
      mkSwatch('sw-1', '侘寂稻草泥夯土肌理', '天然矿物夯土浆 · 手工批刮 3 遍', '防潮哑光罩面 · 现场施工周期 10 天', 'wall-wabi-straw-clay', '#C8B9A4', 'plaster'),
      mkSwatch('sw-2', '罗马米黄洞石', '意大利直纹洞石 · 保留自然孔洞', '20mm 哑光面 · 干挂工艺 · 周期 20 天', 'stone-roman-travertine', '#D9CEBC', 'stone'),
      mkSwatch('sw-3', '原木浅橡木饰面', '北美 FAS 级白橡木 · 植物木蜡油', '18mm 实木直拼 · 订货周期 15 天', 'wood-natural-oak', '#B89B78', 'wood'),
      mkSwatch('sw-4', '天然藤编透气柜门', '印尼八角天然藤网 + 白橡实木框', '防霉定型工艺 · 定制周期 18 天', 'cab-woven-cane-door', '#CBB189', 'fabric')
    ],
    ralChips: [mkRal('RAL 9010', '经典纯白', '#F1ECE1'), mkRal('RAL 1001', '暖沙米色', '#D0B995'), mkRal('RAL 8025', '浅焙奶茶棕', '#755C48'), mkRal('RAL 6003', '橄榄灰绿', '#50563F')]
  }
]

// ============================================================================
// Pure Canvas 2D Helpers & Table-Driven Procedural CMF Texture Engine
// ============================================================================

const rgbaFromHex = (hex: string, alpha: number, delta = 0): string => {
  const [r, g, b] = hexToRgb(hex || '#888888')
  const c = (v: number) => Math.max(0, Math.min(255, Math.round(v + delta)))
  return `rgba(${c(r)}, ${c(g)}, ${c(b)}, ${alpha})`
}

const isLightHex = (hex: string): boolean => {
  const [r, g, b] = hexToRgb(hex || '#888888')
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255 > 0.62
}

const fillGradRect = (
  ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number,
  coords: [number, number, number, number], stops: Array<[number, string]>
): void => {
  const g = ctx.createLinearGradient(...coords)
  stops.forEach(([pos, col]) => g.addColorStop(pos, col))
  ctx.fillStyle = g; ctx.fillRect(x, y, w, h)
}

const roundedRectPath = (ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number, topOnly = false): void => {
  const rad = Math.min(r, w / 2, topOnly ? h : h / 2)
  ctx.beginPath()
  ctx.moveTo(x + rad, y); ctx.lineTo(x + w - rad, y); ctx.quadraticCurveTo(x + w, y, x + w, y + rad)
  if (topOnly) { ctx.lineTo(x + w, y + h); ctx.lineTo(x, y + h) }
  else {
    ctx.lineTo(x + w, y + h - rad); ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h)
    ctx.lineTo(x + rad, y + h); ctx.quadraticCurveTo(x, y + h, x, y + h - rad)
  }
  ctx.lineTo(x, y + rad); ctx.quadraticCurveTo(x, y, x + rad, y); ctx.closePath()
}

const drawBox = (
  ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number,
  fill?: string, stroke?: string, lw = 1
): void => {
  roundedRectPath(ctx, x, y, w, h, r)
  if (fill) { ctx.fillStyle = fill; ctx.fill() }
  if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = lw; ctx.stroke() }
}

const drawFittedImage = (ctx: CanvasRenderingContext2D, img: HTMLImageElement, x: number, y: number, w: number, h: number, mode: 'cover' | 'contain'): void => {
  const iw = img.naturalWidth || img.width, ih = img.naturalHeight || img.height
  if (!iw || !ih) return
  if (mode === 'cover') {
    const s = Math.max(w / iw, h / ih), sw = w / s, sh = h / s
    ctx.drawImage(img, (iw - sw) / 2, (ih - sh) / 2, sw, sh, x, y, w, h)
  } else {
    const s = Math.min(w / iw, h / ih), dw = iw * s, dh = ih * s
    ctx.drawImage(img, x + (w - dw) / 2, y + (h - dh) / 2, dw, dh)
  }
}

const fitCanvasText = (ctx: CanvasRenderingContext2D, text: string, maxW: number): string => {
  const clean = (text || '').trim()
  if (!clean || ctx.measureText(clean).width <= maxW) return clean
  let lo = 0, hi = clean.length
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2)
    if (ctx.measureText(`${clean.slice(0, mid)}…`).width <= maxW) lo = mid; else hi = mid - 1
  }
  return `${clean.slice(0, Math.max(1, lo))}…`
}

const drawText = (
  ctx: CanvasRenderingContext2D, text: string, x: number, y: number, font: string, fill: string,
  opts?: { align?: CanvasTextAlign; base?: CanvasTextBaseline; maxW?: number }
): void => {
  ctx.font = font; ctx.fillStyle = fill
  if (opts?.align) ctx.textAlign = opts.align
  if (opts?.base) ctx.textBaseline = opts.base
  ctx.fillText(opts?.maxW ? fitCanvasText(ctx, text, opts.maxW) : text, x, y)
}

const drawPill = (
  ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number,
  text: string, font: string, bg: string, fg: string, stroke?: string
): void => {
  drawBox(ctx, x, y, w, h, r, bg, stroke)
  drawText(ctx, text, x + w / 2, y + h / 2 + 0.5, font, fg, { align: 'center', base: 'middle' })
}

type TextureDrawer = (ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, hex: string, rand: () => number, light: boolean) => void

const drawClouds = (
  ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number,
  hex: string, rand: () => number, count: number, rMin: number, rSpan: number, alpha: number, deltaFn: () => number
) => {
  for (let i = 0; i < count; i++) {
    const cx = x + rand() * w, cy = y + rand() * h, d = deltaFn()
    const rad = ctx.createRadialGradient(cx, cy, 2, cx, cy, rMin + rand() * rSpan)
    rad.addColorStop(0, rgbaFromHex(hex, alpha, d)); rad.addColorStop(1, rgbaFromHex(hex, 0, d))
    ctx.fillStyle = rad; ctx.fillRect(x, y, w, h)
  }
}

const TEXTURE_DRAWERS: Record<SwatchTextureKind, TextureDrawer> = {
  wood: (ctx, x, y, w, h, hex, rand) => {
    for (let i = 0; i < 42; i++) {
      const py = y + (i / 42) * h + (rand() - 0.5) * 4
      ctx.beginPath(); ctx.moveTo(x, py)
      ctx.bezierCurveTo(x + w * 0.33, py + (rand() - 0.5) * 8, x + w * 0.66, py + (rand() - 0.5) * 8, x + w, py + (rand() - 0.5) * 5)
      ctx.strokeStyle = i % 3 === 0 ? rgbaFromHex(hex, 0.24, -44) : rgbaFromHex(hex, 0.16, 26)
      ctx.lineWidth = 0.8 + rand() * 1.6; ctx.stroke()
    }
    ctx.strokeStyle = rgbaFromHex(hex, 0.28, -56); ctx.lineWidth = 1
    ctx.beginPath(); ctx.moveTo(x + w * 0.48, y); ctx.lineTo(x + w * 0.52, y + h); ctx.stroke()
  },
  stone: (ctx, x, y, w, h, hex, rand, light) => {
    drawClouds(ctx, x, y, w, h, hex, rand, 8, 36, 75, 0.16, () => (light ? -28 : 30))
    for (let v = 0; v < 5; v++) {
      ctx.beginPath(); let vx = x - 12, vy = y + rand() * h; ctx.moveTo(vx, vy)
      for (let s = 1; s <= 6; s++) { vx = x + (s / 6) * (w + 24); vy += (rand() - 0.45) * 24; ctx.lineTo(vx, vy) }
      ctx.strokeStyle = v % 2 === 0 ? rgbaFromHex(hex, light ? 0.28 : 0.34, light ? -62 : 95) : rgbaFromHex(hex, 0.2, light ? -35 : 55)
      ctx.lineWidth = v === 0 ? 1.8 : 0.9; ctx.stroke()
    }
  },
  plaster: (ctx, x, y, w, h, hex, rand) => {
    drawClouds(ctx, x, y, w, h, hex, rand, 16, 28, 68, 0.18, () => (rand() > 0.5 ? 16 : -18))
    for (let d = 0; d < 120; d++) {
      ctx.fillStyle = rgbaFromHex(hex, 0.2, rand() > 0.5 ? -45 : 35); ctx.fillRect(x + rand() * w, y + rand() * h, 1.3, 1.3)
    }
  },
  fabric: (ctx, x, y, w, h, hex, rand) => {
    ctx.lineWidth = 1
    for (let gx = x; gx < x + w; gx += 6) {
      ctx.strokeStyle = rgbaFromHex(hex, 0.16, gx % 12 === 0 ? -36 : 24)
      ctx.beginPath(); ctx.moveTo(gx, y); ctx.lineTo(gx, y + h); ctx.stroke()
    }
    for (let gy = y; gy < y + h; gy += 6) {
      ctx.strokeStyle = rgbaFromHex(hex, 0.14, gy % 12 === 0 ? 28 : -30)
      ctx.beginPath(); ctx.moveTo(x, gy); ctx.lineTo(x + w, gy); ctx.stroke()
    }
    for (let n = 0; n < 70; n++) {
      ctx.fillStyle = rgbaFromHex(hex, 0.18, rand() > 0.5 ? 36 : -40); ctx.fillRect(x + rand() * w, y + rand() * h, 2, 1.5)
    }
  },
  metal: (ctx, x, y, w, h, hex, rand) => {
    fillGradRect(ctx, x, y, w, h, [x, y, x + w, y + h * 0.85], [
      [0, rgbaFromHex(hex, 1, -24)], [0.28, rgbaFromHex(hex, 1, 36)],
      [0.52, rgbaFromHex(hex, 1, -12)], [0.76, rgbaFromHex(hex, 1, 44)], [1, rgbaFromHex(hex, 1, -26)]
    ])
    ctx.lineWidth = 0.7
    for (let hy = y; hy < y + h; hy += 2) {
      ctx.strokeStyle = rgbaFromHex(hex, 0.16, rand() > 0.5 ? 60 : -55)
      ctx.beginPath(); ctx.moveTo(x, hy); ctx.lineTo(x + w, hy); ctx.stroke()
    }
  },
  glass: (ctx, x, y, w, h, hex) => {
    const fw = w / 18
    for (let i = 0; i < 18; i++) {
      const fx = x + i * fw
      fillGradRect(ctx, fx, y, fw + 0.5, h, [fx, y, fx + fw, y], [
        [0, rgbaFromHex(hex, 0.95, -28)], [0.35, rgbaFromHex(hex, 0.95, 38)],
        [0.75, rgbaFromHex(hex, 0.95, -8)], [1, rgbaFromHex(hex, 0.95, -32)]
      ])
    }
    fillGradRect(ctx, x, y, w, h, [x, y, x + w * 0.6, y + h], [
      [0, 'rgba(255,255,255,0.22)'], [0.5, 'rgba(255,255,255,0.03)'], [1, 'rgba(0,0,0,0.12)']
    ])
  },
  terrazzo: (ctx, x, y, w, h, _hex, rand) => {
    const tones = ['#F1ECE2', '#7E7A72', '#464440', '#C6B39A', '#A69D90']
    for (let c = 0; c < 64; c++) {
      const rx = 2.5 + rand() * 7.5, ry = 2 + rand() * 6
      ctx.save(); ctx.translate(x + rand() * w, y + rand() * h); ctx.rotate(rand() * Math.PI)
      ctx.fillStyle = tones[Math.floor(rand() * tones.length)]; ctx.globalAlpha = 0.52 + rand() * 0.35
      ctx.beginPath(); ctx.moveTo(-rx, -ry * 0.5); ctx.lineTo(rx * 0.7, -ry); ctx.lineTo(rx, ry * 0.6); ctx.lineTo(-rx * 0.5, ry)
      ctx.closePath(); ctx.fill(); ctx.restore()
    }
  },
  cabinet: (ctx, x, y, w, h, hex) => {
    fillGradRect(ctx, x, y, w, h, [x, y, x, y + h], [[0, rgbaFromHex(hex, 1, 12)], [1, rgbaFromHex(hex, 1, -10)]])
    ctx.fillStyle = rgbaFromHex(hex, 0.34, -60); ctx.fillRect(x + w * 0.72, y, 2, h)
    ctx.fillStyle = rgbaFromHex(hex, 0.18, 45); ctx.fillRect(x + w * 0.72 + 2, y, 1, h)
  }
}

function drawProceduralMaterialTexture(
  ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number,
  colorHex: string, kind: SwatchTextureKind, seed: number
): void {
  const rand = mulberry32(seed * 9301 + 49297)
  ctx.save(); ctx.beginPath(); ctx.rect(x, y, w, h); ctx.clip()
  fillGradRect(ctx, x, y, w, h, [x, y, x + w, y + h], [
    [0, rgbaFromHex(colorHex, 1, 10)], [0.55, rgbaFromHex(colorHex, 1, 0)], [1, rgbaFromHex(colorHex, 1, -14)]
  ])
  ;(TEXTURE_DRAWERS[kind] ?? TEXTURE_DRAWERS.cabinet)(ctx, x, y, w, h, colorHex, rand, isLightHex(colorHex))
  fillGradRect(ctx, x, y, w, h, [x, y, x, y + h], [[0, 'rgba(255,255,255,0.08)'], [0.5, 'rgba(0,0,0,0)'], [1, 'rgba(0,0,0,0.16)']])
  ctx.restore()
}

function drawFallbackHeroVisual(
  ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number,
  theme: MoodboardTheme, ralChips: MoodboardRalChip[], swatches: MoodboardSwatchSlot[]
): void {
  const isDark = theme === 'obsidian', floorY = y + h * 0.74
  ctx.save(); ctx.beginPath(); ctx.rect(x, y, w, h); ctx.clip()

  fillGradRect(ctx, x, y, w, h, [x, y, x + w, y + h], isDark
    ? [[0, '#1B1C22'], [0.52, '#242327'], [1, '#14151A']]
    : [[0, '#EAE4D8'], [0.55, '#DDD4C3'], [1, '#CFC4B0']]
  )
  const sun = ctx.createRadialGradient(x + w * 0.24, y + h * 0.2, 40, x + w * 0.32, y + h * 0.35, w * 0.72)
  sun.addColorStop(0, isDark ? 'rgba(212, 180, 131, 0.22)' : 'rgba(255, 251, 242, 0.72)')
  sun.addColorStop(0.55, isDark ? 'rgba(212, 180, 131, 0.05)' : 'rgba(244, 232, 206, 0.22)')
  sun.addColorStop(1, 'rgba(0, 0, 0, 0)')
  ctx.fillStyle = sun; ctx.fillRect(x, y, w, h)

  ctx.save()
  ctx.beginPath()
  ctx.moveTo(x + w * 0.08, y); ctx.lineTo(x + w * 0.44, y); ctx.lineTo(x + w * 0.74, y + h); ctx.lineTo(x + w * 0.32, y + h)
  ctx.closePath()
  const beam = ctx.createLinearGradient(x + w * 0.2, y, x + w * 0.55, y + h)
  beam.addColorStop(0, isDark ? 'rgba(255,244,224,0.08)' : 'rgba(255,255,255,0.34)'); beam.addColorStop(1, 'rgba(255,255,255,0)')
  ctx.fillStyle = beam; ctx.fill(); ctx.restore()

  ctx.strokeStyle = isDark ? 'rgba(212, 180, 131, 0.22)' : 'rgba(42, 38, 32, 0.14)'; ctx.lineWidth = 1.2
  ctx.beginPath(); ctx.moveTo(x + 48, floorY); ctx.lineTo(x + w - 48, floorY); ctx.stroke()

  const archX = x + w * 0.56, archY = y + h * 0.18, archW = 248
  ctx.save(); ctx.beginPath()
  ctx.moveTo(archX, floorY); ctx.lineTo(archX, archY + archW / 2)
  ctx.arc(archX + archW / 2, archY + archW / 2, archW / 2, Math.PI, 0, false)
  ctx.lineTo(archX + archW, floorY); ctx.closePath()
  ctx.fillStyle = isDark ? 'rgba(255,255,255,0.04)' : 'rgba(255,255,255,0.38)'; ctx.fill()
  ctx.strokeStyle = isDark ? 'rgba(212, 180, 131, 0.26)' : 'rgba(154, 115, 64, 0.28)'; ctx.stroke(); ctx.restore()

  const layers = [
    [0, 0, 210, 260, ralChips[0]?.hex || (isDark ? '#25272C' : '#ECE7DC')],
    [112, 54, 196, 224, ralChips[1]?.hex || (isDark ? '#3F3A34' : '#D5CBB8')],
    [214, 112, 174, 184, ralChips[2]?.hex || (isDark ? '#7E6E58' : '#A99C8A')],
    [64, 162, 148, 132, swatches[0]?.colorHex || '#B7AA88']
  ] as const
  for (const [dx, dy, cw, ch, hex] of layers) {
    const lx = x + 84 + dx, ly = y + h * 0.26 + dy
    ctx.save(); ctx.shadowColor = 'rgba(0,0,0,0.22)'; ctx.shadowBlur = 24; ctx.shadowOffsetY = 12
    drawBox(ctx, lx, ly, cw, ch, 10, hex); ctx.restore()
    drawBox(ctx, lx, ly, cw, ch, 10, undefined, isDark ? 'rgba(255,255,255,0.16)' : 'rgba(28,27,24,0.12)')
  }

  // V060-01 invariant: explicit left/alphabetic alignment before guidance caption
  ctx.textAlign = 'left'
  ctx.textBaseline = 'alphabetic'
  drawText(ctx, 'ARCHITECTURAL SPACE VISUAL · GALLERY COMPOSITION', x + 56, floorY + 34, `500 13px ${FONT_MONO}`, isDark ? 'rgba(245, 242, 235, 0.62)' : 'rgba(28, 27, 24, 0.56)')
  drawText(ctx, '在左侧选择当前项目效果图，或上传实景图即可无缝置入主视觉画幅', x + 56, floorY + 60, `400 14px ${FONT_STACK}`, isDark ? 'rgba(168, 164, 155, 0.72)' : 'rgba(92, 87, 78, 0.75)')
  ctx.restore()
}

// ============================================================================
// 1920x1080 Architectural Moodboard Canvas Renderer
// ============================================================================

interface RenderBoardParams {
  theme: MoodboardTheme; projectTitle: string; spaceName: string; subtitle: string; lightingNote: string
  showClientSignOff: boolean; heroLabel: string; brandProfile: StudioBrandProfile
  swatches: MoodboardSwatchSlot[]; ralChips: MoodboardRalChip[]
  heroImg: HTMLImageElement | null; logoImg: HTMLImageElement | null; qrImg: HTMLImageElement | null
  swatchImgs: Array<HTMLImageElement | null>
}

const BOARD_PALETTES = {
  obsidian: {
    bgStart: '#0D0E12', bgEnd: '#14161D', surface: '#171921',
    border: 'rgba(255, 255, 255, 0.10)', borderStrong: 'rgba(212, 180, 131, 0.28)', divider: 'rgba(255, 255, 255, 0.11)',
    textPrimary: '#F5F2EB', textSecondary: '#B3AFA6', textMuted: '#7E7B73',
    accent: '#D4B483', accentSoft: 'rgba(212, 180, 131, 0.14)', pillText: '#E8CFA6',
    badgeBg: 'rgba(13, 14, 18, 0.84)', badgeText: '#D4B483', signCardBg: 'rgba(212, 180, 131, 0.06)'
  },
  ivory: {
    bgStart: '#F7F4ED', bgEnd: '#EFEAE0', surface: '#FFFFFF',
    border: 'rgba(28, 27, 24, 0.12)', borderStrong: 'rgba(154, 115, 64, 0.34)', divider: 'rgba(28, 27, 24, 0.12)',
    textPrimary: '#1C1B18', textSecondary: '#57524A', textMuted: '#888176',
    accent: '#9A7340', accentSoft: 'rgba(154, 115, 64, 0.11)', pillText: '#845E2E',
    badgeBg: 'rgba(28, 27, 24, 0.80)', badgeText: '#F5E7CE', signCardBg: 'rgba(154, 115, 64, 0.05)'
  }
} as const

function drawMoodboardCanvas(canvas: HTMLCanvasElement, p: RenderBoardParams): void {
  const ctx = canvas.getContext('2d')
  if (!ctx) return

  const isDark = p.theme === 'obsidian', pal = BOARD_PALETTES[p.theme]
  const PAD = 64, CONTENT_W = CANVAS_W - PAD * 2, rightEdge = CANVAS_W - PAD

  // 1. Background & Corner Registration Ticks
  ctx.clearRect(0, 0, CANVAS_W, CANVAS_H)
  fillGradRect(ctx, 0, 0, CANVAS_W, CANVAS_H, [0, 0, CANVAS_W, CANVAS_H], [[0, pal.bgStart], [1, pal.bgEnd]])
  ctx.strokeStyle = pal.borderStrong; ctx.lineWidth = 1
  for (const [cx, cy, dx, dy] of [[24, 24, 1, 1], [CANVAS_W - 24, 24, -1, 1], [24, CANVAS_H - 24, 1, -1], [CANVAS_W - 24, CANVAS_H - 24, -1, -1]]) {
    ctx.beginPath(); ctx.moveTo(cx, cy + dy * 14); ctx.lineTo(cx, cy); ctx.lineTo(cx + dx * 14, cy); ctx.stroke()
  }

  // 2. Top Header Strip (y: 54..166)
  const studioName = (p.brandProfile.studioName || DEFAULT_STUDIO_BRAND.studioName).trim()
  const tagline = (p.brandProfile.tagline || DEFAULT_STUDIO_BRAND.tagline).trim()
  const logoSize = 56, headerTopY = 58

  ctx.save()
  if (p.logoImg) {
    drawBox(ctx, PAD, headerTopY + 6, logoSize, logoSize, 12, isDark ? 'rgba(255,255,255,0.06)' : '#FFFFFF', pal.border)
    ctx.clip(); drawFittedImage(ctx, p.logoImg, PAD + 5, headerTopY + 11, logoSize - 10, logoSize - 10, 'contain')
  } else {
    drawBox(ctx, PAD, headerTopY + 6, logoSize, logoSize, 12, pal.accentSoft, pal.borderStrong, 1.4)
    drawText(ctx, studioName.slice(0, 1) || '造', PAD + logoSize / 2, headerTopY + 6 + logoSize / 2 + 1, `600 26px ${FONT_STACK}`, pal.accent, { align: 'center', base: 'middle' })
  }
  ctx.restore()

  const brandTextX = PAD + logoSize + 18
  drawText(ctx, studioName, brandTextX, headerTopY + 34, `700 28px ${FONT_STACK}`, pal.textPrimary, { align: 'left', base: 'alphabetic', maxW: 640 })
  drawText(ctx, tagline, brandTextX, headerTopY + 58, `500 13px ${FONT_STACK}`, pal.textMuted, { maxW: 700 })

  const pillText = 'MATERIAL & CMF BOARD'
  ctx.font = `600 11.5px ${FONT_MONO}`
  const pillW = ctx.measureText(pillText).width + 24, pillH = 24
  ctx.font = `500 13px ${FONT_STACK}`
  const projDisplay = fitCanvasText(ctx, `PROJECT · ${(p.projectTitle || '全案空间设计项目').trim()}`, 420)
  const pillX = rightEdge - ctx.measureText(projDisplay).width - 14 - pillW, pillY = headerTopY + 4

  drawPill(ctx, pillX, pillY, pillW, pillH, 999, pillText, `600 11.5px ${FONT_MONO}`, pal.accentSoft, pal.pillText, pal.borderStrong)
  drawText(ctx, projDisplay, rightEdge, pillY + pillH / 2 + 0.5, `500 13px ${FONT_STACK}`, pal.textSecondary, { align: 'right', base: 'middle' })
  drawText(ctx, p.spaceName || '空间物料情绪板', rightEdge, headerTopY + 64, `700 32px ${FONT_STACK}`, pal.textPrimary, { base: 'alphabetic', maxW: 860 })
  if (p.subtitle.trim()) drawText(ctx, p.subtitle, rightEdge, headerTopY + 89, `400 13.5px ${FONT_STACK}`, pal.textSecondary, { maxW: 860 })

  // V060-01 invariant: Reset text alignment after right-aligned header block
  ctx.textAlign = 'left'
  ctx.textBaseline = 'alphabetic'

  ctx.fillStyle = pal.divider; ctx.fillRect(PAD, 166, CONTENT_W, 1)
  ctx.fillStyle = pal.accent; ctx.fillRect(PAD, 165, 96, 3)

  // 3. Main Two-Column Body (y: 192..896)
  const bodyY = 192, bodyH = 704, heroW = 1036, colGap = 36
  const rightX = PAD + heroW + colGap, rightW = CONTENT_W - heroW - colGap

  // 3A. Left 58% Hero Zone
  ctx.save(); roundedRectPath(ctx, PAD, bodyY, heroW, bodyH, 18); ctx.clip()
  if (p.heroImg) drawFittedImage(ctx, p.heroImg, PAD, bodyY, heroW, bodyH, 'cover')
  else drawFallbackHeroVisual(ctx, PAD, bodyY, heroW, bodyH, p.theme, p.ralChips, p.swatches)

  const heroTag = p.heroImg ? `00 · HERO SPACE VISUAL  /  ${p.heroLabel || '项目实景效果图'}` : '00 · HERO SPACE VISUAL  /  ARCHITECTURAL PLACEHOLDER'
  ctx.font = `600 12px ${FONT_STACK}`
  const heroTagText = fitCanvasText(ctx, heroTag, 580)
  drawBox(ctx, PAD + 22, bodyY + 20, ctx.measureText(heroTagText).width + 28, 32, 999, 'rgba(13, 14, 18, 0.72)', 'rgba(255, 255, 255, 0.16)')
  drawText(ctx, heroTagText, PAD + 36, bodyY + 36, `600 12px ${FONT_STACK}`, '#F5F2EB', { align: 'left', base: 'middle' })

  const scrimH = 92, scrimY = bodyY + bodyH - scrimH
  fillGradRect(ctx, PAD, scrimY - 36, heroW, scrimH + 36, [0, scrimY - 36, 0, bodyY + bodyH], [
    [0, 'rgba(10, 11, 15, 0)'], [0.45, 'rgba(10, 11, 15, 0.62)'], [1, 'rgba(10, 11, 15, 0.88)']
  ])
  ctx.fillStyle = 'rgba(212, 180, 131, 0.45)'; ctx.fillRect(PAD + 26, scrimY + 20, 32, 2.5)
  drawText(ctx, 'LIGHTING & ATMOSPHERE · 灯光色温与氛围', PAD + 68, scrimY + 25, `600 11.5px ${FONT_MONO}`, '#D4B483', { align: 'left', base: 'alphabetic' })
  drawText(ctx, p.lightingNote || '3000K 暖白主光 · 2700K 重点洗墙 · Ra≥95', PAD + 26, scrimY + 58, `500 16px ${FONT_STACK}`, '#F7F4ED', { maxW: heroW - 240 })
  drawText(ctx, '1920×1080 · 16:9 CMF SPEC', PAD + heroW - 26, scrimY + 56, `500 11.5px ${FONT_MONO}`, 'rgba(245, 242, 235, 0.68)', { align: 'right' })
  ctx.restore()
  drawBox(ctx, PAD, bodyY, heroW, bodyH, 18, undefined, pal.border, 1.2)

  // 3B. Right CMF Zone — Section A: 2x2 Material Swatches
  const drawSecHead = (code: string, title: string, y: number, titleDx: number, ruleDx: number) => {
    drawText(ctx, code, rightX, y, `700 12px ${FONT_MONO}`, pal.accent, { align: 'left', base: 'alphabetic' })
    drawText(ctx, title, rightX + titleDx, y, `600 13px ${FONT_STACK}`, pal.textSecondary)
    ctx.fillStyle = pal.divider; ctx.fillRect(rightX + ruleDx, y - 5, rightW - ruleDx, 1)
  }
  drawSecHead('01–04', '核心材质样块 · KEY MATERIAL SWATCHES', bodyY + 14, 52, 332)

  const swGridY = bodyY + 30, swGap = 18, swCardW = (rightW - swGap) / 2, swCardH = 212, swImgH = 114
  p.swatches.slice(0, 4).forEach((sw, idx) => {
    const cx = rightX + (idx % 2) * (swCardW + swGap), cy = swGridY + Math.floor(idx / 2) * (swCardH + swGap)
    drawBox(ctx, cx, cy, swCardW, swCardH, 14, pal.surface)

    ctx.save(); roundedRectPath(ctx, cx, cy, swCardW, swImgH, 14, true); ctx.clip()
    const customImg = p.swatchImgs[idx]
    if (customImg) drawFittedImage(ctx, customImg, cx, cy, swCardW, swImgH, 'cover')
    else drawProceduralMaterialTexture(ctx, cx, cy, swCardW, swImgH, sw.colorHex, sw.textureKind, idx + 11)

    drawPill(ctx, cx + 12, cy + 10, 38, 24, 999, `0${idx + 1}`, `700 11.5px ${FONT_MONO}`, pal.badgeBg, pal.badgeText, 'rgba(212, 180, 131, 0.42)')
    const hexLabel = (sw.colorHex || '#888888').toUpperCase()
    ctx.font = `600 10.5px ${FONT_MONO}`
    const hexW = ctx.measureText(hexLabel).width + 16
    drawPill(ctx, cx + swCardW - hexW - 10, cy + swImgH - 28, hexW, 20, 6, hexLabel, `600 10.5px ${FONT_MONO}`, 'rgba(13, 14, 18, 0.62)', '#F5F2EB')
    ctx.restore()

    ctx.fillStyle = pal.divider; ctx.fillRect(cx, cy + swImgH, swCardW, 1)
    const tx = cx + 16, maxW = swCardW - 32
    drawText(ctx, sw.name || `材质样块 0${idx + 1}`, tx, cy + swImgH + 28, `700 16px ${FONT_STACK}`, pal.textPrimary, { align: 'left', base: 'alphabetic', maxW })
    drawText(ctx, sw.brandModel || '品牌型号待定', tx, cy + swImgH + 53, `500 12.5px ${FONT_STACK}`, pal.accent, { maxW })
    drawText(ctx, sw.spec || '规格与交期以封样为准', tx, cy + swImgH + 78, `400 11.5px ${FONT_STACK}`, pal.textMuted, { maxW })
    drawBox(ctx, cx, cy, swCardW, swCardH, 14, undefined, pal.border)
  })

  // Section B: 4 RAL Color Chips
  const ralHeaderY = swGridY + swCardH * 2 + swGap + 34
  drawSecHead('PALETTE', '建筑标准主色调 · RAL COLOR CHIPS', ralHeaderY, 68, 318)

  const ralRowY = ralHeaderY + 18, ralRowH = bodyY + bodyH - ralRowY, ralGap = 14, ralCardW = (rightW - ralGap * 3) / 4, ralColorH = 100
  p.ralChips.slice(0, 4).forEach((chip, idx) => {
    const rx = rightX + idx * (ralCardW + ralGap), ry = ralRowY
    drawBox(ctx, rx, ry, ralCardW, ralRowH, 12, pal.surface)
    ctx.save(); roundedRectPath(ctx, rx, ry, ralCardW, ralColorH, 12, true); ctx.clip()
    ctx.fillStyle = chip.hex || '#CCCCCC'; ctx.fillRect(rx, ry, ralCardW, ralColorH)
    fillGradRect(ctx, rx, ry, ralCardW, 26, [rx, ry, rx, ry + 26], [[0, 'rgba(255,255,255,0.16)'], [1, 'rgba(255,255,255,0)']])
    ctx.restore()

    ctx.fillStyle = pal.divider; ctx.fillRect(rx, ry + ralColorH, ralCardW, 1)
    const rtx = rx + 12, maxW = ralCardW - 24
    drawText(ctx, chip.code || 'RAL CUSTOM', rtx, ry + ralColorH + 24, `700 12px ${FONT_MONO}`, pal.accent, { align: 'left', base: 'alphabetic', maxW })
    drawText(ctx, chip.nameZh || '自定义色号', rtx, ry + ralColorH + 46, `600 13.5px ${FONT_STACK}`, pal.textPrimary, { maxW })
    drawText(ctx, (chip.hex || '#CCCCCC').toUpperCase(), rtx, ry + ralColorH + 66, `500 11px ${FONT_MONO}`, pal.textMuted)
    drawBox(ctx, rx, ry, ralCardW, ralRowH, 12, undefined, pal.border)
  })

  // 4. Bottom Strip: Studio Attribution + Optional Client Sign-Off Box
  ctx.fillStyle = pal.divider; ctx.fillRect(PAD, 918, CONTENT_W, 1)
  const footerY = 936, qrSize = 72
  let attrX = PAD
  if (p.qrImg) {
    ctx.save(); drawBox(ctx, PAD, footerY, qrSize, qrSize, 8, '#FFFFFF', pal.border)
    ctx.clip(); drawFittedImage(ctx, p.qrImg, PAD + 4, footerY + 4, qrSize - 8, qrSize - 8, 'contain'); ctx.restore()
    attrX = PAD + qrSize + 18
  }

  const leadDesigner = (p.brandProfile.leadDesigner || DEFAULT_STUDIO_BRAND.leadDesigner).trim()
  const now = new Date()
  const dateStr = `${now.getFullYear()}.${String(now.getMonth() + 1).padStart(2, '0')}.${String(now.getDate()).padStart(2, '0')}`
  const contactParts = [
    p.brandProfile.contactPhone?.trim() ? `TEL ${p.brandProfile.contactPhone.trim()}` : '',
    p.brandProfile.wechatId?.trim() ? `WECHAT ${p.brandProfile.wechatId.trim()}` : '',
    `DATE ${dateStr}`
  ].filter(Boolean)

  drawText(ctx, `主案设计：${leadDesigner}  ·  ${studioName}`, attrX, footerY + 22, `600 15px ${FONT_STACK}`, pal.textPrimary, { align: 'left', base: 'alphabetic', maxW: 780 })
  drawText(ctx, contactParts.join('   |   '), attrX, footerY + 46, `500 12.5px ${FONT_MONO}`, pal.textSecondary, { maxW: 780 })
  drawText(ctx, '注：本情绪板电子色泽受显示设备色域影响，最终主材下单与施工请以封样实体小样为准。', attrX, footerY + 69, `400 11.5px ${FONT_STACK}`, pal.textMuted)

  if (p.showClientSignOff) {
    const signW = 780, signX = CANVAS_W - PAD - signW, signY = footerY - 2
    drawBox(ctx, signX, signY, signW, 78, 12, pal.signCardBg, pal.borderStrong, 1.2)
    drawText(ctx, 'CLIENT SAMPLE SIGN-OFF · 业主选样留样确认栏', signX + 20, signY + 24, `700 11px ${FONT_MONO}`, pal.accent, { align: 'left' })
    drawText(ctx, '业主确认签字：__________________________      日期：202____ 年 ____ 月 ____ 日', signX + 20, signY + 57, `500 15px ${FONT_STACK}`, pal.textPrimary)
  } else {
    drawText(ctx, 'CMF SPECIFICATION BOARD · PRESENTATION EDITION', rightEdge, footerY + 28, `600 12px ${FONT_MONO}`, pal.accent, { align: 'right' })
    drawText(ctx, `制图日期 ${dateStr} · 1920×1080 高清汇报版`, rightEdge, footerY + 54, `400 12px ${FONT_STACK}`, pal.textMuted)
  }
}

const sanitizeFileSegment = (raw: string): string =>
  (raw || '空间情绪板').replace(/[\\/:*?"<>|\s]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 40) || '空间情绪板'

// ============================================================================
// Compact Local UI Primitives
// ============================================================================

const pillStyle = (active: boolean, inactiveBg = 'var(--bg-elevated)', inactiveBorder = 'var(--border-subtle)'): React.CSSProperties => ({
  background: active ? 'var(--accent-brass-soft)' : inactiveBg,
  color: active ? 'var(--accent-brass)' : 'var(--text-secondary)',
  border: `1px solid ${active ? 'var(--accent-brass-border)' : inactiveBorder}`
})

const SectionBox: React.FC<{ icon: React.ReactNode; title: string; right?: React.ReactNode; children: React.ReactNode }> = ({ icon, title, right, children }) => (
  <section className="rounded-xl p-3 space-y-2.5" style={{ background: 'var(--bg-elevated)', border: '1px solid var(--border-default)' }}>
    <div className="flex items-center justify-between gap-2">
      <div className="flex items-center gap-1.5 text-[12px] font-semibold">{icon}<span>{title}</span></div>
      {right}
    </div>
    {children}
  </section>
)

function PickerDrawer<T extends string>({
  search, onSearch, placeholder, categories, activeCat, onCat, gridClass, children
}: {
  search: string; onSearch: (v: string) => void; placeholder: string
  categories: T[]; activeCat: T; onCat: (v: T) => void; gridClass: string; children: React.ReactNode
}) {
  return (
    <div className="rounded-[9px] p-2 space-y-2" style={{ background: 'var(--bg-base)', border: '1px solid var(--accent-brass-border)' }}>
      <div className="relative">
        <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2" style={{ color: 'var(--text-muted)' }} />
        <input type="text" value={search} onChange={(e) => onSearch(e.target.value)} placeholder={placeholder} className="apple-input w-full pl-8 pr-2.5 py-1 rounded-[7px] text-[11px]" />
      </div>
      <div className="flex items-center gap-1 flex-wrap">
        {categories.map((cat) => (
          <button key={cat} type="button" onClick={() => onCat(cat)} className="px-1.5 py-0.5 rounded-[5px] text-[10px] cursor-pointer" style={pillStyle(activeCat === cat)}>{cat}</button>
        ))}
      </div>
      <div className={`${gridClass} overflow-y-auto grid gap-1.5 pr-0.5`}>{children}</div>
    </div>
  )
}

// ============================================================================
// Component: MoodboardStudioModal
// ============================================================================

export const MoodboardStudioModal: React.FC<MoodboardStudioModalProps> = ({ open, onClose }) => {
  const {
    moodboardModalOpen, setMoodboardModalOpen, brandProfile: storeBrandProfile,
    projectName, projectSession, assets, activeStyleBibleId, sopState, pushToast, refreshProjectSnapshot
  } = useWorkbenchStore()

  const isOpen = open ?? moodboardModalOpen
  const handleClose = useCallback(() => { if (onClose) onClose(); else setMoodboardModalOpen(false) }, [onClose, setMoodboardModalOpen])

  const brandProfile: StudioBrandProfile = useMemo(() => ({ ...DEFAULT_STUDIO_BRAND, ...(storeBrandProfile ?? {}) }), [storeBrandProfile])
  const activeStyleBible = useMemo(() => (activeStyleBibleId ? STYLE_BIBLE_PRESETS.find((b) => b.id === activeStyleBibleId) : null) ?? null, [activeStyleBibleId])
  const projectRenders = useMemo(() => assets.filter((a) => Boolean(a.previewUrl) && (a.category === 'renders' || /\.(png|jpe?g|webp)$/i.test(a.name))), [assets])

  const [activePresetId, setActivePresetId] = useState(MOODBOARD_PRESETS[0].id)
  const [boardTheme, setBoardTheme] = useState<MoodboardTheme>(storeBrandProfile?.defaultTheme ?? MOODBOARD_PRESETS[0].theme)
  const [spaceName, setSpaceName] = useState(MOODBOARD_PRESETS[0].spaceName)
  const [subtitle, setSubtitle] = useState(MOODBOARD_PRESETS[0].subtitle)
  const [lightingNote, setLightingNote] = useState(MOODBOARD_PRESETS[0].lightingNote)
  const [showClientSignOff, setShowClientSignOff] = useState(true)
  const [heroImageUrl, setHeroImageUrl] = useState('')
  const [heroImageLabel, setHeroImageLabel] = useState('')
  const [swatches, setSwatches] = useState<MoodboardSwatchSlot[]>(() => MOODBOARD_PRESETS[0].swatches.map((s) => ({ ...s })))
  const [activeSwatchIdx, setActiveSwatchIdx] = useState(0)
  const [cmfPickerOpen, setCmfPickerOpen] = useState(false)
  const [cmfCategory, setCmfCategory] = useState<'全部' | MaterialCategory>('全部')
  const [cmfSearch, setCmfSearch] = useState('')
  const [ralChips, setRalChips] = useState<MoodboardRalChip[]>(() => MOODBOARD_PRESETS[0].ralChips.map((r) => ({ ...r })))
  const [activeRalIdx, setActiveRalIdx] = useState(0)
  const [ralPickerOpen, setRalPickerOpen] = useState(false)
  const [ralGroup, setRalGroup] = useState<'全部' | RalColorGroup>('全部')
  const [ralSearch, setRalSearch] = useState('')
  const [saving, setSaving] = useState(false)
  const [rendering, setRendering] = useState(false)
  const [lastSavedFileName, setLastSavedFileName] = useState<string | null>(null)

  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const heroUploadRef = useRef<HTMLInputElement | null>(null)
  const swatchUploadRef = useRef<HTMLInputElement | null>(null)
  const renderEpochRef = useRef(0)
  const imageCacheRef = useRef<Map<string, HTMLImageElement>>(new Map())
  const hasAutoPrefilledRef = useRef(false)

  const applyBriefOrStyleMeta = useCallback((includeStyleSpaceName: boolean) => {
    const b = sopState?.brief
    if (b) {
      const sn = b.stylePalette?.styleName?.trim(), rl = b.roomLayout?.trim()
      if (sn) setSpaceName(rl ? `${rl} · ${sn}` : `客餐厅 · ${sn}`)
      if (b.stylePalette?.lightingNote?.trim()) setLightingNote(b.stylePalette.lightingNote.trim())
      if (b.stylePalette?.materials?.length) setSubtitle(b.stylePalette.materials.slice(0, 4).join(' · '))
    } else if (activeStyleBible) {
      if (includeStyleSpaceName) setSpaceName(`核心空间 · ${activeStyleBible.nameZh}`)
      setSubtitle(activeStyleBible.subtitle)
      setLightingNote(`${activeStyleBible.lightingKelvin} · Ra≥95 无频闪`)
    }
  }, [sopState?.brief, activeStyleBible])

  // Reset all project-specific local draft states when switching projects
  useEffect(() => {
    const p0 = MOODBOARD_PRESETS[0]
    setActivePresetId(p0.id); setBoardTheme(useWorkbenchStore.getState().brandProfile?.defaultTheme ?? p0.theme)
    setSpaceName(p0.spaceName); setSubtitle(p0.subtitle); setLightingNote(p0.lightingNote)
    setSwatches(p0.swatches.map((s) => ({ ...s }))); setRalChips(p0.ralChips.map((r) => ({ ...r })))
    setHeroImageUrl(''); setHeroImageLabel(''); setLastSavedFileName(null)
    setSaving(false); setCmfPickerOpen(false); setRalPickerOpen(false)
    hasAutoPrefilledRef.current = false
  }, [projectSession?.projectId])

  // Auto-select first project render & hydrate SOP brief / style bible once on modal open
  useEffect(() => {
    if (!isOpen) return
    if (!heroImageUrl && projectRenders[0]?.previewUrl) {
      setHeroImageUrl(projectRenders[0].previewUrl)
      setHeroImageLabel(projectRenders[0].name.replace(/\.[^.]+$/, ''))
    }
    if (!hasAutoPrefilledRef.current) {
      hasAutoPrefilledRef.current = true
      if (storeBrandProfile?.defaultTheme) setBoardTheme(storeBrandProfile.defaultTheme)
      applyBriefOrStyleMeta(false)
    }
  }, [isOpen, heroImageUrl, projectRenders, storeBrandProfile?.defaultTheme, applyBriefOrStyleMeta])

  const filteredCmfMaterials = useMemo(() => {
    const q = cmfSearch.trim().toLowerCase()
    return CC0_PBR_MATERIALS.filter((m) =>
      (cmfCategory === '全部' || m.category === cmfCategory) &&
      (!q || m.nameZh.toLowerCase().includes(q) || m.nameEn.toLowerCase().includes(q) || m.category.toLowerCase().includes(q))
    )
  }, [cmfCategory, cmfSearch])

  const filteredRalColors = useMemo(() => {
    const q = ralSearch.trim().toLowerCase()
    return RAL_ARCHITECTURAL_COLORS.filter((r) =>
      (ralGroup === '全部' || r.group === ralGroup) &&
      (!q || r.code.toLowerCase().includes(q) || r.nameZh.toLowerCase().includes(q) || r.nameEn.toLowerCase().includes(q) || r.usage.toLowerCase().includes(q))
    )
  }, [ralGroup, ralSearch])

  const loadImageSafe = useCallback((url?: string): Promise<HTMLImageElement | null> => {
    const trimmed = url?.trim()
    if (!trimmed) return Promise.resolve(null)
    const cached = imageCacheRef.current.get(trimmed)
    if (cached && cached.complete && cached.naturalWidth > 0) return Promise.resolve(cached)
    return new Promise((resolve) => {
      const img = new Image()
      if (!trimmed.startsWith('data:') && !trimmed.startsWith('blob:')) img.crossOrigin = 'anonymous'
      img.onload = () => {
        if (img.naturalWidth > 0) {
          if (imageCacheRef.current.size >= 36) {
            const oldestKey = imageCacheRef.current.keys().next().value
            if (oldestKey) imageCacheRef.current.delete(oldestKey)
          }
          imageCacheRef.current.set(trimmed, img); resolve(img)
        } else resolve(null)
      }
      img.onerror = () => resolve(null); img.src = trimmed
    })
  }, [])

  // Real-time 1920x1080 Canvas Render Loop guarded by monotonic renderEpochRef
  useEffect(() => {
    if (!isOpen) return
    const epoch = ++renderEpochRef.current
    setRendering(true)
    Promise.all([
      loadImageSafe(heroImageUrl), loadImageSafe(brandProfile.logoDataUrl), loadImageSafe(brandProfile.qrCodeDataUrl),
      ...swatches.slice(0, 4).map((s) => loadImageSafe(s.imageUrl))
    ])
      .then(([heroImg, logoImg, qrImg, ...swatchImgs]) => {
        if (epoch !== renderEpochRef.current || !canvasRef.current) return
        drawMoodboardCanvas(canvasRef.current, {
          theme: boardTheme, projectTitle: projectName || sopState?.brief?.projectLocation || '全案空间设计提案',
          spaceName, subtitle, lightingNote, showClientSignOff, heroLabel: heroImageLabel,
          brandProfile, swatches, ralChips, heroImg, logoImg, qrImg, swatchImgs
        })
      })
      .finally(() => { if (epoch === renderEpochRef.current) setRendering(false) })
  }, [isOpen, boardTheme, projectName, sopState?.brief?.projectLocation, spaceName, subtitle, lightingNote, showClientSignOff, heroImageUrl, heroImageLabel, brandProfile, swatches, ralChips, loadImageSafe])

  const applyPreset = useCallback((preset: MoodboardPreset) => {
    setActivePresetId(preset.id); setBoardTheme(preset.theme)
    setSpaceName(preset.spaceName); setSubtitle(preset.subtitle); setLightingNote(preset.lightingNote)
    setSwatches(preset.swatches.map((s) => ({ ...s }))); setRalChips(preset.ralChips.map((r) => ({ ...r })))
    setCmfPickerOpen(false); setRalPickerOpen(false)
    pushToast({ kind: 'info', title: `已载入「${preset.label}」情绪板模板`, detail: '已同步 4 套标准 CMF 材质样块与 4 枚 RAL 国际建筑色卡' })
  }, [pushToast])

  const handleSyncFromProjectBrief = useCallback(() => {
    if (!sopState?.brief && !activeStyleBible) return
    applyBriefOrStyleMeta(true)
    pushToast({ kind: 'success', title: '已同步当前项目任务书 / 风格圣经参数', detail: '空间标题、副标题与灯光色温已更新至情绪板' })
  }, [sopState?.brief, activeStyleBible, applyBriefOrStyleMeta, pushToast])

  const updateSwatch = useCallback((idx: number, patch: Partial<MoodboardSwatchSlot>) => {
    setSwatches((prev) => prev.map((item, i) => (i === idx ? { ...item, ...patch } : item)))
  }, [])

  const applyCatalogMaterialToActiveSwatch = useCallback((mat: PbrMaterialSpec) => {
    const finish = mat.roughness <= 0.3 ? '柔光 / 精抛' : mat.roughness >= 0.72 ? '天然哑光肌理' : '微哑细腻拉丝'
    updateSwatch(activeSwatchIdx, {
      name: mat.nameZh, brandModel: `${mat.nameEn} · ${mat.sourceRef}`,
      spec: `${mat.tileScaleMm}mm 模数 · ${finish}${mat.unitPriceCny ? ` · 参考 ¥${mat.unitPriceCny}/㎡` : ''}`,
      colorHex: mat.baseColor, textureKind: inferTextureKind(mat), catalogId: mat.id, imageUrl: undefined
    })
    setCmfPickerOpen(false)
  }, [activeSwatchIdx, updateSwatch])

  const updateRalChip = useCallback((idx: number, patch: Partial<MoodboardRalChip>) => {
    setRalChips((prev) => prev.map((item, i) => (i === idx ? { ...item, ...patch } : item)))
  }, [])

  const applyRalColorToActiveChip = useCallback((ral: RalColorSpec) => {
    updateRalChip(activeRalIdx, { code: ral.code, nameZh: ral.nameZh, hex: ral.hex, usage: ral.usage })
    setRalPickerOpen(false)
  }, [activeRalIdx, updateRalChip])

  // Shared validated image upload handler with CE-17 capturedSession guard
  const readValidatedImage = useCallback(async (
    e: React.ChangeEvent<HTMLInputElement>,
    badFormatTitle: string, tooLargeTitle: string, tooLargeDetail: string, errTitle: string,
    onLoaded: (dataUrl: string, file: File) => void
  ) => {
    const file = e.target.files?.[0]; e.target.value = ''
    if (!file) return
    if (!/^image\/(png|jpe?g|webp)$/i.test(file.type)) { pushToast({ kind: 'warning', title: badFormatTitle, detail: file.name }); return }
    if (file.size > MAX_UPLOAD_BYTES) { pushToast({ kind: 'warning', title: tooLargeTitle, detail: tooLargeDetail || file.name }); return }
    const capturedSession = useWorkbenchStore.getState().projectSession
    try {
      const dataUrl = await readFileAsDataUrl(file)
      if (useWorkbenchStore.getState().projectSession !== capturedSession) return
      onLoaded(dataUrl, file)
    } catch (err) {
      if (useWorkbenchStore.getState().projectSession !== capturedSession) return
      pushToast({ kind: 'error', title: errTitle, detail: err instanceof Error ? err.message : String(err) })
    }
  }, [pushToast])

  const handleHeroFileChange = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    void readValidatedImage(e, '仅支持 PNG / JPG / WEBP 图片格式', '单张图片不能超过 15 MB', '请压缩后再上传至情绪板主视觉', '读取本地主视觉图片失败', (dataUrl, file) => {
      setHeroImageUrl(dataUrl); setHeroImageLabel(file.name.replace(/\.[^.]+$/, ''))
    })
  }, [readValidatedImage])

  const handleSwatchFileChange = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    void readValidatedImage(e, '仅支持 PNG / JPG / WEBP 材质样块实拍图', '样块图片不能超过 15 MB', '', '读取样块实拍图失败', (dataUrl) => {
      updateSwatch(activeSwatchIdx, { imageUrl: dataUrl })
    })
  }, [activeSwatchIdx, readValidatedImage, updateSwatch])

  const extractCanvasDataUrl = useCallback((): string | null => {
    const canvas = canvasRef.current
    if (!canvas) { pushToast({ kind: 'error', title: '情绪板画布尚未就绪', detail: '请稍后再试' }); return null }
    try { return canvas.toDataURL('image/png') } catch (err) {
      pushToast({ kind: 'warning', title: '无法导出受跨域限制的画布图片', detail: `检测到远程图片 CORS 限制（${err instanceof Error ? err.message : String(err)}），请改选本地项目效果图或点击上传本地图片后重试。` })
      return null
    }
  }, [pushToast])

  const handleDownloadPng = useCallback(() => {
    const dataUrl = extractCanvasDataUrl()
    if (!dataUrl) return
    const fileName = `CMF情绪板_${sanitizeFileSegment(spaceName)}.png`
    const link = document.createElement('a')
    link.href = dataUrl; link.download = fileName
    document.body.appendChild(link); link.click(); document.body.removeChild(link)
    pushToast({ kind: 'success', title: '1080P 高清情绪板 (.png) 已下载', detail: `${fileName} · 1920×1080 px` })
  }, [extractCanvasDataUrl, pushToast, spaceName])

  const handleSaveToProject = useCallback(async () => {
    if (saving) return
    const capturedSession = useWorkbenchStore.getState().projectSession
    if (!capturedSession) { pushToast({ kind: 'warning', title: '尚未连接本地项目会话', detail: '请先打开或初始化本地项目后，再将情绪板存入项目成果库。' }); return }
    const saveFn = window.workbenchApi?.workspace?.saveDataUrlAsset
    if (!saveFn) { pushToast({ kind: 'warning', title: '当前运行环境不支持写入本地项目库', detail: '可先点击左侧「下载高清 1080P 情绪板 (.png)」保存至本地磁盘。' }); return }
    const dataUrl = extractCanvasDataUrl()
    if (!dataUrl) return

    const fileName = `CMF情绪板_${sanitizeFileSegment(spaceName)}.png`
    setSaving(true)
    try {
      const res = await saveFn({ dataUrl, fileName, kind: 'moodboard' })
      if (useWorkbenchStore.getState().projectSession !== capturedSession) return
      await refreshProjectSnapshot()
      if (useWorkbenchStore.getState().projectSession !== capturedSession) return
      setLastSavedFileName(res?.fileName || fileName)
      pushToast({ kind: 'success', title: 'CMF 情绪板已存入项目成果库', detail: `${res?.fileName || fileName} 已自动同步至项目效果图与可编辑 PPTX / 客户交付中心，可直接勾选汇报！` })
    } catch (err) {
      if (useWorkbenchStore.getState().projectSession !== capturedSession) return
      pushToast({ kind: 'error', title: '存入项目成果库失败', detail: err instanceof Error ? err.message : String(err) })
    } finally {
      if (useWorkbenchStore.getState().projectSession === capturedSession) setSaving(false)
    }
  }, [extractCanvasDataUrl, pushToast, refreshProjectSnapshot, saving, spaceName])

  // Strict Rules of Hooks: Early return ONLY after ALL hooks are declared
  if (!isOpen) return null

  const activeSwatch = swatches[activeSwatchIdx] ?? swatches[0]
  const activeRal = ralChips[activeRalIdx] ?? ralChips[0]
  const hasProject = Boolean(projectSession)

  const renderPresetButtons = (compact = false) =>
    MOODBOARD_PRESETS.map((preset) => (
      <button
        key={preset.id} type="button" onClick={() => applyPreset(preset)}
        className={`${compact ? 'px-2 py-1 rounded-[7px]' : 'px-2.5 py-1.5 rounded-[8px] whitespace-nowrap transition-colors'} text-[11px] font-medium cursor-pointer`}
        style={pillStyle(activePresetId === preset.id, 'var(--bg-elevated)', 'var(--border-default)')}
      >{preset.label}</button>
    ))

  return (
    <div className="fixed inset-0 z-[61] flex items-center justify-center bg-black/65 backdrop-blur-md p-4" onClick={(e) => { if (e.target === e.currentTarget) handleClose() }}>
      <div
        role="dialog" aria-modal="true" aria-label="空间物料情绪板工坊"
        className="apple-modal-panel w-full max-w-[1380px] h-[90vh] max-h-[860px] flex flex-col overflow-hidden rounded-2xl border"
        style={{ borderColor: 'var(--border-strong)', color: 'var(--text-primary)' }}
      >
        {/* Top Studio Header Bar */}
        <div className="h-14 shrink-0 px-4 flex items-center justify-between gap-3" style={{ background: 'var(--bg-surface)', borderBottom: '1px solid var(--border-default)' }}>
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-[10px] shrink-0 flex items-center justify-center" style={{ background: 'var(--accent-brass-soft)', border: '1px solid var(--accent-brass-border)', color: 'var(--accent-brass)' }}>
              <SwatchBook className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="text-[13.5px] font-semibold leading-tight truncate">空间物料情绪板工坊 · CMF Moodboard Studio</div>
              <div className="text-[10.5px] truncate" style={{ color: 'var(--text-muted)' }}>1920×1080 建筑汇报级选样签字板 · 自动同步工作室白标落款与 48 套 CMF / RAL 库</div>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <div className="hidden lg:flex items-center gap-1">{renderPresetButtons()}</div>
            <div className="wb-seg-track flex items-center gap-0.5 p-[3px] rounded-[9px]">
              {([['obsidian', Moon, '黑曜石画廊 Obsidian'], ['ivory', Sun, '象牙纸本 Ivory']] as const).map(([id, Icon, label]) => (
                <button
                  key={id} type="button" onClick={() => setBoardTheme(id)}
                  className={`px-2 py-1 rounded-[6px] text-[11px] font-medium flex items-center gap-1 cursor-pointer transition-colors ${boardTheme === id ? 'wb-btn-primary' : ''}`}
                  style={boardTheme === id ? undefined : { color: 'var(--text-secondary)' }}
                ><Icon className="w-3 h-3" /><span>{label}</span></button>
              ))}
            </div>
            <button type="button" onClick={handleClose} aria-label="关闭情绪板工坊" className="wb-btn-secondary p-1.5 rounded-[8px] cursor-pointer"><X className="w-4 h-4" /></button>
          </div>
        </div>

        {/* Two-Column Studio Workspace */}
        <div className="flex-1 min-h-0 flex overflow-hidden">
          <aside className="w-[390px] shrink-0 overflow-y-auto p-3.5 space-y-4" style={{ background: 'var(--bg-base)', borderRight: '1px solid var(--border-default)' }}>
            <div className="flex lg:hidden items-center gap-1.5 flex-wrap">{renderPresetButtons(true)}</div>

            {/* Section 1: 基础版头 */}
            <SectionBox
              icon={<PenLine className="w-3.5 h-3.5" style={{ color: 'var(--accent-brass)' }} />}
              title="基础版头与签字栏"
              right={(sopState?.brief || activeStyleBible) && (
                <button type="button" onClick={handleSyncFromProjectBrief} className="px-2 py-0.5 rounded-[6px] text-[10.5px] font-medium flex items-center gap-1 cursor-pointer transition-colors" style={pillStyle(true)}>
                  <Wand2 className="w-3 h-3" /><span>同步项目任务书</span>
                </button>
              )}
            >
              {([
                ['空间名称 / 版头主标题', spaceName, setSpaceName, '例如：客餐厅 · 轻法式温柔静谧', 'text-[12px]'],
                ['副标题 / 材质风格综述', subtitle, setSubtitle, '例如：暖橡鱼骨拼 · 爵士白大理石 · 拉丝香槟铜', 'text-[11.5px]'],
                ['灯光色温与氛围备注', lightingNote, setLightingNote, '例如：3000K 暖白主光 · 2700K 镜前/柜内灯带 · Ra≥95', 'text-[11.5px]']
              ] as const).map(([label, val, setter, ph, sz]) => (
                <div key={label} className="space-y-1">
                  <label className="block text-[10.5px]" style={{ color: 'var(--text-secondary)' }}>{label}</label>
                  <input type="text" value={val} onChange={(e) => setter(e.target.value)} placeholder={ph} className={`apple-input w-full px-2.5 py-1.5 rounded-[8px] ${sz}`} />
                </div>
              ))}
              <div className="pt-2 flex items-center justify-between gap-2" style={{ borderTop: '1px solid var(--border-subtle)' }}>
                <label className="flex items-center gap-2 text-[11.5px] cursor-pointer select-none">
                  <input type="checkbox" checked={showClientSignOff} onChange={(e) => setShowClientSignOff(e.target.checked)} className="rounded cursor-pointer" style={{ accentColor: 'var(--accent-brass)' }} />
                  <span>显示业主选样签字栏</span>
                </label>
                <span className="text-[10px] px-2 py-0.5 rounded-full truncate max-w-[165px]" style={{ background: 'var(--bg-surface)', color: 'var(--text-muted)', border: '1px solid var(--border-subtle)' }} title={`当前白标工作室：${brandProfile.studioName} / ${brandProfile.leadDesigner}`}>
                  白标：{truncateText(brandProfile.studioName, 18)}
                </span>
              </div>
            </SectionBox>

            {/* Section 2: 主视觉效果图 */}
            <SectionBox
              icon={<ImageIcon className="w-3.5 h-3.5" style={{ color: 'var(--accent-brass)' }} />}
              title="主视觉效果图 (Hero Render)"
              right={(
                <div className="flex items-center gap-1.5">
                  <button type="button" onClick={() => heroUploadRef.current?.click()} className="wb-btn-secondary px-2 py-1 rounded-[7px] text-[10.5px] flex items-center gap-1 cursor-pointer">
                    <Upload className="w-3 h-3" /><span>上传本地图</span>
                  </button>
                  {heroImageUrl && (
                    <button type="button" onClick={() => { setHeroImageUrl(''); setHeroImageLabel('') }} title="恢复建筑留白氛围底图" className="wb-btn-secondary p-1 rounded-[7px] cursor-pointer"><RotateCcw className="w-3 h-3" /></button>
                  )}
                </div>
              )}
            >
              <input ref={heroUploadRef} type="file" accept="image/png,image/jpeg,image/webp" onChange={handleHeroFileChange} className="hidden" />
              {projectRenders.length > 0 ? (
                <div className="flex items-center gap-2 overflow-x-auto pb-1">
                  {projectRenders.map((asset) => {
                    const selected = heroImageUrl === asset.previewUrl, cleanTitle = asset.name.replace(/\.[^.]+$/, '')
                    return (
                      <button
                        key={asset.id} type="button" onClick={() => { setHeroImageUrl(asset.previewUrl || ''); setHeroImageLabel(cleanTitle) }}
                        className="relative shrink-0 w-[96px] rounded-[9px] overflow-hidden text-left cursor-pointer transition-colors"
                        style={{ background: 'var(--bg-surface)', border: `1.5px solid ${selected ? 'var(--accent-brass)' : 'var(--border-default)'}` }}
                      >
                        <div className="w-full h-[54px] overflow-hidden"><img src={asset.previewUrl} alt={cleanTitle} className="w-full h-full object-cover" /></div>
                        <div className="px-1.5 py-1 text-[10px] truncate" style={{ color: selected ? 'var(--accent-brass)' : 'var(--text-secondary)' }}>{cleanTitle}</div>
                        {selected && <span className="wb-btn-primary absolute top-1 right-1 w-4 h-4 rounded-full flex items-center justify-center"><Check className="w-2.5 h-2.5" /></span>}
                      </button>
                    )
                  })}
                </div>
              ) : (
                <div className="rounded-[9px] px-2.5 py-2 text-[11px] leading-relaxed" style={{ background: 'var(--bg-surface)', color: 'var(--text-muted)', border: '1px dashed var(--border-default)' }}>
                  当前项目尚无实景效果图；可点击上方「上传本地图」导入，或直接使用画布内置的建筑留白氛围版式。
                </div>
              )}
            </SectionBox>

            {/* Section 3: 4 张核心材质色卡 (CMF) */}
            <SectionBox
              icon={<Layers className="w-3.5 h-3.5" style={{ color: 'var(--accent-brass)' }} />}
              title="4 张核心材质色卡 (CMF)"
              right={<span className="text-[10.5px]" style={{ color: 'var(--text-muted)' }}>点击卡片切换编辑</span>}
            >
              <div className="grid grid-cols-2 gap-2">
                {swatches.map((sw, idx) => (
                  <button key={sw.id} type="button" onClick={() => setActiveSwatchIdx(idx)} className="p-2 rounded-[9px] text-left flex items-center gap-2 cursor-pointer transition-colors" style={pillStyle(activeSwatchIdx === idx, 'var(--bg-surface)')}>
                    <div className="w-9 h-9 rounded-[7px] shrink-0 overflow-hidden relative" style={{ background: sw.colorHex, border: '1px solid var(--border-default)' }}>
                      {sw.imageUrl && <img src={sw.imageUrl} alt={sw.name} className="w-full h-full object-cover" />}
                      <span className="absolute bottom-0 right-0 text-[8.5px] font-mono px-1 rounded-tl" style={{ background: 'rgba(13, 14, 18, 0.75)', color: '#f5f2eb' }}>0{idx + 1}</span>
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="text-[11px] font-semibold truncate" style={{ color: 'var(--text-primary)' }}>{sw.name}</div>
                      <div className="text-[9.5px] truncate" style={{ color: 'var(--text-muted)' }}>{sw.brandModel}</div>
                    </div>
                  </button>
                ))}
              </div>

              {activeSwatch && (
                <div className="rounded-[10px] p-2.5 space-y-2" style={{ background: 'var(--bg-surface)', border: '1px solid var(--border-default)' }}>
                  <div className="flex items-center justify-between gap-1.5">
                    <span className="text-[11px] font-semibold" style={{ color: 'var(--accent-brass)' }}>正在编辑样块 0{activeSwatchIdx + 1}</span>
                    <div className="flex items-center gap-1">
                      <button type="button" onClick={() => setCmfPickerOpen((v) => !v)} className="px-2 py-1 rounded-[6px] text-[10.5px] font-medium cursor-pointer" style={{ ...pillStyle(cmfPickerOpen, 'var(--bg-elevated)', 'var(--border-default)'), color: cmfPickerOpen ? 'var(--accent-brass)' : 'var(--text-primary)' }}>
                        48 材质库速选
                      </button>
                      <button type="button" onClick={() => swatchUploadRef.current?.click()} title="上传真实材料样块照片" className="wb-btn-secondary px-2 py-1 rounded-[6px] text-[10.5px] flex items-center gap-1 cursor-pointer">
                        <Upload className="w-3 h-3" /><span>实拍</span>
                      </button>
                      {activeSwatch.imageUrl && (
                        <button type="button" onClick={() => updateSwatch(activeSwatchIdx, { imageUrl: undefined })} title="清除样块实拍，恢复程序化肌理" className="wb-btn-secondary p-1 rounded-[6px] cursor-pointer"><RotateCcw className="w-3 h-3" /></button>
                      )}
                    </div>
                  </div>
                  <input ref={swatchUploadRef} type="file" accept="image/png,image/jpeg,image/webp" onChange={handleSwatchFileChange} className="hidden" />

                  {cmfPickerOpen && (
                    <PickerDrawer search={cmfSearch} onSearch={setCmfSearch} placeholder="搜索 48 种 CMF 材质（如橡木、洞石、微水泥…）" categories={MATERIAL_CATEGORIES} activeCat={cmfCategory} onCat={setCmfCategory} gridClass="max-h-[170px] grid-cols-2">
                      {filteredCmfMaterials.map((mat) => (
                        <button key={mat.id} type="button" onClick={() => applyCatalogMaterialToActiveSwatch(mat)} className="p-1.5 rounded-[7px] text-left flex items-center gap-2 cursor-pointer transition-colors" style={{ background: activeSwatch.catalogId === mat.id ? 'var(--accent-brass-soft)' : 'var(--bg-elevated)', border: `1px solid ${activeSwatch.catalogId === mat.id ? 'var(--accent-brass-border)' : 'var(--border-subtle)'}` }}>
                          <span className="w-5 h-5 rounded-[5px] shrink-0" style={{ background: mat.baseColor, border: '1px solid var(--border-default)' }} />
                          <div className="min-w-0 flex-1">
                            <div className="text-[10.5px] font-medium truncate">{mat.nameZh}</div>
                            <div className="text-[9px] truncate" style={{ color: 'var(--text-muted)' }}>{mat.unitPriceCny ? `¥${mat.unitPriceCny}/㎡` : mat.category}</div>
                          </div>
                        </button>
                      ))}
                    </PickerDrawer>
                  )}

                  <div className="space-y-1.5">
                    {([
                      ['name', activeSwatch.name, '材质名称（如：鱼骨拼实木复合地板）', 'text-[11.5px]'],
                      ['brandModel', activeSwatch.brandModel, '品牌 / 型号（如：圣象 / 原木暖橡 F-08）', 'text-[11px]'],
                      ['spec', activeSwatch.spec, '规格工艺 / 订货周期（如：15mm · 哑光拉丝 · 15 天）', 'text-[11px]']
                    ] as const).map(([key, val, ph, sz]) => (
                      <input key={key} type="text" value={val} onChange={(e) => updateSwatch(activeSwatchIdx, { [key]: e.target.value })} placeholder={ph} className={`apple-input w-full px-2.5 py-1.5 rounded-[7px] ${sz}`} />
                    ))}
                    <div className="flex items-center gap-2 pt-0.5">
                      <label className="flex items-center gap-1.5 px-2 py-1 rounded-[7px] text-[10.5px] cursor-pointer shrink-0" style={{ background: 'var(--bg-base)', border: '1px solid var(--border-default)' }}>
                        <input type="color" value={activeSwatch.colorHex} onChange={(e) => updateSwatch(activeSwatchIdx, { colorHex: e.target.value })} className="w-4 h-4 rounded cursor-pointer border-0 bg-transparent p-0" />
                        <span className="font-mono text-[10.5px]">{activeSwatch.colorHex.toUpperCase()}</span>
                      </label>
                      <select value={activeSwatch.textureKind} onChange={(e) => updateSwatch(activeSwatchIdx, { textureKind: e.target.value as SwatchTextureKind })} className="apple-input flex-1 px-2 py-1 rounded-[7px] text-[11px]">
                        {TEXTURE_KIND_LABELS.map((t) => <option key={t.id} value={t.id}>肌理：{t.label}</option>)}
                      </select>
                    </div>
                  </div>
                </div>
              )}
            </SectionBox>

            {/* Section 4: 4 枚主色调色芯片 (RAL 48) */}
            <SectionBox
              icon={<Palette className="w-3.5 h-3.5" style={{ color: 'var(--accent-brass)' }} />}
              title="4 枚主色调色芯片 (RAL 48 色库)"
              right={<button type="button" onClick={() => setRalPickerOpen((v) => !v)} className="px-2 py-0.5 rounded-[6px] text-[10.5px] font-medium cursor-pointer" style={pillStyle(ralPickerOpen, 'var(--bg-surface)', 'var(--border-default)')}>{ralPickerOpen ? '收起色库' : '挑选 RAL 色卡'}</button>}
            >
              <div className="grid grid-cols-4 gap-1.5">
                {ralChips.map((chip, idx) => (
                  <button key={`${chip.code}-${idx}`} type="button" onClick={() => setActiveRalIdx(idx)} className="rounded-[8px] overflow-hidden text-left cursor-pointer transition-colors" style={{ background: 'var(--bg-surface)', border: `1.5px solid ${activeRalIdx === idx ? 'var(--accent-brass)' : 'var(--border-default)'}` }}>
                    <div className="h-7 w-full" style={{ background: chip.hex, borderBottom: '1px solid var(--border-subtle)' }} />
                    <div className="px-1.5 py-1">
                      <div className="text-[9.5px] font-mono font-semibold truncate">{chip.code}</div>
                      <div className="text-[9.5px] truncate" style={{ color: 'var(--text-muted)' }}>{chip.nameZh}</div>
                    </div>
                  </button>
                ))}
              </div>

              {activeRal && (
                <div className="flex items-center gap-1.5">
                  <label className="flex items-center gap-1 px-2 py-1 rounded-[7px] cursor-pointer shrink-0" style={{ background: 'var(--bg-base)', border: '1px solid var(--border-default)' }} title="自定义色号 Hex">
                    <input type="color" value={activeRal.hex} onChange={(e) => updateRalChip(activeRalIdx, { hex: e.target.value })} className="w-4 h-4 rounded cursor-pointer border-0 bg-transparent p-0" />
                  </label>
                  <input type="text" value={activeRal.code} onChange={(e) => updateRalChip(activeRalIdx, { code: e.target.value })} placeholder="RAL 9010" className="apple-input w-[96px] px-2 py-1 rounded-[7px] text-[11px] font-mono" />
                  <input type="text" value={activeRal.nameZh} onChange={(e) => updateRalChip(activeRalIdx, { nameZh: e.target.value })} placeholder="色号中文名称" className="apple-input flex-1 min-w-0 px-2 py-1 rounded-[7px] text-[11px]" />
                </div>
              )}

              {ralPickerOpen && (
                <PickerDrawer search={ralSearch} onSearch={setRalSearch} placeholder="搜索 RAL 编号、奶油白、暖灰、陶土、森绿…" categories={RAL_GROUPS} activeCat={ralGroup} onCat={setRalGroup} gridClass="max-h-[168px] grid-cols-3">
                  {filteredRalColors.map((ral) => (
                    <button key={ral.code} type="button" title={`${ral.code} ${ral.nameZh} · ${ral.usage}`} onClick={() => applyRalColorToActiveChip(ral)} className="rounded-[7px] overflow-hidden text-left cursor-pointer transition-colors" style={{ background: 'var(--bg-elevated)', border: `1px solid ${activeRal?.code === ral.code ? 'var(--accent-brass)' : 'var(--border-subtle)'}` }}>
                      <div className="h-5 w-full" style={{ background: ral.hex, borderBottom: '1px solid var(--border-subtle)' }} />
                      <div className="px-1.5 py-1">
                        <div className="text-[9.5px] font-mono font-semibold truncate">{ral.code}</div>
                        <div className="text-[9.5px] truncate" style={{ color: 'var(--text-secondary)' }}>{ral.nameZh}</div>
                      </div>
                    </button>
                  ))}
                </PickerDrawer>
              )}
            </SectionBox>
          </aside>

          {/* Right Live 16:9 Canvas Preview & Export Column */}
          <div className="flex-1 min-w-0 flex flex-col overflow-hidden" style={{ background: 'var(--bg-canvas)' }}>
            <div className="h-10 shrink-0 px-5 flex items-center justify-between gap-2 text-[11px]" style={{ background: 'var(--bg-elevated)', borderBottom: '1px solid var(--border-subtle)', color: 'var(--text-secondary)' }}>
              <div className="flex items-center gap-2 min-w-0">
                <span className="w-2 h-2 rounded-full shrink-0" style={{ background: rendering ? 'var(--accent-brass)' : '#10b981' }} />
                <span className="truncate">实时 16:9 汇报级画幅预览 · 1920 × 1080 px（{boardTheme === 'obsidian' ? '黑曜石画廊 Obsidian' : '象牙纸本 Ivory'}）</span>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {lastSavedFileName && <span className="px-2 py-0.5 rounded-full text-[10px] truncate max-w-[220px]" style={pillStyle(true)}>已入库：{truncateText(lastSavedFileName, 28)}</span>}
                <span style={{ color: 'var(--text-muted)' }}>主案：{brandProfile.leadDesigner}</span>
              </div>
            </div>

            <div className="flex-1 min-h-0 flex items-center justify-center p-5 overflow-hidden">
              <canvas ref={canvasRef} width={CANVAS_W} height={CANVAS_H} className="max-w-full max-h-full w-auto h-auto aspect-video object-contain rounded-xl shadow-2xl border" style={{ borderColor: 'var(--border-strong)' }} />
            </div>

            <div className="shrink-0 px-5 py-3 flex items-center justify-between gap-3 flex-wrap" style={{ background: 'var(--bg-elevated)', borderTop: '1px solid var(--border-default)' }}>
              <div className="text-[11px] min-w-0" style={{ color: 'var(--text-secondary)' }}>
                <span className="font-medium" style={{ color: 'var(--text-primary)' }}>{projectName || '当前工作区'}</span>
                <span className="mx-1.5 opacity-50">·</span><span>4 材质样块 + 4 RAL 色卡</span>
                <span className="mx-1.5 opacity-50">·</span><span>{showClientSignOff ? '含业主选样签字栏' : '纯展示版'}</span>
              </div>
              <div className="flex items-center gap-2.5 shrink-0">
                <button type="button" onClick={handleDownloadPng} className="wb-btn-secondary px-3.5 py-2 rounded-[10px] text-[12px] font-medium flex items-center gap-1.5 cursor-pointer">
                  <Download className="w-3.5 h-3.5" /><span>下载高清 1080P 情绪板 (.png)</span>
                </button>
                <button
                  type="button" disabled={saving || !hasProject} onClick={handleSaveToProject}
                  title={hasProject ? '保存高清情绪板至当前项目成果库，自动同步进 PPTX 与客户交付中心' : '请先打开或初始化本地项目后再存入项目成果库'}
                  className="wb-btn-primary px-4 py-2 rounded-[10px] text-[12px] flex items-center gap-1.5 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
                  <span>{saving ? '正在存入项目成果库…' : '✦ 存入项目成果库（同步进 PPTX / 交付中心）'}</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}

export default MoodboardStudioModal
