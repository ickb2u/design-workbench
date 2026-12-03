import type { LocalAsset } from '../bridgeApi'

export type InpaintEngineProvider = 'gflow-nano2' | 'magpie-gpt-image'

/**
 * 边缘融合与像素锁定策略：
 * - strict-lock: 8px 紧羽化，未涂抹区 100% 原始像素锁死（适合换墙面石材、换地板、清除杂物）
 * - light-blend: 26px 广域羽化，锁定周边结构同时允许新灯具/家具光影自然漫射（换吊灯/落地灯强烈推荐）
 * - full-relight: 保留 AI 全图重算的光影与反射（适合开大落地窗、大幅改变全屋主光源）
 */
export type InpaintBlendMode = 'strict-lock' | 'light-blend' | 'full-relight'

export type InpaintTaskMode =
  | 'fixture-swap'
  | 'material-swap'
  | 'remove-object'
  | 'add-item'
  | 'free-edit'

export type InpaintZoneId = 'A' | 'B' | 'C'

export interface InpaintZoneInstruction {
  zone: InpaintZoneId
  colorName: 'red' | 'blue' | 'green'
  labelZh: string
  prompt: string
  promptEnHint?: string
  targetTag?: string
}

export interface InpaintRegionRequest {
  /** 原图（支持 data:image/...、workbench-asset://...、file:// 或本机路径） */
  sourceImageUrl: string
  /** 黑底白字涂抹蒙版 PNG（白色=要修改区域，黑色=锁定原图区域，与原图同宽高） */
  maskDataUrl: string
  /** 原图叠加半透明涂抹指示图 PNG（单区为红色，多区为红A/蓝B/绿C分色叠加与字母角标），帮助多模态模型精准定位替换边界 */
  highlightOverlayDataUrl: string
  /** 可选：用户上传的真实灯具/家具/材质参考图片 */
  referenceItemImageUrl?: string
  /** 替换款式或修改指令（中文或英文均可） */
  prompt: string
  /** 英文精准架构增强词（由款式库/材质库自动补充） */
  promptEnHint?: string
  /** 可选：多区分色联动局部修改指令（A红 / B蓝 / C绿，最多 3 区独立指定修改内容） */
  zoneInstructions?: InpaintZoneInstruction[]
  /** 局部修改类型 */
  mode: InpaintTaskMode
  /** 融合锁定模式 */
  blendMode: InpaintBlendMode
  /** 底层图像编辑引擎 */
  provider: InpaintEngineProvider
  /** 可选 Google Flow 账号 profile */
  gflowProfile?: string
  /** 可选项目风格圣经约束词 */
  styleBiblePrompt?: string
  /** 输出成片标题前缀 */
  title?: string
}

export interface InpaintRegionResult {
  id: string
  title: string
  outputPath: string
  previewUrl: string
  rawAiPreviewUrl?: string
  asset: LocalAsset
  elapsedSec: number
  providerUsed: string
  blendMode: InpaintBlendMode
}
