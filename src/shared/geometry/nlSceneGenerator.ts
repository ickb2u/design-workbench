import {
  SCENE_COORDINATES, SCENE_SCHEMA_VERSION, validateFloorplanSceneIR,
  type CameraSpec, type FloorplanSceneIR, type FurnitureBox, type SceneOpening, type SceneVertex, type SceneWall, type Vec3
} from '../sceneContract'
import { lookAtQuat } from './dxfToSceneBuilder'

export interface GeneratedNlSceneSpecs {
  widthMm: number; depthMm: number; heightMm: number; areaM2: number
  roomLayout: string; wallCount: number; openingCount: number; furnitureNames: string[]
}
export interface GeneratedNlSceneResult { scene: FloorplanSceneIR; specs: GeneratedNlSceneSpecs; summary: string }

function parseDimensionsFromPrompt(prompt: string): { widthMm: number; depthMm: number; heightMm: number } {
  let widthMm = 11600, depthMm = 7800, heightMm = 2800
  const dimMm = /(\d{4,5})\s*[xX×*]\s*(\d{4,5})\s*(?:mm|毫米)?/.exec(prompt)
  const dimM = /(\d+(?:\.\d+)?)\s*(?:m|米)?\s*[xX×*]\s*(\d+(?:\.\d+)?)\s*(?:m|米)/.exec(prompt)
  if (dimMm) { widthMm = Number(dimMm[1]); depthMm = Number(dimMm[2]) }
  else if (dimM) { widthMm = Math.round(Number(dimM[1]) * 1000); depthMm = Math.round(Number(dimM[2]) * 1000) }
  else {
    const areaMatch = /(\d+(?:\.\d+)?)\s*(?:㎡|m2|m²|平米|平方)/.exec(prompt)
    if (areaMatch) {
      const area = Math.max(28, Math.min(400, Number(areaMatch[1]))), dM = Math.sqrt(area / 1.45)
      widthMm = Math.round(((area / dM) * 1000) / 100) * 100
      depthMm = Math.round((dM * 1000) / 100) * 100
    }
  }
  const hM = /(?:层高|挑空)\s*(\d(?:\.\d+)?)\s*(?:m|米)/.exec(prompt) || /(\d(?:\.\d+)?)\s*(?:m|米)\s*(?:层高|挑空)/.exec(prompt)
  const hMm = /(?:层高|挑空)\s*(\d{4})\s*(?:mm|毫米)?/.exec(prompt)
  if (hMm) heightMm = Number(hMm[1])
  else if (hM) heightMm = Math.round(Number(hM[1]) * 1000)
  else if (/复式|挑空|loft/i.test(prompt)) heightMm = 5400

  return {
    widthMm: Math.max(4800, Math.min(26000, Math.round(widthMm / 50) * 50)),
    depthMm: Math.max(4000, Math.min(18000, Math.round(depthMm / 50) * 50)),
    heightMm: Math.max(2400, Math.min(6200, Math.round(heightMm / 50) * 50))
  }
}

export function generateFloorplanFromPrompt(
  prompt: string, options: { sceneId?: string; sourceAssetId?: string } = {}
): GeneratedNlSceneResult {
  const { widthMm: W, depthMm: D, heightMm: H } = parseDimensionsFromPrompt(prompt)
  const splitX = Math.round((W * 0.58) / 100) * 100, splitY = Math.round((D * 0.5) / 100) * 100
  const isThreeRoom = /三室|三居|3室|办公|路演|餐厅/.test(prompt) || W >= 10000
  const roomLayout = /办公|路演/.test(prompt) ? '前厅路演区 + 开放研发办公区 + 会议设备间'
    : /餐厅|咖啡|餐饮/.test(prompt) ? '前厅餐区 + 明档热厨 + 后场洗消区'
    : isThreeRoom ? '客餐厅大横厅 + 主卧套房 + 次卧/书房' : '客餐厅一体 + 独立主卧'

  const vertices: SceneVertex[] = [
    { vertexId: 'v_sw', xMm: 0, yMm: 0 }, { vertexId: 'v_s_mid', xMm: splitX, yMm: 0 }, { vertexId: 'v_se', xMm: W, yMm: 0 },
    { vertexId: 'v_ne', xMm: W, yMm: D }, { vertexId: 'v_n_mid', xMm: splitX, yMm: D }, { vertexId: 'v_nw', xMm: 0, yMm: D }
  ]
  const wall = (wallId: string, startVertexId: string, endVertexId: string, thicknessMm = 240): SceneWall =>
    ({ wallId, startVertexId, endVertexId, thicknessMm, heightMm: H })
  const walls: SceneWall[] = [
    wall('w_south_w', 'v_sw', 'v_s_mid'), wall('w_south_e', 'v_s_mid', 'v_se'),
    wall('w_north_e', 'v_ne', 'v_n_mid'), wall('w_north_w', 'v_n_mid', 'v_nw'), wall('w_west', 'v_nw', 'v_sw')
  ]

  const winTop = Math.min(H - 300, H >= 4200 ? 4000 : 2250), doorTop = Math.min(H - 300, 2200)
  const southWinW = Math.min(3600, Math.max(1600, Math.round((splitX - 1600) / 100) * 100))
  const southWinStart = Math.round((splitX - southWinW) / 2)
  const openings: SceneOpening[] = [
    { openingId: 'win_living_south', wallId: 'w_south_w', kind: 'window', startMm: southWinStart, endMm: southWinStart + southWinW, bottomMm: H >= 4200 ? 350 : 750, topMm: winTop },
    { openingId: 'door_entry', wallId: 'w_west', kind: 'door', startMm: Math.round(D * 0.5 - 500), endMm: Math.round(D * 0.5 + 500), bottomMm: 0, topMm: doorTop }
  ]

  if (isThreeRoom) {
    vertices.push({ vertexId: 'v_e_mid', xMm: W, yMm: splitY }, { vertexId: 'v_center', xMm: splitX, yMm: splitY })
    walls.push(
      wall('w_east_s', 'v_se', 'v_e_mid'), wall('w_east_n', 'v_e_mid', 'v_ne'),
      wall('w_div_s', 'v_s_mid', 'v_center', 120), wall('w_div_n', 'v_center', 'v_n_mid', 120), wall('w_div_e', 'v_center', 'v_e_mid', 120)
    )
    const doorOffS = Math.max(500, Math.round((splitY - 950) / 2)), doorOffN = Math.max(500, Math.round((D - splitY - 950) / 2))
    openings.push(
      { openingId: 'door_room_s', wallId: 'w_div_s', kind: 'door', startMm: doorOffS, endMm: doorOffS + 950, bottomMm: 0, topMm: doorTop },
      { openingId: 'door_room_n', wallId: 'w_div_n', kind: 'door', startMm: doorOffN, endMm: doorOffN + 950, bottomMm: 0, topMm: doorTop }
    )
    if (W - splitX >= 2600) {
      const ew = Math.min(2000, W - splitX - 1200), es = Math.round((W - splitX - ew) / 2)
      openings.push({ openingId: 'win_master_north', wallId: 'w_north_e', kind: 'window', startMm: es, endMm: es + ew, bottomMm: 800, topMm: Math.min(2250, H - 300) })
    }
  } else {
    walls.push(wall('w_east', 'v_se', 'v_ne'), wall('w_div_main', 'v_s_mid', 'v_n_mid', 120))
    const doorOff = Math.round((D - 950) / 2)
    openings.push({ openingId: 'door_bedroom', wallId: 'w_div_main', kind: 'door', startMm: doorOff, endMm: doorOff + 950, bottomMm: 0, topMm: doorTop })
  }

  const furnitureBoxes: FurnitureBox[] = []
  const addBox = (furnitureId: string, name: string, cx: number, cy: number, w: number, d: number, h: number) =>
    furnitureBoxes.push({ furnitureId, name, positionMm: [Math.round(cx), Math.round(cy), Math.round(h / 2)], sizeMm: [w, d, h], orientationXyzw: [0, 0, 0, 1] })

  const westCx = Math.min(2200, splitX * 0.42)
  addBox('furn_sofa_nl', /转角/.test(prompt) ? '转角沙发' : '三人沙发', westCx, D - 620, /转角/.test(prompt) ? 2600 : 2200, 900, 850)
  addBox('furn_coffeetable_nl', '茶几', westCx, D - 1870, 1300, 650, 420)
  addBox('furn_tvstand_nl', '电视柜', westCx, 380, 2200, 400, 480)
  if (splitX >= 5400) addBox('furn_table_nl', /六人|6人/.test(prompt) ? '六人餐桌' : '餐桌', splitX - 1350, D * 0.36, /六人|6人/.test(prompt) ? 1800 : 1400, 850, 760)
  if (/岛台/.test(prompt) && splitX >= 5800) addBox('furn_island_nl', '岛台', splitX - 1350, D - 770, 1800, 850, 920)
  if (/钢琴/.test(prompt) && splitX >= 5200) addBox('furn_piano_nl', '立式钢琴', 970, 540, 1500, 600, 1220)

  const eastCx = splitX + (W - splitX) * 0.5, northCy = isThreeRoom ? splitY + (D - splitY) * 0.55 : D * 0.55
  addBox('furn_bed_nl', '双人床 1.8m', eastCx - 300, northCy, 1800, 2000, 1080)
  if (W - splitX >= 3600) addBox('furn_wardrobe_nl', '衣柜', W - 470, northCy, 600, 2000, 2200)
  if (isThreeRoom) {
    if (/婴儿/.test(prompt)) addBox('furn_crib_nl', '婴儿床', eastCx, splitY * 0.5, 1250, 700, 920)
    else addBox('furn_desk_nl', '长书桌', eastCx, 540, 1600, 700, 750)
  }

  const eyeZ = Math.min(1650, Math.round(H * 0.55))
  const mkCam = (cameraId: string, eye: Vec3, tx: number): CameraSpec => ({
    cameraId, cameraRevision: 1, positionMm: eye, orientationXyzw: lookAtQuat(eye, [tx, D * 0.65, Math.round(eyeZ * 0.85)]),
    projection: 'perspective', verticalFovDeg: 54, nearMm: 100, farMm: 30000
  })

  const scene = validateFloorplanSceneIR({
    schemaVersion: SCENE_SCHEMA_VERSION, sceneId: options.sceneId || `scene_nl_${Date.now().toString(36)}`,
    revision: 1, coordinates: SCENE_COORDINATES,
    source: { assetId: options.sourceAssetId || 'nl_parametric_prompt', calibrationRevision: 1 },
    level: { levelId: '1F', elevationMm: 0 }, vertices, walls, openings, furnitureBoxes,
    cameras: [mkCam('camera-a', [900, 1000, eyeZ], splitX * 0.55), mkCam('camera-b', [Math.max(1800, splitX - 800), 1000, eyeZ], splitX * 0.35)]
  })
  const areaM2 = Number(((W * D) / 1_000_000).toFixed(1))
  const specs: GeneratedNlSceneSpecs = {
    widthMm: W, depthMm: D, heightMm: H, areaM2, roomLayout, wallCount: walls.length,
    openingCount: openings.length, furnitureNames: furnitureBoxes.map((f) => f.name)
  }
  return {
    scene, specs,
    summary: `已根据自然语言自动建出 ${W}×${D} mm（约 ${areaM2}㎡，层高 ${H}mm）闭合 3D 户型「${roomLayout}」，含 ${walls.length} 面墙体、${openings.length} 个门窗与 ${furnitureBoxes.length} 件自动贴墙家具（${specs.furnitureNames.join('、')}）。`
  }
}
