import React, { useEffect, useMemo, useRef, useState } from 'react'
import {
  X,
  Columns2,
  Eye,
  MapPin,
  Paintbrush,
  CheckCircle2,
  Star,
  Clock,
  Trash2,
  ArrowRight,
  Sparkles,
  Loader2
} from 'lucide-react'
import { useWorkbenchStore } from '../store/useWorkbenchStore'

interface ReviewPin {
  id: string
  index: number
  xPct: number
  yPct: number
  note: string
}

function upgradeToFullPreviewUrl(url?: string): string {
  if (!url) return ''
  return url.replace(/\/thumbnail(\?.*)?$/, '/preview$1')
}

export const ImageCompareLightboxModal: React.FC = () => {
  const {
    compareLightbox,
    closeCompareLightbox,
    openInpaintStudio,
    assets,
    assetStatuses,
    setAssetStatus,
    loadSampleVillaProject,
    pushToast
  } = useWorkbenchStore()

  const { open } = compareLightbox

  const imageAssets = useMemo(
    () => assets.filter((a) => Boolean(a.previewUrl) && (/\.(png|jpe?g|webp)$/i.test(a.name) || a.category === 'renders')),
    [assets]
  )
  const imageAssetsRef = useRef(imageAssets)
  imageAssetsRef.current = imageAssets

  const [mode, setMode] = useState<'inspect' | 'compare'>('inspect')
  const [primaryUrl, setPrimaryUrl] = useState('')
  const [primaryTitle, setPrimaryTitle] = useState('')
  const [primaryAssetId, setPrimaryAssetId] = useState<string | undefined>(undefined)
  const [secondaryUrl, setSecondaryUrl] = useState('')
  const [secondaryTitle, setSecondaryTitle] = useState('')
  const [splitPct, setSplitPct] = useState(50)
  const [dragging, setDragging] = useState(false)
  const [pins, setPins] = useState<ReviewPin[]>([])
  const [pinModeActive, setPinModeActive] = useState(false)
  const [loadingSample, setLoadingSample] = useState(false)

  const stageRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    if (!open) return
    const currentImages = imageAssetsRef.current
    const hasExplicitPrimary = Boolean(compareLightbox.primaryUrl)
    const fallbackFirst = hasExplicitPrimary ? undefined : currentImages[0]
    const pUrl = upgradeToFullPreviewUrl(compareLightbox.primaryUrl || fallbackFirst?.previewUrl || '')
    const pTitle = compareLightbox.primaryTitle || fallbackFirst?.name || '效果图审图'
    setPrimaryUrl(pUrl)
    setPrimaryTitle(pTitle)
    setPrimaryAssetId(compareLightbox.primaryAssetId ?? (hasExplicitPrimary ? undefined : fallbackFirst?.id))

    const fallbackSecond = currentImages.find((a) => upgradeToFullPreviewUrl(a.previewUrl) !== pUrl)
    setSecondaryUrl(upgradeToFullPreviewUrl(compareLightbox.secondaryUrl || fallbackSecond?.previewUrl || pUrl))
    setSecondaryTitle(compareLightbox.secondaryTitle || fallbackSecond?.name || '对比参考图')
    setMode(compareLightbox.mode || (compareLightbox.secondaryUrl ? 'compare' : 'inspect'))
    setSplitPct(50)
    setPins([])
    setPinModeActive(false)
  }, [open, compareLightbox])

  // 当灯箱处于空态时一键载入示例别墅全案后，立即自动挂载首两张对比图
  useEffect(() => {
    if (!open || primaryUrl || imageAssets.length === 0) return
    const first = imageAssets[0]
    const pUrl = upgradeToFullPreviewUrl(first.previewUrl || '')
    if (!pUrl) return
    const second = imageAssets.find((a) => upgradeToFullPreviewUrl(a.previewUrl) !== pUrl)
    setPrimaryUrl(pUrl)
    setPrimaryTitle(first.name)
    setPrimaryAssetId(first.id)
    setSecondaryUrl(upgradeToFullPreviewUrl(second?.previewUrl || pUrl))
    setSecondaryTitle(second?.name || '对比参考图')
  }, [open, primaryUrl, imageAssets])

  if (!open) return null

  const handleLoadSampleVilla = async () => {
    if (loadingSample) return
    setLoadingSample(true)
    try {
      await loadSampleVillaProject()
    } finally {
      setLoadingSample(false)
    }
  }

  const currentStatus = primaryAssetId ? assetStatuses[primaryAssetId] || 'draft' : 'draft'

  const updateSplit = (clientX: number) => {
    const el = stageRef.current
    if (!el) return
    const rect = el.getBoundingClientRect()
    const pct = Math.max(2, Math.min(98, ((clientX - rect.left) / Math.max(1, rect.width)) * 100))
    setSplitPct(pct)
  }

  const handleDropPin = (e: React.MouseEvent<HTMLDivElement>) => {
    if (mode !== 'inspect' || !pinModeActive) return
    const rect = e.currentTarget.getBoundingClientRect()
    const xPct = ((e.clientX - rect.left) / Math.max(1, rect.width)) * 100
    const yPct = ((e.clientY - rect.top) / Math.max(1, rect.height)) * 100
    setPins((prev) => [
      ...prev,
      {
        id: `pin_${Date.now()}`,
        index: prev.length + 1,
        xPct,
        yPct,
        note: ''
      }
    ])
  }

  const handleSendPinsToInpaint = () => {
    if (!primaryUrl) return
    const combinedNotes = pins
      .map((p) => (p.note.trim() ? `#${p.index} ${p.note.trim()}` : ''))
      .filter(Boolean)
      .join('；')
    if (pins.length > 0) {
      pushToast({
        kind: 'info',
        title: `已携带 ${pins.length} 条批注进入局部重绘`,
        detail: primaryTitle
      })
    }
    closeCompareLightbox()
    openInpaintStudio({
      imageUrl: primaryUrl,
      title: primaryTitle.replace(/\.[^.]+$/, ''),
      initialPrompt: combinedNotes
        ? `按审图批注执行局部精修：${combinedNotes}；严格保持未修改区域的建筑结构与周边材质不变。`
        : ''
    })
  }

  return (
    <div className="fixed inset-0 z-[68] flex items-center justify-center p-4">
      <div className="fixed inset-0 bg-black/75 backdrop-blur-[6px]" onClick={closeCompareLightbox} />

      <div
        className="relative z-10 w-full max-w-[1360px] h-[92vh] rounded-[20px] flex flex-col overflow-hidden shadow-2xl"
        style={{
          background: 'var(--bg-surface)',
          border: '1px solid var(--border-default)',
          color: 'var(--text-primary)'
        }}
      >
        {/* 顶栏 */}
        <div
          className="h-[54px] shrink-0 px-5 flex items-center justify-between gap-3"
          style={{ borderBottom: '1px solid var(--border-default)', background: 'var(--bg-elevated)' }}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="flex items-center gap-1 p-0.5 rounded-[10px]" style={{ background: 'var(--bg-canvas)' }}>
              <button
                onClick={() => setMode('inspect')}
                className={`px-3 py-1 rounded-[8px] text-[11px] font-medium flex items-center gap-1.5 cursor-pointer ${
                  mode === 'inspect' ? 'wb-btn-primary' : 'opacity-75 hover:opacity-100'
                }`}
              >
                <Eye className="w-3.5 h-3.5" />
                单图精审 & 钉点批注
              </button>
              <button
                onClick={() => setMode('compare')}
                className={`px-3 py-1 rounded-[8px] text-[11px] font-medium flex items-center gap-1.5 cursor-pointer ${
                  mode === 'compare' ? 'wb-btn-primary' : 'opacity-75 hover:opacity-100'
                }`}
              >
                <Columns2 className="w-3.5 h-3.5" />
                前后拉杆对比 (Before/After)
              </button>
            </div>
            <span className="text-[12px] font-semibold truncate">{primaryTitle}</span>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {primaryAssetId && (
              <div className="flex items-center gap-1 mr-1">
                {[
                  {
                    id: 'draft' as const,
                    label: '初稿',
                    toastKind: 'warning' as const,
                    toastTitle: '已标记为「需局部修改 / 初稿」',
                    icon: <Clock className="w-3 h-3" />
                  },
                  {
                    id: 'candidate' as const,
                    label: '候选',
                    toastKind: 'info' as const,
                    toastTitle: '已标记为「候选方案」',
                    icon: <Star className="w-3 h-3" />
                  },
                  {
                    id: 'approved' as const,
                    label: '客户定稿',
                    toastKind: 'success' as const,
                    toastTitle: '已标记为「客户定稿」',
                    icon: <CheckCircle2 className="w-3 h-3" />
                  }
                ].map((st) => (
                  <button
                    key={st.id}
                    onClick={() => {
                      setAssetStatus(primaryAssetId, st.id)
                      pushToast({
                        kind: st.toastKind,
                        title: st.toastTitle,
                        detail: primaryTitle
                      })
                    }}
                    className={`px-2 py-1 rounded-[7px] text-[10.5px] flex items-center gap-1 cursor-pointer ${
                      currentStatus === st.id ? 'wb-btn-primary' : 'wb-btn-secondary'
                    }`}
                  >
                    {st.icon}
                    {st.label}
                  </button>
                ))}
              </div>
            )}

            {mode === 'inspect' && (
              <button
                onClick={() => setPinModeActive((v) => !v)}
                disabled={!primaryUrl}
                title={!primaryUrl ? '当前暂无可批注图片' : undefined}
                className={`px-3 py-1.5 rounded-[9px] text-[11px] flex items-center gap-1.5 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                  pinModeActive ? 'wb-btn-primary' : 'wb-btn-secondary'
                }`}
              >
                <MapPin className="w-3.5 h-3.5" />
                {pinModeActive ? '点击画面插钉中...' : '插钉批注'}
              </button>
            )}

            <button
              onClick={handleSendPinsToInpaint}
              disabled={!primaryUrl}
              title={!primaryUrl ? '请先导入或生成效果图后再局部重绘' : undefined}
              className="wb-btn-primary px-3 py-1.5 rounded-[9px] text-[11px] font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
            >
              <Paintbrush className="w-3.5 h-3.5" />
              {pins.length > 0 ? `带 ${pins.length} 条批注进局部重绘` : '局部重绘 / 换灯换材'}
            </button>

            <button
              onClick={closeCompareLightbox}
              className="wb-btn-secondary p-1.5 rounded-[9px] cursor-pointer"
              title="关闭 (Esc)"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* 主体区域 */}
        <div className="flex-1 flex min-h-0 overflow-hidden" style={{ background: 'var(--bg-canvas)' }}>
          <div className="flex-1 flex items-center justify-center p-4 min-w-0 overflow-hidden">
            {!primaryUrl ? (
              <div
                className="rounded-[14px] px-6 py-8 text-center max-w-[440px] space-y-3"
                style={{
                  background: 'var(--bg-surface)',
                  border: '1px dashed var(--border-default)',
                  color: 'var(--text-muted)'
                }}
              >
                <div className="text-[13px] font-semibold" style={{ color: 'var(--text-primary)' }}>
                  当前项目暂无可审图或对比的效果图
                </div>
                <div className="text-[11.5px] leading-relaxed">
                  请先在左侧素材栏导入本地渲染图、通过智能体生成效果图，或一键载入示例别墅全案立即体验拉杆对比与钉点批注。
                </div>
                <div className="pt-1 flex justify-center">
                  <button
                    type="button"
                    onClick={handleLoadSampleVilla}
                    disabled={loadingSample}
                    className="wb-btn-primary px-4 py-2 rounded-[10px] text-[12px] font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60"
                  >
                    {loadingSample ? (
                      <>
                        <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                        <span>正在载入示例别墅全案...</span>
                      </>
                    ) : (
                      <>
                        <Sparkles className="w-3.5 h-3.5 shrink-0" />
                        <span>✦ 一键载入示例别墅全案</span>
                      </>
                    )}
                  </button>
                </div>
              </div>
            ) : mode === 'inspect' ? (
              <div
                onClick={handleDropPin}
                className={`relative max-w-full max-h-full inline-block rounded-[12px] overflow-hidden shadow-2xl ${
                  pinModeActive ? 'cursor-crosshair' : 'cursor-default'
                }`}
              >
                <img
                  src={primaryUrl}
                  alt={primaryTitle}
                  draggable={false}
                  className="block max-w-full max-h-[calc(92vh-180px)] w-auto h-auto"
                />
                {pins.map((pin) => (
                  <div
                    key={pin.id}
                    onClick={(e) => e.stopPropagation()}
                    style={{ left: `${pin.xPct}%`, top: `${pin.yPct}%` }}
                    className="absolute -translate-x-1/2 -translate-y-1/2 w-7 h-7 rounded-full bg-red-500 text-white text-[11px] font-bold flex items-center justify-center ring-2 ring-white shadow-lg"
                  >
                    {pin.index}
                  </div>
                ))}
              </div>
            ) : (
              <div
                ref={stageRef}
                onPointerDown={(e) => {
                  e.currentTarget.setPointerCapture(e.pointerId)
                  setDragging(true)
                  updateSplit(e.clientX)
                }}
                onPointerMove={(e) => {
                  if (dragging) updateSplit(e.clientX)
                }}
                onPointerUp={() => setDragging(false)}
                onPointerCancel={() => setDragging(false)}
                onPointerLeave={() => setDragging(false)}
                className="relative max-w-full max-h-[calc(92vh-180px)] overflow-hidden rounded-[12px] shadow-2xl select-none cursor-ew-resize"
              >
                <img
                  src={secondaryUrl || primaryUrl}
                  alt={secondaryTitle}
                  draggable={false}
                  className="block max-w-full max-h-[calc(92vh-180px)] w-auto h-auto"
                />
                <img
                  src={primaryUrl}
                  alt={primaryTitle}
                  draggable={false}
                  className="absolute inset-0 w-full h-full object-contain pointer-events-none"
                  style={{ clipPath: `inset(0 ${100 - splitPct}% 0 0)` }}
                />
                <div
                  className="absolute inset-y-0 w-[2px] bg-[#e6c47a] shadow-[0_0_12px_rgba(230,196,122,0.9)] pointer-events-none"
                  style={{ left: `${splitPct}%` }}
                >
                  <div className="absolute top-1/2 -translate-x-1/2 -translate-y-1/2 w-9 h-9 rounded-full bg-[#141519]/90 border-2 border-[#e6c47a] flex items-center justify-center text-[#f7e1ad] text-[12px] font-bold">
                    ⇄
                  </div>
                </div>
                <span className="absolute top-3 left-3 px-2.5 py-1 rounded-full bg-black/75 text-white text-[10.5px] pointer-events-none">
                  左侧 A · {primaryTitle}
                </span>
                <span className="absolute top-3 right-3 px-2.5 py-1 rounded-full bg-[#c8a567]/95 text-[#121316] text-[10.5px] font-semibold pointer-events-none">
                  右侧 B · {secondaryTitle}
                </span>
              </div>
            )}
          </div>

          {/* 右侧：钉点批注清单（仅 inspect 且有钉点或开启批注时展示） */}
          {mode === 'inspect' && (pinModeActive || pins.length > 0) && (
            <div
              className="w-[300px] shrink-0 p-3 flex flex-col gap-2.5 overflow-y-auto"
              style={{ borderLeft: '1px solid var(--border-default)', background: 'var(--bg-surface)' }}
            >
              <div className="text-[12px] font-semibold flex items-center justify-between">
                <span>客户修改批注（{pins.length}）</span>
                {pins.length > 0 && (
                  <button
                    onClick={() => setPins([])}
                    className="text-[10px] text-red-400 hover:underline cursor-pointer"
                  >
                    清空
                  </button>
                )}
              </div>
              {pins.length === 0 ? (
                <div className="text-[11px] py-8 text-center" style={{ color: 'var(--text-muted)' }}>
                  点击左侧效果图任意位置，即可落下红色编号钉，记录“换哪盏灯 / 改哪面墙”
                </div>
              ) : (
                pins.map((p) => (
                  <div
                    key={p.id}
                    className="rounded-[10px] p-2.5 space-y-1.5"
                    style={{ background: 'var(--bg-elevated)', border: '1px solid var(--border-subtle)' }}
                  >
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="font-semibold text-red-400">#{p.index} 修改点</span>
                      <button
                        onClick={() =>
                          setPins((prev) =>
                            prev.filter((x) => x.id !== p.id).map((x, i) => ({ ...x, index: i + 1 }))
                          )
                        }
                        className="opacity-60 hover:opacity-100 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <input
                      value={p.note}
                      onChange={(e) =>
                        setPins((prev) => prev.map((x) => (x.id === p.id ? { ...x, note: e.target.value } : x)))
                      }
                      placeholder="输入意见：如换极简双环吊灯..."
                      className="apple-input w-full rounded-[7px] px-2 py-1 text-[11px]"
                    />
                  </div>
                ))
              )}
              {pins.length > 0 && (
                <button
                  onClick={handleSendPinsToInpaint}
                  className="wb-btn-primary mt-auto py-2 rounded-[9px] text-[11.5px] font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <ArrowRight className="w-3.5 h-3.5" />
                  带着批注直接局部重绘
                </button>
              )}
            </div>
          )}
        </div>

        {/* 底部项目图库快切条 */}
        {imageAssets.length > 0 && (
          <div
            className="h-[88px] shrink-0 px-4 py-2 flex items-center gap-2.5 overflow-x-auto"
            style={{ borderTop: '1px solid var(--border-default)', background: 'var(--bg-elevated)' }}
          >
            <div className="text-[10px] shrink-0 leading-tight" style={{ color: 'var(--text-muted)' }}>
              {mode === 'compare' ? '点击选左图 A\n右键/按钮设右图 B' : '切换项目审图\n成果库'}
            </div>
            {imageAssets.map((a) => {
              const full = upgradeToFullPreviewUrl(a.previewUrl)
              const isA = full === primaryUrl
              const isB = mode === 'compare' && full === secondaryUrl
              return (
                <div
                  key={a.id}
                  onClick={() => {
                    if (full !== primaryUrl) {
                      setPins([])
                      setPinModeActive(false)
                    }
                    setPrimaryUrl(full)
                    setPrimaryTitle(a.name)
                    setPrimaryAssetId(a.id)
                  }}
                  onContextMenu={(e) => {
                    if (mode === 'compare') {
                      e.preventDefault()
                      setSecondaryUrl(full)
                      setSecondaryTitle(a.name)
                    }
                  }}
                  className="relative h-[64px] w-[108px] shrink-0 rounded-[8px] overflow-hidden cursor-pointer group"
                  style={{
                    border: isA
                      ? '2px solid #ef4444'
                      : isB
                        ? '2px solid #e6c47a'
                        : '1px solid var(--border-default)'
                  }}
                >
                  <img src={a.previewUrl} alt={a.name} className="w-full h-full object-cover" />
                  {isA && (
                    <span className="absolute top-1 left-1 px-1 rounded bg-red-500 text-white text-[9px] font-bold">
                      A
                    </span>
                  )}
                  {isB && (
                    <span className="absolute top-1 right-1 px-1 rounded bg-[#e6c47a] text-black text-[9px] font-bold">
                      B
                    </span>
                  )}
                  {mode === 'compare' && !isB && (
                    <button
                      onClick={(e) => {
                        e.stopPropagation()
                        setSecondaryUrl(full)
                        setSecondaryTitle(a.name)
                      }}
                      className="absolute bottom-1 right-1 px-1.5 py-0.5 rounded bg-black/75 text-[#f3d796] text-[8.5px] opacity-0 group-hover:opacity-100 transition-opacity cursor-pointer"
                    >
                      设为右B
                    </button>
                  )}
                </div>
              )
            })}
          </div>
        )}
      </div>
    </div>
  )
}
