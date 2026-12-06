export interface StudioBrandProfile {
  studioName: string; tagline: string; leadDesigner: string; contactPhone: string; wechatId: string
  logoDataUrl?: string; qrCodeDataUrl?: string; defaultTheme: 'obsidian' | 'ivory'
}

export type BudgetTradeoffCategory = '地面' | '木作定制' | '五金卫浴' | '暖通设备' | '智能灯光' | '软装石材'
export interface BudgetTradeoffItem {
  id: string; category: BudgetTradeoffCategory; title: string; baselineSpec: string
  downgradeSpec: string; deltaCny: number; applied: boolean; note?: string
}

export type SiteSurveyCategory = 'electrical' | 'plumbing' | 'beam' | 'structural' | 'hvac' | 'window'
export interface SiteSurveyPin {
  id: string; code: string; category: SiteSurveyCategory; room: string; xPct: number; yPct: number
  netHeightMm?: number; beamHeightMm?: number; note: string; photoDataUrl?: string; createdAt: string
}

export interface BatchRoomRenderItem {
  id: string; roomName: string; angleLabel: string; prompt: string; selected: boolean
  status: 'idle' | 'running' | 'succeeded' | 'failed'; previewUrl?: string; error?: string
}

export interface ClientReviewPinFeedback { xPct: number; yPct: number; note: string }
export interface ClientReviewImageFeedback {
  index: number; title: string; status: 'approved' | 'revise' | 'pending'; comment?: string; pins: ClientReviewPinFeedback[]
}
export interface ClientReviewReceipt {
  version: 1; projectTitle: string; reviewerName?: string; submittedAt: string
  overallNote?: string; items: ClientReviewImageFeedback[]
}

export const DEFAULT_STUDIO_BRAND: StudioBrandProfile = {
  studioName: '造境设计事务所', tagline: 'QUIET IS NOT EMPTY · 全案空间设计与落地交付',
  leadDesigner: '主案设计师', contactPhone: '', wechatId: '', defaultTheme: 'obsidian'
}

export const SITE_SURVEY_CATEGORY_LABELS: Record<SiteSurveyCategory, string> = {
  electrical: '强弱电箱', plumbing: '给排水立管', beam: '梁底/顶面标高',
  structural: '承重墙/柱', hvac: '空调/新风孔位', window: '门窗洞口尺寸'
}
