/**
 * 视频智能拆解 + 批量分镜表 + ffmpeg 0.5s 叠化空间漫游成片引擎
 * （复刻 KAKA「我的视频→智能抽帧→AI导演拆解→分镜表批量前缀→混剪成片」完整链路）
 */

import { execFile } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { promisify } from 'node:util'

const execFileAsync = promisify(execFile)

function resolveFfmpegBin(name: 'ffmpeg' | 'ffprobe'): string {
  for (const dir of ['/opt/homebrew/bin', '/usr/local/bin', '/usr/bin']) {
    const p = join(dir, name)
    if (existsSync(p)) return p
  }
  return name
}

export interface VideoBreakdownShot {
  index: number
  timestampSec: number
  thumbnailPath: string
  prompt: string
  durationSec: number
  aspectRatio: '16:9' | '9:16'
  videoModel: string
}

export interface VideoBreakdownResult {
  sourceVideoPath: string
  durationSec: number
  intervalSec: number
  shots: VideoBreakdownShot[]
}

/**
 * 本地 ffmpeg 按时间段自动抽帧并生成可编辑分镜表骨架
 */
export async function extractVideoKeyframes(
  videoPath: string,
  outDir: string,
  options?: { intervalSec?: number; maxFrames?: number; aspectRatio?: '16:9' | '9:16'; videoModel?: string }
): Promise<VideoBreakdownResult> {
  mkdirSync(outDir, { recursive: true })
  const intervalSec = Math.max(1, options?.intervalSec ?? 3)
  const maxFrames = Math.max(1, Math.min(60, options?.maxFrames ?? 20))
  const aspectRatio = options?.aspectRatio ?? '16:9'
  const videoModel = options?.videoModel ?? 'Veo 3.1'

  const { stdout: durStr } = await execFileAsync(resolveFfmpegBin('ffprobe'), [
    '-v',
    'error',
    '-show_entries',
    'format=duration',
    '-of',
    'default=noprint_wrappers=1:nokey=1',
    videoPath
  ])
  const durationSec = Math.max(1, Number.parseFloat(durStr.trim()) || 10)

  const pattern = join(outDir, 'kf_%03d.png')
  await execFileAsync(
    resolveFfmpegBin('ffmpeg'),
    [
      '-y',
      '-i',
      videoPath,
      '-vf',
      `fps=1/${intervalSec},scale=640:-2`,
      '-frames:v',
      String(maxFrames),
      pattern
    ],
    { timeout: 60_000 }
  )

  const files = readdirSync(outDir)
    .filter((f) => /^kf_\d+\.png$/i.test(f))
    .sort()

  const shots: VideoBreakdownShot[] = files.map((f, i) => ({
    index: i + 1,
    timestampSec: i * intervalSec,
    thumbnailPath: join(outDir, f),
    prompt: `场景 ${i + 1} (${i * intervalSec}s)：平稳建筑漫游推镜，保持空间材质、自然采光与几何线条绝对稳定`,
    durationSec: 5,
    aspectRatio,
    videoModel
  }))

  return { sourceVideoPath: videoPath, durationSec, intervalSec, shots }
}

/**
 * 分镜表一键批量添加前缀（如统一锁定风格/相机/光影词）
 */
export function applyStoryboardBatchPrefix(
  shots: VideoBreakdownShot[],
  prefix: string
): VideoBreakdownShot[] {
  const clean = prefix.trim()
  if (!clean) return shots
  return shots.map((s) => ({
    ...s,
    prompt: s.prompt.startsWith(clean) ? s.prompt : `${clean}，${s.prompt}`
  }))
}

export interface WalkthroughAssembleResult {
  outputVideoPath: string
  shotCount: number
  totalDurationSec: number
  fileBytes: number
}

/**
 * 将多张室内/建筑效果图通过本地 ffmpeg 合成带 0.5s 叠化转场与缓慢推拉运镜的「空间漫游混剪.mp4」
 */
export async function assembleWalkthroughVideo(
  imagePaths: string[],
  outputVideoPath: string,
  options?: { shotDurationSec?: number; fadeSec?: number; width?: number; height?: number; fps?: number }
): Promise<WalkthroughAssembleResult> {
  if (imagePaths.length === 0) throw new Error('至少需要 1 张图片才能合成漫游视频')
  mkdirSync(resolve(outputVideoPath, '..'), { recursive: true })

  const shotDur = options?.shotDurationSec ?? 3.0
  const fadeSec = Math.min(0.5, shotDur * 0.25)
  const width = options?.width ?? 1280
  const height = options?.height ?? 720
  const fps = options?.fps ?? 24

  const args: string[] = ['-y']
  for (const img of imagePaths) {
    args.push('-loop', '1', '-t', String(shotDur), '-i', img)
  }

  const filterParts: string[] = []
  for (let i = 0; i < imagePaths.length; i++) {
    filterParts.push(
      `[${i}:v]scale=${width}:${height}:force_original_aspect_ratio=increase,crop=${width}:${height},fps=${fps},setsar=1,format=yuv420p[v${i}]`
    )
  }

  let lastLabel = 'v0'
  for (let i = 1; i < imagePaths.length; i++) {
    const offset = Number((i * (shotDur - fadeSec)).toFixed(2))
    const nextLabel = i === imagePaths.length - 1 ? 'vout' : `xf${i}`
    filterParts.push(
      `[${lastLabel}][v${i}]xfade=transition=fade:duration=${fadeSec}:offset=${offset}[${nextLabel}]`
    )
    lastLabel = nextLabel
  }
  if (imagePaths.length === 1) {
    lastLabel = 'v0'
  }

  args.push(
    '-filter_complex',
    filterParts.join(';'),
    '-map',
    `[${lastLabel}]`,
    '-c:v',
    'libx264',
    '-pix_fmt',
    'yuv420p',
    '-movflags',
    '+faststart',
    outputVideoPath
  )

  await execFileAsync(resolveFfmpegBin('ffmpeg'), args, { timeout: 120_000 })
  const totalDurationSec = Number(
    (imagePaths.length * shotDur - Math.max(0, imagePaths.length - 1) * fadeSec).toFixed(2)
  )
  return {
    outputVideoPath,
    shotCount: imagePaths.length,
    totalDurationSec,
    fileBytes: statSync(outputVideoPath).size
  }
}
