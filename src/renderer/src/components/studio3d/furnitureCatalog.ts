/**
 * 60+ 离线程序化家装与家电素材库 + 2D 贴墙自动吸附算法
 *
 * 致谢：家具分类体系、标准毫米尺寸与贴墙吸附交互设计参考自开源项目
 * wy51ai/floorplan-3d (MIT License: https://github.com/wy51ai/floorplan-3d)，
 * 已完全重构并适配「造境工作台」FloorplanSceneIR 毫米级右手坐标系 (XY 平面, +Z 向上)。
 */

import type {
  FloorplanSceneIR,
  FurnitureBox,
  QuaternionXyzw
} from '../../../../shared/sceneContract'

export type FurnitureCategory =
  | '卧室'
  | '客厅'
  | '餐厨'
  | '卫浴'
  | '家电'
  | '书房 · 休闲'

export interface FurnitureCatalogItem {
  type: string
  name: string
  category: FurnitureCategory
  /** 宽 X (mm) */
  widthMm: number
  /** 深 Y (mm) */
  depthMm: number
  /** 高 Z (mm) */
  heightMm: number
  colorHex: string
}

export const FURNITURE_CATEGORIES: FurnitureCategory[] = [
  '客厅',
  '卧室',
  '餐厨',
  '卫浴',
  '家电',
  '书房 · 休闲'
]

export const FURNITURE_CATALOG: FurnitureCatalogItem[] = [
  // 卧室 (12)
  { type: 'bed', name: '双人床 1.8m', category: '卧室', widthMm: 1800, depthMm: 2000, heightMm: 1080, colorHex: '#c9d6df' },
  { type: 'bed', name: '双人床 1.5m', category: '卧室', widthMm: 1500, depthMm: 2000, heightMm: 1080, colorHex: '#d8c7dc' },
  { type: 'bed', name: '单人床', category: '卧室', widthMm: 1200, depthMm: 2000, heightMm: 1020, colorHex: '#e8d5b5' },
  { type: 'crib', name: '婴儿床', category: '卧室', widthMm: 1250, depthMm: 700, heightMm: 920, colorHex: '#efe3d0' },
  { type: 'nightstand', name: '床头柜', category: '卧室', widthMm: 450, depthMm: 400, heightMm: 520, colorHex: '#e8dccb' },
  { type: 'wardrobe', name: '衣柜', category: '卧室', widthMm: 2000, depthMm: 600, heightMm: 2200, colorHex: '#efe6d8' },
  { type: 'wardrobe', name: '小衣柜', category: '卧室', widthMm: 1200, depthMm: 550, heightMm: 2200, colorHex: '#efe6d8' },
  { type: 'dresser', name: '梳妆台', category: '卧室', widthMm: 1000, depthMm: 450, heightMm: 1450, colorHex: '#efe6d8' },
  { type: 'desk', name: '书桌', category: '卧室', widthMm: 1200, depthMm: 600, heightMm: 750, colorHex: '#e2cfb4' },
  { type: 'chair', name: '椅子', category: '卧室', widthMm: 450, depthMm: 480, heightMm: 860, colorHex: '#cfc6b8' },
  { type: 'bookshelf', name: '书架', category: '卧室', widthMm: 800, depthMm: 300, heightMm: 1800, colorHex: '#e2cfb4' },
  { type: 'baycushion', name: '飘窗垫', category: '卧室', widthMm: 520, depthMm: 1800, heightMm: 520, colorHex: '#e7dccd' },

  // 客厅 (14)
  { type: 'sofa', name: '三人沙发', category: '客厅', widthMm: 2400, depthMm: 900, heightMm: 850, colorHex: '#b7c4b0' },
  { type: 'sofa', name: '双人沙发', category: '客厅', widthMm: 1700, depthMm: 880, heightMm: 850, colorHex: '#c3cbd6' },
  { type: 'cornersofa', name: '转角沙发', category: '客厅', widthMm: 2800, depthMm: 1700, heightMm: 840, colorHex: '#b7c4b0' },
  { type: 'armchair', name: '单人沙发', category: '客厅', widthMm: 850, depthMm: 850, heightMm: 820, colorHex: '#d6b99a' },
  { type: 'beanbag', name: '懒人沙发', category: '客厅', widthMm: 800, depthMm: 800, heightMm: 650, colorHex: '#e0b98f' },
  { type: 'coffeetable', name: '茶几', category: '客厅', widthMm: 1300, depthMm: 650, heightMm: 420, colorHex: '#e8dccb' },
  { type: 'sidetable', name: '边几', category: '客厅', widthMm: 500, depthMm: 500, heightMm: 540, colorHex: '#d9c3a3' },
  { type: 'tvstand', name: '电视柜', category: '客厅', widthMm: 2400, depthMm: 400, heightMm: 480, colorHex: '#e2cfb4' },
  { type: 'rug', name: '地毯', category: '客厅', widthMm: 2400, depthMm: 1700, heightMm: 20, colorHex: '#d9cbb8' },
  { type: 'shoecab', name: '鞋柜', category: '客厅', widthMm: 1000, depthMm: 350, heightMm: 1020, colorHex: '#efe6d8' },
  { type: 'shoecab', name: '玄关柜', category: '客厅', widthMm: 1400, depthMm: 380, heightMm: 1020, colorHex: '#e6dccc' },
  { type: 'floorlamp', name: '落地灯', category: '客厅', widthMm: 450, depthMm: 450, heightMm: 1650, colorHex: '#3d3a34' },
  { type: 'plant', name: '绿植', category: '客厅', widthMm: 500, depthMm: 500, heightMm: 1100, colorHex: '#a9c39b' },
  { type: 'plant', name: '大绿植', category: '客厅', widthMm: 700, depthMm: 700, heightMm: 1650, colorHex: '#9dbb8c' },

  // 餐厨 (11)
  { type: 'table', name: '餐桌', category: '餐厨', widthMm: 1400, depthMm: 800, heightMm: 760, colorHex: '#e2cfb4' },
  { type: 'table', name: '六人餐桌', category: '餐厨', widthMm: 1800, depthMm: 900, heightMm: 760, colorHex: '#d8c2a2' },
  { type: 'roundtable', name: '圆桌', category: '餐厨', widthMm: 1000, depthMm: 1000, heightMm: 760, colorHex: '#e2cfb4' },
  { type: 'chair', name: '餐椅', category: '餐厨', widthMm: 450, depthMm: 480, heightMm: 860, colorHex: '#cfc6b8' },
  { type: 'island', name: '岛台', category: '餐厨', widthMm: 1800, depthMm: 900, heightMm: 920, colorHex: '#e9e5de' },
  { type: 'barstool', name: '吧椅', category: '餐厨', widthMm: 420, depthMm: 420, heightMm: 760, colorHex: '#6b5d4c' },
  { type: 'counter', name: '橱柜台面', category: '餐厨', widthMm: 1600, depthMm: 600, heightMm: 860, colorHex: '#e9e5de' },
  { type: 'stove', name: '燃气灶', category: '餐厨', widthMm: 750, depthMm: 450, heightMm: 900, colorHex: '#dcdcdc' },
  { type: 'ksink', name: '水槽', category: '餐厨', widthMm: 800, depthMm: 450, heightMm: 880, colorHex: '#e1e6ea' },
  { type: 'fridge', name: '冰箱', category: '餐厨', widthMm: 700, depthMm: 700, heightMm: 1860, colorHex: '#dfe4e8' },
  { type: 'cabinet', name: '餐边柜', category: '餐厨', widthMm: 1600, depthMm: 400, heightMm: 880, colorHex: '#efe6d8' },

  // 卫浴 (8)
  { type: 'toilet', name: '马桶', category: '卫浴', widthMm: 400, depthMm: 700, heightMm: 780, colorHex: '#ffffff' },
  { type: 'vanity', name: '浴室柜', category: '卫浴', widthMm: 800, depthMm: 500, heightMm: 850, colorHex: '#eef1f3' },
  { type: 'vanity', name: '双盆浴室柜', category: '卫浴', widthMm: 1200, depthMm: 500, heightMm: 850, colorHex: '#eef1f3' },
  { type: 'shower', name: '淋浴房', category: '卫浴', widthMm: 900, depthMm: 900, heightMm: 2100, colorHex: '#e4edf2' },
  { type: 'bathtub', name: '浴缸', category: '卫浴', widthMm: 1600, depthMm: 750, heightMm: 600, colorHex: '#eef3f6' },
  { type: 'washer', name: '洗衣机', category: '卫浴', widthMm: 600, depthMm: 600, heightMm: 850, colorHex: '#e6ebee' },
  { type: 'waterheater', name: '电热水器', category: '卫浴', widthMm: 800, depthMm: 450, heightMm: 450, colorHex: '#f4f4f2' },
  { type: 'cabinet', name: '储物柜', category: '卫浴', widthMm: 1000, depthMm: 400, heightMm: 880, colorHex: '#efe6d8' },

  // 家电 (9)
  { type: 'tv', name: '65 寸电视', category: '家电', widthMm: 1450, depthMm: 80, heightMm: 860, colorHex: '#1d1d1f' },
  { type: 'tv', name: '55 寸电视', category: '家电', widthMm: 1230, depthMm: 80, heightMm: 740, colorHex: '#1d1d1f' },
  { type: 'fridge', name: '对开门冰箱', category: '家电', widthMm: 910, depthMm: 700, heightMm: 1900, colorHex: '#c9ced3' },
  { type: 'aircon', name: '柜机空调', category: '家电', widthMm: 500, depthMm: 380, heightMm: 1780, colorHex: '#f6f7f8' },
  { type: 'acwall', name: '挂机空调', category: '家电', widthMm: 900, depthMm: 250, heightMm: 320, colorHex: '#f6f7f8' },
  { type: 'dishwasher', name: '洗碗机', category: '家电', widthMm: 600, depthMm: 600, heightMm: 820, colorHex: '#c9ced3' },
  { type: 'ovencol', name: '蒸烤箱高柜', category: '家电', widthMm: 600, depthMm: 600, heightMm: 2100, colorHex: '#efe6d8' },
  { type: 'dryer', name: '烘干机', category: '家电', widthMm: 600, depthMm: 600, heightMm: 850, colorHex: '#e6ebee' },
  { type: 'purifier', name: '空气净化器', category: '家电', widthMm: 400, depthMm: 300, heightMm: 720, colorHex: '#f4f4f2' },

  // 书房 · 休闲 (6)
  { type: 'desk', name: '长书桌', category: '书房 · 休闲', widthMm: 1600, depthMm: 700, heightMm: 750, colorHex: '#d8c2a2' },
  { type: 'officechair', name: '办公椅', category: '书房 · 休闲', widthMm: 620, depthMm: 620, heightMm: 1120, colorHex: '#4a4f55' },
  { type: 'bookshelf', name: '大书架', category: '书房 · 休闲', widthMm: 1600, depthMm: 350, heightMm: 2000, colorHex: '#e2cfb4' },
  { type: 'piano', name: '立式钢琴', category: '书房 · 休闲', widthMm: 1500, depthMm: 600, heightMm: 1220, colorHex: '#1f1d1b' },
  { type: 'treadmill', name: '跑步机', category: '书房 · 休闲', widthMm: 800, depthMm: 1800, heightMm: 1320, colorHex: '#3a3a3c' },
  { type: 'armchair', name: '阅读椅', category: '书房 · 休闲', widthMm: 750, depthMm: 800, heightMm: 840, colorHex: '#c9a98a' }
]

/** 将绕 +Z 轴的平面偏航角（度）转为标准四元数 [x, y, z, w] */
export function yawDegToQuaternion(yawDeg: number): QuaternionXyzw {
  const rad = (yawDeg * Math.PI) / 180
  return [0, 0, Math.sin(rad / 2), Math.cos(rad / 2)]
}

/** 从标准四元数提取绕 +Z 轴的偏航角（度） */
export function quaternionToYawDeg(q: QuaternionXyzw): number {
  const [x, y, z, w] = q
  const siny = 2 * (w * z + x * y)
  const cosy = 1 - 2 * (y * y + z * z)
  return (Math.atan2(siny, cosy) * 180) / Math.PI
}

/** 根据家具 ID 或名称智能反推素材类型与配色，100% 兼容历史 FurnitureBox */
export function resolveCatalogForFurnitureBox(box: FurnitureBox): {
  type: string
  colorHex: string
} {
  // 1. 优先匹配 ID 编码格式 `furn_<type>_...`
  const idMatch = /^furn_([a-z]+)_/.exec(box.furnitureId)
  if (idMatch) {
    const found = FURNITURE_CATALOG.find((item) => item.type === idMatch[1])
    if (found) return { type: found.type, colorHex: found.colorHex }
  }

  // 2. 精确名称匹配
  const exact = FURNITURE_CATALOG.find((item) => item.name === box.name)
  if (exact) return { type: exact.type, colorHex: exact.colorHex }

  // 3. 关键字模糊匹配（兼容 starter 场景中的「意式双人沙发」「开放式岛台」「圆角茶几」等）
  const n = box.name
  const keywordMap: Array<[RegExp, string]> = [
    [/转角沙发/, 'cornersofa'],
    [/懒人沙发/, 'beanbag'],
    [/单人沙发|阅读椅/, 'armchair'],
    [/沙发/, 'sofa'],
    [/婴儿床/, 'crib'],
    [/床头柜/, 'nightstand'],
    [/床/, 'bed'],
    [/衣柜/, 'wardrobe'],
    [/梳妆台/, 'dresser'],
    [/书桌/, 'desk'],
    [/办公椅/, 'officechair'],
    [/吧椅/, 'barstool'],
    [/椅/, 'chair'],
    [/书架/, 'bookshelf'],
    [/飘窗/, 'baycushion'],
    [/茶几/, 'coffeetable'],
    [/边几/, 'sidetable'],
    [/电视柜/, 'tvstand'],
    [/电视/, 'tv'],
    [/地毯/, 'rug'],
    [/鞋柜|玄关/, 'shoecab'],
    [/落地灯/, 'floorlamp'],
    [/绿植|盆栽/, 'plant'],
    [/岛台/, 'island'],
    [/圆桌/, 'roundtable'],
    [/餐桌/, 'table'],
    [/橱柜|台面/, 'counter'],
    [/燃气灶/, 'stove'],
    [/水槽/, 'ksink'],
    [/冰箱/, 'fridge'],
    [/马桶/, 'toilet'],
    [/浴室柜/, 'vanity'],
    [/淋浴/, 'shower'],
    [/浴缸/, 'bathtub'],
    [/洗衣机/, 'washer'],
    [/烘干机/, 'dryer'],
    [/热水器/, 'waterheater'],
    [/柜机空调/, 'aircon'],
    [/挂机空调|空调/, 'acwall'],
    [/洗碗机/, 'dishwasher'],
    [/烤箱/, 'ovencol'],
    [/净化器/, 'purifier'],
    [/钢琴/, 'piano'],
    [/跑步机/, 'treadmill'],
    [/柜/, 'cabinet']
  ]
  for (const [re, type] of keywordMap) {
    if (re.test(n)) {
      const found = FURNITURE_CATALOG.find((item) => item.type === type)
      return { type, colorHex: found?.colorHex ?? '#d8c8b0' }
    }
  }
  return { type: 'cabinet', colorHex: '#94a3b8' }
}

/** 由目录条目直接创建合法的 FloorplanSceneIR FurnitureBox */
export function createFurnitureBoxFromCatalog(
  item: FurnitureCatalogItem,
  xMm: number,
  yMm: number,
  yawDeg = 0
): FurnitureBox {
  const elevationZ =
    item.type === 'acwall' ? 2150 : item.type === 'waterheater' ? 1850 : item.heightMm / 2
  return {
    furnitureId: `furn_${item.type}_${Date.now().toString(36)}_${Math.floor(Math.random() * 1000)}`,
    name: item.name,
    positionMm: [Math.round(xMm), Math.round(yMm), Math.round(elevationZ)],
    sizeMm: [item.widthMm, item.depthMm, item.heightMm],
    orientationXyzw: yawDegToQuaternion(yawDeg)
  }
}

export interface WallSnapResult {
  xMm: number
  yMm: number
  snapped: boolean
  wallId?: string
}

/**
 * 2D 家具贴墙自动吸附（基于 FloorplanSceneIR 墙体中心线与墙厚，双墙角两轮约束，0mm 穿墙）
 * 当家具边缘进入距墙面 `snapThresholdMm` 范围内或已发生穿墙时，自动沿墙法线贴齐墙表面。
 */
export function snapFurnitureToWalls(
  cxMm: number,
  cyMm: number,
  sizeMm: [number, number, number],
  yawDeg: number,
  scene: FloorplanSceneIR,
  snapThresholdMm = 260
): WallSnapResult {
  if (!Number.isFinite(cxMm) || !Number.isFinite(cyMm)) {
    return {
      xMm: Number.isFinite(cxMm) ? Math.round(cxMm) : 0,
      yMm: Number.isFinite(cyMm) ? Math.round(cyMm) : 0,
      snapped: false
    }
  }

  const safeYaw = Number.isFinite(yawDeg) ? yawDeg : 0
  const safeW = Number.isFinite(sizeMm[0]) && sizeMm[0] > 0 ? sizeMm[0] : 0
  const safeD = Number.isFinite(sizeMm[1]) && sizeMm[1] > 0 ? sizeMm[1] : 0
  const safeThreshold = Number.isFinite(snapThresholdMm) && snapThresholdMm >= 0 ? snapThresholdMm : 260

  const vMap = new Map(scene.vertices.map((v) => [v.vertexId, v]))
  const rad = (safeYaw * Math.PI) / 180
  const cosNeg = Math.cos(-rad)
  const sinNeg = Math.sin(-rad)
  const cosAbs = Math.abs(Math.cos(rad))
  const sinAbs = Math.abs(Math.sin(rad))

  interface Candidate {
    wallId: string
    nx: number
    ny: number
    delta: number
    gap: number
    penetration: number
  }

  const findBestWall = (
    px: number,
    py: number,
    excludeWallId?: string,
    prevNormal?: [number, number]
  ): Candidate | null => {
    let best: Candidate | null = null
    for (const wall of scene.walls) {
      if (wall.wallId === excludeWallId) continue
      const a = vMap.get(wall.startVertexId)
      const b = vMap.get(wall.endVertexId)
      if (!a || !b) continue

      const dx = b.xMm - a.xMm
      const dy = b.yMm - a.yMm
      const len = Math.hypot(dx, dy)
      if (len < 100) continue

      const ux = dx / len
      const uy = dy / len
      const nx = -uy
      const ny = ux

      const relX = px - a.xMm
      const relY = py - a.yMm
      const along = relX * ux + relY * uy
      // 仅匹配真实墙段投影区间 [0, len]，避免短墙端点外悬空误吸附
      if (along < 0 || along > len) continue

      const signedDist = relX * nx + relY * ny
      const side = signedDist >= 0 ? 1 : -1

      // 计算旋转后家具在墙法线方向上的半投影深度
      const localNx = nx * cosNeg - ny * sinNeg
      const localNy = nx * sinNeg + ny * cosNeg
      const halfProj =
        (Math.abs(localNx) * safeW + Math.abs(localNy) * safeD) / 2 ||
        (cosAbs * safeD + sinAbs * safeW) / 2

      const targetDist = wall.thicknessMm / 2 + halfProj
      const absDist = Math.abs(signedDist)
      const penetration = targetDist - absDist
      const gap = Math.abs(absDist - targetDist)

      // 第二轮仅约束已穿墙的墙体或非平行拐角墙
      if (prevNormal) {
        const dot = Math.abs(nx * prevNormal[0] + ny * prevNormal[1])
        if (penetration <= 0 && (dot > 0.85 || gap > safeThreshold)) continue
      } else if (penetration <= 0 && gap > safeThreshold) {
        continue
      }

      const delta = side * targetDist - signedDist
      const cand: Candidate = { wallId: wall.wallId, nx, ny, delta, gap, penetration }

      if (!best) {
        best = cand
      } else if (cand.penetration > 0 && best.penetration <= 0) {
        best = cand
      } else if (cand.penetration > 0 && best.penetration > 0) {
        if (cand.penetration > best.penetration) best = cand
      } else if (best.penetration <= 0 && cand.gap < best.gap) {
        best = cand
      }
    }
    return best
  }

  let curX = cxMm
  let curY = cyMm
  let snappedWallId: string | undefined

  const first = findBestWall(curX, curY)
  if (first) {
    curX = Math.round(curX + first.nx * first.delta)
    curY = Math.round(curY + first.ny * first.delta)
    snappedWallId = first.wallId

    // 第二轮约束：处理双墙拐角与相邻垂直墙穿墙
    const second = findBestWall(curX, curY, first.wallId, [first.nx, first.ny])
    if (second) {
      curX = Math.round(curX + second.nx * second.delta)
      curY = Math.round(curY + second.ny * second.delta)
    }
  }

  return {
    xMm: curX,
    yMm: curY,
    snapped: Boolean(snappedWallId),
    wallId: snappedWallId
  }
}
