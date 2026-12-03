import { execFile } from 'node:child_process'
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync
} from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import type {
  CadColorizeMode,
  CadColorizeRequest,
  CadColorizeResult,
  GatewayConfig,
  LocalAsset
} from '../../shared/bridgeApi'
import { buildGlobalBriefPromptGuard } from '../../shared/sop/intakeParser'
import { probeGflow, resolveGflowCliPath } from '../video/gflowClient'
import { materializeImageSourceToFile } from '../video/seedanceClient'

const execFileAsync = promisify(execFile)

export interface CadColorizeDeps {
  resolveProtocolBytes?: (url: string) => Promise<{ bytes: Uint8Array; mimeType: string } | null>
  registerRenderAsset: (absPngPath: string, displayName: string) => Promise<LocalAsset>
  gatewayConfig?: GatewayConfig
}

const MODE_DISPLAY_LABELS: Record<CadColorizeMode, string> = {
  'colored-floorplan': 'AI彩平图',
  'colored-mep': 'AI水电彩图',
  'colored-elevation': 'AI立面彩图'
}

function resolveBin(name: 'ffmpeg' | 'ffprobe'): string {
  for (const dir of ['/opt/homebrew/bin', '/usr/local/bin', '/usr/bin']) {
    const p = join(dir, name)
    if (existsSync(p)) return p
  }
  return name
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
  return {}
}

function parsePngOrJpegHeaderSize(imgPath: string): { width: number; height: number } | null {
  try {
    const buf = readFileSync(imgPath)
    if (
      buf.length >= 24 &&
      buf[0] === 0x89 &&
      buf[1] === 0x50 &&
      buf[2] === 0x4e &&
      buf[3] === 0x47 &&
      buf.toString('ascii', 12, 16) === 'IHDR'
    ) {
      const width = buf.readUInt32BE(16)
      const height = buf.readUInt32BE(20)
      if (width > 0 && height > 0) return { width, height }
    }
    if (buf.length >= 4 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
      let offset = 2
      while (offset + 1 < buf.length) {
        while (offset < buf.length && buf[offset] === 0xff) offset++
        if (offset >= buf.length) break
        const marker = buf[offset++]
        if (marker === 0xd9 || marker === 0xda) break
        if ((marker >= 0xd0 && marker <= 0xd8) || marker === 0x01) continue
        if (offset + 2 > buf.length) break
        const segLen = buf.readUInt16BE(offset)
        if (segLen < 2 || offset + segLen > buf.length) break
        const isSof =
          (marker >= 0xc0 && marker <= 0xc3) ||
          (marker >= 0xc5 && marker <= 0xc7) ||
          (marker >= 0xc9 && marker <= 0xcb) ||
          (marker >= 0xcd && marker <= 0xcf)
        if (isSof && offset + 7 <= buf.length) {
          const height = buf.readUInt16BE(offset + 3)
          const width = buf.readUInt16BE(offset + 5)
          if (width > 0 && height > 0) return { width, height }
        }
        offset += segLen
      }
    }
  } catch {
    // ignore
  }
  return null
}

async function tryProbeImageSize(imgPath: string): Promise<{ width: number; height: number } | null> {
  try {
    const { stdout } = await execFileAsync(
      resolveBin('ffprobe'),
      [
        '-v',
        'error',
        '-select_streams',
        'v:0',
        '-show_entries',
        'stream=width,height',
        '-of',
        'csv=p=0:s=x',
        imgPath
      ],
      { timeout: 10_000 }
    )
    const [wStr, hStr] = stdout.trim().split('x')
    const width = Number.parseInt(wStr || '', 10)
    const height = Number.parseInt(hStr || '', 10)
    if (Number.isFinite(width) && width > 0 && Number.isFinite(height) && height > 0) {
      return { width, height }
    }
  } catch {
    // fallback to header parse
  }
  return parsePngOrJpegHeaderSize(imgPath)
}

async function probeImageSize(imgPath: string): Promise<{ width: number; height: number }> {
  return (await tryProbeImageSize(imgPath)) ?? { width: 1536, height: 1024 }
}

function pickClosestGflowAspect(width: number, height: number): '16:9' | '4:3' | '1:1' | '3:4' | '9:16' {
  const ratio = width / Math.max(1, height)
  const candidates: Array<{ label: '16:9' | '4:3' | '1:1' | '3:4' | '9:16'; val: number }> = [
    { label: '16:9', val: 16 / 9 },
    { label: '4:3', val: 4 / 3 },
    { label: '1:1', val: 1 },
    { label: '3:4', val: 3 / 4 },
    { label: '9:16', val: 9 / 16 }
  ]
  let best = candidates[0]
  let bestDiff = Math.abs(ratio - best.val)
  for (const c of candidates.slice(1)) {
    const diff = Math.abs(ratio - c.val)
    if (diff < bestDiff) {
      best = c
      bestDiff = diff
    }
  }
  return best.label
}

function clampLinePreservation(raw: unknown): number {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return 0.72
  return Math.max(0.35, Math.min(0.95, raw))
}

export function buildCadColorizePrompt(
  request: Pick<CadColorizeRequest, 'mode' | 'stylePrompt' | 'brief'>
): string {
  const modeDirectives: Record<CadColorizeMode, string> = {
    'colored-floorplan': [
      'TASK: Architectural top-down orthographic colored floorplan presentation rendered strictly from the provided CAD 2D line drawing.',
      'MATERIALS & SHADING: Apply realistic flat 2D architectural floor finishes — warm oak herringbone wood flooring in living/dining/bedroom zones, honed travertine or matte porcelain tile in foyer/kitchen/bathrooms, natural textile shading on sofas/rugs/beds, subtle soft ambient occlusion contact shadows strictly underneath furniture and cabinetry, and clean crisp dark architectural wall fills.',
      'STRICT ORTHOGRAPHIC & GEOMETRY LOCK: Pure 90-degree vertical top-down 2D plan view. ZERO perspective tilt, ZERO isometric distortion, ZERO altering wall thickness or layout, ZERO moving doors/windows/furniture, and ZERO erasing or scrambling dimension numbers and room labels.'
    ].join('\n'),
    'colored-mep': [
      'TASK: Architectural MEP (Mechanical, Electrical, Plumbing) & lighting visualization colored technical overlay rendered strictly from the provided CAD drawing.',
      'COLOR CODING: Render distinct professional technical circuits over a clean pale neutral architectural floorplan base — vivid crimson-red for strong-power / 16A heavy appliance circuits, cobalt-blue for weak-power / Ethernet / smart-home network lines, warm amber-gold for lighting switch loops & recessed LED strip runs, and cyan-teal for cold/hot water supply & drainage zones.',
      'STRICT READABILITY LOCK: Keep the architectural room base clean and high-contrast so every wall line, electrical outlet symbol, plumbing fixture, room label, and circuit tag stays razor-sharp and 100% legible. ZERO perspective tilt, ZERO altering circuit geometry.'
    ].join('\n'),
    'colored-elevation': [
      'TASK: Interior architectural straight-on orthographic elevation material & lighting presentation rendered strictly from the provided CAD elevation line drawing.',
      'MATERIALS & LIGHTING: Render realistic architectural interior surface textures — refined vertical wood paneling, understated French plaster molding/wainscoting, honed travertine stone slabs, brushed brass or matte black hardware trim, and subtle 3000K recessed linear LED cove & mirror-strip warm glow with gentle planar depth shading.',
      'STRICT ORTHOGRAPHIC LOCK: Pure straight-on 2D elevation projection. ZERO perspective convergence or camera tilt, preserve exact wall heights, cabinet module divisions, door/window proportions, and dimension annotations.'
    ].join('\n')
  }

  const customStyle =
    typeof request.stylePrompt === 'string' && request.stylePrompt.trim()
      ? `CUSTOM STYLE DIRECTIVE: ${request.stylePrompt.trim()}`
      : ''

  const briefGuard = buildGlobalBriefPromptGuard(request.brief ?? null)

  return [
    'REFERENCE IMAGE GUIDE: Image 1 is the exact architectural CAD line-art drawing whose geometry, walls, furniture outlines, and annotations must remain 100% spatially aligned.',
    modeDirectives[request.mode] ?? modeDirectives['colored-floorplan'],
    customStyle,
    briefGuard
  ]
    .filter(Boolean)
    .join('\n\n')
}

interface MagpiePadLayout {
  targetW: number
  targetH: number
  fitW: number
  fitH: number
  padX: number
  padY: number
  needsPad: boolean
}

function computeMagpiePadLayout(origWidth: number, origHeight: number): MagpiePadLayout {
  const origAspect = origWidth / Math.max(1, origHeight)
  const targetW = origAspect > 1.15 ? 1536 : 1024
  const targetH = origAspect < 0.85 ? 1536 : 1024
  const magpieAspect = targetW / targetH
  const needsPad = Math.abs(origAspect - magpieAspect) > 0.03
  if (!needsPad) {
    return {
      targetW,
      targetH,
      fitW: origWidth,
      fitH: origHeight,
      padX: 0,
      padY: 0,
      needsPad: false
    }
  }
  const scale = Math.min(targetW / Math.max(1, origWidth), targetH / Math.max(1, origHeight))
  const fitW = Math.max(1, Math.min(targetW, Math.round(origWidth * scale)))
  const fitH = Math.max(1, Math.min(targetH, Math.round(origHeight * scale)))
  const padX = Math.floor((targetW - fitW) / 2)
  const padY = Math.floor((targetH - fitH) / 2)
  return { targetW, targetH, fitW, fitH, padX, padY, needsPad: true }
}

async function runGflowCadColorize(
  origPath: string,
  prompt: string,
  aspect: '16:9' | '4:3' | '1:1' | '3:4' | '9:16',
  outAiPath: string
): Promise<string> {
  const cliPath = resolveGflowCliPath()
  if (!cliPath) {
    throw new Error('未检测到本机 gflow CLI')
  }
  const env = buildGflowEnv()
  const args: string[] = [
    'image',
    'i2i',
    '--model',
    'nano2',
    '--aspect',
    aspect,
    '--count',
    '1',
    '--ref',
    origPath,
    '--project-name',
    'DesignWorkbench_CadColorize',
    '--out-file',
    outAiPath,
    '--json',
    prompt
  ]

  const { stdout } = await execFileAsync(cliPath, args, { env, timeout: 240_000 })
  if (existsSync(outAiPath)) return outAiPath
  const jpgFallback = outAiPath.replace(/\.png$/i, '.jpg')
  if (existsSync(jpgFallback)) return jpgFallback
  const parsed = parseJsonLoose(stdout)
  const images = Array.isArray(parsed.images) ? (parsed.images as Array<Record<string, unknown>>) : []
  const firstImgPath = typeof images[0]?.local_path === 'string' ? images[0].local_path : ''
  if (firstImgPath && existsSync(firstImgPath)) return firstImgPath
  const localPath = typeof parsed.local_path === 'string' ? parsed.local_path : ''
  if (localPath && existsSync(localPath)) return localPath
  const files = Array.isArray(parsed.files) ? (parsed.files as string[]) : []
  if (files[0] && existsSync(files[0])) return files[0]
  throw new Error('Google Flow Nano Banana 2 执行完成但未返回图像文件')
}

async function runMagpieCadColorize(
  endpoint: string,
  origPath: string,
  workDir: string,
  origW: number,
  origH: number,
  prompt: string,
  outAiPath: string
): Promise<string> {
  const url = new URL(endpoint)
  url.pathname = `${url.pathname.replace(/\/+$/, '')}/images/edits`

  const ffmpeg = resolveBin('ffmpeg')
  const layout = computeMagpiePadLayout(origW, origH)
  const paddedOrigPath = join(workDir, 'magpie_cad_input.png')
  const origFilter = layout.needsPad
    ? `scale=${layout.fitW}:${layout.fitH}:flags=lanczos,pad=${layout.targetW}:${layout.targetH}:${layout.padX}:${layout.padY}:color=white,format=rgba`
    : `scale=${origW}:${origH}:flags=lanczos,format=rgba`

  await execFileAsync(
    ffmpeg,
    ['-y', '-i', origPath, '-vf', origFilter, '-frames:v', '1', paddedOrigPath],
    { timeout: 30_000 }
  )

  const origBytes = readFileSync(paddedOrigPath)
  const form = new FormData()
  form.append('model', 'gptfree-pool/gpt-image-2')
  form.append('prompt', prompt)
  form.append('n', '1')
  form.append('size', `${layout.targetW}x${layout.targetH}`)
  form.append('image', new Blob([origBytes], { type: 'image/png' }), 'cad_lineart.png')

  const response = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: 'Bearer magpie',
      'x-openai-actor-authorization': 'magpie'
    },
    body: form,
    signal: AbortSignal.timeout(180_000)
  })
  const raw = await response.text()
  let payload: { error?: { message?: unknown }; data?: Array<{ b64_json?: unknown; url?: unknown }> } | null = null
  try {
    payload = JSON.parse(raw)
  } catch {
    throw new Error(`Magpie /images/edits 返回非 JSON 响应 (HTTP ${response.status})`)
  }
  if (!response.ok || payload?.error || !Array.isArray(payload?.data) || payload.data.length === 0) {
    const detail = typeof payload?.error?.message === 'string' ? payload.error.message : ''
    throw new Error(`Magpie CAD 上色失败 (HTTP ${response.status})${detail ? `: ${detail}` : ''}`)
  }

  const downloadedPath = layout.needsPad ? join(workDir, 'magpie_cad_padded.png') : outAiPath
  const entry = payload.data[0]
  if (typeof entry?.b64_json === 'string' && entry.b64_json.trim()) {
    const decoded = Buffer.from(entry.b64_json.trim(), 'base64')
    if (decoded.length === 0) throw new Error('Magpie 返回了空的 Base64 图像数据')
    writeFileSync(downloadedPath, decoded)
  } else if (typeof entry?.url === 'string' && /^https?:\/\//i.test(entry.url)) {
    const imgRes = await fetch(entry.url, { signal: AbortSignal.timeout(60_000) })
    if (!imgRes.ok) throw new Error(`下载 Magpie 图像失败 (HTTP ${imgRes.status})`)
    const arr = new Uint8Array(await imgRes.arrayBuffer())
    if (arr.byteLength === 0) throw new Error('Magpie 返回了空图像文件')
    writeFileSync(downloadedPath, arr)
  } else {
    throw new Error('Magpie 返回了空的图像载荷')
  }

  if (layout.needsPad) {
    const retSize = (await tryProbeImageSize(downloadedPath)) ?? { width: layout.targetW, height: layout.targetH }
    const cropW = Math.max(1, Math.min(retSize.width, Math.round((retSize.width * layout.fitW) / layout.targetW)))
    const cropH = Math.max(1, Math.min(retSize.height, Math.round((retSize.height * layout.fitH) / layout.targetH)))
    const cropX = Math.max(0, Math.min(retSize.width - cropW, Math.round((retSize.width * layout.padX) / layout.targetW)))
    const cropY = Math.max(0, Math.min(retSize.height - cropH, Math.round((retSize.height * layout.padY) / layout.targetH)))
    await execFileAsync(
      ffmpeg,
      [
        '-y',
        '-i',
        downloadedPath,
        '-vf',
        `crop=${cropW}:${cropH}:${cropX}:${cropY},scale=${origW}:${origH}:flags=lanczos`,
        '-frames:v',
        '1',
        outAiPath
      ],
      { timeout: 45_000 }
    )
  }

  return outAiPath
}

/**
 * 离线确定性建筑彩图渲染回退：在未登录 Google Flow / Magpie 或 Mock 离线模式下，
 * 基于 FFmpeg 合成建筑手绘羊皮纸 / 蓝图水电 / 暖石立面质感底色，并走同一条线稿锁死管线。
 */
async function synthesizeOfflineArchitecturalTint(
  origPath: string,
  outTintPath: string,
  origW: number,
  origH: number,
  mode: CadColorizeMode
): Promise<string> {
  const ffmpeg = resolveBin('ffmpeg')
  const modeTintFilter: Record<CadColorizeMode, string> = {
    // 暖羊皮纸 / 洞石象牙底调，保留木作与空间层次温润感
    'colored-floorplan': `scale=${origW}:${origH}:flags=lanczos,format=rgb24,colorchannelmixer=rr=0.96:rg=0.02:gr=0.01:gg=0.92:br=0.00:bb=0.84,eq=contrast=1.04:brightness=0.01`,
    // 清爽建筑蓝图冷灰青底调，强化水电回路点位可读性
    'colored-mep': `scale=${origW}:${origH}:flags=lanczos,format=rgb24,colorchannelmixer=rr=0.89:gg=0.94:bb=0.98,eq=contrast=1.06:brightness=0.01`,
    // 暖米石膏/橡木浅棕立面洗色底调
    'colored-elevation': `scale=${origW}:${origH}:flags=lanczos,format=rgb24,colorchannelmixer=rr=0.95:rg=0.02:gg=0.90:bb=0.85,eq=contrast=1.04:brightness=0.01`
  }

  await execFileAsync(
    ffmpeg,
    [
      '-y',
      '-i',
      origPath,
      '-vf',
      modeTintFilter[mode] ?? modeTintFilter['colored-floorplan'],
      '-frames:v',
      '1',
      outTintPath
    ],
    { timeout: 45_000 }
  )
  return outTintPath
}

/**
 * 线稿与尺寸标注锁死合成（核心算法）：
 * 从原始 CAD 线稿 [0:v] 提取高反差深色墙线、家具轮廓与尺寸标注，
 * 以 multiply 模式叠加到对齐至 origW×origH 的 AI 上色图 [1:v] 上，
 * linePreservation ∈ [0.35, 0.95] 控制原黑线叠加保真强度。
 */
async function compositeCadLineLockOverlay(
  originalPath: string,
  colorizedPath: string,
  outPngPath: string,
  origW: number,
  origH: number,
  linePreservation: number
): Promise<void> {
  const ffmpeg = resolveBin('ffmpeg')
  const origAspect = origW / Math.max(1, origH)
  const aiSize = await tryProbeImageSize(colorizedPath)
  const aiAspectMismatch = aiSize
    ? Math.abs(aiSize.width / Math.max(1, aiSize.height) - origAspect) > 0.03
    : false
  const aiScaleFilter = aiAspectMismatch
    ? `scale=${origW}:${origH}:force_original_aspect_ratio=increase:flags=lanczos,crop=${origW}:${origH}`
    : `scale=${origW}:${origH}:flags=lanczos`

  const opacity = clampLinePreservation(linePreservation).toFixed(2)
  const filterComplex = [
    `[0:v]scale=${origW}:${origH}:flags=lanczos,format=gray,curves=all='0/0 0.55/0.15 0.78/1 1/1',format=rgb24[lines]`,
    `[1:v]${aiScaleFilter},format=rgb24[color]`,
    `[color][lines]blend=all_mode=multiply:all_opacity=${opacity},format=rgb24[out]`
  ].join(';')

  await execFileAsync(
    ffmpeg,
    [
      '-y',
      '-i',
      originalPath,
      '-i',
      colorizedPath,
      '-filter_complex',
      filterComplex,
      '-map',
      '[out]',
      '-frames:v',
      '1',
      outPngPath
    ],
    { timeout: 60_000 }
  )
}

export async function colorizeCadLineDrawing(
  request: CadColorizeRequest,
  projectDir: string,
  deps: CadColorizeDeps
): Promise<CadColorizeResult> {
  const startedAt = Date.now()
  const srcUrl = typeof request.sourceImageUrl === 'string' ? request.sourceImageUrl.trim() : ''
  if (!srcUrl) {
    throw new Error('原 CAD 线稿图片地址不能为空，请先选择或导出需要 AI 上色的图纸')
  }

  const mode: CadColorizeMode =
    request.mode === 'colored-mep' || request.mode === 'colored-elevation'
      ? request.mode
      : 'colored-floorplan'
  const linePreservation = clampLinePreservation(request.linePreservation)
  const requestedEngine = request.engine ?? 'auto'
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)
  const workDir = mkdtempSync(join(tmpdir(), 'dw-cad-colorize-'))

  try {
    // 1. 落地原 CAD 线稿（兼容 workbench-asset://、data:、file://、安全 HTTPS 与本地路径）
    const upgradedSourceUrl = srcUrl.replace(/\/thumbnail(\?.*)?$/, '/preview$1')
    const origRawPath = await materializeImageSourceToFile(
      upgradedSourceUrl,
      join(workDir, 'cad_source'),
      deps.resolveProtocolBytes
    )

    const { width: origW, height: origH } = await probeImageSize(origRawPath)
    const aspect = pickClosestGflowAspect(origW, origH)
    const prompt = buildCadColorizePrompt({
      mode,
      stylePrompt: request.stylePrompt,
      brief: request.brief
    })

    // 2. 选择 AI 彩图上色引擎（gflow-nano2 -> magpie-gpt-image -> 离线 FFmpeg 建筑底色保底）
    const aiRawTarget = join(workDir, 'cad_ai_raw.png')
    let colorizedRawPath: string | null = null
    let engineUsed = 'offline-blueprint-tint'
    const isMockMode = deps.gatewayConfig?.mode === 'mock'
    const magpieEndpoint = deps.gatewayConfig?.gptPoolEndpoint?.trim() || 'http://127.0.0.1:3425/v1'

    const tryGflow = async (): Promise<boolean> => {
      try {
        const probe = await probeGflow()
        if (!probe.available || !probe.authenticated) return false
        colorizedRawPath = await runGflowCadColorize(origRawPath, prompt, aspect, aiRawTarget)
        engineUsed = 'gflow-nano2'
        return true
      } catch {
        return false
      }
    }

    const tryMagpie = async (): Promise<boolean> => {
      try {
        colorizedRawPath = await runMagpieCadColorize(
          magpieEndpoint,
          origRawPath,
          workDir,
          origW,
          origH,
          prompt,
          aiRawTarget
        )
        engineUsed = 'magpie-gpt-image'
        return true
      } catch {
        return false
      }
    }

    if (requestedEngine === 'gflow-nano2') {
      await tryGflow()
    } else if (requestedEngine === 'magpie-gpt-image') {
      await tryMagpie()
    } else if (!isMockMode) {
      const okGflow = await tryGflow()
      if (!okGflow) {
        await tryMagpie()
      }
    }

    if (!colorizedRawPath) {
      const offlineTintTarget = join(workDir, 'cad_offline_tint.png')
      colorizedRawPath = await synthesizeOfflineArchitecturalTint(
        origRawPath,
        offlineTintTarget,
        origW,
        origH,
        mode
      )
      engineUsed = 'offline-blueprint-tint'
    }

    // 3. FFmpeg 线稿与尺寸标注正片叠底锁死合成
    const rand = Math.random().toString(36).slice(2, 6).padEnd(4, '0')
    const displayName = `${MODE_DISPLAY_LABELS[mode]}_${stamp}_${rand}.png`
    const finalPngPath = join(workDir, displayName)
    await compositeCadLineLockOverlay(
      origRawPath,
      colorizedRawPath,
      finalPngPath,
      origW,
      origH,
      linePreservation
    )

    // 4. 注册进当前项目成果库并确保持久化文件路径在 workDir 清理后依然有效
    const asset = await deps.registerRenderAsset(finalPngPath, displayName)
    const registeredPath = asset?.id ? join(projectDir, 'renders', `${asset.id}.png`) : ''
    let outputPath = registeredPath
    if (!outputPath || !existsSync(outputPath)) {
      const rendersDir = join(projectDir, 'renders')
      mkdirSync(rendersDir, { recursive: true })
      outputPath = join(rendersDir, displayName)
      copyFileSync(finalPngPath, outputPath)
    }

    const outputPreviewUrl = `data:image/png;base64,${readFileSync(finalPngPath).toString('base64')}`
    return {
      outputPath,
      outputPreviewUrl,
      assetId: asset?.id,
      engineUsed,
      mode,
      elapsedMs: Math.max(1, Date.now() - startedAt)
    }
  } finally {
    try {
      rmSync(workDir, { recursive: true, force: true })
    } catch {
      // best-effort temp cleanup
    }
  }
}
