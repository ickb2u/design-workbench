import { randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import type { LocalAsset } from '../../shared/bridgeApi'
import type {
  InpaintBlendMode,
  InpaintRegionRequest,
  InpaintRegionResult,
  InpaintZoneInstruction
} from '../../shared/inpaint/inpaintTypes'
import {
  buildGflowEnv,
  computeMagpiePadLayout,
  type GflowAspect,
  type MagpiePadLayout,
  pickClosestGflowAspect,
  postMagpieImageEdit,
  probeImageSize,
  resolveBin,
  resolveGflowParsedImage,
  runExecFile,
  safeSlugName,
  tryProbeImageSize
} from '../shared/cliAndImageUtils'
import { resolveGflowCliPath } from '../video/gflowClient'
import { materializeImageSourceToFile } from '../video/seedanceClient'

export type InpaintPromptInput = Pick<
  InpaintRegionRequest,
  'prompt' | 'promptEnHint' | 'mode' | 'blendMode' | 'styleBiblePrompt' | 'referenceItemImageUrl' | 'zoneInstructions'
>

const ZONE_COLOR_LABELS: Record<InpaintZoneInstruction['colorName'], string> = { red: 'RED', blue: 'BLUE', green: 'GREEN' }

const MODE_GUIDANCE: Record<InpaintRegionRequest['mode'], string> = {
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

export function buildInpaintEditPrompt(
  request: InpaintPromptInput,
  hasItemRef: boolean = Boolean(request.referenceItemImageUrl && request.referenceItemImageUrl.trim())
): string {
  const styleClause = request.styleBiblePrompt?.trim()
    ? `PROJECT STYLE HARMONY: Ensure the newly edited region harmonizes seamlessly with the project style bible: ${request.styleBiblePrompt.trim()}`
    : ''
  const detail = [
    typeof request.prompt === 'string' ? request.prompt.trim() : '',
    typeof request.promptEnHint === 'string' ? request.promptEnHint.trim() : ''
  ].filter(Boolean).join(' | Architectural specification: ')

  const activeZones = Array.isArray(request.zoneInstructions)
    ? request.zoneInstructions.filter((z) => z && typeof z.prompt === 'string' && z.prompt.trim().length > 0)
    : []

  if (activeZones.length > 0) {
    const multiRefBlock = hasItemRef
      ? 'REFERENCE IMAGES GUIDE: Image 1 is the clean original interior photograph. Image 2 shows color-coded translucent mask regions with letter badges indicating the ONLY areas to edit. Image 3 is the exact target product/fixture/material reference photo — faithfully transplant its silhouette, material finish, proportions, and styling where applicable (adapt perspective and lighting naturally, do NOT paste a flat cutout, do NOT copy Image 3 background).'
      : 'REFERENCE IMAGES GUIDE: Image 1 is the clean original interior photograph. Image 2 shows color-coded translucent mask regions with letter badges indicating the ONLY areas to edit.'
    const zoneLines = activeZones.map((z) => {
      const colorUpper = ZONE_COLOR_LABELS[z.colorName] ?? (z.zone === 'B' ? 'BLUE' : z.zone === 'C' ? 'GREEN' : 'RED')
      const label = typeof z.labelZh === 'string' && z.labelZh.trim() ? z.labelZh.trim() : `区域 ${z.zone}`
      const enHint = typeof z.promptEnHint === 'string' && z.promptEnHint.trim() ? ` (${z.promptEnHint.trim()})` : ''
      const target = typeof z.targetTag === 'string' && z.targetTag.trim() ? ` [Target: ${z.targetTag.trim()}]` : ''
      return `- [${colorUpper} ZONE ${z.zone} — ${label}]: ${z.prompt.trim()}${enHint}${target}`
    })
    const multiZoneBlock = [
      'MULTI-ZONE COLOR-CODED EDITING: The second guide image highlights independent edit zones in distinct translucent colors with letter badges:',
      ...zoneLines,
      'Strictly apply each instruction ONLY inside its matching colored zone, remove all colored mask overlays/letter badges in the final photorealistic result, and keep ALL unmasked pixels outside the colored zones 100% identical.'
    ].join('\n')
    const overallContext = detail ? `OVERALL EDIT CONTEXT: ${detail}` : ''
    const multiLockRule =
      request.blendMode === 'full-relight'
        ? 'STRICT GEOMETRY LOCK: Keep the exact camera viewpoint, lens focal length, room layout, ceiling height, and all non-masked walls/furniture identical to Image 1, while allowing natural global lighting and reflection adjustments triggered by the edited window/light sources. Output a completely clean photorealistic interior photo with ZERO colored mask overlays, ZERO letter badges, ZERO text, and ZERO watermarks.'
        : 'STRICT PIXEL & GEOMETRY LOCK: Keep the exact camera angle, framing, focal length, walls, windows, ceiling, flooring, and every object OUTSIDE the color-coded masked zones 100% identical to Image 1. Do NOT move, resize, restyle, or re-crop anything outside the masked zones. Output a completely clean photorealistic architectural photograph with ZERO colored mask overlays, ZERO letter badges, ZERO text, and ZERO watermarks.'
    return [multiRefBlock, multiZoneBlock, overallContext, styleClause, multiLockRule].filter(Boolean).join('\n\n')
  }

  const refBlock = hasItemRef
    ? 'REFERENCE IMAGES GUIDE: Image 1 is the clean original interior photograph. Image 2 shows the exact translucent RED painted mask region indicating the ONLY area to edit. Image 3 is the exact target product/fixture/material reference photo — faithfully transplant its silhouette, material finish, proportions, and styling into the red-masked region of Image 1 (adapt perspective and lighting naturally, do NOT paste a flat cutout, do NOT copy Image 3 background).'
    : 'REFERENCE IMAGES GUIDE: Image 1 is the clean original interior photograph. Image 2 shows the exact translucent RED painted mask region indicating the ONLY area to edit.'
  const lockRule =
    request.blendMode === 'full-relight'
      ? 'STRICT GEOMETRY LOCK: Keep the exact camera viewpoint, lens focal length, room layout, ceiling height, and all non-masked walls/furniture identical to Image 1, while allowing natural global lighting and reflection adjustments triggered by the edited window/light source. Output a completely clean photorealistic interior photo with ZERO red overlay tint remaining.'
      : 'STRICT PIXEL & GEOMETRY LOCK: Keep the exact camera angle, framing, focal length, walls, windows, ceiling, flooring, and every object OUTSIDE the red-highlighted region 100% identical to Image 1. Do NOT move, resize, restyle, or re-crop anything outside the masked zone. Output a completely clean photorealistic architectural photograph with ZERO red highlight tint remaining, ZERO text, ZERO watermarks.'

  return [refBlock, MODE_GUIDANCE[request.mode] ?? MODE_GUIDANCE['free-edit'], `USER EDIT DIRECTIVE: ${detail}`, styleClause, lockRule]
    .filter(Boolean)
    .join('\n\n')
}

async function compositeFeatheredPixelLock(
  originalPath: string,
  aiRawPath: string,
  maskPath: string,
  outPngPath: string,
  origW: number,
  origH: number,
  blendMode: InpaintBlendMode
): Promise<void> {
  const ffmpeg = resolveBin('ffmpeg')
  const aiSize = await tryProbeImageSize(aiRawPath)
  const mismatch = aiSize ? Math.abs(aiSize.width / Math.max(1, aiSize.height) - origW / Math.max(1, origH)) > 0.03 : false
  const aiScale = mismatch
    ? `scale=${origW}:${origH}:force_original_aspect_ratio=increase:flags=lanczos,crop=${origW}:${origH}`
    : `scale=${origW}:${origH}:flags=lanczos`

  if (blendMode === 'full-relight') {
    await runExecFile(ffmpeg, ['-y', '-i', aiRawPath, '-vf', aiScale, '-frames:v', '1', outPngPath], { timeout: 45_000 })
    return
  }
  const sigma = blendMode === 'strict-lock' ? 6 : 26
  const dilate = blendMode === 'light-blend' ? 'dilation,dilation,dilation,' : 'dilation,'
  const fc = [
    `[0:v]scale=${origW}:${origH}:flags=lanczos,format=rgba[orig]`,
    `[1:v]${aiScale},format=rgba[gen]`,
    `[2:v]scale=${origW}:${origH}:flags=bilinear,format=gray,${dilate}gblur=sigma=${sigma}[alpha]`,
    `[gen][alpha]alphamerge[fg]`,
    `[orig][fg]overlay=0:0:format=auto,format=rgb24[out]`
  ].join(';')
  await runExecFile(
    ffmpeg,
    ['-y', '-i', originalPath, '-i', aiRawPath, '-i', maskPath, '-filter_complex', fc, '-map', '[out]', '-frames:v', '1', outPngPath],
    { timeout: 60_000 }
  )
}

async function prepareMagpiePngInputs(
  originalPath: string,
  grayMaskPath: string,
  outOrigRgbaPath: string,
  outMaskRgbaPath: string,
  origW: number,
  origH: number,
  layout: MagpiePadLayout
): Promise<void> {
  const ffmpeg = resolveBin('ffmpeg')
  const origFilter = layout.needsPad
    ? `scale=${layout.fitW}:${layout.fitH}:flags=lanczos,pad=${layout.targetW}:${layout.targetH}:${layout.padX}:${layout.padY}:color=0x808080@1,format=rgba`
    : `scale=${origW}:${origH}:flags=lanczos,format=rgba`
  await runExecFile(ffmpeg, ['-y', '-i', originalPath, '-vf', origFilter, '-frames:v', '1', outOrigRgbaPath], { timeout: 30_000 })

  const maskChain = layout.needsPad
    ? `[1:v]scale=${layout.fitW}:${layout.fitH}:flags=bilinear,format=gray,pad=${layout.targetW}:${layout.targetH}:${layout.padX}:${layout.padY}:color=black,negate[inv_alpha]`
    : `[1:v]scale=${origW}:${origH}:flags=bilinear,format=gray,negate[inv_alpha]`
  const fc = `[0:v]format=rgba[base];${maskChain};[base][inv_alpha]alphamerge[out]`
  await runExecFile(
    ffmpeg,
    ['-y', '-i', outOrigRgbaPath, '-i', grayMaskPath, '-filter_complex', fc, '-map', '[out]', '-frames:v', '1', outMaskRgbaPath],
    { timeout: 30_000 }
  )
}

async function runGflowNano2Inpaint(
  originalPath: string,
  highlightPath: string,
  refItemPath: string | null,
  prompt: string,
  aspect: GflowAspect,
  outAiPath: string,
  profile?: string
): Promise<string> {
  const cliPath = resolveGflowCliPath()
  if (!cliPath) throw new Error('未检测到本机 gflow CLI（~/.local/bin/gflow），请先安装或切换至 Magpie 引擎')
  const args = ['image', 'i2i', '--model', 'nano2', '--aspect', aspect, '--count', '1', '--ref', originalPath, '--ref', highlightPath]
  if (refItemPath && existsSync(refItemPath)) args.push('--ref', refItemPath)
  if (profile?.trim()) args.push('--profile', profile.trim())
  args.push('--project-name', 'DesignWorkbench_Inpaint', '--out-file', outAiPath, '--json', prompt)

  const { stdout } = await runExecFile(cliPath, args, { env: buildGflowEnv(), timeout: 240_000 })
  if (existsSync(outAiPath)) return outAiPath
  const jpgFallback = outAiPath.replace(/\.png$/i, '.jpg')
  if (existsSync(jpgFallback)) return jpgFallback
  const found = resolveGflowParsedImage(stdout)
  if (found) return found
  throw new Error('Google Flow Nano Banana 2 执行完成但未返回生成的图像文件')
}

async function runMagpieInpaint(
  endpoint: string,
  originalPath: string,
  grayMaskPath: string,
  workDir: string,
  origW: number,
  origH: number,
  prompt: string,
  outAiPath: string
): Promise<string> {
  const layout = computeMagpiePadLayout(origW, origH)
  const magpieOrigPngPath = join(workDir, 'magpie_orig.png')
  const openAiMaskPath = join(workDir, 'openai_mask.png')
  await prepareMagpiePngInputs(originalPath, grayMaskPath, magpieOrigPngPath, openAiMaskPath, origW, origH, layout)

  const form = new FormData()
  form.append('model', 'gptfree-pool/gpt-image-2')
  form.append('prompt', prompt)
  form.append('n', '1')
  form.append('size', `${layout.targetW}x${layout.targetH}`)
  form.append('image', new Blob([readFileSync(magpieOrigPngPath)], { type: 'image/png' }), 'original.png')
  form.append('mask', new Blob([readFileSync(openAiMaskPath)], { type: 'image/png' }), 'mask.png')

  return postMagpieImageEdit({
    endpoint,
    form,
    layout,
    origW,
    origH,
    outAiPath,
    paddedTempPath: join(workDir, 'magpie_ai_padded.png'),
    failLabel: 'Magpie 局部重绘失败'
  })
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

  try {
    const srcUrl = typeof request.sourceImageUrl === 'string' ? request.sourceImageUrl.trim() : ''
    if (!srcUrl) throw new Error('原图地址不能为空，请先选择需要局部重绘的效果图')
    const upgradeThumb = (u: string) => u.replace(/\/thumbnail(\?.*)?$/, '/preview$1')
    const origRawPath = await materializeImageSourceToFile(upgradeThumb(srcUrl), join(workDir, 'source_orig'), options.resolveProtocolBytes)
    const maskPath = await materializeImageSourceToFile(typeof request.maskDataUrl === 'string' ? request.maskDataUrl : '', join(workDir, 'mask_gray'), options.resolveProtocolBytes)
    const highlightPath = await materializeImageSourceToFile(typeof request.highlightOverlayDataUrl === 'string' ? request.highlightOverlayDataUrl : '', join(workDir, 'highlight_guide'), options.resolveProtocolBytes)
    const refRaw = typeof request.referenceItemImageUrl === 'string' ? request.referenceItemImageUrl.trim() : ''
    const refItemPath = refRaw ? await materializeImageSourceToFile(upgradeThumb(refRaw), join(workDir, 'ref_item'), options.resolveProtocolBytes) : null

    const { width: origW, height: origH } = await probeImageSize(origRawPath, { width: 1536, height: 864 })
    const aspect = pickClosestGflowAspect(origW, origH)
    const prompt = buildInpaintEditPrompt(request, Boolean(refItemPath))

    const aiRawTarget = join(workDir, 'ai_raw.png')
    const isMagpie = request.provider === 'magpie-gpt-image'
    const aiRawPath = isMagpie
      ? await runMagpieInpaint(options.magpieEndpoint, origRawPath, maskPath, workDir, origW, origH, prompt, aiRawTarget)
      : await runGflowNano2Inpaint(origRawPath, highlightPath, refItemPath, prompt, aspect, aiRawTarget, request.gflowProfile)

    const finalPngPath = join(workDir, `${safeSlugName(request.title, '局部精修', 28)}_${stamp}.png`)
    await compositeFeatheredPixelLock(origRawPath, aiRawPath, maskPath, finalPngPath, origW, origH, request.blendMode)

    const asset = await options.registerRenderAsset(finalPngPath)
    const rawMime = /\.jpe?g$/i.test(aiRawPath) ? 'image/jpeg' : 'image/png'
    const registeredPath = join(projectDir, 'renders', `${asset.id}.png`)
    const blendLabel = request.blendMode === 'strict-lock' ? '像素锁死' : request.blendMode === 'light-blend' ? '光影融合' : '全局重打光'

    return {
      id: asset.id,
      title: `${request.title || '局部精修'} (${blendLabel})`,
      outputPath: existsSync(registeredPath) ? registeredPath : finalPngPath,
      previewUrl: `data:image/png;base64,${readFileSync(finalPngPath).toString('base64')}`,
      rawAiPreviewUrl: `data:${rawMime};base64,${readFileSync(aiRawPath).toString('base64')}`,
      asset,
      elapsedSec: Math.max(1, Math.round((Date.now() - startedAt) / 1000)),
      providerUsed: isMagpie ? 'Magpie · GPT Image 2' : 'Google Flow · Nano Banana 2',
      blendMode: request.blendMode
    }
  } finally {
    try { rmSync(workDir, { recursive: true, force: true }) } catch { /* best-effort cleanup */ }
  }
}
