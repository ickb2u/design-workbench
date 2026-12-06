/** 60+ 离线程序化家装与家电素材库 + 2D 贴墙自动吸附算法（FloorplanSceneIR 毫米级右手坐标系 XY/+Z） */
import type { FloorplanSceneIR, FurnitureBox, QuaternionXyzw } from '../../../../shared/sceneContract'

export type FurnitureCategory = '卧室' | '客厅' | '餐厨' | '卫浴' | '家电' | '书房 · 休闲'
export interface FurnitureCatalogItem {
  type: string; name: string; category: FurnitureCategory
  widthMm: number; depthMm: number; heightMm: number; colorHex: string
}
export interface WallSnapResult { xMm: number; yMm: number; snapped: boolean; wallId?: string }

export const FURNITURE_CATEGORIES: FurnitureCategory[] = ['客厅', '卧室', '餐厨', '卫浴', '家电', '书房 · 休闲']

type CatalogRow = readonly [string, string, number, number, number, string]
const CATALOG_GROUPS: ReadonlyArray<readonly [FurnitureCategory, readonly CatalogRow[]]> = [
  ['卧室', [
    ['bed', '双人床 1.8m', 1800, 2000, 1080, '#c9d6df'], ['bed', '双人床 1.5m', 1500, 2000, 1080, '#d8c7dc'], ['bed', '单人床', 1200, 2000, 1020, '#e8d5b5'],
    ['crib', '婴儿床', 1250, 700, 920, '#efe3d0'], ['nightstand', '床头柜', 450, 400, 520, '#e8dccb'], ['wardrobe', '衣柜', 2000, 600, 2200, '#efe6d8'],
    ['wardrobe', '小衣柜', 1200, 550, 2200, '#efe6d8'], ['dresser', '梳妆台', 1000, 450, 1450, '#efe6d8'], ['desk', '书桌', 1200, 600, 750, '#e2cfb4'],
    ['chair', '椅子', 450, 480, 860, '#cfc6b8'], ['bookshelf', '书架', 800, 300, 1800, '#e2cfb4'], ['baycushion', '飘窗垫', 520, 1800, 520, '#e7dccd']
  ]],
  ['客厅', [
    ['sofa', '三人沙发', 2400, 900, 850, '#b7c4b0'], ['sofa', '双人沙发', 1700, 880, 850, '#c3cbd6'], ['cornersofa', '转角沙发', 2800, 1700, 840, '#b7c4b0'],
    ['armchair', '单人沙发', 850, 850, 820, '#d6b99a'], ['beanbag', '懒人沙发', 800, 800, 650, '#e0b98f'], ['coffeetable', '茶几', 1300, 650, 420, '#e8dccb'],
    ['sidetable', '边几', 500, 500, 540, '#d9c3a3'], ['tvstand', '电视柜', 2400, 400, 480, '#e2cfb4'], ['rug', '地毯', 2400, 1700, 20, '#d9cbb8'],
    ['shoecab', '鞋柜', 1000, 350, 1020, '#efe6d8'], ['shoecab', '玄关柜', 1400, 380, 1020, '#e6dccc'], ['floorlamp', '落地灯', 450, 450, 1650, '#3d3a34'],
    ['plant', '绿植', 500, 500, 1100, '#a9c39b'], ['plant', '大绿植', 700, 700, 1650, '#9dbb8c']
  ]],
  ['餐厨', [
    ['table', '餐桌', 1400, 800, 760, '#e2cfb4'], ['table', '六人餐桌', 1800, 900, 760, '#d8c2a2'], ['roundtable', '圆桌', 1000, 1000, 760, '#e2cfb4'],
    ['chair', '餐椅', 450, 480, 860, '#cfc6b8'], ['island', '岛台', 1800, 900, 920, '#e9e5de'], ['barstool', '吧椅', 420, 420, 760, '#6b5d4c'],
    ['counter', '橱柜台面', 1600, 600, 860, '#e9e5de'], ['stove', '燃气灶', 750, 450, 900, '#dcdcdc'], ['ksink', '水槽', 800, 450, 880, '#e1e6ea'],
    ['fridge', '冰箱', 700, 700, 1860, '#dfe4e8'], ['cabinet', '餐边柜', 1600, 400, 880, '#efe6d8']
  ]],
  ['卫浴', [
    ['toilet', '马桶', 400, 700, 780, '#ffffff'], ['vanity', '浴室柜', 800, 500, 850, '#eef1f3'], ['vanity', '双盆浴室柜', 1200, 500, 850, '#eef1f3'],
    ['shower', '淋浴房', 900, 900, 2100, '#e4edf2'], ['bathtub', '浴缸', 1600, 750, 600, '#eef3f6'], ['washer', '洗衣机', 600, 600, 850, '#e6ebee'],
    ['waterheater', '电热水器', 800, 450, 450, '#f4f4f2'], ['cabinet', '储物柜', 1000, 400, 880, '#efe6d8']
  ]],
  ['家电', [
    ['tv', '65 寸电视', 1450, 80, 860, '#1d1d1f'], ['tv', '55 寸电视', 1230, 80, 740, '#1d1d1f'], ['fridge', '对开门冰箱', 910, 700, 1900, '#c9ced3'],
    ['aircon', '柜机空调', 500, 380, 1780, '#f6f7f8'], ['acwall', '挂机空调', 900, 250, 320, '#f6f7f8'], ['dishwasher', '洗碗机', 600, 600, 820, '#c9ced3'],
    ['ovencol', '蒸烤箱高柜', 600, 600, 2100, '#efe6d8'], ['dryer', '烘干机', 600, 600, 850, '#e6ebee'], ['purifier', '空气净化器', 400, 300, 720, '#f4f4f2']
  ]],
  ['书房 · 休闲', [
    ['desk', '长书桌', 1600, 700, 750, '#d8c2a2'], ['officechair', '办公椅', 620, 620, 1120, '#4a4f55'], ['bookshelf', '大书架', 1600, 350, 2000, '#e2cfb4'],
    ['piano', '立式钢琴', 1500, 600, 1220, '#1f1d1b'], ['treadmill', '跑步机', 800, 1800, 1320, '#3a3a3c'], ['armchair', '阅读椅', 750, 800, 840, '#c9a98a']
  ]]
]

export const FURNITURE_CATALOG: FurnitureCatalogItem[] = CATALOG_GROUPS.flatMap(([category, rows]) =>
  rows.map(([type, name, widthMm, depthMm, heightMm, colorHex]) => ({ type, name, category, widthMm, depthMm, heightMm, colorHex }))
)

const KEYWORD_MAP: ReadonlyArray<readonly [RegExp, string]> = [
  [/转角沙发/, 'cornersofa'], [/懒人沙发/, 'beanbag'], [/单人沙发|阅读椅/, 'armchair'], [/沙发/, 'sofa'], [/婴儿床/, 'crib'],
  [/床头柜/, 'nightstand'], [/床/, 'bed'], [/衣柜/, 'wardrobe'], [/梳妆台/, 'dresser'], [/书桌/, 'desk'],
  [/办公椅/, 'officechair'], [/吧椅/, 'barstool'], [/椅/, 'chair'], [/书架/, 'bookshelf'], [/飘窗/, 'baycushion'],
  [/茶几/, 'coffeetable'], [/边几/, 'sidetable'], [/电视柜/, 'tvstand'], [/电视/, 'tv'], [/地毯/, 'rug'],
  [/鞋柜|玄关/, 'shoecab'], [/落地灯/, 'floorlamp'], [/绿植|盆栽/, 'plant'], [/岛台/, 'island'], [/圆桌/, 'roundtable'],
  [/餐桌/, 'table'], [/橱柜|台面/, 'counter'], [/燃气灶/, 'stove'], [/水槽/, 'ksink'], [/冰箱/, 'fridge'],
  [/马桶/, 'toilet'], [/浴室柜/, 'vanity'], [/淋浴/, 'shower'], [/浴缸/, 'bathtub'], [/洗衣机/, 'washer'],
  [/烘干机/, 'dryer'], [/热水器/, 'waterheater'], [/柜机空调/, 'aircon'], [/挂机空调|空调/, 'acwall'], [/洗碗机/, 'dishwasher'],
  [/烤箱/, 'ovencol'], [/净化器/, 'purifier'], [/钢琴/, 'piano'], [/跑步机/, 'treadmill'], [/柜/, 'cabinet']
]

export function yawDegToQuaternion(yawDeg: number): QuaternionXyzw {
  const rad = (yawDeg * Math.PI) / 180
  return [0, 0, Math.sin(rad / 2), Math.cos(rad / 2)]
}

export function quaternionToYawDeg(q: QuaternionXyzw): number {
  const [x, y, z, w] = q
  return (Math.atan2(2 * (w * z + x * y), 1 - 2 * (y * y + z * z)) * 180) / Math.PI
}

export function resolveCatalogForFurnitureBox(box: FurnitureBox): { type: string; colorHex: string } {
  const idMatch = /^furn_([a-z]+)_/.exec(box.furnitureId)
  if (idMatch) {
    const found = FURNITURE_CATALOG.find((item) => item.type === idMatch[1])
    if (found) return { type: found.type, colorHex: found.colorHex }
  }
  const exact = FURNITURE_CATALOG.find((item) => item.name === box.name)
  if (exact) return { type: exact.type, colorHex: exact.colorHex }
  for (const [re, type] of KEYWORD_MAP) {
    if (re.test(box.name)) {
      return { type, colorHex: FURNITURE_CATALOG.find((item) => item.type === type)?.colorHex ?? '#d8c8b0' }
    }
  }
  return { type: 'cabinet', colorHex: '#94a3b8' }
}

export function createFurnitureBoxFromCatalog(item: FurnitureCatalogItem, xMm: number, yMm: number, yawDeg = 0): FurnitureBox {
  const elevationZ = item.type === 'acwall' ? 2150 : item.type === 'waterheater' ? 1850 : item.heightMm / 2
  return {
    furnitureId: `furn_${item.type}_${Date.now().toString(36)}_${Math.floor(Math.random() * 1000)}`,
    name: item.name,
    positionMm: [Math.round(xMm), Math.round(yMm), Math.round(elevationZ)],
    sizeMm: [item.widthMm, item.depthMm, item.heightMm],
    orientationXyzw: yawDegToQuaternion(yawDeg)
  }
}

/** 2D 家具贴墙自动吸附（双墙角两轮约束，0mm 穿墙，NaN/端点外悬空安全） */
export function snapFurnitureToWalls(
  cxMm: number, cyMm: number, sizeMm: [number, number, number], yawDeg: number, scene: FloorplanSceneIR, snapThresholdMm = 260
): WallSnapResult {
  if (!Number.isFinite(cxMm) || !Number.isFinite(cyMm)) {
    return { xMm: Number.isFinite(cxMm) ? Math.round(cxMm) : 0, yMm: Number.isFinite(cyMm) ? Math.round(cyMm) : 0, snapped: false }
  }
  const safeYaw = Number.isFinite(yawDeg) ? yawDeg : 0
  const safeW = Number.isFinite(sizeMm[0]) && sizeMm[0] > 0 ? sizeMm[0] : 0
  const safeD = Number.isFinite(sizeMm[1]) && sizeMm[1] > 0 ? sizeMm[1] : 0
  const safeThreshold = Number.isFinite(snapThresholdMm) && snapThresholdMm >= 0 ? snapThresholdMm : 260
  const vMap = new Map(scene.vertices.map((v) => [v.vertexId, v]))
  const rad = (safeYaw * Math.PI) / 180
  const [cosNeg, sinNeg, cosAbs, sinAbs] = [Math.cos(-rad), Math.sin(-rad), Math.abs(Math.cos(rad)), Math.abs(Math.sin(rad))]

  interface Candidate { wallId: string; nx: number; ny: number; delta: number; gap: number; penetration: number }
  const findBestWall = (px: number, py: number, excludeWallId?: string, prevNormal?: [number, number]): Candidate | null => {
    let best: Candidate | null = null
    for (const wall of scene.walls) {
      if (wall.wallId === excludeWallId) continue
      const a = vMap.get(wall.startVertexId), b = vMap.get(wall.endVertexId)
      if (!a || !b) continue
      const dx = b.xMm - a.xMm, dy = b.yMm - a.yMm, len = Math.hypot(dx, dy)
      if (len < 100) continue
      const ux = dx / len, uy = dy / len, nx = -uy, ny = ux
      const relX = px - a.xMm, relY = py - a.yMm, along = relX * ux + relY * uy
      if (along < 0 || along > len) continue
      const signedDist = relX * nx + relY * ny, side = signedDist >= 0 ? 1 : -1
      const localNx = nx * cosNeg - ny * sinNeg, localNy = nx * sinNeg + ny * cosNeg
      const halfProj = (Math.abs(localNx) * safeW + Math.abs(localNy) * safeD) / 2 || (cosAbs * safeD + sinAbs * safeW) / 2
      const targetDist = wall.thicknessMm / 2 + halfProj, absDist = Math.abs(signedDist)
      const penetration = targetDist - absDist, gap = Math.abs(absDist - targetDist)
      if (prevNormal) {
        if (penetration <= 0 && (Math.abs(nx * prevNormal[0] + ny * prevNormal[1]) > 0.85 || gap > safeThreshold)) continue
      } else if (penetration <= 0 && gap > safeThreshold) continue
      const cand: Candidate = { wallId: wall.wallId, nx, ny, delta: side * targetDist - signedDist, gap, penetration }
      if (!best || (cand.penetration > 0 ? best.penetration <= 0 || cand.penetration > best.penetration : best.penetration <= 0 && cand.gap < best.gap)) {
        best = cand
      }
    }
    return best
  }

  let curX = cxMm, curY = cyMm, snappedWallId: string | undefined
  const first = findBestWall(curX, curY)
  if (first) {
    curX = Math.round(curX + first.nx * first.delta); curY = Math.round(curY + first.ny * first.delta)
    snappedWallId = first.wallId
    const second = findBestWall(curX, curY, first.wallId, [first.nx, first.ny])
    if (second) { curX = Math.round(curX + second.nx * second.delta); curY = Math.round(curY + second.ny * second.delta) }
  }
  return { xMm: curX, yMm: curY, snapped: Boolean(snappedWallId), wallId: snappedWallId }
}
