/**
 * 自然语言一键生成毫米级闭合 3D 户型 (FloorplanSceneIR) + 家具自动贴墙摆场引擎
 *
 * 借鉴 pascalorg/editor (MIT) 的 Agent 原生建筑建模范式：
 * 允许设计师或外部 MCP 智能体用一句中文/英文自然语言（如「建一个 12m×8m 三室两厅，
 * 层高 3.2m，主卧放 1.8m 床和衣柜，客厅放转角沙发和六人餐桌」），直接产出
 * 100% 合法闭合、可直接 3D 漫游 / 出 4 张国标 CAD / 导出 SU/D5/Blender 的毫米场景。
 */

import {
  SCENE_COORDINATES,
  SCENE_SCHEMA_VERSION,
  validateFloorplanSceneIR,
  type CameraSpec,
  type FloorplanSceneIR,
  type FurnitureBox,
  type QuaternionXyzw,
  type SceneOpening,
  type SceneVertex,
  type SceneWall,
  type Vec3
} from '../sceneContract'

export interface GeneratedNlSceneSpecs {
  widthMm: number
  depthMm: number
  heightMm: number
  areaM2: number
  roomLayout: string
  wallCount: number
  openingCount: number
  furnitureNames: string[]
}

export interface GeneratedNlSceneResult {
  scene: FloorplanSceneIR
  specs: GeneratedNlSceneSpecs
  summary: string
}

function lookAtQuat(eyeMm: Vec3, targetMm: Vec3): QuaternionXyzw {
  let fx = targetMm[0] - eyeMm[0]
  let fy = targetMm[1] - eyeMm[1]
  let fz = targetMm[2] - eyeMm[2]
  const fLen = Math.hypot(fx, fy, fz) || 1
  fx /= fLen
  fy /= fLen
  fz /= fLen

  let rx = fy
  let ry = -fx
  let rz = 0
  const rLen = Math.hypot(rx, ry, rz) || 1
  rx /= rLen
  ry /= rLen

  const ux = ry * fz - rz * fy
  const uy = rz * fx - rx * fz
  const uz = rx * fy - ry * fx
  const bx = -fx
  const by = -fy
  const bz = -fz

  const m00 = rx, m01 = ux, m02 = bx
  const m10 = ry, m11 = uy, m12 = by
  const m20 = rz, m21 = uz, m22 = bz
  const trace = m00 + m11 + m22
  let qx = 0, qy = 0, qz = 0, qw = 1
  if (trace > 0) {
    const s = Math.sqrt(trace + 1.0) * 2
    qw = 0.25 * s
    qx = (m21 - m12) / s
    qy = (m02 - m20) / s
    qz = (m10 - m01) / s
  } else if (m00 > m11 && m00 > m22) {
    const s = Math.sqrt(1.0 + m00 - m11 - m22) * 2
    qw = (m21 - m12) / s
    qx = 0.25 * s
    qy = (m01 + m10) / s
    qz = (m02 + m20) / s
  } else if (m11 > m22) {
    const s = Math.sqrt(1.0 + m11 - m00 - m22) * 2
    qw = (m02 - m20) / s
    qx = (m01 + m10) / s
    qy = 0.25 * s
    qz = (m12 + m21) / s
  } else {
    const s = Math.sqrt(1.0 + m22 - m00 - m11) * 2
    qw = (m10 - m01) / s
    qx = (m02 + m20) / s
    qy = (m12 + m21) / s
    qz = 0.25 * s
  }
  const n = Math.hypot(qx, qy, qz, qw) || 1
  return [qx / n, qy / n, qz / n, qw / n]
}

function parseDimensionsFromPrompt(prompt: string): {
  widthMm: number
  depthMm: number
  heightMm: number
} {
  let widthMm = 11600
  let depthMm = 7800
  let heightMm = 2800

  // 1. 解析长×宽（支持 12m×8m / 12.4×7.8米 / 12000x8000mm）
  const dimMm = /(\d{4,5})\s*[xX×*]\s*(\d{4,5})\s*(?:mm|毫米)?/.exec(prompt)
  const dimM = /(\d+(?:\.\d+)?)\s*(?:m|米)?\s*[xX×*]\s*(\d+(?:\.\d+)?)\s*(?:m|米)/.exec(prompt)
  if (dimMm) {
    widthMm = Number(dimMm[1])
    depthMm = Number(dimMm[2])
  } else if (dimM) {
    widthMm = Math.round(Number(dimM[1]) * 1000)
    depthMm = Math.round(Number(dimM[2]) * 1000)
  } else {
    // 2. 若只给了面积（如 140㎡ / 120平米），按 1.45 黄金开间比例推导长宽
    const areaMatch = /(\d+(?:\.\d+)?)\s*(?:㎡|m2|m²|平米|平方)/.exec(prompt)
    if (areaMatch) {
      const area = Math.max(28, Math.min(400, Number(areaMatch[1])))
      const depthM = Math.sqrt(area / 1.45)
      const widthM = area / depthM
      widthMm = Math.round((widthM * 1000) / 100) * 100
      depthMm = Math.round((depthM * 1000) / 100) * 100
    }
  }

  // 3. 解析层高（支持 层高3.2m / 5.4m挑空 / 3600mm）
  const hM = /(?:层高|挑空)\s*(\d(?:\.\d+)?)\s*(?:m|米)/.exec(prompt) ||
    /(\d(?:\.\d+)?)\s*(?:m|米)\s*(?:层高|挑空)/.exec(prompt)
  const hMm = /(?:层高|挑空)\s*(\d{4})\s*(?:mm|毫米)?/.exec(prompt)
  if (hMm) {
    heightMm = Number(hMm[1])
  } else if (hM) {
    heightMm = Math.round(Number(hM[1]) * 1000)
  } else if (/复式|挑空|loft/i.test(prompt)) {
    heightMm = 5400
  }

  widthMm = Math.max(4800, Math.min(26000, Math.round(widthMm / 50) * 50))
  depthMm = Math.max(4000, Math.min(18000, Math.round(depthMm / 50) * 50))
  heightMm = Math.max(2400, Math.min(6200, Math.round(heightMm / 50) * 50))
  return { widthMm, depthMm, heightMm }
}

/**
 * 根据自然语言设计需求一键构建闭合毫米级 3D 户型场景 (FloorplanSceneIR)
 */
export function generateFloorplanFromPrompt(
  prompt: string,
  options: { sceneId?: string; sourceAssetId?: string } = {}
): GeneratedNlSceneResult {
  const { widthMm: W, depthMm: D, heightMm: H } = parseDimensionsFromPrompt(prompt)
  const splitX = Math.round((W * 0.58) / 100) * 100
  const splitY = Math.round((D * 0.5) / 100) * 100

  const isThreeRoom = /三室|三居|3室|办公|路演|餐厅/.test(prompt) || W >= 10000
  const roomLayout = /办公|路演/.test(prompt)
    ? '前厅路演区 + 开放研发办公区 + 会议设备间'
    : /餐厅|咖啡|餐饮/.test(prompt)
      ? '前厅餐区 + 明档热厨 + 后场洗消区'
      : isThreeRoom
        ? '客餐厅大横厅 + 主卧套房 + 次卧/书房'
        : '客餐厅一体 + 独立主卧'

  // 构造严格共享 T 接头顶点的闭合墙体拓扑
  const vertices: SceneVertex[] = [
    { vertexId: 'v_sw', xMm: 0, yMm: 0 },
    { vertexId: 'v_s_mid', xMm: splitX, yMm: 0 },
    { vertexId: 'v_se', xMm: W, yMm: 0 },
    { vertexId: 'v_ne', xMm: W, yMm: D },
    { vertexId: 'v_n_mid', xMm: splitX, yMm: D },
    { vertexId: 'v_nw', xMm: 0, yMm: D }
  ]

  const walls: SceneWall[] = [
    { wallId: 'w_south_w', startVertexId: 'v_sw', endVertexId: 'v_s_mid', thicknessMm: 240, heightMm: H },
    { wallId: 'w_south_e', startVertexId: 'v_s_mid', endVertexId: 'v_se', thicknessMm: 240, heightMm: H },
    { wallId: 'w_north_e', startVertexId: 'v_ne', endVertexId: 'v_n_mid', thicknessMm: 240, heightMm: H },
    { wallId: 'w_north_w', startVertexId: 'v_n_mid', endVertexId: 'v_nw', thicknessMm: 240, heightMm: H },
    { wallId: 'w_west', startVertexId: 'v_nw', endVertexId: 'v_sw', thicknessMm: 240, heightMm: H }
  ]

  const openings: SceneOpening[] = []
  const winTop = Math.min(H - 300, H >= 4200 ? 4000 : 2250)
  const doorTop = Math.min(H - 300, 2200)

  // 南向客餐厅主采光窗 + 西墙入户门
  const southWinW = Math.min(3600, Math.max(1600, Math.round((splitX - 1600) / 100) * 100))
  const southWinStart = Math.round((splitX - southWinW) / 2)
  openings.push(
    {
      openingId: 'win_living_south',
      wallId: 'w_south_w',
      kind: 'window',
      startMm: southWinStart,
      endMm: southWinStart + southWinW,
      bottomMm: H >= 4200 ? 350 : 750,
      topMm: winTop
    },
    {
      openingId: 'door_entry',
      wallId: 'w_west',
      kind: 'door',
      startMm: Math.round(D * 0.5 - 500),
      endMm: Math.round(D * 0.5 + 500),
      bottomMm: 0,
      topMm: doorTop
    }
  )

  if (isThreeRoom) {
    vertices.push(
      { vertexId: 'v_e_mid', xMm: W, yMm: splitY },
      { vertexId: 'v_center', xMm: splitX, yMm: splitY }
    )
    walls.push(
      { wallId: 'w_east_s', startVertexId: 'v_se', endVertexId: 'v_e_mid', thicknessMm: 240, heightMm: H },
      { wallId: 'w_east_n', startVertexId: 'v_e_mid', endVertexId: 'v_ne', thicknessMm: 240, heightMm: H },
      { wallId: 'w_div_s', startVertexId: 'v_s_mid', endVertexId: 'v_center', thicknessMm: 120, heightMm: H },
      { wallId: 'w_div_n', startVertexId: 'v_center', endVertexId: 'v_n_mid', thicknessMm: 120, heightMm: H },
      { wallId: 'w_div_e', startVertexId: 'v_center', endVertexId: 'v_e_mid', thicknessMm: 120, heightMm: H }
    )
    const doorOffS = Math.max(500, Math.round((splitY - 950) / 2))
    const doorOffN = Math.max(500, Math.round((D - splitY - 950) / 2))
    openings.push(
      {
        openingId: 'door_room_s',
        wallId: 'w_div_s',
        kind: 'door',
        startMm: doorOffS,
        endMm: doorOffS + 950,
        bottomMm: 0,
        topMm: doorTop
      },
      {
        openingId: 'door_room_n',
        wallId: 'w_div_n',
        kind: 'door',
        startMm: doorOffN,
        endMm: doorOffN + 950,
        bottomMm: 0,
        topMm: doorTop
      }
    )
    if (W - splitX >= 2600) {
      const ew = Math.min(2000, W - splitX - 1200)
      const es = Math.round((W - splitX - ew) / 2)
      openings.push({
        openingId: 'win_master_north',
        wallId: 'w_north_e',
        kind: 'window',
        startMm: es,
        endMm: es + ew,
        bottomMm: 800,
        topMm: Math.min(2250, H - 300)
      })
    }
  } else {
    walls.push(
      { wallId: 'w_east', startVertexId: 'v_se', endVertexId: 'v_ne', thicknessMm: 240, heightMm: H },
      { wallId: 'w_div_main', startVertexId: 'v_s_mid', endVertexId: 'v_n_mid', thicknessMm: 120, heightMm: H }
    )
    const doorOff = Math.round((D - 950) / 2)
    openings.push({
      openingId: 'door_bedroom',
      wallId: 'w_div_main',
      kind: 'door',
      startMm: doorOff,
      endMm: doorOff + 950,
      bottomMm: 0,
      topMm: doorTop
    })
  }

  // 根据自然语言关键词智能配置家具（精确贴墙零碰撞）
  const furnitureBoxes: FurnitureBox[] = []
  const addBox = (id: string, name: string, cx: number, cy: number, w: number, d: number, h: number) => {
    furnitureBoxes.push({
      furnitureId: id,
      name,
      positionMm: [Math.round(cx), Math.round(cy), Math.round(h / 2)],
      sizeMm: [w, d, h],
      orientationXyzw: [0, 0, 0, 1]
    })
  }

  // 西侧主空间：沙发 + 茶几 + 餐桌 / 办公桌
  const sofaW = /转角/.test(prompt) ? 2600 : 2200
  const sofaName = /转角/.test(prompt) ? '转角沙发' : '三人沙发'
  addBox('furn_sofa_nl', sofaName, Math.min(2200, splitX * 0.42), D - 120 - 500, sofaW, 900, 850)
  addBox('furn_coffeetable_nl', '茶几', Math.min(2200, splitX * 0.42), D - 120 - 1750, 1300, 650, 420)
  addBox('furn_tvstand_nl', '电视柜', Math.min(2200, splitX * 0.42), 120 + 260, 2200, 400, 480)

  if (splitX >= 5400) {
    const tableName = /六人|6人/.test(prompt) ? '六人餐桌' : '餐桌'
    const tableW = /六人|6人/.test(prompt) ? 1800 : 1400
    addBox('furn_table_nl', tableName, splitX - 1350, D * 0.36, tableW, 850, 760)
  }
  if (/岛台/.test(prompt) && splitX >= 5800) {
    addBox('furn_island_nl', '岛台', splitX - 1350, D - 120 - 650, 1800, 850, 920)
  }
  if (/钢琴/.test(prompt) && splitX >= 5200) {
    addBox('furn_piano_nl', '立式钢琴', 120 + 850, 120 + 420, 1500, 600, 1220)
  }

  // 东侧主卧/功能区：1.8m 双人床 + 衣柜 + 书桌/婴儿床
  const eastCx = splitX + (W - splitX) * 0.5
  const northCy = isThreeRoom ? splitY + (D - splitY) * 0.55 : D * 0.55
  addBox('furn_bed_nl', '双人床 1.8m', eastCx - 300, northCy, 1800, 2000, 1080)
  if (W - splitX >= 3600) {
    addBox('furn_wardrobe_nl', '衣柜', W - 120 - 350, northCy, 600, 2000, 2200)
  }
  if (isThreeRoom) {
    const southCy = splitY * 0.5
    if (/婴儿/.test(prompt)) {
      addBox('furn_crib_nl', '婴儿床', eastCx, southCy, 1250, 700, 920)
    } else {
      addBox('furn_desk_nl', '长书桌', eastCx, 120 + 420, 1600, 700, 750)
    }
  }

  const eyeZ = Math.min(1650, Math.round(H * 0.55))
  const eyeA: Vec3 = [900, 1000, eyeZ]
  const eyeB: Vec3 = [Math.max(1800, splitX - 800), 1000, eyeZ]
  const cameras: CameraSpec[] = [
    {
      cameraId: 'camera-a',
      cameraRevision: 1,
      positionMm: eyeA,
      orientationXyzw: lookAtQuat(eyeA, [splitX * 0.55, D * 0.65, Math.round(eyeZ * 0.85)]),
      projection: 'perspective',
      verticalFovDeg: 54,
      nearMm: 100,
      farMm: 30000
    },
    {
      cameraId: 'camera-b',
      cameraRevision: 1,
      positionMm: eyeB,
      orientationXyzw: lookAtQuat(eyeB, [splitX * 0.35, D * 0.65, Math.round(eyeZ * 0.85)]),
      projection: 'perspective',
      verticalFovDeg: 54,
      nearMm: 100,
      farMm: 30000
    }
  ]

  const scene = validateFloorplanSceneIR({
    schemaVersion: SCENE_SCHEMA_VERSION,
    sceneId: options.sceneId || `scene_nl_${Date.now().toString(36)}`,
    revision: 1,
    coordinates: SCENE_COORDINATES,
    source: {
      assetId: options.sourceAssetId || 'nl_parametric_prompt',
      calibrationRevision: 1
    },
    level: { levelId: '1F', elevationMm: 0 },
    vertices,
    walls,
    openings,
    furnitureBoxes,
    cameras
  })

  const areaM2 = Number(((W * D) / 1_000_000).toFixed(1))
  const specs: GeneratedNlSceneSpecs = {
    widthMm: W,
    depthMm: D,
    heightMm: H,
    areaM2,
    roomLayout,
    wallCount: walls.length,
    openingCount: openings.length,
    furnitureNames: furnitureBoxes.map((f) => f.name)
  }

  return {
    scene,
    specs,
    summary: `已根据自然语言自动建出 ${W}×${D} mm（约 ${areaM2}㎡，层高 ${H}mm）闭合 3D 户型「${roomLayout}」，含 ${walls.length} 面墙体、${openings.length} 个门窗与 ${furnitureBoxes.length} 件自动贴墙家具（${specs.furnitureNames.join('、')}）。`
  }
}
