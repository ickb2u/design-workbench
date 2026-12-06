import { spawnSync } from 'node:child_process'
import { promises as dns } from 'node:dns'
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import type { IncomingMessage } from 'node:http'
import https from 'node:https'
import { isIP, type LookupFunction } from 'node:net'
import { tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'

export type RasterImageMime = 'image/png' | 'image/jpeg' | 'image/webp' | 'image/gif'
export type DetectedImageMime = RasterImageMime | 'image/svg+xml'

/** 仅允许安全光栅图片格式（PNG / JPEG / WebP / GIF），严格排除可能携带脚本的 image/svg+xml */
export function isRasterImageMime(mime: string | null | undefined): mime is RasterImageMime {
  return mime === 'image/png' || mime === 'image/jpeg' || mime === 'image/webp' || mime === 'image/gif'
}

const DEFAULT_MAX_IMAGE_BYTES = 20 * 1024 * 1024
const MAX_REDIRECT_HOPS = 5
const FETCH_TIMEOUT_MS = 20_000
const USER_AGENT = 'design-workbench/1.0 (https://github.com/ickb2u/design-workbench)'
const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])

/** 严格按文件头 Magic Bytes 校验图片格式 */
export function detectImageMimeFromMagic(buf: Buffer | Uint8Array): DetectedImageMime | null {
  if (!buf || buf.length === 0) return null
  const b = Buffer.isBuffer(buf) ? buf : Buffer.from(buf.buffer, buf.byteOffset, buf.byteLength)
  if (b.length >= 8 && b.subarray(0, 8).equals(PNG_MAGIC)) return 'image/png'
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg'
  if (b.length >= 12 && b.toString('ascii', 0, 4) === 'RIFF' && b.toString('ascii', 8, 12) === 'WEBP') return 'image/webp'
  if (b.length >= 6 && (b.toString('ascii', 0, 6) === 'GIF87a' || b.toString('ascii', 0, 6) === 'GIF89a')) return 'image/gif'
  const prefix = b.subarray(0, Math.min(b.length, 1024))
  if (!prefix.includes(0)) {
    const head = prefix.toString('utf-8').replace(/^\uFEFF/, '').trimStart().toLowerCase()
    if (/^<svg(?:[\s/>]|$)/.test(head) || (head.startsWith('<?xml') && /<svg[\s/>]/.test(head))) return 'image/svg+xml'
  }
  return null
}

function parseIpv4Octets(ip: string): [number, number, number, number] | null {
  const parts = ip.split('.')
  if (parts.length !== 4) return null
  const out: number[] = []
  for (const p of parts) {
    if (!/^\d{1,3}$/.test(p)) return null
    const n = Number.parseInt(p, 10)
    if (!Number.isInteger(n) || n < 0 || n > 255) return null
    out.push(n)
  }
  return [out[0], out[1], out[2], out[3]]
}

function isBlockedIpv4(ip: string): boolean {
  const octets = parseIpv4Octets(ip)
  if (!octets) return true
  const [a, b, c] = octets
  return (
    a === 0 || a === 10 || a === 127 || a >= 224 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 0 && (c === 0 || c === 2)) ||
    (a === 192 && b === 168) ||
    (a === 198 && (b === 18 || b === 19)) ||
    (a === 198 && b === 51 && c === 100) ||
    (a === 203 && b === 0 && c === 113)
  )
}

function parseIpv6ToGroups(ip: string): number[] | null {
  let work = ip
  let embedded: [number, number] | null = null
  const lastColon = work.lastIndexOf(':')
  if (lastColon >= 0 && work.slice(lastColon + 1).includes('.')) {
    const oct = parseIpv4Octets(work.slice(lastColon + 1))
    if (!oct) return null
    embedded = [(oct[0] << 8) | oct[1], (oct[2] << 8) | oct[3]]
    work = work.slice(0, lastColon)
    if (work.endsWith(':')) work += ':'
  }
  const target = embedded ? 6 : 8
  const dc = work.indexOf('::')
  let allParts: string[]
  if (dc !== -1) {
    if (work.indexOf('::', dc + 2) !== -1) return null
    const left = work.slice(0, dc) ? work.slice(0, dc).split(':') : []
    const right = work.slice(dc + 2) ? work.slice(dc + 2).split(':') : []
    const missing = target - left.length - right.length
    if (missing < 0) return null
    allParts = [...left, ...Array<string>(missing).fill('0'), ...right]
  } else {
    allParts = work.split(':')
    if (allParts.length !== target) return null
  }
  const groups: number[] = []
  for (const p of allParts) {
    if (!/^[0-9a-f]{1,4}$/i.test(p)) return null
    groups.push(Number.parseInt(p, 16))
  }
  return embedded ? [...groups, ...embedded] : groups
}

function isBlockedIpv6(rawIp: string): boolean {
  const ip = rawIp.trim().toLowerCase().replace(/^\[|\]$/g, '')
  if (!ip || ip.includes('%') || ip.startsWith(':')) return true
  const g = parseIpv6ToGroups(ip)
  if (!g || g.length !== 8) return true
  const z4 = g[0] === 0 && g[1] === 0 && g[2] === 0 && g[3] === 0
  // ::, ::1, IPv4-compatible, IPv4-mapped (::ffff:*), IPv4-translated (::ffff:0:0/96)
  if (z4 && ((g[4] === 0 && (g[5] === 0 || g[5] === 0xffff)) || (g[4] === 0xffff && g[5] === 0))) return true
  // ULA fc00::/7, link-local fe80::/10, site-local fec0::/10, multicast ff00::/8
  if ((g[0] & 0xfe00) === 0xfc00 || (g[0] & 0xffc0) === 0xfe80 || (g[0] & 0xffc0) === 0xfec0 || (g[0] & 0xff00) === 0xff00) return true
  // Teredo 2001:0000::/32, Documentation 2001:db8::/32, ISATAP (::0000:5efe / ::0200:5efe)
  if (g[0] === 0x2001 && (g[1] === 0x0000 || g[1] === 0x0db8)) return true
  if ((g[4] === 0x0000 || g[4] === 0x0200) && g[5] === 0x5efe) return true
  // NAT64 64:ff9b::/96 & 64:ff9b:1::/48
  if (g[0] === 0x0064 && g[1] === 0xff9b) {
    if (g[2] === 0x0001 || isBlockedIpv4(`${g[6] >> 8}.${g[6] & 0xff}.${g[7] >> 8}.${g[7] & 0xff}`)) return true
  }
  // 6to4 2002::/16 embedded IPv4
  if (g[0] === 0x2002 && isBlockedIpv4(`${g[1] >> 8}.${g[1] & 0xff}.${g[2] >> 8}.${g[2] & 0xff}`)) return true
  return false
}

interface ResolvedSafeHttpsTarget { url: URL; hostname: string; address: string; family: 4 | 6 }

async function resolveSafePublicHttpsTarget(rawUrl: string): Promise<ResolvedSafeHttpsTarget> {
  if (typeof rawUrl !== 'string' || !rawUrl.trim()) throw new Error('无效的远程图片地址')
  let parsed: URL
  try { parsed = new URL(rawUrl.trim()) } catch { throw new Error(`无效的远程图片地址：${rawUrl.slice(0, 80)}`) }
  if (parsed.protocol !== 'https:') throw new Error('远程图片仅支持 HTTPS 地址')
  if (parsed.username || parsed.password) throw new Error('拒绝包含认证信息的远程图片地址')
  if (parsed.port && parsed.port !== '443') throw new Error(`拒绝访问非标准端口的远程图片地址：${parsed.port}`)

  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '').replace(/\.+$/, '')
  if (!host || host.includes('%')) throw new Error('无效的远程图片主机名')
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.internal')) {
    throw new Error(`拒绝访问本地或内网图片地址：${host}`)
  }

  const ver = isIP(host)
  if (ver === 4) {
    if (isBlockedIpv4(host)) throw new Error(`拒绝访问本地或内网 IPv4 图片地址：${host}`)
    return { url: parsed, hostname: host, address: host, family: 4 }
  }
  if (ver === 6) {
    if (isBlockedIpv6(host)) throw new Error(`拒绝访问本地或内网 IPv6 图片地址：${host}`)
    return { url: parsed, hostname: host, address: host, family: 6 }
  }
  if (host.includes(':')) throw new Error(`拒绝访问非法 IPv6 图片地址：${host}`)

  let records: Array<{ address: string; family: number }>
  try { records = await dns.lookup(host, { all: true }) } catch { throw new Error(`无法解析远程图片主机名：${host}`) }
  if (!Array.isArray(records) || records.length === 0) throw new Error(`远程图片主机名未解析到有效地址：${host}`)

  let chosen: { address: string; family: 4 | 6 } | null = null
  for (const { address } of records) {
    const v = isIP(address)
    if (v === 4) {
      if (isBlockedIpv4(address)) throw new Error(`远程图片域名解析到内网或保留 IPv4 地址，已拒绝访问：${host}`)
      chosen ??= { address, family: 4 }
    } else if (v === 6) {
      if (isBlockedIpv6(address)) throw new Error(`远程图片域名解析到内网或保留 IPv6 地址，已拒绝访问：${host}`)
      chosen ??= { address, family: 6 }
    } else {
      throw new Error(`远程图片域名解析到异常地址，已拒绝访问：${host}`)
    }
  }
  if (!chosen) throw new Error(`远程图片主机名未解析到有效地址：${host}`)
  return { url: parsed, hostname: host, address: chosen.address, family: chosen.family }
}

/** 校验公网 HTTPS 图片地址，防 SSRF（含 IPv4/IPv6 内网、Teredo/ISATAP、多点域名及 DNS 重绑定） */
export async function assertSafePublicHttpsUrl(rawUrl: string): Promise<URL> {
  return (await resolveSafePublicHttpsTarget(rawUrl)).url
}

type PinnedHttpsResponse = { kind: 'redirect'; status: number; location: string } | { kind: 'ok'; bytes: Buffer }

function requestPinnedHttps(target: ResolvedSafeHttpsTarget, limit: number, timeoutMs: number): Promise<PinnedHttpsResponse> {
  return new Promise((resolve, reject) => {
    let settled = false
    const done = (fn: () => void) => { if (!settled) { settled = true; clearTimeout(timer); fn() } }
    const finishResolve = (v: PinnedHttpsResponse) => done(() => resolve(v))
    const finishReject = (e: Error) => done(() => reject(e))
    const abortRes = (res: IncomingMessage, msg: string) => { res.resume(); res.destroy(); finishReject(new Error(msg)) }

    const pinnedLookup: LookupFunction = (_hostname, options, callback) => {
      if (typeof options === 'function') {
        ;(options as (err: NodeJS.ErrnoException | null, address: string, family: number) => void)(null, target.address, target.family)
        return
      }
      if (options?.all) {
        ;(callback as unknown as (err: NodeJS.ErrnoException | null, addrs: Array<{ address: string; family: number }>) => void)(
          null, [{ address: target.address, family: target.family }]
        )
        return
      }
      callback(null, target.address, target.family)
    }

    const req = https.request({
      protocol: 'https:', hostname: target.hostname, port: 443,
      path: `${target.url.pathname}${target.url.search}`, method: 'GET',
      agent: false, lookup: pinnedLookup,
      servername: isIP(target.hostname) !== 0 ? undefined : target.hostname,
      headers: { 'User-Agent': USER_AGENT, Host: target.url.host }
    }, (res: IncomingMessage) => {
      const status = res.statusCode ?? 0
      const headerStr = (h: string | string[] | undefined) => (Array.isArray(h) ? h[0] : h || '')
      if (status >= 300 && status < 400) {
        const location = headerStr(res.headers.location)
        res.resume(); res.destroy()
        return finishResolve({ kind: 'redirect', status, location })
      }
      if (status < 200 || status >= 300) return abortRes(res, `下载远程图片失败 (HTTP ${status})`)

      const ct = headerStr(res.headers['content-type']).split(';')[0].trim().toLowerCase()
      if (ct === 'image/svg+xml') return abortRes(res, '远程地址返回了 SVG 矢量图，出于安全策略仅允许光栅图片 (PNG/JPEG/WebP/GIF)')
      if (ct && !ct.startsWith('image/') && ct !== 'application/octet-stream') return abortRes(res, `远程地址返回了非图片内容 (${ct})`)

      const limitMb = Math.max(1, Math.round(limit / (1024 * 1024)))
      const cl = Number.parseInt(headerStr(res.headers['content-length']), 10)
      if (Number.isFinite(cl) && cl > limit) return abortRes(res, `远程图片体积超过 ${limitMb} MB 上限`)

      const chunks: Buffer[] = []
      let total = 0
      res.on('data', (chunk: Buffer | string) => {
        if (settled) return
        const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
        if (buf.byteLength === 0) return
        total += buf.byteLength
        if (total > limit) { res.destroy(); return finishReject(new Error(`远程图片体积超过 ${limitMb} MB 上限`)) }
        chunks.push(buf)
      })
      res.on('error', (err) => finishReject(err instanceof Error ? err : new Error(String(err))))
      res.on('aborted', () => finishReject(new Error('下载远程图片被中断')))
      res.on('end', () => {
        if (!res.complete) return finishReject(new Error('远程图片传输未完整结束'))
        finishResolve({ kind: 'ok', bytes: Buffer.concat(chunks, total) })
      })
    })

    const timer = setTimeout(() => req.destroy(new Error('下载远程图片超时')), Math.max(1000, timeoutMs))
    req.on('error', (err) => finishReject(err instanceof Error ? err : new Error(String(err))))
    req.end()
  })
}

export async function fetchSafePublicHttpsImage(
  rawUrl: string,
  maxBytes = DEFAULT_MAX_IMAGE_BYTES
): Promise<{ bytes: Buffer; mimeType: string }> {
  const limit = Number.isFinite(maxBytes) && maxBytes > 0 ? Math.floor(maxBytes) : DEFAULT_MAX_IMAGE_BYTES
  let target = await resolveSafePublicHttpsTarget(rawUrl)
  const deadline = Date.now() + FETCH_TIMEOUT_MS
  let bytes: Buffer | null = null

  for (let hop = 0; hop <= MAX_REDIRECT_HOPS; hop++) {
    const remaining = deadline - Date.now()
    if (remaining <= 0) throw new Error('下载远程图片超时')
    const result = await requestPinnedHttps(target, limit, remaining)
    if (result.kind === 'redirect') {
      if (!result.location) throw new Error(`远程图片重定向缺少目标地址 (HTTP ${result.status})`)
      if (hop === MAX_REDIRECT_HOPS) throw new Error('远程图片重定向次数过多')
      target = await resolveSafePublicHttpsTarget(new URL(result.location, target.url.toString()).toString())
      continue
    }
    bytes = result.bytes
    break
  }

  if (!bytes || bytes.length === 0) throw new Error('远程图片返回内容为空')
  const detectedMime = detectImageMimeFromMagic(bytes)
  if (!isRasterImageMime(detectedMime)) {
    throw new Error(detectedMime === 'image/svg+xml'
      ? '远程返回内容为 SVG 矢量图，出于安全策略仅允许光栅图片 (PNG/JPEG/WebP/GIF)'
      : '远程返回内容不是有效的光栅图片格式，已拦截')
  }
  return { bytes, mimeType: detectedMime }
}

function findFfmpegBinary(): string | null {
  const bin = process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg'
  const candidates = [...(process.env.PATH || '').split(delimiter).filter(Boolean).map((d) => join(d, bin)), '/opt/homebrew/bin/ffmpeg', '/usr/local/bin/ffmpeg', '/usr/bin/ffmpeg']
  return candidates.find((p) => { try { return existsSync(p) && statSync(p).isFile() } catch { return false } }) ?? null
}

/** 当 Electron nativeImage 无法解码 WebP 时，通过本地 FFmpeg 无损转码为 PNG */
export function transcodeWebpToPngViaFfmpeg(webpBytes: Buffer): Buffer | null {
  if (!webpBytes || webpBytes.length < 12 || detectImageMimeFromMagic(webpBytes) !== 'image/webp') return null
  const ffmpegBin = findFfmpegBinary()
  if (!ffmpegBin) return null
  let tmpDir: string | null = null
  try {
    tmpDir = mkdtempSync(join(tmpdir(), 'dw-webp-'))
    const inputPath = join(tmpDir, 'input.webp'), outputPath = join(tmpDir, 'output.png')
    writeFileSync(inputPath, webpBytes)
    const res = spawnSync(ffmpegBin, ['-y', '-v', 'error', '-i', inputPath, '-frames:v', '1', '-f', 'image2', '-c:v', 'png', outputPath], { timeout: 15_000, stdio: 'ignore' })
    if (res.error || res.status !== 0 || !existsSync(outputPath)) return null
    const pngBytes = readFileSync(outputPath)
    return detectImageMimeFromMagic(pngBytes) === 'image/png' ? pngBytes : null
  } catch {
    return null
  } finally {
    if (tmpDir) { try { rmSync(tmpDir, { recursive: true, force: true }) } catch { /* ignore */ } }
  }
}
