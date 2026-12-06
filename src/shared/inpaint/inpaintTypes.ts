import type { LocalAsset } from '../bridgeApi'

export type InpaintEngineProvider = 'gflow-nano2' | 'magpie-gpt-image'
export type InpaintBlendMode = 'strict-lock' | 'light-blend' | 'full-relight'
export type InpaintTaskMode = 'fixture-swap' | 'material-swap' | 'remove-object' | 'add-item' | 'free-edit'
export type InpaintZoneId = 'A' | 'B' | 'C'

export interface InpaintZoneInstruction {
  zone: InpaintZoneId; colorName: 'red' | 'blue' | 'green'; labelZh: string
  prompt: string; promptEnHint?: string; targetTag?: string
}

export interface InpaintRegionRequest {
  sourceImageUrl: string; maskDataUrl: string; highlightOverlayDataUrl: string
  referenceItemImageUrl?: string; prompt: string; promptEnHint?: string
  zoneInstructions?: InpaintZoneInstruction[]; mode: InpaintTaskMode; blendMode: InpaintBlendMode
  provider: InpaintEngineProvider; gflowProfile?: string; styleBiblePrompt?: string; title?: string
}

export interface InpaintRegionResult {
  id: string; title: string; outputPath: string; previewUrl: string; rawAiPreviewUrl?: string
  asset: LocalAsset; elapsedSec: number; providerUsed: string; blendMode: InpaintBlendMode
}
