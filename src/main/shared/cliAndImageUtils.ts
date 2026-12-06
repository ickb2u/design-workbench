import { execFile } from 'node:child_process'
import { copyFileSync, existsSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, resolve, sep } from 'node:path'
import { promisify } from 'node:util'

export const runExecFile = promisify(execFile)
export type GflowAspect = '16:9' | '4:3' | '1:1' | '3:4' | '9:16'
export interface MagpiePadLayout { targetW: number; targetH: number; fitW: number; fitH: number; padX: number; padY: number; needsPad: boolean }

export function resolveBin(name: 'ffmpeg' | 'ffprobe'): string {
  return ['/opt/homebrew/bin', '/usr/local/bin', '/usr/bin'].map((d) => join(d, name)).find((p) => existsSync(p)) ?? name
}

export function buildPathEnv(extraDirs: string[], extraVars?: Record<string, string>): NodeJS.ProcessEnv {
  return { ...process.env, ...(extraVars ?? {}), PATH: [...extraDirs, process.env.PATH || ''].filter(Boolean).join(':') }
}

export function buildGflowEnv(): NodeJS.ProcessEnv {
  return buildPathEnv([join(homedir(), '.local', 'bin'), '/opt/homebrew/bin', '/usr/local/bin', '/usr/bin', '/bin'], { GFLOW_CLI_UPDATE_CHECK: '0' })
}

export const sanitizeSegmentId = (raw: string | undefined): string =>
  (typeof raw === 'string' ? raw : '').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 48) || 'seg'

export const safeSlugName = (raw: string | undefined, fallback: string, maxLen = 32): string =>
  (raw || fallback).replace(/[^\w\u4e00-\u9fa5-]+/g, '_').replace(/^_+|_+$/g, '').slice(0, maxLen) || fallback

export function parseJsonLoose(raw: string, opts?: { preferLastLine?: boolean; throwMsg?: string }): Record<string, unknown> {
  if (opts?.preferLastLine) {
    const lines = raw.split(/\r?\n/).map((l) => l.trim()).filter(Boolean)
    for (let i = lines.length - 1; i >= 0; i--) {
      if (lines[i].startsWith('{') && lines[i].endsWith('}')) {
        try { return JSON.parse(lines[i]) as Record<string, unknown> } catch { /* continue */ }
      }
    }
  }
  const s = raw.indexOf('{'), e = raw.lastIndexOf('}')
  if (s >= 0 && e > s) return JSON.parse(raw.slice(s, e + 1)) as Record<string, unknown>
  if (opts?.throwMsg) throw new Error(opts.throwMsg)
  return {}
}

export function parsePngOrJpegHeaderSize(imgPath: string): { width: number; height: number } | null {
  try {
    const buf = readFileSync(imgPath)
    if (buf.length >= 24 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47 && buf.toString('ascii', 12, 16) === 'IHDR') {
      const width = buf.readUInt32BE(16), height = buf.readUInt32BE(20)
      if (width > 0 && height > 0) return { width, height }
    }
    if (buf.length >= 4 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
      for (let off = 2; off + 1 < buf.length;) {
        while (off < buf.length && buf[off] === 0xff) off++
        if (off >= buf.length) break
        const m = buf[off++]
        if (m === 0xd9 || m === 0xda) break
        if ((m >= 0xd0 && m <= 0xd8) || m === 0x01) continue
        if (off + 2 > buf.length) break
        const segLen = buf.readUInt16BE(off)
        if (segLen < 2 || off + segLen > buf.length) break
        if (((m >= 0xc0 && m <= 0xc3) || (m >= 0xc5 && m <= 0xc7) || (m >= 0xc9 && m <= 0xcb) || (m >= 0xcd && m <= 0xcf)) && off + 7 <= buf.length) {
          const height = buf.readUInt16BE(off + 3), width = buf.readUInt16BE(off + 5)
          if (width > 0 && height > 0) return { width, height }
        }
        off += segLen
      }
    }
  } catch { /* ignore */ }
  return null
}

export async function tryProbeImageSize(imgPath: string, fallbackHeader = false): Promise<{ width: number; height: number } | null> {
  try {
    const { stdout } = await runExecFile(resolveBin('ffprobe'), ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height', '-of', 'csv=p=0:s=x', imgPath], { timeout: 10_000 })
    const [w, h] = stdout.trim().split('x').map((s) => Number.parseInt(s || '', 10))
    if (Number.isFinite(w) && w > 0 && Number.isFinite(h) && h > 0) return { width: w, height: h }
  } catch { /* fallback below */ }
  return fallbackHeader ? parsePngOrJpegHeaderSize(imgPath) : null
}

export const probeImageSize = async (imgPath: string, fallback = { width: 1536, height: 864 }, fallbackHeader = false) =>
  (await tryProbeImageSize(imgPath, fallbackHeader)) ?? fallback

export function pickClosestGflowAspect(width: number, height: number): GflowAspect {
  const r = width / Math.max(1, height)
  const opts: Array<[GflowAspect, number]> = [['16:9', 16 / 9], ['4:3', 4 / 3], ['1:1', 1], ['3:4', 3 / 4], ['9:16', 9 / 16]]
  return opts.reduce((best, cur) => (Math.abs(r - cur[1]) < Math.abs(r - best[1]) ? cur : best))[0]
}

export function computeMagpiePadLayout(origWidth: number, origHeight: number): MagpiePadLayout {
  const aspect = origWidth / Math.max(1, origHeight)
  const targetW = aspect > 1.15 ? 1536 : 1024, targetH = aspect < 0.85 ? 1536 : 1024
  if (Math.abs(aspect - targetW / targetH) <= 0.03) return { targetW, targetH, fitW: origWidth, fitH: origHeight, padX: 0, padY: 0, needsPad: false }
  const scale = Math.min(targetW / Math.max(1, origWidth), targetH / Math.max(1, origHeight))
  const fitW = Math.max(1, Math.min(targetW, Math.round(origWidth * scale)))
  const fitH = Math.max(1, Math.min(targetH, Math.round(origHeight * scale)))
  return { targetW, targetH, fitW, fitH, padX: Math.floor((targetW - fitW) / 2), padY: Math.floor((targetH - fitH) / 2), needsPad: true }
}

export async function postMagpieImageEdit(params: {
  endpoint: string; form: FormData; layout: MagpiePadLayout; origW: number; origH: number
  outAiPath: string; paddedTempPath: string; failLabel: string; fallbackHeaderProbe?: boolean
}): Promise<string> {
  const url = new URL(params.endpoint)
  url.pathname = `${url.pathname.replace(/\/+$/, '')}/images/edits`
  const res = await fetch(url, {
    method: 'POST', body: params.form, signal: AbortSignal.timeout(180_000),
    headers: { Authorization: 'Bearer magpie', 'x-openai-actor-authorization': 'magpie' }
  })
  let payload: { error?: { message?: unknown }; data?: Array<{ b64_json?: unknown; url?: unknown }> } | null = null
  try { payload = JSON.parse(await res.text()) } catch { throw new Error(`Magpie /images/edits 返回非 JSON 响应 (HTTP ${res.status})`) }
  if (!res.ok || payload?.error || !Array.isArray(payload?.data) || payload.data.length === 0) {
    const detail = typeof payload?.error?.message === 'string' ? payload.error.message : ''
    throw new Error(`${params.failLabel} (HTTP ${res.status})${detail ? `: ${detail}` : ''}`)
  }

  const downloadedPath = params.layout.needsPad ? params.paddedTempPath : params.outAiPath
  const entry = payload.data[0]
  if (typeof entry?.b64_json === 'string' && entry.b64_json.trim()) {
    const decoded = Buffer.from(entry.b64_json.trim(), 'base64')
    if (decoded.length === 0) throw new Error('Magpie 返回了空的 Base64 图像数据')
    writeFileSync(downloadedPath, decoded)
  } else if (typeof entry?.url === 'string' && /^https?:\/\//i.test(entry.url)) {
    const imgRes = await fetch(entry.url, { signal: AbortSignal.timeout(60_000) })
    if (!imgRes.ok) throw new Error(`下载 Magpie 图像失败 (HTTP ${imgRes.status})`)
    const ct = (imgRes.headers.get('content-type') || '').trim().toLowerCase()
    if (ct && !ct.startsWith('image/')) throw new Error(`Magpie 图像地址返回了非图片内容 (${ct})`)
    const arr = new Uint8Array(await imgRes.arrayBuffer())
    if (arr.byteLength === 0) throw new Error('Magpie 图像地址返回了空文件')
    const head = Buffer.from(arr.subarray(0, 64)).toString('utf8').trimStart().toLowerCase()
    if (head.startsWith('<!doctype') || head.startsWith('<html') || head.startsWith('{')) throw new Error('Magpie 图像地址返回了非图片文本内容（疑似错误页）')
    writeFileSync(downloadedPath, arr)
  } else {
    throw new Error('Magpie 返回了空的图像载荷')
  }

  if (params.layout.needsPad) {
    const { targetW, targetH, fitW, fitH, padX, padY } = params.layout
    const ret = (await tryProbeImageSize(downloadedPath, params.fallbackHeaderProbe)) ?? { width: targetW, height: targetH }
    const cropW = Math.max(1, Math.min(ret.width, Math.round((ret.width * fitW) / targetW)))
    const cropH = Math.max(1, Math.min(ret.height, Math.round((ret.height * fitH) / targetH)))
    const cropX = Math.max(0, Math.min(ret.width - cropW, Math.round((ret.width * padX) / targetW)))
    const cropY = Math.max(0, Math.min(ret.height - cropH, Math.round((ret.height * padY) / targetH)))
    await runExecFile(resolveBin('ffmpeg'), ['-y', '-i', downloadedPath, '-vf', `crop=${cropW}:${cropH}:${cropX}:${cropY},scale=${params.origW}:${params.origH}:flags=lanczos`, '-frames:v', '1', params.outAiPath], { timeout: 45_000 })
  }
  return params.outAiPath
}

export function resolveGflowParsedImage(stdout: string): string | null {
  const parsed = parseJsonLoose(stdout)
  const imgs = Array.isArray(parsed.images) ? (parsed.images as Array<Record<string, unknown>>) : []
  return [
    typeof imgs[0]?.local_path === 'string' ? imgs[0].local_path : '',
    typeof parsed.local_path === 'string' ? parsed.local_path : '',
    Array.isArray(parsed.files) && typeof parsed.files[0] === 'string' ? parsed.files[0] : ''
  ].find((p) => p && existsSync(p)) || null
}

export function ensureVideoInsideProject(videoPath: string, projectDir: string, fallbackOut: string): string {
  const allowedRoot = resolve(projectDir, 'videos'), resolved = resolve(videoPath)
  if (resolved === allowedRoot || resolved.startsWith(`${allowedRoot}${sep}`)) return videoPath
  copyFileSync(resolved, fallbackOut)
  return fallbackOut
}

export const isExistingFile = (p: string | undefined): boolean => Boolean(p && existsSync(p) && statSync(p).isFile())
