/**
 * 本地离线宫格拼图 & 自动切分高清放大处理器（零 npm 依赖，复用 DraftSeal Python Pillow）
 */

import { execFile } from 'node:child_process'
import { existsSync, mkdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { promisify } from 'node:util'
import {
  computeContactSheetSpec,
  type ContactSheetLayout,
  type ContactSheetSpec
} from '../../shared/workflow/multiViewGrid'

const execFileAsync = promisify(execFile)

function resolvePythonBin(): string {
  const candidates = [
    resolve(process.cwd(), 'vendor/draftseal/.venv/bin/python'),
    '/Users/mac/.gemini/antigravity/scratch/design-workbench/vendor/draftseal/.venv/bin/python',
    'python3'
  ]
  for (const bin of candidates) {
    if (bin === 'python3' || existsSync(bin)) return bin
  }
  return 'python3'
}

export interface ComposeGridResult {
  outputPath: string
  spec: ContactSheetSpec
  inputCount: number
}

/**
 * 将 4 张（2×2）或 6 张（3×2）白模/截图无缝拼接成单张联系表 PNG
 */
export async function composeContactSheetGrid(
  imagePaths: string[],
  outputPath: string,
  layout: ContactSheetLayout = '2x2',
  options?: { cellWidth?: number; cellHeight?: number; gutterPx?: number }
): Promise<ComposeGridResult> {
  const spec = computeContactSheetSpec(layout, options)
  const expected = spec.cols * spec.rows
  if (imagePaths.length < expected) {
    throw new Error(`宫格拼图 ${layout} 至少需要 ${expected} 张输入图，当前仅有 ${imagePaths.length} 张`)
  }
  mkdirSync(resolve(outputPath, '..'), { recursive: true })

  const payload = JSON.stringify({
    images: imagePaths.slice(0, expected),
    outputPath,
    spec
  })

  const pyScript = `
import json, sys
from PIL import Image, ImageOps

cfg = json.loads(sys.argv[1])
spec = cfg["spec"]
canvas = Image.new("RGB", (spec["totalWidth"], spec["totalHeight"]), (18, 18, 20))

for idx, img_path in enumerate(cfg["images"]):
    cell = spec["cells"][idx]
    im = Image.open(img_path).convert("RGB")
    fitted = ImageOps.fit(im, (cell["width"], cell["height"]), method=Image.Resampling.LANCZOS)
    canvas.paste(fitted, (cell["x"], cell["y"]))

canvas.save(cfg["outputPath"], format="PNG", optimize=True)
print("OK")
`

  await execFileAsync(resolvePythonBin(), ['-c', pyScript, payload], { timeout: 60_000 })
  return { outputPath, spec, inputCount: expected }
}

export interface SplitGridResult {
  outputPaths: string[]
  upscaleWidth: number
  upscaleHeight: number
}

/**
 * 将 AI 单次同框渲染好的宫格大图自动按精确网格切分，裁除接缝黑边并 Lanczos 高清放大
 */
export async function splitContactSheetGrid(
  renderedGridPath: string,
  outDir: string,
  layout: ContactSheetLayout = '2x2',
  options?: {
    gutterRatio?: number
    upscaleWidth?: number
    upscaleHeight?: number
    filePrefixes?: string[]
  }
): Promise<SplitGridResult> {
  mkdirSync(outDir, { recursive: true })
  const cols = layout === '3x2' ? 3 : 2
  const rows = 2
  const upscaleWidth = options?.upscaleWidth ?? 1536
  const upscaleHeight = options?.upscaleHeight ?? 1024
  const trimPx = Math.max(4, Math.round((options?.gutterRatio ?? 0.012) * 1000))
  const prefixes =
    options?.filePrefixes ??
    Array.from({ length: cols * rows }, (_, i) => `panel_${String(i + 1).padStart(2, '0')}`)

  const outputPaths = prefixes.slice(0, cols * rows).map((p) => join(outDir, `${p}.png`))

  const payload = JSON.stringify({
    renderedGridPath,
    cols,
    rows,
    trimPx,
    upscaleWidth,
    upscaleHeight,
    outputPaths
  })

  const pyScript = `
import json, sys
from PIL import Image, ImageFilter

cfg = json.loads(sys.argv[1])
im = Image.open(cfg["renderedGridPath"]).convert("RGB")
W, H = im.size
cols, rows = cfg["cols"], cfg["rows"]
cw = W / cols
ch = H / rows
trim_x = max(2, int(cw * 0.015))
trim_y = max(2, int(ch * 0.015))

idx = 0
for r in range(rows):
    for c in range(cols):
        left = int(round(c * cw)) + trim_x
        top = int(round(r * ch)) + trim_y
        right = int(round((c + 1) * cw)) - trim_x
        bottom = int(round((r + 1) * ch)) - trim_y
        crop = im.crop((left, top, right, bottom))
        up = crop.resize((cfg["upscaleWidth"], cfg["upscaleHeight"]), Image.Resampling.LANCZOS)
        up = up.filter(ImageFilter.UnsharpMask(radius=1.1, percent=65, threshold=3))
        up.save(cfg["outputPaths"][idx], format="PNG", optimize=True)
        idx += 1
print("OK")
`

  await execFileAsync(resolvePythonBin(), ['-c', pyScript, payload], { timeout: 60_000 })
  return { outputPaths, upscaleWidth, upscaleHeight }
}
