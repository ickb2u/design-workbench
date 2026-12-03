import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  X,
  Paintbrush,
  Square,
  Eraser,
  Undo2,
  Trash2,
  Upload,
  Sparkles,
  Loader2,
  FolderOpen,
  Layers,
  CheckCircle2,
  Lamp,
  Palette,
  Wand2,
  ArrowRight,
  SlidersHorizontal,
  ShieldCheck,
  Image as ImageIcon,
  Search,
  RefreshCw,
  Globe,
  Minus,
  Plus
} from 'lucide-react'
import { useWorkbenchStore } from '../store/useWorkbenchStore'
import {
  CC0_PBR_MATERIALS,
  type MaterialCategory,
  type PbrMaterialSpec
} from '../../../shared/assets/pbrMaterialCatalog'
import {
  FIXTURE_STYLE_CATALOG,
  INPAINT_INTENT_CHIPS,
  STYLE_BIBLE_PRESETS,
  type FixtureCategory,
  type FixtureStyleSpec
} from '../../../shared/assets/fixtureStyleCatalog'
import type {
  GflowProbeResult,
  InpaintBlendMode,
  InpaintEngineProvider,
  InpaintRegionResult,
  InpaintTaskMode,
  OpenAssetItem,
  OpenAssetSource
} from '../../../shared/bridgeApi'

type BrushTool = 'brush' | 'wand' | 'rect' | 'eraser'
type RightTab = 'fixtures' | 'materials' | 'cloud' | 'intents'

const FIXTURE_CATS: Array<'全部' | FixtureCategory> = [
  '全部',
  '吊灯与主灯',
  '落地灯与壁灯',
  '家具与软装',
  '门窗与商业改造'
]

const MATERIAL_CATS: Array<'全部' | MaterialCategory> = [
  '全部',
  '木饰面与地板',
  '石材与岩板',
  '墙面与微水泥',
  '布艺与皮革',
  '金属与玻璃',
  '定制柜体与门板',
  '庭院户外'
]

const MIN_ZOOM = 1
const MAX_ZOOM = 3.5
const ZOOM_STEP = 0.25
const MIN_BRUSH_SIZE = 10
const MAX_BRUSH_SIZE = 140
const BRUSH_STEP = 6

function isEditableKeyboardTarget(node: EventTarget | null): boolean {
  if (!(node instanceof HTMLElement)) return false
  const tag = node.tagName
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || node.isContentEditable
}

function upgradeToFullPreviewUrl(url?: string): string {
  if (!url) return ''
  return url.replace(/\/thumbnail(\?.*)?$/, '/preview$1')
}

function fileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result || ''))
    reader.onerror = () => reject(new Error('读取本地图片失败'))
    reader.readAsDataURL(file)
  })
}

export const InpaintMaskModal: React.FC = () => {
  const {
    inpaintModal,
    closeInpaintStudio,
    assets,
    projectSession,
    activeStyleBibleId,
    syncImageToCanvas,
    refreshProjectSnapshot,
    pushToast
  } = useWorkbenchStore()

  const { open } = inpaintModal

  // 源图与尺寸
  const [sourceUrl, setSourceUrl] = useState('')
  const [sourceTitle, setSourceTitle] = useState('效果图局部精修')
  const [naturalSize, setNaturalSize] = useState<{ w: number; h: number }>({ w: 0, h: 0 })
  const imgElementRef = useRef<HTMLImageElement | null>(null)

  // 双画布：displayCanvas 显示原图 + 红色半透明涂抹层；maskCanvas 内部保持 100% 原图分辨率的黑白蒙版（白=改，黑=锁）
  const canvasViewportRef = useRef<HTMLDivElement | null>(null)
  const displayCanvasRef = useRef<HTMLCanvasElement | null>(null)
  const maskCanvasRef = useRef<HTMLCanvasElement | null>(null)
  const tintCanvasRef = useRef<HTMLCanvasElement | null>(null)
  const undoStackRef = useRef<ImageData[]>([])
  const [undoCount, setUndoCount] = useState(0)
  const [hasMaskStroke, setHasMaskStroke] = useState(false)

  // 画布缩放（100%–350%）与空格/中键平移视野
  const [zoom, setZoom] = useState(MIN_ZOOM)
  const [pan, setPan] = useState<{ x: number; y: number }>({ x: 0, y: 0 })
  const [spacePressed, setSpacePressed] = useState(false)
  const [isPanning, setIsPanning] = useState(false)
  const zoomRef = useRef(MIN_ZOOM)
  const panRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 })
  const spacePressedRef = useRef(false)
  const isPanningRef = useRef(false)
  const panStartRef = useRef<{
    x: number
    y: number
    panX: number
    panY: number
    pointerId: number
  } | null>(null)

  // 画笔与智能魔棒状态
  const [tool, setTool] = useState<BrushTool>('brush')
  const [brushSize, setBrushSize] = useState(48)
  const [wandTolerance, setWandTolerance] = useState(32)
  const [isDrawing, setIsDrawing] = useState(false)
  const lastPtRef = useRef<{ x: number; y: number } | null>(null)
  const rectStartRef = useRef<{ x: number; y: number } | null>(null)
  const [cursorPreview, setCursorPreview] = useState<{ x: number; y: number; visible: boolean }>({
    x: 0,
    y: 0,
    visible: false
  })

  // 右侧选款 / 选材 / 意图 / 融合模式
  const [rightTab, setRightTab] = useState<RightTab>('fixtures')
  const [fixtureCat, setFixtureCat] = useState<'全部' | FixtureCategory>('吊灯与主灯')
  const [materialCat, setMaterialCat] = useState<'全部' | MaterialCategory>('石材与岩板')
  const [searchQuery, setSearchQuery] = useState('')
  const [selectedFixture, setSelectedFixture] = useState<FixtureStyleSpec | null>(null)
  const [selectedMaterial, setSelectedMaterial] = useState<PbrMaterialSpec | null>(null)
  const [refItemUrl, setRefItemUrl] = useState<string>('')
  const [refItemName, setRefItemName] = useState<string>('')

  // 内置云端 CC0 实拍图直搜（木地板 / 大理石 / 洞石 / 吊灯 / 沙发）
  const [cloudQuery, setCloudQuery] = useState('大理石')
  const [cloudSource, setCloudSource] = useState<OpenAssetSource>('all')
  const [cloudItems, setCloudItems] = useState<OpenAssetItem[]>([])
  const [cloudLoading, setCloudLoading] = useState(false)
  const [cloudError, setCloudError] = useState<string | null>(null)
  const [resolvingCloudId, setResolvingCloudId] = useState<string | null>(null)

  const hasFetchedCloudRef = useRef(false)
  const cloudQueryRef = useRef(cloudQuery)
  cloudQueryRef.current = cloudQuery
  const cloudSourceRef = useRef(cloudSource)
  cloudSourceRef.current = cloudSource
  const cloudItemsLenRef = useRef(cloudItems.length)
  cloudItemsLenRef.current = cloudItems.length
  const prevProjectIdRef = useRef<string | undefined>(projectSession?.projectId)

  const [taskMode, setTaskMode] = useState<InpaintTaskMode>('fixture-swap')
  const [blendMode, setBlendMode] = useState<InpaintBlendMode>('light-blend')
  const [provider, setProvider] = useState<InpaintEngineProvider>('gflow-nano2')
  const [gflowProbe, setGflowProbe] = useState<GflowProbeResult | null>(null)
  const [gflowProfile, setGflowProfile] = useState<string>('')
  const [useStyleBible, setUseStyleBible] = useState(true)
  const [prompt, setPrompt] = useState('')

  // 执行与结果对比
  const [running, setRunning] = useState(false)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const [result, setResult] = useState<InpaintRegionResult | null>(null)
  const [showRawAi, setShowRawAi] = useState(false)
  const [comparePos, setComparePos] = useState(50)
  const [draggingSplit, setDraggingSplit] = useState(false)
  const compareBoxRef = useRef<HTMLDivElement | null>(null)

  const fileInputRef = useRef<HTMLInputElement | null>(null)
  const refItemInputRef = useRef<HTMLInputElement | null>(null)

  const activeBible = useMemo(
    () => (activeStyleBibleId ? STYLE_BIBLE_PRESETS.find((b) => b.id === activeStyleBibleId) || null : null),
    [activeStyleBibleId]
  )

  const projectImageAssets = useMemo(
    () => assets.filter((a) => Boolean(a.previewUrl) && (/\.(png|jpe?g|webp)$/i.test(a.name) || a.category === 'renders')),
    [assets]
  )

  // 切换项目时重置源图与蒙版，防止跨项目串联
  useEffect(() => {
    if (prevProjectIdRef.current !== projectSession?.projectId) {
      prevProjectIdRef.current = projectSession?.projectId
      setSourceUrl('')
      setSourceTitle('效果图局部精修')
      setNaturalSize({ w: 0, h: 0 })
      setResult(null)
      setHasMaskStroke(false)
      undoStackRef.current = []
      setUndoCount(0)
    }
  }, [projectSession?.projectId])

  // 打开时同步初始载荷 + 探测 gflow
  useEffect(() => {
    if (!open) return
    setErrorMsg(null)
    setResult(null)
    setShowRawAi(false)

    // 重置跨次打开的选中项与参考图，避免脏状态泄漏
    setSelectedFixture(null)
    setSelectedMaterial(null)
    setRefItemUrl('')
    setRefItemName('')
    setPrompt(inpaintModal.initialPrompt ?? '')

    if (inpaintModal.imageUrl) {
      setSourceUrl(upgradeToFullPreviewUrl(inpaintModal.imageUrl))
      setSourceTitle(inpaintModal.title || '效果图局部精修')
    }

    if (inpaintModal.initialRefItemUrl) {
      setRefItemUrl(inpaintModal.initialRefItemUrl)
      setRefItemName(inpaintModal.initialRefItemName || '云端 CC0 实拍参考图')
      setRightTab(inpaintModal.initialTaskMode === 'material-swap' ? 'materials' : 'fixtures')
      setTaskMode(inpaintModal.initialTaskMode || 'fixture-swap')
      setBlendMode(inpaintModal.initialBlendMode || 'light-blend')
    } else if (inpaintModal.initialFixtureId) {
      const f = FIXTURE_STYLE_CATALOG.find((x) => x.id === inpaintModal.initialFixtureId)
      if (f) {
        setSelectedFixture(f)
        setRightTab('fixtures')
        setFixtureCat(f.category)
        setTaskMode(inpaintModal.initialTaskMode || 'fixture-swap')
        setBlendMode(inpaintModal.initialBlendMode || f.recommendedBlend)
        if (!inpaintModal.initialPrompt) {
          setPrompt(`将涂抹区域替换为「${f.nameZh}」，保持原有房间透视、周边墙体与家具完全一致，自然融入室内光线。`)
        }
      }
    } else if (inpaintModal.initialMaterialId) {
      const m = CC0_PBR_MATERIALS.find((x) => x.id === inpaintModal.initialMaterialId)
      if (m) {
        setSelectedMaterial(m)
        setRightTab('materials')
        setMaterialCat(m.category)
        setTaskMode(inpaintModal.initialTaskMode || 'material-swap')
        setBlendMode(inpaintModal.initialBlendMode || 'strict-lock')
        if (!inpaintModal.initialPrompt) {
          setPrompt(`仅将涂抹区域材质替换为「${m.nameZh}」，严格锁定周边家具、门窗与空间透视不变。`)
        }
      }
    } else {
      if (inpaintModal.initialTaskMode) setTaskMode(inpaintModal.initialTaskMode)
      if (inpaintModal.initialBlendMode) setBlendMode(inpaintModal.initialBlendMode)
    }

    if (window.workbenchApi?.gateway?.probeGflow) {
      window.workbenchApi.gateway
        .probeGflow()
        .then((res) => {
          setGflowProbe(res)
          if (res.available && res.authenticated) {
            setProvider('gflow-nano2')
            setGflowProfile((prev) => prev || res.defaultProfile || res.profiles[0]?.name || '')
          } else {
            setProvider('magpie-gpt-image')
          }
        })
        .catch(() => {})
    }
  }, [open, inpaintModal])

  // 将原图与 maskCanvas 合成绘制到 displayCanvas
  const redrawDisplayCanvas = useCallback(
    (previewRect?: { x0: number; y0: number; x1: number; y1: number }) => {
      const disp = displayCanvasRef.current
      const mask = maskCanvasRef.current
      const img = imgElementRef.current
      if (!disp || !mask || !img || !mask.width || !mask.height || !img.naturalWidth || !img.naturalHeight) return
      if (disp.width !== mask.width || disp.height !== mask.height) {
        disp.width = mask.width
        disp.height = mask.height
      }
      const ctx = disp.getContext('2d')
      if (!ctx) return

      ctx.clearRect(0, 0, disp.width, disp.height)
      ctx.drawImage(img, 0, 0, disp.width, disp.height)

      // 复用单一离屏缓存画布把白色蒙版染成醒目半透明红覆盖层（避免每次 pointermove 重新分配）
      let tint = tintCanvasRef.current
      if (!tint) {
        tint = document.createElement('canvas')
        tintCanvasRef.current = tint
      }
      if (tint.width !== disp.width || tint.height !== disp.height) {
        tint.width = disp.width
        tint.height = disp.height
      }
      const tctx = tint.getContext('2d', { willReadFrequently: true })
      if (tctx) {
        tctx.clearRect(0, 0, tint.width, tint.height)
        tctx.drawImage(mask, 0, 0, disp.width, disp.height)
        const idata = tctx.getImageData(0, 0, disp.width, disp.height)
        const d = idata.data
        for (let i = 0; i < d.length; i += 4) {
          const v = d[i]
          if (v > 20) {
            d[i] = 239
            d[i + 1] = 68
            d[i + 2] = 68
            d[i + 3] = Math.round((v / 255) * 128)
          } else {
            d[i + 3] = 0
          }
        }
        tctx.putImageData(idata, 0, 0)
        ctx.drawImage(tint, 0, 0)
      }

      if (previewRect) {
        const rx = Math.min(previewRect.x0, previewRect.x1)
        const ry = Math.min(previewRect.y0, previewRect.y1)
        const rw = Math.abs(previewRect.x1 - previewRect.x0)
        const rh = Math.abs(previewRect.y1 - previewRect.y0)
        ctx.save()
        ctx.fillStyle = 'rgba(239, 68, 68, 0.36)'
        ctx.strokeStyle = '#ef4444'
        ctx.lineWidth = Math.max(2, disp.width / 420)
        ctx.setLineDash([8, 6])
        ctx.fillRect(rx, ry, rw, rh)
        ctx.strokeRect(rx, ry, rw, rh)
        ctx.restore()
      }
    },
    []
  )

  const redrawDisplayCanvasRef = useRef(redrawDisplayCanvas)
  redrawDisplayCanvasRef.current = redrawDisplayCanvas

  // 加载源图并初始化双画布（仅依赖 open & sourceUrl，避免自然尺寸变化触发二次重载）
  useEffect(() => {
    if (!open || !sourceUrl) return
    let cancelled = false
    const img = new Image()
    img.crossOrigin = 'anonymous'
    img.onload = () => {
      if (cancelled) return
      const w = img.naturalWidth || 1536
      const h = img.naturalHeight || 864
      imgElementRef.current = img
      setNaturalSize({ w, h })

      // 初始化离屏黑白蒙版画布（与原图等比，最大边 1536 兼顾速度与像素级清晰度）
      const scale = Math.min(1, 1536 / Math.max(w, h))
      const cw = Math.max(64, Math.round(w * scale))
      const ch = Math.max(64, Math.round(h * scale))

      const mask = document.createElement('canvas')
      mask.width = cw
      mask.height = ch
      const mctx = mask.getContext('2d', { willReadFrequently: true })!
      mctx.fillStyle = '#000000'
      mctx.fillRect(0, 0, cw, ch)
      maskCanvasRef.current = mask

      if (displayCanvasRef.current) {
        displayCanvasRef.current.width = cw
        displayCanvasRef.current.height = ch
      }
      undoStackRef.current = []
      setUndoCount(0)
      setHasMaskStroke(false)
      setTimeout(() => redrawDisplayCanvasRef.current(), 0)
    }
    img.onerror = () => {
      if (!cancelled) setErrorMsg('源图加载失败，请重新上传本地图片或从成果库选择。')
    }
    img.src = sourceUrl
    return () => {
      cancelled = true
    }
  }, [open, sourceUrl])

  useEffect(() => {
    if (naturalSize.w > 0 && !result) {
      redrawDisplayCanvas()
    }
  }, [naturalSize, result, redrawDisplayCanvas])

  const pushUndoSnapshot = useCallback(() => {
    const mask = maskCanvasRef.current
    if (!mask) return
    const ctx = mask.getContext('2d')
    if (!ctx) return
    const snap = ctx.getImageData(0, 0, mask.width, mask.height)
    undoStackRef.current = [...undoStackRef.current.slice(-18), snap]
    setUndoCount(undoStackRef.current.length)
  }, [])

  const recomputeHasMask = useCallback(() => {
    const mask = maskCanvasRef.current
    if (!mask) return setHasMaskStroke(false)
    const ctx = mask.getContext('2d')
    if (!ctx) return setHasMaskStroke(false)
    const data = ctx.getImageData(0, 0, mask.width, mask.height).data
    for (let i = 0; i < data.length; i += 16) {
      if (data[i] > 30) {
        setHasMaskStroke(true)
        return
      }
    }
    setHasMaskStroke(false)
  }, [])

  const handleUndo = useCallback(() => {
    const mask = maskCanvasRef.current
    if (!mask || undoStackRef.current.length === 0) return
    const ctx = mask.getContext('2d')
    if (!ctx) return
    const prev = undoStackRef.current[undoStackRef.current.length - 1]
    undoStackRef.current = undoStackRef.current.slice(0, -1)
    ctx.putImageData(prev, 0, 0)
    setUndoCount(undoStackRef.current.length)
    recomputeHasMask()
    redrawDisplayCanvas()
  }, [recomputeHasMask, redrawDisplayCanvas])

  const handleClearMask = useCallback(() => {
    const mask = maskCanvasRef.current
    if (!mask) return
    pushUndoSnapshot()
    const ctx = mask.getContext('2d')
    if (!ctx) return
    ctx.fillStyle = '#000000'
    ctx.fillRect(0, 0, mask.width, mask.height)
    setHasMaskStroke(false)
    redrawDisplayCanvas()
  }, [pushUndoSnapshot, redrawDisplayCanvas])

  const clampPan = useCallback((nextPan: { x: number; y: number }, targetZoom: number) => {
    const disp = displayCanvasRef.current
    const viewport = canvasViewportRef.current
    const baseW = disp?.offsetWidth || viewport?.clientWidth || 800
    const baseH = disp?.offsetHeight || viewport?.clientHeight || 600
    const maxX = Math.max(80, baseW * targetZoom * 0.5)
    const maxY = Math.max(80, baseH * targetZoom * 0.5)
    return {
      x: Math.max(-maxX, Math.min(maxX, nextPan.x)),
      y: Math.max(-maxY, Math.min(maxY, nextPan.y))
    }
  }, [])

  const resetZoomPan = useCallback(() => {
    zoomRef.current = MIN_ZOOM
    panRef.current = { x: 0, y: 0 }
    setZoom(MIN_ZOOM)
    setPan({ x: 0, y: 0 })
  }, [])

  const handleStepZoom = useCallback(
    (delta: number) => {
      const prevZoom = zoomRef.current
      const prevPan = panRef.current
      const rawNext = Math.round((prevZoom + delta) * 100) / 100
      const nextZoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, rawNext))
      if (nextZoom <= MIN_ZOOM) {
        resetZoomPan()
        return
      }
      const ratio = nextZoom / prevZoom
      const nextPan = clampPan({ x: prevPan.x * ratio, y: prevPan.y * ratio }, nextZoom)
      zoomRef.current = nextZoom
      panRef.current = nextPan
      setZoom(nextZoom)
      setPan(nextPan)
    },
    [clampPan, resetZoomPan]
  )

  // 关闭弹窗或切换底图时复位缩放和平移，避免残留视野偏移
  useEffect(() => {
    if (!open) {
      resetZoomPan()
      spacePressedRef.current = false
      setSpacePressed(false)
      isPanningRef.current = false
      panStartRef.current = null
      setIsPanning(false)
    }
  }, [open, resetZoomPan])

  useEffect(() => {
    resetZoomPan()
  }, [sourceUrl, resetZoomPan])

  useEffect(() => {
    if (result) {
      spacePressedRef.current = false
      setSpacePressed(false)
      isPanningRef.current = false
      panStartRef.current = null
      setIsPanning(false)
    }
  }, [result])

  const showCanvasStage = open && Boolean(sourceUrl) && !result

  // 非 passive 滚轮监听：100%–350% 围绕指针平滑缩放，退回 100% 自动复位平移
  useEffect(() => {
    if (!showCanvasStage) return
    const el = canvasViewportRef.current
    if (!el) return
    const onWheel = (e: WheelEvent) => {
      e.preventDefault()
      e.stopPropagation()
      const prevZoom = zoomRef.current
      const prevPan = panRef.current
      const clampedDelta = Math.max(-180, Math.min(180, e.deltaY))
      const sensitivity = e.ctrlKey || e.metaKey ? 0.008 : 0.0022
      const rawNext = prevZoom * Math.exp(-clampedDelta * sensitivity)
      const nextZoom =
        clampedDelta > 0 && rawNext <= 1.01
          ? MIN_ZOOM
          : Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, rawNext))

      if (nextZoom <= MIN_ZOOM) {
        resetZoomPan()
        return
      }

      const rect = el.getBoundingClientRect()
      const cursorOffsetX = e.clientX - (rect.left + rect.width / 2)
      const cursorOffsetY = e.clientY - (rect.top + rect.height / 2)
      const ratio = nextZoom / prevZoom
      const rawPan = {
        x: cursorOffsetX - ratio * (cursorOffsetX - prevPan.x),
        y: cursorOffsetY - ratio * (cursorOffsetY - prevPan.y)
      }
      const nextPan = clampPan(rawPan, nextZoom)
      zoomRef.current = nextZoom
      panRef.current = nextPan
      setZoom(nextZoom)
      setPan(nextPan)
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [showCanvasStage, clampPan, resetZoomPan])

  // 支持 ⌘Z / Ctrl+Z 撤销画笔，以及 [ / ] 调笔刷、0 复位视野、Space 抓手平移
  useEffect(() => {
    if (!open || result) return

    const onKeyDown = (e: KeyboardEvent) => {
      if (isEditableKeyboardTarget(e.target) || isEditableKeyboardTarget(document.activeElement)) {
        return
      }

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z' && !e.shiftKey) {
        e.preventDefault()
        handleUndo()
        return
      }

      if (!e.metaKey && !e.ctrlKey && !e.altKey && !e.shiftKey) {
        if (e.key === '[' || e.code === 'BracketLeft') {
          e.preventDefault()
          setBrushSize((s) => Math.max(MIN_BRUSH_SIZE, s - BRUSH_STEP))
          return
        }
        if (e.key === ']' || e.code === 'BracketRight') {
          e.preventDefault()
          setBrushSize((s) => Math.min(MAX_BRUSH_SIZE, s + BRUSH_STEP))
          return
        }
      }

      if (!e.altKey && !e.shiftKey && (e.key === '0' || e.code === 'Digit0' || e.code === 'Numpad0')) {
        e.preventDefault()
        resetZoomPan()
        return
      }

      if (!e.metaKey && !e.ctrlKey && !e.altKey && (e.code === 'Space' || e.key === ' ')) {
        e.preventDefault()
        if (!spacePressedRef.current) {
          spacePressedRef.current = true
          setSpacePressed(true)
        }
      }
    }

    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space' || e.key === ' ') {
        if (spacePressedRef.current) {
          e.preventDefault()
          spacePressedRef.current = false
          setSpacePressed(false)
        }
      }
    }

    const onBlur = () => {
      if (spacePressedRef.current) {
        spacePressedRef.current = false
        setSpacePressed(false)
      }
      if (isPanningRef.current) {
        isPanningRef.current = false
        panStartRef.current = null
        setIsPanning(false)
      }
    }

    window.addEventListener('keydown', onKeyDown)
    window.addEventListener('keyup', onKeyUp)
    window.addEventListener('blur', onBlur)
    return () => {
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('keyup', onKeyUp)
      window.removeEventListener('blur', onBlur)
    }
  }, [open, result, handleUndo, resetZoomPan])

  const getCanvasPoint = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = displayCanvasRef.current
    if (!canvas) return null
    const rect = canvas.getBoundingClientRect()
    const x = ((e.clientX - rect.left) / Math.max(1, rect.width)) * canvas.width
    const y = ((e.clientY - rect.top) / Math.max(1, rect.height)) * canvas.height
    const viewport = canvasViewportRef.current
    const vRect = viewport ? viewport.getBoundingClientRect() : rect
    return {
      x,
      y,
      viewportX: e.clientX - vRect.left,
      viewportY: e.clientY - vRect.top,
      scaleX: canvas.width / Math.max(1, rect.width)
    }
  }

  const drawMaskStroke = (
    from: { x: number; y: number },
    to: { x: number; y: number },
    erase: boolean,
    scaleX = 1
  ) => {
    const mask = maskCanvasRef.current
    if (!mask) return
    const ctx = mask.getContext('2d')
    if (!ctx) return
    ctx.save()
    ctx.strokeStyle = erase ? '#000000' : '#ffffff'
    ctx.fillStyle = erase ? '#000000' : '#ffffff'
    ctx.lineWidth = Math.max(1, brushSize * scaleX)
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'
    ctx.beginPath()
    ctx.moveTo(from.x, from.y)
    ctx.lineTo(to.x, to.y)
    ctx.stroke()
    ctx.restore()
  }

  /**
   * 毫秒级感知色差魔棒点选（自动贴合建筑墙面、大理石、地板、沙发或灯具轮廓生成干净蒙版）
   * 采用加权 RGB 感知距离连通泛洪 + 1 轮膨胀闭运算平滑空洞
   */
  const runMagicWandAt = useCallback(
    (px: number, py: number) => {
      const mask = maskCanvasRef.current
      const img = imgElementRef.current
      if (!mask || !img) return
      const w = mask.width
      const h = mask.height
      const sx = Math.max(0, Math.min(w - 1, Math.round(px)))
      const sy = Math.max(0, Math.min(h - 1, Math.round(py)))

      const srcCanvas = document.createElement('canvas')
      srcCanvas.width = w
      srcCanvas.height = h
      const sctx = srcCanvas.getContext('2d', { willReadFrequently: true })
      const mctx = mask.getContext('2d', { willReadFrequently: true })
      if (!sctx || !mctx) return

      let srcData: Uint8ClampedArray
      let maskImg: ImageData
      try {
        sctx.drawImage(img, 0, 0, w, h)
        srcData = sctx.getImageData(0, 0, w, h).data
        maskImg = mctx.getImageData(0, 0, w, h)
      } catch {
        undoStackRef.current = undoStackRef.current.slice(0, -1)
        setUndoCount(undoStackRef.current.length)
        setErrorMsg('当前图片因跨域安全策略无法读取像素，暂不支持魔棒点选；请改用涂抹画笔或重新上传本地图片。')
        return
      }
      const mData = maskImg.data

      const seedIdx = (sy * w + sx) * 4
      const sr = srcData[seedIdx]
      const sg = srcData[seedIdx + 1]
      const sb = srcData[seedIdx + 2]

      // 感知加权欧氏色差阈值（Redmean 公式，更贴近人眼对石材/木纹/吊灯亮度的区分）
      const tolSq = (wandTolerance * 2.35) ** 2
      const visited = new Uint8Array(w * h)
      const selected = new Uint8Array(w * h)
      const queue = new Int32Array(w * h)
      let head = 0
      let tail = 0

      const startPos = sy * w + sx
      visited[startPos] = 1
      selected[startPos] = 1
      queue[tail++] = startPos

      while (head < tail) {
        const cur = queue[head++]
        const cx = cur % w
        const cy = (cur - cx) / w

        const neighbors = [
          cx > 0 ? cur - 1 : -1,
          cx < w - 1 ? cur + 1 : -1,
          cy > 0 ? cur - w : -1,
          cy < h - 1 ? cur + w : -1
        ]
        for (let k = 0; k < 4; k++) {
          const n = neighbors[k]
          if (n < 0 || visited[n]) continue
          visited[n] = 1
          const ni = n * 4
          const dr = srcData[ni] - sr
          const dg = srcData[ni + 1] - sg
          const db = srcData[ni + 2] - sb
          const rMean = (srcData[ni] + sr) * 0.5
          const distSq = (2 + rMean / 256) * dr * dr + 4 * dg * dg + (2 + (255 - rMean) / 256) * db * db
          if (distSq <= tolSq) {
            selected[n] = 1
            queue[tail++] = n
          }
        }
      }

      // 1 轮轻微 3x3 膨胀平滑锯齿与孤立噪点，覆盖 0..w-1 / 0..h-1 含图像边缘像素
      for (let y = 0; y < h; y++) {
        const rowOff = y * w
        for (let x = 0; x < w; x++) {
          const idx = rowOff + x
          if (
            selected[idx] ||
            (x > 0 && selected[idx - 1]) ||
            (x < w - 1 && selected[idx + 1]) ||
            (y > 0 && selected[idx - w]) ||
            (y < h - 1 && selected[idx + w])
          ) {
            const p = idx * 4
            mData[p] = 255
            mData[p + 1] = 255
            mData[p + 2] = 255
            mData[p + 3] = 255
          }
        }
      }

      mctx.putImageData(maskImg, 0, 0)
      setHasMaskStroke(true)
      redrawDisplayCanvas()
    },
    [wandTolerance, redrawDisplayCanvas]
  )

  const onViewportPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!sourceUrl || result) return
    const isMiddleButton = e.button === 1
    const isSpacePan = e.button === 0 && spacePressedRef.current
    if (!isMiddleButton && !isSpacePan) return
    e.preventDefault()
    e.stopPropagation()
    try {
      e.currentTarget.setPointerCapture(e.pointerId)
    } catch {
      // ignore synthetic pointer capture failures
    }
    isPanningRef.current = true
    setIsPanning(true)
    panStartRef.current = {
      x: e.clientX,
      y: e.clientY,
      panX: panRef.current.x,
      panY: panRef.current.y,
      pointerId: e.pointerId
    }
  }

  const onViewportPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const viewport = canvasViewportRef.current
    if (viewport) {
      const vRect = viewport.getBoundingClientRect()
      setCursorPreview((prev) =>
        prev.visible ? { x: e.clientX - vRect.left, y: e.clientY - vRect.top, visible: true } : prev
      )
    }
    if (!isPanningRef.current || !panStartRef.current) return
    const dx = e.clientX - panStartRef.current.x
    const dy = e.clientY - panStartRef.current.y
    const nextPan = clampPan(
      { x: panStartRef.current.panX + dx, y: panStartRef.current.panY + dy },
      zoomRef.current
    )
    panRef.current = nextPan
    setPan(nextPan)
  }

  const onViewportPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isPanningRef.current) return
    if (panStartRef.current && e.currentTarget.hasPointerCapture?.(panStartRef.current.pointerId)) {
      try {
        e.currentTarget.releasePointerCapture(panStartRef.current.pointerId)
      } catch {
        // ignore if already released
      }
    }
    isPanningRef.current = false
    panStartRef.current = null
    setIsPanning(false)
  }

  const onPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!sourceUrl || result) return
    if (spacePressedRef.current || isPanningRef.current || e.button !== 0) return
    const pt = getCanvasPoint(e)
    if (!pt) return
    pushUndoSnapshot()
    if (tool === 'wand') {
      runMagicWandAt(pt.x, pt.y)
      return
    }
    try {
      ;(e.target as HTMLElement).setPointerCapture(e.pointerId)
    } catch {
      // ignore synthetic pointer capture failures
    }
    setIsDrawing(true)
    if (tool === 'rect') {
      rectStartRef.current = { x: pt.x, y: pt.y }
    } else {
      lastPtRef.current = { x: pt.x, y: pt.y }
      drawMaskStroke(pt, { x: pt.x + 0.1, y: pt.y + 0.1 }, tool === 'eraser', pt.scaleX)
      setHasMaskStroke(true)
      redrawDisplayCanvas()
    }
  }

  const onPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const pt = getCanvasPoint(e)
    if (!pt) return
    setCursorPreview({ x: pt.viewportX, y: pt.viewportY, visible: true })
    if (isPanningRef.current || !isDrawing) return
    if (tool === 'rect' && rectStartRef.current) {
      redrawDisplayCanvas({
        x0: rectStartRef.current.x,
        y0: rectStartRef.current.y,
        x1: pt.x,
        y1: pt.y
      })
    } else if (lastPtRef.current) {
      drawMaskStroke(lastPtRef.current, pt, tool === 'eraser', pt.scaleX)
      lastPtRef.current = { x: pt.x, y: pt.y }
      redrawDisplayCanvas()
    }
  }

  const onPointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!isDrawing) return
    const pt = getCanvasPoint(e)
    if (tool === 'rect' && rectStartRef.current && pt && maskCanvasRef.current) {
      const mctx = maskCanvasRef.current.getContext('2d')
      if (mctx) {
        const rx = Math.min(rectStartRef.current.x, pt.x)
        const ry = Math.min(rectStartRef.current.y, pt.y)
        const rw = Math.abs(pt.x - rectStartRef.current.x)
        const rh = Math.abs(pt.y - rectStartRef.current.y)
        if (rw > 4 && rh > 4) {
          mctx.fillStyle = '#ffffff'
          mctx.fillRect(rx, ry, rw, rh)
        }
      }
      rectStartRef.current = null
    }
    setIsDrawing(false)
    lastPtRef.current = null
    recomputeHasMask()
    redrawDisplayCanvas()
  }

  const handleUploadSource = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return
    try {
      const url = await fileToDataUrl(file)
      setSourceUrl(url)
      setSourceTitle(file.name.replace(/\.[^.]+$/, ''))
      setResult(null)
      setErrorMsg(null)
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : '读取图片失败')
    }
    e.target.value = ''
  }

  const handleUploadRefItem = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return
    try {
      const url = await fileToDataUrl(file)
      setSelectedFixture(null)
      setSelectedMaterial(null)
      setRefItemUrl(url)
      setRefItemName(file.name)
      setTaskMode('fixture-swap')
      setBlendMode('light-blend')
      if (!prompt.trim()) {
        setPrompt(`将涂抹区域替换为参考图中的指定款式（${file.name.replace(/\.[^.]+$/, '')}），自然匹配透视尺度与室内光影。`)
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : '读取款式参考图失败')
    }
    e.target.value = ''
  }

  const handlePickFixture = (f: FixtureStyleSpec) => {
    setSelectedFixture(f)
    setSelectedMaterial(null)
    setRefItemUrl('')
    setRefItemName('')
    setTaskMode('fixture-swap')
    setBlendMode(f.recommendedBlend)
    setPrompt(`将涂抹区域替换为「${f.nameZh}」（${f.summary}），自然匹配原有空间的透视比例与真实灯光光晕，其余未涂抹区域严格保持不变。`)
  }

  const handleSearchCloudInModal = useCallback(async (q: string, src: OpenAssetSource) => {
    if (!window.workbenchApi?.workspace?.searchOpenAssetLibrary) return
    setCloudLoading(true)
    setCloudError(null)
    try {
      const res = await window.workbenchApi.workspace.searchOpenAssetLibrary({
        query: q,
        source: src,
        limit: 16
      })
      setCloudItems(res.items)
      if (res.errors?.length && res.items.length === 0) {
        setCloudError(res.errors.join('；'))
      }
    } catch (err) {
      setCloudError(err instanceof Error ? err.message : '云端实拍库检索失败')
    } finally {
      setCloudLoading(false)
    }
  }, [])

  useEffect(() => {
    if (!open) {
      hasFetchedCloudRef.current = false
      return
    }
    if (rightTab === 'cloud' && !hasFetchedCloudRef.current) {
      hasFetchedCloudRef.current = true
      if (cloudItemsLenRef.current === 0) {
        handleSearchCloudInModal(cloudQueryRef.current, cloudSourceRef.current)
      }
    }
  }, [open, rightTab, handleSearchCloudInModal])

  const handleAttachCloudAsset = async (item: OpenAssetItem) => {
    setResolvingCloudId(item.id)
    setErrorMsg(null)
    try {
      const dataUrl = window.workbenchApi?.workspace?.resolveOpenAssetImage
        ? await window.workbenchApi.workspace.resolveOpenAssetImage(item.highResPreviewUrl)
        : item.highResPreviewUrl
      setSelectedFixture(null)
      setSelectedMaterial(null)
      setRefItemUrl(dataUrl)
      setRefItemName(`${item.title} (${item.source})`)
      if (item.kind === 'model') {
        setTaskMode('fixture-swap')
        setBlendMode('light-blend')
        setPrompt(`将涂抹区域的灯具/家具替换为参考图中的「${item.title}」（${item.promptSnippet}），保持房间其余部分完全不变并自然融合光影。`)
      } else {
        setTaskMode('material-swap')
        setBlendMode('strict-lock')
        setPrompt(`仅将涂抹区域的表面材质替换为参考图中的「${item.title}」（${item.promptSnippet}），严格锁定周边墙体与家具透视不变。`)
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : '加载云端参考图失败')
    } finally {
      setResolvingCloudId(null)
    }
  }

  const handlePickMaterial = (m: PbrMaterialSpec) => {
    setSelectedMaterial(m)
    setSelectedFixture(null)
    setRefItemUrl('')
    setRefItemName('')
    setTaskMode('material-swap')
    setBlendMode('strict-lock')
    setPrompt(`仅将涂抹区域的表面材质替换为「${m.nameZh}」（${m.nameEn}），严格保持原有空间结构、家具与光影关系不变。`)
  }

  const handleRunInpaint = async () => {
    if (!sourceUrl) {
      setErrorMsg('请先上传需要局部修改的室内效果图，或从右侧项目成果中选择。')
      return
    }
    if (!hasMaskStroke) {
      setErrorMsg('请先用红色画笔或矩形框，在左侧图上涂抹要替换的局部区域（例如吊灯、沙发或背景墙）。')
      return
    }
    if (!prompt.trim() && !selectedFixture && !selectedMaterial && !refItemUrl) {
      setErrorMsg('请在右侧选择一个替换款式/材质，上传参考图，或输入修改指令。')
      return
    }
    if (!window.workbenchApi?.workspace?.inpaintRegion || !projectSession) {
      setErrorMsg('当前未连接桌面端工作区会话，请在 Electron 桌面端内运行。')
      return
    }

    const mask = maskCanvasRef.current
    const disp = displayCanvasRef.current
    if (!mask || !disp) return

    setRunning(true)
    setErrorMsg(null)
    try {
      let maskDataUrl: string
      let highlightOverlayDataUrl: string
      try {
        redrawDisplayCanvas()
        maskDataUrl = mask.toDataURL('image/png')
        highlightOverlayDataUrl = disp.toDataURL('image/png')
      } catch {
        throw new Error('当前源图受跨域安全策略限制，无法导出蒙版画布；请先将图片保存到本地后重新上传。')
      }

      const promptEnHint = [
        selectedFixture?.promptSnippet,
        selectedMaterial?.promptSnippet
      ]
        .filter(Boolean)
        .join(', ')

      const targetTag = selectedFixture?.nameZh || selectedMaterial?.nameZh || (refItemName ? refItemName.replace(/\.[^.]+$/, '') : '局部精修')

      const res = await window.workbenchApi.workspace.inpaintRegion(
        {
          sourceImageUrl: sourceUrl,
          maskDataUrl,
          highlightOverlayDataUrl,
          referenceItemImageUrl: refItemUrl || undefined,
          prompt: prompt.trim() || `将涂抹区域替换为 ${targetTag}`,
          promptEnHint: promptEnHint || undefined,
          mode: taskMode,
          blendMode,
          provider,
          gflowProfile: gflowProfile || undefined,
          styleBiblePrompt: useStyleBible && activeBible ? activeBible.dnaPrompt : undefined,
          title: `${sourceTitle}_${targetTag}`
        },
        projectSession
      )

      setResult(res)
      setShowRawAi(false)
      setComparePos(52)
      await refreshProjectSnapshot()
      pushToast?.({
        kind: 'success',
        title: '局部重绘已完成',
        detail: '已自动存入项目成果库，可拖动拉杆审阅细节'
      })
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err))
    } finally {
      setRunning(false)
    }
  }

  // 链式继续精修：把本次修改结果直接设为下一轮的底图！
  const handleContinueChainEdit = () => {
    if (!result) return
    const nextUrl = showRawAi && result.rawAiPreviewUrl ? result.rawAiPreviewUrl : result.previewUrl
    setSourceUrl(nextUrl)
    setSourceTitle(`${sourceTitle}_精修`)
    setResult(null)
    setShowRawAi(false)
    setHasMaskStroke(false)
    setErrorMsg(null)
  }

  const updateCompareFromPointer = (clientX: number) => {
    const box = compareBoxRef.current
    if (!box) return
    const rect = box.getBoundingClientRect()
    const pct = Math.max(2, Math.min(98, ((clientX - rect.left) / Math.max(1, rect.width)) * 100))
    setComparePos(pct)
  }

  const filteredFixtures = useMemo(() => {
    const q = searchQuery.trim().toLowerCase()
    return FIXTURE_STYLE_CATALOG.filter((f) => {
      if (fixtureCat !== '全部' && f.category !== fixtureCat) return false
      if (!q) return true
      return (
        f.nameZh.toLowerCase().includes(q) ||
        f.nameEn.toLowerCase().includes(q) ||
        f.tag.toLowerCase().includes(q) ||
        f.summary.toLowerCase().includes(q)
      )
    })
  }, [fixtureCat, searchQuery])

  const filteredMaterials = useMemo(() => {
    const q = searchQuery.trim().toLowerCase()
    return CC0_PBR_MATERIALS.filter((m) => {
      if (materialCat !== '全部' && m.category !== materialCat) return false
      if (!q) return true
      return (
        m.nameZh.toLowerCase().includes(q) ||
        m.nameEn.toLowerCase().includes(q) ||
        m.category.toLowerCase().includes(q)
      )
    })
  }, [materialCat, searchQuery])

  if (!open) return null

  const activeResultUrl = result ? (showRawAi && result.rawAiPreviewUrl ? result.rawAiPreviewUrl : result.previewUrl) : ''
  const isViewTransformed = zoom > MIN_ZOOM || pan.x !== 0 || pan.y !== 0

  return (
    <div className="fixed inset-0 z-[65] flex items-center justify-center p-3 sm:p-5">
      <div className="fixed inset-0 bg-black/60 backdrop-blur-[4px]" onClick={closeInpaintStudio} />

      <div
        className="relative z-10 w-full max-w-[1380px] h-[92vh] rounded-[20px] flex flex-col overflow-hidden shadow-2xl"
        style={{
          background: 'var(--bg-surface)',
          border: '1px solid var(--border-default)',
          color: 'var(--text-primary)'
        }}
      >
        {/* 顶栏 */}
        <div
          className="h-[56px] shrink-0 px-5 flex items-center justify-between gap-3"
          style={{ borderBottom: '1px solid var(--border-default)', background: 'var(--bg-elevated)' }}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <div
              className="w-8 h-8 rounded-[10px] flex items-center justify-center shrink-0"
              style={{ background: 'var(--accent-brass-soft)', color: 'var(--accent-brass)' }}
            >
              <Paintbrush className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="text-[13.5px] font-semibold flex items-center gap-2 truncate">
                <span>局部精准重绘 · 换灯具 / 换材 / 单品试搭</span>
                <span
                  className="text-[10px] px-2 py-0.5 rounded-full font-medium shrink-0"
                  style={{ background: 'var(--accent-brass-soft)', color: 'var(--accent-brass)' }}
                >
                  未涂抹区像素锁死 · 链式多轮修改
                </span>
              </div>
              <div className="text-[10.5px] truncate" style={{ color: 'var(--text-muted)' }}>
                涂抹吊灯、墙面、地板或家具 → 选款式/材质或上传真实产品图 → 生成后直接拉杆验收并继续改下一处
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <input
              ref={fileInputRef}
              type="file"
              accept="image/png,image/jpeg,image/webp"
              className="hidden"
              onChange={handleUploadSource}
            />
            <button
              onClick={() => fileInputRef.current?.click()}
              className="wb-btn-secondary px-3 py-1.5 rounded-[9px] text-[11px] flex items-center gap-1.5 cursor-pointer"
            >
              <Upload className="w-3.5 h-3.5" />
              上传效果图
            </button>
            <button
              onClick={closeInpaintStudio}
              className="wb-btn-secondary p-1.5 rounded-[9px] cursor-pointer"
              title="关闭 (Esc)"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* 主体双栏 */}
        <div className="flex-1 flex min-h-0 overflow-hidden">
          {/* 左侧：涂抹画布 & Before/After 拉杆验收区 */}
          <div className="flex-1 flex flex-col min-w-0 p-4 gap-3" style={{ background: 'var(--bg-canvas)' }}>
            {/* 画笔工具条 / 结果验收条 */}
            <div
              className="rounded-[12px] px-3 py-2 flex flex-wrap items-center justify-between gap-2 shrink-0"
              style={{ background: 'var(--bg-surface)', border: '1px solid var(--border-default)' }}
            >
              {!result ? (
                <>
                  <div className="flex items-center gap-1.5 flex-wrap">
                    {[
                      { id: 'brush' as const, label: '涂抹画笔', icon: <Paintbrush className="w-3.5 h-3.5" /> },
                      { id: 'wand' as const, label: '魔棒点选', icon: <Wand2 className="w-3.5 h-3.5" /> },
                      { id: 'rect' as const, label: '矩形框选', icon: <Square className="w-3.5 h-3.5" /> },
                      { id: 'eraser' as const, label: '橡皮擦', icon: <Eraser className="w-3.5 h-3.5" /> }
                    ].map((t) => (
                      <button
                        key={t.id}
                        onClick={() => setTool(t.id)}
                        className={`px-2.5 py-1 rounded-[8px] text-[11px] flex items-center gap-1.5 cursor-pointer transition-colors ${
                          tool === t.id ? 'wb-btn-primary' : 'wb-btn-secondary'
                        }`}
                      >
                        {t.icon}
                        <span>{t.label}</span>
                      </button>
                    ))}

                    {tool === 'wand' ? (
                      <div className="flex items-center gap-2 ml-2 pl-2" style={{ borderLeft: '1px solid var(--border-subtle)' }}>
                        <span className="text-[10.5px]" style={{ color: 'var(--text-muted)' }}>
                          容差
                        </span>
                        <input
                          type="range"
                          min={10}
                          max={68}
                          value={wandTolerance}
                          onChange={(e) => setWandTolerance(Number(e.target.value))}
                          className="w-24 accent-[var(--accent-brass)] cursor-pointer"
                        />
                        <span className="text-[10.5px] font-mono w-7 tabular-nums" style={{ color: 'var(--text-secondary)' }}>
                          {wandTolerance}
                        </span>
                      </div>
                    ) : (
                      <div className="flex items-center gap-2 ml-2 pl-2" style={{ borderLeft: '1px solid var(--border-subtle)' }}>
                        <span className="text-[10.5px]" style={{ color: 'var(--text-muted)' }}>
                          笔刷
                        </span>
                        <input
                          type="range"
                          min={MIN_BRUSH_SIZE}
                          max={MAX_BRUSH_SIZE}
                          value={brushSize}
                          onChange={(e) => setBrushSize(Number(e.target.value))}
                          className="w-20 accent-[var(--accent-brass)] cursor-pointer"
                        />
                        <span className="text-[10.5px] font-mono w-7 tabular-nums" style={{ color: 'var(--text-secondary)' }}>
                          {brushSize}
                        </span>
                      </div>
                    )}
                  </div>

                  <div className="flex items-center gap-1.5 flex-wrap">
                    <div
                      className="flex items-center rounded-[8px] overflow-hidden shrink-0"
                      style={{
                        background: 'var(--bg-elevated)',
                        border: '1px solid var(--border-default)'
                      }}
                    >
                      <button
                        type="button"
                        onClick={() => handleStepZoom(-ZOOM_STEP)}
                        disabled={!sourceUrl || zoom <= MIN_ZOOM}
                        className="px-2 py-1 flex items-center justify-center cursor-pointer transition-colors hover:bg-[var(--bg-hover)] disabled:opacity-35 disabled:cursor-not-allowed"
                        style={{ color: 'var(--text-secondary)' }}
                        title="缩小画布"
                        aria-label="缩小画布"
                      >
                        <Minus className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        onClick={resetZoomPan}
                        disabled={!sourceUrl}
                        className="px-2 py-1 text-[10.5px] font-mono tabular-nums min-w-[46px] text-center cursor-pointer transition-colors hover:bg-[var(--bg-hover)] disabled:opacity-40"
                        style={{
                          borderLeft: '1px solid var(--border-subtle)',
                          borderRight: '1px solid var(--border-subtle)',
                          color: isViewTransformed ? 'var(--accent-brass)' : 'var(--text-primary)',
                          background: isViewTransformed ? 'var(--accent-brass-soft)' : 'transparent'
                        }}
                        title="点击重置缩放与平移 (快捷键 0)"
                      >
                        {Math.round(zoom * 100)}%
                      </button>
                      <button
                        type="button"
                        onClick={() => handleStepZoom(ZOOM_STEP)}
                        disabled={!sourceUrl || zoom >= MAX_ZOOM}
                        className="px-2 py-1 flex items-center justify-center cursor-pointer transition-colors hover:bg-[var(--bg-hover)] disabled:opacity-35 disabled:cursor-not-allowed"
                        style={{ color: 'var(--text-secondary)' }}
                        title="放大画布"
                        aria-label="放大画布"
                      >
                        <Plus className="w-3 h-3" />
                      </button>
                    </div>
                    <span
                      className="text-[10px] whitespace-nowrap px-1 select-none"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      滚轮缩放 · 空格拖拽 · [ ] 调笔刷
                    </span>
                    <button
                      onClick={handleUndo}
                      disabled={undoCount === 0}
                      className="wb-btn-secondary px-2.5 py-1 rounded-[8px] text-[11px] flex items-center gap-1 cursor-pointer disabled:opacity-40"
                      title="撤销上一笔 (⌘Z)"
                    >
                      <Undo2 className="w-3.5 h-3.5" />
                      撤销
                    </button>
                    <button
                      onClick={handleClearMask}
                      disabled={!hasMaskStroke}
                      className="wb-btn-secondary px-2.5 py-1 rounded-[8px] text-[11px] flex items-center gap-1 cursor-pointer disabled:opacity-40"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      清空选区
                    </button>
                  </div>
                </>
              ) : (
                <>
                  <div className="flex items-center gap-2 text-[11.5px]">
                    <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
                    <span className="font-semibold">局部精修已完成</span>
                    <span className="text-[10.5px] font-mono" style={{ color: 'var(--text-muted)' }}>
                      {result.providerUsed} · {result.elapsedSec}s · 拖动中轴对比修改前后
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {result.rawAiPreviewUrl && (
                      <button
                        onClick={() => setShowRawAi((v) => !v)}
                        className="wb-btn-secondary px-2.5 py-1 rounded-[8px] text-[10.5px] flex items-center gap-1 cursor-pointer"
                        title="对比像素锁死融合版 vs 模型原生重光版"
                      >
                        <SlidersHorizontal className="w-3 h-3" />
                        {showRawAi ? '当前：AI原生光影（切回锁定版）' : '当前：像素羽化锁定（看原生版）'}
                      </button>
                    )}
                    <button
                      onClick={() => setResult(null)}
                      className="wb-btn-secondary px-2.5 py-1 rounded-[8px] text-[10.5px] cursor-pointer"
                    >
                      返回重涂原图
                    </button>
                  </div>
                </>
              )}
            </div>

            {/* 画布核心舞台 */}
            <div
              className="flex-1 min-h-0 rounded-[14px] relative flex items-center justify-center overflow-hidden p-3"
              style={{ background: 'var(--bg-surface)', border: '1px solid var(--border-default)' }}
            >
              {!sourceUrl ? (
                <div className="max-w-[540px] w-full text-center space-y-5 p-6">
                  <div
                    className="w-14 h-14 mx-auto rounded-2xl flex items-center justify-center"
                    style={{ background: 'var(--accent-brass-soft)', color: 'var(--accent-brass)' }}
                  >
                    <Paintbrush className="w-7 h-7" />
                  </div>
                  <div className="space-y-1.5">
                    <div className="text-[15px] font-semibold">上传一张室内效果图或实拍照片开始局部精修</div>
                    <div className="text-[11.5px]" style={{ color: 'var(--text-muted)' }}>
                      支持精准替换吊灯/落地灯款式、墙面石材木饰面、地板铺贴、沙发餐桌或清除杂物
                    </div>
                  </div>

                  {/* 借鉴高转化上传自检提示卡 */}
                  <div className="grid grid-cols-2 gap-2.5 text-left">
                    <div
                      className="rounded-[11px] p-3 space-y-1"
                      style={{ background: 'var(--bg-elevated)', border: '1px solid var(--border-subtle)' }}
                    >
                      <div className="text-[11px] font-semibold flex items-center gap-1.5 text-emerald-500">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        广角镜头 · 主体完整
                      </div>
                      <div className="text-[10px]" style={{ color: 'var(--text-muted)' }}>
                        保持吊顶、灯具或家具完整入画，AI 能更准确推断尺寸与阴影关系
                      </div>
                    </div>
                    <div
                      className="rounded-[11px] p-3 space-y-1"
                      style={{ background: 'var(--bg-elevated)', border: '1px solid var(--border-subtle)' }}
                    >
                      <div className="text-[11px] font-semibold flex items-center gap-1.5 text-emerald-500">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        涂抹略宽于物体边缘
                      </div>
                      <div className="text-[10px]" style={{ color: 'var(--text-muted)' }}>
                        换吊灯时涂抹范围稍包住吊杆与顶部光晕区，过渡更自然无残留
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center justify-center gap-2.5">
                    <button
                      onClick={() => fileInputRef.current?.click()}
                      className="wb-btn-primary px-5 py-2.5 rounded-[11px] text-[12px] font-semibold flex items-center gap-2 cursor-pointer"
                    >
                      <Upload className="w-4 h-4" />
                      选择本地效果图 / 实拍图
                    </button>
                  </div>

                  {/* 一键从当前项目成果库直接选图 */}
                  {projectImageAssets.length > 0 && (
                    <div className="pt-3 space-y-2" style={{ borderTop: '1px solid var(--border-subtle)' }}>
                      <div className="text-[10.5px] font-medium text-left" style={{ color: 'var(--text-muted)' }}>
                        或直接从当前项目成果库载入（{projectImageAssets.length} 张）：
                      </div>
                      <div className="grid grid-cols-4 gap-2 max-h-[120px] overflow-y-auto">
                        {projectImageAssets.slice(0, 8).map((a) => (
                          <button
                            key={a.id}
                            onClick={() => {
                              setSourceUrl(upgradeToFullPreviewUrl(a.previewUrl))
                              setSourceTitle(a.name.replace(/\.[^.]+$/, ''))
                            }}
                            className="group relative rounded-[9px] overflow-hidden aspect-video cursor-pointer"
                            style={{ border: '1px solid var(--border-default)' }}
                          >
                            <img src={a.previewUrl} alt={a.name} className="w-full h-full object-cover group-hover:scale-105 transition-transform" />
                            <div className="absolute inset-x-0 bottom-0 bg-black/65 text-white text-[9px] px-1.5 py-0.5 truncate">
                              {a.name}
                            </div>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              ) : !result ? (
                <div
                  ref={canvasViewportRef}
                  onPointerDown={onViewportPointerDown}
                  onPointerMove={onViewportPointerMove}
                  onPointerUp={onViewportPointerUp}
                  onPointerCancel={onViewportPointerUp}
                  onPointerLeave={() => setCursorPreview((c) => ({ ...c, visible: false }))}
                  onAuxClick={(e) => {
                    if (e.button === 1) e.preventDefault()
                  }}
                  className={`relative w-full h-full flex items-center justify-center overflow-hidden select-none rounded-[10px] ${
                    isPanning ? 'cursor-grabbing' : spacePressed ? 'cursor-grab' : ''
                  }`}
                >
                  <div
                    className="flex items-center justify-center max-w-full max-h-full min-w-0 min-h-0 will-change-transform"
                    style={{
                      transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
                      transformOrigin: 'center center'
                    }}
                  >
                    <canvas
                      ref={displayCanvasRef}
                      onPointerDown={onPointerDown}
                      onPointerMove={onPointerMove}
                      onPointerUp={onPointerUp}
                      onPointerCancel={onPointerUp}
                      onPointerLeave={() => setCursorPreview((c) => ({ ...c, visible: false }))}
                      className="max-w-full max-h-[calc(92vh-215px)] w-auto h-auto rounded-[10px] shadow-lg touch-none block"
                      style={{
                        cursor: isPanning
                          ? 'grabbing'
                          : spacePressed
                            ? 'grab'
                            : tool === 'rect' || tool === 'wand'
                              ? 'crosshair'
                              : 'none'
                      }}
                    />
                  </div>
                  {/* 动态圆环画笔光标（锚定在外层未缩放 viewport 坐标系，避免随 CSS scale 二次缩放错位） */}
                  {cursorPreview.visible && !spacePressed && !isPanning && tool !== 'rect' && tool !== 'wand' && (
                    <div
                      className="pointer-events-none absolute z-10 rounded-full border-2"
                      style={{
                        left: cursorPreview.x,
                        top: cursorPreview.y,
                        width: brushSize,
                        height: brushSize,
                        transform: 'translate(-50%, -50%)',
                        borderColor: tool === 'eraser' ? '#ffffff' : '#ef4444',
                        background: tool === 'eraser' ? 'rgba(255,255,255,0.18)' : 'rgba(239,68,68,0.22)',
                        boxShadow: '0 0 0 1px rgba(0,0,0,0.45)'
                      }}
                    />
                  )}
                  <div className="pointer-events-none absolute bottom-3 left-3 z-10 px-2.5 py-1 rounded-full bg-black/70 text-[10px] text-white/90">
                    {isPanning || spacePressed
                      ? '抓手平移模式：按住左键拖拽视野 · 松开空格恢复画笔 · 按 0 复位'
                      : tool === 'wand'
                        ? '魔棒模式：直接点击地板、大理石墙或吊灯色块一键抠选（可连续点击累加区域）'
                        : hasMaskStroke
                          ? '已涂抹红色编辑区（未涂抹区将被锁定） · 点击右下角生成'
                          : '请按住鼠标左键涂抹，或切换「魔棒点选」一键吸附替换区域'}
                  </div>
                </div>
              ) : (
                /* 结果态：交互式 Before / After 拉杆对比器 */
                <div
                  ref={compareBoxRef}
                  onPointerDown={(e) => {
                    e.currentTarget.setPointerCapture(e.pointerId)
                    setDraggingSplit(true)
                    updateCompareFromPointer(e.clientX)
                  }}
                  onPointerMove={(e) => {
                    if (draggingSplit) updateCompareFromPointer(e.clientX)
                  }}
                  onPointerUp={() => setDraggingSplit(false)}
                  onPointerCancel={() => setDraggingSplit(false)}
                  onPointerLeave={() => setDraggingSplit(false)}
                  className="relative max-w-full max-h-[calc(92vh-225px)] overflow-hidden rounded-[10px] shadow-xl select-none cursor-ew-resize"
                >
                  {/* 底层：修改后成品 */}
                  <img
                    src={activeResultUrl}
                    alt="修改后"
                    draggable={false}
                    className="block max-w-full max-h-[calc(92vh-225px)] w-auto h-auto"
                  />
                  {/* 上层裁剪：修改前原图 */}
                  <img
                    src={sourceUrl}
                    alt="修改前"
                    draggable={false}
                    className="absolute inset-0 w-full h-full object-contain pointer-events-none"
                    style={{ clipPath: `inset(0 ${100 - comparePos}% 0 0)` }}
                  />
                  {/* 拉杆分割线 */}
                  <div
                    className="absolute inset-y-0 w-[2px] bg-[#e6c47a] shadow-[0_0_12px_rgba(230,196,122,0.85)] pointer-events-none"
                    style={{ left: `${comparePos}%` }}
                  >
                    <div className="absolute top-1/2 -translate-x-1/2 -translate-y-1/2 w-8 h-8 rounded-full bg-[#15161a]/90 border-2 border-[#e6c47a] flex items-center justify-center text-[#f5dfb0] text-[11px] font-bold shadow-lg">
                      ⇄
                    </div>
                  </div>
                  <span className="absolute top-3 left-3 px-2.5 py-1 rounded-full bg-black/75 text-white text-[10.5px] font-medium pointer-events-none">
                    修改前 · 原图
                  </span>
                  <span className="absolute top-3 right-3 px-2.5 py-1 rounded-full bg-[#c8a567]/95 text-[#121316] text-[10.5px] font-semibold pointer-events-none">
                    修改后 · 局部精修
                  </span>
                </div>
              )}

              {running && (
                <div className="absolute inset-0 bg-black/55 backdrop-blur-[3px] flex flex-col items-center justify-center gap-3 z-20">
                  <Loader2 className="w-9 h-9 animate-spin" style={{ color: 'var(--accent-brass)' }} />
                  <div className="text-[13px] font-semibold text-white">
                    正在调用 {provider === 'gflow-nano2' ? 'Google Flow · Nano Banana 2' : 'Magpie · GPT Image 2'} 执行局部精准重绘...
                  </div>
                  <div className="text-[11px] text-white/75">
                    完成后将自动进行 FFmpeg 羽化像素锁死合成并归档至项目成果库（约 15–35 秒）
                  </div>
                </div>
              )}
            </div>

            {/* 结果底部操作栏 */}
            {result && (
              <div
                className="rounded-[12px] px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 shrink-0"
                style={{ background: 'var(--bg-surface)', border: '1px solid var(--border-default)' }}
              >
                <div className="text-[11px] truncate" style={{ color: 'var(--text-secondary)' }}>
                  已自动归档至成果库：<span className="font-medium">{result.asset.name}</span>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    onClick={handleContinueChainEdit}
                    className="wb-btn-primary px-3.5 py-1.5 rounded-[9px] text-[11.5px] font-semibold flex items-center gap-1.5 cursor-pointer"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    以此图继续改下一处
                  </button>
                  <button
                    onClick={() => {
                      syncImageToCanvas({
                        id: result.id,
                        title: result.title,
                        url: activeResultUrl
                      })
                      closeInpaintStudio()
                    }}
                    className="wb-btn-secondary px-3 py-1.5 rounded-[9px] text-[11.5px] flex items-center gap-1.5 cursor-pointer"
                  >
                    <ArrowRight className="w-3.5 h-3.5" />
                    同步入画布节点
                  </button>
                  <button
                    onClick={() => window.workbenchApi?.workspace?.revealInFinder(result.outputPath)}
                    className="wb-btn-secondary px-3 py-1.5 rounded-[9px] text-[11.5px] flex items-center gap-1.5 cursor-pointer"
                  >
                    <FolderOpen className="w-3.5 h-3.5" />
                    定位原图
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* 右侧：灯具款式库 + 48 种 CMF 材质库 + 参考图上传 + 精准融合控制 */}
          <div
            className="w-[410px] shrink-0 flex flex-col min-h-0"
            style={{ borderLeft: '1px solid var(--border-default)', background: 'var(--bg-surface)' }}
          >
            {/* 模式切换 Tabs */}
            <div className="p-3 pb-2 space-y-2 shrink-0" style={{ borderBottom: '1px solid var(--border-subtle)' }}>
              <div className="grid grid-cols-4 gap-1">
                {[
                  { id: 'fixtures' as const, label: '灯具(28)', icon: <Lamp className="w-3 h-3" /> },
                  { id: 'materials' as const, label: '材质(48)', icon: <Palette className="w-3 h-3" /> },
                  { id: 'cloud' as const, label: '云端真图', icon: <Globe className="w-3 h-3" /> },
                  { id: 'intents' as const, label: '意图', icon: <Wand2 className="w-3 h-3" /> }
                ].map((t) => (
                  <button
                    key={t.id}
                    onClick={() => setRightTab(t.id)}
                    className={`py-1.5 rounded-[8px] text-[10.5px] font-medium flex items-center justify-center gap-1 cursor-pointer ${
                      rightTab === t.id ? 'wb-btn-primary' : 'wb-btn-secondary'
                    }`}
                  >
                    {t.icon}
                    <span>{t.label}</span>
                  </button>
                ))}
              </div>

              {(rightTab === 'fixtures' || rightTab === 'materials') && (
                <div className="apple-input flex items-center gap-2 rounded-[9px] px-2.5 py-1.5">
                  <Search className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--text-muted)' }} />
                  <input
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder={rightTab === 'fixtures' ? '搜灯具/家具：双环吊灯、水晶、无主灯、沙发...' : '搜材质：黑白根、洞石、鱼骨拼、微水泥...'}
                    className="flex-1 bg-transparent text-[11px] outline-none"
                    style={{ color: 'var(--text-primary)' }}
                  />
                </div>
              )}
            </div>

            {/* 中部滚动内容区 */}
            <div className="flex-1 overflow-y-auto p-3 space-y-3 min-h-0">
              {/* 上传真实灯具/家具参考图卡（始终在「换灯/款式」顶部最显眼位置） */}
              {rightTab === 'fixtures' && (
                <>
                  <div
                    className="rounded-[11px] p-2.5 space-y-2"
                    style={{ background: 'var(--bg-elevated)', border: '1px dashed var(--accent-brass)' }}
                  >
                    <input
                      ref={refItemInputRef}
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      className="hidden"
                      onChange={handleUploadRefItem}
                    />
                    <div className="flex items-center justify-between gap-2">
                      <div className="text-[11px] font-semibold flex items-center gap-1.5">
                        <ImageIcon className="w-3.5 h-3.5" style={{ color: 'var(--accent-brass)' }} />
                        上传指定灯具 / 家具实拍参考图（可选）
                      </div>
                      {refItemUrl ? (
                        <button
                          onClick={() => {
                            setRefItemUrl('')
                            setRefItemName('')
                          }}
                          className="text-[10px] text-red-600 dark:text-red-400 hover:underline cursor-pointer"
                        >
                          清除
                        </button>
                      ) : (
                        <button
                          onClick={() => refItemInputRef.current?.click()}
                          className="wb-btn-secondary px-2 py-0.5 rounded-[6px] text-[10px] cursor-pointer"
                        >
                          上传参考图
                        </button>
                      )}
                    </div>
                    {refItemUrl ? (
                      <div className="flex items-center gap-2.5">
                        <img
                          src={refItemUrl}
                          alt="参考款式"
                          className="w-14 h-14 rounded-[8px] object-cover shrink-0"
                          style={{ border: '1px solid var(--border-default)' }}
                        />
                        <div className="min-w-0 flex-1 text-[10px]" style={{ color: 'var(--text-muted)' }}>
                          <div className="font-medium truncate" style={{ color: 'var(--text-primary)' }}>
                            {refItemName}
                          </div>
                          <div>AI 将精准移植此图款式到涂抹区域并融合室内光线</div>
                        </div>
                      </div>
                    ) : (
                      <div className="text-[10px]" style={{ color: 'var(--text-muted)' }}>
                        客户发来某宝/品牌吊灯或沙发截图？直接传进来，AI 原样替换进当前空间！
                      </div>
                    )}
                  </div>

                  {/* 分类筛选 */}
                  <div className="flex flex-wrap gap-1">
                    {FIXTURE_CATS.map((c) => (
                      <button
                        key={c}
                        onClick={() => setFixtureCat(c)}
                        className={`px-2 py-1 rounded-[7px] text-[10px] cursor-pointer ${
                          fixtureCat === c ? 'wb-btn-primary' : 'wb-btn-secondary'
                        }`}
                      >
                        {c}
                      </button>
                    ))}
                  </div>

                  {/* 灯具/家具款式卡片网格 */}
                  <div className="grid grid-cols-2 gap-2">
                    {filteredFixtures.map((f) => {
                      const active = selectedFixture?.id === f.id
                      return (
                        <button
                          key={f.id}
                          onClick={() => handlePickFixture(f)}
                          className="text-left rounded-[10px] p-2.5 transition-all cursor-pointer space-y-1.5"
                          style={{
                            background: active ? 'var(--accent-brass-soft)' : 'var(--bg-elevated)',
                            border: active ? '1.5px solid var(--accent-brass)' : '1px solid var(--border-subtle)'
                          }}
                        >
                          <div className="flex items-center justify-between gap-1.5">
                            <div className="flex items-center gap-1">
                              <span
                                className="w-3.5 h-3.5 rounded-full inline-block shrink-0"
                                style={{ background: f.accentHex, border: '1px solid rgba(128,128,128,0.35)' }}
                              />
                              <span
                                className="w-2.5 h-2.5 rounded-full inline-block shrink-0 -ml-1.5"
                                style={{ background: f.secondaryHex, border: '1px solid rgba(128,128,128,0.35)' }}
                              />
                            </div>
                            <span
                              className="text-[9px] px-1.5 py-0.5 rounded truncate"
                              style={{ background: 'var(--bg-surface)', color: 'var(--text-muted)' }}
                            >
                              {f.tag}
                            </span>
                          </div>
                          <div className="text-[11px] font-semibold leading-snug">{f.nameZh}</div>
                          <div className="text-[9.5px] leading-snug line-clamp-2" style={{ color: 'var(--text-muted)' }}>
                            {f.summary}
                          </div>
                        </button>
                      )
                    })}
                  </div>
                </>
              )}

              {/* 48 种 CMF 材质库 */}
              {rightTab === 'materials' && (
                <>
                  <div className="flex flex-wrap gap-1">
                    {MATERIAL_CATS.map((c) => (
                      <button
                        key={c}
                        onClick={() => setMaterialCat(c)}
                        className={`px-2 py-1 rounded-[7px] text-[10px] cursor-pointer ${
                          materialCat === c ? 'wb-btn-primary' : 'wb-btn-secondary'
                        }`}
                      >
                        {c}
                      </button>
                    ))}
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    {filteredMaterials.map((m) => {
                      const active = selectedMaterial?.id === m.id
                      return (
                        <button
                          key={m.id}
                          onClick={() => handlePickMaterial(m)}
                          className="text-left rounded-[10px] p-2 transition-all cursor-pointer flex items-center gap-2"
                          style={{
                            background: active ? 'var(--accent-brass-soft)' : 'var(--bg-elevated)',
                            border: active ? '1.5px solid var(--accent-brass)' : '1px solid var(--border-subtle)'
                          }}
                        >
                          <div
                            className="w-9 h-9 rounded-[8px] shrink-0 shadow-inner"
                            style={{
                              background: `linear-gradient(135deg, ${m.baseColor}, ${m.baseColor}cc)`,
                              border: '1px solid rgba(128,128,128,0.3)'
                            }}
                          />
                          <div className="min-w-0 flex-1">
                            <div className="text-[11px] font-semibold truncate">{m.nameZh}</div>
                            <div className="text-[9.5px] truncate" style={{ color: 'var(--text-muted)' }}>
                              {m.category}
                              {m.unitPriceCny ? ` · ~¥${m.unitPriceCny}/㎡` : ''}
                            </div>
                          </div>
                        </button>
                      )
                    })}
                  </div>
                </>
              )}

              {/* 云端 CC0 实拍图直搜（实时搜 ambientCG 地板/大理石 + Poly Haven 吊灯/家具，点一下直接挂进参考图！） */}
              {rightTab === 'cloud' && (
                <div className="space-y-2.5">
                  <form
                    onSubmit={(e) => {
                      e.preventDefault()
                      handleSearchCloudInModal(cloudQuery, cloudSource)
                    }}
                    className="flex items-center gap-1.5"
                  >
                    <div className="apple-input flex-1 flex items-center gap-1.5 rounded-[8px] px-2 py-1.5">
                      <Search className="w-3 h-3 shrink-0" style={{ color: 'var(--text-muted)' }} />
                      <input
                        value={cloudQuery}
                        onChange={(e) => setCloudQuery(e.target.value)}
                        placeholder="搜大理石/木地板/洞石/吊灯/沙发..."
                        className="flex-1 bg-transparent text-[11px] outline-none"
                        style={{ color: 'var(--text-primary)' }}
                      />
                    </div>
                    <button type="submit" className="wb-btn-primary px-2.5 py-1.5 rounded-[8px] text-[10.5px] cursor-pointer">
                      搜真图
                    </button>
                  </form>

                  <div className="flex flex-wrap gap-1">
                    {[
                      { label: '🪵 木地板', q: '木地板', s: 'all' as OpenAssetSource },
                      { label: '🪨 大理石', q: '大理石', s: 'ambientcg' as OpenAssetSource },
                      { label: '🏛 洞石', q: '洞石', s: 'ambientcg' as OpenAssetSource },
                      { label: '🧱 微水泥', q: '微水泥', s: 'all' as OpenAssetSource },
                      { label: '💡 吊灯', q: '吊灯', s: 'polyhaven-models' as OpenAssetSource },
                      { label: '🛋 沙发单椅', q: '沙发', s: 'polyhaven-models' as OpenAssetSource }
                    ].map((c) => (
                      <button
                        key={c.label}
                        onClick={() => {
                          setCloudQuery(c.q)
                          setCloudSource(c.s)
                          handleSearchCloudInModal(c.q, c.s)
                        }}
                        className={`px-2 py-0.5 rounded-full text-[9.5px] cursor-pointer ${
                          cloudQuery === c.q && cloudSource === c.s ? 'wb-btn-primary' : 'wb-btn-secondary'
                        }`}
                      >
                        {c.label}
                      </button>
                    ))}
                  </div>

                  {refItemUrl && (
                    <div
                      className="rounded-[9px] p-2 flex items-center gap-2"
                      style={{ background: 'var(--accent-brass-soft)', border: '1px solid var(--accent-brass)' }}
                    >
                      <img src={refItemUrl} alt="已挂载" className="w-10 h-10 rounded-[6px] object-cover shrink-0" />
                      <div className="min-w-0 flex-1 text-[10px]">
                        <div className="font-semibold truncate">已挂载实拍参考：{refItemName}</div>
                        <div style={{ color: 'var(--text-muted)' }}>点下方生成即可移植此材质/款式</div>
                      </div>
                      <button
                        onClick={() => {
                          setRefItemUrl('')
                          setRefItemName('')
                        }}
                        className="text-[10px] text-red-600 dark:text-red-400 cursor-pointer shrink-0"
                      >
                        移除
                      </button>
                    </div>
                  )}

                  {cloudError && (
                    <div className="rounded-[9px] px-2.5 py-1.5 text-[10px] bg-amber-500/15 border border-amber-500/35 text-amber-400">
                      云端检索提示：{cloudError}
                    </div>
                  )}

                  {cloudLoading ? (
                    <div className="py-10 flex items-center justify-center gap-1.5 text-[11px]" style={{ color: 'var(--text-muted)' }}>
                      <Loader2 className="w-4 h-4 animate-spin" /> 实时拉取全球 CC0 实拍图...
                    </div>
                  ) : cloudItems.length === 0 ? (
                    <div
                      className="py-10 px-4 rounded-[10px] text-center space-y-2"
                      style={{
                        background: 'var(--bg-elevated)',
                        border: '1px dashed var(--border-default)',
                        color: 'var(--text-muted)'
                      }}
                    >
                      <div className="text-[11.5px] font-medium" style={{ color: 'var(--text-primary)' }}>
                        暂未找到匹配的云端 CC0 实拍参考图
                      </div>
                      <div className="text-[10px]">
                        可尝试更换关键词（如「大理石」「木地板」「吊灯」）或点击下方重新拉取。
                      </div>
                      <button
                        onClick={() => handleSearchCloudInModal(cloudQuery, cloudSource)}
                        className="wb-btn-secondary px-3 py-1 rounded-[7px] text-[10.5px] cursor-pointer"
                      >
                        重新检索
                      </button>
                    </div>
                  ) : (
                    <div className="grid grid-cols-2 gap-2">
                      {cloudItems.map((item) => (
                        <button
                          key={item.id}
                          onClick={() => handleAttachCloudAsset(item)}
                          disabled={resolvingCloudId === item.id}
                          className="text-left rounded-[10px] overflow-hidden cursor-pointer transition-all"
                          style={{ background: 'var(--bg-elevated)', border: '1px solid var(--border-subtle)' }}
                        >
                          <div className="relative h-24 bg-black/20 overflow-hidden">
                            <img src={item.thumbnailUrl} alt={item.title} loading="lazy" className="w-full h-full object-cover" />
                            {resolvingCloudId === item.id && (
                              <div className="absolute inset-0 bg-black/60 flex items-center justify-center">
                                <Loader2 className="w-4 h-4 animate-spin text-white" />
                              </div>
                            )}
                          </div>
                          <div className="p-1.5">
                            <div className="text-[10.5px] font-semibold truncate">{item.title}</div>
                            <div className="text-[9px] truncate" style={{ color: 'var(--text-muted)' }}>
                              点选设为替换参考图
                            </div>
                          </div>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* 快捷意图胶囊 */}
              {rightTab === 'intents' && (
                <div className="space-y-2">
                  <div className="text-[10.5px]" style={{ color: 'var(--text-muted)' }}>
                    点选高频改稿意图，自动配置最佳边缘锁定策略与指令：
                  </div>
                  <div className="grid grid-cols-1 gap-1.5">
                    {INPAINT_INTENT_CHIPS.map((chip) => (
                      <button
                        key={chip.id}
                        onClick={() => {
                          setSelectedFixture(null)
                          setSelectedMaterial(null)
                          setRefItemUrl('')
                          setRefItemName('')
                          setTaskMode(chip.mode)
                          setBlendMode(chip.blendMode)
                          setPrompt(chip.promptTemplate)
                        }}
                        className="wb-card-interactive text-left rounded-[10px] px-3 py-2 space-y-0.5 cursor-pointer"
                      >
                        <div className="text-[11.5px] font-semibold">{chip.label}</div>
                        <div className="text-[10px]" style={{ color: 'var(--text-muted)' }}>
                          {chip.promptTemplate}
                        </div>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* 底部执行控制区 */}
            <div
              className="p-3 space-y-2.5 shrink-0"
              style={{ borderTop: '1px solid var(--border-default)', background: 'var(--bg-elevated)' }}
            >
              <div className="space-y-1">
                <div className="flex items-center justify-between text-[10.5px]">
                  <span className="font-semibold">局部替换指令（可随时手改补充细节）</span>
                  {activeBible && (
                    <label className="flex items-center gap-1 cursor-pointer text-[10px]" style={{ color: 'var(--accent-brass)' }}>
                      <input
                        type="checkbox"
                        checked={useStyleBible}
                        onChange={(e) => setUseStyleBible(e.target.checked)}
                        className="accent-[var(--accent-brass)]"
                      />
                      风格圣经：{activeBible.nameZh.split('·')[0]}
                    </label>
                  )}
                </div>
                <textarea
                  value={prompt}
                  onChange={(e) => setPrompt(e.target.value)}
                  rows={2}
                  placeholder="例如：把涂抹区域的吊灯替换成意式极简双环香槟金吊灯，发出柔和3000K暖光，其余吊顶和餐桌保持不变..."
                  className="apple-input w-full rounded-[9px] px-2.5 py-2 text-[11px] resize-none outline-none"
                />
              </div>

              {/* 边缘融合锁定策略 */}
              <div className="grid grid-cols-3 gap-1">
                {[
                  { id: 'light-blend' as const, label: '光影融合', tip: '换灯具/家具推荐' },
                  { id: 'strict-lock' as const, label: '像素死锁', tip: '换墙/换地/去杂物' },
                  { id: 'full-relight' as const, label: '全图重光', tip: '改大窗/换主光源' }
                ].map((b) => (
                  <button
                    key={b.id}
                    onClick={() => setBlendMode(b.id)}
                    className={`rounded-[8px] px-2 py-1.5 text-center cursor-pointer transition-all ${
                      blendMode === b.id ? 'wb-btn-primary' : 'wb-btn-secondary'
                    }`}
                  >
                    <div className="text-[10.5px] font-semibold flex items-center justify-center gap-1">
                      <ShieldCheck className="w-3 h-3" />
                      {b.label}
                    </div>
                    <div className="text-[9px] opacity-75">{b.tip}</div>
                  </button>
                ))}
              </div>

              {/* 引擎选择 */}
              <div className="flex items-center gap-2 text-[10.5px]">
                <select
                  value={provider}
                  onChange={(e) => setProvider(e.target.value as InpaintEngineProvider)}
                  className="apple-input flex-1 rounded-[8px] px-2 py-1.5 text-[10.5px]"
                >
                  <option value="gflow-nano2">Google Flow · Nano Banana 2（推荐 · 支持多参考图）</option>
                  <option value="magpie-gpt-image">Magpie · GPT Image 2（原生 Mask 编辑）</option>
                </select>
                {provider === 'gflow-nano2' && gflowProbe?.available && gflowProbe.profiles.length > 0 && (
                  <select
                    value={gflowProfile}
                    onChange={(e) => setGflowProfile(e.target.value)}
                    className="apple-input w-[112px] rounded-[8px] px-2 py-1.5 text-[10px]"
                    title="选择 Google Flow 账号"
                  >
                    {gflowProbe.profiles.map((p) => (
                      <option key={p.name} value={p.name}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                )}
              </div>

              {errorMsg && (
                <div className="rounded-[9px] px-2.5 py-1.5 text-[10.5px] bg-red-500/15 border border-red-500/35 text-red-600 dark:text-red-400">
                  {errorMsg}
                </div>
              )}

              <button
                onClick={handleRunInpaint}
                disabled={running}
                className="wb-btn-primary w-full py-2.5 rounded-[11px] text-[12.5px] font-semibold flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
              >
                {running ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
                <span>{running ? '正在执行局部精准重绘...' : '立即执行局部替换与像素锁定合成'}</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
