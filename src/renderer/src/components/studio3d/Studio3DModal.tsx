import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import * as THREE from 'three'
import { GradientEquirectTexture, WebGLPathTracer } from 'three-gpu-pathtracer'
import {
  X,
  Box,
  Pencil,
  Eraser,
  DoorOpen,
  Ruler,
  Wand2,
  Camera,
  Undo2,
  Download,
  MoveHorizontal,
  Tag,
  CheckCircle2,
  AlertCircle,
  FileCode2,
  Layers3,
  Armchair,
  RotateCw,
  Trash2,
  Magnet,
  Sun,
  Moon,
  Footprints,
  BookmarkPlus,
  Square,
  Sparkles,
  CheckCheck,
  Palette,
  Building2,
  Plus,
  ChevronDown,
  Cloud,
  Search,
  Loader2,
  RotateCcw,
  Copy
} from 'lucide-react'
import {
  applyScenePatch,
  type CameraSpec,
  type FloorplanSceneIR,
  type SceneRef,
  type Vec3,
  type WallProposal
} from '../../../../shared/sceneContract'
import { compileFloorplanScene } from '../../../../shared/geometry/compiler'
import { detectWallProposalsFromLuma } from '../../../../shared/geometry/wallDetector'
import { computeCameraImpactDiff, type CameraImpactDiff } from '../../../../shared/geometry/diffImpact'
import { filterDxfWallProposals, type DxfParseResult } from '../../../../shared/geometry/dxfParser'
import { buildSceneFromSegments } from '../../../../shared/geometry/dxfToSceneBuilder'
import type {
  BlenderProbeResult,
  DraftSealProbeResult,
  OpenAssetItem,
  OpenAssetSource
} from '../../../../shared/bridgeApi'
import { useWorkbenchStore } from '../../store/useWorkbenchStore'
import { resolveUpstreamRef } from '../../utils/portRegistry'
import {
  STUDIO_RENDER_PROFILE,
  applyCameraSpecToThree,
  applyDaylightAndNight,
  buildThreeSceneFromCompiled,
  cameraSpecFromWalkState,
  createBlankFloorScene,
  createDefaultCameras,
  createStarterFloorplanScene,
  exportCameraRenderBundle
} from './studioHelpers'
import {
  DEFAULT_SURFACE_MATERIALS,
  STUDIO_PBR_PRESETS,
  disposeObject3DResources,
  getStudioPbrPreset,
  type StudioSurfaceMaterials
} from './pbrThreeMaterials'
import {
  FURNITURE_CATALOG,
  FURNITURE_CATEGORIES,
  createFurnitureBoxFromCatalog,
  quaternionToYawDeg,
  snapFurnitureToWalls,
  yawDegToQuaternion,
  type FurnitureCatalogItem,
  type FurnitureCategory
} from './furnitureCatalog'

type ToolMode = 'select' | 'drawWall' | 'eraser' | 'windowStamp' | 'doorStamp' | 'calibrate'
type View3DMode = 'locked' | 'orbit' | 'walk'
type MaterialPanelTab = 'floor' | 'wall' | 'furniture' | 'cloud'
type FloorCreateMode = 'clone-walls' | 'blank'

interface VillaLevelSpec {
  levelId: string
  shortCode: 'B2' | 'B1' | '1F' | '2F' | '3F'
  label: string
  elevationMm: number
  defaultWallHeightMm: number
}

const VILLA_LEVEL_SPECS: VillaLevelSpec[] = [
  { levelId: 'level-b2', shortCode: 'B2', label: 'B2 地下二层', elevationMm: -6200, defaultWallHeightMm: 3100 },
  { levelId: 'level-b1', shortCode: 'B1', label: 'B1 地下一层', elevationMm: -3100, defaultWallHeightMm: 3100 },
  { levelId: 'level-1f', shortCode: '1F', label: '1F 首层', elevationMm: 0, defaultWallHeightMm: 2800 },
  { levelId: 'level-2f', shortCode: '2F', label: '2F 二层', elevationMm: 3200, defaultWallHeightMm: 3000 },
  { levelId: 'level-3f', shortCode: '3F', label: '3F 顶层', elevationMm: 6400, defaultWallHeightMm: 3000 }
]

interface FloorRecord {
  levelId: string
  label: string
  elevationMm: number
  scene: FloorplanSceneIR
  cameras: CameraSpec[]
  surfaceMaterials: StudioSurfaceMaterials
  undoStack: FloorplanSceneIR[]
  openDoorIds: Set<string>
}

interface PersistedFloorRecord {
  levelId: string
  label: string
  elevationMm: number
  scene: FloorplanSceneIR
  cameras: CameraSpec[]
  surfaceMaterials: StudioSurfaceMaterials
  openDoorIds: string[]
}

const CLOUD_QUICK_QUERIES: Array<{ label: string; query: string }> = [
  { label: '大理石', query: 'marble' },
  { label: '木地板', query: 'wood' },
  { label: '洞石', query: 'travertine' },
  { label: '微水泥', query: 'concrete' },
  { label: '石材', query: 'stone' },
  { label: '布艺', query: 'fabric' }
]

function formatElevationM(elevationMm: number): string {
  if (elevationMm === 0) return '0.0m'
  const meters = (elevationMm / 1000).toFixed(1)
  return elevationMm > 0 ? `+${meters}m` : `${meters}m`
}

function getLevelLabel(levelId: string, elevationMm?: number): string {
  const matched = VILLA_LEVEL_SPECS.find((s) => s.levelId === levelId)
  if (matched) return matched.label
  if (typeof elevationMm === 'number' && Number.isFinite(elevationMm)) {
    return `${levelId} (${formatElevationM(elevationMm)})`
  }
  return levelId
}

function cloneSurfaceMaterials(raw?: Partial<StudioSurfaceMaterials> | null): StudioSurfaceMaterials {
  return {
    floorId: typeof raw?.floorId === 'string' && raw.floorId ? raw.floorId : DEFAULT_SURFACE_MATERIALS.floorId,
    wallId: typeof raw?.wallId === 'string' && raw.wallId ? raw.wallId : DEFAULT_SURFACE_MATERIALS.wallId,
    furnitureId:
      typeof raw?.furnitureId === 'string' && raw.furnitureId
        ? raw.furnitureId
        : DEFAULT_SURFACE_MATERIALS.furnitureId,
    customFloorDataUrl:
      typeof raw?.customFloorDataUrl === 'string' && raw.customFloorDataUrl ? raw.customFloorDataUrl : undefined,
    customFloorName:
      typeof raw?.customFloorName === 'string' && raw.customFloorName ? raw.customFloorName : undefined,
    customWallDataUrl:
      typeof raw?.customWallDataUrl === 'string' && raw.customWallDataUrl ? raw.customWallDataUrl : undefined,
    customWallName:
      typeof raw?.customWallName === 'string' && raw.customWallName ? raw.customWallName : undefined,
    tileScale:
      typeof raw?.tileScale === 'number' && Number.isFinite(raw.tileScale)
        ? Math.max(0.5, Math.min(2.5, Number(raw.tileScale.toFixed(2))))
        : 1
  }
}

function sanitizeSceneId(raw: string): string {
  const cleaned = raw.replace(/[^A-Za-z0-9_-]/g, '_').replace(/_+/g, '_').slice(0, 64)
  return cleaned || 'scene_floor'
}

function serializeFloorsForNodeData(map: Record<string, FloorRecord>): Record<string, PersistedFloorRecord> {
  const out: Record<string, PersistedFloorRecord> = {}
  for (const [k, rec] of Object.entries(map)) {
    out[k] = {
      levelId: rec.levelId,
      label: rec.label,
      elevationMm: rec.elevationMm,
      scene: rec.scene,
      cameras: rec.cameras,
      surfaceMaterials: cloneSurfaceMaterials(rec.surfaceMaterials),
      openDoorIds: Array.from(rec.openDoorIds)
    }
  }
  return out
}

function hydrateFloorsFromNodeData(raw: unknown): Record<string, FloorRecord> | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const entries = Object.entries(raw as Record<string, unknown>)
  if (entries.length === 0) return null
  const out: Record<string, FloorRecord> = {}
  for (const [key, value] of entries) {
    if (!value || typeof value !== 'object') continue
    const rec = value as Partial<PersistedFloorRecord>
    if (!rec.scene || typeof rec.scene !== 'object' || !Array.isArray(rec.scene.walls) || !Array.isArray(rec.scene.vertices)) {
      continue
    }
    const levelId = typeof rec.levelId === 'string' && rec.levelId ? rec.levelId : rec.scene.level?.levelId || key
    const elevationMm =
      typeof rec.elevationMm === 'number' && Number.isFinite(rec.elevationMm)
        ? rec.elevationMm
        : rec.scene.level?.elevationMm ?? 0
    const label = typeof rec.label === 'string' && rec.label ? rec.label : getLevelLabel(levelId, elevationMm)
    const cameras =
      Array.isArray(rec.cameras) && rec.cameras.length > 0
        ? rec.cameras
        : rec.scene.cameras.length > 0
          ? rec.scene.cameras
          : createDefaultCameras(elevationMm)
    const openDoorIds = new Set<string>(Array.isArray(rec.openDoorIds) ? rec.openDoorIds.filter((s): s is string => typeof s === 'string') : [])
    out[levelId] = {
      levelId,
      label,
      elevationMm,
      scene: rec.scene,
      cameras,
      surfaceMaterials: cloneSurfaceMaterials(rec.surfaceMaterials),
      undoStack: [],
      openDoorIds
    }
  }
  return Object.keys(out).length > 0 ? out : null
}

const DXF_UNIT_TO_MM: Record<string, number> = {
  mm: 1,
  cm: 10,
  m: 1000,
  inch: 25.4,
  foot: 304.8,
  unitless: 1
}

const DETECT_LUMA_W = 160
const DETECT_LUMA_H = 120

export const Studio3DModal: React.FC = () => {
  const {
    activeStudioNodeId,
    closeStudio3D,
    nodes,
    edges,
    assets,
    projectSession,
    updateNodeData,
    refreshProjectSnapshot,
    pushToast
  } = useWorkbenchStore()

  const activeNode = useMemo(
    () => nodes.find((n) => n.id === activeStudioNodeId) ?? null,
    [nodes, activeStudioNodeId]
  )

  const upstreamPlan = useMemo(
    () => (activeStudioNodeId ? resolveUpstreamRef(activeStudioNodeId, 'planAsset', nodes, edges) : null),
    [activeStudioNodeId, nodes, edges]
  )

  const planPreviewUrl = useMemo(() => {
    if (!upstreamPlan) return ''
    const matched = assets.find((a) => a.id === upstreamPlan.ref.assetId)
    return matched?.previewUrl ?? ''
  }, [upstreamPlan, assets])

  const [scene, setScene] = useState<FloorplanSceneIR>(() =>
    createStarterFloorplanScene('scene_main', 'plan_default', 1, 2800)
  )
  const [undoStack, setUndoStack] = useState<FloorplanSceneIR[]>([])
  const [tool, setTool] = useState<ToolMode>('select')
  const [drawStartMm, setDrawStartMm] = useState<[number, number] | null>(null)
  const [calibPts, setCalibPts] = useState<Array<[number, number]>>([])
  const [calibDistanceMm, setCalibDistanceMm] = useState(4200)
  const [proposals, setProposals] = useState<WallProposal[]>([])
  const [cameras, setCameras] = useState<CameraSpec[]>(() => createDefaultCameras())
  const [activeCameraIdx, setActiveCameraIdx] = useState(0)
  const [showRedOverlay, setShowRedOverlay] = useState(true)
  // Phase 1: 60+ 家具库 & 贴墙吸附
  const [showFurnitureDrawer, setShowFurnitureDrawer] = useState(true)
  const [activeFurnCategory, setActiveFurnCategory] = useState<FurnitureCategory>('客厅')
  const [selectedFurnitureId, setSelectedFurnitureId] = useState<string | null>(null)
  const [wallSnapEnabled, setWallSnapEnabled] = useState(true)
  // Phase 2: 第一人称漫游 + 门扇开关 + 日照/夜景 + GPU 实时路径追踪
  const [viewMode, setViewMode] = useState<View3DMode>('locked')
  const [sunHour, setSunHour] = useState(10.5)
  const [isNight, setIsNight] = useState(false)
  const [pathTraceEnabled, setPathTraceEnabled] = useState(false)
  const [pathTraceSamples, setPathTraceSamples] = useState(0)
  const [openDoorIds, setOpenDoorIds] = useState<Set<string>>(() => new Set())
  // v0.3.0: 多楼层管理 (1F/2F/3F/B1/B2) + 真实 PBR 材质库 (18 预设 + 云端 CC0 贴图)
  const [floorsMap, setFloorsMap] = useState<Record<string, FloorRecord>>({})
  const [activeLevelId, setActiveLevelId] = useState<string>('level-1f')
  const [showAddFloorMenu, setShowAddFloorMenu] = useState(false)
  const [floorCreateMode, setFloorCreateMode] = useState<FloorCreateMode>('clone-walls')
  const [surfaceMaterials, setSurfaceMaterials] = useState<StudioSurfaceMaterials>(() => ({
    ...DEFAULT_SURFACE_MATERIALS
  }))
  const [showMaterialDrawer, setShowMaterialDrawer] = useState(false)
  const [materialTab, setMaterialTab] = useState<MaterialPanelTab>('floor')
  const [cloudQuery, setCloudQuery] = useState('marble')
  const [cloudSource, setCloudSource] = useState<OpenAssetSource>('ambientcg')
  const [cloudItems, setCloudItems] = useState<OpenAssetItem[]>([])
  const [cloudLoading, setCloudLoading] = useState(false)
  const [cloudError, setCloudError] = useState('')
  const [cloudApplyingKey, setCloudApplyingKey] = useState<string | null>(null)
  const [statusMsg, setStatusMsg] = useState<string>('')
  const [errorMsg, setErrorMsg] = useState<string>('')
  const [exporting, setExporting] = useState(false)
  const [exportingBlender, setExportingBlender] = useState(false)
  const [exportingCad, setExportingCad] = useState(false)
  // Core Feature 1 攻坚：全局层高实时调节 + 一键当前视角截图出实拍效果图
  const [globalWallHeightMm, setGlobalWallHeightMm] = useState(2800)
  const [wallHeightDraft, setWallHeightDraft] = useState('2800')
  const [quickRenderStyle, setQuickRenderStyle] = useState('意式极简豪宅 · 洞石与烟熏橡木')
  const [renderingSnapshot, setRenderingSnapshot] = useState(false)
  const [snapshotCompare, setSnapshotCompare] = useState<{
    whiteboxUrl: string
    renderUrl: string
    splitPct: number
  } | null>(null)
  const [blenderProbe, setBlenderProbe] = useState<BlenderProbeResult | null>(null)
  const [draftSealProbe, setDraftSealProbe] = useState<DraftSealProbeResult | null>(null)
  const [cadPreviewUrl, setCadPreviewUrl] = useState<string>('')
  const [cadQaResult, setCadQaResult] = useState<{ qaPassed: boolean; qaIssueCount: number } | null>(null)
  const [dxfInfo, setDxfInfo] = useState<DxfParseResult | null>(null)
  const [baselineScene, setBaselineScene] = useState<FloorplanSceneIR | null>(null)
  const [impactDiffs, setImpactDiffs] = useState<CameraImpactDiff[]>([])
  const [walkTick, setWalkTick] = useState(0)
  const [bgLoadedTick, setBgLoadedTick] = useState(0)
  const [view2d, setView2d] = useState<{ zoom: number; panXMm: number; panYMm: number }>({
    zoom: 1,
    panXMm: 0,
    panYMm: 0
  })
  const [dragFurnPreview, setDragFurnPreview] = useState<{
    furnitureId: string
    xMm: number
    yMm: number
  } | null>(null)
  const [lastExportPreviews, setLastExportPreviews] = useState<
    Array<{ cameraId: string; bundleId: string; rgbUrl: string; overlayUrl: string; labelCount: number }>
  >([])

  const mountRef = useRef<HTMLDivElement>(null)
  const rendererRef = useRef<THREE.WebGLRenderer | null>(null)
  const threeSceneRef = useRef<THREE.Scene | null>(null)
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null)
  const meshGroupRef = useRef<THREE.Group | null>(null)
  const sunLightRef = useRef<THREE.DirectionalLight | null>(null)
  const hemiLightRef = useRef<THREE.HemisphereLight | null>(null)
  const nightLightsRef = useRef<THREE.PointLight[]>([])
  const gridRef = useRef<THREE.GridHelper | null>(null)
  const pathTracerRef = useRef<WebGLPathTracer | null>(null)
  const ptEnvRef = useRef<GradientEquirectTexture | null>(null)
  const ptRafRef = useRef<number | null>(null)
  const ptExportPausedRef = useRef(false)
  const ptSceneDirtyDuringExportRef = useRef(false)
  const activeStudioNodeIdRef = useRef(activeStudioNodeId)
  activeStudioNodeIdRef.current = activeStudioNodeId
  const activeLevelIdRef = useRef(activeLevelId)
  activeLevelIdRef.current = activeLevelId
  const exportLockRef = useRef(false)
  const exportLockTokenRef = useRef(0)
  const cloudApplySeqRef = useRef(0)
  const kickPtLoopRef = useRef<() => void>(() => {})
  const renderOnceRef = useRef<() => void>(() => {})
  const syncThreeCameraRef = useRef<() => void>(() => {})
  const onTextureLoadedRef = useRef<() => void>(() => {})
  const closeWithPersistRef = useRef<() => void>(() => {})
  const addFloorMenuRef = useRef<HTMLDivElement>(null)
  const cloudFetchedRef = useRef(false)
  const calibratedMmPerPxRef = useRef<number | null>(null)
  const skipWallHeightCommitRef = useRef(false)
  const wallHeightInputRef = useRef<HTMLInputElement>(null)
  const globalWallHeightMmRef = useRef(globalWallHeightMm)
  globalWallHeightMmRef.current = globalWallHeightMm
  const sceneElevationMmRef = useRef(scene.level.elevationMm)
  sceneElevationMmRef.current = scene.level.elevationMm
  const orbitRef = useRef({ yaw: 0.75, pitch: 0.45, dist: 9.5, dragging: false, lastX: 0, lastY: 0, movedPx: 0 })
  const walkRef = useRef<{ eyeMm: Vec3; yawRad: number; pitchRad: number }>({
    eyeMm: [1400, 1400, 1600],
    yawRad: 0.65,
    pitchRad: -0.05
  })
  const dragFurn2dRef = useRef<{
    furnitureId: string
    preDragScene: FloorplanSceneIR
    offsetXMm: number
    offsetYMm: number
    lastXMm: number
    lastYMm: number
    moved: boolean
  } | null>(null)
  const pan2dRef = useRef<{ dragging: boolean; lastX: number; lastY: number }>({
    dragging: false,
    lastX: 0,
    lastY: 0
  })
  const bgImageRef = useRef<HTMLImageElement | null>(null)
  const canvas2dRef = useRef<HTMLCanvasElement>(null)
  const sunHourRef = useRef(sunHour)
  sunHourRef.current = sunHour
  const isNightRef = useRef(isNight)
  isNightRef.current = isNight
  const escapeStateRef = useRef({
    showAddFloorMenu: false,
    showMaterialDrawer: false,
    drawStartMm: null as [number, number] | null,
    calibCount: 0,
    selectedFurnitureId: null as string | null,
    tool: 'select' as ToolMode,
    hasSnapshotCompare: false
  })
  escapeStateRef.current = {
    showAddFloorMenu,
    showMaterialDrawer,
    drawStartMm,
    calibCount: calibPts.length,
    selectedFurnitureId,
    tool,
    hasSnapshotCompare: Boolean(snapshotCompare)
  }

  // 动态场景包围盒（覆盖顶点、家具与候选墙，用于 2D 自适应 viewBox 与 3D 轨道/阴影适配）
  const sceneBounds = useMemo(() => {
    let minX = Infinity
    let maxX = -Infinity
    let minY = Infinity
    let maxY = -Infinity

    const expand = (x: number, y: number) => {
      if (!Number.isFinite(x) || !Number.isFinite(y)) return
      if (x < minX) minX = x
      if (x > maxX) maxX = x
      if (y < minY) minY = y
      if (y > maxY) maxY = y
    }

    for (const v of scene.vertices) {
      expand(v.xMm, v.yMm)
    }
    for (const f of scene.furnitureBoxes) {
      const hw = Math.max(f.sizeMm[0], f.sizeMm[1]) / 2
      expand(f.positionMm[0] - hw, f.positionMm[1] - hw)
      expand(f.positionMm[0] + hw, f.positionMm[1] + hw)
    }
    for (const p of proposals) {
      if (p.status !== 'pending') continue
      expand(p.sourceSegment[0][0], p.sourceSegment[0][1])
      expand(p.sourceSegment[1][0], p.sourceSegment[1][1])
    }

    if (!Number.isFinite(minX) || !Number.isFinite(minY)) {
      minX = 0
      maxX = 6400
      minY = 0
      maxY = 5200
    }

    const rawW = Math.max(2000, maxX - minX)
    const rawH = Math.max(2000, maxY - minY)
    const centerX = (minX + maxX) / 2
    const centerY = (minY + maxY) / 2
    return {
      minX: centerX - rawW / 2,
      maxX: centerX + rawW / 2,
      minY: centerY - rawH / 2,
      maxY: centerY + rawH / 2,
      width: rawW,
      height: rawH,
      centerX,
      centerY
    }
  }, [scene.vertices, scene.furnitureBoxes, proposals])

  // 加载已有场景（优先回读多楼层 floorsByLevel / 已保存 sceneRef）或初始化新场景
  useEffect(() => {
    if (!activeStudioNodeId || !activeNode) return
    let cancelled = false
    const wallHeight = Number(activeNode.data?.wallHeight) || 2800
    const sourceAssetId = upstreamPlan?.ref.assetId ?? 'plan_starter'
    const calRev = upstreamPlan?.ref.calibrationRevision ?? 1
    const rawSceneRef = activeNode.data?.sceneRef as Partial<SceneRef> | undefined
    const validSceneRef: SceneRef | null =
      rawSceneRef &&
      typeof rawSceneRef.projectId === 'string' &&
      typeof rawSceneRef.sceneId === 'string' &&
      typeof rawSceneRef.sceneRevision === 'number'
        ? {
            projectId: rawSceneRef.projectId,
            sceneId: rawSceneRef.sceneId,
            sceneRevision: rawSceneRef.sceneRevision
          }
        : null

    const savedNodeMats = cloneSurfaceMaterials(
      activeNode.data?.surfaceMaterials as Partial<StudioSurfaceMaterials> | undefined
    )

    const seedSingleFloor = (floorScene: FloorplanSceneIR, mats: StudioSurfaceMaterials, msg: string) => {
      const lvlId = floorScene.level?.levelId || 'level-1f'
      const elevMm = floorScene.level?.elevationMm ?? 0
      const loadedH = floorScene.walls[0]?.heightMm ?? wallHeight
      const cams = floorScene.cameras.length > 0 ? floorScene.cameras : createDefaultCameras(elevMm)
      const record: FloorRecord = {
        levelId: lvlId,
        label: getLevelLabel(lvlId, elevMm),
        elevationMm: elevMm,
        scene: floorScene,
        cameras: cams,
        surfaceMaterials: cloneSurfaceMaterials(mats),
        undoStack: [],
        openDoorIds: new Set()
      }
      setFloorsMap({ [lvlId]: record })
      setActiveLevelId(lvlId)
      setScene(floorScene)
      setGlobalWallHeightMm(loadedH)
      setWallHeightDraft(String(loadedH))
      setCameras(cams)
      setActiveCameraIdx(0)
      setSurfaceMaterials(cloneSurfaceMaterials(mats))
      setOpenDoorIds(new Set())
      walkRef.current.eyeMm = [1400, 1400, elevMm + 1600]
      setStatusMsg(msg)
    }

    const initStarter = () => {
      const starter = createStarterFloorplanScene(
        validSceneRef?.sceneId ?? sanitizeSceneId(`scene_${activeStudioNodeId}`),
        sourceAssetId,
        calRev,
        wallHeight
      )
      seedSingleFloor(starter, savedNodeMats, '单实例 3D 工作室已就绪（按需渲染，支持多楼层与真实 PBR 材质）')
    }

    setUndoStack([])
    setProposals([])
    setDxfInfo(null)
    setBaselineScene(null)
    setImpactDiffs([])
    setCadPreviewUrl('')
    setCadQaResult(null)
    setSelectedFurnitureId(null)
    setDragFurnPreview(null)
    setSnapshotCompare(null)
    setLastExportPreviews([])
    setOpenDoorIds(new Set())
    setShowAddFloorMenu(false)
    setShowMaterialDrawer(false)
    setCloudError('')
    cloudFetchedRef.current = false
    setCalibPts([])
    calibratedMmPerPxRef.current = null
    ptExportPausedRef.current = false
    setView2d({ zoom: 1, panXMm: 0, panYMm: 0 })
    setErrorMsg('')

    const hydratedFloors = hydrateFloorsFromNodeData(activeNode.data?.floorsByLevel)
    if (hydratedFloors) {
      const requestedId =
        typeof activeNode.data?.activeLevelId === 'string' && hydratedFloors[activeNode.data.activeLevelId]
          ? activeNode.data.activeLevelId
          : hydratedFloors['level-1f']
            ? 'level-1f'
            : Object.keys(hydratedFloors)[0]
      const target = hydratedFloors[requestedId]
      const loadedH = target.scene.walls[0]?.heightMm ?? wallHeight
      setFloorsMap(hydratedFloors)
      setActiveLevelId(requestedId)
      setScene(target.scene)
      setGlobalWallHeightMm(loadedH)
      setWallHeightDraft(String(loadedH))
      setCameras(target.cameras)
      setActiveCameraIdx(0)
      setSurfaceMaterials(cloneSurfaceMaterials(target.surfaceMaterials))
      setOpenDoorIds(new Set(target.openDoorIds))
      walkRef.current.eyeMm = [1400, 1400, target.elevationMm + 1600]
      setStatusMsg(
        `已恢复多楼层工程（共 ${Object.keys(hydratedFloors).length} 层 · 当前 ${target.label} ${formatElevationM(target.elevationMm)}）`
      )
    } else if (validSceneRef && window.workbenchApi && projectSession) {
      window.workbenchApi.workspace
        .readScene(validSceneRef, projectSession)
        .then((loaded) => {
          if (cancelled) return
          if (loaded) {
            seedSingleFloor(loaded, savedNodeMats, `已恢复已保存场景 ${loaded.sceneId}@${loaded.revision}`)
          } else {
            initStarter()
          }
        })
        .catch(() => {
          if (!cancelled) initStarter()
        })
    } else {
      initStarter()
    }

    if (window.workbenchApi) {
      window.workbenchApi.workspace.probeBlender().then((p) => !cancelled && setBlenderProbe(p)).catch(() => {})
      window.workbenchApi.workspace.probeDraftSeal().then((p) => !cancelled && setDraftSealProbe(p)).catch(() => {})
    }

    return () => {
      cancelled = true
      exportLockTokenRef.current += 1
      exportLockRef.current = false
      ptSceneDirtyDuringExportRef.current = false
      cloudApplySeqRef.current += 1
      setExporting(false)
      setRenderingSnapshot(false)
      setExportingBlender(false)
      setExportingCad(false)
      setCloudApplyingKey(null)
    }
  }, [activeStudioNodeId])

  // 当已存在基线场景且发生修订变更时，自动计算双锁定机位的变更对照
  useEffect(() => {
    if (!baselineScene || baselineScene.revision === scene.revision) {
      setImpactDiffs([])
      return
    }
    try {
      const diffs = cameras.map((cam) =>
        computeCameraImpactDiff(baselineScene, scene, cam, STUDIO_RENDER_PROFILE)
      )
      setImpactDiffs(diffs)
    } catch {
      setImpactDiffs([])
    }
  }, [baselineScene, scene, cameras])

  // 加载底图用于 2D 画布与离线识墙（开启 CORS 避免画布污染，并在加载完成后触发 2D 立即重绘）
  useEffect(() => {
    if (!planPreviewUrl) {
      bgImageRef.current = null
      setBgLoadedTick((t) => t + 1)
      return
    }
    let cancelled = false
    const img = new Image()
    img.crossOrigin = 'anonymous'
    img.onload = () => {
      if (cancelled) return
      bgImageRef.current = img
      setBgLoadedTick((t) => t + 1)
    }
    img.src = planPreviewUrl
    return () => {
      cancelled = true
    }
  }, [planPreviewUrl])

  // 将当前锁定机位 / 漫游视角 / 轨道视角同步到 Three.js 相机（自动对齐当前楼层标高 elevationMm）
  const syncThreeCamera = useCallback(() => {
    const cam = cameraRef.current
    if (!cam) return
    const w = mountRef.current?.clientWidth || 540
    const h = mountRef.current?.clientHeight || 420
    const elevM = scene.level.elevationMm / 1000

    if (viewMode === 'locked') {
      const targetCam = cameras[activeCameraIdx] ?? cameras[0]
      if (targetCam) {
        applyCameraSpecToThree(cam, targetCam, STUDIO_RENDER_PROFILE)
        cam.aspect = w / h
        cam.updateProjectionMatrix()
      }
    } else if (viewMode === 'walk') {
      const walkCam = cameraSpecFromWalkState(
        walkRef.current.eyeMm,
        walkRef.current.yawRad,
        walkRef.current.pitchRad,
        'walk-live'
      )
      applyCameraSpecToThree(cam, walkCam, STUDIO_RENDER_PROFILE)
      cam.aspect = w / h
      cam.updateProjectionMatrix()
    } else {
      const { yaw, pitch, dist } = orbitRef.current
      const cx = sceneBounds.centerX / 1000
      const cy = elevM + Math.max(1.0, (scene.walls[0]?.heightMm ?? 2800) / 2200)
      const cz = -sceneBounds.centerY / 1000
      cam.position.set(
        cx + Math.cos(yaw) * Math.cos(pitch) * dist,
        cy + Math.sin(pitch) * dist,
        cz + Math.sin(yaw) * Math.cos(pitch) * dist
      )
      cam.aspect = w / h
      cam.lookAt(cx, cy, cz)
      cam.updateProjectionMatrix()
    }
  }, [activeCameraIdx, cameras, viewMode, sceneBounds, scene.walls, scene.level.elevationMm])

  syncThreeCameraRef.current = syncThreeCamera

  // 按需渲染单帧（支持锁定机位 / 轨道环绕 / 第一人称漫游三种模式）
  const renderOnce = useCallback(() => {
    const renderer = rendererRef.current
    const threeScene = threeSceneRef.current
    const cam = cameraRef.current
    if (!renderer || !threeScene || !cam) return
    syncThreeCamera()
    if (pathTracerRef.current) {
      pathTracerRef.current.updateCamera()
      setPathTraceSamples(0)
      if (!ptExportPausedRef.current) {
        kickPtLoopRef.current()
      }
    } else {
      renderer.render(threeScene, cam)
    }
  }, [syncThreeCamera])

  renderOnceRef.current = renderOnce

  onTextureLoadedRef.current = () => {
    const threeScene = threeSceneRef.current
    const cam = cameraRef.current
    if (pathTracerRef.current && threeScene && cam && !ptExportPausedRef.current) {
      try {
        syncThreeCameraRef.current()
        pathTracerRef.current.setScene(threeScene, cam)
        setPathTraceSamples(0)
        kickPtLoopRef.current()
      } catch {
        renderOnceRef.current()
      }
    } else {
      renderOnceRef.current()
    }
  }

  // 初始化单实例 Three.js 渲染器，并在卸载时彻底释放 GPU 资源
  useEffect(() => {
    if (!activeStudioNodeId || !mountRef.current) return
    const container = mountRef.current
    const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: false })
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
    renderer.setSize(container.clientWidth || 540, container.clientHeight || 420)
    renderer.shadowMap.enabled = true
    renderer.shadowMap.type = THREE.PCFShadowMap
    renderer.setClearColor(0x161b26, 1)
    container.innerHTML = ''
    container.appendChild(renderer.domElement)

    const threeScene = new THREE.Scene()
    const hemiLight = new THREE.HemisphereLight(0xf8fafc, 0x2a2722, 0.82)
    threeScene.add(hemiLight)

    const dirLight = new THREE.DirectionalLight(0xfff4e6, 1.8)
    dirLight.position.set(6, 10, 4)
    dirLight.castShadow = true
    dirLight.shadow.mapSize.set(1024, 1024)
    dirLight.shadow.camera.left = -8
    dirLight.shadow.camera.right = 8
    dirLight.shadow.camera.top = 8
    dirLight.shadow.camera.bottom = -8
    threeScene.add(dirLight)
    threeScene.add(dirLight.target)

    // 室内暖光吸顶灯（夜景模式自动点亮）
    const pt1 = new THREE.PointLight(0xffcf87, 0.35, 11, 1.5)
    pt1.position.set(2.2, 2.45, -2.5)
    const pt2 = new THREE.PointLight(0xffd79e, 0.35, 11, 1.5)
    pt2.position.set(4.8, 2.45, -2.8)
    threeScene.add(pt1, pt2)

    const grid = new THREE.GridHelper(24, 48, 0x334155, 0x1e293b)
    grid.position.set(3.2, -0.15, -2.6)
    threeScene.add(grid)

    const cam = new THREE.PerspectiveCamera(52, (container.clientWidth || 540) / (container.clientHeight || 420), 0.1, 160)

    rendererRef.current = renderer
    threeSceneRef.current = threeScene
    cameraRef.current = cam
    sunLightRef.current = dirLight
    hemiLightRef.current = hemiLight
    nightLightsRef.current = [pt1, pt2]
    gridRef.current = grid

    applyDaylightAndNight(dirLight, hemiLight, [pt1, pt2], renderer, threeScene, sunHour, isNight)

    const handleContextLost = (e: Event) => {
      e.preventDefault()
      setErrorMsg('WebGL 上下文丢失，已保护草稿并暂停导出，重新打开工作室即可恢复。')
    }
    renderer.domElement.addEventListener('webglcontextlost', handleContextLost)

    const handleResize = () => {
      if (!mountRef.current || !rendererRef.current || !cameraRef.current) return
      const w = mountRef.current.clientWidth || 540
      const h = mountRef.current.clientHeight || 420
      rendererRef.current.setSize(w, h)
      cameraRef.current.aspect = w / h
      cameraRef.current.updateProjectionMatrix()
      renderOnceRef.current()
    }
    const handleWindowMouseUp = () => {
      orbitRef.current.dragging = false
      pan2dRef.current.dragging = false
    }
    window.addEventListener('mouseup', handleWindowMouseUp)
    window.addEventListener('resize', handleResize)

    return () => {
      window.removeEventListener('mouseup', handleWindowMouseUp)
      window.removeEventListener('resize', handleResize)
      renderer.domElement.removeEventListener('webglcontextlost', handleContextLost)
      if (ptRafRef.current !== null) {
        cancelAnimationFrame(ptRafRef.current)
        ptRafRef.current = null
      }
      if (pathTracerRef.current) {
        pathTracerRef.current.dispose()
        pathTracerRef.current = null
      }
      threeScene.environment = null
      threeScene.background = null
      if (ptEnvRef.current) {
        ptEnvRef.current.dispose()
        ptEnvRef.current = null
      }
      setPathTraceEnabled(false)
      setPathTraceSamples(0)
      if (meshGroupRef.current) {
        disposeObject3DResources(meshGroupRef.current)
      }
      renderer.dispose()
      rendererRef.current = null
      threeSceneRef.current = null
      cameraRef.current = null
      meshGroupRef.current = null
      sunLightRef.current = null
      hemiLightRef.current = null
      nightLightsRef.current = []
      gridRef.current = null
    }
  }, [activeStudioNodeId])

  // 3D 阴影盒 / 网格 / 夜景灯随场景包围盒与楼层标高动态适配
  useEffect(() => {
    const cxM = sceneBounds.centerX / 1000
    const czM = -sceneBounds.centerY / 1000
    const elevM = scene.level.elevationMm / 1000
    const spanM = Math.max(sceneBounds.width, sceneBounds.height) / 1000
    const halfShadow = Math.max(8, spanM * 0.85)

    if (sunLightRef.current) {
      sunLightRef.current.shadow.camera.left = -halfShadow
      sunLightRef.current.shadow.camera.right = halfShadow
      sunLightRef.current.shadow.camera.top = halfShadow
      sunLightRef.current.shadow.camera.bottom = -halfShadow
      sunLightRef.current.shadow.camera.updateProjectionMatrix()
      sunLightRef.current.target.position.set(cxM, elevM, czM)
      sunLightRef.current.target.updateMatrixWorld()
    }
    if (gridRef.current) {
      gridRef.current.position.set(cxM, elevM - 0.15, czM)
      const gridScale = Math.max(1, spanM / 12)
      gridRef.current.scale.set(gridScale, 1, gridScale)
    }
    if (nightLightsRef.current.length >= 2) {
      const offset = Math.max(1.2, spanM * 0.22)
      nightLightsRef.current[0].position.set(cxM - offset, elevM + 2.45, czM)
      nightLightsRef.current[1].position.set(cxM + offset, elevM + 2.45, czM)
    }
  }, [sceneBounds, scene.level.elevationMm])

  // 日照时段 & 夜景暖光实时联动（不依赖 renderOnce，避免切换机位重复触发）
  useEffect(() => {
    if (!sunLightRef.current || !hemiLightRef.current || !rendererRef.current || !threeSceneRef.current) return
    const threeScene = threeSceneRef.current
    applyDaylightAndNight(
      sunLightRef.current,
      hemiLightRef.current,
      nightLightsRef.current,
      rendererRef.current,
      threeScene,
      sunHour,
      isNight,
      scene.level.elevationMm / 1000
    )
    if (pathTracerRef.current) {
      const oldEnv = ptEnvRef.current
      const nextEnv = new GradientEquirectTexture(256)
      if (isNight) {
        nextEnv.topColor.set(0x10182b)
        nextEnv.bottomColor.set(0x1d1610)
      } else {
        const daylightFactor = Math.max(0.25, Math.min(1, 1 - Math.abs(sunHour - 12.5) / 8))
        nextEnv.topColor.set(daylightFactor > 0.6 ? 0xdbeafe : 0xfde68a)
        nextEnv.bottomColor.set(0xebe3d5)
      }
      nextEnv.update()
      threeScene.environment = nextEnv
      threeScene.background = nextEnv
      ptEnvRef.current = nextEnv
      if (oldEnv) {
        oldEnv.dispose()
      }
      pathTracerRef.current.updateEnvironment()
      pathTracerRef.current.updateLights()
      setPathTraceSamples(0)
      kickPtLoopRef.current()
    } else {
      renderOnceRef.current()
    }
  }, [sunHour, isNight, scene.level.elevationMm])

  // GPU 实时物理路径追踪（three-gpu-pathtracer + three-mesh-bvh）：支持渐进收敛 0→96 SPP，收敛后自动停帧零空转
  useEffect(() => {
    const renderer = rendererRef.current
    const threeScene = threeSceneRef.current
    const cam = cameraRef.current
    if (!renderer || !threeScene || !cam) return

    if (!pathTraceEnabled) {
      if (ptRafRef.current !== null) {
        cancelAnimationFrame(ptRafRef.current)
        ptRafRef.current = null
      }
      if (pathTracerRef.current) {
        pathTracerRef.current.dispose()
        pathTracerRef.current = null
      }
      threeScene.environment = null
      threeScene.background = new THREE.Color(isNightRef.current ? 0x0b0e17 : 0x161b26)
      if (ptEnvRef.current) {
        ptEnvRef.current.dispose()
        ptEnvRef.current = null
      }
      if (gridRef.current) gridRef.current.visible = true
      if (sunLightRef.current && hemiLightRef.current) {
        applyDaylightAndNight(
          sunLightRef.current,
          hemiLightRef.current,
          nightLightsRef.current,
          renderer,
          threeScene,
          sunHourRef.current,
          isNightRef.current,
          sceneElevationMmRef.current / 1000
        )
      }
      setPathTraceSamples(0)
      renderOnceRef.current()
      return
    }

    let cancelled = false
    try {
      if (gridRef.current) gridRef.current.visible = false
      const env = new GradientEquirectTexture(256)
      if (isNightRef.current) {
        env.topColor.set(0x10182b)
        env.bottomColor.set(0x1d1610)
      } else {
        const daylightFactor = Math.max(0.25, Math.min(1, 1 - Math.abs(sunHourRef.current - 12.5) / 8))
        env.topColor.set(daylightFactor > 0.6 ? 0xdbeafe : 0xfde68a)
        env.bottomColor.set(0xebe3d5)
      }
      env.update()
      ptEnvRef.current = env
      threeScene.environment = env
      threeScene.background = env

      const pt = new WebGLPathTracer(renderer)
      pt.bounces = 3
      pt.filterGlossyFactor = 0.5
      pt.renderScale = 0.75
      pt.multipleImportanceSampling = true
      pt.tiles.set(2, 2)
      pt.setScene(threeScene, cam)
      pathTracerRef.current = pt
      setPathTraceSamples(0)
      setStatusMsg('已启用 GPU 实时路径追踪（three-gpu-pathtracer · 目标 96 SPP 渐进降噪，拖动视角自动重采样）')

      const MAX_SPP = 96
      let lastReported = -1

      const loop = () => {
        if (cancelled || !pathTracerRef.current) {
          ptRafRef.current = null
          return
        }
        try {
          pathTracerRef.current.renderSample()
          const spp = Math.floor(pathTracerRef.current.samples)
          if (spp !== lastReported) {
            lastReported = spp
            setPathTraceSamples(spp)
          }
          if (spp < MAX_SPP) {
            ptRafRef.current = requestAnimationFrame(loop)
          } else {
            ptRafRef.current = null
          }
        } catch (err) {
          ptRafRef.current = null
          setPathTraceEnabled(false)
          setErrorMsg(`GPU 实时光追已自动回退至光栅渲染：${err instanceof Error ? err.message : String(err)}`)
        }
      }

      kickPtLoopRef.current = () => {
        if (cancelled || !pathTracerRef.current || ptExportPausedRef.current) return
        if (ptRafRef.current === null) {
          lastReported = -1
          ptRafRef.current = requestAnimationFrame(loop)
        }
      }
      kickPtLoopRef.current()
    } catch (err) {
      setPathTraceEnabled(false)
      setErrorMsg(`当前显卡不支持 WebGL2 浮点光追，已保持标准 3D 渲染：${err instanceof Error ? err.message : String(err)}`)
    }

    return () => {
      cancelled = true
      kickPtLoopRef.current = () => {}
      if (ptRafRef.current !== null) {
        cancelAnimationFrame(ptRafRef.current)
        ptRafRef.current = null
      }
      if (pathTracerRef.current) {
        pathTracerRef.current.dispose()
        pathTracerRef.current = null
      }
      if (threeSceneRef.current) {
        threeSceneRef.current.environment = null
        threeSceneRef.current.background = new THREE.Color(isNightRef.current ? 0x0b0e17 : 0x161b26)
      }
      if (ptEnvRef.current) {
        ptEnvRef.current.dispose()
        ptEnvRef.current = null
      }
      if (gridRef.current) gridRef.current.visible = true
    }
  }, [pathTraceEnabled])

  const shortcutHandlersRef = useRef<{
    undo: () => void
    rotate: (deltaDeg: number) => void
    del: () => void
  }>({ undo: () => {}, rotate: () => {}, del: () => {} })

  // 第一人称漫游 WASD / 方向键移动 + Q/E 调高 + 选中家具 R 旋转 / Delete 删除 / Ctrl+Z 撤销 / 捕获阶段 Esc 分层取消
  useEffect(() => {
    if (!activeStudioNodeId) return
    const handleKeyDown = (e: KeyboardEvent) => {
      const st = useWorkbenchStore.getState()
      if (st.inpaintModal.open || st.compareLightbox.open || st.sopModalOpen || st.deliveryModalOpen || st.moodboardModalOpen) return

      const target = e.target as HTMLElement | null
      const isNonTextInput =
        target instanceof HTMLInputElement &&
        (target.type === 'range' || target.type === 'checkbox' || target.type === 'button')
      const inEditable = Boolean(
        target &&
          !isNonTextInput &&
          (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT')
      )

      if (e.key === 'Escape') {
        if (inEditable && target) {
          if (target === wallHeightInputRef.current) {
            skipWallHeightCommitRef.current = true
            setWallHeightDraft(String(globalWallHeightMmRef.current))
          }
          target.blur()
          e.preventDefault()
          e.stopImmediatePropagation()
          return
        }
        const esc = escapeStateRef.current
        if (esc.showAddFloorMenu) {
          setShowAddFloorMenu(false)
          e.preventDefault()
          e.stopImmediatePropagation()
          return
        }
        if (esc.showMaterialDrawer) {
          setShowMaterialDrawer(false)
          e.preventDefault()
          e.stopImmediatePropagation()
          return
        }
        if (
          esc.drawStartMm ||
          esc.calibCount > 0 ||
          esc.selectedFurnitureId ||
          esc.tool !== 'select' ||
          esc.hasSnapshotCompare
        ) {
          setDrawStartMm(null)
          setCalibPts([])
          setSelectedFurnitureId(null)
          setTool('select')
          setSnapshotCompare(null)
          e.preventDefault()
          e.stopImmediatePropagation()
          return
        }
        e.preventDefault()
        e.stopImmediatePropagation()
        closeWithPersistRef.current()
        return
      }

      if (inEditable) return

      const key = e.key.toLowerCase()
      if ((e.ctrlKey || e.metaKey) && key === 'z' && !e.shiftKey) {
        e.preventDefault()
        shortcutHandlersRef.current.undo()
        return
      }

      if (selectedFurnitureId && !e.ctrlKey && !e.metaKey && !e.altKey) {
        if (key === 'r') {
          e.preventDefault()
          shortcutHandlersRef.current.rotate(e.shiftKey ? 15 : 90)
          return
        }
        if (e.key === 'Delete' || e.key === 'Backspace') {
          e.preventDefault()
          shortcutHandlersRef.current.del()
          return
        }
      }

      if (viewMode === 'walk') {
        const step = e.shiftKey ? 350 : 180
        const { yawRad, eyeMm } = walkRef.current
        const baseElev = sceneElevationMmRef.current
        const fx = Math.cos(yawRad)
        const fy = Math.sin(yawRad)
        const rx = Math.sin(yawRad)
        const ry = -Math.cos(yawRad)
        let moved = false
        if (key === 'w' || e.key === 'ArrowUp') {
          eyeMm[0] += fx * step
          eyeMm[1] += fy * step
          moved = true
        } else if (key === 's' || e.key === 'ArrowDown') {
          eyeMm[0] -= fx * step
          eyeMm[1] -= fy * step
          moved = true
        } else if (key === 'd' || e.key === 'ArrowRight') {
          eyeMm[0] += rx * step
          eyeMm[1] += ry * step
          moved = true
        } else if (key === 'a' || e.key === 'ArrowLeft') {
          eyeMm[0] -= rx * step
          eyeMm[1] -= ry * step
          moved = true
        } else if (key === 'e') {
          eyeMm[2] = Math.min(baseElev + 2400, eyeMm[2] + 100)
          moved = true
        } else if (key === 'q') {
          eyeMm[2] = Math.max(baseElev + 900, eyeMm[2] - 100)
          moved = true
        }
        if (moved) {
          e.preventDefault()
          renderOnceRef.current()
          setWalkTick((t) => t + 1)
        }
      }
    }
    window.addEventListener('keydown', handleKeyDown, true)
    return () => window.removeEventListener('keydown', handleKeyDown, true)
  }, [activeStudioNodeId, viewMode, selectedFurnitureId, closeStudio3D])

  // 点击外部关闭“添加楼层”下拉菜单
  useEffect(() => {
    if (!showAddFloorMenu) return
    const handleOutside = (e: MouseEvent) => {
      if (addFloorMenuRef.current && !addFloorMenuRef.current.contains(e.target as Node)) {
        setShowAddFloorMenu(false)
      }
    }
    window.addEventListener('mousedown', handleOutside)
    return () => window.removeEventListener('mousedown', handleOutside)
  }, [showAddFloorMenu])

  // 云端真实 PBR 贴图检索（ambientCG / Poly Haven）
  const runCloudTextureSearch = useCallback(async (queryText: string, source: OpenAssetSource) => {
    if (!window.workbenchApi?.workspace?.searchOpenAssetLibrary) {
      setCloudError('云端贴图检索需在 Electron 桌面端运行')
      return
    }
    setCloudLoading(true)
    setCloudError('')
    try {
      const res = await window.workbenchApi.workspace.searchOpenAssetLibrary({
        query: queryText.trim() || 'marble',
        source,
        limit: 12
      })
      setCloudItems(res.items)
      if (res.errors?.length && res.items.length === 0) {
        setCloudError(res.errors.join('；'))
      }
    } catch (err) {
      setCloudError(err instanceof Error ? err.message : String(err))
    } finally {
      setCloudLoading(false)
    }
  }, [])

  // 首次打开“云端真实贴图”页签时自动加载默认材质列表
  useEffect(() => {
    if (showMaterialDrawer && materialTab === 'cloud' && !cloudFetchedRef.current) {
      cloudFetchedRef.current = true
      void runCloudTextureSearch(cloudQuery, cloudSource)
    }
  }, [showMaterialDrawer, materialTab, cloudQuery, cloudSource, runCloudTextureSearch])

  // 当 FloorplanSceneIR / 选中家具 / 门扇开关态 / PBR 材质变更时，重新编译确定性几何并刷新单帧（彻底释放旧 GPU 纹理）
  useEffect(() => {
    const threeScene = threeSceneRef.current
    if (!threeScene) return
    if (meshGroupRef.current) {
      threeScene.remove(meshGroupRef.current)
      disposeObject3DResources(meshGroupRef.current)
      meshGroupRef.current = null
    }

    try {
      const compiled = compileFloorplanScene(scene)
      const group = buildThreeSceneFromCompiled(compiled, scene, {
        selectedFurnitureId,
        openDoorIds,
        surfaceMaterials,
        onTextureLoaded: () => onTextureLoadedRef.current()
      })
      threeScene.add(group)
      meshGroupRef.current = group
      setErrorMsg('')
      if (pathTracerRef.current && cameraRef.current && !ptExportPausedRef.current) {
        try {
          syncThreeCameraRef.current()
          pathTracerRef.current.setScene(threeScene, cameraRef.current)
          setPathTraceSamples(0)
          kickPtLoopRef.current()
        } catch {
          setPathTraceEnabled(false)
        }
      } else if (ptExportPausedRef.current) {
        if (pathTracerRef.current) {
          ptSceneDirtyDuringExportRef.current = true
        }
      } else {
        renderOnceRef.current()
      }
    } catch (err) {
      setErrorMsg(`几何编译校验失败：${err instanceof Error ? err.message : String(err)}`)
    }
  }, [scene, selectedFurnitureId, openDoorIds, surfaceMaterials])

  useEffect(() => {
    renderOnce()
  }, [activeCameraIdx, viewMode, renderOnce])

  // 2D 画布自适应坐标映射（基于动态 sceneBounds + view2d 缩放平移）
  const compute2DTransform = useCallback(
    (W: number, H: number) => {
      const pad = 42
      const baseScale = Math.min(
        (W - pad * 2) / Math.max(1000, sceneBounds.width),
        (H - pad * 2) / Math.max(1000, sceneBounds.height)
      )
      const scale = Math.max(0.002, baseScale * view2d.zoom)
      const cxPx = W / 2
      const cyPx = H / 2
      const toPx = (xMm: number, yMm: number): [number, number] => [
        cxPx + (xMm - sceneBounds.centerX + view2d.panXMm) * scale,
        cyPx - (yMm - sceneBounds.centerY + view2d.panYMm) * scale
      ]
      const fromPx = (px: number, py: number): [number, number] => [
        (px - cxPx) / scale + sceneBounds.centerX - view2d.panXMm,
        (cyPx - py) / scale + sceneBounds.centerY - view2d.panYMm
      ]
      return { pad, scale, toPx, fromPx }
    },
    [sceneBounds, view2d]
  )

  // 2D 底图世界尺寸（按 sceneBounds 与自然宽高比对齐，供缩放平移联动及两点标定共用）
  const getUnderlayWorldSize = useCallback(() => {
    const img = bgImageRef.current
    const baseW = Math.max(2000, sceneBounds.width)
    const baseH = Math.max(2000, sceneBounds.height)
    if (img && img.naturalWidth > 0 && img.naturalHeight > 0) {
      const aspect = img.naturalWidth / img.naturalHeight
      if (baseW / baseH > aspect) {
        return { widthMm: baseH * aspect, heightMm: baseH }
      }
      return { widthMm: baseW, heightMm: baseW / aspect }
    }
    return { widthMm: baseW, heightMm: baseH }
  }, [sceneBounds])

  // 绘制 2D 平面图编辑器
  useEffect(() => {
    const canvas = canvas2dRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    const W = canvas.width
    const H = canvas.height
    ctx.clearRect(0, 0, W, H)
    ctx.fillStyle = '#0b0e14'
    ctx.fillRect(0, 0, W, H)

    const { scale, toPx, fromPx } = compute2DTransform(W, H)

    if (bgImageRef.current) {
      const { widthMm: underlayWidthMm, heightMm: underlayHeightMm } = getUnderlayWorldSize()
      const [x0, y0] = toPx(0, 0)
      const [x1, y1] = toPx(underlayWidthMm, underlayHeightMm)
      ctx.globalAlpha = 0.28
      ctx.drawImage(
        bgImageRef.current,
        Math.min(x0, x1),
        Math.min(y0, y1),
        Math.abs(x1 - x0),
        Math.abs(y1 - y0)
      )
      ctx.globalAlpha = 1
    }

    // 自适应网格线（根据当前可见世界范围动态生成）
    const [visMinX, visMaxY] = fromPx(0, 0)
    const [visMaxX, visMinY] = fromPx(W, H)
    const visSpan = Math.max(visMaxX - visMinX, visMaxY - visMinY)
    const gridStep = visSpan > 30000 ? 5000 : visSpan > 15000 ? 2000 : 1000
    const startX = Math.floor(visMinX / gridStep) * gridStep
    const endX = Math.ceil(visMaxX / gridStep) * gridStep
    const startY = Math.floor(visMinY / gridStep) * gridStep
    const endY = Math.ceil(visMaxY / gridStep) * gridStep

    ctx.strokeStyle = 'rgba(148,163,184,0.08)'
    ctx.lineWidth = 1
    for (let x = startX; x <= endX; x += gridStep) {
      const [px] = toPx(x, 0)
      ctx.beginPath()
      ctx.moveTo(px, 0)
      ctx.lineTo(px, H)
      ctx.stroke()
    }
    for (let y = startY; y <= endY; y += gridStep) {
      const [, py] = toPx(0, y)
      ctx.beginPath()
      ctx.moveTo(0, py)
      ctx.lineTo(W, py)
      ctx.stroke()
    }

    const vMap = new Map(scene.vertices.map((v) => [v.vertexId, v]))

    // 离线墙体候选预览
    for (const p of proposals) {
      if (p.status !== 'pending') continue
      const [x1, y1] = toPx(p.sourceSegment[0][0], p.sourceSegment[0][1])
      const [x2, y2] = toPx(p.sourceSegment[1][0], p.sourceSegment[1][1])
      ctx.strokeStyle = p.confidence === 'high' ? '#fbbf24' : 'rgba(251,191,36,0.35)'
      ctx.lineWidth = p.confidence === 'high' ? 4 : 2
      ctx.setLineDash([6, 4])
      ctx.beginPath()
      ctx.moveTo(x1, y1)
      ctx.lineTo(x2, y2)
      ctx.stroke()
      ctx.setLineDash([])
    }

    // 已确认墙体
    for (const wall of scene.walls) {
      const a = vMap.get(wall.startVertexId)
      const b = vMap.get(wall.endVertexId)
      if (!a || !b) continue
      const [x1, y1] = toPx(a.xMm, a.yMm)
      const [x2, y2] = toPx(b.xMm, b.yMm)
      ctx.strokeStyle = '#cbd5e1'
      ctx.lineWidth = Math.max(4, wall.thicknessMm * scale)
      ctx.lineCap = 'square'
      ctx.beginPath()
      ctx.moveTo(x1, y1)
      ctx.lineTo(x2, y2)
      ctx.stroke()
    }

    // 门窗洞口
    for (const op of scene.openings) {
      const wall = scene.walls.find((w) => w.wallId === op.wallId)
      if (!wall) continue
      const a = vMap.get(wall.startVertexId)
      const b = vMap.get(wall.endVertexId)
      if (!a || !b) continue
      const len = Math.hypot(b.xMm - a.xMm, b.yMm - a.yMm) || 1
      const ux = (b.xMm - a.xMm) / len
      const uy = (b.yMm - a.yMm) / len
      const [x1, y1] = toPx(a.xMm + ux * op.startMm, a.yMm + uy * op.startMm)
      const [x2, y2] = toPx(a.xMm + ux * op.endMm, a.yMm + uy * op.endMm)
      ctx.strokeStyle = op.kind === 'window' ? '#38bdf8' : '#f59e0b'
      ctx.lineWidth = 6
      ctx.beginPath()
      ctx.moveTo(x1, y1)
      ctx.lineTo(x2, y2)
      ctx.stroke()
    }

    // 家具 Box（支持轻量拖拽预览坐标、旋转绘制与选中态暖金高亮）
    for (const box of scene.furnitureBoxes) {
      const drawX =
        dragFurnPreview && dragFurnPreview.furnitureId === box.furnitureId
          ? dragFurnPreview.xMm
          : box.positionMm[0]
      const drawY =
        dragFurnPreview && dragFurnPreview.furnitureId === box.furnitureId
          ? dragFurnPreview.yMm
          : box.positionMm[1]
      const [cx, cy] = toPx(drawX, drawY)
      const bw = box.sizeMm[0] * scale
      const bh = box.sizeMm[1] * scale
      const yawDeg = quaternionToYawDeg(box.orientationXyzw)
      const isSel = box.furnitureId === selectedFurnitureId

      ctx.save()
      ctx.translate(cx, cy)
      ctx.rotate((-yawDeg * Math.PI) / 180)
      ctx.fillStyle = isSel ? 'rgba(212, 180, 131, 0.34)' : 'rgba(96, 165, 250, 0.24)'
      ctx.strokeStyle = isSel ? '#d4b483' : '#60a5fa'
      ctx.lineWidth = isSel ? 2.2 : 1.5
      ctx.fillRect(-bw / 2, -bh / 2, bw, bh)
      ctx.strokeRect(-bw / 2, -bh / 2, bw, bh)
      // 朝向基准线（前缘提示）
      ctx.strokeStyle = isSel ? '#fde68a' : 'rgba(186, 230, 253, 0.65)'
      ctx.lineWidth = 1.5
      ctx.beginPath()
      ctx.moveTo(-bw * 0.3, bh / 2 - 2)
      ctx.lineTo(bw * 0.3, bh / 2 - 2)
      ctx.stroke()
      ctx.restore()

      ctx.fillStyle = isSel ? '#fef3c7' : '#e0f2fe'
      ctx.font = '10px system-ui'
      ctx.fillText(box.name, cx - Math.min(bw, 54) / 2 + 2, cy + 3)
    }

    // 第一人称漫游位置指示器
    if (viewMode === 'walk') {
      const [wx, wy] = toPx(walkRef.current.eyeMm[0], walkRef.current.eyeMm[1])
      const yaw = walkRef.current.yawRad
      ctx.fillStyle = '#34d399'
      ctx.beginPath()
      ctx.arc(wx, wy, 5.5, 0, Math.PI * 2)
      ctx.fill()
      ctx.strokeStyle = '#34d399'
      ctx.lineWidth = 2
      ctx.beginPath()
      ctx.moveTo(wx, wy)
      ctx.lineTo(wx + Math.cos(yaw) * 18, wy - Math.sin(yaw) * 18)
      ctx.stroke()
    }

    // 锁定机位标记
    cameras.forEach((cam, idx) => {
      const [cx, cy] = toPx(cam.positionMm[0], cam.positionMm[1])
      ctx.fillStyle = viewMode === 'locked' && idx === activeCameraIdx ? '#f43f5e' : '#94a3b8'
      ctx.beginPath()
      ctx.arc(cx, cy, 5, 0, Math.PI * 2)
      ctx.fill()
      ctx.fillStyle = '#ffffff'
      ctx.font = '10px monospace'
      ctx.fillText(cam.cameraId, cx + 8, cy + 3)
    })

    // 正在绘制的墙起点 / 标定点
    if (drawStartMm) {
      const [sx, sy] = toPx(drawStartMm[0], drawStartMm[1])
      ctx.fillStyle = '#34d399'
      ctx.beginPath()
      ctx.arc(sx, sy, 5, 0, Math.PI * 2)
      ctx.fill()
    }
    for (const pt of calibPts) {
      const [sx, sy] = toPx(pt[0], pt[1])
      ctx.fillStyle = '#fbbf24'
      ctx.beginPath()
      ctx.arc(sx, sy, 5, 0, Math.PI * 2)
      ctx.fill()
    }
  }, [
    scene,
    proposals,
    cameras,
    activeCameraIdx,
    drawStartMm,
    calibPts,
    selectedFurnitureId,
    viewMode,
    compute2DTransform,
    getUnderlayWorldSize,
    dragFurnPreview,
    walkTick,
    bgLoadedTick
  ])

  if (!activeStudioNodeId || !activeNode) return null

  const buildSnapshotFloorsMap = (
    overrides?: Partial<Pick<FloorRecord, 'scene' | 'cameras' | 'surfaceMaterials' | 'undoStack' | 'openDoorIds'>>
  ): Record<string, FloorRecord> => {
    const activeScene = overrides?.scene ?? scene
    const activeCams = overrides?.cameras ?? cameras
    const activeMats = overrides?.surfaceMaterials ?? surfaceMaterials
    const activeUndo = overrides?.undoStack ?? undoStack
    const activeDoors = overrides?.openDoorIds ?? openDoorIds
    const currentRecord: FloorRecord = {
      levelId: activeLevelId,
      label: floorsMap[activeLevelId]?.label ?? getLevelLabel(activeLevelId, activeScene.level.elevationMm),
      elevationMm: activeScene.level.elevationMm,
      scene: activeScene,
      cameras: activeCams,
      surfaceMaterials: cloneSurfaceMaterials(activeMats),
      undoStack: activeUndo,
      openDoorIds: new Set(activeDoors)
    }
    return { ...floorsMap, [activeLevelId]: currentRecord }
  }

  const persistFloorsToNode = (
    map: Record<string, FloorRecord>,
    targetLevelId: string,
    targetScene: FloorplanSceneIR,
    targetMats: StudioSurfaceMaterials
  ) => {
    updateNodeData(activeStudioNodeId, {
      floorsByLevel: serializeFloorsForNodeData(map),
      activeLevelId: targetLevelId,
      surfaceMaterials: cloneSurfaceMaterials(targetMats),
      wallHeight: targetScene.walls[0]?.heightMm ?? globalWallHeightMm,
      boxes: targetScene.furnitureBoxes.map((f) => f.name)
    })
  }

  const handleCloseStudio3D = () => {
    const latestMap = buildSnapshotFloorsMap()
    persistFloorsToNode(latestMap, activeLevelId, scene, surfaceMaterials)
    closeStudio3D()
  }
  closeWithPersistRef.current = handleCloseStudio3D

  // 多楼层切换（保存离场楼层状态 -> 载入目标楼层 -> 持久化至节点 -> 自动刷新 3D 与 GPU 光追）
  const handleSwitchFloor = (targetLevelId: string) => {
    if (exportLockRef.current) {
      pushToast?.({
        kind: 'warning',
        title: '导出进行中',
        detail: '请等待当前楼层导出/渲染完成后再切换或新增楼层'
      })
      return
    }
    setShowAddFloorMenu(false)
    if (targetLevelId === activeLevelId) return
    const snapshotMap = buildSnapshotFloorsMap()
    const target = snapshotMap[targetLevelId]
    if (!target) return

    cloudApplySeqRef.current += 1
    setCloudApplyingKey(null)

    const targetCams =
      target.cameras.length > 0 ? target.cameras : createDefaultCameras(target.elevationMm)
    const targetMats = cloneSurfaceMaterials(target.surfaceMaterials)
    const targetH = target.scene.walls[0]?.heightMm ?? 2800

    setFloorsMap(snapshotMap)
    setActiveLevelId(targetLevelId)
    setScene(target.scene)
    setCameras(targetCams)
    setActiveCameraIdx(0)
    setSurfaceMaterials(targetMats)
    setUndoStack(target.undoStack)
    setOpenDoorIds(new Set(target.openDoorIds))
    setGlobalWallHeightMm(targetH)
    setWallHeightDraft(String(targetH))
    setSelectedFurnitureId(null)
    setDrawStartMm(null)
    setDragFurnPreview(null)
    setProposals([])
    setBaselineScene(null)
    setImpactDiffs([])
    walkRef.current.eyeMm = [
      walkRef.current.eyeMm[0],
      walkRef.current.eyeMm[1],
      target.elevationMm + 1600
    ]
    persistFloorsToNode(snapshotMap, targetLevelId, target.scene, targetMats)
    setStatusMsg(
      `已切换至 ${target.label}（标高 ${formatElevationM(target.elevationMm)} · ${target.scene.walls.length} 墙 · ${target.scene.furnitureBoxes.length} 家具）`
    )
  }

  // 新增别墅楼层（1F/2F/3F/B1/B2）：支持“复制当前层墙体轮廓”或“新建空白标准层”
  const handleCreateFloor = (spec: VillaLevelSpec) => {
    if (exportLockRef.current) {
      pushToast?.({
        kind: 'warning',
        title: '导出进行中',
        detail: '请等待当前楼层导出/渲染完成后再切换或新增楼层'
      })
      return
    }
    if (floorsMap[spec.levelId]) {
      handleSwitchFloor(spec.levelId)
      return
    }
    cloudApplySeqRef.current += 1
    setCloudApplyingKey(null)
    const snapshotMap = buildSnapshotFloorsMap()
    const deltaElevMm = spec.elevationMm - scene.level.elevationMm
    const baseId = scene.sceneId.replace(/_(b2|b1|1f|2f|3f)$/i, '')
    const newSceneId = sanitizeSceneId(`${baseId}_${spec.shortCode.toLowerCase()}`)

    let newScene: FloorplanSceneIR
    if (floorCreateMode === 'clone-walls') {
      const shiftedCams = cameras.map((cam) => ({
        ...cam,
        positionMm: [cam.positionMm[0], cam.positionMm[1], cam.positionMm[2] + deltaElevMm] as Vec3
      }))
      newScene = {
        ...scene,
        sceneId: newSceneId,
        revision: 1,
        level: { levelId: spec.levelId, elevationMm: spec.elevationMm },
        vertices: scene.vertices.map((v) => ({ ...v })),
        walls: scene.walls.map((w) => ({ ...w })),
        openings: scene.openings.map((o) => ({ ...o })),
        furnitureBoxes: [],
        cameras: shiftedCams.length > 0 ? shiftedCams : createDefaultCameras(spec.elevationMm)
      }
    } else {
      newScene = createBlankFloorScene(
        newSceneId,
        scene.source.assetId,
        scene.source.calibrationRevision,
        { levelId: spec.levelId, elevationMm: spec.elevationMm },
        spec.defaultWallHeightMm
      )
    }

    const inheritedMats = cloneSurfaceMaterials(surfaceMaterials)
    const newCams =
      newScene.cameras.length > 0 ? newScene.cameras : createDefaultCameras(spec.elevationMm)
    const newRecord: FloorRecord = {
      levelId: spec.levelId,
      label: spec.label,
      elevationMm: spec.elevationMm,
      scene: newScene,
      cameras: newCams,
      surfaceMaterials: inheritedMats,
      undoStack: [],
      openDoorIds: new Set()
    }
    const nextMap = { ...snapshotMap, [spec.levelId]: newRecord }
    const nextH = newScene.walls[0]?.heightMm ?? spec.defaultWallHeightMm

    setFloorsMap(nextMap)
    setActiveLevelId(spec.levelId)
    setScene(newScene)
    setCameras(newCams)
    setActiveCameraIdx(0)
    setSurfaceMaterials(inheritedMats)
    setUndoStack([])
    setOpenDoorIds(new Set())
    setGlobalWallHeightMm(nextH)
    setWallHeightDraft(String(nextH))
    setSelectedFurnitureId(null)
    setDrawStartMm(null)
    setDragFurnPreview(null)
    setProposals([])
    setBaselineScene(null)
    setImpactDiffs([])
    setShowAddFloorMenu(false)
    walkRef.current.eyeMm = [1400, 1400, spec.elevationMm + 1600]
    persistFloorsToNode(nextMap, spec.levelId, newScene, inheritedMats)

    const modeDesc = floorCreateMode === 'clone-walls' ? '已复制当前层墙体与门窗轮廓' : '已新建空白标准层'
    setStatusMsg(`已添加 ${spec.label} (${formatElevationM(spec.elevationMm)}) · ${modeDesc}`)
    pushToast({
      kind: 'success',
      title: `已新增楼层：${spec.label} (${formatElevationM(spec.elevationMm)})`,
      detail: modeDesc
    })
  }

  // 更新当前楼层 PBR 真实材质（立即重绘 3D 并同步触发光追重累积）
  const handleUpdateSurfaceMaterials = (patch: Partial<StudioSurfaceMaterials>, desc: string) => {
    const nextMats = cloneSurfaceMaterials({ ...surfaceMaterials, ...patch })
    setSurfaceMaterials(nextMats)
    const nextMap = buildSnapshotFloorsMap({ surfaceMaterials: nextMats })
    setFloorsMap(nextMap)
    persistFloorsToNode(nextMap, activeLevelId, scene, nextMats)
    setStatusMsg(desc)
  }

  // 将当前 PBR 材质方案一键同步至全部楼层
  const handleSyncMaterialsToAllFloors = () => {
    const baseMap = buildSnapshotFloorsMap()
    const synced: Record<string, FloorRecord> = {}
    for (const [lvlId, rec] of Object.entries(baseMap)) {
      synced[lvlId] = {
        ...rec,
        surfaceMaterials: cloneSurfaceMaterials(surfaceMaterials)
      }
    }
    const floorCount = Object.keys(synced).length
    setFloorsMap(synced)
    persistFloorsToNode(synced, activeLevelId, scene, surfaceMaterials)
    const floorName = surfaceMaterials.customFloorName || getStudioPbrPreset(surfaceMaterials.floorId, 'floor').nameZh
    const wallName = surfaceMaterials.customWallName || getStudioPbrPreset(surfaceMaterials.wallId, 'wall').nameZh
    setStatusMsg(`已将当前 PBR 材质（${floorName} / ${wallName}）同步至全部 ${floorCount} 个楼层`)
    pushToast({
      kind: 'success',
      title: `PBR 材质已同步至全部 ${floorCount} 个楼层`,
      detail: `地面：${floorName} · 墙面：${wallName}`
    })
  }

  // 将 ambientCG / Poly Haven 云端真实贴图直接解析并贴附到 3D 地面或墙面
  const handleApplyCloudTexture = async (item: OpenAssetItem, targetSlot: 'floor' | 'wall') => {
    const reqFloorId = activeLevelId
    const reqNodeId = activeStudioNodeId
    const reqSeq = ++cloudApplySeqRef.current
    const key = `${item.id}:${targetSlot}`
    setCloudApplyingKey(key)
    setCloudError('')
    try {
      const dataUrl = window.workbenchApi?.workspace?.resolveOpenAssetImage
        ? await window.workbenchApi.workspace.resolveOpenAssetImage(item.highResPreviewUrl)
        : item.highResPreviewUrl
      if (
        activeLevelIdRef.current !== reqFloorId ||
        activeStudioNodeIdRef.current !== reqNodeId ||
        cloudApplySeqRef.current !== reqSeq
      ) {
        return
      }
      if (!dataUrl) {
        throw new Error('未能获取云端贴图图像数据')
      }
      if (targetSlot === 'floor') {
        handleUpdateSurfaceMaterials(
          { customFloorDataUrl: dataUrl, customFloorName: item.title },
          `已铺装云端真实地面材质：${item.title} (${item.source})`
        )
      } else {
        handleUpdateSurfaceMaterials(
          { customWallDataUrl: dataUrl, customWallName: item.title },
          `已铺装云端真实墙面材质：${item.title} (${item.source})`
        )
      }
      pushToast({
        kind: 'success',
        title: `已应用云端 CC0 真实贴图到${targetSlot === 'floor' ? '地面' : '墙面'}`,
        detail: `${item.title} (${item.source})`
      })
    } catch (err) {
      if (
        activeLevelIdRef.current !== reqFloorId ||
        activeStudioNodeIdRef.current !== reqNodeId ||
        cloudApplySeqRef.current !== reqSeq
      ) {
        return
      }
      const msg = err instanceof Error ? err.message : '加载云端真实贴图失败'
      setCloudError(msg)
      setErrorMsg(`云端贴图加载失败：${msg}`)
    } finally {
      if (cloudApplySeqRef.current === reqSeq) {
        setCloudApplyingKey(null)
      }
    }
  }

  const sortedFloorRecords = Object.values(floorsMap).sort((a, b) => a.elevationMm - b.elevationMm)
  const activeFloorPreset = getStudioPbrPreset(surfaceMaterials.floorId, 'floor')
  const activeWallPreset = getStudioPbrPreset(surfaceMaterials.wallId, 'wall')
  const activeFurnPreset = getStudioPbrPreset(surfaceMaterials.furnitureId, 'furniture')

  const commitPatch = (op: Parameters<typeof applyScenePatch>[1]['operations'][number], label: string) => {
    try {
      const next = applyScenePatch(scene, {
        schemaVersion: 1,
        baseRevision: scene.revision,
        operations: [op]
      })
      setUndoStack((s) => [...s.slice(-19), scene])
      setScene(next)
      setErrorMsg('')
      setStatusMsg(`${label}（scene@${next.revision}）`)
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err))
    }
  }

  const handleUndo = () => {
    if (undoStack.length === 0) return
    const prev = undoStack[undoStack.length - 1]
    setUndoStack((s) => s.slice(0, -1))
    setScene(prev)
    const h = prev.walls[0]?.heightMm ?? 2800
    setGlobalWallHeightMm(h)
    setWallHeightDraft(String(h))
    setStatusMsg(`已撤销至 scene@${prev.revision}`)
  }

  // Phase 1: 从 60+ 家具库投放家具到当前房间中心（自动贴墙检测 + 对齐当前楼层标高）
  const handleAddCatalogFurniture = (item: FurnitureCatalogItem) => {
    const xs = scene.vertices.map((v) => v.xMm)
    const ys = scene.vertices.map((v) => v.yMm)
    const cx = xs.length ? (Math.min(...xs) + Math.max(...xs)) / 2 : 3000
    const cy = ys.length ? (Math.min(...ys) + Math.max(...ys)) / 2 : 2600
    const offset = (scene.furnitureBoxes.length % 5) * 180
    const rawX = cx - 300 + offset
    const rawY = cy - 200 + offset
    const snapped = wallSnapEnabled
      ? snapFurnitureToWalls(rawX, rawY, [item.widthMm, item.depthMm, item.heightMm], 0, scene)
      : { xMm: rawX, yMm: rawY, snapped: false }
    const rawBox = createFurnitureBoxFromCatalog(item, snapped.xMm, snapped.yMm, 0)
    const box = {
      ...rawBox,
      positionMm: [rawBox.positionMm[0], rawBox.positionMm[1], rawBox.positionMm[2] + scene.level.elevationMm] as Vec3
    }
    commitPatch({ type: 'putFurnitureBox', furnitureBox: box }, `已投放「${item.name}」`)
    setSelectedFurnitureId(box.furnitureId)
    setTool('select')
  }

  const handleRotateSelectedFurniture = (deltaDeg: number) => {
    if (!selectedFurnitureId) return
    const box = scene.furnitureBoxes.find((f) => f.furnitureId === selectedFurnitureId)
    if (!box) return
    const nextYaw = (quaternionToYawDeg(box.orientationXyzw) + deltaDeg + 360) % 360
    const snapped = wallSnapEnabled
      ? snapFurnitureToWalls(box.positionMm[0], box.positionMm[1], box.sizeMm, nextYaw, scene)
      : { xMm: box.positionMm[0], yMm: box.positionMm[1], snapped: false }
    commitPatch(
      {
        type: 'putFurnitureBox',
        furnitureBox: {
          ...box,
          positionMm: [snapped.xMm, snapped.yMm, box.positionMm[2]],
          orientationXyzw: yawDegToQuaternion(nextYaw)
        }
      },
      `已旋转「${box.name}」至 ${Math.round(nextYaw)}°`
    )
  }

  const handleDeleteSelectedFurniture = () => {
    if (!selectedFurnitureId) return
    const box = scene.furnitureBoxes.find((f) => f.furnitureId === selectedFurnitureId)
    if (!box) return
    commitPatch({ type: 'removeFurnitureBox', furnitureId: box.furnitureId }, `已移除「${box.name}」`)
    setSelectedFurnitureId(null)
  }

  shortcutHandlersRef.current = {
    undo: handleUndo,
    rotate: handleRotateSelectedFurniture,
    del: handleDeleteSelectedFurniture
  }

  // Phase 2: 一键将当前第一人称漫游视角保存为 AI 锁定机位
  const handleSaveWalkCamera = () => {
    const camId = `camera-walk-${cameras.length + 1}`
    const newCam = cameraSpecFromWalkState(
      walkRef.current.eyeMm,
      walkRef.current.yawRad,
      walkRef.current.pitchRad,
      camId
    )
    const nextCameras = [...cameras, newCam]
    setCameras(nextCameras)
    setActiveCameraIdx(nextCameras.length - 1)
    setViewMode('locked')
    commitPatch({ type: 'putCamera', camera: newCam }, `已将当前漫游视角锁存为 AI 机位 ${camId}`)
  }

  // Phase 2: 3D 视口点击门扇 Raycast 开关门
  const handle3DClickDoor = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!mountRef.current || !cameraRef.current || !meshGroupRef.current) return
    const rect = mountRef.current.getBoundingClientRect()
    const ndc = new THREE.Vector2(
      ((e.clientX - rect.left) / rect.width) * 2 - 1,
      -((e.clientY - rect.top) / rect.height) * 2 + 1
    )
    const raycaster = new THREE.Raycaster()
    raycaster.setFromCamera(ndc, cameraRef.current)
    const hits = raycaster.intersectObjects(meshGroupRef.current.children, true)
    for (const hit of hits) {
      const doorId = hit.object.userData?.interactiveDoorId as string | undefined
      if (doorId) {
        setOpenDoorIds((prev) => {
          const next = new Set(prev)
          if (next.has(doorId)) next.delete(doorId)
          else next.add(doorId)
          setStatusMsg(`门扇 ${doorId} 已${next.has(doorId) ? '推开 (80°)' : '关闭'}`)
          return next
        })
        return
      }
    }
  }

  const get2DMmFromEvent = (e: React.MouseEvent<HTMLCanvasElement>): [number, number] | null => {
    const canvas = canvas2dRef.current
    if (!canvas) return null
    const rect = canvas.getBoundingClientRect()
    const px = ((e.clientX - rect.left) / rect.width) * canvas.width
    const py = ((e.clientY - rect.top) / rect.height) * canvas.height
    const { fromPx } = compute2DTransform(canvas.width, canvas.height)
    const [rawX, rawY] = fromPx(px, py)
    const xMm = Math.round(rawX / 50) * 50
    const yMm = Math.round(rawY / 50) * 50
    return [xMm, yMm]
  }

  const handleCanvas2DWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
    e.preventDefault()
    const factor = e.deltaY < 0 ? 1.12 : 0.9
    setView2d((prev) => ({
      ...prev,
      zoom: Math.max(0.25, Math.min(6, Number((prev.zoom * factor).toFixed(3))))
    }))
  }

  const handleCanvas2DMouseDown = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (e.button === 1) {
      e.preventDefault()
      pan2dRef.current = { dragging: true, lastX: e.clientX, lastY: e.clientY }
      return
    }
    if (tool !== 'select') return
    const pt = get2DMmFromEvent(e)
    if (!pt) return
    const [xMm, yMm] = pt
    // 命中测试：查找鼠标下的家具 Box
    for (let i = scene.furnitureBoxes.length - 1; i >= 0; i--) {
      const box = scene.furnitureBoxes[i]
      const rad = (-quaternionToYawDeg(box.orientationXyzw) * Math.PI) / 180
      const dx = xMm - box.positionMm[0]
      const dy = yMm - box.positionMm[1]
      const lx = dx * Math.cos(rad) - dy * Math.sin(rad)
      const ly = dx * Math.sin(rad) + dy * Math.cos(rad)
      if (Math.abs(lx) <= box.sizeMm[0] / 2 + 80 && Math.abs(ly) <= box.sizeMm[1] / 2 + 80) {
        setSelectedFurnitureId(box.furnitureId)
        dragFurn2dRef.current = {
          furnitureId: box.furnitureId,
          preDragScene: scene,
          offsetXMm: box.positionMm[0] - xMm,
          offsetYMm: box.positionMm[1] - yMm,
          lastXMm: box.positionMm[0],
          lastYMm: box.positionMm[1],
          moved: false
        }
        return
      }
    }
    setSelectedFurnitureId(null)
  }

  const handleCanvas2DMouseMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (pan2dRef.current.dragging) {
      const canvas = canvas2dRef.current
      if (!canvas) return
      const rect = canvas.getBoundingClientRect()
      const dxPx = ((e.clientX - pan2dRef.current.lastX) / rect.width) * canvas.width
      const dyPx = ((e.clientY - pan2dRef.current.lastY) / rect.height) * canvas.height
      pan2dRef.current.lastX = e.clientX
      pan2dRef.current.lastY = e.clientY
      const { scale } = compute2DTransform(canvas.width, canvas.height)
      setView2d((prev) => ({
        ...prev,
        panXMm: prev.panXMm + dxPx / scale,
        panYMm: prev.panYMm - dyPx / scale
      }))
      return
    }

    const drag = dragFurn2dRef.current
    if (!drag || tool !== 'select') return
    const pt = get2DMmFromEvent(e)
    if (!pt) return
    const box = drag.preDragScene.furnitureBoxes.find((f) => f.furnitureId === drag.furnitureId)
    if (!box) return
    const rawX = pt[0] + drag.offsetXMm
    const rawY = pt[1] + drag.offsetYMm
    const yawDeg = quaternionToYawDeg(box.orientationXyzw)
    const res = wallSnapEnabled
      ? snapFurnitureToWalls(rawX, rawY, box.sizeMm, yawDeg, drag.preDragScene)
      : { xMm: rawX, yMm: rawY, snapped: false }
    if (res.xMm === drag.lastXMm && res.yMm === drag.lastYMm) return
    drag.lastXMm = res.xMm
    drag.lastYMm = res.yMm
    drag.moved = true

    // 轻量更新：仅刷新 2D 拖拽预览与 3D 对应 Group 平移，不触发全量几何重编译与 SHA-256
    setDragFurnPreview({ furnitureId: box.furnitureId, xMm: res.xMm, yMm: res.yMm })
    if (meshGroupRef.current) {
      const targetGroup = meshGroupRef.current.getObjectByName(box.furnitureId)
      if (targetGroup) {
        targetGroup.position.set(res.xMm / 1000, box.positionMm[2] / 1000, -res.yMm / 1000)
        renderOnce()
      }
    }
    if (res.snapped) {
      setStatusMsg(`「${box.name}」已贴墙自动吸附 (${res.xMm}, ${res.yMm})`)
    }
  }

  const handleCanvas2DMouseUp = () => {
    if (pan2dRef.current.dragging) {
      pan2dRef.current.dragging = false
    }
    const drag = dragFurn2dRef.current
    if (!drag) return
    dragFurn2dRef.current = null
    setDragFurnPreview(null)
    if (drag.moved) {
      const origBox = drag.preDragScene.furnitureBoxes.find((f) => f.furnitureId === drag.furnitureId)
      if (origBox) {
        try {
          const next = applyScenePatch(drag.preDragScene, {
            schemaVersion: 1,
            baseRevision: drag.preDragScene.revision,
            operations: [
              {
                type: 'putFurnitureBox',
                furnitureBox: {
                  ...origBox,
                  positionMm: [drag.lastXMm, drag.lastYMm, origBox.positionMm[2]]
                }
              }
            ]
          })
          setUndoStack((s) => [...s.slice(-19), drag.preDragScene])
          setScene(next)
          setErrorMsg('')
          setStatusMsg(`已移动「${origBox.name}」（scene@${next.revision}）`)
        } catch (err) {
          setErrorMsg(err instanceof Error ? err.message : String(err))
        }
      }
    }
  }

  const handleCanvas2DClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const pt = get2DMmFromEvent(e)
    if (!pt) return
    const [xMm, yMm] = pt

    if (tool === 'calibrate') {
      const nextPts: Array<[number, number]> = [...calibPts, [xMm, yMm]]
      if (nextPts.length === 2) {
        const { widthMm: underlayWidthMm, heightMm: underlayHeightMm } = getUnderlayWorldSize()
        const duPx = ((nextPts[1][0] - nextPts[0][0]) / underlayWidthMm) * DETECT_LUMA_W
        const dvPx = ((nextPts[1][1] - nextPts[0][1]) / underlayHeightMm) * DETECT_LUMA_H
        const lumaDistPx = Math.hypot(duPx, dvPx)
        if (lumaDistPx >= 1 && Number.isFinite(calibDistanceMm) && calibDistanceMm > 0) {
          const calibratedMmPerPx = Math.max(2, Math.min(500, calibDistanceMm / lumaDistPx))
          calibratedMmPerPxRef.current = calibratedMmPerPx
          setErrorMsg('')
          setStatusMsg(
            `两点标定已锁定：参考距离 ${calibDistanceMm} mm（比例 ${calibratedMmPerPx.toFixed(1)} mm/px）`
          )
        } else {
          setErrorMsg('两点距离过近，请在平面图上点击两个不同标定点')
        }
        setCalibPts([])
        setTool('select')
      } else {
        setCalibPts(nextPts)
      }
      return
    }

    if (tool === 'drawWall') {
      if (!drawStartMm) {
        setDrawStartMm([xMm, yMm])
        setStatusMsg('已设墙体起点，点击终点完成补墙（自动吸附已有端点）')
      } else {
        const vMap = new Map(scene.vertices.map((v) => [v.vertexId, v]))
        const ops: Parameters<typeof applyScenePatch>[1]['operations'] = []
        const splitWallIds = new Set<string>()

        const resolveEndpoint = (pt: [number, number], suffix: string): string => {
          // 1. 优先吸附已有顶点（L/T 接头端点）
          const snapV = scene.vertices.find((v) => Math.hypot(v.xMm - pt[0], v.yMm - pt[1]) <= 260)
          if (snapV) return snapV.vertexId

          // 2. 若落在已有墙体中段，自动拆墙生成 T 接头共享顶点（无感 T 接头）
          for (const w of scene.walls) {
            if (splitWallIds.has(w.wallId)) continue
            const a = vMap.get(w.startVertexId)
            const b = vMap.get(w.endVertexId)
            if (!a || !b) continue
            const len = Math.hypot(b.xMm - a.xMm, b.yMm - a.yMm)
            if (len < 600) continue
            const ux = (b.xMm - a.xMm) / len
            const uy = (b.yMm - a.yMm) / len
            const proj = (pt[0] - a.xMm) * ux + (pt[1] - a.yMm) * uy
            if (proj <= 260 || proj >= len - 260) continue
            const perp = Math.hypot(pt[0] - (a.xMm + ux * proj), pt[1] - (a.yMm + uy * proj))
            if (perp <= 240) {
              const splitVertexId = `v_t_${Date.now()}_${suffix}`
              const newWallId = `${w.wallId}_s_${suffix}`
              splitWallIds.add(w.wallId)
              ops.push({
                type: 'splitWall',
                wallId: w.wallId,
                vertexId: splitVertexId,
                newWallId,
                atMm: Math.round(proj)
              })
              return splitVertexId
            }
          }

          // 3. 自由空间新建顶点
          const newId = `v_${Date.now()}_${suffix}`
          ops.push({ type: 'putVertex', vertex: { vertexId: newId, xMm: pt[0], yMm: pt[1] } })
          return newId
        }

        const idA = resolveEndpoint(drawStartMm, 'a')
        const idB = resolveEndpoint([xMm, yMm], 'b')
        ops.push({
          type: 'putWall',
          wall: {
            wallId: `w_${Date.now()}`,
            startVertexId: idA,
            endVertexId: idB,
            thicknessMm: 200,
            heightMm: scene.walls[0]?.heightMm ?? 2800
          }
        })
        try {
          const next = applyScenePatch(scene, { schemaVersion: 1, baseRevision: scene.revision, operations: ops })
          setUndoStack((s) => [...s.slice(-19), scene])
          setScene(next)
          setStatusMsg(`已补拉新墙体（scene@${next.revision}）`)
          setErrorMsg('')
        } catch (err) {
          setErrorMsg(err instanceof Error ? err.message : String(err))
        }
        setDrawStartMm(null)
      }
      return
    }

    if (tool === 'eraser') {
      const vMap = new Map(scene.vertices.map((v) => [v.vertexId, v]))
      const hitWall = scene.walls.find((w) => {
        const a = vMap.get(w.startVertexId)
        const b = vMap.get(w.endVertexId)
        if (!a || !b) return false
        const len2 = (b.xMm - a.xMm) ** 2 + (b.yMm - a.yMm) ** 2
        if (len2 === 0) return false
        const t = Math.max(0, Math.min(1, ((xMm - a.xMm) * (b.xMm - a.xMm) + (yMm - a.yMm) * (b.yMm - a.yMm)) / len2))
        const d = Math.hypot(xMm - (a.xMm + t * (b.xMm - a.xMm)), yMm - (a.yMm + t * (b.yMm - a.yMm)))
        return d < 280
      })
      if (hitWall) {
        commitPatch({ type: 'removeWall', wallId: hitWall.wallId, openingPolicy: 'remove' }, `已擦除墙体 ${hitWall.wallId}`)
      }
      return
    }

    if (tool === 'windowStamp' || tool === 'doorStamp') {
      const isDoor = tool === 'doorStamp'
      const vMap = new Map(scene.vertices.map((v) => [v.vertexId, v]))
      const hitWall = scene.walls.find((w) => {
        const a = vMap.get(w.startVertexId)
        const b = vMap.get(w.endVertexId)
        if (!a || !b) return false
        const len = Math.hypot(b.xMm - a.xMm, b.yMm - a.yMm) || 1
        const t = ((xMm - a.xMm) * (b.xMm - a.xMm) + (yMm - a.yMm) * (b.yMm - a.yMm)) / (len * len)
        if (t < 0.05 || t > 0.95) return false
        const d = Math.hypot(xMm - (a.xMm + t * (b.xMm - a.xMm)), yMm - (a.yMm + t * (b.yMm - a.yMm)))
        return d < 320
      })
      if (hitWall) {
        const a = vMap.get(hitWall.startVertexId)!
        const b = vMap.get(hitWall.endVertexId)!
        const len = Math.hypot(b.xMm - a.xMm, b.yMm - a.yMm)
        const margin = Math.max(150, Math.round(hitWall.thicknessMm / 2) + 80)
        const availableWidth = len - margin * 2
        if (availableWidth < 400) {
          setErrorMsg(
            `墙体 ${hitWall.wallId} 净长不足（总长 ${Math.round(len)}mm），无法安全放入${isDoor ? '门' : '窗'}洞口`
          )
          return
        }
        const openingWidth = Math.min(isDoor ? 900 : 1000, Math.floor(availableWidth))
        const proj = ((xMm - a.xMm) * (b.xMm - a.xMm) + (yMm - a.yMm) * (b.yMm - a.yMm)) / len
        const startMm = Math.round(
          Math.max(margin, Math.min(len - margin - openingWidth, proj - openingWidth / 2))
        )
        const endMm = startMm + openingWidth
        const topMm = Math.min(isDoor ? 2150 : 2200, Math.max(1200, hitWall.heightMm - 100))
        const bottomMm = isDoor ? 0 : Math.min(900, Math.max(200, topMm - 800))

        commitPatch(
          {
            type: 'putOpening',
            opening: {
              openingId: `${isDoor ? 'door' : 'win'}_${Date.now()}`,
              wallId: hitWall.wallId,
              kind: isDoor ? 'door' : 'window',
              startMm,
              endMm,
              bottomMm,
              topMm
            }
          },
          `已在 ${hitWall.wallId} 落位新${isDoor ? '门' : '窗'}（宽 ${openingWidth}mm）`
        )
      }
    }
  }

  // 一键离线墙体候选检测
  const handleDetectWalls = () => {
    const w = DETECT_LUMA_W
    const h = DETECT_LUMA_H
    const luma = new Uint8Array(w * h).fill(255)
    if (bgImageRef.current) {
      const tmp = document.createElement('canvas')
      tmp.width = w
      tmp.height = h
      const c = tmp.getContext('2d')!
      c.drawImage(bgImageRef.current, 0, 0, w, h)
      const data = c.getImageData(0, 0, w, h).data
      for (let i = 0; i < w * h; i++) {
        luma[i] = Math.round(0.299 * data[i * 4] + 0.587 * data[i * 4 + 1] + 0.114 * data[i * 4 + 2])
      }
    } else {
      // 无外部底图时用合成平面轮廓演示离线检测
      for (let x = 20; x < 140; x++) {
        for (let t = 0; t < 4; t++) {
          luma[(20 + t) * w + x] = 20
          luma[(96 + t) * w + x] = 20
        }
      }
      for (let y = 20; y < 100; y++) {
        for (let t = 0; t < 4; t++) {
          luma[y * w + (20 + t)] = 20
          luma[y * w + (136 + t)] = 20
        }
      }
    }

    const mmPerPx = calibratedMmPerPxRef.current ?? 40
    const found = detectWallProposalsFromLuma(luma, w, h, scene.source.assetId, {
      revision: scene.source.calibrationRevision,
      status: 'confirmed',
      sourceToWorld: [mmPerPx, 0, 0, mmPerPx, 0, 0],
      basis: { type: 'two-point', sourcePoints: [[0, 0], [100, 0]], distanceMm: mmPerPx * 100 }
    })
    setProposals(found)
    const highCount = found.filter((p) => p.confidence === 'high').length
    setStatusMsg(`离线检测完成：发现 ${found.length} 段候选墙（高置信 ${highCount} 段 · ${mmPerPx.toFixed(1)} mm/px）`)
  }

  // 导入受限 DXF 并按 parsed.units 换算到 mm 且归零原点偏移
  const handleImportDxf = async () => {
    if (!window.workbenchApi || !projectSession) {
      setErrorMsg('DXF 导入需在 Electron 桌面端项目中运行')
      return
    }
    try {
      const imported = await window.workbenchApi.workspace.importDxf(projectSession)
      if (!imported) return
      setDxfInfo(imported.parsed)
      const rawProposals = filterDxfWallProposals(imported.parsed, imported.parsed.layers)
      const unitScale = DXF_UNIT_TO_MM[imported.parsed.units] ?? 1
      let minX = Infinity
      let minY = Infinity
      for (const p of rawProposals) {
        for (const pt of p.sourceSegment) {
          const sx = pt[0] * unitScale
          const sy = pt[1] * unitScale
          if (Number.isFinite(sx) && sx < minX) minX = sx
          if (Number.isFinite(sy) && sy < minY) minY = sy
        }
      }
      const offsetX = Number.isFinite(minX) ? minX : 0
      const offsetY = Number.isFinite(minY) ? minY : 0
      const wallProposals: WallProposal[] = rawProposals.map((p) => ({
        ...p,
        sourceSegment: [
          [Math.round(p.sourceSegment[0][0] * unitScale - offsetX), Math.round(p.sourceSegment[0][1] * unitScale - offsetY)],
          [Math.round(p.sourceSegment[1][0] * unitScale - offsetX), Math.round(p.sourceSegment[1][1] * unitScale - offsetY)]
        ]
      }))
      setProposals(wallProposals)
      setView2d({ zoom: 1, panXMm: 0, panYMm: 0 })
      await refreshProjectSnapshot()
      setStatusMsg(
        `已导入 DXF (${imported.parsed.units}→mm×${unitScale})：${imported.parsed.layers.length} 图层、${wallProposals.length} 候选段、${imported.parsed.diagnostics.length} 项诊断`
      )
      setErrorMsg('')
    } catch (err) {
      setErrorMsg(`DXF 导入失败：${err instanceof Error ? err.message : String(err)}`)
    }
  }

  // 调用 DraftSeal 导出国标多图层 CAD 施工图（plan.dxf + preview.png + qa.json）
  // 核心功能 1：全局层高实时修改（2000–6500mm，含复式挑空），联动所有墙体与门窗
  const handleApplyGlobalWallHeight = (rawMm: number) => {
    const nextH = Math.max(2000, Math.min(6500, Math.round(rawMm)))
    setGlobalWallHeightMm(nextH)
    setWallHeightDraft(String(nextH))
    if (scene.walls.length === 0) return
    const ops: Parameters<typeof applyScenePatch>[1]['operations'] = [
      ...scene.walls.map((w) => ({
        type: 'putWall' as const,
        wall: { ...w, heightMm: nextH }
      })),
      ...scene.openings
        .filter((o) => o.topMm > nextH - 100)
        .map((o) => ({
          type: 'putOpening' as const,
          opening: { ...o, topMm: Math.max(o.bottomMm + 400, nextH - 100) }
        }))
    ]
    try {
      const next = applyScenePatch(scene, {
        schemaVersion: 1,
        baseRevision: scene.revision,
        operations: ops
      })
      setUndoStack((s) => [...s.slice(-19), scene])
      setScene(next)
      setStatusMsg(`全屋层高已实时调整为 ${nextH} mm（scene@${next.revision}）`)
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err))
    }
  }

  // 核心功能 1：将 DXF / 图片识墙候选线段一键自动双线合墙并闭合为完整 3D 体块
  const handleConvertProposalsTo3D = () => {
    const pending = proposals.filter((p) => p.status === 'pending')
    if (pending.length === 0) return
    try {
      const built = buildSceneFromSegments(
        pending.map((p) => ({ start: p.sourceSegment[0], end: p.sourceSegment[1] })),
        {
          sceneId: scene.sceneId,
          sourceAssetId: scene.source.assetId,
          calibrationRevision: scene.source.calibrationRevision,
          wallHeightMm: globalWallHeightMm,
          normalizeOrigin: true
        }
      )
      const elevMm = scene.level.elevationMm
      const shiftedBuiltCams = built.scene.cameras.map((cam) => ({
        ...cam,
        positionMm: [cam.positionMm[0], cam.positionMm[1], cam.positionMm[2] + elevMm] as Vec3
      }))
      setUndoStack((s) => [...s.slice(-19), scene])
      setScene({
        ...built.scene,
        level: { ...scene.level },
        cameras: shiftedBuiltCams,
        revision: scene.revision + 1
      })
      setCameras(shiftedBuiltCams)
      setActiveCameraIdx(0)
      setProposals([])
      setViewMode('orbit')
      setStatusMsg(
        `一键转 3D 成功：双线合墙 ${built.pairedDoubleWalls} 道 + 单线 ${built.singleWalls} 道 → 共 ${built.wallCount} 面闭合墙体（实测墙厚 ${built.detectedThicknessesMm.join('/')}mm，层高 ${globalWallHeightMm}mm）`
      )
      setErrorMsg('')
    } catch (err) {
      setErrorMsg(`一键转 3D 失败：${err instanceof Error ? err.message : String(err)}`)
    }
  }

  // 核心功能 1：当前 3D 视角一键截图 → 结构锁定直出实拍效果图 + 左右拉帘对比
  const handleQuickRenderCurrentView = async () => {
    const renderer = rendererRef.current
    const threeScene = threeSceneRef.current
    const cam = cameraRef.current
    if (!renderer || !threeScene || !cam || exportLockRef.current) return
    const runNodeId = activeStudioNodeId
    const runLevelId = activeLevelId
    const lockToken = ++exportLockTokenRef.current
    exportLockRef.current = true
    setShowAddFloorMenu(false)
    setRenderingSnapshot(true)
    setErrorMsg('')
    try {
      const wasPtActive = Boolean(pathTracerRef.current)
      let whiteboxUrl = ''
      try {
        ptSceneDirtyDuringExportRef.current = false
        if (wasPtActive) {
          ptExportPausedRef.current = true
          if (ptRafRef.current !== null) {
            cancelAnimationFrame(ptRafRef.current)
            ptRafRef.current = null
          }
          threeScene.environment = null
          if (gridRef.current) gridRef.current.visible = true
          if (sunLightRef.current && hemiLightRef.current) {
            applyDaylightAndNight(
              sunLightRef.current,
              hemiLightRef.current,
              nightLightsRef.current,
              renderer,
              threeScene,
              sunHour,
              isNight,
              scene.level.elevationMm / 1000
            )
          }
        }
        renderer.setRenderTarget(null)
        renderer.render(threeScene, cam)
        whiteboxUrl = renderer.domElement.toDataURL('image/png')
      } finally {
        if (wasPtActive) {
          ptExportPausedRef.current = false
        }
        if (wasPtActive && pathTracerRef.current && threeSceneRef.current) {
          threeSceneRef.current.environment = ptEnvRef.current
          threeSceneRef.current.background = ptEnvRef.current
          if (gridRef.current) gridRef.current.visible = false
          if (ptSceneDirtyDuringExportRef.current && cameraRef.current) {
            ptSceneDirtyDuringExportRef.current = false
            syncThreeCameraRef.current()
            pathTracerRef.current.setScene(threeSceneRef.current, cameraRef.current)
            setPathTraceSamples(0)
          }
          kickPtLoopRef.current()
        }
      }
      const prompt = `严格锁定输入 3D 空间白模图的墙体结构、门窗位置、家具摆场与相机透视（层高 ${globalWallHeightMm}mm，${isNight ? '2700K 夜景暖光氛围' : `${Math.floor(sunHour)}:00 自然采光`}），渲染为实拍级室内设计效果图，风格：${quickRenderStyle}，真实 PBR 材质与光影，无文字水印。`
      let renderUrl = whiteboxUrl
      if (window.workbenchApi?.gateway) {
        const res = await window.workbenchApi.gateway.generateImages({
          prompt,
          count: 1,
          ratio: '16:9',
          model: 'gptfree-pool/gpt-image-2',
          nodeType: 'studio3d-snapshot',
          structureImageDataUrl: whiteboxUrl
        })
        if (res?.[0]?.url) renderUrl = res[0].url
      }
      if (activeStudioNodeIdRef.current !== runNodeId || activeLevelIdRef.current !== runLevelId) {
        return
      }
      setShowMaterialDrawer(false)
      setSnapshotCompare({ whiteboxUrl, renderUrl, splitPct: 50 })
      setStatusMsg(`当前 3D 视角一键渲染完成（${quickRenderStyle}），可拖动拉帘对比白模与实拍图`)
    } catch (err) {
      if (activeStudioNodeIdRef.current === runNodeId && activeLevelIdRef.current === runLevelId) {
        setErrorMsg(`当前视角一键渲染失败：${err instanceof Error ? err.message : String(err)}`)
      }
    } finally {
      if (exportLockTokenRef.current === lockToken) {
        exportLockRef.current = false
        setRenderingSnapshot(false)
      }
    }
  }

  const handleExportDraftSealCad = async () => {
    if (!window.workbenchApi || !projectSession) {
      setErrorMsg('DraftSeal 国标 CAD 出图需在 Electron 桌面端项目中运行')
      return
    }
    const runNodeId = activeStudioNodeId
    const runLevelId = activeLevelId
    setExportingCad(true)
    setErrorMsg('')
    try {
      const res = await window.workbenchApi.workspace.exportDraftSealCad(
        scene,
        projectSession,
        `${scene.sceneId} (rev ${scene.revision}) 室内施工套图`,
        ['plan', 'demolition', 'mep', 'ceiling']
      )
      if (activeStudioNodeIdRef.current !== runNodeId || activeLevelIdRef.current !== runLevelId) {
        return
      }
      if (res.previewDataUrl) setCadPreviewUrl(res.previewDataUrl)
      setCadQaResult({ qaPassed: res.qaPassed, qaIssueCount: res.qaIssueCount })
      const extraNames = (res.specialtySheets ?? []).map((s) => `${s.kind}.dxf`).join(' / ')
      setStatusMsg(
        `国标施工套图出图完成：plan.dxf${extraNames ? ` + ${extraNames}` : ''}（平面 QA：${res.qaPassed ? '通过' : `${res.qaIssueCount} 项告警`}）`
      )
    } catch (err) {
      if (activeStudioNodeIdRef.current === runNodeId && activeLevelIdRef.current === runLevelId) {
        setErrorMsg(`DraftSeal 出图失败：${err instanceof Error ? err.message : String(err)}`)
      }
    } finally {
      if (activeStudioNodeIdRef.current === runNodeId) {
        setExportingCad(false)
      }
    }
  }

  // 无头 Blender 双集合 .blend + .glb 导出
  const handleExportBlender = async () => {
    if (!window.workbenchApi || !projectSession) {
      setErrorMsg('Blender 无头导出需在 Electron 桌面端项目中运行')
      return
    }
    const runNodeId = activeStudioNodeId
    const runLevelId = activeLevelId
    setExportingBlender(true)
    setErrorMsg('')
    try {
      const savedRef = await window.workbenchApi.workspace.saveScene(scene, projectSession)
      const persistedScene =
        savedRef && savedRef.sceneRevision !== scene.revision
          ? { ...scene, revision: savedRef.sceneRevision }
          : scene
      if (
        persistedScene !== scene &&
        activeStudioNodeIdRef.current === runNodeId &&
        activeLevelIdRef.current === runLevelId
      ) {
        setScene(persistedScene)
      }
      const res = await window.workbenchApi.workspace.exportBlender(persistedScene, projectSession)
      await refreshProjectSnapshot()
      if (activeStudioNodeIdRef.current !== runNodeId || activeLevelIdRef.current !== runLevelId) {
        return
      }
      if ('paths' in res && res.job.status === 'succeeded') {
        const extras = [
          res.paths.obj ? 'scene.obj' : null,
          res.paths.fbx ? 'scene.fbx' : null,
          res.paths.sketchupScript ? 'import_to_sketchup.rb' : null
        ]
          .filter(Boolean)
          .join(' / ')
        setStatusMsg(
          `工程模型导出成功：scene.blend / scene.glb${extras ? ` + ${extras}` : ''}（可直接拖入 SketchUp / D5）`
        )
      } else if (res.job.status === 'failed') {
        setErrorMsg(`Blender 作业降级 (${res.job.failure.code})：${res.job.failure.message}（轻轨与机位包仍可用）`)
      } else {
        setStatusMsg(`Blender 作业状态：${res.job.status}`)
      }
    } catch (err) {
      if (activeStudioNodeIdRef.current === runNodeId && activeLevelIdRef.current === runLevelId) {
        setErrorMsg(`Blender 导出异常：${err instanceof Error ? err.message : String(err)}`)
      }
    } finally {
      if (activeStudioNodeIdRef.current === runNodeId) {
        setExportingBlender(false)
      }
    }
  }

  // 一键移动主窗 300mm（固定机位变更对照快捷操作）
  const handleShiftMainWindow = () => {
    const win = scene.openings.find((o) => o.kind === 'window')
    if (!win) return
    if (!baselineScene) setBaselineScene(scene)
    commitPatch(
      {
        type: 'putOpening',
        opening: {
          ...win,
          startMm: win.startMm + 300,
          endMm: win.endMm + 300
        }
      },
      `已将窗户 ${win.openingId} 沿墙横移 +300 mm`
    )
  }

  // 发布场景 + 导出双锁定机位包（RGB + 16-bit Depth + 自动红字标注 JSON）
  const handleExportDualBundles = async () => {
    const renderer = rendererRef.current
    const threeScene = threeSceneRef.current
    if (!renderer || !threeScene || exportLockRef.current) return
    const runNodeId = activeStudioNodeId
    const runLevelId = activeLevelId
    const lockToken = ++exportLockTokenRef.current
    exportLockRef.current = true
    setShowAddFloorMenu(false)
    setExporting(true)
    setErrorMsg('')
    const wasPtActive = Boolean(pathTracerRef.current)
    try {
      const projectId = projectSession?.projectId ?? 'local_demo'
      let persistedScene = scene
      if (window.workbenchApi && projectSession) {
        const savedRef = await window.workbenchApi.workspace.saveScene(scene, projectSession)
        if (savedRef && savedRef.sceneRevision !== scene.revision) {
          persistedScene = { ...scene, revision: savedRef.sceneRevision }
        }
      }
      if (activeStudioNodeIdRef.current !== runNodeId || activeLevelIdRef.current !== runLevelId) {
        return
      }

      const previews: Array<{ cameraId: string; bundleId: string; rgbUrl: string; overlayUrl: string; labelCount: number }> = []
      let latestBundleRef = undefined as
        | { projectId: string; sceneId: string; sceneRevision: number; bundleId: string; cameraId: string; cameraRevision: number }
        | undefined

      try {
        ptSceneDirtyDuringExportRef.current = false
        if (wasPtActive) {
          ptExportPausedRef.current = true
          if (ptRafRef.current !== null) {
            cancelAnimationFrame(ptRafRef.current)
            ptRafRef.current = null
          }
          threeScene.environment = null
          if (gridRef.current) gridRef.current.visible = true
          if (sunLightRef.current && hemiLightRef.current) {
            applyDaylightAndNight(
              sunLightRef.current,
              hemiLightRef.current,
              nightLightsRef.current,
              renderer,
              threeScene,
              sunHour,
              isNight,
              persistedScene.level.elevationMm / 1000
            )
          }
        }

        for (const camSpec of cameras) {
          if (activeStudioNodeIdRef.current !== runNodeId || activeLevelIdRef.current !== runLevelId) {
            return
          }
          const result = await exportCameraRenderBundle({
            renderer,
            threeScene,
            floorplan: persistedScene,
            cameraSpec: camSpec,
            projectId
          })
          if (window.workbenchApi && projectSession) {
            latestBundleRef = await window.workbenchApi.workspace.saveRenderBundle(
              result.bundle,
              result.payloads,
              projectSession
            )
          } else {
            latestBundleRef = {
              projectId,
              sceneId: persistedScene.sceneId,
              sceneRevision: persistedScene.revision,
              bundleId: result.bundle.bundleId,
              cameraId: camSpec.cameraId,
              cameraRevision: camSpec.cameraRevision
            }
          }
          previews.push({
            cameraId: camSpec.cameraId,
            bundleId: result.bundle.bundleId,
            rgbUrl: result.rgbDataUrl,
            overlayUrl: result.overlayDataUrl,
            labelCount: result.annotations.annotations.length
          })
        }
      } finally {
        if (exportLockTokenRef.current === lockToken) {
          if (wasPtActive) {
            ptExportPausedRef.current = false
          }
          if (wasPtActive && pathTracerRef.current && threeSceneRef.current) {
            threeSceneRef.current.environment = ptEnvRef.current
            threeSceneRef.current.background = ptEnvRef.current
            if (gridRef.current) gridRef.current.visible = false
            if (ptSceneDirtyDuringExportRef.current && cameraRef.current) {
              ptSceneDirtyDuringExportRef.current = false
              syncThreeCameraRef.current()
              pathTracerRef.current.setScene(threeSceneRef.current, cameraRef.current)
              setPathTraceSamples(0)
            }
            kickPtLoopRef.current()
          }
        }
      }

      if (activeStudioNodeIdRef.current !== runNodeId || activeLevelIdRef.current !== runLevelId) {
        return
      }
      if (persistedScene.revision !== scene.revision) {
        setScene(persistedScene)
      }
      setLastExportPreviews(previews)
      setBaselineScene(persistedScene)
      const latestMap = buildSnapshotFloorsMap({ scene: persistedScene })
      setFloorsMap(latestMap)
      updateNodeData(runNodeId, {
        sceneRef: { projectId, sceneId: persistedScene.sceneId, sceneRevision: persistedScene.revision },
        renderBundleRef: latestBundleRef,
        thumbnailUrl: previews[0]?.overlayUrl ?? previews[0]?.rgbUrl,
        wallHeight: persistedScene.walls[0]?.heightMm ?? 2800,
        boxes: persistedScene.furnitureBoxes.map((f) => f.name),
        floorsByLevel: serializeFloorsForNodeData(latestMap),
        activeLevelId: runLevelId,
        surfaceMaterials: cloneSurfaceMaterials(surfaceMaterials)
      })
      await refreshProjectSnapshot()
      if (activeStudioNodeIdRef.current !== runNodeId || activeLevelIdRef.current !== runLevelId) {
        return
      }
      setStatusMsg(`已原子发布 scene@${persistedScene.revision} 及双锁定机位包（RGB + 16-bit Depth + 自动红字标注）`)
    } catch (err) {
      if (activeStudioNodeIdRef.current === runNodeId && activeLevelIdRef.current === runLevelId) {
        setErrorMsg(`导出失败：${err instanceof Error ? err.message : String(err)}`)
      }
    } finally {
      if (exportLockTokenRef.current === lockToken) {
        exportLockRef.current = false
        setExporting(false)
      }
    }
  }

  const commitWallHeightDraft = () => {
    if (skipWallHeightCommitRef.current) {
      skipWallHeightCommitRef.current = false
      return
    }
    const parsed = Number(wallHeightDraft)
    if (wallHeightDraft.trim() !== '' && Number.isFinite(parsed) && parsed > 0) {
      handleApplyGlobalWallHeight(parsed)
    } else {
      setWallHeightDraft(String(globalWallHeightMm))
    }
  }

  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
      <div
        className="apple-modal-panel w-full max-w-[1320px] h-[90vh] rounded-2xl shadow-2xl flex flex-col overflow-hidden"
        style={{ color: 'var(--text-primary)' }}
      >
        {/* 顶栏（紧凑单行 + 4 皮肤自适应） */}
        <div
          className="px-4 py-2 flex items-center justify-between gap-2 shrink-0 overflow-x-auto"
          style={{ background: 'var(--bg-elevated)', borderBottom: '1px solid var(--border-default)' }}
        >
          <div className="flex items-center gap-2 shrink-0 whitespace-nowrap">
            <Box className="w-4 h-4 shrink-0" style={{ color: 'var(--accent-brass)' }} />
            <span className="text-[13px] font-semibold whitespace-nowrap">3D 轻建模工作室</span>
            <span
              className="text-[10.5px] font-mono px-2 py-0.5 rounded whitespace-nowrap"
              style={{
                background: 'var(--accent-brass-soft)',
                color: 'var(--accent-brass)',
                border: '1px solid var(--accent-brass-border)'
              }}
            >
              {scene.sceneId}@{scene.revision}
            </span>
            <span className="text-[11px] whitespace-nowrap" style={{ color: 'var(--text-muted)' }}>
              {scene.walls.length} 墙 · {scene.openings.length} 洞口 · {scene.furnitureBoxes.length} 家具
            </span>
            <div className="apple-input flex items-center gap-1 rounded-lg px-2 py-0.5 text-[11px] shrink-0 whitespace-nowrap">
              <span style={{ color: 'var(--text-muted)' }}>层高</span>
              <input
                ref={wallHeightInputRef}
                type="number"
                min={2000}
                max={6500}
                step={100}
                value={wallHeightDraft}
                onFocus={() => {
                  skipWallHeightCommitRef.current = false
                }}
                onChange={(e) => setWallHeightDraft(e.target.value)}
                onBlur={commitWallHeightDraft}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    commitWallHeightDraft()
                    skipWallHeightCommitRef.current = true
                    e.currentTarget.blur()
                  } else if (e.key === 'Escape') {
                    skipWallHeightCommitRef.current = true
                    setWallHeightDraft(String(globalWallHeightMm))
                    e.preventDefault()
                    e.stopPropagation()
                    e.currentTarget.blur()
                  }
                }}
                className="w-14 bg-transparent font-mono text-right focus:outline-none"
                style={{ color: 'var(--accent-brass)' }}
              />
              <span className="font-mono text-[10px]" style={{ color: 'var(--text-muted)' }}>
                mm
              </span>
              {[2800, 3200, 5400].map((hPreset) => (
                <button
                  key={hPreset}
                  onClick={() => handleApplyGlobalWallHeight(hPreset)}
                  className={`px-1.5 py-0.5 rounded text-[10px] font-mono whitespace-nowrap cursor-pointer ${
                    globalWallHeightMm === hPreset ? 'wb-btn-primary' : 'opacity-70 hover:opacity-100'
                  }`}
                >
                  {(hPreset / 1000).toFixed(1)}m
                </button>
              ))}
            </div>
          </div>
          <div className="flex items-center gap-1.5 shrink-0 whitespace-nowrap">
            <button
              onClick={handleImportDxf}
              className="wb-btn-secondary px-2.5 py-1.5 rounded-lg text-[11px] flex items-center gap-1 whitespace-nowrap cursor-pointer"
            >
              <FileCode2 className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--accent-brass)' }} /> 导入 DXF
            </button>
            <button
              onClick={handleExportDraftSealCad}
              disabled={exportingCad}
              title={draftSealProbe?.available ? `DraftSeal v${draftSealProbe.version} · 一键导出平面/拆改/水电/吊顶 4 张国标 DXF` : '未检测到 DraftSeal'}
              className="wb-btn-secondary px-2.5 py-1.5 rounded-lg text-[11px] font-medium flex items-center gap-1 whitespace-nowrap cursor-pointer disabled:opacity-50"
              style={{ color: 'var(--accent-brass)', borderColor: 'var(--accent-brass-border)' }}
            >
              <FileCode2 className="w-3.5 h-3.5 shrink-0" />
              {exportingCad ? '施工图出图中...' : '全套 CAD (4图)'}
            </button>
            <button
              onClick={handleExportBlender}
              disabled={exportingBlender}
              title={blenderProbe?.available ? `本机 Blender ${blenderProbe.version} · 导出 .blend/.glb/.obj/.fbx + SketchUp 导入脚本` : '未检测到可用 Blender'}
              className="wb-btn-secondary px-2.5 py-1.5 rounded-lg text-[11px] font-medium flex items-center gap-1 whitespace-nowrap cursor-pointer disabled:opacity-50"
            >
              <Layers3 className="w-3.5 h-3.5 shrink-0 text-emerald-500" />
              {exportingBlender ? '模型导出中...' : 'SU/D5/Blender'}
            </button>
            <button
              onClick={handleExportDualBundles}
              disabled={exporting || renderingSnapshot}
              title={exporting || renderingSnapshot ? '导出/渲染进行中，请稍候' : '发布场景并导出双锁定机位包'}
              className="wb-btn-primary px-3 py-1.5 rounded-lg disabled:opacity-50 disabled:cursor-not-allowed text-[11px] font-semibold flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <Download className="w-3.5 h-3.5 shrink-0" />
              {exporting ? '离屏导出中...' : '导出双机位包'}
            </button>
            <button
              onClick={handleCloseStudio3D}
              className="wb-btn-secondary p-1.5 rounded-lg cursor-pointer shrink-0"
              title="关闭 (Esc)"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* 子工具栏 A：多楼层切换条 (1F/2F/3F/B1/B2) + 当前 PBR 材质快览 */}
        <div
          className="px-4 py-1.5 flex flex-wrap items-center justify-between gap-2 text-[11px] shrink-0"
          style={{ background: 'var(--bg-surface)', borderBottom: '1px solid var(--border-default)' }}
        >
          <div className="flex flex-wrap items-center gap-1.5">
            <span
              className="inline-flex items-center gap-1 font-medium mr-0.5 whitespace-nowrap"
              style={{ color: 'var(--text-secondary)' }}
            >
              <Building2 className="w-3.5 h-3.5" style={{ color: 'var(--accent-brass)' }} />
              楼层管理
            </span>
            {sortedFloorRecords.map((floor) => {
              const isActive = floor.levelId === activeLevelId
              return (
                <button
                  key={floor.levelId}
                  disabled={exporting || renderingSnapshot}
                  title={exporting || renderingSnapshot ? '导出/渲染进行中，请稍候再切换楼层' : `切换至 ${floor.label}`}
                  onClick={() => handleSwitchFloor(floor.levelId)}
                  className={`px-2.5 py-0.5 rounded-lg text-[11px] flex items-center gap-1 whitespace-nowrap cursor-pointer transition disabled:opacity-50 disabled:cursor-not-allowed ${
                    isActive ? 'wb-btn-primary font-semibold' : 'wb-btn-secondary'
                  }`}
                >
                  <span>{floor.label}</span>
                  <span className="font-mono text-[10px] opacity-80">({formatElevationM(floor.elevationMm)})</span>
                </button>
              )
            })}
            <div ref={addFloorMenuRef} className="relative">
              <button
                disabled={exporting || renderingSnapshot}
                title={exporting || renderingSnapshot ? '导出/渲染进行中，请稍候再新增楼层' : '新增别墅楼层'}
                onClick={() => setShowAddFloorMenu((v) => !v)}
                className="wb-btn-secondary px-2 py-0.5 rounded-lg text-[11px] flex items-center gap-1 whitespace-nowrap cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                style={{ color: 'var(--accent-brass)', borderColor: 'var(--accent-brass-border)' }}
              >
                <Plus className="w-3 h-3" />
                <span>添加楼层</span>
                <ChevronDown className="w-3 h-3 opacity-80" />
              </button>
              {showAddFloorMenu && (
                <div
                  className="apple-glass-popover absolute left-0 top-full mt-1.5 z-40 w-64 rounded-xl p-2.5 shadow-2xl space-y-2"
                  style={{ color: 'var(--text-primary)' }}
                >
                  <div className="text-[10px] font-medium" style={{ color: 'var(--text-muted)' }}>
                    新增方式
                  </div>
                  <div className="grid grid-cols-2 gap-1">
                    <button
                      onClick={() => setFloorCreateMode('clone-walls')}
                      className={`px-2 py-1 rounded-lg text-[10px] text-center cursor-pointer transition ${
                        floorCreateMode === 'clone-walls' ? 'wb-btn-primary font-medium' : 'wb-btn-secondary'
                      }`}
                    >
                      复制当前层墙体轮廓
                    </button>
                    <button
                      onClick={() => setFloorCreateMode('blank')}
                      className={`px-2 py-1 rounded-lg text-[10px] text-center cursor-pointer transition ${
                        floorCreateMode === 'blank' ? 'wb-btn-primary font-medium' : 'wb-btn-secondary'
                      }`}
                    >
                      新建空白标准层
                    </button>
                  </div>
                  <div
                    className="pt-1.5 space-y-1"
                    style={{ borderTop: '1px solid var(--border-default)' }}
                  >
                    <div className="text-[10px] font-medium mb-1" style={{ color: 'var(--text-muted)' }}>
                      选择目标别墅楼层（自动设置标准标高）
                    </div>
                    {VILLA_LEVEL_SPECS.map((spec) => {
                      const exists = Boolean(floorsMap[spec.levelId])
                      const isCurr = spec.levelId === activeLevelId
                      return (
                        <button
                          key={spec.levelId}
                          disabled={exporting || renderingSnapshot}
                          onClick={() => handleCreateFloor(spec)}
                          className="wb-card-interactive w-full px-2.5 py-1.5 rounded-lg flex items-center justify-between text-[11px] cursor-pointer transition disabled:opacity-50 disabled:cursor-not-allowed"
                          style={{
                            background: isCurr ? 'var(--accent-brass-soft)' : 'var(--bg-elevated)',
                            border: `1px solid ${isCurr ? 'var(--accent-brass-border)' : 'var(--border-default)'}`
                          }}
                        >
                          <div className="flex items-center gap-1.5">
                            <span className="font-medium" style={{ color: 'var(--text-primary)' }}>
                              {spec.label}
                            </span>
                            <span className="font-mono text-[10px]" style={{ color: 'var(--text-muted)' }}>
                              {formatElevationM(spec.elevationMm)}
                            </span>
                          </div>
                          <span
                            className="text-[10px] px-1.5 py-0.5 rounded"
                            style={
                              exists
                                ? {
                                    background: 'var(--bg-surface)',
                                    color: 'var(--text-secondary)'
                                  }
                                : {
                                    background: 'var(--accent-brass-soft)',
                                    color: 'var(--accent-brass)'
                                  }
                            }
                          >
                            {isCurr ? '当前层' : exists ? '切换' : '+ 创建'}
                          </span>
                        </button>
                      )
                    })}
                  </div>
                </div>
              )}
            </div>
          </div>

          <button
            onClick={() => setShowMaterialDrawer((v) => !v)}
            title="点击展开或收起 PBR 真实材质选择器"
            className="flex items-center gap-2 px-2.5 py-0.5 rounded-lg text-[10.5px] whitespace-nowrap cursor-pointer transition"
            style={{
              background: showMaterialDrawer ? 'var(--accent-brass-soft)' : 'var(--bg-elevated)',
              border: `1px solid ${showMaterialDrawer ? 'var(--accent-brass-border)' : 'var(--border-default)'}`,
              color: 'var(--text-secondary)'
            }}
          >
            <span className="inline-flex items-center gap-1">
              <span
                className="w-2.5 h-2.5 rounded-full inline-block"
                style={{ backgroundColor: activeFloorPreset.swatchHex, border: '1px solid var(--border-strong)' }}
              />
              地：{surfaceMaterials.customFloorName || activeFloorPreset.nameZh}
            </span>
            <span className="opacity-40">·</span>
            <span className="inline-flex items-center gap-1">
              <span
                className="w-2.5 h-2.5 rounded-full inline-block"
                style={{ backgroundColor: activeWallPreset.swatchHex, border: '1px solid var(--border-strong)' }}
              />
              墙：{surfaceMaterials.customWallName || activeWallPreset.nameZh}
            </span>
            <span className="opacity-40">·</span>
            <span className="inline-flex items-center gap-1">
              <span
                className="w-2.5 h-2.5 rounded-full inline-block"
                style={{ backgroundColor: activeFurnPreset.swatchHex, border: '1px solid var(--border-strong)' }}
              />
              家具：{activeFurnPreset.nameZh}
            </span>
          </button>
        </div>

        {/* 工具栏：建模 + 60+家具摆场 + PBR 真实材质 + 机位/第一人称漫游 + GPU 实时光追 */}
        <div
          className="px-4 py-2 flex flex-wrap items-center justify-between gap-2 text-xs shrink-0"
          style={{ background: 'var(--bg-base)', borderBottom: '1px solid var(--border-default)' }}
        >
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              onClick={() => setShowFurnitureDrawer((v) => !v)}
              className={`px-2.5 py-1 rounded-lg flex items-center gap-1 whitespace-nowrap cursor-pointer ${
                showFurnitureDrawer ? 'wb-btn-primary' : 'wb-btn-secondary'
              }`}
            >
              <Armchair className="w-3.5 h-3.5" /> 家具库 ({FURNITURE_CATALOG.length})
            </button>
            <button
              onClick={() => setShowMaterialDrawer((v) => !v)}
              title="切换地面/墙面/家具 18 套真实 PBR 材质或一键贴附 ambientCG / Poly Haven 云端真实贴图"
              className={`px-2.5 py-1 rounded-lg flex items-center gap-1.5 whitespace-nowrap cursor-pointer ${
                showMaterialDrawer ? 'wb-btn-primary' : 'wb-btn-secondary'
              }`}
              style={!showMaterialDrawer ? { color: 'var(--accent-brass)', borderColor: 'var(--accent-brass-border)' } : undefined}
            >
              <Palette className="w-3.5 h-3.5" /> PBR 真实材质
            </button>
            <button
              onClick={() => setWallSnapEnabled((v) => !v)}
              title="拖拽家具靠近墙体时自动贴齐墙面"
              className={`px-2 py-1 rounded-lg flex items-center gap-1 whitespace-nowrap cursor-pointer ${
                wallSnapEnabled
                  ? 'bg-emerald-500/15 text-emerald-500 border border-emerald-500/35 font-medium'
                  : 'wb-btn-secondary'
              }`}
            >
              <Magnet className="w-3.5 h-3.5" /> 贴墙吸附
            </button>
            {selectedFurnitureId && (
              <>
                <button
                  onClick={() => handleRotateSelectedFurniture(90)}
                  className="wb-btn-secondary px-2 py-1 rounded-lg flex items-center gap-1 whitespace-nowrap cursor-pointer"
                  style={{ color: 'var(--accent-brass)', borderColor: 'var(--accent-brass-border)' }}
                >
                  <RotateCw className="w-3.5 h-3.5" /> +90°
                </button>
                <button
                  onClick={() => handleRotateSelectedFurniture(15)}
                  className="wb-btn-secondary px-2 py-1 rounded-lg flex items-center gap-1 whitespace-nowrap cursor-pointer"
                >
                  +15°
                </button>
                <button
                  onClick={handleDeleteSelectedFurniture}
                  className="px-2 py-1 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 text-rose-500 border border-rose-500/35 flex items-center gap-1 whitespace-nowrap cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" /> 删除
                </button>
              </>
            )}
            <div className="h-4 w-px mx-0.5" style={{ background: 'var(--border-default)' }} />
            <button
              onClick={() => setTool('calibrate')}
              className={`px-2 py-1 rounded-lg flex items-center gap-1 whitespace-nowrap cursor-pointer ${
                tool === 'calibrate' ? 'wb-btn-primary' : 'wb-btn-secondary'
              }`}
            >
              <Ruler className="w-3.5 h-3.5" /> 标定
            </button>
            <button
              onClick={handleDetectWalls}
              className="wb-btn-secondary px-2 py-1 rounded-lg flex items-center gap-1 whitespace-nowrap cursor-pointer"
              style={{ color: 'var(--accent-brass)' }}
            >
              <Wand2 className="w-3.5 h-3.5" /> 识墙
            </button>
            {proposals.some((p) => p.status === 'pending') && (
              <button
                onClick={handleConvertProposalsTo3D}
                className="px-2.5 py-1 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-[#09090b] font-semibold flex items-center gap-1 shadow-lg shadow-emerald-500/20 whitespace-nowrap cursor-pointer"
              >
                <CheckCheck className="w-3.5 h-3.5" /> 一键转闭合 3D 体块 ({proposals.filter((p) => p.status === 'pending').length})
              </button>
            )}
            <button
              onClick={() => {
                setTool('drawWall')
                setDrawStartMm(null)
              }}
              className={`px-2 py-1 rounded-lg flex items-center gap-1 whitespace-nowrap cursor-pointer ${
                tool === 'drawWall' ? 'wb-btn-primary' : 'wb-btn-secondary'
              }`}
            >
              <Pencil className="w-3.5 h-3.5" /> 补墙
            </button>
            <button
              onClick={() => setTool('eraser')}
              className={`px-2 py-1 rounded-lg flex items-center gap-1 whitespace-nowrap cursor-pointer ${
                tool === 'eraser'
                  ? 'bg-rose-500 text-white font-medium border border-rose-500'
                  : 'wb-btn-secondary'
              }`}
            >
              <Eraser className="w-3.5 h-3.5" /> 删墙
            </button>
            <button
              onClick={() => setTool('doorStamp')}
              className={`px-2 py-1 rounded-lg flex items-center gap-1 whitespace-nowrap cursor-pointer ${
                tool === 'doorStamp' ? 'wb-btn-primary' : 'wb-btn-secondary'
              }`}
            >
              <DoorOpen className="w-3.5 h-3.5" /> 放门
            </button>
            <button
              onClick={() => setTool('windowStamp')}
              className={`px-2 py-1 rounded-lg flex items-center gap-1 whitespace-nowrap cursor-pointer ${
                tool === 'windowStamp' ? 'wb-btn-primary' : 'wb-btn-secondary'
              }`}
            >
              <Square className="w-3.5 h-3.5" /> 放窗
            </button>
            <button
              onClick={handleShiftMainWindow}
              className="wb-btn-secondary px-2 py-1 rounded-lg flex items-center gap-1 whitespace-nowrap cursor-pointer"
            >
              <MoveHorizontal className="w-3.5 h-3.5 text-sky-500" /> 窗+300
            </button>
            <button
              onClick={handleUndo}
              disabled={undoStack.length === 0}
              className="wb-btn-secondary px-2 py-1 rounded-lg disabled:opacity-40 flex items-center gap-1 whitespace-nowrap cursor-pointer"
            >
              <Undo2 className="w-3.5 h-3.5" /> 撤销
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {cameras.map((cam, idx) => (
              <button
                key={cam.cameraId}
                onClick={() => {
                  setViewMode('locked')
                  setActiveCameraIdx(idx)
                }}
                className={`px-2 py-1 rounded-lg flex items-center gap-1 whitespace-nowrap cursor-pointer ${
                  viewMode === 'locked' && activeCameraIdx === idx ? 'wb-btn-primary' : 'wb-btn-secondary'
                }`}
              >
                <Camera className="w-3.5 h-3.5" /> {cam.cameraId}
              </button>
            ))}
            <button
              onClick={() => {
                setViewMode((m) => (m === 'walk' ? 'orbit' : 'walk'))
                setStatusMsg('第一人称漫游：WASD 移动 · Q/E 调高 · 拖拽环视 · 点击门扇开关门')
              }}
              className={`px-2.5 py-1 rounded-lg flex items-center gap-1 whitespace-nowrap cursor-pointer ${
                viewMode === 'walk'
                  ? 'bg-emerald-500 text-[#09090b] font-semibold border border-emerald-500'
                  : 'wb-btn-secondary'
              }`}
            >
              <Footprints className="w-3.5 h-3.5" /> {viewMode === 'walk' ? '漫游中 (WASD)' : '第一人称漫游'}
            </button>
            {viewMode === 'walk' && (
              <button
                onClick={handleSaveWalkCamera}
                className="wb-btn-primary px-2.5 py-1 rounded-lg font-semibold flex items-center gap-1 whitespace-nowrap cursor-pointer"
              >
                <BookmarkPlus className="w-3.5 h-3.5" /> 存为 AI 机位
              </button>
            )}
            <button
              onClick={() => setPathTraceEnabled((v) => !v)}
              disabled={exporting || renderingSnapshot}
              title="启用 three-gpu-pathtracer 浏览器端物理实时路径追踪（全局光照 GI + 软阴影 + 96 SPP 自动收敛）"
              className={`px-2.5 py-1 rounded-lg flex items-center gap-1 whitespace-nowrap cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
                pathTraceEnabled ? 'wb-btn-primary shadow-sm' : 'wb-btn-secondary'
              }`}
              style={!pathTraceEnabled ? { color: 'var(--accent-brass)', borderColor: 'var(--accent-brass-border)' } : undefined}
            >
              <Sparkles className="w-3.5 h-3.5" />
              {pathTraceEnabled ? `实时光追 · ${pathTraceSamples}/96 SPP` : 'GPU 实时光追'}
            </button>
            <button
              onClick={() => setShowRedOverlay((v) => !v)}
              className={`px-2 py-1 rounded-lg flex items-center gap-1 whitespace-nowrap cursor-pointer ${
                showRedOverlay
                  ? 'bg-rose-500/15 text-rose-500 border border-rose-500/35 font-medium'
                  : 'wb-btn-secondary'
              }`}
            >
              <Tag className="w-3.5 h-3.5" /> 红字
            </button>
          </div>
        </div>

        {/* 主分屏区：左（60+家具库抽屉 + 2D 拓扑画布）+ 右（单实例 Three.js 3D 视口 + 日照/夜景） */}
        <div className="flex-1 grid grid-cols-2 min-h-0" style={{ background: 'var(--bg-canvas)' }}>
          <div className="p-3 flex gap-2.5 min-h-0" style={{ borderRight: '1px solid var(--border-default)' }}>
            {showFurnitureDrawer && (
              <div
                className="w-44 shrink-0 rounded-xl flex flex-col overflow-hidden"
                style={{ background: 'var(--bg-base)', border: '1px solid var(--border-default)' }}
              >
                <div
                  className="px-2.5 py-1.5 flex flex-wrap gap-1"
                  style={{ borderBottom: '1px solid var(--border-default)' }}
                >
                  {FURNITURE_CATEGORIES.map((cat) => (
                    <button
                      key={cat}
                      onClick={() => setActiveFurnCategory(cat)}
                      className={`px-1.5 py-0.5 rounded text-[10px] transition cursor-pointer ${
                        activeFurnCategory === cat ? 'wb-btn-primary' : 'wb-btn-secondary'
                      }`}
                    >
                      {cat}
                    </button>
                  ))}
                </div>
                <div className="flex-1 overflow-y-auto p-1.5 space-y-1">
                  {FURNITURE_CATALOG.filter((item) => item.category === activeFurnCategory).map((item) => (
                    <button
                      key={`${item.type}-${item.name}`}
                      onClick={() => handleAddCatalogFurniture(item)}
                      className="wb-card-interactive w-full text-left px-2 py-1.5 rounded-lg transition flex items-center justify-between gap-1 cursor-pointer"
                      style={{ background: 'var(--bg-elevated)', border: '1px solid var(--border-subtle)' }}
                    >
                      <div className="min-w-0">
                        <div className="text-[11px] truncate" style={{ color: 'var(--text-primary)' }}>
                          {item.name}
                        </div>
                        <div className="text-[9px] font-mono" style={{ color: 'var(--text-muted)' }}>
                          {item.widthMm}×{item.depthMm}
                        </div>
                      </div>
                      <span
                        className="w-2.5 h-2.5 rounded-full shrink-0"
                        style={{ backgroundColor: item.colorHex, border: '1px solid var(--border-strong)' }}
                      />
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className="flex-1 flex flex-col gap-2 min-w-0 min-h-0">
              <div className="flex items-center justify-between text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                <span>2D 平面（选中拖拽家具可贴墙吸附 · 蓝=窗 / 橙=门）</span>
                {tool === 'calibrate' && (
                  <input
                    type="number"
                    value={calibDistanceMm}
                    onChange={(e) => setCalibDistanceMm(Number(e.target.value) || 4000)}
                    className="apple-input w-24 rounded px-1.5 py-0.5 font-mono"
                    style={{ color: 'var(--accent-brass)' }}
                  />
                )}
              </div>
              <canvas
                ref={canvas2dRef}
                width={560}
                height={440}
                onWheel={handleCanvas2DWheel}
                onMouseDown={handleCanvas2DMouseDown}
                onMouseMove={handleCanvas2DMouseMove}
                onMouseUp={handleCanvas2DMouseUp}
                onMouseLeave={handleCanvas2DMouseUp}
                onClick={handleCanvas2DClick}
                className="w-full flex-1 rounded-xl cursor-crosshair bg-[#0b0e14]"
                style={{ border: '1px solid var(--border-default)' }}
              />
            </div>
          </div>

          <div className="p-3 flex flex-col gap-2 min-h-0">
            <div className="flex items-center justify-between gap-2 text-[11px]" style={{ color: 'var(--text-secondary)' }}>
              <span className="truncate">
                {viewMode === 'walk'
                  ? '第一人称漫游（WASD 走动 · 拖拽转头 · 点击门扇开关门）'
                  : '3D 实景沙盘（左键拖拽旋转 · 点击门扇可推开/关闭）'}
              </span>
              <div className="flex items-center gap-1.5 shrink-0">
                <select
                  value={quickRenderStyle}
                  onChange={(e) => setQuickRenderStyle(e.target.value)}
                  className="apple-input rounded-lg px-1.5 py-0.5 text-[10px] max-w-[115px] focus:outline-none"
                >
                  <option value="意式极简豪宅 · 洞石与烟熏橡木">意式极简</option>
                  <option value="法式中古美学 · 鱼骨胡桃木与黄铜">法式中古</option>
                  <option value="宋氏原木侘寂 · 微水泥与亚麻">原木侘寂</option>
                  <option value="现代高端商业空间 · 哑光金属与洗墙光">商业公装</option>
                </select>
                <button
                  onClick={handleQuickRenderCurrentView}
                  disabled={renderingSnapshot || exporting}
                  title={renderingSnapshot || exporting ? '导出/渲染进行中，请稍候' : '当前 3D 视角直出实拍效果图'}
                  className="wb-btn-primary px-2 py-0.5 rounded-lg disabled:opacity-50 disabled:cursor-not-allowed font-semibold text-[10px] flex items-center gap-1 whitespace-nowrap cursor-pointer"
                >
                  <Sparkles className="w-3 h-3" /> {renderingSnapshot ? '渲染中...' : '当前视角出效果图'}
                </button>
                <label className="apple-input flex items-center gap-1.5 rounded-lg px-2 py-0.5 text-[10px]">
                  <Sun className="w-3 h-3 text-amber-500" />
                  <input
                    type="range"
                    min={7}
                    max={18}
                    step={0.5}
                    value={sunHour}
                    onChange={(e) => setSunHour(Number(e.target.value))}
                    className="w-14 accent-[var(--accent-brass)] cursor-pointer"
                  />
                  <span className="font-mono" style={{ color: 'var(--accent-brass)' }}>
                    {`${String(Math.floor(sunHour)).padStart(2, '0')}:${sunHour % 1 ? '30' : '00'}`}
                  </span>
                </label>
                <button
                  onClick={() => setIsNight((v) => !v)}
                  className={`px-2 py-0.5 rounded-lg text-[10px] flex items-center gap-1 whitespace-nowrap cursor-pointer ${
                    isNight ? 'wb-btn-primary' : 'wb-btn-secondary'
                  }`}
                >
                  <Moon className="w-3 h-3" /> {isNight ? '夜景' : '日间'}
                </button>
              </div>
            </div>
            <div className="relative flex-1 min-h-0 flex flex-col">
              {showMaterialDrawer && (
                <div
                  className="apple-glass-popover absolute top-2 right-2 z-30 w-[356px] max-w-[calc(100%-16px)] max-h-[calc(100%-16px)] rounded-xl shadow-2xl flex flex-col overflow-hidden"
                  style={{ color: 'var(--text-primary)' }}
                >
                  {/* 标题栏 */}
                  <div
                    className="px-3 py-2 flex items-center justify-between gap-2 shrink-0"
                    style={{ background: 'var(--bg-elevated)', borderBottom: '1px solid var(--border-default)' }}
                  >
                    <div className="flex items-center gap-1.5 min-w-0">
                      <Palette className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--accent-brass)' }} />
                      <span className="text-[12px] font-semibold truncate">PBR 真实材质库</span>
                      <span
                        className="text-[9.5px] font-mono px-1.5 py-0.5 rounded shrink-0"
                        style={{
                          background: 'var(--accent-brass-soft)',
                          color: 'var(--accent-brass)',
                          border: '1px solid var(--accent-brass-border)'
                        }}
                      >
                        512px PBR
                      </span>
                    </div>
                    <button
                      onClick={() => setShowMaterialDrawer(false)}
                      className="wb-btn-secondary p-1 rounded-md cursor-pointer shrink-0"
                      title="关闭材质面板 (Esc)"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  {/* 四大材质页签 */}
                  <div
                    className="px-2 py-1.5 grid grid-cols-4 gap-1 shrink-0"
                    style={{ background: 'var(--bg-base)', borderBottom: '1px solid var(--border-default)' }}
                  >
                    {(
                      [
                        { id: 'floor', label: '地面材质 (6)' },
                        { id: 'wall', label: '墙面材质 (6)' },
                        { id: 'furniture', label: '家具木作 (6)' },
                        { id: 'cloud', label: '云端真实贴图' }
                      ] as Array<{ id: MaterialPanelTab; label: string }>
                    ).map((tab) => (
                      <button
                        key={tab.id}
                        onClick={() => setMaterialTab(tab.id)}
                        className={`px-1.5 py-1 rounded-lg text-[10px] text-center whitespace-nowrap cursor-pointer transition ${
                          materialTab === tab.id ? 'wb-btn-primary font-semibold' : 'wb-btn-secondary'
                        }`}
                      >
                        {tab.label}
                      </button>
                    ))}
                  </div>

                  {/* 内容区 */}
                  <div className="flex-1 overflow-y-auto p-2.5 space-y-2.5 min-h-[180px]">
                    {materialTab !== 'cloud' ? (
                      <>
                        {materialTab === 'floor' && surfaceMaterials.customFloorDataUrl && (
                          <div
                            className="px-2.5 py-1.5 rounded-lg flex items-center justify-between gap-2 text-[10.5px]"
                            style={{
                              background: 'var(--accent-brass-soft)',
                              border: '1px solid var(--accent-brass-border)'
                            }}
                          >
                            <span className="truncate" style={{ color: 'var(--text-primary)' }}>
                              云端地面：{surfaceMaterials.customFloorName || '自定义贴图'}
                            </span>
                            <button
                              onClick={() =>
                                handleUpdateSurfaceMaterials(
                                  { customFloorDataUrl: undefined, customFloorName: undefined },
                                  '已恢复内置地面 PBR 材质'
                                )
                              }
                              className="wb-btn-secondary px-1.5 py-0.5 rounded text-[10px] flex items-center gap-1 shrink-0 cursor-pointer"
                            >
                              <RotateCcw className="w-2.5 h-2.5" /> 恢复预设
                            </button>
                          </div>
                        )}
                        {materialTab === 'wall' && surfaceMaterials.customWallDataUrl && (
                          <div
                            className="px-2.5 py-1.5 rounded-lg flex items-center justify-between gap-2 text-[10.5px]"
                            style={{
                              background: 'var(--accent-brass-soft)',
                              border: '1px solid var(--accent-brass-border)'
                            }}
                          >
                            <span className="truncate" style={{ color: 'var(--text-primary)' }}>
                              云端墙面：{surfaceMaterials.customWallName || '自定义贴图'}
                            </span>
                            <button
                              onClick={() =>
                                handleUpdateSurfaceMaterials(
                                  { customWallDataUrl: undefined, customWallName: undefined },
                                  '已恢复内置墙面 PBR 材质'
                                )
                              }
                              className="wb-btn-secondary px-1.5 py-0.5 rounded text-[10px] flex items-center gap-1 shrink-0 cursor-pointer"
                            >
                              <RotateCcw className="w-2.5 h-2.5" /> 恢复预设
                            </button>
                          </div>
                        )}

                        <div className="grid grid-cols-2 gap-2">
                          {STUDIO_PBR_PRESETS.filter((p) => p.slot === materialTab).map((preset) => {
                            const isActive =
                              (materialTab === 'floor' &&
                                !surfaceMaterials.customFloorDataUrl &&
                                surfaceMaterials.floorId === preset.id) ||
                              (materialTab === 'wall' &&
                                !surfaceMaterials.customWallDataUrl &&
                                surfaceMaterials.wallId === preset.id) ||
                              (materialTab === 'furniture' && surfaceMaterials.furnitureId === preset.id)

                            return (
                              <button
                                key={preset.id}
                                onClick={() => {
                                  if (materialTab === 'floor') {
                                    handleUpdateSurfaceMaterials(
                                      {
                                        floorId: preset.id,
                                        customFloorDataUrl: undefined,
                                        customFloorName: undefined
                                      },
                                      `地面 PBR 材质已切换为「${preset.nameZh}」`
                                    )
                                  } else if (materialTab === 'wall') {
                                    handleUpdateSurfaceMaterials(
                                      {
                                        wallId: preset.id,
                                        customWallDataUrl: undefined,
                                        customWallName: undefined
                                      },
                                      `墙面 PBR 材质已切换为「${preset.nameZh}」`
                                    )
                                  } else {
                                    handleUpdateSurfaceMaterials(
                                      { furnitureId: preset.id },
                                      `家具木作 PBR 材质已切换为「${preset.nameZh}」`
                                    )
                                  }
                                }}
                                className="wb-card-interactive p-2 rounded-xl text-left flex items-center gap-2 cursor-pointer transition"
                                style={{
                                  background: isActive ? 'var(--accent-brass-soft)' : 'var(--bg-elevated)',
                                  border: `1px solid ${isActive ? 'var(--accent-brass-border)' : 'var(--border-default)'}`
                                }}
                              >
                                <span
                                  className="w-8 h-8 rounded-lg shrink-0 shadow-inner"
                                  style={{
                                    background: `linear-gradient(135deg, ${preset.baseHex} 0%, ${preset.swatchHex} 55%, ${preset.accentHex} 100%)`,
                                    border: `1px solid ${isActive ? 'var(--accent-brass)' : 'var(--border-strong)'}`
                                  }}
                                />
                                <div className="min-w-0 flex-1">
                                  <div
                                    className="text-[11px] font-medium truncate"
                                    style={{ color: isActive ? 'var(--accent-brass)' : 'var(--text-primary)' }}
                                  >
                                    {preset.nameZh}
                                  </div>
                                  <div className="text-[9.5px] font-mono" style={{ color: 'var(--text-muted)' }}>
                                    粗糙 {preset.roughness.toFixed(2)} · {preset.tileSizeM.toFixed(1)}m
                                  </div>
                                </div>
                              </button>
                            )
                          })}
                        </div>
                      </>
                    ) : (
                      <div className="space-y-2">
                        {/* 云端 CC0 真实贴图检索栏 */}
                        <div className="flex items-center gap-1.5">
                          <div className="apple-input flex-1 flex items-center gap-1.5 rounded-lg px-2 py-1">
                            <Search className="w-3 h-3 shrink-0" style={{ color: 'var(--text-muted)' }} />
                            <input
                              type="text"
                              value={cloudQuery}
                              onChange={(e) => setCloudQuery(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  void runCloudTextureSearch(cloudQuery, cloudSource)
                                }
                              }}
                              placeholder="搜索 marble / wood / stone / concrete..."
                              className="w-full bg-transparent text-[11px] focus:outline-none"
                              style={{ color: 'var(--text-primary)' }}
                            />
                          </div>
                          <button
                            onClick={() => void runCloudTextureSearch(cloudQuery, cloudSource)}
                            disabled={cloudLoading}
                            className="wb-btn-primary px-2.5 py-1 rounded-lg text-[10.5px] font-medium whitespace-nowrap cursor-pointer disabled:opacity-50"
                          >
                            {cloudLoading ? '检索中' : '搜索'}
                          </button>
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-1">
                          <div className="flex flex-wrap gap-1">
                            {CLOUD_QUICK_QUERIES.map((q) => (
                              <button
                                key={q.query}
                                onClick={() => {
                                  setCloudQuery(q.query)
                                  void runCloudTextureSearch(q.query, cloudSource)
                                }}
                                className={`px-1.5 py-0.5 rounded text-[9.5px] cursor-pointer ${
                                  cloudQuery === q.query ? 'wb-btn-primary' : 'wb-btn-secondary'
                                }`}
                              >
                                {q.label}
                              </button>
                            ))}
                          </div>
                          <div className="flex items-center gap-1">
                            {(
                              [
                                { id: 'ambientcg', label: 'ambientCG' },
                                { id: 'polyhaven-textures', label: 'Poly Haven' }
                              ] as Array<{ id: OpenAssetSource; label: string }>
                            ).map((src) => (
                              <button
                                key={src.id}
                                onClick={() => {
                                  setCloudSource(src.id)
                                  void runCloudTextureSearch(cloudQuery, src.id)
                                }}
                                className={`px-1.5 py-0.5 rounded text-[9.5px] cursor-pointer ${
                                  cloudSource === src.id ? 'wb-btn-primary' : 'wb-btn-secondary'
                                }`}
                              >
                                {src.label}
                              </button>
                            ))}
                          </div>
                        </div>

                        {cloudError && (
                          <div className="text-[10px] text-rose-500 bg-rose-500/10 border border-rose-500/30 rounded-lg px-2 py-1.5">
                            {cloudError}
                          </div>
                        )}

                        {cloudLoading ? (
                          <div
                            className="py-8 flex items-center justify-center gap-2 text-[11px]"
                            style={{ color: 'var(--text-muted)' }}
                          >
                            <Loader2 className="w-4 h-4 animate-spin" style={{ color: 'var(--accent-brass)' }} />
                            正在检索 CC0 真实 PBR 贴图...
                          </div>
                        ) : cloudItems.length === 0 ? (
                          <div
                            className="py-6 text-center text-[11px] space-y-1"
                            style={{ color: 'var(--text-muted)' }}
                          >
                            <Cloud className="w-5 h-5 mx-auto opacity-60" />
                            <div>暂无匹配云端材质，可切换关键字或点击上方快捷标签</div>
                          </div>
                        ) : (
                          <div className="grid grid-cols-2 gap-2">
                            {cloudItems.map((item) => {
                              const applyingFloor = cloudApplyingKey === `${item.id}:floor`
                              const applyingWall = cloudApplyingKey === `${item.id}:wall`
                              return (
                                <div
                                  key={item.id}
                                  className="rounded-xl overflow-hidden flex flex-col"
                                  style={{
                                    background: 'var(--bg-elevated)',
                                    border: '1px solid var(--border-default)'
                                  }}
                                >
                                  <div className="relative h-16 w-full overflow-hidden" style={{ background: 'var(--bg-surface)' }}>
                                    <img
                                      src={item.thumbnailUrl}
                                      alt={item.title}
                                      className="w-full h-full object-cover"
                                      loading="lazy"
                                    />
                                    <span className="absolute right-1 top-1 px-1 py-0.5 rounded bg-black/65 text-[8.5px] font-mono text-white">
                                      {item.source === 'ambientcg' ? 'ambientCG' : 'PolyHaven'}
                                    </span>
                                  </div>
                                  <div className="p-1.5 space-y-1.5">
                                    <div
                                      className="text-[10.5px] font-medium truncate"
                                      title={item.title}
                                      style={{ color: 'var(--text-primary)' }}
                                    >
                                      {item.title}
                                    </div>
                                    <div className="grid grid-cols-2 gap-1">
                                      <button
                                        onClick={() => void handleApplyCloudTexture(item, 'floor')}
                                        disabled={Boolean(cloudApplyingKey)}
                                        className="wb-btn-secondary px-1.5 py-0.5 rounded text-[9.5px] text-center cursor-pointer disabled:opacity-50"
                                      >
                                        {applyingFloor ? '铺装中...' : '铺地面'}
                                      </button>
                                      <button
                                        onClick={() => void handleApplyCloudTexture(item, 'wall')}
                                        disabled={Boolean(cloudApplyingKey)}
                                        className="wb-btn-secondary px-1.5 py-0.5 rounded text-[9.5px] text-center cursor-pointer disabled:opacity-50"
                                        style={{ color: 'var(--accent-brass)', borderColor: 'var(--accent-brass-border)' }}
                                      >
                                        {applyingWall ? '铺装中...' : '铺墙面'}
                                      </button>
                                    </div>
                                  </div>
                                </div>
                              )
                            })}
                          </div>
                        )}
                      </div>
                    )}
                  </div>

                  {/* 底部：纹理缩放滑杆 (0.5x - 2.5x) + 同步至全部楼层 */}
                  <div
                    className="px-3 py-2 space-y-2 shrink-0"
                    style={{ background: 'var(--bg-base)', borderTop: '1px solid var(--border-default)' }}
                  >
                    <label className="flex items-center justify-between gap-2 text-[10.5px]">
                      <span style={{ color: 'var(--text-secondary)' }}>纹理缩放 (0.5×–2.5×)</span>
                      <div className="flex items-center gap-2">
                        <input
                          type="range"
                          min={0.5}
                          max={2.5}
                          step={0.1}
                          value={surfaceMaterials.tileScale ?? 1}
                          onChange={(e) =>
                            handleUpdateSurfaceMaterials(
                              { tileScale: Number(e.target.value) },
                              `PBR 纹理平铺比例已调至 ${Number(e.target.value).toFixed(1)}×`
                            )
                          }
                          className="w-28 accent-[var(--accent-brass)] cursor-pointer"
                        />
                        <span className="font-mono w-8 text-right" style={{ color: 'var(--accent-brass)' }}>
                          {(surfaceMaterials.tileScale ?? 1).toFixed(1)}×
                        </span>
                      </div>
                    </label>
                    <button
                      onClick={handleSyncMaterialsToAllFloors}
                      className="wb-btn-primary w-full py-1.5 rounded-lg text-[11px] font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <Copy className="w-3.5 h-3.5" />
                      同步至全部楼层 ({sortedFloorRecords.length} 层)
                    </button>
                  </div>
                </div>
              )}

              {snapshotCompare && (
                <div
                  className="absolute inset-0 z-20 rounded-xl p-2.5 flex flex-col gap-2"
                  style={{
                    background: 'var(--bg-elevated)',
                    border: '1px solid var(--accent-brass-border)'
                  }}
                >
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="font-medium" style={{ color: 'var(--accent-brass)' }}>
                      3D 体块白模 vs 实拍效果图（左右拖动对比结构对齐）
                    </span>
                    <button
                      onClick={() => setSnapshotCompare(null)}
                      className="wb-btn-secondary px-2 py-0.5 rounded text-[10px] cursor-pointer"
                    >
                      返回 3D 视口
                    </button>
                  </div>
                  <div className="relative flex-1 rounded-lg overflow-hidden bg-black">
                    <img
                      src={snapshotCompare.renderUrl}
                      alt="实拍效果图"
                      className="absolute inset-0 w-full h-full object-contain"
                    />
                    <div
                      className="absolute inset-0 overflow-hidden"
                      style={{ clipPath: `inset(0 ${100 - snapshotCompare.splitPct}% 0 0)` }}
                    >
                      <img
                        src={snapshotCompare.whiteboxUrl}
                        alt="3D 白模"
                        className="w-full h-full object-contain"
                      />
                    </div>
                    <div
                      className="absolute top-0 bottom-0 w-0.5 pointer-events-none"
                      style={{ left: `${snapshotCompare.splitPct}%`, background: 'var(--accent-brass)' }}
                    />
                    <span className="absolute left-2 bottom-2 px-2 py-0.5 rounded bg-black/75 text-[10px] text-white">
                      3D 毫米体块
                    </span>
                    <span className="absolute right-2 bottom-2 px-2 py-0.5 rounded bg-black/75 text-[10px] text-[#e4c99b]">
                      AI 实拍效果图
                    </span>
                  </div>
                  <input
                    type="range"
                    min={5}
                    max={95}
                    value={snapshotCompare.splitPct}
                    onChange={(e) =>
                      setSnapshotCompare((prev) => (prev ? { ...prev, splitPct: Number(e.target.value) } : null))
                    }
                    className="w-full accent-[var(--accent-brass)] cursor-ew-resize"
                  />
                </div>
              )}
              <div
                ref={mountRef}
                onMouseDown={(e) => {
                  orbitRef.current.dragging = true
                  orbitRef.current.movedPx = 0
                  if (viewMode === 'locked') setViewMode('orbit')
                  orbitRef.current.lastX = e.clientX
                  orbitRef.current.lastY = e.clientY
                }}
                onMouseMove={(e) => {
                  if (!orbitRef.current.dragging) return
                  const dx = e.clientX - orbitRef.current.lastX
                  const dy = e.clientY - orbitRef.current.lastY
                  orbitRef.current.movedPx += Math.hypot(dx, dy)
                  orbitRef.current.lastX = e.clientX
                  orbitRef.current.lastY = e.clientY
                  if (viewMode === 'walk') {
                    walkRef.current.yawRad -= dx * 0.006
                    walkRef.current.pitchRad = Math.max(-1.4, Math.min(1.4, walkRef.current.pitchRad - dy * 0.005))
                    setWalkTick((t) => t + 1)
                  } else {
                    orbitRef.current.yaw += dx * 0.008
                    orbitRef.current.pitch = Math.max(0.08, Math.min(1.4, orbitRef.current.pitch + dy * 0.008))
                  }
                  renderOnce()
                }}
                onMouseUp={(e) => {
                  const moved = orbitRef.current.movedPx
                  orbitRef.current.dragging = false
                  if (moved < 5) {
                    handle3DClickDoor(e)
                  }
                }}
                onMouseLeave={() => {
                  orbitRef.current.dragging = false
                }}
                onWheel={(e) => {
                  if (viewMode === 'walk') {
                    const dir = e.deltaY < 0 ? 1 : -1
                    walkRef.current.eyeMm[0] += Math.cos(walkRef.current.yawRad) * 200 * dir
                    walkRef.current.eyeMm[1] += Math.sin(walkRef.current.yawRad) * 200 * dir
                    renderOnce()
                    setWalkTick((t) => t + 1)
                    return
                  }
                  if (viewMode === 'locked') setViewMode('orbit')
                  const maxOrbitDist = Math.max(24, (Math.max(sceneBounds.width, sceneBounds.height) / 1000) * 3)
                  orbitRef.current.dist = Math.max(2.5, Math.min(maxOrbitDist, orbitRef.current.dist + e.deltaY * 0.005))
                  renderOnce()
                }}
                className="w-full flex-1 rounded-xl overflow-hidden bg-[#0d1017] cursor-grab active:cursor-grabbing"
                style={{ border: '1px solid var(--border-default)' }}
              />
            </div>
          </div>
        </div>

        {/* 底部状态、固定机位变更对照与导出预览条 */}
        <div
          className="px-4 py-2.5 space-y-2 shrink-0"
          style={{ background: 'var(--bg-elevated)', borderTop: '1px solid var(--border-default)' }}
        >
          {impactDiffs.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 text-[11px] bg-amber-500/15 border border-amber-500/35 rounded-lg px-2.5 py-1.5">
              <span className="font-semibold text-amber-500">固定机位变更对照：</span>
              {impactDiffs.map((diff) => {
                const topComp = diff.components[0]
                return (
                  <span
                    key={diff.cameraId}
                    className="px-2 py-0.5 rounded font-mono text-[10px]"
                    style={{ background: 'var(--bg-surface)', color: 'var(--text-primary)' }}
                  >
                    {diff.cameraId}: {topComp ? `${topComp.status} (${topComp.changedPixelCount}px)` : diff.summary}
                  </span>
                )
              })}
            </div>
          )}

          {dxfInfo && dxfInfo.diagnostics.length > 0 && (
            <div className="text-[10px] text-amber-500 bg-amber-500/10 border border-amber-500/30 rounded px-2 py-1 truncate">
              DXF 诊断 ({dxfInfo.diagnostics.length} 项)：{dxfInfo.diagnostics.slice(0, 2).map((d) => d.message).join('；')}
            </div>
          )}

          <div className="flex items-center justify-between gap-4">
            <div className="text-xs flex items-center gap-2 truncate">
              {errorMsg ? (
                <span className="text-rose-500 flex items-center gap-1">
                  <AlertCircle className="w-4 h-4 shrink-0" /> {errorMsg}
                </span>
              ) : (
                <span className="text-emerald-500 flex items-center gap-1">
                  <CheckCircle2 className="w-4 h-4 shrink-0" /> {statusMsg}
                </span>
              )}
            </div>

            {(lastExportPreviews.length > 0 || cadPreviewUrl) && (
              <div className="flex items-center gap-2 shrink-0">
                {cadPreviewUrl && (
                  <div
                    className="flex items-center gap-1.5 px-2 py-1 rounded-lg"
                    style={{ background: 'var(--bg-base)', border: '1px solid var(--accent-brass-border)' }}
                  >
                    <img src={cadPreviewUrl} alt="DraftSeal 国标施工图" className="w-16 h-9 object-cover rounded bg-white" />
                    <div className="text-[10px] leading-tight">
                      <div className="font-mono" style={{ color: 'var(--accent-brass)' }}>
                        plan.dxf
                      </div>
                      <div className={cadQaResult?.qaPassed ? 'text-emerald-500' : 'text-amber-500'}>
                        {cadQaResult
                          ? cadQaResult.qaPassed
                            ? 'DraftSeal QA✓'
                            : `QA 告警 (${cadQaResult.qaIssueCount})`
                          : 'DraftSeal 待检'}
                      </div>
                    </div>
                  </div>
                )}
                {lastExportPreviews.map((item) => {
                  const matchedDiff = impactDiffs.find((d) => d.cameraId === item.cameraId)
                  const bbox = matchedDiff?.components.find((c) => c.changedBBoxPx)?.changedBBoxPx
                  return (
                    <div
                      key={item.bundleId}
                      className="flex items-center gap-1.5 px-2 py-1 rounded-lg"
                      style={{ background: 'var(--bg-base)', border: '1px solid var(--border-default)' }}
                    >
                      <div className="relative w-16 h-9 rounded overflow-hidden">
                        <img
                          src={showRedOverlay ? item.overlayUrl : item.rgbUrl}
                          alt={item.cameraId}
                          className="w-full h-full object-cover"
                        />
                        {bbox && (
                          <div
                            className="absolute border border-amber-400 bg-amber-400/25 pointer-events-none"
                            style={{
                              left: `${(bbox.x / STUDIO_RENDER_PROFILE.width) * 100}%`,
                              top: `${(bbox.y / STUDIO_RENDER_PROFILE.height) * 100}%`,
                              width: `${(bbox.width / STUDIO_RENDER_PROFILE.width) * 100}%`,
                              height: `${(bbox.height / STUDIO_RENDER_PROFILE.height) * 100}%`
                            }}
                          />
                        )}
                      </div>
                      <div className="text-[10px] leading-tight">
                        <div className="font-mono" style={{ color: 'var(--text-primary)' }}>
                          {item.cameraId}
                        </div>
                        <div className="text-rose-500">红字标注: {item.labelCount} 项</div>
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
