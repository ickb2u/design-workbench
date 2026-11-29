import type {
  AgentQaReport,
  AssetCategory as SharedAssetCategory,
  GatewayConfig
} from '../../../shared/bridgeApi'
import type { PlanAssetRef } from '../../../shared/sceneContract'

export type ViewMode = 'code' | 'canvas' | 'split'

export type AssetCategory = SharedAssetCategory

export interface WorkspaceAsset {
  id: string
  name: string
  category: AssetCategory
  filePath?: string
  previewUrl?: string
  planAssetRef?: PlanAssetRef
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
  qaReport?: AgentQaReport
  simulationStatus?: 'simulated' | 'live'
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

export type GatewaySettings = GatewayConfig
