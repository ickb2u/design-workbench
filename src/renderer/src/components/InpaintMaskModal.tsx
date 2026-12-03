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
  Plus,
  History,
  BadgeCheck,
  Droplet,
  Check,
  Eye
} from 'lucide-react'
import { useWorkbenchStore } from '../store/useWorkbenchStore'
import { buildGlobalBriefPromptGuard } from '../../../shared/sop/intakeParser'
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
import {
  RAL_ARCHITECTURAL_COLORS,
  type RalColorGroup,
  type RalColorSpec
} from '../../../shared/assets/ralColorCatalog'
import type {
  InpaintZoneId,
  InpaintZoneInstruction
} from '../../../shared/inpaint/inpaintTypes'
import type {
  GflowProbeResult,
  InpaintBlendMode,
  InpaintEngineProvider,
  InpaintTaskMode,
  OpenAssetItem,
  OpenAssetSource
} from '../../../shared/bridgeApi'

type BrushTool = 'brush' | 'wand' | 'rect' | 'eraser'
type RightTab = 'fixtures' | 'materials' | 'ral' | 'cloud' | 'intents'
type CompareBaselineMode = 'v0' | 'parent'

interface InpaintZoneMeta {
  id: InpaintZoneId
  name: string
  defaultLabel: string
  colorName: 'red' | 'blue' | 'green'
  hex: string
  rgb: readonly [number, number, number]
  softBg: string
  borderColor: string
}

interface ZoneHintMeta {
  promptEnHint?: string
  targetTag?: string
  labelZh?: string
}

interface ZoneSelectionMeta {
  fixtureId?: string
  materialId?: string
  ralCode?: string
  cloudId?: string
}

interface InpaintRevisionNode {
  id: string
  versionLabel: string // 'v0 原图', 'v1', 'v2'...
  title: string // e.g. '区域A 换吊灯 + 区域B 换地板'
  imageUrl: string
  rawAiPreviewUrl?: string
  outputPath?: string
  assetId?: string
  assetName?: string
  providerUsed?: string
  elapsedSec?: number
  parentVersionLabel?: string
  parentRevisionId?: string
  createdAt: string
}

type ZonePrompts = Record<InpaintZoneId, string>
type ZoneFlags = Record<InpaintZoneId, boolean>
type ZoneHints = Record<InpaintZoneId, ZoneHintMeta>
type ZoneSelections = Record<InpaintZoneId, ZoneSelectionMeta>
type ZoneUndoSnapshot = Record<InpaintZoneId, ImageData>

const ZONE_IDS: readonly InpaintZoneId[] = ['A', 'B', 'C']

const INPAINT_ZONES: Record<InpaintZoneId, InpaintZoneMeta> = {
  A: {
    id: 'A',
    name: '区域 A',
    defaultLabel: '区域 A（主改区）',
    colorName: 'red',
    hex: '#ef4444',
    rgb: [239, 68, 68],
    softBg: 'rgba(239, 68, 68, 0.14)',
    borderColor: 'rgba(239, 68, 68, 0.55)'
  },
  B: {
    id: 'B',
    name: '区域 B',
    defaultLabel: '区域 B（材质/地面）',
    colorName: 'blue',
    hex: '#3b82f6',
    rgb: [59, 130, 246],
    softBg: 'rgba(59, 130, 246, 0.14)',
    borderColor: 'rgba(59, 130, 246, 0.55)'
  },
  C: {
    id: 'C',
    name: '区域 C',
    defaultLabel: '区域 C（墙面/软装）',
    colorName: 'green',
    hex: '#10b981',
    rgb: [16, 185, 129],
    softBg: 'rgba(16, 185, 129, 0.14)',
    borderColor: 'rgba(16, 185, 129, 0.55)'
  }
}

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

const RAL_GROUPS: Array<'全部' | RalColorGroup> = [
  '全部',
  '白与暖奶油',
  '高级灰与炭黑',
  '原木咖与陶土',
  '森绿与静谧蓝',
  '点缀与金属漆'
]

const MIN_ZOOM = 1
const MAX_ZOOM = 3.5
const ZOOM_STEP = 0.25
const MIN_BRUSH_SIZE = 10
const MAX_BRUSH_SIZE = 140
const BRUSH_STEP = 6
const MAX_UNDO_ENTRIES = 15

function createEmptyZonePrompts(initialA = ''): ZonePrompts {
  return { A: initialA, B: '', C: '' }
}

function createEmptyZoneFlags(): ZoneFlags {
  return { A: false, B: false, C: false }
}

function createEmptyZoneHints(): ZoneHints {
  return { A: {}, B: {}, C: {} }
}

function createEmptyZoneSelections(): ZoneSelections {
  return { A: {}, B: {}, C: {} }
}

function formatRevisionTime(): string {
  const now = new Date()
  const hh = String(now.getHours()).padStart(2, '0')
  const mm = String(now.getMinutes()).padStart(2, '0')
  const ss = String(now.getSeconds()).padStart(2, '0')
  return `${hh}:${mm}:${ss}`
}

function summarizePromptSnippet(text: string, maxLen = 14): string {
  const cleaned = text
    .replace(/^仅?将涂抹区域(?:（区域\s*[ABC]）)?(?:的(?:表面材质|灯具\/家具))?(?:涂刷\/更换|替换)为/, '')
    .replace(/[「」""''（）()]/g, '')
    .trim()
  if (!cleaned) return '局部精修'
  return cleaned.length > maxLen ? `${cleaned.slice(0, maxLen)}…` : cleaned
}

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
    assetStatuses,
    setAssetStatus,
    projectSession,
    activeStyleBibleId,
    sopState,
    syncImageToCanvas,
    refreshProjectSnapshot,
    pushToast
  } = useWorkbenchStore()

  const { open } = inpaintModal

  // 源图与尺寸
  const [sourceUrl, setSourceUrl] = useState('')
  const sourceUrlRef = useRef(sourceUrl)
  sourceUrlRef.current = sourceUrl
  const [sourceTitle, setSourceTitle] = useState('效果图局部精修')
  const [naturalSize, setNaturalSize] = useState<{ w: number; h: number }>({ w: 0, h: 0 })
  const imgElementRef = useRef<HTMLImageElement | null>(null)
  const assetsRef = useRef(assets)
  assetsRef.current = assets

  // 多画布体系：displayCanvas 显示原图 + A/B/C 分色半透明蒙版与质心角标；zoneMasksRef 维护 3 张同步离屏黑白蒙版（白=改，黑=锁）
  const canvasViewportRef = useRef<HTMLDivElement | null>(null)
  const displayCanvasRef = useRef<HTMLCanvasElement | null>(null)
  const zoneMasksRef = useRef<Record<InpaintZoneId, HTMLCanvasElement | null>>({
    A: null,
    B: null,
    C: null
  })
  const tintCanvasRef = useRef<HTMLCanvasElement | null>(null)
  const tintImageDataRef = useRef<ImageData | null>(null)
  const unionMaskCanvasRef = useRef<HTMLCanvasElement | null>(null)
  const undoStackRef = useRef<ZoneUndoSnapshot[]>([])
  const [undoCount, setUndoCount] = useState(0)

  // 3 分区颜色蒙版状态（A 珊瑚红 / B 宝石蓝 / C 翡翠绿）
  const [activeZone, setActiveZone] = useState<InpaintZoneId>('A')
  const activeZoneRef = useRef<InpaintZoneId>('A')
  activeZoneRef.current = activeZone
  const [zoneHasPixels, setZoneHasPixels] = useState<ZoneFlags>(createEmptyZoneFlags)
  const [zonePrompts, setZonePrompts] = useState<ZonePrompts>(() => createEmptyZonePrompts())
  const [zoneHints, setZoneHints] = useState<ZoneHints>(createEmptyZoneHints)
  const [zoneSelections, setZoneSelections] = useState<ZoneSelections>(createEmptyZoneSelections)
  const hasMaskStroke = zoneHasPixels.A || zoneHasPixels.B || zoneHasPixels.C

  // 迭代精修版本历史树（v0 原图 → v1 → v2 → ...）
  const [revisions, setRevisions] = useState<InpaintRevisionNode[]>([])
  const [activeBaseRevisionId, setActiveBaseRevisionId] = useState<string | null>(null)
  const [selectedRevisionId, setSelectedRevisionId] = useState<string | null>(null)
  const [compareBaselineMode, setCompareBaselineMode] = useState<CompareBaselineMode>('parent')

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

  // 右侧选款 / 选材 / RAL色卡 / 云端 / 意图 / 融合模式
  const [rightTab, setRightTab] = useState<RightTab>('fixtures')
  const [fixtureCat, setFixtureCat] = useState<'全部' | FixtureCategory>('吊灯与主灯')
  const [materialCat, setMaterialCat] = useState<'全部' | MaterialCategory>('石材与岩板')
  const [ralGroup, setRalGroup] = useState<'全部' | RalColorGroup>('全部')
  const [searchQuery, setSearchQuery] = useState('')
  const [refItemUrl, setRefItemUrl] = useState<string>('')
  const [refItemName, setRefItemName] = useState<string>('')
  const [refItemZone, setRefItemZone] = useState<InpaintZoneId | null>(null)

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
  const prevSessionIdRef = useRef<number | undefined>(projectSession?.sessionId)
  const inpaintEpochRef = useRef(0)
  const openRef = useRef(open)
  openRef.current = open
  const projectSessionRef = useRef(projectSession)
  projectSessionRef.current = projectSession

  const [taskMode, setTaskMode] = useState<InpaintTaskMode>('fixture-swap')
  const [blendMode, setBlendMode] = useState<InpaintBlendMode>('light-blend')
  const [provider, setProvider] = useState<InpaintEngineProvider>('gflow-nano2')
  const [gflowProbe, setGflowProbe] = useState<GflowProbeResult | null>(null)
  const [gflowProfile, setGflowProfile] = useState<string>('')
  const [useStyleBible, setUseStyleBible] = useState(true)

  // 执行与结果对比
  const [running, setRunning] = useState(false)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const [showRawAi, setShowRawAi] = useState(false)
  const [comparePos, setComparePos] = useState(50)
  const [draggingSplit, setDraggingSplit] = useState(false)
  const compareBoxRef = useRef<HTMLDivElement | null>(null)

  const fileInputRef = useRef<HTMLInputElement | null>(null)
  const refItemInputRef = useRef<HTMLInputElement | null>(null)
  const redrawDisplayCanvasRef = useRef<(previewRect?: { x0: number; y0: number; x1: number; y1: number }) => void>(
    () => {}
  )

  const selectedRevision = useMemo(
    () => (selectedRevisionId ? revisions.find((r) => r.id === selectedRevisionId) || null : null),
    [revisions, selectedRevisionId]
  )
  const isCompareMode = Boolean(selectedRevision)

  const activeBible = useMemo(
    () => (activeStyleBibleId ? STYLE_BIBLE_PRESETS.find((b) => b.id === activeStyleBibleId) || null : null),
    [activeStyleBibleId]
  )

  const projectImageAssets = useMemo(
    () => assets.filter((a) => Boolean(a.previewUrl) && (/\.(png|jpe?g|webp)$/i.test(a.name) || a.category === 'renders')),
    [assets]
  )

  const clearAllZoneCanvasesSilently = useCallback(() => {
    for (const z of ZONE_IDS) {
      const c = zoneMasksRef.current[z]
      if (!c) continue
      const ctx = c.getContext('2d', { willReadFrequently: true })
      if (!ctx) continue
      ctx.fillStyle = '#000000'
      ctx.fillRect(0, 0, c.width, c.height)
    }
    undoStackRef.current = []
    setUndoCount(0)
    setZoneHasPixels(createEmptyZoneFlags())
    redrawDisplayCanvasRef.current()
  }, [])

  const seedFreshBaseImage = useCallback(
    (url: string, title: string, assetId?: string) => {
      inpaintEpochRef.current += 1
      setRunning(false)
      const normalizedTitle = title || '效果图局部精修'
      const v0Node: InpaintRevisionNode = {
        id: 'rev-v0',
        versionLabel: 'v0 原图',
        title: normalizedTitle,
        imageUrl: url,
        assetId,
        createdAt: formatRevisionTime()
      }
      setRevisions([v0Node])
      setActiveBaseRevisionId('rev-v0')
      setSelectedRevisionId(null)
      setCompareBaselineMode('parent')
      setShowRawAi(false)
      setErrorMsg(null)
      setSourceTitle(normalizedTitle)
      if (url === sourceUrlRef.current) {
        clearAllZoneCanvasesSilently()
      } else {
        setSourceUrl(url)
      }
    },
    [clearAllZoneCanvasesSilently]
  )

  // 切换项目或会话时重置源图、分区蒙版与版本树，并使在途重绘失效，防止跨项目串联
  useEffect(() => {
    const projectChanged = prevProjectIdRef.current !== projectSession?.projectId
    const sessionChanged = prevSessionIdRef.current !== projectSession?.sessionId
    if (projectChanged || sessionChanged) {
      prevProjectIdRef.current = projectSession?.projectId
      prevSessionIdRef.current = projectSession?.sessionId
      inpaintEpochRef.current += 1
      setRunning(false)
      if (projectChanged) {
        setSourceUrl('')
        setSourceTitle('效果图局部精修')
        setNaturalSize({ w: 0, h: 0 })
        setRevisions([])
        setActiveBaseRevisionId(null)
        setSelectedRevisionId(null)
        setCompareBaselineMode('parent')
        setActiveZone('A')
        setZoneHasPixels(createEmptyZoneFlags())
        setZonePrompts(createEmptyZonePrompts())
        setZoneHints(createEmptyZoneHints())
        setZoneSelections(createEmptyZoneSelections())
        setRefItemUrl('')
        setRefItemName('')
        setRefItemZone(null)
        undoStackRef.current = []
        setUndoCount(0)
      }
    }
  }, [projectSession?.projectId, projectSession?.sessionId])

  // 打开时同步初始载荷 + 探测 gflow；关闭时清空版本历史并使在途重绘失效避免脏状态
  useEffect(() => {
    if (!open) {
      inpaintEpochRef.current += 1
      setRunning(false)
      setRevisions([])
      setActiveBaseRevisionId(null)
      setSelectedRevisionId(null)
      setCompareBaselineMode('parent')
      setShowRawAi(false)
      return
    }
    setErrorMsg(null)
    setShowRawAi(false)
    setCompareBaselineMode('parent')

    // 重置跨次打开的选中项、分区状态与参考图，避免脏状态泄漏
    setActiveZone('A')
    setZoneSelections(createEmptyZoneSelections())
    setZoneHints(createEmptyZoneHints())
    setRefItemUrl('')
    setRefItemName('')
    setRefItemZone(null)

    let initialPromptA = inpaintModal.initialPrompt ?? ''
    const nextHints = createEmptyZoneHints()
    const nextSelections = createEmptyZoneSelections()

    if (inpaintModal.imageUrl) {
      const fullUrl = upgradeToFullPreviewUrl(inpaintModal.imageUrl)
      const matchedAsset = assetsRef.current.find(
        (a) =>
          a.previewUrl === inpaintModal.imageUrl ||
          upgradeToFullPreviewUrl(a.previewUrl) === fullUrl
      )
      seedFreshBaseImage(fullUrl, inpaintModal.title || '效果图局部精修', matchedAsset?.id)
    } else if (sourceUrlRef.current) {
      const existingAsset = assetsRef.current.find(
        (a) => upgradeToFullPreviewUrl(a.previewUrl) === sourceUrlRef.current
      )
      seedFreshBaseImage(sourceUrlRef.current, '效果图局部精修', existingAsset?.id)
    }

    if (inpaintModal.initialRefItemUrl) {
      const refName = inpaintModal.initialRefItemName || '云端 CC0 实拍参考图'
      setRefItemUrl(inpaintModal.initialRefItemUrl)
      setRefItemName(refName)
      setRefItemZone('A')
      setRightTab(inpaintModal.initialTaskMode === 'material-swap' ? 'materials' : 'fixtures')
      setTaskMode(inpaintModal.initialTaskMode || 'fixture-swap')
      setBlendMode(inpaintModal.initialBlendMode || 'light-blend')
      nextHints.A = {
        targetTag: refName.replace(/\.[^.]+$/, ''),
        labelZh: '区域 A（参考图）'
      }
    } else if (inpaintModal.initialFixtureId) {
      const f = FIXTURE_STYLE_CATALOG.find((x) => x.id === inpaintModal.initialFixtureId)
      if (f) {
        nextSelections.A = { fixtureId: f.id }
        nextHints.A = {
          promptEnHint: f.promptSnippet,
          targetTag: f.nameZh,
          labelZh: `区域 A（${f.category}）`
        }
        setRightTab('fixtures')
        setFixtureCat(f.category)
        setTaskMode(inpaintModal.initialTaskMode || 'fixture-swap')
        setBlendMode(inpaintModal.initialBlendMode || f.recommendedBlend)
        if (!initialPromptA) {
          initialPromptA = `将涂抹区域替换为「${f.nameZh}」，保持原有房间透视、周边墙体与家具完全一致，自然融入室内光线。`
        }
      }
    } else if (inpaintModal.initialMaterialId) {
      const m = CC0_PBR_MATERIALS.find((x) => x.id === inpaintModal.initialMaterialId)
      if (m) {
        nextSelections.A = { materialId: m.id }
        nextHints.A = {
          promptEnHint: m.promptSnippet,
          targetTag: m.nameZh,
          labelZh: `区域 A（${m.category}）`
        }
        setRightTab('materials')
        setMaterialCat(m.category)
        setTaskMode(inpaintModal.initialTaskMode || 'material-swap')
        setBlendMode(inpaintModal.initialBlendMode || 'strict-lock')
        if (!initialPromptA) {
          initialPromptA = `仅将涂抹区域材质替换为「${m.nameZh}」，严格锁定周边家具、门窗与空间透视不变。`
        }
      }
    } else {
      if (inpaintModal.initialTaskMode) setTaskMode(inpaintModal.initialTaskMode)
      if (inpaintModal.initialBlendMode) setBlendMode(inpaintModal.initialBlendMode)
    }

    setZonePrompts(createEmptyZonePrompts(initialPromptA))
    setZoneHints(nextHints)
    setZoneSelections(nextSelections)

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
  }, [open, inpaintModal, seedFreshBaseImage])

  // 将原图与 A/B/C 三分区蒙版单遍合成绘制到 displayCanvas，并在各涂抹区质心绘制高对比 A/B/C 圆形角标
  const redrawDisplayCanvas = useCallback(
    (previewRect?: { x0: number; y0: number; x1: number; y1: number }) => {
      const disp = displayCanvasRef.current
      const maskA = zoneMasksRef.current.A
      const maskB = zoneMasksRef.current.B
      const maskC = zoneMasksRef.current.C
      const img = imgElementRef.current
      if (
        !disp ||
        !maskA ||
        !maskB ||
        !maskC ||
        !img ||
        !maskA.width ||
        !maskA.height ||
        !img.naturalWidth ||
        !img.naturalHeight
      ) {
        return
      }
      const w = maskA.width
      const h = maskA.height
      if (disp.width !== w || disp.height !== h) {
        disp.width = w
        disp.height = h
      }
      const ctx = disp.getContext('2d')
      if (!ctx) return

      ctx.clearRect(0, 0, w, h)
      ctx.drawImage(img, 0, 0, w, h)

      // 复用单一离屏缓存画布，单遍渲染 A(珊瑚红)/B(宝石蓝)/C(翡翠绿) ~50% 半透明覆盖层并计算质心
      let tint = tintCanvasRef.current
      if (!tint) {
        tint = document.createElement('canvas')
        tintCanvasRef.current = tint
      }
      if (tint.width !== w || tint.height !== h) {
        tint.width = w
        tint.height = h
        tintImageDataRef.current = null
      }
      const tctx = tint.getContext('2d', { willReadFrequently: true })
      const ctxA = maskA.getContext('2d', { willReadFrequently: true })
      const ctxB = maskB.getContext('2d', { willReadFrequently: true })
      const ctxC = maskC.getContext('2d', { willReadFrequently: true })

      const centroids: Record<InpaintZoneId, { sumX: number; sumY: number; count: number }> = {
        A: { sumX: 0, sumY: 0, count: 0 },
        B: { sumX: 0, sumY: 0, count: 0 },
        C: { sumX: 0, sumY: 0, count: 0 }
      }

      if (tctx && ctxA && ctxB && ctxC) {
        const dataA = ctxA.getImageData(0, 0, w, h).data
        const dataB = ctxB.getImageData(0, 0, w, h).data
        const dataC = ctxC.getImageData(0, 0, w, h).data

        let outImg = tintImageDataRef.current
        if (!outImg || outImg.width !== w || outImg.height !== h) {
          outImg = tctx.createImageData(w, h)
          tintImageDataRef.current = outImg
        }
        const out = outImg.data
        const [rA, gA, bA] = INPAINT_ZONES.A.rgb
        const [rB, gB, bB] = INPAINT_ZONES.B.rgb
        const [rC, gC, bC] = INPAINT_ZONES.C.rgb

        let idx = 0
        for (let y = 0; y < h; y++) {
          for (let x = 0; x < w; x++) {
            const va = dataA[idx]
            const vb = dataB[idx]
            const vc = dataC[idx]

            if (va > 20) {
              centroids.A.sumX += x
              centroids.A.sumY += y
              centroids.A.count++
            }
            if (vb > 20) {
              centroids.B.sumX += x
              centroids.B.sumY += y
              centroids.B.count++
            }
            if (vc > 20) {
              centroids.C.sumX += x
              centroids.C.sumY += y
              centroids.C.count++
            }

            if (va > 20 && va >= vb && va >= vc) {
              out[idx] = rA
              out[idx + 1] = gA
              out[idx + 2] = bA
              out[idx + 3] = Math.round((va / 255) * 128)
            } else if (vb > 20 && vb >= vc) {
              out[idx] = rB
              out[idx + 1] = gB
              out[idx + 2] = bB
              out[idx + 3] = Math.round((vb / 255) * 128)
            } else if (vc > 20) {
              out[idx] = rC
              out[idx + 1] = gC
              out[idx + 2] = bC
              out[idx + 3] = Math.round((vc / 255) * 128)
            } else {
              out[idx + 3] = 0
            }
            idx += 4
          }
        }
        tctx.putImageData(outImg, 0, 0)
        ctx.drawImage(tint, 0, 0)
      }

      if (previewRect) {
        const zMeta = INPAINT_ZONES[activeZoneRef.current]
        const [zr, zg, zb] = zMeta.rgb
        const rx = Math.min(previewRect.x0, previewRect.x1)
        const ry = Math.min(previewRect.y0, previewRect.y1)
        const rw = Math.abs(previewRect.x1 - previewRect.x0)
        const rh = Math.abs(previewRect.y1 - previewRect.y0)
        ctx.save()
        ctx.fillStyle = `rgba(${zr}, ${zg}, ${zb}, 0.36)`
        ctx.strokeStyle = zMeta.hex
        ctx.lineWidth = Math.max(2, w / 420)
        ctx.setLineDash([8, 6])
        ctx.fillRect(rx, ry, rw, rh)
        ctx.strokeRect(rx, ry, rw, rh)
        ctx.restore()
      }

      // 在每个已涂抹分区的像素质心绘制高对比圆形字母角标（A / B / C）
      const badgeRadius = Math.max(15, Math.min(28, Math.round(Math.min(w, h) * 0.026)))
      const placedBadges: Array<{ x: number; y: number }> = []
      for (const z of ZONE_IDS) {
        const stat = centroids[z]
        if (stat.count === 0) continue
        let cx = Math.round(stat.sumX / stat.count)
        let cy = Math.round(stat.sumY / stat.count)
        const pad = badgeRadius + 6
        cx = Math.max(pad, Math.min(w - pad, cx))
        cy = Math.max(pad, Math.min(h - pad, cy))

        for (const prev of placedBadges) {
          const dist = Math.hypot(cx - prev.x, cy - prev.y)
          const minDist = badgeRadius * 2.35
          if (dist < minDist) {
            if (prev.x + minDist <= w - pad) {
              cx = prev.x + minDist
            } else if (prev.x - minDist >= pad) {
              cx = prev.x - minDist
            } else {
              cy = prev.y + minDist <= h - pad ? prev.y + minDist : Math.max(pad, prev.y - minDist)
            }
          }
        }
        placedBadges.push({ x: cx, y: cy })

        const zMeta = INPAINT_ZONES[z]
        ctx.save()
        ctx.shadowColor = 'rgba(0, 0, 0, 0.48)'
        ctx.shadowBlur = Math.max(6, badgeRadius * 0.35)
        ctx.shadowOffsetX = 0
        ctx.shadowOffsetY = 2
        ctx.beginPath()
        ctx.arc(cx, cy, badgeRadius, 0, Math.PI * 2)
        ctx.fillStyle = zMeta.hex
        ctx.fill()
        ctx.shadowColor = 'transparent'
        ctx.lineWidth = Math.max(2.5, badgeRadius * 0.14)
        ctx.strokeStyle = '#ffffff'
        ctx.stroke()

        ctx.fillStyle = '#ffffff'
        ctx.font = `700 ${Math.round(badgeRadius * 1.15)}px -apple-system, BlinkMacSystemFont, "SF Pro Display", "Helvetica Neue", sans-serif`
        ctx.textAlign = 'center'
        ctx.textBaseline = 'middle'
        ctx.fillText(z, cx, cy + Math.round(badgeRadius * 0.04))
        ctx.restore()
      }
    },
    []
  )

  redrawDisplayCanvasRef.current = redrawDisplayCanvas

  // 加载源图并初始化 3 张同步离屏分区蒙版画布（仅依赖 open & sourceUrl，避免自然尺寸变化触发二次重载）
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

      // 初始化 3 张离屏黑白分区蒙版画布（与原图等比，最大边 1536 兼顾速度与像素级清晰度）
      const scale = Math.min(1, 1536 / Math.max(w, h))
      const cw = Math.max(64, Math.round(w * scale))
      const ch = Math.max(64, Math.round(h * scale))

      for (const z of ZONE_IDS) {
        const mask = document.createElement('canvas')
        mask.width = cw
        mask.height = ch
        const mctx = mask.getContext('2d', { willReadFrequently: true })!
        mctx.fillStyle = '#000000'
        mctx.fillRect(0, 0, cw, ch)
        zoneMasksRef.current[z] = mask
      }
      tintImageDataRef.current = null

      if (displayCanvasRef.current) {
        displayCanvasRef.current.width = cw
        displayCanvasRef.current.height = ch
      }
      undoStackRef.current = []
      setUndoCount(0)
      setZoneHasPixels(createEmptyZoneFlags())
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
    if (naturalSize.w > 0 && !isCompareMode) {
      redrawDisplayCanvas()
    }
  }, [naturalSize, isCompareMode, redrawDisplayCanvas])

  const pushUndoSnapshot = useCallback(() => {
    const maskA = zoneMasksRef.current.A
    const maskB = zoneMasksRef.current.B
    const maskC = zoneMasksRef.current.C
    if (!maskA || !maskB || !maskC) return
    const ctxA = maskA.getContext('2d', { willReadFrequently: true })
    const ctxB = maskB.getContext('2d', { willReadFrequently: true })
    const ctxC = maskC.getContext('2d', { willReadFrequently: true })
    if (!ctxA || !ctxB || !ctxC) return
    const snap: ZoneUndoSnapshot = {
      A: ctxA.getImageData(0, 0, maskA.width, maskA.height),
      B: ctxB.getImageData(0, 0, maskB.width, maskB.height),
      C: ctxC.getImageData(0, 0, maskC.width, maskC.height)
    }
    undoStackRef.current = [...undoStackRef.current.slice(-(MAX_UNDO_ENTRIES - 1)), snap]
    setUndoCount(undoStackRef.current.length)
  }, [])

  const recomputeZoneHasPixels = useCallback(() => {
    const nextFlags = createEmptyZoneFlags()
    for (const z of ZONE_IDS) {
      const mask = zoneMasksRef.current[z]
      if (!mask) continue
      const ctx = mask.getContext('2d', { willReadFrequently: true })
      if (!ctx) continue
      const data = ctx.getImageData(0, 0, mask.width, mask.height).data
      for (let i = 0; i < data.length; i += 4) {
        if (data[i] > 20) {
          nextFlags[z] = true
          break
        }
      }
    }
    setZoneHasPixels(nextFlags)
  }, [])

  const handleUndo = useCallback(() => {
    const maskA = zoneMasksRef.current.A
    const maskB = zoneMasksRef.current.B
    const maskC = zoneMasksRef.current.C
    if (!maskA || !maskB || !maskC || undoStackRef.current.length === 0) return
    const ctxA = maskA.getContext('2d', { willReadFrequently: true })
    const ctxB = maskB.getContext('2d', { willReadFrequently: true })
    const ctxC = maskC.getContext('2d', { willReadFrequently: true })
    if (!ctxA || !ctxB || !ctxC) return
    const prev = undoStackRef.current[undoStackRef.current.length - 1]
    undoStackRef.current = undoStackRef.current.slice(0, -1)
    ctxA.putImageData(prev.A, 0, 0)
    ctxB.putImageData(prev.B, 0, 0)
    ctxC.putImageData(prev.C, 0, 0)
    setUndoCount(undoStackRef.current.length)
    recomputeZoneHasPixels()
    redrawDisplayCanvas()
  }, [recomputeZoneHasPixels, redrawDisplayCanvas])

  const handleClearActiveZoneMask = useCallback(() => {
    const z = activeZoneRef.current
    const mask = zoneMasksRef.current[z]
    if (!mask) return
    pushUndoSnapshot()
    const ctx = mask.getContext('2d', { willReadFrequently: true })
    if (!ctx) return
    ctx.fillStyle = '#000000'
    ctx.fillRect(0, 0, mask.width, mask.height)
    setZoneHasPixels((prev) => ({ ...prev, [z]: false }))
    redrawDisplayCanvas()
  }, [pushUndoSnapshot, redrawDisplayCanvas])

  const handleClearAllMasks = useCallback(() => {
    if (!zoneMasksRef.current.A) return
    pushUndoSnapshot()
    for (const z of ZONE_IDS) {
      const mask = zoneMasksRef.current[z]
      if (!mask) continue
      const ctx = mask.getContext('2d', { willReadFrequently: true })
      if (!ctx) continue
      ctx.fillStyle = '#000000'
      ctx.fillRect(0, 0, mask.width, mask.height)
    }
    setZoneHasPixels(createEmptyZoneFlags())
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
    if (isCompareMode) {
      spacePressedRef.current = false
      setSpacePressed(false)
      isPanningRef.current = false
      panStartRef.current = null
      setIsPanning(false)
    }
  }, [isCompareMode])

  const showCanvasStage = open && Boolean(sourceUrl) && !isCompareMode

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

  // 支持 ⌘Z / Ctrl+Z 撤销、1/2/3 切换分区 A/B/C、[ / ] 调笔刷、0 复位视野、Space 抓手平移
  useEffect(() => {
    if (!open || isCompareMode) return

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
        if (e.key === '1') {
          e.preventDefault()
          setActiveZone('A')
          return
        }
        if (e.key === '2') {
          e.preventDefault()
          setActiveZone('B')
          return
        }
        if (e.key === '3') {
          e.preventDefault()
          setActiveZone('C')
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
  }, [open, isCompareMode, handleUndo, resetZoomPan])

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
    scaleX = 1,
    eraseAllZones = false
  ) => {
    const targetZone = activeZoneRef.current
    const lineWidth = Math.max(1, brushSize * scaleX)
    for (const z of ZONE_IDS) {
      const mask = zoneMasksRef.current[z]
      if (!mask) continue
      const isTarget = z === targetZone
      if (erase && !eraseAllZones && !isTarget) continue
      const ctx = mask.getContext('2d', { willReadFrequently: true })
      if (!ctx) continue
      // 涂抹：当前区写白、其余两区写黑保持分区严格互斥；橡皮擦：默认擦当前区，按住 Shift 跨全区擦除
      const color = erase ? '#000000' : isTarget ? '#ffffff' : '#000000'
      ctx.save()
      ctx.strokeStyle = color
      ctx.fillStyle = color
      ctx.lineWidth = lineWidth
      ctx.lineCap = 'round'
      ctx.lineJoin = 'round'
      ctx.beginPath()
      ctx.moveTo(from.x, from.y)
      ctx.lineTo(to.x, to.y)
      ctx.stroke()
      ctx.restore()
    }
  }

  /**
   * 毫秒级感知色差魔棒点选（自动贴合建筑墙面、大理石、地板、沙发或灯具轮廓生成干净蒙版）
   * 采用加权 RGB 感知距离连通泛洪 + 1 轮膨胀闭运算平滑空洞，并同步清理其余分区重叠像素
   */
  const runMagicWandAt = useCallback(
    (px: number, py: number) => {
      const targetZone = activeZoneRef.current
      const maskA = zoneMasksRef.current.A
      const maskB = zoneMasksRef.current.B
      const maskC = zoneMasksRef.current.C
      const img = imgElementRef.current
      if (!maskA || !maskB || !maskC || !img) return
      const w = maskA.width
      const h = maskA.height
      const sx = Math.max(0, Math.min(w - 1, Math.round(px)))
      const sy = Math.max(0, Math.min(h - 1, Math.round(py)))

      const srcCanvas = document.createElement('canvas')
      srcCanvas.width = w
      srcCanvas.height = h
      const sctx = srcCanvas.getContext('2d', { willReadFrequently: true })
      const ctxMap: Record<InpaintZoneId, CanvasRenderingContext2D | null> = {
        A: maskA.getContext('2d', { willReadFrequently: true }),
        B: maskB.getContext('2d', { willReadFrequently: true }),
        C: maskC.getContext('2d', { willReadFrequently: true })
      }
      if (!sctx || !ctxMap.A || !ctxMap.B || !ctxMap.C) return

      let srcData: Uint8ClampedArray
      let maskImgMap: Record<InpaintZoneId, ImageData>
      try {
        sctx.drawImage(img, 0, 0, w, h)
        srcData = sctx.getImageData(0, 0, w, h).data
        maskImgMap = {
          A: ctxMap.A.getImageData(0, 0, w, h),
          B: ctxMap.B.getImageData(0, 0, w, h),
          C: ctxMap.C.getImageData(0, 0, w, h)
        }
      } catch {
        undoStackRef.current = undoStackRef.current.slice(0, -1)
        setUndoCount(undoStackRef.current.length)
        setErrorMsg('当前图片因跨域安全策略无法读取像素，暂不支持魔棒点选；请改用涂抹画笔或重新上传本地图片。')
        return
      }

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

      const dataA = maskImgMap.A.data
      const dataB = maskImgMap.B.data
      const dataC = maskImgMap.C.data
      const targetData = maskImgMap[targetZone].data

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
            dataA[p] = 0
            dataA[p + 1] = 0
            dataA[p + 2] = 0
            dataA[p + 3] = 255
            dataB[p] = 0
            dataB[p + 1] = 0
            dataB[p + 2] = 0
            dataB[p + 3] = 255
            dataC[p] = 0
            dataC[p + 1] = 0
            dataC[p + 2] = 0
            dataC[p + 3] = 255

            targetData[p] = 255
            targetData[p + 1] = 255
            targetData[p + 2] = 255
            targetData[p + 3] = 255
          }
        }
      }

      ctxMap.A.putImageData(maskImgMap.A, 0, 0)
      ctxMap.B.putImageData(maskImgMap.B, 0, 0)
      ctxMap.C.putImageData(maskImgMap.C, 0, 0)
      recomputeZoneHasPixels()
      redrawDisplayCanvas()
    },
    [wandTolerance, recomputeZoneHasPixels, redrawDisplayCanvas]
  )

  const onViewportPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!sourceUrl || isCompareMode) return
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
    if (!sourceUrl || isCompareMode) return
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
      const z = activeZoneRef.current
      lastPtRef.current = { x: pt.x, y: pt.y }
      drawMaskStroke(pt, { x: pt.x + 0.1, y: pt.y + 0.1 }, tool === 'eraser', pt.scaleX, e.shiftKey)
      if (tool !== 'eraser') {
        setZoneHasPixels((prev) => (prev[z] ? prev : { ...prev, [z]: true }))
      }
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
      drawMaskStroke(lastPtRef.current, pt, tool === 'eraser', pt.scaleX, e.shiftKey)
      lastPtRef.current = { x: pt.x, y: pt.y }
      redrawDisplayCanvas()
    }
  }

  const onPointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!isDrawing) return
    const pt = getCanvasPoint(e)
    if (tool === 'rect' && rectStartRef.current && pt) {
      const rx = Math.min(rectStartRef.current.x, pt.x)
      const ry = Math.min(rectStartRef.current.y, pt.y)
      const rw = Math.abs(pt.x - rectStartRef.current.x)
      const rh = Math.abs(pt.y - rectStartRef.current.y)
      if (rw > 4 && rh > 4) {
        const targetZone = activeZoneRef.current
        for (const z of ZONE_IDS) {
          const mask = zoneMasksRef.current[z]
          if (!mask) continue
          const mctx = mask.getContext('2d', { willReadFrequently: true })
          if (!mctx) continue
          mctx.fillStyle = z === targetZone ? '#ffffff' : '#000000'
          mctx.fillRect(rx, ry, rw, rh)
        }
      } else {
        // 忽略无效微点，弹出冗余撤销快照
        undoStackRef.current = undoStackRef.current.slice(0, -1)
        setUndoCount(undoStackRef.current.length)
      }
      rectStartRef.current = null
    }
    setIsDrawing(false)
    lastPtRef.current = null
    recomputeZoneHasPixels()
    redrawDisplayCanvas()
  }

  const handleUploadSource = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (running) {
      e.target.value = ''
      return
    }
    const file = e.target.files?.[0]
    if (!file) return
    try {
      const url = await fileToDataUrl(file)
      seedFreshBaseImage(url, file.name.replace(/\.[^.]+$/, ''))
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : '读取图片失败')
    }
    e.target.value = ''
  }

  const handleUploadRefItem = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return
    const z = activeZoneRef.current
    try {
      const url = await fileToDataUrl(file)
      const cleanName = file.name.replace(/\.[^.]+$/, '')
      setZoneSelections((prev) => ({ ...prev, [z]: {} }))
      setRefItemUrl(url)
      setRefItemName(file.name)
      setRefItemZone(z)
      setTaskMode('fixture-swap')
      setBlendMode('light-blend')
      setZonePrompts((prev) =>
        prev[z].trim()
          ? prev
          : {
              ...prev,
              [z]: `将涂抹区域替换为参考图中的指定款式（${cleanName}），自然匹配透视尺度与室内光影。`
            }
      )
      setZoneHints((prev) => ({
        ...prev,
        [z]: {
          ...prev[z],
          targetTag: cleanName,
          labelZh: `${INPAINT_ZONES[z].name}（参考图）`
        }
      }))
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : '读取款式参考图失败')
    }
    e.target.value = ''
  }

  const handlePickFixture = (f: FixtureStyleSpec) => {
    const z = activeZoneRef.current
    setZoneSelections((prev) => ({ ...prev, [z]: { fixtureId: f.id } }))
    if (refItemZone === z) {
      setRefItemUrl('')
      setRefItemName('')
      setRefItemZone(null)
    }
    setTaskMode('fixture-swap')
    setBlendMode(f.recommendedBlend)
    setZonePrompts((prev) => ({
      ...prev,
      [z]: `将涂抹区域替换为「${f.nameZh}」（${f.summary}），自然匹配原有空间的透视比例与真实灯光光晕，其余未涂抹区域严格保持不变。`
    }))
    setZoneHints((prev) => ({
      ...prev,
      [z]: {
        promptEnHint: f.promptSnippet,
        targetTag: f.nameZh,
        labelZh: `${INPAINT_ZONES[z].name}（${f.category}）`
      }
    }))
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
    const z = activeZoneRef.current
    setResolvingCloudId(item.id)
    setErrorMsg(null)
    try {
      const dataUrl = window.workbenchApi?.workspace?.resolveOpenAssetImage
        ? await window.workbenchApi.workspace.resolveOpenAssetImage(item.highResPreviewUrl)
        : item.highResPreviewUrl
      setZoneSelections((prev) => ({ ...prev, [z]: { cloudId: item.id } }))
      setRefItemUrl(dataUrl)
      setRefItemName(`${item.title} (${item.source})`)
      setRefItemZone(z)
      setZoneHints((prev) => ({
        ...prev,
        [z]: {
          promptEnHint: item.promptSnippet,
          targetTag: item.title,
          labelZh: `${INPAINT_ZONES[z].name}（云端实拍）`
        }
      }))
      if (item.kind === 'model') {
        setTaskMode('fixture-swap')
        setBlendMode('light-blend')
        setZonePrompts((prev) => ({
          ...prev,
          [z]: `将涂抹区域的灯具/家具替换为参考图中的「${item.title}」（${item.promptSnippet}），保持房间其余部分完全不变并自然融合光影。`
        }))
      } else {
        setTaskMode('material-swap')
        setBlendMode('strict-lock')
        setZonePrompts((prev) => ({
          ...prev,
          [z]: `仅将涂抹区域的表面材质替换为参考图中的「${item.title}」（${item.promptSnippet}），严格锁定周边墙体与家具透视不变。`
        }))
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : '加载云端参考图失败')
    } finally {
      setResolvingCloudId(null)
    }
  }

  const handlePickMaterial = (m: PbrMaterialSpec) => {
    const z = activeZoneRef.current
    setZoneSelections((prev) => ({ ...prev, [z]: { materialId: m.id } }))
    if (refItemZone === z) {
      setRefItemUrl('')
      setRefItemName('')
      setRefItemZone(null)
    }
    setTaskMode('material-swap')
    setBlendMode('strict-lock')
    setZonePrompts((prev) => ({
      ...prev,
      [z]: `仅将涂抹区域的表面材质替换为「${m.nameZh}」（${m.nameEn}），严格保持原有空间结构、家具与光影关系不变。`
    }))
    setZoneHints((prev) => ({
      ...prev,
      [z]: {
        promptEnHint: m.promptSnippet,
        targetTag: m.nameZh,
        labelZh: `${INPAINT_ZONES[z].name}（${m.category}）`
      }
    }))
  }

  const handlePickRalColor = (ral: RalColorSpec) => {
    const z = activeZoneRef.current
    setZoneSelections((prev) => ({ ...prev, [z]: { ralCode: ral.code } }))
    if (refItemZone === z) {
      setRefItemUrl('')
      setRefItemName('')
      setRefItemZone(null)
    }
    setTaskMode('material-swap')
    setBlendMode('strict-lock')
    setZonePrompts((prev) => ({
      ...prev,
      [z]: `仅将涂抹区域涂刷/更换为国际建筑标准色「${ral.code} ${ral.nameZh}」（${ral.usage}），保持细腻哑光质感与原有光影层次，其余未涂抹区域严格不变。`
    }))
    setZoneHints((prev) => ({
      ...prev,
      [z]: {
        promptEnHint: ral.promptSnippet,
        targetTag: `${ral.code} ${ral.nameZh}`,
        labelZh: `${INPAINT_ZONES[z].name}（RAL色卡）`
      }
    }))
  }

  const handleRunInpaint = async () => {
    if (running) return
    if (!sourceUrl) {
      setErrorMsg('请先上传需要局部修改的室内效果图，或从右侧项目成果中选择。')
      return
    }
    if (isCompareMode) {
      setErrorMsg(
        `当前正在审阅 ${selectedRevision?.versionLabel}，请先点击「返回涂抹画布」调整蒙版，或点击「基于 ${selectedRevision?.versionLabel} 继续涂抹精修」开启新一轮。`
      )
      return
    }
    const activePaintedZones = ZONE_IDS.filter((z) => zoneHasPixels[z])
    if (activePaintedZones.length === 0) {
      setErrorMsg('请先用画笔、魔棒或矩形框，在左侧图上涂抹要替换的局部区域（支持 A/B/C 分区涂抹）。')
      return
    }

    const zoneInstructions: InpaintZoneInstruction[] = []
    if (activePaintedZones.length === 1) {
      const z = activePaintedZones[0]
      const hint = zoneHints[z]
      const rawPrompt = zonePrompts[z].trim() || zonePrompts[activeZone].trim()
      const fallbackTag =
        hint.targetTag ||
        zoneHints[activeZone].targetTag ||
        (refItemName ? refItemName.replace(/\.[^.]+$/, '') : '')
      if (!rawPrompt && !fallbackTag && !refItemUrl) {
        setErrorMsg('请在右侧选择一个替换款式/材质/色卡，上传参考图，或输入修改指令。')
        return
      }
      zoneInstructions.push({
        zone: z,
        colorName: INPAINT_ZONES[z].colorName,
        labelZh: hint.labelZh || INPAINT_ZONES[z].defaultLabel,
        prompt: rawPrompt || `将涂抹区域替换为 ${fallbackTag || '参考图指定款式'}`,
        promptEnHint: hint.promptEnHint || zoneHints[activeZone].promptEnHint || undefined,
        targetTag: fallbackTag || undefined
      })
    } else {
      const missingZones: InpaintZoneId[] = []
      for (const z of activePaintedZones) {
        const hint = zoneHints[z]
        const rawPrompt = zonePrompts[z].trim()
        const hasRefForZone = Boolean(refItemUrl && refItemZone === z)
        if (!rawPrompt && !hint.targetTag && !hasRefForZone) {
          missingZones.push(z)
          continue
        }
        const fallbackTag = hint.targetTag || (hasRefForZone ? refItemName.replace(/\.[^.]+$/, '') : '')
        zoneInstructions.push({
          zone: z,
          colorName: INPAINT_ZONES[z].colorName,
          labelZh: hint.labelZh || INPAINT_ZONES[z].defaultLabel,
          prompt: rawPrompt || `将${INPAINT_ZONES[z].name}替换为 ${fallbackTag || '指定款式'}`,
          promptEnHint: hint.promptEnHint || undefined,
          targetTag: fallbackTag || undefined
        })
      }
      if (missingZones.length > 0) {
        setErrorMsg(
          `以下已涂抹分区尚未填写修改指令：${missingZones.map((z) => INPAINT_ZONES[z].name).join('、')}。请点击对应分区选择款式/材质或清除该区蒙版。`
        )
        return
      }
    }

    if (!window.workbenchApi?.workspace?.inpaintRegion || !projectSession) {
      setErrorMsg('当前未连接桌面端工作区会话，请在 Electron 桌面端内运行。')
      return
    }

    const maskA = zoneMasksRef.current.A
    const maskB = zoneMasksRef.current.B
    const maskC = zoneMasksRef.current.C
    const disp = displayCanvasRef.current
    if (!maskA || !maskB || !maskC || !disp) return

    const reqEpoch = inpaintEpochRef.current
    const reqSessionId = projectSession.sessionId
    const reqProjectId = projectSession.projectId

    setRunning(true)
    setErrorMsg(null)
    try {
      let maskDataUrl: string
      let highlightOverlayDataUrl: string
      try {
        // 1. 生成 A ∪ B ∪ C 联合二值蒙版（供 FFmpeg 羽化像素严格锁死未涂抹区域）
        const w = maskA.width
        const h = maskA.height
        let unionCanvas = unionMaskCanvasRef.current
        if (!unionCanvas) {
          unionCanvas = document.createElement('canvas')
          unionMaskCanvasRef.current = unionCanvas
        }
        if (unionCanvas.width !== w || unionCanvas.height !== h) {
          unionCanvas.width = w
          unionCanvas.height = h
        }
        const uctx = unionCanvas.getContext('2d', { willReadFrequently: true })
        const ctxA = maskA.getContext('2d', { willReadFrequently: true })
        const ctxB = maskB.getContext('2d', { willReadFrequently: true })
        const ctxC = maskC.getContext('2d', { willReadFrequently: true })
        if (!uctx || !ctxA || !ctxB || !ctxC) {
          throw new Error('初始化联合蒙版画布失败')
        }
        const dataA = ctxA.getImageData(0, 0, w, h).data
        const dataB = ctxB.getImageData(0, 0, w, h).data
        const dataC = ctxC.getImageData(0, 0, w, h).data
        const unionImg = uctx.createImageData(w, h)
        const uData = unionImg.data
        for (let i = 0; i < uData.length; i += 4) {
          const on = dataA[i] > 20 || dataB[i] > 20 || dataC[i] > 20
          const v = on ? 255 : 0
          uData[i] = v
          uData[i + 1] = v
          uData[i + 2] = v
          uData[i + 3] = 255
        }
        uctx.putImageData(unionImg, 0, 0)

        // 2. 重绘带 A/B/C 分色叠加与清晰圆形字母角标的视觉指示图
        redrawDisplayCanvas()
        maskDataUrl = unionCanvas.toDataURL('image/png')
        highlightOverlayDataUrl = disp.toDataURL('image/png')
      } catch {
        throw new Error('当前源图受跨域安全策略限制，无法导出蒙版画布；请先将图片保存到本地后重新上传。')
      }

      const combinedPrompt =
        zoneInstructions.length === 1
          ? zoneInstructions[0].prompt
          : zoneInstructions
              .map((zi) => `[${INPAINT_ZONES[zi.zone].name}/${zi.colorName}] ${zi.prompt}`)
              .join('；')

      const combinedPromptEnHint = zoneInstructions
        .map((zi) => zi.promptEnHint)
        .filter(Boolean)
        .join(', ')

      const titleTag =
        zoneInstructions.length === 1
          ? zoneInstructions[0].targetTag || summarizePromptSnippet(zoneInstructions[0].prompt, 12)
          : zoneInstructions
              .map((zi) => `${zi.zone}_${zi.targetTag || summarizePromptSnippet(zi.prompt, 8)}`)
              .join('+')

      const revisionSummaryTitle = zoneInstructions
        .map((zi) => `区域${zi.zone} ${zi.targetTag || summarizePromptSnippet(zi.prompt, 12)}`)
        .join(' + ')

      const baseStylePrompt = useStyleBible && activeBible ? activeBible.dnaPrompt : ''
      const briefRedlineGuard =
        sopState.enforceRedlinesGlobally && sopState.brief
          ? buildGlobalBriefPromptGuard(sopState.brief)
          : ''
      const mergedStyleBiblePrompt =
        [baseStylePrompt, briefRedlineGuard].filter(Boolean).join('\n\n') || undefined

      const res = await window.workbenchApi.workspace.inpaintRegion(
        {
          sourceImageUrl: sourceUrl,
          maskDataUrl,
          highlightOverlayDataUrl,
          referenceItemImageUrl: refItemUrl || undefined,
          prompt: combinedPrompt,
          promptEnHint: combinedPromptEnHint || undefined,
          zoneInstructions,
          mode: taskMode,
          blendMode,
          provider,
          gflowProfile: gflowProfile || undefined,
          styleBiblePrompt: mergedStyleBiblePrompt,
          title: `${sourceTitle}_${titleTag}`
        },
        projectSession
      )

      if (
        !openRef.current ||
        inpaintEpochRef.current !== reqEpoch ||
        projectSessionRef.current?.sessionId !== reqSessionId ||
        projectSessionRef.current?.projectId !== reqProjectId
      ) {
        if (projectSessionRef.current?.projectId === reqProjectId) {
          void refreshProjectSnapshot()
          pushToast?.({
            kind: 'info',
            title: '后台局部重绘已完成并存入成果库',
            detail: res.asset?.name || res.title
          })
        }
        return
      }

      // 追加迭代精修版本节点（v0 原图 → v1 → v2 → ...）并立即切换为当前预览
      const baseList: InpaintRevisionNode[] =
        revisions.length > 0
          ? revisions
          : [
              {
                id: 'rev-v0',
                versionLabel: 'v0 原图',
                title: sourceTitle || '原始效果图',
                imageUrl: sourceUrl,
                createdAt: formatRevisionTime()
              }
            ]
      const parentNode =
        baseList.find((r) => r.id === activeBaseRevisionId) || baseList[baseList.length - 1]
      const nextVersionNum = baseList.length
      const newRev: InpaintRevisionNode = {
        id: `rev-v${nextVersionNum}-${res.id}`,
        versionLabel: `v${nextVersionNum}`,
        title: revisionSummaryTitle || res.title,
        imageUrl: res.previewUrl,
        rawAiPreviewUrl: res.rawAiPreviewUrl,
        outputPath: res.outputPath,
        assetId: res.asset.id,
        assetName: res.asset.name,
        providerUsed: res.providerUsed,
        elapsedSec: res.elapsedSec,
        parentVersionLabel: parentNode?.versionLabel || 'v0 原图',
        parentRevisionId: parentNode?.id || 'rev-v0',
        createdAt: formatRevisionTime()
      }

      setRevisions([...baseList, newRev])
      setSelectedRevisionId(newRev.id)
      setShowRawAi(false)
      setComparePos(52)
      setCompareBaselineMode('parent')
      await refreshProjectSnapshot()
      if (
        !openRef.current ||
        inpaintEpochRef.current !== reqEpoch ||
        projectSessionRef.current?.sessionId !== reqSessionId ||
        projectSessionRef.current?.projectId !== reqProjectId
      ) {
        return
      }
      pushToast?.({
        kind: 'success',
        title: `局部重绘 ${newRev.versionLabel} 已完成`,
        detail: `${newRev.title} · 已归档至项目成果库，可拖动拉杆或切换版本对比`
      })
    } catch (err) {
      if (
        inpaintEpochRef.current === reqEpoch &&
        openRef.current &&
        projectSessionRef.current?.sessionId === reqSessionId &&
        projectSessionRef.current?.projectId === reqProjectId
      ) {
        setErrorMsg(err instanceof Error ? err.message : String(err))
      }
    } finally {
      if (inpaintEpochRef.current === reqEpoch) {
        setRunning(false)
      }
    }
  }

  // 基于任意历史版本 vK 继续涂抹精修：完整保留 revisions 版本树，清空蒙版开启下一轮修改
  const handleContinueFromRevision = (rev: InpaintRevisionNode) => {
    if (running) return
    inpaintEpochRef.current += 1
    setRunning(false)
    const nextUrl =
      selectedRevision?.id === rev.id && showRawAi && rev.rawAiPreviewUrl
        ? rev.rawAiPreviewUrl
        : rev.imageUrl
    const originTitle = revisions[0]?.title || sourceTitle
    setActiveBaseRevisionId(rev.id)
    setSelectedRevisionId(null)
    setShowRawAi(false)
    setErrorMsg(null)
    setActiveZone('A')
    setZonePrompts(createEmptyZonePrompts())
    setZoneHints(createEmptyZoneHints())
    setZoneSelections(createEmptyZoneSelections())
    setRefItemUrl('')
    setRefItemName('')
    setRefItemZone(null)
    clearAllZoneCanvasesSilently()
    resetZoomPan()
    setSourceTitle(rev.versionLabel === 'v0 原图' ? originTitle : `${originTitle}_${rev.versionLabel}`)
    setSourceUrl(nextUrl)
    pushToast?.({
      kind: 'info',
      title: `已切换底图为 ${rev.versionLabel}`,
      detail: '历史版本树已保留，可直接涂抹进行下一轮局部精修'
    })
  }

  // 将任意历史版本 vK 标记为客户定稿（同步全局资产状态并弹 Toast）
  const handleApproveRevision = (rev: InpaintRevisionNode) => {
    if (!rev.assetId) {
      pushToast?.({
        kind: 'warning',
        title: `${rev.versionLabel} 尚未归档为项目资产`,
        detail: '仅已存入项目成果库的版本支持标记客户定稿'
      })
      return
    }
    setAssetStatus(rev.assetId, 'approved')
    pushToast?.({
      kind: 'success',
      title: `已将 ${rev.versionLabel} 标记为客户定稿`,
      detail: rev.assetName || rev.title
    })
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

  const filteredRalColors = useMemo(() => {
    const q = searchQuery.trim().toLowerCase()
    return RAL_ARCHITECTURAL_COLORS.filter((c) => {
      if (ralGroup !== '全部' && c.group !== ralGroup) return false
      if (!q) return true
      return (
        c.code.toLowerCase().includes(q) ||
        c.nameZh.toLowerCase().includes(q) ||
        c.nameEn.toLowerCase().includes(q) ||
        c.usage.toLowerCase().includes(q) ||
        c.group.toLowerCase().includes(q)
      )
    })
  }, [ralGroup, searchQuery])

  const v0Revision = revisions[0] || null

  const parentRevisionForSelected = useMemo(() => {
    if (!selectedRevision || revisions.length <= 1) return null
    if (selectedRevision.id === revisions[0]?.id) return null
    if (selectedRevision.parentRevisionId) {
      const exact = revisions.find((r) => r.id === selectedRevision.parentRevisionId)
      if (exact) return exact
    }
    const idx = revisions.findIndex((r) => r.id === selectedRevision.id)
    return idx > 0 ? revisions[idx - 1] : revisions[0]
  }, [selectedRevision, revisions])

  const compareBaselineRevision = useMemo(() => {
    if (!selectedRevision || !v0Revision || selectedRevision.id === v0Revision.id) return null
    if (compareBaselineMode === 'v0' || !parentRevisionForSelected) {
      return v0Revision
    }
    return parentRevisionForSelected
  }, [selectedRevision, v0Revision, compareBaselineMode, parentRevisionForSelected])

  const canToggleBaseline = Boolean(
    selectedRevision &&
      v0Revision &&
      parentRevisionForSelected &&
      parentRevisionForSelected.id !== v0Revision.id
  )

  if (!open) return null

  const activeZoneMeta = INPAINT_ZONES[activeZone]
  const activePrompt = zonePrompts[activeZone]
  const activeZoneSelection = zoneSelections[activeZone]
  const paintedZoneIds = ZONE_IDS.filter((z) => zoneHasPixels[z])
  const showMultiZoneSummary =
    activeZone !== 'A' ||
    zoneHasPixels.B ||
    zoneHasPixels.C ||
    Boolean(zonePrompts.B.trim()) ||
    Boolean(zonePrompts.C.trim())
  const activeResultUrl = selectedRevision
    ? showRawAi && selectedRevision.rawAiPreviewUrl
      ? selectedRevision.rawAiPreviewUrl
      : selectedRevision.imageUrl
    : ''
  const selectedRevisionApproved = Boolean(
    selectedRevision?.assetId && assetStatuses[selectedRevision.assetId] === 'approved'
  )
  const isViewTransformed = zoom > MIN_ZOOM || pan.x !== 0 || pan.y !== 0
  const hasRevisionFilmstrip = revisions.length > 1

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
                  A/B/C 多区联合重绘 · 未涂抹区像素锁死 · 迭代版本树
                </span>
              </div>
              <div className="text-[10.5px] truncate" style={{ color: 'var(--text-muted)' }}>
                支持红A / 蓝B / 绿C 最多 3 区同时涂抹改稿 → 分别指定款式、材质或 RAL 色号 → 版本树随时拉杆对比与定稿
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <input
              ref={fileInputRef}
              type="file"
              accept="image/png,image/jpeg,image/webp"
              disabled={running}
              className="hidden"
              onChange={handleUploadSource}
            />
            <button
              onClick={() => fileInputRef.current?.click()}
              disabled={running}
              title={running ? '重绘生成中，请稍候' : '上传效果图'}
              className="wb-btn-secondary px-3 py-1.5 rounded-[9px] text-[11px] flex items-center gap-1.5 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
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
          {/* 左侧：涂抹画布 & Before/After 拉杆验收区 & 精修版本历史条 */}
          <div className="flex-1 flex flex-col min-w-0 p-4 gap-2.5" style={{ background: 'var(--bg-canvas)' }}>
            {/* 画笔工具条 / 结果验收条 */}
            <div
              className="rounded-[12px] px-3 py-2 flex flex-wrap items-center justify-between gap-2 shrink-0"
              style={{ background: 'var(--bg-surface)', border: '1px solid var(--border-default)' }}
            >
              {!selectedRevision ? (
                <>
                  <div className="flex items-center gap-1.5 flex-wrap">
                    {/* A / B / C 三分区颜色蒙版切换组 */}
                    <div
                      className="flex items-center gap-1 p-0.5 rounded-[9px] shrink-0"
                      style={{
                        background: 'var(--bg-elevated)',
                        border: '1px solid var(--border-default)'
                      }}
                      role="group"
                      aria-label="多区分色蒙版切换"
                    >
                      {ZONE_IDS.map((z, idx) => {
                        const meta = INPAINT_ZONES[z]
                        const isActive = activeZone === z
                        const hasPx = zoneHasPixels[z]
                        return (
                          <button
                            key={z}
                            type="button"
                            onClick={() => setActiveZone(z)}
                            title={`${meta.defaultLabel} · 快捷键 ${idx + 1}`}
                            className="px-2 py-1 rounded-[7px] text-[10.5px] font-semibold flex items-center gap-1.5 cursor-pointer transition-all"
                            style={{
                              background: isActive ? meta.softBg : 'transparent',
                              border: isActive ? `1px solid ${meta.borderColor}` : '1px solid transparent',
                              color: isActive ? meta.hex : 'var(--text-secondary)'
                            }}
                          >
                            <span
                              className="w-2.5 h-2.5 rounded-full shrink-0"
                              style={{
                                background: meta.hex,
                                boxShadow: isActive ? `0 0 0 2px ${meta.softBg}` : 'none'
                              }}
                            />
                            <span>{meta.name}</span>
                            {hasPx && (
                              <span
                                className="w-1.5 h-1.5 rounded-full shrink-0"
                                style={{ background: meta.hex }}
                                title={`${meta.name} 已有涂抹选区`}
                              />
                            )}
                          </button>
                        )
                      })}
                    </div>

                    {[
                      { id: 'brush' as const, label: '画笔', title: '涂抹画笔', icon: <Paintbrush className="w-3.5 h-3.5" /> },
                      { id: 'wand' as const, label: '魔棒', title: '智能色差魔棒点选', icon: <Wand2 className="w-3.5 h-3.5" /> },
                      { id: 'rect' as const, label: '框选', title: '矩形框选', icon: <Square className="w-3.5 h-3.5" /> },
                      {
                        id: 'eraser' as const,
                        label: '橡皮',
                        title: '橡皮擦（默认擦当前区 · 按住 Shift 跨全区擦除）',
                        icon: <Eraser className="w-3.5 h-3.5" />
                      }
                    ].map((t) => (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => setTool(t.id)}
                        title={t.title}
                        className={`px-2 py-1 rounded-[8px] text-[11px] flex items-center gap-1 cursor-pointer transition-colors ${
                          tool === t.id ? 'wb-btn-primary' : 'wb-btn-secondary'
                        }`}
                      >
                        {t.icon}
                        <span>{t.label}</span>
                      </button>
                    ))}

                    {tool === 'wand' ? (
                      <div className="flex items-center gap-1.5 ml-1 pl-2" style={{ borderLeft: '1px solid var(--border-subtle)' }}>
                        <span className="text-[10.5px]" style={{ color: 'var(--text-muted)' }}>
                          容差
                        </span>
                        <input
                          type="range"
                          min={10}
                          max={68}
                          value={wandTolerance}
                          onChange={(e) => setWandTolerance(Number(e.target.value))}
                          className="w-20 accent-[var(--accent-brass)] cursor-pointer"
                        />
                        <span className="text-[10.5px] font-mono w-6 tabular-nums" style={{ color: 'var(--text-secondary)' }}>
                          {wandTolerance}
                        </span>
                      </div>
                    ) : (
                      <div className="flex items-center gap-1.5 ml-1 pl-2" style={{ borderLeft: '1px solid var(--border-subtle)' }}>
                        <span className="text-[10.5px]" style={{ color: 'var(--text-muted)' }}>
                          笔刷
                        </span>
                        <input
                          type="range"
                          min={MIN_BRUSH_SIZE}
                          max={MAX_BRUSH_SIZE}
                          value={brushSize}
                          onChange={(e) => setBrushSize(Number(e.target.value))}
                          className="w-16 accent-[var(--accent-brass)] cursor-pointer"
                        />
                        <span className="text-[10.5px] font-mono w-6 tabular-nums" style={{ color: 'var(--text-secondary)' }}>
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
                        className="px-1.5 py-1 flex items-center justify-center cursor-pointer transition-colors hover:bg-[var(--bg-hover)] disabled:opacity-35 disabled:cursor-not-allowed"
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
                        className="px-1.5 py-1 text-[10.5px] font-mono tabular-nums min-w-[44px] text-center cursor-pointer transition-colors hover:bg-[var(--bg-hover)] disabled:opacity-40"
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
                        className="px-1.5 py-1 flex items-center justify-center cursor-pointer transition-colors hover:bg-[var(--bg-hover)] disabled:opacity-35 disabled:cursor-not-allowed"
                        style={{ color: 'var(--text-secondary)' }}
                        title="放大画布"
                        aria-label="放大画布"
                      >
                        <Plus className="w-3 h-3" />
                      </button>
                    </div>
                    <button
                      type="button"
                      onClick={handleUndo}
                      disabled={undoCount === 0}
                      className="wb-btn-secondary px-2 py-1 rounded-[8px] text-[10.5px] flex items-center gap-1 cursor-pointer disabled:opacity-40"
                      title="撤销上一笔 (⌘Z · 支持跨分区恢复)"
                    >
                      <Undo2 className="w-3.5 h-3.5" />
                      撤销
                    </button>
                    <button
                      type="button"
                      onClick={handleClearActiveZoneMask}
                      disabled={!zoneHasPixels[activeZone]}
                      className="wb-btn-secondary px-2 py-1 rounded-[8px] text-[10.5px] flex items-center gap-1 cursor-pointer disabled:opacity-40"
                      title={`仅清空 ${activeZoneMeta.name} 的涂抹选区`}
                    >
                      <span
                        className="w-2 h-2 rounded-full shrink-0"
                        style={{ background: activeZoneMeta.hex }}
                      />
                      清当前区
                    </button>
                    <button
                      type="button"
                      onClick={handleClearAllMasks}
                      disabled={!hasMaskStroke}
                      className="wb-btn-secondary px-2 py-1 rounded-[8px] text-[10.5px] flex items-center gap-1 cursor-pointer disabled:opacity-40"
                      title="清空全部 A/B/C 分区蒙版"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      全清
                    </button>
                  </div>
                </>
              ) : (
                <>
                  <div className="flex items-center gap-2 text-[11.5px] min-w-0 flex-wrap">
                    <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
                    <span
                      className="px-2 py-0.5 rounded-full text-[10.5px] font-semibold shrink-0"
                      style={{
                        background: 'var(--accent-brass-soft)',
                        color: 'var(--accent-brass)',
                        border: '1px solid var(--accent-brass-border)'
                      }}
                    >
                      {selectedRevision.versionLabel}
                    </span>
                    <span className="font-semibold truncate max-w-[220px]">{selectedRevision.title}</span>
                    {selectedRevision.providerUsed && (
                      <span className="text-[10.5px] font-mono" style={{ color: 'var(--text-muted)' }}>
                        {selectedRevision.providerUsed}
                        {selectedRevision.elapsedSec !== undefined ? ` · ${selectedRevision.elapsedSec}s` : ''}
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-1.5 flex-wrap">
                    {/* 对比基准切换：对比 v0 原图 vs 对比上一版 v{N-1} */}
                    {compareBaselineRevision && (
                      canToggleBaseline && parentRevisionForSelected ? (
                        <div
                          className="flex items-center rounded-[8px] p-0.5 text-[10px]"
                          style={{
                            background: 'var(--bg-elevated)',
                            border: '1px solid var(--border-default)'
                          }}
                        >
                          <button
                            type="button"
                            onClick={() => setCompareBaselineMode('parent')}
                            className={`px-2 py-0.5 rounded-[6px] cursor-pointer transition-colors ${
                              compareBaselineMode === 'parent' ? 'wb-btn-primary font-semibold' : ''
                            }`}
                            style={
                              compareBaselineMode === 'parent'
                                ? undefined
                                : { color: 'var(--text-secondary)' }
                            }
                          >
                            对比上一版 {parentRevisionForSelected.versionLabel}
                          </button>
                          <button
                            type="button"
                            onClick={() => setCompareBaselineMode('v0')}
                            className={`px-2 py-0.5 rounded-[6px] cursor-pointer transition-colors ${
                              compareBaselineMode === 'v0' ? 'wb-btn-primary font-semibold' : ''
                            }`}
                            style={
                              compareBaselineMode === 'v0'
                                ? undefined
                                : { color: 'var(--text-secondary)' }
                            }
                          >
                            对比 v0 原图
                          </button>
                        </div>
                      ) : (
                        <span
                          className="px-2 py-1 rounded-[8px] text-[10px]"
                          style={{
                            background: 'var(--bg-elevated)',
                            border: '1px solid var(--border-subtle)',
                            color: 'var(--text-muted)'
                          }}
                        >
                          对比基准：{compareBaselineRevision.versionLabel}
                        </span>
                      )
                    )}
                    {selectedRevision.rawAiPreviewUrl && (
                      <button
                        type="button"
                        onClick={() => setShowRawAi((v) => !v)}
                        className="wb-btn-secondary px-2.5 py-1 rounded-[8px] text-[10.5px] flex items-center gap-1 cursor-pointer"
                        title="对比像素锁死融合版 vs 模型原生重光版"
                      >
                        <SlidersHorizontal className="w-3 h-3" />
                        {showRawAi ? '当前：AI原生光影' : '像素羽化锁定'}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setSelectedRevisionId(null)}
                      className="wb-btn-secondary px-2.5 py-1 rounded-[8px] text-[10.5px] cursor-pointer"
                    >
                      返回涂抹画布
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
                      支持 A/B/C 分区同步替换吊灯款式、墙面石材/RAL色号、地板铺贴与家具单品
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
                        A/B/C 多区一次联动改稿
                      </div>
                      <div className="text-[10px]" style={{ color: 'var(--text-muted)' }}>
                        红A换吊灯、蓝B换木地板、绿C换洞石墙，一轮生成并自动保留版本树
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center justify-center gap-2.5">
                    <button
                      onClick={() => fileInputRef.current?.click()}
                      disabled={running}
                      title={running ? '重绘生成中，请稍候' : '选择本地效果图 / 实拍图'}
                      className="wb-btn-primary px-5 py-2.5 rounded-[11px] text-[12px] font-semibold flex items-center gap-2 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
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
                            disabled={running}
                            title={running ? '重绘生成中，请稍候' : `载入 ${a.name}`}
                            onClick={() => {
                              seedFreshBaseImage(
                                upgradeToFullPreviewUrl(a.previewUrl),
                                a.name.replace(/\.[^.]+$/, ''),
                                a.id
                              )
                            }}
                            className="group relative rounded-[9px] overflow-hidden aspect-video cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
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
              ) : !selectedRevision ? (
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
                      className={`max-w-full w-auto h-auto rounded-[10px] shadow-lg touch-none block ${
                        hasRevisionFilmstrip ? 'max-h-[calc(92vh-318px)]' : 'max-h-[calc(92vh-225px)]'
                      }`}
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
                  {/* 动态圆环画笔光标（锚定在外层未缩放 viewport 坐标系，匹配当前分区色） */}
                  {cursorPreview.visible && !spacePressed && !isPanning && tool !== 'rect' && tool !== 'wand' && (
                    <div
                      className="pointer-events-none absolute z-10 rounded-full border-2"
                      style={{
                        left: cursorPreview.x,
                        top: cursorPreview.y,
                        width: brushSize,
                        height: brushSize,
                        transform: 'translate(-50%, -50%)',
                        borderColor: tool === 'eraser' ? '#ffffff' : activeZoneMeta.hex,
                        background:
                          tool === 'eraser'
                            ? 'rgba(255,255,255,0.18)'
                            : `rgba(${activeZoneMeta.rgb[0]}, ${activeZoneMeta.rgb[1]}, ${activeZoneMeta.rgb[2]}, 0.22)`,
                        boxShadow: '0 0 0 1px rgba(0,0,0,0.45)'
                      }}
                    />
                  )}
                  <div className="pointer-events-none absolute bottom-3 left-3 z-10 px-2.5 py-1 rounded-full bg-black/75 text-[10px] text-white/90 flex items-center gap-1.5 max-w-[92%] truncate">
                    <span
                      className="w-2 h-2 rounded-full shrink-0"
                      style={{ background: activeZoneMeta.hex }}
                    />
                    <span className="truncate">
                      {isPanning || spacePressed
                        ? '抓手平移模式：按住左键拖拽视野 · 松开空格恢复画笔 · 按 0 复位'
                        : tool === 'wand'
                          ? `魔棒模式（${activeZoneMeta.name}）：点击同色块一键抠选 · 滚轮缩放 · 1/2/3 切区`
                          : tool === 'eraser'
                            ? `橡皮擦（${activeZoneMeta.name}）：默认仅擦当前区 · 按住 Shift 跨全区擦除`
                            : hasMaskStroke
                              ? `已涂抹：${paintedZoneIds.map((z) => INPAINT_ZONES[z].name).join(' / ')}（未涂抹区像素锁死） · 滚轮缩放 · 空格拖拽 · [ ] 笔刷`
                              : `当前画笔：${activeZoneMeta.defaultLabel} · 滚轮缩放 · 空格拖拽 · [ ] 笔刷 · 1/2/3 切区`}
                    </span>
                  </div>
                </div>
              ) : compareBaselineRevision ? (
                /* 结果态：交互式 Before / After 拉杆对比器（支持切换对比 v0 原图 或 上一版 v{N-1}） */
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
                  className={`relative max-w-full overflow-hidden rounded-[10px] shadow-xl select-none cursor-ew-resize ${
                    hasRevisionFilmstrip ? 'max-h-[calc(92vh-368px)]' : 'max-h-[calc(92vh-245px)]'
                  }`}
                >
                  {/* 底层：当前选中精修版本 */}
                  <img
                    src={activeResultUrl}
                    alt={`修改后 ${selectedRevision.versionLabel}`}
                    draggable={false}
                    className={`block max-w-full w-auto h-auto ${
                      hasRevisionFilmstrip ? 'max-h-[calc(92vh-368px)]' : 'max-h-[calc(92vh-245px)]'
                    }`}
                  />
                  {/* 上层裁剪：对比基准图（v0 原图 或 上一版） */}
                  <img
                    src={compareBaselineRevision.imageUrl}
                    alt={`修改前 ${compareBaselineRevision.versionLabel}`}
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
                    对比基准 · {compareBaselineRevision.versionLabel}
                  </span>
                  <span className="absolute top-3 right-3 px-2.5 py-1 rounded-full bg-[#c8a567]/95 text-[#121316] text-[10.5px] font-semibold pointer-events-none">
                    当前版本 · {selectedRevision.versionLabel}
                  </span>
                </div>
              ) : (
                /* 审阅 v0 原图基准视图 */
                <div
                  className={`relative max-w-full overflow-hidden rounded-[10px] shadow-xl select-none ${
                    hasRevisionFilmstrip ? 'max-h-[calc(92vh-368px)]' : 'max-h-[calc(92vh-245px)]'
                  }`}
                >
                  <img
                    src={activeResultUrl}
                    alt={selectedRevision.versionLabel}
                    draggable={false}
                    className={`block max-w-full w-auto h-auto ${
                      hasRevisionFilmstrip ? 'max-h-[calc(92vh-368px)]' : 'max-h-[calc(92vh-245px)]'
                    }`}
                  />
                  <span className="absolute top-3 left-3 px-2.5 py-1 rounded-full bg-black/75 text-white text-[10.5px] font-medium pointer-events-none flex items-center gap-1.5">
                    <Eye className="w-3 h-3" />
                    {selectedRevision.versionLabel} · 原始基准底图
                  </span>
                </div>
              )}

              {running && (
                <div className="absolute inset-0 bg-black/55 backdrop-blur-[3px] flex flex-col items-center justify-center gap-3 z-20">
                  <Loader2 className="w-9 h-9 animate-spin" style={{ color: 'var(--accent-brass)' }} />
                  <div className="text-[13px] font-semibold text-white">
                    正在调用 {provider === 'gflow-nano2' ? 'Google Flow · Nano Banana 2' : 'Magpie · GPT Image 2'} 执行
                    {paintedZoneIds.length > 1 ? ` ${paintedZoneIds.length} 分区联合精准重绘...` : '局部精准重绘...'}
                  </div>
                  <div className="text-[11px] text-white/75">
                    完成后将自动进行 FFmpeg 羽化像素锁死合成并追加至精修版本历史树（约 15–35 秒）
                  </div>
                </div>
              )}
            </div>

            {/* 精修版本历史条（Revision Filmstrip：编辑态与对比态全程可见，随时切换对比、分支续改或标记定稿） */}
            {hasRevisionFilmstrip && (
              <div
                className="rounded-[12px] px-3 py-2 flex items-center gap-2.5 shrink-0"
                style={{ background: 'var(--bg-surface)', border: '1px solid var(--border-default)' }}
              >
                <div className="shrink-0 flex flex-col items-start gap-0.5 pr-2" style={{ borderRight: '1px solid var(--border-subtle)' }}>
                  <div className="text-[10.5px] font-semibold flex items-center gap-1">
                    <History className="w-3.5 h-3.5" style={{ color: 'var(--accent-brass)' }} />
                    <span>精修版本树</span>
                  </div>
                  <div className="text-[9.5px]" style={{ color: 'var(--text-muted)' }}>
                    共 {revisions.length} 版 · 点选对比
                  </div>
                </div>

                <div className="flex-1 flex items-center gap-1.5 overflow-x-auto min-w-0 py-0.5">
                  {revisions.map((rev, idx) => {
                    const isSelected = selectedRevision?.id === rev.id
                    const isEditingBase = !selectedRevision && activeBaseRevisionId === rev.id
                    const isApproved = Boolean(rev.assetId && assetStatuses[rev.assetId] === 'approved')
                    return (
                      <React.Fragment key={rev.id}>
                        {idx > 0 && (
                          <ArrowRight className="w-3 h-3 shrink-0 opacity-35" style={{ color: 'var(--text-muted)' }} />
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedRevisionId(rev.id)
                            setShowRawAi(false)
                          }}
                          className="shrink-0 flex items-center gap-2 rounded-[9px] p-1.5 pr-2.5 text-left cursor-pointer transition-all"
                          style={{
                            background: isSelected
                              ? 'var(--accent-brass-soft)'
                              : 'var(--bg-elevated)',
                            border: isSelected
                              ? '1.5px solid var(--accent-brass)'
                              : isEditingBase
                                ? '1.5px dashed var(--accent-brass-border)'
                                : '1px solid var(--border-subtle)'
                          }}
                          title={`${rev.versionLabel} · ${rev.title} (${rev.createdAt})`}
                        >
                          <div className="relative w-12 h-9 rounded-[6px] overflow-hidden shrink-0 bg-black/20">
                            <img
                              src={rev.imageUrl}
                              alt={rev.versionLabel}
                              className="w-full h-full object-cover"
                            />
                            <span className="absolute left-0.5 bottom-0.5 px-1 py-[1px] rounded bg-black/75 text-white text-[8.5px] font-mono leading-none">
                              {rev.versionLabel === 'v0 原图' ? 'v0' : rev.versionLabel}
                            </span>
                          </div>
                          <div className="min-w-0 max-w-[138px]">
                            <div className="flex items-center gap-1">
                              <span className="text-[10.5px] font-semibold truncate">{rev.versionLabel}</span>
                              {isApproved ? (
                                <span className="px-1 py-[1px] rounded bg-emerald-500/20 text-emerald-500 text-[8.5px] font-semibold shrink-0 flex items-center gap-0.5">
                                  <Check className="w-2.5 h-2.5" />
                                  定稿
                                </span>
                              ) : isEditingBase ? (
                                <span
                                  className="px-1 py-[1px] rounded text-[8.5px] font-medium shrink-0"
                                  style={{ background: 'var(--accent-brass-soft)', color: 'var(--accent-brass)' }}
                                >
                                  当前底图
                                </span>
                              ) : rev.parentVersionLabel && rev.parentVersionLabel !== 'v0 原图' ? (
                                <span className="text-[8.5px] font-mono shrink-0" style={{ color: 'var(--text-muted)' }}>
                                  ←{rev.parentVersionLabel}
                                </span>
                              ) : null}
                            </div>
                            <div className="text-[9.5px] truncate" style={{ color: 'var(--text-muted)' }}>
                              {rev.title}
                            </div>
                          </div>
                        </button>
                      </React.Fragment>
                    )
                  })}
                </div>
              </div>
            )}

            {/* 结果底部操作栏 */}
            {selectedRevision && (
              <div
                className="rounded-[12px] px-3.5 py-2 flex flex-wrap items-center justify-between gap-2 shrink-0"
                style={{ background: 'var(--bg-surface)', border: '1px solid var(--border-default)' }}
              >
                <div className="text-[11px] truncate min-w-0 flex-1" style={{ color: 'var(--text-secondary)' }}>
                  {selectedRevision.assetName ? (
                    <>
                      已归档成果：<span className="font-medium">{selectedRevision.assetName}</span>
                    </>
                  ) : (
                    <>
                      当前查看：<span className="font-medium">{selectedRevision.versionLabel} · {selectedRevision.title}</span>
                    </>
                  )}
                </div>
                <div className="flex items-center gap-1.5 flex-wrap shrink-0">
                  <button
                    type="button"
                    disabled={running}
                    title={running ? '重绘生成中，请稍候' : `基于 ${selectedRevision.versionLabel} 继续涂抹精修`}
                    onClick={() => handleContinueFromRevision(selectedRevision)}
                    className="wb-btn-primary px-3 py-1.5 rounded-[9px] text-[11px] font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    基于 {selectedRevision.versionLabel} 继续涂抹精修
                  </button>
                  {selectedRevision.assetId && (
                    <button
                      type="button"
                      onClick={() => handleApproveRevision(selectedRevision)}
                      className="px-3 py-1.5 rounded-[9px] text-[11px] font-semibold flex items-center gap-1.5 cursor-pointer transition-colors"
                      style={
                        selectedRevisionApproved
                          ? {
                              background: 'rgba(16, 185, 129, 0.16)',
                              border: '1px solid rgba(16, 185, 129, 0.5)',
                              color: '#10b981'
                            }
                          : {
                              background: 'var(--bg-elevated)',
                              border: '1px solid var(--border-default)',
                              color: 'var(--text-primary)'
                            }
                      }
                    >
                      <BadgeCheck className="w-3.5 h-3.5" />
                      {selectedRevisionApproved
                        ? `${selectedRevision.versionLabel} 已定稿`
                        : `标记 ${selectedRevision.versionLabel} 客户定稿`}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      syncImageToCanvas({
                        id: selectedRevision.assetId || selectedRevision.id,
                        title: `${selectedRevision.versionLabel} · ${selectedRevision.title}`,
                        url: activeResultUrl
                      })
                      closeInpaintStudio()
                    }}
                    className="wb-btn-secondary px-2.5 py-1.5 rounded-[9px] text-[11px] flex items-center gap-1 cursor-pointer"
                  >
                    <ArrowRight className="w-3.5 h-3.5" />
                    同步入画布
                  </button>
                  {selectedRevision.outputPath && (
                    <button
                      type="button"
                      onClick={() => window.workbenchApi?.workspace?.revealInFinder(selectedRevision.outputPath!)}
                      className="wb-btn-secondary px-2.5 py-1.5 rounded-[9px] text-[11px] flex items-center gap-1 cursor-pointer"
                    >
                      <FolderOpen className="w-3.5 h-3.5" />
                      定位原图
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* 右侧：灯具款式库 + 48 种 CMF 材质库 + 48 种 RAL 色卡 + 云端真图 + 精准融合控制 */}
          <div
            className="w-[410px] shrink-0 flex flex-col min-h-0"
            style={{ borderLeft: '1px solid var(--border-default)', background: 'var(--bg-surface)' }}
          >
            {/* 模式切换 Tabs */}
            <div className="p-3 pb-2 space-y-2 shrink-0" style={{ borderBottom: '1px solid var(--border-subtle)' }}>
              {sopState.enforceRedlinesGlobally && sopState.brief && sopState.brief.redlines.length > 0 && (
                <div
                  className="flex items-center justify-between gap-2 px-2.5 py-1 rounded-[8px] text-[10px]"
                  style={{
                    background: 'rgba(239, 68, 68, 0.12)',
                    border: '1px solid rgba(239, 68, 68, 0.35)',
                    color: 'var(--text-primary)'
                  }}
                  title={sopState.brief.redlines.join('；')}
                >
                  <span className="inline-flex items-center gap-1 font-semibold text-red-500 dark:text-red-400 shrink-0">
                    <ShieldCheck className="w-3 h-3 shrink-0" />
                    已联动 {sopState.brief.redlines.length} 条业主红线
                  </span>
                  <span className="truncate text-[9.5px]" style={{ color: 'var(--text-muted)' }}>
                    {sopState.brief.redlines[0]}
                  </span>
                </div>
              )}
              <div className="grid grid-cols-5 gap-1">
                {[
                  { id: 'fixtures' as const, label: '灯具', icon: <Lamp className="w-3 h-3" /> },
                  { id: 'materials' as const, label: '材质', icon: <Palette className="w-3 h-3" /> },
                  { id: 'ral' as const, label: 'RAL色', icon: <Droplet className="w-3 h-3" /> },
                  { id: 'cloud' as const, label: '云端', icon: <Globe className="w-3 h-3" /> },
                  { id: 'intents' as const, label: '意图', icon: <Wand2 className="w-3 h-3" /> }
                ].map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setRightTab(t.id)}
                    className={`py-1.5 rounded-[8px] text-[10px] font-medium flex items-center justify-center gap-1 cursor-pointer ${
                      rightTab === t.id ? 'wb-btn-primary' : 'wb-btn-secondary'
                    }`}
                  >
                    {t.icon}
                    <span>{t.label}</span>
                  </button>
                ))}
              </div>

              {(rightTab === 'fixtures' || rightTab === 'materials' || rightTab === 'ral') && (
                <div className="apple-input flex items-center gap-2 rounded-[9px] px-2.5 py-1.5">
                  <Search className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--text-muted)' }} />
                  <input
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder={
                      rightTab === 'fixtures'
                        ? '搜灯具/家具：双环吊灯、水晶、无主灯、沙发...'
                        : rightTab === 'materials'
                          ? '搜材质：黑白根、洞石、鱼骨拼、微水泥...'
                          : '搜 RAL 色号/色名：9010、奶油白、7016、鼠尾草绿...'
                    }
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
                          type="button"
                          onClick={() => {
                            setRefItemUrl('')
                            setRefItemName('')
                            setRefItemZone(null)
                          }}
                          className="text-[10px] text-red-600 dark:text-red-400 hover:underline cursor-pointer"
                        >
                          清除
                        </button>
                      ) : (
                        <button
                          type="button"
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
                          <div>
                            已绑定至 {refItemZone ? INPAINT_ZONES[refItemZone].name : '当前涂抹区'} · AI 将精准移植款式并融合室内光线
                          </div>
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
                        type="button"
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
                      const active = activeZoneSelection.fixtureId === f.id
                      return (
                        <button
                          key={f.id}
                          type="button"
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
                        type="button"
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
                      const active = activeZoneSelection.materialId === m.id
                      return (
                        <button
                          key={m.id}
                          type="button"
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

              {/* 48 种 RAL 国际建筑标准色卡 */}
              {rightTab === 'ral' && (
                <>
                  <div className="flex flex-wrap gap-1">
                    {RAL_GROUPS.map((g) => (
                      <button
                        key={g}
                        type="button"
                        onClick={() => setRalGroup(g)}
                        className={`px-2 py-1 rounded-[7px] text-[10px] cursor-pointer ${
                          ralGroup === g ? 'wb-btn-primary' : 'wb-btn-secondary'
                        }`}
                      >
                        {g}
                      </button>
                    ))}
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    {filteredRalColors.map((c) => {
                      const active = activeZoneSelection.ralCode === c.code
                      return (
                        <button
                          key={c.code}
                          type="button"
                          onClick={() => handlePickRalColor(c)}
                          className="text-left rounded-[10px] p-2 transition-all cursor-pointer flex items-center gap-2"
                          style={{
                            background: active ? 'var(--accent-brass-soft)' : 'var(--bg-elevated)',
                            border: active ? '1.5px solid var(--accent-brass)' : '1px solid var(--border-subtle)'
                          }}
                        >
                          <div
                            className="w-9 h-9 rounded-[8px] shrink-0 shadow-inner"
                            style={{
                              background: c.hex,
                              border: '1px solid rgba(128,128,128,0.35)'
                            }}
                          />
                          <div className="min-w-0 flex-1">
                            <div className="text-[10px] font-mono leading-tight" style={{ color: 'var(--text-muted)' }}>
                              {c.code}
                            </div>
                            <div className="text-[11px] font-semibold truncate">{c.nameZh}</div>
                            <div className="text-[9px] truncate" style={{ color: 'var(--text-muted)' }}>
                              {c.usage}
                            </div>
                          </div>
                        </button>
                      )
                    })}
                  </div>
                </>
              )}

              {/* 云端 CC0 实拍图直搜（实时搜 ambientCG 地板/大理石 + Poly Haven 吊灯/家具，点一下直接挂进当前分区参考图！） */}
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
                        type="button"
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
                        <div style={{ color: 'var(--text-muted)' }}>
                          已绑定 {refItemZone ? INPAINT_ZONES[refItemZone].name : '当前分区'} · 点下方生成即可移植
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setRefItemUrl('')
                          setRefItemName('')
                          setRefItemZone(null)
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
                        type="button"
                        onClick={() => handleSearchCloudInModal(cloudQuery, cloudSource)}
                        className="wb-btn-secondary px-3 py-1 rounded-[7px] text-[10.5px] cursor-pointer"
                      >
                        重新检索
                      </button>
                    </div>
                  ) : (
                    <div className="grid grid-cols-2 gap-2">
                      {cloudItems.map((item) => {
                        const active = activeZoneSelection.cloudId === item.id
                        return (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() => handleAttachCloudAsset(item)}
                            disabled={resolvingCloudId === item.id}
                            className="text-left rounded-[10px] overflow-hidden cursor-pointer transition-all"
                            style={{
                              background: active ? 'var(--accent-brass-soft)' : 'var(--bg-elevated)',
                              border: active ? '1.5px solid var(--accent-brass)' : '1px solid var(--border-subtle)'
                            }}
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
                                点选赋给 {activeZoneMeta.name}
                              </div>
                            </div>
                          </button>
                        )
                      })}
                    </div>
                  )}
                </div>
              )}

              {/* 快捷意图胶囊 */}
              {rightTab === 'intents' && (
                <div className="space-y-2">
                  <div className="text-[10.5px]" style={{ color: 'var(--text-muted)' }}>
                    点选高频改稿意图，直接赋给当前分区（{activeZoneMeta.name}）并配置最佳锁定策略：
                  </div>
                  <div className="grid grid-cols-1 gap-1.5">
                    {INPAINT_INTENT_CHIPS.map((chip) => (
                      <button
                        key={chip.id}
                        type="button"
                        onClick={() => {
                          const z = activeZoneRef.current
                          setZoneSelections((prev) => ({ ...prev, [z]: {} }))
                          if (refItemZone === z) {
                            setRefItemUrl('')
                            setRefItemName('')
                            setRefItemZone(null)
                          }
                          setTaskMode(chip.mode)
                          setBlendMode(chip.blendMode)
                          setZonePrompts((prev) => ({ ...prev, [z]: chip.promptTemplate }))
                          setZoneHints((prev) => ({
                            ...prev,
                            [z]: {
                              targetTag: chip.label,
                              labelZh: `${INPAINT_ZONES[z].name}（${chip.label}）`
                            }
                          }))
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
              {/* 多区分色联动指令总览条（仅当启用 B/C 区或切换分区时展示，单区 A 保持极简零心智负担） */}
              {showMultiZoneSummary && (
                <div
                  className="rounded-[10px] p-2 space-y-1.5"
                  style={{ background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)' }}
                >
                  <div className="flex items-center justify-between text-[10px]">
                    <span className="font-semibold flex items-center gap-1" style={{ color: 'var(--text-secondary)' }}>
                      <Layers className="w-3 h-3" style={{ color: 'var(--accent-brass)' }} />
                      多区联动指令（点选分区编辑或赋材）
                    </span>
                    <span style={{ color: 'var(--text-muted)' }}>
                      已涂 {paintedZoneIds.length}/3 区
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {ZONE_IDS.map((z) => {
                      const meta = INPAINT_ZONES[z]
                      const isActive = activeZone === z
                      const hasPx = zoneHasPixels[z]
                      const zPrompt = zonePrompts[z].trim()
                      const zTag = zoneHints[z].targetTag || (zPrompt ? summarizePromptSnippet(zPrompt, 10) : '')
                      const needsPrompt = hasPx && !zTag
                      return (
                        <button
                          key={z}
                          type="button"
                          onClick={() => setActiveZone(z)}
                          className="px-2 py-1 rounded-[7px] text-[10px] flex items-center gap-1.5 cursor-pointer transition-all max-w-full"
                          style={{
                            background: isActive ? meta.softBg : 'var(--bg-elevated)',
                            border: isActive
                              ? `1.5px solid ${meta.hex}`
                              : needsPrompt
                                ? '1px solid rgba(245, 158, 11, 0.6)'
                                : '1px solid var(--border-subtle)',
                            color: isActive ? meta.hex : 'var(--text-primary)'
                          }}
                          title={`${meta.defaultLabel}${zPrompt ? `：${zPrompt}` : ''}`}
                        >
                          <span
                            className="w-2 h-2 rounded-full shrink-0"
                            style={{ background: meta.hex }}
                          />
                          <span className="font-semibold shrink-0">{z}:</span>
                          <span
                            className="truncate max-w-[106px]"
                            style={{
                              color: needsPrompt
                                ? '#f59e0b'
                                : zTag
                                  ? 'var(--text-primary)'
                                  : 'var(--text-muted)'
                            }}
                          >
                            {zTag || (hasPx ? '待填指令' : '未涂抹')}
                          </span>
                        </button>
                      )
                    })}
                  </div>
                </div>
              )}

              <div className="space-y-1">
                <div className="flex items-center justify-between text-[10.5px] gap-2">
                  <span className="font-semibold flex items-center gap-1.5 min-w-0 truncate">
                    {showMultiZoneSummary && (
                      <span
                        className="px-1.5 py-0.5 rounded text-[9.5px] font-bold shrink-0 inline-flex items-center gap-1"
                        style={{
                          background: activeZoneMeta.softBg,
                          color: activeZoneMeta.hex,
                          border: `1px solid ${activeZoneMeta.borderColor}`
                        }}
                      >
                        <span
                          className="w-1.5 h-1.5 rounded-full"
                          style={{ background: activeZoneMeta.hex }}
                        />
                        {activeZoneMeta.name}
                      </span>
                    )}
                    <span className="truncate">局部替换指令（可随时手改补充细节）</span>
                  </span>
                  {activeBible && (
                    <label className="flex items-center gap-1 cursor-pointer text-[10px] shrink-0" style={{ color: 'var(--accent-brass)' }}>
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
                  value={activePrompt}
                  onChange={(e) => {
                    const val = e.target.value
                    const z = activeZoneRef.current
                    setZonePrompts((prev) => ({ ...prev, [z]: val }))
                    if (!val.trim()) {
                      setZoneHints((prev) => ({ ...prev, [z]: {} }))
                      setZoneSelections((prev) => ({ ...prev, [z]: {} }))
                    }
                  }}
                  rows={2}
                  placeholder={
                    activeZone === 'A'
                      ? '例如：把涂抹区域的吊灯替换成意式极简双环香槟金吊灯，发出柔和3000K暖光，其余吊顶和餐桌保持不变...'
                      : `输入 ${activeZoneMeta.defaultLabel} 的替换指令，或直接点击上方灯具 / 材质 / RAL色卡 / 云端真图一键赋值...`
                  }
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
                    type="button"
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
                type="button"
                onClick={handleRunInpaint}
                disabled={running}
                className="wb-btn-primary w-full py-2.5 rounded-[11px] text-[12.5px] font-semibold flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
              >
                {running ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
                <span>
                  {running
                    ? '正在执行局部精准重绘...'
                    : paintedZoneIds.length > 1
                      ? `立即执行 ${paintedZoneIds.length} 分区联合重绘与像素锁定合成`
                      : '立即执行局部替换与像素锁定合成'}
                </span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
