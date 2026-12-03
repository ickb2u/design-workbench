export interface WalkthroughWaypoint {
  id: string
  index: number
  roomName: string
  /** 可选楼层标签（如 1F / 2F / 3F / B1 / B2 / 庭院） */
  floorLabel?: string
  /** 平面图归一化坐标 (0..1) */
  x: number
  y: number
  /** 视线朝向目标归一化坐标 (0..1)，用于画小地图红色 FOV 视锥角 */
  lookX: number
  lookY: number
  /** 房主第一视角眼高（默认 1550mm） */
  eyeHeightMm: number
  /** 该机位关键帧图片（data:image/... 或本地路径或 workbench-asset://） */
  imageUrl?: string
  imageName?: string
}

export type WalkthroughSegmentStatus = 'idle' | 'running' | 'succeeded' | 'failed'

export interface WalkthroughSegment {
  id: string
  index: number
  fromWaypointId: string
  toWaypointId: string
  fromRoom: string
  toRoom: string
  title: string
  prompt: string
  durationSec: number
  /** 勾选后省略尾帧，由 Omni 1.2 Flash 单图驱动 5-15s 单房间多视角环视探索 */
  singleRoomExplore?: boolean
  status: WalkthroughSegmentStatus
  progressMessage?: string
  videoPath?: string
  videoPreviewUrl?: string
  threadId?: string
  runId?: string
  webThreadLink?: string
  error?: string
}

export interface SeedanceModelItem {
  key: string
  name: string
  kind: 'video' | 'image'
}

export type SeedanceProbeResult =
  | {
      available: true
      cliPath: string
      loggedIn: boolean
      source: string
      spaceName: string
      creditBalance?: string
      models: SeedanceModelItem[]
    }
  | {
      available: false
      error: string
    }

export type WalkthroughVideoProvider = 'gflow' | 'seedance'

export type GflowProbeResult =
  | {
      available: true
      cliPath: string
      authenticated: boolean
      defaultProfile: string
      profiles: Array<{ name: string; email?: string; isDefault: boolean }>
      models: SeedanceModelItem[]
    }
  | {
      available: false
      error: string
    }

export interface WalkthroughSegmentRenderRequest {
  segmentId: string
  /** 前端生成的本次渲染关联 ID（用于丢弃旧运行/旧会话的迟到 IPC 进度事件） */
  clientRunId?: string
  title: string
  prompt: string
  startImageSource: string
  /** 尾帧图片；留空时自动切换为单房间多视角漫游（Omni 1.2 Flash 支持最长 15s） */
  endImageSource?: string
  provider?: WalkthroughVideoProvider
  gflowProfile?: string
  model: string
  resolution?: '480p' | '720p' | '1080p'
  durationSec: number
}

export interface WalkthroughSegmentProgressEvent {
  segmentId: string
  phase: 'prepare' | 'submit' | 'polling' | 'downloading' | 'succeeded' | 'failed'
  message: string
  elapsedSec?: number
  threadId?: string
  runId?: string
  webThreadLink?: string
  /** 主进程 IPC 注入的项目/会话/运行关联元数据（TLA-03 / TLA-04） */
  projectId?: string
  sessionId?: number
  clientRunId?: string
}

export interface WalkthroughSegmentRenderResult {
  segmentId: string
  status: 'succeeded' | 'failed'
  videoPath?: string
  videoPreviewUrl?: string
  threadId?: string
  runId?: string
  webThreadLink?: string
  error?: string
}

export interface WalkthroughAssembleRequest {
  projectTitle: string
  mode: 'l2-seedance' | 'l1-offline'
  floorplanImageSource?: string
  waypoints: WalkthroughWaypoint[]
  segments: Array<{
    id: string
    title: string
    fromRoom: string
    toRoom: string
    durationSec: number
    singleRoomExplore?: boolean
    videoPath?: string
    startImageSource?: string
    endImageSource?: string
  }>
  includeMinimap: boolean
  includeSubtitles: boolean
  includeBgm: boolean
  exportWechatCopy: boolean
  exportJianyingDraft: boolean
  openFolderAfterExport?: boolean
  /** 可选：前端 HTML5 Canvas 光栅化的高清透明小地图底板 PNG（data:image/png;base64,...） */
  minimapOverlayDataUrl?: string
  /** 可选：前端光栅化的发光红色房主位置圆点 PNG（26x26） */
  dotOverlayDataUrl?: string
}

export interface WalkthroughAssembleResult {
  hdVideoPath: string
  hdPreviewUrl: string
  hdBytes: number
  wechatVideoPath?: string
  wechatBytes?: number
  jianyingDraftDir?: string
  totalDurationSec: number
  segmentCount: number
  mode: 'l2-seedance' | 'l1-offline'
}

/**
 * 自动生成房主第一视角平滑步入的 Seedance 首尾帧专业提示词
 */
export function buildHomeownerTransitionPrompt(
  fromRoom: string,
  toRoom: string,
  eyeHeightMm = 1550
): string {
  return `房主第一视角实拍漫游，相机保持成人站立眼高约${eyeHeightMm}mm、24mm建筑广角稳定器运镜：从「${fromRoom}」平稳向前迈步并自然转向过渡至「${toRoom}」；保持墙体门洞、家具尺度、木饰面与石材纹理高度连贯稳定，自然天光与室内暖光柔和过渡，微幅呼吸步态，电影级实拍质感，严禁穿墙、严禁结构扭曲或凭空增删门窗，无文字无水印。`
}

/**
 * 建筑装修「毛坯/白模 → 精装成品」同机位延时生长蜕变提示词
 */
export function buildGrowthTimelapsePrompt(roomName = '室内主空间'): string {
  return `固定机位建筑装修延时生长动画（Time-lapse Architectural Growth），镜头完全静止三脚架锁定拍摄「${roomName}」：从首帧毛坯水泥/白模空间开始，地面微水泥与实木地板自下而上无缝铺展，吊顶无主灯槽与木饰面顺畅闭合，定制柜体、核心沙发茶几与艺术主吊灯优雅生长落位，最后暖色灯带与自然天光渐次点亮，呈现电影级高端豪宅精装交付成品；严禁镜头晃动或门窗结构偏移，无文字无水印。`
}

/**
 * 估算相邻锚点在平面图上的归一化距离，超过阈值提醒设计师补充拐角过渡锚点，避免 AI 跨墙穿帮
 */
export function checkWaypointCornerWarning(a: WalkthroughWaypoint, b: WalkthroughWaypoint): string | null {
  const dist = Math.hypot(b.x - a.x, b.y - a.y)
  if (dist > 0.42) {
    return `「${a.roomName} → ${b.roomName}」跨距较大（${Math.round(dist * 100)}% 平面宽度），建议在中间门洞或走廊拐角增加 1 个过渡锚点，防止穿墙跳切。`
  }
  return null
}

/**
 * 根据有序锚点生成相邻首尾帧分镜片段列表（保留已生成的视频结果与用户编辑过的 prompt）
 */
export function syncSegmentsFromWaypoints(
  waypoints: WalkthroughWaypoint[],
  existing: WalkthroughSegment[]
): WalkthroughSegment[] {
  const next: WalkthroughSegment[] = []
  for (let i = 0; i < waypoints.length - 1; i++) {
    const a = waypoints[i]
    const b = waypoints[i + 1]
    const prev = existing.find((s) => s.fromWaypointId === a.id && s.toWaypointId === b.id)
    const idx = i + 1
    const defaultTitle = `${String(idx).padStart(2, '0')} · ${a.roomName} → ${b.roomName}`
    if (prev) {
      const roomsUnchanged = prev.fromRoom === a.roomName && prev.toRoom === b.roomName
      const preservedTitle =
        roomsUnchanged && prev.title.trim()
          ? prev.title.replace(/^\d{2}\s*·/, `${String(idx).padStart(2, '0')} ·`)
          : defaultTitle
      next.push({
        ...prev,
        index: idx,
        fromRoom: a.roomName,
        toRoom: b.roomName,
        title: preservedTitle
      })
    } else {
      next.push({
        id: `seg_${a.id}_${b.id}`,
        index: idx,
        fromWaypointId: a.id,
        toWaypointId: b.id,
        fromRoom: a.roomName,
        toRoom: b.roomName,
        title: defaultTitle,
        prompt: buildHomeownerTransitionPrompt(a.roomName, b.roomName, a.eyeHeightMm),
        durationSec: 5,
        status: 'idle'
      })
    }
  }
  return next
}
