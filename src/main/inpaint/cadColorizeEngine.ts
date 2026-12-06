import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type {
  CadColorizeMode,
  CadColorizeRequest,
  CadColorizeResult,
  GatewayConfig,
  LocalAsset
} from '../../shared/bridgeApi'
import { buildGlobalBriefPromptGuard } from '../../shared/sop/intakeParser'
import {
  buildGflowEnv,
  computeMagpiePadLayout,
  type GflowAspect,
  pickClosestGflowAspect,
  postMagpieImageEdit,
  probeImageSize,
  resolveBin,
  resolveGflowParsedImage,
  runExecFile,
  tryProbeImageSize
} from '../shared/cliAndImageUtils'
import { probeGflow, resolveGflowCliPath } from '../video/gflowClient'
import { materializeImageSourceToFile } from '../video/seedanceClient'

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

const MODE_DIRECTIVES: Record<CadColorizeMode, string> = {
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

function clampLinePreservation(raw: unknown): number {
  return typeof raw === 'number' && Number.isFinite(raw) ? Math.max(0.35, Math.min(0.95, raw)) : 0.72
}

export function buildCadColorizePrompt(request: Pick<CadColorizeRequest, 'mode' | 'stylePrompt' | 'brief'>): string {
  const customStyle = typeof request.stylePrompt === 'string' && request.stylePrompt.trim() ? `CUSTOM STYLE DIRECTIVE: ${request.stylePrompt.trim()}` : ''
  return [
    'REFERENCE IMAGE GUIDE: Image 1 is the exact architectural CAD line-art drawing whose geometry, walls, furniture outlines, and annotations must remain 100% spatially aligned.',
    MODE_DIRECTIVES[request.mode] ?? MODE_DIRECTIVES['colored-floorplan'],
    customStyle,
    buildGlobalBriefPromptGuard(request.brief ?? null)
  ].filter(Boolean).join('\n\n')
}

async function runGflowCadColorize(origPath: string, prompt: string, aspect: GflowAspect, outAiPath: string): Promise<string> {
  const cliPath = resolveGflowCliPath()
  if (!cliPath) throw new Error('未检测到本机 gflow CLI')
  const args = [
    'image', 'i2i', '--model', 'nano2', '--aspect', aspect, '--count', '1',
    '--ref', origPath, '--project-name', 'DesignWorkbench_CadColorize', '--out-file', outAiPath, '--json', prompt
  ]
  const { stdout } = await runExecFile(cliPath, args, { env: buildGflowEnv(), timeout: 240_000 })
  if (existsSync(outAiPath)) return outAiPath
  const jpgFallback = outAiPath.replace(/\.png$/i, '.jpg')
  if (existsSync(jpgFallback)) return jpgFallback
  const found = resolveGflowParsedImage(stdout)
  if (found) return found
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
  const layout = computeMagpiePadLayout(origW, origH)
  const paddedOrigPath = join(workDir, 'magpie_cad_input.png')
  const origFilter = layout.needsPad
    ? `scale=${layout.fitW}:${layout.fitH}:flags=lanczos,pad=${layout.targetW}:${layout.targetH}:${layout.padX}:${layout.padY}:color=white,format=rgba`
    : `scale=${origW}:${origH}:flags=lanczos,format=rgba`
  await runExecFile(resolveBin('ffmpeg'), ['-y', '-i', origPath, '-vf', origFilter, '-frames:v', '1', paddedOrigPath], { timeout: 30_000 })

  const form = new FormData()
  form.append('model', 'gptfree-pool/gpt-image-2')
  form.append('prompt', prompt)
  form.append('n', '1')
  form.append('size', `${layout.targetW}x${layout.targetH}`)
  form.append('image', new Blob([readFileSync(paddedOrigPath)], { type: 'image/png' }), 'cad_lineart.png')

  return postMagpieImageEdit({
    endpoint,
    form,
    layout,
    origW,
    origH,
    outAiPath,
    paddedTempPath: join(workDir, 'magpie_cad_padded.png'),
    failLabel: 'Magpie CAD 上色失败',
    fallbackHeaderProbe: true
  })
}

async function synthesizeOfflineArchitecturalTint(
  origPath: string,
  outTintPath: string,
  origW: number,
  origH: number,
  mode: CadColorizeMode
): Promise<string> {
  const tintFilters: Record<CadColorizeMode, string> = {
    'colored-floorplan': `scale=${origW}:${origH}:flags=lanczos,format=rgb24,colorchannelmixer=rr=0.96:rg=0.02:gr=0.01:gg=0.92:br=0.00:bb=0.84,eq=contrast=1.04:brightness=0.01`,
    'colored-mep': `scale=${origW}:${origH}:flags=lanczos,format=rgb24,colorchannelmixer=rr=0.89:gg=0.94:bb=0.98,eq=contrast=1.06:brightness=0.01`,
    'colored-elevation': `scale=${origW}:${origH}:flags=lanczos,format=rgb24,colorchannelmixer=rr=0.95:rg=0.02:gg=0.90:bb=0.85,eq=contrast=1.04:brightness=0.01`
  }
  await runExecFile(
    resolveBin('ffmpeg'),
    ['-y', '-i', origPath, '-vf', tintFilters[mode] ?? tintFilters['colored-floorplan'], '-frames:v', '1', outTintPath],
    { timeout: 45_000 }
  )
  return outTintPath
}

async function compositeCadLineLockOverlay(
  originalPath: string,
  colorizedPath: string,
  outPngPath: string,
  origW: number,
  origH: number,
  linePreservation: number
): Promise<void> {
  const aiSize = await tryProbeImageSize(colorizedPath, true)
  const mismatch = aiSize ? Math.abs(aiSize.width / Math.max(1, aiSize.height) - origW / Math.max(1, origH)) > 0.03 : false
  const aiScale = mismatch
    ? `scale=${origW}:${origH}:force_original_aspect_ratio=increase:flags=lanczos,crop=${origW}:${origH}`
    : `scale=${origW}:${origH}:flags=lanczos`
  const opacity = clampLinePreservation(linePreservation).toFixed(2)
  const fc = [
    `[0:v]scale=${origW}:${origH}:flags=lanczos,format=gray,curves=all='0/0 0.55/0.15 0.78/1 1/1',format=rgb24[lines]`,
    `[1:v]${aiScale},format=rgb24[color]`,
    `[color][lines]blend=all_mode=multiply:all_opacity=${opacity},format=rgb24[out]`
  ].join(';')
  await runExecFile(
    resolveBin('ffmpeg'),
    ['-y', '-i', originalPath, '-i', colorizedPath, '-filter_complex', fc, '-map', '[out]', '-frames:v', '1', outPngPath],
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
  if (!srcUrl) throw new Error('原 CAD 线稿图片地址不能为空，请先选择或导出需要 AI 上色的图纸')

  const mode: CadColorizeMode =
    request.mode === 'colored-mep' || request.mode === 'colored-elevation' ? request.mode : 'colored-floorplan'
  const linePreservation = clampLinePreservation(request.linePreservation)
  const requestedEngine = request.engine ?? 'auto'
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)
  const workDir = mkdtempSync(join(tmpdir(), 'dw-cad-colorize-'))

  try {
    const origRawPath = await materializeImageSourceToFile(
      srcUrl.replace(/\/thumbnail(\?.*)?$/, '/preview$1'),
      join(workDir, 'cad_source'),
      deps.resolveProtocolBytes
    )
    const { width: origW, height: origH } = await probeImageSize(origRawPath, { width: 1536, height: 1024 }, true)
    const aspect = pickClosestGflowAspect(origW, origH)
    const prompt = buildCadColorizePrompt({ mode, stylePrompt: request.stylePrompt, brief: request.brief })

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
      } catch { return false }
    }
    const tryMagpie = async (): Promise<boolean> => {
      try {
        colorizedRawPath = await runMagpieCadColorize(magpieEndpoint, origRawPath, workDir, origW, origH, prompt, aiRawTarget)
        engineUsed = 'magpie-gpt-image'
        return true
      } catch { return false }
    }

    if (requestedEngine === 'gflow-nano2') await tryGflow()
    else if (requestedEngine === 'magpie-gpt-image') await tryMagpie()
    else if (!isMockMode && !(await tryGflow())) await tryMagpie()

    if (!colorizedRawPath) {
      colorizedRawPath = await synthesizeOfflineArchitecturalTint(origRawPath, join(workDir, 'cad_offline_tint.png'), origW, origH, mode)
      engineUsed = 'offline-blueprint-tint'
    }

    const rand = Math.random().toString(36).slice(2, 6).padEnd(4, '0')
    const displayName = `${MODE_DISPLAY_LABELS[mode]}_${stamp}_${rand}.png`
    const finalPngPath = join(workDir, displayName)
    await compositeCadLineLockOverlay(origRawPath, colorizedRawPath, finalPngPath, origW, origH, linePreservation)

    const asset = await deps.registerRenderAsset(finalPngPath, displayName)
    let outputPath = asset?.id ? join(projectDir, 'renders', `${asset.id}.png`) : ''
    if (!outputPath || !existsSync(outputPath)) {
      const rendersDir = join(projectDir, 'renders')
      mkdirSync(rendersDir, { recursive: true })
      outputPath = join(rendersDir, displayName)
      copyFileSync(finalPngPath, outputPath)
    }

    return {
      outputPath,
      outputPreviewUrl: `data:image/png;base64,${readFileSync(finalPngPath).toString('base64')}`,
      assetId: asset?.id,
      engineUsed,
      mode,
      elapsedMs: Math.max(1, Date.now() - startedAt)
    }
  } finally {
    try { rmSync(workDir, { recursive: true, force: true }) } catch { /* best-effort cleanup */ }
  }
}
