import { execFile } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, resolve, sep } from 'node:path'
import { promisify } from 'node:util'
import type {
  GflowProbeResult,
  WalkthroughSegmentProgressEvent,
  WalkthroughSegmentRenderRequest,
  WalkthroughSegmentRenderResult
} from '../../shared/video/walkthroughTypes'
import { materializeImageSourceToFile } from './seedanceClient'

const execFileAsync = promisify(execFile)

function sanitizeSegmentId(raw: string | undefined): string {
  return (typeof raw === 'string' ? raw : '').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 48) || 'seg'
}

export function resolveGflowCliPath(): string | null {
  const home = homedir()
  const candidates = [
    join(home, '.local', 'bin', 'gflow'),
    '/opt/homebrew/bin/gflow',
    '/usr/local/bin/gflow'
  ]
  for (const p of candidates) {
    if (existsSync(p)) return p
  }
  return null
}

function buildGflowEnv(): NodeJS.ProcessEnv {
  const home = homedir()
  const extraPaths = [
    join(home, '.local', 'bin'),
    '/opt/homebrew/bin',
    '/usr/local/bin',
    '/usr/bin',
    '/bin'
  ]
  return {
    ...process.env,
    GFLOW_CLI_UPDATE_CHECK: '0',
    PATH: [extraPaths.join(':'), process.env.PATH || ''].filter(Boolean).join(':')
  }
}

function parseJsonLoose(raw: string): Record<string, unknown> {
  const start = raw.indexOf('{')
  const end = raw.lastIndexOf('}')
  if (start >= 0 && end > start) {
    return JSON.parse(raw.slice(start, end + 1)) as Record<string, unknown>
  }
  throw new Error(`无法解析 gflow 输出：${raw.slice(0, 240)}`)
}

export async function probeGflow(): Promise<GflowProbeResult> {
  const cliPath = resolveGflowCliPath()
  if (!cliPath) {
    return {
      available: false,
      error: '未检测到本地 gflow CLI，请确认已安装 gflow (~/.local/bin/gflow)'
    }
  }
  const env = buildGflowEnv()
  try {
    const { stdout } = await execFileAsync(cliPath, ['auth', 'list', '--json'], { env, timeout: 15_000 })
    const parsed = parseJsonLoose(stdout)
    const profilesRaw = Array.isArray(parsed.profiles) ? (parsed.profiles as Array<Record<string, unknown>>) : []
    const profiles = profilesRaw.map((p) => ({
      name: String(p.name || p.profile || 'default'),
      email: p.email ? String(p.email) : undefined,
      isDefault: Boolean(p.is_default || p.default)
    }))
    const defaultProfile = profiles.find((p) => p.isDefault)?.name || profiles[0]?.name || 'default'

    return {
      available: true,
      cliPath,
      authenticated: profiles.length > 0,
      defaultProfile,
      profiles,
      models: [
        { key: 'omni-1.2-flash', name: 'Omni 1.2 Flash（推荐 · 首尾帧低成本）', kind: 'video' },
        { key: 'omni-flash', name: 'Omni Flash', kind: 'video' },
        { key: 'veo-lite', name: 'Veo 3.1 Lite', kind: 'video' },
        { key: 'veo-fast', name: 'Veo 3.1 Fast', kind: 'video' }
      ]
    }
  } catch (err) {
    return {
      available: false,
      error: err instanceof Error ? err.message : String(err)
    }
  }
}

/**
 * 调用本地 Google Flow CLI (`gflow video i2v`) 执行 Omni 1.2 Flash 首尾帧漫游片段生成
 * 优势：直接消耗 Google Flow 额度，节省小云雀积分，支持 3–10s 首尾帧与 720p/16:9 原生输出
 */
export async function generateGflowFirstLastSegment(
  request: WalkthroughSegmentRenderRequest,
  projectDir: string,
  options: {
    resolveProtocolBytes?: (url: string) => Promise<{ bytes: Uint8Array; mimeType: string } | null>
    toVideoPreviewUrl: (absFilePath: string) => string
    onProgress?: (event: WalkthroughSegmentProgressEvent) => void
  }
): Promise<WalkthroughSegmentRenderResult> {
  const cliPath = resolveGflowCliPath()
  if (!cliPath) {
    return {
      segmentId: request.segmentId,
      status: 'failed',
      error: '未找到本地 gflow CLI，请先安装并执行 gflow auth login'
    }
  }

  const env = buildGflowEnv()
  const safeSegId = sanitizeSegmentId(request.segmentId)
  const workRoot = join(projectDir, 'videos', 'walkthrough_segments', `gflow_${safeSegId}_${Date.now()}`)
  const framesDir = join(workRoot, 'frames')
  const outDir = join(workRoot, 'output')
  mkdirSync(framesDir, { recursive: true })
  mkdirSync(outDir, { recursive: true })

  try {
    const hasEndFrame = Boolean(request.endImageSource && request.endImageSource.trim())
    options.onProgress?.({
      segmentId: request.segmentId,
      phase: 'prepare',
      message: hasEndFrame ? `准备「${request.title}」首尾帧关键图...` : `准备「${request.title}」单房间多视角关键图...`
    })

    const startPath = await materializeImageSourceToFile(
      request.startImageSource,
      join(framesDir, 'start'),
      options.resolveProtocolBytes
    )
    const endPath = hasEndFrame
      ? await materializeImageSourceToFile(
          request.endImageSource!,
          join(framesDir, 'end'),
          options.resolveProtocolBytes
        )
      : null

    const rawModel = (typeof request.model === 'string' ? request.model : '').trim() || 'omni-1.2-flash'
    const cliModel = rawModel === 'omni_1_2_flash' ? 'omni-1.2-flash' : rawModel
    const maxDur = endPath ? 10 : cliModel === 'omni-1.2-flash' ? 15 : 10
    const parsedDur = Number(request.durationSec)
    const duration = Math.max(
      4,
      Math.min(maxDur, Number.isFinite(parsedDur) && parsedDur > 0 ? Math.round(parsedDur) : 6)
    )
    const resOption = request.resolution === '480p' ? '360p' : '720p'
    const outFile = join(outDir, `${safeSegId}.mp4`)
    const cleanPrompt = (typeof request.prompt === 'string' ? request.prompt : '').trim().replace(/^-+/, '').trim()
    if (!cleanPrompt) {
      throw new Error('漫游提示词不能为空')
    }

    const args: string[] = [
      'video',
      'i2v',
      '--initial-frame',
      startPath,
      ...(endPath ? ['--end-frame', endPath] : []),
      '--model',
      cliModel,
      '--aspect',
      '16:9',
      '--duration',
      String(duration),
      '--out-file',
      outFile,
      '--json'
    ]
    if (cliModel.includes('omni')) {
      args.push('--resolution', resOption)
    }
    if (request.gflowProfile && request.gflowProfile.trim()) {
      args.push('--profile', request.gflowProfile.trim())
    }
    args.push(cleanPrompt)

    options.onProgress?.({
      segmentId: request.segmentId,
      phase: 'polling',
      message: `Google Flow (${cliModel} · ${duration}s · ${resOption}) 正在生成首尾帧漫游片段...`
    })

    const startedAt = Date.now()
    const { stdout } = await execFileAsync(cliPath, args, { env, timeout: 360_000 })
    const elapsedSec = Math.round((Date.now() - startedAt) / 1000)

    let videoPath = outFile
    try {
      const json = parseJsonLoose(stdout)
      const files = Array.isArray(json.files) ? (json.files as string[]) : []
      if (files[0] && existsSync(files[0]) && statSync(files[0]).isFile()) {
        videoPath = files[0]
      }
    } catch {
      // fallback to explicit --out-file
    }

    if (!existsSync(videoPath) || !statSync(videoPath).isFile()) {
      throw new Error('Google Flow 任务返回完成，但未在输出目录找到 MP4 文件')
    }

    // 若 gflow 将成片落盘至 projectDir/videos 之外的目录（如 ~/.gflow），拷贝入项目 videos 目录，确保本地视频协议不 404
    const allowedVideosRoot = resolve(projectDir, 'videos')
    const resolvedVideoPath = resolve(videoPath)
    const isInsideProjectVideos =
      resolvedVideoPath === allowedVideosRoot ||
      resolvedVideoPath.startsWith(`${allowedVideosRoot}${sep}`)
    if (!isInsideProjectVideos) {
      copyFileSync(resolvedVideoPath, outFile)
      videoPath = outFile
    }

    options.onProgress?.({
      segmentId: request.segmentId,
      phase: 'succeeded',
      message: `Google Flow ${cliModel} 生成完成（耗时 ${elapsedSec}s）`,
      elapsedSec
    })

    return {
      segmentId: request.segmentId,
      status: 'succeeded',
      videoPath,
      videoPreviewUrl: options.toVideoPreviewUrl(videoPath)
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    options.onProgress?.({
      segmentId: request.segmentId,
      phase: 'failed',
      message: msg
    })
    return {
      segmentId: request.segmentId,
      status: 'failed',
      error: msg
    }
  }
}
