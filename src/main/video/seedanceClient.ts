import { execFile } from 'node:child_process'
import { chmodSync, copyFileSync, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import type {
  SeedanceModelItem,
  SeedanceProbeResult,
  WalkthroughSegmentProgressEvent,
  WalkthroughSegmentRenderRequest,
  WalkthroughSegmentRenderResult
} from '../../shared/video/walkthroughTypes'
import { fetchSafePublicHttpsImage } from '../security/safeHttpsImageFetch'

const execFileAsync = promisify(execFile)

const LOCAL_SECRET_FILE = join(homedir(), '.design-workbench-xyq.env')
const MAX_REMOTE_IMAGE_BYTES = 20 * 1024 * 1024

function sanitizeSegmentId(raw: string | undefined): string {
  return (typeof raw === 'string' ? raw : '').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 48) || 'seg'
}

/** 严格过滤所有错误文本中的 ak-... 凭据，绝不向前端或日志泄漏密钥 */
export function sanitizeSecrets(text: string): string {
  return text.replace(/\bak-[A-Za-z0-9_-]{12,}\b/g, 'ak-***REDACTED***')
}

export function resolvePippitCliPath(): string | null {
  const home = homedir()
  const candidates = [
    join(home, '.npm-global', 'bin', 'pippit-tool-cli'),
    '/usr/local/bin/pippit-tool-cli',
    '/opt/homebrew/bin/pippit-tool-cli',
    join(home, '.local', 'bin', 'pippit-tool-cli')
  ]
  for (const p of candidates) {
    if (existsSync(p)) return p
  }
  return null
}

export function loadLocalSeedanceKey(): string {
  if (process.env.XYQ_ACCESS_KEY?.trim()) {
    return process.env.XYQ_ACCESS_KEY.trim()
  }
  if (!existsSync(LOCAL_SECRET_FILE)) return ''
  try {
    const raw = readFileSync(LOCAL_SECRET_FILE, 'utf-8')
    const line = raw
      .split(/\r?\n/)
      .map((l) => l.trim())
      .find((l) => l.startsWith('XYQ_ACCESS_KEY='))
    if (!line) return ''
    return line.slice('XYQ_ACCESS_KEY='.length).replace(/^['"]|['"]$/g, '').trim()
  } catch {
    return ''
  }
}

export function saveLocalSeedanceKey(apiKey: string): void {
  const cleaned = apiKey.trim()
  if (!cleaned) return
  writeFileSync(LOCAL_SECRET_FILE, `XYQ_ACCESS_KEY=${cleaned}\n`, { encoding: 'utf-8', mode: 0o600 })
  try {
    chmodSync(LOCAL_SECRET_FILE, 0o600)
  } catch {
    // ignore on platforms without POSIX chmod
  }
}

function buildCliEnv(apiKeyOverride?: string): NodeJS.ProcessEnv {
  const home = homedir()
  const extraPaths = [
    join(home, '.npm-global', 'bin'),
    '/opt/homebrew/bin',
    '/usr/local/bin',
    '/usr/bin',
    '/bin'
  ]
  const pathVal = [extraPaths.join(':'), process.env.PATH || ''].filter(Boolean).join(':')
  const key = (apiKeyOverride?.trim() || loadLocalSeedanceKey()).trim()
  return {
    ...process.env,
    PATH: pathVal,
    ...(key ? { XYQ_ACCESS_KEY: key } : {})
  }
}

/** 从 CLI 可能附带中文空间提示的 stdout 中提取最后一个完整 JSON 对象 */
function parseLastJsonObject(raw: string): Record<string, unknown> {
  const lines = raw
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
  for (let i = lines.length - 1; i >= 0; i--) {
    if (lines[i].startsWith('{') && lines[i].endsWith('}')) {
      try {
        return JSON.parse(lines[i]) as Record<string, unknown>
      } catch {
        // continue
      }
    }
  }
  const firstBrace = raw.indexOf('{')
  const lastBrace = raw.lastIndexOf('}')
  if (firstBrace >= 0 && lastBrace > firstBrace) {
    return JSON.parse(raw.slice(firstBrace, lastBrace + 1)) as Record<string, unknown>
  }
  throw new Error(`无法解析小云雀 CLI 输出：${sanitizeSecrets(raw.slice(0, 260))}`)
}

export async function probeSeedance(apiKeyOverride?: string): Promise<SeedanceProbeResult> {
  const cliPath = resolvePippitCliPath()
  if (!cliPath) {
    return {
      available: false,
      error: '未检测到 pippit-tool-cli，请先执行 npx @pippit-dev/cli@latest install'
    }
  }

  const env = buildCliEnv(apiKeyOverride)
  try {
    const { stdout: statusOut } = await execFileAsync(cliPath, ['status'], { env, timeout: 15_000 })
    const statusJson = parseLastJsonObject(statusOut)
    const loggedIn = Boolean(statusJson.logged_in)
    const source = String(statusJson.source || 'unknown')
    const defaultSpace = (statusJson.default_space as { name?: string } | undefined)?.name || '个人空间'

    if (!loggedIn) {
      return {
        available: true,
        cliPath,
        loggedIn: false,
        source,
        spaceName: defaultSpace,
        models: []
      }
    }

    let creditBalance: string | undefined
    try {
      const { stdout: balOut } = await execFileAsync(cliPath, ['get-credit-balance'], { env, timeout: 15_000 })
      const balJson = parseLastJsonObject(balOut)
      if (balJson.total_remain_amount !== undefined) {
        creditBalance = String(balJson.total_remain_amount)
      }
    } catch {
      // 余额查询非致命错误
    }

    let models: SeedanceModelItem[] = []
    try {
      const { stdout: modelOut } = await execFileAsync(cliPath, ['model', 'list'], { env, timeout: 20_000 })
      const modelJson = parseLastJsonObject(modelOut)
      if (Array.isArray(modelJson.models)) {
        models = modelJson.models
          .filter((m): m is Record<string, unknown> => Boolean(m && typeof m === 'object'))
          .map((m) => ({
            key: String(m.key || ''),
            name: String(m.name || m.key || ''),
            kind: (m.kind === 'image' ? 'image' : 'video') as 'image' | 'video'
          }))
          .filter((m) => m.key.length > 0)
      }
    } catch {
      // 模型列表查询失败时不阻断登录探测
    }

    return {
      available: true,
      cliPath,
      loggedIn: true,
      source,
      spaceName: defaultSpace,
      creditBalance,
      models
    }
  } catch (err) {
    return {
      available: false,
      error: sanitizeSecrets(err instanceof Error ? err.message : String(err))
    }
  }
}

/** 将 data URL、file://、本地路径、安全 HTTPS 或协议图片落地为 CLI 可读取的本地 PNG/JPG 文件 */
export function materializeImageSourceToFile(
  source: string,
  destPathWithoutExt: string,
  resolveProtocolBytes?: (url: string) => Promise<{ bytes: Uint8Array; mimeType: string } | null>
): Promise<string> {
  return (async () => {
    const trimmed = typeof source === 'string' ? source.trim() : ''
    if (!trimmed) throw new Error('关键帧图片为空，请先为该锚点绑定效果图')

    if (trimmed.startsWith('data:image/')) {
      const match = trimmed.match(/^data:image\/([a-zA-Z0-9.+-]+);base64,(.+)$/)
      if (!match) throw new Error('无效的 Base64 图片格式')
      const rawExt = match[1].toLowerCase()
      const ext = rawExt === 'jpeg' ? 'jpg' : rawExt.includes('svg') ? 'svg' : rawExt
      const out = `${destPathWithoutExt}.${ext}`
      writeFileSync(out, Buffer.from(match[2], 'base64'))
      return out
    }

    if (trimmed.startsWith('file://')) {
      let p: string
      try {
        p = fileURLToPath(trimmed)
      } catch {
        throw new Error(`无效的本地图片地址：${trimmed.slice(0, 80)}`)
      }
      if (!existsSync(p) || !statSync(p).isFile()) {
        throw new Error(`找不到本地图片文件：${p}`)
      }
      return p
    }

    if (/^https?:\/\//i.test(trimmed)) {
      const { bytes, mimeType } = await fetchSafePublicHttpsImage(trimmed, MAX_REMOTE_IMAGE_BYTES)
      const ext =
        mimeType === 'image/jpeg'
          ? 'jpg'
          : mimeType === 'image/webp'
            ? 'webp'
            : mimeType === 'image/gif'
              ? 'gif'
              : mimeType === 'image/svg+xml'
                ? 'svg'
                : 'png'
      const out = `${destPathWithoutExt}.${ext}`
      writeFileSync(out, bytes)
      return out
    }

    if (existsSync(trimmed) && statSync(trimmed).isFile()) {
      return trimmed
    }

    if (resolveProtocolBytes && /^[a-z0-9-]+:\/\//i.test(trimmed)) {
      const fetched = await resolveProtocolBytes(trimmed)
      if (fetched && fetched.bytes.length > 0) {
        const ext = fetched.mimeType.includes('jpeg') ? 'jpg' : fetched.mimeType.includes('webp') ? 'webp' : 'png'
        const out = `${destPathWithoutExt}.${ext}`
        writeFileSync(out, Buffer.from(fetched.bytes))
        return out
      }
    }

    throw new Error(`无法读取关键帧素材：${trimmed.slice(0, 80)}`)
  })()
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms))
}

/**
 * 调用小云雀 pippit-tool-cli 执行 Seedance 首尾帧（First-Last Frame）视频生成并自动轮询下载
 */
export async function generateSeedanceFirstLastSegment(
  request: WalkthroughSegmentRenderRequest,
  projectDir: string,
  options: {
    apiKeyOverride?: string
    resolveProtocolBytes?: (url: string) => Promise<{ bytes: Uint8Array; mimeType: string } | null>
    toVideoPreviewUrl: (absFilePath: string) => string
    onProgress?: (event: WalkthroughSegmentProgressEvent) => void
  }
): Promise<WalkthroughSegmentRenderResult> {
  const cliPath = resolvePippitCliPath()
  if (!cliPath) {
    return {
      segmentId: request.segmentId,
      status: 'failed',
      error: '未找到 pippit-tool-cli，请先安装 @pippit-dev/cli'
    }
  }

  const env = buildCliEnv(options.apiKeyOverride)
  const safeSegId = sanitizeSegmentId(request.segmentId)
  const workRoot = join(projectDir, 'videos', 'walkthrough_segments', `${safeSegId}_${Date.now()}`)
  const framesDir = join(workRoot, 'frames')
  const outDir = join(workRoot, 'output')
  mkdirSync(framesDir, { recursive: true })
  mkdirSync(outDir, { recursive: true })

  try {
    options.onProgress?.({
      segmentId: request.segmentId,
      phase: 'prepare',
      message: `准备「${request.title}」首尾帧关键图...`
    })

    const startPath = await materializeImageSourceToFile(
      request.startImageSource,
      join(framesDir, 'start'),
      options.resolveProtocolBytes
    )
    const endPath =
      request.endImageSource && request.endImageSource.trim()
        ? await materializeImageSourceToFile(
            request.endImageSource,
            join(framesDir, 'end'),
            options.resolveProtocolBytes
          )
        : null

    const modelKey = (typeof request.model === 'string' ? request.model.trim() : '') || 'Seedance_2.5_flash'
    const parsedDur = Number(request.durationSec)
    const duration = Math.max(
      4,
      Math.min(10, Number.isFinite(parsedDur) && parsedDur > 0 ? Math.round(parsedDur) : 5)
    )
    const promptText = typeof request.prompt === 'string' ? request.prompt.trim() : ''

    // 严格遵守 xyq-skill generate-video.md 契约：
    // 1) 有尾帧时按首帧、尾帧顺序传两次 --image；单图探索传一次 --image
    // 2) 固定 --generate-type 1，不传 --task-type
    // 3) 图生视频比例固定传 adaptive
    const args: string[] = [
      'generate-video',
      '--model',
      modelKey,
      '--prompt',
      promptText,
      '--image',
      startPath,
      ...(endPath ? ['--image', endPath] : []),
      '--generate-type',
      '1',
      '--duration',
      String(duration),
      '--ratio',
      'adaptive'
    ]

    // Seedance_2.0_mini / Seedance_2.0_mini_lite / Seedance_2.5_draft 不传 --resolution，其余模型按需传递
    const omitResolution =
      modelKey === 'Seedance_2.0_mini' ||
      modelKey === 'Seedance_2.0_mini_lite' ||
      modelKey === 'Seedance_2.5_draft'
    if (!omitResolution && request.resolution) {
      args.push('--resolution', request.resolution)
    }

    options.onProgress?.({
      segmentId: request.segmentId,
      phase: 'submit',
      message: `正在上传首尾帧并提交至小云雀 ${modelKey}...`
    })

    const { stdout: submitOut } = await execFileAsync(cliPath, args, { env, timeout: 90_000 })
    const submitJson = parseLastJsonObject(submitOut)
    if (submitJson.error_message && String(submitJson.error_message).trim()) {
      throw new Error(String(submitJson.error_message))
    }

    const threadId = String(submitJson.thread_id || '')
    const runId = String(submitJson.run_id || '')
    const webThreadLink = submitJson.web_thread_link ? String(submitJson.web_thread_link) : undefined
    if (!threadId || !runId) {
      throw new Error(`提交成功但未返回 thread_id/run_id：${sanitizeSecrets(submitOut.slice(0, 240))}`)
    }

    options.onProgress?.({
      segmentId: request.segmentId,
      phase: 'polling',
      message: `任务已排队生成中（${modelKey} · ${duration}s）...`,
      elapsedSec: 0,
      threadId,
      runId,
      webThreadLink
    })

    // 异步轮询（每 6 秒一次，最长 6 分钟）
    const startedAt = Date.now()
    const maxWaitMs = 360_000
    while (Date.now() - startedAt < maxWaitMs) {
      await sleep(6000)
      const elapsedSec = Math.round((Date.now() - startedAt) / 1000)
      const { stdout: qOut } = await execFileAsync(
        cliPath,
        ['query-result', '--thread-id', threadId, '--run-id', runId, '--download-dir', outDir],
        { env, timeout: 60_000 }
      )
      const qJson = parseLastJsonObject(qOut)
      const errMsg = String(qJson.error_message || '').trim()
      const status = String(qJson.status || 'unknown')
      const completed = Boolean(qJson.completed)

      if (status === 'succeeded') {
        const videos = Array.isArray(qJson.videos) ? (qJson.videos as Array<{ output_path?: string }>) : []
        let videoPath = videos[0]?.output_path
        if (!videoPath || !existsSync(videoPath) || !statSync(videoPath).isFile()) {
          throw new Error(errMsg || '云端渲染已完成，但未找到本地下载的视频文件')
        }
        const allowedVideosRoot = resolve(projectDir, 'videos')
        const resolvedVideoPath = resolve(videoPath)
        const isInsideProjectVideos =
          resolvedVideoPath === allowedVideosRoot ||
          resolvedVideoPath.startsWith(`${allowedVideosRoot}${sep}`)
        if (!isInsideProjectVideos) {
          const fallbackOut = join(outDir, `${safeSegId}.mp4`)
          copyFileSync(resolvedVideoPath, fallbackOut)
          videoPath = fallbackOut
        }
        options.onProgress?.({
          segmentId: request.segmentId,
          phase: 'succeeded',
          message: `生成完成（耗时 ${elapsedSec}s）`,
          elapsedSec,
          threadId,
          runId,
          webThreadLink
        })
        return {
          segmentId: request.segmentId,
          status: 'succeeded',
          videoPath,
          videoPreviewUrl: options.toVideoPreviewUrl(videoPath),
          threadId,
          runId,
          webThreadLink
        }
      }

      if (status === 'failed' || status === 'canceled' || status === 'interrupted' || status === 'input_required') {
        throw new Error(errMsg || `视频任务终止（状态：${status}）`)
      }

      if (completed && status !== 'running') {
        throw new Error(errMsg || `视频任务异常结束（状态：${status}）`)
      }

      options.onProgress?.({
        segmentId: request.segmentId,
        phase: 'polling',
        message: `小云雀 ${modelKey} 渲染中... 已耗时 ${elapsedSec}s`,
        elapsedSec,
        threadId,
        runId,
        webThreadLink
      })
    }

    throw new Error(`轮询超时（已超过 6 分钟），可稍后凭 Thread ${threadId} 查询下载`)
  } catch (err) {
    const cleanErr = sanitizeSecrets(err instanceof Error ? err.message : String(err))
    options.onProgress?.({
      segmentId: request.segmentId,
      phase: 'failed',
      message: cleanErr
    })
    return {
      segmentId: request.segmentId,
      status: 'failed',
      error: cleanErr
    }
  }
}
