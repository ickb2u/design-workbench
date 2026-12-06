import { create } from 'zustand'
import { generateFloorplanFromPrompt } from '../../../shared/geometry/nlSceneGenerator'
import { STYLE_BIBLE_PRESETS } from '../../../shared/assets/fixtureStyleCatalog'
import { createDefaultSopState, type ChangeOrderItem, type ConceptOptionItem, type DesignBriefIR, type ProjectSopState, type SopStageId } from '../../../shared/sop/designerSopTypes'
import { buildGlobalBriefPromptGuard, buildHomeownerDialogueScript, generateThreeConceptOptions, parseQuestionnaireToBrief } from '../../../shared/sop/intakeParser'
import { DEFAULT_STUDIO_BRAND, type BatchRoomRenderItem, type BudgetTradeoffCategory, type BudgetTradeoffItem, type ClientReviewPinFeedback, type ClientReviewReceipt, type SiteSurveyCategory, type SiteSurveyPin, type StudioBrandProfile } from '../../../shared/sop/studioToolkitTypes'
import { buildBatchRoomMatrixFromBrief, buildDefaultBudgetTradeoffs, clampPct } from '../../../shared/sop/studioToolkitHelpers'
import { Node, Edge, OnNodesChange, OnEdgesChange, OnConnect, applyNodeChanges, applyEdgeChanges, addEdge, Connection } from '@xyflow/react'
import { AgentMessage, AssetCategory, CustomNodeType, GatewaySettings, ViewMode, WorkspaceAsset } from '../types/workbench'
import type { AgentProgressEvent, InpaintBlendMode, InpaintTaskMode, LoadSampleVillaResult, LocalAsset, ProjectSession, ProjectSnapshot, SkillSummary } from '../../../shared/bridgeApi'
import type { RenderBundleRef, SceneRef } from '../../../shared/sceneContract'
import { checkTypedConnection } from '../utils/portRegistry'
import { getBrowserStorage, readStoredJson, writeStoredJson } from '../utils/uiHelpers'

export interface ToastItem { id: string; kind: 'success' | 'info' | 'warning' | 'error'; title: string; detail?: string }
type AssetReviewStatus = 'draft' | 'candidate' | 'approved'

interface PersistedProjectToolkit {
  siteSurveyPins: SiteSurveyPin[]
  siteSurveyPlanUrl: string | null
  budgetTradeoffs: BudgetTradeoffItem[]
  targetBudgetWan: number
  batchRoomMatrix: BatchRoomRenderItem[]
  clientReviewPinsByAsset: Record<string, ClientReviewPinFeedback[]>
  clientReviewStatusByAsset: Record<string, 'approved' | 'revise' | 'pending'>
}

interface InpaintModalState {
  open: boolean; imageUrl?: string; title?: string; initialPrompt?: string; initialFixtureId?: string
  initialMaterialId?: string; initialRefItemUrl?: string; initialRefItemName?: string
  initialTaskMode?: InpaintTaskMode; initialBlendMode?: InpaintBlendMode
}
interface CompareLightboxState {
  open: boolean; primaryUrl?: string; primaryTitle?: string; primaryAssetId?: string
  secondaryUrl?: string; secondaryTitle?: string; mode?: 'inspect' | 'compare'
}

let unsubscribeAgentProgress: (() => void) | null = null
const toastTimers = new Map<string, ReturnType<typeof setTimeout>>()
let toastSeq = 0
const clearToastTimer = (id: string) => { const t = toastTimers.get(id); if (t !== undefined) { clearTimeout(t); toastTimers.delete(id) } }

const SOP_STAGE_ORDER: readonly SopStageId[] = ['stage1-brief', 'stage2-concept', 'stage3-deepening', 'stage4-delivery']
const SOP_STAGE_SHORT_NAMES: Record<SopStageId, string> = {
  'stage1-brief': '① 需求定向', 'stage2-concept': '② 概念提案', 'stage3-deepening': '③ 方案深化', 'stage4-delivery': '④ 工程落地'
}
const STUDIO_BRAND_KEY = 'wb-studio-brand-v1'
const LEGACY_STYLE_BIBLE_KEY = 'dw_style_bible_id'
const LEGACY_ASSET_STATUSES_KEY = 'dw_asset_statuses'
const VALID_BUDGET_CATS = new Set<BudgetTradeoffCategory>(['地面', '木作定制', '五金卫浴', '暖通设备', '智能灯光', '软装石材'])
const VALID_SURVEY_CATS = new Set<SiteSurveyCategory>(['electrical', 'plumbing', 'beam', 'structural', 'hvac', 'window'])

const sopKey = (pid?: string) => `wb-sop-state-${pid || 'default'}`
const toolkitKey = (pid?: string) => `wb-toolkit-v1-${pid || 'default'}`
const styleBibleKey = (pid?: string) => `dw_style_bible_id_${pid || 'default'}`
const assetStatusesKey = (pid?: string) => `dw_asset_statuses_${pid || 'default'}`
const isPlainObj = (v: unknown): v is Record<string, unknown> => Boolean(v && typeof v === 'object' && !Array.isArray(v))
const posInt = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.round(v) : undefined)

/** 纯函数：校验 SOP 四阶段确认点前置条件（强制执行 Inv_SopStageMonotonicity）。 */
export function canConfirmSopStage(sopState: ProjectSopState, stage: SopStageId): { ok: boolean; reason?: string } {
  if (stage === 'stage1-brief') return sopState.brief ? { ok: true } : { ok: false, reason: '请先导入并解析客户需求调查表生成《设计任务书》，再签字冻结阶段一' }
  if (stage === 'stage2-concept') return sopState.stageConfirmations['stage1-brief']?.confirmed && sopState.conceptOptions.length > 0 ? { ok: true } : { ok: false, reason: '按 SOP 规范，须先完成「① 需求定向签字冻结」且生成概念方案后，方可冻结阶段二' }
  if (stage === 'stage3-deepening') return sopState.stageConfirmations['stage2-concept']?.confirmed ? { ok: true } : { ok: false, reason: '按 SOP 规范，须先完成「② 方案选定冻结」，方可确认阶段三图纸会审' }
  return sopState.stageConfirmations['stage3-deepening']?.confirmed ? { ok: true } : { ok: false, reason: '按 SOP 规范，须先完成「③ 图纸会审与材料签字」，方可确认阶段四竣工验收' }
}

function getHighestUnlockedSopStageIndex(sopState: ProjectSopState): number {
  let highest = 0
  for (let i = 0; i < SOP_STAGE_ORDER.length - 1; i++) {
    if (sopState.stageConfirmations[SOP_STAGE_ORDER[i]]?.confirmed) highest = i + 1
    else break
  }
  return highest
}

function loadSopState(projectId?: string): ProjectSopState {
  const defaults = createDefaultSopState()
  const parsed = readStoredJson<Partial<ProjectSopState> | null>(sopKey(projectId), null)
  if (!isPlainObj(parsed)) return defaults
  const merged: ProjectSopState = {
    ...defaults, ...parsed,
    stageConfirmations: { ...defaults.stageConfirmations, ...(parsed.stageConfirmations ?? {}) },
    drawingChecklist: { ...defaults.drawingChecklist, ...(parsed.drawingChecklist ?? {}) },
    preDeliveryChecks: { ...defaults.preDeliveryChecks, ...(parsed.preDeliveryChecks ?? {}) },
    conceptOptions: Array.isArray(parsed.conceptOptions) ? parsed.conceptOptions : defaults.conceptOptions,
    changeOrders: Array.isArray(parsed.changeOrders) ? parsed.changeOrders : defaults.changeOrders,
    enforceRedlinesGlobally: typeof parsed.enforceRedlinesGlobally === 'boolean' ? parsed.enforceRedlinesGlobally : defaults.enforceRedlinesGlobally,
    digitalHumanAuthorized: typeof parsed.digitalHumanAuthorized === 'boolean' ? parsed.digitalHumanAuthorized : defaults.digitalHumanAuthorized,
    digitalHumanScript: typeof parsed.digitalHumanScript === 'string' ? parsed.digitalHumanScript : defaults.digitalHumanScript
  }
  for (const stage of SOP_STAGE_ORDER) {
    const conf = merged.stageConfirmations[stage]
    if (conf?.confirmed && !canConfirmSopStage(merged, stage).ok) {
      merged.stageConfirmations[stage] = { confirmed: false, ...(conf.note ? { note: conf.note } : {}) }
    }
  }
  const highestIdx = getHighestUnlockedSopStageIndex(merged)
  const activeIdx = SOP_STAGE_ORDER.indexOf(merged.activeStage)
  if (activeIdx < 0 || activeIdx > highestIdx) merged.activeStage = SOP_STAGE_ORDER[highestIdx]
  return merged
}

function loadStudioBrand(): StudioBrandProfile {
  const parsed = readStoredJson<Partial<StudioBrandProfile> | null>(STUDIO_BRAND_KEY, null)
  return isPlainObj(parsed)
    ? { ...DEFAULT_STUDIO_BRAND, ...parsed, defaultTheme: parsed.defaultTheme === 'ivory' ? 'ivory' : 'obsidian' }
    : { ...DEFAULT_STUDIO_BRAND }
}

function sanitizeFiniteDeltaCny(val: unknown): number {
  if (typeof val === 'number') return Number.isFinite(val) ? Math.round(val) : 0
  if (typeof val === 'string' && val.trim()) {
    const n = Number(val.trim())
    return Number.isFinite(n) ? Math.round(n) : 0
  }
  return 0
}

function sanitizeBudgetTradeoffs(raw: unknown): BudgetTradeoffItem[] {
  if (!Array.isArray(raw)) return []
  return raw.flatMap((item, i) => {
    if (!isPlainObj(item)) return []
    const category = typeof item.category === 'string' && VALID_BUDGET_CATS.has(item.category as BudgetTradeoffCategory) ? (item.category as BudgetTradeoffCategory) : '木作定制'
    return [{
      id: typeof item.id === 'string' && item.id.trim() ? item.id.trim() : `tradeoff_hydrated_${i}`,
      category,
      title: typeof item.title === 'string' ? item.title : '',
      baselineSpec: typeof item.baselineSpec === 'string' ? item.baselineSpec : '',
      downgradeSpec: typeof item.downgradeSpec === 'string' ? item.downgradeSpec : '',
      deltaCny: sanitizeFiniteDeltaCny(item.deltaCny),
      applied: Boolean(item.applied),
      ...(typeof item.note === 'string' && item.note ? { note: item.note } : {})
    }]
  })
}

function sanitizeSiteSurveyPins(raw: unknown): SiteSurveyPin[] {
  if (!Array.isArray(raw)) return []
  return raw.flatMap((item, i) => {
    if (!isPlainObj(item)) return []
    const category = typeof item.category === 'string' && VALID_SURVEY_CATS.has(item.category as SiteSurveyCategory) ? (item.category as SiteSurveyCategory) : 'beam'
    const netHeightMm = posInt(item.netHeightMm)
    const beamHeightMm = posInt(item.beamHeightMm)
    return [{
      id: typeof item.id === 'string' && item.id.trim() ? item.id.trim() : `survey_hydrated_${i}`,
      code: typeof item.code === 'string' && item.code.trim() ? item.code.trim() : `S${i + 1}`,
      category,
      room: typeof item.room === 'string' && item.room.trim() ? item.room.trim() : '未命名空间',
      xPct: clampPct(item.xPct),
      yPct: clampPct(item.yPct),
      note: typeof item.note === 'string' ? item.note : '',
      createdAt: typeof item.createdAt === 'string' && !Number.isNaN(Date.parse(item.createdAt)) ? item.createdAt : new Date().toISOString(),
      ...(netHeightMm !== undefined ? { netHeightMm } : {}),
      ...(beamHeightMm !== undefined ? { beamHeightMm } : {}),
      ...(typeof item.photoDataUrl === 'string' && item.photoDataUrl.trim() ? { photoDataUrl: item.photoDataUrl } : {})
    }]
  })
}

function loadStyleBibleId(projectId?: string): string | null {
  try {
    const s = getBrowserStorage()
    if (!s) return null
    const scopedKey = styleBibleKey(projectId)
    const scoped = s.getItem(scopedKey)
    if (scoped !== null) return scoped || null
    if (!projectId || projectId === 'default') {
      const legacy = s.getItem(LEGACY_STYLE_BIBLE_KEY)
      if (legacy) { try { s.setItem(scopedKey, legacy) } catch { /* ignore */ } return legacy }
    }
    return null
  } catch { return null }
}

function saveStyleBibleId(projectId: string | undefined, id: string | null): void {
  try {
    const s = getBrowserStorage()
    if (!s) return
    const scopedKey = styleBibleKey(projectId)
    if (id) s.setItem(scopedKey, id)
    else { s.removeItem(scopedKey); if (!projectId || projectId === 'default') s.removeItem(LEGACY_STYLE_BIBLE_KEY) }
  } catch { /* ignore */ }
}

function parseAssetStatuses(raw: unknown): Record<string, AssetReviewStatus> | null {
  if (!isPlainObj(raw)) return null
  const out: Record<string, AssetReviewStatus> = {}
  for (const [k, v] of Object.entries(raw)) if (v === 'draft' || v === 'candidate' || v === 'approved') out[k] = v
  return out
}

function loadAssetStatuses(projectId?: string): Record<string, AssetReviewStatus> {
  try {
    const s = getBrowserStorage()
    if (!s) return {}
    const scopedKey = assetStatusesKey(projectId)
    const scopedRaw = s.getItem(scopedKey)
    if (scopedRaw !== null) return parseAssetStatuses(JSON.parse(scopedRaw)) ?? {}
    if (!projectId || projectId === 'default') {
      const legacyRaw = s.getItem(LEGACY_ASSET_STATUSES_KEY)
      const legacyParsed = legacyRaw ? parseAssetStatuses(JSON.parse(legacyRaw)) : null
      if (legacyParsed) { writeStoredJson(scopedKey, legacyParsed); return legacyParsed }
    }
    return {}
  } catch { return {} }
}

function createDefaultProjectToolkit(sopState: ProjectSopState): PersistedProjectToolkit {
  return {
    siteSurveyPins: [], siteSurveyPlanUrl: null,
    budgetTradeoffs: buildDefaultBudgetTradeoffs(sopState.brief, sopState.brief?.areaM2),
    targetBudgetWan: sopState.brief?.budgetWan || 45,
    batchRoomMatrix: buildBatchRoomMatrixFromBrief(sopState.brief),
    clientReviewPinsByAsset: {}, clientReviewStatusByAsset: {}
  }
}

function loadProjectToolkit(projectId: string | undefined, sopState: ProjectSopState): PersistedProjectToolkit {
  const defaults = createDefaultProjectToolkit(sopState)
  const parsed = readStoredJson<Partial<PersistedProjectToolkit> | null>(toolkitKey(projectId), null)
  if (!isPlainObj(parsed)) return defaults
  const rawTarget = parsed.targetBudgetWan
  return {
    siteSurveyPins: sanitizeSiteSurveyPins(parsed.siteSurveyPins),
    siteSurveyPlanUrl: typeof parsed.siteSurveyPlanUrl === 'string' && parsed.siteSurveyPlanUrl.trim() ? parsed.siteSurveyPlanUrl : null,
    budgetTradeoffs: Array.isArray(parsed.budgetTradeoffs) ? sanitizeBudgetTradeoffs(parsed.budgetTradeoffs) : defaults.budgetTradeoffs,
    targetBudgetWan: typeof rawTarget === 'number' && Number.isFinite(rawTarget) && rawTarget > 0 ? rawTarget : defaults.targetBudgetWan,
    batchRoomMatrix: Array.isArray(parsed.batchRoomMatrix)
      ? parsed.batchRoomMatrix.map((item) => (item.status === 'running' ? { ...item, status: 'idle' as const } : item))
      : defaults.batchRoomMatrix,
    clientReviewPinsByAsset: isPlainObj(parsed.clientReviewPinsByAsset) ? (parsed.clientReviewPinsByAsset as Record<string, ClientReviewPinFeedback[]>) : {},
    clientReviewStatusByAsset: isPlainObj(parsed.clientReviewStatusByAsset) ? (parsed.clientReviewStatusByAsset as Record<string, 'approved' | 'revise' | 'pending'>) : {}
  }
}

const pickToolkitSlice = (s: PersistedProjectToolkit): PersistedProjectToolkit => ({
  siteSurveyPins: s.siteSurveyPins, siteSurveyPlanUrl: s.siteSurveyPlanUrl, budgetTradeoffs: s.budgetTradeoffs,
  targetBudgetWan: s.targetBudgetWan, batchRoomMatrix: s.batchRoomMatrix,
  clientReviewPinsByAsset: s.clientReviewPinsByAsset, clientReviewStatusByAsset: s.clientReviewStatusByAsset
})

const INITIAL_NODES: Node[] = [
  { id: 'node-input-1', type: 'imageInput', position: { x: 60, y: 120 }, data: { label: '平面图 / 白模输入', title: '四层别墅首层平面图.png', annotations: ['客餐厅通厅', '落地窗采光', '红箭头人视角'], previewUrl: '' } },
  { id: 'node-3d-1', type: 'preview3d', position: { x: 400, y: 80 }, data: { label: '3D 预览轻建模', wallHeight: 2800, rooms: ['客厅', '餐厅', '开放厨房'], boxes: ['双人沙发', '岛台', '电视背景墙'] } },
  { id: 'node-ai-1', type: 'aiGenerate', position: { x: 770, y: 90 }, data: { label: 'AI 绘图渲染', model: 'Nano Banana 2 / GPT Image', ratio: '16:9', resolution: '2K', count: 4, prompt: '现代东方静谧大宅，胡桃木饰面与微水泥，自然天光，高纹理质感，无文字人物', outputs: [] } },
  { id: 'node-relight-1', type: 'relight', position: { x: 770, y: 460 }, data: { label: '球形重打光', azimuth: 45, elevation: 35, preset: '午后暖阳 3500K' } },
  { id: 'node-storyboard-1', type: 'storyboard', position: { x: 1170, y: 140 }, data: { label: '分镜板 · 剪映成片', gridMode: '3x3', videoModel: 'Veo 3.1 / Seedance 2.0', includeHuman: true } }
]
const INITIAL_EDGES: Edge[] = [
  { id: 'e-1', source: 'node-input-1', sourceHandle: 'out:planAsset', target: 'node-3d-1', targetHandle: 'in:planAsset', animated: true },
  { id: 'e-2', source: 'node-3d-1', sourceHandle: 'out:renderBundle', target: 'node-ai-1', targetHandle: 'in:renderBundle', animated: true },
  { id: 'e-3', source: 'node-ai-1', sourceHandle: 'out:renderBundle', target: 'node-storyboard-1', targetHandle: 'in:renderBundle', animated: true }
]
const DEFAULT_GATEWAY: GatewaySettings = {
  mode: 'mock', gptPoolEndpoint: 'http://127.0.0.1:3425/v1', gptPoolKeysCount: 0,
  deepseekHarnessEndpoint: 'http://127.0.0.1:8081/v1', deepseekModel: 'deepseek-reasoner',
  imageProvider: 'gpt-image / nano-banana-2 (可插拔)', videoProvider: 'veo-3.1 / seedance-2.0 (可插拔)',
  comfyuiEndpoint: 'http://127.0.0.1:8188', blenderMcpEndpoint: 'tcp://127.0.0.1:9876',
  jianyingDraftDir: '~/Movies/JianyingPro/User Data/Projects/com.lveditor.draft'
}
const NODE_DATA_TEMPLATES: Record<CustomNodeType, () => Record<string, unknown>> = {
  imageInput: () => ({ label: '图片输入', title: '拖拽上传平面图 / 参考图', annotations: [], previewUrl: '' }),
  aiGenerate: () => ({ label: 'AI 绘图渲染', model: 'Nano Banana 2 / GPT Image', ratio: '16:9', resolution: '2K', count: 4, prompt: '', outputs: [] }),
  preview3d: () => ({ label: '3D 预览轻建模', wallHeight: 2800, rooms: ['主空间'], boxes: ['双人沙发', '茶几'] }),
  relight: () => ({ label: '球形重打光', azimuth: 45, elevation: 35, preset: '自然天光 4500K' }),
  camera: () => ({ label: 'AI 摄像机视角', yaw: 15, pitch: 0, lens: '24mm 广角' }),
  storyboard: () => ({ label: '分镜板 · 剪映成片', gridMode: '3x3', videoModel: 'Veo 3.1 / Seedance 2.0', includeHuman: true }),
  skillPipeline: () => ({ label: '平面转立面 5步Skill', currentStep: 1 })
}
const mapLocalAsset = (asset: LocalAsset): WorkspaceAsset => ({ ...asset, source: 'local' })

function restoreProject(snapshot: ProjectSnapshot, useStarterCanvas = false) {
  const { project, canvas } = snapshot
  const assets = snapshot.assets.map(mapLocalAsset)
  const { nodes, edges, ...canvasFields } = isPlainObj(canvas) ? canvas : {}
  const previews = new Map(assets.map((a) => [a.id, a.previewUrl]))
  const restoredNodes = Array.isArray(nodes)
    ? (nodes as Node[]).map((node) => {
        const previewUrl = typeof node.data?.assetId === 'string' ? previews.get(node.data.assetId) : undefined
        return previewUrl && !('previewUrl' in node.data) ? { ...node, data: { ...node.data, previewUrl } } : node
      })
    : useStarterCanvas && canvas === null ? INITIAL_NODES : []
  const sopState = loadSopState(project.projectId)
  return {
    projectName: project.projectName, projectDir: project.projectDir,
    projectSession: { projectId: project.projectId, sessionId: project.sessionId },
    canvasFields, scenes: snapshot.scenes ?? [], renderBundles: snapshot.renderBundles ?? [],
    connectionError: null, activeStudioNodeId: null,
    activeStyleBibleId: loadStyleBibleId(project.projectId),
    assetStatuses: loadAssetStatuses(project.projectId),
    inpaintModal: { open: false }, compareLightbox: { open: false },
    deliveryModalOpen: false, moodboardModalOpen: false, sopModalOpen: false,
    sopState, ...loadProjectToolkit(project.projectId, sopState),
    activeTaskId: null, inFlightAgentTaskIds: [], liveProgressEvents: [],
    assets, nodes: restoredNodes,
    edges: Array.isArray(edges) ? (edges as Edge[]) : useStarterCanvas && canvas === null ? INITIAL_EDGES : [],
    messages: [], isRunningAgent: false, pendingCodePrompt: ''
  }
}

interface WorkbenchState extends PersistedProjectToolkit {
  projectName: string; projectDir: string; projectSession: ProjectSession | null
  canvasFields: Record<string, unknown>; scenes: SceneRef[]
  renderBundles: Array<{ ref: RenderBundleRef; status: 'current' | 'stale' }>
  connectionError: string | null; activeStudioNodeId: string | null; viewMode: ViewMode; settingsOpen: boolean
  gatewayConfig: GatewaySettings; assets: WorkspaceAsset[]; messages: AgentMessage[]; skills: SkillSummary[]
  selectedSkillId: string; activeTaskId: string | null; inFlightAgentTaskIds: string[]
  liveProgressEvents: AgentProgressEvent[]; isRunningAgent: boolean; pendingCodePrompt: string
  nodes: Node[]; edges: Edge[]; activeStyleBibleId: string | null
  inpaintModal: InpaintModalState; compareLightbox: CompareLightboxState
  assetStatuses: Record<string, AssetReviewStatus>; toasts: ToastItem[]
  appTopModalOpen: boolean; deliveryModalOpen: boolean; moodboardModalOpen: boolean; sopModalOpen: boolean
  sopState: ProjectSopState; brandProfile: StudioBrandProfile

  setAppTopModalOpen: (open: boolean) => void
  setDeliveryModalOpen: (open: boolean) => void
  setMoodboardModalOpen: (open: boolean) => void
  setSopModalOpen: (open: boolean) => void
  updateBrandProfile: (patch: Partial<StudioBrandProfile>) => void
  resetBrandProfile: () => void
  setSiteSurveyPlanUrl: (url: string | null) => void
  addSiteSurveyPin: (pin: Omit<SiteSurveyPin, 'id' | 'code' | 'createdAt'>) => void
  deleteSiteSurveyPin: (id: string) => void
  setTargetBudgetWan: (wan: number) => void
  toggleBudgetTradeoff: (id: string) => void
  addCustomBudgetTradeoff: (item: Omit<BudgetTradeoffItem, 'id'>) => void
  deleteBudgetTradeoff: (id: string) => void
  resetBudgetTradeoffsFromBrief: () => void
  setBatchRoomMatrix: (items: BatchRoomRenderItem[]) => void
  updateBatchRoomItem: (id: string, patch: Partial<BatchRoomRenderItem>) => void
  regenerateBatchRoomMatrixFromBrief: () => void
  hydrateClientReviewStatuses: (receipt: ClientReviewReceipt) => { matchedCount: number; pinCount: number }
  setSopState: (updater: ProjectSopState | ((prev: ProjectSopState) => ProjectSopState)) => void
  parseAndSaveQuestionnaire: (rawText: string) => DesignBriefIR
  setEnforceRedlinesGlobally: (enforce: boolean) => void
  setSopActiveStage: (stage: SopStageId) => void
  toggleStageConfirmation: (stage: SopStageId, confirmedByOrMeta?: string | { confirmedBy?: string; note?: string }, note?: string) => boolean
  setBaseCadPlanUrl: (url?: string) => void
  setConceptOptions: (options: ConceptOptionItem[] | ((prev: ConceptOptionItem[]) => ConceptOptionItem[])) => void
  toggleDrawingCheck: (itemId: string) => void
  togglePreDeliveryCheck: (checkId: string) => void
  addChangeOrder: (order: { reason: string; impactScope: string; costDeltaCny: number; status?: 'pending' | 'signed'; signedBy?: string; date?: string; code?: string }) => void
  toggleChangeOrderSigned: (id: string, signedBy?: string) => void
  deleteChangeOrder: (id: string) => void
  setDigitalHumanSettings: (patch: { digitalHumanAuthorized?: boolean; digitalHumanScript?: string }) => void
  pushToast: (toast: Omit<ToastItem, 'id'>, durationMs?: number) => void
  dismissToast: (id: string) => void
  loadSampleVillaProject: () => Promise<LoadSampleVillaResult | null>
  setActiveStyleBibleId: (id: string | null) => void
  openInpaintStudio: (payload?: Omit<InpaintModalState, 'open'>) => void
  closeInpaintStudio: () => void
  openCompareLightbox: (payload?: Omit<CompareLightboxState, 'open'>) => void
  closeCompareLightbox: () => void
  setAssetStatus: (assetId: string, status: AssetReviewStatus) => void
  initWorkspace: () => Promise<void>
  refreshProjectSnapshot: () => Promise<void>
  openStudio3D: (nodeId: string) => void
  closeStudio3D: () => void
  buildSceneFromNaturalLanguage: (prompt: string) => Promise<void>
  setViewMode: (mode: ViewMode) => void
  setSettingsOpen: (open: boolean) => void
  setSelectedSkillId: (skillId: string) => void
  clearConnectionError: () => void
  selectProjectDir: () => Promise<void>
  openProjectFolder: () => Promise<void>
  importLocalAssets: (category: AssetCategory) => Promise<void>
  updateGatewayConfig: (partial: Partial<GatewaySettings>) => Promise<void>
  setPendingCodePrompt: (text: string) => void
  sendCodePrompt: (prompt: string, skill?: string) => Promise<void>
  cancelActiveAgentTask: () => Promise<void>
  syncImageToCanvas: (image: { id: string; title: string; url: string }) => void
  syncAllImagesToCanvas: (images: Array<{ id: string; title: string; url: string }>) => void
  bindPlanAssetToNode: (nodeId: string, assetId: string) => void
  sendNodeToCode: (label: string, previewUrl?: string) => void
  onNodesChange: OnNodesChange; onEdgesChange: OnEdgesChange; onConnect: OnConnect
  addNodeAt: (type: CustomNodeType, position: { x: number; y: number }) => void
  updateNodeData: (nodeId: string, patch: Record<string, unknown>) => void
  saveCanvasToDisk: () => Promise<void>
}

const INITIAL_SOP_STATE = loadSopState(undefined)

export const useWorkbenchStore = create<WorkbenchState>((set, get) => {
  const mutateSop = (updater: ProjectSopState | ((prev: ProjectSopState) => ProjectSopState)) => {
    const projectId = get().projectSession?.projectId
    set((s) => {
      const next: ProjectSopState = { ...(typeof updater === 'function' ? updater(s.sopState) : updater), updatedAt: new Date().toISOString() }
      writeStoredJson(sopKey(projectId), next)
      return { sopState: next }
    })
  }

  const mutateToolkit = (
    fn: (s: WorkbenchState) => Partial<PersistedProjectToolkit> | null,
    opts?: { lockStage?: 'stage1-brief' | 'stage2-concept'; extra?: Partial<WorkbenchState> }
  ) => {
    if (opts?.lockStage && get().sopState.stageConfirmations[opts.lockStage]?.confirmed) return
    const projectId = get().projectSession?.projectId
    set((s) => {
      const patch = fn(s)
      if (!patch) return s
      writeStoredJson(toolkitKey(projectId), { ...pickToolkitSlice(s), ...patch })
      return { ...patch, ...(opts?.extra ?? {}) }
    })
  }

  const isStage2Locked = (): boolean => {
    if (!get().sopState.stageConfirmations['stage2-concept']?.confirmed) return false
    get().pushToast({ kind: 'warning', title: '阶段二方案已冻结', detail: '请先点击「解冻方案」或登记为阶段四「变更签证」后再调整。' })
    return true
  }

  const finishAgentTask = (s: WorkbenchState, taskId: string, msg: AgentMessage, newAssets: WorkspaceAsset[] = []): Partial<WorkbenchState> => {
    const remaining = s.inFlightAgentTaskIds.filter((id) => id !== taskId)
    return {
      messages: [...s.messages, msg],
      ...(newAssets.length ? { assets: [...newAssets, ...s.assets] } : {}),
      inFlightAgentTaskIds: remaining,
      isRunningAgent: remaining.length > 0,
      activeTaskId: remaining.length > 0 ? remaining[remaining.length - 1] : null
    }
  }

  return {
    projectName: 'DefaultProject', projectDir: '~/Documents/DesignWorkbench/DefaultProject', projectSession: null,
    canvasFields: {}, scenes: [], renderBundles: [], connectionError: null, activeStudioNodeId: null,
    viewMode: 'split', settingsOpen: false, gatewayConfig: DEFAULT_GATEWAY,
    assets: [
      { id: 'demo-fp-1', name: '别墅首层CAD平面图.png', category: 'floorplans', source: 'local', createdAt: new Date().toISOString() },
      { id: 'demo-3d-1', name: 'villa_main_block.blend', category: 'models3d', source: 'code', createdAt: new Date().toISOString() }
    ],
    messages: [], skills: [], selectedSkillId: '', activeTaskId: null, inFlightAgentTaskIds: [],
    liveProgressEvents: [], isRunningAgent: false, pendingCodePrompt: '',
    nodes: INITIAL_NODES, edges: INITIAL_EDGES,
    activeStyleBibleId: loadStyleBibleId(undefined),
    inpaintModal: { open: false }, compareLightbox: { open: false },
    assetStatuses: loadAssetStatuses(undefined), toasts: [],
    appTopModalOpen: false, deliveryModalOpen: false, moodboardModalOpen: false, sopModalOpen: false,
    sopState: INITIAL_SOP_STATE, brandProfile: loadStudioBrand(), ...loadProjectToolkit(undefined, INITIAL_SOP_STATE),

    setAppTopModalOpen: (appTopModalOpen) => set({ appTopModalOpen }),
    setDeliveryModalOpen: (deliveryModalOpen) => set({ deliveryModalOpen }),
    setMoodboardModalOpen: (moodboardModalOpen) => set({ moodboardModalOpen }),
    setSopModalOpen: (sopModalOpen) => set({ sopModalOpen }),

    updateBrandProfile: (patch) =>
      set((s) => {
        const merged: StudioBrandProfile = { ...s.brandProfile, ...patch }
        if ('logoDataUrl' in patch && !patch.logoDataUrl) delete merged.logoDataUrl
        if ('qrCodeDataUrl' in patch && !patch.qrCodeDataUrl) delete merged.qrCodeDataUrl
        merged.defaultTheme = merged.defaultTheme === 'ivory' ? 'ivory' : 'obsidian'
        writeStoredJson(STUDIO_BRAND_KEY, merged)
        return { brandProfile: merged }
      }),

    resetBrandProfile: () => {
      const brandProfile: StudioBrandProfile = { ...DEFAULT_STUDIO_BRAND }
      writeStoredJson(STUDIO_BRAND_KEY, brandProfile)
      set({ brandProfile })
    },

    setSiteSurveyPlanUrl: (url) => mutateToolkit(() => ({ siteSurveyPlanUrl: url && url.trim() ? url.trim() : null }), { lockStage: 'stage1-brief' }),

    addSiteSurveyPin: (pin) =>
      mutateToolkit((s) => {
        const maxNum = s.siteSurveyPins.reduce((acc, p) => {
          const m = p.code.match(/^S(\d+)$/i)
          const n = m ? Number(m[1]) : 0
          return Number.isFinite(n) && n > acc ? n : acc
        }, 0)
        const nextNum = maxNum + 1
        return {
          siteSurveyPins: [...s.siteSurveyPins, {
            ...pin, xPct: clampPct(pin.xPct), yPct: clampPct(pin.yPct),
            netHeightMm: posInt(pin.netHeightMm), beamHeightMm: posInt(pin.beamHeightMm),
            id: `survey_${Date.now()}_${nextNum}_${Math.random().toString(36).slice(2, 6)}`,
            code: `S${nextNum}`, createdAt: new Date().toISOString()
          }]
        }
      }, { lockStage: 'stage1-brief' }),

    deleteSiteSurveyPin: (id) => mutateToolkit((s) => ({ siteSurveyPins: s.siteSurveyPins.filter((p) => p.id !== id) }), { lockStage: 'stage1-brief' }),

    setTargetBudgetWan: (wan) => {
      const targetBudgetWan = typeof wan === 'number' && Number.isFinite(wan) && wan > 0 ? Math.max(1, Math.min(10000, Math.round(wan * 10) / 10)) : 45
      mutateToolkit(() => ({ targetBudgetWan }), { lockStage: 'stage2-concept' })
    },

    toggleBudgetTradeoff: (id) =>
      mutateToolkit((s) => ({ budgetTradeoffs: s.budgetTradeoffs.map((it) => (it.id === id ? { ...it, applied: !it.applied } : it)) }), { lockStage: 'stage2-concept' }),

    addCustomBudgetTradeoff: (item) =>
      mutateToolkit((s) => ({
        budgetTradeoffs: [...s.budgetTradeoffs, {
          ...item, id: `tradeoff_custom_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          deltaCny: sanitizeFiniteDeltaCny(item.deltaCny), applied: Boolean(item.applied)
        }]
      }), { lockStage: 'stage2-concept' }),

    deleteBudgetTradeoff: (id) => mutateToolkit((s) => ({ budgetTradeoffs: s.budgetTradeoffs.filter((it) => it.id !== id) }), { lockStage: 'stage2-concept' }),

    resetBudgetTradeoffsFromBrief: () =>
      mutateToolkit((s) => ({
        budgetTradeoffs: buildDefaultBudgetTradeoffs(s.sopState.brief, s.sopState.brief?.areaM2),
        targetBudgetWan: s.sopState.brief?.budgetWan || 45
      }), { lockStage: 'stage2-concept' }),

    setBatchRoomMatrix: (batchRoomMatrix) => mutateToolkit(() => ({ batchRoomMatrix })),
    updateBatchRoomItem: (id, patch) => mutateToolkit((s) => ({ batchRoomMatrix: s.batchRoomMatrix.map((it) => (it.id === id ? { ...it, ...patch } : it)) })),
    regenerateBatchRoomMatrixFromBrief: () => mutateToolkit((s) => ({ batchRoomMatrix: buildBatchRoomMatrixFromBrief(s.sopState.brief) })),

    hydrateClientReviewStatuses: (receipt) => {
      const state = get()
      const projectId = state.projectSession?.projectId
      const isImg = (a: WorkspaceAsset) => a.category === 'renders' || /\.(png|jpe?g|webp)$/i.test(a.name)
      const withPrev = state.assets.filter((a) => Boolean(a.previewUrl) && isImg(a))
      const renderAssets = withPrev.length > 0 ? withPrev : state.assets.filter(isImg)
      const norm = (str: string) => str.replace(/\.[^.]+$/, '').trim().toLowerCase()
      const nextPins = { ...state.clientReviewPinsByAsset }
      const nextReviewStatus = { ...state.clientReviewStatusByAsset }
      const nextAssetStatuses = { ...state.assetStatuses }
      let matchedCount = 0
      let pinCount = 0
      let statusesChanged = false

      for (const item of receipt.items) {
        const nt = norm(item.title)
        const rt = item.title.trim().toLowerCase()
        const matched =
          renderAssets.find((a) => norm(a.name) === nt || a.name.trim().toLowerCase() === rt) ??
          (Number.isInteger(item.index) && item.index >= 0 && item.index < renderAssets.length ? renderAssets[item.index] : undefined)
        if (!matched) continue
        matchedCount += 1
        nextReviewStatus[matched.id] = item.status
        if (item.status === 'approved' || item.status === 'revise') {
          nextAssetStatuses[matched.id] = item.status === 'approved' ? 'approved' : 'draft'
          statusesChanged = true
        }
        if (item.pins.length > 0) {
          nextPins[matched.id] = item.pins.map(({ xPct, yPct, note }) => ({ xPct, yPct, note }))
          pinCount += item.pins.length
        } else delete nextPins[matched.id]
      }
      if (statusesChanged) writeStoredJson(assetStatusesKey(projectId), nextAssetStatuses)
      mutateToolkit(() => ({ clientReviewPinsByAsset: nextPins, clientReviewStatusByAsset: nextReviewStatus }), {
        extra: statusesChanged ? { assetStatuses: nextAssetStatuses } : undefined
      })
      return { matchedCount, pinCount }
    },

    setSopState: mutateSop,

    parseAndSaveQuestionnaire: (rawText) => {
      const current = get().sopState
      if (current.stageConfirmations['stage1-brief']?.confirmed && current.brief) {
        get().pushToast({ kind: 'warning', title: '阶段一任务书已签字冻结', detail: '请先点击「解冻任务书」再重新解析问卷。' })
        return current.brief
      }
      const brief = parseQuestionnaireToBrief(rawText)
      mutateSop((prev) => ({
        ...prev, rawQuestionnaireText: rawText, brief,
        conceptOptions: prev.conceptOptions.length > 0 ? prev.conceptOptions : generateThreeConceptOptions(brief, prev.baseCadPlanUrl),
        digitalHumanScript: prev.digitalHumanScript.trim() ? prev.digitalHumanScript : buildHomeownerDialogueScript(brief)
      }))
      const st = get()
      const hasCustomTradeoffs = st.budgetTradeoffs.some((it) => it.applied || it.id.startsWith('tradeoff_custom_'))
      const hasRenderedBatch = st.batchRoomMatrix.some((it) => it.status !== 'idle' || Boolean(it.previewUrl))
      if (!hasCustomTradeoffs || !hasRenderedBatch) {
        mutateToolkit((s) => ({
          budgetTradeoffs: hasCustomTradeoffs ? s.budgetTradeoffs : buildDefaultBudgetTradeoffs(brief, brief.areaM2),
          targetBudgetWan: !hasCustomTradeoffs && brief.budgetWan ? brief.budgetWan : s.targetBudgetWan,
          batchRoomMatrix: hasRenderedBatch ? s.batchRoomMatrix : buildBatchRoomMatrixFromBrief(brief)
        }))
      }
      return brief
    },

    setEnforceRedlinesGlobally: (enforceRedlinesGlobally) => mutateSop((prev) => ({ ...prev, enforceRedlinesGlobally })),

    setSopActiveStage: (stage) => {
      const targetIdx = SOP_STAGE_ORDER.indexOf(stage)
      if (targetIdx < 0) return
      const highestIdx = getHighestUnlockedSopStageIndex(get().sopState)
      if (targetIdx > highestIdx) {
        get().pushToast({
          kind: 'warning', title: '前置阶段闸门未签字冻结',
          detail: `请先完成「${SOP_STAGE_SHORT_NAMES[SOP_STAGE_ORDER[highestIdx]]}」确认点签字，再进入后续阶段`
        })
        return
      }
      mutateSop((prev) => ({ ...prev, activeStage: stage }))
    },

    toggleStageConfirmation: (stage, confirmedByOrMeta, noteArg) => {
      const meta = typeof confirmedByOrMeta === 'object' && confirmedByOrMeta !== null ? confirmedByOrMeta : { confirmedBy: confirmedByOrMeta, note: noteArg }
      const prev = get().sopState
      const nextConfirmed = !(prev.stageConfirmations[stage]?.confirmed ?? false)
      if (nextConfirmed) {
        const check = canConfirmSopStage(prev, stage)
        if (!check.ok) {
          get().pushToast({ kind: 'warning', title: '前置确认点未通过', detail: check.reason })
          return false
        }
        mutateSop((cur) => {
          const curExisting = cur.stageConfirmations[stage] ?? { confirmed: false }
          return {
            ...cur,
            stageConfirmations: {
              ...cur.stageConfirmations,
              [stage]: {
                confirmed: true, confirmedAt: new Date().toISOString(),
                confirmedBy: meta.confirmedBy ?? curExisting.confirmedBy ?? cur.brief?.clientName ?? '业主/主案',
                note: meta.note ?? curExisting.note
              }
            }
          }
        })
        return true
      }

      const stageIdx = SOP_STAGE_ORDER.indexOf(stage)
      const downstream = stageIdx >= 0 ? SOP_STAGE_ORDER.slice(stageIdx + 1) : []
      const cascaded = downstream.filter((s) => Boolean(prev.stageConfirmations[s]?.confirmed))
      mutateSop((cur) => {
        const curExisting = cur.stageConfirmations[stage] ?? { confirmed: false }
        const nextConfirmations = { ...cur.stageConfirmations, [stage]: { confirmed: false, note: meta.note ?? curExisting.note } }
        for (const ds of downstream) {
          const dc = cur.stageConfirmations[ds]
          if (dc?.confirmed) nextConfirmations[ds] = { confirmed: false, ...(dc.note ? { note: dc.note } : {}) }
        }
        return {
          ...cur,
          activeStage: stageIdx >= 0 && SOP_STAGE_ORDER.indexOf(cur.activeStage) > stageIdx ? stage : cur.activeStage,
          stageConfirmations: nextConfirmations
        }
      })
      if (cascaded.length > 0) {
        get().pushToast({
          kind: 'info',
          title: `已解冻${SOP_STAGE_SHORT_NAMES[stage]}并联动解冻下游确认点`,
          detail: `按 SOP 阶段单调性规范，已同步解除下游确认状态：${cascaded.map((s) => SOP_STAGE_SHORT_NAMES[s]).join('、')}`
        })
      }
      return true
    },

    setBaseCadPlanUrl: (url) => { if (!isStage2Locked()) mutateSop((prev) => ({ ...prev, baseCadPlanUrl: url || undefined })) },
    setConceptOptions: (options) => {
      if (!isStage2Locked()) mutateSop((prev) => ({ ...prev, conceptOptions: typeof options === 'function' ? options(prev.conceptOptions) : options }))
    },
    toggleDrawingCheck: (id) => mutateSop((prev) => ({ ...prev, drawingChecklist: { ...prev.drawingChecklist, [id]: !prev.drawingChecklist[id] } })),
    togglePreDeliveryCheck: (id) => mutateSop((prev) => ({ ...prev, preDeliveryChecks: { ...prev.preDeliveryChecks, [id]: !prev.preDeliveryChecks[id] } })),

    addChangeOrder: (order) =>
      mutateSop((prev) => {
        const maxNum = prev.changeOrders.reduce((acc, it) => {
          const m = it.code.match(/CO-(\d+)/i)
          const n = m ? Number(m[1]) : 0
          return Number.isFinite(n) && n > acc ? n : acc
        }, 0)
        const nextNum = Math.max(prev.changeOrders.length + 1, maxNum + 1)
        const nextItem: ChangeOrderItem = {
          id: `co_${Date.now()}_${nextNum}`,
          code: order.code?.trim() || `CO-${String(nextNum).padStart(2, '0')}`,
          date: order.date?.trim() || new Date().toISOString().slice(0, 10),
          reason: order.reason.trim(), impactScope: order.impactScope.trim(),
          costDeltaCny: Number.isFinite(Number(order.costDeltaCny)) ? Number(order.costDeltaCny) : 0,
          status: order.status ?? 'pending', ...(order.signedBy ? { signedBy: order.signedBy } : {})
        }
        return { ...prev, changeOrders: [...prev.changeOrders, nextItem] }
      }),

    toggleChangeOrderSigned: (id, signedBy) =>
      mutateSop((prev) => ({
        ...prev,
        changeOrders: prev.changeOrders.map((it) => {
          if (it.id !== id) return it
          const nextSigned = it.status !== 'signed'
          return { ...it, status: nextSigned ? 'signed' : 'pending', signedBy: nextSigned ? signedBy?.trim() || it.signedBy || prev.brief?.clientName || '业主' : undefined }
        })
      })),

    deleteChangeOrder: (id) => mutateSop((prev) => ({ ...prev, changeOrders: prev.changeOrders.filter((it) => it.id !== id) })),

    setDigitalHumanSettings: (patch) =>
      mutateSop((prev) => ({
        ...prev,
        ...(typeof patch.digitalHumanAuthorized === 'boolean' ? { digitalHumanAuthorized: patch.digitalHumanAuthorized } : {}),
        ...(typeof patch.digitalHumanScript === 'string' ? { digitalHumanScript: patch.digitalHumanScript } : {})
      })),

    pushToast: (toast, durationMs = 3400) => {
      const id = `toast_${Date.now()}_${++toastSeq}`
      set((s) => {
        const next = [...s.toasts, { ...toast, id }]
        if (next.length > 4) {
          next.slice(0, next.length - 4).forEach((evicted) => clearToastTimer(evicted.id))
          return { toasts: next.slice(next.length - 4) }
        }
        return { toasts: next }
      })
      if (durationMs > 0 && Number.isFinite(durationMs)) {
        toastTimers.set(id, setTimeout(() => { toastTimers.delete(id); get().dismissToast(id) }, durationMs))
      }
    },

    dismissToast: (id) => { clearToastTimer(id); set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })) },

    loadSampleVillaProject: async () => {
      const { projectSession, pushToast } = get()
      if (!window.workbenchApi?.workspace?.loadSampleVillaProject || !projectSession) {
        pushToast({ kind: 'warning', title: '请在桌面端工作区中载入示例别墅全案', detail: '当前处于浏览器预览模式或尚未初始化本地项目会话。' })
        return null
      }
      try {
        const res = await window.workbenchApi.workspace.loadSampleVillaProject(projectSession)
        if (get().projectSession !== projectSession) return null
        await get().refreshProjectSnapshot()
        if (get().projectSession !== projectSession) return null
        if (!get().activeStyleBibleId) get().setActiveStyleBibleId(STYLE_BIBLE_PRESETS[0]?.id ?? 'bible-italian-hk-luxury')
        get().pushToast(
          res.importedCount > 0
            ? { kind: 'success', title: `已载入 ${res.importedCount} 张示例别墅全案实景图`, detail: '已同步至资产树与成果库，可即刻体验局部重绘、拉杆对比与全案交付' }
            : { kind: 'success', title: '示例别墅实景图已在当前项目中就绪', detail: `当前项目共 ${res.totalAssets} 项资产，可直接审图、重绘或导出交付包` }
        )
        return res
      } catch (err) {
        get().pushToast({ kind: 'error', title: '载入示例别墅全案失败', detail: err instanceof Error ? err.message : String(err) })
        return null
      }
    },

    setActiveStyleBibleId: (id) => { saveStyleBibleId(get().projectSession?.projectId, id); set({ activeStyleBibleId: id }) },
    openInpaintStudio: (payload) => set({ inpaintModal: { open: true, ...payload } }),
    closeInpaintStudio: () => set({ inpaintModal: { open: false } }),
    openCompareLightbox: (payload) => set({ compareLightbox: { open: true, ...payload, mode: payload?.mode || (payload?.secondaryUrl ? 'compare' : 'inspect') } }),
    closeCompareLightbox: () => set({ compareLightbox: { open: false } }),

    setAssetStatus: (assetId, status) => {
      const projectId = get().projectSession?.projectId
      set((s) => {
        const assetStatuses = { ...s.assetStatuses, [assetId]: status }
        writeStoredJson(assetStatusesKey(projectId), assetStatuses)
        return { assetStatuses }
      })
    },

    initWorkspace: async () => {
      if (!window.workbenchApi) return
      const [snapshot, cfg, skills] = await Promise.all([
        window.workbenchApi.workspace.getSnapshot(),
        window.workbenchApi.gateway.getConfig(),
        window.workbenchApi.gateway.listSkills()
      ])
      unsubscribeAgentProgress?.()
      unsubscribeAgentProgress = window.workbenchApi.gateway.onAgentProgress((event) => {
        const st = get()
        if (st.projectSession && event.sessionId !== st.projectSession.sessionId) return
        if (st.activeTaskId && event.taskId !== st.activeTaskId) return
        set((s) => ({ liveProgressEvents: [...s.liveProgressEvents, event] }))
      })
      if (!get().projectSession) set({ ...restoreProject(snapshot, true), gatewayConfig: cfg, skills })
    },

    refreshProjectSnapshot: async () => {
      const { projectSession } = get()
      if (!window.workbenchApi || !projectSession) return
      const snapshot = await window.workbenchApi.workspace.getSnapshot(projectSession)
      if (get().projectSession !== projectSession) return
      set((state) => {
        const diskAssets = snapshot.assets.map(mapLocalAsset)
        const diskIds = new Set(diskAssets.map((a) => a.id))
        const diskUrls = new Set(diskAssets.map((a) => a.previewUrl).filter(Boolean))
        const preserved = state.assets.filter((a) => a.source === 'code' && !diskIds.has(a.id) && (!a.previewUrl || !diskUrls.has(a.previewUrl)))
        return { scenes: snapshot.scenes ?? [], renderBundles: snapshot.renderBundles ?? [], assets: [...preserved, ...diskAssets] }
      })
    },

    openStudio3D: (activeStudioNodeId) => set({ activeStudioNodeId }),
    closeStudio3D: () => set({ activeStudioNodeId: null }),

    buildSceneFromNaturalLanguage: async (prompt) => {
      const trimmed = prompt.trim()
      if (!trimmed) return
      const { projectSession } = get()
      set((s) => ({
        messages: [...s.messages, { id: `m_nl_u_${Date.now()}`, role: 'user', content: `【一句话建 3D 户型】${trimmed}`, createdAt: new Date().toLocaleTimeString() }],
        pendingCodePrompt: ''
      }))
      try {
        let sceneRef: SceneRef; let summary: string; let wallHeight: number; let boxes: string[]
        if (window.workbenchApi?.workspace && projectSession) {
          const res = await window.workbenchApi.workspace.generateSceneFromPrompt(trimmed, projectSession)
          if (get().projectSession !== projectSession) return
          sceneRef = res.sceneRef; summary = res.summary; wallHeight = res.specs.heightMm; boxes = res.specs.furnitureNames
          await get().refreshProjectSnapshot()
          if (get().projectSession !== projectSession) return
        } else {
          const built = generateFloorplanFromPrompt(trimmed)
          sceneRef = { projectId: projectSession?.projectId ?? 'local_demo', sceneId: built.scene.sceneId, sceneRevision: built.scene.revision }
          summary = built.summary; wallHeight = built.specs.heightMm; boxes = built.specs.furnitureNames
        }
        if (get().projectSession !== projectSession) return
        const existing3d = get().nodes.find((n) => n.type === 'preview3d')
        const targetNodeId = existing3d?.id ?? `node_3d_${Date.now()}`
        if (existing3d) get().updateNodeData(existing3d.id, { sceneRef, wallHeight, boxes })
        else set((s) => ({ nodes: [...s.nodes, { id: targetNodeId, type: 'preview3d', position: { x: 420, y: 180 }, data: { label: '3D 轻建模工作室', sceneRef, wallHeight, boxes } }] }))
        set((s) => ({
          messages: [...s.messages, {
            id: `m_nl_a_${Date.now()}`, role: 'assistant', loadedSkills: ['nl-to-3d-mcp'],
            content: `${summary} 已同步写入画布 3D 节点并自动打开单实例 3D 轻建模工作室（支持 WASD 漫游、一键截图出效果图、4 张国标 CAD 与 SU/D5/Blender 导出）。`,
            steps: ['解析自然语言尺寸、层高、功能分区与家具清单', '生成共享 L/T 接头顶点的闭合毫米 FloorplanSceneIR', `原子保存场景 ${sceneRef.sceneId}@r${sceneRef.sceneRevision} 并绑定至画布 3D 节点`],
            createdAt: new Date().toLocaleTimeString()
          }],
          activeStudioNodeId: targetNodeId
        }))
      } catch (err) {
        if (get().projectSession !== projectSession) return
        set((s) => ({
          messages: [...s.messages, { id: `m_nl_e_${Date.now()}`, role: 'assistant', content: `一句话建 3D 户型失败：${err instanceof Error ? err.message : String(err)}`, createdAt: new Date().toLocaleTimeString() }]
        }))
      }
    },

    setViewMode: (viewMode) => set({ viewMode }),
    setSettingsOpen: (settingsOpen) => set({ settingsOpen }),
    setSelectedSkillId: (selectedSkillId) => set({ selectedSkillId }),
    clearConnectionError: () => set({ connectionError: null }),

    selectProjectDir: async () => {
      if (!window.workbenchApi) return
      const snapshot = await window.workbenchApi.workspace.selectProjectDir()
      if (snapshot && snapshot.project.sessionId > (get().projectSession?.sessionId ?? 0)) set(restoreProject(snapshot))
    },

    openProjectFolder: async () => { await window.workbenchApi?.workspace.openFolder() },

    importLocalAssets: async (category) => {
      const { projectSession } = get()
      if (!window.workbenchApi || !projectSession) return
      try {
        const imported = await window.workbenchApi.workspace.importImage(category, projectSession)
        if (imported.length && get().projectSession === projectSession) set((s) => ({ assets: [...imported.map(mapLocalAsset), ...s.assets] }))
      } catch (error) {
        if (get().projectSession === projectSession) throw error
      }
    },

    updateGatewayConfig: async (partial) => {
      if (window.workbenchApi) set({ gatewayConfig: await window.workbenchApi.gateway.updateConfig(partial) })
      else set((s) => ({ gatewayConfig: { ...s.gatewayConfig, ...partial } }))
    },

    setPendingCodePrompt: (pendingCodePrompt) => set({ pendingCodePrompt }),

    sendCodePrompt: async (prompt, skill) => {
      const trimmed = prompt.trim()
      if (!trimmed) return
      const { projectSession, selectedSkillId, activeStyleBibleId, sopState } = get()
      if (window.workbenchApi && !projectSession) return
      const activeBible = activeStyleBibleId ? STYLE_BIBLE_PRESETS.find((b) => b.id === activeStyleBibleId) : undefined
      const redlineGuard = sopState.enforceRedlinesGlobally && sopState.brief ? buildGlobalBriefPromptGuard(sopState.brief) : ''
      const withRedlines = redlineGuard ? `${redlineGuard}\n\n${trimmed}` : trimmed
      const effectivePrompt = activeBible
        ? `${withRedlines}\n\n[已锁定项目风格圣经 · ${activeBible.nameZh}] 主木饰面：${activeBible.primaryWood}；主石材：${activeBible.primaryStone}；金属：${activeBible.metalAccent}；灯光：${activeBible.lightingKelvin}；禁忌：${activeBible.forbidden}。`
        : withRedlines
      const taskId = `task_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`
      const effectiveSkill = skill || selectedSkillId || undefined
      set((s) => ({
        messages: [...s.messages, { id: `msg_u_${Date.now()}_${taskId.slice(-4)}`, role: 'user', content: trimmed, skill: effectiveSkill, createdAt: new Date().toISOString() }],
        inFlightAgentTaskIds: [...s.inFlightAgentTaskIds, taskId],
        isRunningAgent: true, activeTaskId: taskId, liveProgressEvents: [], pendingCodePrompt: '',
        viewMode: s.viewMode === 'canvas' ? 'split' : s.viewMode
      }))
      try {
        const res = window.workbenchApi
          ? await window.workbenchApi.gateway.runAgentTask({ taskId, prompt: effectivePrompt, skill: effectiveSkill, session: projectSession ?? undefined })
          : {
              taskId, status: 'completed', provider: 'Browser Fallback Mock',
              loadedSkills: ['interior-design-director', 'consistency-qa-loop'],
              steps: ['[Mock] 正在解析户型图并生成多角度一致效果图...'], summary: `已完成「${trimmed}」模拟出图。`,
              qaReport: { passed: true, retries: 0, checks: [] }, simulationStatus: 'simulated' as const, images: []
            }
        if (get().projectSession !== projectSession) return
        const newAssets: WorkspaceAsset[] = (res.images || []).map((img) => ({
          id: img.id, name: `${img.title}.png`, category: 'renders', previewUrl: img.url, source: 'code', createdAt: new Date().toISOString()
        }))
        set((s) => finishAgentTask(s, taskId, {
          id: `msg_a_${Date.now()}_${taskId.slice(-4)}`, role: 'assistant', content: res.summary,
          loadedSkills: res.loadedSkills, steps: res.steps, qaReport: res.qaReport,
          simulationStatus: res.simulationStatus, images: res.images, createdAt: new Date().toISOString()
        }, newAssets))
      } catch (err) {
        if (get().projectSession !== projectSession) return
        set((s) => finishAgentTask(s, taskId, {
          id: `msg_err_${Date.now()}_${taskId.slice(-4)}`, role: 'assistant',
          content: `任务已中止或执行失败：${err instanceof Error ? err.message : String(err)}`, createdAt: new Date().toISOString()
        }))
      }
    },

    cancelActiveAgentTask: async () => {
      const { activeTaskId } = get()
      if (activeTaskId && window.workbenchApi) await window.workbenchApi.gateway.cancelAgentTask(activeTaskId)
    },

    syncImageToCanvas: (image) => {
      const { assets, nodes, viewMode } = get()
      const localAsset = assets.find((a) => a.source === 'local' && a.id === image.id && a.previewUrl === image.url)
      const offset = (nodes.length % 5) * 40
      const newNode: Node = {
        id: `synced_${Date.now()}`, type: 'imageInput', position: { x: 260 + offset, y: 360 + offset },
        data: {
          label: localAsset ? '平面图 / 白模输入' : '来自 Code 模式', title: image.title, previewUrl: image.url,
          ...(localAsset ? { assetId: localAsset.id } : {}), ...(localAsset?.planAssetRef ? { planAssetRef: localAsset.planAssetRef } : {}),
          annotations: ['可局部改光影', '可替换单品家具']
        }
      }
      set({ nodes: [...nodes, newNode], viewMode: viewMode === 'code' ? 'split' : viewMode })
    },

    syncAllImagesToCanvas: (images) => {
      const { nodes, viewMode } = get()
      const base = Date.now()
      const created: Node[] = images.map((img, idx) => ({
        id: `synced_${base}_${idx}`, type: 'imageInput',
        position: { x: 220 + (idx % 2) * 310, y: 340 + Math.floor(idx / 2) * 260 },
        data: { label: '来自 Code 批量出图', title: img.title, previewUrl: img.url, annotations: ['已通过 QA 一致性复检'] }
      }))
      set({ nodes: [...nodes, ...created], viewMode: viewMode === 'code' ? 'split' : viewMode })
    },

    bindPlanAssetToNode: (nodeId, assetId) => {
      const asset = get().assets.find((a) => a.id === assetId)
      if (!asset) return
      set((s) => ({
        nodes: s.nodes.map((n) => n.id === nodeId ? {
          ...n,
          data: {
            ...n.data, title: asset.name, assetId: asset.id, previewUrl: asset.previewUrl ?? n.data.previewUrl ?? '',
            ...(asset.planAssetRef ? { planAssetRef: asset.planAssetRef } : {})
          }
        } : n)
      }))
    },

    sendNodeToCode: (label) =>
      set((s) => ({
        pendingCodePrompt: `引用画布精修结果「${label}」，请保持全屋材质与光影一致，继续生成统一人物漫游分镜与汇报 PPT 网页。`,
        viewMode: s.viewMode === 'canvas' ? 'split' : s.viewMode
      })),

    onNodesChange: (changes) => set((s) => ({ nodes: applyNodeChanges(changes, s.nodes) })),
    onEdgesChange: (changes) => set((s) => ({ edges: applyEdgeChanges(changes, s.edges) })),

    onConnect: (connection: Connection) => {
      const verdict = checkTypedConnection(connection, get().nodes)
      if (!verdict.ok) {
        set({ connectionError: verdict.reason })
        setTimeout(() => { if (get().connectionError === verdict.reason) set({ connectionError: null }) }, 3600)
        return
      }
      set((s) => ({ connectionError: null, edges: addEdge({ ...connection, animated: true }, s.edges) }))
    },

    addNodeAt: (type, position) =>
      set((s) => ({ nodes: [...s.nodes, { id: `node_${type}_${Date.now()}`, type, position, data: NODE_DATA_TEMPLATES[type]() }] })),

    updateNodeData: (nodeId, patch) =>
      set((s) => ({ nodes: s.nodes.map((n) => (n.id === nodeId ? { ...n, data: { ...n.data, ...patch } } : n)) })),

    saveCanvasToDisk: async () => {
      const { nodes, edges, canvasFields, projectSession } = get()
      if (!window.workbenchApi || !projectSession) return
      await window.workbenchApi.workspace.saveCanvas({ ...canvasFields, nodes, edges }, projectSession)
    }
  }
})
