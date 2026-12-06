import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import type {
  SeedanceModelItem,
  SeedanceProbeResult,
  WalkthroughSegmentProgressEvent,
  WalkthroughSegmentRenderRequest,
  WalkthroughSegmentRenderResult
} from '../../shared/video/walkthroughTypes'
import { fetchSafePublicHttpsImage } from '../security/safeHttpsImageFetch'
import {
  buildPathEnv,
  ensureVideoInsideProject,
  isExistingFile,
  parseJsonLoose,
  runExecFile,
  sanitizeSegmentId
} from '../shared/cliAndImageUtils'

const LOCAL_SECRET_FILE = join(homedir(), '.design-workbench-xyq.env')
const MAX_REMOTE_IMAGE_BYTES = 20 * 1024 * 1024
const OMIT_RES_MODELS = new Set(['Seedance_2.0_mini', 'Seedance_2.0_mini_lite', 'Seedance_2.5_draft'])
const TERMINAL_FAIL_STATUSES = new Set(['failed', 'canceled', 'interrupted', 'input_required'])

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
  return candidates.find((p) => existsSync(p)) ?? null
}

export function loadLocalSeedanceKey(): string {
  if (process.env.XYQ_ACCESS_KEY?.trim()) return process.env.XYQ_ACCESS_KEY.trim()
  if (!existsSync(LOCAL_SECRET_FILE)) return ''
  try {
    const line = readFileSync(LOCAL_SECRET_FILE, 'utf-8').split(/\r?\n/).map((l) => l.trim()).find((l) => l.startsWith('XYQ_ACCESS_KEY='))
    return line ? line.slice('XYQ_ACCESS_KEY='.length).replace(/^['"]|['"]$/g, '').trim() : ''
  } catch {
    return ''
  }
}

export function saveLocalSeedanceKey(apiKey: string): void {
  const cleaned = apiKey.trim()
  if (!cleaned) return
  writeFileSync(LOCAL_SECRET_FILE, `XYQ_ACCESS_KEY=${cleaned}\n`, { encoding: 'utf-8', mode: 0o600 })
  try { chmodSync(LOCAL_SECRET_FILE, 0o600) } catch { /* ignore on non-POSIX */ }
}

function buildCliEnv(apiKeyOverride?: string): NodeJS.ProcessEnv {
  const key = (apiKeyOverride?.trim() || loadLocalSeedanceKey()).trim()
  return buildPathEnv(
    [join(homedir(), '.npm-global', 'bin'), '/opt/homebrew/bin', '/usr/local/bin', '/usr/bin', '/bin'],
    key ? { XYQ_ACCESS_KEY: key } : undefined
  )
}

function parseLastJson(raw: string): Record<string, unknown> {
  return parseJsonLoose(raw, {
    preferLastLine: true,
    throwMsg: `无法解析小云雀 CLI 输出：${sanitizeSecrets(raw.slice(0, 260))}`
  })
}

export async function probeSeedance(apiKeyOverride?: string): Promise<SeedanceProbeResult> {
  const cliPath = resolvePippitCliPath()
  if (!cliPath) return { available: false, error: '未检测到 pippit-tool-cli，请先执行 npx @pippit-dev/cli@latest install' }

  const env = buildCliEnv(apiKeyOverride)
  try {
    const { stdout: statusOut } = await runExecFile(cliPath, ['status'], { env, timeout: 15_000 })
    const statusJson = parseLastJson(statusOut)
    const loggedIn = Boolean(statusJson.logged_in)
    const source = String(statusJson.source || 'unknown')
    const spaceName = (statusJson.default_space as { name?: string } | undefined)?.name || '个人空间'
    if (!loggedIn) return { available: true, cliPath, loggedIn: false, source, spaceName, models: [] }

    let creditBalance: string | undefined
    try {
      const balJson = parseLastJson((await runExecFile(cliPath, ['get-credit-balance'], { env, timeout: 15_000 })).stdout)
      if (balJson.total_remain_amount !== undefined) creditBalance = String(balJson.total_remain_amount)
    } catch { /* non-fatal */ }

    let models: SeedanceModelItem[] = []
    try {
      const modelJson = parseLastJson((await runExecFile(cliPath, ['model', 'list'], { env, timeout: 20_000 })).stdout)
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
    } catch { /* non-fatal */ }

    return { available: true, cliPath, loggedIn: true, source, spaceName, creditBalance, models }
  } catch (err) {
    return { available: false, error: sanitizeSecrets(err instanceof Error ? err.message : String(err)) }
  }
}

export async function materializeImageSourceToFile(
  source: string,
  destPathWithoutExt: string,
  resolveProtocolBytes?: (url: string) => Promise<{ bytes: Uint8Array; mimeType: string } | null>
): Promise<string> {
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
    try { p = fileURLToPath(trimmed) } catch { throw new Error(`无效的本地图片地址：${trimmed.slice(0, 80)}`) }
    if (!isExistingFile(p)) throw new Error(`找不到本地图片文件：${p}`)
    return p
  }
  if (/^https?:\/\//i.test(trimmed)) {
    const { bytes, mimeType } = await fetchSafePublicHttpsImage(trimmed, MAX_REMOTE_IMAGE_BYTES)
    const extMap: Record<string, string> = { 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif', 'image/svg+xml': 'svg' }
    const out = `${destPathWithoutExt}.${extMap[mimeType] ?? 'png'}`
    writeFileSync(out, bytes)
    return out
  }
  if (isExistingFile(trimmed)) return trimmed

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
}

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))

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
  if (!cliPath) return { segmentId: request.segmentId, status: 'failed', error: '未找到 pippit-tool-cli，请先安装 @pippit-dev/cli' }

  const env = buildCliEnv(options.apiKeyOverride)
  const safeSegId = sanitizeSegmentId(request.segmentId)
  const workRoot = join(projectDir, 'videos', 'walkthrough_segments', `${safeSegId}_${Date.now()}`)
  const framesDir = join(workRoot, 'frames')
  const outDir = join(workRoot, 'output')
  mkdirSync(framesDir, { recursive: true })
  mkdirSync(outDir, { recursive: true })

  try {
    options.onProgress?.({ segmentId: request.segmentId, phase: 'prepare', message: `准备「${request.title}」首尾帧关键图...` })
    const startPath = await materializeImageSourceToFile(request.startImageSource, join(framesDir, 'start'), options.resolveProtocolBytes)
    const endPath = request.endImageSource?.trim()
      ? await materializeImageSourceToFile(request.endImageSource, join(framesDir, 'end'), options.resolveProtocolBytes)
      : null

    const modelKey = (typeof request.model === 'string' ? request.model.trim() : '') || 'Seedance_2.5_flash'
    const parsedDur = Number(request.durationSec)
    const duration = Math.max(4, Math.min(10, Number.isFinite(parsedDur) && parsedDur > 0 ? Math.round(parsedDur) : 5))
    const promptText = typeof request.prompt === 'string' ? request.prompt.trim() : ''

    const args = [
      'generate-video', '--model', modelKey, '--prompt', promptText, '--image', startPath,
      ...(endPath ? ['--image', endPath] : []),
      '--generate-type', '1', '--duration', String(duration), '--ratio', 'adaptive',
      ...(!OMIT_RES_MODELS.has(modelKey) && request.resolution ? ['--resolution', request.resolution] : [])
    ]

    options.onProgress?.({ segmentId: request.segmentId, phase: 'submit', message: `正在上传首尾帧并提交至小云雀 ${modelKey}...` })
    const { stdout: submitOut } = await runExecFile(cliPath, args, { env, timeout: 90_000 })
    const submitJson = parseLastJson(submitOut)
    if (submitJson.error_message && String(submitJson.error_message).trim()) throw new Error(String(submitJson.error_message))

    const threadId = String(submitJson.thread_id || '')
    const runId = String(submitJson.run_id || '')
    const webThreadLink = submitJson.web_thread_link ? String(submitJson.web_thread_link) : undefined
    if (!threadId || !runId) throw new Error(`提交成功但未返回 thread_id/run_id：${sanitizeSecrets(submitOut.slice(0, 240))}`)

    options.onProgress?.({ segmentId: request.segmentId, phase: 'polling', message: `任务已排队生成中（${modelKey} · ${duration}s）...`, elapsedSec: 0, threadId, runId, webThreadLink })

    const startedAt = Date.now()
    while (Date.now() - startedAt < 360_000) {
      await sleep(6000)
      const elapsedSec = Math.round((Date.now() - startedAt) / 1000)
      const { stdout: qOut } = await runExecFile(
        cliPath,
        ['query-result', '--thread-id', threadId, '--run-id', runId, '--download-dir', outDir],
        { env, timeout: 60_000 }
      )
      const qJson = parseLastJson(qOut)
      const errMsg = String(qJson.error_message || '').trim()
      const status = String(qJson.status || 'unknown')

      if (status === 'succeeded') {
        const videos = Array.isArray(qJson.videos) ? (qJson.videos as Array<{ output_path?: string }>) : []
        let videoPath = videos[0]?.output_path
        if (!videoPath || !isExistingFile(videoPath)) throw new Error(errMsg || '云端渲染已完成，但未找到本地下载的视频文件')
        videoPath = ensureVideoInsideProject(videoPath, projectDir, join(outDir, `${safeSegId}.mp4`))
        options.onProgress?.({ segmentId: request.segmentId, phase: 'succeeded', message: `生成完成（耗时 ${elapsedSec}s）`, elapsedSec, threadId, runId, webThreadLink })
        return { segmentId: request.segmentId, status: 'succeeded', videoPath, videoPreviewUrl: options.toVideoPreviewUrl(videoPath), threadId, runId, webThreadLink }
      }
      if (TERMINAL_FAIL_STATUSES.has(status) || (Boolean(qJson.completed) && status !== 'running')) {
        throw new Error(errMsg || `视频任务终止（状态：${status}）`)
      }
      options.onProgress?.({ segmentId: request.segmentId, phase: 'polling', message: `小云雀 ${modelKey} 渲染中... 已耗时 ${elapsedSec}s`, elapsedSec, threadId, runId, webThreadLink })
    }
    throw new Error(`轮询超时（已超过 6 分钟），可稍后凭 Thread ${threadId} 查询下载`)
  } catch (err) {
    const cleanErr = sanitizeSecrets(err instanceof Error ? err.message : String(err))
    options.onProgress?.({ segmentId: request.segmentId, phase: 'failed', message: cleanErr })
    return { segmentId: request.segmentId, status: 'failed', error: cleanErr }
  }
}
