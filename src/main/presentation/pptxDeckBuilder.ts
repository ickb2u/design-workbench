import { existsSync, mkdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import PptxGenJS from 'pptxgenjs'
import { STYLE_BIBLE_PRESETS, type StyleBiblePreset } from '../../shared/assets/fixtureStyleCatalog'
import type { PptxDeckExportRequest, PptxDeckExportResult } from '../../shared/bridgeApi'
import type { ConceptOptionItem, DesignBriefIR } from '../../shared/sop/designerSopTypes'
import { DEFAULT_STUDIO_BRAND, type BudgetTradeoffItem, type StudioBrandProfile } from '../../shared/sop/studioToolkitTypes'
import { detectImageMimeFromMagic, fetchSafePublicHttpsImage, transcodeWebpToPngViaFfmpeg } from '../security/safeHttpsImageFetch'
import {
  buildExportStamp,
  normalizeAreaM2 as normalizeSharedAreaM2,
  resolveBrandContext as resolveBaseBrand,
  safeFileName
} from './sharedExportKit'

interface ElectronNativeImageLike {
  createFromBuffer: (buf: Buffer) => { isEmpty: () => boolean; getSize: () => { width: number; height: number }; toPNG: () => Buffer }
}
interface ResolvedPptxImage { data: string; width?: number; height?: number }
interface ResolvedRenderSlideItem extends ResolvedPptxImage { title: string; roomTag: string; notes: string }
interface Box { x: number; y: number; w: number; h: number }
interface ProposalThemePalette {
  isLight: boolean; bgHex: string; cardHex: string; subCardHex: string; fgHex: string; mutedHex: string
  brassHex: string; brassSoftHex: string; borderHex: string; crimsonHex: string; crimsonBgHex: string
  crimsonBorderHex: string; tableHeaderBgHex: string; tableHeaderFgHex: string
}
interface PptxBrandContext {
  studioName: string; tagline: string; leadDesigner: string; contactPhone: string; wechatId: string
  contactLine: string; footerBrandText: string; logoAsset: ResolvedPptxImage | null; qrAsset: ResolvedPptxImage | null; hasContactCard: boolean
}
type ProtocolBytesResolver = (url: string) => Promise<{ bytes: Uint8Array; mimeType: string } | null>

// ===========================================================================
// Image Resolution, Magic Validation, WebP→PNG Transcoding & Aspect-Fit Math
// ===========================================================================

let cachedNativeImage: ElectronNativeImageLike | null | undefined

async function getElectronNativeImage(): Promise<ElectronNativeImageLike | null> {
  if (cachedNativeImage !== undefined) return cachedNativeImage
  if (!process.versions?.electron) return (cachedNativeImage = null)
  try {
    const mod = (await import('electron')) as { nativeImage?: ElectronNativeImageLike }
    cachedNativeImage = mod?.nativeImage ?? null
  } catch {
    cachedNativeImage = null
  }
  return cachedNativeImage
}

const isPng = (b: Buffer) => b.length >= 24 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47 && b[4] === 0x0d && b[5] === 0x0a && b[6] === 0x1a && b[7] === 0x0a
const isJpeg = (b: Buffer) => b.length >= 4 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff
const isWebp = (b: Buffer) => b.length >= 12 && b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50
const isSvg = (b: Buffer) => {
  const head = b.subarray(0, Math.min(b.length, 512)).toString('utf-8').trimStart().toLowerCase()
  return head.startsWith('<svg') || (head.startsWith('<?xml') && head.includes('<svg'))
}

function detectImageFormat(buf: Buffer, declaredMime?: string, filePath?: string): 'image/png' | 'image/jpeg' | 'image/webp' | 'image/svg+xml' | null {
  if (isPng(buf)) return 'image/png'
  if (isJpeg(buf)) return 'image/jpeg'
  if (isWebp(buf)) return 'image/webp'
  if (isSvg(buf)) return 'image/svg+xml'
  const hint = `${declaredMime || ''} ${filePath || ''}`.toLowerCase()
  if (/webp|\.webp\b/.test(hint)) return 'image/webp'
  if (/svg|\.svg\b/.test(hint)) return 'image/svg+xml'
  if (/jpe?g|\.jpe?g\b/.test(hint)) return 'image/jpeg'
  if (/png|\.png\b/.test(hint)) return 'image/png'
  return null
}

function parsePngOrJpegDimensions(buf: Buffer): { width: number; height: number } | null {
  if (isPng(buf) && buf.toString('ascii', 12, 16) === 'IHDR') {
    const width = buf.readUInt32BE(16)
    const height = buf.readUInt32BE(20)
    if (width > 0 && height > 0) return { width, height }
  }
  if (isJpeg(buf)) {
    let offset = 2
    while (offset + 1 < buf.length) {
      while (offset < buf.length && buf[offset] === 0xff) offset++
      if (offset >= buf.length) break
      const m = buf[offset++]
      if (m === 0xd9 || m === 0xda) break
      if ((m >= 0xd0 && m <= 0xd8) || m === 0x01) continue
      if (offset + 2 > buf.length) break
      const segLen = buf.readUInt16BE(offset)
      if (segLen < 2 || offset + segLen > buf.length) break
      const isSof = (m >= 0xc0 && m <= 0xc3) || (m >= 0xc5 && m <= 0xc7) || (m >= 0xc9 && m <= 0xcb) || (m >= 0xcd && m <= 0xcf)
      if (isSof && offset + 7 <= buf.length) {
        const height = buf.readUInt16BE(offset + 3)
        const width = buf.readUInt16BE(offset + 5)
        if (width > 0 && height > 0) return { width, height }
      }
      offset += segLen
    }
  }
  return null
}

async function normalizeBufferForPptx(buf: Buffer, declaredMime?: string, filePath?: string): Promise<ResolvedPptxImage | null> {
  if (buf.length === 0) return null
  const magic = detectImageMimeFromMagic(buf)
  const fmt =
    magic === 'image/png' || magic === 'image/jpeg' || magic === 'image/webp' || magic === 'image/svg+xml'
      ? magic
      : detectImageFormat(buf, declaredMime, filePath)
  if (!fmt) return null

  const ni = await getElectronNativeImage()
  if (fmt === 'image/webp' || fmt === 'image/svg+xml') {
    if ((fmt === 'image/webp' && !isWebp(buf)) || (fmt === 'image/svg+xml' && !isSvg(buf))) return null
    let pngBuf: Buffer | null = null
    let dims: { width: number; height: number } | null = null
    if (ni) {
      try {
        const img = ni.createFromBuffer(buf)
        if (!img.isEmpty()) {
          const candidate = img.toPNG()
          if (isPng(candidate)) {
            pngBuf = candidate
            const sz = img.getSize()
            if (sz.width > 0 && sz.height > 0) dims = sz
          }
        }
      } catch {
        pngBuf = null
      }
    }
    if (!pngBuf && fmt === 'image/webp') {
      const transcoded = transcodeWebpToPngViaFfmpeg(buf)
      if (transcoded && isPng(transcoded)) pngBuf = transcoded
    }
    if (!pngBuf) return null
    dims = dims ?? parsePngOrJpegDimensions(pngBuf)
    return { data: `data:image/png;base64,${pngBuf.toString('base64')}`, ...(dims ? { width: dims.width, height: dims.height } : {}) }
  }

  if ((fmt === 'image/png' && !isPng(buf)) || (fmt === 'image/jpeg' && !isJpeg(buf))) return null
  let dims: { width: number; height: number } | null = null
  if (ni) {
    try {
      const img = ni.createFromBuffer(buf)
      if (!img.isEmpty()) {
        const sz = img.getSize()
        if (sz.width > 0 && sz.height > 0) dims = sz
      }
    } catch {
      dims = null
    }
  }
  dims = dims ?? parsePngOrJpegDimensions(buf)
  return { data: `data:${fmt};base64,${buf.toString('base64')}`, ...(dims ? { width: dims.width, height: dims.height } : {}) }
}

async function resolveImageToPptxAsset(rawUrl: string, resolveProtocolBytes?: ProtocolBytesResolver): Promise<ResolvedPptxImage | null> {
  const src = typeof rawUrl === 'string' ? rawUrl.trim() : ''
  if (!src) return null
  try {
    if (/^data:image\//i.test(src)) {
      const m = src.match(/^data:(image\/[a-z0-9.+-]+)(;base64)?,([\s\S]*)$/i)
      if (!m) return null
      const buf = m[2] ? Buffer.from(m[3], 'base64') : Buffer.from(decodeURIComponent(m[3]), 'utf-8')
      return await normalizeBufferForPptx(buf, m[1].toLowerCase())
    }
    if (/^file:\/\//i.test(src)) {
      const localPath = fileURLToPath(src)
      return existsSync(localPath) && statSync(localPath).isFile() ? await normalizeBufferForPptx(readFileSync(localPath), undefined, localPath) : null
    }
    if (/^https:\/\//i.test(src)) {
      const fetched = await fetchSafePublicHttpsImage(src)
      return await normalizeBufferForPptx(fetched.bytes, fetched.mimeType)
    }
    if (/^http:\/\//i.test(src)) return null
    if (resolveProtocolBytes && /^[a-z0-9-]+:\/\//i.test(src)) {
      const upgraded = src.replace(/\/thumbnail(\?.*)?$/, '/preview$1')
      let fetched = await resolveProtocolBytes(upgraded)
      if ((!fetched || fetched.bytes.length === 0) && upgraded !== src) fetched = await resolveProtocolBytes(src)
      return fetched && fetched.bytes.length > 0 ? await normalizeBufferForPptx(Buffer.from(fetched.bytes), fetched.mimeType) : null
    }
    return existsSync(src) && statSync(src).isFile() ? await normalizeBufferForPptx(readFileSync(src), undefined, src) : null
  } catch {
    return null
  }
}

function fitContainBox(frame: Box, natW?: number, natH?: number): Box {
  if (!natW || !natH || natW <= 0 || natH <= 0) return { ...frame }
  const imgAspect = natW / natH
  const w = imgAspect > frame.w / frame.h ? frame.w : frame.h * imgAspect
  const h = imgAspect > frame.w / frame.h ? frame.w / imgAspect : frame.h
  return { x: frame.x + (frame.w - w) / 2, y: frame.y + (frame.h - h) / 2, w, h }
}

// ===========================================================================
// Text, Theme (Obsidian / Ivory #8A6520), Swatch & Brand Helpers
// ===========================================================================

const cleanText = (raw: unknown, fallback = ''): string => {
  if (typeof raw !== 'string') return fallback
  const t = raw.trim()
  return !t || t === 'undefined' || t === 'null' ? fallback : t
}
const truncateText = (raw: string, maxChars: number): string => {
  const s = cleanText(raw)
  return s.length <= maxChars ? s : `${s.slice(0, Math.max(1, maxChars - 1))}…`
}
const formatCnySigned = (amount: number): string => {
  const n = Number.isFinite(amount) ? Math.round(amount) : 0
  return `${n > 0 ? '+' : n < 0 ? '-' : ''}¥${Math.abs(n).toLocaleString('zh-CN')}`
}
const normalizeArea = (raw: unknown): number => normalizeSharedAreaM2(raw === null || raw === '' ? undefined : raw, 160)

const THEMES: Record<'ivory' | 'obsidian', ProposalThemePalette> = {
  ivory: {
    isLight: true, bgHex: 'F7F5F0', cardHex: 'FFFFFF', subCardHex: 'F1EDE4', fgHex: '1A1B1E', mutedHex: '6A6D75',
    brassHex: '8A6520', brassSoftHex: 'F4EBD6', borderHex: 'E2DDD2', crimsonHex: 'B91C1C', crimsonBgHex: 'FEF2F2',
    crimsonBorderHex: 'DC2626', tableHeaderBgHex: '23262E', tableHeaderFgHex: 'F6F2E9'
  },
  obsidian: {
    isLight: false, bgHex: '111216', cardHex: '1A1C22', subCardHex: '22252E', fgHex: 'F6F2E9', mutedHex: '9DA3AE',
    brassHex: 'C8A45E', brassSoftHex: '2A2418', borderHex: '2D303A', crimsonHex: 'F87171', crimsonBgHex: '271519',
    crimsonBorderHex: '991B1B', tableHeaderBgHex: '262A35', tableHeaderFgHex: 'F6F2E9'
  }
}

const NAMED_COLOR_SWATCH_MAP: Array<[RegExp, string]> = [
  [/深蓝|藏蓝|海军蓝|navy|deep\s*blue/i, '1E3A5F'], [/牛仔|denim/i, '4A6B8A'], [/雾霾蓝|灰蓝|蓝/i, '6D859B'],
  [/纯白|奶白|象牙白|米白|珍珠白|白色|white/i, 'F7F5F0'], [/浅灰|高级灰|烟灰|云灰|浅灰色|light\s*gray/i, 'D4D7DC'],
  [/深灰|炭灰|铁灰|dark\s*gray/i, '4B5059'], [/黑色|纯黑|哑光黑|炭黑|black/i, '1C1D21'],
  [/米色|卡其|暖米|杏色|beige|cream/i, 'EAE0D0'], [/胡桃木|深木|烟熏木|walnut/i, '5C4332'],
  [/原木|橡木|暖木|oak|wood/i, 'A68059'], [/香槟金|黄铜|拉丝金|金色|brass|gold/i, 'C8A45E'],
  [/墨绿|森林绿|橄榄绿|green/i, '3E5641'], [/陶土|焦糖|砖红|暖棕|terracotta/i, 'A85B3B'], [/酒红|勃艮第|深红|burgundy/i, '6E2632']
]

function resolveColorSwatchHex(colorLabel: string, fallbackHex: string): string {
  const cleaned = cleanText(colorLabel)
  const hexMatch = cleaned.match(/^#?([0-9a-fA-F]{6})$/)
  if (hexMatch) return hexMatch[1].toUpperCase()
  for (const [pattern, hex] of NAMED_COLOR_SWATCH_MAP) if (pattern.test(cleaned)) return hex
  return fallbackHex.replace('#', '').toUpperCase()
}

function buildFallbackConceptOptions(areaM2: number, brief?: DesignBriefIR): ConceptOptionItem[] {
  const baseWan = brief?.budgetWan && Number.isFinite(brief.budgetWan) && brief.budgetWan > 0 ? brief.budgetWan : Math.round((areaM2 * 3800) / 10000)
  const cw = (v: number) => Math.max(15, Math.round(v))
  const styleLabel = cleanText(brief?.stylePalette?.styleName, '现代品质私宅')
  return [
    {
      optionId: 'A', title: '方案 A · 设计师基准均衡方案', source: 'designer-cad', focusTag: '动线均衡 · 拆改克制 · 严守红线',
      circulationSummary: '尊重原始承重格局，均衡客餐厅、厨房与卧室功能动线，施工落地风险最低。',
      solves: ['100% 落实业主核心刚需与底线红线', '土建拆改克制，工期与造价最可控'], sacrifices: ['展示柜体与次卫拓展尺度相对克制'],
      oneLineTradeoff: '最稳健可控的基准布局，拆改成本最低，功能均衡。', budgetRangeWan: `${cw(baseWan * 0.92)}–${cw(baseWan * 1.04)} 万`
    },
    {
      optionId: 'B', title: '方案 B · 极致收纳与公区气场优先方案', source: 'ai-variant', focusTag: `${styleLabel} · 高密收纳 · 视觉焦点`,
      circulationSummary: '通过玄关—餐厅整墙定制与套房衣帽间重组，放大高频居家储物与仪式感。',
      solves: ['入户、餐边/酒柜与主卧衣帽间收纳体量全面翻倍', '动静分区更清晰，长居 10 年依然整洁'], sacrifices: ['定制柜体与锁牌五金占比增加约 10%–15%'],
      oneLineTradeoff: '适度提升定制柜预算，根治全屋收纳与公区颜值痛点。', budgetRangeWan: `${cw(baseWan * 1.04)}–${cw(baseWan * 1.18)} 万`,
      recommended: true, recommendReason: '兼顾业主高频居住动线、定制收纳容量与整体风格气场，长期居住体验最优。'
    },
    {
      optionId: 'C', title: '方案 C · 宽厅采光与卫浴/书房扩容方案', source: 'ai-variant', focusTag: '采光引光 · 暗卫扩容 · 多人互动',
      circulationSummary: '优化内隔墙与透光界面，显著改善阴面空间与多功能书房的宽敞度。',
      solves: ['显著提升暗区采光与卫浴干湿分离舒适度', '强化家庭多人互动与休闲视野'], sacrifices: ['涉及局部非承重墙拆改与给排水精细移位'],
      oneLineTradeoff: '牺牲少量拆改周期，换取宽敞明亮的采光与卫浴/书房尺度。', budgetRangeWan: `${cw(baseWan * 1.08)}–${cw(baseWan * 1.24)} 万`
    }
  ]
}

async function resolveBrandImageDataUrl(raw?: string): Promise<ResolvedPptxImage | null> {
  if (typeof raw !== 'string') return null
  const m = raw.trim().match(/^data:image\/[a-z0-9.+-]+;base64,([A-Za-z0-9+/=\s]+)$/i)
  if (!m?.[1]) return null
  try {
    const buf = Buffer.from(m[1].replace(/\s+/g, ''), 'base64')
    if (buf.length === 0 || buf.length > 10 * 1024 * 1024) return null
    const magic = detectImageMimeFromMagic(buf)
    if (magic === 'image/webp') {
      const transcoded = transcodeWebpToPngViaFfmpeg(buf)
      if (transcoded && detectImageMimeFromMagic(transcoded) === 'image/png') {
        const dims = parsePngOrJpegDimensions(transcoded)
        return { data: `data:image/png;base64,${transcoded.toString('base64')}`, ...(dims ? { width: dims.width, height: dims.height } : {}) }
      }
      return await normalizeBufferForPptx(buf, 'image/webp')
    }
    return magic === 'image/png' || magic === 'image/jpeg' ? await normalizeBufferForPptx(buf, magic) : null
  } catch {
    return null
  }
}

async function resolvePptxBrandContext(brandProfile?: StudioBrandProfile): Promise<PptxBrandContext> {
  const base = resolveBaseBrand(brandProfile)
  const studioName = cleanText(base.studioName, DEFAULT_STUDIO_BRAND.studioName)
  const tagline = cleanText(base.tagline, DEFAULT_STUDIO_BRAND.tagline)
  const leadDesigner = cleanText(base.leadDesigner, DEFAULT_STUDIO_BRAND.leadDesigner)
  const contactPhone = cleanText(base.contactPhone)
  const wechatId = cleanText(base.wechatId)
  const [logoAsset, qrAsset] = await Promise.all([resolveBrandImageDataUrl(brandProfile?.logoDataUrl), resolveBrandImageDataUrl(brandProfile?.qrCodeDataUrl)])
  const contactLine = [leadDesigner ? `主案：${leadDesigner}` : '', contactPhone ? `电话：${contactPhone}` : '', wechatId ? `微信：${wechatId}` : ''].filter(Boolean).join('  ·  ')
  const footerBrandText = [studioName, leadDesigner ? `主案：${leadDesigner}` : '', '原生可编辑商业提案'].filter(Boolean).join('  ·  ')
  return { studioName, tagline, leadDesigner, contactPhone, wechatId, contactLine, footerBrandText, logoAsset, qrAsset, hasContactCard: Boolean(contactPhone || wechatId || qrAsset) }
}

// ===========================================================================
// Crisp Slide-Layout Primitives
// ===========================================================================

function addProposalFooter(slide: PptxGenJS.Slide, safeTitle: string, slideNum: number, theme: ProposalThemePalette, brandFooterText?: string): void {
  slide.addShape('line', { x: 0.65, y: 6.96, w: 12.03, h: 0, line: { color: theme.borderHex, width: 0.5 } })
  slide.addText(cleanText(brandFooterText, `${DEFAULT_STUDIO_BRAND.studioName}  ·  ${DEFAULT_STUDIO_BRAND.leadDesigner}  ·  原生可编辑商业提案`), {
    x: 0.65, y: 7.02, w: 7.4, h: 0.28, fontSize: 8.5, color: theme.mutedHex
  })
  slide.addText(`${safeTitle}  |  第 ${slideNum} 页`, { x: 8.1, y: 7.02, w: 4.58, h: 0.28, fontSize: 8.5, color: theme.mutedHex, align: 'right' })
}

function addChrome(
  pres: PptxGenJS,
  theme: ProposalThemePalette,
  brand: PptxBrandContext,
  safeTitle: string,
  pageNum: number,
  tag: string,
  title: string,
  opts?: { subtitle?: string; titleSize?: number; x?: number; tagY?: number; titleY?: number; subtitleY?: number; tagW?: number; tagSize?: number; charSpacing?: number }
): PptxGenJS.Slide {
  const s = pres.addSlide()
  s.background = { color: theme.bgHex }
  const x = opts?.x ?? 0.65
  s.addText(tag, { x, y: opts?.tagY ?? 0.36, w: opts?.tagW ?? 9.5, h: 0.28, fontSize: opts?.tagSize ?? 9.5, bold: true, color: theme.brassHex, charSpacing: opts?.charSpacing ?? 1.3 })
  s.addText(title, { x, y: opts?.titleY ?? 0.64, w: 11.9, h: 0.48, fontSize: opts?.titleSize ?? 22, bold: true, color: theme.fgHex })
  if (opts?.subtitle) s.addText(opts.subtitle, { x, y: opts.subtitleY ?? 1.1, w: 12.0, h: 0.32, fontSize: 10.5, color: theme.mutedHex })
  addProposalFooter(s, safeTitle, pageNum, theme, brand.footerBrandText)
  return s
}

function addCard(
  slide: PptxGenJS.Slide,
  pres: PptxGenJS,
  box: Box,
  theme: ProposalThemePalette,
  opts?: { fill?: string; border?: string; borderW?: number; radius?: number; rect?: boolean; accentTop?: string; accentLeft?: string }
): void {
  slide.addShape(opts?.rect ? pres.ShapeType.rect : pres.ShapeType.roundRect, {
    ...box, fill: { color: opts?.fill ?? theme.cardHex }, line: { color: opts?.border ?? theme.borderHex, width: opts?.borderW ?? 0.9 },
    ...(opts?.rect ? {} : { rectRadius: opts?.radius ?? 0.06 })
  })
  if (opts?.accentTop) slide.addShape(pres.ShapeType.rect, { x: box.x, y: box.y, w: box.w, h: 0.07, fill: { color: opts.accentTop } })
  if (opts?.accentLeft) slide.addShape(pres.ShapeType.rect, { x: box.x, y: box.y, w: 0.1, h: box.h, fill: { color: opts.accentLeft } })
}

function addContainedImage(
  slide: PptxGenJS.Slide,
  pres: PptxGenJS,
  img: ResolvedPptxImage,
  frame: Box,
  theme: ProposalThemePalette,
  opts?: { pad?: number; frameBorder?: string; frameW?: number; radius?: number; rect?: boolean; noFrame?: boolean; cover?: boolean }
): void {
  if (!opts?.noFrame) addCard(slide, pres, frame, theme, { border: opts?.frameBorder ?? theme.borderHex, borderW: opts?.frameW ?? 0.9, radius: opts?.radius ?? 0.06, rect: opts?.rect })
  const pad = opts?.pad ?? 0
  const inner: Box = { x: frame.x + pad, y: frame.y + pad, w: frame.w - pad * 2, h: frame.h - pad * 2 }
  if (opts?.cover && img.width && img.height && img.width > 0 && img.height > 0) {
    slide.addImage({ data: img.data, x: inner.x, y: inner.y, w: inner.w, h: inner.w * (img.height / img.width), sizing: { type: 'cover', w: inner.w, h: inner.h } })
    return
  }
  slide.addImage({ data: img.data, ...fitContainBox(inner, img.width, img.height) })
}

function addKpiTiles(slide: PptxGenJS.Slide, pres: PptxGenJS, tiles: Array<{ label: string; value: string; sub: string; accent: string }>, y: number, theme: ProposalThemePalette): void {
  const gap = 0.22
  const cardW = (12.03 - gap * (tiles.length - 1)) / tiles.length
  tiles.forEach((tile, idx) => {
    const cx = 0.65 + idx * (cardW + gap)
    const hi = idx === 2
    addCard(slide, pres, { x: cx, y, w: cardW, h: 1.04 }, theme, { fill: hi ? theme.brassSoftHex : theme.cardHex, border: hi ? theme.brassHex : theme.borderHex, borderW: hi ? 1.2 : 0.7 })
    slide.addText(tile.label, { x: cx + 0.16, y: y + 0.1, w: cardW - 0.32, h: 0.22, fontSize: 9, color: theme.mutedHex })
    slide.addText(tile.value, { x: cx + 0.16, y: y + 0.34, w: cardW - 0.32, h: 0.36, fontSize: 16.5, bold: true, color: tile.accent })
    slide.addText(tile.sub, { x: cx + 0.16, y: y + 0.72, w: cardW - 0.32, h: 0.24, fontSize: 8.5, color: theme.mutedHex })
  })
}

function addBulletPanel(
  slide: PptxGenJS.Slide,
  pres: PptxGenJS,
  box: Box,
  theme: ProposalThemePalette,
  opts: {
    title: string; body: string; titleColor?: string; titleSize?: number; bodySize?: number; boldBody?: boolean
    paraSpaceAfter?: number; fill?: string; border?: string; borderW?: number; accentLeft?: string; padX?: number; bodyOffsetY?: number
  }
): void {
  addCard(slide, pres, box, theme, { fill: opts.fill, border: opts.border, borderW: opts.borderW, accentLeft: opts.accentLeft })
  const px = opts.padX ?? (opts.accentLeft ? 0.25 : 0.21)
  const offY = opts.bodyOffsetY ?? 0.52
  slide.addText(opts.title, { x: box.x + px, y: box.y + 0.15, w: box.w - px * 2, h: 0.32, fontSize: opts.titleSize ?? 12.5, bold: true, color: opts.titleColor ?? theme.brassHex })
  slide.addText(opts.body, { x: box.x + px, y: box.y + offY, w: box.w - px * 2, h: box.h - offY - 0.14, fontSize: opts.bodySize ?? 10, bold: opts.boldBody, color: theme.fgHex, valign: 'top', paraSpaceAfter: opts.paraSpaceAfter })
}

function addBrandLockup(slide: PptxGenJS.Slide, pres: PptxGenJS, brand: PptxBrandContext, theme: ProposalThemePalette, x: number, y: number, w: number, logoH = 0.54): void {
  if (brand.logoAsset) {
    addContainedImage(slide, pres, brand.logoAsset, { x, y, w: 1.25, h: logoH }, theme, { noFrame: true })
    slide.addText(truncateText(brand.studioName, 24), { x: x + 1.37, y: y + 0.02, w: w - 1.37, h: 0.28, fontSize: 12.2, bold: true, color: theme.fgHex })
    slide.addText(truncateText(brand.tagline, 36), { x: x + 1.37, y: y + 0.31, w: w - 1.37, h: 0.24, fontSize: 8.1, color: theme.mutedHex })
  } else {
    slide.addText(truncateText(brand.studioName, 30), { x, y: y + 0.04, w, h: 0.29, fontSize: 12.8, bold: true, color: theme.fgHex })
    slide.addText(truncateText(brand.tagline, 46), { x, y: y + 0.34, w, h: 0.24, fontSize: 8.3, color: theme.mutedHex })
  }
}

function addMetaRows(
  slide: PptxGenJS.Slide,
  pres: PptxGenJS,
  rows: Array<[string, string]>,
  opts: { x: number; startY: number; step: number; labelW: number; valW: number; lineW: number; maxChars: number },
  theme: ProposalThemePalette
): void {
  rows.forEach(([k, v], idx) => {
    const y = opts.startY + idx * opts.step
    slide.addText(k, { x: opts.x, y, w: opts.labelW, h: 0.34, fontSize: 10, color: theme.mutedHex })
    slide.addText(truncateText(v, opts.maxChars), { x: opts.x + opts.labelW + 0.05, y, w: opts.valW, h: 0.34, fontSize: 11, bold: true, color: theme.fgHex })
    slide.addShape(pres.ShapeType.line, { x: opts.x, y: y + 0.37, w: opts.lineW, h: 0, line: { color: theme.borderHex, width: 0.5 } })
  })
}

const tCell = (text: string, fillHex: string, color: string, border: { type: 'solid'; pt: number; color: string }, extra?: Partial<PptxGenJS.TableCellProps>): PptxGenJS.TableCell => ({
  text, options: { fill: { color: fillHex }, color, valign: 'middle', border, ...extra }
})
const tHeader = (labels: string[], theme: ProposalThemePalette, fontSize = 10, margin: [number, number, number, number] = [6, 6, 6, 6]): PptxGenJS.TableCell[] =>
  labels.map((text) => tCell(text, theme.tableHeaderBgHex, theme.tableHeaderFgHex, { type: 'solid', pt: 0.75, color: theme.borderHex }, { bold: true, fontSize, align: 'center', margin }))

// ===========================================================================
// Shared Slides: Render Showcase, Budget Trade-Off & Brand Closing Contact
// ===========================================================================

function addRenderShowcaseSlide(
  pres: PptxGenJS,
  render: ResolvedRenderSlideItem,
  idx: number,
  total: number,
  theme: ProposalThemePalette,
  brand: PptxBrandContext,
  safeTitle: string,
  slideNum: number,
  metaHeading: string,
  metaBody: string,
  notesSize = 10,
  metaSize = 9
): void {
  const s = addChrome(pres, theme, brand, safeTitle, slideNum, `VIEW ${String(idx + 1).padStart(2, '0')} / ${String(total).padStart(2, '0')}  ·  ${render.roomTag}`, render.title, {
    titleSize: 20, tagSize: 10, charSpacing: 1.2, tagW: 8.5
  })
  addContainedImage(s, pres, render, { x: 0.65, y: 1.18, w: 9.4, h: 5.29 }, theme, { rect: true, frameW: 0.8 })
  addCard(s, pres, { x: 10.25, y: 1.18, w: 2.45, h: 5.29 }, theme, { borderW: 0.8 })
  s.addText('空间设计要点', { x: 10.42, y: 1.38, w: 2.1, h: 0.3, fontSize: 11, bold: true, color: theme.brassHex })
  s.addText(render.notes, { x: 10.42, y: 1.75, w: 2.1, h: 2.58, fontSize: notesSize, color: theme.fgHex, valign: 'top' })
  s.addShape(pres.ShapeType.line, { x: 10.42, y: 4.52, w: 2.1, h: 0, line: { color: theme.borderHex, width: 0.5 } })
  s.addText(metaHeading, { x: 10.42, y: 4.68, w: 2.1, h: 0.25, fontSize: 9.5, bold: true, color: theme.mutedHex })
  s.addText(metaBody, { x: 10.42, y: 4.98, w: 2.1, h: 1.36, fontSize: metaSize, color: theme.mutedHex, valign: 'top' })
}

function addBudgetTradeoffSlide(
  pres: PptxGenJS,
  safeTitle: string,
  slideNum: number,
  areaM2: number,
  palette: ProposalThemePalette,
  brandCtx: PptxBrandContext,
  appliedTradeoffs: BudgetTradeoffItem[],
  targetBudgetWan?: number
): void {
  const s = addChrome(pres, palette, brandCtx, safeTitle, slideNum, 'BUDGET TRADE-OFF OPTIMIZATION · 预算减配与性价比优化方案', `预算减配优化对照表（Budget Trade-Off · 共采纳 ${appliedTradeoffs.length} 项）`, {
    titleSize: 21, tagW: 11.8
  })
  const baseCny = Math.round(areaM2 * 3800)
  const totalDeltaCny = appliedTradeoffs.reduce((sum, it) => sum + (Number.isFinite(it.deltaCny) ? Math.round(it.deltaCny) : 0), 0)
  const adjustedCny = Math.max(0, baseCny + totalDeltaCny)
  const savingGreen = palette.isLight ? '1F6B3B' : '4ADE80'
  const deltaHex = (v: number) => (v <= 0 ? savingGreen : palette.crimsonHex)

  const kpiCards = [
    { label: '原品质精装档估算', value: `约 ¥${(baseCny / 10000).toFixed(1)} 万`, sub: `按 ${areaM2} ㎡ × ¥3,800/㎡`, accent: palette.fgHex },
    { label: '本次减配优化净额', value: formatCnySigned(totalDeltaCny), sub: `折合约 ${totalDeltaCny <= 0 ? '-' : '+'}${(Math.abs(totalDeltaCny) / 10000).toFixed(2)} 万`, accent: deltaHex(totalDeltaCny) },
    { label: '优化后预估总造价', value: `约 ¥${(adjustedCny / 10000).toFixed(1)} 万`, sub: `折合 ¥${Math.round(adjustedCny / Math.max(1, areaM2)).toLocaleString('zh-CN')} / ㎡`, accent: palette.brassHex }
  ]
  if (typeof targetBudgetWan === 'number' && Number.isFinite(targetBudgetWan) && targetBudgetWan > 0) {
    const gapCny = adjustedCny - Math.round(targetBudgetWan * 10000)
    kpiCards.push({
      label: '业主目标预算对照', value: `¥${targetBudgetWan} 万`, accent: deltaHex(gapCny),
      sub: gapCny <= 0 ? `已达标（结余 ¥${(Math.abs(gapCny) / 10000).toFixed(2)} 万）` : `尚超 ¥${(gapCny / 10000).toFixed(2)} 万`
    })
  }
  addKpiTiles(s, pres, kpiCards, 1.22, palette)

  const displayItems = appliedTradeoffs.length <= 8 ? appliedTradeoffs : appliedTradeoffs.slice(0, 7)
  const overflowItems = appliedTradeoffs.length > 8 ? appliedTradeoffs.slice(7) : []
  const m46: [number, number, number, number] = [4, 6, 4, 6]
  const rowB = { type: 'solid' as const, pt: 0.5, color: palette.borderHex }
  const rows: PptxGenJS.TableRow[] = displayItems.map((it, idx) => {
    const delta = Number.isFinite(it.deltaCny) ? Math.round(it.deltaCny) : 0
    const fill = idx % 2 === 0 ? palette.cardHex : palette.subCardHex
    return [
      tCell(String(idx + 1).padStart(2, '0'), fill, palette.mutedHex, rowB, { fontSize: 9, align: 'center' }),
      tCell(cleanText(it.category, '主材'), fill, palette.brassHex, rowB, { bold: true, fontSize: 9, align: 'center' }),
      tCell(truncateText(cleanText(it.title, '减配调整项'), 22), fill, palette.fgHex, rowB, { bold: true, fontSize: 9.2, margin: m46 }),
      tCell(truncateText(`${cleanText(it.baselineSpec)} → ${cleanText(it.downgradeSpec)}`, 54), fill, palette.fgHex, rowB, { fontSize: 8.8, margin: m46 }),
      tCell(formatCnySigned(delta), fill, deltaHex(delta), rowB, { bold: true, fontSize: 9.5, align: 'right', margin: m46 })
    ]
  })
  if (overflowItems.length > 0) {
    const overflowSum = overflowItems.reduce((acc, it) => acc + (Number.isFinite(it.deltaCny) ? Math.round(it.deltaCny) : 0), 0)
    rows.push([
      tCell('…', palette.subCardHex, palette.mutedHex, rowB, { fontSize: 9, align: 'center' }),
      tCell('其余项', palette.subCardHex, palette.mutedHex, rowB, { fontSize: 9, align: 'center' }),
      tCell(`其余 ${overflowItems.length} 项优化汇总`, palette.subCardHex, palette.fgHex, rowB, { bold: true, fontSize: 9, margin: m46 }),
      tCell('完整清单请见配套导出的《全屋三档造价与BOM清单.xlsx》Sheet 1', palette.subCardHex, palette.mutedHex, rowB, { fontSize: 8.5, margin: m46 }),
      tCell(formatCnySigned(overflowSum), palette.subCardHex, deltaHex(overflowSum), rowB, { bold: true, fontSize: 9.5, align: 'right', margin: m46 })
    ])
  }
  const totB = { type: 'solid' as const, pt: 0.9, color: palette.brassHex }
  rows.push([
    tCell('合计', palette.brassSoftHex, palette.brassHex, totB, { bold: true, fontSize: 9.5, align: 'center' }),
    tCell(`${appliedTradeoffs.length} 项`, palette.brassSoftHex, palette.fgHex, totB, { bold: true, fontSize: 9.5, align: 'center' }),
    tCell('预算优化净额总计', palette.brassSoftHex, palette.fgHex, totB, { bold: true, fontSize: 9.5, margin: m46 }),
    tCell(`品质精装档优化后估算：约 ¥${(adjustedCny / 10000).toFixed(1)} 万（原 ¥${(baseCny / 10000).toFixed(1)} 万）`, palette.brassSoftHex, palette.fgHex, totB, { bold: true, fontSize: 9.2, margin: m46 }),
    tCell(formatCnySigned(totalDeltaCny), palette.brassSoftHex, deltaHex(totalDeltaCny), totB, { bold: true, fontSize: 10.5, align: 'right', margin: m46 })
  ])

  const rowH = Math.min(0.46, Math.max(0.36, 3.85 / Math.max(1, rows.length)))
  s.addTable([tHeader(['序号', '类别', '调整项', '原配基准方案 → 优化替代方案', '费用增减 (元)'], palette, 9.5, m46), ...rows], {
    x: 0.65, y: 2.44, w: 12.03, colW: [0.75, 1.35, 2.55, 5.58, 1.8], rowH: [0.4, ...rows.map(() => rowH)], autoPage: false
  })
}

function addBrandClosingContactSlide(pres: PptxGenJS, safeTitle: string, slideNum: number, palette: ProposalThemePalette, brandCtx: PptxBrandContext): void {
  const s = pres.addSlide()
  s.background = { color: palette.bgHex }
  addCard(s, pres, { x: 0.9, y: 1.05, w: 11.53, h: 5.25 }, palette, { border: palette.brassHex, borderW: 1.2, radius: 0.1 })

  let leftY = 1.55
  if (brandCtx.logoAsset) {
    addContainedImage(s, pres, brandCtx.logoAsset, { x: 1.45, y: 1.45, w: 1.55, h: 0.72 }, palette, { noFrame: true })
    leftY = 2.38
  }
  const textW = brandCtx.qrAsset ? 6.8 : 10.2
  s.addText('THANK YOU · 期待共筑理想居所', { x: 1.45, y: leftY, w: textW, h: 0.34, fontSize: 10.5, bold: true, color: palette.brassHex, charSpacing: 1.8 })
  s.addText(brandCtx.studioName, { x: 1.45, y: leftY + 0.42, w: textW, h: 0.65, fontSize: 28, bold: true, color: palette.fgHex })
  s.addText(truncateText(brandCtx.tagline, 60), { x: 1.45, y: leftY + 1.12, w: textW, h: 0.42, fontSize: 11.5, color: palette.mutedHex })

  const infoLines: Array<[string, string]> = [
    ['当前项目', safeTitle],
    ['主案设计师', brandCtx.leadDesigner],
    ...(brandCtx.contactPhone ? ([['联系电话', brandCtx.contactPhone]] as Array<[string, string]>) : []),
    ...(brandCtx.wechatId ? ([['微信对接', brandCtx.wechatId]] as Array<[string, string]>) : [])
  ]
  const infoStartY = Math.min(4.05, leftY + 1.65)
  infoLines.forEach(([label, val], idx) => {
    const ry = infoStartY + idx * 0.44
    s.addText(label, { x: 1.45, y: ry, w: 1.45, h: 0.32, fontSize: 10.5, color: palette.mutedHex })
    s.addText(truncateText(val, 40), { x: 2.95, y: ry, w: textW - 1.5, h: 0.32, fontSize: 11.5, bold: true, color: palette.fgHex })
  })

  if (brandCtx.qrAsset) {
    addCard(s, pres, { x: 8.85, y: 1.75, w: 2.95, h: 3.75 }, palette, { fill: palette.subCardHex, borderW: 0.8, radius: 0.08 })
    addContainedImage(s, pres, brandCtx.qrAsset, { x: 9.15, y: 2.02, w: 2.35, h: 2.35 }, palette, { noFrame: true })
    s.addText('扫码添加主案微信', { x: 8.95, y: 4.58, w: 2.75, h: 0.32, fontSize: 11, bold: true, color: palette.brassHex, align: 'center' })
    if (brandCtx.wechatId || brandCtx.contactPhone) {
      s.addText(truncateText(brandCtx.wechatId || brandCtx.contactPhone, 24), { x: 8.95, y: 4.92, w: 2.75, h: 0.28, fontSize: 9.5, color: palette.mutedHex, align: 'center' })
    }
  }
  addProposalFooter(s, safeTitle, slideNum, palette, brandCtx.footerBrandText)
}

// ===========================================================================
// Mode A: Five-Part Commercial Concept Proposal ('five-part-proposal')
// ===========================================================================

async function buildFivePartCommercialProposalSlides(
  pres: PptxGenJS,
  request: PptxDeckExportRequest,
  safeTitle: string,
  areaM2: number,
  styleBible: StyleBiblePreset,
  palette: ProposalThemePalette,
  brandCtx: PptxBrandContext,
  appliedTradeoffs: BudgetTradeoffItem[],
  resolvedRenders: ResolvedRenderSlideItem[],
  resolveProtocolBytes?: ProtocolBytesResolver
): Promise<number> {
  const brief = request.brief
  const conceptOptions = Array.isArray(request.conceptOptions) && request.conceptOptions.length > 0 ? request.conceptOptions.slice(0, 3) : buildFallbackConceptOptions(areaM2, brief)

  const resolvedPlanEntries: Array<{ option: ConceptOptionItem; asset: ResolvedPptxImage; url: string }> = []
  const planCache = new Map<string, ResolvedPptxImage | null>()
  for (const opt of conceptOptions) {
    const planUrl = cleanText(opt.planImageUrl)
    if (!planUrl) continue
    let asset = planCache.get(planUrl)
    if (asset === undefined) planCache.set(planUrl, (asset = await resolveImageToPptxAsset(planUrl, resolveProtocolBytes)))
    if (asset) resolvedPlanEntries.push({ option: opt, asset, url: planUrl })
  }

  let slideCount = 0
  const styleDisplayName = cleanText(brief?.stylePalette?.styleName, styleBible.nameZh)
  const layoutLabel = cleanText(brief?.roomLayout, '全屋空间规划')
  const clientLabel = cleanText(brief?.clientName, '尊贵业主')
  const locationLabel = cleanText(brief?.projectLocation)
  const proposalDate = new Date().toISOString().slice(0, 10)
  const m6: [number, number, number, number] = [6, 6, 6, 6]

  // Slide 1 — 封面页
  {
    const s = pres.addSlide()
    slideCount++
    s.background = { color: palette.bgHex }
    const coverHero = resolvedRenders[0] ?? resolvedPlanEntries[0]?.asset ?? null
    const coverFrame: Box = { x: 5.8, y: 0.55, w: 6.9, h: 6.25 }

    if (coverHero) {
      addContainedImage(s, pres, coverHero, coverFrame, palette, { pad: 0.12, frameBorder: palette.brassHex, frameW: 1.1 })
    } else {
      addCard(s, pres, coverFrame, palette, { borderW: 1, radius: 0.08 })
      s.addText('PROPOSAL ARCHITECTURE · 五段式商业提案目录', { x: 6.25, y: 1.03, w: 6.0, h: 0.34, fontSize: 10.5, bold: true, color: palette.brassHex, charSpacing: 1.2 })
      const chapters: Array<[string, string, string]> = [
        ['PART 01', '需求复述与业主底线红线', '锁定九维度核心诉求、刚需设备与绝不妥协红线'],
        ['PART 02', '材质 × 色彩 × 灯光三板块意向板', '确立全屋 CMF 主材、色板比例与防眩灯光策略'],
        ['PART 03', 'A / B / C 三案差异化取舍对比', '清晰呈现每套布局解决什么痛点与牺牲什么'],
        ['PART 04', '设计师推荐方案与三档造价体系', '给出主案推荐理由及经济/品质/高定造价取舍'],
        ['PART 05', '确认冻结节点与四阶段项目排期', '明确签字冻结门控与全周期交付里程碑']
      ]
      chapters.forEach(([num, title, desc], idx) => {
        const cy = 1.6 + idx * 0.98
        addCard(s, pres, { x: 6.25, y: cy, w: 6.0, h: 0.82 }, palette, { fill: palette.subCardHex, borderW: 0.6, radius: 0.05 })
        s.addText(num, { x: 6.42, y: cy + 0.14, w: 1.05, h: 0.28, fontSize: 9.5, bold: true, color: palette.brassHex })
        s.addText(title, { x: 7.48, y: cy + 0.12, w: 4.6, h: 0.3, fontSize: 12.5, bold: true, color: palette.fgHex })
        s.addText(desc, { x: 7.48, y: cy + 0.44, w: 4.6, h: 0.28, fontSize: 9.5, color: palette.mutedHex })
      })
    }

    addBrandLockup(s, pres, brandCtx, palette, 0.65, 0.36, 4.9)
    s.addShape(pres.ShapeType.rect, { x: 0.65, y: 1.05, w: 0.7, h: 0.06, fill: { color: palette.brassHex } })
    s.addText('FIVE-PART COMMERCIAL CONCEPT PROPOSAL · 商业概念提案', { x: 0.65, y: 1.26, w: 4.95, h: 0.32, fontSize: 9.5, bold: true, color: palette.brassHex, charSpacing: 1.2 })
    s.addText(safeTitle, { x: 0.65, y: 1.72, w: 4.9, h: 1.38, fontSize: 28, bold: true, color: palette.fgHex, valign: 'top' })
    s.addText(cleanText(request.subtitle, '五段式概念设计提案 · 需求复述 × 三案对比 × 风格意向 × 预算排期'), { x: 0.65, y: 3.18, w: 4.9, h: 0.72, fontSize: 12, color: palette.mutedHex, valign: 'top' })
    addMetaRows(s, pres, [
      ['业主 / 项目', locationLabel ? `${clientLabel} · ${locationLabel}` : clientLabel],
      ['面积与户型', `约 ${areaM2} ㎡  ·  ${layoutLabel}`],
      ['设计风格', styleDisplayName],
      ['主案与日期', [brandCtx.leadDesigner ? `主案 ${brandCtx.leadDesigner}` : '', brief?.budgetWan !== undefined && Number.isFinite(brief.budgetWan) ? `预算约 ${brief.budgetWan} 万` : '', proposalDate].filter(Boolean).join('  ·  ')]
    ], { x: 0.65, startY: 4.32, step: 0.52, labelW: 1.35, valW: 3.55, lineW: 4.85, maxChars: 36 }, palette)
    s.addText(truncateText([brandCtx.studioName, brandCtx.contactLine].filter(Boolean).join('  ｜  '), 70), { x: 0.65, y: 6.92, w: 5.05, h: 0.32, fontSize: 8.5, color: palette.mutedHex })
  }

  // Slide 2 — 第一部分 · 需求复述与业主底线红线
  {
    slideCount++
    const s = addChrome(pres, palette, brandCtx, safeTitle, slideCount, 'PART 01 / BRIEF RECAP & MANDATORY REDLINES', '第一部分 · 需求复述与业主底线红线', {
      subtitle: `业主：${clientLabel}  ｜  户型：${layoutLabel}（约 ${areaM2} ㎡）  ｜  风格定调：${styleDisplayName}`
    })
    const mustHaves = brief?.mustHaves?.length ? brief.mustHaves.slice(0, 7) : [
      cleanText(brief?.nineDimensions?.peopleAndTime, '满足家庭日常起居与高频互动动线'),
      cleanText(brief?.nineDimensions?.circulationAndHabits, '动静分区清晰，保证玄关—餐厨—客卧顺手回流'),
      cleanText(brief?.nineDimensions?.storageAndItems, '定制高容量分类收纳体系，保持长居整洁')
    ]
    const equipmentList = brief?.equipmentList?.length ? brief.equipmentList : ['中央空调 / 全屋新风预留', '全屋净水与厨下专线', '智能多回路调光开关']

    addCard(s, pres, { x: 0.65, y: 1.48, w: 6.15, h: 5.32 }, palette)
    s.addText('九维度核心诉求与刚需功能清单', { x: 0.88, y: 1.65, w: 5.65, h: 0.32, fontSize: 13, bold: true, color: palette.brassHex })
    s.addText(mustHaves.map((it, i) => `${i + 1}. ${truncateText(it, 44)}`).join('\n'), { x: 0.88, y: 2.02, w: 5.68, h: 2.65, fontSize: 10.2, color: palette.fgHex, valign: 'top', paraSpaceAfter: 4 })
    s.addShape(pres.ShapeType.line, { x: 0.88, y: 4.78, w: 5.68, h: 0, line: { color: palette.borderHex, width: 0.6 } })
    s.addText('全屋前置设备与水电预留清单', { x: 0.88, y: 4.9, w: 5.65, h: 0.3, fontSize: 11.5, bold: true, color: palette.brassHex })
    s.addText(truncateText(equipmentList.slice(0, 12).map((e) => `▪ ${cleanText(e)}`).join('   '), 210), { x: 0.88, y: 5.24, w: 5.68, h: 1.4, fontSize: 9.8, color: palette.mutedHex, valign: 'top' })

    const hasMissing = Boolean(brief?.missingRiskItems?.length)
    const redlines = brief?.redlines?.length ? brief.redlines.slice(0, hasMissing ? 6 : 9) : ['暂未录入特殊否定红线项，请在阶段一任务书签字前再次向业主复核全屋禁忌事项。']
    addBulletPanel(s, pres, { x: 7.05, y: 1.48, w: 5.63, h: hasMissing ? 3.12 : 5.32 }, palette, {
      title: '业主绝对底线红线（绝不妥协项）',
      body: redlines.map((r, i) => (brief?.redlines?.length ? `✕ 红线 ${i + 1}：${truncateText(r, 42)}` : r)).join('\n'),
      titleColor: palette.crimsonHex, titleSize: 13.5, bodySize: 10.5, boldBody: Boolean(brief?.redlines?.length), paraSpaceAfter: 5,
      fill: palette.crimsonBgHex, border: palette.crimsonBorderHex, borderW: 1.4, accentLeft: palette.crimsonBorderHex, bodyOffsetY: 0.56
    })
    if (hasMissing && brief) {
      const riskText = brief.missingRiskItems.slice(0, 4).map((m) => `${m.severity === 'high' ? '【高风险】' : '【中风险】'}${cleanText(m.field)}：${truncateText(m.followUpQuestion, 38)}`).join('\n')
      addBulletPanel(s, pres, { x: 7.05, y: 4.78, w: 5.63, h: 2.02 }, palette, {
        title: `待补确认风险项（共 ${brief.missingRiskItems.length} 项 · 冻结前须追问）`, body: riskText, titleSize: 11.5, bodySize: 9.5, paraSpaceAfter: 3, border: palette.brassHex, borderW: 1, bodyOffsetY: 0.48
      })
    }
  }

  // Slide 3 — 第二部分 · 材质 × 色彩 × 灯光三板块风格意向板
  {
    slideCount++
    const s = addChrome(pres, palette, brandCtx, safeTitle, slideCount, 'PART 02 / STYLE MOODBOARD · MATERIAL × COLOR × LIGHTING', '第二部分 · 材质 × 色彩 × 灯光三板块风格意向板', {
      subtitle: `全屋风格定调：${styleDisplayName}  ·  ${cleanText(styleBible.subtitle, '统一材质与色温秩序')}`
    })
    const colW = 3.85
    const colH = 5.28
    const colY = 1.5
    const colXs = [0.65, 4.74, 8.83]
    ;['① 核心落地材质', '② 空间色彩体系', '③ 灯光色温与氛围策略'].forEach((t, i) => {
      addCard(s, pres, { x: colXs[i], y: colY, w: colW, h: colH }, palette, { accentTop: palette.brassHex })
      s.addText(t, { x: colXs[i] + 0.22, y: colY + 0.22, w: colW - 0.44, h: 0.34, fontSize: 13.5, bold: true, color: palette.brassHex })
    })

    const materials = brief?.stylePalette?.materials?.length ? brief.stylePalette.materials.slice(0, 5) : [styleBible.primaryWood, styleBible.primaryStone, styleBible.metalAccent]
    materials.forEach((mat, idx) => {
      const cy = colY + 0.7 + idx * 0.72
      addCard(s, pres, { x: colXs[0] + 0.22, y: cy, w: colW - 0.44, h: 0.6 }, palette, { fill: palette.subCardHex, borderW: 0.6, radius: 0.05 })
      s.addText(`CMF 0${idx + 1} · ${truncateText(mat, 34)}`, { x: colXs[0] + 0.36, y: cy + 0.08, w: colW - 0.72, h: 0.44, fontSize: 9.8, color: palette.fgHex, valign: 'middle' })
    })
    s.addText(`金属收口参考：${truncateText(styleBible.metalAccent, 38)}`, { x: colXs[0] + 0.22, y: colY + colH - 0.56, w: colW - 0.44, h: 0.42, fontSize: 9, color: palette.mutedHex, valign: 'bottom' })

    const colorLabels = brief?.stylePalette?.colors?.length ? brief.stylePalette.colors.slice(0, 6) : styleBible.swatches.map((hex, i) => `主色调 #${i + 1} (${hex.toUpperCase()})`)
    const colorRoles = ['大面基调色', '核心主题色', '空间强调色', '软装点缀色', '过渡中性色', '细节收口色']
    colorLabels.forEach((label, idx) => {
      const sy = colY + 0.72 + idx * 0.64
      const swatchHex = resolveColorSwatchHex(label, styleBible.swatches[idx % styleBible.swatches.length])
      s.addShape(pres.ShapeType.ellipse, { x: colXs[1] + 0.24, y: sy + 0.05, w: 0.42, h: 0.42, fill: { color: swatchHex }, line: { color: palette.borderHex, width: 0.9 } })
      s.addText(truncateText(label, 18), { x: colXs[1] + 0.8, y: sy + 0.03, w: colW - 1.05, h: 0.24, fontSize: 11, bold: true, color: palette.fgHex })
      s.addText(`${colorRoles[idx] || '辅色点缀'}  ·  #${swatchHex}`, { x: colXs[1] + 0.8, y: sy + 0.27, w: colW - 1.05, h: 0.22, fontSize: 8.8, color: palette.mutedHex })
    })
    s.addText('黄金配比建议：60% 墙顶基调 / 30% 柜体家具 / 10% 金属软装', { x: colXs[1] + 0.22, y: colY + colH - 0.56, w: colW - 0.44, h: 0.42, fontSize: 9, color: palette.mutedHex, valign: 'bottom' })

    const lightingNote = cleanText(brief?.stylePalette?.lightingNote, styleBible.lightingKelvin)
    addBulletPanel(s, pres, { x: colXs[2] + 0.22, y: colY + 0.72, w: colW - 0.44, h: 1.48 }, palette, {
      title: '全屋照明策略', body: truncateText(lightingNote, 115), titleSize: 10, bodySize: 10, fill: palette.subCardHex, borderW: 0.6, padX: 0.14, bodyOffsetY: 0.38
    })
    const lRed = (brief?.redlines || []).filter((r) => /灯|射灯|镜前|化妆|眩光|光/.test(r))
    const lRedText = lRed.length ? lRed.join('；') : /射灯|镜前|灯带/.test(lightingNote) ? '严格遵循镜前柔光灯带照明，镜前与床头严禁直照射灯造成面部阴影。' : `避免色温混杂与炫光直射；${cleanText(styleBible.forbidden, '全屋保持高显指 Ra≥95 防眩照明')}`
    addBulletPanel(s, pres, { x: colXs[2] + 0.22, y: colY + 2.38, w: colW - 0.44, h: 1.38 }, palette, {
      title: '灯光红线与防眩纪律', body: truncateText(lRedText, 95), titleColor: palette.crimsonHex, titleSize: 10, bodySize: 9.8, fill: palette.crimsonBgHex, border: palette.crimsonBorderHex, borderW: 1, padX: 0.14, bodyOffsetY: 0.38
    })
    s.addText('• 建议色温：3000K–3500K 暖中性防眩\n• 显色指数：Ra≥95（重点还原木纹/肤色/画作）\n• 智能控制：多回路分区情景调光（会客/用餐/起夜）', {
      x: colXs[2] + 0.24, y: colY + 3.92, w: colW - 0.48, h: 1.15, fontSize: 9.2, color: palette.mutedHex, valign: 'top'
    })
  }

  // Slide 4 — 第三部分 · 三案差异化对比总表
  {
    slideCount++
    const s = addChrome(pres, palette, brandCtx, safeTitle, slideCount, 'PART 03 / THREE-OPTION CONCEPT COMPARISON', '第三部分 · 三案差异化对比总表（解决什么 vs 牺牲什么）', {
      subtitle: '严守红线前提下对比 A / B / C 三套布局的核心收益与取舍代价，聚焦高效决策', titleSize: 21
    })
    const bodyRows: PptxGenJS.TableRow[] = conceptOptions.map((opt, idx) => {
      const isRec = Boolean(opt.recommended)
      const fill = isRec ? palette.brassSoftHex : idx % 2 === 0 ? palette.cardHex : palette.subCardHex
      const b = { type: 'solid' as const, pt: isRec ? 1.1 : 0.6, color: isRec ? palette.brassHex : palette.borderHex }
      const title = cleanText(opt.title, `方案 ${opt.optionId}`)
      const solves = opt.solves?.length ? opt.solves.slice(0, 3).map((x) => `✓ ${truncateText(x, 34)}`).join('\n') : '✓ 严格满足核心功能诉求'
      const sac = opt.sacrifices?.length ? opt.sacrifices.slice(0, 2).map((x) => `△ ${truncateText(x, 32)}`).join('\n') : '△ 常规工期与拆改取舍'
      return [
        tCell(isRec ? `★ 推荐\n${truncateText(title, 30)}` : truncateText(title, 32), fill, isRec ? palette.brassHex : palette.fgHex, b, { bold: true, fontSize: 9.5, margin: m6 }),
        tCell(truncateText(cleanText(opt.focusTag, '全屋优化'), 42), fill, palette.fgHex, b, { fontSize: 9, margin: m6 }),
        tCell(solves, fill, palette.fgHex, b, { fontSize: 8.8, valign: 'top', margin: m6 }),
        tCell(sac, fill, palette.mutedHex, b, { fontSize: 8.8, valign: 'top', margin: m6 }),
        tCell(truncateText(cleanText(opt.oneLineTradeoff, '平衡功能与成本'), 64), fill, palette.fgHex, b, { fontSize: 8.8, margin: m6 }),
        tCell(cleanText(opt.budgetRangeWan, '待测算'), fill, isRec ? palette.brassHex : palette.fgHex, b, { bold: true, fontSize: 9.8, align: 'center', margin: m6 })
      ]
    })
    s.addTable([tHeader(['方案名称', '定位策略', '解决核心痛点', '牺牲与妥协', '一句话取舍', '初步造价区间'], palette), ...bodyRows], {
      x: 0.55, y: 1.5, w: 12.23, colW: [1.95, 1.65, 2.75, 2.35, 2.28, 1.25], rowH: [0.46, 1.55, 1.55, 1.55].slice(0, 1 + bodyRows.length), autoPage: false
    })
  }

  // Slide 5 (条件页) — 基准平面 / 概念布局方案图展示
  if (resolvedPlanEntries.length > 0) {
    slideCount++
    const s = addChrome(pres, palette, brandCtx, safeTitle, slideCount, 'PART 03B / BASE CAD & CONCEPT FLOORPLAN', '基准平面 / 概念布局方案图展示')
    const uniquePlans: Array<{ url: string; asset: ResolvedPptxImage; options: ConceptOptionItem[] }> = []
    for (const entry of resolvedPlanEntries) {
      const ex = uniquePlans.find((u) => u.url === entry.url)
      if (ex) ex.options.push(entry.option)
      else uniquePlans.push({ url: entry.url, asset: entry.asset, options: [entry.option] })
    }
    if (uniquePlans.length === 1) {
      addContainedImage(s, pres, uniquePlans[0].asset, { x: 0.65, y: 1.28, w: 8.8, h: 5.42 }, palette, { pad: 0.12, rect: true })
      const refSummary = conceptOptions.map((o) => `${o.recommended ? '★ ' : ''}方案 ${o.optionId} · ${truncateText(cleanText(o.focusTag), 20)}\n${truncateText(cleanText(o.circulationSummary, o.oneLineTradeoff), 54)}`).join('\n\n')
      addBulletPanel(s, pres, { x: 9.68, y: 1.28, w: 3.0, h: 5.42 }, palette, { title: '平面基准动线说明', body: refSummary, titleSize: 12, bodySize: 9.2, bodyOffsetY: 0.6 })
    } else {
      const shown = uniquePlans.slice(0, 3)
      const gap = 0.24
      const cardW = (12.03 - gap * (shown.length - 1)) / shown.length
      shown.forEach((plan, idx) => {
        const cx = 0.65 + idx * (cardW + gap)
        const opt = plan.options[0]
        const isRec = plan.options.some((o) => o.recommended)
        addCard(s, pres, { x: cx, y: 1.28, w: cardW, h: 5.42 }, palette, { border: isRec ? palette.brassHex : palette.borderHex, borderW: isRec ? 1.5 : 0.9 })
        addContainedImage(s, pres, plan.asset, { x: cx + 0.14, y: 1.42, w: cardW - 0.28, h: 3.88 }, palette, { noFrame: true })
        s.addText(`${isRec ? '★ ' : ''}${truncateText(cleanText(opt.title, `方案 ${opt.optionId}`), 24)}`, { x: cx + 0.16, y: 5.42, w: cardW - 0.32, h: 0.32, fontSize: 10.5, bold: true, color: isRec ? palette.brassHex : palette.fgHex })
        s.addText(truncateText(cleanText(opt.oneLineTradeoff, opt.focusTag), 52), { x: cx + 0.16, y: 5.76, w: cardW - 0.32, h: 0.82, fontSize: 8.8, color: palette.mutedHex, valign: 'top' })
      })
    }
  }

  // Slide 6 — 第四部分 · 设计师推荐方案与三档造价
  {
    slideCount++
    const s = addChrome(pres, palette, brandCtx, safeTitle, slideCount, 'PART 04 / DESIGNER RECOMMENDATION & 3-TIER BUDGET', '第四部分 · 设计师推荐方案与理由 + 三档造价与取舍关系', { titleSize: 21 })
    const rec = conceptOptions.find((o) => o.recommended) || conceptOptions[0]
    addCard(s, pres, { x: 0.65, y: 1.24, w: 12.03, h: 1.72 }, palette, { fill: palette.brassSoftHex, border: palette.brassHex, borderW: 1.5, radius: 0.08 })
    s.addText(`★ 主案设计师推荐：${cleanText(rec.title, `方案 ${rec.optionId}`)}   ｜   参考造价区间：${cleanText(rec.budgetRangeWan, '待测算')}`, { x: 0.9, y: 1.38, w: 11.5, h: 0.36, fontSize: 13.5, bold: true, color: palette.brassHex })
    s.addText(`推荐理由：${truncateText(cleanText(rec.recommendReason, rec.oneLineTradeoff), 130)}`, { x: 0.9, y: 1.78, w: 11.5, h: 0.66, fontSize: 10.5, color: palette.fgHex, valign: 'top' })
    s.addText(`一句话取舍：${truncateText(cleanText(rec.oneLineTradeoff), 80)}`, { x: 0.9, y: 2.48, w: 11.5, h: 0.34, fontSize: 9.8, bold: true, color: palette.mutedHex })

    const wan = (unitPrice: number) => Math.round((areaM2 * unitPrice) / 1000) / 10
    const tierRowsData: Array<[string, string, string, string, string, boolean]> = [
      ['经济轻装', '¥2,200 / ㎡', `约 ¥${wan(2200)} 万`, '环保乳胶漆 + 实木复合地板 + 常规板式定制柜 + 基础防眩灯光', '严守预算上限，保留全部核心刚需与红线，削减墙面造型与大面石材', false],
      ['品质精装（推荐）', '¥3,800 / ㎡', `约 ¥${wan(3800)} 万`, '轻法式/实木护墙线条 + 天然岩板/洞石 + 锁牌五金高定柜 + 镜前柔光灯带与多回路调光', '颜值、耐用度与 10 年居住体验综合性价比最优，完整匹配主案推荐方案', true],
      ['私宅高定', '¥6,200 / ㎡', `约 ¥${wan(6200)} 万`, '对纹天然奢石大板 + 进口鱼骨拼实木 + 恒温大酒柜/防尘展柜 + 全宅智能调光与原创软装', '追求极致工艺收口与收藏级私宅气场，需预留较长主材与定制周期', false]
    ]
    const budgetRows: PptxGenJS.TableRow[] = tierRowsData.map(([tier, unit, total, spec, tradeoff, hi], idx) => {
      const fill = hi ? palette.brassSoftHex : idx % 2 === 0 ? palette.cardHex : palette.subCardHex
      const b = { type: 'solid' as const, pt: hi ? 1.1 : 0.6, color: hi ? palette.brassHex : palette.borderHex }
      return [
        tCell(tier, fill, hi ? palette.brassHex : palette.fgHex, b, { bold: true, fontSize: 10, align: 'center', margin: m6 }),
        tCell(unit, fill, palette.fgHex, b, { fontSize: 9.8, align: 'center', margin: m6 }),
        tCell(total, fill, hi ? palette.brassHex : palette.fgHex, b, { bold: true, fontSize: 11, align: 'center', margin: m6 }),
        tCell(spec, fill, palette.fgHex, b, { fontSize: 9, margin: m6 }),
        tCell(tradeoff, fill, palette.mutedHex, b, { fontSize: 9, margin: m6 })
      ]
    })
    s.addTable([tHeader(['造价档位', '综合单价参考', `按 ${areaM2} ㎡ 估算总额`, '核心主材与设备配置', '取舍与适配建议'], palette), ...budgetRows], {
      x: 0.65, y: 3.18, w: 12.03, colW: [1.85, 1.5, 1.85, 3.83, 3.0], rowH: [0.44, 0.92, 0.98, 0.92], autoPage: false
    })
    s.addText('注：详细工程分项、主材含损采购总表、独立锁牌防替换五金表与水电点位请见配套导出的《全屋造价与6表联动BOM.xlsx》。', { x: 0.65, y: 6.56, w: 12.03, h: 0.3, fontSize: 9, color: palette.mutedHex })
  }

  // 条件页 — 预算减配优化对照表
  if (appliedTradeoffs.length > 0) {
    slideCount++
    addBudgetTradeoffSlide(pres, safeTitle, slideCount, areaM2, palette, brandCtx, appliedTradeoffs, request.targetBudgetWan ?? brief?.budgetWan)
  }

  // Slides 7..N — 核心空间效果图意向展示页（上限 12 页）
  const cappedRenders = resolvedRenders.slice(0, 12)
  cappedRenders.forEach((render, idx) => {
    slideCount++
    const metaBody = [
      `• 风格：${styleDisplayName}`,
      `• 材质：${truncateText(brief?.stylePalette?.materials?.[0] || styleBible.primaryWood, 24)}`,
      `• 灯光：${truncateText(brief?.stylePalette?.lightingNote || styleBible.lightingKelvin, 26)}`
    ].join('\n')
    addRenderShowcaseSlide(pres, render, idx, cappedRenders.length, palette, brandCtx, safeTitle, slideCount, '统一风格与红线约束', metaBody)
  })

  // Final Part Slide — 第五部分 · 确认冻结节点与四阶段项目时间表
  {
    slideCount++
    const timeMeta = [
      cleanText(brief?.handoverDate) ? `交房节点：${cleanText(brief?.handoverDate)}` : '',
      cleanText(brief?.moveInDate) ? `计划入住：${cleanText(brief?.moveInDate)}` : '',
      '遵循“一阶段一冻结”原则，签字后锁定当期成果，避免施工期返工与预算失控'
    ].filter(Boolean).join('  ｜  ')
    const s = addChrome(pres, palette, brandCtx, safeTitle, slideCount, 'PART 05 / FREEZE MILESTONES & 4-STAGE PROJECT SCHEDULE', '第五部分 · 确认冻结节点与四阶段项目时间表', { subtitle: timeMeta })

    const milestones: Array<[string, string, string, string]> = [
      ['阶段一 需求定向与量房', '九维度《设计任务书》、红线底线清单、现场复尺与原始结构校核', '第 1–2 周', '业主确认九维度需求、缺失追问项与底线红线并签字定调'],
      ['阶段二 概念方案冻结', 'A/B/C 三案差异化对比、五段式商业提案、核心空间效果图意向', '第 3–4 周', '选定唯一平面布局方案与造价档位，签字冻结不再大改格局'],
      ['阶段三 深化图纸/材料/预算会审', '9 项施工图全套校审、6 表联动预算/主材/锁牌五金表、主材留样', '第 5–8 周', '三方图纸会审通过 + 主材留样签字 + 工程预算锁定封存'],
      ['阶段四 施工交底与软装竣工', '四方开工交底、6 节点隐蔽验收留档、变更签证台账、交付 6 项自查', '第 9–24 周', '隐蔽留档齐全、变更签证闭环、软装摆场与竣工验收交付']
    ]
    const m68: [number, number, number, number] = [6, 8, 6, 8]
    const scheduleRows: PptxGenJS.TableRow[] = milestones.map(([stage, deliv, dur, gate], idx) => {
      const cur = idx === 1
      const fill = cur ? palette.brassSoftHex : idx % 2 === 0 ? palette.cardHex : palette.subCardHex
      const b = { type: 'solid' as const, pt: cur ? 1.1 : 0.6, color: cur ? palette.brassHex : palette.borderHex }
      return [
        tCell(stage, fill, cur ? palette.brassHex : palette.fgHex, b, { bold: true, fontSize: 10, margin: m68 }),
        tCell(deliv, fill, palette.fgHex, b, { fontSize: 9.3, margin: m68 }),
        tCell(dur, fill, palette.brassHex, b, { bold: true, fontSize: 9.8, align: 'center', margin: m6 }),
        tCell(gate, fill, palette.fgHex, b, { fontSize: 9.3, margin: m68 })
      ]
    })
    s.addTable([tHeader(['项目阶段', '核心交付成果', '预计周期', '签字冻结门控（下一阶段准入条件）'], palette), ...scheduleRows], {
      x: 0.65, y: 1.5, w: 12.03, colW: [2.65, 4.15, 1.38, 3.85], rowH: [0.44, 0.84, 0.84, 0.84, 0.84], autoPage: false
    })
    addCard(s, pres, { x: 0.65, y: 5.52, w: 12.03, h: 1.24 }, palette, { border: palette.brassHex, borderW: 1.3 })
    s.addText('概念方案冻结确认栏（签字即锁定选定平面方案、风格色板与预算档位，进入阶段三施工图深化）', { x: 0.9, y: 5.66, w: 11.5, h: 0.3, fontSize: 10.5, bold: true, color: palette.brassHex })
    s.addText('选定冻结方案：☐ 方案 A   ☐ 方案 B   ☐ 方案 C      ｜      方案冻结签字：__________  日期：____年__月__日', { x: 0.9, y: 6.1, w: 11.5, h: 0.44, fontSize: 12, bold: true, color: palette.fgHex, valign: 'middle' })
  }

  if (brandCtx.hasContactCard) {
    slideCount++
    addBrandClosingContactSlide(pres, safeTitle, slideCount, palette, brandCtx)
  }
  return slideCount
}

// ===========================================================================
// Public Entry Point: 'five-part-proposal' & 'gallery' Modes
// ===========================================================================

/**
 * 导出真正可二次编辑的原生 PowerPoint (.pptx) 建筑/室内全案提案演示稿（基于 PptxGenJS，零外部软件依赖）
 */
export async function exportEditablePptxDeck(
  request: PptxDeckExportRequest,
  projectDir: string,
  options?: { resolveProtocolBytes?: ProtocolBytesResolver }
): Promise<PptxDeckExportResult> {
  const safeTitle = cleanText(request.projectTitle, '全屋空间设计概念提案')
  const brandCtx = await resolvePptxBrandContext(request.brandProfile)
  const appliedTradeoffs: BudgetTradeoffItem[] = Array.isArray(request.budgetTradeoffs)
    ? request.budgetTradeoffs.filter((t) => Boolean(t && t.applied))
    : []

  const pres = new PptxGenJS()
  pres.layout = 'LAYOUT_WIDE'
  pres.author = brandCtx.leadDesigner ? `${brandCtx.studioName} · ${brandCtx.leadDesigner}` : brandCtx.studioName
  pres.company = brandCtx.studioName
  pres.title = safeTitle

  const palette = request.theme === 'ivory' ? THEMES.ivory : THEMES.obsidian
  const areaM2 = normalizeArea(request.areaM2 !== undefined ? request.areaM2 : request.brief?.areaM2)
  const styleBible = (request.styleBibleId && STYLE_BIBLE_PRESETS.find((b) => b.id === request.styleBibleId)) || STYLE_BIBLE_PRESETS[0]

  const resolvedRenders: ResolvedRenderSlideItem[] = []
  for (const r of request.renders || []) {
    const asset = await resolveImageToPptxAsset(r.url, options?.resolveProtocolBytes)
    if (asset) {
      resolvedRenders.push({
        title: cleanText(r.title, '空间效果图'),
        roomTag: cleanText(r.roomTag, '空间方案'),
        notes: cleanText(r.notes, '严格锁定原始建筑结构与自然光影关系，材质与灯光色温保持全屋统一。'),
        ...asset
      })
    }
  }

  const writeDeck = async (slideCount: number, suffix: string): Promise<PptxDeckExportResult> => {
    const outDir = join(projectDir, 'presentations')
    mkdirSync(outDir, { recursive: true })
    const pptxPath = join(outDir, `${safeFileName(safeTitle, '全案设计提案')}_${suffix}_${buildExportStamp()}.pptx`)
    await pres.writeFile({ fileName: pptxPath })
    return { pptxPath, slideCount, bytes: statSync(pptxPath).size, theme: request.theme || 'obsidian' }
  }

  const useFivePartProposal =
    request.mode === 'five-part-proposal' ||
    (request.mode !== 'gallery' && (Boolean(request.brief) || (Array.isArray(request.conceptOptions) && request.conceptOptions.length > 0)))

  if (useFivePartProposal) {
    const slideCount = await buildFivePartCommercialProposalSlides(
      pres, request, safeTitle, areaM2, styleBible, palette, brandCtx, appliedTradeoffs, resolvedRenders, options?.resolveProtocolBytes
    )
    return writeDeck(slideCount, '五段式概念提案')
  }

  // Mode B: Gallery Deck ('gallery')
  let slideCount = 0

  // Slide 1: 封面页
  {
    const s = pres.addSlide()
    slideCount++
    s.background = { color: palette.bgHex }
    if (resolvedRenders[0]) {
      const coverBox: Box = { x: 5.7, y: 0.55, w: 7.1, h: 6.4 }
      addContainedImage(s, pres, resolvedRenders[0], coverBox, palette, { noFrame: true, cover: true })
      s.addShape(pres.ShapeType.rect, { ...coverBox, line: { color: palette.brassHex, width: 1 } })
    }
    addBrandLockup(s, pres, brandCtx, palette, 0.7, 0.42, 4.8, 0.56)
    s.addShape(pres.ShapeType.rect, { x: 0.7, y: 1.25, w: 0.65, h: 0.06, fill: { color: palette.brassHex } })
    s.addText('ARCHITECTURAL CONCEPT PROPOSAL · 全案设计提案', { x: 0.7, y: 1.48, w: 4.8, h: 0.35, fontSize: 10, color: palette.brassHex, bold: true, charSpacing: 1.5 })
    s.addText(safeTitle, { x: 0.7, y: 1.95, w: 4.75, h: 1.4, fontSize: 30, bold: true, color: palette.fgHex, valign: 'top' })
    s.addText(cleanText(request.subtitle, `${styleBible.nameZh}  ·  约 ${areaM2} ㎡全屋空间规划与实景效果提案`), { x: 0.7, y: 3.45, w: 4.7, h: 0.75, fontSize: 13, color: palette.mutedHex })
    addMetaRows(s, pres, [
      ['设计风格体系', styleBible.nameZh],
      ['预估套内面积', `${areaM2} ㎡`],
      ['主案设计师', brandCtx.leadDesigner],
      ['空间与日期', `${resolvedRenders.length} 视角  ·  ${new Date().toISOString().slice(0, 10)}`]
    ], { x: 0.7, startY: 4.6, step: 0.46, labelW: 1.6, valW: 3.1, lineW: 4.6, maxChars: 30 }, palette)
    s.addText(truncateText([brandCtx.studioName, brandCtx.contactLine].filter(Boolean).join('  ｜  '), 68), { x: 0.7, y: 6.85, w: 4.85, h: 0.3, fontSize: 8.8, color: palette.mutedHex })
  }

  // Slide 2: 全屋风格圣经 & CMF 主材色板页
  {
    slideCount++
    const s = addChrome(pres, palette, brandCtx, safeTitle, slideCount, '01 / STYLE BIBLE & CMF MATERIAL BOARD', `全屋风格圣经 · ${styleBible.nameZh}`, {
      subtitle: styleBible.subtitle, x: 0.7, tagY: 0.5, titleY: 0.85, subtitleY: 1.42, titleSize: 24, tagSize: 10, charSpacing: 1.4
    })
    styleBible.swatches.forEach((hex, idx) => {
      const x = 0.7 + idx * 3.05
      addCard(s, pres, { x, y: 2.05, w: 2.8, h: 1.6 }, palette, { fill: hex.replace('#', ''), borderW: 1, radius: 0.08 })
      s.addText(`主色调 #${idx + 1}  ·  ${hex.toUpperCase()}`, { x, y: 3.74, w: 2.8, h: 0.3, fontSize: 10, bold: true, color: palette.fgHex })
    })
    const specs: Array<[string, string]> = [
      ['主木饰面与地板', styleBible.primaryWood], ['主石材与墙面体系', styleBible.primaryStone], ['五金与金属收口', styleBible.metalAccent],
      ['灯光色温与氛围策略', styleBible.lightingKelvin], ['落地避坑红线（禁忌项）', styleBible.forbidden]
    ]
    specs.forEach(([label, val], idx) => {
      const x = idx < 3 ? 0.7 : 6.8
      const y = 4.35 + (idx < 3 ? idx : idx - 3) * 0.92
      addCard(s, pres, { x, y, w: 5.8, h: 0.78 }, palette, { borderW: 0.75 })
      s.addText(label, { x: x + 0.18, y: y + 0.1, w: 5.44, h: 0.24, fontSize: 10, bold: true, color: palette.brassHex })
      s.addText(val, { x: x + 0.18, y: y + 0.36, w: 5.44, h: 0.34, fontSize: 11, color: palette.fgHex })
    })
  }

  // Slides 3..N: 逐空间大图展示页
  resolvedRenders.forEach((render, idx) => {
    slideCount++
    addRenderShowcaseSlide(
      pres, render, idx, resolvedRenders.length, palette, brandCtx, safeTitle, slideCount, '统一材质约束',
      `• ${styleBible.primaryWood}\n• ${styleBible.primaryStone}\n• ${styleBible.lightingKelvin}`, 10.5, 9.5
    )
  })

  // Budget Overview Slide
  {
    slideCount++
    const s = addChrome(pres, palette, brandCtx, safeTitle, slideCount, 'BUDGET OVERVIEW & NEXT STEPS', `全屋三档造价初估参考（按套内 ${areaM2} ㎡测算）`, {
      x: 0.7, tagY: 0.5, titleY: 0.85, titleSize: 22, tagSize: 10, charSpacing: 1.4
    })
    const wan = (unitPrice: number) => Math.round((areaM2 * unitPrice) / 1000) / 10
    const tiers = [
      { name: '经济轻装档', unit: '¥2,200 / ㎡', total: `约 ¥${wan(2200)} 万`, desc: '环保乳胶漆 + 实木复合地板 + 成品基础灯具与常规板式定制柜体，高性价比落地。' },
      { name: '意式轻奢档（推荐）', unit: '¥3,800 / ㎡', total: `约 ¥${wan(3800)} 万`, desc: '烟熏橡木饰面 + 天然岩板/大理石背景 + 全屋无主灯线性光 + 高定肤感/茶玻定制柜体。' },
      { name: '顶豪高定档', unit: '¥6,200 / ㎡', total: `约 ¥${wan(6200)} 万`, desc: '对纹天然奢石大板 + 进口鱼骨拼实木 + 全屋智能调光系统 + 设计师款原创家具灯具。' }
    ]
    tiers.forEach((tier, i) => {
      const x = 0.7 + i * 4.05
      const isRec = i === 1
      addCard(s, pres, { x, y: 1.55, w: 3.8, h: 3.25 }, palette, { border: isRec ? palette.brassHex : palette.borderHex, borderW: isRec ? 1.8 : 0.8, radius: 0.08 })
      s.addText(tier.name, { x: x + 0.22, y: 1.78, w: 3.35, h: 0.36, fontSize: 15, bold: true, color: isRec ? palette.brassHex : palette.fgHex })
      s.addText(tier.total, { x: x + 0.22, y: 2.24, w: 3.35, h: 0.52, fontSize: 26, bold: true, color: palette.fgHex })
      s.addText(`折合综合单价 ${tier.unit}`, { x: x + 0.22, y: 2.82, w: 3.35, h: 0.28, fontSize: 10.5, color: palette.brassHex })
      s.addText(tier.desc, { x: x + 0.22, y: 3.22, w: 3.35, h: 1.35, fontSize: 10.5, color: palette.mutedHex, valign: 'top' })
    })
    s.addText('注：详细分项单价、12区家具 BOM 尺寸及水电点位表请见配套导出的《全屋三档造价与BOM清单.xlsx》；本 PPT 全部文字、色板与图片均可在 PowerPoint / Keynote / WPS 中自由二次编辑。', {
      x: 0.7, y: 4.95, w: 11.9, h: 0.48, fontSize: 9.8, color: palette.mutedHex
    })
    if (appliedTradeoffs.length === 0 && brandCtx.hasContactCard) {
      addCard(s, pres, { x: 0.7, y: 5.52, w: 11.9, h: 1.28 }, palette, { border: palette.brassHex, borderW: 1.1, radius: 0.08 })
      const cardTextW = brandCtx.qrAsset ? 9.8 : 11.4
      s.addText(`${brandCtx.studioName}  ·  THANK YOU · 期待共筑理想居所`, { x: 0.96, y: 5.66, w: cardTextW, h: 0.34, fontSize: 13, bold: true, color: palette.brassHex })
      const detail = [brandCtx.leadDesigner ? `主案设计师：${brandCtx.leadDesigner}` : '', brandCtx.contactPhone ? `联系电话：${brandCtx.contactPhone}` : '', brandCtx.wechatId ? `微信对接：${brandCtx.wechatId}` : ''].filter(Boolean).join('   ｜   ')
      s.addText(truncateText(detail || brandCtx.tagline, 90), { x: 0.96, y: 6.06, w: cardTextW, h: 0.28, fontSize: 10.5, bold: true, color: palette.fgHex })
      s.addText(truncateText(brandCtx.tagline, 80), { x: 0.96, y: 6.38, w: cardTextW, h: 0.26, fontSize: 9, color: palette.mutedHex })
      if (brandCtx.qrAsset) addContainedImage(s, pres, brandCtx.qrAsset, { x: 11.35, y: 5.64, w: 1.04, h: 1.04 }, palette, { noFrame: true })
    } else {
      s.addText(`${brandCtx.studioName}  ·  THANK YOU · 期待共筑理想居所`, { x: 0.7, y: 6.18, w: 11.9, h: 0.45, fontSize: 14, bold: true, color: palette.brassHex, align: 'center', charSpacing: 1.6 })
    }
  }

  if (appliedTradeoffs.length > 0) {
    slideCount++
    addBudgetTradeoffSlide(pres, safeTitle, slideCount, areaM2, palette, brandCtx, appliedTradeoffs, request.targetBudgetWan ?? request.brief?.budgetWan)
    if (brandCtx.hasContactCard) {
      slideCount++
      addBrandClosingContactSlide(pres, safeTitle, slideCount, palette, brandCtx)
    }
  }

  return writeDeck(slideCount, '可编辑提案')
}
