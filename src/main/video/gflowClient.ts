import { existsSync, mkdirSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import type {
  GflowProbeResult,
  WalkthroughSegmentProgressEvent,
  WalkthroughSegmentRenderRequest,
  WalkthroughSegmentRenderResult
} from '../../shared/video/walkthroughTypes'
import {
  buildGflowEnv,
  ensureVideoInsideProject,
  isExistingFile,
  parseJsonLoose,
  runExecFile,
  sanitizeSegmentId
} from '../shared/cliAndImageUtils'
import { materializeImageSourceToFile } from './seedanceClient'

export function resolveGflowCliPath(): string | null {
  const candidates = [join(homedir(), '.local', 'bin', 'gflow'), '/opt/homebrew/bin/gflow', '/usr/local/bin/gflow']
  return candidates.find((p) => existsSync(p)) ?? null
}

export async function probeGflow(): Promise<GflowProbeResult> {
  const cliPath = resolveGflowCliPath()
  if (!cliPath) {
    return { available: false, error: '未检测到本地 gflow CLI，请确认已安装 gflow (~/.local/bin/gflow)' }
  }
  try {
    const { stdout } = await runExecFile(cliPath, ['auth', 'list', '--json'], { env: buildGflowEnv(), timeout: 15_000 })
    const parsed = parseJsonLoose(stdout, { throwMsg: `无法解析 gflow 输出：${stdout.slice(0, 240)}` })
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
    return { available: false, error: err instanceof Error ? err.message : String(err) }
  }
}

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
    return { segmentId: request.segmentId, status: 'failed', error: '未找到本地 gflow CLI，请先安装并执行 gflow auth login' }
  }

  const safeSegId = sanitizeSegmentId(request.segmentId)
  const workRoot = join(projectDir, 'videos', 'walkthrough_segments', `gflow_${safeSegId}_${Date.now()}`)
  const framesDir = join(workRoot, 'frames')
  const outDir = join(workRoot, 'output')
  mkdirSync(framesDir, { recursive: true })
  mkdirSync(outDir, { recursive: true })

  try {
    const hasEndFrame = Boolean(request.endImageSource?.trim())
    options.onProgress?.({
      segmentId: request.segmentId,
      phase: 'prepare',
      message: hasEndFrame ? `准备「${request.title}」首尾帧关键图...` : `准备「${request.title}」单房间多视角关键图...`
    })

    const startPath = await materializeImageSourceToFile(request.startImageSource, join(framesDir, 'start'), options.resolveProtocolBytes)
    const endPath = hasEndFrame
      ? await materializeImageSourceToFile(request.endImageSource!, join(framesDir, 'end'), options.resolveProtocolBytes)
      : null

    const rawModel = (typeof request.model === 'string' ? request.model : '').trim() || 'omni-1.2-flash'
    const cliModel = rawModel === 'omni_1_2_flash' ? 'omni-1.2-flash' : rawModel
    const maxDur = endPath ? 10 : cliModel === 'omni-1.2-flash' ? 15 : 10
    const parsedDur = Number(request.durationSec)
    const duration = Math.max(4, Math.min(maxDur, Number.isFinite(parsedDur) && parsedDur > 0 ? Math.round(parsedDur) : 6))
    const resOption = request.resolution === '480p' ? '360p' : '720p'
    const outFile = join(outDir, `${safeSegId}.mp4`)
    const cleanPrompt = (typeof request.prompt === 'string' ? request.prompt : '').trim().replace(/^-+/, '').trim()
    if (!cleanPrompt) throw new Error('漫游提示词不能为空')

    const args = [
      'video', 'i2v', '--initial-frame', startPath,
      ...(endPath ? ['--end-frame', endPath] : []),
      '--model', cliModel, '--aspect', '16:9', '--duration', String(duration), '--out-file', outFile, '--json',
      ...(cliModel.includes('omni') ? ['--resolution', resOption] : []),
      ...(request.gflowProfile?.trim() ? ['--profile', request.gflowProfile.trim()] : []),
      cleanPrompt
    ]

    options.onProgress?.({
      segmentId: request.segmentId,
      phase: 'polling',
      message: `Google Flow (${cliModel} · ${duration}s · ${resOption}) 正在生成首尾帧漫游片段...`
    })

    const startedAt = Date.now()
    const { stdout } = await runExecFile(cliPath, args, { env: buildGflowEnv(), timeout: 360_000 })
    const elapsedSec = Math.round((Date.now() - startedAt) / 1000)

    let videoPath = outFile
    try {
      const json = parseJsonLoose(stdout)
      const files = Array.isArray(json.files) ? (json.files as string[]) : []
      if (isExistingFile(files[0])) videoPath = files[0]
    } catch { /* fallback to --out-file */ }

    if (!isExistingFile(videoPath)) throw new Error('Google Flow 任务返回完成，但未在输出目录找到 MP4 文件')
    videoPath = ensureVideoInsideProject(videoPath, projectDir, outFile)

    options.onProgress?.({ segmentId: request.segmentId, phase: 'succeeded', message: `Google Flow ${cliModel} 生成完成（耗时 ${elapsedSec}s）`, elapsedSec })
    return { segmentId: request.segmentId, status: 'succeeded', videoPath, videoPreviewUrl: options.toVideoPreviewUrl(videoPath) }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    options.onProgress?.({ segmentId: request.segmentId, phase: 'failed', message: msg })
    return { segmentId: request.segmentId, status: 'failed', error: msg }
  }
}
