import { execFile } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import type { LocalAsset } from '../../shared/bridgeApi'
import type { InpaintBlendMode, InpaintRegionRequest, InpaintRegionResult } from '../../shared/inpaint/inpaintTypes'
import { resolveGflowCliPath } from '../video/gflowClient'
import { materializeImageSourceToFile } from '../video/seedanceClient'

const execFileAsync = promisify(execFile)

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

function safeName(raw: string): string {
  return (
    (raw || '局部精修')
      .replace(/[^\w\u4e00-\u9fa5-]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 28) || '局部精修'
  )
}

async function probeImageSize(imgPath: string): Promise<{ width: number; height: number }> {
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
    if (Number.isFinite(width) && width > 32 && Number.isFinite(height) && height > 32) {
      return { width, height }
    }
  } catch {
    // fallback below
  }
  return { width: 1536, height: 864 }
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

function parseJsonLoose(raw: string): Record<string, unknown> {
  const start = raw.indexOf('{')
  const end = raw.lastIndexOf('}')
  if (start >= 0 && end > start) {
    return JSON.parse(raw.slice(start, end + 1)) as Record<string, unknown>
  }
  return {}
}

function buildPrecisionInpaintPrompt(request: InpaintRegionRequest, hasItemRef: boolean): string {
  const modeGuidance: Record<InpaintRegionRequest['mode'], string> = {
    'fixture-swap':
      'TASK: Precision architectural lighting / furniture fixture replacement. Replace ONLY the existing fixture or furniture inside the red-highlighted masked zone with the requested new design. Match exact architectural scale, mounting point (e.g. ceiling canopy/cord/floor contact), natural perspective, realistic material reflections, and physically plausible warm light falloff onto immediately adjacent surfaces.',
    'material-swap':
      'TASK: Precision architectural CMF material replacement. Replace ONLY the surface material inside the red-highlighted masked zone with the specified new material texture, grain orientation, matte/honed finish, and realistic perspective foreshortening. Keep all furniture, TV, fixtures, joints, and adjacent walls strictly intact.',
    'remove-object':
      'TASK: Clean architectural object removal & inpainting. Completely remove all objects/clutter inside the red-highlighted masked zone and seamlessly reconstruct the underlying clean architectural wall, floor, or ceiling surface with consistent lighting and texture.',
    'add-item':
      'TASK: Precision architectural staging & item placement. Naturally place the requested item strictly inside the red-highlighted masked zone with accurate human/architectural scale, grounded contact shadows, and consistent ambient lighting.',
    'free-edit':
      'TASK: Precision localized architectural redesign. Modify ONLY the area marked by the red highlight according to the client directive while preserving all surrounding interior architecture.'
  }

  const refBlock = hasItemRef
    ? 'REFERENCE IMAGES GUIDE: Image 1 is the clean original interior photograph. Image 2 shows the exact translucent RED painted mask region indicating the ONLY area to edit. Image 3 is the exact target product/fixture/material reference photo — faithfully transplant its silhouette, material finish, proportions, and styling into the red-masked region of Image 1 (adapt perspective and lighting naturally, do NOT paste a flat cutout, do NOT copy Image 3 background).'
    : 'REFERENCE IMAGES GUIDE: Image 1 is the clean original interior photograph. Image 2 shows the exact translucent RED painted mask region indicating the ONLY area to edit.'

  const lockRule =
    request.blendMode === 'full-relight'
      ? 'STRICT GEOMETRY LOCK: Keep the exact camera viewpoint, lens focal length, room layout, ceiling height, and all non-masked walls/furniture identical to Image 1, while allowing natural global lighting and reflection adjustments triggered by the edited window/light source. Output a completely clean photorealistic interior photo with ZERO red overlay tint remaining.'
      : 'STRICT PIXEL & GEOMETRY LOCK: Keep the exact camera angle, framing, focal length, walls, windows, ceiling, flooring, and every object OUTSIDE the red-highlighted region 100% identical to Image 1. Do NOT move, resize, restyle, or re-crop anything outside the masked zone. Output a completely clean photorealistic architectural photograph with ZERO red highlight tint remaining, ZERO text, ZERO watermarks.'

  const styleClause =
    request.styleBiblePrompt && request.styleBiblePrompt.trim()
      ? `PROJECT STYLE HARMONY: Ensure the newly edited region harmonizes seamlessly with the project style bible: ${request.styleBiblePrompt.trim()}`
      : ''

  const detail = [request.prompt.trim(), request.promptEnHint?.trim()].filter(Boolean).join(' | Architectural specification: ')

  return [
    refBlock,
    modeGuidance[request.mode],
    `USER EDIT DIRECTIVE: ${detail}`,
    styleClause,
    lockRule
  ]
    .filter(Boolean)
    .join('\n\n')
}

/**
 * 使用 FFmpeg 将 AI 生成图通过高斯羽化蒙版精准回贴到未修改原图上：
 * - strict-lock: sigma=6，边缘紧锁，未涂抹区 100% 原始像素零变动
 * - light-blend: sigma=26，边缘广域羽化，适合换吊灯/落地灯/大件家具，让周围柔和光晕自然衔接
 * - full-relight: 直接等比回贴到原始分辨率，保留完整重打光
 */
async function compositeFeatheredPixelLock(
  originalPath: string,
  aiRawPath: string,
  maskPath: string,
  outPngPath: string,
  origWidth: number,
  origHeight: number,
  blendMode: InpaintBlendMode
): Promise<void> {
  const ffmpeg = resolveBin('ffmpeg')
  if (blendMode === 'full-relight') {
    await execFileAsync(
      ffmpeg,
      [
        '-y',
        '-i',
        aiRawPath,
        '-vf',
        `scale=${origWidth}:${origHeight}:flags=lanczos`,
        '-frames:v',
        '1',
        outPngPath
      ],
      { timeout: 45_000 }
    )
    return
  }

  const sigma = blendMode === 'strict-lock' ? 6 : 26
  // 将蒙版稍微膨胀（dilation）再做高斯羽化，避免新替换物体的边界发硬或露旧边
  const dilateChain = blendMode === 'light-blend' ? 'dilation,dilation,dilation,' : 'dilation,'
  const filterComplex = [
    `[0:v]scale=${origWidth}:${origHeight}:flags=lanczos,format=rgba[orig]`,
    `[1:v]scale=${origWidth}:${origHeight}:flags=lanczos,format=rgba[gen]`,
    `[2:v]scale=${origWidth}:${origHeight}:flags=bilinear,format=gray,${dilateChain}gblur=sigma=${sigma}[alpha]`,
    `[gen][alpha]alphamerge[fg]`,
    `[orig][fg]overlay=0:0:format=auto,format=rgb24[out]`
  ].join(';')

  await execFileAsync(
    ffmpeg,
    [
      '-y',
      '-i',
      originalPath,
      '-i',
      aiRawPath,
      '-i',
      maskPath,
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

/** 将白=编辑/黑=保留的灰度蒙版转为 OpenAI /images/edits 要求的透明通道蒙版 PNG（透明=编辑，不透明=保留） */
async function buildOpenAiTransparentMask(
  originalPath: string,
  grayMaskPath: string,
  outMaskRgbaPath: string,
  origWidth: number,
  origHeight: number
): Promise<void> {
  const ffmpeg = resolveBin('ffmpeg')
  const fc = [
    `[0:v]scale=${origWidth}:${origHeight}:flags=lanczos,format=rgba[base]`,
    `[1:v]scale=${origWidth}:${origHeight}:flags=bilinear,format=gray,negate[inv_alpha]`,
    `[base][inv_alpha]alphamerge[out]`
  ].join(';')
  await execFileAsync(
    ffmpeg,
    [
      '-y',
      '-i',
      originalPath,
      '-i',
      grayMaskPath,
      '-filter_complex',
      fc,
      '-map',
      '[out]',
      '-frames:v',
      '1',
      outMaskRgbaPath
    ],
    { timeout: 30_000 }
  )
}

async function runGflowNano2Inpaint(
  originalPath: string,
  highlightPath: string,
  refItemPath: string | null,
  prompt: string,
  aspect: '16:9' | '4:3' | '1:1' | '3:4' | '9:16',
  outAiPath: string,
  profile?: string
): Promise<string> {
  const cliPath = resolveGflowCliPath()
  if (!cliPath) {
    throw new Error('未检测到本机 gflow CLI（~/.local/bin/gflow），请先安装或切换至 Magpie 引擎')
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
    originalPath,
    '--ref',
    highlightPath
  ]
  if (refItemPath && existsSync(refItemPath)) {
    args.push('--ref', refItemPath)
  }
  if (profile && profile.trim()) {
    args.push('--profile', profile.trim())
  }
  args.push('--project-name', 'DesignWorkbench_Inpaint', '--out-file', outAiPath, '--json', prompt)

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
  throw new Error('Google Flow Nano Banana 2 执行完成但未返回生成的图像文件')
}

async function runMagpieInpaint(
  endpoint: string,
  originalPath: string,
  grayMaskPath: string,
  workDir: string,
  origWidth: number,
  origHeight: number,
  prompt: string,
  outAiPath: string
): Promise<string> {
  const url = new URL(endpoint)
  url.pathname = `${url.pathname.replace(/\/+$/, '')}/images/edits`

  const openAiMaskPath = join(workDir, 'openai_mask.png')
  await buildOpenAiTransparentMask(originalPath, grayMaskPath, openAiMaskPath, origWidth, origHeight)

  const origBytes = readFileSync(originalPath)
  const maskBytes = readFileSync(openAiMaskPath)

  const form = new FormData()
  form.append('model', 'gptfree-pool/gpt-image-2')
  form.append('prompt', prompt)
  form.append('n', '1')
  const ratio = origWidth / Math.max(1, origHeight)
  form.append('size', ratio > 1.15 ? '1536x1024' : ratio < 0.85 ? '1024x1536' : '1024x1024')
  form.append('image', new Blob([origBytes], { type: 'image/png' }), 'original.png')
  form.append('mask', new Blob([maskBytes], { type: 'image/png' }), 'mask.png')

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
    throw new Error(`Magpie 局部重绘失败 (HTTP ${response.status})${detail ? `: ${detail}` : ''}`)
  }
  const entry = payload.data[0]
  if (typeof entry?.b64_json === 'string' && entry.b64_json.trim()) {
    writeFileSync(outAiPath, Buffer.from(entry.b64_json.trim(), 'base64'))
    return outAiPath
  }
  if (typeof entry?.url === 'string' && /^https?:\/\//i.test(entry.url)) {
    const imgRes = await fetch(entry.url, { signal: AbortSignal.timeout(60_000) })
    const arr = new Uint8Array(await imgRes.arrayBuffer())
    writeFileSync(outAiPath, arr)
    return outAiPath
  }
  throw new Error('Magpie 返回了空的图像载荷')
}

export async function executeInpaintRegion(
  request: InpaintRegionRequest,
  projectDir: string,
  options: {
    magpieEndpoint: string
    resolveProtocolBytes?: (url: string) => Promise<{ bytes: Uint8Array; mimeType: string } | null>
    registerRenderAsset: (absPngPath: string) => Promise<LocalAsset>
  }
): Promise<InpaintRegionResult> {
  const startedAt = Date.now()
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)
  const workDir = join(projectDir, 'renders', '_inpaint_work', `inpaint_${stamp}_${randomUUID().slice(0, 6)}`)
  mkdirSync(workDir, { recursive: true })

  // 1. 落地原图、黑白蒙版、红色高亮指引图与可选单品参考图
  // 若传入的是 wb-asset://.../thumbnail，优先升级为全分辨率 /preview！
  const upgradedSourceUrl = request.sourceImageUrl.replace(/\/thumbnail(\?.*)?$/, '/preview$1')
  const origRawPath = await materializeImageSourceToFile(
    upgradedSourceUrl,
    join(workDir, 'source_orig'),
    options.resolveProtocolBytes
  )
  const maskPath = await materializeImageSourceToFile(
    request.maskDataUrl,
    join(workDir, 'mask_gray'),
    options.resolveProtocolBytes
  )
  const highlightPath = await materializeImageSourceToFile(
    request.highlightOverlayDataUrl,
    join(workDir, 'highlight_guide'),
    options.resolveProtocolBytes
  )
  const refItemPath =
    request.referenceItemImageUrl && request.referenceItemImageUrl.trim()
      ? await materializeImageSourceToFile(
          request.referenceItemImageUrl.replace(/\/thumbnail(\?.*)?$/, '/preview$1'),
          join(workDir, 'ref_item'),
          options.resolveProtocolBytes
        )
      : null

  const { width: origW, height: origH } = await probeImageSize(origRawPath)
  const aspect = pickClosestGflowAspect(origW, origH)
  const prompt = buildPrecisionInpaintPrompt(request, Boolean(refItemPath))

  // 2. 调用指定多模态局部重绘引擎
  const aiRawTarget = join(workDir, 'ai_raw.png')
  let aiRawPath: string
  let providerUsed: string

  if (request.provider === 'magpie-gpt-image') {
    aiRawPath = await runMagpieInpaint(
      options.magpieEndpoint,
      origRawPath,
      maskPath,
      workDir,
      origW,
      origH,
      prompt,
      aiRawTarget
    )
    providerUsed = 'Magpie · GPT Image 2'
  } else {
    aiRawPath = await runGflowNano2Inpaint(
      origRawPath,
      highlightPath,
      refItemPath,
      prompt,
      aspect,
      aiRawTarget,
      request.gflowProfile
    )
    providerUsed = 'Google Flow · Nano Banana 2'
  }

  // 3. FFmpeg 羽化像素锁死合成（确保未涂抹区 100% 与原图一致，同时让灯具光晕自然融出）
  const cleanTitle = safeName(request.title || '局部精修')
  const finalPngPath = join(workDir, `${cleanTitle}_${stamp}.png`)
  await compositeFeatheredPixelLock(
    origRawPath,
    aiRawPath,
    maskPath,
    finalPngPath,
    origW,
    origH,
    request.blendMode
  )

  // 4. 注册进当前项目「成果库 / 生成历史」，并生成立即可用的高清预览 Data URL
  const asset = await options.registerRenderAsset(finalPngPath)
  const previewDataUrl = `data:image/png;base64,${readFileSync(finalPngPath).toString('base64')}`
  const rawMime = /\.jpe?g$/i.test(aiRawPath) ? 'image/jpeg' : 'image/png'
  const rawAiDataUrl = `data:${rawMime};base64,${readFileSync(aiRawPath).toString('base64')}`
  const elapsedSec = Math.max(1, Math.round((Date.now() - startedAt) / 1000))

  return {
    id: asset.id,
    title: `${request.title || '局部精修'} (${request.blendMode === 'strict-lock' ? '像素锁死' : request.blendMode === 'light-blend' ? '光影融合' : '全局重打光'})`,
    outputPath: finalPngPath,
    previewUrl: previewDataUrl,
    rawAiPreviewUrl: rawAiDataUrl,
    asset,
    elapsedSec,
    providerUsed,
    blendMode: request.blendMode
  }
}
