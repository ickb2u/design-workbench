/**
 * 家装平面图 · 4 阶段集成式多列批处理工作流引擎（完整复刻并超越 KAKA 万象集成节点）
 *
 * 四阶段渐进式出图闭环：
 * ① 结构白模（Clay）：依据带红箭头/标注的平面图（或 3D 白模）生成 1.6m 人视角素模白模
 * ② 软装体量 + 光影深化（仍在白模态）：提前锁定梦幻帘、人字拼、吊顶灯槽、花瓶/书本/线性灯体量
 * ③ 风格参考图「排除布局」提取 & 风格成品渲染：支持全局风格参考图 + 单列局部风格覆写
 * ④ AI 反 CG / 色彩渗透（GI）精修：强制锁死墙体门窗与家具体量不变，专除塑料感/假玻璃/过净 HDR
 */

export type IntegratedStage = 'clay' | 'soft-clay' | 'style-render' | 'gi-refine'

export interface MarkupRegion {
  id: number
  label: string
  /** 归一化坐标 0..1 */
  x: number
  y: number
  w: number
  h: number
  referenceNote?: string
}

export interface CameraArrowMark {
  /** 归一化坐标 0..1 */
  x1: number
  y1: number
  x2: number
  y2: number
  directionLabel: string
}

export interface RoomWorkflowColumn {
  id: string
  index: number
  roomType: '客厅' | '餐厅' | '厨房' | '主卧' | '客卧' | '儿童房' | '卫生间' | '玄关' | '庭院'
  floorplanImageUrl?: string
  markups: MarkupRegion[]
  cameraArrow?: CameraArrowMark
  /** 阶段 ①：结构白模 */
  clayPrompt: string
  clayImageUrl?: string
  /** 阶段 ②：白模软装体量与光影深化 */
  softFurnishingItems: string
  softClayPrompt: string
  softClayImageUrl?: string
  /** 阶段 ③：风格成品（支持单列覆写） */
  styleOverrideNote: string
  styleRenderImageUrl?: string
  /** 阶段 ④：反 CG / 色彩渗透精修 */
  refinePrompt: string
  refinedImageUrl?: string
  status: 'idle' | 'running' | 'done' | 'error'
}

export const DEFAULT_SOFT_FURNISHING_BY_ROOM: Record<RoomWorkflowColumn['roomType'], string> = {
  客厅: '吊顶隐藏线性灯槽、L型沙发靠枕褶皱与滚边、梦幻帘与纱帘、人字拼木地板、艺术书籍、陶瓷花瓶、落地灯',
  餐厅: '餐桌器皿与杯具、极简环形吊灯、吊顶线性灯带、餐边柜内置暖光层板、百叶帘、玻璃反射与绿植插枝',
  厨房: '台面极简砧板与橄榄油瓶、橱柜底部 3000K 隐藏任务灯带、嵌入式黑钛电器、窗外自然庭院树影',
  主卧: '床品自然垂坠褶皱与搭毯、床头极简吊灯与护墙格栅、柔和纱帘透光、床尾地毯与落地灯',
  客卧: '棉麻床品褶皱、床头壁灯、通顶隐形衣柜拉手细节、书桌台灯与百叶窗自然光影',
  儿童房: '童趣几何抱枕、书桌台灯与绘本、床头软包弧线、柔光吸顶灯与地毯',
  卫生间: '悬浮石材台盆与发光异形镜、拉丝古铜龙头、长虹玻璃淋浴隔断、折叠华夫格毛巾与香薰瓶',
  玄关: '玄关格栅屏风、端景台青瓷花器与干枝、底部踢脚感应灯带、石材地坪倒影',
  庭院: '青石汀步与鹅卵石收边、鸡爪槭与修剪灌木、户外柚木长椅、洗墙地灯与石钵水景'
}

export function createInitialColumns(count = 6): RoomWorkflowColumn[] {
  const defaultRooms: RoomWorkflowColumn['roomType'][] = [
    '客厅',
    '餐厅',
    '厨房',
    '主卧',
    '儿童房',
    '卫生间',
    '玄关',
    '客卧',
    '庭院'
  ]
  return Array.from({ length: Math.max(1, Math.min(12, count)) }, (_, i) => {
    const roomType = defaultRooms[i % defaultRooms.length]
    return {
      id: `col-${i + 1}`,
      index: i + 1,
      roomType,
      markups: [],
      clayPrompt: buildClayPrompt(roomType, []),
      softFurnishingItems: DEFAULT_SOFT_FURNISHING_BY_ROOM[roomType],
      softClayPrompt: '',
      styleOverrideNote: '',
      refinePrompt: '',
      status: 'idle'
    }
  })
}

export function describeArrowDirection(x1: number, y1: number, x2: number, y2: number): string {
  const dx = x2 - x1
  const dy = y2 - y1
  const deg = (Math.atan2(dy, dx) * 180) / Math.PI
  if (deg >= -22.5 && deg < 22.5) return '向右（东）平视'
  if (deg >= 22.5 && deg < 67.5) return '向右下（东南）斜视'
  if (deg >= 67.5 && deg < 112.5) return '向下（南）平视'
  if (deg >= 112.5 && deg < 157.5) return '向左下（西南）斜视'
  if (deg >= -67.5 && deg < -22.5) return '向右上（东北）斜视'
  if (deg >= -112.5 && deg < -67.5) return '向上（北）平视'
  if (deg >= -157.5 && deg < -112.5) return '向左上（西北）斜视'
  return '向左（西）平视'
}

export function buildClayPrompt(
  roomType: RoomWorkflowColumn['roomType'],
  markups: MarkupRegion[],
  globalHint = '',
  cameraArrow?: CameraArrowMark
): string {
  const arrowDesc = cameraArrow
    ? `Red camera sightline arrow anchored at (${Math.round(cameraArrow.x1 * 100)}%, ${Math.round(cameraArrow.y1 * 100)}%) looking ${cameraArrow.directionLabel}.`
    : ''
  const markupDesc =
    markups.length > 0
      ? `Marked layout anchors: ${markups.map((m) => `#${m.id} ${m.label}`).join(', ')}.`
      : 'Strictly follow the red directional camera arrow and Chinese room/furniture labels on the uploaded floorplan.'
  return [
    `3ds Max matte clay white-model architectural interior render (素模白膜渲染) of a ${roomType}, 1.6m human eye-level perspective, 24mm architectural tilt-shift lens, crisp vertical lines.`,
    arrowDesc,
    markupDesc,
    globalHint ? `Global architectural note: ${globalHint}.` : '',
    `Pure neutral warm-grey plaster clay material across all walls, ceiling, floor, and furniture massing; soft ambient occlusion shadows and directional window daylight; zero textures, zero colors, zero text.`
  ]
    .filter(Boolean)
    .join(' ')
}

export function buildSoftFurnishingClayPrompt(
  roomType: RoomWorkflowColumn['roomType'],
  softItems: string
): string {
  return [
    `Based strictly on this exact ${roomType} structural clay white-model, keep ALL walls, windows, ceiling beams, camera angle, and major furniture positions 100% locked.`,
    `Upgrade ONLY the 3D soft-furnishing geometry, micro-detail modeling, and architectural lighting volume (still in monochrome matte clay white-model): add ${softItems || DEFAULT_SOFT_FURNISHING_BY_ROOM[roomType]}.`,
    `Show realistic fabric pleats, sofa cushion folds, recessed ceiling cove glow, and floor plank bevel lines in clean clay gray-white rendering. Zero color textures, zero layout drift.`
  ].join(' ')
}

/**
 * 风格参考图 → 材质光影提示词（强制排除参考图布局，只迁移材质/色温/光影）
 */
export function buildStyleExtractNoLayoutPrompt(
  globalStyleDescription: string,
  roomType: RoomWorkflowColumn['roomType'],
  columnStyleOverride = ''
): string {
  return [
    `Apply photorealistic materials and lighting onto this exact ${roomType} refined white-model while strictly LOCKING 100% of the white-model's walls, openings, furniture placement, and camera perspective.`,
    `CRITICAL RULE (排除参考图布局): Extract ONLY surface materials, color palette, wood grain, stone veining, fabric weave, and lighting mood from the style reference—NEVER copy the reference photo's room layout or camera angle.`,
    `Global Material & Lighting Bible: ${globalStyleDescription || 'Matte smoked oak straight-grain veneer, honed dark charcoal limestone flooring, warm greige micro-cement plaster, brushed champagne-bronze accents, 3000K recessed indirect cove lighting + soft natural daylight.'}`,
    columnStyleOverride ? `Room-specific material override (${roomType}): ${columnStyleOverride}.` : '',
    `Architectural Digest editorial photography, realistic exterior foliage through windows (no blown-out white void), zero text.`
  ]
    .filter(Boolean)
    .join(' ')
}

/**
 * 阶段 ④：反 CG / 色彩渗透（GI）结构锁定精修提示词
 */
export function buildAntiCgRefinementPrompt(roomType: RoomWorkflowColumn['roomType']): string {
  return [
    `Perform an ultra-photorealistic physical lighting and material refinement pass on this exact ${roomType} interior photograph.`,
    `STRICT LOCK: Do NOT alter wall positions, window/door openings, furniture shapes/positions, or camera composition by even 1%.`,
    `ELIMINATE all CG / 3D-render / plastic / flat-reflection glass / over-clean HDR artifacts.`,
    `ENHANCE: micro-surface tactile grain (open-pore wood, honed stone roughness variation, linen weave), physically accurate contact shadows (ambient occlusion where furniture meets floor), subtle bounce-light color bleeding / global illumination (色彩渗透), natural glass reflections, and authentic medium-format lens roll-off. Zero text or watermarks.`
  ].join(' ')
}

/**
 * 同步提示词（以图 1 为准，保留各列房间类型与标记）
 */
export function syncGlobalSettingsFromFirstColumn(
  columns: RoomWorkflowColumn[]
): RoomWorkflowColumn[] {
  if (columns.length <= 1) return columns
  const first = columns[0]
  return columns.map((col, idx) =>
    idx === 0
      ? col
      : {
          ...col,
          styleOverrideNote: col.styleOverrideNote || first.styleOverrideNote,
          refinePrompt: first.refinePrompt || buildAntiCgRefinementPrompt(col.roomType)
        }
  )
}
