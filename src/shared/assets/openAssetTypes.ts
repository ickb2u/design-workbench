export type OpenAssetSource = 'all' | 'ambientcg' | 'polyhaven-textures' | 'polyhaven-models' | 'polyhaven-hdris'

export interface OpenAssetItem {
  id: string
  title: string
  subtitle: string
  source: 'ambientcg' | 'polyhaven'
  kind: 'material' | 'model' | 'hdri'
  license: 'CC0-1.0'
  thumbnailUrl: string
  highResPreviewUrl: string
  sourcePageUrl: string
  categories: string[]
  tags: string[]
  promptSnippet: string
}

export interface OpenAssetSearchRequest {
  query: string
  source: OpenAssetSource
  limit?: number
}

export interface OpenAssetSearchResult {
  items: OpenAssetItem[]
  totalMatched: number
  translatedQuery: string
  fromCache?: boolean
  errors?: string[]
}

export type InspirationRoomCategory =
  | '全部'
  | '客餐厅'
  | '卧室主套'
  | '书房与儿童房'
  | '挑空影音与娱乐'
  | '厨房与主卫'
  | '室外庭院'

export interface InspirationCaseSpec {
  id: string
  title: string
  projectLabel: string
  roomCategory: Exclude<InspirationRoomCategory, '全部'>
  styleLabel: string
  styleBibleId: string
  flooringTag: string
  marbleWallTag: string
  lightingTag: string
  summary: string
  replicatePrompt: string
  fileName: string
  isCustom?: boolean
}

export interface InspirationGalleryItem extends InspirationCaseSpec {
  previewUrl: string
}

export interface SaveInspirationRequest {
  title: string
  projectLabel?: string
  roomCategory: Exclude<InspirationRoomCategory, '全部'>
  styleLabel: string
  styleBibleId?: string
  flooringTag?: string
  marbleWallTag?: string
  lightingTag?: string
  summary?: string
  imageSourceUrl: string
}
