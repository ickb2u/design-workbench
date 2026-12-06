import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertTriangle, ArrowRight, Ban, Bot, Calculator, Camera, Check, CheckCircle2, ChevronDown,
  ChevronRight, ChevronUp, ClipboardCheck, Copy, FileCheck2, FileSpreadsheet, FileText, FolderOpen,
  Info, Layers, LayoutGrid, Lightbulb, Loader2, Lock, MapPin, Palette, PenTool, Plus, Presentation,
  Printer, RefreshCw, RotateCcw, Send, ShieldAlert, ShieldCheck, SlidersHorizontal, Smartphone,
  Sparkles, Star, StopCircle, Trash2, Unlock, Upload, Wand2, Wrench, X
} from 'lucide-react'
import {
  DRAWING_CHECKLIST_ITEMS, PRE_DELIVERY_CHECKS, SAMPLE_LIGHT_FRENCH_QUESTIONNAIRE, SOP_STAGES,
  type ConceptOptionItem, type DesignBriefIR, type SopStageId
} from '../../../shared/sop/designerSopTypes'
import {
  SITE_SURVEY_CATEGORY_LABELS, type BatchRoomRenderItem, type BudgetTradeoffCategory, type SiteSurveyCategory
} from '../../../shared/sop/studioToolkitTypes'
import { buildGlobalBriefPromptGuard, generateThreeConceptOptions } from '../../../shared/sop/intakeParser'
import { canConfirmSopStage, useWorkbenchStore } from '../store/useWorkbenchStore'
import { copyTextToClipboard, readFileAsDataUrl } from '../utils/uiHelpers'
import { ModalShell } from './shared/ModalShell'

// ============================================================================
// Types, Constants & Pure Helpers
// ============================================================================

type ColorizeMode = 'colored-floorplan' | 'colored-mep' | 'colored-elevation'
type ExportKind = 'pptx' | 'excel' | 'sop-report' | 'client-questionnaire'
type BusyKey = 'docx' | 'clientForm' | 'surveyPlan' | 'pinPhoto' | 'pptx' | 'colorize' | 'excel' | 'report'

interface ColorizeResultState {
  outputPath: string; outputPreviewUrl: string; assetId?: string
  engineUsed: string; mode: ColorizeMode; elapsedMs: number
}
interface ExportFeedback { kind: ExportKind; path: string; summary: string }
interface PinDraft { category: SiteSurveyCategory; room: string; netHeight: string; beamHeight: string; note: string; photoDataUrl?: string }
interface TradeoffDraft { title: string; category: BudgetTradeoffCategory; baseline: string; downgrade: string; deltaCny: string; note: string }
interface CoDraft { reason: string; scope: string; costInput: string }

const DEFAULT_PIN_DRAFT: PinDraft = { category: 'beam', room: '', netHeight: '2850', beamHeight: '', note: '', photoDataUrl: undefined }
const DEFAULT_TRADEOFF_DRAFT: TradeoffDraft = { title: '', category: '木作定制', baseline: '', downgrade: '', deltaCny: '-10000', note: '' }
const DEFAULT_CO_DRAFT: CoDraft = { reason: '', scope: '', costInput: '' }

const BUDGET_TRADEOFF_CATEGORIES: Array<'全部' | BudgetTradeoffCategory> = ['全部', '地面', '木作定制', '五金卫浴', '暖通设备', '智能灯光', '软装石材']
const SITE_SURVEY_CATEGORIES: SiteSurveyCategory[] = ['beam', 'electrical', 'plumbing', 'structural', 'hvac', 'window']

const STAGE_STEP_SHORT_LABELS: Record<SopStageId, string> = {
  'stage1-brief': '① 需求定向', 'stage2-concept': '② 概念提案',
  'stage3-deepening': '③ 方案深化', 'stage4-delivery': '④ 工程落地'
}
const STAGE_GATE_LABELS: Record<SopStageId, string> = {
  'stage1-brief': '确认点 ①：任务书签字冻结', 'stage2-concept': '确认点 ②：方案选定冻结',
  'stage3-deepening': '确认点 ③：图纸会审与材料签字', 'stage4-delivery': '确认点 ④：竣工验收签字归档'
}
const STAGE_NEXT_MAP: Partial<Record<SopStageId, { next: SopStageId; label: string }>> = {
  'stage1-brief': { next: 'stage2-concept', label: '进入阶段二：概念三案对比' },
  'stage2-concept': { next: 'stage3-deepening', label: '进入阶段三：深化彩图与三件套' },
  'stage3-deepening': { next: 'stage4-delivery', label: '进入阶段四：工程落地与管控' }
}

const COLORIZE_MODE_META: Array<{ id: ColorizeMode; label: string; hint: string }> = [
  { id: 'colored-floorplan', label: '平面材质彩图', hint: '保留墙体尺寸与家具线稿，叠加木地板/石材/布艺俯视材质与柔光投影' },
  { id: 'colored-mep', label: '水电可视化彩图', hint: '清晰分色高亮强电/弱电/冷热水/16A 专线/厨下设备点位，方便业主直观确认' },
  { id: 'colored-elevation', label: '空间立面材质彩图', hint: '锁定立面标高与分缝尺寸，呈现护墙线条、大酒柜、石材与镜前灯带真实材质' }
]

const NINE_DIMENSION_CARDS: Array<{ key: keyof DesignBriefIR['nineDimensions']; index: string; label: string }> = [
  { key: 'budget', index: '01', label: '预算边界' }, { key: 'timeline', index: '02', label: '工期节点' },
  { key: 'decisionMaker', index: '03', label: '决策机制' }, { key: 'existingResources', index: '04', label: '现有资源' },
  { key: 'references', index: '05', label: '意向参考' }, { key: 'peopleAndTime', index: '06', label: '人群作息' },
  { key: 'circulationAndHabits', index: '07', label: '动线习惯' }, { key: 'storageAndItems', index: '08', label: '收纳物品' },
  { key: 'aestheticsAndRedlines', index: '09', label: '审美红线' }
]

const COLOR_SWATCH_MAP: Array<[RegExp, string]> = [
  [/奶白|米白|象牙白/, '#f5f0e6'], [/白/, '#f8fafc'], [/深蓝|藏蓝|海军蓝/, '#1e3a5f'], [/牛仔/, '#4a6b8a'],
  [/雾霾蓝/, '#7c98ad'], [/黑/, '#1c1917'], [/浅灰/, '#cbd5e1'], [/暖灰/, '#a8a29e'], [/灰/, '#78716c'],
  [/原木|橡木/, '#c8a27a'], [/胡桃/, '#5c4033'], [/米色|燕麦|杏/, '#dfd3c3'], [/香槟|黄铜|金/, '#d4b483'],
  [/绿/, '#3f5e4d'], [/焦糖|咖|棕/, '#8b5a3c']
]

const getColorSwatchHex = (label: string): string => COLOR_SWATCH_MAP.find(([re]) => re.test(label))?.[1] ?? '#d4b483'

const arrayBufferToBase64 = (buffer: ArrayBuffer): string => {
  const bytes = new Uint8Array(buffer)
  const chunks: string[] = []
  for (let i = 0; i < bytes.length; i += 0x8000) chunks.push(String.fromCharCode(...bytes.subarray(i, i + 0x8000)))
  return btoa(chunks.join(''))
}

async function resizeImageFileToDataUrl(file: File, maxDimension: number, jpegQuality = 0.84): Promise<string> {
  const rawDataUrl = await readFileAsDataUrl(file)
  return new Promise((resolve) => {
    const img = new Image()
    img.onload = () => {
      try {
        const w = img.naturalWidth || img.width, h = img.naturalHeight || img.height
        if (!w || !h) { resolve(rawDataUrl); return }
        const scale = Math.min(1, maxDimension / Math.max(w, h))
        const cw = Math.max(1, Math.round(w * scale)), ch = Math.max(1, Math.round(h * scale))
        const canvas = document.createElement('canvas'); canvas.width = cw; canvas.height = ch
        const ctx = canvas.getContext('2d')
        if (!ctx) { resolve(rawDataUrl); return }
        ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, cw, ch); ctx.drawImage(img, 0, 0, cw, ch)
        resolve(canvas.toDataURL('image/jpeg', jpegQuality))
      } catch { resolve(rawDataUrl) }
    }
    img.onerror = () => resolve(rawDataUrl); img.src = rawDataUrl
  })
}

const formatCnyDelta = (amount: number): string => {
  const safe = Number.isFinite(amount) ? Math.round(amount) : 0
  return safe === 0 ? '¥0' : `${safe > 0 ? '+' : '-'}¥${Math.abs(safe).toLocaleString('zh-CN')}`
}

const formatWanDelta = (amountCny: number): string => {
  const safe = Number.isFinite(amountCny) ? amountCny : 0
  if (Math.abs(safe) < 1) return '¥0'
  const sign = safe > 0 ? '+' : '-', abs = Math.abs(safe)
  if (abs >= 1000) {
    const wan = abs / 10000
    return `${sign}¥${wan >= 10 ? wan.toFixed(1) : wan.toFixed(2).replace(/0$/, '')} 万`
  }
  return `${sign}¥${Math.round(abs).toLocaleString('zh-CN')}`
}

const formatShortTimestamp = (iso?: string): string => {
  if (!iso) return ''
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso
  const p = (n: number) => String(n).padStart(2, '0')
  return `${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`
}

const parseMultilineBullets = (raw: string): string[] =>
  raw.split('\n').map((l) => l.replace(/^[\s•\-*]+/, '').trim()).filter(Boolean)

// ============================================================================
// Reusable Local UI Primitives (4-Skin Token Safe)
// ============================================================================

const CARD_STYLE: React.CSSProperties = { background: 'var(--bg-base)', border: '1px solid var(--border-default)' }
const SURFACE_STYLE: React.CSSProperties = { background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)' }
const BRASS_OUTLINE_STYLE: React.CSSProperties = { borderColor: 'var(--accent-brass-border)', color: 'var(--accent-brass)' }
const BRASS_SOFT_STYLE: React.CSSProperties = { background: 'var(--accent-brass-soft)', border: '1px solid var(--accent-brass-border)', color: 'var(--accent-brass)' }

const SectionCard: React.FC<{ className?: string; brassBorder?: boolean; children: React.ReactNode }> = ({ className = '', brassBorder, children }) => (
  <div
    className={`rounded-[14px] p-4 ${className}`}
    style={{ background: 'var(--bg-base)', border: `1px solid ${brassBorder ? 'var(--accent-brass-border)' : 'var(--border-default)'}` }}
  >{children}</div>
)

const FeedbackBanner: React.FC<{ feedback?: ExportFeedback; onReveal: (p: string) => void }> = ({ feedback, onReveal }) => {
  if (!feedback) return null
  return (
    <div className="px-3 py-2 rounded-[10px] bg-emerald-500/10 border border-emerald-500/35 flex flex-wrap items-center justify-between gap-2 text-[11px] text-emerald-700 dark:text-emerald-400">
      <div className="flex items-center gap-1.5 min-w-0">
        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
        <span className="leading-snug">{feedback.summary}</span>
      </div>
      <button type="button" onClick={() => onReveal(feedback.path)} className="px-2 py-1 rounded-[7px] bg-emerald-500/15 hover:bg-emerald-500/25 font-medium flex items-center gap-1 cursor-pointer shrink-0">
        <FolderOpen className="w-3.5 h-3.5" /><span>在访达中显示</span>
      </button>
    </div>
  )
}

const CheckBoxSquare: React.FC<{ checked: boolean; size?: 'sm' | 'md' }> = ({ checked, size = 'sm' }) => (
  <span
    className={`mt-0.5 ${size === 'md' ? 'w-[18px] h-[18px] rounded-[5px]' : 'w-4 h-4 rounded-[4px]'} shrink-0 flex items-center justify-center ${checked ? 'bg-emerald-600 text-white border border-emerald-500' : 'border'}`}
    style={checked ? undefined : { background: 'var(--bg-base)', borderColor: 'var(--border-strong)' }}
  >{checked && <Check className="w-3 h-3" />}</span>
)

const FieldRow: React.FC<{ label: React.ReactNode; labelClass?: string; labelStyle?: React.CSSProperties; className?: string; children: React.ReactNode }> = ({
  label, labelClass = 'text-[10.5px]', labelStyle = { color: 'var(--text-muted)' }, className = '', children
}) => (
  <div className={`space-y-1 ${className}`}>
    <label className={`block ${labelClass}`} style={labelStyle}>{label}</label>
    {children}
  </div>
)

const FrozenBanner: React.FC<{
  tone: 'emerald' | 'brass'; title: string; subtitle: string; actions: React.ReactNode
}> = ({ tone, title, subtitle, actions }) => (
  <div
    role="status"
    className={`rounded-[13px] px-4 py-3 flex flex-wrap items-center justify-between gap-3 ${tone === 'emerald' ? 'border border-emerald-500/40 bg-emerald-500/10' : ''}`}
    style={tone === 'brass' ? { background: 'var(--accent-brass-soft)', border: '1px solid var(--accent-brass-border)' } : undefined}
  >
    <div className="flex items-center gap-2.5 min-w-0">
      <div
        className={`w-8 h-8 rounded-[9px] shrink-0 flex items-center justify-center ${tone === 'emerald' ? 'bg-emerald-500/15 border border-emerald-500/35 text-emerald-700 dark:text-emerald-400' : ''}`}
        style={tone === 'brass' ? { background: 'var(--bg-elevated)', border: '1px solid var(--accent-brass-border)', color: 'var(--accent-brass)' } : undefined}
      ><Lock className="w-4 h-4" /></div>
      <div className="min-w-0">
        <div className={`text-[12.5px] font-semibold ${tone === 'emerald' ? 'text-emerald-700 dark:text-emerald-400' : ''}`} style={tone === 'brass' ? { color: 'var(--accent-brass)' } : undefined}>{title}</div>
        <div className="text-[11px] mt-0.5" style={{ color: 'var(--text-secondary)' }}>{subtitle}</div>
      </div>
    </div>
    <div className="flex flex-wrap items-center gap-2 shrink-0">{actions}</div>
  </div>
)

const CollapsibleCard: React.FC<{
  expanded: boolean; onToggle: () => void; toggleAriaLabel?: string
  icon: React.ReactNode; title: string; badges?: React.ReactNode; actions?: React.ReactNode; children: React.ReactNode
}> = ({ expanded, onToggle, toggleAriaLabel, icon, title, badges, actions, children }) => (
  <section className="rounded-[14px] overflow-hidden" style={CARD_STYLE}>
    <div className="px-4 py-3 flex flex-wrap items-center justify-between gap-2" style={{ background: 'var(--bg-surface)', borderBottom: expanded ? '1px solid var(--border-subtle)' : 'none' }}>
      <button type="button" onClick={onToggle} className="flex flex-wrap items-center gap-2 text-left cursor-pointer">
        {icon}
        <h3 className="text-[13px] font-semibold">{title}</h3>
        {badges}
      </button>
      <div className="flex flex-wrap items-center gap-2">
        {actions}
        <button type="button" onClick={onToggle} aria-label={toggleAriaLabel} className="wb-btn-secondary px-2 py-1 rounded-[8px] text-[11px] flex items-center gap-1 cursor-pointer">
          {expanded ? <><ChevronUp className="w-3.5 h-3.5" /><span>收起</span></> : <><ChevronDown className="w-3.5 h-3.5" /><span>展开</span></>}
        </button>
      </div>
    </div>
    {expanded && <div className="p-4 space-y-4">{children}</div>}
  </section>
)

const BeforeAfterCompare: React.FC<{ beforeUrl: string; afterUrl: string; beforeLabel?: string; afterLabel?: string }> = ({
  beforeUrl, afterUrl, beforeLabel = '原 CAD 施工线稿', afterLabel = 'AI 材质彩图'
}) => {
  const [splitPct, setSplitPct] = useState(52)
  const [dragging, setDragging] = useState(false)
  const containerRef = useRef<HTMLDivElement | null>(null)

  const updateFromClientX = useCallback((clientX: number) => {
    const rect = containerRef.current?.getBoundingClientRect()
    if (!rect || rect.width <= 0) return
    setSplitPct(Math.max(4, Math.min(96, Math.round(((clientX - rect.left) / rect.width) * 100))))
  }, [])

  useEffect(() => {
    if (!dragging) return
    const onMove = (e: PointerEvent) => updateFromClientX(e.clientX)
    const onUp = () => setDragging(false)
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    return () => { window.removeEventListener('pointermove', onMove); window.removeEventListener('pointerup', onUp) }
  }, [dragging, updateFromClientX])

  return (
    <div className="space-y-2">
      <div
        ref={containerRef}
        onPointerDown={(e) => { setDragging(true); updateFromClientX(e.clientX) }}
        className="relative w-full aspect-[16/10] rounded-[12px] overflow-hidden select-none cursor-ew-resize"
        style={{ background: 'var(--bg-canvas)', border: '1px solid var(--border-default)' }}
      >
        <img src={afterUrl} alt={afterLabel} draggable={false} className="absolute inset-0 w-full h-full object-contain" />
        <div className="absolute inset-0 overflow-hidden" style={{ clipPath: `inset(0 ${100 - splitPct}% 0 0)` }}>
          <img src={beforeUrl} alt={beforeLabel} draggable={false} className="w-full h-full object-contain" />
        </div>
        <div className="absolute top-0 bottom-0 w-[2px] pointer-events-none" style={{ left: `${splitPct}%`, background: 'var(--accent-brass)', boxShadow: '0 0 12px rgba(0,0,0,0.6)' }}>
          <div className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-7 h-7 rounded-full flex items-center justify-center shadow-lg" style={{ background: 'var(--bg-elevated)', border: '2px solid var(--accent-brass)', color: 'var(--accent-brass)' }}>
            <SlidersHorizontal className="w-3.5 h-3.5" />
          </div>
        </div>
        <div className="absolute top-2.5 left-2.5 px-2.5 py-1 rounded-full text-[10.5px] font-medium pointer-events-none backdrop-blur-md" style={{ background: 'var(--glass-popover)', border: '1px solid var(--border-default)', color: 'var(--text-primary)' }}>{beforeLabel}</div>
        <div className="absolute top-2.5 right-2.5 px-2.5 py-1 rounded-full text-[10.5px] font-medium pointer-events-none backdrop-blur-md" style={{ background: 'var(--glass-popover)', border: '1px solid var(--accent-brass-border)', color: 'var(--accent-brass)' }}>{afterLabel}</div>
      </div>
      <div className="flex items-center gap-3 px-1">
        <span className="text-[10.5px] shrink-0" style={{ color: 'var(--text-muted)' }}>原线稿</span>
        <input type="range" min={4} max={96} value={splitPct} onChange={(e) => setSplitPct(Number(e.target.value))} aria-label="原 CAD 线稿与 AI 材质彩图对比拉杆" className="flex-1 accent-amber-500 cursor-pointer h-1.5" />
        <span className="text-[10.5px] shrink-0 tabular-nums" style={{ color: 'var(--accent-brass)' }}>彩图对比 {splitPct}%</span>
      </div>
    </div>
  )
}

// ============================================================================
// Main Component: DesignerSopModal
// ============================================================================

export const DesignerSopModal: React.FC = () => {
  const {
    sopModalOpen, setSopModalOpen, sopState, setSopState, parseAndSaveQuestionnaire,
    setEnforceRedlinesGlobally, setSopActiveStage, toggleStageConfirmation, setBaseCadPlanUrl,
    setConceptOptions, toggleDrawingCheck, togglePreDeliveryCheck, addChangeOrder,
    toggleChangeOrderSigned, deleteChangeOrder, brandProfile, setMoodboardModalOpen,
    siteSurveyPins, siteSurveyPlanUrl, setSiteSurveyPlanUrl, addSiteSurveyPin, deleteSiteSurveyPin,
    budgetTradeoffs, targetBudgetWan, setTargetBudgetWan, toggleBudgetTradeoff,
    addCustomBudgetTradeoff, deleteBudgetTradeoff, resetBudgetTradeoffsFromBrief,
    batchRoomMatrix, setBatchRoomMatrix, updateBatchRoomItem, regenerateBatchRoomMatrixFromBrief,
    projectName, projectSession, assets, pushToast, refreshProjectSnapshot, sendCodePrompt
  } = useWorkbenchStore()

  // Consolidated UI & draft states
  const [questionnaireDraft, setQuestionnaireDraft] = useState(sopState.rawQuestionnaireText || '')
  const [copiedFollowUp, setCopiedFollowUp] = useState(false)
  const [noticeBanner, setNoticeBanner] = useState<string | null>(null)
  const [busy, setBusy] = useState<Partial<Record<BusyKey, boolean>>>({})
  const [feedbacks, setFeedbacks] = useState<Partial<Record<ExportKind, ExportFeedback>>>({})

  const [surveyExpanded, setSurveyExpanded] = useState(true)
  const [pendingPinCoord, setPendingPinCoord] = useState<{ xPct: number; yPct: number } | null>(null)
  const [pinDraft, setPinDraft] = useState<PinDraft>(DEFAULT_PIN_DRAFT)

  const [pptxTheme, setPptxTheme] = useState<'obsidian' | 'ivory'>('obsidian')
  const [tradeoffExpanded, setTradeoffExpanded] = useState(true)
  const [tradeoffCategoryFilter, setTradeoffCategoryFilter] = useState<'全部' | BudgetTradeoffCategory>('全部')
  const [customTradeoffOpen, setCustomTradeoffOpen] = useState(false)
  const [customDraft, setCustomDraft] = useState<TradeoffDraft>(DEFAULT_TRADEOFF_DRAFT)

  const [colorizeMode, setColorizeMode] = useState<ColorizeMode>('colored-floorplan')
  const [colorizeSourceUrl, setColorizeSourceUrl] = useState('')
  const [linePreservationPct, setLinePreservationPct] = useState(72)
  const [extraMaterialHint, setExtraMaterialHint] = useState('')
  const [colorizeResult, setColorizeResult] = useState<ColorizeResultState | null>(null)

  const [batchMatrixExpanded, setBatchMatrixExpanded] = useState(true)
  const [batchDispatching, setBatchDispatching] = useState(false)
  const [coDraft, setCoDraft] = useState<CoDraft>(DEFAULT_CO_DRAFT)

  const docxFileInputRef = useRef<HTMLInputElement | null>(null)
  const surveyPlanFileInputRef = useRef<HTMLInputElement | null>(null)
  const surveyPhotoFileInputRef = useRef<HTMLInputElement | null>(null)
  const baseCadInputRef = useRef<HTMLInputElement | null>(null)
  const colorizeFileInputRef = useRef<HTMLInputElement | null>(null)
  const colorizePanelRef = useRef<HTMLDivElement | null>(null)
  const bodyScrollRef = useRef<HTMLDivElement | null>(null)
  const copyResetTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const batchRunTokenRef = useRef(0)
  const batchCancelRef = useRef(false)

  const setBusyKey = useCallback((k: BusyKey, v: boolean) => setBusy((prev) => ({ ...prev, [k]: v })), [])

  const brief = sopState.brief
  const redlines = brief?.redlines ?? []
  const activeStage = sopState.activeStage
  const isStage1Frozen = Boolean(sopState.stageConfirmations['stage1-brief']?.confirmed)
  const isStage2Frozen = Boolean(sopState.stageConfirmations['stage2-concept']?.confirmed)

  const projectPlanCandidates = useMemo(() => {
    const imgs = assets.filter((a) => Boolean(a.previewUrl) && (a.category === 'floorplans' || a.category === 'renders' || /\.(png|jpe?g|webp)$/i.test(a.name)))
    return [...imgs].sort((a, b) => (a.category === 'floorplans' ? -1 : 0) - (b.category === 'floorplans' ? -1 : 0))
  }, [assets])

  const projectRenderAssets = useMemo(
    () => assets.filter((a) => Boolean(a.previewUrl) && (a.category === 'renders' || /\.(png|jpe?g|webp)$/i.test(a.name))),
    [assets]
  )
  const checkedDrawingCount = useMemo(() => DRAWING_CHECKLIST_ITEMS.filter((i) => Boolean(sopState.drawingChecklist[i.id])).length, [sopState.drawingChecklist])
  const checkedPreDeliveryCount = useMemo(() => PRE_DELIVERY_CHECKS.filter((i) => Boolean(sopState.preDeliveryChecks[i.id])).length, [sopState.preDeliveryChecks])
  const confirmedStageCount = useMemo(() => SOP_STAGES.filter((s) => Boolean(sopState.stageConfirmations[s.id]?.confirmed)).length, [sopState.stageConfirmations])

  const changeOrderSummary = useMemo(() => ({
    total: sopState.changeOrders.length,
    signed: sopState.changeOrders.filter((c) => c.status === 'signed').length,
    cumulativeDelta: sopState.changeOrders.reduce((s, i) => s + (Number.isFinite(i.costDeltaCny) ? i.costDeltaCny : 0), 0)
  }), [sopState.changeOrders])

  const surveySummaryStats = useMemo(() => {
    const beams = siteSurveyPins.map((p) => p.beamHeightMm).filter((v): v is number => typeof v === 'number' && Number.isFinite(v) && v > 0)
    const nets = siteSurveyPins.map((p) => p.netHeightMm).filter((v): v is number => typeof v === 'number' && Number.isFinite(v) && v > 0)
    const lowBeamCount = siteSurveyPins.filter((p) => typeof p.beamHeightMm === 'number' && Number.isFinite(p.beamHeightMm) && p.beamHeightMm < 2400).length
    return { count: siteSurveyPins.length, minBeamMm: beams.length ? Math.min(...beams) : undefined, minNetMm: nets.length ? Math.min(...nets) : undefined, lowBeamCount }
  }, [siteSurveyPins])

  const budgetSimStats = useMemo(() => {
    const baseWan = typeof brief?.budgetWan === 'number' && Number.isFinite(brief.budgetWan) && brief.budgetWan > 0 ? brief.budgetWan : 45
    const appliedItems = budgetTradeoffs.filter((i) => i.applied)
    const appliedDeltaCny = appliedItems.reduce((s, i) => s + (Number.isFinite(i.deltaCny) ? i.deltaCny : 0), 0)
    const adjustedWan = Math.max(0, Math.round((baseWan + appliedDeltaCny / 10000) * 10) / 10)
    const effectiveTargetWan = typeof targetBudgetWan === 'number' && Number.isFinite(targetBudgetWan) && targetBudgetWan > 0 ? targetBudgetWan : baseWan
    const diffToTargetWan = Math.round((adjustedWan - effectiveTargetWan) * 10) / 10
    const ratio = effectiveTargetWan > 0 ? adjustedWan / effectiveTargetWan : 1
    const statusLevel: 'ok' | 'warn' | 'over' = adjustedWan <= effectiveTargetWan ? 'ok' : ratio <= 1.15 ? 'warn' : 'over'
    return { baseWan, appliedCount: appliedItems.length, appliedDeltaCny, adjustedWan, effectiveTargetWan, diffToTargetWan, progressPct: Math.max(4, Math.min(100, Math.round(ratio * 100))), statusLevel }
  }, [brief?.budgetWan, budgetTradeoffs, targetBudgetWan])

  const filteredBudgetTradeoffs = useMemo(
    () => (tradeoffCategoryFilter === '全部' ? budgetTradeoffs : budgetTradeoffs.filter((i) => i.category === tradeoffCategoryFilter)),
    [budgetTradeoffs, tradeoffCategoryFilter]
  )
  const batchSelectedCount = useMemo(() => batchRoomMatrix.filter((i) => i.selected).length, [batchRoomMatrix])

  // Effects: scroll reset, full project-switch draft reset, modal open sync, default CAD auto-select, unmount cleanup
  // Note: Escape dismissal is handled centrally in App.tsx (CE-01 / TLA-08).
  useEffect(() => { bodyScrollRef.current?.scrollTo({ top: 0 }) }, [sopState.activeStage])

  useEffect(() => {
    batchRunTokenRef.current += 1
    batchCancelRef.current = true
    setBatchDispatching(false)
    setQuestionnaireDraft(useWorkbenchStore.getState().sopState.rawQuestionnaireText || '')
    setCoDraft(DEFAULT_CO_DRAFT)
    setFeedbacks({})
    setPendingPinCoord(null)
    setPinDraft(DEFAULT_PIN_DRAFT)
    setCustomTradeoffOpen(false)
    setCustomDraft(DEFAULT_TRADEOFF_DRAFT)
    setExtraMaterialHint('')
    setColorizeResult(null)
    setColorizeSourceUrl('')
    setNoticeBanner(null)
    setBusy({})
  }, [projectSession?.projectId])

  useEffect(() => {
    if (sopModalOpen) { setQuestionnaireDraft(sopState.rawQuestionnaireText || ''); setNoticeBanner(null) }
    else { batchRunTokenRef.current += 1; batchCancelRef.current = true; setBatchDispatching(false) }
  }, [sopModalOpen, sopState.rawQuestionnaireText])

  useEffect(() => {
    if (!sopModalOpen || colorizeSourceUrl) return
    if (sopState.baseCadPlanUrl) setColorizeSourceUrl(sopState.baseCadPlanUrl)
    else if (projectPlanCandidates[0]?.previewUrl) setColorizeSourceUrl(projectPlanCandidates[0].previewUrl)
  }, [sopModalOpen, colorizeSourceUrl, sopState.baseCadPlanUrl, projectPlanCandidates])

  useEffect(() => () => {
    if (copyResetTimerRef.current) clearTimeout(copyResetTimerRef.current)
    batchRunTokenRef.current += 1; batchCancelRef.current = true
  }, [])

  // --- Shared CE-17 Session-Guarded Export & File Helpers ---

  const handleRevealPath = useCallback(async (filePath: string) => {
    if (!window.workbenchApi?.workspace?.revealInFinder) {
      pushToast({ kind: 'info', title: '当前为浏览器预览模式', detail: `输出文件路径：${filePath}` }); return
    }
    try { await window.workbenchApi.workspace.revealInFinder(filePath) }
    catch (err) { pushToast({ kind: 'error', title: '无法打开文件所在目录', detail: err instanceof Error ? err.message : String(err) }) }
  }, [pushToast])

  const runSessionTask = useCallback(async (
    busyKey: BusyKey, errPrefix: string, errTitle: string,
    task: (session: NonNullable<typeof projectSession> | null) => Promise<void>,
    opts?: { requireSession?: boolean; unavailableMsg?: string; unavailableTitle?: string }
  ) => {
    const capturedSession = useWorkbenchStore.getState().projectSession
    if (opts?.requireSession && !capturedSession) {
      if (opts.unavailableMsg) setNoticeBanner(opts.unavailableMsg)
      pushToast({ kind: 'warning', title: opts.unavailableTitle || '请先打开本地项目', detail: '请在桌面端打开本地项目后重试' })
      return
    }
    setBusyKey(busyKey, true); setNoticeBanner(null)
    try {
      await task(capturedSession)
    } catch (err) {
      if (useWorkbenchStore.getState().projectSession !== capturedSession) return
      const detail = err instanceof Error ? err.message : String(err)
      setNoticeBanner(`${errPrefix}：${detail}`)
      pushToast({ kind: 'error', title: errTitle, detail })
    } finally {
      if (useWorkbenchStore.getState().projectSession === capturedSession) setBusyKey(busyKey, false)
    }
  }, [pushToast, setBusyKey])

  // --- Stage 1 Handlers ---

  const handleToggleGlobalRedlines = useCallback(() => {
    const next = !sopState.enforceRedlinesGlobally
    setEnforceRedlinesGlobally(next)
    pushToast({
      kind: next ? 'success' : 'warning',
      title: next ? '已开启全局业主红线强制约束' : '已暂停全局红线自动注入',
      detail: next ? `全部 ${redlines.length} 条红线将自动注入 AI 出图、方案推演与局部重绘提示词` : '建议出图前重新开启，防止生成违背业主底线的效果图'
    })
  }, [sopState.enforceRedlinesGlobally, setEnforceRedlinesGlobally, pushToast, redlines.length])

  const handleLoadSampleQuestionnaire = useCallback(() => {
    if (isStage1Frozen) { parseAndSaveQuestionnaire(SAMPLE_LIGHT_FRENCH_QUESTIONNAIRE); return }
    setQuestionnaireDraft(SAMPLE_LIGHT_FRENCH_QUESTIONNAIRE)
    const parsed = parseAndSaveQuestionnaire(SAMPLE_LIGHT_FRENCH_QUESTIONNAIRE)
    setNoticeBanner(null)
    pushToast({ kind: 'success', title: '已载入轻法式样板问卷并完成解析', detail: `锁定 ${parsed.redlines.length} 条红线 · ${parsed.mustHaves.length} 项刚需 · ${parsed.missingRiskItems.length} 项待补问风险` })
  }, [isStage1Frozen, parseAndSaveQuestionnaire, pushToast])

  const handleParseDraft = useCallback(() => {
    if (isStage1Frozen) { parseAndSaveQuestionnaire(questionnaireDraft); return }
    const trimmed = questionnaireDraft.trim()
    if (!trimmed) {
      pushToast({ kind: 'warning', title: '请先输入或导入客户问卷内容', detail: '可直接粘贴微信沟通记录、Markdown 表格，或点击「填入轻法式样板问卷」快速体验' }); return
    }
    const parsed = parseAndSaveQuestionnaire(trimmed)
    setNoticeBanner(null)
    pushToast({ kind: 'success', title: '九维度任务书与业主红线已更新', detail: `识别 ${parsed.redlines.length} 条红线 · ${parsed.mustHaves.length} 项刚需 · ${parsed.equipmentList.length} 项全屋设备 · ${parsed.missingRiskItems.length} 项缺失追问` })
  }, [isStage1Frozen, questionnaireDraft, parseAndSaveQuestionnaire, pushToast])

  const handleImportQuestionnaireFile = useCallback(async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]; e.target.value = ''
    if (!file) return
    if (isStage1Frozen) { pushToast({ kind: 'warning', title: '阶段一任务书已签字冻结', detail: '请先点击「解冻任务书」再重新解析问卷。' }); return }
    const capturedSession = useWorkbenchStore.getState().projectSession
    const lower = file.name.toLowerCase()
    setNoticeBanner(null)

    if (lower.endsWith('.txt') || lower.endsWith('.md')) {
      try {
        const text = await file.text()
        if (useWorkbenchStore.getState().projectSession !== capturedSession) return
        if (!text.trim()) { pushToast({ kind: 'warning', title: '文件内容为空', detail: file.name }); return }
        setQuestionnaireDraft(text)
        const parsed = parseAndSaveQuestionnaire(text)
        pushToast({ kind: 'success', title: `已导入并解析 ${file.name}`, detail: `锁定 ${parsed.redlines.length} 条红线 · ${parsed.missingRiskItems.length} 项待补问风险` })
      } catch (err) {
        if (useWorkbenchStore.getState().projectSession !== capturedSession) return
        pushToast({ kind: 'error', title: '文本文件读取失败', detail: err instanceof Error ? err.message : String(err) })
      }
      return
    }

    if (lower.endsWith('.docx')) {
      if (!window.workbenchApi?.workspace?.extractDocxText) {
        setNoticeBanner('当前处于浏览器预览模式，无法调用本地 Word (.docx) 解析引擎。请在桌面端打开使用，或将问卷另存为 .txt / .md 文件导入，也可直接粘贴全文。')
        pushToast({ kind: 'warning', title: '浏览器预览模式暂不支持解析 .docx', detail: '可改导入 .txt / .md 文件，或直接粘贴客户问卷全文' })
        return
      }
      await runSessionTask('docx', 'Word (.docx) 解析失败', 'Word (.docx) 解析失败', async () => {
        const buffer = await file.arrayBuffer()
        if (useWorkbenchStore.getState().projectSession !== capturedSession) return
        const res = await window.workbenchApi!.workspace!.extractDocxText!({ fileName: file.name, base64: arrayBufferToBase64(buffer) })
        if (useWorkbenchStore.getState().projectSession !== capturedSession) return
        if (!res.text?.trim()) { pushToast({ kind: 'warning', title: '未在 Word 文档中提取到可用文本', detail: '请确认文档不是纯图片扫描件' }); return }
        setQuestionnaireDraft(res.text)
        const parsed = parseAndSaveQuestionnaire(res.text)
        pushToast({
          kind: 'success', title: `已解析 Word 问卷：${file.name}`,
          detail: res.warnings.length > 0
            ? `提取成功（含 ${res.warnings.length} 条格式提示）· 锁定 ${parsed.redlines.length} 条红线`
            : `锁定 ${parsed.redlines.length} 条红线 · ${parsed.mustHaves.length} 项刚需 · ${parsed.missingRiskItems.length} 项追问`
        })
      })
      return
    }
    pushToast({ kind: 'warning', title: '不支持的文件格式', detail: '请选择 .docx、.txt 或 .md 格式的调研问卷文件' })
  }, [isStage1Frozen, parseAndSaveQuestionnaire, pushToast, runSessionTask])

  const handleCopyFollowUpScript = useCallback(async () => {
    if (!brief?.followUpScript) return
    const ok = await copyTextToClipboard(brief.followUpScript)
    if (ok) {
      setCopiedFollowUp(true)
      if (copyResetTimerRef.current) clearTimeout(copyResetTimerRef.current)
      copyResetTimerRef.current = setTimeout(() => setCopiedFollowUp(false), 2000)
      pushToast({ kind: 'success', title: '已复制微信追问话术', detail: '可直接粘贴至客户微信群礼貌补问缺失信息' })
    } else {
      pushToast({ kind: 'warning', title: '自动复制受限', detail: '请手动选中下方追问话术文本复制' })
    }
  }, [brief?.followUpScript, pushToast])

  const handleExportClientQuestionnaire = useCallback(async () => {
    if (!window.workbenchApi?.workspace?.exportClientQuestionnaire) {
      setNoticeBanner('当前处于浏览器预览模式，无法导出离线手机端互动问卷 (.html)。请在桌面端打开项目后重试。')
      pushToast({ kind: 'warning', title: '无法在浏览器预览模式导出手机问卷', detail: '请在桌面端打开本地项目后重试' }); return
    }
    await runSessionTask('clientForm', '手机互动问卷导出失败', '手机互动问卷导出失败', async (capturedSession) => {
      const res = await window.workbenchApi!.workspace!.exportClientQuestionnaire!({ projectTitle: projectName || brief?.projectLocation || '住宅全案', brandProfile })
      if (useWorkbenchStore.getState().projectSession !== capturedSession) return
      const kb = Math.max(1, Math.round(res.bytes / 1024))
      const summary = `微信手机互动问卷已保存（${kb} KB）· 业主填写后复制 [DW_INTAKE_V1] 回执粘贴至上方即可 100% 无损解析`
      setFeedbacks((p) => ({ ...p, 'client-questionnaire': { kind: 'client-questionnaire', path: res.htmlPath, summary } }))
      pushToast({ kind: 'success', title: '业主手机互动问卷 (.html) 已生成', detail: `已保存至 ${res.htmlPath}（业主复制的 [DW_INTAKE_V1] 回执可直接粘贴至上方问卷框无损解析）` })
    })
  }, [projectName, brief?.projectLocation, brandProfile, pushToast, runSessionTask])

  const handleUploadSurveyPlan = useCallback(async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]; e.target.value = ''
    if (!file) return
    if (isStage1Frozen) { pushToast({ kind: 'warning', title: '阶段一任务书已签字冻结', detail: '请先解冻任务书后再更换量房底图' }); return }
    const capturedSession = useWorkbenchStore.getState().projectSession
    setBusyKey('surveyPlan', true)
    try {
      const resized = await resizeImageFileToDataUrl(file, 1200, 0.86)
      if (useWorkbenchStore.getState().projectSession !== capturedSession) return
      setSiteSurveyPlanUrl(resized); setPendingPinCoord(null)
      pushToast({ kind: 'success', title: `已载入现场量房底图：${file.name}`, detail: '点击平面图任意位置即可钉入梁位 / 管井 / 强弱电箱标注' })
    } catch (err) {
      if (useWorkbenchStore.getState().projectSession !== capturedSession) return
      pushToast({ kind: 'error', title: '量房底图读取失败', detail: err instanceof Error ? err.message : String(err) })
    } finally {
      if (useWorkbenchStore.getState().projectSession === capturedSession) setBusyKey('surveyPlan', false)
    }
  }, [isStage1Frozen, setSiteSurveyPlanUrl, pushToast, setBusyKey])

  const handleSurveyPlanClick = useCallback((e: React.MouseEvent<HTMLDivElement>) => {
    if (isStage1Frozen) { pushToast({ kind: 'warning', title: '阶段一已冻结只读', detail: '请先点击上方「解冻任务书」再新增量房钉点' }); return }
    const rect = e.currentTarget.getBoundingClientRect()
    if (rect.width <= 0 || rect.height <= 0) return
    const clampPct = (v: number) => Math.round(Math.max(0, Math.min(100, v)) * 10) / 10
    setPendingPinCoord({ xPct: clampPct(((e.clientX - rect.left) / rect.width) * 100), yPct: clampPct(((e.clientY - rect.top) / rect.height) * 100) })
  }, [isStage1Frozen, pushToast])

  const handleUploadPinPhoto = useCallback(async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]; e.target.value = ''
    if (!file) return
    const capturedSession = useWorkbenchStore.getState().projectSession
    setBusyKey('pinPhoto', true)
    try {
      const compressed = await resizeImageFileToDataUrl(file, 480, 0.78)
      if (useWorkbenchStore.getState().projectSession !== capturedSession) return
      setPinDraft((p) => ({ ...p, photoDataUrl: compressed }))
    } catch (err) {
      if (useWorkbenchStore.getState().projectSession !== capturedSession) return
      pushToast({ kind: 'error', title: '现场照片读取失败', detail: err instanceof Error ? err.message : String(err) })
    } finally {
      if (useWorkbenchStore.getState().projectSession === capturedSession) setBusyKey('pinPhoto', false)
    }
  }, [pushToast, setBusyKey])

  const handleSaveSurveyPin = useCallback((e: React.FormEvent) => {
    e.preventDefault()
    if (isStage1Frozen || !pendingPinCoord) return
    const room = pinDraft.room.trim() || '未命名空间'
    const note = pinDraft.note.trim() || `${SITE_SURVEY_CATEGORY_LABELS[pinDraft.category]}现场勘察记录`
    const parseMm = (raw: string) => { const n = raw.trim() ? Number(raw.trim()) : NaN; return Number.isFinite(n) && n >= 500 && n <= 12000 ? Math.round(n) : undefined }
    const netHeightMm = parseMm(pinDraft.netHeight), beamHeightMm = parseMm(pinDraft.beamHeight)

    addSiteSurveyPin({ category: pinDraft.category, room, xPct: pendingPinCoord.xPct, yPct: pendingPinCoord.yPct, netHeightMm, beamHeightMm, note, photoDataUrl: pinDraft.photoDataUrl })
    setPendingPinCoord(null)
    setPinDraft((p) => ({ ...DEFAULT_PIN_DRAFT, category: p.category, netHeight: p.netHeight }))
    if (beamHeightMm !== undefined && beamHeightMm < 2400) {
      pushToast({ kind: 'warning', title: `已钉入低梁预警点位（梁底 ${beamHeightMm}mm < 2400mm）`, detail: `${room} · ${SITE_SURVEY_CATEGORY_LABELS[pinDraft.category]}，建议同步约束到任务书防吊顶/空调碰梁` })
    } else {
      pushToast({ kind: 'success', title: `已保存现场量房钉点（${room} · ${SITE_SURVEY_CATEGORY_LABELS[pinDraft.category]}）` })
    }
  }, [isStage1Frozen, pendingPinCoord, pinDraft, addSiteSurveyPin, pushToast])

  const handleSyncSurveyToBrief = useCallback(() => {
    if (isStage1Frozen) { pushToast({ kind: 'warning', title: '阶段一任务书已冻结', detail: '请先点击「解冻任务书」后再同步量房约束' }); return }
    if (siteSurveyPins.length === 0) { pushToast({ kind: 'warning', title: '尚未录入现场量房钉点', detail: '请先在量房底图上点击落点标注梁高、强弱电箱或立管位置' }); return }
    if (!brief) { pushToast({ kind: 'warning', title: '请先解析生成《设计任务书》', detail: '解析业主问卷后即可将现场梁高与管井约束一键同步写入任务书' }); return }

    const lowBeamPins = siteSurveyPins.filter((p) => typeof p.beamHeightMm === 'number' && Number.isFinite(p.beamHeightMm) && p.beamHeightMm < 2400)
    const mepPins = siteSurveyPins.filter((p) => p.category === 'electrical' || p.category === 'plumbing' || p.category === 'hvac')
    const segs: string[] = [`共 ${siteSurveyPins.length} 处现场实测点位`]
    if (surveySummaryStats.minNetMm !== undefined) segs.push(`实测最低净高 ${surveySummaryStats.minNetMm}mm`)
    if (surveySummaryStats.minBeamMm !== undefined) segs.push(`实测最低梁底 ${surveySummaryStats.minBeamMm}mm${surveySummaryStats.minBeamMm < 2400 ? '（⚠ 低梁预警 <2400mm）' : ''}`)
    if (mepPins.length > 0) segs.push(`强弱电/管井/暖通定位：${mepPins.slice(0, 4).map((p) => `${p.code} ${p.room}${SITE_SURVEY_CATEGORY_LABELS[p.category]}`).join('、')}`)
    const surveyLine = `【现场量房实测】${segs.join('；')}。`

    setSopState((prev) => {
      if (!prev.brief) return prev
      const cleaned = (prev.brief.nineDimensions.existingResources || '').replace(/\n?【现场量房实测】[^\n]*/g, '').trim()
      let nextRedlines = prev.brief.redlines.filter((r) => !r.startsWith('现场低梁标高约束：'))
      if (lowBeamPins.length > 0 && surveySummaryStats.minBeamMm !== undefined) {
        const roomsText = Array.from(new Set(lowBeamPins.map((p) => p.room))).slice(0, 4).join('/')
        nextRedlines = [...nextRedlines, `现场低梁标高约束：${roomsText}实测最低梁底 ${surveySummaryStats.minBeamMm}mm（<2400mm），吊顶、空调风口与通顶柜体严禁碰梁`]
      }
      return { ...prev, brief: { ...prev.brief, nineDimensions: { ...prev.brief.nineDimensions, existingResources: cleaned ? `${cleaned}\n${surveyLine}` : surveyLine }, redlines: nextRedlines } }
    })
    pushToast({
      kind: 'success', title: '已将最低梁高与强弱电约束同步写入《设计任务书》',
      detail: lowBeamPins.length > 0 ? `已更新维度 04「现有资源与约束」，并自动追加 ${lowBeamPins.length} 处低梁红线预警` : '已更新维度 04「现有资源与约束」，下游 PPTX / A4 手册将同步生效'
    })
  }, [isStage1Frozen, siteSurveyPins, brief, surveySummaryStats, setSopState, pushToast])

  // --- Stage 2 Handlers ---

  const handleOpenMoodboard = useCallback(() => { setSopModalOpen(false); setMoodboardModalOpen(true) }, [setSopModalOpen, setMoodboardModalOpen])

  const handleAddCustomTradeoff = useCallback((e: React.FormEvent) => {
    e.preventDefault()
    if (isStage2Frozen) return
    const title = customDraft.title.trim()
    if (!title) { pushToast({ kind: 'warning', title: '请填写自定义减配 / 增配项名称', detail: '例如：实木楼梯踏步 → 成品微水泥踏步' }); return }
    const parsedDelta = Number(customDraft.deltaCny.trim())
    if (!Number.isFinite(parsedDelta) || parsedDelta === 0) { pushToast({ kind: 'warning', title: '请输入有效的金额变动（元）', detail: '减配节省请填负数（如 -15000），增配请填正数（如 8000）' }); return }
    addCustomBudgetTradeoff({
      category: customDraft.category, title,
      baselineSpec: customDraft.baseline.trim() || '原配标准做法', downgradeSpec: customDraft.downgrade.trim() || '优化替代方案',
      deltaCny: Math.round(parsedDelta), applied: true, note: customDraft.note.trim() || undefined
    })
    setCustomDraft(DEFAULT_TRADEOFF_DRAFT); setCustomTradeoffOpen(false)
    pushToast({ kind: 'success', title: `已添加自定义项：${title}（${formatWanDelta(parsedDelta)}）`, detail: '已默认勾选并计入实时试算与下游 Excel / PPTX 导出' })
  }, [isStage2Frozen, customDraft, addCustomBudgetTradeoff, pushToast])

  const handleUploadBaseCad = useCallback(async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]; e.target.value = ''
    if (!file) return
    if (isStage2Frozen) { setBaseCadPlanUrl(sopState.baseCadPlanUrl); return }
    const capturedSession = useWorkbenchStore.getState().projectSession
    try {
      const dataUrl = await readFileAsDataUrl(file)
      if (useWorkbenchStore.getState().projectSession !== capturedSession) return
      setBaseCadPlanUrl(dataUrl); setColorizeSourceUrl(dataUrl)
      pushToast({ kind: 'success', title: `已载入基准 CAD / 平面图：${file.name}`, detail: '将作为方案 A 设计师基准图并同步至阶段三彩图工坊' })
    } catch (err) {
      if (useWorkbenchStore.getState().projectSession !== capturedSession) return
      pushToast({ kind: 'error', title: '基准平面图读取失败', detail: err instanceof Error ? err.message : String(err) })
    }
  }, [isStage2Frozen, sopState.baseCadPlanUrl, setBaseCadPlanUrl, pushToast])

  const handleGenerateThreeOptions = useCallback(() => {
    if (isStage2Frozen) { setConceptOptions(sopState.conceptOptions); return }
    let targetBrief = brief
    if (!targetBrief) {
      const fallbackRaw = questionnaireDraft.trim() || SAMPLE_LIGHT_FRENCH_QUESTIONNAIRE
      if (!questionnaireDraft.trim()) setQuestionnaireDraft(SAMPLE_LIGHT_FRENCH_QUESTIONNAIRE)
      targetBrief = parseAndSaveQuestionnaire(fallbackRaw)
    }
    setConceptOptions(generateThreeConceptOptions(targetBrief, sopState.baseCadPlanUrl))
    pushToast({ kind: 'success', title: '已生成 A / B / C 三套差异化概念提案', detail: '覆盖均衡基准 / 极致收纳 / 采光与双暗卫扩容，支持逐项编辑取舍与造价' })
  }, [isStage2Frozen, sopState.conceptOptions, brief, questionnaireDraft, parseAndSaveQuestionnaire, sopState.baseCadPlanUrl, setConceptOptions, pushToast])

  const handleUpdateOption = useCallback((optionId: 'A' | 'B' | 'C', patch: Partial<ConceptOptionItem>) => {
    if (isStage2Frozen) return
    setConceptOptions(sopState.conceptOptions.map((o) => (o.optionId === optionId ? { ...o, ...patch } : o)))
  }, [isStage2Frozen, sopState.conceptOptions, setConceptOptions])

  const handleToggleRecommendedOption = useCallback((optionId: 'A' | 'B' | 'C') => {
    if (isStage2Frozen) { setConceptOptions(sopState.conceptOptions); return }
    const nextRec = !sopState.conceptOptions.find((o) => o.optionId === optionId)?.recommended
    setConceptOptions(sopState.conceptOptions.map((o) => ({ ...o, recommended: o.optionId === optionId ? nextRec : false })))
    if (nextRec) pushToast({ kind: 'info', title: `已将方案 ${optionId} 设为设计师推荐方案`, detail: '导出五段式商业提案 PPTX 与交付手册时将自动高亮推荐标记' })
  }, [isStage2Frozen, sopState.conceptOptions, setConceptOptions, pushToast])

  const handleConvertFrozenConceptToChangeOrder = useCallback(() => {
    const rec = sopState.conceptOptions.find((o) => o.recommended)
    const optLabel = rec ? (rec.title.startsWith(`方案 ${rec.optionId}`) || rec.title.startsWith(`方案${rec.optionId}`) ? rec.title : `方案 ${rec.optionId} · ${rec.title}`) : ''
    setCoDraft({ reason: optLabel ? `已冻结概念方案调整（${optLabel}）` : '已冻结概念方案调整', scope: '阶段二已冻结概念布局 / 施工图与预算联动修订', costInput: '' })
    setSopActiveStage('stage4-delivery')
    if (useWorkbenchStore.getState().sopState.activeStage === 'stage4-delivery') {
      pushToast({ kind: 'info', title: '已转入阶段四变更签证草稿', detail: '按「先签字后变更」规范，请核对影响范围与费用增减后点击「添加签证」' })
    }
  }, [sopState.conceptOptions, setSopActiveStage, pushToast])

  const handleDispatchThreeOptionsToAgent = useCallback(() => {
    let options = sopState.conceptOptions
    const effBrief = brief ?? parseAndSaveQuestionnaire(questionnaireDraft.trim() || SAMPLE_LIGHT_FRENCH_QUESTIONNAIRE)
    if (options.length === 0) { options = generateThreeConceptOptions(effBrief, sopState.baseCadPlanUrl); setConceptOptions(options) }
    const prompt = [
      `请基于当前全案《设计任务书》（项目：${projectName || effBrief.projectLocation}，风格：${effBrief.stylePalette.styleName}），并发推演并渲染 A / B / C 三套差异化概念平面与核心公区意向图，突出三套方案的空间动线与功能取舍差异：`,
      options.map((o) => `【方案 ${o.optionId} · ${o.title}】聚焦：${o.focusTag}；动线：${o.circulationSummary}；核心解决：${o.solves.join('、')}；取舍：${o.oneLineTradeoff}；预算区间：${o.budgetRangeWan}`).join('\n'),
      sopState.enforceRedlinesGlobally ? buildGlobalBriefPromptGuard(effBrief) : ''
    ].filter(Boolean).join('\n\n')
    setSopModalOpen(false); void sendCodePrompt(prompt)
    pushToast({ kind: 'info', title: '已派发智能体并发渲染 A / B / C 三案', detail: '可在 Code 智能体面板实时查看多方案出图与一致性校验进度' })
  }, [sopState.conceptOptions, sopState.baseCadPlanUrl, sopState.enforceRedlinesGlobally, brief, questionnaireDraft, parseAndSaveQuestionnaire, setConceptOptions, projectName, setSopModalOpen, sendCodePrompt, pushToast])

  const handleExportFivePartPptx = useCallback(async () => {
    if (!window.workbenchApi?.workspace?.exportEditablePptx) {
      setNoticeBanner('当前未连接桌面端本地项目会话（浏览器预览模式），请先在桌面端打开项目后再一键导出五段式商业提案 (.pptx)。')
      pushToast({ kind: 'warning', title: '无法在浏览器预览模式导出 PPTX', detail: '请在桌面端打开本地项目后重试' }); return
    }
    await runSessionTask('pptx', 'PPTX 提案导出失败', '五段式 PPTX 导出失败', async (capturedSession) => {
      const res = await window.workbenchApi!.workspace!.exportEditablePptx!({
        projectTitle: projectName || brief?.projectLocation || '全案概念设计商业提案',
        subtitle: brief ? `${brief.stylePalette.styleName} · ${brief.roomLayout} · 业主：${brief.clientName}` : '四阶段全案 SOP 五段式商业汇报提案',
        theme: pptxTheme, areaM2: brief?.areaM2 || 160, mode: 'five-part-proposal',
        brief: brief ?? undefined,
        conceptOptions: sopState.conceptOptions.map((o) => ({ ...o, solves: o.solves.map((s) => s.trim()).filter(Boolean), sacrifices: o.sacrifices.map((s) => s.trim()).filter(Boolean) })),
        brandProfile, budgetTradeoffs, targetBudgetWan: budgetSimStats.effectiveTargetWan,
        renders: projectRenderAssets.slice(0, 8).map((a) => ({
          title: a.name.replace(/\.[^.]+$/, ''), url: a.previewUrl!, roomTag: a.category === 'floorplans' ? '平面方案' : '空间实景意向',
          notes: brief ? `定调「${brief.stylePalette.styleName}」，严守 ${brief.redlines.length} 条业主底线红线。` : '全案 SOP 概念方案展示'
        }))
      }, capturedSession!)
      if (useWorkbenchStore.getState().projectSession !== capturedSession) return
      const summary = `${res.slideCount} 页五段式商业提案 · ${(res.bytes / 1024 / 1024).toFixed(2)} MB · 原生可改字 PPTX`
      setFeedbacks((p) => ({ ...p, pptx: { kind: 'pptx', path: res.pptxPath, summary } }))
      pushToast({ kind: 'success', title: `五段式商业提案 (.pptx) 已导出（${res.slideCount} 页）`, detail: summary })
    }, { requireSession: true, unavailableMsg: '当前未连接桌面端本地项目会话（浏览器预览模式），请先在桌面端打开项目后再一键导出五段式商业提案 (.pptx)。', unavailableTitle: '无法在浏览器预览模式导出 PPTX' })
  }, [projectName, brief, projectRenderAssets, pptxTheme, sopState.conceptOptions, brandProfile, budgetTradeoffs, budgetSimStats.effectiveTargetWan, pushToast, runSessionTask])

  // --- Stage 3 Handlers ---

  const handleUploadColorizeSource = useCallback(async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]; e.target.value = ''
    if (!file) return
    const capturedSession = useWorkbenchStore.getState().projectSession
    try {
      const dataUrl = await readFileAsDataUrl(file)
      if (useWorkbenchStore.getState().projectSession !== capturedSession) return
      setColorizeSourceUrl(dataUrl); setColorizeResult(null)
      pushToast({ kind: 'success', title: `已载入待上色 CAD 线稿：${file.name}` })
    } catch (err) {
      if (useWorkbenchStore.getState().projectSession !== capturedSession) return
      pushToast({ kind: 'error', title: '线稿图片读取失败', detail: err instanceof Error ? err.message : String(err) })
    }
  }, [pushToast])

  const handleRunColorizeCad = useCallback(async () => {
    if (!colorizeSourceUrl) { pushToast({ kind: 'warning', title: '请先上传或选择一张 CAD 施工线稿图', detail: '支持 PNG / JPG / WebP 线稿截图或项目已有平面图' }); return }
    if (!window.workbenchApi?.workspace?.colorizeCadDrawing) {
      setNoticeBanner('当前未连接桌面端项目会话（浏览器预览模式），请在桌面端打开项目后运行 CAD 线稿转 AI 材质彩图引擎。')
      pushToast({ kind: 'warning', title: '浏览器预览模式暂不支持 AI 彩图生成', detail: '请在桌面端打开本地项目后重试' }); return
    }
    await runSessionTask('colorize', 'CAD 材质彩图生成失败', 'CAD 材质彩图生成失败', async (capturedSession) => {
      const modeMeta = COLORIZE_MODE_META.find((m) => m.id === colorizeMode)
      const stylePrompt = [
        modeMeta?.hint,
        brief ? `风格：${brief.stylePalette.styleName}；主色调：${brief.stylePalette.colors.join('、')}；主材：${brief.stylePalette.materials.slice(0, 3).join('、')}` : '',
        extraMaterialHint.trim()
      ].filter(Boolean).join('；')
      const res = await window.workbenchApi!.workspace!.colorizeCadDrawing!({
        sourceImageUrl: colorizeSourceUrl, mode: colorizeMode, stylePrompt,
        linePreservation: Number((linePreservationPct / 100).toFixed(2)), brief: brief ?? undefined
      }, capturedSession!)
      if (useWorkbenchStore.getState().projectSession !== capturedSession) return
      setColorizeResult({ outputPath: res.outputPath, outputPreviewUrl: res.outputPreviewUrl, assetId: res.assetId, engineUsed: res.engineUsed, mode: res.mode, elapsedMs: res.elapsedMs })
      pushToast({ kind: 'success', title: `${modeMeta?.label ?? 'CAD 材质彩图'}已生成`, detail: `引擎：${res.engineUsed} · 耗时 ${(res.elapsedMs / 1000).toFixed(1)}s · 已同步保存至项目资产` })
      refreshProjectSnapshot().catch(() => {})
    }, { requireSession: true, unavailableMsg: '当前未连接桌面端项目会话（浏览器预览模式），请在桌面端打开项目后运行 CAD 线稿转 AI 材质彩图引擎。', unavailableTitle: '浏览器预览模式暂不支持 AI 彩图生成' })
  }, [colorizeSourceUrl, colorizeMode, brief, extraMaterialHint, linePreservationPct, pushToast, refreshProjectSnapshot, runSessionTask])

  const handleJumpToColorizeMode = useCallback((mode: ColorizeMode) => {
    setColorizeMode(mode)
    const meta = COLORIZE_MODE_META.find((m) => m.id === mode)
    colorizePanelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
    pushToast({ kind: 'info', title: `已切换至「${meta?.label ?? mode}」模式`, detail: '确认左侧线稿与锁定强度后即可一键生成材质彩图' })
  }, [pushToast])

  const handleExportSixSheetExcel = useCallback(async () => {
    if (!window.workbenchApi?.workspace?.exportExcelQuote) {
      setNoticeBanner('当前未连接桌面端项目会话（浏览器预览模式），请先在桌面端打开项目后再导出 6 表互校 Excel。')
      pushToast({ kind: 'warning', title: '无法在浏览器预览模式导出 Excel', detail: '请在桌面端打开本地项目后重试' }); return
    }
    await runSessionTask('excel', '6 表 Excel 导出失败', '6 表 Excel 导出失败', async (capturedSession) => {
      const res = await window.workbenchApi!.workspace!.exportExcelQuote!({
        projectTitle: projectName || brief?.projectLocation || '全案造价与三件套互校表',
        areaM2: brief?.areaM2 || 160, styleName: brief?.stylePalette.styleName,
        brief: brief ?? undefined, brandProfile, budgetTradeoffs, targetBudgetWan: budgetSimStats.effectiveTargetWan
      }, capturedSession!)
      if (useWorkbenchStore.getState().projectSession !== capturedSession) return
      const summary = `${res.sheetNames.length} 张互校工作表 · 轻奢档约 ¥${(res.totalsCny.luxury / 10000).toFixed(1)} 万（含主材交期与五金锁牌防替换）`
      setFeedbacks((p) => ({ ...p, excel: { kind: 'excel', path: res.xlsxPath, summary } }))
      pushToast({ kind: 'success', title: `6 表互校 Excel 已导出（${res.sheetNames.length} 张表）`, detail: summary })
    }, { requireSession: true, unavailableMsg: '当前未连接桌面端项目会话（浏览器预览模式），请先在桌面端打开项目后再导出 6 表互校 Excel。', unavailableTitle: '无法在浏览器预览模式导出 Excel' })
  }, [brief, projectName, brandProfile, budgetTradeoffs, budgetSimStats.effectiveTargetWan, pushToast, runSessionTask])

  const handleToggleSelectAllBatchRooms = useCallback(() => {
    const all = batchRoomMatrix.length > 0 && batchRoomMatrix.every((i) => i.selected)
    setBatchRoomMatrix(batchRoomMatrix.map((i) => ({ ...i, selected: !all })))
  }, [batchRoomMatrix, setBatchRoomMatrix])

  const handleResetBatchRoomStatuses = useCallback(() => {
    setBatchRoomMatrix(batchRoomMatrix.map((i) => ({ ...i, status: 'idle', error: undefined })))
  }, [batchRoomMatrix, setBatchRoomMatrix])

  const handleCancelBatchMatrix = useCallback(() => {
    batchRunTokenRef.current += 1; batchCancelRef.current = true; setBatchDispatching(false)
    setBatchRoomMatrix(batchRoomMatrix.map((i) => (i.status === 'running' ? { ...i, status: 'idle' } : i)))
    pushToast({ kind: 'info', title: '已取消全屋批量出图队列' })
  }, [batchRoomMatrix, setBatchRoomMatrix, pushToast])

  const handleDispatchBatchRoomMatrix = useCallback(() => {
    const selectedRooms = batchRoomMatrix.filter((i) => i.selected)
    if (selectedRooms.length === 0) { pushToast({ kind: 'warning', title: '请至少勾选 1 个空间分镜', detail: '勾选需要生成的空间卡片后即可一键打包派发给智能体批量出图' }); return }
    const runToken = ++batchRunTokenRef.current
    batchCancelRef.current = false; setBatchDispatching(true)
    setBatchRoomMatrix(batchRoomMatrix.map((i) => (i.selected ? { ...i, status: 'running', error: undefined } : i)))
    const combinedPrompt = [
      `请按以下《全屋多空间批量分镜清单》（项目：${projectName || brief?.projectLocation || '全案住宅'}，共 ${selectedRooms.length} 个空间）依次渲染高质量建筑写实效果图，严格保持跨房间材质连续性、统一 3000K-3500K 柔和光影，并 100% 遵守业主底线红线：`,
      brief ? `全屋统一风格：${brief.stylePalette.styleName}｜配色：${brief.stylePalette.colors.join('、')}｜核心材质：${brief.stylePalette.materials.slice(0, 3).join('、')}｜照明：${brief.stylePalette.lightingNote}` : '请保持全屋空间材质、色温与建筑摄影质感高度统一。',
      sopState.enforceRedlinesGlobally && brief ? buildGlobalBriefPromptGuard(brief) : '',
      selectedRooms.map((r, idx) => `${idx + 1}. 【${r.roomName} · ${r.angleLabel}】\n${r.prompt.trim()}`).join('\n\n')
    ].filter(Boolean).join('\n\n')
    if (batchCancelRef.current || batchRunTokenRef.current !== runToken) { setBatchDispatching(false); return }
    setBatchRoomMatrix(batchRoomMatrix.map((i) => (i.selected ? { ...i, status: 'succeeded', error: undefined } : i)))
    setBatchDispatching(false); setSopModalOpen(false); void sendCodePrompt(combinedPrompt)
    pushToast({ kind: 'success', title: `已打包派发 ${selectedRooms.length} 个空间分镜给 AI 批量出图`, detail: '可在 Code 智能体面板实时查看流式出图进度与一致性自检' })
  }, [batchRoomMatrix, setBatchRoomMatrix, sopState.enforceRedlinesGlobally, brief, projectName, setSopModalOpen, sendCodePrompt, pushToast])

  const handleDispatchSingleBatchRoom = useCallback((item: BatchRoomRenderItem) => {
    const prompt = [
      `请渲染单空间建筑写实效果图【${item.roomName} · ${item.angleLabel}】（项目：${projectName || brief?.projectLocation || '全案住宅'}）：`,
      item.prompt.trim(),
      sopState.enforceRedlinesGlobally && brief ? buildGlobalBriefPromptGuard(brief) : ''
    ].filter(Boolean).join('\n\n')
    updateBatchRoomItem(item.id, { status: 'succeeded', error: undefined })
    setSopModalOpen(false); void sendCodePrompt(prompt)
    pushToast({ kind: 'info', title: `已单独派发「${item.roomName}」给 AI 出图`, detail: '已自动锁入全屋风格与业主底线红线，请在智能体面板查看出图' })
  }, [sopState.enforceRedlinesGlobally, brief, projectName, updateBatchRoomItem, setSopModalOpen, sendCodePrompt, pushToast])

  // --- Stage 4 Handlers ---

  const handleAddChangeOrder = useCallback((e: React.FormEvent) => {
    e.preventDefault()
    const reason = coDraft.reason.trim()
    if (!reason) { pushToast({ kind: 'warning', title: '请填写变更签证原因', detail: '例如：业主新增厨房内嵌净饮机回路、主卧衣帽间增加玻璃门灯带等' }); return }
    const parsedCost = Number(coDraft.costInput.trim() === '' ? '0' : coDraft.costInput)
    const costDeltaCny = Number.isFinite(parsedCost) ? Math.round(parsedCost) : 0
    const nextCount = sopState.changeOrders.length + 1
    addChangeOrder({ reason, impactScope: coDraft.scope.trim() || '施工图修订 / 现场工艺联动', costDeltaCny, status: 'pending' })
    setCoDraft(DEFAULT_CO_DRAFT)
    if (nextCount >= 3) pushToast({ kind: 'warning', title: `已录入第 ${nextCount} 次变更签证（触发 SOP ≥3 次复盘警报）`, detail: '请立即复盘阶段一需求定向任务书是否存在遗漏项' })
    else pushToast({ kind: 'success', title: `已登记变更签证（${formatCnyDelta(costDeltaCny)}）`, detail: '请尽快安排业主签字确认后再行现场变更施工' })
  }, [coDraft, sopState.changeOrders.length, addChangeOrder, pushToast])

  const handleExportSopReport = useCallback(async () => {
    if (!window.workbenchApi?.workspace?.exportSopReport) {
      setNoticeBanner('当前未连接桌面端项目会话（浏览器预览模式），请先在桌面端打开项目后再导出可打印 A4《设计任务书 + 开工交底 + 6 项自查单》。')
      pushToast({ kind: 'warning', title: '无法在浏览器预览模式导出 SOP 手册', detail: '请在桌面端打开本地项目后重试' }); return
    }
    await runSessionTask('report', 'SOP 手册导出失败', 'SOP 手册导出失败', async (capturedSession) => {
      const res = await window.workbenchApi!.workspace!.exportSopReport!({
        projectTitle: projectName || brief?.projectLocation || '全案设计交付 SOP 手册',
        sopState, brandProfile, budgetTradeoffs, siteSurveyPins,
        floorplanImageUrl: siteSurveyPlanUrl || sopState.baseCadPlanUrl || undefined, openInBrowser: true
      }, capturedSession!)
      if (useWorkbenchStore.getState().projectSession !== capturedSession) return
      const kb = Math.max(1, Math.round(res.bytes / 1024))
      const summary = `A4 可打印随图 HTML 手册（${kb} KB）· 已在浏览器中打开，可直接 Ctrl/Cmd+P 导出 PDF`
      setFeedbacks((p) => ({ ...p, 'sop-report': { kind: 'sop-report', path: res.htmlPath, summary } }))
      pushToast({ kind: 'success', title: '可打印 SOP 交付手册已生成', detail: summary })
    }, { requireSession: true, unavailableMsg: '当前未连接桌面端项目会话（浏览器预览模式），请先在桌面端打开项目后再导出可打印 A4《设计任务书 + 开工交底 + 6 项自查单》。', unavailableTitle: '无法在浏览器预览模式导出 SOP 手册' })
  }, [projectName, brief?.projectLocation, sopState, brandProfile, budgetTradeoffs, siteSurveyPins, siteSurveyPlanUrl, pushToast, runSessionTask])

  // Strict Rules of Hooks: conditional return strictly AFTER all hooks
  if (!sopModalOpen) return null

  const activeStageMeta = SOP_STAGES.find((s) => s.id === activeStage) ?? SOP_STAGES[0]
  const currentStageConfirmation = sopState.stageConfirmations[activeStage]
  const currentStageGateCheck = canConfirmSopStage(sopState, activeStage)
  const isCurrentStageBlocked = !currentStageConfirmation?.confirmed && !currentStageGateCheck.ok
  const nextStageInfo = STAGE_NEXT_MAP[activeStage]

  const headerExtra = (
    <div className="flex items-center gap-2">
      <nav aria-label="全流程四阶段步骤" className="hidden lg:flex items-center gap-1 p-1 rounded-[11px]" style={{ background: 'var(--bg-surface)', border: '1px solid var(--border-default)' }}>
        {SOP_STAGES.map((stage, idx) => {
          const isActive = activeStage === stage.id, isConfirmed = Boolean(sopState.stageConfirmations[stage.id]?.confirmed)
          return (
            <React.Fragment key={stage.id}>
              <button
                type="button" onClick={() => setSopActiveStage(stage.id)} title={`${stage.label} · 确认闸门：${stage.gateLabel}`}
                className="px-2.5 py-1 rounded-[8px] text-[11.5px] font-medium flex items-center gap-1.5 whitespace-nowrap transition-colors cursor-pointer"
                style={isActive ? BRASS_SOFT_STYLE : { background: 'transparent', border: '1px solid transparent', color: 'var(--text-secondary)' }}
              >
                {isConfirmed && <CheckCircle2 className="w-3.5 h-3.5 shrink-0 text-emerald-700 dark:text-emerald-400" />}
                <span>{STAGE_STEP_SHORT_LABELS[stage.id]}</span>
              </button>
              {idx < SOP_STAGES.length - 1 && <ChevronRight className="w-3.5 h-3.5 shrink-0 opacity-45" style={{ color: 'var(--text-muted)' }} />}
            </React.Fragment>
          )
        })}
      </nav>
      <button
        type="button" onClick={handleToggleGlobalRedlines} title="点击切换是否将业主红线全局注入 AI 出图与局部重绘约束"
        className={`px-2.5 py-1.5 rounded-[9px] text-[11.5px] font-medium flex items-center gap-1.5 transition-colors cursor-pointer border ${
          sopState.enforceRedlinesGlobally
            ? redlines.length > 0 ? 'bg-rose-500/15 border-rose-500/40 text-rose-600 dark:text-rose-400' : 'bg-emerald-500/15 border-emerald-500/40 text-emerald-700 dark:text-emerald-400'
            : 'border-amber-500/35 bg-amber-500/10 text-amber-700 dark:text-amber-400'
        }`}
      >
        {sopState.enforceRedlinesGlobally ? <ShieldCheck className="w-3.5 h-3.5 shrink-0" /> : <ShieldAlert className="w-3.5 h-3.5 shrink-0" />}
        <span className="tabular-nums">{sopState.enforceRedlinesGlobally ? `已锁 ${redlines.length} 条业主红线` : `红线未锁定 (${redlines.length})`}</span>
      </button>
    </div>
  )

  const footerBar = (
    <>
      <div className="flex flex-wrap items-center gap-3 min-w-0">
        <button
          type="button" aria-disabled={isCurrentStageBlocked}
          title={isCurrentStageBlocked ? currentStageGateCheck.reason : currentStageConfirmation?.confirmed ? '点击解冻当前确认点（若下游确认点已签字将同步解冻）' : '点击标记当前阶段签字冻结'}
          onClick={() => toggleStageConfirmation(activeStage, brief?.clientName && brief.clientName !== '待确认业主' ? brief.clientName : '设计师 / 业主')}
          className={`px-3.5 py-2 rounded-[10px] text-[12px] font-semibold flex items-center gap-2 transition-colors border ${
            currentStageConfirmation?.confirmed ? 'bg-emerald-500/15 border-emerald-500/45 text-emerald-700 dark:text-emerald-400 cursor-pointer'
              : isCurrentStageBlocked ? 'wb-btn-secondary opacity-60 border-dashed cursor-not-allowed' : 'wb-btn-secondary cursor-pointer'
          }`}
        >
          {currentStageConfirmation?.confirmed ? <CheckCircle2 className="w-4 h-4 shrink-0" />
            : isCurrentStageBlocked ? <Lock className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--text-muted)' }} />
              : <span className="w-4 h-4 rounded-[4px] border shrink-0" style={{ borderColor: 'var(--border-strong)' }} />}
          <span>{STAGE_GATE_LABELS[activeStage]}</span>
        </button>
        {isCurrentStageBlocked
          ? <span className="text-[11px] text-amber-700 dark:text-amber-400">{currentStageGateCheck.reason}</span>
          : <span className="text-[11px] hidden md:inline" style={{ color: 'var(--text-muted)' }}>
              {currentStageConfirmation?.confirmed ? `已冻结确认${currentStageConfirmation.confirmedAt ? `（${formatShortTimestamp(currentStageConfirmation.confirmedAt)}）` : ''}` : activeStageMeta.summary}
            </span>}
      </div>
      <div className="flex items-center gap-2 shrink-0">
        {nextStageInfo ? (
          <button type="button" onClick={() => setSopActiveStage(nextStageInfo.next)} className="wb-btn-primary px-4 py-2 rounded-[10px] text-[12px] flex items-center gap-1.5 cursor-pointer">
            <span>{nextStageInfo.label}</span><ArrowRight className="w-3.5 h-3.5" />
          </button>
        ) : (
          <button type="button" onClick={() => setSopModalOpen(false)} className="wb-btn-primary px-4 py-2 rounded-[10px] text-[12px] flex items-center gap-1.5 cursor-pointer">
            <Check className="w-3.5 h-3.5" /><span>完成并返回工作台（{confirmedStageCount}/4 闸门）</span>
          </button>
        )}
      </div>
    </>
  )

  return (
    <ModalShell
      open={sopModalOpen} onClose={() => setSopModalOpen(false)}
      zClass="z-[60]" maxWidthClass="max-w-[1380px]" heightClass="h-[92vh]"
      icon={<ClipboardCheck className="w-4 h-4" />}
      title="全流程 SOP 工作台 · 四阶段 · 九维度 · 三件套"
      subtitle={`${projectName || '当前设计项目'}${brief ? ` · 业主：${brief.clientName} · ${brief.stylePalette.styleName}` : ' · 需求定向 → 概念三案 → 深化三件套 → 工程落地'}`}
      headerExtra={headerExtra} footer={footerBar}
    >
      {/* Compact Stage Stepper on narrower viewports */}
      <nav aria-label="全流程四阶段步骤（紧凑）" className="flex lg:hidden items-center gap-1 px-4 py-2 overflow-x-auto shrink-0 border-b" style={{ background: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}>
        {SOP_STAGES.map((stage) => (
          <button
            key={stage.id} type="button" onClick={() => setSopActiveStage(stage.id)}
            className="px-2.5 py-1 rounded-[8px] text-[11px] font-medium flex items-center gap-1 whitespace-nowrap cursor-pointer"
            style={activeStage === stage.id ? BRASS_SOFT_STYLE : { color: 'var(--text-secondary)' }}
          >
            {sopState.stageConfirmations[stage.id]?.confirmed && <CheckCircle2 className="w-3 h-3 text-emerald-600 dark:text-emerald-400" />}
            <span>{STAGE_STEP_SHORT_LABELS[stage.id]}</span>
          </button>
        ))}
      </nav>

      {/* Optional Notice / Browser-Preview Banner */}
      {noticeBanner && (
        <div role="status" className="shrink-0 mx-4 lg:mx-5 mt-3 px-3.5 py-2 rounded-[10px] flex items-center justify-between gap-3 text-[11.5px] bg-amber-500/15 border border-amber-500/35 text-amber-700 dark:text-amber-400">
          <div className="flex items-center gap-2 min-w-0"><Info className="w-4 h-4 shrink-0" /><span className="truncate sm:whitespace-normal">{noticeBanner}</span></div>
          <button type="button" onClick={() => setNoticeBanner(null)} aria-label="关闭提示" className="p-0.5 rounded hover:bg-amber-500/20 cursor-pointer shrink-0"><X className="w-3.5 h-3.5" /></button>
        </div>
      )}

      {/* ==================== MAIN STAGE CONTENT ==================== */}
      <div ref={bodyScrollRef} className="flex-1 min-h-0 overflow-y-auto p-4 lg:p-5" style={{ background: 'var(--bg-canvas)' }}>
        {/* ==================== STAGE 1: BRIEF & 9 DIMENSIONS ==================== */}
        {activeStage === 'stage1-brief' && (
          <div className="space-y-4">
            {isStage1Frozen && (
              <FrozenBanner
                tone="emerald" title="🔒 阶段一《设计任务书》已签字冻结（防止需求漂移）"
                subtitle={`问卷原文与九维度任务书已锁定只读，不可静默覆盖。${sopState.stageConfirmations['stage1-brief']?.confirmedAt ? ` 签字时间：${formatShortTimestamp(sopState.stageConfirmations['stage1-brief'].confirmedAt)}` : ''}${sopState.stageConfirmations['stage1-brief']?.confirmedBy ? ` · 确认人：${sopState.stageConfirmations['stage1-brief'].confirmedBy}` : ''}`}
                actions={<button type="button" onClick={() => toggleStageConfirmation('stage1-brief')} className="wb-btn-secondary px-3 py-1.5 rounded-[9px] text-[11.5px] font-semibold flex items-center gap-1.5 cursor-pointer" style={BRASS_OUTLINE_STYLE}><Unlock className="w-3.5 h-3.5" /><span>解冻任务书</span></button>}
              />
            )}

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
              {/* Left Column: Questionnaire Import & Editor */}
              <SectionCard className="lg:col-span-5 flex flex-col gap-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2"><FileText className="w-4 h-4" style={{ color: 'var(--accent-brass)' }} /><h3 className="text-[13px] font-semibold">业主原始需求调研问卷</h3></div>
                  <span className="text-[11px] tabular-nums" style={{ color: 'var(--text-muted)' }}>{questionnaireDraft.trim().length} 字</span>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <input ref={docxFileInputRef} type="file" accept=".docx,.txt,.md" onChange={handleImportQuestionnaireFile} className="hidden" />
                  <button type="button" disabled={busy.docx || isStage1Frozen} title={isStage1Frozen ? '阶段一任务书已冻结，请先点击「解冻任务书」' : undefined} onClick={() => docxFileInputRef.current?.click()} className="wb-btn-secondary px-2.5 py-1.5 rounded-[9px] text-[11.5px] font-medium flex items-center gap-1.5 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed">
                    {busy.docx ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5" />}<span>导入 Word (.docx) / TXT</span>
                  </button>
                  <button type="button" disabled={busy.clientForm} title="生成零外链微信手机互动问卷 (.html)，业主点选后复制 [DW_INTAKE_V1] 回执直接粘贴回上方即可 100% 无损解析" onClick={handleExportClientQuestionnaire} className="wb-btn-secondary px-2.5 py-1.5 rounded-[9px] text-[11.5px] font-medium flex items-center gap-1.5 cursor-pointer disabled:opacity-50">
                    {busy.clientForm ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Smartphone className="w-3.5 h-3.5" style={{ color: 'var(--accent-brass)' }} />}<span>生成业主手机互动问卷 (.html)</span>
                  </button>
                  <button type="button" disabled={isStage1Frozen} title={isStage1Frozen ? '阶段一任务书已冻结，请先点击「解冻任务书」' : undefined} onClick={handleLoadSampleQuestionnaire} className="wb-btn-secondary px-2.5 py-1.5 rounded-[9px] text-[11.5px] font-medium flex items-center gap-1.5 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed" style={BRASS_OUTLINE_STYLE}>
                    <Sparkles className="w-3.5 h-3.5" /><span>✦ 填入轻法式样板问卷</span>
                  </button>
                  <button type="button" disabled={isStage1Frozen} title={isStage1Frozen ? '阶段一任务书已冻结，请先点击「解冻任务书」' : undefined} onClick={handleParseDraft} className="wb-btn-primary px-3 py-1.5 rounded-[9px] text-[11.5px] flex items-center gap-1.5 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed">
                    <Wand2 className="w-3.5 h-3.5" /><span>立即解析九维度与红线</span>
                  </button>
                </div>

                <FeedbackBanner feedback={feedbacks['client-questionnaire']} onReveal={handleRevealPath} />

                <textarea
                  value={questionnaireDraft} readOnly={isStage1Frozen}
                  onChange={(e) => { if (!isStage1Frozen) setQuestionnaireDraft(e.target.value) }}
                  placeholder={`直接粘贴业主微信调研文字、手机问卷发回的 [DW_INTAKE_V1] 回执、Word 问卷或 Markdown 表格，例如：\n| 客户姓名 | 林女士 |\n| 偏好风格 | 轻法式 |\n- 烹饪方式：中餐爆炒，完全不能接受开放式厨房\n- 厨电设备：中央空调、地暖、厨房专用空调、嵌入式蒸烤箱、洗碗机...\n\n也可直接点击上方「✦ 填入轻法式样板问卷」一键体验全链路解析。`}
                  className={`apple-input w-full min-h-[380px] lg:min-h-[500px] rounded-[12px] p-3.5 text-[12px] leading-relaxed font-mono resize-y ${isStage1Frozen ? 'opacity-80 cursor-default' : ''}`}
                />
                <div className="text-[11px] leading-relaxed px-3 py-2 rounded-[10px]" style={{ ...SURFACE_STYLE, color: 'var(--text-secondary)' }}>
                  解析引擎原生支持手机端互动问卷复制回来的 <code className="font-mono">[DW_INTAKE_V1]</code> 结构化回执（100% 无损解析），以及微信文字、Markdown 与 Word (.docx)，自动锁定 9 大维度、红线与全屋厨电暖通清单。
                </div>
              </SectionCard>

              {/* Right Column: Structured Design Brief Dashboard */}
              <section className="lg:col-span-7 flex flex-col gap-3.5">
                {!brief ? (
                  <div className="rounded-[14px] p-8 flex flex-col items-center justify-center text-center gap-4 min-h-[460px]" style={{ background: 'var(--bg-base)', border: '1px dashed var(--border-strong)' }}>
                    <div className="w-12 h-12 rounded-[14px] flex items-center justify-center" style={BRASS_SOFT_STYLE}><FileCheck2 className="w-6 h-6" /></div>
                    <div className="max-w-md space-y-1.5">
                      <h3 className="text-[15px] font-semibold">尚未生成结构化《九维度设计任务书》</h3>
                      <p className="text-[12px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>导入业主填写的 Word (.docx) / TXT 调研问卷，或一键载入轻法式住宅样板，系统将自动拆解 9 大维度、锁死业主绝对底线红线，并生成缺失风险微信追问话术。</p>
                    </div>
                    <div className="flex flex-wrap items-center justify-center gap-2.5">
                      <button type="button" disabled={isStage1Frozen} onClick={handleLoadSampleQuestionnaire} className="wb-btn-primary px-4 py-2 rounded-[10px] text-[12px] flex items-center gap-1.5 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"><Sparkles className="w-4 h-4" /><span>✦ 填入轻法式样板问卷并解析</span></button>
                      <button type="button" disabled={isStage1Frozen} onClick={() => docxFileInputRef.current?.click()} className="wb-btn-secondary px-3.5 py-2 rounded-[10px] text-[12px] flex items-center gap-1.5 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"><Upload className="w-4 h-4" /><span>导入本地 Word / TXT</span></button>
                    </div>
                  </div>
                ) : (
                  <>
                    {/* Brief Basic Profile Bar */}
                    <SectionCard className="!p-3.5 grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                      {[
                        { label: '业主 / 项目', val: `${brief.clientName} · ${brief.projectLocation}` },
                        { label: '户型 / 物业', val: `${brief.roomLayout} · ${brief.propertyType}` },
                        { label: '建筑面积', val: brief.areaM2 ? `${brief.areaM2} ㎡` : '待补问（默认按 160㎡ 测算）', warn: !brief.areaM2 },
                        { label: '总概预算 / 居住周期', val: `${brief.budgetWan ? `${brief.budgetWan} 万` : '待补问'}${brief.serviceYears ? ` · ${brief.serviceYears}` : ''}`, warn: !brief.budgetWan }
                      ].map((t) => (
                        <div key={t.label} className="px-2.5 py-1.5 rounded-[9px]" style={{ background: 'var(--bg-surface)' }}>
                          <div className="text-[10px]" style={{ color: 'var(--text-muted)' }}>{t.label}</div>
                          <div className={`text-[12px] font-semibold truncate tabular-nums mt-0.5 ${t.warn ? 'text-amber-700 dark:text-amber-400' : ''}`}>{t.val}</div>
                        </div>
                      ))}
                    </SectionCard>

                    {/* 1. Redlines Card */}
                    <div className="rounded-[14px] p-4 border border-rose-500/45 bg-rose-500/10 space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <ShieldAlert className="w-[18px] h-[18px] text-rose-600 dark:text-rose-400 shrink-0" />
                          <h4 className="text-[13px] font-semibold text-rose-600 dark:text-rose-400">业主绝对底线红线（{brief.redlines.length} 条 · 严禁触碰）</h4>
                        </div>
                        <button type="button" role="switch" aria-checked={sopState.enforceRedlinesGlobally} onClick={handleToggleGlobalRedlines} className="flex items-center gap-2 px-2.5 py-1 rounded-full text-[11px] font-medium cursor-pointer transition-colors" style={{ background: 'var(--bg-elevated)', border: '1px solid var(--border-default)', color: 'var(--text-primary)' }}>
                          <span>全局注入 AI 出图与局部重绘约束</span>
                          <span className={`w-8 h-[18px] rounded-full p-0.5 flex items-center transition-colors ${sopState.enforceRedlinesGlobally ? 'bg-rose-600 justify-end' : 'bg-zinc-500/40 justify-start'}`}>
                            <span className="w-3.5 h-3.5 rounded-full bg-white shadow-sm" />
                          </span>
                        </button>
                      </div>
                      {brief.redlines.length > 0 ? (
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          {brief.redlines.map((rule, idx) => (
                            <div key={idx} className="px-3 py-2 rounded-[10px] flex items-start gap-2 text-[11.5px] font-medium text-rose-600 dark:text-rose-400" style={{ background: 'var(--bg-elevated)', border: '1px solid rgba(244, 63, 94, 0.28)' }}>
                              <Ban className="w-3.5 h-3.5 shrink-0 mt-0.5" /><span className="leading-snug">{rule}</span>
                            </div>
                          ))}
                        </div>
                      ) : (
                        <div className="text-[11.5px]" style={{ color: 'var(--text-secondary)' }}>当前问卷尚未识别到显式禁忌项，建议二访确认“开放式厨房 / 电视 / 射灯 / 材质忌讳”等硬性底线。</div>
                      )}
                    </div>

                    {/* 2. Missing Risk Items & WeChat Follow-up Script */}
                    <div className={`rounded-[14px] p-4 border space-y-3 ${brief.missingRiskItems.length > 0 ? 'border-amber-500/40 bg-amber-500/10' : 'border-emerald-500/35 bg-emerald-500/10'}`}>
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className={`flex items-center gap-2 ${brief.missingRiskItems.length > 0 ? 'text-amber-700 dark:text-amber-400' : 'text-emerald-700 dark:text-emerald-400'}`}>
                          <AlertTriangle className="w-4 h-4 shrink-0" />
                          <h4 className="text-[13px] font-semibold">
                            {brief.missingRiskItems.length > 0 ? `缺失风险追问卡（${brief.missingRiskItems.length} 项未填 · 防后期返工增项）` : '九维度关键信息完整，无高风险缺失项'}
                          </h4>
                        </div>
                        <button type="button" onClick={handleCopyFollowUpScript} className="wb-btn-primary px-3 py-1.5 rounded-[9px] text-[11.5px] flex items-center gap-1.5 cursor-pointer">
                          {copiedFollowUp ? <><Check className="w-3.5 h-3.5" /><span>已复制追问话术</span></> : <><Copy className="w-3.5 h-3.5" /><span>复制微信追问话术</span></>}
                        </button>
                      </div>
                      {brief.missingRiskItems.length > 0 && (
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                          {brief.missingRiskItems.map((item) => (
                            <div key={item.id} className="p-2.5 rounded-[10px] space-y-1" style={{ background: 'var(--bg-elevated)', border: '1px solid var(--border-default)' }}>
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-[11.5px] font-semibold">{item.field}</span>
                                <span className={`px-1.5 py-0.5 rounded text-[10px] font-medium ${item.severity === 'high' ? 'bg-rose-500/15 text-rose-600 dark:text-rose-400' : 'bg-amber-500/15 text-amber-700 dark:text-amber-400'}`}>
                                  {item.severity === 'high' ? '高风险必问' : '建议补问'}
                                </span>
                              </div>
                              <div className="text-[10.5px]" style={{ color: 'var(--text-muted)' }}>{item.dimension}</div>
                              <p className="text-[11px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>{item.followUpQuestion}</p>
                            </div>
                          ))}
                        </div>
                      )}
                      <div className="rounded-[10px] p-2.5 text-[11px] leading-relaxed whitespace-pre-wrap max-h-[120px] overflow-y-auto" style={{ background: 'var(--bg-base)', border: '1px solid var(--border-subtle)', color: 'var(--text-secondary)' }}>
                        {brief.followUpScript}
                      </div>
                    </div>

                    {/* 3. Nine Dimensions Summary Grid */}
                    <SectionCard className="space-y-3">
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2"><Layers className="w-4 h-4" style={{ color: 'var(--accent-brass)' }} /><h4 className="text-[13px] font-semibold">九维度结构化任务书摘要</h4></div>
                        <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>带【待补问】项需二访补齐</span>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-2.5">
                        {NINE_DIMENSION_CARDS.map((dim) => {
                          const val = brief.nineDimensions[dim.key], warn = val.includes('【待补问】')
                          return (
                            <div key={dim.key} className="p-2.5 rounded-[10px] space-y-1" style={{ background: 'var(--bg-surface)', border: warn ? '1px solid rgba(245, 158, 11, 0.35)' : '1px solid var(--border-subtle)' }}>
                              <div className="flex items-center gap-1.5">
                                <span className="text-[10px] font-mono px-1.5 py-0.5 rounded" style={{ background: 'var(--accent-brass-soft)', color: 'var(--accent-brass)' }}>{dim.index}</span>
                                <span className="text-[11.5px] font-semibold">{dim.label}</span>
                              </div>
                              <p className={`text-[11px] leading-relaxed ${warn ? 'text-amber-700 dark:text-amber-400' : ''}`} style={warn ? undefined : { color: 'var(--text-secondary)' }}>{val}</p>
                            </div>
                          )
                        })}
                      </div>
                    </SectionCard>

                    {/* 4. Style/Color/Lighting + Must-Haves/Equipment */}
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                      <SectionCard className="space-y-3">
                        <div className="flex items-center gap-2"><Palette className="w-4 h-4" style={{ color: 'var(--accent-brass)' }} /><h4 className="text-[12.5px] font-semibold">风格 / 色系 / 灯光与材质意向</h4></div>
                        <div className="space-y-2.5">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="px-2.5 py-1 rounded-full text-[11.5px] font-semibold" style={BRASS_SOFT_STYLE}>{brief.stylePalette.styleName}</span>
                            {brief.stylePalette.colors.map((c) => (
                              <span key={c} className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[11px]" style={{ background: 'var(--bg-surface)', border: '1px solid var(--border-default)' }}>
                                <span className="w-2.5 h-2.5 rounded-full border border-black/20 shrink-0" style={{ background: getColorSwatchHex(c) }} /><span>{c}</span>
                              </span>
                            ))}
                          </div>
                          <div className="p-2.5 rounded-[9px] flex items-start gap-2 text-[11px] leading-relaxed" style={{ background: 'var(--bg-surface)', color: 'var(--text-secondary)' }}>
                            <Lightbulb className="w-3.5 h-3.5 shrink-0 mt-0.5" style={{ color: 'var(--accent-brass)' }} /><span>{brief.stylePalette.lightingNote}</span>
                          </div>
                          {brief.stylePalette.materials.length > 0 && (
                            <div className="space-y-1">
                              <div className="text-[10.5px]" style={{ color: 'var(--text-muted)' }}>推荐主材体系</div>
                              <ul className="space-y-1 text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                                {brief.stylePalette.materials.map((m, i) => <li key={i} className="flex items-start gap-1.5"><span style={{ color: 'var(--accent-brass)' }}>•</span><span>{m}</span></li>)}
                              </ul>
                            </div>
                          )}
                        </div>
                      </SectionCard>

                      <SectionCard className="space-y-3">
                        <div className="space-y-2">
                          <div className="flex items-center justify-between"><h4 className="text-[12.5px] font-semibold">核心刚需标签</h4><span className="text-[10.5px] tabular-nums" style={{ color: 'var(--text-muted)' }}>{brief.mustHaves.length} 项</span></div>
                          <div className="flex flex-wrap gap-1.5">
                            {brief.mustHaves.length > 0
                              ? brief.mustHaves.map((item, idx) => <span key={idx} className="px-2 py-1 rounded-[8px] text-[11px] bg-emerald-500/10 border border-emerald-500/30 text-emerald-700 dark:text-emerald-400">{item}</span>)
                              : <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>暂未识别具体功能刚需标签</span>}
                          </div>
                        </div>
                        <div className="pt-3 space-y-2" style={{ borderTop: '1px solid var(--border-subtle)' }}>
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-1.5"><Wrench className="w-3.5 h-3.5" style={{ color: 'var(--accent-brass)' }} /><h4 className="text-[12px] font-semibold">全屋设备清单</h4></div>
                            <span className="text-[10px] px-1.5 py-0.5 rounded" style={{ background: 'var(--accent-brass-soft)', color: 'var(--accent-brass)' }}>自动联动 6 表 Excel 水电</span>
                          </div>
                          <div className="flex flex-wrap gap-1.5">
                            {brief.equipmentList.length > 0
                              ? brief.equipmentList.map((eq) => <span key={eq} className="px-2 py-0.5 rounded-[7px] text-[11px]" style={{ background: 'var(--bg-surface)', border: '1px solid var(--border-default)', color: 'var(--text-primary)' }}>{eq}</span>)
                              : <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>未检测到专项设备（空调/地暖/厨电），可补充后自动联动水电点位</span>}
                          </div>
                        </div>
                      </SectionCard>
                    </div>
                  </>
                )}
              </section>
            </div>

            {/* Stage 1 Collapsible Card: Site Survey Photo & Beam/Pipe Pinboard */}
            <CollapsibleCard
              expanded={surveyExpanded} onToggle={() => setSurveyExpanded((p) => !p)}
              toggleAriaLabel={surveyExpanded ? '折叠现场量房钉板' : '展开现场量房钉板'}
              icon={<MapPin className="w-4 h-4 shrink-0" style={{ color: 'var(--accent-brass)' }} />}
              title="现场量房照片与梁位 / 管井钉板（Site Survey Pinboard）"
              badges={(
                <>
                  <span className="px-2 py-0.5 rounded-full text-[10.5px] font-medium tabular-nums" style={{ background: 'var(--accent-brass-soft)', color: 'var(--accent-brass)' }}>已钉 {surveySummaryStats.count} 点</span>
                  {surveySummaryStats.minBeamMm !== undefined && (
                    <span className={`px-2 py-0.5 rounded-full text-[10.5px] font-medium tabular-nums border ${surveySummaryStats.minBeamMm < 2400 ? 'bg-rose-500/15 text-rose-600 dark:text-rose-400 border-rose-500/35' : 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border-emerald-500/30'}`}>
                      最低梁底 {surveySummaryStats.minBeamMm}mm{surveySummaryStats.minBeamMm < 2400 ? ' ⚠ 矮梁预警' : ''}
                    </span>
                  )}
                  {isStage1Frozen && <span className="px-2 py-0.5 rounded-full text-[10px] font-medium bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border border-emerald-500/30 flex items-center gap-1"><Lock className="w-2.5 h-2.5" />已冻结只读</span>}
                </>
              )}
              actions={(
                <button
                  type="button" disabled={isStage1Frozen || siteSurveyPins.length === 0}
                  title={isStage1Frozen ? '阶段一任务书已冻结，请先解冻后再同步' : siteSurveyPins.length === 0 ? '请先在平面图上添加至少 1 个量房钉点' : '将最低梁高、净高与强弱电/管井实测约束同步写入《设计任务书》'}
                  onClick={handleSyncSurveyToBrief}
                  className="wb-btn-secondary px-2.5 py-1 rounded-[8px] text-[11px] font-medium flex items-center gap-1.5 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                  style={BRASS_OUTLINE_STYLE}
                >
                  <CheckCircle2 className="w-3.5 h-3.5" /><span>同步最低梁高 / 强弱电约束到任务书</span>
                </button>
              )}
            >
              <div className="flex flex-wrap items-center justify-between gap-2.5">
                <div className="flex flex-wrap items-center gap-2">
                  <input ref={surveyPlanFileInputRef} type="file" accept="image/png,image/jpeg,image/webp" onChange={handleUploadSurveyPlan} className="hidden" />
                  <button type="button" disabled={isStage1Frozen || busy.surveyPlan} onClick={() => surveyPlanFileInputRef.current?.click()} className="wb-btn-secondary px-2.5 py-1.5 rounded-[9px] text-[11.5px] font-medium flex items-center gap-1.5 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed">
                    {busy.surveyPlan ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5" />}<span>上传量房户型底图（自动压缩 ≤1200px）</span>
                  </button>
                  {(sopState.baseCadPlanUrl || projectPlanCandidates.length > 0) && (
                    <select
                      disabled={isStage1Frozen}
                      value={siteSurveyPlanUrl && (siteSurveyPlanUrl === sopState.baseCadPlanUrl || projectPlanCandidates.some((p) => p.previewUrl === siteSurveyPlanUrl)) ? siteSurveyPlanUrl : ''}
                      onChange={(e) => { setSiteSurveyPlanUrl(e.target.value || null); setPendingPinCoord(null) }}
                      aria-label="从项目已有平面图选择量房底图"
                      className="apple-input rounded-[9px] px-2.5 py-1.5 text-[11.5px] max-w-[240px] disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                      <option value="">或选取项目已有 CAD / 平面图…</option>
                      {sopState.baseCadPlanUrl && <option value={sopState.baseCadPlanUrl}>[阶段二] 基准 CAD 平面图</option>}
                      {projectPlanCandidates.map((a) => <option key={a.id} value={a.previewUrl}>[{a.category === 'floorplans' ? '平面图' : '效果图'}] {a.name}</option>)}
                    </select>
                  )}
                  {siteSurveyPlanUrl && !isStage1Frozen && (
                    <button type="button" onClick={() => { setSiteSurveyPlanUrl(null); setPendingPinCoord(null) }} className="wb-btn-secondary px-2 py-1.5 rounded-[8px] text-[11px] flex items-center gap-1 cursor-pointer" style={{ color: 'var(--text-muted)' }}>
                      <X className="w-3 h-3" /><span>清除底图</span>
                    </button>
                  )}
                </div>
                <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>{isStage1Frozen ? '阶段一已冻结，当前仅供查阅量房点位与照片' : '点击平面图任意梁位 / 管井 / 强弱电箱位置即可落点并附加压缩现场照片'}</span>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
                <div className="lg:col-span-7 rounded-[12px] p-3 flex items-center justify-center min-h-[240px]" style={{ background: 'var(--bg-canvas)', border: '1px solid var(--border-default)' }}>
                  {siteSurveyPlanUrl ? (
                    <div onClick={handleSurveyPlanClick} className={`relative inline-block max-w-full select-none ${isStage1Frozen ? 'cursor-default' : 'cursor-crosshair'}`}>
                      <img src={siteSurveyPlanUrl} alt="现场量房平面底图" draggable={false} className="block max-w-full max-h-[380px] rounded-[8px] object-contain" />
                      {siteSurveyPins.map((pin) => {
                        const isLow = typeof pin.beamHeightMm === 'number' && Number.isFinite(pin.beamHeightMm) && pin.beamHeightMm < 2400
                        return (
                          <div
                            key={pin.id} onClick={(e) => e.stopPropagation()}
                            title={`${pin.code} · ${pin.room} · ${SITE_SURVEY_CATEGORY_LABELS[pin.category]}${pin.beamHeightMm ? ` · 梁底 ${pin.beamHeightMm}mm` : ''} — ${pin.note}`}
                            className={`absolute -translate-x-1/2 -translate-y-1/2 px-1.5 py-0.5 rounded-full text-[10px] font-bold font-mono shadow-md pointer-events-auto ${isLow ? 'bg-rose-600 text-white' : 'wb-btn-primary'}`}
                            style={{ left: `${pin.xPct}%`, top: `${pin.yPct}%`, border: '2px solid #ffffff' }}
                          >{pin.code}</div>
                        )
                      })}
                      {pendingPinCoord && (
                        <div className="absolute -translate-x-1/2 -translate-y-1/2 w-6 h-6 rounded-full flex items-center justify-center text-[11px] font-bold shadow-lg animate-pulse pointer-events-none bg-emerald-500 text-white border-2 border-white" style={{ left: `${pendingPinCoord.xPct}%`, top: `${pendingPinCoord.yPct}%` }}>+</div>
                      )}
                    </div>
                  ) : (
                    <div className="text-center py-8 px-4 space-y-2">
                      <MapPin className="w-7 h-7 mx-auto opacity-55" style={{ color: 'var(--accent-brass)' }} />
                      <div className="text-[12.5px] font-medium">尚未载入现场量房户型底图</div>
                      <p className="text-[11px] max-w-sm mx-auto" style={{ color: 'var(--text-muted)' }}>上传户型图或从上方选取已有 CAD 平面图，点击图面落点记录梁底标高、强弱电箱、立管与实拍照片，自动归档至 A4 SOP 手册 1.5 节。</p>
                    </div>
                  )}
                </div>

                <div className="lg:col-span-5 rounded-[12px] p-3.5 space-y-3" style={{ background: 'var(--bg-surface)', border: pendingPinCoord ? '1px solid var(--accent-brass-border)' : '1px solid var(--border-subtle)' }}>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[12px] font-semibold">{pendingPinCoord ? `新增量房钉点（坐标 ${pendingPinCoord.xPct}% , ${pendingPinCoord.yPct}%）` : '点位标注录入卡'}</span>
                    {pendingPinCoord && <button type="button" onClick={() => setPendingPinCoord(null)} className="text-[10.5px] cursor-pointer hover:underline" style={{ color: 'var(--text-muted)' }}>取消落点</button>}
                  </div>
                  {!pendingPinCoord ? (
                    <div className="text-[11.5px] leading-relaxed py-4 space-y-2" style={{ color: 'var(--text-secondary)' }}>
                      <p>在左侧平面图任意位置<strong>单击</strong>即可放置临时标记，随后在此处填写：</p>
                      <ul className="space-y-1 text-[11px]" style={{ color: 'var(--text-muted)' }}>
                        <li>• 类别（梁底标高 / 强弱电箱 / 给排水立管 / 承重墙 / 空调孔 / 门窗洞）</li>
                        <li>• 房间名称、实测净高 (mm) 与梁底高度 (mm，&lt;2400mm 自动红标预警)</li>
                        <li>• 现场实拍照片（自动压缩至 ≤480px JPEG，省空间防卡顿）</li>
                      </ul>
                    </div>
                  ) : (
                    <form onSubmit={handleSaveSurveyPin} className="space-y-2.5">
                      <div className="grid grid-cols-2 gap-2">
                        <FieldRow label="勘察类别">
                          <select value={pinDraft.category} disabled={isStage1Frozen} onChange={(e) => setPinDraft((p) => ({ ...p, category: e.target.value as SiteSurveyCategory }))} className="apple-input w-full rounded-[8px] px-2 py-1.5 text-[11.5px]">
                            {SITE_SURVEY_CATEGORIES.map((cat) => <option key={cat} value={cat}>{SITE_SURVEY_CATEGORY_LABELS[cat]}</option>)}
                          </select>
                        </FieldRow>
                        <FieldRow label="所在空间">
                          <input value={pinDraft.room} disabled={isStage1Frozen} onChange={(e) => setPinDraft((p) => ({ ...p, room: e.target.value }))} placeholder="如：客厅走道 / 中厨" className="apple-input w-full rounded-[8px] px-2.5 py-1.5 text-[11.5px]" />
                        </FieldRow>
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        <FieldRow label="原始净高 (mm)">
                          <input type="number" value={pinDraft.netHeight} disabled={isStage1Frozen} onChange={(e) => setPinDraft((p) => ({ ...p, netHeight: e.target.value }))} placeholder="2850" className="apple-input w-full rounded-[8px] px-2.5 py-1.5 text-[11.5px] font-mono tabular-nums" />
                        </FieldRow>
                        <FieldRow label="梁底高度 (mm，<2400 预警)">
                          <input type="number" value={pinDraft.beamHeight} disabled={isStage1Frozen} onChange={(e) => setPinDraft((p) => ({ ...p, beamHeight: e.target.value }))} placeholder="如 2350" className="apple-input w-full rounded-[8px] px-2.5 py-1.5 text-[11.5px] font-mono tabular-nums" />
                        </FieldRow>
                      </div>
                      <FieldRow label="现场实测说明">
                        <input value={pinDraft.note} disabled={isStage1Frozen} onChange={(e) => setPinDraft((p) => ({ ...p, note: e.target.value }))} placeholder="如：横梁下返 450mm，中央空调内机需避让至南侧" className="apple-input w-full rounded-[8px] px-2.5 py-1.5 text-[11.5px]" />
                      </FieldRow>
                      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                        <input ref={surveyPhotoFileInputRef} type="file" accept="image/png,image/jpeg,image/webp" onChange={handleUploadPinPhoto} className="hidden" />
                        <div className="flex items-center gap-2">
                          <button type="button" disabled={isStage1Frozen || busy.pinPhoto} onClick={() => surveyPhotoFileInputRef.current?.click()} className="wb-btn-secondary px-2.5 py-1 rounded-[8px] text-[11px] flex items-center gap-1.5 cursor-pointer disabled:opacity-50">
                            {busy.pinPhoto ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Camera className="w-3.5 h-3.5" />}<span>{pinDraft.photoDataUrl ? '更换现场照片' : '上传现场实拍照片'}</span>
                          </button>
                          {pinDraft.photoDataUrl && (
                            <div className="flex items-center gap-1">
                              <img src={pinDraft.photoDataUrl} alt="现场实拍预览" className="w-8 h-8 rounded object-cover border" style={{ borderColor: 'var(--border-default)' }} />
                              <button type="button" onClick={() => setPinDraft((p) => ({ ...p, photoDataUrl: undefined }))} aria-label="移除照片" className="p-0.5 rounded hover:bg-black/15 cursor-pointer" style={{ color: 'var(--text-muted)' }}><X className="w-3 h-3" /></button>
                            </div>
                          )}
                        </div>
                        <button type="submit" disabled={isStage1Frozen} className="wb-btn-primary px-3 py-1.5 rounded-[8px] text-[11.5px] flex items-center gap-1 cursor-pointer disabled:opacity-50"><Plus className="w-3.5 h-3.5" /><span>保存钉点</span></button>
                      </div>
                    </form>
                  )}
                </div>
              </div>

              {siteSurveyPins.length > 0 && (
                <div className="rounded-[11px] overflow-x-auto" style={SURFACE_STYLE}>
                  <table className="w-full text-left border-collapse text-[11.5px]">
                    <thead>
                      <tr style={{ borderBottom: '1px solid var(--border-default)', color: 'var(--text-muted)' }}>
                        {['编号', '类别', '空间', '净高 / 梁底标高', '现场实测说明', '实拍', '操作'].map((h, i) => <th key={h} className={`py-2 px-3 font-medium ${i === 6 ? 'text-right' : ''}`}>{h}</th>)}
                      </tr>
                    </thead>
                    <tbody>
                      {siteSurveyPins.map((pin) => {
                        const isLow = typeof pin.beamHeightMm === 'number' && Number.isFinite(pin.beamHeightMm) && pin.beamHeightMm < 2400
                        return (
                          <tr key={pin.id} style={{ borderBottom: '1px solid var(--border-subtle)' }}>
                            <td className="py-2 px-3 font-mono font-bold" style={{ color: 'var(--accent-brass)' }}>{pin.code}</td>
                            <td className="py-2 px-3 whitespace-nowrap">{SITE_SURVEY_CATEGORY_LABELS[pin.category]}</td>
                            <td className="py-2 px-3 whitespace-nowrap font-medium">{pin.room}</td>
                            <td className="py-2 px-3 whitespace-nowrap font-mono tabular-nums">
                              <span>{pin.netHeightMm ? `净 ${pin.netHeightMm}mm` : '净 —'}</span>
                              {pin.beamHeightMm !== undefined && (
                                <span className={`ml-1.5 px-1.5 py-0.5 rounded text-[10.5px] font-semibold ${isLow ? 'bg-rose-500/15 text-rose-600 dark:text-rose-400 border border-rose-500/35' : ''}`} style={isLow ? undefined : { background: 'var(--bg-base)', color: 'var(--text-secondary)' }}>
                                  梁 {pin.beamHeightMm}mm{isLow ? ' ⚠ 矮梁' : ''}
                                </span>
                              )}
                            </td>
                            <td className="py-2 px-3 max-w-[280px]" style={{ color: 'var(--text-secondary)' }}>{pin.note}</td>
                            <td className="py-2 px-3">
                              {pin.photoDataUrl ? <img src={pin.photoDataUrl} alt={`${pin.code} 实拍`} className="w-10 h-10 rounded-[6px] object-cover border" style={{ borderColor: 'var(--border-default)' }} /> : <span className="text-[10.5px]" style={{ color: 'var(--text-muted)' }}>—</span>}
                            </td>
                            <td className="py-2 px-3 text-right">
                              <button type="button" disabled={isStage1Frozen} onClick={() => deleteSiteSurveyPin(pin.id)} aria-label={`删除量房钉点 ${pin.code}`} className="p-1.5 rounded-[7px] text-rose-600 dark:text-rose-400 hover:bg-rose-500/15 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"><Trash2 className="w-3.5 h-3.5" /></button>
                            </td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </CollapsibleCard>
          </div>
        )}

        {/* ==================== STAGE 2: 1 CAD -> 3 CONCEPT OPTIONS ==================== */}
        {activeStage === 'stage2-concept' && (
          <div className="space-y-4">
            {isStage2Frozen && (
              <FrozenBanner
                tone="brass" title="🔒 阶段二概念方案已选定冻结（按 SOP 规范，调整须先解冻或走变更签证）"
                subtitle={`三案对比卡片与推荐方案已锁定只读，避免深化阶段反复返工。${sopState.stageConfirmations['stage2-concept']?.confirmedAt ? ` 冻结时间：${formatShortTimestamp(sopState.stageConfirmations['stage2-concept'].confirmedAt)}` : ''}`}
                actions={(
                  <>
                    <button type="button" onClick={() => toggleStageConfirmation('stage2-concept')} className="wb-btn-secondary px-3 py-1.5 rounded-[9px] text-[11.5px] font-semibold flex items-center gap-1.5 cursor-pointer"><Unlock className="w-3.5 h-3.5" /><span>解冻方案以修改</span></button>
                    <button type="button" onClick={handleConvertFrozenConceptToChangeOrder} className="wb-btn-primary px-3 py-1.5 rounded-[9px] text-[11.5px] font-semibold flex items-center gap-1.5 cursor-pointer"><span>转为变更签证 →</span></button>
                  </>
                )}
              />
            )}

            {/* Top Action & Base CAD Bar */}
            <SectionCard className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2.5">
                  <input ref={baseCadInputRef} type="file" accept="image/png,image/jpeg,image/webp" onChange={handleUploadBaseCad} className="hidden" />
                  <button type="button" disabled={isStage2Frozen} title={isStage2Frozen ? '阶段二方案已冻结，请先解冻后再更换基准平面图' : undefined} onClick={() => baseCadInputRef.current?.click()} className="wb-btn-secondary px-3 py-1.5 rounded-[9px] text-[11.5px] font-medium flex items-center gap-1.5 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed">
                    <Upload className="w-3.5 h-3.5" /><span>上传 1 套基准 CAD / 平面图</span>
                  </button>
                  {projectPlanCandidates.length > 0 && (
                    <select
                      disabled={isStage2Frozen}
                      value={projectPlanCandidates.some((p) => p.previewUrl === sopState.baseCadPlanUrl) ? sopState.baseCadPlanUrl ?? '' : ''}
                      onChange={(e) => setBaseCadPlanUrl(e.target.value || undefined)}
                      aria-label="从当前项目选取基准平面图"
                      className="apple-input rounded-[9px] px-2.5 py-1.5 text-[11.5px] max-w-[220px] disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                      <option value="">或从项目资产选取基准图…</option>
                      {projectPlanCandidates.map((a) => <option key={a.id} value={a.previewUrl}>[{a.category === 'floorplans' ? '平面图' : '效果图'}] {a.name}</option>)}
                    </select>
                  )}
                  {sopState.baseCadPlanUrl && (
                    <div className="flex items-center gap-2 pl-1.5 pr-2.5 py-1 rounded-[9px]" style={{ background: 'var(--bg-surface)', border: '1px solid var(--accent-brass-border)' }}>
                      <img src={sopState.baseCadPlanUrl} alt="已选基准平面图" className="w-8 h-6 object-cover rounded" />
                      <span className="text-[11px]" style={{ color: 'var(--accent-brass)' }}>已绑定基准 CAD</span>
                      <button type="button" disabled={isStage2Frozen} onClick={() => setBaseCadPlanUrl(undefined)} aria-label="清除基准平面图" className="p-0.5 rounded hover:bg-black/15 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed" style={{ color: 'var(--text-muted)' }}><X className="w-3 h-3" /></button>
                    </div>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button type="button" onClick={handleOpenMoodboard} title="关闭 SOP 弹窗并启动 1080P 空间物料情绪板工坊" className="wb-btn-secondary px-3 py-1.5 rounded-[9px] text-[11.5px] font-medium flex items-center gap-1.5 cursor-pointer" style={BRASS_OUTLINE_STYLE}>
                    <Palette className="w-3.5 h-3.5" /><span>✦ 制作空间物料情绪板 (1080P)</span>
                  </button>
                  <button type="button" disabled={isStage2Frozen} title={isStage2Frozen ? '阶段二方案已冻结，请先解冻或转为变更签证' : undefined} onClick={handleGenerateThreeOptions} className="wb-btn-secondary px-3 py-1.5 rounded-[9px] text-[11.5px] font-medium flex items-center gap-1.5 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed" style={BRASS_OUTLINE_STYLE}>
                    <RefreshCw className="w-3.5 h-3.5" /><span>✦ AI 自动生成 / 刷新三案对比（收纳 / 采光 / 成长）</span>
                  </button>
                  <button type="button" onClick={handleDispatchThreeOptionsToAgent} className="wb-btn-secondary px-3 py-1.5 rounded-[9px] text-[11.5px] font-medium flex items-center gap-1.5 cursor-pointer">
                    <Bot className="w-3.5 h-3.5" style={{ color: 'var(--accent-brass)' }} /><span>用智能体并发渲染 3 案平面</span>
                  </button>
                  <div className="flex items-center gap-1.5">
                    <div className="flex items-center rounded-[9px] p-0.5 text-[10.5px]" style={{ background: 'var(--bg-surface)', border: '1px solid var(--border-default)' }}>
                      {([['obsidian', '暗黑'], ['ivory', '宣纸']] as const).map(([id, label]) => (
                        <button key={id} type="button" onClick={() => setPptxTheme(id)} className="px-2 py-1 rounded-[7px] cursor-pointer" style={pptxTheme === id ? { background: 'var(--accent-brass-soft)', color: 'var(--accent-brass)' } : { color: 'var(--text-muted)' }}>{label}</button>
                      ))}
                    </div>
                    <button type="button" disabled={busy.pptx} onClick={handleExportFivePartPptx} className="wb-btn-primary px-3.5 py-1.5 rounded-[9px] text-[11.5px] flex items-center gap-1.5 cursor-pointer disabled:opacity-50">
                      {busy.pptx ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Presentation className="w-3.5 h-3.5" />}<span>一键导出五段式商业提案 (.pptx)</span>
                    </button>
                  </div>
                </div>
              </div>
              <FeedbackBanner feedback={feedbacks.pptx} onReveal={handleRevealPath} />
            </SectionCard>

            {/* 3 Side-by-Side Editable Concept Option Cards */}
            {sopState.conceptOptions.length === 0 ? (
              <div className="rounded-[14px] p-10 flex flex-col items-center justify-center text-center gap-4" style={{ background: 'var(--bg-base)', border: '1px dashed var(--border-strong)' }}>
                <div className="w-12 h-12 rounded-[14px] flex items-center justify-center" style={BRASS_SOFT_STYLE}><Layers className="w-6 h-6" /></div>
                <div className="max-w-lg space-y-1.5">
                  <h3 className="text-[15px] font-semibold">1 套设计师基准 CAD → A / B / C 三套差异化概念提案</h3>
                  <p className="text-[12px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>每个方案都清晰列出「解决了什么」「牺牲了什么」「一句话取舍」与「初步造价区间」，让业主在一次汇报会上快速定方案、不反复摇摆。</p>
                </div>
                <button type="button" disabled={isStage2Frozen} onClick={handleGenerateThreeOptions} className="wb-btn-primary px-4 py-2 rounded-[10px] text-[12px] flex items-center gap-1.5 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"><Sparkles className="w-4 h-4" /><span>✦ AI 立即生成三案对比（均衡 / 收纳 / 采光扩容）</span></button>
              </div>
            ) : (
              <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
                {sopState.conceptOptions.map((opt) => {
                  const previewSrc = opt.planImageUrl || sopState.baseCadPlanUrl
                  const isRec = Boolean(opt.recommended)
                  const roCls = isStage2Frozen ? 'opacity-80 cursor-default' : ''
                  return (
                    <article key={opt.optionId} className="rounded-[14px] p-4 flex flex-col gap-3 transition-[border-color,box-shadow]" style={{ background: 'var(--bg-base)', border: isRec ? '1.5px solid var(--accent-brass-border)' : '1px solid var(--border-default)', boxShadow: isRec ? '0 10px 28px -12px var(--accent-brass-soft)' : undefined }}>
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <span className={`w-7 h-7 rounded-[8px] text-[13px] font-bold flex items-center justify-center ${isRec ? 'wb-btn-primary' : ''}`} style={isRec ? undefined : { background: 'var(--accent-brass-soft)', color: 'var(--accent-brass)' }}>{opt.optionId}</span>
                          <span className={`px-2 py-0.5 rounded-full text-[10.5px] font-medium ${opt.source === 'designer-cad' ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border border-emerald-500/30' : 'border'}`} style={opt.source === 'ai-variant' ? BRASS_SOFT_STYLE : undefined}>
                            {opt.source === 'designer-cad' ? '设计师 CAD 基准' : 'AI 差异衍生'}
                          </span>
                        </div>
                        <button type="button" disabled={isStage2Frozen} title={isStage2Frozen ? '阶段二方案已冻结，请先解冻后再调整推荐方案' : undefined} onClick={() => handleToggleRecommendedOption(opt.optionId)} className={`px-2.5 py-1 rounded-full text-[11px] font-medium flex items-center gap-1 cursor-pointer transition-colors disabled:opacity-50 disabled:cursor-not-allowed ${isRec ? 'wb-btn-primary' : 'wb-btn-secondary'}`}>
                          <Star className="w-3.5 h-3.5" fill={isRec ? 'currentColor' : 'none'} /><span>{isRec ? '已设为推荐方案' : '设为推荐方案'}</span>
                        </button>
                      </div>
                      {previewSrc && (
                        <div className="w-full h-32 rounded-[10px] overflow-hidden" style={{ background: 'var(--bg-canvas)', border: '1px solid var(--border-subtle)' }}>
                          <img src={previewSrc} alt={opt.title} className="w-full h-full object-contain" />
                        </div>
                      )}
                      <FieldRow label="方案标题" labelClass="text-[10.5px] font-medium">
                        <input value={opt.title} readOnly={isStage2Frozen} onChange={(e) => handleUpdateOption(opt.optionId, { title: e.target.value })} className={`apple-input w-full rounded-[9px] px-2.5 py-1.5 text-[12.5px] font-semibold ${roCls}`} />
                      </FieldRow>
                      <div className="grid grid-cols-12 gap-2">
                        <FieldRow label="核心聚焦标签" className="col-span-7">
                          <input value={opt.focusTag} readOnly={isStage2Frozen} onChange={(e) => handleUpdateOption(opt.optionId, { focusTag: e.target.value })} className={`apple-input w-full rounded-[8px] px-2.5 py-1 text-[11.5px] ${roCls}`} />
                        </FieldRow>
                        <FieldRow label="初步造价区间" className="col-span-5">
                          <input value={opt.budgetRangeWan} readOnly={isStage2Frozen} onChange={(e) => handleUpdateOption(opt.optionId, { budgetRangeWan: e.target.value })} className={`apple-input w-full rounded-[8px] px-2.5 py-1 text-[11.5px] font-semibold tabular-nums ${roCls}`} />
                        </FieldRow>
                      </div>
                      <FieldRow label="动线与空间布局概述">
                        <textarea rows={2} value={opt.circulationSummary} readOnly={isStage2Frozen} onChange={(e) => handleUpdateOption(opt.optionId, { circulationSummary: e.target.value })} className={`apple-input w-full rounded-[9px] px-2.5 py-1.5 text-[11.5px] leading-relaxed resize-y ${roCls}`} />
                      </FieldRow>
                      <FieldRow label="✓ 解决了什么（每行一条）" labelClass="text-[10.5px] font-semibold text-emerald-700 dark:text-emerald-400" labelStyle={undefined}>
                        <textarea rows={3} value={opt.solves.join('\n')} readOnly={isStage2Frozen} onChange={(e) => handleUpdateOption(opt.optionId, { solves: e.target.value.split('\n') })} onBlur={(e) => { if (!isStage2Frozen) handleUpdateOption(opt.optionId, { solves: parseMultilineBullets(e.target.value) }) }} className={`apple-input w-full rounded-[9px] px-2.5 py-1.5 text-[11px] leading-relaxed resize-y ${roCls}`} />
                      </FieldRow>
                      <FieldRow label="△ 牺牲了什么 / 权衡代价（每行一条）" labelClass="text-[10.5px] font-semibold text-amber-700 dark:text-amber-400" labelStyle={undefined}>
                        <textarea rows={2} value={opt.sacrifices.join('\n')} readOnly={isStage2Frozen} onChange={(e) => handleUpdateOption(opt.optionId, { sacrifices: e.target.value.split('\n') })} onBlur={(e) => { if (!isStage2Frozen) handleUpdateOption(opt.optionId, { sacrifices: parseMultilineBullets(e.target.value) }) }} className={`apple-input w-full rounded-[9px] px-2.5 py-1.5 text-[11px] leading-relaxed resize-y ${roCls}`} />
                      </FieldRow>
                      <FieldRow label="一句话取舍（汇报金句）" labelClass="text-[10.5px] font-semibold" labelStyle={{ color: 'var(--accent-brass)' }}>
                        <input value={opt.oneLineTradeoff} readOnly={isStage2Frozen} onChange={(e) => handleUpdateOption(opt.optionId, { oneLineTradeoff: e.target.value })} className={`apple-input w-full rounded-[8px] px-2.5 py-1.5 text-[11.5px] ${roCls}`} />
                      </FieldRow>
                      <div className="pt-2 space-y-1" style={{ borderTop: '1px solid var(--border-subtle)' }}>
                        <label className="text-[10.5px] block" style={{ color: 'var(--text-muted)' }}>{isRec ? '★ 设计师主推理由（将写入商业提案结论页）' : '备选说明 / 推荐备注（可选）'}</label>
                        <textarea rows={2} value={opt.recommendReason ?? ''} readOnly={isStage2Frozen} placeholder="填写向业主推荐该方案的核心依据..." onChange={(e) => handleUpdateOption(opt.optionId, { recommendReason: e.target.value })} className={`apple-input w-full rounded-[8px] px-2.5 py-1.5 text-[11px] leading-relaxed resize-y ${roCls}`} />
                      </div>
                    </article>
                  )
                })}
              </div>
            )}

            {/* Stage 2 Interactive Budget Trade-Off Simulator */}
            <CollapsibleCard
              expanded={tradeoffExpanded} onToggle={() => setTradeoffExpanded((p) => !p)}
              icon={<Calculator className="w-4 h-4 shrink-0" style={{ color: 'var(--accent-brass)' }} />}
              title="预算超支实时减配试算器（Budget Trade-Off Simulator）"
              badges={(
                <>
                  <span className="px-2 py-0.5 rounded-full text-[10.5px] font-medium tabular-nums" style={{ background: 'var(--accent-brass-soft)', color: 'var(--accent-brass)' }}>已勾 {budgetSimStats.appliedCount} / {budgetTradeoffs.length} 项</span>
                  {budgetSimStats.appliedDeltaCny !== 0 && (
                    <span className={`px-2 py-0.5 rounded-full text-[10.5px] font-semibold tabular-nums border ${budgetSimStats.appliedDeltaCny < 0 ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border-emerald-500/35' : 'bg-rose-500/15 text-rose-600 dark:text-rose-400 border-rose-500/35'}`}>
                      {budgetSimStats.appliedDeltaCny < 0 ? '累计节省 ' : '累计增配 '}{formatWanDelta(budgetSimStats.appliedDeltaCny)}
                    </span>
                  )}
                  {isStage2Frozen && <span className="px-2 py-0.5 rounded-full text-[10px] font-medium bg-amber-500/10 text-amber-700 dark:text-amber-400 border border-amber-500/30 flex items-center gap-1"><Lock className="w-2.5 h-2.5" />方案已冻结只读</span>}
                </>
              )}
              actions={(
                <button
                  type="button" disabled={isStage2Frozen}
                  title={isStage2Frozen ? '阶段二方案已冻结，请先解冻后再重置减配池' : '根据当前任务书面积与需求重新生成 12 项减配池'}
                  onClick={() => { resetBudgetTradeoffsFromBrief(); pushToast({ kind: 'info', title: '已按当前任务书重置 12 项减配池' }) }}
                  className="wb-btn-secondary px-2.5 py-1 rounded-[8px] text-[11px] font-medium flex items-center gap-1 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                ><RotateCcw className="w-3 h-3" /><span>按当前任务书重置 12 项减配池</span></button>
              )}
            >
              {/* Live Telemetry Strip */}
              <div className="rounded-[12px] p-3.5 space-y-3" style={SURFACE_STYLE}>
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 items-center">
                  {[
                    { label: '当前预算基准', val: `¥${budgetSimStats.baseWan.toFixed(1)} 万`, cls: '' },
                    { label: '已累计节省 / 调整', val: formatWanDelta(budgetSimStats.appliedDeltaCny), cls: budgetSimStats.appliedDeltaCny < 0 ? 'text-emerald-700 dark:text-emerald-400' : budgetSimStats.appliedDeltaCny > 0 ? 'text-rose-600 dark:text-rose-400' : '' },
                    { label: '调整后预估造价', val: `¥${budgetSimStats.adjustedWan.toFixed(1)} 万`, cls: budgetSimStats.statusLevel === 'ok' ? 'text-emerald-700 dark:text-emerald-400' : budgetSimStats.statusLevel === 'warn' ? 'text-amber-700 dark:text-amber-400' : 'text-rose-600 dark:text-rose-400' }
                  ].map((m) => (
                    <div key={m.label} className="p-2.5 rounded-[10px]" style={{ background: 'var(--bg-base)' }}>
                      <div className="text-[10.5px]" style={{ color: 'var(--text-muted)' }}>{m.label}</div>
                      <div className={`text-[16px] font-bold tabular-nums mt-0.5 ${m.cls}`}>{m.val}</div>
                    </div>
                  ))}
                  <div className="p-2.5 rounded-[10px] space-y-1" style={{ background: 'var(--bg-base)' }}>
                    <label htmlFor="dw-target-budget-wan" className="text-[10.5px] block" style={{ color: 'var(--text-muted)' }}>业主心理红线目标 (万元)</label>
                    <input
                      id="dw-target-budget-wan" type="number" min={1} max={5000} step={1} disabled={isStage2Frozen} value={targetBudgetWan}
                      onChange={(e) => { const v = Number(e.target.value); if (Number.isFinite(v) && v >= 0) setTargetBudgetWan(v) }}
                      className="apple-input w-full rounded-[7px] px-2 py-1 text-[13px] font-bold font-mono tabular-nums disabled:opacity-60 disabled:cursor-not-allowed"
                    />
                  </div>
                </div>
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                    <span className={`font-medium ${budgetSimStats.statusLevel === 'ok' ? 'text-emerald-700 dark:text-emerald-400' : budgetSimStats.statusLevel === 'warn' ? 'text-amber-700 dark:text-amber-400' : 'text-rose-600 dark:text-rose-400'}`}>
                      {budgetSimStats.statusLevel === 'ok'
                        ? `✓ 已控制在业主红线目标 ¥${budgetSimStats.effectiveTargetWan} 万以内（余量 ${Math.abs(budgetSimStats.diffToTargetWan).toFixed(1)} 万）`
                        : `⚠ 当前预估超出业主红线目标 ${budgetSimStats.diffToTargetWan.toFixed(1)} 万，建议勾选下方高性价比减配项`}
                    </span>
                    <span className="tabular-nums font-mono" style={{ color: 'var(--text-muted)' }}>{budgetSimStats.adjustedWan.toFixed(1)} / {budgetSimStats.effectiveTargetWan} 万</span>
                  </div>
                  <div className="w-full h-2 rounded-full overflow-hidden" style={{ background: 'var(--bg-base)' }}>
                    <div className={`h-full rounded-full transition-[width,background-color] duration-300 ease-out ${budgetSimStats.statusLevel === 'ok' ? 'bg-emerald-500' : budgetSimStats.statusLevel === 'warn' ? 'bg-amber-500' : 'bg-rose-500'}`} style={{ width: `${budgetSimStats.progressPct}%` }} />
                  </div>
                </div>
              </div>

              {/* Category Filter Pills + Add Custom Toggle (single Plus icon, no double + +) */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  {BUDGET_TRADEOFF_CATEGORIES.map((cat) => {
                    const count = cat === '全部' ? budgetTradeoffs.length : budgetTradeoffs.filter((i) => i.category === cat).length
                    return (
                      <button key={cat} type="button" onClick={() => setTradeoffCategoryFilter(cat)} className="px-2.5 py-1 rounded-full text-[11px] font-medium cursor-pointer transition-colors" style={tradeoffCategoryFilter === cat ? BRASS_SOFT_STYLE : { background: 'var(--bg-surface)', border: '1px solid var(--border-default)', color: 'var(--text-secondary)' }}>
                        {cat} ({count})
                      </button>
                    )
                  })}
                </div>
                <button type="button" disabled={isStage2Frozen} onClick={() => setCustomTradeoffOpen((p) => !p)} className="wb-btn-secondary px-2.5 py-1 rounded-[8px] text-[11px] font-medium flex items-center gap-1 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed">
                  <Plus className="w-3.5 h-3.5" /><span>{customTradeoffOpen ? '收起自定义表单' : '添加自定义减配/增配项'}</span>
                </button>
              </div>

              {customTradeoffOpen && !isStage2Frozen && (
                <form onSubmit={handleAddCustomTradeoff} className="p-3 rounded-[11px] grid grid-cols-1 sm:grid-cols-12 gap-2 items-end" style={{ background: 'var(--bg-surface)', border: '1px solid var(--accent-brass-border)' }}>
                  <FieldRow label="项目名称 *" className="sm:col-span-3">
                    <input value={customDraft.title} onChange={(e) => setCustomDraft((p) => ({ ...p, title: e.target.value }))} placeholder="如：定制木饰面 → 局部格栅" className="apple-input w-full rounded-[8px] px-2.5 py-1.5 text-[11.5px]" />
                  </FieldRow>
                  <FieldRow label="分类" className="sm:col-span-2">
                    <select value={customDraft.category} onChange={(e) => setCustomDraft((p) => ({ ...p, category: e.target.value as BudgetTradeoffCategory }))} className="apple-input w-full rounded-[8px] px-2 py-1.5 text-[11.5px]">
                      {BUDGET_TRADEOFF_CATEGORIES.filter((c): c is BudgetTradeoffCategory => c !== '全部').map((cat) => <option key={cat} value={cat}>{cat}</option>)}
                    </select>
                  </FieldRow>
                  <FieldRow label="原配方案" className="sm:col-span-2">
                    <input value={customDraft.baseline} onChange={(e) => setCustomDraft((p) => ({ ...p, baseline: e.target.value }))} placeholder="全墙实木护墙" className="apple-input w-full rounded-[8px] px-2.5 py-1.5 text-[11.5px]" />
                  </FieldRow>
                  <FieldRow label="优化方案" className="sm:col-span-2">
                    <input value={customDraft.downgrade} onChange={(e) => setCustomDraft((p) => ({ ...p, downgrade: e.target.value }))} placeholder="局部格栅 + 乳胶漆" className="apple-input w-full rounded-[8px] px-2.5 py-1.5 text-[11.5px]" />
                  </FieldRow>
                  <FieldRow label="变动金额 (元, 负省)" className="sm:col-span-2">
                    <input type="number" step={500} value={customDraft.deltaCny} onChange={(e) => setCustomDraft((p) => ({ ...p, deltaCny: e.target.value }))} placeholder="-12000" className="apple-input w-full rounded-[8px] px-2.5 py-1.5 text-[11.5px] font-mono tabular-nums" />
                  </FieldRow>
                  <div className="sm:col-span-1"><button type="submit" className="wb-btn-primary w-full py-1.5 rounded-[8px] text-[11.5px] cursor-pointer">添加</button></div>
                  <div className="sm:col-span-12">
                    <input value={customDraft.note} onChange={(e) => setCustomDraft((p) => ({ ...p, note: e.target.value }))} placeholder="可选备注：向业主解释该减配项的视觉保真度或后期维护优势…" className="apple-input w-full rounded-[8px] px-2.5 py-1 text-[11px]" />
                  </div>
                </form>
              )}

              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-2.5 max-h-[420px] overflow-y-auto pr-1">
                {filteredBudgetTradeoffs.map((item) => {
                  const isSaving = item.deltaCny < 0
                  return (
                    <div key={item.id} className="p-3 rounded-[11px] flex flex-col justify-between gap-2 transition-colors" style={{ background: item.applied ? 'var(--bg-elevated)' : 'var(--bg-surface)', border: item.applied ? (isSaving ? '1px solid rgba(16, 185, 129, 0.45)' : '1px solid rgba(244, 63, 94, 0.4)') : '1px solid var(--border-subtle)' }}>
                      <div className="space-y-1.5">
                        <div className="flex items-start justify-between gap-2">
                          <button type="button" disabled={isStage2Frozen} onClick={() => toggleBudgetTradeoff(item.id)} className="flex items-start gap-2 text-left flex-1 min-w-0 cursor-pointer disabled:cursor-not-allowed">
                            <CheckBoxSquare checked={item.applied} />
                            <div className="min-w-0">
                              <div className="text-[12px] font-semibold leading-snug">{item.title}</div>
                              <span className="inline-block mt-1 px-1.5 py-0.5 rounded text-[9.5px]" style={{ background: 'var(--bg-base)', color: 'var(--text-muted)' }}>{item.category}</span>
                            </div>
                          </button>
                          <div className="flex items-center gap-1 shrink-0">
                            <span className={`px-1.5 py-0.5 rounded text-[11px] font-bold font-mono tabular-nums ${isSaving ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400' : 'bg-rose-500/15 text-rose-600 dark:text-rose-400'}`}>{formatWanDelta(item.deltaCny)}</span>
                            {!isStage2Frozen && <button type="button" onClick={() => deleteBudgetTradeoff(item.id)} aria-label={`删除减配项 ${item.title}`} className="p-1 rounded text-rose-600 dark:text-rose-400 hover:bg-rose-500/15 cursor-pointer"><Trash2 className="w-3 h-3" /></button>}
                          </div>
                        </div>
                        <div className="text-[10.5px] leading-relaxed p-2 rounded-[8px] space-y-1" style={{ background: 'var(--bg-base)', color: 'var(--text-secondary)' }}>
                          <div><span style={{ color: 'var(--text-muted)' }}>原配：</span>{item.baselineSpec}</div>
                          <div><span style={{ color: 'var(--accent-brass)' }}>优化 → </span>{item.downgradeSpec}</div>
                        </div>
                      </div>
                      {item.note && <div className="text-[10px] leading-snug" style={{ color: 'var(--text-muted)' }}>提示：{item.note}</div>}
                    </div>
                  )
                })}
              </div>

              <div className="px-3 py-2 rounded-[10px] text-[11px] flex items-center gap-2" style={{ background: 'var(--accent-brass-soft)', border: '1px solid var(--accent-brass-border)', color: 'var(--text-primary)' }}>
                <Info className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--accent-brass)' }} />
                <span>勾选的减配项将自动写入「六表联动 Excel 报价 Sheet 1（含实时 SUM 公式）」与「五段式提案 PPTX 减配对照页」。</span>
              </div>
            </CollapsibleCard>
          </div>
        )}

        {/* ==================== STAGE 3: CAD COLORIZE & 9 DRAWINGS + 6-SHEET EXCEL + BATCH MATRIX ==================== */}
        {activeStage === 'stage3-deepening' && (
          <div className="space-y-4">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
              {/* Left Panel: CAD Colorizer Studio */}
              <section ref={colorizePanelRef} className="lg:col-span-7 rounded-[14px] p-4 space-y-4" style={CARD_STYLE}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2"><PenTool className="w-4 h-4" style={{ color: 'var(--accent-brass)' }} /><h3 className="text-[13.5px] font-semibold">CAD 线稿 → AI 材质彩图工坊</h3></div>
                  <span className="text-[10.5px] px-2 py-0.5 rounded-full" style={{ background: 'var(--accent-brass-soft)', color: 'var(--accent-brass)' }}>保留尺寸标注 · 业主一看就懂</span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  {COLORIZE_MODE_META.map((m) => {
                    const active = colorizeMode === m.id
                    return (
                      <button key={m.id} type="button" onClick={() => setColorizeMode(m.id)} className="p-2.5 rounded-[10px] text-left transition-colors cursor-pointer" style={active ? { background: 'var(--accent-brass-soft)', border: '1px solid var(--accent-brass-border)', color: 'var(--text-primary)' } : { background: 'var(--bg-surface)', border: '1px solid var(--border-default)', color: 'var(--text-secondary)' }}>
                        <div className="text-[12px] font-semibold" style={active ? { color: 'var(--accent-brass)' } : undefined}>{m.label}</div>
                        <div className="text-[10.5px] mt-0.5 leading-snug opacity-85 line-clamp-2">{m.hint}</div>
                      </button>
                    )
                  })}
                </div>

                <div className="p-3 rounded-[11px] space-y-2.5" style={SURFACE_STYLE}>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[11.5px] font-medium">选择源 CAD 施工线稿（PNG / JPG）</span>
                    <input ref={colorizeFileInputRef} type="file" accept="image/png,image/jpeg,image/webp" onChange={handleUploadColorizeSource} className="hidden" />
                    <button type="button" onClick={() => colorizeFileInputRef.current?.click()} className="wb-btn-secondary px-2.5 py-1 rounded-[8px] text-[11px] font-medium flex items-center gap-1 cursor-pointer"><Upload className="w-3.5 h-3.5" /><span>上传本地 CAD 图</span></button>
                  </div>
                  {(sopState.baseCadPlanUrl || projectPlanCandidates.length > 0) && (
                    <div className="flex items-center gap-2 overflow-x-auto pb-1">
                      {[
                        ...(sopState.baseCadPlanUrl ? [{ key: 'base-cad', url: sopState.baseCadPlanUrl, label: '基准 CAD 图', alt: '阶段二基准 CAD' }] : []),
                        ...projectPlanCandidates.slice(0, 8).filter((a) => Boolean(a.previewUrl)).map((a) => ({ key: a.id, url: a.previewUrl!, label: a.name, alt: a.name }))
                      ].map((cand) => (
                        <button key={cand.key} type="button" onClick={() => { setColorizeSourceUrl(cand.url); setColorizeResult(null) }} className="shrink-0 w-24 rounded-[8px] overflow-hidden text-left cursor-pointer transition-colors" style={{ border: colorizeSourceUrl === cand.url ? '2px solid var(--accent-brass)' : '1px solid var(--border-default)', background: 'var(--bg-base)' }}>
                          <img src={cand.url} alt={cand.alt} className="w-full h-14 object-cover" />
                          <div className="px-1.5 py-0.5 text-[9.5px] truncate">{cand.label}</div>
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <div className="p-3 rounded-[11px] space-y-2" style={SURFACE_STYLE}>
                    <div className="flex items-center justify-between text-[11.5px]">
                      <span className="font-medium">线稿与尺寸标注锁定强度</span>
                      <span className="font-mono font-semibold tabular-nums px-1.5 py-0.5 rounded" style={{ background: 'var(--accent-brass-soft)', color: 'var(--accent-brass)' }}>{linePreservationPct}%</span>
                    </div>
                    <input type="range" min={35} max={95} step={1} value={linePreservationPct} onChange={(e) => setLinePreservationPct(Number(e.target.value))} aria-label="线稿与尺寸标注锁定强度" className="w-full accent-amber-500 cursor-pointer h-1.5" />
                    <div className="flex justify-between text-[10px]" style={{ color: 'var(--text-muted)' }}><span>35% 丰富材质渲染</span><span>72% 推荐平衡</span><span>95% 强锁 CAD 线稿</span></div>
                  </div>
                  <div className="p-3 rounded-[11px] space-y-1.5" style={SURFACE_STYLE}>
                    <label className="text-[11.5px] font-medium block">补充材质 / 色调微调（可选）</label>
                    <input value={extraMaterialHint} onChange={(e) => setExtraMaterialHint(e.target.value)} placeholder={brief ? `已自动带入「${brief.stylePalette.styleName}」配色，可补充如人字拼橡木/深蓝柜门…` : '如：暖橡木鱼骨拼地板、浅灰哑光防油污砖、高显指灯带…'} className="apple-input w-full rounded-[8px] px-2.5 py-1.5 text-[11.5px]" />
                  </div>
                </div>

                <button type="button" disabled={busy.colorize || !colorizeSourceUrl} onClick={handleRunColorizeCad} className="wb-btn-primary w-full py-2.5 rounded-[11px] text-[12.5px] flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50">
                  {busy.colorize ? <><Loader2 className="w-4 h-4 animate-spin" /><span>正在锁定 CAD 线稿并合成 AI 材质彩图…</span></> : <><Sparkles className="w-4 h-4" /><span>✦ 生成保留尺寸线稿的 AI 材质彩图</span></>}
                </button>

                {colorizeResult?.outputPreviewUrl && colorizeSourceUrl ? (
                  <div className="space-y-2.5">
                    <BeforeAfterCompare beforeUrl={colorizeSourceUrl} afterUrl={colorizeResult.outputPreviewUrl} />
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                      <span style={{ color: 'var(--text-secondary)' }}>引擎：{colorizeResult.engineUsed} · 耗时 <span className="tabular-nums">{(colorizeResult.elapsedMs / 1000).toFixed(1)}s</span></span>
                      <button type="button" onClick={() => handleRevealPath(colorizeResult.outputPath)} className="wb-btn-secondary px-2.5 py-1 rounded-[8px] text-[11px] flex items-center gap-1 cursor-pointer"><FolderOpen className="w-3.5 h-3.5" /><span>在访达中显示彩图</span></button>
                    </div>
                  </div>
                ) : colorizeSourceUrl ? (
                  <div className="relative w-full aspect-[16/10] rounded-[12px] overflow-hidden" style={{ background: 'var(--bg-canvas)', border: '1px solid var(--border-default)' }}>
                    <img src={colorizeSourceUrl} alt="已选源 CAD 施工线稿" className="w-full h-full object-contain" />
                    <div className="absolute bottom-2.5 left-2.5 px-2.5 py-1 rounded-full text-[10.5px] backdrop-blur-md" style={{ background: 'var(--glass-popover)', border: '1px solid var(--border-default)', color: 'var(--text-secondary)' }}>已载入源线稿 · 点击上方按钮生成材质彩图并激活拉杆对比</div>
                  </div>
                ) : (
                  <div className="w-full aspect-[16/9] rounded-[12px] flex flex-col items-center justify-center gap-2 text-center p-6" style={{ background: 'var(--bg-canvas)', border: '1px dashed var(--border-strong)' }}>
                    <Upload className="w-6 h-6 opacity-60" style={{ color: 'var(--accent-brass)' }} />
                    <div className="text-[12px] font-medium">尚未选择 CAD 施工线稿</div>
                    <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>上传 PNG / JPG 平面图、水电图或立面线稿，一键生成保留标注的材质彩图用于业主交底</div>
                  </div>
                )}

                <div className="px-3 py-2 rounded-[10px] bg-amber-500/10 border border-amber-500/35 text-[11px] flex items-center gap-2 text-amber-700 dark:text-amber-400">
                  <Info className="w-4 h-4 shrink-0" /><span>SOP 交底规范提示：AI 彩图仅用于沟通交底，尺寸点位以施工线稿为准。</span>
                </div>
              </section>

              {/* Right Panel: 9 Drawing Checklist + 6-Sheet Excel */}
              <section className="lg:col-span-5 flex flex-col gap-4">
                <SectionCard className="space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-[13px] font-semibold">9 项施工图深化校审清单</h3>
                    <span className="text-[11.5px] font-semibold tabular-nums text-emerald-700 dark:text-emerald-400">{checkedDrawingCount} / {DRAWING_CHECKLIST_ITEMS.length}</span>
                  </div>
                  <div className="w-full h-1.5 rounded-full overflow-hidden" style={{ background: 'var(--bg-surface)' }}>
                    <div className="h-full rounded-full transition-[width] duration-300 ease-out bg-emerald-500" style={{ width: `${Math.round((checkedDrawingCount / DRAWING_CHECKLIST_ITEMS.length) * 100)}%` }} />
                  </div>
                  <div className="space-y-1.5 max-h-[410px] overflow-y-auto pr-1">
                    {DRAWING_CHECKLIST_ITEMS.map((item) => {
                      const checked = Boolean(sopState.drawingChecklist[item.id])
                      return (
                        <div key={item.id} className="p-2.5 rounded-[10px] flex items-start gap-2.5 transition-colors" style={{ background: checked ? 'var(--bg-elevated)' : 'var(--bg-surface)', border: checked ? '1px solid rgba(16, 185, 129, 0.35)' : '1px solid var(--border-subtle)' }}>
                          <button type="button" onClick={() => toggleDrawingCheck(item.id)} aria-label={`勾选 ${item.title}`} className="cursor-pointer"><CheckBoxSquare checked={checked} size="md" /></button>
                          <div className="flex-1 min-w-0 cursor-pointer" onClick={() => toggleDrawingCheck(item.id)}>
                            <div className="flex items-center gap-1.5">
                              <span className="text-[10px] font-mono px-1 py-0.5 rounded" style={{ background: 'var(--bg-base)', color: 'var(--text-muted)' }}>{String(item.index).padStart(2, '0')}</span>
                              <span className={`text-[12px] font-semibold ${checked ? 'line-through opacity-75' : ''}`}>{item.title}</span>
                            </div>
                            <p className="text-[10.5px] mt-0.5 leading-snug" style={{ color: 'var(--text-secondary)' }}>{item.detail}</p>
                          </div>
                          {item.supportsAiColorize && item.colorizeMode && (
                            <button type="button" onClick={() => handleJumpToColorizeMode(item.colorizeMode!)} className="shrink-0 px-2 py-1 rounded-[7px] text-[10.5px] font-medium cursor-pointer transition-colors" style={BRASS_SOFT_STYLE}>去出彩图</button>
                          )}
                        </div>
                      )
                    })}
                  </div>
                </SectionCard>

                <SectionCard brassBorder className="space-y-3">
                  <div className="space-y-0.5">
                    <div className="flex items-center gap-2"><FileSpreadsheet className="w-4 h-4" style={{ color: 'var(--accent-brass)' }} /><h4 className="text-[13px] font-semibold">三件套 · 6 表互校工程预算 Excel</h4></div>
                    <p className="text-[11px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                      自动联动任务书面积（{brief?.areaM2 || 160}㎡）、风格（{brief?.stylePalette.styleName || '轻法式'}）与 {brief?.equipmentList.length || 0} 项全屋设备，直出三档动态公式报价 + 主材采购交期表 + 独立锁牌五金防替换表。
                    </p>
                  </div>
                  <button type="button" disabled={busy.excel} onClick={handleExportSixSheetExcel} className="wb-btn-primary w-full py-2.5 rounded-[10px] text-[12px] flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50">
                    {busy.excel ? <Loader2 className="w-4 h-4 animate-spin" /> : <FileSpreadsheet className="w-4 h-4" />}
                    <span>导出 6 表互校 Excel（三档造价 + 主材交期 + 五金单列防替换）</span>
                  </button>
                  <FeedbackBanner feedback={feedbacks.excel} onReveal={handleRevealPath} />
                </SectionCard>
              </section>
            </div>

            {/* Stage 3 Whole-House Batch Render Matrix */}
            <CollapsibleCard
              expanded={batchMatrixExpanded} onToggle={() => setBatchMatrixExpanded((p) => !p)}
              icon={<LayoutGrid className="w-4 h-4 shrink-0" style={{ color: 'var(--accent-brass)' }} />}
              title="全屋多空间一键列队出图矩阵（Whole-House Batch Render Matrix）"
              badges={(
                <>
                  <span className="px-2 py-0.5 rounded-full text-[10.5px] font-semibold tabular-nums" style={{ background: 'var(--accent-brass-soft)', color: 'var(--accent-brass)' }}>已选 {batchSelectedCount} / {batchRoomMatrix.length} 个空间</span>
                  {sopState.enforceRedlinesGlobally && redlines.length > 0 && <span className="px-2 py-0.5 rounded-full text-[10px] font-medium bg-rose-500/15 text-rose-600 dark:text-rose-400 border border-rose-500/35">已自动锁入 {redlines.length} 条红线</span>}
                </>
              )}
              actions={(
                <>
                  <button
                    type="button"
                    onClick={() => { regenerateBatchRoomMatrixFromBrief(); pushToast({ kind: 'success', title: '已按最新《设计任务书》生成全屋 9 空间分镜清单', detail: '每个空间提示词均已自动嵌入业主红线、功能刚需与风格色系' }) }}
                    className="wb-btn-secondary px-2.5 py-1.5 rounded-[9px] text-[11px] font-medium flex items-center gap-1.5 cursor-pointer" style={BRASS_OUTLINE_STYLE}
                  ><Sparkles className="w-3.5 h-3.5" /><span>✦ 按任务书生成全屋 9 空间分镜清单</span></button>
                  {batchRoomMatrix.length > 0 && <button type="button" onClick={handleToggleSelectAllBatchRooms} className="wb-btn-secondary px-2.5 py-1.5 rounded-[9px] text-[11px] cursor-pointer">{batchSelectedCount === batchRoomMatrix.length ? '取消全选' : '全选空间'}</button>}
                  {batchRoomMatrix.some((r) => r.status !== 'idle') && <button type="button" onClick={handleResetBatchRoomStatuses} className="wb-btn-secondary px-2.5 py-1.5 rounded-[9px] text-[11px] flex items-center gap-1 cursor-pointer"><RotateCcw className="w-3 h-3" /><span>重置状态</span></button>}
                  {batchDispatching ? (
                    <button type="button" onClick={handleCancelBatchMatrix} className="px-3 py-1.5 rounded-[9px] text-[11.5px] font-semibold flex items-center gap-1.5 cursor-pointer bg-rose-600 text-white hover:bg-rose-500"><StopCircle className="w-3.5 h-3.5" /><span>暂停 / 取消队列</span></button>
                  ) : (
                    <button type="button" disabled={batchSelectedCount === 0} onClick={handleDispatchBatchRoomMatrix} className="wb-btn-primary px-3 py-1.5 rounded-[9px] text-[11.5px] flex items-center gap-1.5 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"><Bot className="w-3.5 h-3.5" /><span>✦ 一键打包发送全屋清单给 AI 批量出图</span></button>
                  )}
                </>
              )}
            >
              {batchRoomMatrix.length === 0 ? (
                <div className="rounded-[12px] py-8 px-4 text-center space-y-2" style={{ background: 'var(--bg-surface)', border: '1px dashed var(--border-strong)' }}>
                  <div className="text-[12.5px] font-medium">尚未生成全屋多空间分镜清单</div>
                  <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>点击上方「✦ 按任务书生成全屋 9 空间分镜清单」，自动围绕业主红线与风格圣经编排入户、客厅、餐厅、中厨、主卧、衣帽间、书房、主卫、阳台分镜。</p>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
                  {batchRoomMatrix.map((item) => {
                    const st = item.status === 'running' ? { label: '生成中...', cls: 'bg-amber-500/15 text-amber-700 dark:text-amber-400 border-amber-500/35' }
                      : item.status === 'succeeded' ? { label: '已派发', cls: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border-emerald-500/35' }
                        : item.status === 'failed' ? { label: '失败', cls: 'bg-rose-500/15 text-rose-600 dark:text-rose-400 border-rose-500/35' }
                          : { label: '待执行', cls: '' }
                    return (
                      <article key={item.id} className="p-3 rounded-[11px] flex flex-col gap-2 transition-colors" style={{ background: item.selected ? 'var(--bg-elevated)' : 'var(--bg-surface)', border: item.selected ? '1px solid var(--accent-brass-border)' : '1px solid var(--border-subtle)' }}>
                        <div className="flex items-start justify-between gap-2">
                          <button type="button" onClick={() => updateBatchRoomItem(item.id, { selected: !item.selected })} className="flex items-start gap-2 text-left flex-1 min-w-0 cursor-pointer">
                            <CheckBoxSquare checked={item.selected} />
                            <div className="min-w-0"><div className="text-[12px] font-semibold truncate">{item.roomName}</div><div className="text-[10.5px] truncate" style={{ color: 'var(--text-muted)' }}>{item.angleLabel}</div></div>
                          </button>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <span className={`px-1.5 py-0.5 rounded text-[10px] font-medium border ${st.cls}`} style={item.status === 'idle' ? { background: 'var(--bg-base)', borderColor: 'var(--border-default)', color: 'var(--text-muted)' } : undefined}>{st.label}</span>
                            <button type="button" title={`单独派发「${item.roomName}」给 AI 出图`} onClick={() => handleDispatchSingleBatchRoom(item)} className="wb-btn-secondary px-2 py-1 rounded-[7px] text-[10.5px] font-medium flex items-center gap-1 cursor-pointer" style={BRASS_OUTLINE_STYLE}><Send className="w-3 h-3" /><span>单独派发</span></button>
                          </div>
                        </div>
                        <textarea rows={3} value={item.prompt} onChange={(e) => updateBatchRoomItem(item.id, { prompt: e.target.value })} aria-label={`${item.roomName} 出图提示词`} className="apple-input w-full rounded-[8px] px-2.5 py-1.5 text-[11px] leading-relaxed resize-y" />
                        {item.error && <div className="text-[10.5px] text-rose-600 dark:text-rose-400">{item.error}</div>}
                      </article>
                    )
                  })}
                </div>
              )}
            </CollapsibleCard>
          </div>
        )}

        {/* ==================== STAGE 4: CHANGE ORDERS & 6 PRE-DELIVERY CHECKS ==================== */}
        {activeStage === 'stage4-delivery' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
            {/* Left Panel: Change Order Ledger & >=3 Retrospective Alert */}
            <SectionCard className="lg:col-span-7 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-[13.5px] font-semibold">变更签证台账 & 费用变动监控</h3>
                <div className="flex items-center gap-2 text-[11.5px] tabular-nums">
                  <span className={`px-2 py-0.5 rounded-full font-semibold border ${changeOrderSummary.total >= 3 ? 'bg-rose-500/15 text-rose-600 dark:text-rose-400 border-rose-500/35' : ''}`} style={changeOrderSummary.total < 3 ? { background: 'var(--bg-surface)', borderColor: 'var(--border-default)', color: 'var(--text-secondary)' } : undefined}>
                    累计 {changeOrderSummary.total} 次（已签 {changeOrderSummary.signed}）
                  </span>
                  <span className={`px-2 py-0.5 rounded-full font-semibold ${changeOrderSummary.cumulativeDelta > 0 ? 'bg-amber-500/15 text-amber-700 dark:text-amber-400' : changeOrderSummary.cumulativeDelta < 0 ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400' : ''}`} style={changeOrderSummary.cumulativeDelta === 0 ? { background: 'var(--bg-surface)', color: 'var(--text-secondary)' } : undefined}>
                    累计费用变化：{formatCnyDelta(changeOrderSummary.cumulativeDelta)}
                  </span>
                </div>
              </div>

              {sopState.changeOrders.length >= 3 && (
                <div role="alert" className="p-3.5 rounded-[12px] border border-rose-500/50 bg-rose-500/15 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-start gap-2.5 text-rose-600 dark:text-rose-400">
                    <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5" />
                    <div className="text-[12px] font-semibold leading-relaxed">累计已发生 {sopState.changeOrders.length} 次变更签证（达到 SOP 复盘红线 ≥3 次）—— 请立即复盘阶段一需求定向是否存在遗漏！</div>
                  </div>
                  <button type="button" onClick={() => setSopActiveStage('stage1-brief')} className="px-3 py-1.5 rounded-[8px] text-[11.5px] font-semibold bg-rose-600 text-white hover:bg-rose-500 cursor-pointer shrink-0">回到阶段一复盘任务书</button>
                </div>
              )}

              <form onSubmit={handleAddChangeOrder} className="p-3 rounded-[11px] grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end" style={SURFACE_STYLE}>
                <FieldRow label="变更原因 *" labelClass="text-[10.5px] font-medium" labelStyle={{ color: 'var(--text-secondary)' }} className="sm:col-span-5">
                  <input value={coDraft.reason} onChange={(e) => setCoDraft((p) => ({ ...p, reason: e.target.value }))} placeholder="如：大酒柜增设嵌入式恒温照明电路" className="apple-input w-full rounded-[8px] px-2.5 py-1.5 text-[11.5px]" />
                </FieldRow>
                <FieldRow label="影响范围" labelClass="text-[10.5px] font-medium" labelStyle={{ color: 'var(--text-secondary)' }} className="sm:col-span-3">
                  <input value={coDraft.scope} onChange={(e) => setCoDraft((p) => ({ ...p, scope: e.target.value }))} placeholder="水电 / 定制 / 工期+2天" className="apple-input w-full rounded-[8px] px-2.5 py-1.5 text-[11.5px]" />
                </FieldRow>
                <FieldRow label="费用增减 ¥" labelClass="text-[10.5px] font-medium" labelStyle={{ color: 'var(--text-secondary)' }} className="sm:col-span-2">
                  <input type="number" step={100} value={coDraft.costInput} onChange={(e) => setCoDraft((p) => ({ ...p, costInput: e.target.value }))} placeholder="+3500" className="apple-input w-full rounded-[8px] px-2.5 py-1.5 text-[11.5px] font-mono tabular-nums" />
                </FieldRow>
                <div className="sm:col-span-2">
                  <button type="submit" className="wb-btn-primary w-full py-1.5 rounded-[8px] text-[11.5px] flex items-center justify-center gap-1 cursor-pointer"><Plus className="w-3.5 h-3.5" /><span>添加签证</span></button>
                </div>
              </form>

              {sopState.changeOrders.length === 0 ? (
                <div className="rounded-[12px] py-10 px-4 text-center space-y-1.5" style={{ background: 'var(--bg-surface)', border: '1px dashed var(--border-default)' }}>
                  <div className="text-[12.5px] font-medium">暂无工程变更签证记录</div>
                  <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>遵循「先签字后变更」原则，任何现场增减项均须登记签证单；累计达 3 次系统将自动触发阶段一需求复盘警报。</p>
                </div>
              ) : (
                <div className="space-y-2 max-h-[380px] overflow-y-auto pr-1">
                  {sopState.changeOrders.map((co) => {
                    const isSigned = co.status === 'signed'
                    return (
                      <div key={co.id} className="p-3 rounded-[11px] flex flex-wrap items-center justify-between gap-3" style={{ background: 'var(--bg-surface)', border: isSigned ? '1px solid rgba(16, 185, 129, 0.35)' : '1px solid var(--border-default)' }}>
                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-[10.5px] font-mono px-1.5 py-0.5 rounded font-semibold" style={{ background: 'var(--accent-brass-soft)', color: 'var(--accent-brass)' }}>{co.code}</span>
                            <span className="text-[12px] font-semibold break-words">{co.reason}</span>
                            <span className="text-[10.5px]" style={{ color: 'var(--text-muted)' }}>{co.date}</span>
                          </div>
                          <div className="flex flex-wrap items-center gap-2.5 text-[11px]">
                            <span style={{ color: 'var(--text-secondary)' }}>影响范围：{co.impactScope}</span>
                            <span className={`font-mono font-semibold tabular-nums ${co.costDeltaCny > 0 ? 'text-rose-600 dark:text-rose-400' : co.costDeltaCny < 0 ? 'text-emerald-700 dark:text-emerald-400' : ''}`}>{formatCnyDelta(co.costDeltaCny)}</span>
                          </div>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <button type="button" onClick={() => toggleChangeOrderSigned(co.id, brief?.clientName && brief.clientName !== '待确认业主' ? brief.clientName : '业主已确认')} className={`px-2.5 py-1 rounded-[8px] text-[11px] font-medium flex items-center gap-1 cursor-pointer transition-colors border ${isSigned ? 'bg-emerald-500/15 border-emerald-500/35 text-emerald-700 dark:text-emerald-400' : 'wb-btn-secondary'}`}>
                            <CheckCircle2 className="w-3.5 h-3.5" /><span>{isSigned ? `客户已签字${co.signedBy ? ` (${co.signedBy})` : ''}` : '标记客户已签字'}</span>
                          </button>
                          <button type="button" onClick={() => deleteChangeOrder(co.id)} aria-label={`删除变更签证 ${co.code}`} className="p-1.5 rounded-[8px] text-rose-600 dark:text-rose-400 hover:bg-rose-500/15 cursor-pointer transition-colors"><Trash2 className="w-3.5 h-3.5" /></button>
                        </div>
                      </div>
                    )
                  })}
                </div>
              )}
            </SectionCard>

            {/* Right Panel: Pre-Delivery 6 Checks + 4 Stage Gates + Export SOP Report */}
            <section className="lg:col-span-5 flex flex-col gap-4">
              <SectionCard className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-[13px] font-semibold">《交付前 6 项自查单（打印随图）》</h3>
                  <span className="text-[11.5px] font-semibold tabular-nums text-emerald-700 dark:text-emerald-400">{checkedPreDeliveryCount} / {PRE_DELIVERY_CHECKS.length} 已勾</span>
                </div>
                <div className="w-full h-1.5 rounded-full overflow-hidden" style={{ background: 'var(--bg-surface)' }}>
                  <div className="h-full rounded-full transition-[width] duration-300 ease-out bg-emerald-500" style={{ width: `${Math.round((checkedPreDeliveryCount / PRE_DELIVERY_CHECKS.length) * 100)}%` }} />
                </div>
                <div className="space-y-2">
                  {PRE_DELIVERY_CHECKS.map((check) => {
                    const checked = Boolean(sopState.preDeliveryChecks[check.id])
                    return (
                      <button key={check.id} type="button" onClick={() => togglePreDeliveryCheck(check.id)} className="w-full p-2.5 rounded-[10px] flex items-center justify-between gap-2 text-left cursor-pointer transition-colors" style={{ background: checked ? 'var(--bg-elevated)' : 'var(--bg-surface)', border: checked ? '1px solid rgba(16, 185, 129, 0.35)' : '1px solid var(--border-subtle)' }}>
                        <div className="flex items-center gap-2.5 min-w-0"><CheckBoxSquare checked={checked} size="md" /><span className="text-[12px] font-medium truncate">{check.label}</span></div>
                        <span className="text-[10.5px] shrink-0" style={{ color: 'var(--text-muted)' }}>{check.stageHint}</span>
                      </button>
                    )
                  })}
                </div>
              </SectionCard>

              <SectionCard className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <h4 className="text-[12.5px] font-semibold">四阶段确认闸门汇总</h4>
                  <span className="text-[11px] tabular-nums" style={{ color: 'var(--accent-brass)' }}>{confirmedStageCount} / 4 已签字冻结</span>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  {SOP_STAGES.map((stage) => {
                    const conf = sopState.stageConfirmations[stage.id], confirmed = Boolean(conf?.confirmed)
                    const gateCheck = canConfirmSopStage(sopState, stage.id), isBlocked = !confirmed && !gateCheck.ok
                    return (
                      <button
                        key={stage.id} type="button" aria-disabled={isBlocked}
                        title={isBlocked ? gateCheck.reason : confirmed ? '点击解冻（若下游确认点已签字将同步解冻）' : '点击标记签字确认'}
                        onClick={() => toggleStageConfirmation(stage.id)}
                        className={`p-2.5 rounded-[10px] text-left transition-colors ${isBlocked ? 'opacity-60 cursor-not-allowed' : 'cursor-pointer'}`}
                        style={{ background: 'var(--bg-surface)', border: confirmed ? '1px solid rgba(16, 185, 129, 0.35)' : isBlocked ? '1px dashed var(--border-default)' : '1px solid var(--border-subtle)' }}
                      >
                        <div className="flex items-center justify-between gap-1">
                          <span className="text-[11px] font-semibold truncate">{stage.gateLabel}</span>
                          {confirmed ? <CheckCircle2 className="w-3.5 h-3.5 shrink-0 text-emerald-700 dark:text-emerald-400" />
                            : isBlocked ? <Lock className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--text-muted)' }} />
                              : <span className="w-3.5 h-3.5 rounded-full border shrink-0" style={{ borderColor: 'var(--border-strong)' }} />}
                        </div>
                        <div className="text-[10px] mt-1 truncate" style={{ color: 'var(--text-muted)' }}>
                          {confirmed ? `已确认 ${formatShortTimestamp(conf?.confirmedAt)}` : isBlocked ? '需先通过前置确认点' : '点击标记签字确认'}
                        </div>
                      </button>
                    )
                  })}
                </div>
              </SectionCard>

              <SectionCard brassBorder className="space-y-3">
                <div className="space-y-0.5">
                  <div className="flex items-center gap-2"><Printer className="w-4 h-4" style={{ color: 'var(--accent-brass)' }} /><h4 className="text-[13px] font-semibold">打印随图归档 · 全案 SOP 交付手册</h4></div>
                  <p className="text-[11px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>一键汇总九维度任务书、业主红线、三案比选结论、9 项图纸校审、变更签证台账与 6 项交付自查单，生成 A4 打印版离线 HTML 并自动在浏览器打开。</p>
                </div>
                <button type="button" disabled={busy.report} onClick={handleExportSopReport} className="wb-btn-primary w-full py-2.5 rounded-[10px] text-[12px] flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50">
                  {busy.report ? <Loader2 className="w-4 h-4 animate-spin" /> : <Printer className="w-4 h-4" />}
                  <span>✦ 导出可打印《设计任务书 + 开工交底 + 6 项自查单》</span>
                </button>
                <FeedbackBanner feedback={feedbacks['sop-report']} onReveal={handleRevealPath} />
              </SectionCard>
            </section>
          </div>
        )}
      </div>
    </ModalShell>
  )
}

export default DesignerSopModal
