import * as THREE from 'three'
import { hexToRgb, mulberry32 } from '../../utils/uiHelpers'

export type SurfaceSlot = 'floor' | 'wall' | 'furniture'
export type StudioPbrPattern =
  | 'microcement' | 'herringbone-wood' | 'oak-plank' | 'calacatta-marble' | 'travertine' | 'matte-tile'
  | 'eggshell-plaster' | 'oak-slat' | 'venetian-plaster' | 'walnut-panel'
  | 'linen-fabric' | 'saddle-leather' | 'matte-lacquer' | 'brushed-brass'

export interface StudioPbrPreset {
  id: string; slot: SurfaceSlot; nameZh: string; swatchHex: string; pattern: StudioPbrPattern
  baseHex: string; accentHex: string; roughness: number; metalness: number; bumpScale: number; tileSizeM: number
}

export interface StudioSurfaceMaterials {
  floorId: string; wallId: string; furnitureId: string
  customFloorDataUrl?: string; customFloorName?: string
  customWallDataUrl?: string; customWallName?: string
  tileScale?: number
}

export const DEFAULT_SURFACE_MATERIALS: StudioSurfaceMaterials = {
  floorId: 'floor-oak-plank', wallId: 'wall-eggshell-plaster', furnitureId: 'furn-linen-warm', tileScale: 1
}

type PresetRow = readonly [
  string, SurfaceSlot, string, string, StudioPbrPattern, string, string, number, number, number, number
]

const PRESET_ROWS: readonly PresetRow[] = [
  // 地面 (6)
  ['floor-microcement', 'floor', '暖灰微水泥', '#aea89f', 'microcement', '#b8b2a9', '#948c82', 0.78, 0.02, 0.015, 1.6],
  ['floor-herringbone-walnut', 'floor', '胡桃木人字拼', '#684831', 'herringbone-wood', '#735037', '#4a311f', 0.56, 0.04, 0.022, 1.2],
  ['floor-oak-plank', 'floor', '烟熏橡木直拼', '#947757', 'oak-plank', '#9e805f', '#6c5339', 0.62, 0.03, 0.02, 1.4],
  ['floor-calacatta-marble', 'floor', '鱼肚白大理石', '#ebe7df', 'calacatta-marble', '#f3f0ea', '#a9a093', 0.22, 0.05, 0.008, 1.8],
  ['floor-travertine-slab', 'floor', '米黄洞石大板', '#d7c8b0', 'travertine', '#e0d3be', '#b6a183', 0.64, 0.02, 0.026, 1.5],
  ['floor-matte-tile', 'floor', '哑光浅灰岩板', '#b2b2ae', 'matte-tile', '#babab6', '#8a8a86', 0.58, 0.04, 0.012, 1.2],
  // 墙面 (6)
  ['wall-eggshell-plaster', 'wall', '蛋壳光暖白漆', '#ece8e0', 'eggshell-plaster', '#f0ece5', '#dad4c8', 0.76, 0.01, 0.008, 1.5],
  ['wall-travertine-natural', 'wall', '米黄天然洞石', '#d9cab3', 'travertine', '#e2d6c2', '#b8a385', 0.68, 0.02, 0.028, 1.4],
  ['wall-microcement-art', 'wall', '微水泥艺术肌理', '#c2bab0', 'microcement', '#cbc4ba', '#a39a8e', 0.82, 0.02, 0.018, 1.6],
  ['wall-oak-slat', 'wall', '烟熏橡木格栅', '#806346', 'oak-slat', '#8f6f4f', '#2f2115', 0.64, 0.03, 0.045, 0.9],
  ['wall-venetian-plaster', 'wall', '威尼斯石膏灰', '#bab8b2', 'venetian-plaster', '#c7c5c0', '#96938d', 0.48, 0.04, 0.014, 1.5],
  ['wall-walnut-panel', 'wall', '黑胡桃木饰面', '#523826', 'walnut-panel', '#5c402c', '#352215', 0.55, 0.04, 0.022, 1.3],
  // 家具木作 (6)
  ['furn-linen-warm', 'furniture', '暖灰亚麻布艺', '#bfb5a8', 'linen-fabric', '#cabfb2', '#9c9285', 0.9, 0.01, 0.024, 0.6],
  ['furn-saddle-leather', 'furniture', '焦糖意式马鞍皮', '#96542d', 'saddle-leather', '#a35d34', '#69371a', 0.42, 0.06, 0.018, 0.8],
  ['furn-matte-lacquer', 'furniture', '哑光肤感烤漆', '#d4cdc2', 'matte-lacquer', '#dcd6cc', '#bfb7aa', 0.36, 0.05, 0.005, 1.0],
  ['furn-brushed-brass', 'furniture', '拉丝香槟金', '#c5a874', 'brushed-brass', '#cfb37e', '#8e7344', 0.28, 0.86, 0.012, 0.7],
  ['furn-dark-weave', 'furniture', '深灰编织布', '#4b4e55', 'linen-fabric', '#555860', '#35383f', 0.92, 0.01, 0.028, 0.55],
  ['furn-black-walnut', 'furniture', '自然黑胡桃木', '#533825', 'walnut-panel', '#5e412c', '#321f12', 0.54, 0.04, 0.02, 1.0]
]

export const STUDIO_PBR_PRESETS: StudioPbrPreset[] = PRESET_ROWS.map(
  ([id, slot, nameZh, swatchHex, pattern, baseHex, accentHex, roughness, metalness, bumpScale, tileSizeM]) => ({
    id, slot, nameZh, swatchHex, pattern, baseHex, accentHex, roughness, metalness, bumpScale, tileSizeM
  })
)

const TEX_SIZE = 512
const MAX_CUSTOM_IMAGE_CACHE = 10
const TEXTURE_SLOTS = ['map', 'bumpMap', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'emissiveMap', 'alphaMap'] as const
type Rgb = [number, number, number]
interface CachedCanvasPair { colorCanvas: HTMLCanvasElement; bumpCanvas: HTMLCanvasElement }

const proceduralCanvasCache = new Map<string, CachedCanvasPair>()
const customImageCache = new Map<string, HTMLImageElement>()

export function getStudioPbrPreset(id: string | undefined, slot: SurfaceSlot): StudioPbrPreset {
  if (id) {
    const exact = STUDIO_PBR_PRESETS.find((p) => p.id === id && p.slot === slot)
    if (exact) return exact
  }
  const fallbackId = slot === 'floor' ? DEFAULT_SURFACE_MATERIALS.floorId : slot === 'wall' ? DEFAULT_SURFACE_MATERIALS.wallId : DEFAULT_SURFACE_MATERIALS.furnitureId
  return STUDIO_PBR_PRESETS.find((p) => p.id === fallbackId) ?? STUDIO_PBR_PRESETS.find((p) => p.slot === slot) ?? STUDIO_PBR_PRESETS[0]
}

const hashString = (str: string): number => {
  let h = 2166136261 >>> 0
  for (let i = 0; i < str.length; i++) h = Math.imul(h ^ str.charCodeAt(i), 16777619)
  return h >>> 0
}
const clampByte = (v: number): number => (v < 0 ? 0 : v > 255 ? 255 : Math.round(v))
const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v)
const mixRgb = (a: Rgb, b: Rgb, t: number): Rgb => {
  const k = clamp01(t)
  return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k]
}

/** 确定性周期无缝网格噪声（在 [0, period) 空间内首尾相接，保证 512x512 贴图无缝平铺） */
function tileHash(ix: number, iy: number, period: number, seed: number): number {
  const wx = ((ix % period) + period) % period, wy = ((iy % period) + period) % period
  let h = (wx * 374761393 + wy * 668265263 + seed * 1442695041) | 0
  h = Math.imul(h ^ (h >>> 13), 1274126177)
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296
}

function periodicValueNoise(u: number, v: number, period: number, seed: number): number {
  const fx = u * period, fy = v * period, ix = Math.floor(fx), iy = Math.floor(fy)
  const ux = fx - ix, uy = fy - iy, tx = ux * ux * (3 - 2 * ux), ty = uy * uy * (3 - 2 * uy)
  const v00 = tileHash(ix, iy, period, seed), v10 = tileHash(ix + 1, iy, period, seed)
  const v01 = tileHash(ix, iy + 1, period, seed), v11 = tileHash(ix + 1, iy + 1, period, seed)
  return (v00 + (v10 - v00) * tx) * (1 - ty) + (v01 + (v11 - v01) * tx) * ty
}

function periodicFbm(u: number, v: number, basePeriod: number, octaves: number, seed: number): number {
  let sum = 0, amp = 0.5, norm = 0, period = basePeriod
  for (let i = 0; i < octaves; i++, norm += amp, amp *= 0.5, period *= 2) {
    sum += amp * periodicValueNoise(u, v, period, seed + i * 97)
  }
  return norm > 0 ? sum / norm : 0.5
}

const makeCanvas = (size = TEX_SIZE): HTMLCanvasElement => Object.assign(document.createElement('canvas'), { width: size, height: size })

function generateProceduralCanvasPair(preset: StudioPbrPreset): CachedCanvasPair {
  const colorCanvas = makeCanvas(), bumpCanvas = makeCanvas()
  const cCtx = colorCanvas.getContext('2d')!, bCtx = bumpCanvas.getContext('2d')!
  const cImg = cCtx.createImageData(TEX_SIZE, TEX_SIZE), bImg = bCtx.createImageData(TEX_SIZE, TEX_SIZE)
  const cData = cImg.data, bData = bImg.data
  const base = hexToRgb(preset.baseHex), accent = hexToRgb(preset.accentHex)
  const seed = hashString(preset.id), rand = mulberry32(seed)
  const plankTones = Array.from({ length: 32 }, () => (rand() - 0.5) * 0.28)
  const plankShifts = Array.from({ length: 32 }, () => rand())
  const fbm = periodicFbm, val = periodicValueNoise

  const setPixel = (x: number, y: number, rgb: Rgb, h01: number) => {
    const idx = (y * TEX_SIZE + x) * 4, bh = clampByte(h01 * 255)
    cData[idx] = clampByte(rgb[0]); cData[idx + 1] = clampByte(rgb[1]); cData[idx + 2] = clampByte(rgb[2]); cData[idx + 3] = 255
    bData[idx] = bh; bData[idx + 1] = bh; bData[idx + 2] = bh; bData[idx + 3] = 255
  }

  for (let y = 0; y < TEX_SIZE; y++) {
    const v = y / TEX_SIZE
    for (let x = 0; x < TEX_SIZE; x++) {
      const u = x / TEX_SIZE
      switch (preset.pattern) {
        case 'microcement': {
          const macro = fbm(u, v, 4, 4, seed), trowel = fbm(u + macro * 0.14, v - macro * 0.09, 6, 3, seed + 31), grain = val(u, v, 64, seed + 73)
          setPixel(x, y, mixRgb(base, accent, ((macro * 0.52 + trowel * 0.36 + grain * 0.12) - 0.2) * 1.15), 0.42 + trowel * 0.35 + grain * 0.18)
          break
        }
        case 'eggshell-plaster': {
          const cloud = fbm(u, v, 4, 3, seed), stipple = val(u, v, 96, seed + 19), fine = val(u, v, 192, seed + 53)
          setPixel(x, y, mixRgb(base, accent, 0.22 + (cloud - 0.5) * 0.35 + (stipple - 0.5) * 0.18 + (fine - 0.5) * 0.1), 0.5 + (stipple - 0.5) * 0.24 + (fine - 0.5) * 0.16)
          break
        }
        case 'venetian-plaster': {
          const warp = fbm(u, v, 4, 3, seed + 11)
          const sweep = fbm(u + Math.sin(v * Math.PI * 2) * 0.08 + warp * 0.18, v + warp * 0.12, 5, 4, seed + 41)
          const sheen = Math.sin((sweep * 3.5 + warp) * Math.PI) * 0.5 + 0.5
          setPixel(x, y, mixRgb(base, accent, sweep * 0.72 + sheen * 0.18), 0.45 + sweep * 0.32 + (sheen - 0.5) * 0.12)
          break
        }
        case 'oak-plank': {
          const colIdx = Math.floor(u * 6), localU = u * 6 - colIdx
          const shiftedV = (v + plankShifts[colIdx % 32]) % 1, rowIdx = Math.floor(shiftedV * 2), localV = shiftedV * 2 - rowIdx
          const isSeam = Math.min(localU, 1 - localU) < 0.024 || Math.min(localV, 1 - localV) < 0.008
          const grainWarp = fbm(u * 1.5, v * 0.5, 4, 3, seed + colIdx * 17)
          const fiber = Math.sin((localU * 14 + grainWarp * 6.5) * Math.PI) * 0.5 + 0.5, fine = val(u * 4, v * 0.5, 32, seed + 89)
          const mixT = isSeam ? 0.94 : 0.24 + fiber * 0.36 + fine * 0.16 + plankTones[(colIdx * 7 + rowIdx * 13) % 32]
          setPixel(x, y, mixRgb(base, accent, mixT), isSeam ? 0.12 : 0.55 + fiber * 0.22 + fine * 0.12)
          break
        }
        case 'herringbone-wood': {
          const gu = u * 4, gv = v * 4, rx = gu + gv, ry = gu - gv + 8, ix = Math.floor(rx), iy = Math.floor(ry)
          const fx = rx - ix, fy = ry - iy, horiz = ((ix + iy) & 1) === 0
          const along = horiz ? fx : fy, across = horiz ? fy : fx, sub = Math.floor(across * 3), localAcross = across * 3 - sub
          const plankHash = Math.abs(ix * 31 + iy * 17 + sub * 7) % 32
          const isSeam = Math.min(along, 1 - along) < 0.025 || Math.min(localAcross, 1 - localAcross) < 0.065
          const fiber = fbm(horiz ? u : v, horiz ? v : u, 6, 3, seed + plankHash * 11)
          const ring = Math.sin((localAcross * 10 + fiber * 5) * Math.PI) * 0.5 + 0.5
          setPixel(x, y, mixRgb(base, accent, isSeam ? 0.96 : 0.25 + ring * 0.34 + fiber * 0.18 + plankTones[plankHash]), isSeam ? 0.1 : 0.58 + ring * 0.2)
          break
        }
        case 'calacatta-marble': {
          const wx = fbm(u, v, 3, 4, seed + 7), wy = fbm(u + 0.37, v + 0.61, 3, 4, seed + 29)
          const pVein = Math.pow(Math.max(0, 1 - Math.abs(Math.sin(((u * 2 + v * 1.5 + wx * 1.15 + wy * 0.65) % 1) * Math.PI * 2)) * 4.8), 2.4)
          const sVein = Math.pow(Math.max(0, 1 - Math.abs(Math.sin(((u * 3 - v * 2 + wy * 1.4) % 1) * Math.PI * 2)) * 7.2), 2.6) * 0.55
          const col = mixRgb(base, accent, Math.min(1, pVein * 0.85 + sVein + fbm(u, v, 4, 3, seed + 61) * 0.18))
          if (pVein > 0.35) { col[0] = Math.min(255, col[0] + pVein * 14); col[1] = Math.min(255, col[1] + pVein * 8) }
          setPixel(x, y, col, 0.72 - pVein * 0.22 - sVein * 0.1)
          break
        }
        case 'travertine': {
          const sw = fbm(u, v, 4, 3, seed + 5) * 0.045, band = fbm(u * 0.35, (v + sw) * 3.0, 4, 4, seed + 19)
          const micro = val(u, v, 48, seed + 47), pore = fbm(u * 0.65, v * 2.6, 8, 3, seed + 83)
          let t = band * 0.62 + micro * 0.14, h = 0.64 + (band - 0.5) * 0.24
          if (pore < 0.285) { const depth = (0.285 - pore) / 0.285; t = Math.min(1, t + 0.45 + depth * 0.4); h = Math.max(0.08, 0.28 - depth * 0.2) }
          setPixel(x, y, mixRgb(base, accent, t), h)
          break
        }
        case 'matte-tile': {
          const gu = (u * 2) % 1, gv = (v * 2) % 1, isGrout = Math.min(gu, 1 - gu) < 0.012 || Math.min(gv, 1 - gv) < 0.012
          const tileIdx = (Math.floor(u * 2) * 3 + Math.floor(v * 2) * 5) % 32
          const stone = fbm(u, v, 6, 4, seed + 13), speckle = val(u, v, 96, seed + 67)
          setPixel(x, y, mixRgb(base, accent, isGrout ? 0.88 : 0.18 + stone * 0.34 + speckle * 0.12 + plankTones[tileIdx] * 0.35), isGrout ? 0.18 : 0.65 + (stone - 0.5) * 0.14 + (speckle - 0.5) * 0.08)
          break
        }
        case 'oak-slat': {
          const sPos = u * 16, slatIdx = Math.floor(sPos), localU = sPos - slatIdx
          if (localU < 0.28) {
            const felt = val(u, v, 64, seed + 101)
            setPixel(x, y, mixRgb(accent, [22, 18, 16], 0.6 + felt * 0.2), 0.06 + felt * 0.04)
          } else {
            const faceU = (localU - 0.28) / 0.72, edgeFade = Math.min(1, Math.min(faceU, 1 - faceU) / 0.05)
            const grain = fbm(faceU * 0.4 + slatIdx * 0.17, v * 0.8, 4, 3, seed + slatIdx * 13)
            const ring = Math.sin((faceU * 6 + grain * 4.5) * Math.PI) * 0.5 + 0.5
            setPixel(x, y, mixRgb(base, accent, 0.18 + ring * 0.32 + (1 - edgeFade) * 0.42 + plankTones[slatIdx % 32] * 0.7), 0.35 + edgeFade * 0.56 + ring * 0.06)
          }
          break
        }
        case 'walnut-panel': {
          const pPos = u * 4, pIdx = Math.floor(pPos), localU = pPos - pIdx, isGroove = Math.min(localU, 1 - localU) < 0.015
          const cat = fbm(localU * 0.7 + pIdx * 0.25, v * 0.6, 4, 4, seed + pIdx * 23)
          const streaks = Math.sin((localU * 18 + cat * 9) * Math.PI) * 0.5 + 0.5, fine = val(u * 3, v, 48, seed + 59)
          setPixel(x, y, mixRgb(base, accent, isGroove ? 0.96 : 0.18 + streaks * 0.46 + fine * 0.12 + plankTones[pIdx % 32] * 0.5), isGroove ? 0.12 : 0.62 + streaks * 0.18 + fine * 0.08)
          break
        }
        case 'linen-fabric': {
          const warp = Math.sin(u * 128 * Math.PI) * 0.5 + 0.5, weft = Math.sin(v * 128 * Math.PI) * 0.5 + 0.5
          const weave = (((Math.floor(u * 64) + Math.floor(v * 64)) & 1) === 0 ? warp * 0.7 + weft * 0.3 : weft * 0.7 + warp * 0.3)
          const slub = fbm(u, v, 8, 3, seed + 37)
          setPixel(x, y, mixRgb(base, accent, 0.14 + (1 - weave) * 0.42 + (slub - 0.5) * 0.26), 0.32 + weave * 0.52 + (slub - 0.5) * 0.14)
          break
        }
        case 'saddle-leather': {
          const p1 = val(u, v, 48, seed + 13), p2 = val(u + 0.01, v + 0.01, 96, seed + 43), pull = fbm(u, v, 3, 3, seed + 79)
          setPixel(x, y, mixRgb(base, accent, 0.15 + pull * 0.45 + (Math.abs(p1 - 0.5) * 1.4 + p2 * 0.3) * 0.25), 0.42 + p1 * 0.32 + p2 * 0.18)
          break
        }
        case 'matte-lacquer': {
          const soft = fbm(u, v, 4, 2, seed + 17), micro = val(u, v, 128, seed + 71)
          setPixel(x, y, mixRgb(base, accent, 0.1 + (soft - 0.5) * 0.16 + (micro - 0.5) * 0.08), 0.5 + (micro - 0.5) * 0.1)
          break
        }
        case 'brushed-brass': {
          const s1 = val(u * 0.25, v * 12, 24, seed + 31), s2 = val(u * 0.5, v * 24, 32, seed + 89)
          const sheen = Math.sin((u * 2 + v * 0.5) * Math.PI * 2) * 0.5 + 0.5
          setPixel(x, y, mixRgb(base, accent, 0.14 + s1 * 0.34 + s2 * 0.24 + (1 - sheen) * 0.18), 0.44 + s1 * 0.28 + s2 * 0.18)
          break
        }
      }
    }
  }
  cCtx.putImageData(cImg, 0, 0); bCtx.putImageData(bImg, 0, 0)
  return { colorCanvas, bumpCanvas }
}

function getOrCreateProceduralCanvases(preset: StudioPbrPreset): CachedCanvasPair {
  let cached = proceduralCanvasCache.get(preset.id)
  if (!cached) { cached = generateProceduralCanvasPair(preset); proceduralCanvasCache.set(preset.id, cached) }
  return cached
}

function cacheCustomImage(url: string, img: HTMLImageElement): void {
  if (customImageCache.has(url)) customImageCache.delete(url)
  customImageCache.set(url, img)
  if (customImageCache.size > MAX_CUSTOM_IMAGE_CACHE) {
    const oldest = customImageCache.keys().next().value
    if (oldest !== undefined) customImageCache.delete(oldest)
  }
}

function configTex<T extends THREE.Texture>(tex: T, rx: number, ry: number, srgb = false): T {
  if (srgb) tex.colorSpace = THREE.SRGBColorSpace
  tex.wrapS = THREE.RepeatWrapping; tex.wrapT = THREE.RepeatWrapping
  tex.repeat.set(rx, ry); tex.anisotropy = 4; tex.needsUpdate = true
  return tex
}

/** 构建 100% 兼容光栅与 WebGLPathTracer 的 PBR 材质（支持异步云端真实贴图热替换与 Canvas 占位） */
export function createStudioSurfaceMaterial(
  preset: StudioPbrPreset,
  repeatX = 1,
  repeatY = 1,
  customDataUrl?: string,
  onLoad?: () => void
): THREE.MeshStandardMaterial {
  const rx = Number.isFinite(repeatX) ? Math.max(0.05, repeatX) : 1
  const ry = Number.isFinite(repeatY) ? Math.max(0.05, repeatY) : 1
  const { colorCanvas, bumpCanvas } = getOrCreateProceduralCanvases(preset)
  const bumpTex = configTex(new THREE.CanvasTexture(bumpCanvas), rx, ry)
  let diffuseTex: THREE.Texture
  let materialDisposed = false

  if (customDataUrl?.trim()) {
    const cachedImg = customImageCache.get(customDataUrl)
    if (cachedImg?.complete && cachedImg.naturalWidth > 0) {
      diffuseTex = configTex(new THREE.Texture(cachedImg), rx, ry, true)
    } else {
      diffuseTex = configTex(new THREE.Texture(colorCanvas), rx, ry, true)
      const img = new Image()
      img.crossOrigin = 'anonymous'
      img.onload = () => {
        if (img.naturalWidth <= 0 || img.naturalHeight <= 0) return
        cacheCustomImage(customDataUrl, img)
        if (materialDisposed) return
        diffuseTex.image = img; diffuseTex.needsUpdate = true; onLoad?.()
      }
      img.src = customDataUrl
    }
  } else {
    diffuseTex = configTex(new THREE.CanvasTexture(colorCanvas), rx, ry, true)
  }

  const material = new THREE.MeshStandardMaterial({
    map: diffuseTex, bumpMap: bumpTex,
    bumpScale: customDataUrl ? Math.min(0.012, preset.bumpScale) : preset.bumpScale,
    roughness: preset.roughness, metalness: preset.metalness
  })
  material.addEventListener('dispose', () => { materialDisposed = true })
  return material
}

/** 彻底释放 Object3D 子树下的几何体、材质与关联 GPU 纹理（去重防重复 dispose） */
export function disposeObject3DResources(root: THREE.Object3D): void {
  const geos = new Set<THREE.BufferGeometry>(), mats = new Set<THREE.Material>(), texs = new Set<THREE.Texture>()
  root.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh || obj instanceof THREE.LineSegments || obj instanceof THREE.Points)) return
    if (obj.geometry instanceof THREE.BufferGeometry) geos.add(obj.geometry)
    for (const m of (Array.isArray(obj.material) ? obj.material : [obj.material])) {
      if (!m) continue
      mats.add(m)
      const rec = m as unknown as Record<string, unknown>
      for (const slot of TEXTURE_SLOTS) if (rec[slot] instanceof THREE.Texture) texs.add(rec[slot] as THREE.Texture)
    }
  })
  texs.forEach((t) => t.dispose()); mats.forEach((m) => m.dispose()); geos.forEach((g) => g.dispose())
}
