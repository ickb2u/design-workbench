import { spawnSync } from 'node:child_process'
import { promises as dns } from 'node:dns'
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { isIP } from 'node:net'
import { tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'

export type DetectedImageMime = 'image/png' | 'image/jpeg' | 'image/webp' | 'image/gif' | 'image/svg+xml'

const DEFAULT_MAX_IMAGE_BYTES = 20 * 1024 * 1024
const MAX_REDIRECT_HOPS = 5
const FETCH_TIMEOUT_MS = 20_000
const USER_AGENT = 'design-workbench/1.0 (https://github.com/ickb2u/design-workbench)'

/**
 * 严格按文件头 Magic Bytes 校验图片格式，绝不轻信扩展名或 HTTP Content-Type
 * 对纯文本、HTML、损坏字节或其他非图片文件一律返回 null
 */
export function detectImageMimeFromMagic(buf: Buffer | Uint8Array): DetectedImageMime | null {
  if (!buf || buf.length === 0) return null
  const b = Buffer.isBuffer(buf) ? buf : Buffer.from(buf.buffer, buf.byteOffset, buf.byteLength)

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    b.length >= 8 &&
    b[0] === 0x89 &&
    b[1] === 0x50 &&
    b[2] === 0x4e &&
    b[3] === 0x47 &&
    b[4] === 0x0d &&
    b[5] === 0x0a &&
    b[6] === 0x1a &&
    b[7] === 0x0a
  ) {
    return 'image/png'
  }

  // JPEG: FF D8 FF
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) {
    return 'image/jpeg'
  }

  // WebP: RIFF....WEBP
  if (
    b.length >= 12 &&
    b[0] === 0x52 &&
    b[1] === 0x49 &&
    b[2] === 0x46 &&
    b[3] === 0x46 &&
    b[8] === 0x57 &&
    b[9] === 0x45 &&
    b[10] === 0x42 &&
    b[11] === 0x50
  ) {
    return 'image/webp'
  }

  // GIF: GIF87a / GIF89a
  if (
    b.length >= 6 &&
    b[0] === 0x47 &&
    b[1] === 0x49 &&
    b[2] === 0x46 &&
    b[3] === 0x38 &&
    (b[4] === 0x37 || b[4] === 0x39) &&
    b[5] === 0x61
  ) {
    return 'image/gif'
  }

  // SVG: trimmed UTF-8 starting with <svg or <?xml containing <svg
  const prefix = b.subarray(0, Math.min(b.length, 1024))
  if (!prefix.includes(0)) {
    const head = prefix.toString('utf-8').replace(/^\uFEFF/, '').trimStart().toLowerCase()
    if (/^<svg(?:[\s/>]|$)/.test(head) || (head.startsWith('<?xml') && /<svg[\s/>]/.test(head))) {
      return 'image/svg+xml'
    }
  }

  return null
}

function parseIpv4Octets(ip: string): [number, number, number, number] | null {
  const parts = ip.split('.')
  if (parts.length !== 4) return null
  const out: number[] = []
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null
    const n = Number.parseInt(part, 10)
    if (!Number.isInteger(n) || n < 0 || n > 255) return null
    out.push(n)
  }
  return [out[0], out[1], out[2], out[3]]
}

function isBlockedIpv4(ip: string): boolean {
  const octets = parseIpv4Octets(ip)
  if (!octets) return true
  const [a, b, c] = octets
  if (a === 0) return true // 0.0.0.0/8
  if (a === 10) return true // 10.0.0.0/8 RFC1918
  if (a === 100 && b >= 64 && b <= 127) return true // 100.64.0.0/10 CGNAT
  if (a === 127) return true // 127.0.0.0/8 loopback
  if (a === 169 && b === 254) return true // 169.254.0.0/16 link-local / cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return true // 172.16.0.0/12 RFC1918
  if (a === 192 && b === 0 && (c === 0 || c === 2)) return true // IETF / TEST-NET-1
  if (a === 192 && b === 168) return true // 192.168.0.0/16 RFC1918
  if (a === 198 && (b === 18 || b === 19)) return true // benchmark
  if (a === 198 && b === 51 && c === 100) return true // TEST-NET-2
  if (a === 203 && b === 0 && c === 113) return true // TEST-NET-3
  if (a >= 224) return true // multicast / reserved / broadcast
  return false
}

function parseIpv6ToGroups(ip: string): number[] | null {
  let work = ip
  let embeddedIpv4Groups: [number, number] | null = null
  const lastColon = work.lastIndexOf(':')
  if (lastColon >= 0 && work.slice(lastColon + 1).includes('.')) {
    const octets = parseIpv4Octets(work.slice(lastColon + 1))
    if (!octets) return null
    embeddedIpv4Groups = [(octets[0] << 8) | octets[1], (octets[2] << 8) | octets[3]]
    work = work.slice(0, lastColon)
    if (work.endsWith(':')) {
      work += ':'
    }
  }

  const targetCount = embeddedIpv4Groups ? 6 : 8
  const doubleColonIdx = work.indexOf('::')
  if (doubleColonIdx !== -1) {
    if (work.indexOf('::', doubleColonIdx + 2) !== -1) return null
    const leftRaw = work.slice(0, doubleColonIdx)
    const rightRaw = work.slice(doubleColonIdx + 2)
    const leftParts = leftRaw ? leftRaw.split(':') : []
    const rightParts = rightRaw ? rightRaw.split(':') : []
    const missing = targetCount - leftParts.length - rightParts.length
    if (missing < 0) return null
    const allParts = [...leftParts, ...Array<string>(missing).fill('0'), ...rightParts]
    const groups: number[] = []
    for (const p of allParts) {
      if (!/^[0-9a-f]{1,4}$/i.test(p)) return null
      groups.push(Number.parseInt(p, 16))
    }
    return embeddedIpv4Groups ? [...groups, ...embeddedIpv4Groups] : groups
  }

  const parts = work.split(':')
  if (parts.length !== targetCount) return null
  const groups: number[] = []
  for (const p of parts) {
    if (!/^[0-9a-f]{1,4}$/i.test(p)) return null
    groups.push(Number.parseInt(p, 16))
  }
  return embeddedIpv4Groups ? [...groups, ...embeddedIpv4Groups] : groups
}

function isBlockedIpv6(rawIp: string): boolean {
  const ip = rawIp.trim().toLowerCase().replace(/^\[|\]$/g, '')
  if (!ip) return true
  if (ip.includes('%')) return true // zone ID
  if (ip.startsWith(':')) return true // ::, ::1, ::ffff:*, IPv4-mapped like ::ffff:7f00:1

  const groups = parseIpv6ToGroups(ip)
  if (!groups || groups.length !== 8) return true

  // Unspecified (::) and loopback (::1)
  const leadingSixZero =
    groups[0] === 0 &&
    groups[1] === 0 &&
    groups[2] === 0 &&
    groups[3] === 0 &&
    groups[4] === 0 &&
    groups[5] === 0
  if (leadingSixZero) {
    return true // covers ::, ::1, IPv4-compatible ::a.b.c.d
  }

  // IPv4-mapped IPv6 (0:0:0:0:0:ffff:*)
  if (
    groups[0] === 0 &&
    groups[1] === 0 &&
    groups[2] === 0 &&
    groups[3] === 0 &&
    groups[4] === 0 &&
    groups[5] === 0xffff
  ) {
    return true
  }

  // ULA fc00::/7 (fc00..fdff)
  if ((groups[0] & 0xfe00) === 0xfc00) return true
  // Link-local fe80::/10 (fe80..febf)
  if ((groups[0] & 0xffc0) === 0xfe80) return true
  // Deprecated site-local fec0::/10
  if ((groups[0] & 0xffc0) === 0xfec0) return true
  // Multicast ff00::/8
  if ((groups[0] & 0xff00) === 0xff00) return true
  // Documentation 2001:db8::/32
  if (groups[0] === 0x2001 && groups[1] === 0x0db8) return true
  // NAT64 well-known 64:ff9b::/96 & local-use 64:ff9b:1::/48
  if (groups[0] === 0x0064 && groups[1] === 0xff9b) {
    if (groups[2] === 0x0001) return true
    const ipv4 = `${groups[6] >> 8}.${groups[6] & 0xff}.${groups[7] >> 8}.${groups[7] & 0xff}`
    if (isBlockedIpv4(ipv4)) return true
  }
  // 6to4 2002::/16 carrying embedded IPv4
  if (groups[0] === 0x2002) {
    const ipv4 = `${groups[1] >> 8}.${groups[1] & 0xff}.${groups[2] >> 8}.${groups[2] & 0xff}`
    if (isBlockedIpv4(ipv4)) return true
  }

  return false
}

/**
 * 校验公网 HTTPS 图片地址，防 SSRF（含 IPv4/IPv6 内网、环回、IPv4-mapped IPv6、元数据段及 DNS 重绑定/私网解析）
 */
export async function assertSafePublicHttpsUrl(rawUrl: string): Promise<URL> {
  if (typeof rawUrl !== 'string' || !rawUrl.trim()) {
    throw new Error('无效的远程图片地址')
  }
  let parsed: URL
  try {
    parsed = new URL(rawUrl.trim())
  } catch {
    throw new Error(`无效的远程图片地址：${rawUrl.slice(0, 80)}`)
  }

  if (parsed.protocol !== 'https:') {
    throw new Error('远程图片仅支持 HTTPS 地址')
  }
  if (parsed.username || parsed.password) {
    throw new Error('拒绝包含认证信息的远程图片地址')
  }
  if (parsed.port && parsed.port !== '443') {
    throw new Error(`拒绝访问非标准端口的远程图片地址：${parsed.port}`)
  }

  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '')
  if (!host || host.includes('%')) {
    throw new Error('无效的远程图片主机名')
  }

  if (
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal')
  ) {
    throw new Error(`拒绝访问本地或内网图片地址：${host}`)
  }

  const ipVersion = isIP(host)
  if (ipVersion === 4) {
    if (isBlockedIpv4(host)) {
      throw new Error(`拒绝访问本地或内网 IPv4 图片地址：${host}`)
    }
    return parsed
  }
  if (ipVersion === 6) {
    if (isBlockedIpv6(host)) {
      throw new Error(`拒绝访问本地或内网 IPv6 图片地址：${host}`)
    }
    return parsed
  }
  if (host.includes(':')) {
    throw new Error(`拒绝访问非法 IPv6 图片地址：${host}`)
  }

  let records: Array<{ address: string; family: number }>
  try {
    records = await dns.lookup(host, { all: true })
  } catch {
    throw new Error(`无法解析远程图片主机名：${host}`)
  }
  if (!Array.isArray(records) || records.length === 0) {
    throw new Error(`远程图片主机名未解析到有效地址：${host}`)
  }

  for (const rec of records) {
    const addr = rec.address
    const ver = isIP(addr)
    if (ver === 4) {
      if (isBlockedIpv4(addr)) {
        throw new Error(`远程图片域名解析到内网或保留 IPv4 地址，已拒绝访问：${host}`)
      }
    } else if (ver === 6) {
      if (isBlockedIpv6(addr)) {
        throw new Error(`远程图片域名解析到内网或保留 IPv6 地址，已拒绝访问：${host}`)
      }
    } else {
      throw new Error(`远程图片域名解析到异常地址，已拒绝访问：${host}`)
    }
  }

  return parsed
}

/**
 * 安全拉取公网 HTTPS 图片：
 * - 手动重定向循环（最多 5 跳），每一跳均严格执行 assertSafePublicHttpsUrl
 * - 校验 HTTP 状态与 Content-Type
 * - 基于 ReadableStream 逐块读取并在缓冲前严格限制 maxBytes（防 OOM）
 * - 使用 Magic Bytes 校验真实图片字节（拦截 HTML/纯文本伪装）
 */
export async function fetchSafePublicHttpsImage(
  rawUrl: string,
  maxBytes = DEFAULT_MAX_IMAGE_BYTES
): Promise<{ bytes: Buffer; mimeType: string }> {
  const limit = Number.isFinite(maxBytes) && maxBytes > 0 ? Math.floor(maxBytes) : DEFAULT_MAX_IMAGE_BYTES
  let currentUrl = (await assertSafePublicHttpsUrl(rawUrl)).toString()
  let resp: Response | null = null

  for (let hop = 0; hop <= MAX_REDIRECT_HOPS; hop++) {
    resp = await fetch(currentUrl, {
      redirect: 'manual',
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      headers: { 'User-Agent': USER_AGENT }
    })

    if (resp.status >= 300 && resp.status < 400) {
      resp.body?.cancel().catch(() => {})
      const location = resp.headers.get('location')
      if (!location) {
        throw new Error(`远程图片重定向缺少目标地址 (HTTP ${resp.status})`)
      }
      if (hop === MAX_REDIRECT_HOPS) {
        throw new Error('远程图片重定向次数过多')
      }
      const nextUrl = new URL(location, currentUrl).toString()
      currentUrl = (await assertSafePublicHttpsUrl(nextUrl)).toString()
      continue
    }
    break
  }

  if (!resp) {
    throw new Error('下载远程图片失败')
  }
  if (resp.url) {
    await assertSafePublicHttpsUrl(resp.url)
  }
  if (!resp.ok) {
    resp.body?.cancel().catch(() => {})
    throw new Error(`下载远程图片失败 (HTTP ${resp.status})`)
  }

  const rawCt = (resp.headers.get('content-type') || '').split(';')[0].trim().toLowerCase()
  if (rawCt && !rawCt.startsWith('image/') && rawCt !== 'application/octet-stream') {
    resp.body?.cancel().catch(() => {})
    throw new Error(`远程地址返回了非图片内容 (${rawCt})`)
  }

  const clHeader = resp.headers.get('content-length')
  if (clHeader) {
    const declared = Number.parseInt(clHeader, 10)
    if (Number.isFinite(declared) && declared > limit) {
      resp.body?.cancel().catch(() => {})
      throw new Error(`远程图片体积超过 ${Math.max(1, Math.round(limit / (1024 * 1024)))} MB 上限`)
    }
  }

  let bytes: Buffer
  if (resp.body && typeof resp.body.getReader === 'function') {
    const reader = resp.body.getReader()
    const chunks: Buffer[] = []
    let total = 0
    try {
      while (true) {
        const { done, value } = await reader.read()
        if (done) break
        if (value && value.byteLength > 0) {
          total += value.byteLength
          if (total > limit) {
            await reader.cancel().catch(() => {})
            throw new Error(`远程图片体积超过 ${Math.max(1, Math.round(limit / (1024 * 1024)))} MB 上限`)
          }
          chunks.push(Buffer.from(value.buffer, value.byteOffset, value.byteLength))
        }
      }
    } finally {
      reader.releaseLock()
    }
    bytes = Buffer.concat(chunks, total)
  } else {
    const arr = Buffer.from(await resp.arrayBuffer())
    if (arr.length > limit) {
      throw new Error(`远程图片体积超过 ${Math.max(1, Math.round(limit / (1024 * 1024)))} MB 上限`)
    }
    bytes = arr
  }

  if (bytes.length === 0) {
    throw new Error('远程图片返回内容为空')
  }

  const detectedMime = detectImageMimeFromMagic(bytes)
  if (!detectedMime) {
    throw new Error('远程返回内容不是有效的图片格式，已拦截')
  }

  return { bytes, mimeType: detectedMime }
}

function findFfmpegBinary(): string | null {
  const binName = process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg'
  const pathDirs = (process.env.PATH || '').split(delimiter).filter(Boolean)
  const candidates = [
    ...pathDirs.map((dir) => join(dir, binName)),
    '/opt/homebrew/bin/ffmpeg',
    '/usr/local/bin/ffmpeg',
    '/usr/bin/ffmpeg'
  ]
  for (const p of candidates) {
    try {
      if (existsSync(p) && statSync(p).isFile()) return p
    } catch {
      // ignore inaccessible candidate
    }
  }
  return null
}

/**
 * 当 Electron nativeImage 无法解码 WebP 时，使用本地 FFmpeg 将 WebP 缓冲无损转码为标准 PNG 字节
 */
export function transcodeWebpToPngViaFfmpeg(webpBytes: Buffer): Buffer | null {
  if (!webpBytes || webpBytes.length < 12) return null
  if (detectImageMimeFromMagic(webpBytes) !== 'image/webp') return null

  const ffmpegBin = findFfmpegBinary()
  if (!ffmpegBin) return null

  let tmpDir: string | null = null
  try {
    tmpDir = mkdtempSync(join(tmpdir(), 'dw-webp-'))
    const inputPath = join(tmpDir, 'input.webp')
    const outputPath = join(tmpDir, 'output.png')
    writeFileSync(inputPath, webpBytes)

    const result = spawnSync(
      ffmpegBin,
      ['-y', '-v', 'error', '-i', inputPath, '-frames:v', '1', '-f', 'image2', '-c:v', 'png', outputPath],
      { timeout: 15_000, stdio: 'ignore' }
    )
    if (result.error || result.status !== 0 || !existsSync(outputPath)) {
      return null
    }
    const pngBytes = readFileSync(outputPath)
    if (detectImageMimeFromMagic(pngBytes) !== 'image/png') {
      return null
    }
    return pngBytes
  } catch {
    return null
  } finally {
    if (tmpDir) {
      try {
        rmSync(tmpDir, { recursive: true, force: true })
      } catch {
        // best-effort temp dir cleanup
      }
    }
  }
}
