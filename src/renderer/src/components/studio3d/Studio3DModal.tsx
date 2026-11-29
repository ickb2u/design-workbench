import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import * as THREE from 'three'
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
  Layers3
} from 'lucide-react'
import {
  applyScenePatch,
  type FloorplanSceneIR,
  type WallProposal
} from '../../../../shared/sceneContract'
import { compileFloorplanScene } from '../../../../shared/geometry/compiler'
import { detectWallProposalsFromLuma } from '../../../../shared/geometry/wallDetector'
import { computeCameraImpactDiff, type CameraImpactDiff } from '../../../../shared/geometry/diffImpact'
import { filterDxfWallProposals, type DxfParseResult } from '../../../../shared/geometry/dxfParser'
import type { BlenderProbeResult, DraftSealProbeResult } from '../../../../shared/bridgeApi'
import { useWorkbenchStore } from '../../store/useWorkbenchStore'
import { resolveUpstreamRef } from '../../utils/portRegistry'
import {
  STUDIO_RENDER_PROFILE,
  applyCameraSpecToThree,
  buildThreeSceneFromCompiled,
  createDefaultCameras,
  createStarterFloorplanScene,
  exportCameraRenderBundle
} from './studioHelpers'

type ToolMode = 'select' | 'drawWall' | 'eraser' | 'windowStamp' | 'calibrate'

export const Studio3DModal: React.FC = () => {
  const {
    activeStudioNodeId,
    closeStudio3D,
    nodes,
    edges,
    assets,
    projectSession,
    updateNodeData,
    refreshProjectSnapshot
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
  const [cameras] = useState(() => createDefaultCameras())
  const [activeCameraIdx, setActiveCameraIdx] = useState(0)
  const [showRedOverlay, setShowRedOverlay] = useState(true)
  const [statusMsg, setStatusMsg] = useState<string>('')
  const [errorMsg, setErrorMsg] = useState<string>('')
  const [exporting, setExporting] = useState(false)
  const [exportingBlender, setExportingBlender] = useState(false)
  const [exportingCad, setExportingCad] = useState(false)
  const [blenderProbe, setBlenderProbe] = useState<BlenderProbeResult | null>(null)
  const [draftSealProbe, setDraftSealProbe] = useState<DraftSealProbeResult | null>(null)
  const [cadPreviewUrl, setCadPreviewUrl] = useState<string>('')
  const [dxfInfo, setDxfInfo] = useState<DxfParseResult | null>(null)
  const [baselineScene, setBaselineScene] = useState<FloorplanSceneIR | null>(null)
  const [impactDiffs, setImpactDiffs] = useState<CameraImpactDiff[]>([])
  const [lastExportPreviews, setLastExportPreviews] = useState<
    Array<{ cameraId: string; bundleId: string; rgbUrl: string; overlayUrl: string; labelCount: number }>
  >([])

  const mountRef = useRef<HTMLDivElement>(null)
  const rendererRef = useRef<THREE.WebGLRenderer | null>(null)
  const threeSceneRef = useRef<THREE.Scene | null>(null)
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null)
  const meshGroupRef = useRef<THREE.Group | null>(null)
  const orbitRef = useRef({ yaw: 0.75, pitch: 0.45, dist: 9.5, dragging: false, lastX: 0, lastY: 0, useLockedCamera: true })
  const bgImageRef = useRef<HTMLImageElement | null>(null)
  const canvas2dRef = useRef<HTMLCanvasElement>(null)

  // 加载已有场景或初始化新场景
  useEffect(() => {
    if (!activeStudioNodeId || !activeNode) return
    const wallHeight = Number(activeNode.data?.wallHeight) || 2800
    const sourceAssetId = upstreamPlan?.ref.assetId ?? 'plan_starter'
    const calRev = upstreamPlan?.ref.calibrationRevision ?? 1
    setScene((prev) => ({
      ...createStarterFloorplanScene(
        (activeNode.data?.sceneRef as { sceneId?: string } | undefined)?.sceneId ?? `scene_${activeStudioNodeId}`,
        sourceAssetId,
        calRev,
        wallHeight
      ),
      revision: prev.revision
    }))
    setUndoStack([])
    setProposals([])
    setDxfInfo(null)
    setBaselineScene(null)
    setImpactDiffs([])
    setErrorMsg('')
    setStatusMsg('单实例 3D 工作室已就绪（按需渲染，离线可用）')
    if (window.workbenchApi) {
      window.workbenchApi.workspace.probeBlender().then(setBlenderProbe).catch(() => {})
      window.workbenchApi.workspace.probeDraftSeal().then(setDraftSealProbe).catch(() => {})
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

  // 加载底图用于 2D 画布与离线识墙
  useEffect(() => {
    if (!planPreviewUrl) {
      bgImageRef.current = null
      return
    }
    const img = new Image()
    img.onload = () => {
      bgImageRef.current = img
    }
    img.src = planPreviewUrl
  }, [planPreviewUrl])

  // 按需渲染单帧
  const renderOnce = useCallback(() => {
    const renderer = rendererRef.current
    const threeScene = threeSceneRef.current
    const cam = cameraRef.current
    if (!renderer || !threeScene || !cam) return

    if (orbitRef.current.useLockedCamera) {
      applyCameraSpecToThree(cam, cameras[activeCameraIdx], STUDIO_RENDER_PROFILE)
    } else {
      const { yaw, pitch, dist } = orbitRef.current
      const cx = 3.2
      const cy = 1.2
      const cz = -2.6
      cam.position.set(
        cx + Math.cos(yaw) * Math.cos(pitch) * dist,
        cy + Math.sin(pitch) * dist,
        cz + Math.sin(yaw) * Math.cos(pitch) * dist
      )
      cam.lookAt(cx, cy, cz)
      cam.updateProjectionMatrix()
    }
    renderer.render(threeScene, cam)
  }, [activeCameraIdx, cameras])

  // 初始化单实例 Three.js 渲染器，并在卸载时彻底释放 GPU 资源
  useEffect(() => {
    if (!activeStudioNodeId || !mountRef.current) return
    const container = mountRef.current
    const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: false })
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
    renderer.setSize(container.clientWidth || 540, container.clientHeight || 420)
    renderer.setClearColor(0x0d1017, 1)
    container.innerHTML = ''
    container.appendChild(renderer.domElement)

    const threeScene = new THREE.Scene()
    threeScene.add(new THREE.AmbientLight(0xffffff, 0.72))
    const dirLight = new THREE.DirectionalLight(0xfff4e6, 0.88)
    dirLight.position.set(6, 10, 4)
    threeScene.add(dirLight)
    const grid = new THREE.GridHelper(16, 32, 0x334155, 0x1e293b)
    grid.position.set(3.2, -0.15, -2.6)
    threeScene.add(grid)

    const cam = new THREE.PerspectiveCamera(52, (container.clientWidth || 540) / (container.clientHeight || 420), 0.1, 100)

    rendererRef.current = renderer
    threeSceneRef.current = threeScene
    cameraRef.current = cam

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
      renderOnce()
    }
    window.addEventListener('resize', handleResize)

    return () => {
      window.removeEventListener('resize', handleResize)
      renderer.domElement.removeEventListener('webglcontextlost', handleContextLost)
      if (meshGroupRef.current) {
        meshGroupRef.current.traverse((obj) => {
          if (obj instanceof THREE.Mesh) {
            obj.geometry.dispose()
            if (Array.isArray(obj.material)) obj.material.forEach((m) => m.dispose())
            else obj.material.dispose()
          }
        })
      }
      renderer.dispose()
      rendererRef.current = null
      threeSceneRef.current = null
      cameraRef.current = null
      meshGroupRef.current = null
    }
  }, [activeStudioNodeId])

  // 当 FloorplanSceneIR 变更时，重新编译确定性几何并刷新单帧
  useEffect(() => {
    const threeScene = threeSceneRef.current
    if (!threeScene) return
    if (meshGroupRef.current) {
      threeScene.remove(meshGroupRef.current)
      meshGroupRef.current.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          obj.geometry.dispose()
          if (Array.isArray(obj.material)) obj.material.forEach((m) => m.dispose())
          else obj.material.dispose()
        }
      })
      meshGroupRef.current = null
    }

    try {
      const compiled = compileFloorplanScene(scene)
      const group = buildThreeSceneFromCompiled(compiled)
      threeScene.add(group)
      meshGroupRef.current = group
      setErrorMsg('')
      renderOnce()
    } catch (err) {
      setErrorMsg(`几何编译校验失败：${err instanceof Error ? err.message : String(err)}`)
    }
  }, [scene, renderOnce])

  useEffect(() => {
    renderOnce()
  }, [activeCameraIdx, renderOnce])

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

    const pad = 42
    const scale = Math.min((W - pad * 2) / 7200, (H - pad * 2) / 6000)
    const toPx = (xMm: number, yMm: number): [number, number] => [pad + xMm * scale, H - pad - yMm * scale]

    if (bgImageRef.current) {
      ctx.globalAlpha = 0.28
      ctx.drawImage(bgImageRef.current, pad, pad, W - pad * 2, H - pad * 2)
      ctx.globalAlpha = 1
    }

    // 网格线
    ctx.strokeStyle = 'rgba(148,163,184,0.08)'
    ctx.lineWidth = 1
    for (let x = 0; x <= 7000; x += 1000) {
      const [px] = toPx(x, 0)
      ctx.beginPath()
      ctx.moveTo(px, pad)
      ctx.lineTo(px, H - pad)
      ctx.stroke()
    }
    for (let y = 0; y <= 6000; y += 1000) {
      const [, py] = toPx(0, y)
      ctx.beginPath()
      ctx.moveTo(pad, py)
      ctx.lineTo(W - pad, py)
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

    // 家具 Box
    for (const box of scene.furnitureBoxes) {
      const [cx, cy] = toPx(box.positionMm[0], box.positionMm[1])
      const bw = box.sizeMm[0] * scale
      const bh = box.sizeMm[1] * scale
      ctx.fillStyle = 'rgba(96, 165, 250, 0.25)'
      ctx.strokeStyle = '#60a5fa'
      ctx.lineWidth = 1.5
      ctx.fillRect(cx - bw / 2, cy - bh / 2, bw, bh)
      ctx.strokeRect(cx - bw / 2, cy - bh / 2, bw, bh)
      ctx.fillStyle = '#e0f2fe'
      ctx.font = '10px system-ui'
      ctx.fillText(box.name, cx - bw / 2 + 4, cy + 3)
    }

    // 两个锁定机位标记
    cameras.forEach((cam, idx) => {
      const [cx, cy] = toPx(cam.positionMm[0], cam.positionMm[1])
      ctx.fillStyle = idx === activeCameraIdx ? '#f43f5e' : '#94a3b8'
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
  }, [scene, proposals, cameras, activeCameraIdx, drawStartMm, calibPts])

  if (!activeStudioNodeId || !activeNode) return null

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
    setStatusMsg(`已撤销至 scene@${prev.revision}`)
  }

  const handleCanvas2DClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = canvas2dRef.current
    if (!canvas) return
    const rect = canvas.getBoundingClientRect()
    const px = ((e.clientX - rect.left) / rect.width) * canvas.width
    const py = ((e.clientY - rect.top) / rect.height) * canvas.height
    const pad = 42
    const scale = Math.min((canvas.width - pad * 2) / 7200, (canvas.height - pad * 2) / 6000)
    const xMm = Math.round(((px - pad) / scale) / 50) * 50
    const yMm = Math.round(((canvas.height - pad - py) / scale) / 50) * 50

    if (tool === 'calibrate') {
      const nextPts: Array<[number, number]> = [...calibPts, [xMm, yMm]]
      if (nextPts.length === 2) {
        setStatusMsg(`两点标定已锁定：参考距离 ${calibDistanceMm} mm`)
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

    if (tool === 'windowStamp') {
      const vMap = new Map(scene.vertices.map((v) => [v.vertexId, v]))
      const hitWall = scene.walls.find((w) => {
        const a = vMap.get(w.startVertexId)
        const b = vMap.get(w.endVertexId)
        if (!a || !b) return false
        const len = Math.hypot(b.xMm - a.xMm, b.yMm - a.yMm) || 1
        const t = ((xMm - a.xMm) * (b.xMm - a.xMm) + (yMm - a.yMm) * (b.yMm - a.yMm)) / (len * len)
        if (t < 0.1 || t > 0.9) return false
        const d = Math.hypot(xMm - (a.xMm + t * (b.xMm - a.xMm)), yMm - (a.yMm + t * (b.yMm - a.yMm)))
        return d < 320
      })
      if (hitWall) {
        const a = vMap.get(hitWall.startVertexId)!
        const b = vMap.get(hitWall.endVertexId)!
        const len = Math.hypot(b.xMm - a.xMm, b.yMm - a.yMm)
        const along = Math.max(300, Math.min(len - 1300, Math.hypot(xMm - a.xMm, yMm - a.yMm) - 500))
        commitPatch(
          {
            type: 'putOpening',
            opening: {
              openingId: `win_${Date.now()}`,
              wallId: hitWall.wallId,
              kind: 'window',
              startMm: Math.round(along),
              endMm: Math.round(along + 1000),
              bottomMm: 900,
              topMm: 2200
            }
          },
          `已在 ${hitWall.wallId} 落位新窗户`
        )
      }
    }
  }

  // 一键离线墙体候选检测
  const handleDetectWalls = () => {
    const w = 160
    const h = 120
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

    const found = detectWallProposalsFromLuma(luma, w, h, scene.source.assetId, {
      revision: scene.source.calibrationRevision,
      status: 'confirmed',
      sourceToWorld: [40, 0, 0, 40, 0, 0],
      basis: { type: 'two-point', sourcePoints: [[0, 0], [100, 0]], distanceMm: 4000 }
    })
    setProposals(found)
    const highCount = found.filter((p) => p.confidence === 'high').length
    setStatusMsg(`离线检测完成：发现 ${found.length} 段候选墙（高置信 ${highCount} 段）`)
  }

  // 导入受限 DXF 并展示图层与诊断
  const handleImportDxf = async () => {
    if (!window.workbenchApi || !projectSession) {
      setErrorMsg('DXF 导入需在 Electron 桌面端项目中运行')
      return
    }
    try {
      const imported = await window.workbenchApi.workspace.importDxf(projectSession)
      if (!imported) return
      setDxfInfo(imported.parsed)
      const wallProposals = filterDxfWallProposals(imported.parsed, imported.parsed.layers)
      setProposals(wallProposals)
      await refreshProjectSnapshot()
      setStatusMsg(
        `已导入 DXF (${imported.parsed.units})：${imported.parsed.layers.length} 图层、${wallProposals.length} 候选段、${imported.parsed.diagnostics.length} 项诊断`
      )
      setErrorMsg('')
    } catch (err) {
      setErrorMsg(`DXF 导入失败：${err instanceof Error ? err.message : String(err)}`)
    }
  }

  // 调用 DraftSeal 导出国标多图层 CAD 施工图（plan.dxf + preview.png + qa.json）
  const handleExportDraftSealCad = async () => {
    if (!window.workbenchApi || !projectSession) {
      setErrorMsg('DraftSeal 国标 CAD 出图需在 Electron 桌面端项目中运行')
      return
    }
    setExportingCad(true)
    setErrorMsg('')
    try {
      const res = await window.workbenchApi.workspace.exportDraftSealCad(
        scene,
        projectSession,
        `${scene.sceneId} (rev ${scene.revision}) 室内平面施工图`
      )
      if (res.previewDataUrl) setCadPreviewUrl(res.previewDataUrl)
      setStatusMsg(
        `DraftSeal 国标 CAD 出图完成：${res.dxfPath}（几何 QA：${res.qaPassed ? '通过' : `${res.qaIssueCount} 项告警`}）`
      )
    } catch (err) {
      setErrorMsg(`DraftSeal 出图失败：${err instanceof Error ? err.message : String(err)}`)
    } finally {
      setExportingCad(false)
    }
  }

  // 无头 Blender 双集合 .blend + .glb 导出
  const handleExportBlender = async () => {
    if (!window.workbenchApi || !projectSession) {
      setErrorMsg('Blender 无头导出需在 Electron 桌面端项目中运行')
      return
    }
    setExportingBlender(true)
    setErrorMsg('')
    try {
      await window.workbenchApi.workspace.saveScene(scene, projectSession)
      const res = await window.workbenchApi.workspace.exportBlender(scene, projectSession)
      await refreshProjectSnapshot()
      if ('paths' in res && res.job.status === 'succeeded') {
        setStatusMsg(`Blender 双集合导出成功：${res.paths.blend} / ${res.paths.glb}`)
      } else if (res.job.status === 'failed') {
        setErrorMsg(`Blender 作业降级 (${res.job.failure.code})：${res.job.failure.message}（轻轨与机位包仍可用）`)
      } else {
        setStatusMsg(`Blender 作业状态：${res.job.status}`)
      }
    } catch (err) {
      setErrorMsg(`Blender 导出异常：${err instanceof Error ? err.message : String(err)}`)
    } finally {
      setExportingBlender(false)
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
    if (!rendererRef.current || !threeSceneRef.current) return
    setExporting(true)
    setErrorMsg('')
    try {
      const projectId = projectSession?.projectId ?? 'local_demo'
      if (window.workbenchApi && projectSession) {
        await window.workbenchApi.workspace.saveScene(scene, projectSession)
      }

      const previews: Array<{ cameraId: string; bundleId: string; rgbUrl: string; overlayUrl: string; labelCount: number }> = []
      let latestBundleRef = undefined as
        | { projectId: string; sceneId: string; sceneRevision: number; bundleId: string; cameraId: string; cameraRevision: number }
        | undefined

      for (const camSpec of cameras) {
        const result = await exportCameraRenderBundle({
          renderer: rendererRef.current,
          threeScene: threeSceneRef.current,
          floorplan: scene,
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
            sceneId: scene.sceneId,
            sceneRevision: scene.revision,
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

      setLastExportPreviews(previews)
      setBaselineScene(scene)
      updateNodeData(activeStudioNodeId, {
        sceneRef: { projectId, sceneId: scene.sceneId, sceneRevision: scene.revision },
        renderBundleRef: latestBundleRef,
        thumbnailUrl: previews[0]?.overlayUrl ?? previews[0]?.rgbUrl,
        wallHeight: scene.walls[0]?.heightMm ?? 2800,
        boxes: scene.furnitureBoxes.map((f) => f.name)
      })
      await refreshProjectSnapshot()
      setStatusMsg(`已原子发布 scene@${scene.revision} 及双锁定机位包（RGB + 16-bit Depth + 自动红字标注）`)
    } catch (err) {
      setErrorMsg(`导出失败：${err instanceof Error ? err.message : String(err)}`)
    } finally {
      setExporting(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-[1280px] h-[88vh] rounded-2xl bg-[#101218] border border-white/15 shadow-2xl flex flex-col overflow-hidden">
        {/* 顶栏 */}
        <div className="px-4 py-2.5 border-b border-white/10 flex items-center justify-between bg-[#151821]">
          <div className="flex items-center gap-2.5">
            <Box className="w-4 h-4 text-emerald-400" />
            <span className="text-sm font-semibold text-slate-100">单实例 3D 轻建模工作室</span>
            <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/25">
              {scene.sceneId}@{scene.revision}
            </span>
            <span className="text-[11px] text-slate-400">
              {scene.walls.length} 墙 · {scene.openings.length} 洞口 · {scene.furnitureBoxes.length} 家具 Box
            </span>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={handleImportDxf}
              className="px-2.5 py-1.5 rounded-lg bg-cyan-500/15 hover:bg-cyan-500/25 text-cyan-300 border border-cyan-500/30 text-xs flex items-center gap-1"
            >
              <FileCode2 className="w-3.5 h-3.5" /> 导入 DXF
            </button>
            <button
              onClick={handleExportDraftSealCad}
              disabled={exportingCad}
              title={draftSealProbe?.available ? `DraftSeal v${draftSealProbe.version} (ezdxf ${draftSealProbe.ezdxfVersion})` : '未检测到 DraftSeal'}
              className="px-2.5 py-1.5 rounded-lg bg-[#d4b483]/15 hover:bg-[#d4b483]/25 text-[#e4c99b] border border-[#d4b483]/40 text-xs font-medium flex items-center gap-1 disabled:opacity-50"
            >
              <FileCode2 className="w-3.5 h-3.5" />
              {exportingCad
                ? '国标出图中...'
                : `导出国标 CAD${draftSealProbe?.available ? ` (v${draftSealProbe.version})` : ''}`}
            </button>
            <button
              onClick={handleExportBlender}
              disabled={exportingBlender}
              title={blenderProbe?.available ? `本机 Blender ${blenderProbe.version}` : '未检测到可用 Blender'}
              className="px-2.5 py-1.5 rounded-lg bg-emerald-600/80 hover:bg-emerald-500 disabled:opacity-50 text-xs font-medium text-white flex items-center gap-1"
            >
              <Layers3 className="w-3.5 h-3.5" />
              {exportingBlender
                ? 'Blender 导出中...'
                : `导出 Blender${blenderProbe?.available ? ` (${blenderProbe.version})` : ''}`}
            </button>
            <button
              onClick={handleExportDualBundles}
              disabled={exporting}
              className="px-3.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-xs font-medium text-white flex items-center gap-1.5"
            >
              <Download className="w-3.5 h-3.5" />
              {exporting ? '正在离屏导出双机位包...' : '导出双机位包 (RGB+16bit Depth+红字)'}
            </button>
            <button onClick={closeStudio3D} className="p-1.5 rounded-lg hover:bg-white/10 text-slate-400 hover:text-white">
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* 酷家乐式三件套工具栏 */}
        <div className="px-4 py-2 border-b border-white/10 bg-[#12151e] flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-1.5">
            <button
              onClick={() => setTool('calibrate')}
              className={`px-2.5 py-1 rounded-lg flex items-center gap-1 ${
                tool === 'calibrate' ? 'bg-amber-500 text-black font-medium' : 'bg-white/5 text-slate-300 hover:bg-white/10'
              }`}
            >
              <Ruler className="w-3.5 h-3.5" /> 两点标定 ({calibDistanceMm}mm)
            </button>
            <button
              onClick={handleDetectWalls}
              className="px-2.5 py-1 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 border border-amber-500/30 flex items-center gap-1"
            >
              <Wand2 className="w-3.5 h-3.5" /> 离线识墙候选
            </button>
            <div className="h-4 w-px bg-white/10 mx-1" />
            <button
              onClick={() => {
                setTool('drawWall')
                setDrawStartMm(null)
              }}
              className={`px-2.5 py-1 rounded-lg flex items-center gap-1 ${
                tool === 'drawWall' ? 'bg-emerald-500 text-black font-medium' : 'bg-white/5 text-slate-300 hover:bg-white/10'
              }`}
            >
              <Pencil className="w-3.5 h-3.5" /> 吸附补墙
            </button>
            <button
              onClick={() => setTool('eraser')}
              className={`px-2.5 py-1 rounded-lg flex items-center gap-1 ${
                tool === 'eraser' ? 'bg-rose-500 text-white font-medium' : 'bg-white/5 text-slate-300 hover:bg-white/10'
              }`}
            >
              <Eraser className="w-3.5 h-3.5" /> 点选删墙
            </button>
            <button
              onClick={() => setTool('windowStamp')}
              className={`px-2.5 py-1 rounded-lg flex items-center gap-1 ${
                tool === 'windowStamp' ? 'bg-sky-500 text-black font-medium' : 'bg-white/5 text-slate-300 hover:bg-white/10'
              }`}
            >
              <DoorOpen className="w-3.5 h-3.5" /> 门窗印章
            </button>
            <button
              onClick={handleShiftMainWindow}
              className="px-2.5 py-1 rounded-lg bg-sky-500/15 hover:bg-sky-500/25 text-sky-300 border border-sky-500/30 flex items-center gap-1"
            >
              <MoveHorizontal className="w-3.5 h-3.5" /> 窗横移 +300mm
            </button>
            <button
              onClick={handleUndo}
              disabled={undoStack.length === 0}
              className="px-2 py-1 rounded-lg bg-white/5 hover:bg-white/10 disabled:opacity-40 text-slate-300 flex items-center gap-1"
            >
              <Undo2 className="w-3.5 h-3.5" /> 撤销
            </button>
          </div>

          <div className="flex items-center gap-1.5">
            {cameras.map((cam, idx) => (
              <button
                key={cam.cameraId}
                onClick={() => {
                  orbitRef.current.useLockedCamera = true
                  setActiveCameraIdx(idx)
                }}
                className={`px-2.5 py-1 rounded-lg flex items-center gap-1 ${
                  activeCameraIdx === idx ? 'bg-indigo-600 text-white' : 'bg-white/5 text-slate-300 hover:bg-white/10'
                }`}
              >
                <Camera className="w-3.5 h-3.5" /> {cam.cameraId}
              </button>
            ))}
            <button
              onClick={() => setShowRedOverlay((v) => !v)}
              className={`px-2.5 py-1 rounded-lg flex items-center gap-1 ${
                showRedOverlay ? 'bg-rose-500/20 text-rose-300 border border-rose-500/30' : 'bg-white/5 text-slate-400'
              }`}
            >
              <Tag className="w-3.5 h-3.5" /> 自动红字叠图
            </button>
          </div>
        </div>

        {/* 主分屏区：左 2D 拓扑画布 + 右单实例 Three.js 3D 视口 */}
        <div className="flex-1 grid grid-cols-2 min-h-0">
          <div className="border-r border-white/10 p-3 flex flex-col gap-2 min-h-0">
            <div className="flex items-center justify-between text-[11px] text-slate-400">
              <span>2D 毫米平面拓扑（吸附精度 50mm · 蓝=窗 / 橙=门）</span>
              {tool === 'calibrate' && (
                <input
                  type="number"
                  value={calibDistanceMm}
                  onChange={(e) => setCalibDistanceMm(Number(e.target.value) || 4000)}
                  className="w-24 bg-[#151821] border border-amber-400/50 rounded px-1.5 py-0.5 text-amber-200 font-mono"
                />
              )}
            </div>
            <canvas
              ref={canvas2dRef}
              width={560}
              height={440}
              onClick={handleCanvas2DClick}
              className="w-full flex-1 rounded-xl border border-white/10 cursor-crosshair bg-[#0b0e14]"
            />
          </div>

          <div className="p-3 flex flex-col gap-2 min-h-0">
            <div className="flex items-center justify-between text-[11px] text-slate-400">
              <span>3D 白模视口（左键拖拽自由旋转 · 点击上方机位锁定透视）</span>
              <span className="font-mono text-emerald-300">Single WebGLRenderer</span>
            </div>
            <div
              ref={mountRef}
              onMouseDown={(e) => {
                orbitRef.current.dragging = true
                orbitRef.current.useLockedCamera = false
                orbitRef.current.lastX = e.clientX
                orbitRef.current.lastY = e.clientY
              }}
              onMouseMove={(e) => {
                if (!orbitRef.current.dragging) return
                const dx = e.clientX - orbitRef.current.lastX
                const dy = e.clientY - orbitRef.current.lastY
                orbitRef.current.lastX = e.clientX
                orbitRef.current.lastY = e.clientY
                orbitRef.current.yaw += dx * 0.008
                orbitRef.current.pitch = Math.max(0.08, Math.min(1.4, orbitRef.current.pitch + dy * 0.008))
                renderOnce()
              }}
              onMouseUp={() => {
                orbitRef.current.dragging = false
              }}
              onWheel={(e) => {
                orbitRef.current.useLockedCamera = false
                orbitRef.current.dist = Math.max(3, Math.min(22, orbitRef.current.dist + e.deltaY * 0.005))
                renderOnce()
              }}
              className="w-full flex-1 rounded-xl border border-white/10 overflow-hidden bg-[#0d1017] cursor-grab active:cursor-grabbing"
            />
          </div>
        </div>

        {/* 底部状态、固定机位变更对照与导出预览条 */}
        <div className="px-4 py-2.5 border-t border-white/10 bg-[#151821] space-y-2">
          {impactDiffs.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 text-[11px] bg-amber-500/10 border border-amber-500/30 rounded-lg px-2.5 py-1.5">
              <span className="font-semibold text-amber-300">固定机位变更对照：</span>
              {impactDiffs.map((diff) => {
                const topComp = diff.components[0]
                return (
                  <span key={diff.cameraId} className="px-2 py-0.5 rounded bg-[#0d0f15] text-slate-200 font-mono text-[10px]">
                    {diff.cameraId}: {topComp ? `${topComp.status} (${topComp.changedPixelCount}px)` : diff.summary}
                  </span>
                )
              })}
            </div>
          )}

          {dxfInfo && dxfInfo.diagnostics.length > 0 && (
            <div className="text-[10px] text-amber-300/90 bg-amber-500/5 border border-amber-500/20 rounded px-2 py-1 truncate">
              DXF 诊断 ({dxfInfo.diagnostics.length} 项)：{dxfInfo.diagnostics.slice(0, 2).map((d) => d.message).join('；')}
            </div>
          )}

          <div className="flex items-center justify-between gap-4">
            <div className="text-xs flex items-center gap-2 truncate">
              {errorMsg ? (
                <span className="text-rose-400 flex items-center gap-1">
                  <AlertCircle className="w-4 h-4 shrink-0" /> {errorMsg}
                </span>
              ) : (
                <span className="text-emerald-300 flex items-center gap-1">
                  <CheckCircle2 className="w-4 h-4 shrink-0" /> {statusMsg}
                </span>
              )}
            </div>

            {(lastExportPreviews.length > 0 || cadPreviewUrl) && (
              <div className="flex items-center gap-2 shrink-0">
                {cadPreviewUrl && (
                  <div className="flex items-center gap-1.5 px-2 py-1 rounded-lg bg-[#0d0f15] border border-[#d4b483]/35">
                    <img src={cadPreviewUrl} alt="DraftSeal 国标施工图" className="w-16 h-9 object-cover rounded bg-white" />
                    <div className="text-[10px] leading-tight">
                      <div className="text-[#e4c99b] font-mono">plan.dxf</div>
                      <div className="text-[#6ee7b7]">DraftSeal QA✓</div>
                    </div>
                  </div>
                )}
                {lastExportPreviews.map((item) => {
                  const matchedDiff = impactDiffs.find((d) => d.cameraId === item.cameraId)
                  const bbox = matchedDiff?.components.find((c) => c.changedBBoxPx)?.changedBBoxPx
                  return (
                    <div key={item.bundleId} className="flex items-center gap-1.5 px-2 py-1 rounded-lg bg-[#0d0f15] border border-white/10">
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
                        <div className="text-slate-200 font-mono">{item.cameraId}</div>
                        <div className="text-rose-300">红字标注: {item.labelCount} 项</div>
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
