import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { randomBytes } from 'node:crypto'
import type { StudioBrandProfile } from '../../shared/sop/studioToolkitTypes'
import {
  detectImageMimeFromMagic,
  fetchSafePublicHttpsImage,
  isRasterImageMime,
} from '../security/safeHttpsImageFetch'

export interface ResolvedBrandContext {
  studioName: string
  tagline: string
  leadDesigner: string
  contactPhone: string
  wechatId: string
  contactLine: string
  logoDataUrl: string | null
  qrCodeDataUrl: string | null
  defaultTheme: 'obsidian' | 'ivory'
}

export function safeFileName(raw: string, fallback = '造境全案交付'): string {
  const cleaned = String(raw ?? '')
    .replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '_')
    .replace(/\s+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_|_$/g, '')
    .slice(0, 64)
  return cleaned || fallback
}

export function buildExportStamp(): string {
  const ts = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)
  return `${ts}_${randomBytes(2).toString('hex')}`
}

export function escapeHtml(input: unknown): string {
  return String(input ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

export function safeJsonForScript(data: unknown): string {
  return JSON.stringify(data)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029')
}

export function normalizeAreaM2(raw: unknown, fallback = 160): number {
  const n = typeof raw === 'number' ? raw : Number(raw)
  if (!Number.isFinite(n)) return fallback
  if (n <= 0) return 25
  return Math.max(25, Math.min(10000, Math.round(n * 10) / 10))
}

export function sanitizeRasterDataUrl(raw?: string, maxBytes = 20 * 1024 * 1024): string | null {
  if (!raw || typeof raw !== 'string') return null
  const m = /^data:(image\/[a-z0-9.+-]+);base64,([A-Za-z0-9+/=\s]+)$/i.exec(raw.trim())
  if (!m) return null
  const b64 = m[2].replace(/\s+/g, '')
  if (b64.length === 0 || b64.length * 0.75 > maxBytes) return null
  try {
    const buf = Buffer.from(b64, 'base64')
    if (buf.length === 0 || buf.length > maxBytes) return null
    const mime = detectImageMimeFromMagic(buf)
    if (!isRasterImageMime(mime)) return null
    return `data:${mime};base64,${buf.toString('base64')}`
  } catch {
    return null
  }
}

export function readValidatedLocalRaster(filePath: string, maxBytes = 25 * 1024 * 1024): string | null {
  try {
    if (!fs.existsSync(filePath)) return null
    const st = fs.statSync(filePath)
    if (!st.isFile() || st.size <= 0 || st.size > maxBytes) return null
    const buf = fs.readFileSync(filePath)
    const mime = detectImageMimeFromMagic(buf)
    if (!isRasterImageMime(mime)) return null
    return `data:${mime};base64,${buf.toString('base64')}`
  } catch {
    return null
  }
}

export interface ResolveRasterOptions {
  resolveProtocolAsset?: (url: string) => Promise<string | null>
  allowRemoteHttps?: boolean
  maxBytes?: number
}

export async function resolveImageSourceToRasterDataUrl(
  rawUrl: string | undefined,
  opts: ResolveRasterOptions = {}
): Promise<string | null> {
  const src = String(rawUrl ?? '').trim()
  if (!src) return null
  const maxBytes = opts.maxBytes ?? 25 * 1024 * 1024
  if (/^data:/i.test(src)) return sanitizeRasterDataUrl(src, maxBytes)
  if (/^workbench-asset:\/\//i.test(src)) {
    if (!opts.resolveProtocolAsset) return null
    const upgrade = src.replace(/\/thumbnail(?=[?#]|$)/i, '/preview')
    const resolved = (await opts.resolveProtocolAsset(upgrade)) ?? (await opts.resolveProtocolAsset(src))
    if (!resolved) return null
    return /^data:/i.test(resolved) ? sanitizeRasterDataUrl(resolved, maxBytes) : readValidatedLocalRaster(resolved, maxBytes)
  }
  if (/^file:\/\//i.test(src)) {
    try { return readValidatedLocalRaster(fileURLToPath(src), maxBytes) } catch { return null }
  }
  if (/^https:\/\//i.test(src)) {
    if (!opts.allowRemoteHttps) return null
    try {
      const fetched = await fetchSafePublicHttpsImage(src, maxBytes)
      if (!fetched || !isRasterImageMime(fetched.mimeType)) return null
      return `data:${fetched.mimeType};base64,${fetched.bytes.toString('base64')}`
    } catch { return null }
  }
  if (/^[a-z][a-z0-9+.-]*:/i.test(src) && !/^[a-z]:[\\/]/i.test(src)) return null
  return readValidatedLocalRaster(path.resolve(src), maxBytes)
}

export function resolveBrandContext(brand?: Partial<StudioBrandProfile> | null): ResolvedBrandContext {
  const studioName = (brand?.studioName || '').trim() || '造境设计事务所'
  const tagline = (brand?.tagline || '').trim() || 'QUIET IS NOT EMPTY · 全案空间设计与落地交付'
  const leadDesigner = (brand?.leadDesigner || '').trim() || '主案设计师'
  const contactPhone = (brand?.contactPhone || '').trim()
  const wechatId = (brand?.wechatId || '').trim()
  const parts = [leadDesigner]
  if (contactPhone) parts.push(`TEL ${contactPhone}`)
  if (wechatId) parts.push(`WeChat ${wechatId}`)
  return {
    studioName,
    tagline,
    leadDesigner,
    contactPhone,
    wechatId,
    contactLine: parts.join(' · '),
    logoDataUrl: sanitizeRasterDataUrl(brand?.logoDataUrl, 512 * 1024),
    qrCodeDataUrl: sanitizeRasterDataUrl(brand?.qrCodeDataUrl, 512 * 1024),
    defaultTheme: brand?.defaultTheme === 'ivory' ? 'ivory' : 'obsidian',
  }
}
