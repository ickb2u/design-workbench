import * as THREE from 'three'

export type SurfaceSlot = 'floor' | 'wall' | 'furniture'

export type StudioPbrPattern =
  | 'microcement'
  | 'herringbone-wood'
  | 'oak-plank'
  | 'calacatta-marble'
  | 'travertine'
  | 'matte-tile'
  | 'eggshell-plaster'
  | 'oak-slat'
  | 'venetian-plaster'
  | 'walnut-panel'
  | 'linen-fabric'
  | 'saddle-leather'
  | 'matte-lacquer'
  | 'brushed-brass'

export interface StudioPbrPreset {
  id: string
  slot: SurfaceSlot
  nameZh: string
  swatchHex: string
  pattern: StudioPbrPattern
  baseHex: string
  accentHex: string
  roughness: number
  metalness: number
  bumpScale: number
  tileSizeM: number // physical real-world repeat size in meters (e.g. 1.2m)
}

export interface StudioSurfaceMaterials {
  floorId: string
  wallId: string
  furnitureId: string
  customFloorDataUrl?: string
  customFloorName?: string
  customWallDataUrl?: string
  customWallName?: string
  tileScale?: number // default 1.0 (0.5..2.5)
}

export const DEFAULT_SURFACE_MATERIALS: StudioSurfaceMaterials = {
  floorId: 'floor-oak-plank',
  wallId: 'wall-eggshell-plaster',
  furnitureId: 'furn-linen-warm',
  tileScale: 1
}

export const STUDIO_PBR_PRESETS: StudioPbrPreset[] = [
  // ===== 地面材质 (6) =====
  {
    id: 'floor-microcement',
    slot: 'floor',
    nameZh: '暖灰微水泥',
    swatchHex: '#aea89f',
    pattern: 'microcement',
    baseHex: '#b8b2a9',
    accentHex: '#948c82',
    roughness: 0.78,
    metalness: 0.02,
    bumpScale: 0.015,
    tileSizeM: 1.6
  },
  {
    id: 'floor-herringbone-walnut',
    slot: 'floor',
    nameZh: '胡桃木人字拼',
    swatchHex: '#684831',
    pattern: 'herringbone-wood',
    baseHex: '#735037',
    accentHex: '#4a311f',
    roughness: 0.56,
    metalness: 0.04,
    bumpScale: 0.022,
    tileSizeM: 1.2
  },
  {
    id: 'floor-oak-plank',
    slot: 'floor',
    nameZh: '烟熏橡木直拼',
    swatchHex: '#947757',
    pattern: 'oak-plank',
    baseHex: '#9e805f',
    accentHex: '#6c5339',
    roughness: 0.62,
    metalness: 0.03,
    bumpScale: 0.02,
    tileSizeM: 1.4
  },
  {
    id: 'floor-calacatta-marble',
    slot: 'floor',
    nameZh: '鱼肚白大理石',
    swatchHex: '#ebe7df',
    pattern: 'calacatta-marble',
    baseHex: '#f3f0ea',
    accentHex: '#a9a093',
    roughness: 0.22,
    metalness: 0.05,
    bumpScale: 0.008,
    tileSizeM: 1.8
  },
  {
    id: 'floor-travertine-slab',
    slot: 'floor',
    nameZh: '米黄洞石大板',
    swatchHex: '#d7c8b0',
    pattern: 'travertine',
    baseHex: '#e0d3be',
    accentHex: '#b6a183',
    roughness: 0.64,
    metalness: 0.02,
    bumpScale: 0.026,
    tileSizeM: 1.5
  },
  {
    id: 'floor-matte-tile',
    slot: 'floor',
    nameZh: '哑光浅灰岩板',
    swatchHex: '#b2b2ae',
    pattern: 'matte-tile',
    baseHex: '#babab6',
    accentHex: '#8a8a86',
    roughness: 0.58,
    metalness: 0.04,
    bumpScale: 0.012,
    tileSizeM: 1.2
  },

  // ===== 墙面材质 (6) =====
  {
    id: 'wall-eggshell-plaster',
    slot: 'wall',
    nameZh: '蛋壳光暖白漆',
    swatchHex: '#ece8e0',
    pattern: 'eggshell-plaster',
    baseHex: '#f0ece5',
    accentHex: '#dad4c8',
    roughness: 0.76,
    metalness: 0.01,
    bumpScale: 0.008,
    tileSizeM: 1.5
  },
  {
    id: 'wall-travertine-natural',
    slot: 'wall',
    nameZh: '米黄天然洞石',
    swatchHex: '#d9cab3',
    pattern: 'travertine',
    baseHex: '#e2d6c2',
    accentHex: '#b8a385',
    roughness: 0.68,
    metalness: 0.02,
    bumpScale: 0.028,
    tileSizeM: 1.4
  },
  {
    id: 'wall-microcement-art',
    slot: 'wall',
    nameZh: '微水泥艺术肌理',
    swatchHex: '#c2bab0',
    pattern: 'microcement',
    baseHex: '#cbc4ba',
    accentHex: '#a39a8e',
    roughness: 0.82,
    metalness: 0.02,
    bumpScale: 0.018,
    tileSizeM: 1.6
  },
  {
    id: 'wall-oak-slat',
    slot: 'wall',
    nameZh: '烟熏橡木格栅',
    swatchHex: '#806346',
    pattern: 'oak-slat',
    baseHex: '#8f6f4f',
    accentHex: '#2f2115',
    roughness: 0.64,
    metalness: 0.03,
    bumpScale: 0.045,
    tileSizeM: 0.9
  },
  {
    id: 'wall-venetian-plaster',
    slot: 'wall',
    nameZh: '威尼斯石膏灰',
    swatchHex: '#bab8b2',
    pattern: 'venetian-plaster',
    baseHex: '#c7c5c0',
    accentHex: '#96938d',
    roughness: 0.48,
    metalness: 0.04,
    bumpScale: 0.014,
    tileSizeM: 1.5
  },
  {
    id: 'wall-walnut-panel',
    slot: 'wall',
    nameZh: '黑胡桃木饰面',
    swatchHex: '#523826',
    pattern: 'walnut-panel',
    baseHex: '#5c402c',
    accentHex: '#352215',
    roughness: 0.55,
    metalness: 0.04,
    bumpScale: 0.022,
    tileSizeM: 1.3
  },

  // ===== 家具木作 (6) =====
  {
    id: 'furn-linen-warm',
    slot: 'furniture',
    nameZh: '暖灰亚麻布艺',
    swatchHex: '#bfb5a8',
    pattern: 'linen-fabric',
    baseHex: '#cabfb2',
    accentHex: '#9c9285',
    roughness: 0.9,
    metalness: 0.01,
    bumpScale: 0.024,
    tileSizeM: 0.6
  },
  {
    id: 'furn-saddle-leather',
    slot: 'furniture',
    nameZh: '焦糖意式马鞍皮',
    swatchHex: '#96542d',
    pattern: 'saddle-leather',
    baseHex: '#a35d34',
    accentHex: '#69371a',
    roughness: 0.42,
    metalness: 0.06,
    bumpScale: 0.018,
    tileSizeM: 0.8
  },
  {
    id: 'furn-matte-lacquer',
    slot: 'furniture',
    nameZh: '哑光肤感烤漆',
    swatchHex: '#d4cdc2',
    pattern: 'matte-lacquer',
    baseHex: '#dcd6cc',
    accentHex: '#bfb7aa',
    roughness: 0.36,
    metalness: 0.05,
    bumpScale: 0.005,
    tileSizeM: 1.0
  },
  {
    id: 'furn-brushed-brass',
    slot: 'furniture',
    nameZh: '拉丝香槟金',
    swatchHex: '#c5a874',
    pattern: 'brushed-brass',
    baseHex: '#cfb37e',
    accentHex: '#8e7344',
    roughness: 0.28,
    metalness: 0.86,
    bumpScale: 0.012,
    tileSizeM: 0.7
  },
  {
    id: 'furn-dark-weave',
    slot: 'furniture',
    nameZh: '深灰编织布',
    swatchHex: '#4b4e55',
    pattern: 'linen-fabric',
    baseHex: '#555860',
    accentHex: '#35383f',
    roughness: 0.92,
    metalness: 0.01,
    bumpScale: 0.028,
    tileSizeM: 0.55
  },
  {
    id: 'furn-black-walnut',
    slot: 'furniture',
    nameZh: '自然黑胡桃木',
    swatchHex: '#533825',
    pattern: 'walnut-panel',
    baseHex: '#5e412c',
    accentHex: '#321f12',
    roughness: 0.54,
    metalness: 0.04,
    bumpScale: 0.02,
    tileSizeM: 1.0
  }
]

const TEX_SIZE = 512

interface CachedCanvasPair {
  colorCanvas: HTMLCanvasElement
  bumpCanvas: HTMLCanvasElement
}

const proceduralCanvasCache = new Map<string, CachedCanvasPair>()
const customImageCache = new Map<string, HTMLImageElement>()
const MAX_CUSTOM_IMAGE_CACHE = 10

export function getStudioPbrPreset(id: string | undefined, slot: SurfaceSlot): StudioPbrPreset {
  if (id) {
    const exact = STUDIO_PBR_PRESETS.find((p) => p.id === id && p.slot === slot)
    if (exact) return exact
  }
  const fallbackId =
    slot === 'floor'
      ? DEFAULT_SURFACE_MATERIALS.floorId
      : slot === 'wall'
        ? DEFAULT_SURFACE_MATERIALS.wallId
        : DEFAULT_SURFACE_MATERIALS.furnitureId
  return (
    STUDIO_PBR_PRESETS.find((p) => p.id === fallbackId) ??
    STUDIO_PBR_PRESETS.find((p) => p.slot === slot) ??
    STUDIO_PBR_PRESETS[0]
  )
}

function hashString(str: string): number {
  let h = 2166136261 >>> 0
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return h >>> 0
}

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

interface Rgb {
  r: number
  g: number
  b: number
}

function hexToRgb(hex: string): Rgb {
  const clean = hex.replace('#', '')
  const num = parseInt(clean.length === 3 ? clean.replace(/(.)/g, '$1$1') : clean, 16)
  return {
    r: (num >> 16) & 255,
    g: (num >> 8) & 255,
    b: num & 255
  }
}

function clampByte(v: number): number {
  return v < 0 ? 0 : v > 255 ? 255 : Math.round(v)
}

function mixRgb(a: Rgb, b: Rgb, t: number): Rgb {
  const k = t < 0 ? 0 : t > 1 ? 1 : t
  return {
    r: a.r + (b.r - a.r) * k,
    g: a.g + (b.g - a.g) * k,
    b: a.b + (b.b - a.b) * k
  }
}

/**
 * 确定性周期无缝网格噪声（在 [0, period) 空间内首尾相接，保证 512x512 贴图无缝平铺）
 */
function tileHash(ix: number, iy: number, period: number, seed: number): number {
  const wx = ((ix % period) + period) % period
  const wy = ((iy % period) + period) % period
  let h = (wx * 374761393 + wy * 668265263 + seed * 1442695041) | 0
  h = Math.imul(h ^ (h >>> 13), 1274126177)
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296
}

function smoothstep(t: number): number {
  return t * t * (3 - 2 * t)
}

function periodicValueNoise(u: number, v: number, period: number, seed: number): number {
  const fx = u * period
  const fy = v * period
  const ix = Math.floor(fx)
  const iy = Math.floor(fy)
  const tx = smoothstep(fx - ix)
  const ty = smoothstep(fy - iy)

  const v00 = tileHash(ix, iy, period, seed)
  const v10 = tileHash(ix + 1, iy, period, seed)
  const v01 = tileHash(ix, iy + 1, period, seed)
  const v11 = tileHash(ix + 1, iy + 1, period, seed)

  const nx0 = v00 + (v10 - v00) * tx
  const nx1 = v01 + (v11 - v01) * tx
  return nx0 + (nx1 - nx0) * ty
}

function periodicFbm(u: number, v: number, basePeriod: number, octaves: number, seed: number): number {
  let sum = 0
  let amp = 0.5
  let norm = 0
  let period = basePeriod
  for (let i = 0; i < octaves; i++) {
    sum += amp * periodicValueNoise(u, v, period, seed + i * 97)
    norm += amp
    amp *= 0.5
    period *= 2
  }
  return norm > 0 ? sum / norm : 0.5
}

function createOffscreenCanvas(size = TEX_SIZE): HTMLCanvasElement {
  const c = document.createElement('canvas')
  c.width = size
  c.height = size
  return c
}

function generateProceduralCanvasPair(preset: StudioPbrPreset): CachedCanvasPair {
  const colorCanvas = createOffscreenCanvas(TEX_SIZE)
  const bumpCanvas = createOffscreenCanvas(TEX_SIZE)
  const cCtx = colorCanvas.getContext('2d')!
  const bCtx = bumpCanvas.getContext('2d')!

  const cImg = cCtx.createImageData(TEX_SIZE, TEX_SIZE)
  const bImg = bCtx.createImageData(TEX_SIZE, TEX_SIZE)
  const cData = cImg.data
  const bData = bImg.data

  const base = hexToRgb(preset.baseHex)
  const accent = hexToRgb(preset.accentHex)
  const seed = hashString(preset.id)
  const rand = mulberry32(seed)

  // 预生成少量每条板材随机色调偏移
  const plankTones = Array.from({ length: 32 }, () => (rand() - 0.5) * 0.28)
  const plankShifts = Array.from({ length: 32 }, () => rand())

  const setPixel = (x: number, y: number, rgb: Rgb, height01: number) => {
    const idx = (y * TEX_SIZE + x) * 4
    cData[idx] = clampByte(rgb.r)
    cData[idx + 1] = clampByte(rgb.g)
    cData[idx + 2] = clampByte(rgb.b)
    cData[idx + 3] = 255

    const bh = clampByte(height01 * 255)
    bData[idx] = bh
    bData[idx + 1] = bh
    bData[idx + 2] = bh
    bData[idx + 3] = 255
  }

  for (let y = 0; y < TEX_SIZE; y++) {
    const v = y / TEX_SIZE
    for (let x = 0; x < TEX_SIZE; x++) {
      const u = x / TEX_SIZE

      switch (preset.pattern) {
        case 'microcement': {
          const macro = periodicFbm(u, v, 4, 4, seed)
          const trowel = periodicFbm(u + macro * 0.14, v - macro * 0.09, 6, 3, seed + 31)
          const grain = periodicValueNoise(u, v, 64, seed + 73)
          const t = macro * 0.52 + trowel * 0.36 + grain * 0.12
          const col = mixRgb(base, accent, Math.max(0, Math.min(1, (t - 0.2) * 1.15)))
          const h = 0.42 + trowel * 0.35 + grain * 0.18
          setPixel(x, y, col, h)
          break
        }

        case 'eggshell-plaster': {
          const cloud = periodicFbm(u, v, 4, 3, seed)
          const stipple = periodicValueNoise(u, v, 96, seed + 19)
          const fine = periodicValueNoise(u, v, 192, seed + 53)
          const t = (cloud - 0.5) * 0.35 + (stipple - 0.5) * 0.18 + (fine - 0.5) * 0.1
          const col = mixRgb(base, accent, Math.max(0, Math.min(1, 0.22 + t)))
          const h = 0.5 + (stipple - 0.5) * 0.24 + (fine - 0.5) * 0.16
          setPixel(x, y, col, h)
          break
        }

        case 'venetian-plaster': {
          const warp = periodicFbm(u, v, 4, 3, seed + 11)
          const sweep = periodicFbm(u + Math.sin(v * Math.PI * 2) * 0.08 + warp * 0.18, v + warp * 0.12, 5, 4, seed + 41)
          const sheen = Math.sin((sweep * 3.5 + warp) * Math.PI) * 0.5 + 0.5
          const col = mixRgb(base, accent, Math.max(0, Math.min(1, sweep * 0.72 + sheen * 0.18)))
          const h = 0.45 + sweep * 0.32 + (sheen - 0.5) * 0.12
          setPixel(x, y, col, h)
          break
        }

        case 'oak-plank': {
          const cols = 6
          const colIdx = Math.floor(u * cols)
          const localU = u * cols - colIdx
          const rowShift = plankShifts[colIdx % plankShifts.length]
          const shiftedV = (v + rowShift) % 1
          const rows = 2
          const rowIdx = Math.floor(shiftedV * rows)
          const localV = shiftedV * rows - rowIdx
          const plankId = (colIdx * 7 + rowIdx * 13) % plankTones.length

          const seamU = Math.min(localU, 1 - localU)
          const seamV = Math.min(localV, 1 - localV)
          const isSeam = seamU < 0.024 || seamV < 0.008

          const grainWarp = periodicFbm(u * 1.5, v * 0.5, 4, 3, seed + colIdx * 17)
          const fiber = Math.sin((localU * 14 + grainWarp * 6.5) * Math.PI) * 0.5 + 0.5
          const fineFiber = periodicValueNoise(u * 4, v * 0.5, 32, seed + 89)
          let mixT = 0.24 + fiber * 0.36 + fineFiber * 0.16 + plankTones[plankId]
          let h = 0.55 + fiber * 0.22 + fineFiber * 0.12
          if (isSeam) {
            mixT = 0.94
            h = 0.12
          }
          setPixel(x, y, mixRgb(base, accent, mixT), h)
          break
        }

        case 'herringbone-wood': {
          // 经典 45° 人字拼几何（无缝周期映射）
          const freq = 4
          const gu = u * freq
          const gv = v * freq
          const rx = gu + gv
          const ry = gu - gv + freq * 2
          const ix = Math.floor(rx)
          const iy = Math.floor(ry)
          const fx = rx - ix
          const fy = ry - iy
          const horizontal = ((ix + iy) & 1) === 0
          const along = horizontal ? fx : fy
          const across = horizontal ? fy : fx
          const sub = Math.floor(across * 3)
          const localAcross = across * 3 - sub
          const plankHash = Math.abs(ix * 31 + iy * 17 + sub * 7) % plankTones.length

          const isSeam =
            Math.min(along, 1 - along) < 0.025 ||
            Math.min(localAcross, 1 - localAcross) < 0.065

          const fiberNoise = periodicFbm(
            horizontal ? u : v,
            horizontal ? v : u,
            6,
            3,
            seed + plankHash * 11
          )
          const ring = Math.sin((localAcross * 10 + fiberNoise * 5) * Math.PI) * 0.5 + 0.5
          let mixT = 0.25 + ring * 0.34 + fiberNoise * 0.18 + plankTones[plankHash]
          let h = 0.58 + ring * 0.2
          if (isSeam) {
            mixT = 0.96
            h = 0.1
          }
          setPixel(x, y, mixRgb(base, accent, mixT), h)
          break
        }

        case 'calacatta-marble': {
          const warpX = periodicFbm(u, v, 3, 4, seed + 7)
          const warpY = periodicFbm(u + 0.37, v + 0.61, 3, 4, seed + 29)
          const diag = (u * 2 + v * 1.5 + warpX * 1.15 + warpY * 0.65) % 1
          const primaryDist = Math.abs(Math.sin(diag * Math.PI * 2))
          const primaryVein = Math.pow(Math.max(0, 1 - primaryDist * 4.8), 2.4)
          const diag2 = (u * 3 - v * 2 + warpY * 1.4) % 1
          const secDist = Math.abs(Math.sin(diag2 * Math.PI * 2))
          const secVein = Math.pow(Math.max(0, 1 - secDist * 7.2), 2.6) * 0.55
          const cloud = periodicFbm(u, v, 4, 3, seed + 61) * 0.18
          const t = Math.min(1, primaryVein * 0.85 + secVein + cloud)
          // 轻微暖金色伴生脉络
          const col = mixRgb(base, accent, t)
          if (primaryVein > 0.35) {
            col.r = Math.min(255, col.r + primaryVein * 14)
            col.g = Math.min(255, col.g + primaryVein * 8)
          }
          const h = 0.72 - primaryVein * 0.22 - secVein * 0.1
          setPixel(x, y, col, h)
          break
        }

        case 'travertine': {
          // 水平沉积岩层纹 + 天然拉长洞孔
          const strataWarp = periodicFbm(u, v, 4, 3, seed + 5) * 0.045
          const band = periodicFbm(u * 0.35, (v + strataWarp) * 3.0, 4, 4, seed + 19)
          const micro = periodicValueNoise(u, v, 48, seed + 47)
          const poreField = periodicFbm(u * 0.65, v * 2.6, 8, 3, seed + 83)
          const isPore = poreField < 0.285
          let t = band * 0.62 + micro * 0.14
          let h = 0.64 + (band - 0.5) * 0.24
          if (isPore) {
            const depth = (0.285 - poreField) / 0.285
            t = Math.min(1, t + 0.45 + depth * 0.4)
            h = Math.max(0.08, 0.28 - depth * 0.2)
          }
          setPixel(x, y, mixRgb(base, accent, t), h)
          break
        }

        case 'matte-tile': {
          const grid = 2
          const gu = (u * grid) % 1
          const gv = (v * grid) % 1
          const tileIdx = (Math.floor(u * grid) * 3 + Math.floor(v * grid) * 5) % plankTones.length
          const isGrout = Math.min(gu, 1 - gu) < 0.012 || Math.min(gv, 1 - gv) < 0.012
          const stone = periodicFbm(u, v, 6, 4, seed + 13)
          const speckle = periodicValueNoise(u, v, 96, seed + 67)
          let t = 0.18 + stone * 0.34 + speckle * 0.12 + plankTones[tileIdx] * 0.35
          let h = 0.65 + (stone - 0.5) * 0.14 + (speckle - 0.5) * 0.08
          if (isGrout) {
            t = 0.88
            h = 0.18
          }
          setPixel(x, y, mixRgb(base, accent, t), h)
          break
        }

        case 'oak-slat': {
          // 16 根垂直建筑格栅木条 + 深色吸音毛毡凹槽
          const slats = 16
          const sPos = u * slats
          const slatIdx = Math.floor(sPos)
          const localU = sPos - slatIdx
          const gapWidth = 0.28
          const bevel = 0.05
          if (localU < gapWidth) {
            const felt = periodicValueNoise(u, v, 64, seed + 101)
            const col = mixRgb(accent, { r: 22, g: 18, b: 16 }, 0.6 + felt * 0.2)
            setPixel(x, y, col, 0.06 + felt * 0.04)
          } else {
            const faceU = (localU - gapWidth) / (1 - gapWidth)
            const edgeFade = Math.min(1, Math.min(faceU, 1 - faceU) / bevel)
            const grain = periodicFbm(faceU * 0.4 + slatIdx * 0.17, v * 0.8, 4, 3, seed + slatIdx * 13)
            const ring = Math.sin((faceU * 6 + grain * 4.5) * Math.PI) * 0.5 + 0.5
            const tone = plankTones[slatIdx % plankTones.length] * 0.7
            const t = 0.18 + ring * 0.32 + (1 - edgeFade) * 0.42 + tone
            const h = 0.35 + edgeFade * 0.56 + ring * 0.06
            setPixel(x, y, mixRgb(base, accent, t), h)
          }
          break
        }

        case 'walnut-panel': {
          const panels = 4
          const pPos = u * panels
          const pIdx = Math.floor(pPos)
          const localU = pPos - pIdx
          const isGroove = Math.min(localU, 1 - localU) < 0.015
          const cathedral = periodicFbm(localU * 0.7 + pIdx * 0.25, v * 0.6, 4, 4, seed + pIdx * 23)
          const streaks = Math.sin((localU * 18 + cathedral * 9) * Math.PI) * 0.5 + 0.5
          const fine = periodicValueNoise(u * 3, v, 48, seed + 59)
          let t = 0.18 + streaks * 0.46 + fine * 0.12 + plankTones[pIdx % plankTones.length] * 0.5
          let h = 0.62 + streaks * 0.18 + fine * 0.08
          if (isGroove) {
            t = 0.96
            h = 0.12
          }
          setPixel(x, y, mixRgb(base, accent, t), h)
          break
        }

        case 'linen-fabric': {
          const warpFreq = 64
          const weftFreq = 64
          const warp = Math.sin(u * warpFreq * Math.PI * 2) * 0.5 + 0.5
          const weft = Math.sin(v * weftFreq * Math.PI * 2) * 0.5 + 0.5
          const checker = ((Math.floor(u * warpFreq) + Math.floor(v * weftFreq)) & 1) === 0
          const weave = checker ? warp * 0.7 + weft * 0.3 : weft * 0.7 + warp * 0.3
          const slub = periodicFbm(u, v, 8, 3, seed + 37)
          const t = 0.14 + (1 - weave) * 0.42 + (slub - 0.5) * 0.26
          const h = 0.32 + weave * 0.52 + (slub - 0.5) * 0.14
          setPixel(x, y, mixRgb(base, accent, t), h)
          break
        }

        case 'saddle-leather': {
          // 意式马鞍皮：细腻荔枝粒纹 + 柔和包浆光泽
          const pebble1 = periodicValueNoise(u, v, 48, seed + 13)
          const pebble2 = periodicValueNoise(u + 0.01, v + 0.01, 96, seed + 43)
          const pullup = periodicFbm(u, v, 3, 3, seed + 79)
          const grain = Math.abs(pebble1 - 0.5) * 1.4 + pebble2 * 0.3
          const t = 0.15 + pullup * 0.45 + grain * 0.25
          const h = 0.42 + pebble1 * 0.32 + pebble2 * 0.18
          setPixel(x, y, mixRgb(base, accent, t), h)
          break
        }

        case 'matte-lacquer': {
          const soft = periodicFbm(u, v, 4, 2, seed + 17)
          const micro = periodicValueNoise(u, v, 128, seed + 71)
          const t = 0.1 + (soft - 0.5) * 0.16 + (micro - 0.5) * 0.08
          const h = 0.5 + (micro - 0.5) * 0.1
          setPixel(x, y, mixRgb(base, accent, t), h)
          break
        }

        case 'brushed-brass': {
          // 水平细拉丝香槟金
          const streak = periodicValueNoise(u * 0.25, v * 12, 24, seed + 31)
          const fineStreak = periodicValueNoise(u * 0.5, v * 24, 32, seed + 89)
          const sheen = Math.sin((u * 2 + v * 0.5) * Math.PI * 2) * 0.5 + 0.5
          const t = 0.14 + streak * 0.34 + fineStreak * 0.24 + (1 - sheen) * 0.18
          const h = 0.44 + streak * 0.28 + fineStreak * 0.18
          setPixel(x, y, mixRgb(base, accent, t), h)
          break
        }
      }
    }
  }

  cCtx.putImageData(cImg, 0, 0)
  bCtx.putImageData(bImg, 0, 0)

  return { colorCanvas, bumpCanvas }
}

function getOrCreateProceduralCanvases(preset: StudioPbrPreset): CachedCanvasPair {
  let cached = proceduralCanvasCache.get(preset.id)
  if (!cached) {
    cached = generateProceduralCanvasPair(preset)
    proceduralCanvasCache.set(preset.id, cached)
  }
  return cached
}

function cacheCustomImage(url: string, img: HTMLImageElement): void {
  if (customImageCache.has(url)) {
    customImageCache.delete(url)
  }
  customImageCache.set(url, img)
  if (customImageCache.size > MAX_CUSTOM_IMAGE_CACHE) {
    const oldestKey = customImageCache.keys().next().value
    if (oldestKey !== undefined) {
      customImageCache.delete(oldestKey)
    }
  }
}

/**
 * 构建 100% 兼容 Three.js 光栅与 three-gpu-pathtracer WebGLPathTracer 的 PBR MeshStandardMaterial。
 * - 内置 512×512 确定性无缝程序纹理（颜色图 SRGBColorSpace + 凹凸图）按 preset 缓存在 CPU Canvas 上，
 *   每次创建的 THREE.Texture 实例会在 Mesh 重建或弹窗关闭时由 disposeObject3DResources 彻底释放，杜绝显存泄漏。
 * - 传入 customDataUrl（如 ambientCG / Poly Haven 云端真实贴图 DataURL）时，先用有效 Canvas 占位防止光追打包空纹理，
 *   解码完成后自动替换贴图并触发 onLoad 回调同步刷新光栅/光追。
 */
export function createStudioSurfaceMaterial(
  preset: StudioPbrPreset,
  repeatX = 1,
  repeatY = 1,
  customDataUrl?: string,
  onLoad?: () => void
): THREE.MeshStandardMaterial {
  const safeRepeatX = Number.isFinite(repeatX) ? Math.max(0.05, repeatX) : 1
  const safeRepeatY = Number.isFinite(repeatY) ? Math.max(0.05, repeatY) : 1

  const { colorCanvas, bumpCanvas } = getOrCreateProceduralCanvases(preset)

  const bumpTex = new THREE.CanvasTexture(bumpCanvas)
  bumpTex.wrapS = THREE.RepeatWrapping
  bumpTex.wrapT = THREE.RepeatWrapping
  bumpTex.repeat.set(safeRepeatX, safeRepeatY)
  bumpTex.anisotropy = 4
  bumpTex.needsUpdate = true

  let diffuseTex: THREE.Texture
  let materialDisposed = false

  if (customDataUrl && customDataUrl.trim().length > 0) {
    const cachedImg = customImageCache.get(customDataUrl)
    if (cachedImg && cachedImg.complete && cachedImg.naturalWidth > 0) {
      diffuseTex = new THREE.Texture(cachedImg)
      diffuseTex.colorSpace = THREE.SRGBColorSpace
      diffuseTex.wrapS = THREE.RepeatWrapping
      diffuseTex.wrapT = THREE.RepeatWrapping
      diffuseTex.repeat.set(safeRepeatX, safeRepeatY)
      diffuseTex.anisotropy = 4
      diffuseTex.needsUpdate = true
    } else {
      // 先用已生成的 512×512 Canvas 占位，保证 WebGLPathTracer 在异步解码期间绝不报错
      diffuseTex = new THREE.Texture(colorCanvas)
      diffuseTex.colorSpace = THREE.SRGBColorSpace
      diffuseTex.wrapS = THREE.RepeatWrapping
      diffuseTex.wrapT = THREE.RepeatWrapping
      diffuseTex.repeat.set(safeRepeatX, safeRepeatY)
      diffuseTex.anisotropy = 4
      diffuseTex.needsUpdate = true

      const img = new Image()
      img.crossOrigin = 'anonymous'
      img.onload = () => {
        if (img.naturalWidth <= 0 || img.naturalHeight <= 0) return
        cacheCustomImage(customDataUrl, img)
        if (materialDisposed) return
        diffuseTex.image = img
        diffuseTex.needsUpdate = true
        onLoad?.()
      }
      img.src = customDataUrl
    }
  } else {
    diffuseTex = new THREE.CanvasTexture(colorCanvas)
    diffuseTex.colorSpace = THREE.SRGBColorSpace
    diffuseTex.wrapS = THREE.RepeatWrapping
    diffuseTex.wrapT = THREE.RepeatWrapping
    diffuseTex.repeat.set(safeRepeatX, safeRepeatY)
    diffuseTex.anisotropy = 4
    diffuseTex.needsUpdate = true
  }

  const material = new THREE.MeshStandardMaterial({
    map: diffuseTex,
    bumpMap: bumpTex,
    bumpScale: customDataUrl ? Math.min(0.012, preset.bumpScale) : preset.bumpScale,
    roughness: preset.roughness,
    metalness: preset.metalness
  })

  material.addEventListener('dispose', () => {
    materialDisposed = true
  })

  return material
}

const TEXTURE_SLOTS = [
  'map',
  'bumpMap',
  'normalMap',
  'roughnessMap',
  'metalnessMap',
  'aoMap',
  'emissiveMap',
  'alphaMap'
] as const

/**
 * 彻底释放 Three.js Object3D 子树下的所有几何体、材质与关联 GPU 纹理（去重防重复 dispose）。
 */
export function disposeObject3DResources(root: THREE.Object3D): void {
  const geometries = new Set<THREE.BufferGeometry>()
  const materials = new Set<THREE.Material>()
  const textures = new Set<THREE.Texture>()

  root.traverse((obj) => {
    if (obj instanceof THREE.Mesh || obj instanceof THREE.LineSegments || obj instanceof THREE.Points) {
      if (obj.geometry instanceof THREE.BufferGeometry) {
        geometries.add(obj.geometry)
      }
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material]
      for (const m of mats) {
        if (!m) continue
        materials.add(m)
        const rec = m as unknown as Record<string, unknown>
        for (const slot of TEXTURE_SLOTS) {
          const tex = rec[slot]
          if (tex instanceof THREE.Texture) {
            textures.add(tex)
          }
        }
      }
    }
  })

  textures.forEach((t) => t.dispose())
  materials.forEach((m) => m.dispose())
  geometries.forEach((g) => g.dispose())
}
