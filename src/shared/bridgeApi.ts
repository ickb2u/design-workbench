import type {
  ArtifactManifest,
  ExportJob,
  FloorplanSceneIR,
  PlanAsset,
  PlanAssetRef,
  RenderBundle,
  RenderBundleRef,
  ScenePatch,
  SceneRef
} from './sceneContract'
import type { DxfParseResult } from './geometry/dxfParser'
import type {
  GflowProbeResult,
  SeedanceProbeResult,
  WalkthroughAssembleRequest,
  WalkthroughAssembleResult,
  WalkthroughSegmentProgressEvent,
  WalkthroughSegmentRenderRequest,
  WalkthroughSegmentRenderResult
} from './video/walkthroughTypes'
import type {
  InpaintBlendMode,
  InpaintEngineProvider,
  InpaintRegionRequest,
  InpaintRegionResult,
  InpaintTaskMode
} from './inpaint/inpaintTypes'
import type {
  InspirationCaseSpec,
  InspirationGalleryItem,
  InspirationRoomCategory,
  OpenAssetItem,
  OpenAssetSearchRequest,
  OpenAssetSearchResult,
  OpenAssetSource,
  SaveInspirationRequest
} from './assets/openAssetTypes'
import type {
  ConceptOptionItem,
  DesignBriefIR,
  ProjectSopState
} from './sop/designerSopTypes'
import type {
  BudgetTradeoffItem,
  SiteSurveyPin,
  StudioBrandProfile
} from './sop/studioToolkitTypes'

export type {
  GflowProbeResult,
  SeedanceProbeResult,
  WalkthroughAssembleRequest,
  WalkthroughAssembleResult,
  WalkthroughSegmentProgressEvent,
  WalkthroughSegmentRenderRequest,
  WalkthroughSegmentRenderResult,
  InpaintBlendMode,
  InpaintEngineProvider,
  InpaintRegionRequest,
  InpaintRegionResult,
  InpaintTaskMode,
  InspirationCaseSpec,
  InspirationGalleryItem,
  InspirationRoomCategory,
  OpenAssetItem,
  OpenAssetSearchRequest,
  OpenAssetSearchResult,
  OpenAssetSource,
  SaveInspirationRequest,
  ConceptOptionItem,
  DesignBriefIR,
  ProjectSopState,
  BudgetTradeoffItem,
  SiteSurveyPin,
  StudioBrandProfile
}

export const ASSET_CATEGORIES = ['floorplans', 'models3d', 'renders', 'videos', 'presentations'] as const
export type AssetCategory = typeof ASSET_CATEGORIES[number]

export interface ProjectSession {
  projectId: string
  sessionId: number
}

export interface ProjectInfo extends ProjectSession {
  projectDir: string
  projectName: string
}

export interface LocalAsset {
  id: string
  name: string
  category: AssetCategory
  createdAt: string
  previewUrl?: string
  planAssetRef?: PlanAssetRef
}

export interface ProjectSnapshot {
  project: ProjectInfo
  canvas: unknown | null
  assets: LocalAsset[]
  scenes: SceneRef[]
  renderBundles: Array<{ ref: RenderBundleRef; status: 'current' | 'stale' }>
}

export interface LoadSampleVillaResult {
  importedCount: number
  skippedCount: number
  totalAssets: number
}

export type AssetPreviewKind = 'preview' | 'thumbnail'
export interface AssetPreview {
  bytes: Uint8Array
  mimeType: string
}

export type RenderChannelType = RenderBundle['channels'][number]['type']
export interface RenderChannelPayload {
  assetId: string
  bytes: Uint8Array
}

export interface ImportedDxf {
  asset: LocalAsset
  plan: PlanAsset
  parsed: DxfParseResult
}

export type BlenderProbeResult = { platform: string; arch: string } & (
  | { available: true; executablePath: string; version: string }
  | {
      available: false
      reason: 'blender-not-found' | 'blender-probe-failed' | 'blender-probe-timeout' | 'blender-cancelled'
      message: string
    }
)

export type BlenderExportResult =
  | {
      job: Extract<ExportJob, { status: 'succeeded' }>
      manifest: ArtifactManifest
      directory: string
      paths: {
        blend: string
        glb: string
        manifest: string
        obj?: string
        mtl?: string
        fbx?: string
        sketchupScript?: string
      }
      reused?: boolean
      disposition?: 'current' | 'historical'
    }
  | { job: Extract<ExportJob, { status: 'failed' | 'cancelled' }> }

export interface GatewayConfig {
  mode: 'mock' | 'live'
  gptPoolEndpoint: string
  gptPoolKeysCount: number
  deepseekHarnessEndpoint: string
  deepseekModel: string
  imageProvider: string
  videoProvider: string
  comfyuiEndpoint: string
  blenderMcpEndpoint: string
  jianyingDraftDir: string
  /** 小云雀 Seedance 视频生成模型（如 Seedance_2.5_flash / Seedance_2.5） */
  seedanceModel?: string
  seedanceResolution?: '480p' | '720p' | '1080p'
  /** 仅用于展示本机是否已配置 Access Key，永不回传明文密钥 */
  seedanceHasKey?: boolean
  /** 仅在保存配置时单向写入本机 ~/.design-workbench-xyq.env（0600），不回显 */
  seedanceApiKey?: string
}

export interface GeneratedImage {
  id: string
  title: string
  url: string
}

export interface SkillSummary {
  id: string
  name: string
  description: string
  triggers: string[]
  stages: string[]
}

export interface AgentQaCheck {
  item: string
  passed: boolean
  detail: string
}

export interface AgentQaReport {
  passed: boolean
  retries: number
  checks: AgentQaCheck[]
}

export type AgentProgressStage =
  | 'route-skills'
  | 'plan'
  | 'render-batch'
  | 'consistency-qa'
  | 'done'
  | 'cancelled'
  | 'failed'

export interface AgentProgressEvent {
  taskId: string
  sessionId: number
  stage: AgentProgressStage
  progress: number
  message: string
  skillIds: string[]
  qaReport?: AgentQaReport
  timestamp: string
}

export interface AgentTaskRequest {
  taskId?: string
  prompt: string
  skill?: string
  attachments?: string[]
  session?: ProjectSession
  simulateQaRetry?: boolean
}

export interface AgentTaskResult {
  taskId: string
  status: string
  provider: string
  loadedSkills: string[]
  steps: string[]
  summary: string
  images: GeneratedImage[]
  qaReport: AgentQaReport
  simulationStatus: 'simulated' | 'live'
}

export interface GenerateImagesRequest {
  prompt: string
  count: number
  ratio: string
  model: string
  nodeType: string
  /** 可选：3D 工作室当前视角实时截图（data:image/png;base64,...），直连 /images/edits 锁定结构出图 */
  structureImageDataUrl?: string
  renderBundleRef?: RenderBundleRef
  session?: ProjectSession
}

export type LegacyGenerateImagesRequest = Omit<GenerateImagesRequest, 'renderBundleRef' | 'session'> & {
  renderBundleRef?: never
  session?: never
}

export type RenderBundleConsumption =
  | { status: 'not-requested' }
  | {
      status: 'validated'
      bundleId: string
      sceneId: string
      sceneRevision: number
      cameraId: string
      cameraRevision: number
      channels: Array<{ type: RenderChannelType; assetId: string; sha256: string; transform: 'none' }>
    }
  | { status: 'rejected'; bundleId?: string; reason: string }

export interface GenerateImagesResult {
  images: GeneratedImage[]
  simulationStatus: 'simulated' | 'live'
  consumption: RenderBundleConsumption
}

export type MagpieImageTestResult =
  | { status: 'succeeded'; image: GeneratedImage }
  | { status: 'failed'; error: string }

export interface StoryboardShotInput {
  id: string
  title: string
  prompt: string
  imageUrl?: string
  durationSec?: number
}

export interface JianyingDraftExportRequest {
  draftName: string
  shots: StoryboardShotInput[]
  shotDurationSec?: number
  includeHuman?: boolean
  videoModel?: string
  bgmTitle?: string
}

export interface JianyingDraftExportResult {
  draftId: string
  draftDir: string
  draftContentPath: string
  draftMetaPath: string
  shotCount: number
  totalDurationSec: number
}

export interface PresentationMinimapScene {
  walls: Array<{ x1: number; y1: number; x2: number; y2: number }>
  rooms?: Array<{ name: string; cx: number; cy: number }>
}

export interface PresentationRenderItem {
  title: string
  url: string
  subtitleEn?: string
  badge?: string
  /** 可选：自动在暗黑画廊页左下角绘制 SVG 平面小地图 + 红色扇形 FOV 机位视锥 */
  camera?: { x: number; y: number; targetX: number; targetY: number; fovDeg?: number }
}

export interface PresentationExportRequest {
  title?: string
  subtitle?: string
  narrative?: string
  theme?: 'editorial' | 'gallery-dark'
  floorplanUrl?: string
  sceneMinimap?: PresentationMinimapScene
  palette?: Array<{ name: string; hex: string }>
  renders?: PresentationRenderItem[]
  /** 动态扩展页：全套 CAD 施工图（平面/拆改/水电/吊顶） */
  cadSheets?: Array<{ title: string; url: string; summary?: string }>
  /** 动态扩展页：同机位日景/夜景对比页 */
  dayNightPairs?: Array<{ title: string; dayUrl: string; nightUrl?: string; depthUrl?: string }>
  /** 动态扩展页：CMF 材质物料情绪板 */
  cmfBoardUrl?: string
  /** 动态扩展页：工程交付验收红线计分卡 */
  auditSummary?: Array<{ item: string; target: string; actual: string; passed: boolean }>
  openInBrowser?: boolean
}

export interface PresentationExportResult {
  filePath: string
  slideCount: number
  title: string
}

export interface PptxDeckExportRequest {
  projectTitle: string
  subtitle?: string
  theme?: 'obsidian' | 'ivory'
  areaM2?: number
  styleBibleId?: string
  mode?: 'gallery' | 'five-part-proposal'
  brief?: DesignBriefIR
  conceptOptions?: ConceptOptionItem[]
  brandProfile?: StudioBrandProfile
  budgetTradeoffs?: BudgetTradeoffItem[]
  targetBudgetWan?: number
  renders: Array<{
    title: string
    url: string
    roomTag?: string
    notes?: string
  }>
}

export interface PptxDeckExportResult {
  pptxPath: string
  slideCount: number
  bytes: number
  theme: 'obsidian' | 'ivory'
}

export interface ExcelQuoteExportRequest {
  projectTitle: string
  areaM2: number
  styleName?: string
  scene?: FloorplanSceneIR
  brief?: DesignBriefIR
  brandProfile?: StudioBrandProfile
  budgetTradeoffs?: BudgetTradeoffItem[]
  targetBudgetWan?: number
}

export type CadColorizeMode = 'colored-floorplan' | 'colored-mep' | 'colored-elevation'

export interface CadColorizeRequest {
  sourceImageUrl: string
  mode: CadColorizeMode
  stylePrompt?: string
  /** 0.35..0.95 原线稿黑线与尺寸标注叠加保留强度，默认 0.72 */
  linePreservation?: number
  brief?: DesignBriefIR
  engine?: 'auto' | 'gflow-nano2' | 'magpie-gpt-image'
}

export interface CadColorizeResult {
  outputPath: string
  outputPreviewUrl: string
  assetId?: string
  engineUsed: string
  mode: CadColorizeMode
  elapsedMs: number
}

export interface SopReportExportRequest {
  projectTitle: string
  sopState: ProjectSopState
  brandProfile?: StudioBrandProfile
  budgetTradeoffs?: BudgetTradeoffItem[]
  siteSurveyPins?: SiteSurveyPin[]
  floorplanImageUrl?: string
  openInBrowser?: boolean
}

export interface SopReportExportResult {
  htmlPath: string
  bytes: number
}

export interface ClientQuestionnaireExportRequest {
  projectTitle: string
  brandProfile?: StudioBrandProfile
}

export interface ClientQuestionnaireExportResult {
  htmlPath: string
  bytes: number
}

export interface ClientReviewPackExportRequest {
  projectTitle: string
  brandProfile?: StudioBrandProfile
  renders: Array<{ title: string; roomTag?: string; notes?: string; url: string }>
}

export interface ClientReviewPackExportResult {
  htmlPath: string
  bytes: number
  imageCount: number
}

export interface SaveDataUrlAssetRequest {
  dataUrl: string
  fileName: string
  kind?: 'renders' | 'cad' | 'moodboard'
}

export interface SaveDataUrlAssetResult {
  assetId: string
  fileName: string
  previewUrl: string
  storedPath: string
}

export interface ExtractDocxTextRequest {
  fileName: string
  base64: string
}

export interface ExtractDocxTextResult {
  text: string
  warnings: string[]
}

export interface ExcelQuoteExportResult {
  xlsxPath: string
  bytes: number
  areaM2: number
  totalsCny: {
    economic: number
    luxury: number
    bespoke: number
  }
  sheetNames: string[]
}

export interface PanoramaTourExportRequest {
  projectTitle: string
  floorplanUrl?: string
  brandProfile?: StudioBrandProfile
  scenes: Array<{
    id?: string
    name: string
    subtitle?: string
    url: string
    x?: number
    y?: number
  }>
  openInBrowser?: boolean
}

export interface PanoramaTourExportResult {
  htmlPath: string
  sceneCount: number
  bytes: number
}

export type ComfyProbeResult =
  | { available: true; endpoint: string; version: string; deviceName: string }
  | { available: false; endpoint: string; error: string }

export type DraftSealProbeResult =
  | { available: true; root: string; version: string; transport: string; ezdxfVersion: string }
  | { available: false; error: string }

export type CadSheetKind = 'plan' | 'demolition' | 'mep' | 'ceiling'

export interface DraftSealSpecialtySheet {
  kind: Exclude<CadSheetKind, 'plan'>
  title: string
  dxfPath: string
  previewPath: string
  previewDataUrl?: string
  summary: Record<string, number | string>
}

export interface PostSaveDxfAuditItem {
  file: string
  ok: boolean
  dxfVersion?: string
  entityCount?: number
  layerCount?: number
  layers?: string[]
  sizeBytes?: number
  error?: string
}

export interface DraftSealExportResult {
  jobId: string
  outputDir: string
  dxfPath: string
  previewPath: string
  qaPath: string
  manifestPath: string
  qaPassed: boolean
  qaIssueCount: number
  previewDataUrl?: string
  specialtySheets?: DraftSealSpecialtySheet[]
  blueprintPdfPath?: string
  postSaveDxfAudit?: PostSaveDxfAuditItem[]
}

export interface NlSceneGenerateResult {
  sceneRef: SceneRef
  scene: FloorplanSceneIR
  summary: string
  specs: {
    widthMm: number
    depthMm: number
    heightMm: number
    areaM2: number
    roomLayout: string
    wallCount: number
    openingCount: number
    furnitureNames: string[]
  }
}

export interface WorkbenchBridgeApi {
  workspace: {
    getInfo: () => Promise<ProjectInfo>
    getSnapshot: (session?: ProjectSession) => Promise<ProjectSnapshot>
    openFolder: () => Promise<boolean>
    selectProjectDir: () => Promise<ProjectSnapshot | null>
    importImage: (category: AssetCategory, session: ProjectSession) => Promise<LocalAsset[]>
    importDxf: (session: ProjectSession) => Promise<ImportedDxf | null>
    loadSampleVillaProject: (session: ProjectSession) => Promise<LoadSampleVillaResult>
    probeBlender: () => Promise<BlenderProbeResult>
    exportBlender: (scene: FloorplanSceneIR, session: ProjectSession) => Promise<BlenderExportResult>
    listBlenderJobs: (session: ProjectSession) => Promise<ExportJob[]>
    cancelBlenderExport: (jobId: string, session: ProjectSession) => Promise<boolean>
    saveCanvas: (payload: unknown, session: ProjectSession) => Promise<boolean>
    loadCanvas: (session: ProjectSession) => Promise<unknown | null>
    readAssetPreview: (ref: PlanAssetRef, session: ProjectSession, kind?: AssetPreviewKind) => Promise<AssetPreview | null>
    savePlanAsset: (asset: PlanAsset, session: ProjectSession) => Promise<PlanAssetRef>
    readPlanAsset: (ref: PlanAssetRef, session: ProjectSession) => Promise<PlanAsset | null>
    saveScene: (scene: FloorplanSceneIR, session: ProjectSession) => Promise<SceneRef>
    readScene: (ref: SceneRef, session: ProjectSession) => Promise<FloorplanSceneIR | null>
    commitScenePatch: (sceneId: string, patch: ScenePatch, session: ProjectSession) => Promise<SceneRef>
    saveRenderBundle: (bundle: RenderBundle, payloads: RenderChannelPayload[], session: ProjectSession) => Promise<RenderBundleRef>
    readRenderBundle: (ref: RenderBundleRef, session: ProjectSession) => Promise<RenderBundle | null>
    readRenderChannel: (ref: RenderBundleRef, type: RenderChannelType, session: ProjectSession) => Promise<AssetPreview | null>
    exportJianyingDraft: (request: JianyingDraftExportRequest, session: ProjectSession) => Promise<JianyingDraftExportResult>
    exportPresentationHtml: (request: PresentationExportRequest, session: ProjectSession) => Promise<PresentationExportResult>
    exportEditablePptx: (request: PptxDeckExportRequest, session: ProjectSession) => Promise<PptxDeckExportResult>
    exportExcelQuote: (request: ExcelQuoteExportRequest, session: ProjectSession) => Promise<ExcelQuoteExportResult>
    exportPanoramaTour: (request: PanoramaTourExportRequest, session: ProjectSession) => Promise<PanoramaTourExportResult>
    probeDraftSeal: () => Promise<DraftSealProbeResult>
    exportDraftSealCad: (
      scene: FloorplanSceneIR,
      session: ProjectSession,
      intent?: string,
      sheets?: CadSheetKind[]
    ) => Promise<DraftSealExportResult>
    generateSceneFromPrompt: (prompt: string, session: ProjectSession) => Promise<NlSceneGenerateResult>
    renderWalkthroughSegment: (
      request: WalkthroughSegmentRenderRequest,
      session: ProjectSession
    ) => Promise<WalkthroughSegmentRenderResult>
    onWalkthroughProgress: (listener: (event: WalkthroughSegmentProgressEvent) => void) => () => void
    assembleWalkthrough: (
      request: WalkthroughAssembleRequest,
      session: ProjectSession
    ) => Promise<WalkthroughAssembleResult>
    inpaintRegion: (
      request: InpaintRegionRequest,
      session: ProjectSession
    ) => Promise<InpaintRegionResult>
    colorizeCadDrawing: (
      request: CadColorizeRequest,
      session: ProjectSession
    ) => Promise<CadColorizeResult>
    exportSopReport: (
      request: SopReportExportRequest,
      session: ProjectSession
    ) => Promise<SopReportExportResult>
    extractDocxText: (request: ExtractDocxTextRequest) => Promise<ExtractDocxTextResult>
    searchOpenAssetLibrary: (request: OpenAssetSearchRequest) => Promise<OpenAssetSearchResult>
    resolveOpenAssetImage: (remoteUrl: string) => Promise<string>
    listInspirationGallery: () => Promise<InspirationGalleryItem[]>
    saveToInspirationGallery: (request: SaveInspirationRequest) => Promise<InspirationGalleryItem>
    revealInFinder: (filePath: string) => Promise<boolean>
    exportClientQuestionnaire: (request: ClientQuestionnaireExportRequest) => Promise<ClientQuestionnaireExportResult>
    exportClientReviewPack: (request: ClientReviewPackExportRequest) => Promise<ClientReviewPackExportResult>
    saveDataUrlAsset: (request: SaveDataUrlAssetRequest) => Promise<SaveDataUrlAssetResult>
  }
  gateway: {
    getConfig: () => Promise<GatewayConfig>
    updateConfig: (partial: Partial<GatewayConfig>) => Promise<GatewayConfig>
    listSkills: () => Promise<SkillSummary[]>
    runAgentTask: (request: AgentTaskRequest) => Promise<AgentTaskResult>
    cancelAgentTask: (taskId: string) => Promise<boolean>
    onAgentProgress: (listener: (event: AgentProgressEvent) => void) => () => void
    testMagpieImage: (prompt: string) => Promise<MagpieImageTestResult>
    probeComfyUI: () => Promise<ComfyProbeResult>
    probeSeedance: (apiKeyOverride?: string) => Promise<SeedanceProbeResult>
    probeGflow: () => Promise<GflowProbeResult>
    saveSeedanceKey: (apiKey: string) => Promise<boolean>
    generateImages: {
      (request: LegacyGenerateImagesRequest): Promise<GeneratedImage[]>
      (request: GenerateImagesRequest & { session: ProjectSession }): Promise<GenerateImagesResult>
    }
  }
}
