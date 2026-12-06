import React, { useEffect, useMemo, useRef, useState } from 'react'
import { Footprints, Upload, Sparkles, Play, RefreshCw, Trash2, CheckCircle2, AlertTriangle, Film, FolderOpen, Wand2, Loader2, ExternalLink, Plus, Image as ImageIcon, MapPin, MessageSquareText, Copy, ChevronDown, ChevronUp, ShieldCheck } from 'lucide-react'
import { useWorkbenchStore } from '../store/useWorkbenchStore'
import { buildHomeownerDialogueScript } from '../../../shared/sop/intakeParser'
import { buildGrowthTimelapsePrompt, checkWaypointCornerWarning, syncSegmentsFromWaypoints, type GflowProbeResult, type SeedanceProbeResult, type WalkthroughAssembleResult, type WalkthroughSegment, type WalkthroughVideoProvider, type WalkthroughWaypoint } from '../../../shared/video/walkthroughTypes'
import { ModalShell } from './shared/ModalShell'
import { copyTextToClipboard, readFileAsDataUrl } from '../utils/uiHelpers'

interface Props { open: boolean; onClose: () => void }

const DEFAULT_ROOM_NAMES = ['入户玄关', '客厅主视角', '开放餐厨岛台', '走廊转角', '主卧套房', '南向庭院阳台', '茶室书房', '主卫spa']
const FLOOR_OPTIONS = ['1F', '2F', '3F', 'B1', 'B2', '室外庭院']
const DURATION_OPTIONS = [4, 5, 6, 8, 10, 12, 15]
const GFLOW_MODELS: Array<[string, string]> = [['omni-1.2-flash', 'Omni 1.2 Flash（推荐）'], ['omni-flash', 'Omni Flash'], ['veo-lite', 'Veo 3.1 Lite'], ['veo-fast', 'Veo 3.1 Fast']]
const SEEDANCE_FALLBACK_MODELS: Array<[string, string]> = [['Seedance_2.5_flash', 'Seedance 2.5 Flash'], ['Seedance_2.5', 'Seedance 2.5'], ['seedance2.0_fast_vision', 'Seedance 2.0 Fast VIP'], ['Seedance_2.0_mini', 'Seedance 2.0 Mini']]
const BRIDGE_ERR_MSG = '浏览器预览模式未连接 Electron 桌面桥接或未初始化项目，请在桌面端运行漫游生成与合成。'

const createInitialWaypoints = (): WalkthroughWaypoint[] => [
  { id: 'wp-1', index: 1, roomName: '入户玄关', floorLabel: '1F', x: 0.16, y: 0.72, lookX: 0.42, lookY: 0.56, eyeHeightMm: 1550 },
  { id: 'wp-2', index: 2, roomName: '客厅主视角', floorLabel: '1F', x: 0.42, y: 0.56, lookX: 0.72, lookY: 0.50, eyeHeightMm: 1550 },
  { id: 'wp-3', index: 3, roomName: '开放餐厨岛台', floorLabel: '1F', x: 0.72, y: 0.50, lookX: 0.68, lookY: 0.24, eyeHeightMm: 1550 },
  { id: 'wp-4', index: 4, roomName: '主卧套房', floorLabel: '2F', x: 0.68, y: 0.24, lookX: 0.85, lookY: 0.22, eyeHeightMm: 1550 }
]
const formatBytesMb = (bytes?: number) => (!bytes || !Number.isFinite(bytes) ? '0 MB' : `${(bytes / 1048576).toFixed(2)} MB`)

/** 光栅化高清透明小地图底板 PNG（300×210）与红色房主圆点 PNG（26×26） */
async function renderMinimapCanvasDataUrls(floorplanUrl: string | undefined, waypoints: WalkthroughWaypoint[]): Promise<{ minimapDataUrl: string; dotDataUrl: string }> {
  const [mapW, mapH, innerX, innerY, innerW, innerH] = [300, 210, 14, 30, 272, 170]
  const canvas = Object.assign(document.createElement('canvas'), { width: mapW, height: mapH })
  const ctx = canvas.getContext('2d')!
  const rr = (x: number, y: number, w: number, h: number, r: number) => {
    ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r)
    ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath()
  }
  rr(0.5, 0.5, mapW - 1, mapH - 1, 14)
  ctx.fillStyle = 'rgba(12, 12, 16, 0.86)'; ctx.fill()
  ctx.strokeStyle = 'rgba(212, 180, 131, 0.55)'; ctx.lineWidth = 1.4; ctx.stroke()
  ctx.beginPath(); ctx.arc(16, 15, 3.6, 0, Math.PI * 2); ctx.fillStyle = '#ef4444'; ctx.fill()
  ctx.fillStyle = '#e6cb9f'; ctx.font = '600 10.5px -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif'
  ctx.fillText('LIVE TOUR · 房主实时位置', 26, 18.5)

  ctx.save(); rr(innerX, innerY, innerW, innerH, 8); ctx.fillStyle = '#09090b'; ctx.fill(); ctx.clip()
  if (floorplanUrl) {
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image(); el.crossOrigin = 'anonymous'; el.onload = () => resolve(el); el.onerror = reject; el.src = floorplanUrl
      })
      const scale = Math.min(innerW / img.width, innerH / img.height)
      const [dw, dh] = [img.width * scale, img.height * scale]
      ctx.globalAlpha = 0.88; ctx.drawImage(img, innerX + (innerW - dw) / 2, innerY + (innerH - dh) / 2, dw, dh); ctx.globalAlpha = 1
    } catch { /* fallback */ }
  }
  const pts = waypoints.map((w) => ({ x: innerX + Math.max(0.04, Math.min(0.96, w.x)) * innerW, y: innerY + Math.max(0.04, Math.min(0.96, w.y)) * innerH, index: w.index }))
  if (pts.length >= 2) {
    ctx.beginPath(); ctx.setLineDash([5, 4]); ctx.moveTo(pts[0].x, pts[0].y); pts.slice(1).forEach((p) => ctx.lineTo(p.x, p.y))
    ctx.strokeStyle = '#d4b483'; ctx.lineWidth = 2.2; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.stroke(); ctx.setLineDash([])
  }
  pts.forEach((p) => {
    ctx.beginPath(); ctx.arc(p.x, p.y, 7.5, 0, Math.PI * 2); ctx.fillStyle = '#141418'; ctx.fill()
    ctx.strokeStyle = '#d4b483'; ctx.lineWidth = 1.6; ctx.stroke()
    ctx.fillStyle = '#f5e6c8'; ctx.font = '700 8.5px -apple-system, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'
    ctx.fillText(String(p.index), p.x, p.y + 0.5)
  })
  ctx.restore(); rr(innerX, innerY, innerW, innerH, 8); ctx.strokeStyle = 'rgba(255, 255, 255, 0.12)'; ctx.lineWidth = 1; ctx.stroke()

  const dotCanvas = Object.assign(document.createElement('canvas'), { width: 26, height: 26 })
  const dctx = dotCanvas.getContext('2d')!
  const grad = dctx.createRadialGradient(13, 13, 3, 13, 13, 12.5)
  grad.addColorStop(0, 'rgba(239, 68, 68, 0.65)'); grad.addColorStop(1, 'rgba(239, 68, 68, 0)')
  dctx.fillStyle = grad; dctx.beginPath(); dctx.arc(13, 13, 12.5, 0, Math.PI * 2); dctx.fill()
  dctx.beginPath(); dctx.arc(13, 13, 5.8, 0, Math.PI * 2); dctx.fillStyle = '#ef4444'; dctx.fill()
  dctx.strokeStyle = '#ffffff'; dctx.lineWidth = 2; dctx.stroke()
  return { minimapDataUrl: canvas.toDataURL('image/png'), dotDataUrl: dotCanvas.toDataURL('image/png') }
}

const cardElevated: React.CSSProperties = { background: 'var(--bg-elevated)', border: '1px solid var(--border-default)' }

export const WalkthroughStudioModal: React.FC<Props> = ({ open, onClose }) => {
  // All React hooks declared strictly before early closed-state return (P0-01 / P40)
  const { projectName, projectSession, assets, sopState, setDigitalHumanSettings, pushToast } = useWorkbenchStore()
  const [dialoguePanelOpen, setDialoguePanelOpen] = useState(false)
  const [floorplanUrl, setFloorplanUrl] = useState('')
  const [waypoints, setWaypoints] = useState<WalkthroughWaypoint[]>(createInitialWaypoints)
  const [selectedWpId, setSelectedWpId] = useState('wp-1')
  const [segments, setSegments] = useState<WalkthroughSegment[]>(() => syncSegmentsFromWaypoints(createInitialWaypoints(), []))
  const [engineMode, setEngineMode] = useState<'l2-seedance' | 'l1-offline'>('l2-seedance')
  const [videoProvider, setVideoProvider] = useState<WalkthroughVideoProvider>('gflow')
  const [gflowProbe, setGflowProbe] = useState<GflowProbeResult | null>(null)
  const [gflowProfile, setGflowProfile] = useState('')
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

  const liveRef = useRef({ segments, waypoints, videoProvider, selectedModel, resolution, gflowProfile, projectSession, open })
  liveRef.current = { segments, waypoints, videoProvider, selectedModel, resolution, gflowProfile, projectSession, open }
  const batchRunIdRef = useRef(0)
  const activeSegRunsRef = useRef<Map<string, string>>(new Map())
  const prevProjectIdRef = useRef<string | undefined>(projectSession?.projectId)

  const renderAssets = useMemo(() => assets.filter((a) => a.previewUrl && (a.category === 'renders' || a.category === 'floorplans')), [assets])
  const cornerWarnings = useMemo(() => {
    const list: string[] = []
    for (let i = 0; i < waypoints.length - 1; i++) { const w = checkWaypointCornerWarning(waypoints[i], waypoints[i + 1]); if (w) list.push(w) }
    return list
  }, [waypoints])

  const runProbeProviders = async () => {
    setProbing(true)
    try {
      const [gf, sd] = await Promise.all([
        window.workbenchApi?.gateway?.probeGflow?.().catch(() => null),
        window.workbenchApi?.gateway?.probeSeedance?.().catch(() => null)
      ])
      if (gf) { setGflowProbe(gf); if (gf.available && gf.authenticated && !liveRef.current.gflowProfile) setGflowProfile(gf.defaultProfile) }
      if (sd) setSeedanceProbe(sd)
    } finally { setProbing(false) }
  }

  useEffect(() => {
    if (prevProjectIdRef.current !== projectSession?.projectId) {
      prevProjectIdRef.current = projectSession?.projectId
      batchRunIdRef.current += 1
      activeSegRunsRef.current.clear()
      setBatchRunning(false); setAssembling(false)
      const initWps = createInitialWaypoints()
      setFloorplanUrl(''); setWaypoints(initWps); setSelectedWpId(initWps[0].id)
      setSegments(syncSegmentsFromWaypoints(initWps, [])); setAssembleResult(null); setAssembleError('')
    }
  }, [projectSession?.projectId])

  useEffect(() => { setAssembling(false); activeSegRunsRef.current.clear() }, [projectSession?.sessionId])
  useEffect(() => { setSegments((prev) => syncSegmentsFromWaypoints(waypoints, prev)) }, [waypoints])

  useEffect(() => {
    if (!open) { batchRunIdRef.current += 1; setBatchRunning(false); return }
    runProbeProviders()
    if (!floorplanUrl) {
      const fp = assets.find((a) => a.category === 'floorplans' && a.previewUrl)
      if (fp?.previewUrl) setFloorplanUrl(fp.previewUrl)
    }
  }, [open])

  // TLA-03 { projectId, sessionId, clientRunId } 关联 + TLA-04 终态单调性守卫
  useEffect(() => {
    if (!open || !window.workbenchApi?.workspace?.onWalkthroughProgress) return
    return window.workbenchApi.workspace.onWalkthroughProgress((ev) => {
      const sess = liveRef.current.projectSession
      if (ev.projectId && ev.projectId !== sess?.projectId) return
      if (ev.sessionId && ev.sessionId !== sess?.sessionId) return
      if (ev.clientRunId && activeSegRunsRef.current.get(ev.segmentId) !== ev.clientRunId) return
      setSegments((prev) =>
        prev.map((seg) => {
          if (seg.id !== ev.segmentId) return seg
          if (!ev.clientRunId && !activeSegRunsRef.current.has(ev.segmentId) && seg.status !== 'running') return seg
          if (seg.status !== 'running' && ev.phase !== 'succeeded' && ev.phase !== 'failed') return seg
          return {
            ...seg,
            status: ev.phase === 'succeeded' ? 'succeeded' : ev.phase === 'failed' ? 'failed' : 'running',
            progressMessage: ev.message, threadId: ev.threadId ?? seg.threadId,
            runId: ev.runId ?? seg.runId, webThreadLink: ev.webThreadLink ?? seg.webThreadLink,
            error: ev.phase === 'failed' ? ev.message : undefined
          }
        })
      )
    })
  }, [open])

  if (!open) return null

  const patchWaypoint = (id: string, patch: Partial<WalkthroughWaypoint>) => setWaypoints((prev) => prev.map((w) => (w.id === id ? { ...w, ...patch } : w)))
  const patchSegment = (id: string, patch: Partial<WalkthroughSegment>) => setSegments((prev) => prev.map((s) => (s.id === id ? { ...s, ...patch } : s)))
  const isSessionActive = (activeProjectId: string, activeSessionId: number) =>
    liveRef.current.projectSession?.projectId === activeProjectId && liveRef.current.projectSession?.sessionId === activeSessionId

  const handleSwitchProvider = (next: WalkthroughVideoProvider) => {
    setVideoProvider(next); setEngineMode('l2-seedance')
    if (next === 'gflow') { setSelectedModel('omni-1.2-flash'); if (resolution === '1080p') setResolution('720p') }
    else {
      const keys = seedanceProbe?.available ? seedanceProbe.models.map((m) => m.key) : []
      setSelectedModel(keys.includes('Seedance_2.5_flash') ? 'Seedance_2.5_flash' : keys[0] || 'Seedance_2.5_flash')
    }
  }

  const handleFloorplanClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect()
    const nx = Math.max(0.05, Math.min(0.95, (e.clientX - rect.left) / rect.width))
    const ny = Math.max(0.05, Math.min(0.95, (e.clientY - rect.top) / rect.height))
    const nextIdx = waypoints.length + 1
    const nextId = `wp-${Date.now()}`
    const nextWp: WalkthroughWaypoint = {
      id: nextId, index: nextIdx, roomName: DEFAULT_ROOM_NAMES[(nextIdx - 1) % DEFAULT_ROOM_NAMES.length],
      x: nx, y: ny, lookX: Math.min(0.95, nx + 0.12), lookY: Math.max(0.05, ny - 0.08), eyeHeightMm: 1550
    }
    setWaypoints((prev) => [...prev.map((w, i) => (i === prev.length - 1 ? { ...w, lookX: nx, lookY: ny } : w)), nextWp])
    setSelectedWpId(nextId)
  }

  const handleAutoFillProjectRenders = () => {
    const renders = assets.filter((a) => a.category === 'renders' && a.previewUrl)
    if (renders.length) setWaypoints((prev) => prev.map((w, i) => ({ ...w, imageUrl: renders[i % renders.length].previewUrl, imageName: renders[i % renders.length].name })))
  }

  const handleApplyGrowthPreset = () => {
    const renders = assets.filter((a) => a.category === 'renders' && a.previewUrl)
    const now = Date.now()
    const wp1: WalkthroughWaypoint = { id: `wp-growth-1-${now}`, index: 1, roomName: '毛坯/白模基准', floorLabel: '1F', x: 0.45, y: 0.52, lookX: 0.65, lookY: 0.48, eyeHeightMm: 1550, imageUrl: renders[0]?.previewUrl, imageName: renders[0]?.name }
    const wp2: WalkthroughWaypoint = { id: `wp-growth-2-${now}`, index: 2, roomName: '精装成品蜕变', floorLabel: '1F', x: 0.56, y: 0.52, lookX: 0.72, lookY: 0.48, eyeHeightMm: 1550, imageUrl: renders[1]?.previewUrl ?? renders[0]?.previewUrl, imageName: renders[1]?.name ?? renders[0]?.name }
    setWaypoints([wp1, wp2]); setSelectedWpId(wp1.id)
    setSegments([{
      id: `seg_${wp1.id}_${wp2.id}`, index: 1, fromWaypointId: wp1.id, toWaypointId: wp2.id,
      fromRoom: wp1.roomName, toRoom: wp2.roomName, title: '01 · 毛坯/白模 → 精装施工生长蜕变',
      prompt: buildGrowthTimelapsePrompt('客厅主空间'), durationSec: 6, singleRoomExplore: false, status: 'idle'
    }])
  }

  const handleRemoveWaypoint = (id: string) => {
    const filtered = waypoints.filter((w) => w.id !== id).map((w, i) => ({ ...w, index: i + 1 }))
    setWaypoints(filtered)
    if (selectedWpId === id && filtered.length > 0) setSelectedWpId(filtered[0].id)
  }

  const renderSingleSegmentById = async (segId: string) => {
    const session = liveRef.current.projectSession
    if (!window.workbenchApi?.workspace?.renderWalkthroughSegment || !session) {
      setAssembleError(BRIDGE_ERR_MSG)
      patchSegment(segId, { status: 'failed', error: BRIDGE_ERR_MSG, progressMessage: BRIDGE_ERR_MSG })
      return
    }
    const seg = liveRef.current.segments.find((s) => s.id === segId)
    if (!seg) return
    const wpA = liveRef.current.waypoints.find((w) => w.id === seg.fromWaypointId)
    const wpB = liveRef.current.waypoints.find((w) => w.id === seg.toWaypointId)
    const omitEndFrame = Boolean(seg.singleRoomExplore)
    if (!wpA?.imageUrl || (!omitEndFrame && !wpB?.imageUrl)) {
      const errorText = omitEndFrame ? `请先为「${seg.fromRoom}」上传/绑定首帧关键帧效果图` : `请先为「${seg.fromRoom}」和「${seg.toRoom}」上传/绑定关键帧效果图`
      patchSegment(seg.id, { status: 'failed', error: errorText, progressMessage: errorText })
      return
    }
    const clientRunId = `wtrun_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`
    activeSegRunsRef.current.set(seg.id, clientRunId)
    patchSegment(seg.id, { status: 'running', progressMessage: omitEndFrame ? '正在初始化单房多视角探索任务...' : '正在初始化首尾帧任务...', error: undefined })
    const { projectId: activeProjectId, sessionId: activeSessionId } = session
    const { videoProvider: curProvider, gflowProfile: curProfile, selectedModel: curModel, resolution: curRes } = liveRef.current
    try {
      const res = await window.workbenchApi.workspace.renderWalkthroughSegment({
        segmentId: seg.id, clientRunId, title: seg.title, prompt: seg.prompt,
        startImageSource: wpA.imageUrl, endImageSource: omitEndFrame ? undefined : wpB?.imageUrl,
        provider: curProvider, gflowProfile: curProvider === 'gflow' ? curProfile || undefined : undefined,
        model: curModel, resolution: curRes, durationSec: seg.durationSec
      }, session)
      if (!isSessionActive(activeProjectId, activeSessionId) || activeSegRunsRef.current.get(seg.id) !== clientRunId) return
      setSegments((prev) => prev.map((s) => s.id === seg.id ? {
        ...s, status: res.status, videoPath: res.videoPath ?? s.videoPath, videoPreviewUrl: res.videoPreviewUrl ?? s.videoPreviewUrl,
        threadId: res.threadId ?? s.threadId, runId: res.runId ?? s.runId, webThreadLink: res.webThreadLink ?? s.webThreadLink,
        error: res.error, progressMessage: res.status === 'succeeded' ? '首尾帧漫游段已完成' : res.error
      } : s))
      if (liveRef.current.open) runProbeProviders()
    } catch (err) {
      if (!isSessionActive(activeProjectId, activeSessionId) || activeSegRunsRef.current.get(seg.id) !== clientRunId) return
      const msg = err instanceof Error ? err.message : String(err)
      patchSegment(seg.id, { status: 'failed', error: msg, progressMessage: `分段生成失败：${msg}` })
    } finally {
      if (activeSegRunsRef.current.get(seg.id) === clientRunId) activeSegRunsRef.current.delete(seg.id)
    }
  }

  const handleBatchRenderAllSeedance = async () => {
    if (!window.workbenchApi?.workspace?.renderWalkthroughSegment || !liveRef.current.projectSession) { setAssembleError(BRIDGE_ERR_MSG); return }
    const pendingIds = liveRef.current.segments.filter((s) => s.status !== 'succeeded').map((s) => s.id)
    if (!pendingIds.length) return
    const runId = ++batchRunIdRef.current
    setBatchRunning(true)
    try {
      for (const segId of pendingIds) {
        if (batchRunIdRef.current !== runId) break
        await renderSingleSegmentById(segId)
      }
    } finally { if (batchRunIdRef.current === runId) setBatchRunning(false) }
  }

  const handleAssembleFinalVideo = async () => {
    const session = liveRef.current.projectSession
    if (!window.workbenchApi?.workspace?.assembleWalkthrough || !session) { setAssembleError(BRIDGE_ERR_MSG); return }
    const { projectId: activeProjectId, sessionId: activeSessionId } = session
    setAssembleError(''); setAssembling(true)
    try {
      if (engineMode === 'l2-seedance' && !segments.some((s) => s.status === 'succeeded' && s.videoPath)) {
        throw new Error('请先点击「① 批量生成 Seedance 首尾帧」或单段「生成此段」，或切至「L1 离线极速预演（0 积分）」立即合成！')
      }
      let minimapDataUrl: string | undefined; let dotDataUrl: string | undefined
      if (includeMinimap) {
        const rendered = await renderMinimapCanvasDataUrls(floorplanUrl || undefined, waypoints)
        if (!isSessionActive(activeProjectId, activeSessionId)) return
        minimapDataUrl = rendered.minimapDataUrl; dotDataUrl = rendered.dotDataUrl
      }
      const res = await window.workbenchApi.workspace.assembleWalkthrough({
        projectTitle: projectName || '造境全屋方案', mode: engineMode, floorplanImageSource: floorplanUrl || undefined, waypoints,
        segments: segments.map((s) => ({
          id: s.id, title: s.title, fromRoom: s.fromRoom, toRoom: s.toRoom, durationSec: s.durationSec,
          singleRoomExplore: Boolean(s.singleRoomExplore), videoPath: s.videoPath,
          startImageSource: waypoints.find((w) => w.id === s.fromWaypointId)?.imageUrl,
          endImageSource: waypoints.find((w) => w.id === s.toWaypointId)?.imageUrl
        })),
        includeMinimap, includeSubtitles: false, includeBgm, exportWechatCopy, exportJianyingDraft, openFolderAfterExport: true,
        minimapOverlayDataUrl: minimapDataUrl, dotOverlayDataUrl: dotDataUrl
      }, session)
      if (!isSessionActive(activeProjectId, activeSessionId)) return
      setAssembleResult(res)
    } catch (err) {
      if (!isSessionActive(activeProjectId, activeSessionId)) return
      setAssembleError(err instanceof Error ? err.message : String(err))
    } finally { if (isSessionActive(activeProjectId, activeSessionId)) setAssembling(false) }
  }

  const selectedWp = waypoints.find((w) => w.id === selectedWpId) ?? waypoints[0] ?? null
  const readySeedanceCount = segments.filter((s) => s.status === 'succeeded' && s.videoPath).length
  const totalSec = segments.reduce((acc, s) => acc + s.durationSec, 0)
  const providerOnline = videoProvider === 'gflow' ? Boolean(gflowProbe?.available && gflowProbe.authenticated) : Boolean(seedanceProbe?.available && seedanceProbe.loggedIn)
  const modelOptions: Array<[string, string]> = videoProvider === 'gflow' ? GFLOW_MODELS : seedanceProbe?.available && seedanceProbe.models.length > 0 ? seedanceProbe.models.map((m) => [m.key, m.name]) : SEEDANCE_FALLBACK_MODELS
  const engineBtns: Array<[string, string, boolean, () => void, string?]> = [
    ['gflow', 'gflow · Omni 1.2 Flash', engineMode === 'l2-seedance' && videoProvider === 'gflow', () => handleSwitchProvider('gflow'), '优先调用本地 Google Flow Omni 1.2 Flash，大幅节省小云雀积分'],
    ['seedance', '小云雀 · Seedance', engineMode === 'l2-seedance' && videoProvider === 'seedance', () => handleSwitchProvider('seedance')],
    ['l1', 'L1 本地预演', engineMode === 'l1-offline', () => setEngineMode('l1-offline')]
  ]
  const deliveryChecks: Array<[boolean, (v: boolean) => void, string]> = [
    [includeMinimap, setIncludeMinimap, '右下角实时户型小地图（红点随脚步走动）'],
    [includeBgm, setIncludeBgm, '舒缓空间氛围 BGM'],
    [exportWechatCopy, setExportWechatCopy, '同步压出 ≤14MB 微信版'],
    [exportJianyingDraft, setExportJianyingDraft, '同步导出剪映草稿']
  ]

  const headerExtra = (
    <div className="flex items-center gap-2 flex-wrap justify-end">
      <button onClick={runProbeProviders} disabled={probing} className="wb-btn-secondary h-[30px] px-2.5 rounded-[9px] text-[11px] flex items-center gap-1.5 cursor-pointer" title="点击刷新 Google Flow 与小云雀连接状态">
        <span className={`w-2 h-2 rounded-full shrink-0 ${providerOnline ? 'bg-emerald-400' : 'bg-amber-400'}`} />
        {probing ? <span>检测中...</span> : videoProvider === 'gflow' ? <span>{gflowProbe?.available && gflowProbe.authenticated ? `gflow 在线 · ${gflowProfile || gflowProbe.defaultProfile}` : 'gflow 未登录'}</span> : seedanceProbe?.available && seedanceProbe.loggedIn ? <span className="tabular-nums">小云雀在线 · <strong>{seedanceProbe.creditBalance ?? '--'}</strong> 积分</span> : <span>小云雀未配置 Key</span>}
        <RefreshCw className={`w-3 h-3 opacity-60 ${probing ? 'animate-spin' : ''}`} />
      </button>
      <div className="wb-seg-track flex items-center p-[2px] rounded-full">
        {engineBtns.map(([k, label, active, onClick, title]) => (
          <button key={k} onClick={onClick} title={title} className={`px-2.5 py-1 rounded-full text-[11px] cursor-pointer ${active ? 'wb-btn-primary' : 'opacity-75 hover:opacity-100'}`}>{label}</button>
        ))}
      </div>
      {engineMode === 'l2-seedance' && (
        <>
          <select value={selectedModel} onChange={(e) => setSelectedModel(e.target.value)} className="apple-input h-[30px] rounded-[9px] px-2 text-[11px]">
            {modelOptions.map(([val, label]) => <option key={val} value={val}>{label}</option>)}
          </select>
          {videoProvider === 'gflow' && gflowProbe?.available && gflowProbe.profiles.length > 1 && (
            <select value={gflowProfile} onChange={(e) => setGflowProfile(e.target.value)} className="apple-input h-[30px] rounded-[9px] px-2 text-[11px]" title="选择 Google Flow 账号">
              {gflowProbe.profiles.map((p) => <option key={p.name} value={p.name}>{p.name}</option>)}
            </select>
          )}
          <select value={resolution} onChange={(e) => setResolution(e.target.value as '480p' | '720p' | '1080p')} className="apple-input h-[30px] rounded-[9px] px-2 text-[11px]">
            <option value="480p">{videoProvider === 'gflow' ? '360p 极速' : '480p 极速'}</option>
            <option value="720p">720p 标准</option>
            {videoProvider === 'seedance' && <option value="1080p">1080p 高清</option>}
          </select>
        </>
      )}
    </div>
  )

  return (
    <ModalShell
      open={open} onClose={onClose} backdropClickCloses={false} maxWidthClass="max-w-[1440px]" heightClass="h-[92vh]"
      icon={<Footprints className="w-4 h-4" />}
      title={<div className="flex items-center gap-2 truncate"><span>房主第一视角 · 全屋动态漫游工作室</span><span className="hidden 2xl:inline-block text-[10px] px-2 py-0.5 rounded font-normal" style={{ background: 'var(--accent-brass-soft)', color: 'var(--accent-brass)' }}>Google Flow (Omni 1.2 Flash) / 小云雀 Seedance 首尾帧一镜到底 · 实时小地图</span></div>}
      subtitle="在平面图点出房主行走动线 → 首尾帧分段生成（优先 Omni 1.2 Flash 省成本，支持单段重跑）→ 自动拼接 + 实时红点小地图 + 微信版"
      headerExtra={headerExtra}
    >
      <div className="flex-1 flex min-h-0 overflow-hidden" style={{ background: 'var(--bg-canvas)', color: 'var(--text-primary)' }}>
        {/* 左侧：2D 平面图一笔画动线规划 */}
        <div className="w-[45%] min-w-[420px] flex flex-col p-4 gap-3 overflow-y-auto" style={{ background: 'var(--bg-base)', borderRight: '1px solid var(--border-default)' }}>
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="text-[12.5px] font-semibold flex items-center gap-1.5">
              <MapPin className="w-3.5 h-3.5" style={{ color: 'var(--accent-brass)' }} />
              <span>第一步：平面图点击规划房主行走路线（共 {waypoints.length} 点）</span>
            </div>
            <div className="flex items-center gap-1.5">
              <label className="wb-btn-secondary px-2.5 py-1 rounded-[8px] text-[11px] flex items-center gap-1 cursor-pointer">
                <Upload className="w-3 h-3" style={{ color: 'var(--accent-brass)' }} /><span>{floorplanUrl ? '换平面图' : '上传平面图'}</span>
                <input type="file" accept="image/*" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) readFileAsDataUrl(f).then((u) => u && setFloorplanUrl(u)).catch(() => {}) }} />
              </label>
              {renderAssets.length > 0 && (
                <button onClick={handleAutoFillProjectRenders} className="wb-btn-secondary px-2.5 py-1 rounded-[8px] text-[11px] flex items-center gap-1 cursor-pointer" style={{ color: 'var(--accent-brass)' }}>
                  <ImageIcon className="w-3 h-3" /> 载入项目效果图
                </button>
              )}
              <button onClick={handleApplyGrowthPreset} className="wb-btn-secondary px-2.5 py-1 rounded-[8px] text-[11px] flex items-center gap-1 cursor-pointer" style={{ color: 'var(--accent-brass)', borderColor: 'var(--accent-brass-border)' }} title="一键切换同机位「毛坯/白模 → 精装成品」施工生长延时动画模板">
                <Sparkles className="w-3 h-3" /> 毛坯→精装生长
              </button>
              <button onClick={() => { const init = createInitialWaypoints(); setWaypoints(init); setSelectedWpId(init[0].id) }} className="wb-btn-secondary px-2 py-1 rounded-[8px] text-[11px] cursor-pointer" title="重置为 4 点示例动线">重置</button>
            </div>
          </div>

          <div onClick={handleFloorplanClick} className="relative aspect-[16/10] w-full rounded-[14px] overflow-hidden cursor-crosshair select-none shrink-0" style={{ background: 'var(--bg-canvas)', border: '1px solid var(--border-default)' }} title="点击平面图任意位置追加房主行走锚点">
            {floorplanUrl ? <img src={floorplanUrl} alt="户型平面图" className="w-full h-full object-contain pointer-events-none" /> : (
              <div className="w-full h-full flex items-start justify-center pt-3 px-3 pointer-events-none text-[11px]" style={{ color: 'var(--text-muted)' }}>
                <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg" style={{ background: 'var(--bg-elevated)', border: '1px solid var(--border-subtle)' }}>
                  <Footprints className="w-3.5 h-3.5 shrink-0 opacity-70" style={{ color: 'var(--accent-brass)' }} />
                  <span>可直接点击此区域标定房主路径，或点击上方「上传平面图」</span>
                </div>
              </div>
            )}
            <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute inset-0 w-full h-full pointer-events-none">
              {waypoints.length >= 2 && <polyline points={waypoints.map((w) => `${w.x * 100},${w.y * 100}`).join(' ')} fill="none" stroke="#d4b483" strokeWidth="0.9" strokeDasharray="2.2 1.6" />}
              {waypoints.map((w, i) => {
                const next = waypoints[i + 1]
                const a = Math.atan2((next ? next.y : w.lookY) - w.y, (next ? next.x : w.lookX) - w.x)
                return <polygon key={`fov-${w.id}`} points={`${w.x * 100},${w.y * 100} ${w.x * 100 + Math.cos(a - 0.42) * 7.5},${w.y * 100 + Math.sin(a - 0.42) * 7.5} ${w.x * 100 + Math.cos(a + 0.42) * 7.5},${w.y * 100 + Math.sin(a + 0.42) * 7.5}`} fill="rgba(239, 68, 68, 0.24)" />
              })}
            </svg>
            {waypoints.map((w) => (
              <button
                key={w.id} type="button" onClick={(e) => { e.stopPropagation(); setSelectedWpId(w.id) }}
                style={{ left: `${w.x * 100}%`, top: `${w.y * 100}%` }}
                className={`absolute -translate-x-1/2 -translate-y-1/2 flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold shadow-lg transition-transform cursor-pointer ${w.id === selectedWp?.id ? 'bg-red-500 text-white scale-110 ring-2 ring-white/80 z-20' : 'bg-[#141418]/90 text-[#f3dfb8] border border-[#d4b483]/70 hover:scale-105 z-10'}`}
              >
                <span>P{w.index}</span><span className="max-w-[68px] truncate font-normal">{w.roomName}</span>
              </button>
            ))}
            <div className="absolute bottom-2 left-2 px-2 py-0.5 rounded-md bg-black/70 text-[10px] text-[#e4c99b] pointer-events-none flex items-center gap-1"><Plus className="w-3 h-3" /> 点击平面图空白处追加下一个行走锚点</div>
          </div>

          {cornerWarnings.length > 0 && (
            <div className="rounded-[10px] bg-amber-500/15 border border-amber-500/35 px-3 py-2 text-[10.5px] text-amber-400 space-y-1">
              <div className="font-semibold flex items-center gap-1.5"><AlertTriangle className="w-3.5 h-3.5 shrink-0" />拐角防穿墙智能提示</div>
              {cornerWarnings.map((msg, idx) => <div key={idx} className="leading-relaxed opacity-90">• {msg}</div>)}
            </div>
          )}

          {selectedWp && (
            <div className="rounded-[14px] p-3.5 space-y-3" style={cardElevated}>
              <div className="flex items-center justify-between">
                <div className="text-[12px] font-semibold flex items-center gap-2">
                  <span className="px-2 py-0.5 rounded font-mono text-[10.5px]" style={{ background: 'var(--accent-brass-soft)', color: 'var(--accent-brass)' }}>锚点 P{selectedWp.index}</span>
                  <span>空间名称与关键帧效果图绑定</span>
                </div>
                {waypoints.length > 2 && <button onClick={() => handleRemoveWaypoint(selectedWp.id)} className="p-1 rounded hover:bg-rose-500/20 text-rose-400 cursor-pointer" title="删除该锚点"><Trash2 className="w-3.5 h-3.5" /></button>}
              </div>
              <div className="grid grid-cols-4 gap-2 text-[11px]">
                <label className="col-span-2 space-y-1"><span style={{ color: 'var(--text-muted)' }}>房间 / 视角名称</span><input value={selectedWp.roomName} onChange={(e) => patchWaypoint(selectedWp.id, { roomName: e.target.value })} className="apple-input w-full rounded-lg px-2.5 py-1.5" /></label>
                <label className="space-y-1"><span style={{ color: 'var(--text-muted)' }}>所属楼层</span><select value={selectedWp.floorLabel || '1F'} onChange={(e) => patchWaypoint(selectedWp.id, { floorLabel: e.target.value })} className="apple-input w-full rounded-lg px-2 py-1.5 font-mono">{FLOOR_OPTIONS.map((fl) => <option key={fl} value={fl}>{fl}</option>)}</select></label>
                <label className="space-y-1"><span style={{ color: 'var(--text-muted)' }}>眼高 (mm)</span><input type="number" min={1100} max={1900} step={50} value={selectedWp.eyeHeightMm} onChange={(e) => patchWaypoint(selectedWp.id, { eyeHeightMm: Number(e.target.value) || 1550 })} className="apple-input w-full rounded-lg px-2.5 py-1.5 font-mono" /></label>
              </div>
              <div className="flex items-center gap-3">
                <div className="w-36 h-[88px] rounded-[10px] overflow-hidden shrink-0 flex items-center justify-center" style={{ background: 'var(--bg-canvas)', border: '1px solid var(--border-default)' }}>
                  {selectedWp.imageUrl ? <img src={selectedWp.imageUrl} alt={selectedWp.roomName} className="w-full h-full object-cover" /> : <span className="text-[10px] text-center px-2" style={{ color: 'var(--text-muted)' }}>未绑定效果图</span>}
                </div>
                <div className="flex-1 space-y-2">
                  <label className="wb-btn-primary w-full py-1.5 rounded-[9px] text-[11px] flex items-center justify-center gap-1.5 cursor-pointer">
                    <Upload className="w-3.5 h-3.5" /><span>{selectedWp.imageUrl ? '更换此锚点效果图' : '上传此锚点高清效果图'}</span>
                    <input type="file" accept="image/*" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) readFileAsDataUrl(f).then((u) => u && patchWaypoint(selectedWp.id, { imageUrl: u, imageName: f.name })).catch(() => {}) }} />
                  </label>
                  {renderAssets.length > 0 && (
                    <select value="" onChange={(e) => { const found = renderAssets.find((a) => a.id === e.target.value); if (found?.previewUrl) patchWaypoint(selectedWp.id, { imageUrl: found.previewUrl, imageName: found.name }) }} className="apple-input w-full rounded-lg px-2 py-1.5 text-[10.5px]">
                      <option value="">或从当前项目资产中快速选取...</option>
                      {renderAssets.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
                    </select>
                  )}
                </div>
              </div>
            </div>
          )}

          <div className="grid grid-cols-4 gap-2">
            {waypoints.map((w) => (
              <button key={w.id} onClick={() => setSelectedWpId(w.id)} className="wb-card-interactive rounded-[10px] p-1.5 text-left cursor-pointer" style={w.id === selectedWp?.id ? { borderColor: 'var(--accent-brass-border)', background: 'var(--accent-brass-soft)' } : undefined}>
                <div className="h-12 rounded-[7px] overflow-hidden mb-1 flex items-center justify-center" style={{ background: 'var(--bg-canvas)' }}>
                  {w.imageUrl ? <img src={w.imageUrl} alt={w.roomName} className="w-full h-full object-cover" /> : <span className="text-[9px]" style={{ color: 'var(--text-muted)' }}>待绑图</span>}
                </div>
                <div className="text-[10px] font-medium truncate">{w.floorLabel ? `[${w.floorLabel}] ` : ''}P{w.index} · {w.roomName}</div>
              </button>
            ))}
          </div>
        </div>

        {/* 右侧：首尾帧分段生成轨 + SOP 对话脚本 + 一镜到底合成 */}
        <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
          <div className="flex-1 overflow-y-auto p-4 space-y-3">
            <div className="flex items-center justify-between flex-wrap gap-2">
              <div className="text-[12.5px] font-semibold flex items-center gap-2">
                <Film className="w-4 h-4" style={{ color: 'var(--accent-brass)' }} />
                <span>第二步：首尾帧分镜漫游轨（共 {segments.length} 段 · 预计成片 ~{totalSec}s）</span>
              </div>
              {engineMode === 'l2-seedance' && (
                <div className="flex items-center gap-2 text-[11px] font-mono">
                  <span className="px-2 py-0.5 rounded-full text-[10px]" style={{ background: 'var(--accent-brass-soft)', color: 'var(--accent-brass)' }} title={videoProvider === 'gflow' ? 'Google Flow Omni 1.2 Flash 约 15 积分/段（支持单房无尾帧最长 15s）' : '小云雀 Seedance 约 75 积分/段'}>
                    预计 ~{segments.length * (videoProvider === 'gflow' ? 15 : 75)} 积分
                  </span>
                  <span style={{ color: 'var(--text-muted)' }}>已就绪 {readySeedanceCount} / {segments.length} 段</span>
                </div>
              )}
            </div>

            {segments.map((seg) => {
              const wpA = waypoints.find((w) => w.id === seg.fromWaypointId)
              const wpB = waypoints.find((w) => w.id === seg.toWaypointId)
              return (
                <div key={seg.id} className="rounded-[14px] p-3.5 space-y-2.5" style={cardElevated}>
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="px-2 py-0.5 rounded font-mono text-[10.5px] shrink-0" style={{ background: 'var(--accent-brass-soft)', color: 'var(--accent-brass)' }}>段 {seg.index}</span>
                      <span className="text-[12.5px] font-semibold truncate">{seg.title}</span>
                      {seg.status === 'succeeded' && <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0" />}
                      {seg.status === 'running' && <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" style={{ color: 'var(--accent-brass)' }} />}
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0 flex-wrap">
                      <label className="inline-flex items-center gap-1 text-[10.5px] px-2 py-1 rounded-lg cursor-pointer select-none" style={{ background: seg.singleRoomExplore ? 'var(--accent-brass-soft)' : 'var(--bg-canvas)', border: `1px solid ${seg.singleRoomExplore ? 'var(--accent-brass-border)' : 'var(--border-default)'}`, color: seg.singleRoomExplore ? 'var(--accent-brass)' : 'var(--text-secondary)' }} title="省略尾帧：适合单房间多视角环视探索（Omni 1.2 Flash 支持 5–15 秒长镜头）">
                        <input type="checkbox" checked={Boolean(seg.singleRoomExplore)} onChange={(e) => patchSegment(seg.id, { singleRoomExplore: e.target.checked })} className="accent-[#d4b483] cursor-pointer" />
                        <span>单房无尾帧</span>
                      </label>
                      <select value={seg.durationSec} onChange={(e) => patchSegment(seg.id, { durationSec: Number(e.target.value) })} className="apple-input rounded-lg px-2 py-1 text-[10.5px] font-mono">
                        {DURATION_OPTIONS.map((sec) => <option key={sec} value={sec}>{sec} 秒</option>)}
                      </select>
                      {engineMode === 'l2-seedance' && (
                        <button disabled={seg.status === 'running' || batchRunning} onClick={() => renderSingleSegmentById(seg.id)} className="wb-btn-secondary px-2.5 py-1 rounded-lg text-[11px] flex items-center gap-1 cursor-pointer disabled:opacity-45" style={{ color: 'var(--accent-brass)' }}>
                          {seg.status === 'running' ? <Loader2 className="w-3 h-3 animate-spin" /> : <Sparkles className="w-3 h-3" />}
                          <span>{seg.status === 'succeeded' ? '单独重跑' : '生成此段'}</span>
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="grid grid-cols-12 gap-2.5 items-stretch">
                    <div className="col-span-5 flex items-center gap-1.5">
                      <div className="flex-1 h-20 rounded-[9px] overflow-hidden relative flex items-center justify-center" style={{ background: 'var(--bg-canvas)', border: '1px solid var(--border-default)' }}>
                        {wpA?.imageUrl ? <img src={wpA.imageUrl} alt={seg.fromRoom} className="w-full h-full object-cover" /> : <span className="text-[9.5px]" style={{ color: 'var(--text-muted)' }}>缺首帧</span>}
                        <span className="absolute bottom-1 left-1 px-1.5 py-0.5 rounded bg-black/70 text-[9px] text-white">首帧 · {seg.fromRoom}</span>
                      </div>
                      <span className="text-xs font-bold opacity-60">→</span>
                      <div className="flex-1 h-20 rounded-[9px] overflow-hidden relative flex items-center justify-center" style={{ background: 'var(--bg-canvas)', border: `1px ${seg.singleRoomExplore ? 'dashed' : 'solid'} var(--border-default)`, opacity: seg.singleRoomExplore ? 0.55 : 1 }}>
                        {seg.singleRoomExplore ? <span className="text-[9.5px] text-center px-2" style={{ color: 'var(--accent-brass)' }}>AI 自由多视角环视<br />(无尾帧约束)</span> : wpB?.imageUrl ? <img src={wpB.imageUrl} alt={seg.toRoom} className="w-full h-full object-cover" /> : <span className="text-[9.5px]" style={{ color: 'var(--text-muted)' }}>缺尾帧</span>}
                        <span className="absolute bottom-1 left-1 px-1.5 py-0.5 rounded bg-black/70 text-[9px] text-white">{seg.singleRoomExplore ? '单房探索' : `尾帧 · ${seg.toRoom}`}</span>
                      </div>
                    </div>
                    <div className="col-span-7 flex flex-col">
                      <textarea rows={3} value={seg.prompt} onChange={(e) => patchSegment(seg.id, { prompt: e.target.value })} className="apple-input w-full h-full rounded-[9px] p-2 text-[10.5px] leading-relaxed resize-none" />
                    </div>
                  </div>

                  {(seg.progressMessage || seg.error) && (
                    <div className="flex items-center justify-between text-[10.5px]">
                      <span className={seg.status === 'failed' ? 'text-rose-500' : ''} style={seg.status !== 'failed' ? { color: 'var(--text-secondary)' } : undefined}>{seg.progressMessage || seg.error}</span>
                      {seg.webThreadLink && <a href={seg.webThreadLink} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 hover:underline" style={{ color: 'var(--accent-brass)' }}>小云雀任务详情 <ExternalLink className="w-3 h-3" /></a>}
                    </div>
                  )}
                  {seg.videoPreviewUrl && <div className="rounded-[10px] overflow-hidden bg-black border border-white/10"><video src={seg.videoPreviewUrl} controls muted loop className="w-full max-h-44 object-contain" /></div>}
                </div>
              )
            })}

            {assembleResult && (
              <div className="rounded-[16px] p-4 space-y-3" style={{ background: 'var(--bg-elevated)', border: '1px solid var(--accent-brass-border)' }}>
                <div className="flex items-center justify-between flex-wrap gap-2">
                  <div className="flex items-center gap-2 text-[13px] font-semibold">
                    <CheckCircle2 className="w-4 h-4 text-emerald-500" />
                    <span>房主一镜到底漫游成片已交付（{assembleResult.segmentCount} 段 · {assembleResult.totalDurationSec}s）</span>
                  </div>
                  <button onClick={() => window.workbenchApi?.workspace?.revealInFinder(assembleResult.hdVideoPath)} className="wb-btn-primary px-3 py-1 rounded-[8px] text-[11px] flex items-center gap-1.5 cursor-pointer">
                    <FolderOpen className="w-3.5 h-3.5" /> 在访达中打开交付目录
                  </button>
                </div>
                <video src={assembleResult.hdPreviewUrl} controls autoPlay className="w-full max-h-64 rounded-[12px] bg-black" />
                <div className="grid grid-cols-3 gap-2 text-[10.5px]">
                  {[
                    { show: true, label: '1080P 高清汇报版', val: formatBytesMb(assembleResult.hdBytes), color: 'var(--accent-brass)' },
                    { show: Boolean(assembleResult.wechatVideoPath), label: '微信直发压缩版', val: formatBytesMb(assembleResult.wechatBytes), cls: 'text-emerald-500' },
                    { show: Boolean(assembleResult.jianyingDraftDir), label: '剪映二次精剪草稿', val: '已同步生成 ✓' }
                  ].filter((x) => x.show).map((card) => (
                    <div key={card.label} className="rounded-lg p-2.5" style={{ background: 'var(--bg-base)', border: '1px solid var(--border-subtle)' }}>
                      <div style={{ color: 'var(--text-muted)' }}>{card.label}</div>
                      <div className={`font-mono font-semibold mt-0.5 ${card.cls || ''}`} style={card.color ? { color: card.color } : undefined}>{card.val}</div>
                    </div>
                  ))}
                </div>
              </div>
            )}
            {assembleError && <div className="rounded-[12px] bg-rose-500/15 border border-rose-500/35 px-3.5 py-2.5 text-[11.5px] text-rose-500 flex items-center gap-2"><AlertTriangle className="w-4 h-4 shrink-0" /><span>{assembleError}</span></div>}
          </div>

          {/* 入户情景对话脚本 & 业主数字人授权（SOP 规范） */}
          <div className="shrink-0" style={{ background: 'var(--bg-surface)', borderTop: '1px solid var(--border-default)' }}>
            <button type="button" onClick={() => setDialoguePanelOpen((v) => !v)} className="w-full px-3.5 py-2 flex items-center justify-between gap-2 text-left cursor-pointer hover:opacity-90">
              <div className="flex items-center gap-2 min-w-0">
                <MessageSquareText className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--accent-brass)' }} />
                <span className="text-[11.5px] font-semibold truncate">入户情景对话脚本 &amp; 业主数字人授权（SOP 规范）</span>
                <span className={`text-[9.5px] px-1.5 py-0.5 rounded-full font-medium shrink-0 ${sopState.digitalHumanAuthorized ? 'bg-emerald-500/15 text-emerald-500' : 'bg-amber-500/15 text-amber-500'}`}>
                  {sopState.digitalHumanAuthorized ? '已获书面授权' : '未授权 · 禁数字人'}
                </span>
              </div>
              <span style={{ color: 'var(--text-muted)' }}>{dialoguePanelOpen ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronUp className="w-3.5 h-3.5" />}</span>
            </button>
            {dialoguePanelOpen && (
              <div className="px-3.5 pb-3 pt-1 space-y-2" style={{ borderTop: '1px solid var(--border-subtle)' }}>
                <label className="flex items-start gap-2 rounded-[9px] px-2.5 py-2 text-[10.5px] cursor-pointer select-none" style={{ background: sopState.digitalHumanAuthorized ? 'rgba(16, 185, 129, 0.10)' : 'rgba(245, 158, 11, 0.12)', border: sopState.digitalHumanAuthorized ? '1px solid rgba(16, 185, 129, 0.35)' : '1px solid rgba(245, 158, 11, 0.40)', color: 'var(--text-primary)' }}>
                  <input type="checkbox" checked={sopState.digitalHumanAuthorized} onChange={(e) => setDigitalHumanSettings({ digitalHumanAuthorized: e.target.checked })} className="mt-0.5 accent-[#d4b483] cursor-pointer shrink-0" />
                  <span className="leading-snug flex items-center gap-1.5">
                    <ShieldCheck className={`w-3.5 h-3.5 shrink-0 ${sopState.digitalHumanAuthorized ? 'text-emerald-500' : 'text-amber-500'}`} />
                    <span>已取得业主本人书面肖像与声音授权（SOP 强约束：未授权严禁启用数字人入户）</span>
                  </span>
                </label>
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <button
                    type="button"
                    onClick={() => {
                      setDigitalHumanSettings({ digitalHumanScript: buildHomeownerDialogueScript(sopState.brief, waypoints.map((w) => w.roomName)) })
                      pushToast({ kind: 'success', title: '已生成入户情景对话脚本', detail: sopState.brief ? `已融合「${sopState.brief.stylePalette.styleName}」任务书与 ${waypoints.length} 个漫游锚点` : `已基于当前 ${waypoints.length} 个漫游点位生成情景对话脚本` })
                    }}
                    className="wb-btn-secondary px-2.5 py-1 rounded-[8px] text-[10.5px] font-medium flex items-center gap-1 cursor-pointer" style={{ color: 'var(--accent-brass)' }}
                  >
                    <Sparkles className="w-3 h-3 shrink-0" /><span>✦ 根据需求任务书自动生成入户情景对话</span>
                  </button>
                  <button
                    type="button" disabled={!sopState.digitalHumanScript.trim()}
                    onClick={() => {
                      const text = sopState.digitalHumanScript.trim()
                      if (text) copyTextToClipboard(text).then((ok) => pushToast(ok ? { kind: 'success', title: '入户情景对话脚本已复制', detail: '可直接粘贴至配音工具或剪映字幕轨道' } : { kind: 'warning', title: '复制失败，请手动全选复制文本框内容' }))
                    }}
                    className="wb-btn-secondary px-2.5 py-1 rounded-[8px] text-[10.5px] flex items-center gap-1 cursor-pointer disabled:opacity-45"
                  >
                    <Copy className="w-3 h-3 shrink-0" /><span>复制脚本</span>
                  </button>
                </div>
                <textarea rows={4} value={sopState.digitalHumanScript} onChange={(e) => setDigitalHumanSettings({ digitalHumanScript: e.target.value })} placeholder="点击上方按钮根据《设计任务书》与漫游路线一键生成入户情景解说/业主对话脚本，或直接手写编辑..." className="apple-input w-full rounded-[9px] p-2 text-[10.5px] leading-relaxed resize-none" />
              </div>
            )}
          </div>

          {/* 底部交付选项与一键成片栏 */}
          <div className="p-3.5 shrink-0 space-y-2.5" style={{ background: 'var(--bg-base)', borderTop: '1px solid var(--border-default)' }}>
            <div className="flex flex-wrap items-center gap-4 text-[11px]" style={{ color: 'var(--text-secondary)' }}>
              {deliveryChecks.map(([checked, setter, label]) => (
                <label key={label} className="flex items-center gap-1.5 cursor-pointer"><input type="checkbox" checked={checked} onChange={(e) => setter(e.target.checked)} className="accent-[#d4b483]" /><span>{label}</span></label>
              ))}
            </div>
            <div className="flex items-center justify-between gap-2.5">
              {engineMode === 'l2-seedance' ? (
                <button disabled={batchRunning || assembling} onClick={handleBatchRenderAllSeedance} className="wb-btn-secondary flex-1 py-2.5 rounded-[11px] text-[12px] font-medium flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-45" style={{ color: 'var(--accent-brass)' }}>
                  {batchRunning ? <Loader2 className="w-4 h-4 animate-spin" /> : <Wand2 className="w-4 h-4" />}
                  <span>{batchRunning ? `正在调用 ${videoProvider === 'gflow' ? 'Google Flow' : '小云雀 Seedance'} 批量生成首尾帧...` : `① 批量生成全部未完成首尾帧（${videoProvider === 'gflow' ? 'gflow' : '小云雀'} · ${selectedModel}）`}</span>
                </button>
              ) : (
                <div className="flex-1 text-[11px]" style={{ color: 'var(--text-muted)' }}>L1 离线极速模式：消耗 0 积分，直接用各锚点高清图合成 2.5D 推进 + 实时小地图预览成片</div>
              )}
              <button disabled={assembling || batchRunning} onClick={handleAssembleFinalVideo} className="wb-btn-primary px-5 py-2.5 rounded-[11px] text-[12px] flex items-center gap-1.5 cursor-pointer disabled:opacity-45">
                {assembling ? <Loader2 className="w-4 h-4 animate-spin" /> : <Play className="w-4 h-4" />}
                <span>{assembling ? 'FFmpeg 正在叠加小地图并合成...' : engineMode === 'l2-seedance' ? '② 一镜到底合成最终漫游大片 (.mp4)' : '一键合成 L1 房主漫游预演 (.mp4)'}</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </ModalShell>
  )
}
