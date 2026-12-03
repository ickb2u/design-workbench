import { create } from 'zustand'
import { generateFloorplanFromPrompt } from '../../../shared/geometry/nlSceneGenerator'
import { STYLE_BIBLE_PRESETS } from '../../../shared/assets/fixtureStyleCatalog'
import {
  Node,
  Edge,
  OnNodesChange,
  OnEdgesChange,
  OnConnect,
  applyNodeChanges,
  applyEdgeChanges,
  addEdge,
  Connection
} from '@xyflow/react'
import {
  AgentMessage,
  AssetCategory,
  CustomNodeType,
  GatewaySettings,
  ViewMode,
  WorkspaceAsset
} from '../types/workbench'
import type {
  AgentProgressEvent,
  InpaintBlendMode,
  InpaintTaskMode,
  LoadSampleVillaResult,
  LocalAsset,
  ProjectSession,
  ProjectSnapshot,
  SkillSummary
} from '../../../shared/bridgeApi'
import type { RenderBundleRef, SceneRef } from '../../../shared/sceneContract'
import { checkTypedConnection } from '../utils/portRegistry'

export interface ToastItem {
  id: string
  kind: 'success' | 'info' | 'warning' | 'error'
  title: string
  detail?: string
}

let unsubscribeAgentProgress: (() => void) | null = null
const toastTimers = new Map<string, ReturnType<typeof setTimeout>>()
let toastSeq = 0

function clearToastTimer(id: string): void {
  const timer = toastTimers.get(id)
  if (timer !== undefined) {
    clearTimeout(timer)
    toastTimers.delete(id)
  }
}

const INITIAL_NODES: Node[] = [
  {
    id: 'node-input-1',
    type: 'imageInput',
    position: { x: 60, y: 120 },
    data: {
      label: '平面图 / 白模输入',
      title: '四层别墅首层平面图.png',
      annotations: ['客餐厅通厅', '落地窗采光', '红箭头人视角'],
      previewUrl: ''
    }
  },
  {
    id: 'node-3d-1',
    type: 'preview3d',
    position: { x: 400, y: 80 },
    data: {
      label: '3D 预览轻建模',
      wallHeight: 2800,
      rooms: ['客厅', '餐厅', '开放厨房'],
      boxes: ['双人沙发', '岛台', '电视背景墙']
    }
  },
  {
    id: 'node-ai-1',
    type: 'aiGenerate',
    position: { x: 770, y: 90 },
    data: {
      label: 'AI 绘图渲染',
      model: 'Nano Banana 2 / GPT Image',
      ratio: '16:9',
      resolution: '2K',
      count: 4,
      prompt: '现代东方静谧大宅，胡桃木饰面与微水泥，自然天光，高纹理质感，无文字人物',
      outputs: []
    }
  },
  {
    id: 'node-relight-1',
    type: 'relight',
    position: { x: 770, y: 460 },
    data: {
      label: '球形重打光',
      azimuth: 45,
      elevation: 35,
      preset: '午后暖阳 3500K'
    }
  },
  {
    id: 'node-storyboard-1',
    type: 'storyboard',
    position: { x: 1170, y: 140 },
    data: {
      label: '分镜板 · 剪映成片',
      gridMode: '3x3',
      videoModel: 'Veo 3.1 / Seedance 2.0',
      includeHuman: true
    }
  }
]

const INITIAL_EDGES: Edge[] = [
  { id: 'e-1', source: 'node-input-1', sourceHandle: 'out:planAsset', target: 'node-3d-1', targetHandle: 'in:planAsset', animated: true },
  { id: 'e-2', source: 'node-3d-1', sourceHandle: 'out:renderBundle', target: 'node-ai-1', targetHandle: 'in:renderBundle', animated: true },
  { id: 'e-3', source: 'node-ai-1', sourceHandle: 'out:renderBundle', target: 'node-storyboard-1', targetHandle: 'in:renderBundle', animated: true }
]

interface WorkbenchState {
  projectName: string
  projectDir: string
  projectSession: ProjectSession | null
  canvasFields: Record<string, unknown>
  scenes: SceneRef[]
  renderBundles: Array<{ ref: RenderBundleRef; status: 'current' | 'stale' }>
  connectionError: string | null
  activeStudioNodeId: string | null
  viewMode: ViewMode
  settingsOpen: boolean
  gatewayConfig: GatewaySettings
  assets: WorkspaceAsset[]
  messages: AgentMessage[]
  skills: SkillSummary[]
  selectedSkillId: string
  activeTaskId: string | null
  liveProgressEvents: AgentProgressEvent[]
  isRunningAgent: boolean
  pendingCodePrompt: string
  nodes: Node[]
  edges: Edge[]

  /** 项目级风格圣经锁定 ID（为全屋多图与局部重绘注入统一材质与光影 DNA） */
  activeStyleBibleId: string | null
  /** 局部画笔重绘 / 换灯换材工作室状态 */
  inpaintModal: {
    open: boolean
    imageUrl?: string
    title?: string
    initialPrompt?: string
    initialFixtureId?: string
    initialMaterialId?: string
    initialRefItemUrl?: string
    initialRefItemName?: string
    initialTaskMode?: InpaintTaskMode
    initialBlendMode?: InpaintBlendMode
  }
  /** 全屏审图灯箱 + 拉杆对比 + 钉点批注状态 */
  compareLightbox: {
    open: boolean
    primaryUrl?: string
    primaryTitle?: string
    primaryAssetId?: string
    secondaryUrl?: string
    secondaryTitle?: string
    mode?: 'inspect' | 'compare'
  }
  /** 成果审图状态标记（初稿 / 候选 / 定稿） */
  assetStatuses: Record<string, 'draft' | 'candidate' | 'approved'>
  /** 全局浮动 Toast 通知栈 */
  toasts: ToastItem[]

  pushToast: (toast: Omit<ToastItem, 'id'>, durationMs?: number) => void
  dismissToast: (id: string) => void
  loadSampleVillaProject: () => Promise<LoadSampleVillaResult | null>

  setActiveStyleBibleId: (id: string | null) => void
  openInpaintStudio: (payload?: {
    imageUrl?: string
    title?: string
    initialPrompt?: string
    initialFixtureId?: string
    initialMaterialId?: string
    initialRefItemUrl?: string
    initialRefItemName?: string
    initialTaskMode?: InpaintTaskMode
    initialBlendMode?: InpaintBlendMode
  }) => void
  closeInpaintStudio: () => void
  openCompareLightbox: (payload?: {
    primaryUrl?: string
    primaryTitle?: string
    primaryAssetId?: string
    secondaryUrl?: string
    secondaryTitle?: string
    mode?: 'inspect' | 'compare'
  }) => void
  closeCompareLightbox: () => void
  setAssetStatus: (assetId: string, status: 'draft' | 'candidate' | 'approved') => void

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

  onNodesChange: OnNodesChange
  onEdgesChange: OnEdgesChange
  onConnect: OnConnect
  addNodeAt: (type: CustomNodeType, position: { x: number; y: number }) => void
  updateNodeData: (nodeId: string, patch: Record<string, unknown>) => void
  saveCanvasToDisk: () => Promise<void>
}

const DEFAULT_GATEWAY: GatewaySettings = {
  mode: 'mock',
  gptPoolEndpoint: 'http://127.0.0.1:3425/v1',
  gptPoolKeysCount: 0,
  deepseekHarnessEndpoint: 'http://127.0.0.1:8081/v1',
  deepseekModel: 'deepseek-reasoner',
  imageProvider: 'gpt-image / nano-banana-2 (可插拔)',
  videoProvider: 'veo-3.1 / seedance-2.0 (可插拔)',
  comfyuiEndpoint: 'http://127.0.0.1:8188',
  blenderMcpEndpoint: 'tcp://127.0.0.1:9876',
  jianyingDraftDir: '~/Movies/JianyingPro/User Data/Projects/com.lveditor.draft'
}

function mapLocalAsset(asset: LocalAsset): WorkspaceAsset {
  return { ...asset, source: 'local' }
}

function restoreProject(snapshot: ProjectSnapshot, useStarterCanvas = false) {
  const { project, canvas } = snapshot
  const assets = snapshot.assets.map(mapLocalAsset)
  const saved = canvas && typeof canvas === 'object' && !Array.isArray(canvas)
    ? (canvas as Record<string, unknown>)
    : {}
  const { nodes, edges, ...canvasFields } = saved
  const previews = new Map(assets.map((asset) => [asset.id, asset.previewUrl]))
  const restoredNodes = Array.isArray(nodes)
    ? (nodes as Node[]).map((node) => {
        const assetId = node.data?.assetId
        const previewUrl = typeof assetId === 'string' ? previews.get(assetId) : undefined
        return previewUrl && !('previewUrl' in node.data)
          ? { ...node, data: { ...node.data, previewUrl } }
          : node
      })
    : useStarterCanvas && canvas === null ? INITIAL_NODES : []
  return {
    projectName: project.projectName,
    projectDir: project.projectDir,
    projectSession: { projectId: project.projectId, sessionId: project.sessionId },
    canvasFields,
    scenes: snapshot.scenes ?? [],
    renderBundles: snapshot.renderBundles ?? [],
    connectionError: null,
    activeStudioNodeId: null,
    inpaintModal: { open: false },
    compareLightbox: { open: false },
    activeTaskId: null,
    liveProgressEvents: [],
    assets,
    nodes: restoredNodes,
    edges: Array.isArray(edges) ? edges as Edge[] : useStarterCanvas && canvas === null ? INITIAL_EDGES : [],
    messages: [],
    isRunningAgent: false,
    pendingCodePrompt: ''
  }
}

export const useWorkbenchStore = create<WorkbenchState>((set, get) => ({
  projectName: 'DefaultProject',
  projectDir: '~/Documents/DesignWorkbench/DefaultProject',
  projectSession: null,
  canvasFields: {},
  scenes: [],
  renderBundles: [],
  connectionError: null,
  activeStudioNodeId: null,
  viewMode: 'split',
  settingsOpen: false,
  gatewayConfig: DEFAULT_GATEWAY,
  assets: [
    {
      id: 'demo-fp-1',
      name: '别墅首层CAD平面图.png',
      category: 'floorplans',
      source: 'local',
      createdAt: new Date().toISOString()
    },
    {
      id: 'demo-3d-1',
      name: 'villa_main_block.blend',
      category: 'models3d',
      source: 'code',
      createdAt: new Date().toISOString()
    }
  ],
  messages: [],
  skills: [],
  selectedSkillId: '',
  activeTaskId: null,
  liveProgressEvents: [],
  isRunningAgent: false,
  pendingCodePrompt: '',
  nodes: INITIAL_NODES,
  edges: INITIAL_EDGES,

  activeStyleBibleId: (() => {
    try {
      return localStorage.getItem('dw_style_bible_id') || null
    } catch {
      return null
    }
  })(),
  inpaintModal: { open: false },
  compareLightbox: { open: false },
  assetStatuses: (() => {
    try {
      const raw = localStorage.getItem('dw_asset_statuses')
      return raw ? (JSON.parse(raw) as Record<string, 'draft' | 'candidate' | 'approved'>) : {}
    } catch {
      return {}
    }
  })(),
  toasts: [],

  pushToast: (toast, durationMs = 3400) => {
    const id = `toast_${Date.now()}_${++toastSeq}`
    const item: ToastItem = { ...toast, id }
    set((s) => {
      const next = [...s.toasts, item]
      if (next.length > 4) {
        const overflow = next.slice(0, next.length - 4)
        for (const evicted of overflow) {
          clearToastTimer(evicted.id)
        }
        return { toasts: next.slice(next.length - 4) }
      }
      return { toasts: next }
    })
    if (durationMs > 0 && Number.isFinite(durationMs)) {
      const timer = setTimeout(() => {
        toastTimers.delete(id)
        get().dismissToast(id)
      }, durationMs)
      toastTimers.set(id, timer)
    }
  },

  dismissToast: (id) => {
    clearToastTimer(id)
    set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) }))
  },

  loadSampleVillaProject: async () => {
    const { projectSession, pushToast } = get()
    if (!window.workbenchApi?.workspace?.loadSampleVillaProject || !projectSession) {
      pushToast({
        kind: 'warning',
        title: '请在桌面端工作区中载入示例别墅全案',
        detail: '当前处于浏览器预览模式或尚未初始化本地项目会话。'
      })
      return null
    }
    try {
      const res = await window.workbenchApi.workspace.loadSampleVillaProject(projectSession)
      if (get().projectSession !== projectSession) return null
      await get().refreshProjectSnapshot()
      if (get().projectSession !== projectSession) return null
      if (!get().activeStyleBibleId) {
        const defaultBibleId = STYLE_BIBLE_PRESETS[0]?.id ?? 'bible-italian-hk-luxury'
        get().setActiveStyleBibleId(defaultBibleId)
      }
      if (res.importedCount > 0) {
        get().pushToast({
          kind: 'success',
          title: `已载入 ${res.importedCount} 张示例别墅全案实景图`,
          detail: '已同步至资产树与成果库，可即刻体验局部重绘、拉杆对比与全案交付'
        })
      } else {
        get().pushToast({
          kind: 'success',
          title: '示例别墅实景图已在当前项目中就绪',
          detail: `当前项目共 ${res.totalAssets} 项资产，可直接审图、重绘或导出交付包`
        })
      }
      return res
    } catch (err) {
      get().pushToast({
        kind: 'error',
        title: '载入示例别墅全案失败',
        detail: err instanceof Error ? err.message : String(err)
      })
      return null
    }
  },

  setActiveStyleBibleId: (id) => {
    try {
      if (id) localStorage.setItem('dw_style_bible_id', id)
      else localStorage.removeItem('dw_style_bible_id')
    } catch {
      // ignore storage errors
    }
    set({ activeStyleBibleId: id })
  },

  openInpaintStudio: (payload) =>
    set({
      inpaintModal: {
        open: true,
        imageUrl: payload?.imageUrl,
        title: payload?.title,
        initialPrompt: payload?.initialPrompt,
        initialFixtureId: payload?.initialFixtureId,
        initialMaterialId: payload?.initialMaterialId,
        initialRefItemUrl: payload?.initialRefItemUrl,
        initialRefItemName: payload?.initialRefItemName,
        initialTaskMode: payload?.initialTaskMode,
        initialBlendMode: payload?.initialBlendMode
      }
    }),

  closeInpaintStudio: () => set({ inpaintModal: { open: false } }),

  openCompareLightbox: (payload) =>
    set({
      compareLightbox: {
        open: true,
        primaryUrl: payload?.primaryUrl,
        primaryTitle: payload?.primaryTitle,
        primaryAssetId: payload?.primaryAssetId,
        secondaryUrl: payload?.secondaryUrl,
        secondaryTitle: payload?.secondaryTitle,
        mode: payload?.mode || (payload?.secondaryUrl ? 'compare' : 'inspect')
      }
    }),

  closeCompareLightbox: () => set({ compareLightbox: { open: false } }),

  setAssetStatus: (assetId, status) => {
    set((s) => {
      const next = { ...s.assetStatuses, [assetId]: status }
      try {
        localStorage.setItem('dw_asset_statuses', JSON.stringify(next))
      } catch {
        // ignore storage errors
      }
      return { assetStatuses: next }
    })
  },

  initWorkspace: async () => {
    if (!window.workbenchApi) return
    const [snapshot, cfg, skills] = await Promise.all([
      window.workbenchApi.workspace.getSnapshot(),
      window.workbenchApi.gateway.getConfig(),
      window.workbenchApi.gateway.listSkills()
    ])
    if (unsubscribeAgentProgress) {
      unsubscribeAgentProgress()
      unsubscribeAgentProgress = null
    }
    unsubscribeAgentProgress = window.workbenchApi.gateway.onAgentProgress((event) => {
      const state = get()
      if (state.projectSession && event.sessionId !== state.projectSession.sessionId) return
      if (state.activeTaskId && event.taskId !== state.activeTaskId) return
      set((s) => ({ liveProgressEvents: [...s.liveProgressEvents, event] }))
    })
    if (!get().projectSession) {
      set({ ...restoreProject(snapshot, true), gatewayConfig: cfg, skills })
    }
  },

  refreshProjectSnapshot: async () => {
    if (!window.workbenchApi) return
    const { projectSession } = get()
    if (!projectSession) return
    const snapshot = await window.workbenchApi.workspace.getSnapshot(projectSession)
    if (get().projectSession === projectSession) {
      set((state) => {
        const diskAssets = snapshot.assets.map(mapLocalAsset)
        const diskIds = new Set(diskAssets.map((a) => a.id))
        const diskUrls = new Set(diskAssets.map((a) => a.previewUrl).filter(Boolean))
        const preservedCodeAssets = state.assets.filter(
          (a) =>
            a.source === 'code' &&
            !diskIds.has(a.id) &&
            (!a.previewUrl || !diskUrls.has(a.previewUrl))
        )
        return {
          scenes: snapshot.scenes ?? [],
          renderBundles: snapshot.renderBundles ?? [],
          assets: [...preservedCodeAssets, ...diskAssets]
        }
      })
    }
  },

  openStudio3D: (nodeId) => set({ activeStudioNodeId: nodeId }),
  closeStudio3D: () => set({ activeStudioNodeId: null }),

  buildSceneFromNaturalLanguage: async (prompt) => {
    const trimmed = prompt.trim()
    if (!trimmed) return
    const { projectSession } = get()
    const userMsg: AgentMessage = {
      id: `m_nl_u_${Date.now()}`,
      role: 'user',
      content: `【一句话建 3D 户型】${trimmed}`,
      createdAt: new Date().toLocaleTimeString()
    }
    set((s) => ({
      messages: [...s.messages, userMsg],
      pendingCodePrompt: ''
    }))

    try {
      let sceneRef: SceneRef | undefined
      let summary = ''
      let wallHeight = 2800
      let boxes: string[] = []

      if (window.workbenchApi?.workspace && projectSession) {
        const res = await window.workbenchApi.workspace.generateSceneFromPrompt(trimmed, projectSession)
        if (get().projectSession !== projectSession) return
        sceneRef = res.sceneRef
        summary = res.summary
        wallHeight = res.specs.heightMm
        boxes = res.specs.furnitureNames
        await get().refreshProjectSnapshot()
        if (get().projectSession !== projectSession) return
      } else {
        const built = generateFloorplanFromPrompt(trimmed)
        sceneRef = {
          projectId: projectSession?.projectId ?? 'local_demo',
          sceneId: built.scene.sceneId,
          sceneRevision: built.scene.revision
        }
        summary = built.summary
        wallHeight = built.specs.heightMm
        boxes = built.specs.furnitureNames
      }

      if (get().projectSession !== projectSession) return
      const latestNodes = get().nodes
      // 复用已有 3D 预览节点或新建一个，自动绑定 sceneRef 并直接打开 3D 工作室
      const existing3d = latestNodes.find((n) => n.type === 'preview3d')
      let targetNodeId = existing3d?.id
      if (existing3d) {
        get().updateNodeData(existing3d.id, {
          sceneRef,
          wallHeight,
          boxes
        })
      } else {
        targetNodeId = `node_3d_${Date.now()}`
        const newNode: Node = {
          id: targetNodeId,
          type: 'preview3d',
          position: { x: 420, y: 180 },
          data: {
            label: '3D 轻建模工作室',
            sceneRef,
            wallHeight,
            boxes
          }
        }
        set((s) => ({ nodes: [...s.nodes, newNode] }))
      }

      const aiMsg: AgentMessage = {
        id: `m_nl_a_${Date.now()}`,
        role: 'assistant',
        content: `${summary} 已同步写入画布 3D 节点并自动打开单实例 3D 轻建模工作室（支持 WASD 漫游、一键截图出效果图、4 张国标 CAD 与 SU/D5/Blender 导出）。`,
        loadedSkills: ['nl-to-3d-mcp'],
        steps: [
          '解析自然语言尺寸、层高、功能分区与家具清单',
          '生成共享 L/T 接头顶点的闭合毫米 FloorplanSceneIR',
          `原子保存场景 ${sceneRef.sceneId}@r${sceneRef.sceneRevision} 并绑定至画布 3D 节点`
        ],
        createdAt: new Date().toLocaleTimeString()
      }
      set((s) => ({
        messages: [...s.messages, aiMsg],
        activeStudioNodeId: targetNodeId ?? null
      }))
    } catch (err) {
      if (get().projectSession !== projectSession) return
      const errMsg: AgentMessage = {
        id: `m_nl_e_${Date.now()}`,
        role: 'assistant',
        content: `一句话建 3D 户型失败：${err instanceof Error ? err.message : String(err)}`,
        createdAt: new Date().toLocaleTimeString()
      }
      set((s) => ({ messages: [...s.messages, errMsg] }))
    }
  },

  setViewMode: (viewMode) => set({ viewMode }),
  setSettingsOpen: (settingsOpen) => set({ settingsOpen }),
  setSelectedSkillId: (selectedSkillId) => set({ selectedSkillId }),
  clearConnectionError: () => set({ connectionError: null }),

  selectProjectDir: async () => {
    if (!window.workbenchApi) return
    const snapshot = await window.workbenchApi.workspace.selectProjectDir()
    if (snapshot && snapshot.project.sessionId > (get().projectSession?.sessionId ?? 0)) {
      set(restoreProject(snapshot))
    }
  },

  openProjectFolder: async () => {
    if (!window.workbenchApi) return
    await window.workbenchApi.workspace.openFolder()
  },

  importLocalAssets: async (category) => {
    if (!window.workbenchApi) return
    const { projectSession } = get()
    if (!projectSession) return
    try {
      const imported = await window.workbenchApi.workspace.importImage(category, projectSession)
      if (imported.length && get().projectSession === projectSession) {
        set((state) => ({ assets: [...imported.map(mapLocalAsset), ...state.assets] }))
      }
    } catch (error) {
      if (get().projectSession === projectSession) throw error
    }
  },

  updateGatewayConfig: async (partial) => {
    if (window.workbenchApi) {
      const updated = await window.workbenchApi.gateway.updateConfig(partial)
      set({ gatewayConfig: updated })
    } else {
      set((s) => ({ gatewayConfig: { ...s.gatewayConfig, ...partial } }))
    }
  },

  setPendingCodePrompt: (pendingCodePrompt) => set({ pendingCodePrompt }),

  sendCodePrompt: async (prompt, skill) => {
    const trimmed = prompt.trim()
    if (!trimmed) return
    const { projectSession, selectedSkillId, activeStyleBibleId } = get()
    if (window.workbenchApi && !projectSession) return
    const activeBible = activeStyleBibleId
      ? STYLE_BIBLE_PRESETS.find((b) => b.id === activeStyleBibleId)
      : undefined
    const effectivePrompt = activeBible
      ? `${trimmed}\n\n[已锁定项目风格圣经 · ${activeBible.nameZh}] 主木饰面：${activeBible.primaryWood}；主石材：${activeBible.primaryStone}；金属：${activeBible.metalAccent}；灯光：${activeBible.lightingKelvin}；禁忌：${activeBible.forbidden}。`
      : trimmed
    const taskId = `task_${Date.now().toString(36)}`
    const effectiveSkill = skill || selectedSkillId || undefined
    const userMsg: AgentMessage = {
      id: `msg_u_${Date.now()}`,
      role: 'user',
      content: trimmed,
      skill: effectiveSkill,
      createdAt: new Date().toISOString()
    }
    set((s) => ({
      messages: [...s.messages, userMsg],
      isRunningAgent: true,
      activeTaskId: taskId,
      liveProgressEvents: [],
      pendingCodePrompt: '',
      viewMode: s.viewMode === 'canvas' ? 'split' : s.viewMode
    }))

    try {
      const res = window.workbenchApi
        ? await window.workbenchApi.gateway.runAgentTask({
            taskId,
            prompt: effectivePrompt,
            skill: effectiveSkill,
            session: projectSession ?? undefined
          })
        : {
            taskId,
            status: 'completed',
            provider: 'Browser Fallback Mock',
            loadedSkills: ['interior-design-director', 'consistency-qa-loop'],
            steps: ['[Mock] 正在解析户型图并生成多角度一致效果图...'],
            summary: `已完成「${trimmed}」模拟出图。`,
            qaReport: { passed: true, retries: 0, checks: [] },
            simulationStatus: 'simulated' as const,
            images: []
          }

      if (get().projectSession !== projectSession) return
      const assistantMsg: AgentMessage = {
        id: `msg_a_${Date.now()}`,
        role: 'assistant',
        content: res.summary,
        loadedSkills: res.loadedSkills,
        steps: res.steps,
        qaReport: res.qaReport,
        simulationStatus: res.simulationStatus,
        images: res.images,
        createdAt: new Date().toISOString()
      }

      const newAssets: WorkspaceAsset[] = (res.images || []).map((img) => ({
        id: img.id,
        name: `${img.title}.png`,
        category: 'renders',
        previewUrl: img.url,
        source: 'code',
        createdAt: new Date().toISOString()
      }))

      set((s) => ({
        messages: [...s.messages, assistantMsg],
        assets: [...newAssets, ...s.assets],
        isRunningAgent: false,
        activeTaskId: null
      }))
    } catch (err) {
      if (get().projectSession === projectSession) {
        const errMsg = err instanceof Error ? err.message : String(err)
        set((s) => ({
          messages: [
            ...s.messages,
            {
              id: `msg_err_${Date.now()}`,
              role: 'assistant',
              content: `任务已中止或执行失败：${errMsg}`,
              createdAt: new Date().toISOString()
            }
          ],
          isRunningAgent: false,
          activeTaskId: null
        }))
      }
    }
  },

  cancelActiveAgentTask: async () => {
    const { activeTaskId } = get()
    if (!activeTaskId || !window.workbenchApi) return
    await window.workbenchApi.gateway.cancelAgentTask(activeTaskId)
  },

  syncImageToCanvas: (image) => {
    const { assets, nodes, viewMode } = get()
    const localAsset = assets.find((asset) =>
      asset.source === 'local' && asset.id === image.id && asset.previewUrl === image.url)
    const offset = (nodes.length % 5) * 40
    const newNode: Node = {
      id: `synced_${Date.now()}`,
      type: 'imageInput',
      position: { x: 260 + offset, y: 360 + offset },
      data: {
        label: localAsset ? '平面图 / 白模输入' : '来自 Code 模式',
        title: image.title,
        previewUrl: image.url,
        ...(localAsset ? { assetId: localAsset.id } : {}),
        ...(localAsset?.planAssetRef ? { planAssetRef: localAsset.planAssetRef } : {}),
        annotations: ['可局部改光影', '可替换单品家具']
      }
    }
    set({
      nodes: [...nodes, newNode],
      viewMode: viewMode === 'code' ? 'split' : viewMode
    })
  },

  syncAllImagesToCanvas: (images) => {
    const { nodes, viewMode } = get()
    const base = Date.now()
    const created: Node[] = images.map((img, idx) => ({
      id: `synced_${base}_${idx}`,
      type: 'imageInput',
      position: { x: 220 + (idx % 2) * 310, y: 340 + Math.floor(idx / 2) * 260 },
      data: {
        label: '来自 Code 批量出图',
        title: img.title,
        previewUrl: img.url,
        annotations: ['已通过 QA 一致性复检']
      }
    }))
    set({
      nodes: [...nodes, ...created],
      viewMode: viewMode === 'code' ? 'split' : viewMode
    })
  },

  bindPlanAssetToNode: (nodeId, assetId) => {
    const asset = get().assets.find((a) => a.id === assetId)
    if (!asset) return
    set((state) => ({
      nodes: state.nodes.map((n) =>
        n.id === nodeId
          ? {
              ...n,
              data: {
                ...n.data,
                title: asset.name,
                assetId: asset.id,
                previewUrl: asset.previewUrl ?? n.data.previewUrl ?? '',
                ...(asset.planAssetRef ? { planAssetRef: asset.planAssetRef } : {})
              }
            }
          : n
      )
    }))
  },

  sendNodeToCode: (label, previewUrl) => {
    const { viewMode } = get()
    set({
      pendingCodePrompt: `引用画布精修结果「${label}」，请保持全屋材质与光影一致，继续生成统一人物漫游分镜与汇报 PPT 网页。${previewUrl ? '' : ''}`,
      viewMode: viewMode === 'canvas' ? 'split' : viewMode
    })
  },

  onNodesChange: (changes) =>
    set((state) => ({ nodes: applyNodeChanges(changes, state.nodes) })),

  onEdgesChange: (changes) =>
    set((state) => ({ edges: applyEdgeChanges(changes, state.edges) })),

  onConnect: (connection: Connection) => {
    const verdict = checkTypedConnection(connection, get().nodes)
    if (!verdict.ok) {
      set({ connectionError: verdict.reason })
      setTimeout(() => {
        if (get().connectionError === verdict.reason) {
          set({ connectionError: null })
        }
      }, 3600)
      return
    }
    set((state) => ({
      connectionError: null,
      edges: addEdge({ ...connection, animated: true }, state.edges)
    }))
  },

  addNodeAt: (type, position) => {
    const id = `node_${type}_${Date.now()}`
    const templates: Record<CustomNodeType, Record<string, unknown>> = {
      imageInput: {
        label: '图片输入',
        title: '拖拽上传平面图 / 参考图',
        annotations: [],
        previewUrl: ''
      },
      aiGenerate: {
        label: 'AI 绘图渲染',
        model: 'Nano Banana 2 / GPT Image',
        ratio: '16:9',
        resolution: '2K',
        count: 4,
        prompt: '',
        outputs: []
      },
      preview3d: {
        label: '3D 预览轻建模',
        wallHeight: 2800,
        rooms: ['主空间'],
        boxes: ['双人沙发', '茶几']
      },
      relight: {
        label: '球形重打光',
        azimuth: 45,
        elevation: 35,
        preset: '自然天光 4500K'
      },
      camera: {
        label: 'AI 摄像机视角',
        yaw: 15,
        pitch: 0,
        lens: '24mm 广角'
      },
      storyboard: {
        label: '分镜板 · 剪映成片',
        gridMode: '3x3',
        videoModel: 'Veo 3.1 / Seedance 2.0',
        includeHuman: true
      },
      skillPipeline: {
        label: '平面转立面 5步Skill',
        currentStep: 1
      }
    }

    const newNode: Node = {
      id,
      type,
      position,
      data: templates[type]
    }
    set((s) => ({ nodes: [...s.nodes, newNode] }))
  },

  updateNodeData: (nodeId, patch) =>
    set((state) => ({
      nodes: state.nodes.map((n) =>
        n.id === nodeId ? { ...n, data: { ...n.data, ...patch } } : n
      )
    })),

  saveCanvasToDisk: async () => {
    if (!window.workbenchApi) return
    const { nodes, edges, canvasFields, projectSession } = get()
    if (!projectSession) return
    await window.workbenchApi.workspace.saveCanvas({ ...canvasFields, nodes, edges }, projectSession)
  }
}))
