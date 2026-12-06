import React, { useEffect, useMemo, useState } from 'react'
import {
  Presentation, FileSpreadsheet, Globe2, FileCode2, Loader2, CheckCircle2,
  FolderOpen, Sparkles, Check, ClipboardCheck, Building2, Smartphone,
  MessageSquareQuote, LayoutGrid, Settings2
} from 'lucide-react'
import { useWorkbenchStore } from '../store/useWorkbenchStore'
import { STYLE_BIBLE_PRESETS } from '../../../shared/assets/fixtureStyleCatalog'
import type { InspirationGalleryItem } from '../../../shared/bridgeApi'
import { ModalShell } from './shared/ModalShell'

interface Props { open: boolean; onClose: () => void }
interface ExportLog { kind: string; path: string; summary: string }
type BusyKey = 'pptx' | 'xlsx' | 'vr' | 'html' | 'sop' | 'questionnaire' | 'review-pack'

const clampArea = (v: number) => Math.max(25, Math.min(3000, Math.round(v)))
const SESSION_ERR = (what: string) => `当前未连接桌面端项目会话，请先打开或初始化本地项目后再${what}。`
const BRIDGE_ERR = (what: string) => `当前未连接桌面端桥接接口，请在桌面客户端中${what}。`
const IMG_ERR = (what: string) => `请至少勾选 1 张效果图后再${what}。`

export const DeliveryExportModal: React.FC<Props> = ({ open, onClose }) => {
  const {
    projectName, projectSession, assets, activeStyleBibleId, sopState, brandProfile,
    budgetTradeoffs, targetBudgetWan, siteSurveyPins, siteSurveyPlanUrl,
    clientReviewStatusByAsset, clientReviewPinsByAsset,
    setSopModalOpen, setSettingsOpen, setMoodboardModalOpen, pushToast
  } = useWorkbenchStore()

  const [title, setTitle] = useState('')
  const [areaM2, setAreaM2] = useState(180)
  const [areaInput, setAreaInput] = useState('180')
  const [pptxTheme, setPptxTheme] = useState<'obsidian' | 'ivory'>(() => (brandProfile.defaultTheme === 'ivory' ? 'ivory' : 'obsidian'))
  const [pptxMode, setPptxMode] = useState<'five-part-proposal' | 'gallery'>(() => (sopState.brief ? 'five-part-proposal' : 'gallery'))
  const [selectedIds, setSelectedIds] = useState<string[]>([])
  const [fallbackGallery, setFallbackGallery] = useState<InspirationGalleryItem[]>([])
  const [busyAction, setBusyAction] = useState<BusyKey | null>(null)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const [logs, setLogs] = useState<ExportLog[]>([])

  const appliedTradeoffs = useMemo(() => budgetTradeoffs.filter((item) => item.applied), [budgetTradeoffs])
  const appliedDeltaCny = useMemo(() => appliedTradeoffs.reduce((sum, item) => sum + (Number.isFinite(item.deltaCny) ? item.deltaCny : 0), 0), [appliedTradeoffs])
  const activeBible = useMemo(() => (activeStyleBibleId ? STYLE_BIBLE_PRESETS.find((b) => b.id === activeStyleBibleId) : null) || STYLE_BIBLE_PRESETS[0], [activeStyleBibleId])
  const projectRenders = useMemo(() => assets.filter((a) => Boolean(a.previewUrl) && (a.category === 'renders' || /\.(png|jpe?g|webp)$/i.test(a.name))), [assets])
  const floorplanAsset = useMemo(() => assets.find((a) => a.category === 'floorplans' && Boolean(a.previewUrl)), [assets])

  const candidateImages = useMemo(() => projectRenders.length > 0
    ? projectRenders.map((a) => ({ id: a.id, title: a.name.replace(/\.[^.]+$/, ''), url: a.previewUrl!, roomTag: '项目实景效果图', notes: `严格锁定项目风格圣经「${activeBible.nameZh}」，可直接投屏汇报或用于施工对图。` }))
    : fallbackGallery.slice(0, 8).map((g) => ({ id: g.id, title: g.title, url: g.previewUrl, roomTag: g.roomCategory, notes: `${g.summary}（地板：${g.flooringTag}｜墙面：${g.marbleWallTag}｜灯光：${g.lightingTag}）` })), [projectRenders, fallbackGallery, activeBible.nameZh])

  const candidateIdsKey = useMemo(() => candidateImages.map((c) => c.id).join('|'), [candidateImages])

  useEffect(() => { setLogs([]); setErrorMsg(null) }, [projectSession?.projectId])
  useEffect(() => {
    if (!open) return
    setTitle(projectName || '全屋空间设计概念提案')
    setPptxTheme(brandProfile.defaultTheme === 'ivory' ? 'ivory' : 'obsidian')
    setPptxMode(sopState.brief ? 'five-part-proposal' : 'gallery')
    if (sopState.brief?.areaM2 && Number.isFinite(sopState.brief.areaM2)) {
      const clamped = clampArea(sopState.brief.areaM2)
      setAreaM2(clamped); setAreaInput(String(clamped))
    }
    setErrorMsg(null)
    if (projectRenders.length === 0 && fallbackGallery.length === 0) {
      window.workbenchApi?.workspace?.listInspirationGallery?.().then(setFallbackGallery).catch(() => {})
    }
  }, [open, projectName, projectRenders.length, fallbackGallery.length, sopState.brief, brandProfile.defaultTheme])
  useEffect(() => { if (open) setSelectedIds(candidateImages.slice(0, 8).map((c) => c.id)) }, [open, candidateIdsKey])

  const effectiveImages = candidateImages.filter((c) => selectedIds.includes(c.id))
  const hasExportableImages = effectiveImages.length > 0
  const parseArea = (fallback: number) => { const p = Number(areaInput); return areaInput.trim() !== '' && Number.isFinite(p) && p > 0 ? clampArea(p) : fallback }
  const commitAreaInput = () => { const c = parseArea(180); setAreaM2(c); setAreaInput(String(c)); return c }
  const toggleSelect = (id: string) => setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]))

  const runExport = async <T,>(
    key: BusyKey, apiFn: T | undefined,
    opts: { session?: boolean; images?: boolean; apiErr: string; imgErr?: string; reveal?: boolean },
    exec: (fn: T) => Promise<{ log: ExportLog; title: string; detail: string }>
  ) => {
    if (busyAction !== null) return
    const sessionId = projectSession?.projectId
    if (!apiFn || (opts.session && !projectSession)) { setErrorMsg(opts.apiErr); return }
    if (opts.images && effectiveImages.length === 0) { setErrorMsg(opts.imgErr || '请至少勾选 1 张效果图后再导出。'); return }
    setBusyAction(key); setErrorMsg(null)
    try {
      const res = await exec(apiFn)
      if (opts.session && useWorkbenchStore.getState().projectSession?.projectId !== sessionId) return
      setLogs((prev) => [res.log, ...prev])
      pushToast({ kind: 'success', title: res.title, detail: res.detail })
      if (opts.reveal) window.workbenchApi?.workspace?.revealInFinder?.(res.log.path).catch(() => {})
    } catch (err) {
      if (!opts.session || useWorkbenchStore.getState().projectSession?.projectId === sessionId) {
        setErrorMsg(err instanceof Error ? err.message : String(err))
      }
    } finally { setBusyAction(null) }
  }

  const ws = window.workbenchApi?.workspace
  const safeTitle = title.trim() || projectName

  const handleExportPptx = () => runExport('pptx', ws?.exportEditablePptx,
    { session: true, images: !(pptxMode === 'five-part-proposal' && sopState.brief), apiErr: SESSION_ERR('导出可编辑 PPTX'), imgErr: IMG_ERR('导出可编辑 PPTX') },
    async (fn) => {
      const res = await fn({
        projectTitle: safeTitle, theme: pptxTheme, areaM2: commitAreaInput(), styleBibleId: activeBible.id,
        mode: pptxMode, brief: sopState.brief ?? undefined,
        conceptOptions: sopState.conceptOptions.length > 0 ? sopState.conceptOptions : undefined,
        brandProfile, budgetTradeoffs, targetBudgetWan,
        renders: effectiveImages.map(({ title: t, url, roomTag, notes }) => ({ title: t, url, roomTag, notes }))
      }, projectSession!)
      const label = pptxMode === 'five-part-proposal' ? '五段式商业概念提案 PPTX' : '效果图画廊版 PPTX'
      const mb = (res.bytes / 1024 / 1024).toFixed(2)
      return {
        log: { kind: label, path: res.pptxPath, summary: `${res.slideCount} 页 · ${mb} MB · 落款「${brandProfile.studioName}」· PowerPoint/Keynote/WPS 原生可改字` },
        title: `${label}已导出（${res.slideCount} 页）`, detail: `${mb} MB · 白标落款「${brandProfile.studioName}」`
      }
    }
  )

  const handleExportExcel = () => runExport('xlsx', ws?.exportExcelQuote,
    { session: true, apiErr: SESSION_ERR('导出造价 Excel') },
    async (fn) => {
      const res = await fn({
        projectTitle: safeTitle, areaM2: commitAreaInput(), styleName: activeBible.nameZh,
        brief: sopState.brief ?? undefined, brandProfile, budgetTradeoffs, targetBudgetWan
      }, projectSession!)
      const lux = (res.totalsCny.luxury / 10000).toFixed(1)
      return {
        log: { kind: '6 表互校造价 & 主材/防替换五金 Excel', path: res.xlsxPath, summary: `${res.sheetNames.length} 张互校公式工作表 · 轻奢档约 ¥${lux} 万` },
        title: `6 表互校造价 & BOM Excel 已导出（${res.sheetNames.length} 张工作表）`,
        detail: `含主材采购交期表与五金单列防替换表 · 轻奢档约 ¥${lux} 万`
      }
    }
  )

  const handleExportSopReport = () => runExport('sop', ws?.exportSopReport,
    { session: true, apiErr: SESSION_ERR('导出 SOP 交付手册') },
    async (fn) => {
      const res = await fn({
        projectTitle: safeTitle || '全屋空间设计方案', sopState, brandProfile, budgetTradeoffs,
        siteSurveyPins, floorplanImageUrl: siteSurveyPlanUrl || undefined, openInBrowser: true
      }, projectSession!)
      const kb = (res.bytes / 1024).toFixed(1)
      return {
        log: { kind: 'A4 可打印《设计任务书 + 开工交底 + 6 项自查单》', path: res.htmlPath, summary: `${kb} KB · 离线零 CDN，已在浏览器中打开（支持直接打印随施工图装订）` },
        title: '可打印 SOP 全案交付手册已导出', detail: `${kb} KB · 已在浏览器中打开，可直接 A4 打印随图`
      }
    }
  )

  const handleExportVrTour = () => runExport('vr', ws?.exportPanoramaTour,
    { session: true, images: true, apiErr: SESSION_ERR('生成 720° VR 展厅'), imgErr: IMG_ERR('生成 720° VR 看房展厅') },
    async (fn) => {
      const cols = Math.max(1, Math.min(3, effectiveImages.length))
      const rows = Math.max(1, Math.ceil(effectiveImages.length / cols))
      const res = await fn({
        projectTitle: safeTitle, floorplanUrl: floorplanAsset?.previewUrl, brandProfile, openInBrowser: true,
        scenes: effectiveImages.map((img, i) => ({
          id: img.id, name: img.title, subtitle: img.roomTag, url: img.url,
          x: Number((cols === 1 ? 0.5 : 0.2 + ((i % cols) / (cols - 1)) * 0.6).toFixed(3)),
          y: Number((rows === 1 ? 0.5 : 0.22 + (Math.floor(i / cols) / (rows - 1)) * 0.56).toFixed(3))
        }))
      }, projectSession!)
      const mb = (res.bytes / 1024 / 1024).toFixed(2)
      return {
        log: { kind: '720° VR 离线看房展厅', path: res.htmlPath, summary: `${res.sceneCount} 个沉浸空间热点 · ${mb} MB · 单文件免联网手机可拖拽环视` },
        title: `720° VR 离线看房展厅已生成（${res.sceneCount} 视角）`, detail: `${mb} MB · 已在浏览器中打开`
      }
    }
  )

  const handleExportHtmlDeck = () => runExport('html', ws?.exportPresentationHtml,
    { session: true, images: true, apiErr: SESSION_ERR('导出暗黑画廊 HTML 提案'), imgErr: IMG_ERR('导出暗黑画廊网页提案') },
    async (fn) => {
      const res = await fn({
        title: safeTitle, subtitle: `${activeBible.nameZh} · ${parseArea(clampArea(areaM2))}㎡ 全案交互式暗黑画廊汇报`,
        theme: 'gallery-dark', floorplanUrl: floorplanAsset?.previewUrl, openInBrowser: true,
        renders: effectiveImages.map(({ title: t, url }) => ({ title: t, url }))
      }, projectSession!)
      return {
        log: { kind: '暗黑画廊网页提案', path: res.filePath, summary: `${res.slideCount} 页全屏网页演示稿 · 已在浏览器中打开` },
        title: `暗黑画廊网页提案已导出（${res.slideCount} 页）`, detail: '已在浏览器中打开，支持全屏宣讲与打印 PDF'
      }
    }
  )

  const handleExportClientQuestionnaire = () => runExport('questionnaire', ws?.exportClientQuestionnaire,
    { apiErr: BRIDGE_ERR('导出业主手机互动问卷'), reveal: true },
    async (fn) => {
      const res = await fn({ projectTitle: safeTitle || '全屋空间设计需求问卷', brandProfile })
      const kb = (res.bytes / 1024).toFixed(1)
      return {
        log: { kind: '业主手机互动问卷 (.html)', path: res.htmlPath, summary: `${kb} KB · 零依赖单文件发微信，业主填完自动复制 [DW_INTAKE_V1] 回执` },
        title: '业主手机互动问卷已导出', detail: `${kb} KB · ${res.htmlPath}`
      }
    }
  )

  const handleExportClientReviewPack = () => runExport('review-pack', ws?.exportClientReviewPack,
    { images: true, apiErr: BRIDGE_ERR('导出业主微信审图批注页'), imgErr: IMG_ERR('导出业主微信审图批注页'), reveal: true },
    async (fn) => {
      const res = await fn({
        projectTitle: safeTitle || '全屋空间效果图审图', brandProfile,
        renders: effectiveImages.map(({ title: t, roomTag, notes, url }) => ({ title: t, roomTag, notes, url }))
      })
      const mb = (res.bytes / 1024 / 1024).toFixed(2)
      return {
        log: { kind: '业主微信审图批注页 (.html)', path: res.htmlPath, summary: `${res.imageCount} 张待审效果图 · ${mb} MB · 业主点图插钉后一键复制 [DW_REVIEW_V1] 回传灯箱` },
        title: `业主微信审图批注页已生成（${res.imageCount} 张图）`, detail: `${mb} MB · ${res.htmlPath}`
      }
    }
  )

  const canExportPptx = hasExportableImages || (pptxMode === 'five-part-proposal' && Boolean(sopState.brief))
  const jumpTo = (fn: () => void) => () => { onClose(); fn() }
  const noImgTip = '请先导入或勾选至少 1 张效果图'

  const primaryCards = [
    {
      key: 'pptx' as const, hi: true, title: '原生可编辑 PowerPoint (.pptx)',
      icon: <Presentation className="w-4 h-4" style={{ color: 'var(--accent-brass)' }} />,
      badge: <span className="text-[9.5px] px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-500 font-semibold">PptxGenJS</span>,
      extra: <div className="grid grid-cols-2 gap-1.5">{([['five-part-proposal', '五段式商业概念提案'], ['gallery', '效果图画廊版']] as const).map(([m, lbl]) => <button key={m} type="button" onClick={() => setPptxMode(m)} className={`py-1.5 px-2 rounded-[8px] text-[10.5px] font-medium cursor-pointer ${pptxMode === m ? 'wb-btn-primary' : 'wb-btn-secondary'}`}>{lbl}</button>)}</div>,
      desc: pptxMode === 'five-part-proposal' ? (<>按商业汇报五段式结构排版：封面 → 需求痛点与底线红线 → A/B/C 三案对比取舍矩阵 → 风格 CMF 与空间实景 → 预算里程碑与推进计划。{sopState.brief ? <span className="block mt-1 text-[10px]" style={{ color: 'var(--accent-brass)' }}>已关联「{sopState.brief.stylePalette.styleName}」任务书 · {sopState.brief.redlines.length} 条红线 · {sopState.conceptOptions.length || 3} 套方案对比</span> : <button type="button" onClick={jumpTo(() => setSopModalOpen(true))} className="block mt-1 text-[10px] hover:underline cursor-pointer" style={{ color: 'var(--accent-brass)' }}>尚未录入客户需求表，点击前往全流程 SOP 一键解析 →</button>}</>) : '含封面页、风格圣经 CMF 色板页、逐空间 16:9 高清大图页（右侧附可改字设计要点）及三档预算页；进 PowerPoint / Keynote / WPS 可自由二次编辑。',
      onClick: handleExportPptx, disabled: busyAction !== null || !canExportPptx, tip: !canExportPptx ? noImgTip : undefined,
      btnCls: 'wb-btn-primary font-semibold', btnIcon: <Sparkles className="w-3.5 h-3.5" />,
      btnLbl: busyAction === 'pptx' ? '正在排版生成 PPTX...' : pptxMode === 'five-part-proposal' ? '一键导出五段式商业概念提案 (.pptx)' : hasExportableImages ? `一键导出效果图画廊 .pptx（${effectiveImages.length + 3} 页）` : '请至少勾选 1 张效果图'
    },
    {
      key: 'xlsx' as const, hi: true, title: '6 表互校造价 · 主材交期 & 防替换五金 (.xlsx)',
      icon: <FileSpreadsheet className="w-4 h-4 text-emerald-500" />,
      badge: <span className="text-[9.5px] px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-500 font-semibold">6 表动态公式</span>,
      desc: (<>含 6 张互校工作表（三档造价 + 主材估算 + 12区BOM + 水电设备点位 + 主材采购交期表 + 五金单列防替换表）；按当前 {areaM2}㎡ 测算：经济 ~¥{Math.round(areaM2 * 0.22)}万 · 轻奢 ~¥{Math.round(areaM2 * 0.38)}万 · 高定 ~¥{Math.round(areaM2 * 0.62)}万。{sopState.brief && sopState.brief.equipmentList.length > 0 && <span className="block mt-1 text-[10px] text-emerald-500">已自动附加任务书 {sopState.brief.equipmentList.length} 项业主专属设备水电点位</span>}</>),
      onClick: handleExportExcel, disabled: busyAction !== null, btnCls: 'wb-btn-primary font-semibold', btnIcon: <FileSpreadsheet className="w-3.5 h-3.5" />,
      btnLbl: busyAction === 'xlsx' ? '正在生成 6 表互校 Excel...' : '一键导出 6 表互校 .xlsx 报价与五金表'
    },
    {
      key: 'vr' as const, hi: false, title: '720° VR 离线全景看房展厅 (.html)', icon: <Globe2 className="w-4 h-4 text-sky-400" />,
      badge: <span className="text-[9.5px] px-2 py-0.5 rounded-full bg-sky-500/15 text-sky-400 font-semibold">WebGL 免联网</span>,
      desc: '自动兼容 360° 球面全景图与 16:9 建筑效果图沉浸弧幕投影，带右下角平面图热点雷达跳转、自动巡航与触控缩放，单文件发微信客户即点即看！',
      onClick: handleExportVrTour, disabled: busyAction !== null || !hasExportableImages, tip: !hasExportableImages ? noImgTip : undefined,
      btnCls: 'wb-btn-secondary font-semibold', btnStyle: { color: 'var(--accent-brass)' }, btnIcon: <Globe2 className="w-3.5 h-3.5" />,
      btnLbl: busyAction === 'vr' ? '正在打包 720° VR 展厅...' : hasExportableImages ? `生成 720° VR 看房展厅（${effectiveImages.length} 视角）` : '请至少勾选 1 张效果图'
    },
    {
      key: 'html' as const, hi: false, title: '暗黑画廊网页提案 (.html)', icon: <FileCode2 className="w-4 h-4" style={{ color: 'var(--accent-brass)' }} />,
      badge: <span className="text-[9.5px] px-2 py-0.5 rounded-full font-mono" style={{ background: 'var(--bg-surface)', color: 'var(--text-secondary)', border: '1px solid var(--border-default)' }}>PDF 打印就绪</span>,
      desc: '原版暗黑画廊式全屏交互汇报页，支持浏览器一键打印输出高精度 PDF 或投屏宣讲。',
      onClick: handleExportHtmlDeck, disabled: busyAction !== null || !hasExportableImages, tip: !hasExportableImages ? noImgTip : undefined,
      btnCls: 'wb-btn-secondary font-medium', btnIcon: <FileCode2 className="w-3.5 h-3.5" />,
      btnLbl: busyAction === 'html' ? '正在导出...' : hasExportableImages ? '导出暗黑画廊 HTML 提案' : '请至少勾选 1 张效果图'
    }
  ]

  const interactiveCards = [
    {
      key: 'questionnaire' as const, hi: false, title: '业主手机互动问卷 (.html)',
      icon: <Smartphone className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--accent-brass)' }} />,
      desc: '微信直发业主填写户型、预算与红线，提交后一键生成 [DW_INTAKE_V1] 回执回填 SOP。',
      onClick: handleExportClientQuestionnaire, disabled: busyAction !== null,
      btnCls: 'wb-btn-secondary font-medium', btnStyle: { color: 'var(--accent-brass)' },
      btnIcon: <Smartphone className="w-3.5 h-3.5" />, btnLbl: busyAction === 'questionnaire' ? '正在生成问卷...' : '导出业主手机问卷'
    },
    {
      key: 'review-pack' as const, hi: false, title: '业主微信审图批注页 (.html)',
      icon: <MessageSquareQuote className="w-3.5 h-3.5 shrink-0 text-emerald-500" />,
      desc: '打包已选效果图发微信，业主点图插红钉写修改意见，回传 [DW_REVIEW_V1] 直通灯箱局部重绘。',
      onClick: handleExportClientReviewPack, disabled: busyAction !== null || !hasExportableImages, tip: !hasExportableImages ? noImgTip : undefined,
      btnCls: 'wb-btn-secondary font-medium', btnIcon: <MessageSquareQuote className="w-3.5 h-3.5 text-emerald-500" />,
      btnLbl: busyAction === 'review-pack' ? '正在打包审图页...' : hasExportableImages ? `导出审图批注页（${effectiveImages.length} 张）` : '请至少勾选 1 张效果图'
    },
    {
      key: 'moodboard' as const, hi: true, title: '空间物料情绪板工坊 (1080P)',
      icon: <LayoutGrid className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--accent-brass)' }} />,
      desc: '一键排版主视觉大图 + PBR 材质贴图卡 + RAL 色卡 + 品牌落款，导出 1920×1080 高清情绪板。',
      onClick: jumpTo(() => setMoodboardModalOpen(true)), disabled: busyAction !== null,
      btnCls: 'wb-btn-primary font-semibold', btnIcon: <Sparkles className="w-3.5 h-3.5" />, btnLbl: '打开情绪板工坊'
    }
  ]

  return (
    <ModalShell
      open={open} onClose={onClose} zClass="z-[62]" maxWidthClass="max-w-[960px]" heightClass="max-h-[88vh]"
      icon={<Presentation className="w-4 h-4" />}
      title="全案一键交付中心 · 可编辑 PPTX / 造价 Excel / 720° VR 展厅"
      subtitle="零外部软件依赖，本地直出可改字 PowerPoint、带动态公式造价表与手机可拖拽 720° 全景看房单文件"
    >
      <div className="flex-1 overflow-y-auto p-5 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full text-[11px]" style={{ background: 'var(--bg-surface)', border: '1px solid var(--accent-brass-border)', color: 'var(--text-primary)' }}>
            {brandProfile.logoDataUrl ? <img src={brandProfile.logoDataUrl} alt="Logo" className="w-4 h-4 rounded object-contain shrink-0" /> : <Building2 className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--accent-brass)' }} />}
            <span>当前交付落款：<strong>{brandProfile.studioName}</strong> · {brandProfile.leadDesigner}</span>
            <button type="button" onClick={jumpTo(() => setSettingsOpen(true))} className="inline-flex items-center gap-0.5 text-[10.5px] font-medium hover:underline cursor-pointer ml-1" style={{ color: 'var(--accent-brass)' }}>
              <Settings2 className="w-3 h-3" /><span>修改白标/Logo</span>
            </button>
          </div>
          {appliedTradeoffs.length > 0 && (
            <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-[11px] font-medium bg-emerald-500/15 border border-emerald-500/35 text-emerald-700 dark:text-emerald-400">
              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
              <span>
                {appliedDeltaCny <= 0
                  ? `已应用 ${appliedTradeoffs.length} 项减配 · 预计节省 ¥${(Math.abs(appliedDeltaCny) / 10000).toFixed(1)} 万，将自动写入 Excel 与 PPTX`
                  : `已应用 ${appliedTradeoffs.length} 项调整 · 预计增配 ¥${(appliedDeltaCny / 10000).toFixed(1)} 万，将自动写入 Excel 与 PPTX`}
              </span>
            </div>
          )}
        </div>

        <div className="grid grid-cols-12 gap-3">
          <div className="col-span-5 space-y-1">
            <div className="text-[11px] font-medium">提案项目名称</div>
            <input value={title} onChange={(e) => setTitle(e.target.value)} className="apple-input w-full rounded-[9px] px-3 py-2 text-[12px]" />
          </div>
          <div className="col-span-3 space-y-1">
            <div className="text-[11px] font-medium">套内测算面积 (㎡)</div>
            <input
              type="number" min={25} max={3000} value={areaInput} onBlur={commitAreaInput}
              onChange={(e) => { const raw = e.target.value; setAreaInput(raw); const p = Number(raw); if (raw.trim() !== '' && Number.isFinite(p) && p > 0) setAreaM2(clampArea(p)) }}
              onKeyDown={(e) => { if (e.key === 'Enter') { commitAreaInput(); e.currentTarget.blur() } }}
              className="apple-input w-full rounded-[9px] px-3 py-2 text-[12px] font-mono"
            />
          </div>
          <div className="col-span-4 space-y-1">
            <div className="text-[11px] font-medium">PPTX 演示皮肤风格</div>
            <div className="grid grid-cols-2 gap-1.5">
              {([['obsidian', '暗黑画廊 (Obsidian)'], ['ivory', '极简白纸 (Ivory)']] as const).map(([th, lbl]) => (
                <button key={th} onClick={() => setPptxTheme(th)} className={`py-2 rounded-[9px] text-[11px] font-medium cursor-pointer ${pptxTheme === th ? 'wb-btn-primary' : 'wb-btn-secondary'}`}>{lbl}</button>
              ))}
            </div>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3">
          {primaryCards.map((c) => (
            <div key={c.key} className="rounded-[14px] p-4 flex flex-col justify-between gap-3" style={{ background: 'var(--bg-surface)', border: `1px solid ${c.hi ? 'var(--accent-brass-border)' : 'var(--border-default)'}` }}>
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[13px] font-semibold flex items-center gap-1.5">{c.icon}{c.title}</span>
                  {c.badge}
                </div>
                {c.extra}
                <div className="text-[10.5px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>{c.desc}</div>
              </div>
              <button onClick={c.onClick} disabled={c.disabled} title={c.tip} style={c.btnStyle} className={`${c.btnCls} py-2 rounded-[10px] text-[11.5px] flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed`}>
                {busyAction === c.key ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : c.btnIcon}{c.btnLbl}
              </button>
            </div>
          ))}
        </div>

        <div className="rounded-[14px] p-3.5 flex flex-wrap items-center justify-between gap-3" style={{ background: 'var(--bg-surface)', border: '1px solid var(--accent-brass-border)' }}>
          <div className="min-w-0 flex-1 space-y-0.5">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-[12.5px] font-semibold flex items-center gap-1.5"><ClipboardCheck className="w-4 h-4 shrink-0" style={{ color: 'var(--accent-brass)' }} />《设计任务书 + 开工交底 + 6 项自查单》全案 SOP 手册</span>
              <span className="text-[9.5px] px-2 py-0.5 rounded-full font-medium" style={{ background: 'var(--accent-brass-soft)', color: 'var(--accent-brass)' }}>A4 随图打印 · 零 CDN</span>
            </div>
            <div className="text-[10.5px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>汇总九维度需求任务书与红线签字、A/B/C 三案对比冻结、9 项施工图三级校审、变更签证台账（≥3 项自动复盘预警）及开工四方交底 + 交付前 6 项自查单。</div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button type="button" onClick={jumpTo(() => setSopModalOpen(true))} className="wb-btn-secondary px-3 py-2 rounded-[10px] text-[11px] font-medium cursor-pointer">编辑 SOP 台账</button>
            <button type="button" onClick={handleExportSopReport} disabled={busyAction !== null} className="wb-btn-primary px-3.5 py-2 rounded-[10px] text-[11.5px] font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-50">
              {busyAction === 'sop' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <ClipboardCheck className="w-3.5 h-3.5" />}
              <span>{busyAction === 'sop' ? '正在生成 A4 手册...' : '导出可打印《设计任务书 + 开工交底 + 6 项自查单》'}</span>
            </button>
          </div>
        </div>

        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-[11.5px] font-semibold">微信互动交付与物料情绪板</span>
            <span className="text-[10px]" style={{ color: 'var(--text-muted)' }}>自动套用白标「{brandProfile.studioName}」· 手机免装 App 微信直开</span>
          </div>
          <div className="grid grid-cols-3 gap-3">
            {interactiveCards.map((c) => (
              <div key={c.key} className="rounded-[14px] p-3.5 flex flex-col justify-between gap-2.5" style={{ background: 'var(--bg-surface)', border: `1px solid ${c.hi ? 'var(--accent-brass-border)' : 'var(--border-default)'}` }}>
                <div className="space-y-1">
                  <div className="text-[12px] font-semibold flex items-center gap-1.5">{c.icon}<span>{c.title}</span></div>
                  <div className="text-[10px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>{c.desc}</div>
                </div>
                <button type="button" onClick={c.onClick} disabled={c.disabled} title={c.tip} style={c.btnStyle} className={`${c.btnCls} py-1.5 px-2.5 rounded-[9px] text-[11px] flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed`}>
                  {busyAction === c.key ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : c.btnIcon}<span>{c.btnLbl}</span>
                </button>
              </div>
            ))}
          </div>
        </div>

        <div className="space-y-2">
          <div className="flex items-center justify-between text-[11.5px]">
            <span className="font-semibold">
              勾选纳入本次交付的空间效果图（已选 {effectiveImages.length} / {candidateImages.length}）
              {projectRenders.length === 0 && candidateImages.length > 0 && <span className="ml-2 text-[10px] font-normal" style={{ color: 'var(--accent-brass)' }}>当前项目暂无自建图，已自动挂载标杆灵感图方便即刻试用导出</span>}
            </span>
            {candidateImages.length > 0 && (
              <button onClick={() => setSelectedIds(selectedIds.length === candidateImages.length ? [] : candidateImages.map((c) => c.id))} className="text-[10.5px] hover:underline cursor-pointer" style={{ color: 'var(--accent-brass)' }}>
                {selectedIds.length === candidateImages.length ? '取消全选' : '全选全部'}
              </button>
            )}
          </div>
          {candidateImages.length === 0 ? (
            <div className="rounded-[12px] p-6 text-center text-[11.5px]" style={{ background: 'var(--bg-surface)', border: '1px dashed var(--border-default)', color: 'var(--text-muted)' }}>
              当前项目暂无可交付的效果图，请先在工作台导入或生成效果图后再导出 PPTX / VR / HTML（造价 Excel 报价单仍可独立导出）。
            </div>
          ) : (
            <div className="grid grid-cols-4 gap-2">
              {candidateImages.map((img) => {
                const checked = selectedIds.includes(img.id)
                const reviewStatus = clientReviewStatusByAsset[img.id]
                const reviewPinCount = clientReviewPinsByAsset[img.id]?.length ?? 0
                return (
                  <button key={img.id} onClick={() => toggleSelect(img.id)} className="relative rounded-[10px] overflow-hidden aspect-video text-left cursor-pointer group" style={{ border: checked ? '2px solid var(--accent-brass)' : '1px solid var(--border-default)' }}>
                    <img src={img.url} alt={img.title} className="w-full h-full object-cover" />
                    {reviewStatus === 'approved' && <span className="absolute top-1.5 left-1.5 px-1.5 py-0.5 rounded bg-emerald-600/90 text-white text-[8.5px] font-semibold">✓ 业主定稿</span>}
                    {reviewStatus === 'revise' && <span className="absolute top-1.5 left-1.5 px-1.5 py-0.5 rounded bg-rose-600/90 text-white text-[8.5px] font-semibold">✎ 待修改{reviewPinCount > 0 ? ` (${reviewPinCount})` : ''}</span>}
                    <div className="absolute inset-x-0 bottom-0 px-2 py-1 bg-gradient-to-t from-black/85 to-transparent text-white text-[9.5px] truncate">{img.title}</div>
                    <div className={`absolute top-1.5 right-1.5 w-5 h-5 rounded-full flex items-center justify-center ${checked ? 'bg-[#c8a567] text-[#111]' : 'bg-black/60 text-white/60'}`}><Check className="w-3 h-3" /></div>
                  </button>
                )
              })}
            </div>
          )}
        </div>

        {errorMsg && <div className="rounded-xl p-3 text-[11px] bg-red-500/15 border border-red-500/35 text-red-600 dark:text-red-400">{errorMsg}</div>}

        {logs.length > 0 && (
          <div className="space-y-1.5">
            <div className="text-[11px] font-semibold">本次已生成交付物</div>
            {logs.map((lg, idx) => (
              <div key={idx} className="rounded-xl px-3.5 py-2.5 flex items-center justify-between gap-3" style={{ background: 'var(--bg-surface)', border: '1px solid rgba(16,185,129,0.35)' }}>
                <div className="min-w-0 flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
                  <div className="min-w-0">
                    <div className="text-[11.5px] font-semibold">{lg.kind}</div>
                    <div className="text-[10px] truncate" style={{ color: 'var(--text-muted)' }}>{lg.summary}</div>
                  </div>
                </div>
                <button onClick={() => ws?.revealInFinder(lg.path)} className="wb-btn-secondary shrink-0 px-2.5 py-1 rounded-lg text-[10.5px] flex items-center gap-1 cursor-pointer"><FolderOpen className="w-3 h-3" /> 定位文件</button>
              </div>
            ))}
          </div>
        )}
      </div>
    </ModalShell>
  )
}
