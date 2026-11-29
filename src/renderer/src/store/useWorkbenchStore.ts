import { create } from 'zustand'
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
  { id: 'e-1', source: 'node-input-1', target: 'node-3d-1', animated: true },
  { id: 'e-2', source: 'node-3d-1', target: 'node-ai-1', animated: true },
  { id: 'e-3', source: 'node-ai-1', target: 'node-storyboard-1', animated: true }
]

interface WorkbenchState {
  projectName: string
  projectDir: string
  viewMode: ViewMode
  settingsOpen: boolean
  gatewayConfig: GatewaySettings
  assets: WorkspaceAsset[]
  messages: AgentMessage[]
  isRunningAgent: boolean
  pendingCodePrompt: string
  nodes: Node[]
  edges: Edge[]

  initWorkspace: () => Promise<void>
  setViewMode: (mode: ViewMode) => void
  setSettingsOpen: (open: boolean) => void
  selectProjectDir: () => Promise<void>
  openProjectFolder: () => Promise<void>
  importLocalAssets: (category: AssetCategory) => Promise<void>
  updateGatewayConfig: (partial: Partial<GatewaySettings>) => Promise<void>

  setPendingCodePrompt: (text: string) => void
  sendCodePrompt: (prompt: string, skill?: string) => Promise<void>
  syncImageToCanvas: (image: { id: string; title: string; url: string }) => void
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
  gptPoolEndpoint: 'http://127.0.0.1:8080/v1',
  gptPoolKeysCount: 0,
  deepseekHarnessEndpoint: 'http://127.0.0.1:8081/v1',
  deepseekModel: 'deepseek-reasoner',
  imageProvider: 'gpt-image / nano-banana-2 (可插拔)',
  videoProvider: 'veo-3.1 / seedance-2.0 (可插拔)',
  comfyuiEndpoint: 'http://127.0.0.1:8188',
  blenderMcpEndpoint: 'tcp://127.0.0.1:9876',
  jianyingDraftDir: '~/Movies/JianyingPro/User Data/Projects/com.lveditor.draft'
}

export const useWorkbenchStore = create<WorkbenchState>((set, get) => ({
  projectName: 'DefaultProject',
  projectDir: '~/Documents/DesignWorkbench/DefaultProject',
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
  isRunningAgent: false,
  pendingCodePrompt: '',
  nodes: INITIAL_NODES,
  edges: INITIAL_EDGES,

  initWorkspace: async () => {
    if (!window.workbenchApi) return
    const info = await window.workbenchApi.workspace.getInfo()
    const cfg = (await window.workbenchApi.gateway.getConfig()) as unknown as GatewaySettings
    const saved = (await window.workbenchApi.workspace.loadCanvas()) as {
      nodes?: Node[]
      edges?: Edge[]
    } | null
    set({
      projectName: info.projectName,
      projectDir: info.projectDir,
      gatewayConfig: { ...DEFAULT_GATEWAY, ...cfg },
      ...(saved?.nodes?.length ? { nodes: saved.nodes, edges: saved.edges || [] } : {})
    })
  },

  setViewMode: (viewMode) => set({ viewMode }),
  setSettingsOpen: (settingsOpen) => set({ settingsOpen }),

  selectProjectDir: async () => {
    if (!window.workbenchApi) return
    const info = await window.workbenchApi.workspace.selectProjectDir()
    if (info) {
      set({ projectName: info.projectName, projectDir: info.projectDir })
    }
  },

  openProjectFolder: async () => {
    if (!window.workbenchApi) return
    await window.workbenchApi.workspace.openFolder()
  },

  importLocalAssets: async (category) => {
    if (!window.workbenchApi) return
    const imported = await window.workbenchApi.workspace.importImage(category)
    if (!imported.length) return
    const mapped: WorkspaceAsset[] = imported.map((item) => ({
      id: item.id,
      name: item.name,
      category: category,
      filePath: item.filePath,
      previewUrl: item.previewUrl,
      source: 'local',
      createdAt: item.createdAt
    }))
    set((state) => ({ assets: [...mapped, ...state.assets] }))
  },

  updateGatewayConfig: async (partial) => {
    if (window.workbenchApi) {
      const updated = (await window.workbenchApi.gateway.updateConfig(partial)) as unknown as GatewaySettings
      set({ gatewayConfig: updated })
    } else {
      set((s) => ({ gatewayConfig: { ...s.gatewayConfig, ...partial } }))
    }
  },

  setPendingCodePrompt: (pendingCodePrompt) => set({ pendingCodePrompt }),

  sendCodePrompt: async (prompt, skill) => {
    const trimmed = prompt.trim()
    if (!trimmed) return
    const userMsg: AgentMessage = {
      id: `msg_u_${Date.now()}`,
      role: 'user',
      content: trimmed,
      skill,
      createdAt: new Date().toISOString()
    }
    set((s) => ({
      messages: [...s.messages, userMsg],
      isRunningAgent: true,
      pendingCodePrompt: ''
    }))

    try {
      const res = window.workbenchApi
        ? await window.workbenchApi.gateway.runAgentTask({ prompt: trimmed, skill })
        : {
            status: 'completed',
            provider: 'Browser Fallback Mock',
            loadedSkills: ['interior-design-director', 'consistency-qa-loop'],
            steps: ['[Mock] 正在解析户型图并生成多角度一致效果图...'],
            summary: `已完成「${trimmed}」模拟出图。`,
            images: []
          }

      const assistantMsg: AgentMessage = {
        id: `msg_a_${Date.now()}`,
        role: 'assistant',
        content: res.summary,
        loadedSkills: res.loadedSkills,
        steps: res.steps,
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
        isRunningAgent: false
      }))
    } catch {
      set({ isRunningAgent: false })
    }
  },

  syncImageToCanvas: (image) => {
    const { nodes, viewMode } = get()
    const offset = (nodes.length % 5) * 40
    const newNode: Node = {
      id: `synced_${Date.now()}`,
      type: 'imageInput',
      position: { x: 260 + offset, y: 360 + offset },
      data: {
        label: '来自 Code 模式',
        title: image.title,
        previewUrl: image.url,
        annotations: ['可局部改光影', '可替换单品家具']
      }
    }
    set({
      nodes: [...nodes, newNode],
      viewMode: viewMode === 'code' ? 'split' : viewMode
    })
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

  onConnect: (connection: Connection) =>
    set((state) => ({
      edges: addEdge({ ...connection, animated: true }, state.edges)
    })),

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
    const { nodes, edges } = get()
    await window.workbenchApi.workspace.saveCanvas({ nodes, edges })
  }
}))
