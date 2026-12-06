export interface WalkthroughWaypoint {
  id: string; index: number; roomName: string; floorLabel?: string
  x: number; y: number; lookX: number; lookY: number; eyeHeightMm: number
  imageUrl?: string; imageName?: string
}

export type WalkthroughSegmentStatus = 'idle' | 'running' | 'succeeded' | 'failed'
export interface WalkthroughSegment {
  id: string; index: number; fromWaypointId: string; toWaypointId: string
  fromRoom: string; toRoom: string; title: string; prompt: string; durationSec: number
  singleRoomExplore?: boolean; status: WalkthroughSegmentStatus; progressMessage?: string
  videoPath?: string; videoPreviewUrl?: string; threadId?: string; runId?: string; webThreadLink?: string; error?: string
}

export interface SeedanceModelItem { key: string; name: string; kind: 'video' | 'image' }
export type SeedanceProbeResult =
  | { available: true; cliPath: string; loggedIn: boolean; source: string; spaceName: string; creditBalance?: string; models: SeedanceModelItem[] }
  | { available: false; error: string }

export type WalkthroughVideoProvider = 'gflow' | 'seedance'
export type GflowProbeResult =
  | { available: true; cliPath: string; authenticated: boolean; defaultProfile: string; profiles: Array<{ name: string; email?: string; isDefault: boolean }>; models: SeedanceModelItem[] }
  | { available: false; error: string }

export interface WalkthroughSegmentRenderRequest {
  segmentId: string; clientRunId?: string; title: string; prompt: string
  startImageSource: string; endImageSource?: string; provider?: WalkthroughVideoProvider
  gflowProfile?: string; model: string; resolution?: '480p' | '720p' | '1080p'; durationSec: number
}

export interface WalkthroughSegmentProgressEvent {
  segmentId: string; phase: 'prepare' | 'submit' | 'polling' | 'downloading' | 'succeeded' | 'failed'
  message: string; elapsedSec?: number; threadId?: string; runId?: string; webThreadLink?: string
  projectId?: string; sessionId?: number; clientRunId?: string
}

export interface WalkthroughSegmentRenderResult {
  segmentId: string; status: 'succeeded' | 'failed'; videoPath?: string; videoPreviewUrl?: string
  threadId?: string; runId?: string; webThreadLink?: string; error?: string
}

export interface WalkthroughAssembleRequest {
  projectTitle: string; mode: 'l2-seedance' | 'l1-offline'; floorplanImageSource?: string
  waypoints: WalkthroughWaypoint[]
  segments: Array<{ id: string; title: string; fromRoom: string; toRoom: string; durationSec: number; singleRoomExplore?: boolean; videoPath?: string; startImageSource?: string; endImageSource?: string }>
  includeMinimap: boolean; includeSubtitles: boolean; includeBgm: boolean
  exportWechatCopy: boolean; exportJianyingDraft: boolean; openFolderAfterExport?: boolean
  minimapOverlayDataUrl?: string; dotOverlayDataUrl?: string
}

export interface WalkthroughAssembleResult {
  hdVideoPath: string; hdPreviewUrl: string; hdBytes: number
  wechatVideoPath?: string; wechatBytes?: number; jianyingDraftDir?: string
  totalDurationSec: number; segmentCount: number; mode: 'l2-seedance' | 'l1-offline'
}

export function buildHomeownerTransitionPrompt(fromRoom: string, toRoom: string, eyeHeightMm = 1550): string {
  return `房主第一视角实拍漫游，相机保持成人站立眼高约${eyeHeightMm}mm、24mm建筑广角稳定器运镜：从「${fromRoom}」平稳向前迈步并自然转向过渡至「${toRoom}」；保持墙体门洞、家具尺度、木饰面与石材纹理高度连贯稳定，自然天光与室内暖光柔和过渡，微幅呼吸步态，电影级实拍质感，严禁穿墙、严禁结构扭曲或凭空增删门窗，无文字无水印。`
}

export function buildGrowthTimelapsePrompt(roomName = '室内主空间'): string {
  return `固定机位建筑装修延时生长动画（Time-lapse Architectural Growth），镜头完全静止三脚架锁定拍摄「${roomName}」：从首帧毛坯水泥/白模空间开始，地面微水泥与实木地板自下而上无缝铺展，吊顶无主灯槽与木饰面顺畅闭合，定制柜体、核心沙发茶几与艺术主吊灯优雅生长落位，最后暖色灯带与自然天光渐次点亮，呈现电影级高端豪宅精装交付成品；严禁镜头晃动或门窗结构偏移，无文字无水印。`
}

export function checkWaypointCornerWarning(a: WalkthroughWaypoint, b: WalkthroughWaypoint): string | null {
  const dist = Math.hypot(b.x - a.x, b.y - a.y)
  return dist > 0.42 ? `「${a.roomName} → ${b.roomName}」跨距较大（${Math.round(dist * 100)}% 平面宽度），建议在中间门洞或走廊拐角增加 1 个过渡锚点，防止穿墙跳切。` : null
}

export function syncSegmentsFromWaypoints(waypoints: WalkthroughWaypoint[], existing: WalkthroughSegment[]): WalkthroughSegment[] {
  const next: WalkthroughSegment[] = []
  for (let i = 0; i < waypoints.length - 1; i++) {
    const a = waypoints[i], b = waypoints[i + 1], idx = i + 1
    const prev = existing.find((s) => s.fromWaypointId === a.id && s.toWaypointId === b.id)
    const defaultTitle = `${String(idx).padStart(2, '0')} · ${a.roomName} → ${b.roomName}`
    if (prev) {
      const preservedTitle = prev.fromRoom === a.roomName && prev.toRoom === b.roomName && prev.title.trim()
        ? prev.title.replace(/^\d{2}\s*·/, `${String(idx).padStart(2, '0')} ·`) : defaultTitle
      next.push({ ...prev, index: idx, fromRoom: a.roomName, toRoom: b.roomName, title: preservedTitle })
    } else {
      next.push({
        id: `seg_${a.id}_${b.id}`, index: idx, fromWaypointId: a.id, toWaypointId: b.id,
        fromRoom: a.roomName, toRoom: b.roomName, title: defaultTitle,
        prompt: buildHomeownerTransitionPrompt(a.roomName, b.roomName, a.eyeHeightMm), durationSec: 5, status: 'idle'
      })
    }
  }
  return next
}
