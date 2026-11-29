export type ViewMode = 'code' | 'canvas' | 'split'

export type AssetCategory = 'floorplans' | 'models3d' | 'renders' | 'videos' | 'presentations'

export interface WorkspaceAsset {
  id: string
  name: string
  category: AssetCategory
  filePath?: string
  previewUrl?: string
  source: 'local' | 'code' | 'canvas'
  createdAt: string
}

export interface AgentMessage {
  id: string
  role: 'user' | 'assistant'
  content: string
  skill?: string
  steps?: string[]
  loadedSkills?: string[]
  images?: Array<{ id: string; title: string; url: string }>
  createdAt: string
}

export type CustomNodeType =
  | 'imageInput'
  | 'aiGenerate'
  | 'preview3d'
  | 'relight'
  | 'camera'
  | 'storyboard'
  | 'skillPipeline'

export interface GatewaySettings {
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
}
