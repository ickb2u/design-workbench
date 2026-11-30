/**
 * 博物馆 / 建筑画廊级 3D 白模视觉预设（借鉴 Wangtielong/cad-to-3d MIT）
 * - 长焦轴测镜头 (FOV 6°) + 克莱因蓝 #002FA7 连续剖切顶面 + 28° 发丝轮廓线
 * - 4 通道灯光场景（全屋 / 会客 / 就寝 / 展陈）+ H 键纯净录屏模式
 */

export type BuildingTypology = 'flat' | 'duplex' | 'villa'
export type LightingChannelPreset = 'all' | 'social' | 'sleep' | 'gallery'

export interface GalleryMaquetteSpec {
  id: string
  nameZh: string
  cameraFovDeg: number
  dayBgHex: string
  nightBgHex: string
  wallPlasterHex: string
  floorSlabHex: string
  furnitureWhiteHex: string
  sectionCapKleinBlueHex: string
  creaseEdgeAngleDeg: number
}

export const GALLERY_MAQUETTE_PRESET: GalleryMaquetteSpec = {
  id: 'klein-blue-gallery-maquette',
  nameZh: '建筑画廊白模（克莱因蓝剖切 · 长焦 6° 轴测）',
  cameraFovDeg: 6,
  dayBgHex: '#f0f0ef',
  nightBgHex: '#3d414a',
  wallPlasterHex: '#f8f8f7',
  floorSlabHex: '#d9d9d7',
  furnitureWhiteHex: '#fbfbfb',
  sectionCapKleinBlueHex: '#002FA7',
  creaseEdgeAngleDeg: 28
}

export const LIGHTING_CHANNEL_PRESETS: Array<{
  id: LightingChannelPreset
  label: string
  kelvin: number
  ambientIntensity: number
  accentIntensity: number
}> = [
  { id: 'all', label: '全屋均光', kelvin: 4000, ambientIntensity: 0.9, accentIntensity: 0.6 },
  { id: 'social', label: '会客暖调', kelvin: 3000, ambientIntensity: 0.55, accentIntensity: 1.0 },
  { id: 'sleep', label: '就寝微光', kelvin: 2700, ambientIntensity: 0.25, accentIntensity: 0.45 },
  { id: 'gallery', label: '展陈焦点', kelvin: 3500, ambientIntensity: 0.35, accentIntensity: 1.2 }
]
