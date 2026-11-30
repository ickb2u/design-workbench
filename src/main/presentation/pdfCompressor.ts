/**
 * 微信分享级 PDF 自动瘦身器（调用本机 Ghostscript，将 30–50MB 提案无痛压至 ~3MB 180 DPI 高清版）
 */

import { execFile } from 'node:child_process'
import { existsSync, statSync } from 'node:fs'
import { promisify } from 'node:util'

const execFileAsync = promisify(execFile)

function resolveGsBin(): string | null {
  for (const p of ['/opt/homebrew/bin/gs', '/usr/local/bin/gs', '/usr/bin/gs']) {
    if (existsSync(p)) return p
  }
  return null
}

export interface PdfCompressResult {
  compressed: boolean
  outputPath: string
  originalBytes: number
  compressedBytes: number
  ratio: number
  reason?: string
}

export async function compressPdfForWeChat(
  inputPdfPath: string,
  outputPdfPath?: string,
  dpi = 180
): Promise<PdfCompressResult> {
  const originalBytes = statSync(inputPdfPath).size
  const targetPath = outputPdfPath || inputPdfPath.replace(/\.pdf$/i, '_微信分享版.pdf')
  const gsBin = resolveGsBin()
  if (!gsBin) {
    return {
      compressed: false,
      outputPath: inputPdfPath,
      originalBytes,
      compressedBytes: originalBytes,
      ratio: 1,
      reason: 'Ghostscript (gs) 未安装，已跳过压缩'
    }
  }

  await execFileAsync(
    gsBin,
    [
      '-sDEVICE=pdfwrite',
      '-dCompatibilityLevel=1.5',
      '-dPDFSETTINGS=/ebook',
      `-dColorImageResolution=${dpi}`,
      `-dGrayImageResolution=${dpi}`,
      '-dNOPAUSE',
      '-dQUIET',
      '-dBATCH',
      `-sOutputFile=${targetPath}`,
      inputPdfPath
    ],
    { timeout: 60_000 }
  )

  const compressedBytes = statSync(targetPath).size
  return {
    compressed: true,
    outputPath: targetPath,
    originalBytes,
    compressedBytes,
    ratio: Number((compressedBytes / Math.max(1, originalBytes)).toFixed(3))
  }
}
