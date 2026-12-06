/**
 * Isomorphic (Browser + Node) zero-dependency raster image Data URL validator.
 * Eliminates recurring ad-hoc `atob`-only / uncapped / blacklist-only validation bugs (Ablation F2/F3):
 * - Enforces pre-decode base64 byte cap (default 20 MiB)
 * - Strictly allowlists declared MIME: image/png | image/jpeg | image/webp | image/gif (blocks SVG & unknown MIMEs)
 * - Decodes ONLY the first 16 bytes via pure-JS RFC 4648 base64 decoder (zero full-buffer allocation, works in browser & Node)
 * - Verifies true binary magic signature matches a raster format
 */

export type RasterDataUrlMime = 'image/png' | 'image/jpeg' | 'image/webp' | 'image/gif'

const ALLOWED_MIMES = new Set<string>(['image/png', 'image/jpeg', 'image/jpg', 'image/webp', 'image/gif'])
const B64_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'
const B64_LOOKUP = new Int8Array(128).fill(-1)
for (let i = 0; i < B64_ALPHABET.length; i++) B64_LOOKUP[B64_ALPHABET.charCodeAt(i)] = i

export function decodeBase64Prefix(b64Clean: string, maxDecodedBytes = 16): Uint8Array | null {
  if (!b64Clean || b64Clean.length % 4 !== 0) return null
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(b64Clean)) return null
  const out: number[] = []
  const charLimit = Math.min(b64Clean.length, Math.ceil(maxDecodedBytes / 3) * 4)
  for (let i = 0; i < charLimit; i += 4) {
    const c0 = b64Clean.charCodeAt(i), c1 = b64Clean.charCodeAt(i + 1)
    const c2 = b64Clean.charCodeAt(i + 2), c3 = b64Clean.charCodeAt(i + 3)
    const v0 = c0 < 128 ? B64_LOOKUP[c0] : -1
    const v1 = c1 < 128 ? B64_LOOKUP[c1] : -1
    const v2 = c2 === 61 ? -2 : c2 < 128 ? B64_LOOKUP[c2] : -1
    const v3 = c3 === 61 ? -2 : c3 < 128 ? B64_LOOKUP[c3] : -1
    if (v0 < 0 || v1 < 0 || v2 === -1 || v3 === -1) return null
    out.push((v0 << 2) | (v1 >> 4))
    if (v2 >= 0) out.push(((v1 & 0x0f) << 4) | (v2 >> 2))
    if (v3 >= 0) out.push(((v2 & 0x03) << 6) | v3)
    if (out.length >= maxDecodedBytes) break
  }
  return Uint8Array.from(out.slice(0, maxDecodedBytes))
}

export function detectRasterMagicBytes(bytes: Uint8Array): RasterDataUrlMime | null {
  if (bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47 && bytes[4] === 0x0d && bytes[5] === 0x0a && bytes[6] === 0x1a && bytes[7] === 0x0a) return 'image/png'
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg'
  if (bytes.length >= 6 && bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x38 && (bytes[4] === 0x37 || bytes[4] === 0x39) && bytes[5] === 0x61) return 'image/gif'
  if (bytes.length >= 12 && bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 && bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50) return 'image/webp'
  return null
}

export function validateRasterImageDataUrl(
  raw: unknown,
  maxBytes = 20 * 1024 * 1024
): { ok: true; mime: RasterDataUrlMime } | { ok: false; reason: string } {
  if (typeof raw !== 'string') return { ok: false, reason: '图片必须为字符串 Data URL' }
  const trimmed = raw.trim()
  if (!trimmed) return { ok: false, reason: '图片 Data URL 为空' }
  const headerIdx = trimmed.indexOf(',')
  if (headerIdx <= 0) return { ok: false, reason: '缺少 Data URL 分隔符' }
  const header = trimmed.slice(0, headerIdx).toLowerCase()
  const hm = /^data:(image\/[a-z0-9.+-]+);base64$/.exec(header)
  if (!hm || !ALLOWED_MIMES.has(hm[1])) return { ok: false, reason: '仅允许 PNG/JPEG/WebP/GIF Base64 光栅图（禁止 SVG）' }
  const b64Raw = trimmed.slice(headerIdx + 1)
  // Pre-decode size cap before whitespace normalization to prevent OOM/ReDoS
  if (b64Raw.length > Math.ceil(maxBytes * 1.45)) return { ok: false, reason: `图片体积超出上限 (${Math.round(maxBytes / 1048576)}MB)` }
  const b64Clean = b64Raw.replace(/\s+/g, '')
  const estBytes = Math.floor((b64Clean.length * 3) / 4) - (b64Clean.endsWith('==') ? 2 : b64Clean.endsWith('=') ? 1 : 0)
  if (estBytes <= 0 || estBytes > maxBytes) return { ok: false, reason: '图片体积无效或超出上限' }
  const prefix = decodeBase64Prefix(b64Clean, 16)
  if (!prefix) return { ok: false, reason: 'Base64 编码损坏' }
  const magic = detectRasterMagicBytes(prefix)
  if (!magic) return { ok: false, reason: '文件头非有效 PNG/JPEG/WebP/GIF 光栅图像' }
  return { ok: true, mime: magic }
}
