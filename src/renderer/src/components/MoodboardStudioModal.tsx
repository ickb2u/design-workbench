import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  Check,
  Download,
  Image as ImageIcon,
  Layers,
  Loader2,
  Moon,
  Palette,
  PenLine,
  RotateCcw,
  Search,
  Sparkles,
  Sun,
  SwatchBook,
  Upload,
  Wand2,
  X
} from 'lucide-react'
import {
  CC0_PBR_MATERIALS,
  type MaterialCategory,
  type PbrMaterialSpec
} from '../../../shared/assets/pbrMaterialCatalog'
import {
  RAL_ARCHITECTURAL_COLORS,
  type RalColorGroup,
  type RalColorSpec
} from '../../../shared/assets/ralColorCatalog'
import { STYLE_BIBLE_PRESETS } from '../../../shared/assets/fixtureStyleCatalog'
import {
  DEFAULT_STUDIO_BRAND,
  type StudioBrandProfile
} from '../../../shared/sop/studioToolkitTypes'
import { useWorkbenchStore } from '../store/useWorkbenchStore'

// ============================================================================
// Types & Constants
// ============================================================================

export type MoodboardTheme = 'obsidian' | 'ivory'

export type SwatchTextureKind =
  | 'wood'
  | 'stone'
  | 'plaster'
  | 'fabric'
  | 'metal'
  | 'glass'
  | 'terrazzo'
  | 'cabinet'

export interface MoodboardSwatchSlot {
  id: string
  name: string
  brandModel: string
  spec: string
  colorHex: string
  textureKind: SwatchTextureKind
  catalogId?: string
  imageUrl?: string
}

export interface MoodboardRalChip {
  code: string
  nameZh: string
  hex: string
  usage?: string
}

interface MoodboardPreset {
  id: string
  label: string
  theme: MoodboardTheme
  spaceName: string
  subtitle: string
  lightingNote: string
  swatches: [MoodboardSwatchSlot, MoodboardSwatchSlot, MoodboardSwatchSlot, MoodboardSwatchSlot]
  ralChips: [MoodboardRalChip, MoodboardRalChip, MoodboardRalChip, MoodboardRalChip]
}

export interface MoodboardStudioModalProps {
  open?: boolean
  onClose?: () => void
}

const CANVAS_W = 1920
const CANVAS_H = 1080
const MAX_UPLOAD_BYTES = 15 * 1024 * 1024
const FONT_STACK = '"PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", -apple-system, sans-serif'
const FONT_MONO = '"SF Mono", "JetBrains Mono", ui-monospace, monospace'

const MATERIAL_CATEGORIES: Array<'全部' | MaterialCategory> = [
  '全部',
  '木饰面与地板',
  '石材与岩板',
  '墙面与微水泥',
  '布艺与皮革',
  '金属与玻璃',
  '定制柜体与门板',
  '庭院户外'
]

const RAL_GROUPS: Array<'全部' | RalColorGroup> = [
  '全部',
  '白与暖奶油',
  '高级灰与炭黑',
  '原木咖与陶土',
  '森绿与静谧蓝',
  '点缀与金属漆'
]

const TEXTURE_KIND_LABELS: Array<{ id: SwatchTextureKind; label: string }> = [
  { id: 'wood', label: '木纹实木' },
  { id: 'stone', label: '奢石大理石' },
  { id: 'plaster', label: '微水泥艺术漆' },
  { id: 'fabric', label: '织物皮革' },
  { id: 'metal', label: '拉丝金属' },
  { id: 'glass', label: '长虹压花玻' },
  { id: 'terrazzo', label: '水磨石颗粒' },
  { id: 'cabinet', label: '肤感哑光漆' }
]

function inferTextureKind(mat: PbrMaterialSpec): SwatchTextureKind {
  if (mat.id.includes('terrazzo') || mat.id.includes('pebble') || mat.id.includes('gravel')) {
    return 'terrazzo'
  }
  if (mat.id.startsWith('glass-') || mat.id.includes('tea-glass')) {
    return 'glass'
  }
  if (mat.metalness >= 0.4 || mat.id.startsWith('metal-')) {
    return 'metal'
  }
  switch (mat.category) {
    case '木饰面与地板':
      return 'wood'
    case '石材与岩板':
    case '庭院户外':
      return 'stone'
    case '墙面与微水泥':
      return mat.id.includes('leather') ? 'fabric' : 'plaster'
    case '布艺与皮革':
      return 'fabric'
    case '金属与玻璃':
      return 'metal'
    case '定制柜体与门板':
      return mat.id.includes('cane') ? 'fabric' : mat.id.includes('sintered') ? 'stone' : 'cabinet'
    default:
      return 'plaster'
  }
}

function findRal(code: string, fallback: MoodboardRalChip): MoodboardRalChip {
  const hit = RAL_ARCHITECTURAL_COLORS.find((r) => r.code === code)
  if (!hit) return fallback
  return { code: hit.code, nameZh: hit.nameZh, hex: hit.hex, usage: hit.usage }
}

function findMaterialColor(id: string, fallbackHex: string): string {
  return CC0_PBR_MATERIALS.find((m) => m.id === id)?.baseColor ?? fallbackHex
}

const MOODBOARD_PRESETS: MoodboardPreset[] = [
  {
    id: 'preset-light-french',
    label: '轻法式客餐厅',
    theme: 'ivory',
    spaceName: '客餐厅 · 轻法式温柔静谧',
    subtitle: '法式 PU 雕花护墙 · 暖橡鱼骨拼 · 爵士白大理石 · 拉丝香槟铜',
    lightingNote: '3000K 暖白主光 · 2700K 镜前/柜内灯带 · Ra≥95 无频闪',
    swatches: [
      {
        id: 'sw-1',
        name: '暖橡木人字拼地板',
        brandModel: '圣象 / 原木暖橡 F-08',
        spec: '15mm · 哑光拉丝 · 订货周期 15 天',
        colorHex: findMaterialColor('wood-warm-oak-chevron', '#C5A680'),
        textureKind: 'wood',
        catalogId: 'wood-warm-oak-chevron'
      },
      {
        id: 'sw-2',
        name: '法式 PU 雕花石膏护墙',
        brandModel: '立邦蛋壳光 + PU 线脚 M-12',
        spec: '哑光防污罩面 · 现场拼装周期 7 天',
        colorHex: findMaterialColor('wall-french-molding', '#F2EFE9'),
        textureKind: 'plaster',
        catalogId: 'wall-french-molding'
      },
      {
        id: 'sw-3',
        name: '鱼肚白 / 爵士白大理石',
        brandModel: '意大利卡拉卡塔 · 柔光大板',
        spec: '20mm · 1600×2800mm · 周期 20 天',
        colorHex: findMaterialColor('stone-calacatta-white', '#EFECE6'),
        textureKind: 'stone',
        catalogId: 'stone-calacatta-white'
      },
      {
        id: 'sw-4',
        name: '拉丝香槟古铜收口条',
        brandModel: '304 真空镀钛 / 拉丝香槟金',
        spec: '3mm 极窄收口 · 抗指纹工艺 · 10 天',
        colorHex: findMaterialColor('metal-champagne-bronze', '#B7AA88'),
        textureKind: 'metal',
        catalogId: 'metal-champagne-bronze'
      }
    ],
    ralChips: [
      findRal('RAL 9001', { code: 'RAL 9001', nameZh: '法式奶油白', hex: '#EFE9DB' }),
      findRal('RAL 1013', { code: 'RAL 1013', nameZh: '珍珠贝壳白', hex: '#E6DFCE' }),
      findRal('RAL 7044', { code: 'RAL 7044', nameZh: '丝绸暖灰', hex: '#BDBAB0' }),
      findRal('RAL 1036', { code: 'RAL 1036', nameZh: '香槟珠光金', hex: '#947B4F' })
    ]
  },
  {
    id: 'preset-italian-bedroom',
    label: '意式静奢主卧',
    theme: 'obsidian',
    spaceName: '主卧套房 · 意式静奢暗调松弛',
    subtitle: '烟熏直纹橡木 · 竖纹哑光皮革硬包 · 暖棕鞍革 · 茶玻背光展示柜',
    lightingNote: '2700K 床头雪花石壁灯 · 衣柜/踢脚感应微光 · 全域防眩 UGR<16',
    swatches: [
      {
        id: 'sw-1',
        name: '烟熏深灰直纹橡木',
        brandModel: '科定 KD / 烟熏橡木 K-6188',
        spec: '3.6mm 天然木皮 · 开放哑光漆 · 12 天',
        colorHex: findMaterialColor('wood-smoked-oak', '#4A3C31'),
        textureKind: 'wood',
        catalogId: 'wood-smoked-oak'
      },
      {
        id: 'sw-2',
        name: '竖纹哑光皮革硬包护墙',
        brandModel: '纳帕超纤哑光皮 · 45mm 模数',
        spec: '阻燃高弹基座 · 定制加工周期 18 天',
        colorHex: findMaterialColor('wall-fluted-leather-panel', '#3C3936'),
        textureKind: 'fabric',
        catalogId: 'wall-fluted-leather-panel'
      },
      {
        id: 'sw-3',
        name: '暖棕鞍革头层牛皮',
        brandModel: '意大利半苯胺鞍革 S-04',
        spec: '1.8mm 厚度 · 植鞣环保 · 周期 25 天',
        colorHex: findMaterialColor('fabric-taupe-leather', '#7A5B47'),
        textureKind: 'fabric',
        catalogId: 'fabric-taupe-leather'
      },
      {
        id: 'sw-4',
        name: '茶色铝框玻璃背光展示门',
        brandModel: '极窄 18mm 黑钛铝框 + 5mm 茶玻',
        spec: '内置 3000K 隐藏层板灯 · 周期 20 天',
        colorHex: findMaterialColor('cab-tea-glass-display', '#4E433A'),
        textureKind: 'glass',
        catalogId: 'cab-tea-glass-display'
      }
    ],
    ralChips: [
      findRal('RAL 7021', { code: 'RAL 7021', nameZh: '黑灰曜石', hex: '#2E3235' }),
      findRal('RAL 7006', { code: 'RAL 7006', nameZh: '卡其暖褐', hex: '#766A5E' }),
      findRal('RAL 1019', { code: 'RAL 1019', nameZh: '大象灰米', hex: '#A39682' }),
      findRal('RAL 5008', { code: 'RAL 5008', nameZh: '暮色深灰蓝', hex: '#2C3843' })
    ]
  },
  {
    id: 'preset-wabi-tea',
    label: '原木侘寂茶室',
    theme: 'ivory',
    spaceName: '茶室静区 · 原木侘寂自然光影',
    subtitle: '手工稻草泥微水泥 · 罗马米黄洞石 · 原生白橡木 · 透气藤编门板',
    lightingNote: '2700K 宣纸云朵漫射暖光 · 低位洗墙灯槽 · 保留自然天光过渡',
    swatches: [
      {
        id: 'sw-1',
        name: '侘寂稻草泥夯土肌理',
        brandModel: '天然矿物夯土浆 · 手工批刮 3 遍',
        spec: '防潮哑光罩面 · 现场施工周期 10 天',
        colorHex: findMaterialColor('wall-wabi-straw-clay', '#C8B9A4'),
        textureKind: 'plaster',
        catalogId: 'wall-wabi-straw-clay'
      },
      {
        id: 'sw-2',
        name: '罗马米黄洞石',
        brandModel: '意大利直纹洞石 · 保留自然孔洞',
        spec: '20mm 哑光面 · 干挂工艺 · 周期 20 天',
        colorHex: findMaterialColor('stone-roman-travertine', '#D9CEBC'),
        textureKind: 'stone',
        catalogId: 'stone-roman-travertine'
      },
      {
        id: 'sw-3',
        name: '原木浅橡木饰面',
        brandModel: '北美 FAS 级白橡木 · 植物木蜡油',
        spec: '18mm 实木直拼 · 订货周期 15 天',
        colorHex: findMaterialColor('wood-natural-oak', '#B89B78'),
        textureKind: 'wood',
        catalogId: 'wood-natural-oak'
      },
      {
        id: 'sw-4',
        name: '天然藤编透气柜门',
        brandModel: '印尼八角天然藤网 + 白橡实木框',
        spec: '防霉定型工艺 · 定制周期 18 天',
        colorHex: findMaterialColor('cab-woven-cane-door', '#CBB189'),
        textureKind: 'fabric',
        catalogId: 'cab-woven-cane-door'
      }
    ],
    ralChips: [
      findRal('RAL 9010', { code: 'RAL 9010', nameZh: '经典纯白', hex: '#F1ECE1' }),
      findRal('RAL 1001', { code: 'RAL 1001', nameZh: '暖沙米色', hex: '#D0B995' }),
      findRal('RAL 8025', { code: 'RAL 8025', nameZh: '浅焙奶茶棕', hex: '#755C48' }),
      findRal('RAL 6003', { code: 'RAL 6003', nameZh: '橄榄灰绿', hex: '#50563F' })
    ]
  }
]

// ============================================================================
// Pure Canvas 2D Helpers & Procedural CMF Texture Engine
// ============================================================================

function mulberry32(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a |= 0
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function hexToRgb(hex: string): [number, number, number] {
  const clean = (hex || '#888888').replace('#', '').trim()
  if (/^[0-9a-fA-F]{3}$/.test(clean)) {
    return [
      parseInt(clean[0] + clean[0], 16),
      parseInt(clean[1] + clean[1], 16),
      parseInt(clean[2] + clean[2], 16)
    ]
  }
  if (/^[0-9a-fA-F]{6}$/.test(clean)) {
    return [
      parseInt(clean.slice(0, 2), 16),
      parseInt(clean.slice(2, 4), 16),
      parseInt(clean.slice(4, 6), 16)
    ]
  }
  return [140, 134, 124]
}

function rgbaFromHex(hex: string, alpha: number, delta = 0): string {
  const [r, g, b] = hexToRgb(hex)
  const clamp = (v: number) => Math.max(0, Math.min(255, Math.round(v + delta)))
  return `rgba(${clamp(r)}, ${clamp(g)}, ${clamp(b)}, ${alpha})`
}

function isLightHex(hex: string): boolean {
  const [r, g, b] = hexToRgb(hex)
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255 > 0.62
}

function roundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  const radius = Math.min(r, w / 2, h / 2)
  ctx.beginPath()
  ctx.moveTo(x + radius, y)
  ctx.lineTo(x + w - radius, y)
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius)
  ctx.lineTo(x + w, y + h - radius)
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h)
  ctx.lineTo(x + radius, y + h)
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius)
  ctx.lineTo(x, y + radius)
  ctx.quadraticCurveTo(x, y, x + radius, y)
  ctx.closePath()
}

function topRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  const radius = Math.min(r, w / 2, h)
  ctx.beginPath()
  ctx.moveTo(x + radius, y)
  ctx.lineTo(x + w - radius, y)
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius)
  ctx.lineTo(x + w, y + h)
  ctx.lineTo(x, y + h)
  ctx.lineTo(x, y + radius)
  ctx.quadraticCurveTo(x, y, x + radius, y)
  ctx.closePath()
}

function drawCoverImage(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  x: number,
  y: number,
  w: number,
  h: number
): void {
  const iw = img.naturalWidth || img.width
  const ih = img.naturalHeight || img.height
  if (!iw || !ih) return
  const scale = Math.max(w / iw, h / ih)
  const sw = w / scale
  const sh = h / scale
  const sx = (iw - sw) / 2
  const sy = (ih - sh) / 2
  ctx.drawImage(img, sx, sy, sw, sh, x, y, w, h)
}

function drawContainImage(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  x: number,
  y: number,
  w: number,
  h: number
): void {
  const iw = img.naturalWidth || img.width
  const ih = img.naturalHeight || img.height
  if (!iw || !ih) return
  const scale = Math.min(w / iw, h / ih)
  const dw = iw * scale
  const dh = ih * scale
  const dx = x + (w - dw) / 2
  const dy = y + (h - dh) / 2
  ctx.drawImage(img, dx, dy, dw, dh)
}

function truncateText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  const clean = (text || '').trim()
  if (!clean) return ''
  if (ctx.measureText(clean).width <= maxWidth) return clean
  let low = 0
  let high = clean.length
  while (low < high) {
    const mid = Math.ceil((low + high) / 2)
    if (ctx.measureText(`${clean.slice(0, mid)}…`).width <= maxWidth) {
      low = mid
    } else {
      high = mid - 1
    }
  }
  return `${clean.slice(0, Math.max(1, low))}…`
}

function drawProceduralMaterialTexture(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  colorHex: string,
  kind: SwatchTextureKind,
  seed: number
): void {
  const rand = mulberry32(seed * 9301 + 49297)
  const lightBase = isLightHex(colorHex)

  ctx.save()
  ctx.beginPath()
  ctx.rect(x, y, w, h)
  ctx.clip()

  // Base tonal gradient
  const baseGrad = ctx.createLinearGradient(x, y, x + w, y + h)
  baseGrad.addColorStop(0, rgbaFromHex(colorHex, 1, 10))
  baseGrad.addColorStop(0.55, rgbaFromHex(colorHex, 1, 0))
  baseGrad.addColorStop(1, rgbaFromHex(colorHex, 1, -14))
  ctx.fillStyle = baseGrad
  ctx.fillRect(x, y, w, h)

  if (kind === 'wood') {
    // Organic wood grain bands + plank seam
    for (let i = 0; i < 42; i++) {
      const py = y + (i / 42) * h + (rand() - 0.5) * 4
      ctx.beginPath()
      ctx.moveTo(x, py)
      const cp1y = py + (rand() - 0.5) * 8
      const cp2y = py + (rand() - 0.5) * 8
      ctx.bezierCurveTo(x + w * 0.33, cp1y, x + w * 0.66, cp2y, x + w, py + (rand() - 0.5) * 5)
      ctx.strokeStyle =
        i % 3 === 0 ? rgbaFromHex(colorHex, 0.24, -44) : rgbaFromHex(colorHex, 0.16, 26)
      ctx.lineWidth = 0.8 + rand() * 1.6
      ctx.stroke()
    }
    // Subtle chevron / plank seam hints
    ctx.strokeStyle = rgbaFromHex(colorHex, 0.28, -56)
    ctx.lineWidth = 1
    ctx.beginPath()
    ctx.moveTo(x + w * 0.48, y)
    ctx.lineTo(x + w * 0.52, y + h)
    ctx.stroke()
  } else if (kind === 'stone') {
    // Mineral cloud washes
    for (let i = 0; i < 8; i++) {
      const cx = x + rand() * w
      const cy = y + rand() * h
      const r = 36 + rand() * 75
      const rad = ctx.createRadialGradient(cx, cy, 4, cx, cy, r)
      rad.addColorStop(0, rgbaFromHex(colorHex, 0.16, lightBase ? -28 : 30))
      rad.addColorStop(1, rgbaFromHex(colorHex, 0, 0))
      ctx.fillStyle = rad
      ctx.fillRect(x, y, w, h)
    }
    // Organic veined marble / travertine lines
    for (let v = 0; v < 5; v++) {
      ctx.beginPath()
      let vx = x - 12
      let vy = y + rand() * h
      ctx.moveTo(vx, vy)
      const steps = 6
      for (let s = 1; s <= steps; s++) {
        vx = x + (s / steps) * (w + 24)
        vy += (rand() - 0.45) * 24
        ctx.lineTo(vx, vy)
      }
      ctx.strokeStyle =
        v % 2 === 0
          ? rgbaFromHex(colorHex, lightBase ? 0.28 : 0.34, lightBase ? -62 : 95)
          : rgbaFromHex(colorHex, 0.2, lightBase ? -35 : 55)
      ctx.lineWidth = v === 0 ? 1.8 : 0.9
      ctx.stroke()
    }
  } else if (kind === 'plaster') {
    // Hand-troweled microcement / clay plaster sweeps
    for (let i = 0; i < 16; i++) {
      const cx = x + rand() * w
      const cy = y + rand() * h
      const r = 28 + rand() * 68
      const rad = ctx.createRadialGradient(cx, cy, 2, cx, cy, r)
      const delta = rand() > 0.5 ? 16 : -18
      rad.addColorStop(0, rgbaFromHex(colorHex, 0.18, delta))
      rad.addColorStop(1, rgbaFromHex(colorHex, 0, delta))
      ctx.fillStyle = rad
      ctx.fillRect(x, y, w, h)
    }
    // Fine mineral flecks
    for (let d = 0; d < 120; d++) {
      ctx.fillStyle = rgbaFromHex(colorHex, 0.2, rand() > 0.5 ? -45 : 35)
      ctx.fillRect(x + rand() * w, y + rand() * h, 1.3, 1.3)
    }
  } else if (kind === 'fabric') {
    // Woven linen / bouclé / ribbed leather warp & weft
    const step = 6
    ctx.lineWidth = 1
    for (let gx = x; gx < x + w; gx += step) {
      ctx.strokeStyle = rgbaFromHex(colorHex, 0.16, gx % 12 === 0 ? -36 : 24)
      ctx.beginPath()
      ctx.moveTo(gx, y)
      ctx.lineTo(gx, y + h)
      ctx.stroke()
    }
    for (let gy = y; gy < y + h; gy += step) {
      ctx.strokeStyle = rgbaFromHex(colorHex, 0.14, gy % 12 === 0 ? 28 : -30)
      ctx.beginPath()
      ctx.moveTo(x, gy)
      ctx.lineTo(x + w, gy)
      ctx.stroke()
    }
    for (let n = 0; n < 70; n++) {
      ctx.fillStyle = rgbaFromHex(colorHex, 0.18, rand() > 0.5 ? 36 : -40)
      ctx.fillRect(x + rand() * w, y + rand() * h, 2, 1.5)
    }
  } else if (kind === 'metal') {
    // Brushed metallic anisotropic sheen
    const sheen = ctx.createLinearGradient(x, y, x + w, y + h * 0.85)
    sheen.addColorStop(0, rgbaFromHex(colorHex, 1, -24))
    sheen.addColorStop(0.28, rgbaFromHex(colorHex, 1, 36))
    sheen.addColorStop(0.52, rgbaFromHex(colorHex, 1, -12))
    sheen.addColorStop(0.76, rgbaFromHex(colorHex, 1, 44))
    sheen.addColorStop(1, rgbaFromHex(colorHex, 1, -26))
    ctx.fillStyle = sheen
    ctx.fillRect(x, y, w, h)
    for (let hy = y; hy < y + h; hy += 2) {
      ctx.strokeStyle = rgbaFromHex(colorHex, 0.16, rand() > 0.5 ? 60 : -55)
      ctx.lineWidth = 0.7
      ctx.beginPath()
      ctx.moveTo(x, hy)
      ctx.lineTo(x + w, hy)
      ctx.stroke()
    }
  } else if (kind === 'glass') {
    // Vertical fluted reeded glass lenses
    const flutes = 18
    const fw = w / flutes
    for (let i = 0; i < flutes; i++) {
      const fx = x + i * fw
      const fg = ctx.createLinearGradient(fx, y, fx + fw, y)
      fg.addColorStop(0, rgbaFromHex(colorHex, 0.95, -28))
      fg.addColorStop(0.35, rgbaFromHex(colorHex, 0.95, 38))
      fg.addColorStop(0.75, rgbaFromHex(colorHex, 0.95, -8))
      fg.addColorStop(1, rgbaFromHex(colorHex, 0.95, -32))
      ctx.fillStyle = fg
      ctx.fillRect(fx, y, fw + 0.5, h)
    }
    const diag = ctx.createLinearGradient(x, y, x + w * 0.6, y + h)
    diag.addColorStop(0, 'rgba(255,255,255,0.22)')
    diag.addColorStop(0.5, 'rgba(255,255,255,0.03)')
    diag.addColorStop(1, 'rgba(0,0,0,0.12)')
    ctx.fillStyle = diag
    ctx.fillRect(x, y, w, h)
  } else if (kind === 'terrazzo') {
    // Organic terrazzo mineral aggregate chips
    const chipTones = ['#F1ECE2', '#7E7A72', '#464440', '#C6B39A', '#A69D90']
    for (let c = 0; c < 64; c++) {
      const cx = x + rand() * w
      const cy = y + rand() * h
      const rx = 2.5 + rand() * 7.5
      const ry = 2 + rand() * 6
      ctx.save()
      ctx.translate(cx, cy)
      ctx.rotate(rand() * Math.PI)
      ctx.fillStyle = chipTones[Math.floor(rand() * chipTones.length)]
      ctx.globalAlpha = 0.52 + rand() * 0.35
      ctx.beginPath()
      ctx.moveTo(-rx, -ry * 0.5)
      ctx.lineTo(rx * 0.7, -ry)
      ctx.lineTo(rx, ry * 0.6)
      ctx.lineTo(-rx * 0.5, ry)
      ctx.closePath()
      ctx.fill()
      ctx.restore()
    }
  } else {
    // Ultra-matte architectural cabinet lacquer + sleek vertical shadow reveal
    const soft = ctx.createLinearGradient(x, y, x, y + h)
    soft.addColorStop(0, rgbaFromHex(colorHex, 1, 12))
    soft.addColorStop(1, rgbaFromHex(colorHex, 1, -10))
    ctx.fillStyle = soft
    ctx.fillRect(x, y, w, h)
    ctx.fillStyle = rgbaFromHex(colorHex, 0.34, -60)
    ctx.fillRect(x + w * 0.72, y, 2, h)
    ctx.fillStyle = rgbaFromHex(colorHex, 0.18, 45)
    ctx.fillRect(x + w * 0.72 + 2, y, 1, h)
  }

  // Subtle ambient vignette for tactile sample-card depth
  const rim = ctx.createLinearGradient(x, y, x, y + h)
  rim.addColorStop(0, 'rgba(255,255,255,0.08)')
  rim.addColorStop(0.5, 'rgba(0,0,0,0)')
  rim.addColorStop(1, 'rgba(0,0,0,0.16)')
  ctx.fillStyle = rim
  ctx.fillRect(x, y, w, h)
  ctx.restore()
}

function drawFallbackHeroVisual(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  theme: MoodboardTheme,
  ralChips: MoodboardRalChip[],
  swatches: MoodboardSwatchSlot[]
): void {
  const isDark = theme === 'obsidian'
  const c0 = ralChips[0]?.hex || (isDark ? '#25272C' : '#ECE7DC')
  const c1 = ralChips[1]?.hex || (isDark ? '#3F3A34' : '#D5CBB8')
  const c2 = ralChips[2]?.hex || (isDark ? '#7E6E58' : '#A99C8A')
  const c3 = swatches[0]?.colorHex || '#B7AA88'

  ctx.save()
  ctx.beginPath()
  ctx.rect(x, y, w, h)
  ctx.clip()

  // Rich architectural wall-light backdrop
  const bg = ctx.createLinearGradient(x, y, x + w, y + h)
  if (isDark) {
    bg.addColorStop(0, '#1B1C22')
    bg.addColorStop(0.52, '#242327')
    bg.addColorStop(1, '#14151A')
  } else {
    bg.addColorStop(0, '#EAE4D8')
    bg.addColorStop(0.55, '#DDD4C3')
    bg.addColorStop(1, '#CFC4B0')
  }
  ctx.fillStyle = bg
  ctx.fillRect(x, y, w, h)

  // Soft sunlit window shaft
  const sunGrad = ctx.createRadialGradient(
    x + w * 0.24,
    y + h * 0.2,
    40,
    x + w * 0.32,
    y + h * 0.35,
    w * 0.72
  )
  sunGrad.addColorStop(0, isDark ? 'rgba(212, 180, 131, 0.22)' : 'rgba(255, 251, 242, 0.72)')
  sunGrad.addColorStop(0.55, isDark ? 'rgba(212, 180, 131, 0.05)' : 'rgba(244, 232, 206, 0.22)')
  sunGrad.addColorStop(1, 'rgba(0, 0, 0, 0)')
  ctx.fillStyle = sunGrad
  ctx.fillRect(x, y, w, h)

  // Architectural diagonal daylight beam
  ctx.save()
  ctx.beginPath()
  ctx.moveTo(x + w * 0.08, y)
  ctx.lineTo(x + w * 0.44, y)
  ctx.lineTo(x + w * 0.74, y + h)
  ctx.lineTo(x + w * 0.32, y + h)
  ctx.closePath()
  const beam = ctx.createLinearGradient(x + w * 0.2, y, x + w * 0.55, y + h)
  beam.addColorStop(0, isDark ? 'rgba(255,244,224,0.08)' : 'rgba(255,255,255,0.34)')
  beam.addColorStop(1, 'rgba(255,255,255,0)')
  ctx.fillStyle = beam
  ctx.fill()
  ctx.restore()

  // Minimal architectural perspective & elevation composition
  ctx.strokeStyle = isDark ? 'rgba(212, 180, 131, 0.22)' : 'rgba(42, 38, 32, 0.14)'
  ctx.lineWidth = 1.2
  // Horizon & wall-floor datum line
  const floorY = y + h * 0.74
  ctx.beginPath()
  ctx.moveTo(x + 48, floorY)
  ctx.lineTo(x + w - 48, floorY)
  ctx.stroke()

  // Minimalist arched niche & plinth silhouette
  const archX = x + w * 0.56
  const archY = y + h * 0.18
  const archW = 248
  ctx.save()
  ctx.beginPath()
  ctx.moveTo(archX, floorY)
  ctx.lineTo(archX, archY + archW / 2)
  ctx.arc(archX + archW / 2, archY + archW / 2, archW / 2, Math.PI, 0, false)
  ctx.lineTo(archX + archW, floorY)
  ctx.closePath()
  ctx.fillStyle = isDark ? 'rgba(255,255,255,0.04)' : 'rgba(255,255,255,0.38)'
  ctx.fill()
  ctx.strokeStyle = isDark ? 'rgba(212, 180, 131, 0.26)' : 'rgba(154, 115, 64, 0.28)'
  ctx.stroke()
  ctx.restore()

  // Floating tactile CMF color composition cards inside gallery backdrop
  const cardX = x + 84
  const cardY = y + h * 0.26
  const layers = [
    { dx: 0, dy: 0, cw: 210, ch: 260, hex: c0 },
    { dx: 112, dy: 54, cw: 196, ch: 224, hex: c1 },
    { dx: 214, dy: 112, cw: 174, ch: 184, hex: c2 },
    { dx: 64, dy: 162, cw: 148, ch: 132, hex: c3 }
  ]
  for (const l of layers) {
    ctx.save()
    ctx.shadowColor = 'rgba(0,0,0,0.22)'
    ctx.shadowBlur = 24
    ctx.shadowOffsetY = 12
    roundedRectPath(ctx, cardX + l.dx, cardY + l.dy, l.cw, l.ch, 10)
    ctx.fillStyle = l.hex
    ctx.fill()
    ctx.restore()
    roundedRectPath(ctx, cardX + l.dx, cardY + l.dy, l.cw, l.ch, 10)
    ctx.strokeStyle = isDark ? 'rgba(255,255,255,0.16)' : 'rgba(28,27,24,0.12)'
    ctx.lineWidth = 1
    ctx.stroke()
  }

  // Subtle architectural guidance note
  ctx.textAlign = 'left'
  ctx.textBaseline = 'alphabetic'
  ctx.fillStyle = isDark ? 'rgba(245, 242, 235, 0.62)' : 'rgba(28, 27, 24, 0.56)'
  ctx.font = `500 13px ${FONT_MONO}`
  ctx.fillText('ARCHITECTURAL SPACE VISUAL · GALLERY COMPOSITION', x + 56, floorY + 34)
  ctx.fillStyle = isDark ? 'rgba(168, 164, 155, 0.72)' : 'rgba(92, 87, 78, 0.75)'
  ctx.font = `400 14px ${FONT_STACK}`
  ctx.fillText('在左侧选择当前项目效果图，或上传实景图即可无缝置入主视觉画幅', x + 56, floorY + 60)

  ctx.restore()
}

interface RenderBoardParams {
  theme: MoodboardTheme
  projectTitle: string
  spaceName: string
  subtitle: string
  lightingNote: string
  showClientSignOff: boolean
  heroLabel: string
  brandProfile: StudioBrandProfile
  swatches: MoodboardSwatchSlot[]
  ralChips: MoodboardRalChip[]
  heroImg: HTMLImageElement | null
  logoImg: HTMLImageElement | null
  qrImg: HTMLImageElement | null
  swatchImgs: Array<HTMLImageElement | null>
}

function drawMoodboardCanvas(canvas: HTMLCanvasElement, p: RenderBoardParams): void {
  const ctx = canvas.getContext('2d')
  if (!ctx) return

  const isDark = p.theme === 'obsidian'
  const palette = isDark
    ? {
        bgStart: '#0D0E12',
        bgEnd: '#14161D',
        surface: '#171921',
        surfaceAlt: '#1D202A',
        border: 'rgba(255, 255, 255, 0.10)',
        borderStrong: 'rgba(212, 180, 131, 0.28)',
        divider: 'rgba(255, 255, 255, 0.11)',
        textPrimary: '#F5F2EB',
        textSecondary: '#B3AFA6',
        textMuted: '#7E7B73',
        accent: '#D4B483',
        accentSoft: 'rgba(212, 180, 131, 0.14)',
        pillText: '#E8CFA6',
        badgeBg: 'rgba(13, 14, 18, 0.84)',
        badgeText: '#D4B483',
        signCardBg: 'rgba(212, 180, 131, 0.06)'
      }
    : {
        bgStart: '#F7F4ED',
        bgEnd: '#EFEAE0',
        surface: '#FFFFFF',
        surfaceAlt: '#FAF8F3',
        border: 'rgba(28, 27, 24, 0.12)',
        borderStrong: 'rgba(154, 115, 64, 0.34)',
        divider: 'rgba(28, 27, 24, 0.12)',
        textPrimary: '#1C1B18',
        textSecondary: '#57524A',
        textMuted: '#888176',
        accent: '#9A7340',
        accentSoft: 'rgba(154, 115, 64, 0.11)',
        pillText: '#845E2E',
        badgeBg: 'rgba(28, 27, 24, 0.80)',
        badgeText: '#F5E7CE',
        signCardBg: 'rgba(154, 115, 64, 0.05)'
      }

  const PAD = 64
  const CONTENT_W = CANVAS_W - PAD * 2 // 1792

  // 1. Canvas Background
  ctx.clearRect(0, 0, CANVAS_W, CANVAS_H)
  const bgGrad = ctx.createLinearGradient(0, 0, CANVAS_W, CANVAS_H)
  bgGrad.addColorStop(0, palette.bgStart)
  bgGrad.addColorStop(1, palette.bgEnd)
  ctx.fillStyle = bgGrad
  ctx.fillRect(0, 0, CANVAS_W, CANVAS_H)

  // Subtle architectural corner registration marks
  ctx.strokeStyle = palette.borderStrong
  ctx.lineWidth = 1
  const tick = 14
  const corners: Array<[number, number, number, number]> = [
    [24, 24, 1, 1],
    [CANVAS_W - 24, 24, -1, 1],
    [24, CANVAS_H - 24, 1, -1],
    [CANVAS_W - 24, CANVAS_H - 24, -1, -1]
  ]
  for (const [cx, cy, dx, dy] of corners) {
    ctx.beginPath()
    ctx.moveTo(cx, cy + dy * tick)
    ctx.lineTo(cx, cy)
    ctx.lineTo(cx + dx * tick, cy)
    ctx.stroke()
  }

  // 2. Top Header Strip (y: 54..166)
  const studioName = (p.brandProfile.studioName || DEFAULT_STUDIO_BRAND.studioName).trim()
  const tagline = (p.brandProfile.tagline || DEFAULT_STUDIO_BRAND.tagline).trim()
  const logoSize = 56
  const headerTopY = 58

  // Studio Logo or Monogram Mark
  ctx.save()
  roundedRectPath(ctx, PAD, headerTopY + 6, logoSize, logoSize, 12)
  if (p.logoImg) {
    ctx.fillStyle = isDark ? 'rgba(255,255,255,0.06)' : '#FFFFFF'
    ctx.fill()
    ctx.strokeStyle = palette.border
    ctx.lineWidth = 1
    ctx.stroke()
    ctx.clip()
    drawContainImage(ctx, p.logoImg, PAD + 5, headerTopY + 11, logoSize - 10, logoSize - 10)
  } else {
    ctx.fillStyle = palette.accentSoft
    ctx.fill()
    ctx.strokeStyle = palette.borderStrong
    ctx.lineWidth = 1.4
    ctx.stroke()
    ctx.fillStyle = palette.accent
    ctx.font = `600 26px ${FONT_STACK}`
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    const glyph = studioName.slice(0, 1) || '造'
    ctx.fillText(glyph, PAD + logoSize / 2, headerTopY + 6 + logoSize / 2 + 1)
  }
  ctx.restore()

  // Studio Name & Tagline (Left)
  const brandTextX = PAD + logoSize + 18
  ctx.textAlign = 'left'
  ctx.textBaseline = 'alphabetic'
  ctx.fillStyle = palette.textPrimary
  ctx.font = `700 28px ${FONT_STACK}`
  ctx.fillText(truncateText(ctx, studioName, 640), brandTextX, headerTopY + 34)

  ctx.fillStyle = palette.textMuted
  ctx.font = `500 13px ${FONT_STACK}`
  ctx.fillText(truncateText(ctx, tagline, 700), brandTextX, headerTopY + 58)

  // Space Name & MATERIAL & CMF BOARD Pill (Right)
  const rightEdge = CANVAS_W - PAD
  const projectLabel = (p.projectTitle || '全案空间设计项目').trim()
  const pillText = 'MATERIAL & CMF BOARD'
  ctx.font = `600 11.5px ${FONT_MONO}`
  const pillTextW = ctx.measureText(pillText).width
  const pillW = pillTextW + 24
  const pillH = 24

  ctx.textAlign = 'right'
  ctx.font = `500 13px ${FONT_STACK}`
  const projDisplay = truncateText(ctx, `PROJECT · ${projectLabel}`, 420)
  const projW = ctx.measureText(projDisplay).width

  const pillX = rightEdge - projW - 14 - pillW
  const pillY = headerTopY + 4

  roundedRectPath(ctx, pillX, pillY, pillW, pillH, 999)
  ctx.fillStyle = palette.accentSoft
  ctx.fill()
  ctx.strokeStyle = palette.borderStrong
  ctx.lineWidth = 1
  ctx.stroke()

  ctx.fillStyle = palette.pillText
  ctx.font = `600 11.5px ${FONT_MONO}`
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText(pillText, pillX + pillW / 2, pillY + pillH / 2 + 0.5)

  ctx.textAlign = 'right'
  ctx.textBaseline = 'middle'
  ctx.fillStyle = palette.textSecondary
  ctx.font = `500 13px ${FONT_STACK}`
  ctx.fillText(projDisplay, rightEdge, pillY + pillH / 2 + 0.5)

  ctx.textBaseline = 'alphabetic'
  ctx.fillStyle = palette.textPrimary
  ctx.font = `700 32px ${FONT_STACK}`
  ctx.fillText(truncateText(ctx, p.spaceName || '空间物料情绪板', 860), rightEdge, headerTopY + 64)

  if (p.subtitle.trim()) {
    ctx.fillStyle = palette.textSecondary
    ctx.font = `400 13.5px ${FONT_STACK}`
    ctx.fillText(truncateText(ctx, p.subtitle, 860), rightEdge, headerTopY + 89)
  }

  // Reset text alignment after right-aligned header block
  ctx.textAlign = 'left'
  ctx.textBaseline = 'alphabetic'

  // Header Hairline Divider + Brass Accent Anchor
  const headerDividerY = 166
  ctx.fillStyle = palette.divider
  ctx.fillRect(PAD, headerDividerY, CONTENT_W, 1)
  ctx.fillStyle = palette.accent
  ctx.fillRect(PAD, headerDividerY - 1, 96, 3)

  // 3. Main Two-Column Body (y: 192..896, h: 704)
  const bodyY = 192
  const bodyH = 704
  const heroW = 1036 // ~58% of 1792
  const colGap = 36
  const rightX = PAD + heroW + colGap // 1136
  const rightW = CONTENT_W - heroW - colGap // 720 (~40% including internal margins)

  // 3A. Left 58% Hero Zone
  ctx.save()
  roundedRectPath(ctx, PAD, bodyY, heroW, bodyH, 18)
  ctx.clip()

  if (p.heroImg) {
    drawCoverImage(ctx, p.heroImg, PAD, bodyY, heroW, bodyH)
  } else {
    drawFallbackHeroVisual(ctx, PAD, bodyY, heroW, bodyH, p.theme, p.ralChips, p.swatches)
  }

  // Top-left hero tag pill
  const heroTag = p.heroImg
    ? `00 · HERO SPACE VISUAL  /  ${p.heroLabel || '项目实景效果图'}`
    : '00 · HERO SPACE VISUAL  /  ARCHITECTURAL PLACEHOLDER'
  ctx.font = `600 12px ${FONT_STACK}`
  const heroTagText = truncateText(ctx, heroTag, 580)
  const heroTagW = ctx.measureText(heroTagText).width + 28
  roundedRectPath(ctx, PAD + 22, bodyY + 20, heroTagW, 32, 999)
  ctx.fillStyle = 'rgba(13, 14, 18, 0.72)'
  ctx.fill()
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)'
  ctx.lineWidth = 1
  ctx.stroke()
  ctx.fillStyle = '#F5F2EB'
  ctx.textAlign = 'left'
  ctx.textBaseline = 'middle'
  ctx.fillText(heroTagText, PAD + 36, bodyY + 36)

  // Bottom frosted scrim caption bar inside hero frame
  const scrimH = 92
  const scrimY = bodyY + bodyH - scrimH
  const scrimGrad = ctx.createLinearGradient(0, scrimY - 36, 0, bodyY + bodyH)
  scrimGrad.addColorStop(0, 'rgba(10, 11, 15, 0)')
  scrimGrad.addColorStop(0.45, 'rgba(10, 11, 15, 0.62)')
  scrimGrad.addColorStop(1, 'rgba(10, 11, 15, 0.88)')
  ctx.fillStyle = scrimGrad
  ctx.fillRect(PAD, scrimY - 36, heroW, scrimH + 36)

  // Caption divider inside scrim
  ctx.fillStyle = 'rgba(212, 180, 131, 0.45)'
  ctx.fillRect(PAD + 26, scrimY + 20, 32, 2.5)

  ctx.textAlign = 'left'
  ctx.textBaseline = 'alphabetic'
  ctx.fillStyle = '#D4B483'
  ctx.font = `600 11.5px ${FONT_MONO}`
  ctx.fillText('LIGHTING & ATMOSPHERE · 灯光色温与氛围', PAD + 68, scrimY + 25)

  ctx.fillStyle = '#F7F4ED'
  ctx.font = `500 16px ${FONT_STACK}`
  ctx.fillText(
    truncateText(ctx, p.lightingNote || '3000K 暖白主光 · 2700K 重点洗墙 · Ra≥95', heroW - 240),
    PAD + 26,
    scrimY + 58
  )

  ctx.textAlign = 'right'
  ctx.fillStyle = 'rgba(245, 242, 235, 0.68)'
  ctx.font = `500 11.5px ${FONT_MONO}`
  ctx.fillText('1920×1080 · 16:9 CMF SPEC', PAD + heroW - 26, scrimY + 56)

  ctx.restore()

  // Hero outer crisp border
  roundedRectPath(ctx, PAD, bodyY, heroW, bodyH, 18)
  ctx.strokeStyle = palette.border
  ctx.lineWidth = 1.2
  ctx.stroke()

  // 3B. Right CMF Specification Zone
  // Section A Header: Material Swatches
  ctx.textAlign = 'left'
  ctx.textBaseline = 'alphabetic'
  ctx.fillStyle = palette.accent
  ctx.font = `700 12px ${FONT_MONO}`
  ctx.fillText('01–04', rightX, bodyY + 14)

  ctx.fillStyle = palette.textSecondary
  ctx.font = `600 13px ${FONT_STACK}`
  ctx.fillText('核心材质样块 · KEY MATERIAL SWATCHES', rightX + 52, bodyY + 14)

  ctx.fillStyle = palette.divider
  ctx.fillRect(rightX + 332, bodyY + 9, rightW - 332, 1)

  // 2×2 Material Swatch Cards
  const swGridY = bodyY + 30
  const swGap = 18
  const swCardW = (rightW - swGap) / 2 // 351
  const swCardH = 212
  const swImgH = 114

  p.swatches.slice(0, 4).forEach((sw, idx) => {
    const col = idx % 2
    const row = Math.floor(idx / 2)
    const cx = rightX + col * (swCardW + swGap)
    const cy = swGridY + row * (swCardH + swGap)

    // Card background
    roundedRectPath(ctx, cx, cy, swCardW, swCardH, 14)
    ctx.fillStyle = palette.surface
    ctx.fill()

    // Top Swatch Visual Area
    ctx.save()
    topRoundedRectPath(ctx, cx, cy, swCardW, swImgH, 14)
    ctx.clip()

    const customImg = p.swatchImgs[idx]
    if (customImg) {
      drawCoverImage(ctx, customImg, cx, cy, swCardW, swImgH)
    } else {
      drawProceduralMaterialTexture(
        ctx,
        cx,
        cy,
        swCardW,
        swImgH,
        sw.colorHex,
        sw.textureKind,
        idx + 11
      )
    }

    // Swatch number badge (01..04)
    roundedRectPath(ctx, cx + 12, cy + 10, 38, 24, 999)
    ctx.fillStyle = palette.badgeBg
    ctx.fill()
    ctx.strokeStyle = 'rgba(212, 180, 131, 0.42)'
    ctx.lineWidth = 1
    ctx.stroke()
    ctx.fillStyle = palette.badgeText
    ctx.font = `700 11.5px ${FONT_MONO}`
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText(`0${idx + 1}`, cx + 31, cy + 22.5)

    // Hex readout pill on bottom-right of swatch
    const hexLabel = (sw.colorHex || '#888888').toUpperCase()
    ctx.font = `600 10.5px ${FONT_MONO}`
    const hexW = ctx.measureText(hexLabel).width + 16
    roundedRectPath(ctx, cx + swCardW - hexW - 10, cy + swImgH - 28, hexW, 20, 6)
    ctx.fillStyle = 'rgba(13, 14, 18, 0.62)'
    ctx.fill()
    ctx.fillStyle = '#F5F2EB'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText(hexLabel, cx + swCardW - hexW / 2 - 10, cy + swImgH - 18)

    ctx.restore()

    // Separator between swatch & text
    ctx.fillStyle = palette.divider
    ctx.fillRect(cx, cy + swImgH, swCardW, 1)

    // Card Typography
    const tx = cx + 16
    const maxTextW = swCardW - 32
    ctx.textAlign = 'left'
    ctx.textBaseline = 'alphabetic'

    ctx.fillStyle = palette.textPrimary
    ctx.font = `700 16px ${FONT_STACK}`
    ctx.fillText(truncateText(ctx, sw.name || `材质样块 0${idx + 1}`, maxTextW), tx, cy + swImgH + 28)

    ctx.fillStyle = palette.accent
    ctx.font = `500 12.5px ${FONT_STACK}`
    ctx.fillText(truncateText(ctx, sw.brandModel || '品牌型号待定', maxTextW), tx, cy + swImgH + 53)

    ctx.fillStyle = palette.textMuted
    ctx.font = `400 11.5px ${FONT_STACK}`
    ctx.fillText(truncateText(ctx, sw.spec || '规格与交期以封样为准', maxTextW), tx, cy + swImgH + 78)

    // Card Border
    roundedRectPath(ctx, cx, cy, swCardW, swCardH, 14)
    ctx.strokeStyle = palette.border
    ctx.lineWidth = 1
    ctx.stroke()
  })

  // Section B Header: RAL Color Chips
  const ralHeaderY = swGridY + swCardH * 2 + swGap + 34 // 698
  ctx.textAlign = 'left'
  ctx.textBaseline = 'alphabetic'
  ctx.fillStyle = palette.accent
  ctx.font = `700 12px ${FONT_MONO}`
  ctx.fillText('PALETTE', rightX, ralHeaderY)

  ctx.fillStyle = palette.textSecondary
  ctx.font = `600 13px ${FONT_STACK}`
  ctx.fillText('建筑标准主色调 · RAL COLOR CHIPS', rightX + 68, ralHeaderY)

  ctx.fillStyle = palette.divider
  ctx.fillRect(rightX + 318, ralHeaderY - 5, rightW - 318, 1)

  // 4 RAL Color Chips Row
  const ralRowY = ralHeaderY + 18 // 716
  const ralRowH = bodyY + bodyH - ralRowY // 180
  const ralGap = 14
  const ralCardW = (rightW - ralGap * 3) / 4 // 169.5
  const ralColorH = 100

  p.ralChips.slice(0, 4).forEach((chip, idx) => {
    const rx = rightX + idx * (ralCardW + ralGap)
    const ry = ralRowY

    roundedRectPath(ctx, rx, ry, ralCardW, ralRowH, 12)
    ctx.fillStyle = palette.surface
    ctx.fill()

    // Color swatch top block
    ctx.save()
    topRoundedRectPath(ctx, rx, ry, ralCardW, ralColorH, 12)
    ctx.clip()
    ctx.fillStyle = chip.hex || '#CCCCCC'
    ctx.fillRect(rx, ry, ralCardW, ralColorH)
    // Subtle light specular bar on top edge
    const gloss = ctx.createLinearGradient(rx, ry, rx, ry + 26)
    gloss.addColorStop(0, 'rgba(255,255,255,0.16)')
    gloss.addColorStop(1, 'rgba(255,255,255,0)')
    ctx.fillStyle = gloss
    ctx.fillRect(rx, ry, ralCardW, 26)
    ctx.restore()

    // Crisp hairline below swatch (essential for near-white RAL chips on ivory background!)
    ctx.fillStyle = palette.divider
    ctx.fillRect(rx, ry + ralColorH, ralCardW, 1)

    const rtx = rx + 12
    const rMaxW = ralCardW - 24
    ctx.textAlign = 'left'
    ctx.textBaseline = 'alphabetic'

    ctx.fillStyle = palette.accent
    ctx.font = `700 12px ${FONT_MONO}`
    ctx.fillText(truncateText(ctx, chip.code || 'RAL CUSTOM', rMaxW), rtx, ry + ralColorH + 24)

    ctx.fillStyle = palette.textPrimary
    ctx.font = `600 13.5px ${FONT_STACK}`
    ctx.fillText(truncateText(ctx, chip.nameZh || '自定义色号', rMaxW), rtx, ry + ralColorH + 46)

    ctx.fillStyle = palette.textMuted
    ctx.font = `500 11px ${FONT_MONO}`
    ctx.fillText((chip.hex || '#CCCCCC').toUpperCase(), rtx, ry + ralColorH + 66)

    // Outer card border
    roundedRectPath(ctx, rx, ry, ralCardW, ralRowH, 12)
    ctx.strokeStyle = palette.border
    ctx.lineWidth = 1
    ctx.stroke()
  })

  // 4. Bottom Strip: Studio Attribution + Optional Client Sign-Off Box (y: 918..1026)
  const footerDividerY = 918
  ctx.fillStyle = palette.divider
  ctx.fillRect(PAD, footerDividerY, CONTENT_W, 1)

  const footerY = 936
  const qrSize = 72
  let attrX = PAD

  if (p.qrImg) {
    ctx.save()
    roundedRectPath(ctx, PAD, footerY, qrSize, qrSize, 8)
    ctx.fillStyle = '#FFFFFF'
    ctx.fill()
    ctx.strokeStyle = palette.border
    ctx.lineWidth = 1
    ctx.stroke()
    ctx.clip()
    drawContainImage(ctx, p.qrImg, PAD + 4, footerY + 4, qrSize - 8, qrSize - 8)
    ctx.restore()
    attrX = PAD + qrSize + 18
  }

  const leadDesigner = (p.brandProfile.leadDesigner || DEFAULT_STUDIO_BRAND.leadDesigner).trim()
  const now = new Date()
  const dateStr = `${now.getFullYear()}.${String(now.getMonth() + 1).padStart(2, '0')}.${String(now.getDate()).padStart(2, '0')}`
  const contactParts: string[] = []
  if (p.brandProfile.contactPhone?.trim()) {
    contactParts.push(`TEL ${p.brandProfile.contactPhone.trim()}`)
  }
  if (p.brandProfile.wechatId?.trim()) {
    contactParts.push(`WECHAT ${p.brandProfile.wechatId.trim()}`)
  }
  contactParts.push(`DATE ${dateStr}`)

  ctx.textAlign = 'left'
  ctx.textBaseline = 'alphabetic'
  ctx.fillStyle = palette.textPrimary
  ctx.font = `600 15px ${FONT_STACK}`
  ctx.fillText(
    truncateText(ctx, `主案设计：${leadDesigner}  ·  ${studioName}`, 780),
    attrX,
    footerY + 22
  )

  ctx.fillStyle = palette.textSecondary
  ctx.font = `500 12.5px ${FONT_MONO}`
  ctx.fillText(truncateText(ctx, contactParts.join('   |   '), 780), attrX, footerY + 46)

  ctx.fillStyle = palette.textMuted
  ctx.font = `400 11.5px ${FONT_STACK}`
  ctx.fillText(
    '注：本情绪板电子色泽受显示设备色域影响，最终主材下单与施工请以封样实体小样为准。',
    attrX,
    footerY + 69
  )

  // Right side: Client Sign-Off Card OR Editorial Colophon
  if (p.showClientSignOff) {
    const signW = 780
    const signH = 78
    const signX = CANVAS_W - PAD - signW
    const signY = footerY - 2

    roundedRectPath(ctx, signX, signY, signW, signH, 12)
    ctx.fillStyle = palette.signCardBg
    ctx.fill()
    ctx.strokeStyle = palette.borderStrong
    ctx.lineWidth = 1.2
    ctx.stroke()

    ctx.textAlign = 'left'
    ctx.fillStyle = palette.accent
    ctx.font = `700 11px ${FONT_MONO}`
    ctx.fillText('CLIENT SAMPLE SIGN-OFF · 业主选样留样确认栏', signX + 20, signY + 24)

    ctx.fillStyle = palette.textPrimary
    ctx.font = `500 15px ${FONT_STACK}`
    ctx.fillText(
      '业主确认签字：__________________________      日期：202____ 年 ____ 月 ____ 日',
      signX + 20,
      signY + 57
    )
  } else {
    ctx.textAlign = 'right'
    ctx.fillStyle = palette.accent
    ctx.font = `600 12px ${FONT_MONO}`
    ctx.fillText('CMF SPECIFICATION BOARD · PRESENTATION EDITION', rightEdge, footerY + 28)
    ctx.fillStyle = palette.textMuted
    ctx.font = `400 12px ${FONT_STACK}`
    ctx.fillText(`制图日期 ${dateStr} · 1920×1080 高清汇报版`, rightEdge, footerY + 54)
  }
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result)
      } else {
        reject(new Error('文件读取结果格式无效'))
      }
    }
    reader.onerror = () => reject(new Error('读取本地图片失败，请重试'))
    reader.readAsDataURL(file)
  })
}

function sanitizeFileSegment(raw: string): string {
  const cleaned = (raw || '空间情绪板')
    .replace(/[\\/:*?"<>|\s]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 40)
  return cleaned || '空间情绪板'
}

// ============================================================================
// Component: MoodboardStudioModal
// ============================================================================

export const MoodboardStudioModal: React.FC<MoodboardStudioModalProps> = ({ open, onClose }) => {
  const {
    moodboardModalOpen,
    setMoodboardModalOpen,
    brandProfile: storeBrandProfile,
    projectName,
    projectSession,
    assets,
    activeStyleBibleId,
    sopState,
    pushToast,
    refreshProjectSnapshot
  } = useWorkbenchStore()

  const isOpen = open ?? moodboardModalOpen
  const handleClose = useCallback(() => {
    if (onClose) {
      onClose()
    } else {
      setMoodboardModalOpen(false)
    }
  }, [onClose, setMoodboardModalOpen])

  const brandProfile: StudioBrandProfile = useMemo(
    () => ({
      ...DEFAULT_STUDIO_BRAND,
      ...(storeBrandProfile ?? {})
    }),
    [storeBrandProfile]
  )

  const activeStyleBible = useMemo(
    () =>
      (activeStyleBibleId
        ? STYLE_BIBLE_PRESETS.find((b) => b.id === activeStyleBibleId)
        : null) ?? null,
    [activeStyleBibleId]
  )

  const projectRenders = useMemo(
    () =>
      assets.filter(
        (a) =>
          Boolean(a.previewUrl) &&
          (a.category === 'renders' || /\.(png|jpe?g|webp)$/i.test(a.name))
      ),
    [assets]
  )

  // Board State
  const [activePresetId, setActivePresetId] = useState<string>(MOODBOARD_PRESETS[0].id)
  const [boardTheme, setBoardTheme] = useState<MoodboardTheme>(
    storeBrandProfile?.defaultTheme ?? MOODBOARD_PRESETS[0].theme
  )
  const [spaceName, setSpaceName] = useState<string>(MOODBOARD_PRESETS[0].spaceName)
  const [subtitle, setSubtitle] = useState<string>(MOODBOARD_PRESETS[0].subtitle)
  const [lightingNote, setLightingNote] = useState<string>(MOODBOARD_PRESETS[0].lightingNote)
  const [showClientSignOff, setShowClientSignOff] = useState<boolean>(true)

  const [heroImageUrl, setHeroImageUrl] = useState<string>('')
  const [heroImageLabel, setHeroImageLabel] = useState<string>('')

  const [swatches, setSwatches] = useState<MoodboardSwatchSlot[]>(() =>
    MOODBOARD_PRESETS[0].swatches.map((s) => ({ ...s }))
  )
  const [activeSwatchIdx, setActiveSwatchIdx] = useState<number>(0)
  const [cmfPickerOpen, setCmfPickerOpen] = useState<boolean>(false)
  const [cmfCategory, setCmfCategory] = useState<'全部' | MaterialCategory>('全部')
  const [cmfSearch, setCmfSearch] = useState<string>('')

  const [ralChips, setRalChips] = useState<MoodboardRalChip[]>(() =>
    MOODBOARD_PRESETS[0].ralChips.map((r) => ({ ...r }))
  )
  const [activeRalIdx, setActiveRalIdx] = useState<number>(0)
  const [ralPickerOpen, setRalPickerOpen] = useState<boolean>(false)
  const [ralGroup, setRalGroup] = useState<'全部' | RalColorGroup>('全部')
  const [ralSearch, setRalSearch] = useState<string>('')

  const [saving, setSaving] = useState<boolean>(false)
  const [rendering, setRendering] = useState<boolean>(false)
  const [lastSavedFileName, setLastSavedFileName] = useState<string | null>(null)

  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const heroUploadRef = useRef<HTMLInputElement | null>(null)
  const swatchUploadRef = useRef<HTMLInputElement | null>(null)
  const renderEpochRef = useRef<number>(0)
  const imageCacheRef = useRef<Map<string, HTMLImageElement>>(new Map())
  const hasAutoPrefilledRef = useRef<boolean>(false)

  // Reset project-bound hero render & prefill flag when switching projects
  useEffect(() => {
    setHeroImageUrl('')
    setHeroImageLabel('')
    setLastSavedFileName(null)
    hasAutoPrefilledRef.current = false
  }, [projectSession?.projectId])

  // Auto-select first project render & hydrate SOP brief / style bible once on modal open
  useEffect(() => {
    if (!isOpen) return
    if (!heroImageUrl && projectRenders.length > 0) {
      const first = projectRenders[0]
      if (first?.previewUrl) {
        setHeroImageUrl(first.previewUrl)
        setHeroImageLabel(first.name.replace(/\.[^.]+$/, ''))
      }
    }
    if (!hasAutoPrefilledRef.current) {
      hasAutoPrefilledRef.current = true
      if (storeBrandProfile?.defaultTheme) {
        setBoardTheme(storeBrandProfile.defaultTheme)
      }
      if (sopState?.brief) {
        const b = sopState.brief
        const styleName = b.stylePalette?.styleName?.trim()
        const roomLayout = b.roomLayout?.trim()
        if (styleName) {
          setSpaceName(roomLayout ? `${roomLayout} · ${styleName}` : `客餐厅 · ${styleName}`)
        }
        if (b.stylePalette?.lightingNote?.trim()) {
          setLightingNote(b.stylePalette.lightingNote.trim())
        }
        if (b.stylePalette?.materials?.length) {
          setSubtitle(b.stylePalette.materials.slice(0, 4).join(' · '))
        }
      } else if (activeStyleBible) {
        setSubtitle(activeStyleBible.subtitle)
        setLightingNote(`${activeStyleBible.lightingKelvin} · Ra≥95 无频闪`)
      }
    }
  }, [isOpen, heroImageUrl, projectRenders, sopState?.brief, activeStyleBible, storeBrandProfile?.defaultTheme])

  // Filtered CMF 48 catalog
  const filteredCmfMaterials = useMemo(() => {
    const q = cmfSearch.trim().toLowerCase()
    return CC0_PBR_MATERIALS.filter((m) => {
      if (cmfCategory !== '全部' && m.category !== cmfCategory) return false
      if (!q) return true
      return (
        m.nameZh.toLowerCase().includes(q) ||
        m.nameEn.toLowerCase().includes(q) ||
        m.category.toLowerCase().includes(q)
      )
    })
  }, [cmfCategory, cmfSearch])

  // Filtered RAL 48 library
  const filteredRalColors = useMemo(() => {
    const q = ralSearch.trim().toLowerCase()
    return RAL_ARCHITECTURAL_COLORS.filter((r) => {
      if (ralGroup !== '全部' && r.group !== ralGroup) return false
      if (!q) return true
      return (
        r.code.toLowerCase().includes(q) ||
        r.nameZh.toLowerCase().includes(q) ||
        r.nameEn.toLowerCase().includes(q) ||
        r.usage.toLowerCase().includes(q)
      )
    })
  }, [ralGroup, ralSearch])

  // Safe cached image loader (crossOrigin='anonymous' for external/protocol URLs, never rejects)
  const loadImageSafe = useCallback((url?: string): Promise<HTMLImageElement | null> => {
    const trimmed = url?.trim()
    if (!trimmed) return Promise.resolve(null)
    const cached = imageCacheRef.current.get(trimmed)
    if (cached && cached.complete && cached.naturalWidth > 0) {
      return Promise.resolve(cached)
    }
    return new Promise((resolve) => {
      const img = new Image()
      if (!trimmed.startsWith('data:') && !trimmed.startsWith('blob:')) {
        img.crossOrigin = 'anonymous'
      }
      img.onload = () => {
        if (img.naturalWidth > 0) {
          if (imageCacheRef.current.size >= 36) {
            const oldestKey = imageCacheRef.current.keys().next().value
            if (oldestKey) imageCacheRef.current.delete(oldestKey)
          }
          imageCacheRef.current.set(trimmed, img)
          resolve(img)
        } else {
          resolve(null)
        }
      }
      img.onerror = () => resolve(null)
      img.src = trimmed
    })
  }, [])

  // Real-time 1920x1080 Canvas Render Loop guarded by monotonic renderEpochRef
  useEffect(() => {
    if (!isOpen) return
    const epoch = ++renderEpochRef.current
    setRendering(true)

    const swatchUrls = swatches.slice(0, 4).map((s) => s.imageUrl)
    Promise.all([
      loadImageSafe(heroImageUrl),
      loadImageSafe(brandProfile.logoDataUrl),
      loadImageSafe(brandProfile.qrCodeDataUrl),
      ...swatchUrls.map((u) => loadImageSafe(u))
    ])
      .then(([heroImg, logoImg, qrImg, ...loadedSwatches]) => {
        if (epoch !== renderEpochRef.current) return
        const canvas = canvasRef.current
        if (!canvas) return
        drawMoodboardCanvas(canvas, {
          theme: boardTheme,
          projectTitle: projectName || sopState?.brief?.projectLocation || '全案空间设计提案',
          spaceName,
          subtitle,
          lightingNote,
          showClientSignOff,
          heroLabel: heroImageLabel,
          brandProfile,
          swatches,
          ralChips,
          heroImg,
          logoImg,
          qrImg,
          swatchImgs: loadedSwatches
        })
      })
      .finally(() => {
        if (epoch === renderEpochRef.current) {
          setRendering(false)
        }
      })
  }, [
    isOpen,
    boardTheme,
    projectName,
    sopState?.brief?.projectLocation,
    spaceName,
    subtitle,
    lightingNote,
    showClientSignOff,
    heroImageUrl,
    heroImageLabel,
    brandProfile,
    swatches,
    ralChips,
    loadImageSafe
  ])

  const applyPreset = useCallback(
    (preset: MoodboardPreset) => {
      setActivePresetId(preset.id)
      setBoardTheme(preset.theme)
      setSpaceName(preset.spaceName)
      setSubtitle(preset.subtitle)
      setLightingNote(preset.lightingNote)
      setSwatches(preset.swatches.map((s) => ({ ...s })))
      setRalChips(preset.ralChips.map((r) => ({ ...r })))
      setCmfPickerOpen(false)
      setRalPickerOpen(false)
      pushToast({
        kind: 'info',
        title: `已载入「${preset.label}」情绪板模板`,
        detail: '已同步 4 套标准 CMF 材质样块与 4 枚 RAL 国际建筑色卡'
      })
    },
    [pushToast]
  )

  const handleSyncFromProjectBrief = useCallback(() => {
    const brief = sopState?.brief
    if (!brief && !activeStyleBible) return
    if (brief) {
      const styleName = brief.stylePalette?.styleName?.trim()
      const room = brief.roomLayout?.trim()
      if (styleName) {
        setSpaceName(room ? `${room} · ${styleName}` : `客餐厅 · ${styleName}`)
      }
      if (brief.stylePalette?.lightingNote?.trim()) {
        setLightingNote(brief.stylePalette.lightingNote.trim())
      }
      if (brief.stylePalette?.materials?.length) {
        setSubtitle(brief.stylePalette.materials.slice(0, 4).join(' · '))
      }
    } else if (activeStyleBible) {
      setSpaceName(`核心空间 · ${activeStyleBible.nameZh}`)
      setSubtitle(activeStyleBible.subtitle)
      setLightingNote(`${activeStyleBible.lightingKelvin} · Ra≥95 无频闪`)
    }
    pushToast({
      kind: 'success',
      title: '已同步当前项目任务书 / 风格圣经参数',
      detail: '空间标题、副标题与灯光色温已更新至情绪板'
    })
  }, [sopState?.brief, activeStyleBible, pushToast])

  const updateSwatch = useCallback((idx: number, patch: Partial<MoodboardSwatchSlot>) => {
    setSwatches((prev) => prev.map((item, i) => (i === idx ? { ...item, ...patch } : item)))
  }, [])

  const applyCatalogMaterialToActiveSwatch = useCallback(
    (mat: PbrMaterialSpec) => {
      const finishLabel =
        mat.roughness <= 0.3
          ? '柔光 / 精抛'
          : mat.roughness >= 0.72
            ? '天然哑光肌理'
            : '微哑细腻拉丝'
      const priceHint = mat.unitPriceCny ? ` · 参考 ¥${mat.unitPriceCny}/㎡` : ''
      updateSwatch(activeSwatchIdx, {
        name: mat.nameZh,
        brandModel: `${mat.nameEn} · ${mat.sourceRef}`,
        spec: `${mat.tileScaleMm}mm 模数 · ${finishLabel}${priceHint}`,
        colorHex: mat.baseColor,
        textureKind: inferTextureKind(mat),
        catalogId: mat.id,
        imageUrl: undefined
      })
      setCmfPickerOpen(false)
    },
    [activeSwatchIdx, updateSwatch]
  )

  const updateRalChip = useCallback((idx: number, patch: Partial<MoodboardRalChip>) => {
    setRalChips((prev) => prev.map((item, i) => (i === idx ? { ...item, ...patch } : item)))
  }, [])

  const applyRalColorToActiveChip = useCallback(
    (ral: RalColorSpec) => {
      updateRalChip(activeRalIdx, {
        code: ral.code,
        nameZh: ral.nameZh,
        hex: ral.hex,
        usage: ral.usage
      })
      setRalPickerOpen(false)
    },
    [activeRalIdx, updateRalChip]
  )

  const handleHeroFileChange = useCallback(
    async (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0]
      e.target.value = ''
      if (!file) return
      if (!/^image\/(png|jpe?g|webp)$/i.test(file.type)) {
        pushToast({
          kind: 'warning',
          title: '仅支持 PNG / JPG / WEBP 图片格式',
          detail: file.name
        })
        return
      }
      if (file.size > MAX_UPLOAD_BYTES) {
        pushToast({
          kind: 'warning',
          title: '单张图片不能超过 15 MB',
          detail: '请压缩后再上传至情绪板主视觉'
        })
        return
      }
      try {
        const dataUrl = await readFileAsDataUrl(file)
        setHeroImageUrl(dataUrl)
        setHeroImageLabel(file.name.replace(/\.[^.]+$/, ''))
      } catch (err) {
        pushToast({
          kind: 'error',
          title: '读取本地主视觉图片失败',
          detail: err instanceof Error ? err.message : String(err)
        })
      }
    },
    [pushToast]
  )

  const handleSwatchFileChange = useCallback(
    async (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0]
      e.target.value = ''
      if (!file) return
      if (!/^image\/(png|jpe?g|webp)$/i.test(file.type)) {
        pushToast({
          kind: 'warning',
          title: '仅支持 PNG / JPG / WEBP 材质样块实拍图',
          detail: file.name
        })
        return
      }
      if (file.size > MAX_UPLOAD_BYTES) {
        pushToast({
          kind: 'warning',
          title: '样块图片不能超过 15 MB',
          detail: file.name
        })
        return
      }
      try {
        const dataUrl = await readFileAsDataUrl(file)
        updateSwatch(activeSwatchIdx, { imageUrl: dataUrl })
      } catch (err) {
        pushToast({
          kind: 'error',
          title: '读取样块实拍图失败',
          detail: err instanceof Error ? err.message : String(err)
        })
      }
    },
    [activeSwatchIdx, pushToast, updateSwatch]
  )

  const extractCanvasDataUrl = useCallback((): string | null => {
    const canvas = canvasRef.current
    if (!canvas) {
      pushToast({ kind: 'error', title: '情绪板画布尚未就绪', detail: '请稍后再试' })
      return null
    }
    try {
      return canvas.toDataURL('image/png')
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      pushToast({
        kind: 'warning',
        title: '无法导出受跨域限制的画布图片',
        detail: `检测到远程图片 CORS 限制（${msg}），请改选本地项目效果图或点击上传本地图片后重试。`
      })
      return null
    }
  }, [pushToast])

  const handleDownloadPng = useCallback(() => {
    const dataUrl = extractCanvasDataUrl()
    if (!dataUrl) return
    const safeSpace = sanitizeFileSegment(spaceName)
    const fileName = `CMF情绪板_${safeSpace}.png`
    const link = document.createElement('a')
    link.href = dataUrl
    link.download = fileName
    document.body.appendChild(link)
    link.click()
    document.body.removeChild(link)
    pushToast({
      kind: 'success',
      title: '1080P 高清情绪板 (.png) 已下载',
      detail: `${fileName} · 1920×1080 px`
    })
  }, [extractCanvasDataUrl, pushToast, spaceName])

  const handleSaveToProject = useCallback(async () => {
    if (saving) return
    if (!projectSession) {
      pushToast({
        kind: 'warning',
        title: '尚未连接本地项目会话',
        detail: '请先打开或初始化本地项目后，再将情绪板存入项目成果库。'
      })
      return
    }
    const saveFn = window.workbenchApi?.workspace?.saveDataUrlAsset
    if (!saveFn) {
      pushToast({
        kind: 'warning',
        title: '当前运行环境不支持写入本地项目库',
        detail: '可先点击左侧「下载高清 1080P 情绪板 (.png)」保存至本地磁盘。'
      })
      return
    }

    const dataUrl = extractCanvasDataUrl()
    if (!dataUrl) return

    const safeSpace = sanitizeFileSegment(spaceName)
    const fileName = `CMF情绪板_${safeSpace}.png`
    setSaving(true)
    try {
      const res = await saveFn({ dataUrl, fileName, kind: 'moodboard' })
      await refreshProjectSnapshot()
      setLastSavedFileName(res?.fileName || fileName)
      pushToast({
        kind: 'success',
        title: 'CMF 情绪板已存入项目成果库',
        detail: `${res?.fileName || fileName} 已自动同步至项目效果图与可编辑 PPTX / 客户交付中心，可直接勾选汇报！`
      })
    } catch (err) {
      pushToast({
        kind: 'error',
        title: '存入项目成果库失败',
        detail: err instanceof Error ? err.message : String(err)
      })
    } finally {
      setSaving(false)
    }
  }, [extractCanvasDataUrl, projectSession, pushToast, refreshProjectSnapshot, saving, spaceName])

  // Strict Rules of Hooks: Early return ONLY after ALL hooks are declared
  if (!isOpen) return null

  const activeSwatch = swatches[activeSwatchIdx] ?? swatches[0]
  const activeRal = ralChips[activeRalIdx] ?? ralChips[0]
  const hasProject = Boolean(projectSession)

  return (
    <div
      className="fixed inset-0 z-[61] flex items-center justify-center bg-black/65 backdrop-blur-md p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) handleClose()
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="空间物料情绪板工坊"
        className="apple-modal-panel w-full max-w-[1380px] h-[90vh] max-h-[860px] flex flex-col overflow-hidden rounded-2xl border"
        style={{
          borderColor: 'var(--border-strong)',
          color: 'var(--text-primary)'
        }}
      >
        {/* Top Studio Header Bar */}
        <div
          className="h-14 shrink-0 px-4 flex items-center justify-between gap-3"
          style={{
            background: 'var(--bg-surface)',
            borderBottom: '1px solid var(--border-default)'
          }}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <div
              className="w-8 h-8 rounded-[10px] shrink-0 flex items-center justify-center"
              style={{
                background: 'var(--accent-brass-soft)',
                border: '1px solid var(--accent-brass-border)',
                color: 'var(--accent-brass)'
              }}
            >
              <SwatchBook className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="text-[13.5px] font-semibold leading-tight truncate">
                空间物料情绪板工坊 · CMF Moodboard Studio
              </div>
              <div className="text-[10.5px] truncate" style={{ color: 'var(--text-muted)' }}>
                1920×1080 建筑汇报级选样签字板 · 自动同步工作室白标落款与 48 套 CMF / RAL 库
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {/* 1-Click Architectural Presets */}
            <div className="hidden lg:flex items-center gap-1">
              {MOODBOARD_PRESETS.map((preset) => {
                const isSelected = activePresetId === preset.id
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => applyPreset(preset)}
                    className="px-2.5 py-1.5 rounded-[8px] text-[11px] font-medium whitespace-nowrap cursor-pointer transition-colors"
                    style={{
                      background: isSelected ? 'var(--accent-brass-soft)' : 'var(--bg-elevated)',
                      color: isSelected ? 'var(--accent-brass)' : 'var(--text-secondary)',
                      border: `1px solid ${isSelected ? 'var(--accent-brass-border)' : 'var(--border-default)'}`
                    }}
                  >
                    {preset.label}
                  </button>
                )
              })}
            </div>

            {/* Board Theme Segmented Toggle */}
            <div className="wb-seg-track flex items-center gap-0.5 p-[3px] rounded-[9px]">
              <button
                type="button"
                onClick={() => setBoardTheme('obsidian')}
                className={`px-2 py-1 rounded-[6px] text-[11px] font-medium flex items-center gap-1 cursor-pointer transition-colors ${
                  boardTheme === 'obsidian' ? 'wb-btn-primary' : ''
                }`}
                style={
                  boardTheme === 'obsidian' ? undefined : { color: 'var(--text-secondary)' }
                }
              >
                <Moon className="w-3 h-3" />
                <span>黑曜石画廊 Obsidian</span>
              </button>
              <button
                type="button"
                onClick={() => setBoardTheme('ivory')}
                className={`px-2 py-1 rounded-[6px] text-[11px] font-medium flex items-center gap-1 cursor-pointer transition-colors ${
                  boardTheme === 'ivory' ? 'wb-btn-primary' : ''
                }`}
                style={boardTheme === 'ivory' ? undefined : { color: 'var(--text-secondary)' }}
              >
                <Sun className="w-3 h-3" />
                <span>象牙纸本 Ivory</span>
              </button>
            </div>

            <button
              type="button"
              onClick={handleClose}
              aria-label="关闭情绪板工坊"
              className="wb-btn-secondary p-1.5 rounded-[8px] cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Two-Column Studio Workspace */}
        <div className="flex-1 min-h-0 flex overflow-hidden">
          {/* Left Control Column (390px scrollable) */}
          <aside
            className="w-[390px] shrink-0 overflow-y-auto p-3.5 space-y-4"
            style={{
              background: 'var(--bg-base)',
              borderRight: '1px solid var(--border-default)'
            }}
          >
            {/* Compact Preset Row on narrower viewports */}
            <div className="flex lg:hidden items-center gap-1.5 flex-wrap">
              {MOODBOARD_PRESETS.map((preset) => {
                const isSelected = activePresetId === preset.id
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => applyPreset(preset)}
                    className="px-2 py-1 rounded-[7px] text-[11px] font-medium cursor-pointer"
                    style={{
                      background: isSelected ? 'var(--accent-brass-soft)' : 'var(--bg-elevated)',
                      color: isSelected ? 'var(--accent-brass)' : 'var(--text-secondary)',
                      border: `1px solid ${isSelected ? 'var(--accent-brass-border)' : 'var(--border-default)'}`
                    }}
                  >
                    {preset.label}
                  </button>
                )
              })}
            </div>

            {/* Section 1: 基础版头 */}
            <section
              className="rounded-xl p-3 space-y-2.5"
              style={{
                background: 'var(--bg-elevated)',
                border: '1px solid var(--border-default)'
              }}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-[12px] font-semibold">
                  <PenLine className="w-3.5 h-3.5" style={{ color: 'var(--accent-brass)' }} />
                  <span>基础版头与签字栏</span>
                </div>
                {(sopState?.brief || activeStyleBible) && (
                  <button
                    type="button"
                    onClick={handleSyncFromProjectBrief}
                    className="px-2 py-0.5 rounded-[6px] text-[10.5px] font-medium flex items-center gap-1 cursor-pointer transition-colors"
                    style={{
                      background: 'var(--accent-brass-soft)',
                      color: 'var(--accent-brass)',
                      border: '1px solid var(--accent-brass-border)'
                    }}
                  >
                    <Wand2 className="w-3 h-3" />
                    <span>同步项目任务书</span>
                  </button>
                )}
              </div>

              <div className="space-y-1">
                <label className="block text-[10.5px]" style={{ color: 'var(--text-secondary)' }}>
                  空间名称 / 版头主标题
                </label>
                <input
                  type="text"
                  value={spaceName}
                  onChange={(e) => setSpaceName(e.target.value)}
                  placeholder="例如：客餐厅 · 轻法式温柔静谧"
                  className="apple-input w-full px-2.5 py-1.5 rounded-[8px] text-[12px]"
                />
              </div>

              <div className="space-y-1">
                <label className="block text-[10.5px]" style={{ color: 'var(--text-secondary)' }}>
                  副标题 / 材质风格综述
                </label>
                <input
                  type="text"
                  value={subtitle}
                  onChange={(e) => setSubtitle(e.target.value)}
                  placeholder="例如：暖橡鱼骨拼 · 爵士白大理石 · 拉丝香槟铜"
                  className="apple-input w-full px-2.5 py-1.5 rounded-[8px] text-[11.5px]"
                />
              </div>

              <div className="space-y-1">
                <label className="block text-[10.5px]" style={{ color: 'var(--text-secondary)' }}>
                  灯光色温与氛围备注
                </label>
                <input
                  type="text"
                  value={lightingNote}
                  onChange={(e) => setLightingNote(e.target.value)}
                  placeholder="例如：3000K 暖白主光 · 2700K 镜前/柜内灯带 · Ra≥95"
                  className="apple-input w-full px-2.5 py-1.5 rounded-[8px] text-[11.5px]"
                />
              </div>

              <div
                className="pt-2 flex items-center justify-between gap-2"
                style={{ borderTop: '1px solid var(--border-subtle)' }}
              >
                <label className="flex items-center gap-2 text-[11.5px] cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={showClientSignOff}
                    onChange={(e) => setShowClientSignOff(e.target.checked)}
                    className="rounded cursor-pointer"
                    style={{ accentColor: 'var(--accent-brass)' }}
                  />
                  <span>显示业主选样签字栏</span>
                </label>
                <span
                  className="text-[10px] px-2 py-0.5 rounded-full truncate max-w-[165px]"
                  style={{
                    background: 'var(--bg-surface)',
                    color: 'var(--text-muted)',
                    border: '1px solid var(--border-subtle)'
                  }}
                  title={`当前白标工作室：${brandProfile.studioName} / ${brandProfile.leadDesigner}`}
                >
                  白标：{brandProfile.studioName}
                </span>
              </div>
            </section>

            {/* Section 2: 主视觉效果图 (Hero Render) */}
            <section
              className="rounded-xl p-3 space-y-2.5"
              style={{
                background: 'var(--bg-elevated)',
                border: '1px solid var(--border-default)'
              }}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-[12px] font-semibold">
                  <ImageIcon className="w-3.5 h-3.5" style={{ color: 'var(--accent-brass)' }} />
                  <span>主视觉效果图 (Hero Render)</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => heroUploadRef.current?.click()}
                    className="wb-btn-secondary px-2 py-1 rounded-[7px] text-[10.5px] flex items-center gap-1 cursor-pointer"
                  >
                    <Upload className="w-3 h-3" />
                    <span>上传本地图</span>
                  </button>
                  {heroImageUrl && (
                    <button
                      type="button"
                      onClick={() => {
                        setHeroImageUrl('')
                        setHeroImageLabel('')
                      }}
                      title="恢复建筑留白氛围底图"
                      className="wb-btn-secondary p-1 rounded-[7px] cursor-pointer"
                    >
                      <RotateCcw className="w-3 h-3" />
                    </button>
                  )}
                </div>
              </div>

              <input
                ref={heroUploadRef}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                onChange={handleHeroFileChange}
                className="hidden"
              />

              {projectRenders.length > 0 ? (
                <div className="flex items-center gap-2 overflow-x-auto pb-1">
                  {projectRenders.map((asset) => {
                    const selected = heroImageUrl === asset.previewUrl
                    const cleanTitle = asset.name.replace(/\.[^.]+$/, '')
                    return (
                      <button
                        key={asset.id}
                        type="button"
                        onClick={() => {
                          setHeroImageUrl(asset.previewUrl || '')
                          setHeroImageLabel(cleanTitle)
                        }}
                        className="relative shrink-0 w-[96px] rounded-[9px] overflow-hidden text-left cursor-pointer transition-all"
                        style={{
                          background: 'var(--bg-surface)',
                          border: `1.5px solid ${selected ? 'var(--accent-brass)' : 'var(--border-default)'}`
                        }}
                      >
                        <div className="w-full h-[54px] overflow-hidden">
                          <img
                            src={asset.previewUrl}
                            alt={cleanTitle}
                            className="w-full h-full object-cover"
                          />
                        </div>
                        <div
                          className="px-1.5 py-1 text-[10px] truncate"
                          style={{
                            color: selected ? 'var(--accent-brass)' : 'var(--text-secondary)'
                          }}
                        >
                          {cleanTitle}
                        </div>
                        {selected && (
                          <span
                            className="wb-btn-primary absolute top-1 right-1 w-4 h-4 rounded-full flex items-center justify-center"
                          >
                            <Check className="w-2.5 h-2.5" />
                          </span>
                        )}
                      </button>
                    )
                  })}
                </div>
              ) : (
                <div
                  className="rounded-[9px] px-2.5 py-2 text-[11px] leading-relaxed"
                  style={{
                    background: 'var(--bg-surface)',
                    color: 'var(--text-muted)',
                    border: '1px dashed var(--border-default)'
                  }}
                >
                  当前项目尚无实景效果图；可点击上方「上传本地图」导入，或直接使用画布内置的建筑留白氛围版式。
                </div>
              )}
            </section>

            {/* Section 3: 4 张核心材质色卡 (4 Material Swatches) */}
            <section
              className="rounded-xl p-3 space-y-2.5"
              style={{
                background: 'var(--bg-elevated)',
                border: '1px solid var(--border-default)'
              }}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-[12px] font-semibold">
                  <Layers className="w-3.5 h-3.5" style={{ color: 'var(--accent-brass)' }} />
                  <span>4 张核心材质色卡 (CMF)</span>
                </div>
                <span className="text-[10.5px]" style={{ color: 'var(--text-muted)' }}>
                  点击卡片切换编辑
                </span>
              </div>

              {/* 4-Slot Compact Selector Grid */}
              <div className="grid grid-cols-2 gap-2">
                {swatches.map((sw, idx) => {
                  const isActive = activeSwatchIdx === idx
                  return (
                    <button
                      key={sw.id}
                      type="button"
                      onClick={() => {
                        setActiveSwatchIdx(idx)
                      }}
                      className="p-2 rounded-[9px] text-left flex items-center gap-2 cursor-pointer transition-colors"
                      style={{
                        background: isActive ? 'var(--accent-brass-soft)' : 'var(--bg-surface)',
                        border: `1px solid ${isActive ? 'var(--accent-brass-border)' : 'var(--border-subtle)'}`
                      }}
                    >
                      <div
                        className="w-9 h-9 rounded-[7px] shrink-0 overflow-hidden relative"
                        style={{
                          background: sw.colorHex,
                          border: '1px solid var(--border-default)'
                        }}
                      >
                        {sw.imageUrl && (
                          <img
                            src={sw.imageUrl}
                            alt={sw.name}
                            className="w-full h-full object-cover"
                          />
                        )}
                        <span
                          className="absolute bottom-0 right-0 text-[8.5px] font-mono px-1 rounded-tl"
                          style={{
                            background: 'rgba(13, 14, 18, 0.75)',
                            color: '#f5f2eb'
                          }}
                        >
                          0{idx + 1}
                        </span>
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="text-[11px] font-semibold truncate">{sw.name}</div>
                        <div className="text-[9.5px] truncate" style={{ color: 'var(--text-muted)' }}>
                          {sw.brandModel}
                        </div>
                      </div>
                    </button>
                  )
                })}
              </div>

              {/* Active Swatch Editor */}
              {activeSwatch && (
                <div
                  className="rounded-[10px] p-2.5 space-y-2"
                  style={{
                    background: 'var(--bg-surface)',
                    border: '1px solid var(--border-default)'
                  }}
                >
                  <div className="flex items-center justify-between gap-1.5">
                    <span
                      className="text-[11px] font-semibold"
                      style={{ color: 'var(--accent-brass)' }}
                    >
                      正在编辑样块 0{activeSwatchIdx + 1}
                    </span>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => setCmfPickerOpen((v) => !v)}
                        className="px-2 py-1 rounded-[6px] text-[10.5px] font-medium cursor-pointer"
                        style={{
                          background: cmfPickerOpen
                            ? 'var(--accent-brass-soft)'
                            : 'var(--bg-elevated)',
                          color: cmfPickerOpen ? 'var(--accent-brass)' : 'var(--text-primary)',
                          border: `1px solid ${cmfPickerOpen ? 'var(--accent-brass-border)' : 'var(--border-default)'}`
                        }}
                      >
                        48 材质库速选
                      </button>
                      <button
                        type="button"
                        onClick={() => swatchUploadRef.current?.click()}
                        className="wb-btn-secondary px-2 py-1 rounded-[6px] text-[10.5px] flex items-center gap-1 cursor-pointer"
                        title="上传真实材料样块照片"
                      >
                        <Upload className="w-3 h-3" />
                        <span>实拍</span>
                      </button>
                      {activeSwatch.imageUrl && (
                        <button
                          type="button"
                          onClick={() => updateSwatch(activeSwatchIdx, { imageUrl: undefined })}
                          className="wb-btn-secondary p-1 rounded-[6px] cursor-pointer"
                          title="清除样块实拍，恢复程序化肌理"
                        >
                          <RotateCcw className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                  </div>

                  <input
                    ref={swatchUploadRef}
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    onChange={handleSwatchFileChange}
                    className="hidden"
                  />

                  {/* Inline CMF 48 Material Picker Drawer */}
                  {cmfPickerOpen && (
                    <div
                      className="rounded-[9px] p-2 space-y-2"
                      style={{
                        background: 'var(--bg-base)',
                        border: '1px solid var(--accent-brass-border)'
                      }}
                    >
                      <div className="relative">
                        <Search
                          className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2"
                          style={{ color: 'var(--text-muted)' }}
                        />
                        <input
                          type="text"
                          value={cmfSearch}
                          onChange={(e) => setCmfSearch(e.target.value)}
                          placeholder="搜索 48 种 CMF 材质（如橡木、洞石、微水泥…）"
                          className="apple-input w-full pl-8 pr-2.5 py-1 rounded-[7px] text-[11px]"
                        />
                      </div>

                      <div className="flex items-center gap-1 flex-wrap">
                        {MATERIAL_CATEGORIES.map((cat) => {
                          const active = cmfCategory === cat
                          return (
                            <button
                              key={cat}
                              type="button"
                              onClick={() => setCmfCategory(cat)}
                              className="px-1.5 py-0.5 rounded-[5px] text-[10px] cursor-pointer"
                              style={{
                                background: active ? 'var(--accent-brass-soft)' : 'var(--bg-elevated)',
                                color: active ? 'var(--accent-brass)' : 'var(--text-secondary)',
                                border: `1px solid ${active ? 'var(--accent-brass-border)' : 'var(--border-subtle)'}`
                              }}
                            >
                              {cat}
                            </button>
                          )
                        })}
                      </div>

                      <div className="max-h-[170px] overflow-y-auto grid grid-cols-2 gap-1.5 pr-0.5">
                        {filteredCmfMaterials.map((mat) => (
                          <button
                            key={mat.id}
                            type="button"
                            onClick={() => applyCatalogMaterialToActiveSwatch(mat)}
                            className="p-1.5 rounded-[7px] text-left flex items-center gap-2 cursor-pointer transition-colors"
                            style={{
                              background:
                                activeSwatch.catalogId === mat.id
                                  ? 'var(--accent-brass-soft)'
                                  : 'var(--bg-elevated)',
                              border: `1px solid ${
                                activeSwatch.catalogId === mat.id
                                  ? 'var(--accent-brass-border)'
                                  : 'var(--border-subtle)'
                              }`
                            }}
                          >
                            <span
                              className="w-5 h-5 rounded-[5px] shrink-0"
                              style={{
                                background: mat.baseColor,
                                border: '1px solid var(--border-default)'
                              }}
                            />
                            <div className="min-w-0 flex-1">
                              <div className="text-[10.5px] font-medium truncate">{mat.nameZh}</div>
                              <div
                                className="text-[9px] truncate"
                                style={{ color: 'var(--text-muted)' }}
                              >
                                {mat.unitPriceCny ? `¥${mat.unitPriceCny}/㎡` : mat.category}
                              </div>
                            </div>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  <div className="space-y-1.5">
                    <input
                      type="text"
                      value={activeSwatch.name}
                      onChange={(e) => updateSwatch(activeSwatchIdx, { name: e.target.value })}
                      placeholder="材质名称（如：鱼骨拼实木复合地板）"
                      className="apple-input w-full px-2.5 py-1.5 rounded-[7px] text-[11.5px]"
                    />
                    <input
                      type="text"
                      value={activeSwatch.brandModel}
                      onChange={(e) =>
                        updateSwatch(activeSwatchIdx, { brandModel: e.target.value })
                      }
                      placeholder="品牌 / 型号（如：圣象 / 原木暖橡 F-08）"
                      className="apple-input w-full px-2.5 py-1.5 rounded-[7px] text-[11px]"
                    />
                    <input
                      type="text"
                      value={activeSwatch.spec}
                      onChange={(e) => updateSwatch(activeSwatchIdx, { spec: e.target.value })}
                      placeholder="规格工艺 / 订货周期（如：15mm · 哑光拉丝 · 15 天）"
                      className="apple-input w-full px-2.5 py-1.5 rounded-[7px] text-[11px]"
                    />
                    <div className="flex items-center gap-2 pt-0.5">
                      <label
                        className="flex items-center gap-1.5 px-2 py-1 rounded-[7px] text-[10.5px] cursor-pointer shrink-0"
                        style={{
                          background: 'var(--bg-base)',
                          border: '1px solid var(--border-default)'
                        }}
                      >
                        <input
                          type="color"
                          value={activeSwatch.colorHex}
                          onChange={(e) =>
                            updateSwatch(activeSwatchIdx, { colorHex: e.target.value })
                          }
                          className="w-4 h-4 rounded cursor-pointer border-0 bg-transparent p-0"
                        />
                        <span className="font-mono text-[10.5px]">
                          {activeSwatch.colorHex.toUpperCase()}
                        </span>
                      </label>
                      <select
                        value={activeSwatch.textureKind}
                        onChange={(e) =>
                          updateSwatch(activeSwatchIdx, {
                            textureKind: e.target.value as SwatchTextureKind
                          })
                        }
                        className="apple-input flex-1 px-2 py-1 rounded-[7px] text-[11px]"
                      >
                        {TEXTURE_KIND_LABELS.map((t) => (
                          <option key={t.id} value={t.id}>
                            肌理：{t.label}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                </div>
              )}
            </section>

            {/* Section 4: 4 枚主色调色芯片 (4 RAL Color Chips) */}
            <section
              className="rounded-xl p-3 space-y-2.5"
              style={{
                background: 'var(--bg-elevated)',
                border: '1px solid var(--border-default)'
              }}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-[12px] font-semibold">
                  <Palette className="w-3.5 h-3.5" style={{ color: 'var(--accent-brass)' }} />
                  <span>4 枚主色调色芯片 (RAL 48 色库)</span>
                </div>
                <button
                  type="button"
                  onClick={() => setRalPickerOpen((v) => !v)}
                  className="px-2 py-0.5 rounded-[6px] text-[10.5px] font-medium cursor-pointer"
                  style={{
                    background: ralPickerOpen ? 'var(--accent-brass-soft)' : 'var(--bg-surface)',
                    color: ralPickerOpen ? 'var(--accent-brass)' : 'var(--text-secondary)',
                    border: `1px solid ${ralPickerOpen ? 'var(--accent-brass-border)' : 'var(--border-default)'}`
                  }}
                >
                  {ralPickerOpen ? '收起色库' : '挑选 RAL 色卡'}
                </button>
              </div>

              {/* 4 RAL Chip Selector */}
              <div className="grid grid-cols-4 gap-1.5">
                {ralChips.map((chip, idx) => {
                  const isActive = activeRalIdx === idx
                  return (
                    <button
                      key={`${chip.code}-${idx}`}
                      type="button"
                      onClick={() => setActiveRalIdx(idx)}
                      className="rounded-[8px] overflow-hidden text-left cursor-pointer transition-all"
                      style={{
                        background: 'var(--bg-surface)',
                        border: `1.5px solid ${isActive ? 'var(--accent-brass)' : 'var(--border-default)'}`
                      }}
                    >
                      <div
                        className="h-7 w-full"
                        style={{
                          background: chip.hex,
                          borderBottom: '1px solid var(--border-subtle)'
                        }}
                      />
                      <div className="px-1.5 py-1">
                        <div className="text-[9.5px] font-mono font-semibold truncate">
                          {chip.code}
                        </div>
                        <div className="text-[9.5px] truncate" style={{ color: 'var(--text-muted)' }}>
                          {chip.nameZh}
                        </div>
                      </div>
                    </button>
                  )
                })}
              </div>

              {/* Active RAL Chip Fine Editor */}
              {activeRal && (
                <div className="flex items-center gap-1.5">
                  <label
                    className="flex items-center gap-1 px-2 py-1 rounded-[7px] cursor-pointer shrink-0"
                    style={{
                      background: 'var(--bg-base)',
                      border: '1px solid var(--border-default)'
                    }}
                    title="自定义色号 Hex"
                  >
                    <input
                      type="color"
                      value={activeRal.hex}
                      onChange={(e) => updateRalChip(activeRalIdx, { hex: e.target.value })}
                      className="w-4 h-4 rounded cursor-pointer border-0 bg-transparent p-0"
                    />
                  </label>
                  <input
                    type="text"
                    value={activeRal.code}
                    onChange={(e) => updateRalChip(activeRalIdx, { code: e.target.value })}
                    placeholder="RAL 9010"
                    className="apple-input w-[96px] px-2 py-1 rounded-[7px] text-[11px] font-mono"
                  />
                  <input
                    type="text"
                    value={activeRal.nameZh}
                    onChange={(e) => updateRalChip(activeRalIdx, { nameZh: e.target.value })}
                    placeholder="色号中文名称"
                    className="apple-input flex-1 min-w-0 px-2 py-1 rounded-[7px] text-[11px]"
                  />
                </div>
              )}

              {/* Inline RAL 48 Color Library Drawer */}
              {ralPickerOpen && (
                <div
                  className="rounded-[9px] p-2 space-y-2"
                  style={{
                    background: 'var(--bg-base)',
                    border: '1px solid var(--accent-brass-border)'
                  }}
                >
                  <div className="relative">
                    <Search
                      className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2"
                      style={{ color: 'var(--text-muted)' }}
                    />
                    <input
                      type="text"
                      value={ralSearch}
                      onChange={(e) => setRalSearch(e.target.value)}
                      placeholder="搜索 RAL 编号、奶油白、暖灰、陶土、森绿…"
                      className="apple-input w-full pl-8 pr-2.5 py-1 rounded-[7px] text-[11px]"
                    />
                  </div>

                  <div className="flex items-center gap-1 flex-wrap">
                    {RAL_GROUPS.map((g) => {
                      const active = ralGroup === g
                      return (
                        <button
                          key={g}
                          type="button"
                          onClick={() => setRalGroup(g)}
                          className="px-1.5 py-0.5 rounded-[5px] text-[10px] cursor-pointer"
                          style={{
                            background: active ? 'var(--accent-brass-soft)' : 'var(--bg-elevated)',
                            color: active ? 'var(--accent-brass)' : 'var(--text-secondary)',
                            border: `1px solid ${active ? 'var(--accent-brass-border)' : 'var(--border-subtle)'}`
                          }}
                        >
                          {g}
                        </button>
                      )
                    })}
                  </div>

                  <div className="max-h-[168px] overflow-y-auto grid grid-cols-3 gap-1.5 pr-0.5">
                    {filteredRalColors.map((ral) => (
                      <button
                        key={ral.code}
                        type="button"
                        title={`${ral.code} ${ral.nameZh} · ${ral.usage}`}
                        onClick={() => applyRalColorToActiveChip(ral)}
                        className="rounded-[7px] overflow-hidden text-left cursor-pointer transition-colors"
                        style={{
                          background: 'var(--bg-elevated)',
                          border: `1px solid ${
                            activeRal?.code === ral.code
                              ? 'var(--accent-brass)'
                              : 'var(--border-subtle)'
                          }`
                        }}
                      >
                        <div
                          className="h-5 w-full"
                          style={{
                            background: ral.hex,
                            borderBottom: '1px solid var(--border-subtle)'
                          }}
                        />
                        <div className="px-1.5 py-1">
                          <div className="text-[9.5px] font-mono font-semibold truncate">
                            {ral.code}
                          </div>
                          <div
                            className="text-[9.5px] truncate"
                            style={{ color: 'var(--text-secondary)' }}
                          >
                            {ral.nameZh}
                          </div>
                        </div>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </section>
          </aside>

          {/* Right Live 16:9 Canvas Preview & Export Column */}
          <div
            className="flex-1 min-w-0 flex flex-col overflow-hidden"
            style={{ background: 'var(--bg-canvas)' }}
          >
            {/* Preview Status Strip */}
            <div
              className="h-10 shrink-0 px-5 flex items-center justify-between gap-2 text-[11px]"
              style={{
                background: 'var(--bg-elevated)',
                borderBottom: '1px solid var(--border-subtle)',
                color: 'var(--text-secondary)'
              }}
            >
              <div className="flex items-center gap-2 min-w-0">
                <span
                  className="w-2 h-2 rounded-full shrink-0"
                  style={{
                    background: rendering ? 'var(--accent-brass)' : '#10b981'
                  }}
                />
                <span className="truncate">
                  实时 16:9 汇报级画幅预览 · 1920 × 1080 px（
                  {boardTheme === 'obsidian' ? '黑曜石画廊 Obsidian' : '象牙纸本 Ivory'}）
                </span>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {lastSavedFileName && (
                  <span
                    className="px-2 py-0.5 rounded-full text-[10px] truncate max-w-[220px]"
                    style={{
                      background: 'var(--accent-brass-soft)',
                      color: 'var(--accent-brass)',
                      border: '1px solid var(--accent-brass-border)'
                    }}
                  >
                    已入库：{lastSavedFileName}
                  </span>
                )}
                <span style={{ color: 'var(--text-muted)' }}>
                  主案：{brandProfile.leadDesigner}
                </span>
              </div>
            </div>

            {/* Live 1920x1080 Responsive Canvas Viewport */}
            <div className="flex-1 min-h-0 flex items-center justify-center p-5 overflow-hidden">
              <canvas
                ref={canvasRef}
                width={CANVAS_W}
                height={CANVAS_H}
                className="max-w-full max-h-full w-auto h-auto aspect-video object-contain rounded-xl shadow-2xl border"
                style={{ borderColor: 'var(--border-strong)' }}
              />
            </div>

            {/* Bottom Export Action Bar */}
            <div
              className="shrink-0 px-5 py-3 flex items-center justify-between gap-3 flex-wrap"
              style={{
                background: 'var(--bg-elevated)',
                borderTop: '1px solid var(--border-default)'
              }}
            >
              <div className="text-[11px] min-w-0" style={{ color: 'var(--text-secondary)' }}>
                <span className="font-medium" style={{ color: 'var(--text-primary)' }}>
                  {projectName || '当前工作区'}
                </span>
                <span className="mx-1.5 opacity-50">·</span>
                <span>4 材质样块 + 4 RAL 色卡</span>
                <span className="mx-1.5 opacity-50">·</span>
                <span>{showClientSignOff ? '含业主选样签字栏' : '纯展示版'}</span>
              </div>

              <div className="flex items-center gap-2.5 shrink-0">
                <button
                  type="button"
                  onClick={handleDownloadPng}
                  className="wb-btn-secondary px-3.5 py-2 rounded-[10px] text-[12px] font-medium flex items-center gap-1.5 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>下载高清 1080P 情绪板 (.png)</span>
                </button>

                <button
                  type="button"
                  disabled={saving || !hasProject}
                  onClick={handleSaveToProject}
                  title={
                    hasProject
                      ? '保存高清情绪板至当前项目成果库，自动同步进 PPTX 与客户交付中心'
                      : '请先打开或初始化本地项目后再存入项目成果库'
                  }
                  className="wb-btn-primary px-4 py-2 rounded-[10px] text-[12px] flex items-center gap-1.5 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {saving ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Sparkles className="w-3.5 h-3.5" />
                  )}
                  <span>
                    {saving
                      ? '正在存入项目成果库…'
                      : '✦ 存入项目成果库（同步进 PPTX / 交付中心）'}
                  </span>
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
