import React, { useEffect, useMemo, useState } from 'react'
import {
  X,
  Presentation,
  FileSpreadsheet,
  Globe2,
  FileCode2,
  Loader2,
  CheckCircle2,
  FolderOpen,
  Sparkles,
  Check,
  ClipboardCheck,
  Building2,
  Smartphone,
  MessageSquareQuote,
  LayoutGrid,
  Settings2
} from 'lucide-react'
import { useWorkbenchStore } from '../store/useWorkbenchStore'
import { STYLE_BIBLE_PRESETS } from '../../../shared/assets/fixtureStyleCatalog'
import type { InspirationGalleryItem } from '../../../shared/bridgeApi'

interface Props {
  open: boolean
  onClose: () => void
}

interface ExportLog {
  kind: string
  path: string
  summary: string
}

export const DeliveryExportModal: React.FC<Props> = ({ open, onClose }) => {
  const {
    projectName,
    projectSession,
    assets,
    activeStyleBibleId,
    sopState,
    brandProfile,
    budgetTradeoffs,
    targetBudgetWan,
    siteSurveyPins,
    siteSurveyPlanUrl,
    clientReviewStatusByAsset,
    clientReviewPinsByAsset,
    setSopModalOpen,
    setSettingsOpen,
    setMoodboardModalOpen,
    pushToast
  } = useWorkbenchStore()

  const [title, setTitle] = useState('')
  const [areaM2, setAreaM2] = useState(180)
  const [areaInput, setAreaInput] = useState('180')
  const [pptxTheme, setPptxTheme] = useState<'obsidian' | 'ivory'>(() =>
    brandProfile.defaultTheme === 'ivory' ? 'ivory' : 'obsidian'
  )
  const [pptxMode, setPptxMode] = useState<'five-part-proposal' | 'gallery'>(() =>
    sopState.brief ? 'five-part-proposal' : 'gallery'
  )
  const [selectedIds, setSelectedIds] = useState<string[]>([])
  const [fallbackGallery, setFallbackGallery] = useState<InspirationGalleryItem[]>([])

  const [busyAction, setBusyAction] = useState<
    'pptx' | 'xlsx' | 'vr' | 'html' | 'sop' | 'questionnaire' | 'review-pack' | null
  >(null)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const [logs, setLogs] = useState<ExportLog[]>([])

  const appliedTradeoffs = useMemo(
    () => budgetTradeoffs.filter((item) => item.applied),
    [budgetTradeoffs]
  )
  const appliedDeltaCny = useMemo(
    () => appliedTradeoffs.reduce((sum, item) => sum + item.deltaCny, 0),
    [appliedTradeoffs]
  )

  const activeBible = useMemo(
    () => (activeStyleBibleId ? STYLE_BIBLE_PRESETS.find((b) => b.id === activeStyleBibleId) : null) || STYLE_BIBLE_PRESETS[0],
    [activeStyleBibleId]
  )

  const projectRenders = useMemo(
    () => assets.filter((a) => Boolean(a.previewUrl) && (a.category === 'renders' || /\.(png|jpe?g|webp)$/i.test(a.name))),
    [assets]
  )

  const floorplanAsset = useMemo(
    () => assets.find((a) => a.category === 'floorplans' && Boolean(a.previewUrl)),
    [assets]
  )

  // 可供勾选导出的统一图片列表（优先使用当前项目效果图，若空则自动提供灵感库样板方便演示）
  const candidateImages = useMemo(() => {
    if (projectRenders.length > 0) {
      return projectRenders.map((a) => ({
        id: a.id,
        title: a.name.replace(/\.[^.]+$/, ''),
        url: a.previewUrl!,
        roomTag: '项目实景效果图',
        notes: `严格锁定项目风格圣经「${activeBible.nameZh}」，可直接投屏汇报或用于施工对图。`
      }))
    }
    return fallbackGallery.slice(0, 8).map((g) => ({
      id: g.id,
      title: g.title,
      url: g.previewUrl,
      roomTag: g.roomCategory,
      notes: `${g.summary}（地板：${g.flooringTag}｜墙面：${g.marbleWallTag}｜灯光：${g.lightingTag}）`
    }))
  }, [projectRenders, fallbackGallery, activeBible.nameZh])

  const candidateIdsKey = useMemo(() => candidateImages.map((c) => c.id).join('|'), [candidateImages])

  useEffect(() => {
    setLogs([])
    setErrorMsg(null)
  }, [projectSession?.projectId])

  useEffect(() => {
    if (!open) return
    setTitle(projectName || '全屋空间设计概念提案')
    setPptxTheme(brandProfile.defaultTheme === 'ivory' ? 'ivory' : 'obsidian')
    setPptxMode(sopState.brief ? 'five-part-proposal' : 'gallery')
    if (sopState.brief?.areaM2 && Number.isFinite(sopState.brief.areaM2)) {
      const clamped = Math.max(25, Math.min(3000, Math.round(sopState.brief.areaM2)))
      setAreaM2(clamped)
      setAreaInput(String(clamped))
    }
    setErrorMsg(null)
    if (projectRenders.length === 0 && fallbackGallery.length === 0 && window.workbenchApi?.workspace?.listInspirationGallery) {
      window.workbenchApi.workspace
        .listInspirationGallery()
        .then((list) => setFallbackGallery(list))
        .catch(() => {})
    }
  }, [open, projectName, projectRenders.length, fallbackGallery.length, sopState.brief, brandProfile.defaultTheme])

  useEffect(() => {
    if (!open) return
    setSelectedIds(candidateImages.slice(0, 8).map((c) => c.id))
  }, [open, candidateIdsKey])

  if (!open) return null

  const effectiveImages = candidateImages.filter((c) => selectedIds.includes(c.id))
  const hasExportableImages = effectiveImages.length > 0

  const commitAreaInput = () => {
    const parsed = Number(areaInput)
    const clamped =
      Number.isFinite(parsed) && parsed > 0
        ? Math.max(25, Math.min(3000, Math.round(parsed)))
        : 180
    setAreaM2(clamped)
    setAreaInput(String(clamped))
    return clamped
  }

  const getClampedAreaM2 = () => {
    const parsed = Number(areaInput)
    if (areaInput.trim() !== '' && Number.isFinite(parsed) && parsed > 0) {
      return Math.max(25, Math.min(3000, Math.round(parsed)))
    }
    return Math.max(25, Math.min(3000, areaM2))
  }

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]))
  }

  const handleExportPptx = async () => {
    if (busyAction !== null) return
    if (!window.workbenchApi?.workspace?.exportEditablePptx || !projectSession) {
      setErrorMsg('当前未连接桌面端项目会话，请先打开或初始化本地项目后再导出可编辑 PPTX。')
      return
    }
    if (effectiveImages.length === 0 && !(pptxMode === 'five-part-proposal' && sopState.brief)) {
      setErrorMsg('请至少勾选 1 张效果图后再导出可编辑 PPTX。')
      return
    }
    const clampedArea = commitAreaInput()
    setBusyAction('pptx')
    setErrorMsg(null)
    try {
      const res = await window.workbenchApi.workspace.exportEditablePptx(
        {
          projectTitle: title.trim() || projectName,
          theme: pptxTheme,
          areaM2: clampedArea,
          styleBibleId: activeBible.id,
          mode: pptxMode,
          brief: sopState.brief ?? undefined,
          conceptOptions: sopState.conceptOptions.length > 0 ? sopState.conceptOptions : undefined,
          brandProfile,
          budgetTradeoffs,
          targetBudgetWan,
          renders: effectiveImages.map((img) => ({
            title: img.title,
            url: img.url,
            roomTag: img.roomTag,
            notes: img.notes
          }))
        },
        projectSession
      )
      const modeLabel = pptxMode === 'five-part-proposal' ? '五段式商业概念提案 PPTX' : '效果图画廊版 PPTX'
      setLogs((prev) => [
        {
          kind: modeLabel,
          path: res.pptxPath,
          summary: `${res.slideCount} 页 · ${(res.bytes / 1024 / 1024).toFixed(2)} MB · 落款「${brandProfile.studioName}」· PowerPoint/Keynote/WPS 原生可改字`
        },
        ...prev
      ])
      pushToast({
        kind: 'success',
        title: `${modeLabel}已导出（${res.slideCount} 页）`,
        detail: `${(res.bytes / 1024 / 1024).toFixed(2)} MB · 白标落款「${brandProfile.studioName}」`
      })
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err))
    } finally {
      setBusyAction(null)
    }
  }

  const handleExportExcel = async () => {
    if (busyAction !== null) return
    if (!window.workbenchApi?.workspace?.exportExcelQuote || !projectSession) {
      setErrorMsg('当前未连接桌面端项目会话，请先打开或初始化本地项目后再导出造价 Excel。')
      return
    }
    const clampedArea = commitAreaInput()
    setBusyAction('xlsx')
    setErrorMsg(null)
    try {
      const res = await window.workbenchApi.workspace.exportExcelQuote(
        {
          projectTitle: title.trim() || projectName,
          areaM2: clampedArea,
          styleName: activeBible.nameZh,
          brief: sopState.brief ?? undefined,
          brandProfile,
          budgetTradeoffs,
          targetBudgetWan
        },
        projectSession
      )
      setLogs((prev) => [
        {
          kind: '6 表互校造价 & 主材/防替换五金 Excel',
          path: res.xlsxPath,
          summary: `${res.sheetNames.length} 张互校公式工作表 · 轻奢档约 ¥${(res.totalsCny.luxury / 10000).toFixed(1)} 万`
        },
        ...prev
      ])
      pushToast({
        kind: 'success',
        title: `6 表互校造价 & BOM Excel 已导出（${res.sheetNames.length} 张工作表）`,
        detail: `含主材采购交期表与五金单列防替换表 · 轻奢档约 ¥${(res.totalsCny.luxury / 10000).toFixed(1)} 万`
      })
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err))
    } finally {
      setBusyAction(null)
    }
  }

  const handleExportSopReport = async () => {
    if (busyAction !== null) return
    if (!window.workbenchApi?.workspace?.exportSopReport || !projectSession) {
      setErrorMsg('当前未连接桌面端项目会话，请先打开或初始化本地项目后再导出 SOP 交付手册。')
      return
    }
    setBusyAction('sop')
    setErrorMsg(null)
    try {
      const res = await window.workbenchApi.workspace.exportSopReport(
        {
          projectTitle: title.trim() || projectName || '全屋空间设计方案',
          sopState,
          brandProfile,
          budgetTradeoffs,
          siteSurveyPins,
          floorplanImageUrl: siteSurveyPlanUrl || undefined,
          openInBrowser: true
        },
        projectSession
      )
      setLogs((prev) => [
        {
          kind: 'A4 可打印《设计任务书 + 开工交底 + 6 项自查单》',
          path: res.htmlPath,
          summary: `${(res.bytes / 1024).toFixed(1)} KB · 离线零 CDN，已在浏览器中打开（支持直接打印随施工图装订）`
        },
        ...prev
      ])
      pushToast({
        kind: 'success',
        title: '可打印 SOP 全案交付手册已导出',
        detail: `${(res.bytes / 1024).toFixed(1)} KB · 已在浏览器中打开，可直接 A4 打印随图`
      })
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err))
    } finally {
      setBusyAction(null)
    }
  }

  const handleExportVrTour = async () => {
    if (busyAction !== null) return
    if (!window.workbenchApi?.workspace?.exportPanoramaTour || !projectSession) {
      setErrorMsg('当前未连接桌面端项目会话，请先打开或初始化本地项目后再生成 720° VR 展厅。')
      return
    }
    if (effectiveImages.length === 0) {
      setErrorMsg('请至少勾选 1 张效果图后再生成 720° VR 看房展厅。')
      return
    }
    setBusyAction('vr')
    setErrorMsg(null)
    try {
      const n = effectiveImages.length
      const cols = Math.max(1, Math.min(3, n))
      const rows = Math.max(1, Math.ceil(n / cols))
      const res = await window.workbenchApi.workspace.exportPanoramaTour(
        {
          projectTitle: title.trim() || projectName,
          floorplanUrl: floorplanAsset?.previewUrl,
          brandProfile,
          scenes: effectiveImages.map((img, i) => {
            const col = i % cols
            const row = Math.floor(i / cols)
            const x = cols === 1 ? 0.5 : 0.2 + (col / (cols - 1)) * 0.6
            const y = rows === 1 ? 0.5 : 0.22 + (row / (rows - 1)) * 0.56
            return {
              id: img.id,
              name: img.title,
              subtitle: img.roomTag,
              url: img.url,
              x: Number(x.toFixed(3)),
              y: Number(y.toFixed(3))
            }
          }),
          openInBrowser: true
        },
        projectSession
      )
      setLogs((prev) => [
        {
          kind: '720° VR 离线看房展厅',
          path: res.htmlPath,
          summary: `${res.sceneCount} 个沉浸空间热点 · ${(res.bytes / 1024 / 1024).toFixed(2)} MB · 单文件免联网手机可拖拽环视`
        },
        ...prev
      ])
      pushToast({
        kind: 'success',
        title: `720° VR 离线看房展厅已生成（${res.sceneCount} 视角）`,
        detail: `${(res.bytes / 1024 / 1024).toFixed(2)} MB · 已在浏览器中打开`
      })
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err))
    } finally {
      setBusyAction(null)
    }
  }

  const handleExportHtmlDeck = async () => {
    if (busyAction !== null) return
    if (!window.workbenchApi?.workspace?.exportPresentationHtml || !projectSession) {
      setErrorMsg('当前未连接桌面端项目会话，请先打开或初始化本地项目后再导出暗黑画廊 HTML 提案。')
      return
    }
    if (effectiveImages.length === 0) {
      setErrorMsg('请至少勾选 1 张效果图后再导出暗黑画廊网页提案。')
      return
    }
    const clampedArea = getClampedAreaM2()
    setBusyAction('html')
    setErrorMsg(null)
    try {
      const res = await window.workbenchApi.workspace.exportPresentationHtml(
        {
          title: title.trim() || projectName,
          subtitle: `${activeBible.nameZh} · ${clampedArea}㎡ 全案交互式暗黑画廊汇报`,
          theme: 'gallery-dark',
          floorplanUrl: floorplanAsset?.previewUrl,
          renders: effectiveImages.map((img) => ({ title: img.title, url: img.url })),
          openInBrowser: true
        },
        projectSession
      )
      setLogs((prev) => [
        {
          kind: '暗黑画廊网页提案',
          path: res.filePath,
          summary: `${res.slideCount} 页全屏网页演示稿 · 已在浏览器中打开`
        },
        ...prev
      ])
      pushToast({
        kind: 'success',
        title: `暗黑画廊网页提案已导出（${res.slideCount} 页）`,
        detail: '已在浏览器中打开，支持全屏宣讲与打印 PDF'
      })
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err))
    } finally {
      setBusyAction(null)
    }
  }

  const handleExportClientQuestionnaire = async () => {
    if (busyAction !== null) return
    if (!window.workbenchApi?.workspace?.exportClientQuestionnaire) {
      setErrorMsg('当前未连接桌面端桥接接口，请在桌面客户端中导出业主手机互动问卷。')
      return
    }
    setBusyAction('questionnaire')
    setErrorMsg(null)
    try {
      const res = await window.workbenchApi.workspace.exportClientQuestionnaire({
        projectTitle: title.trim() || projectName || '全屋空间设计需求问卷',
        brandProfile
      })
      setLogs((prev) => [
        {
          kind: '业主手机互动问卷 (.html)',
          path: res.htmlPath,
          summary: `${(res.bytes / 1024).toFixed(1)} KB · 零依赖单文件发微信，业主填完自动复制 [DW_INTAKE_V1] 回执`
        },
        ...prev
      ])
      pushToast({
        kind: 'success',
        title: '业主手机互动问卷已导出',
        detail: `${(res.bytes / 1024).toFixed(1)} KB · ${res.htmlPath}`
      })
      window.workbenchApi.workspace.revealInFinder?.(res.htmlPath).catch(() => {})
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err))
    } finally {
      setBusyAction(null)
    }
  }

  const handleExportClientReviewPack = async () => {
    if (busyAction !== null) return
    if (!window.workbenchApi?.workspace?.exportClientReviewPack) {
      setErrorMsg('当前未连接桌面端桥接接口，请在桌面客户端中导出业主微信审图批注页。')
      return
    }
    if (effectiveImages.length === 0) {
      setErrorMsg('请至少勾选 1 张效果图后再导出业主微信审图批注页。')
      return
    }
    setBusyAction('review-pack')
    setErrorMsg(null)
    try {
      const res = await window.workbenchApi.workspace.exportClientReviewPack({
        projectTitle: title.trim() || projectName || '全屋空间效果图审图',
        brandProfile,
        renders: effectiveImages.map((img) => ({
          title: img.title,
          roomTag: img.roomTag,
          notes: img.notes,
          url: img.url
        }))
      })
      setLogs((prev) => [
        {
          kind: '业主微信审图批注页 (.html)',
          path: res.htmlPath,
          summary: `${res.imageCount} 张待审效果图 · ${(res.bytes / 1024 / 1024).toFixed(2)} MB · 业主点图插钉后一键复制 [DW_REVIEW_V1] 回传灯箱`
        },
        ...prev
      ])
      pushToast({
        kind: 'success',
        title: `业主微信审图批注页已生成（${res.imageCount} 张图）`,
        detail: `${(res.bytes / 1024 / 1024).toFixed(2)} MB · ${res.htmlPath}`
      })
      window.workbenchApi.workspace.revealInFinder?.(res.htmlPath).catch(() => {})
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err))
    } finally {
      setBusyAction(null)
    }
  }

  return (
    <div className="fixed inset-0 z-[62] flex items-center justify-center p-4">
      <div className="fixed inset-0 bg-black/60 backdrop-blur-[4px]" onClick={onClose} />
      <div
        className="relative z-10 w-full max-w-[960px] max-h-[88vh] rounded-[20px] flex flex-col overflow-hidden shadow-2xl"
        style={{
          background: 'var(--bg-surface)',
          border: '1px solid var(--border-default)',
          color: 'var(--text-primary)'
        }}
      >
        {/* 顶栏 */}
        <div
          className="h-14 shrink-0 px-5 flex items-center justify-between"
          style={{ borderBottom: '1px solid var(--border-default)', background: 'var(--bg-elevated)' }}
        >
          <div className="flex items-center gap-2.5">
            <div
              className="w-8 h-8 rounded-[9px] flex items-center justify-center"
              style={{ background: 'var(--accent-brass-soft)', color: 'var(--accent-brass)' }}
            >
              <Presentation className="w-4 h-4" />
            </div>
            <div>
              <div className="text-[14px] font-semibold">全案一键交付中心 · 可编辑 PPTX / 造价 Excel / 720° VR 展厅</div>
              <div className="text-[10.5px]" style={{ color: 'var(--text-muted)' }}>
                零外部软件依赖，本地直出可改字 PowerPoint、带动态公式造价表与手机可拖拽 720° 全景看房单文件
              </div>
            </div>
          </div>
          <button onClick={onClose} className="wb-btn-secondary p-1.5 rounded-[8px] cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {/* 白标落款状态条 & 预算减配联动提示 */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div
              className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full text-[11px]"
              style={{
                background: 'var(--bg-elevated)',
                border: '1px solid var(--accent-brass-border)',
                color: 'var(--text-primary)'
              }}
            >
              {brandProfile.logoDataUrl ? (
                <img
                  src={brandProfile.logoDataUrl}
                  alt="Logo"
                  className="w-4 h-4 rounded object-contain shrink-0"
                />
              ) : (
                <Building2 className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--accent-brass)' }} />
              )}
              <span>
                当前交付落款：<strong>{brandProfile.studioName}</strong> · {brandProfile.leadDesigner}
              </span>
              <button
                type="button"
                onClick={() => {
                  onClose()
                  setSettingsOpen(true)
                }}
                className="inline-flex items-center gap-0.5 text-[10.5px] font-medium hover:underline cursor-pointer ml-1"
                style={{ color: 'var(--accent-brass)' }}
              >
                <Settings2 className="w-3 h-3" />
                <span>修改白标/Logo</span>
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

          {/* 基本参数与实时三档预算速览 */}
          <div className="grid grid-cols-12 gap-3">
            <div className="col-span-5 space-y-1">
              <div className="text-[11px] font-medium">提案项目名称</div>
              <input
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="apple-input w-full rounded-[9px] px-3 py-2 text-[12px]"
              />
            </div>
            <div className="col-span-3 space-y-1">
              <div className="text-[11px] font-medium">套内测算面积 (㎡)</div>
              <input
                type="number"
                min={25}
                max={3000}
                value={areaInput}
                onChange={(e) => {
                  const raw = e.target.value
                  setAreaInput(raw)
                  const parsed = Number(raw)
                  if (raw.trim() !== '' && Number.isFinite(parsed) && parsed > 0) {
                    setAreaM2(Math.max(25, Math.min(3000, Math.round(parsed))))
                  }
                }}
                onBlur={commitAreaInput}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    commitAreaInput()
                    e.currentTarget.blur()
                  }
                }}
                className="apple-input w-full rounded-[9px] px-3 py-2 text-[12px] font-mono"
              />
            </div>
            <div className="col-span-4 space-y-1">
              <div className="text-[11px] font-medium">PPTX 演示皮肤风格</div>
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  onClick={() => setPptxTheme('obsidian')}
                  className={`py-2 rounded-[9px] text-[11px] font-medium cursor-pointer ${
                    pptxTheme === 'obsidian' ? 'wb-btn-primary' : 'wb-btn-secondary'
                  }`}
                >
                  暗黑画廊 (Obsidian)
                </button>
                <button
                  onClick={() => setPptxTheme('ivory')}
                  className={`py-2 rounded-[9px] text-[11px] font-medium cursor-pointer ${
                    pptxTheme === 'ivory' ? 'wb-btn-primary' : 'wb-btn-secondary'
                  }`}
                >
                  极简白纸 (Ivory)
                </button>
              </div>
            </div>
          </div>

          {/* 4 大交付格式卡片 + 第 5 项全案 SOP 打印手册 */}
          <div className="grid grid-cols-2 gap-3">
            <div
              className="rounded-[14px] p-4 flex flex-col justify-between gap-3"
              style={{ background: 'var(--bg-elevated)', border: '1px solid var(--accent-brass-border)' }}
            >
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[13px] font-semibold flex items-center gap-1.5">
                    <Presentation className="w-4 h-4" style={{ color: 'var(--accent-brass)' }} />
                    原生可编辑 PowerPoint (.pptx)
                  </span>
                  <span className="text-[9.5px] px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-500 font-semibold">
                    PptxGenJS
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={() => setPptxMode('five-part-proposal')}
                    className={`py-1.5 px-2 rounded-[8px] text-[10.5px] font-medium cursor-pointer ${
                      pptxMode === 'five-part-proposal' ? 'wb-btn-primary' : 'wb-btn-secondary'
                    }`}
                  >
                    五段式商业概念提案
                  </button>
                  <button
                    type="button"
                    onClick={() => setPptxMode('gallery')}
                    className={`py-1.5 px-2 rounded-[8px] text-[10.5px] font-medium cursor-pointer ${
                      pptxMode === 'gallery' ? 'wb-btn-primary' : 'wb-btn-secondary'
                    }`}
                  >
                    效果图画廊版
                  </button>
                </div>
                <div className="text-[10.5px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                  {pptxMode === 'five-part-proposal' ? (
                    <>
                      按商业汇报五段式结构排版：封面 → 需求痛点与底线红线 → A/B/C 三案对比取舍矩阵 → 风格 CMF 与空间实景 → 预算里程碑与推进计划。
                      {sopState.brief ? (
                        <span className="block mt-1 text-[10px]" style={{ color: 'var(--accent-brass)' }}>
                          已关联「{sopState.brief.stylePalette.styleName}」任务书 · {sopState.brief.redlines.length} 条红线 · {sopState.conceptOptions.length || 3} 套方案对比
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            onClose()
                            setSopModalOpen(true)
                          }}
                          className="block mt-1 text-[10px] hover:underline cursor-pointer"
                          style={{ color: 'var(--accent-brass)' }}
                        >
                          尚未录入客户需求表，点击前往全流程 SOP 一键解析 →
                        </button>
                      )}
                    </>
                  ) : (
                    '含封面页、风格圣经 CMF 色板页、逐空间 16:9 高清大图页（右侧附可改字设计要点）及三档预算页；进 PowerPoint / Keynote / WPS 可自由二次编辑。'
                  )}
                </div>
              </div>
              <button
                onClick={handleExportPptx}
                disabled={busyAction !== null || (!hasExportableImages && !(pptxMode === 'five-part-proposal' && sopState.brief))}
                title={!hasExportableImages && !(pptxMode === 'five-part-proposal' && sopState.brief) ? '请先导入或勾选至少 1 张效果图' : undefined}
                className="wb-btn-primary py-2 rounded-[10px] text-[11.5px] font-semibold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {busyAction === 'pptx' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
                {busyAction === 'pptx'
                  ? '正在排版生成 PPTX...'
                  : pptxMode === 'five-part-proposal'
                    ? '一键导出五段式商业概念提案 (.pptx)'
                    : hasExportableImages
                      ? `一键导出效果图画廊 .pptx（${effectiveImages.length + 3} 页）`
                      : '请至少勾选 1 张效果图'}
              </button>
            </div>

            <div
              className="rounded-[14px] p-4 flex flex-col justify-between gap-3"
              style={{ background: 'var(--bg-elevated)', border: '1px solid var(--accent-brass-border)' }}
            >
              <div className="space-y-1">
                <div className="flex items-center justify-between">
                  <span className="text-[13px] font-semibold flex items-center gap-1.5">
                    <FileSpreadsheet className="w-4 h-4 text-emerald-500" />
                    6 表互校造价 · 主材交期 &amp; 防替换五金 (.xlsx)
                  </span>
                  <span className="text-[9.5px] px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-500 font-semibold">
                    6 表动态公式
                  </span>
                </div>
                <div className="text-[10.5px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                  含 6 张互校工作表（三档造价 + 主材估算 + 12区BOM + 水电设备点位 + 主材采购交期表 + 五金单列防替换表）；按当前 {areaM2}㎡ 测算：经济 ~¥{Math.round(areaM2 * 0.22)}万 · 轻奢 ~¥{Math.round(areaM2 * 0.38)}万 · 高定 ~¥{Math.round(areaM2 * 0.62)}万。
                  {sopState.brief && sopState.brief.equipmentList.length > 0 && (
                    <span className="block mt-1 text-[10px] text-emerald-500">
                      已自动附加任务书 {sopState.brief.equipmentList.length} 项业主专属设备水电点位
                    </span>
                  )}
                </div>
              </div>
              <button
                onClick={handleExportExcel}
                disabled={busyAction !== null}
                className="wb-btn-primary py-2 rounded-[10px] text-[11.5px] font-semibold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                {busyAction === 'xlsx' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <FileSpreadsheet className="w-3.5 h-3.5" />}
                {busyAction === 'xlsx' ? '正在生成 6 表互校 Excel...' : '一键导出 6 表互校 .xlsx 报价与五金表'}
              </button>
            </div>

            <div
              className="rounded-[14px] p-4 flex flex-col justify-between gap-3"
              style={{ background: 'var(--bg-elevated)', border: '1px solid var(--border-default)' }}
            >
              <div className="space-y-1">
                <div className="flex items-center justify-between">
                  <span className="text-[13px] font-semibold flex items-center gap-1.5">
                    <Globe2 className="w-4 h-4 text-sky-400" />
                    720° VR 离线全景看房展厅 (.html)
                  </span>
                  <span className="text-[9.5px] px-2 py-0.5 rounded-full bg-sky-500/15 text-sky-400 font-semibold">
                    WebGL 免联网
                  </span>
                </div>
                <div className="text-[10.5px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                  自动兼容 360° 球面全景图与 16:9 建筑效果图沉浸弧幕投影，带右下角平面图热点雷达跳转、自动巡航与触控缩放，单文件发微信客户即点即看！
                </div>
              </div>
              <button
                onClick={handleExportVrTour}
                disabled={busyAction !== null || !hasExportableImages}
                title={!hasExportableImages ? '请先导入或勾选至少 1 张效果图' : undefined}
                className="wb-btn-secondary py-2 rounded-[10px] text-[11.5px] font-semibold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                style={{ color: 'var(--accent-brass)' }}
              >
                {busyAction === 'vr' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Globe2 className="w-3.5 h-3.5" />}
                {busyAction === 'vr'
                  ? '正在打包 720° VR 展厅...'
                  : hasExportableImages
                    ? `生成 720° VR 看房展厅（${effectiveImages.length} 视角）`
                    : '请至少勾选 1 张效果图'}
              </button>
            </div>

            <div
              className="rounded-[14px] p-4 flex flex-col justify-between gap-3"
              style={{ background: 'var(--bg-elevated)', border: '1px solid var(--border-default)' }}
            >
              <div className="space-y-1">
                <div className="flex items-center justify-between">
                  <span className="text-[13px] font-semibold flex items-center gap-1.5">
                    <FileCode2 className="w-4 h-4" style={{ color: 'var(--accent-brass)' }} />
                    暗黑画廊网页提案 (.html)
                  </span>
                  <span
                    className="text-[9.5px] px-2 py-0.5 rounded-full font-mono"
                    style={{
                      background: 'var(--bg-surface)',
                      color: 'var(--text-secondary)',
                      border: '1px solid var(--border-default)'
                    }}
                  >
                    PDF 打印就绪
                  </span>
                </div>
                <div className="text-[10.5px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                  原版暗黑画廊式全屏交互汇报页，支持浏览器一键打印输出高精度 PDF 或投屏宣讲。
                </div>
              </div>
              <button
                onClick={handleExportHtmlDeck}
                disabled={busyAction !== null || !hasExportableImages}
                title={!hasExportableImages ? '请先导入或勾选至少 1 张效果图' : undefined}
                className="wb-btn-secondary py-2 rounded-[10px] text-[11.5px] font-medium flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {busyAction === 'html' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <FileCode2 className="w-3.5 h-3.5" />}
                {busyAction === 'html'
                  ? '正在导出...'
                  : hasExportableImages
                    ? '导出暗黑画廊 HTML 提案'
                    : '请至少勾选 1 张效果图'}
              </button>
            </div>
          </div>

          {/* 第 5 项：全案 SOP 可打印交付手册（设计任务书 + 开工交底 + 6 项自查单） */}
          <div
            className="rounded-[14px] p-3.5 flex flex-wrap items-center justify-between gap-3"
            style={{ background: 'var(--bg-elevated)', border: '1px solid var(--accent-brass-border)' }}
          >
            <div className="min-w-0 flex-1 space-y-0.5">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-[12.5px] font-semibold flex items-center gap-1.5">
                  <ClipboardCheck className="w-4 h-4 shrink-0" style={{ color: 'var(--accent-brass)' }} />
                  《设计任务书 + 开工交底 + 6 项自查单》全案 SOP 手册
                </span>
                <span
                  className="text-[9.5px] px-2 py-0.5 rounded-full font-medium"
                  style={{ background: 'var(--accent-brass-soft)', color: 'var(--accent-brass)' }}
                >
                  A4 随图打印 · 零 CDN
                </span>
              </div>
              <div className="text-[10.5px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                汇总九维度需求任务书与红线签字、A/B/C 三案对比冻结、9 项施工图三级校审、变更签证台账（≥3 项自动复盘预警）及开工四方交底 + 交付前 6 项自查单。
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => {
                  onClose()
                  setSopModalOpen(true)
                }}
                className="wb-btn-secondary px-3 py-2 rounded-[10px] text-[11px] font-medium cursor-pointer"
              >
                编辑 SOP 台账
              </button>
              <button
                type="button"
                onClick={handleExportSopReport}
                disabled={busyAction !== null}
                className="wb-btn-primary px-3.5 py-2 rounded-[10px] text-[11.5px] font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                {busyAction === 'sop' ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <ClipboardCheck className="w-3.5 h-3.5" />
                )}
                <span>
                  {busyAction === 'sop'
                    ? '正在生成 A4 手册...'
                    : '导出可打印《设计任务书 + 开工交底 + 6 项自查单》'}
                </span>
              </button>
            </div>
          </div>

          {/* 微信互动交付与物料情绪板 3 卡快捷条 */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-[11.5px] font-semibold">微信互动交付与物料情绪板</span>
              <span className="text-[10px]" style={{ color: 'var(--text-muted)' }}>
                自动套用白标「{brandProfile.studioName}」· 手机免装 App 微信直开
              </span>
            </div>
            <div className="grid grid-cols-3 gap-3">
              <div
                className="rounded-[14px] p-3.5 flex flex-col justify-between gap-2.5"
                style={{ background: 'var(--bg-elevated)', border: '1px solid var(--border-default)' }}
              >
                <div className="space-y-1">
                  <div className="text-[12px] font-semibold flex items-center gap-1.5">
                    <Smartphone className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--accent-brass)' }} />
                    <span>业主手机互动问卷 (.html)</span>
                  </div>
                  <div className="text-[10px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                    微信直发业主填写户型、预算与红线，提交后一键生成 [DW_INTAKE_V1] 回执回填 SOP。
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleExportClientQuestionnaire}
                  disabled={busyAction !== null}
                  className="wb-btn-secondary py-1.5 px-2.5 rounded-[9px] text-[11px] font-medium flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                  style={{ color: 'var(--accent-brass)' }}
                >
                  {busyAction === 'questionnaire' ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Smartphone className="w-3.5 h-3.5" />
                  )}
                  <span>{busyAction === 'questionnaire' ? '正在生成问卷...' : '导出业主手机问卷'}</span>
                </button>
              </div>

              <div
                className="rounded-[14px] p-3.5 flex flex-col justify-between gap-2.5"
                style={{ background: 'var(--bg-elevated)', border: '1px solid var(--border-default)' }}
              >
                <div className="space-y-1">
                  <div className="text-[12px] font-semibold flex items-center gap-1.5">
                    <MessageSquareQuote className="w-3.5 h-3.5 shrink-0 text-emerald-500" />
                    <span>业主微信审图批注页 (.html)</span>
                  </div>
                  <div className="text-[10px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                    打包已选效果图发微信，业主点图插红钉写修改意见，回传 [DW_REVIEW_V1] 直通灯箱局部重绘。
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleExportClientReviewPack}
                  disabled={busyAction !== null || !hasExportableImages}
                  title={!hasExportableImages ? '请先导入或勾选至少 1 张效果图' : undefined}
                  className="wb-btn-secondary py-1.5 px-2.5 rounded-[9px] text-[11px] font-medium flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {busyAction === 'review-pack' ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <MessageSquareQuote className="w-3.5 h-3.5 text-emerald-500" />
                  )}
                  <span>
                    {busyAction === 'review-pack'
                      ? '正在打包审图页...'
                      : hasExportableImages
                        ? `导出审图批注页（${effectiveImages.length} 张）`
                        : '请至少勾选 1 张效果图'}
                  </span>
                </button>
              </div>

              <div
                className="rounded-[14px] p-3.5 flex flex-col justify-between gap-2.5"
                style={{ background: 'var(--bg-elevated)', border: '1px solid var(--accent-brass-border)' }}
              >
                <div className="space-y-1">
                  <div className="text-[12px] font-semibold flex items-center gap-1.5">
                    <LayoutGrid className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--accent-brass)' }} />
                    <span>空间物料情绪板工坊 (1080P)</span>
                  </div>
                  <div className="text-[10px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                    一键排版主视觉大图 + PBR 材质贴图卡 + RAL 色卡 + 品牌落款，导出 1920×1080 高清情绪板。
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    onClose()
                    setMoodboardModalOpen(true)
                  }}
                  disabled={busyAction !== null}
                  className="wb-btn-primary py-1.5 px-2.5 rounded-[9px] text-[11px] font-semibold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>打开情绪板工坊</span>
                </button>
              </div>
            </div>
          </div>

          {/* 勾选参与导出的效果图 */}
          <div className="space-y-2">
            <div className="flex items-center justify-between text-[11.5px]">
              <span className="font-semibold">
                勾选纳入本次交付的空间效果图（已选 {effectiveImages.length} / {candidateImages.length}）
                {projectRenders.length === 0 && candidateImages.length > 0 && (
                  <span className="ml-2 text-[10px] font-normal" style={{ color: 'var(--accent-brass)' }}>
                    当前项目暂无自建图，已自动挂载标杆灵感图方便即刻试用导出
                  </span>
                )}
              </span>
              {candidateImages.length > 0 && (
                <button
                  onClick={() =>
                    setSelectedIds(selectedIds.length === candidateImages.length ? [] : candidateImages.map((c) => c.id))
                  }
                  className="text-[10.5px] hover:underline cursor-pointer"
                  style={{ color: 'var(--accent-brass)' }}
                >
                  {selectedIds.length === candidateImages.length ? '取消全选' : '全选全部'}
                </button>
              )}
            </div>
            {candidateImages.length === 0 ? (
              <div
                className="rounded-[12px] p-6 text-center text-[11.5px]"
                style={{
                  background: 'var(--bg-elevated)',
                  border: '1px dashed var(--border-default)',
                  color: 'var(--text-muted)'
                }}
              >
                当前项目暂无可交付的效果图，请先在工作台导入或生成效果图后再导出 PPTX / VR / HTML（造价 Excel 报价单仍可独立导出）。
              </div>
            ) : (
              <div className="grid grid-cols-4 gap-2">
                {candidateImages.map((img) => {
                  const checked = selectedIds.includes(img.id)
                  const reviewStatus = clientReviewStatusByAsset[img.id]
                  const reviewPinCount = clientReviewPinsByAsset[img.id]?.length ?? 0
                  return (
                    <button
                      key={img.id}
                      onClick={() => toggleSelect(img.id)}
                      className="relative rounded-[10px] overflow-hidden aspect-video text-left cursor-pointer group"
                      style={{
                        border: checked ? '2px solid var(--accent-brass)' : '1px solid var(--border-default)'
                      }}
                    >
                      <img src={img.url} alt={img.title} className="w-full h-full object-cover" />
                      {reviewStatus === 'approved' && (
                        <span className="absolute top-1.5 left-1.5 px-1.5 py-0.5 rounded bg-emerald-600/90 text-white text-[8.5px] font-semibold">
                          ✓ 业主定稿
                        </span>
                      )}
                      {reviewStatus === 'revise' && (
                        <span className="absolute top-1.5 left-1.5 px-1.5 py-0.5 rounded bg-rose-600/90 text-white text-[8.5px] font-semibold">
                          ✎ 待修改{reviewPinCount > 0 ? ` (${reviewPinCount})` : ''}
                        </span>
                      )}
                      <div className="absolute inset-x-0 bottom-0 px-2 py-1 bg-gradient-to-t from-black/85 to-transparent text-white text-[9.5px] truncate">
                        {img.title}
                      </div>
                      <div
                        className={`absolute top-1.5 right-1.5 w-5 h-5 rounded-full flex items-center justify-center ${
                          checked ? 'bg-[#c8a567] text-[#111]' : 'bg-black/60 text-white/60'
                        }`}
                      >
                        <Check className="w-3 h-3" />
                      </div>
                    </button>
                  )
                })}
              </div>
            )}
          </div>

          {errorMsg && (
            <div className="rounded-xl p-3 text-[11px] bg-red-500/15 border border-red-500/35 text-red-600 dark:text-red-400">
              {errorMsg}
            </div>
          )}

          {logs.length > 0 && (
            <div className="space-y-1.5">
              <div className="text-[11px] font-semibold">本次已生成交付物</div>
              {logs.map((lg, idx) => (
                <div
                  key={idx}
                  className="rounded-xl px-3.5 py-2.5 flex items-center justify-between gap-3"
                  style={{ background: 'var(--bg-elevated)', border: '1px solid rgba(16,185,129,0.35)' }}
                >
                  <div className="min-w-0 flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
                    <div className="min-w-0">
                      <div className="text-[11.5px] font-semibold">{lg.kind}</div>
                      <div className="text-[10px] truncate" style={{ color: 'var(--text-muted)' }}>
                        {lg.summary}
                      </div>
                    </div>
                  </div>
                  <button
                    onClick={() => window.workbenchApi?.workspace?.revealInFinder(lg.path)}
                    className="wb-btn-secondary shrink-0 px-2.5 py-1 rounded-lg text-[10.5px] flex items-center gap-1 cursor-pointer"
                  >
                    <FolderOpen className="w-3 h-3" /> 定位文件
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
