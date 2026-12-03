import React, { useEffect, useMemo, useRef, useState } from 'react'
import {
  X,
  Footprints,
  Upload,
  Sparkles,
  Play,
  RefreshCw,
  Trash2,
  CheckCircle2,
  AlertTriangle,
  Film,
  FolderOpen,
  Wand2,
  Loader2,
  ExternalLink,
  Plus,
  Image as ImageIcon,
  MapPin,
  MessageSquareText,
  Copy,
  ChevronDown,
  ChevronUp,
  ShieldCheck
} from 'lucide-react'
import { useWorkbenchStore } from '../store/useWorkbenchStore'
import { buildHomeownerDialogueScript } from '../../../shared/sop/intakeParser'
import {
  buildGrowthTimelapsePrompt,
  checkWaypointCornerWarning,
  syncSegmentsFromWaypoints,
  type GflowProbeResult,
  type SeedanceProbeResult,
  type WalkthroughAssembleResult,
  type WalkthroughSegment,
  type WalkthroughVideoProvider,
  type WalkthroughWaypoint
} from '../../../shared/video/walkthroughTypes'

interface Props {
  open: boolean
  onClose: () => void
}

const DEFAULT_ROOM_NAMES = ['入户玄关', '客厅主视角', '开放餐厨岛台', '走廊转角', '主卧套房', '南向庭院阳台', '茶室书房', '主卫spa']
const FLOOR_OPTIONS = ['1F', '2F', '3F', 'B1', 'B2', '室外庭院']

function createInitialWaypoints(): WalkthroughWaypoint[] {
  return [
    { id: 'wp-1', index: 1, roomName: '入户玄关', floorLabel: '1F', x: 0.16, y: 0.72, lookX: 0.42, lookY: 0.56, eyeHeightMm: 1550 },
    { id: 'wp-2', index: 2, roomName: '客厅主视角', floorLabel: '1F', x: 0.42, y: 0.56, lookX: 0.72, lookY: 0.50, eyeHeightMm: 1550 },
    { id: 'wp-3', index: 3, roomName: '开放餐厨岛台', floorLabel: '1F', x: 0.72, y: 0.50, lookX: 0.68, lookY: 0.24, eyeHeightMm: 1550 },
    { id: 'wp-4', index: 4, roomName: '主卧套房', floorLabel: '2F', x: 0.68, y: 0.24, lookX: 0.85, lookY: 0.22, eyeHeightMm: 1550 }
  ]
}

function formatBytesMb(bytes?: number): string {
  if (!bytes || !Number.isFinite(bytes)) return '0 MB'
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`
}

/**
 * 在浏览器 HTML5 Canvas 中光栅化高清透明小地图底板 PNG（300×210）与红色房主圆点 PNG（26×26），
 * 确保中文标题（PingFang SC）、圆角毛玻璃卡片与虚线路径 100% 跨 Mac/Win 锐利清晰
 */
async function renderMinimapCanvasDataUrls(
  floorplanUrl: string | undefined,
  waypoints: WalkthroughWaypoint[]
): Promise<{ minimapDataUrl: string; dotDataUrl: string }> {
  const mapW = 300
  const mapH = 210
  const innerX = 14
  const innerY = 30
  const innerW = 272
  const innerH = 170

  const canvas = document.createElement('canvas')
  canvas.width = mapW
  canvas.height = mapH
  const ctx = canvas.getContext('2d')!

  // 圆角暗黑毛玻璃底板
  const drawRoundRect = (x: number, y: number, w: number, h: number, r: number) => {
    ctx.beginPath()
    ctx.moveTo(x + r, y)
    ctx.arcTo(x + w, y, x + w, y + h, r)
    ctx.arcTo(x + w, y + h, x, y + h, r)
    ctx.arcTo(x, y + h, x, y, r)
    ctx.arcTo(x, y, x + w, y, r)
    ctx.closePath()
  }

  drawRoundRect(0.5, 0.5, mapW - 1, mapH - 1, 14)
  ctx.fillStyle = 'rgba(12, 12, 16, 0.86)'
  ctx.fill()
  ctx.strokeStyle = 'rgba(212, 180, 131, 0.55)'
  ctx.lineWidth = 1.4
  ctx.stroke()

  // 顶部状态红点与标题
  ctx.beginPath()
  ctx.arc(16, 15, 3.6, 0, Math.PI * 2)
  ctx.fillStyle = '#ef4444'
  ctx.fill()

  ctx.fillStyle = '#e6cb9f'
  ctx.font = '600 10.5px -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif'
  ctx.fillText('LIVE TOUR · 房主实时位置', 26, 18.5)

  // 内部平面图框
  ctx.save()
  drawRoundRect(innerX, innerY, innerW, innerH, 8)
  ctx.fillStyle = '#09090b'
  ctx.fill()
  ctx.clip()

  if (floorplanUrl) {
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image()
        el.crossOrigin = 'anonymous'
        el.onload = () => resolve(el)
        el.onerror = reject
        el.src = floorplanUrl
      })
      const scale = Math.min(innerW / img.width, innerH / img.height)
      const dw = img.width * scale
      const dh = img.height * scale
      ctx.globalAlpha = 0.88
      ctx.drawImage(img, innerX + (innerW - dw) / 2, innerY + (innerH - dh) / 2, dw, dh)
      ctx.globalAlpha = 1
    } catch {
      // ignore image load fallback
    }
  }

  // 绘制暖黄铜虚线漫游路径
  const pts = waypoints.map((w) => ({
    x: innerX + Math.max(0.04, Math.min(0.96, w.x)) * innerW,
    y: innerY + Math.max(0.04, Math.min(0.96, w.y)) * innerH,
    index: w.index
  }))
  if (pts.length >= 2) {
    ctx.beginPath()
    ctx.setLineDash([5, 4])
    ctx.moveTo(pts[0].x, pts[0].y)
    for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y)
    ctx.strokeStyle = '#d4b483'
    ctx.lineWidth = 2.2
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'
    ctx.stroke()
    ctx.setLineDash([])
  }

  // 绘制锚点编号圆圈
  for (const p of pts) {
    ctx.beginPath()
    ctx.arc(p.x, p.y, 7.5, 0, Math.PI * 2)
    ctx.fillStyle = '#141418'
    ctx.fill()
    ctx.strokeStyle = '#d4b483'
    ctx.lineWidth = 1.6
    ctx.stroke()

    ctx.fillStyle = '#f5e6c8'
    ctx.font = '700 8.5px -apple-system, sans-serif'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText(String(p.index), p.x, p.y + 0.5)
  }
  ctx.restore()

  // 内框边框
  drawRoundRect(innerX, innerY, innerW, innerH, 8)
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.12)'
  ctx.lineWidth = 1
  ctx.stroke()

  // 26×26 发光红色房主位置圆点
  const dotCanvas = document.createElement('canvas')
  dotCanvas.width = 26
  dotCanvas.height = 26
  const dctx = dotCanvas.getContext('2d')!
  const grad = dctx.createRadialGradient(13, 13, 3, 13, 13, 12.5)
  grad.addColorStop(0, 'rgba(239, 68, 68, 0.65)')
  grad.addColorStop(1, 'rgba(239, 68, 68, 0)')
  dctx.fillStyle = grad
  dctx.beginPath()
  dctx.arc(13, 13, 12.5, 0, Math.PI * 2)
  dctx.fill()

  dctx.beginPath()
  dctx.arc(13, 13, 5.8, 0, Math.PI * 2)
  dctx.fillStyle = '#ef4444'
  dctx.fill()
  dctx.strokeStyle = '#ffffff'
  dctx.lineWidth = 2
  dctx.stroke()

  return {
    minimapDataUrl: canvas.toDataURL('image/png'),
    dotDataUrl: dotCanvas.toDataURL('image/png')
  }
}

export const WalkthroughStudioModal: React.FC<Props> = ({ open, onClose }) => {
  const { projectName, projectSession, assets, sopState, setDigitalHumanSettings, pushToast } = useWorkbenchStore()
  const [dialoguePanelOpen, setDialoguePanelOpen] = useState(false)
  const [floorplanUrl, setFloorplanUrl] = useState<string>('')
  const [waypoints, setWaypoints] = useState<WalkthroughWaypoint[]>(() => createInitialWaypoints())
  const [selectedWpId, setSelectedWpId] = useState<string>('wp-1')
  const [segments, setSegments] = useState<WalkthroughSegment[]>(() =>
    syncSegmentsFromWaypoints(createInitialWaypoints(), [])
  )

  const [engineMode, setEngineMode] = useState<'l2-seedance' | 'l1-offline'>('l2-seedance')
  const [videoProvider, setVideoProvider] = useState<WalkthroughVideoProvider>('gflow')
  const [gflowProbe, setGflowProbe] = useState<GflowProbeResult | null>(null)
  const [gflowProfile, setGflowProfile] = useState<string>('')
  const [seedanceProbe, setSeedanceProbe] = useState<SeedanceProbeResult | null>(null)
  const [probing, setProbing] = useState(false)
  const [selectedModel, setSelectedModel] = useState('omni-1.2-flash')
  const [resolution, setResolution] = useState<'480p' | '720p' | '1080p'>('720p')

  const [includeMinimap, setIncludeMinimap] = useState(true)
  const [includeBgm, setIncludeBgm] = useState(true)
  const [exportWechatCopy, setExportWechatCopy] = useState(true)
  const [exportJianyingDraft, setExportJianyingDraft] = useState(true)

  const [batchRunning, setBatchRunning] = useState(false)
  const [assembling, setAssembling] = useState(false)
  const [assembleError, setAssembleError] = useState('')
  const [assembleResult, setAssembleResult] = useState<WalkthroughAssembleResult | null>(null)

  // 保存最新状态 refs，避免批量生成长循环读到过期闭包，并支持弹窗关闭时取消后续段落
  const segmentsRef = useRef(segments)
  segmentsRef.current = segments
  const waypointsRef = useRef(waypoints)
  waypointsRef.current = waypoints
  const videoProviderRef = useRef(videoProvider)
  videoProviderRef.current = videoProvider
  const selectedModelRef = useRef(selectedModel)
  selectedModelRef.current = selectedModel
  const resolutionRef = useRef(resolution)
  resolutionRef.current = resolution
  const gflowProfileRef = useRef(gflowProfile)
  gflowProfileRef.current = gflowProfile
  const projectSessionRef = useRef(projectSession)
  projectSessionRef.current = projectSession
  const batchRunIdRef = useRef(0)
  const activeSegRunsRef = useRef<Map<string, string>>(new Map())
  const openRef = useRef(open)
  openRef.current = open
  const prevProjectIdRef = useRef<string | undefined>(projectSession?.projectId)

  const renderAssets = useMemo(
    () => assets.filter((a) => a.previewUrl && (a.category === 'renders' || a.category === 'floorplans')),
    [assets]
  )

  const cornerWarnings = useMemo(() => {
    const list: string[] = []
    for (let i = 0; i < waypoints.length - 1; i++) {
      const w = checkWaypointCornerWarning(waypoints[i], waypoints[i + 1])
      if (w) list.push(w)
    }
    return list
  }, [waypoints])

  // 切换项目时重置平面图、动线锚点、片段与交付结果，防止跨项目串联
  useEffect(() => {
    if (prevProjectIdRef.current !== projectSession?.projectId) {
      prevProjectIdRef.current = projectSession?.projectId
      batchRunIdRef.current += 1
      activeSegRunsRef.current.clear()
      setBatchRunning(false)
      setAssembling(false)
      const initWps = createInitialWaypoints()
      setFloorplanUrl('')
      setWaypoints(initWps)
      setSelectedWpId(initWps[0].id)
      setSegments(syncSegmentsFromWaypoints(initWps, []))
      setAssembleResult(null)
      setAssembleError('')
    }
  }, [projectSession?.projectId])

  useEffect(() => {
    setAssembling(false)
    activeSegRunsRef.current.clear()
  }, [projectSession?.sessionId])

  // 自动同步相邻锚点 -> 首尾帧片段
  useEffect(() => {
    setSegments((prev) => syncSegmentsFromWaypoints(waypoints, prev))
  }, [waypoints])

  // 探测 Google Flow (Omni 1.2 Flash) 与小云雀 Seedance 连接状态
  const runProbeProviders = async () => {
    setProbing(true)
    try {
      const [gf, sd] = await Promise.all([
        window.workbenchApi?.gateway?.probeGflow?.().catch(() => null),
        window.workbenchApi?.gateway?.probeSeedance?.().catch(() => null)
      ])
      if (gf) {
        setGflowProbe(gf)
        if (gf.available && gf.authenticated && !gflowProfileRef.current) {
          setGflowProfile(gf.defaultProfile)
        }
      }
      if (sd) {
        setSeedanceProbe(sd)
      }
    } finally {
      setProbing(false)
    }
  }

  const handleSwitchProvider = (next: WalkthroughVideoProvider) => {
    setVideoProvider(next)
    setEngineMode('l2-seedance')
    if (next === 'gflow') {
      setSelectedModel('omni-1.2-flash')
      if (resolution === '1080p') setResolution('720p')
    } else {
      const keys = seedanceProbe?.available ? seedanceProbe.models.map((m) => m.key) : []
      setSelectedModel(keys.includes('Seedance_2.5_flash') ? 'Seedance_2.5_flash' : keys[0] || 'Seedance_2.5_flash')
    }
  }

  useEffect(() => {
    if (!open) {
      batchRunIdRef.current += 1
      setBatchRunning(false)
      return
    }
    runProbeProviders()
    if (!floorplanUrl) {
      const fp = assets.find((a) => a.category === 'floorplans' && a.previewUrl)
      if (fp?.previewUrl) setFloorplanUrl(fp.previewUrl)
    }
  }, [open])

  // 订阅实时分段生成进度
  useEffect(() => {
    if (!open || !window.workbenchApi?.workspace?.onWalkthroughProgress) return
    return window.workbenchApi.workspace.onWalkthroughProgress((ev) => {
      if (ev.projectId && ev.projectId !== projectSessionRef.current?.projectId) return
      if (ev.sessionId && ev.sessionId !== projectSessionRef.current?.sessionId) return
      if (ev.clientRunId && activeSegRunsRef.current.get(ev.segmentId) !== ev.clientRunId) return

      setSegments((prev) =>
        prev.map((seg) => {
          if (seg.id !== ev.segmentId) return seg
          if (!ev.clientRunId && !activeSegRunsRef.current.has(ev.segmentId) && seg.status !== 'running') {
            return seg
          }
          // 终态单调性守卫：已完成/失败/空闲片段绝不被延迟的中间态进度事件回滚为 running
          if (seg.status !== 'running' && ev.phase !== 'succeeded' && ev.phase !== 'failed') {
            return seg
          }
          return {
            ...seg,
            status:
              ev.phase === 'succeeded'
                ? 'succeeded'
                : ev.phase === 'failed'
                  ? 'failed'
                  : 'running',
            progressMessage: ev.message,
            threadId: ev.threadId ?? seg.threadId,
            runId: ev.runId ?? seg.runId,
            webThreadLink: ev.webThreadLink ?? seg.webThreadLink,
            error: ev.phase === 'failed' ? ev.message : undefined
          }
        })
      )
    })
  }, [open])

  if (!open) return null

  const selectedWp = waypoints.find((w) => w.id === selectedWpId) ?? waypoints[0] ?? null

  const handleUploadFloorplan = (file?: File) => {
    if (!file) return
    const reader = new FileReader()
    reader.onload = () => {
      if (typeof reader.result === 'string') setFloorplanUrl(reader.result)
    }
    reader.readAsDataURL(file)
  }

  const handleUploadWaypointImage = (wpId: string, file?: File) => {
    if (!file) return
    const reader = new FileReader()
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setWaypoints((prev) =>
          prev.map((w) => (w.id === wpId ? { ...w, imageUrl: reader.result as string, imageName: file.name } : w))
        )
      }
    }
    reader.readAsDataURL(file)
  }

  const handleFloorplanClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect()
    const nx = Math.max(0.05, Math.min(0.95, (e.clientX - rect.left) / rect.width))
    const ny = Math.max(0.05, Math.min(0.95, (e.clientY - rect.top) / rect.height))
    const nextIdx = waypoints.length + 1
    const nextId = `wp-${Date.now()}`
    const roomName = DEFAULT_ROOM_NAMES[(nextIdx - 1) % DEFAULT_ROOM_NAMES.length]
    const nextWp: WalkthroughWaypoint = {
      id: nextId,
      index: nextIdx,
      roomName,
      x: nx,
      y: ny,
      lookX: Math.min(0.95, nx + 0.12),
      lookY: Math.max(0.05, ny - 0.08),
      eyeHeightMm: 1550
    }
    setWaypoints((prev) => {
      const updated = prev.map((w, idx) =>
        idx === prev.length - 1 ? { ...w, lookX: nx, lookY: ny } : w
      )
      return [...updated, nextWp]
    })
    setSelectedWpId(nextId)
  }

  const handleAutoFillProjectRenders = () => {
    const renders = assets.filter((a) => a.category === 'renders' && a.previewUrl)
    if (renders.length === 0) return
    setWaypoints((prev) =>
      prev.map((w, idx) => {
        const matched = renders[idx % renders.length]
        return {
          ...w,
          imageUrl: matched.previewUrl,
          imageName: matched.name
        }
      })
    )
  }

  const handleApplyGrowthPreset = () => {
    const renders = assets.filter((a) => a.category === 'renders' && a.previewUrl)
    const startImg = renders[0]?.previewUrl
    const endImg = renders[1]?.previewUrl ?? renders[0]?.previewUrl
    const wp1: WalkthroughWaypoint = {
      id: `wp-growth-1-${Date.now()}`,
      index: 1,
      roomName: '毛坯/白模基准',
      floorLabel: '1F',
      x: 0.45,
      y: 0.52,
      lookX: 0.65,
      lookY: 0.48,
      eyeHeightMm: 1550,
      imageUrl: startImg,
      imageName: renders[0]?.name
    }
    const wp2: WalkthroughWaypoint = {
      id: `wp-growth-2-${Date.now()}`,
      index: 2,
      roomName: '精装成品蜕变',
      floorLabel: '1F',
      x: 0.56,
      y: 0.52,
      lookX: 0.72,
      lookY: 0.48,
      eyeHeightMm: 1550,
      imageUrl: endImg,
      imageName: renders[1]?.name ?? renders[0]?.name
    }
    setWaypoints([wp1, wp2])
    setSelectedWpId(wp1.id)
    setSegments([
      {
        id: `seg_${wp1.id}_${wp2.id}`,
        index: 1,
        fromWaypointId: wp1.id,
        toWaypointId: wp2.id,
        fromRoom: wp1.roomName,
        toRoom: wp2.roomName,
        title: '01 · 毛坯/白模 → 精装施工生长蜕变',
        prompt: buildGrowthTimelapsePrompt('客厅主空间'),
        durationSec: 6,
        singleRoomExplore: false,
        status: 'idle'
      }
    ])
  }

  const handleRemoveWaypoint = (id: string) => {
    const filtered = waypoints.filter((w) => w.id !== id).map((w, i) => ({ ...w, index: i + 1 }))
    setWaypoints(filtered)
    if (selectedWpId === id && filtered.length > 0) {
      setSelectedWpId(filtered[0].id)
    }
  }

  const renderSingleSegmentById = async (segId: string) => {
    const session = projectSessionRef.current
    if (!window.workbenchApi?.workspace?.renderWalkthroughSegment || !session) {
      const bridgeErr = '浏览器预览模式未连接 Electron 桌面桥接或未初始化项目，请在桌面端运行漫游生成与合成。'
      setAssembleError(bridgeErr)
      setSegments((prev) =>
        prev.map((s) =>
          s.id === segId
            ? {
                ...s,
                status: 'failed',
                error: bridgeErr,
                progressMessage: bridgeErr
              }
            : s
        )
      )
      return
    }
    const seg = segmentsRef.current.find((s) => s.id === segId)
    if (!seg) return

    const latestWaypoints = waypointsRef.current
    const wpA = latestWaypoints.find((w) => w.id === seg.fromWaypointId)
    const wpB = latestWaypoints.find((w) => w.id === seg.toWaypointId)
    const omitEndFrame = Boolean(seg.singleRoomExplore)
    if (!wpA?.imageUrl || (!omitEndFrame && !wpB?.imageUrl)) {
      const errorText = omitEndFrame
        ? `请先为「${seg.fromRoom}」上传/绑定首帧关键帧效果图`
        : `请先为「${seg.fromRoom}」和「${seg.toRoom}」上传/绑定关键帧效果图`
      setSegments((prev) =>
        prev.map((s) =>
          s.id === seg.id
            ? {
                ...s,
                status: 'failed',
                error: errorText,
                progressMessage: errorText
              }
            : s
        )
      )
      return
    }

    const clientRunId = `wtrun_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`
    activeSegRunsRef.current.set(seg.id, clientRunId)

    setSegments((prev) =>
      prev.map((s) =>
        s.id === seg.id
          ? {
              ...s,
              status: 'running',
              progressMessage: omitEndFrame ? '正在初始化单房多视角探索任务...' : '正在初始化首尾帧任务...',
              error: undefined
            }
          : s
      )
    )

    const activeSessionId = session.sessionId
    const activeProjectId = session.projectId
    const currentProvider = videoProviderRef.current
    const currentModel = selectedModelRef.current
    const currentResolution = resolutionRef.current
    const currentProfile = gflowProfileRef.current

    try {
      const res = await window.workbenchApi.workspace.renderWalkthroughSegment(
        {
          segmentId: seg.id,
          clientRunId,
          title: seg.title,
          prompt: seg.prompt,
          startImageSource: wpA.imageUrl,
          endImageSource: omitEndFrame ? undefined : wpB?.imageUrl,
          provider: currentProvider,
          gflowProfile: currentProvider === 'gflow' ? currentProfile || undefined : undefined,
          model: currentModel,
          resolution: currentResolution,
          durationSec: seg.durationSec
        },
        session
      )

      if (
        projectSessionRef.current?.sessionId !== activeSessionId ||
        projectSessionRef.current?.projectId !== activeProjectId ||
        activeSegRunsRef.current.get(seg.id) !== clientRunId
      ) {
        return
      }

      setSegments((prev) =>
        prev.map((s) =>
          s.id === seg.id
            ? {
                ...s,
                status: res.status,
                videoPath: res.videoPath ?? s.videoPath,
                videoPreviewUrl: res.videoPreviewUrl ?? s.videoPreviewUrl,
                threadId: res.threadId ?? s.threadId,
                runId: res.runId ?? s.runId,
                webThreadLink: res.webThreadLink ?? s.webThreadLink,
                error: res.error,
                progressMessage: res.status === 'succeeded' ? '首尾帧漫游段已完成' : res.error
              }
            : s
        )
      )

      // 刷新最新余额
      if (openRef.current) {
        runProbeProviders()
      }
    } catch (err) {
      if (
        projectSessionRef.current?.sessionId !== activeSessionId ||
        projectSessionRef.current?.projectId !== activeProjectId ||
        activeSegRunsRef.current.get(seg.id) !== clientRunId
      ) {
        return
      }
      const msg = err instanceof Error ? err.message : String(err)
      setSegments((prev) =>
        prev.map((s) =>
          s.id === seg.id
            ? {
                ...s,
                status: 'failed',
                error: msg,
                progressMessage: `分段生成失败：${msg}`
              }
            : s
        )
      )
    } finally {
      if (activeSegRunsRef.current.get(seg.id) === clientRunId) {
        activeSegRunsRef.current.delete(seg.id)
      }
    }
  }

  const renderSingleSegment = async (seg: WalkthroughSegment) => {
    await renderSingleSegmentById(seg.id)
  }

  const handleBatchRenderAllSeedance = async () => {
    if (!window.workbenchApi?.workspace?.renderWalkthroughSegment || !projectSessionRef.current) {
      setAssembleError('浏览器预览模式未连接 Electron 桌面桥接或未初始化项目，请在桌面端运行漫游生成与合成。')
      return
    }
    const pendingIds = segmentsRef.current.filter((s) => s.status !== 'succeeded').map((s) => s.id)
    if (pendingIds.length === 0) return
    const runId = ++batchRunIdRef.current
    setBatchRunning(true)
    try {
      for (const segId of pendingIds) {
        if (batchRunIdRef.current !== runId) break
        await renderSingleSegmentById(segId)
      }
    } finally {
      if (batchRunIdRef.current === runId) {
        setBatchRunning(false)
      }
    }
  }

  const handleAssembleFinalVideo = async () => {
    const session = projectSessionRef.current
    if (!window.workbenchApi?.workspace?.assembleWalkthrough || !session) {
      setAssembleError('浏览器预览模式未连接 Electron 桌面桥接或未初始化项目，请在桌面端运行漫游生成与合成。')
      return
    }
    const activeSessionId = session.sessionId
    const activeProjectId = session.projectId
    setAssembleError('')
    setAssembling(true)
    try {
      // L2 模式检查是否至少有一段已生成的 Seedance 视频；全部未生成则给出清晰提示
      if (engineMode === 'l2-seedance') {
        const readyCount = segments.filter((s) => s.status === 'succeeded' && s.videoPath).length
        if (readyCount === 0) {
          throw new Error('请先点击「① 批量生成 Seedance 首尾帧」或单段「生成此段」，或切至「L1 离线极速预演（0 积分）」立即合成！')
        }
      }

      let minimapDataUrl: string | undefined
      let dotDataUrl: string | undefined
      if (includeMinimap) {
        const rendered = await renderMinimapCanvasDataUrls(floorplanUrl || undefined, waypoints)
        if (
          projectSessionRef.current?.sessionId !== activeSessionId ||
          projectSessionRef.current?.projectId !== activeProjectId
        ) {
          return
        }
        minimapDataUrl = rendered.minimapDataUrl
        dotDataUrl = rendered.dotDataUrl
      }

      const res = await window.workbenchApi.workspace.assembleWalkthrough(
        {
          projectTitle: projectName || '造境全屋方案',
          mode: engineMode,
          floorplanImageSource: floorplanUrl || undefined,
          waypoints,
          segments: segments.map((s) => {
            const wpA = waypoints.find((w) => w.id === s.fromWaypointId)
            const wpB = waypoints.find((w) => w.id === s.toWaypointId)
            return {
              id: s.id,
              title: s.title,
              fromRoom: s.fromRoom,
              toRoom: s.toRoom,
              durationSec: s.durationSec,
              singleRoomExplore: Boolean(s.singleRoomExplore),
              videoPath: s.videoPath,
              startImageSource: wpA?.imageUrl,
              endImageSource: wpB?.imageUrl
            }
          }),
          includeMinimap,
          includeSubtitles: false,
          includeBgm,
          exportWechatCopy,
          exportJianyingDraft,
          openFolderAfterExport: true,
          minimapOverlayDataUrl: minimapDataUrl,
          dotOverlayDataUrl: dotDataUrl
        },
        session
      )
      if (
        projectSessionRef.current?.sessionId !== activeSessionId ||
        projectSessionRef.current?.projectId !== activeProjectId
      ) {
        return
      }
      setAssembleResult(res)
    } catch (err) {
      if (
        projectSessionRef.current?.sessionId !== activeSessionId ||
        projectSessionRef.current?.projectId !== activeProjectId
      ) {
        return
      }
      setAssembleError(err instanceof Error ? err.message : String(err))
    } finally {
      if (
        projectSessionRef.current?.sessionId === activeSessionId &&
        projectSessionRef.current?.projectId === activeProjectId
      ) {
        setAssembling(false)
      }
    }
  }

  const readySeedanceCount = segments.filter((s) => s.status === 'succeeded' && s.videoPath).length
  const totalSec = segments.reduce((acc, s) => acc + s.durationSec, 0)

  return (
    <div
      className="fixed inset-0 z-50 flex flex-col"
      style={{ background: 'var(--bg-canvas)', color: 'var(--text-primary)' }}
    >
      {/* 顶栏（避让 macOS 交通灯 + 拖动支持） */}
      <div className="wb-header app-drag-region h-[52px] shrink-0 pl-[78px] pr-5 flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div
            className="w-8 h-8 rounded-[9px] shrink-0 flex items-center justify-center"
            style={{ background: 'var(--accent-brass-soft)', border: '1px solid var(--accent-brass-border)' }}
          >
            <Footprints className="w-4 h-4" style={{ color: 'var(--accent-brass)' }} />
          </div>
          <div className="min-w-0">
            <div className="text-[14px] font-semibold flex items-center gap-2 truncate">
              <span>房主第一视角 · 全屋动态漫游工作室</span>
              <span
                className="hidden 2xl:inline-block text-[10px] px-2 py-0.5 rounded font-normal"
                style={{ background: 'var(--accent-brass-soft)', color: 'var(--accent-brass)' }}
              >
                Google Flow (Omni 1.2 Flash) / 小云雀 Seedance 首尾帧一镜到底 · 实时小地图
              </span>
            </div>
            <div className="text-[10px] truncate" style={{ color: 'var(--text-muted)' }}>
              在平面图点出房主行走动线 → 首尾帧分段生成（优先 Omni 1.2 Flash 省成本，支持单段重跑）→ 自动拼接 + 实时红点小地图 + 微信版
            </div>
          </div>
        </div>

        <div className="app-no-drag shrink-0 flex items-center gap-2">
          {/* 实时引擎连接状态 */}
          <button
            onClick={runProbeProviders}
            disabled={probing}
            className="wb-btn-secondary h-[30px] px-2.5 rounded-[9px] text-[11px] flex items-center gap-1.5 cursor-pointer"
            title="点击刷新 Google Flow 与小云雀连接状态"
          >
            <span
              className={`w-2 h-2 rounded-full shrink-0 ${
                videoProvider === 'gflow'
                  ? gflowProbe?.available && gflowProbe.authenticated
                    ? 'bg-emerald-400'
                    : 'bg-amber-400'
                  : seedanceProbe?.available && seedanceProbe.loggedIn
                    ? 'bg-emerald-400'
                    : 'bg-amber-400'
              }`}
            />
            {probing ? (
              <span>检测中...</span>
            ) : videoProvider === 'gflow' ? (
              gflowProbe?.available && gflowProbe.authenticated ? (
                <span>gflow 在线 · {gflowProfile || gflowProbe.defaultProfile}</span>
              ) : (
                <span>gflow 未登录</span>
              )
            ) : seedanceProbe?.available && seedanceProbe.loggedIn ? (
              <span className="tabular-nums">
                小云雀在线 · <strong>{seedanceProbe.creditBalance ?? '--'}</strong> 积分
              </span>
            ) : (
              <span>小云雀未配置 Key</span>
            )}
            <RefreshCw className={`w-3 h-3 opacity-60 ${probing ? 'animate-spin' : ''}`} />
          </button>

          {/* 3 档引擎切换（Google Flow Omni 1.2 Flash 省成本首选 / 小云雀 Seedance / L1 本地 0 积分） */}
          <div className="wb-seg-track flex items-center p-[2px] rounded-full">
            <button
              onClick={() => handleSwitchProvider('gflow')}
              className={`px-2.5 py-1 rounded-full text-[11px] cursor-pointer ${
                engineMode === 'l2-seedance' && videoProvider === 'gflow' ? 'wb-btn-primary' : 'opacity-75 hover:opacity-100'
              }`}
              title="优先调用本地 Google Flow Omni 1.2 Flash，大幅节省小云雀积分"
            >
              gflow · Omni 1.2 Flash
            </button>
            <button
              onClick={() => handleSwitchProvider('seedance')}
              className={`px-2.5 py-1 rounded-full text-[11px] cursor-pointer ${
                engineMode === 'l2-seedance' && videoProvider === 'seedance' ? 'wb-btn-primary' : 'opacity-75 hover:opacity-100'
              }`}
            >
              小云雀 · Seedance
            </button>
            <button
              onClick={() => setEngineMode('l1-offline')}
              className={`px-2.5 py-1 rounded-full text-[11px] cursor-pointer ${
                engineMode === 'l1-offline' ? 'wb-btn-primary' : 'opacity-75 hover:opacity-100'
              }`}
            >
              L1 本地预演
            </button>
          </div>

          {engineMode === 'l2-seedance' && (
            <>
              <select
                value={selectedModel}
                onChange={(e) => setSelectedModel(e.target.value)}
                className="apple-input h-[30px] rounded-[9px] px-2 text-[11px]"
              >
                {videoProvider === 'gflow' ? (
                  <>
                    <option value="omni-1.2-flash">Omni 1.2 Flash（推荐）</option>
                    <option value="omni-flash">Omni Flash</option>
                    <option value="veo-lite">Veo 3.1 Lite</option>
                    <option value="veo-fast">Veo 3.1 Fast</option>
                  </>
                ) : seedanceProbe?.available && seedanceProbe.models.length > 0 ? (
                  seedanceProbe.models.map((m) => (
                    <option key={m.key} value={m.key}>
                      {m.name}
                    </option>
                  ))
                ) : (
                  <>
                    <option value="Seedance_2.5_flash">Seedance 2.5 Flash</option>
                    <option value="Seedance_2.5">Seedance 2.5</option>
                    <option value="seedance2.0_fast_vision">Seedance 2.0 Fast VIP</option>
                    <option value="Seedance_2.0_mini">Seedance 2.0 Mini</option>
                  </>
                )}
              </select>
              {videoProvider === 'gflow' && gflowProbe?.available && gflowProbe.profiles.length > 1 && (
                <select
                  value={gflowProfile}
                  onChange={(e) => setGflowProfile(e.target.value)}
                  className="apple-input h-[30px] rounded-[9px] px-2 text-[11px]"
                  title="选择 Google Flow 账号"
                >
                  {gflowProbe.profiles.map((p) => (
                    <option key={p.name} value={p.name}>
                      {p.name}
                    </option>
                  ))}
                </select>
              )}
              <select
                value={resolution}
                onChange={(e) => setResolution(e.target.value as '480p' | '720p' | '1080p')}
                className="apple-input h-[30px] rounded-[9px] px-2 text-[11px]"
              >
                <option value="480p">{videoProvider === 'gflow' ? '360p 极速' : '480p 极速'}</option>
                <option value="720p">720p 标准</option>
                {videoProvider === 'seedance' && <option value="1080p">1080p 高清</option>}
              </select>
            </>
          )}

          <button onClick={onClose} className="wb-btn-secondary p-1.5 rounded-[9px] cursor-pointer" title="关闭（Esc）">
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* 主体双栏 */}
      <div className="flex-1 flex min-h-0 overflow-hidden">
        {/* 左侧：2D 平面图一笔画动线规划 */}
        <div
          className="w-[45%] min-w-[440px] flex flex-col p-4 gap-3 overflow-y-auto"
          style={{ background: 'var(--bg-base)', borderRight: '1px solid var(--border-default)' }}
        >
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="text-[12.5px] font-semibold flex items-center gap-1.5">
              <MapPin className="w-3.5 h-3.5" style={{ color: 'var(--accent-brass)' }} />
              <span>第一步：平面图点击规划房主行走路线（共 {waypoints.length} 点）</span>
            </div>
            <div className="flex items-center gap-1.5">
              <label className="wb-btn-secondary px-2.5 py-1 rounded-[8px] text-[11px] flex items-center gap-1 cursor-pointer">
                <Upload className="w-3 h-3" style={{ color: 'var(--accent-brass)' }} />
                <span>{floorplanUrl ? '换平面图' : '上传平面图'}</span>
                <input
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => handleUploadFloorplan(e.target.files?.[0])}
                />
              </label>
              {renderAssets.length > 0 && (
                <button
                  onClick={handleAutoFillProjectRenders}
                  className="wb-btn-secondary px-2.5 py-1 rounded-[8px] text-[11px] flex items-center gap-1 cursor-pointer"
                  style={{ color: 'var(--accent-brass)' }}
                >
                  <ImageIcon className="w-3 h-3" /> 载入项目效果图
                </button>
              )}
              <button
                onClick={handleApplyGrowthPreset}
                className="wb-btn-secondary px-2.5 py-1 rounded-[8px] text-[11px] flex items-center gap-1 cursor-pointer"
                style={{ color: 'var(--accent-brass)', borderColor: 'var(--accent-brass-border)' }}
                title="一键切换同机位「毛坯/白模 → 精装成品」施工生长延时动画模板"
              >
                <Sparkles className="w-3 h-3" /> 毛坯→精装生长
              </button>
              <button
                onClick={() => {
                  const init = createInitialWaypoints()
                  setWaypoints(init)
                  setSelectedWpId(init[0].id)
                }}
                className="wb-btn-secondary px-2 py-1 rounded-[8px] text-[11px] cursor-pointer"
                title="重置为 4 点示例动线"
              >
                重置
              </button>
            </div>
          </div>

          {/* 可交互 2D 平面图画板 */}
          <div
            onClick={handleFloorplanClick}
            className="relative aspect-[16/10] w-full rounded-[14px] overflow-hidden cursor-crosshair select-none shrink-0"
            style={{ background: 'var(--bg-canvas)', border: '1px solid var(--border-default)' }}
            title="点击平面图任意位置追加房主行走锚点"
          >
            {floorplanUrl ? (
              <img src={floorplanUrl} alt="户型平面图" className="w-full h-full object-contain pointer-events-none" />
            ) : (
              <div
                className="w-full h-full flex items-start justify-center pt-3 px-3 pointer-events-none text-[11px]"
                style={{ color: 'var(--text-muted)' }}
              >
                <div
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg"
                  style={{ background: 'var(--bg-elevated)', border: '1px solid var(--border-subtle)' }}
                >
                  <Footprints className="w-3.5 h-3.5 shrink-0 opacity-70" style={{ color: 'var(--accent-brass)' }} />
                  <span>可直接点击此区域标定房主路径，或点击上方「上传平面图」</span>
                </div>
              </div>
            )}

            {/* SVG 漫游路径与视线扇形叠加 */}
            <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute inset-0 w-full h-full pointer-events-none">
              {waypoints.length >= 2 && (
                <polyline
                  points={waypoints.map((w) => `${w.x * 100},${w.y * 100}`).join(' ')}
                  fill="none"
                  stroke="#d4b483"
                  strokeWidth="0.9"
                  strokeDasharray="2.2 1.6"
                />
              )}
              {waypoints.map((w, i) => {
                const next = waypoints[i + 1]
                const dx = next ? next.x - w.x : w.lookX - w.x
                const dy = next ? next.y - w.y : w.lookY - w.y
                const angle = Math.atan2(dy, dx)
                const len = 7.5
                const spread = 0.42
                const x1 = w.x * 100 + Math.cos(angle - spread) * len
                const y1 = w.y * 100 + Math.sin(angle - spread) * len
                const x2 = w.x * 100 + Math.cos(angle + spread) * len
                const y2 = w.y * 100 + Math.sin(angle + spread) * len
                return (
                  <polygon
                    key={`fov-${w.id}`}
                    points={`${w.x * 100},${w.y * 100} ${x1},${y1} ${x2},${y2}`}
                    fill="rgba(239, 68, 68, 0.24)"
                  />
                )
              })}
            </svg>

            {/* 可点击锚点图钉 */}
            {waypoints.map((w) => {
              const active = w.id === selectedWp?.id
              return (
                <button
                  key={w.id}
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation()
                    setSelectedWpId(w.id)
                  }}
                  style={{ left: `${w.x * 100}%`, top: `${w.y * 100}%` }}
                  className={`absolute -translate-x-1/2 -translate-y-1/2 flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold shadow-lg transition-transform cursor-pointer ${
                    active
                      ? 'bg-red-500 text-white scale-110 ring-2 ring-white/80 z-20'
                      : 'bg-[#141418]/90 text-[#f3dfb8] border border-[#d4b483]/70 hover:scale-105 z-10'
                  }`}
                >
                  <span>P{w.index}</span>
                  <span className="max-w-[68px] truncate font-normal">{w.roomName}</span>
                </button>
              )
            })}

            <div className="absolute bottom-2 left-2 px-2 py-0.5 rounded-md bg-black/70 text-[10px] text-[#e4c99b] pointer-events-none flex items-center gap-1">
              <Plus className="w-3 h-3" /> 点击平面图空白处追加下一个行走锚点
            </div>
          </div>

          {/* 防穿墙拐角提醒 */}
          {cornerWarnings.length > 0 && (
            <div className="rounded-[10px] bg-amber-500/15 border border-amber-500/35 px-3 py-2 text-[10.5px] text-amber-400 space-y-1">
              <div className="font-semibold flex items-center gap-1.5">
                <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                拐角防穿墙智能提示
              </div>
              {cornerWarnings.map((msg, idx) => (
                <div key={idx} className="leading-relaxed opacity-90">
                  • {msg}
                </div>
              ))}
            </div>
          )}

          {/* 选中锚点属性 + 关键帧绑定 */}
          {selectedWp && (
            <div
              className="rounded-[14px] p-3.5 space-y-3"
              style={{ background: 'var(--bg-elevated)', border: '1px solid var(--border-default)' }}
            >
              <div className="flex items-center justify-between">
                <div className="text-[12px] font-semibold flex items-center gap-2">
                  <span
                    className="px-2 py-0.5 rounded font-mono text-[10.5px]"
                    style={{ background: 'var(--accent-brass-soft)', color: 'var(--accent-brass)' }}
                  >
                    锚点 P{selectedWp.index}
                  </span>
                  <span>空间名称与关键帧效果图绑定</span>
                </div>
                {waypoints.length > 2 && (
                  <button
                    onClick={() => handleRemoveWaypoint(selectedWp.id)}
                    className="p-1 rounded hover:bg-rose-500/20 text-rose-400 cursor-pointer"
                    title="删除该锚点"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              <div className="grid grid-cols-4 gap-2 text-[11px]">
                <label className="col-span-2 space-y-1">
                  <span style={{ color: 'var(--text-muted)' }}>房间 / 视角名称</span>
                  <input
                    value={selectedWp.roomName}
                    onChange={(e) =>
                      setWaypoints((prev) =>
                        prev.map((w) => (w.id === selectedWp.id ? { ...w, roomName: e.target.value } : w))
                      )
                    }
                    className="apple-input w-full rounded-lg px-2.5 py-1.5"
                  />
                </label>
                <label className="space-y-1">
                  <span style={{ color: 'var(--text-muted)' }}>所属楼层</span>
                  <select
                    value={selectedWp.floorLabel || '1F'}
                    onChange={(e) =>
                      setWaypoints((prev) =>
                        prev.map((w) => (w.id === selectedWp.id ? { ...w, floorLabel: e.target.value } : w))
                      )
                    }
                    className="apple-input w-full rounded-lg px-2 py-1.5 font-mono"
                  >
                    {FLOOR_OPTIONS.map((fl) => (
                      <option key={fl} value={fl}>
                        {fl}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="space-y-1">
                  <span style={{ color: 'var(--text-muted)' }}>眼高 (mm)</span>
                  <input
                    type="number"
                    min={1100}
                    max={1900}
                    step={50}
                    value={selectedWp.eyeHeightMm}
                    onChange={(e) =>
                      setWaypoints((prev) =>
                        prev.map((w) =>
                          w.id === selectedWp.id ? { ...w, eyeHeightMm: Number(e.target.value) || 1550 } : w
                        )
                      )
                    }
                    className="apple-input w-full rounded-lg px-2.5 py-1.5 font-mono"
                  />
                </label>
              </div>

              <div className="flex items-center gap-3">
                <div
                  className="w-36 h-[88px] rounded-[10px] overflow-hidden shrink-0 flex items-center justify-center"
                  style={{ background: 'var(--bg-canvas)', border: '1px solid var(--border-default)' }}
                >
                  {selectedWp.imageUrl ? (
                    <img src={selectedWp.imageUrl} alt={selectedWp.roomName} className="w-full h-full object-cover" />
                  ) : (
                    <span className="text-[10px] text-center px-2" style={{ color: 'var(--text-muted)' }}>
                      未绑定效果图
                    </span>
                  )}
                </div>
                <div className="flex-1 space-y-2">
                  <label className="wb-btn-primary w-full py-1.5 rounded-[9px] text-[11px] flex items-center justify-center gap-1.5 cursor-pointer">
                    <Upload className="w-3.5 h-3.5" />
                    <span>{selectedWp.imageUrl ? '更换此锚点效果图' : '上传此锚点高清效果图'}</span>
                    <input
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={(e) => handleUploadWaypointImage(selectedWp.id, e.target.files?.[0])}
                    />
                  </label>
                  {renderAssets.length > 0 && (
                    <select
                      value=""
                      onChange={(e) => {
                        const found = renderAssets.find((a) => a.id === e.target.value)
                        if (found?.previewUrl) {
                          setWaypoints((prev) =>
                            prev.map((w) =>
                              w.id === selectedWp.id
                                ? { ...w, imageUrl: found.previewUrl, imageName: found.name }
                                : w
                            )
                          )
                        }
                      }}
                      className="apple-input w-full rounded-lg px-2 py-1.5 text-[10.5px]"
                    >
                      <option value="">或从当前项目资产中快速选取...</option>
                      {renderAssets.map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.name}
                        </option>
                      ))}
                    </select>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* 锚点顺序总览条 */}
          <div className="grid grid-cols-4 gap-2">
            {waypoints.map((w) => (
              <button
                key={w.id}
                onClick={() => setSelectedWpId(w.id)}
                className="wb-card-interactive rounded-[10px] p-1.5 text-left cursor-pointer"
                style={
                  w.id === selectedWp?.id
                    ? { borderColor: 'var(--accent-brass-border)', background: 'var(--accent-brass-soft)' }
                    : undefined
                }
              >
                <div
                  className="h-12 rounded-[7px] overflow-hidden mb-1 flex items-center justify-center"
                  style={{ background: 'var(--bg-canvas)' }}
                >
                  {w.imageUrl ? (
                    <img src={w.imageUrl} alt={w.roomName} className="w-full h-full object-cover" />
                  ) : (
                    <span className="text-[9px]" style={{ color: 'var(--text-muted)' }}>
                      待绑图
                    </span>
                  )}
                </div>
                <div className="text-[10px] font-medium truncate">
                  {w.floorLabel ? `[${w.floorLabel}] ` : ''}P{w.index} · {w.roomName}
                </div>
              </button>
            ))}
          </div>
        </div>

        {/* 右侧：首尾帧分段生成轨 + 最终一镜到底合成与播放器 */}
        <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
          <div className="flex-1 overflow-y-auto p-4 space-y-3">
            <div className="flex items-center justify-between flex-wrap gap-2">
              <div className="text-[12.5px] font-semibold flex items-center gap-2">
                <Film className="w-4 h-4" style={{ color: 'var(--accent-brass)' }} />
                <span>
                  第二步：首尾帧分镜漫游轨（共 {segments.length} 段 · 预计成片 ~{totalSec}s）
                </span>
              </div>
              {engineMode === 'l2-seedance' && (
                <div className="flex items-center gap-2 text-[11px] font-mono">
                  <span
                    className="px-2 py-0.5 rounded-full text-[10px]"
                    style={{ background: 'var(--accent-brass-soft)', color: 'var(--accent-brass)' }}
                    title={
                      videoProvider === 'gflow'
                        ? 'Google Flow Omni 1.2 Flash 约 15 积分/段（支持单房无尾帧最长 15s）'
                        : '小云雀 Seedance 约 75 积分/段'
                    }
                  >
                    预计 ~{segments.length * (videoProvider === 'gflow' ? 15 : 75)} 积分
                  </span>
                  <span style={{ color: 'var(--text-muted)' }}>
                    已就绪 {readySeedanceCount} / {segments.length} 段
                  </span>
                </div>
              )}
            </div>

            {segments.map((seg) => {
              const wpA = waypoints.find((w) => w.id === seg.fromWaypointId)
              const wpB = waypoints.find((w) => w.id === seg.toWaypointId)
              return (
                <div
                  key={seg.id}
                  className="rounded-[14px] p-3.5 space-y-2.5"
                  style={{ background: 'var(--bg-elevated)', border: '1px solid var(--border-default)' }}
                >
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className="px-2 py-0.5 rounded font-mono text-[10.5px] shrink-0"
                        style={{ background: 'var(--accent-brass-soft)', color: 'var(--accent-brass)' }}
                      >
                        段 {seg.index}
                      </span>
                      <span className="text-[12.5px] font-semibold truncate">{seg.title}</span>
                      {seg.status === 'succeeded' && <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0" />}
                      {seg.status === 'running' && <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" style={{ color: 'var(--accent-brass)' }} />}
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0 flex-wrap">
                      <label
                        className="inline-flex items-center gap-1 text-[10.5px] px-2 py-1 rounded-lg cursor-pointer select-none"
                        style={{
                          background: seg.singleRoomExplore ? 'var(--accent-brass-soft)' : 'var(--bg-canvas)',
                          border: `1px solid ${seg.singleRoomExplore ? 'var(--accent-brass-border)' : 'var(--border-default)'}`,
                          color: seg.singleRoomExplore ? 'var(--accent-brass)' : 'var(--text-secondary)'
                        }}
                        title="省略尾帧：适合单房间多视角环视探索（Omni 1.2 Flash 支持 5–15 秒长镜头）"
                      >
                        <input
                          type="checkbox"
                          checked={Boolean(seg.singleRoomExplore)}
                          onChange={(e) =>
                            setSegments((prev) =>
                              prev.map((s) =>
                                s.id === seg.id ? { ...s, singleRoomExplore: e.target.checked } : s
                              )
                            )
                          }
                          className="accent-[#d4b483] cursor-pointer"
                        />
                        <span>单房无尾帧</span>
                      </label>
                      <select
                        value={seg.durationSec}
                        onChange={(e) =>
                          setSegments((prev) =>
                            prev.map((s) => (s.id === seg.id ? { ...s, durationSec: Number(e.target.value) } : s))
                          )
                        }
                        className="apple-input rounded-lg px-2 py-1 text-[10.5px] font-mono"
                      >
                        <option value={4}>4 秒</option>
                        <option value={5}>5 秒</option>
                        <option value={6}>6 秒</option>
                        <option value={8}>8 秒</option>
                        <option value={10}>10 秒</option>
                        <option value={12}>12 秒</option>
                        <option value={15}>15 秒</option>
                      </select>

                      {engineMode === 'l2-seedance' && (
                        <button
                          disabled={seg.status === 'running' || batchRunning}
                          onClick={() => renderSingleSegment(seg)}
                          className="wb-btn-secondary px-2.5 py-1 rounded-lg text-[11px] flex items-center gap-1 cursor-pointer disabled:opacity-45"
                          style={{ color: 'var(--accent-brass)' }}
                        >
                          {seg.status === 'running' ? (
                            <Loader2 className="w-3 h-3 animate-spin" />
                          ) : (
                            <Sparkles className="w-3 h-3" />
                          )}
                          <span>{seg.status === 'succeeded' ? '单独重跑' : '生成此段'}</span>
                        </button>
                      )}
                    </div>
                  </div>

                  {/* 首帧 -> 尾帧缩略图 + 运镜提示词 */}
                  <div className="grid grid-cols-12 gap-2.5 items-stretch">
                    <div className="col-span-5 flex items-center gap-1.5">
                      <div
                        className="flex-1 h-20 rounded-[9px] overflow-hidden relative flex items-center justify-center"
                        style={{ background: 'var(--bg-canvas)', border: '1px solid var(--border-default)' }}
                      >
                        {wpA?.imageUrl ? (
                          <img src={wpA.imageUrl} alt={seg.fromRoom} className="w-full h-full object-cover" />
                        ) : (
                          <span className="text-[9.5px]" style={{ color: 'var(--text-muted)' }}>
                            缺首帧
                          </span>
                        )}
                        <span className="absolute bottom-1 left-1 px-1.5 py-0.5 rounded bg-black/70 text-[9px] text-white">
                          首帧 · {seg.fromRoom}
                        </span>
                      </div>
                      <span className="text-xs font-bold opacity-60">→</span>
                      <div
                        className="flex-1 h-20 rounded-[9px] overflow-hidden relative flex items-center justify-center"
                        style={{
                          background: 'var(--bg-canvas)',
                          border: `1px ${seg.singleRoomExplore ? 'dashed' : 'solid'} var(--border-default)`,
                          opacity: seg.singleRoomExplore ? 0.55 : 1
                        }}
                      >
                        {seg.singleRoomExplore ? (
                          <span className="text-[9.5px] text-center px-2" style={{ color: 'var(--accent-brass)' }}>
                            AI 自由多视角环视
                            <br />
                            (无尾帧约束)
                          </span>
                        ) : wpB?.imageUrl ? (
                          <img src={wpB.imageUrl} alt={seg.toRoom} className="w-full h-full object-cover" />
                        ) : (
                          <span className="text-[9.5px]" style={{ color: 'var(--text-muted)' }}>
                            缺尾帧
                          </span>
                        )}
                        <span className="absolute bottom-1 left-1 px-1.5 py-0.5 rounded bg-black/70 text-[9px] text-white">
                          {seg.singleRoomExplore ? '单房探索' : `尾帧 · ${seg.toRoom}`}
                        </span>
                      </div>
                    </div>

                    <div className="col-span-7 flex flex-col">
                      <textarea
                        rows={3}
                        value={seg.prompt}
                        onChange={(e) =>
                          setSegments((prev) =>
                            prev.map((s) => (s.id === seg.id ? { ...s, prompt: e.target.value } : s))
                          )
                        }
                        className="apple-input w-full h-full rounded-[9px] p-2 text-[10.5px] leading-relaxed resize-none"
                      />
                    </div>
                  </div>

                  {/* 状态 / 进度 / 链接 / 单段预览播放器 */}
                  {(seg.progressMessage || seg.error) && (
                    <div className="flex items-center justify-between text-[10.5px]">
                      <span className={seg.status === 'failed' ? 'text-rose-500' : ''} style={seg.status !== 'failed' ? { color: 'var(--text-secondary)' } : undefined}>
                        {seg.progressMessage || seg.error}
                      </span>
                      {seg.webThreadLink && (
                        <a
                          href={seg.webThreadLink}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 hover:underline"
                          style={{ color: 'var(--accent-brass)' }}
                        >
                          小云雀任务详情 <ExternalLink className="w-3 h-3" />
                        </a>
                      )}
                    </div>
                  )}

                  {seg.videoPreviewUrl && (
                    <div className="rounded-[10px] overflow-hidden bg-black border border-white/10">
                      <video
                        src={seg.videoPreviewUrl}
                        controls
                        muted
                        loop
                        className="w-full max-h-44 object-contain"
                      />
                    </div>
                  )}
                </div>
              )
            })}

            {/* 最终成片预览卡片 */}
            {assembleResult && (
              <div
                className="rounded-[16px] p-4 space-y-3"
                style={{ background: 'var(--bg-elevated)', border: '1px solid var(--accent-brass-border)' }}
              >
                <div className="flex items-center justify-between flex-wrap gap-2">
                  <div className="flex items-center gap-2 text-[13px] font-semibold">
                    <CheckCircle2 className="w-4 h-4 text-emerald-500" />
                    <span>
                      房主一镜到底漫游成片已交付（{assembleResult.segmentCount} 段 · {assembleResult.totalDurationSec}s）
                    </span>
                  </div>
                  <button
                    onClick={() => window.workbenchApi?.workspace?.revealInFinder(assembleResult.hdVideoPath)}
                    className="wb-btn-primary px-3 py-1 rounded-[8px] text-[11px] flex items-center gap-1.5 cursor-pointer"
                  >
                    <FolderOpen className="w-3.5 h-3.5" /> 在访达中打开交付目录
                  </button>
                </div>

                <video
                  src={assembleResult.hdPreviewUrl}
                  controls
                  autoPlay
                  className="w-full max-h-64 rounded-[12px] bg-black"
                />

                <div className="grid grid-cols-3 gap-2 text-[10.5px]">
                  <div className="rounded-lg p-2.5" style={{ background: 'var(--bg-base)', border: '1px solid var(--border-subtle)' }}>
                    <div style={{ color: 'var(--text-muted)' }}>1080P 高清汇报版</div>
                    <div className="font-mono font-semibold mt-0.5" style={{ color: 'var(--accent-brass)' }}>
                      {formatBytesMb(assembleResult.hdBytes)}
                    </div>
                  </div>
                  {assembleResult.wechatVideoPath && (
                    <div className="rounded-lg p-2.5" style={{ background: 'var(--bg-base)', border: '1px solid var(--border-subtle)' }}>
                      <div style={{ color: 'var(--text-muted)' }}>微信直发压缩版</div>
                      <div className="font-mono font-semibold text-emerald-500 mt-0.5">
                        {formatBytesMb(assembleResult.wechatBytes)}
                      </div>
                    </div>
                  )}
                  {assembleResult.jianyingDraftDir && (
                    <div className="rounded-lg p-2.5" style={{ background: 'var(--bg-base)', border: '1px solid var(--border-subtle)' }}>
                      <div style={{ color: 'var(--text-muted)' }}>剪映二次精剪草稿</div>
                      <div className="font-mono font-semibold mt-0.5">已同步生成 ✓</div>
                    </div>
                  )}
                </div>
              </div>
            )}

            {assembleError && (
              <div className="rounded-[12px] bg-rose-500/15 border border-rose-500/35 px-3.5 py-2.5 text-[11.5px] text-rose-500 flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>{assembleError}</span>
              </div>
            )}
          </div>

          {/* 入户情景对话脚本 & 业主数字人授权（SOP 规范）折叠栏 */}
          <div
            className="shrink-0"
            style={{ background: 'var(--bg-surface)', borderTop: '1px solid var(--border-default)' }}
          >
            <button
              type="button"
              onClick={() => setDialoguePanelOpen((v) => !v)}
              className="w-full px-3.5 py-2 flex items-center justify-between gap-2 text-left cursor-pointer hover:opacity-90"
            >
              <div className="flex items-center gap-2 min-w-0">
                <MessageSquareText className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--accent-brass)' }} />
                <span className="text-[11.5px] font-semibold truncate">
                  入户情景对话脚本 &amp; 业主数字人授权（SOP 规范）
                </span>
                <span
                  className={`text-[9.5px] px-1.5 py-0.5 rounded-full font-medium shrink-0 ${
                    sopState.digitalHumanAuthorized
                      ? 'bg-emerald-500/15 text-emerald-500'
                      : 'bg-amber-500/15 text-amber-500'
                  }`}
                >
                  {sopState.digitalHumanAuthorized ? '已获书面授权' : '未授权 · 禁数字人'}
                </span>
              </div>
              <span style={{ color: 'var(--text-muted)' }}>
                {dialoguePanelOpen ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronUp className="w-3.5 h-3.5" />}
              </span>
            </button>

            {dialoguePanelOpen && (
              <div
                className="px-3.5 pb-3 pt-1 space-y-2"
                style={{ borderTop: '1px solid var(--border-subtle)' }}
              >
                <label
                  className="flex items-start gap-2 rounded-[9px] px-2.5 py-2 text-[10.5px] cursor-pointer select-none"
                  style={{
                    background: sopState.digitalHumanAuthorized
                      ? 'rgba(16, 185, 129, 0.10)'
                      : 'rgba(245, 158, 11, 0.12)',
                    border: sopState.digitalHumanAuthorized
                      ? '1px solid rgba(16, 185, 129, 0.35)'
                      : '1px solid rgba(245, 158, 11, 0.40)',
                    color: 'var(--text-primary)'
                  }}
                >
                  <input
                    type="checkbox"
                    checked={sopState.digitalHumanAuthorized}
                    onChange={(e) =>
                      setDigitalHumanSettings({ digitalHumanAuthorized: e.target.checked })
                    }
                    className="mt-0.5 accent-[#d4b483] cursor-pointer shrink-0"
                  />
                  <span className="leading-snug flex items-center gap-1.5">
                    <ShieldCheck
                      className={`w-3.5 h-3.5 shrink-0 ${
                        sopState.digitalHumanAuthorized ? 'text-emerald-500' : 'text-amber-500'
                      }`}
                    />
                    <span>
                      已取得业主本人书面肖像与声音授权（SOP 强约束：未授权严禁启用数字人入户）
                    </span>
                  </span>
                </label>

                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <button
                    type="button"
                    onClick={() => {
                      const generated = buildHomeownerDialogueScript(
                        sopState.brief,
                        waypoints.map((w) => w.roomName)
                      )
                      setDigitalHumanSettings({ digitalHumanScript: generated })
                      pushToast({
                        kind: 'success',
                        title: '已生成入户情景对话脚本',
                        detail: sopState.brief
                          ? `已融合「${sopState.brief.stylePalette.styleName}」任务书与 ${waypoints.length} 个漫游锚点`
                          : `已基于当前 ${waypoints.length} 个漫游点位生成情景对话脚本`
                      })
                    }}
                    className="wb-btn-secondary px-2.5 py-1 rounded-[8px] text-[10.5px] font-medium flex items-center gap-1 cursor-pointer"
                    style={{ color: 'var(--accent-brass)' }}
                  >
                    <Sparkles className="w-3 h-3 shrink-0" />
                    <span>✦ 根据需求任务书自动生成入户情景对话</span>
                  </button>

                  <button
                    type="button"
                    disabled={!sopState.digitalHumanScript.trim()}
                    onClick={() => {
                      const text = sopState.digitalHumanScript.trim()
                      if (!text) return
                      navigator.clipboard
                        ?.writeText(text)
                        .then(() => {
                          pushToast({
                            kind: 'success',
                            title: '入户情景对话脚本已复制',
                            detail: '可直接粘贴至配音工具或剪映字幕轨道'
                          })
                        })
                        .catch(() => {
                          pushToast({
                            kind: 'warning',
                            title: '复制失败，请手动全选复制文本框内容'
                          })
                        })
                    }}
                    className="wb-btn-secondary px-2.5 py-1 rounded-[8px] text-[10.5px] flex items-center gap-1 cursor-pointer disabled:opacity-45"
                  >
                    <Copy className="w-3 h-3 shrink-0" />
                    <span>复制脚本</span>
                  </button>
                </div>

                <textarea
                  rows={4}
                  value={sopState.digitalHumanScript}
                  onChange={(e) =>
                    setDigitalHumanSettings({ digitalHumanScript: e.target.value })
                  }
                  placeholder="点击上方按钮根据《设计任务书》与漫游路线一键生成入户情景解说/业主对话脚本，或直接手写编辑..."
                  className="apple-input w-full rounded-[9px] p-2 text-[10.5px] leading-relaxed resize-none"
                />
              </div>
            )}
          </div>

          {/* 底部交付选项与一键成片栏 */}
          <div
            className="p-3.5 shrink-0 space-y-2.5"
            style={{ background: 'var(--bg-base)', borderTop: '1px solid var(--border-default)' }}
          >
            <div className="flex flex-wrap items-center gap-4 text-[11px]" style={{ color: 'var(--text-secondary)' }}>
              <label className="flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeMinimap}
                  onChange={(e) => setIncludeMinimap(e.target.checked)}
                  className="accent-[#d4b483]"
                />
                <span>右下角实时户型小地图（红点随脚步走动）</span>
              </label>
              <label className="flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeBgm}
                  onChange={(e) => setIncludeBgm(e.target.checked)}
                  className="accent-[#d4b483]"
                />
                <span>舒缓空间氛围 BGM</span>
              </label>
              <label className="flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={exportWechatCopy}
                  onChange={(e) => setExportWechatCopy(e.target.checked)}
                  className="accent-[#d4b483]"
                />
                <span>同步压出 ≤14MB 微信版</span>
              </label>
              <label className="flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={exportJianyingDraft}
                  onChange={(e) => setExportJianyingDraft(e.target.checked)}
                  className="accent-[#d4b483]"
                />
                <span>同步导出剪映草稿</span>
              </label>
            </div>

            <div className="flex items-center justify-between gap-2.5">
              {engineMode === 'l2-seedance' ? (
                <button
                  disabled={batchRunning || assembling}
                  onClick={handleBatchRenderAllSeedance}
                  className="wb-btn-secondary flex-1 py-2.5 rounded-[11px] text-[12px] font-medium flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-45"
                  style={{ color: 'var(--accent-brass)' }}
                >
                  {batchRunning ? <Loader2 className="w-4 h-4 animate-spin" /> : <Wand2 className="w-4 h-4" />}
                  <span>
                    {batchRunning
                      ? `正在调用 ${videoProvider === 'gflow' ? 'Google Flow' : '小云雀 Seedance'} 批量生成首尾帧...`
                      : `① 批量生成全部未完成首尾帧（${videoProvider === 'gflow' ? 'gflow' : '小云雀'} · ${selectedModel}）`}
                  </span>
                </button>
              ) : (
                <div className="flex-1 text-[11px]" style={{ color: 'var(--text-muted)' }}>
                  L1 离线极速模式：消耗 0 积分，直接用各锚点高清图合成 2.5D 推进 + 实时小地图预览成片
                </div>
              )}

              <button
                disabled={assembling || batchRunning}
                onClick={handleAssembleFinalVideo}
                className="wb-btn-primary px-5 py-2.5 rounded-[11px] text-[12px] flex items-center gap-1.5 cursor-pointer disabled:opacity-45"
              >
                {assembling ? <Loader2 className="w-4 h-4 animate-spin" /> : <Play className="w-4 h-4" />}
                <span>
                  {assembling
                    ? 'FFmpeg 正在叠加小地图并合成...'
                    : engineMode === 'l2-seedance'
                      ? '② 一镜到底合成最终漫游大片 (.mp4)'
                      : '一键合成 L1 房主漫游预演 (.mp4)'}
                </span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
