import React, { useEffect, useState } from 'react'
import {
  X,
  Layers,
  Sparkles,
  Upload,
  Wand2,
  Sun,
  Crosshair,
  CheckCircle2,
  ZoomIn,
  RefreshCw,
  Copy
} from 'lucide-react'
import { useWorkbenchStore } from '../store/useWorkbenchStore'
import {
  buildAntiCgRefinementPrompt,
  buildClayPrompt,
  buildSoftFurnishingClayPrompt,
  buildStyleExtractNoLayoutPrompt,
  createInitialColumns,
  DEFAULT_SOFT_FURNISHING_BY_ROOM,
  describeArrowDirection,
  syncGlobalSettingsFromFirstColumn,
  type RoomWorkflowColumn
} from '../../../shared/workflow/integratedPipeline'

interface Props {
  open: boolean
  onClose: () => void
}

const ROOM_TYPES: RoomWorkflowColumn['roomType'][] = [
  '客厅',
  '餐厅',
  '厨房',
  '主卧',
  '客卧',
  '儿童房',
  '卫生间',
  '玄关',
  '庭院'
]

export const IntegratedWorkflowModal: React.FC<Props> = ({ open, onClose }) => {
  const { projectSession, sendCodePrompt } = useWorkbenchStore()
  const [colCount, setColCount] = useState(6)
  const [columns, setColumns] = useState<RoomWorkflowColumn[]>(() => createInitialColumns(6))
  const [globalModel, setGlobalModel] = useState('gptfree-pool/gpt-image-2')
  const [globalRatio, setGlobalRatio] = useState('16:9')
  const [globalStyleNote, setGlobalStyleNote] = useState(
    '烟熏深灰直纹橡木饰面、哑光深灰石灰岩大板地砖、黑白根奢石、香槟古铜拉丝金属、米灰粗麻软包、3000K 隐藏线性洗墙光 + 江南自然庭院天光'
  )
  const [styleRefPreview, setStyleRefPreview] = useState<string>('')
  const [markupColId, setMarkupColId] = useState<string | null>(null)
  const [markupTool, setMarkupTool] = useState<'box' | 'arrow'>('box')
  const [arrowStart, setArrowStart] = useState<{ colId: string; x: number; y: number } | null>(null)
  const [markupLabelInput, setMarkupLabelInput] = useState('落地窗')
  const [lightboxUrl, setLightboxUrl] = useState<string | null>(null)
  const [lightboxZoom, setLightboxZoom] = useState(1)
  const [busyBanner, setBusyBanner] = useState('')

  useEffect(() => {
    if (!lightboxUrl) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopImmediatePropagation()
        setLightboxUrl(null)
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [lightboxUrl])

  if (!open) return null

  const applyColCount = (n: number) => {
    const clamped = Math.max(2, Math.min(10, n))
    setColCount(clamped)
    setColumns((prev) => {
      if (clamped <= prev.length) return prev.slice(0, clamped)
      const fresh = createInitialColumns(clamped)
      return [...prev, ...fresh.slice(prev.length)]
    })
  }

  const updateCol = (id: string, patch: Partial<RoomWorkflowColumn>) => {
    setColumns((prev) => prev.map((c) => (c.id === id ? { ...c, ...patch } : c)))
  }

  const handleUploadToCol = (id: string, file?: File) => {
    if (!file) return
    const reader = new FileReader()
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        updateCol(id, { floorplanImageUrl: reader.result })
      }
    }
    reader.readAsDataURL(file)
  }

  const handleStyleRefUpload = (file?: File) => {
    if (!file) return
    const reader = new FileReader()
    reader.onload = () => {
      if (typeof reader.result === 'string') setStyleRefPreview(reader.result)
    }
    reader.readAsDataURL(file)
  }

  const handleImageClickAddMarkup = (col: RoomWorkflowColumn, e: React.MouseEvent<HTMLDivElement>) => {
    if (markupColId !== col.id) return
    const rect = e.currentTarget.getBoundingClientRect()
    const nx = Math.max(0.04, Math.min(0.96, (e.clientX - rect.left) / rect.width))
    const ny = Math.max(0.04, Math.min(0.96, (e.clientY - rect.top) / rect.height))

    if (markupTool === 'arrow') {
      if (!arrowStart || arrowStart.colId !== col.id) {
        setArrowStart({ colId: col.id, x: nx, y: ny })
      } else {
        const directionLabel = describeArrowDirection(arrowStart.x, arrowStart.y, nx, ny)
        const cameraArrow = { x1: arrowStart.x, y1: arrowStart.y, x2: nx, y2: ny, directionLabel }
        updateCol(col.id, {
          cameraArrow,
          clayPrompt: buildClayPrompt(col.roomType, col.markups, '', cameraArrow)
        })
        setArrowStart(null)
      }
      return
    }

    const x = Math.max(0.05, Math.min(0.8, nx - 0.08))
    const y = Math.max(0.05, Math.min(0.8, ny - 0.08))
    const nextId = col.markups.length + 1
    const nextMarkups = [
      ...col.markups,
      { id: nextId, label: markupLabelInput.trim() || `区域 ${nextId}`, x, y, w: 0.18, h: 0.16 }
    ]
    updateCol(col.id, {
      markups: nextMarkups,
      clayPrompt: buildClayPrompt(col.roomType, nextMarkups, '', col.cameraArrow)
    })
  }

  const runStageForColumn = async (
    col: RoomWorkflowColumn,
    stage: 'clay' | 'soft-clay' | 'style-render' | 'gi-refine'
  ) => {
    updateCol(col.id, { status: 'running' })
    try {
      let prompt = col.clayPrompt
      let sourceImage = col.floorplanImageUrl
      if (stage === 'soft-clay') {
        prompt = col.softClayPrompt || buildSoftFurnishingClayPrompt(col.roomType, col.softFurnishingItems)
        sourceImage = col.clayImageUrl || col.floorplanImageUrl
      } else if (stage === 'style-render') {
        prompt = buildStyleExtractNoLayoutPrompt(globalStyleNote, col.roomType, col.styleOverrideNote)
        sourceImage = col.softClayImageUrl || col.clayImageUrl || col.floorplanImageUrl
      } else if (stage === 'gi-refine') {
        prompt = col.refinePrompt || buildAntiCgRefinementPrompt(col.roomType)
        sourceImage = col.styleRenderImageUrl || col.softClayImageUrl || col.clayImageUrl
      }

      if (window.workbenchApi?.gateway?.generateImages && projectSession) {
        const res = await window.workbenchApi.gateway.generateImages({
          prompt,
          count: 1,
          ratio: globalRatio,
          model: globalModel,
          nodeType: `integrated-${stage}`,
          structureImageDataUrl: sourceImage,
          session: projectSession
        })
        const url = res?.images?.[0]?.url
        if (stage === 'clay') updateCol(col.id, { clayPrompt: prompt, clayImageUrl: url, status: 'done' })
        else if (stage === 'soft-clay')
          updateCol(col.id, { softClayPrompt: prompt, softClayImageUrl: url, status: 'done' })
        else if (stage === 'style-render')
          updateCol(col.id, { styleRenderImageUrl: url, status: 'done' })
        else updateCol(col.id, { refinePrompt: prompt, refinedImageUrl: url, status: 'done' })
      } else {
        sendCodePrompt(`【集成工作流·${stage}·${col.roomType}】${prompt}`)
        updateCol(col.id, { status: 'done' })
      }
    } catch {
      updateCol(col.id, { status: 'error' })
    }
  }

  const runBatchStage = async (stage: 'clay' | 'soft-clay' | 'style-render' | 'gi-refine') => {
    const labelMap = {
      clay: '① 批量生成结构白模',
      'soft-clay': '② 批量白模软装体量深化',
      'style-render': '③ 批量风格渲染（排除布局）',
      'gi-refine': '④ 批量反 CG / 色彩渗透精修'
    }
    setBusyBanner(`正在执行：${labelMap[stage]}（共 ${columns.length} 列）...`)
    try {
      await Promise.allSettled(columns.map((c) => runStageForColumn(c, stage)))
    } finally {
      setBusyBanner('')
    }
  }

  const isMacElectron =
    typeof navigator !== 'undefined' &&
    /Mac/i.test(navigator.platform) &&
    Boolean((window as unknown as { workbenchApi?: unknown }).workbenchApi)

  return (
    <div
      className="fixed inset-0 z-50 flex flex-col"
      style={{ background: 'var(--bg-canvas)', color: 'var(--text-primary)' }}
    >
      {/* 顶栏（仅在 macOS Electron 避让 hiddenInset 交通灯 + 支持窗口拖动） */}
      <div
        className={`wb-header app-drag-region h-[52px] shrink-0 ${
          isMacElectron ? 'pl-[78px]' : 'pl-5'
        } pr-5 flex items-center justify-between gap-3`}
      >
        <div className="flex items-center gap-3 min-w-0">
          <div
            className="w-8 h-8 rounded-[9px] shrink-0 flex items-center justify-center"
            style={{ background: 'var(--accent-brass-soft)', border: '1px solid var(--accent-brass-border)' }}
          >
            <Layers className="w-4 h-4" style={{ color: 'var(--accent-brass)' }} />
          </div>
          <div className="min-w-0">
            <div className="text-[14px] font-semibold flex items-center gap-2 truncate">
              <span>家装平面图 · 4 阶段集成工作流</span>
              <span
                className="hidden xl:inline-block text-[10px] px-2 py-0.5 rounded font-normal"
                style={{ background: 'var(--accent-brass-soft)', color: 'var(--accent-brass)' }}
              >
                多列批处理 · 标记模式 · 反 CG 精修
              </span>
            </div>
            <div className="text-[10px] truncate" style={{ color: 'var(--text-muted)' }}>
              ① 结构白模 → ② 软装体量+光影深化 → ③ 风格参考「排除布局」渲染 → ④ 反 CG / 色彩渗透（GI）精修
            </div>
          </div>
        </div>

        <div className="app-no-drag shrink-0 flex items-center gap-2">
          <div
            className="apple-input text-[11px] flex items-center gap-1.5 px-2 py-1 rounded-lg"
            style={{ color: 'var(--text-secondary)' }}
          >
            <span>房间列数</span>
            <button
              type="button"
              onClick={() => applyColCount(colCount - 1)}
              disabled={colCount <= 2}
              aria-label="减少房间列数"
              className="wb-btn-secondary w-5 h-5 rounded flex items-center justify-center text-xs font-mono leading-none disabled:opacity-35 cursor-pointer"
            >
              -
            </button>
            <span
              className="w-5 text-center font-mono font-semibold tabular-nums"
              style={{ color: 'var(--text-primary)' }}
            >
              {colCount}
            </span>
            <button
              type="button"
              onClick={() => applyColCount(colCount + 1)}
              disabled={colCount >= 10}
              aria-label="增加房间列数"
              className="wb-btn-secondary w-5 h-5 rounded flex items-center justify-center text-xs font-mono leading-none disabled:opacity-35 cursor-pointer"
            >
              +
            </button>
          </div>
          <select
            value={globalModel}
            onChange={(e) => setGlobalModel(e.target.value)}
            className="apple-input rounded-lg px-2.5 py-1 text-[11px]"
          >
            <option value="gptfree-pool/gpt-image-2">GPT Image 2</option>
            <option value="nano-banana-2">Nano Banana 2</option>
            <option value="seedream-5-pro">即梦 5.0 Pro</option>
          </select>
          <select
            value={globalRatio}
            onChange={(e) => setGlobalRatio(e.target.value)}
            className="apple-input rounded-lg px-2 py-1 text-[11px]"
          >
            <option value="16:9">16:9</option>
            <option value="3:2">3:2</option>
            <option value="4:3">4:3</option>
            <option value="9:16">9:16</option>
          </select>
          <button
            onClick={() => setColumns((prev) => syncGlobalSettingsFromFirstColumn(prev))}
            className="wb-btn-secondary px-2.5 py-1 rounded-lg text-[11px] flex items-center gap-1 cursor-pointer"
          >
            <Copy className="w-3 h-3" style={{ color: 'var(--accent-brass)' }} />
            以图 1 同步配置
          </button>
          <button
            onClick={onClose}
            className="wb-btn-secondary p-1.5 rounded-lg cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* 全局一键批处理控制条 + 全局风格参考图（排除布局） */}
      <div className="px-5 py-2.5 flex flex-wrap items-center justify-between gap-3 shrink-0" style={{ background: "var(--bg-base)", borderBottom: "1px solid var(--border-default)" }}>
        <div className="flex items-center gap-2 flex-1 min-w-[340px]">
          <label className="wb-btn-secondary shrink-0 px-2.5 py-1.5 rounded-lg border-dashed text-[11px] flex items-center gap-1.5 cursor-pointer" style={{ borderColor: "var(--accent-brass-border)", color: "var(--accent-brass)" }}>
            <Upload className="w-3.5 h-3.5" />
            <span>{styleRefPreview ? '更换全局风格参考图' : '上传全局风格参考图（排除布局）'}</span>
            <input
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => handleStyleRefUpload(e.target.files?.[0])}
            />
          </label>
          {styleRefPreview && (
            <img
              src={styleRefPreview}
              alt="风格参考"
              onDoubleClick={() => {
                setLightboxUrl(styleRefPreview)
                setLightboxZoom(1)
              }}
              className="w-9 h-9 rounded object-cover cursor-zoom-in"
              style={{ border: '1px solid var(--accent-brass-border)' }}
            />
          )}
          <input
            value={globalStyleNote}
            onChange={(e) => setGlobalStyleNote(e.target.value)}
            placeholder="全局材质光影提取词（排除布局，仅迁移材质/色温/光影）..."
            className="apple-input flex-1 rounded-lg px-3 py-1.5 text-[11px]"
          />
        </div>

        <div className="flex items-center gap-1.5">
          <button
            onClick={() => runBatchStage('clay')}
            className="wb-btn-secondary px-2.5 py-1.5 rounded-lg text-[11px] cursor-pointer"
          >
            ① 批量白模
          </button>
          <button
            onClick={() => runBatchStage('soft-clay')}
            className="wb-btn-secondary px-2.5 py-1.5 rounded-lg text-[11px] cursor-pointer"
          >
            ② 批量软装深化
          </button>
          <button
            onClick={() => runBatchStage('style-render')}
            className="wb-btn-primary px-3 py-1.5 rounded-lg text-[11px] flex items-center gap-1 cursor-pointer"
          >
            <Sparkles className="w-3.5 h-3.5" />
            ③ 一键风格渲染
          </button>
          <button
            onClick={() => runBatchStage('gi-refine')}
            className="px-3 py-1.5 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/40 text-emerald-700 dark:text-emerald-300 font-medium text-[11px] flex items-center gap-1 cursor-pointer"
          >
            <Sun className="w-3.5 h-3.5" />
            ④ 一键反 CG 精修
          </button>
        </div>
      </div>

      {busyBanner && (
        <div
          className="px-5 py-1.5 text-[11px] font-medium flex items-center gap-2"
          style={{
            background: 'var(--accent-brass-soft)',
            borderBottom: '1px solid var(--accent-brass-border)',
            color: 'var(--accent-brass)'
          }}
        >
          <RefreshCw className="w-3.5 h-3.5 animate-spin" />
          <span>{busyBanner}</span>
        </div>
      )}

      {/* 横向多列滚动工作区 */}
      <div className="flex-1 overflow-x-auto overflow-y-auto p-4">
        <div className="flex gap-3.5 min-w-max">
          {columns.map((col) => {
            const isMarking = markupColId === col.id
            const previewFinal = col.refinedImageUrl || col.styleRenderImageUrl || col.softClayImageUrl || col.clayImageUrl
            return (
              <div
                key={col.id}
                className="w-[310px] shrink-0 rounded-2xl p-3 flex flex-col gap-2.5" style={{ background: "var(--bg-elevated)", border: "1px solid var(--border-default)" }}
              >
                {/* 列头 */}
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-1.5">
                    <span
                      className="text-[11px] font-mono font-medium px-1.5 py-0.5 rounded"
                      style={{ background: 'var(--accent-brass-soft)', color: 'var(--accent-brass)' }}
                    >
                      图 {col.index}
                    </span>
                    <select
                      value={col.roomType}
                      onChange={(e) => {
                        const rt = e.target.value as RoomWorkflowColumn['roomType']
                        updateCol(col.id, {
                          roomType: rt,
                          softFurnishingItems: DEFAULT_SOFT_FURNISHING_BY_ROOM[rt],
                          clayPrompt: buildClayPrompt(rt, col.markups)
                        })
                      }}
                      className="apple-input rounded px-2 py-0.5 text-[11px]"
                    >
                      {ROOM_TYPES.map((rt) => (
                        <option key={rt} value={rt}>
                          {rt}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="flex items-center gap-1">
                    {col.status === 'done' && <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400" />}
                    <button
                      onClick={() => setMarkupColId(isMarking ? null : col.id)}
                      className={`px-2 py-0.5 rounded text-[10px] flex items-center gap-1 cursor-pointer border ${
                        isMarking
                          ? 'bg-rose-500/15 border-rose-500/50 text-rose-700 dark:text-rose-300 font-medium'
                          : 'wb-btn-secondary'
                      }`}
                    >
                      <Crosshair className="w-3 h-3" />
                      {isMarking ? '完成标记' : '标记模式'}
                    </button>
                  </div>
                </div>

                {isMarking && (
                  <div className="space-y-1.5 bg-rose-500/10 border border-rose-500/35 rounded-lg px-2 py-1.5 text-[10px] text-rose-700 dark:text-rose-300">
                    <div className="flex items-center gap-1">
                      <button
                        onClick={() => {
                          setMarkupTool('arrow')
                          setArrowStart(null)
                        }}
                        className={`px-1.5 py-0.5 rounded cursor-pointer ${
                          markupTool === 'arrow'
                            ? 'bg-rose-600 text-white font-semibold'
                            : 'wb-btn-secondary text-rose-700 dark:text-rose-300'
                        }`}
                      >
                        ↗ 画红箭头（点起点→点朝向）
                      </button>
                      <button
                        onClick={() => {
                          setMarkupTool('box')
                          setArrowStart(null)
                        }}
                        className={`px-1.5 py-0.5 rounded cursor-pointer ${
                          markupTool === 'box'
                            ? 'bg-rose-600 text-white font-semibold'
                            : 'wb-btn-secondary text-rose-700 dark:text-rose-300'
                        }`}
                      >
                        ▢ 框选标字
                      </button>
                    </div>
                    {markupTool === 'box' ? (
                      <div className="flex items-center gap-1.5">
                        <span className="shrink-0 font-medium">标签：</span>
                        <input
                          value={markupLabelInput}
                          onChange={(e) => setMarkupLabelInput(e.target.value)}
                          className="apple-input flex-1 rounded px-1.5 py-0.5 text-[10px]"
                          placeholder="如：落地窗/沙发"
                        />
                      </div>
                    ) : (
                      <div className="text-[9.5px] text-rose-700 dark:text-rose-300">
                        {arrowStart?.colId === col.id
                          ? '已定点相机位置，请点击第二点确定红色视向箭头...'
                          : col.cameraArrow
                            ? `当前视向：${col.cameraArrow.directionLabel}（再次点击重画）`
                            : '在平面图上先点相机站位，再点看向方向'}
                      </div>
                    )}
                  </div>
                )}

                {/* 平面图 / 白模输入槽 + 标记框叠加 */}
                <div
                  onClick={(e) => handleImageClickAddMarkup(col, e)}
                  className={`relative h-36 rounded-lg bg-[var(--bg-canvas)] border border-dashed ${
                    isMarking ? 'border-red-400 cursor-crosshair' : 'border-[var(--border-default)]'
                  } overflow-hidden flex items-center justify-center`}
                >
                  {col.floorplanImageUrl ? (
                    <>
                      <img
                        src={col.floorplanImageUrl}
                        alt={`图${col.index}`}
                        onDoubleClick={() => {
                          if (!isMarking) {
                            setLightboxUrl(col.floorplanImageUrl!)
                            setLightboxZoom(1)
                          }
                        }}
                        className="w-full h-full object-contain"
                      />
                      {col.cameraArrow && (
                        <svg
                          viewBox="0 0 100 100"
                          preserveAspectRatio="none"
                          className="absolute inset-0 w-full h-full pointer-events-none"
                        >
                          <defs>
                            <marker
                              id={`arrow-${col.id}`}
                              viewBox="0 0 10 10"
                              refX="7"
                              refY="5"
                              markerWidth="5"
                              markerHeight="5"
                              orient="auto-start-reverse"
                            >
                              <path d="M 0 1 L 10 5 L 0 9 z" fill="#ef4444" />
                            </marker>
                          </defs>
                          <line
                            x1={col.cameraArrow.x1 * 100}
                            y1={col.cameraArrow.y1 * 100}
                            x2={col.cameraArrow.x2 * 100}
                            y2={col.cameraArrow.y2 * 100}
                            stroke="#ef4444"
                            strokeWidth="2.2"
                            markerEnd={`url(#arrow-${col.id})`}
                          />
                          <circle
                            cx={col.cameraArrow.x1 * 100}
                            cy={col.cameraArrow.y1 * 100}
                            r="2.6"
                            fill="#ef4444"
                            stroke="#ffffff"
                            strokeWidth="0.9"
                          />
                        </svg>
                      )}
                      {col.markups.map((m) => (
                        <div
                          key={m.id}
                          style={{
                            left: `${m.x * 100}%`,
                            top: `${m.y * 100}%`,
                            width: `${m.w * 100}%`,
                            height: `${m.h * 100}%`
                          }}
                          className="absolute border border-red-500 bg-red-500/15 rounded-sm pointer-events-none"
                        >
                          <span className="absolute -top-4 left-0 bg-red-600 text-white text-[9px] px-1 rounded-sm whitespace-nowrap">
                            #{m.id} {m.label}
                          </span>
                        </div>
                      ))}
                    </>
                  ) : (
                    <label className="text-[11px] text-[var(--text-muted)] hover:text-[var(--accent-brass)] flex flex-col items-center gap-1 cursor-pointer transition-colors">
                      <Upload className="w-4 h-4" />
                      <span>上传平面图 / 3D 白模</span>
                      <input
                        type="file"
                        accept="image/*"
                        className="hidden"
                        onChange={(e) => handleUploadToCol(col.id, e.target.files?.[0])}
                      />
                    </label>
                  )}
                </div>

                {/* ② 软装体量与光影深化 */}
                <div className="space-y-1">
                  <div className="text-[10px] text-[var(--text-secondary)] flex items-center justify-between">
                    <span>② 软装体量与光影深化（白模态）</span>
                    <button
                      onClick={() => runStageForColumn(col, 'soft-clay')}
                      className="font-medium hover:underline cursor-pointer"
                      style={{ color: 'var(--accent-brass)' }}
                    >
                      单列深化
                    </button>
                  </div>
                  <textarea
                    rows={2}
                    value={col.softFurnishingItems}
                    onChange={(e) => updateCol(col.id, { softFurnishingItems: e.target.value })}
                    className="apple-input w-full rounded-lg p-1.5 text-[10px] resize-none"
                  />
                </div>

                {/* ③ 本列风格覆写 */}
                <div className="space-y-1">
                  <div className="text-[10px] text-[var(--text-secondary)] flex items-center justify-between">
                    <span>③ 本列局部材质覆写（可选）</span>
                    <button
                      onClick={() => runStageForColumn(col, 'style-render')}
                      className="font-medium hover:underline cursor-pointer"
                      style={{ color: 'var(--accent-brass)' }}
                    >
                      单列渲染
                    </button>
                  </div>
                  <input
                    value={col.styleOverrideNote}
                    onChange={(e) => updateCol(col.id, { styleOverrideNote: e.target.value })}
                    placeholder="如：厨房偏冷灰岩板、卫浴长虹玻璃..."
                    className="apple-input w-full rounded-lg px-2 py-1 text-[10px]"
                  />
                </div>

                {/* ④ 成品预览 + 反 CG 精修 */}
                <div className="rounded-lg h-32 overflow-hidden relative flex items-center justify-center" style={{ background: "var(--bg-canvas)", border: "1px solid var(--border-default)" }}>
                  {previewFinal ? (
                    <>
                      <img
                        src={previewFinal}
                        alt="成品预览"
                        onDoubleClick={() => {
                          setLightboxUrl(previewFinal)
                          setLightboxZoom(1)
                        }}
                        className="w-full h-full object-cover cursor-zoom-in"
                      />
                      <button
                        onClick={() => {
                          setLightboxUrl(previewFinal)
                          setLightboxZoom(1)
                        }}
                        className="absolute right-1.5 bottom-1.5 p-1 rounded bg-black/65 text-white/80 hover:text-white cursor-pointer"
                      >
                        <ZoomIn className="w-3.5 h-3.5" />
                      </button>
                    </>
                  ) : (
                    <span className="text-[10px] text-[var(--text-muted)]">等待生成 · 双击图片可全屏缩放</span>
                  )}
                </div>

                <button
                  onClick={() => runStageForColumn(col, 'gi-refine')}
                  className="w-full py-1.5 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/35 text-[10px] font-medium text-emerald-700 dark:text-emerald-300 flex items-center justify-center gap-1 cursor-pointer"
                >
                  <Wand2 className="w-3 h-3" />
                  ④ 反 CG / 色彩渗透（GI）结构锁定精修
                </button>
              </div>
            )
          })}
        </div>
      </div>

      {/* 双击全屏滚轮缩放灯箱 */}
      {lightboxUrl && (
        <div
          onClick={() => setLightboxUrl(null)}
          onWheel={(e) => {
            e.preventDefault()
            setLightboxZoom((z) => Math.max(0.5, Math.min(3, z + (e.deltaY < 0 ? 0.15 : -0.15))))
          }}
          className="fixed inset-0 z-[60] bg-black/90 flex items-center justify-center p-8 cursor-zoom-out"
        >
          <img
            src={lightboxUrl}
            alt="放大预览"
            style={{ transform: `scale(${lightboxZoom})` }}
            onClick={(e) => e.stopPropagation()}
            onDoubleClick={() => setLightboxUrl(null)}
            className="max-w-full max-h-full object-contain transition-transform duration-100 rounded-lg shadow-2xl"
          />
          <div className="fixed bottom-6 px-4 py-1.5 rounded-full bg-black/75 border border-white/15 text-[11px] text-[#d4d4d8]">
            {Math.round(lightboxZoom * 100)}% · 滚轮缩放 · 双击或点击空白关闭
          </div>
        </div>
      )}
    </div>
  )
}
