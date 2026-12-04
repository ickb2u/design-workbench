import { existsSync, mkdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import PptxGenJS from 'pptxgenjs'
import { STYLE_BIBLE_PRESETS, type StyleBiblePreset } from '../../shared/assets/fixtureStyleCatalog'
import type { PptxDeckExportRequest, PptxDeckExportResult } from '../../shared/bridgeApi'
import type { ConceptOptionItem, DesignBriefIR } from '../../shared/sop/designerSopTypes'
import {
  DEFAULT_STUDIO_BRAND,
  type BudgetTradeoffItem,
  type StudioBrandProfile
} from '../../shared/sop/studioToolkitTypes'
import {
  detectImageMimeFromMagic,
  fetchSafePublicHttpsImage,
  transcodeWebpToPngViaFfmpeg
} from '../security/safeHttpsImageFetch'

function normalizeAreaM2(raw: unknown): number {
  if (raw === undefined || raw === null || raw === '') return 160
  const n = Number(raw)
  if (!Number.isFinite(n)) return 160
  return Math.max(25, Math.min(10000, n))
}

function safeFileName(raw: string): string {
  return (
    (raw || '全案设计提案')
      .replace(/[^\w\u4e00-\u9fa5-]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 32) || '全案设计提案'
  )
}

interface ElectronNativeImageLike {
  createFromBuffer: (buf: Buffer) => {
    isEmpty: () => boolean
    getSize: () => { width: number; height: number }
    toPNG: () => Buffer
  }
}

let cachedNativeImage: ElectronNativeImageLike | null | undefined

async function getElectronNativeImage(): Promise<ElectronNativeImageLike | null> {
  if (cachedNativeImage !== undefined) return cachedNativeImage
  if (!process.versions?.electron) {
    cachedNativeImage = null
    return null
  }
  try {
    const mod = (await import('electron')) as { nativeImage?: ElectronNativeImageLike }
    cachedNativeImage = mod?.nativeImage ?? null
  } catch {
    cachedNativeImage = null
  }
  return cachedNativeImage
}

function isPngBuffer(buf: Buffer): boolean {
  return (
    buf.length >= 24 &&
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  )
}

function isJpegBuffer(buf: Buffer): boolean {
  return buf.length >= 4 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff
}

function isWebpBuffer(buf: Buffer): boolean {
  return (
    buf.length >= 12 &&
    buf[0] === 0x52 &&
    buf[1] === 0x49 &&
    buf[2] === 0x46 &&
    buf[3] === 0x46 &&
    buf[8] === 0x57 &&
    buf[9] === 0x45 &&
    buf[10] === 0x42 &&
    buf[11] === 0x50
  )
}

function isSvgBuffer(buf: Buffer): boolean {
  const head = buf.subarray(0, Math.min(buf.length, 512)).toString('utf-8').trimStart().toLowerCase()
  return head.startsWith('<svg') || (head.startsWith('<?xml') && head.includes('<svg'))
}

function detectImageFormat(
  buf: Buffer,
  declaredMime?: string,
  filePath?: string
): 'image/png' | 'image/jpeg' | 'image/webp' | 'image/svg+xml' | null {
  if (isPngBuffer(buf)) return 'image/png'
  if (isJpegBuffer(buf)) return 'image/jpeg'
  if (isWebpBuffer(buf)) return 'image/webp'
  if (isSvgBuffer(buf)) return 'image/svg+xml'
  const lower = (declaredMime || '').toLowerCase()
  if (lower.includes('webp')) return 'image/webp'
  if (lower.includes('svg')) return 'image/svg+xml'
  if (lower.includes('jpeg') || lower.includes('jpg')) return 'image/jpeg'
  if (lower.includes('png')) return 'image/png'
  if (filePath) {
    if (/\.webp$/i.test(filePath)) return 'image/webp'
    if (/\.svg$/i.test(filePath)) return 'image/svg+xml'
    if (/\.jpe?g$/i.test(filePath)) return 'image/jpeg'
    if (/\.png$/i.test(filePath)) return 'image/png'
  }
  return null
}

function parsePngOrJpegDimensions(buf: Buffer): { width: number; height: number } | null {
  if (isPngBuffer(buf) && buf.toString('ascii', 12, 16) === 'IHDR') {
    const width = buf.readUInt32BE(16)
    const height = buf.readUInt32BE(20)
    if (width > 0 && height > 0) return { width, height }
  }
  if (isJpegBuffer(buf)) {
    let offset = 2
    while (offset + 1 < buf.length) {
      while (offset < buf.length && buf[offset] === 0xff) offset++
      if (offset >= buf.length) break
      const marker = buf[offset++]
      if (marker === 0xd9 || marker === 0xda) break
      if ((marker >= 0xd0 && marker <= 0xd8) || marker === 0x01) continue
      if (offset + 2 > buf.length) break
      const segLen = buf.readUInt16BE(offset)
      if (segLen < 2 || offset + segLen > buf.length) break
      const isSof =
        (marker >= 0xc0 && marker <= 0xc3) ||
        (marker >= 0xc5 && marker <= 0xc7) ||
        (marker >= 0xc9 && marker <= 0xcb) ||
        (marker >= 0xcd && marker <= 0xcf)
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

interface ResolvedPptxImage {
  data: string
  width?: number
  height?: number
}

async function normalizeBufferForPptx(
  buf: Buffer,
  declaredMime?: string,
  filePath?: string
): Promise<ResolvedPptxImage | null> {
  if (buf.length === 0) return null
  const magicMime = detectImageMimeFromMagic(buf)
  const fmt =
    magicMime === 'image/png' ||
    magicMime === 'image/jpeg' ||
    magicMime === 'image/webp' ||
    magicMime === 'image/svg+xml'
      ? magicMime
      : detectImageFormat(buf, declaredMime, filePath)
  if (!fmt) return null

  const ni = await getElectronNativeImage()

  if (fmt === 'image/webp' || fmt === 'image/svg+xml') {
    if (fmt === 'image/webp' && !isWebpBuffer(buf)) return null
    if (fmt === 'image/svg+xml' && !isSvgBuffer(buf)) return null

    let pngBuf: Buffer | null = null
    let dims: { width: number; height: number } | null = null

    if (ni) {
      try {
        const img = ni.createFromBuffer(buf)
        if (!img.isEmpty()) {
          const candidate = img.toPNG()
          if (isPngBuffer(candidate)) {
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
      if (transcoded && isPngBuffer(transcoded)) {
        pngBuf = transcoded
      }
    }

    if (!pngBuf) return null
    if (!dims) {
      dims = parsePngOrJpegDimensions(pngBuf)
    }

    return {
      data: `data:image/png;base64,${pngBuf.toString('base64')}`,
      ...(dims ? { width: dims.width, height: dims.height } : {})
    }
  }

  // Verify actual PNG/JPEG payload rather than blindly forging MIME
  if (fmt === 'image/png' && !isPngBuffer(buf)) return null
  if (fmt === 'image/jpeg' && !isJpegBuffer(buf)) return null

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
  if (!dims) {
    dims = parsePngOrJpegDimensions(buf)
  }

  return {
    data: `data:${fmt};base64,${buf.toString('base64')}`,
    ...(dims ? { width: dims.width, height: dims.height } : {})
  }
}

async function resolveImageToPptxAsset(
  rawUrl: string,
  resolveProtocolBytes?: (url: string) => Promise<{ bytes: Uint8Array; mimeType: string } | null>
): Promise<ResolvedPptxImage | null> {
  const src = typeof rawUrl === 'string' ? rawUrl.trim() : ''
  if (!src) return null

  if (/^data:image\//i.test(src)) {
    const match = src.match(/^data:(image\/[a-z0-9.+-]+)(;base64)?,([\s\S]*)$/i)
    if (!match) return null
    const mime = match[1].toLowerCase()
    const isBase64 = Boolean(match[2])
    try {
      const buf = isBase64 ? Buffer.from(match[3], 'base64') : Buffer.from(decodeURIComponent(match[3]), 'utf-8')
      return await normalizeBufferForPptx(buf, mime)
    } catch {
      return null
    }
  }

  if (/^file:\/\//i.test(src)) {
    try {
      const localPath = fileURLToPath(src)
      if (existsSync(localPath) && statSync(localPath).isFile()) {
        return await normalizeBufferForPptx(readFileSync(localPath), undefined, localPath)
      }
    } catch {
      return null
    }
    return null
  }

  if (/^https:\/\//i.test(src)) {
    try {
      const fetched = await fetchSafePublicHttpsImage(src)
      return await normalizeBufferForPptx(fetched.bytes, fetched.mimeType)
    } catch {
      return null
    }
  }

  if (/^http:\/\//i.test(src)) {
    return null
  }

  if (resolveProtocolBytes && /^[a-z0-9-]+:\/\//i.test(src)) {
    try {
      const upgraded = src.replace(/\/thumbnail(\?.*)?$/, '/preview$1')
      let fetched = await resolveProtocolBytes(upgraded)
      if ((!fetched || fetched.bytes.length === 0) && upgraded !== src) {
        fetched = await resolveProtocolBytes(src)
      }
      if (fetched && fetched.bytes.length > 0) {
        return await normalizeBufferForPptx(Buffer.from(fetched.bytes), fetched.mimeType)
      }
    } catch {
      return null
    }
    return null
  }

  try {
    if (existsSync(src) && statSync(src).isFile()) {
      return await normalizeBufferForPptx(readFileSync(src), undefined, src)
    }
  } catch {
    return null
  }
  return null
}

function fitContainBox(
  frame: { x: number; y: number; w: number; h: number },
  natW?: number,
  natH?: number
): { x: number; y: number; w: number; h: number } {
  if (!natW || !natH || natW <= 0 || natH <= 0) return { ...frame }
  const imgAspect = natW / natH
  const frameAspect = frame.w / frame.h
  let w = frame.w
  let h = frame.h
  if (imgAspect > frameAspect) {
    w = frame.w
    h = frame.w / imgAspect
  } else {
    h = frame.h
    w = frame.h * imgAspect
  }
  return {
    x: frame.x + (frame.w - w) / 2,
    y: frame.y + (frame.h - h) / 2,
    w,
    h
  }
}

interface ResolvedRenderSlideItem {
  title: string
  roomTag: string
  notes: string
  data: string
  width?: number
  height?: number
}

interface ProposalThemePalette {
  isLight: boolean
  bgHex: string
  cardHex: string
  subCardHex: string
  fgHex: string
  mutedHex: string
  brassHex: string
  brassSoftHex: string
  borderHex: string
  crimsonHex: string
  crimsonBgHex: string
  crimsonBorderHex: string
  tableHeaderBgHex: string
  tableHeaderFgHex: string
}

function cleanText(raw: unknown, fallback = ''): string {
  if (typeof raw !== 'string') return fallback
  const trimmed = raw.trim()
  if (!trimmed || trimmed === 'undefined' || trimmed === 'null') return fallback
  return trimmed
}

function truncateText(raw: string, maxChars: number): string {
  const s = cleanText(raw)
  if (s.length <= maxChars) return s
  return `${s.slice(0, Math.max(1, maxChars - 1))}…`
}

const NAMED_COLOR_SWATCH_MAP: Array<[RegExp, string]> = [
  [/深蓝|藏蓝|海军蓝|navy|deep\s*blue/i, '1E3A5F'],
  [/牛仔|denim/i, '4A6B8A'],
  [/雾霾蓝|灰蓝|蓝/i, '6D859B'],
  [/纯白|奶白|象牙白|米白|珍珠白|白色|white/i, 'F7F5F0'],
  [/浅灰|高级灰|烟灰|云灰|浅灰色|light\s*gray/i, 'D4D7DC'],
  [/深灰|炭灰|铁灰|dark\s*gray/i, '4B5059'],
  [/黑色|纯黑|哑光黑|炭黑|black/i, '1C1D21'],
  [/米色|卡其|暖米|杏色|beige|cream/i, 'EAE0D0'],
  [/胡桃木|深木|烟熏木|walnut/i, '5C4332'],
  [/原木|橡木|暖木|oak|wood/i, 'A68059'],
  [/香槟金|黄铜|拉丝金|金色|brass|gold/i, 'C8A45E'],
  [/墨绿|森林绿|橄榄绿|green/i, '3E5641'],
  [/陶土|焦糖|砖红|暖棕|terracotta/i, 'A85B3B'],
  [/酒红|勃艮第|深红|burgundy/i, '6E2632']
]

function resolveColorSwatchHex(colorLabel: string, fallbackHex: string): string {
  const cleaned = cleanText(colorLabel)
  const hexMatch = cleaned.match(/^#?([0-9a-fA-F]{6})$/)
  if (hexMatch) return hexMatch[1].toUpperCase()
  for (const [pattern, hex] of NAMED_COLOR_SWATCH_MAP) {
    if (pattern.test(cleaned)) return hex
  }
  return fallbackHex.replace('#', '').toUpperCase()
}

function buildFallbackConceptOptions(areaM2: number, brief?: DesignBriefIR): ConceptOptionItem[] {
  const baseWan =
    brief?.budgetWan !== undefined && Number.isFinite(brief.budgetWan) && brief.budgetWan > 0
      ? brief.budgetWan
      : Math.round((areaM2 * 3800) / 10000)
  const clampWan = (v: number) => Math.max(15, Math.round(v))
  const styleLabel = cleanText(brief?.stylePalette?.styleName, '现代品质私宅')

  return [
    {
      optionId: 'A',
      title: '方案 A · 设计师基准均衡方案',
      source: 'designer-cad',
      focusTag: '动线均衡 · 拆改克制 · 严守红线',
      circulationSummary: '尊重原始承重格局，均衡客餐厅、厨房与卧室功能动线，施工落地风险最低。',
      solves: ['100% 落实业主核心刚需与底线红线', '土建拆改克制，工期与造价最可控'],
      sacrifices: ['展示柜体与次卫拓展尺度相对克制'],
      oneLineTradeoff: '最稳健可控的基准布局，拆改成本最低，功能均衡。',
      budgetRangeWan: `${clampWan(baseWan * 0.92)}–${clampWan(baseWan * 1.04)} 万`
    },
    {
      optionId: 'B',
      title: '方案 B · 极致收纳与公区气场优先方案',
      source: 'ai-variant',
      focusTag: `${styleLabel} · 高密收纳 · 视觉焦点`,
      circulationSummary: '通过玄关—餐厅整墙定制与套房衣帽间重组，放大高频居家储物与仪式感。',
      solves: ['入户、餐边/酒柜与主卧衣帽间收纳体量全面翻倍', '动静分区更清晰，长居 10 年依然整洁'],
      sacrifices: ['定制柜体与锁牌五金占比增加约 10%–15%'],
      oneLineTradeoff: '适度提升定制柜预算，根治全屋收纳与公区颜值痛点。',
      budgetRangeWan: `${clampWan(baseWan * 1.04)}–${clampWan(baseWan * 1.18)} 万`,
      recommended: true,
      recommendReason: '兼顾业主高频居住动线、定制收纳容量与整体风格气场，长期居住体验最优。'
    },
    {
      optionId: 'C',
      title: '方案 C · 宽厅采光与卫浴/书房扩容方案',
      source: 'ai-variant',
      focusTag: '采光引光 · 暗卫扩容 · 多人互动',
      circulationSummary: '优化内隔墙与透光界面，显著改善阴面空间与多功能书房的宽敞度。',
      solves: ['显著提升暗区采光与卫浴干湿分离舒适度', '强化家庭多人互动与休闲视野'],
      sacrifices: ['涉及局部非承重墙拆改与给排水精细移位'],
      oneLineTradeoff: '牺牲少量拆改周期，换取宽敞明亮的采光与卫浴/书房尺度。',
      budgetRangeWan: `${clampWan(baseWan * 1.08)}–${clampWan(baseWan * 1.24)} 万`
    }
  ]
}

interface ResolvedBrandContext {
  studioName: string
  tagline: string
  leadDesigner: string
  contactPhone: string
  wechatId: string
  contactLine: string
  footerBrandText: string
  logoAsset: ResolvedPptxImage | null
  qrAsset: ResolvedPptxImage | null
  hasContactCard: boolean
}

async function resolveBrandImageDataUrl(raw?: string): Promise<ResolvedPptxImage | null> {
  if (typeof raw !== 'string') return null
  const trimmed = raw.trim()
  const match = trimmed.match(/^data:image\/[a-z0-9.+-]+;base64,([A-Za-z0-9+/=\s]+)$/i)
  if (!match || !match[1]) return null
  try {
    const buf = Buffer.from(match[1].replace(/\s+/g, ''), 'base64')
    if (buf.length === 0 || buf.length > 10 * 1024 * 1024) return null
    const magicMime = detectImageMimeFromMagic(buf)
    if (!magicMime) return null
    if (magicMime === 'image/webp') {
      const transcoded = transcodeWebpToPngViaFfmpeg(buf)
      if (transcoded && detectImageMimeFromMagic(transcoded) === 'image/png') {
        const dims = parsePngOrJpegDimensions(transcoded)
        return {
          data: `data:image/png;base64,${transcoded.toString('base64')}`,
          ...(dims ? { width: dims.width, height: dims.height } : {})
        }
      }
      return await normalizeBufferForPptx(buf, 'image/webp')
    }
    if (magicMime === 'image/png' || magicMime === 'image/jpeg') {
      return await normalizeBufferForPptx(buf, magicMime)
    }
    return null
  } catch {
    return null
  }
}

async function resolveBrandContext(brandProfile?: StudioBrandProfile): Promise<ResolvedBrandContext> {
  const merged: StudioBrandProfile = {
    ...DEFAULT_STUDIO_BRAND,
    ...(brandProfile || {})
  }
  const studioName = cleanText(merged.studioName, DEFAULT_STUDIO_BRAND.studioName)
  const tagline = cleanText(merged.tagline, DEFAULT_STUDIO_BRAND.tagline)
  const leadDesigner = cleanText(merged.leadDesigner, DEFAULT_STUDIO_BRAND.leadDesigner)
  const contactPhone = cleanText(merged.contactPhone)
  const wechatId = cleanText(merged.wechatId)
  const [logoAsset, qrAsset] = await Promise.all([
    resolveBrandImageDataUrl(merged.logoDataUrl),
    resolveBrandImageDataUrl(merged.qrCodeDataUrl)
  ])
  const contactLine = [
    leadDesigner ? `主案：${leadDesigner}` : '',
    contactPhone ? `电话：${contactPhone}` : '',
    wechatId ? `微信：${wechatId}` : ''
  ]
    .filter(Boolean)
    .join('  ·  ')
  const footerBrandText = [
    studioName,
    leadDesigner ? `主案：${leadDesigner}` : '',
    '原生可编辑商业提案'
  ]
    .filter(Boolean)
    .join('  ·  ')

  return {
    studioName,
    tagline,
    leadDesigner,
    contactPhone,
    wechatId,
    contactLine,
    footerBrandText,
    logoAsset,
    qrAsset,
    hasContactCard: Boolean(contactPhone || wechatId || qrAsset)
  }
}

function addProposalFooter(
  slide: PptxGenJS.Slide,
  safeTitle: string,
  slideNum: number,
  palette: ProposalThemePalette,
  brandFooterText?: string
): void {
  slide.addShape('line', {
    x: 0.65,
    y: 6.96,
    w: 12.03,
    h: 0,
    line: { color: palette.borderHex, width: 0.5 }
  })
  slide.addText(
    cleanText(brandFooterText, `${DEFAULT_STUDIO_BRAND.studioName}  ·  ${DEFAULT_STUDIO_BRAND.leadDesigner}  ·  原生可编辑商业提案`),
    {
      x: 0.65,
      y: 7.02,
      w: 7.4,
      h: 0.28,
      fontSize: 8.5,
      color: palette.mutedHex
    }
  )
  slide.addText(`${safeTitle}  |  第 ${slideNum} 页`, {
    x: 8.1,
    y: 7.02,
    w: 4.58,
    h: 0.28,
    fontSize: 8.5,
    color: palette.mutedHex,
    align: 'right'
  })
}

function formatCnySigned(amount: number): string {
  const safe = Number.isFinite(amount) ? Math.round(amount) : 0
  const sign = safe > 0 ? '+' : safe < 0 ? '-' : ''
  return `${sign}¥${Math.abs(safe).toLocaleString('zh-CN')}`
}

function addBudgetTradeoffSlide(params: {
  pres: PptxGenJS
  safeTitle: string
  slideNum: number
  areaM2: number
  palette: ProposalThemePalette
  brandCtx: ResolvedBrandContext
  appliedTradeoffs: BudgetTradeoffItem[]
  targetBudgetWan?: number
}): void {
  const { pres, safeTitle, slideNum, areaM2, palette, brandCtx, appliedTradeoffs, targetBudgetWan } = params
  const s = pres.addSlide()
  s.background = { color: palette.bgHex }

  const baseCny = Math.round(areaM2 * 3800)
  const totalDeltaCny = appliedTradeoffs.reduce(
    (sum, item) => sum + (Number.isFinite(item.deltaCny) ? Math.round(item.deltaCny) : 0),
    0
  )
  const adjustedCny = Math.max(0, baseCny + totalDeltaCny)
  const hasTarget = typeof targetBudgetWan === 'number' && Number.isFinite(targetBudgetWan) && targetBudgetWan > 0
  const targetCny = hasTarget ? Math.round((targetBudgetWan as number) * 10000) : 0
  const savingGreenHex = palette.isLight ? '1F6B3B' : '4ADE80'

  s.addText('BUDGET TRADE-OFF OPTIMIZATION · 预算减配与性价比优化方案', {
    x: 0.65,
    y: 0.36,
    w: 11.8,
    h: 0.26,
    fontSize: 9.5,
    bold: true,
    color: palette.brassHex,
    charSpacing: 1.3
  })
  s.addText(`预算减配优化对照表（Budget Trade-Off · 共采纳 ${appliedTradeoffs.length} 项）`, {
    x: 0.65,
    y: 0.64,
    w: 12.0,
    h: 0.44,
    fontSize: 21,
    bold: true,
    color: palette.fgHex
  })

  // Top KPI Summary Cards
  const kpiCards: Array<{ label: string; value: string; sub: string; accent: string }> = [
    {
      label: '原品质精装档估算',
      value: `约 ¥${(baseCny / 10000).toFixed(1)} 万`,
      sub: `按 ${areaM2} ㎡ × ¥3,800/㎡`,
      accent: palette.fgHex
    },
    {
      label: '本次减配优化净额',
      value: formatCnySigned(totalDeltaCny),
      sub: `折合约 ${totalDeltaCny <= 0 ? '-' : '+'}${(Math.abs(totalDeltaCny) / 10000).toFixed(2)} 万`,
      accent: totalDeltaCny <= 0 ? savingGreenHex : palette.crimsonHex
    },
    {
      label: '优化后预估总造价',
      value: `约 ¥${(adjustedCny / 10000).toFixed(1)} 万`,
      sub: `折合 ¥${Math.round(adjustedCny / Math.max(1, areaM2)).toLocaleString('zh-CN')} / ㎡`,
      accent: palette.brassHex
    }
  ]
  if (hasTarget) {
    const gapCny = adjustedCny - targetCny
    kpiCards.push({
      label: '业主目标预算对照',
      value: `¥${targetBudgetWan} 万`,
      sub: gapCny <= 0 ? `已达标（结余 ¥${(Math.abs(gapCny) / 10000).toFixed(2)} 万）` : `尚超 ¥${(gapCny / 10000).toFixed(2)} 万`,
      accent: gapCny <= 0 ? savingGreenHex : palette.crimsonHex
    })
  }

  const gap = 0.22
  const cardW = (12.03 - gap * (kpiCards.length - 1)) / kpiCards.length
  kpiCards.forEach((card, idx) => {
    const cx = 0.65 + idx * (cardW + gap)
    s.addShape(pres.ShapeType.roundRect, {
      x: cx,
      y: 1.22,
      w: cardW,
      h: 1.04,
      fill: { color: idx === 2 ? palette.brassSoftHex : palette.cardHex },
      line: { color: idx === 2 ? palette.brassHex : palette.borderHex, width: idx === 2 ? 1.2 : 0.7 },
      rectRadius: 0.06
    })
    s.addText(card.label, {
      x: cx + 0.16,
      y: 1.32,
      w: cardW - 0.32,
      h: 0.22,
      fontSize: 9,
      color: palette.mutedHex
    })
    s.addText(card.value, {
      x: cx + 0.16,
      y: 1.56,
      w: cardW - 0.32,
      h: 0.36,
      fontSize: 16.5,
      bold: true,
      color: card.accent
    })
    s.addText(card.sub, {
      x: cx + 0.16,
      y: 1.94,
      w: cardW - 0.32,
      h: 0.24,
      fontSize: 8.5,
      color: palette.mutedHex
    })
  })

  // Trade-off Comparison Table (cap to 7 items + aggregate overflow row if needed)
  const displayItems = appliedTradeoffs.length <= 8 ? appliedTradeoffs : appliedTradeoffs.slice(0, 7)
  const overflowItems = appliedTradeoffs.length > 8 ? appliedTradeoffs.slice(7) : []

  const headerCells: PptxGenJS.TableCell[] = ['序号', '类别', '调整项', '原配基准方案 → 优化替代方案', '费用增减 (元)'].map(
    (text) => ({
      text,
      options: {
        fill: { color: palette.tableHeaderBgHex },
        color: palette.tableHeaderFgHex,
        bold: true,
        fontSize: 9.5,
        align: 'center',
        valign: 'middle',
        margin: [4, 6, 4, 6],
        border: { type: 'solid', pt: 0.7, color: palette.borderHex }
      }
    })
  )

  const rows: PptxGenJS.TableRow[] = displayItems.map((item, idx) => {
    const delta = Number.isFinite(item.deltaCny) ? Math.round(item.deltaCny) : 0
    const rowFill = idx % 2 === 0 ? palette.cardHex : palette.subCardHex
    const border = { type: 'solid' as const, pt: 0.5, color: palette.borderHex }
    return [
      {
        text: String(idx + 1).padStart(2, '0'),
        options: { fill: { color: rowFill }, color: palette.mutedHex, fontSize: 9, align: 'center', valign: 'middle', border }
      },
      {
        text: cleanText(item.category, '主材'),
        options: { fill: { color: rowFill }, color: palette.brassHex, bold: true, fontSize: 9, align: 'center', valign: 'middle', border }
      },
      {
        text: truncateText(cleanText(item.title, '减配调整项'), 22),
        options: { fill: { color: rowFill }, color: palette.fgHex, bold: true, fontSize: 9.2, valign: 'middle', margin: [4, 6, 4, 6], border }
      },
      {
        text: truncateText(`${cleanText(item.baselineSpec)} → ${cleanText(item.downgradeSpec)}`, 54),
        options: { fill: { color: rowFill }, color: palette.fgHex, fontSize: 8.8, valign: 'middle', margin: [4, 6, 4, 6], border }
      },
      {
        text: formatCnySigned(delta),
        options: {
          fill: { color: rowFill },
          color: delta <= 0 ? savingGreenHex : palette.crimsonHex,
          bold: true,
          fontSize: 9.5,
          align: 'right',
          valign: 'middle',
          margin: [4, 6, 4, 6],
          border
        }
      }
    ]
  })

  if (overflowItems.length > 0) {
    const overflowSum = overflowItems.reduce(
      (acc, it) => acc + (Number.isFinite(it.deltaCny) ? Math.round(it.deltaCny) : 0),
      0
    )
    const border = { type: 'solid' as const, pt: 0.5, color: palette.borderHex }
    rows.push([
      { text: '…', options: { fill: { color: palette.subCardHex }, color: palette.mutedHex, fontSize: 9, align: 'center', valign: 'middle', border } },
      { text: '其余项', options: { fill: { color: palette.subCardHex }, color: palette.mutedHex, fontSize: 9, align: 'center', valign: 'middle', border } },
      { text: `其余 ${overflowItems.length} 项优化汇总`, options: { fill: { color: palette.subCardHex }, color: palette.fgHex, bold: true, fontSize: 9, valign: 'middle', margin: [4, 6, 4, 6], border } },
      { text: '完整清单请见配套导出的《全屋三档造价与BOM清单.xlsx》Sheet 1', options: { fill: { color: palette.subCardHex }, color: palette.mutedHex, fontSize: 8.5, valign: 'middle', margin: [4, 6, 4, 6], border } },
      {
        text: formatCnySigned(overflowSum),
        options: {
          fill: { color: palette.subCardHex },
          color: overflowSum <= 0 ? savingGreenHex : palette.crimsonHex,
          bold: true,
          fontSize: 9.5,
          align: 'right',
          valign: 'middle',
          margin: [4, 6, 4, 6],
          border
        }
      }
    ])
  }

  const totalBorder = { type: 'solid' as const, pt: 0.9, color: palette.brassHex }
  rows.push([
    { text: '合计', options: { fill: { color: palette.brassSoftHex }, color: palette.brassHex, bold: true, fontSize: 9.5, align: 'center', valign: 'middle', border: totalBorder } },
    { text: `${appliedTradeoffs.length} 项`, options: { fill: { color: palette.brassSoftHex }, color: palette.fgHex, bold: true, fontSize: 9.5, align: 'center', valign: 'middle', border: totalBorder } },
    { text: '预算优化净额总计', options: { fill: { color: palette.brassSoftHex }, color: palette.fgHex, bold: true, fontSize: 9.5, valign: 'middle', margin: [4, 6, 4, 6], border: totalBorder } },
    {
      text: `品质精装档优化后估算：约 ¥${(adjustedCny / 10000).toFixed(1)} 万（原 ¥${(baseCny / 10000).toFixed(1)} 万）`,
      options: { fill: { color: palette.brassSoftHex }, color: palette.fgHex, bold: true, fontSize: 9.2, valign: 'middle', margin: [4, 6, 4, 6], border: totalBorder }
    },
    {
      text: formatCnySigned(totalDeltaCny),
      options: {
        fill: { color: palette.brassSoftHex },
        color: totalDeltaCny <= 0 ? savingGreenHex : palette.crimsonHex,
        bold: true,
        fontSize: 10.5,
        align: 'right',
        valign: 'middle',
        margin: [4, 6, 4, 6],
        border: totalBorder
      }
    }
  ])

  const rowHeight = Math.min(0.46, Math.max(0.36, 3.85 / Math.max(1, rows.length)))
  s.addTable([headerCells, ...rows], {
    x: 0.65,
    y: 2.44,
    w: 12.03,
    colW: [0.75, 1.35, 2.55, 5.58, 1.8],
    rowH: [0.4, ...rows.map(() => rowHeight)],
    autoPage: false
  })

  addProposalFooter(s, safeTitle, slideNum, palette, brandCtx.footerBrandText)
}

function addBrandClosingContactSlide(params: {
  pres: PptxGenJS
  safeTitle: string
  slideNum: number
  palette: ProposalThemePalette
  brandCtx: ResolvedBrandContext
}): void {
  const { pres, safeTitle, slideNum, palette, brandCtx } = params
  const s = pres.addSlide()
  s.background = { color: palette.bgHex }

  s.addShape(pres.ShapeType.roundRect, {
    x: 0.9,
    y: 1.05,
    w: 11.53,
    h: 5.25,
    fill: { color: palette.cardHex },
    line: { color: palette.brassHex, width: 1.2 },
    rectRadius: 0.1
  })

  let leftY = 1.55
  if (brandCtx.logoAsset) {
    const fittedLogo = fitContainBox(
      { x: 1.45, y: 1.45, w: 1.55, h: 0.72 },
      brandCtx.logoAsset.width,
      brandCtx.logoAsset.height
    )
    s.addImage({
      data: brandCtx.logoAsset.data,
      x: fittedLogo.x,
      y: fittedLogo.y,
      w: fittedLogo.w,
      h: fittedLogo.h
    })
    leftY = 2.38
  }

  const textWidth = brandCtx.qrAsset ? 6.8 : 10.2
  s.addText('THANK YOU · 期待共筑理想居所', {
    x: 1.45,
    y: leftY,
    w: textWidth,
    h: 0.34,
    fontSize: 10.5,
    bold: true,
    color: palette.brassHex,
    charSpacing: 1.8
  })
  s.addText(brandCtx.studioName, {
    x: 1.45,
    y: leftY + 0.42,
    w: textWidth,
    h: 0.65,
    fontSize: 28,
    bold: true,
    color: palette.fgHex
  })
  s.addText(truncateText(brandCtx.tagline, 60), {
    x: 1.45,
    y: leftY + 1.12,
    w: textWidth,
    h: 0.42,
    fontSize: 11.5,
    color: palette.mutedHex
  })

  const infoLines: Array<[string, string]> = [
    ['当前项目', safeTitle],
    ['主案设计师', brandCtx.leadDesigner]
  ]
  if (brandCtx.contactPhone) infoLines.push(['联系电话', brandCtx.contactPhone])
  if (brandCtx.wechatId) infoLines.push(['微信对接', brandCtx.wechatId])

  const infoStartY = Math.min(4.05, leftY + 1.65)
  infoLines.forEach(([label, val], idx) => {
    const ry = infoStartY + idx * 0.44
    s.addText(label, { x: 1.45, y: ry, w: 1.45, h: 0.32, fontSize: 10.5, color: palette.mutedHex })
    s.addText(truncateText(val, 40), {
      x: 2.95,
      y: ry,
      w: textWidth - 1.5,
      h: 0.32,
      fontSize: 11.5,
      bold: true,
      color: palette.fgHex
    })
  })

  if (brandCtx.qrAsset) {
    s.addShape(pres.ShapeType.roundRect, {
      x: 8.85,
      y: 1.75,
      w: 2.95,
      h: 3.75,
      fill: { color: palette.subCardHex },
      line: { color: palette.borderHex, width: 0.8 },
      rectRadius: 0.08
    })
    const fittedQr = fitContainBox(
      { x: 9.15, y: 2.02, w: 2.35, h: 2.35 },
      brandCtx.qrAsset.width,
      brandCtx.qrAsset.height
    )
    s.addImage({
      data: brandCtx.qrAsset.data,
      x: fittedQr.x,
      y: fittedQr.y,
      w: fittedQr.w,
      h: fittedQr.h
    })
    s.addText('扫码添加主案微信', {
      x: 8.95,
      y: 4.58,
      w: 2.75,
      h: 0.32,
      fontSize: 11,
      bold: true,
      color: palette.brassHex,
      align: 'center'
    })
    if (brandCtx.wechatId || brandCtx.contactPhone) {
      s.addText(truncateText(brandCtx.wechatId || brandCtx.contactPhone, 24), {
        x: 8.95,
        y: 4.92,
        w: 2.75,
        h: 0.28,
        fontSize: 9.5,
        color: palette.mutedHex,
        align: 'center'
      })
    }
  }

  addProposalFooter(s, safeTitle, slideNum, palette, brandCtx.footerBrandText)
}

async function buildFivePartCommercialProposalSlides(params: {
  pres: PptxGenJS
  request: PptxDeckExportRequest
  safeTitle: string
  areaM2: number
  styleBible: StyleBiblePreset
  palette: ProposalThemePalette
  brandCtx: ResolvedBrandContext
  appliedTradeoffs: BudgetTradeoffItem[]
  resolvedRenders: ResolvedRenderSlideItem[]
  resolveProtocolBytes?: (url: string) => Promise<{ bytes: Uint8Array; mimeType: string } | null>
}): Promise<number> {
  const {
    pres,
    request,
    safeTitle,
    areaM2,
    styleBible,
    palette,
    brandCtx,
    appliedTradeoffs,
    resolvedRenders,
    resolveProtocolBytes
  } = params
  const brief = request.brief
  const conceptOptions =
    Array.isArray(request.conceptOptions) && request.conceptOptions.length > 0
      ? request.conceptOptions.slice(0, 3)
      : buildFallbackConceptOptions(areaM2, brief)

  // 预解析方案平面图（去重相同 URL，保留各自自然分辨率用于 fitContainBox）
  const resolvedPlanEntries: Array<{
    option: ConceptOptionItem
    asset: ResolvedPptxImage
    url: string
  }> = []
  const planAssetCache = new Map<string, ResolvedPptxImage | null>()
  for (const opt of conceptOptions) {
    const planUrl = cleanText(opt.planImageUrl)
    if (!planUrl) continue
    let asset = planAssetCache.get(planUrl)
    if (asset === undefined) {
      asset = await resolveImageToPptxAsset(planUrl, resolveProtocolBytes)
      planAssetCache.set(planUrl, asset)
    }
    if (asset) {
      resolvedPlanEntries.push({ option: opt, asset, url: planUrl })
    }
  }

  let slideCount = 0
  const styleDisplayName = cleanText(brief?.stylePalette?.styleName, styleBible.nameZh)
  const layoutLabel = cleanText(brief?.roomLayout, '全屋空间规划')
  const clientLabel = cleanText(brief?.clientName, '尊贵业主')
  const locationLabel = cleanText(brief?.projectLocation)
  const proposalDate = new Date().toISOString().slice(0, 10)

  // -------------------------------------------------------------------------
  // Slide 1 — 封面页
  // -------------------------------------------------------------------------
  {
    const s = pres.addSlide()
    slideCount++
    s.background = { color: palette.bgHex }

    const coverHero = resolvedRenders[0] ?? (resolvedPlanEntries[0] ? resolvedPlanEntries[0].asset : null)
    const coverFrame = { x: 5.8, y: 0.55, w: 6.9, h: 6.25 }

    if (coverHero) {
      s.addShape(pres.ShapeType.roundRect, {
        x: coverFrame.x,
        y: coverFrame.y,
        w: coverFrame.w,
        h: coverFrame.h,
        fill: { color: palette.cardHex },
        line: { color: palette.brassHex, width: 1.1 },
        rectRadius: 0.06
      })
      const innerBox = {
        x: coverFrame.x + 0.12,
        y: coverFrame.y + 0.12,
        w: coverFrame.w - 0.24,
        h: coverFrame.h - 0.24
      }
      const fitted = fitContainBox(innerBox, coverHero.width, coverHero.height)
      s.addImage({
        data: coverHero.data,
        x: fitted.x,
        y: fitted.y,
        w: fitted.w,
        h: fitted.h
      })
    } else {
      // 无头图时在右侧展示清晰的五段式商业提案章节导览卡片
      s.addShape(pres.ShapeType.roundRect, {
        x: coverFrame.x,
        y: coverFrame.y,
        w: coverFrame.w,
        h: coverFrame.h,
        fill: { color: palette.cardHex },
        line: { color: palette.borderHex, width: 1 },
        rectRadius: 0.08
      })
      s.addText('PROPOSAL ARCHITECTURE · 五段式商业提案目录', {
        x: coverFrame.x + 0.45,
        y: coverFrame.y + 0.48,
        w: coverFrame.w - 0.9,
        h: 0.34,
        fontSize: 10.5,
        bold: true,
        color: palette.brassHex,
        charSpacing: 1.2
      })
      const chapters: Array<[string, string, string]> = [
        ['PART 01', '需求复述与业主底线红线', '锁定九维度核心诉求、刚需设备与绝不妥协红线'],
        ['PART 02', '材质 × 色彩 × 灯光三板块意向板', '确立全屋 CMF 主材、色板比例与防眩灯光策略'],
        ['PART 03', 'A / B / C 三案差异化取舍对比', '清晰呈现每套布局解决什么痛点与牺牲什么'],
        ['PART 04', '设计师推荐方案与三档造价体系', '给出主案推荐理由及经济/品质/高定造价取舍'],
        ['PART 05', '确认冻结节点与四阶段项目排期', '明确签字冻结门控与全周期交付里程碑']
      ]
      chapters.forEach(([num, title, desc], idx) => {
        const cy = coverFrame.y + 1.05 + idx * 0.98
        s.addShape(pres.ShapeType.roundRect, {
          x: coverFrame.x + 0.45,
          y: cy,
          w: coverFrame.w - 0.9,
          h: 0.82,
          fill: { color: palette.subCardHex },
          line: { color: palette.borderHex, width: 0.6 },
          rectRadius: 0.05
        })
        s.addText(num, {
          x: coverFrame.x + 0.62,
          y: cy + 0.14,
          w: 1.05,
          h: 0.28,
          fontSize: 9.5,
          bold: true,
          color: palette.brassHex
        })
        s.addText(title, {
          x: coverFrame.x + 1.68,
          y: cy + 0.12,
          w: coverFrame.w - 2.3,
          h: 0.3,
          fontSize: 12.5,
          bold: true,
          color: palette.fgHex
        })
        s.addText(desc, {
          x: coverFrame.x + 1.68,
          y: cy + 0.44,
          w: coverFrame.w - 2.3,
          h: 0.28,
          fontSize: 9.5,
          color: palette.mutedHex
        })
      })
    }

    // 顶部白标工作室品牌识别区（可选嵌入 Logo）
    if (brandCtx.logoAsset) {
      const fittedLogo = fitContainBox(
        { x: 0.65, y: 0.36, w: 1.25, h: 0.54 },
        brandCtx.logoAsset.width,
        brandCtx.logoAsset.height
      )
      s.addImage({
        data: brandCtx.logoAsset.data,
        x: fittedLogo.x,
        y: fittedLogo.y,
        w: fittedLogo.w,
        h: fittedLogo.h
      })
      s.addText(truncateText(brandCtx.studioName, 24), {
        x: 2.02,
        y: 0.38,
        w: 3.55,
        h: 0.28,
        fontSize: 12,
        bold: true,
        color: palette.fgHex
      })
      s.addText(truncateText(brandCtx.tagline, 36), {
        x: 2.02,
        y: 0.66,
        w: 3.55,
        h: 0.24,
        fontSize: 8,
        color: palette.mutedHex
      })
    } else {
      s.addText(truncateText(brandCtx.studioName, 30), {
        x: 0.65,
        y: 0.4,
        w: 4.9,
        h: 0.28,
        fontSize: 12.5,
        bold: true,
        color: palette.fgHex
      })
      s.addText(truncateText(brandCtx.tagline, 46), {
        x: 0.65,
        y: 0.68,
        w: 4.9,
        h: 0.24,
        fontSize: 8.2,
        color: palette.mutedHex
      })
    }

    s.addShape(pres.ShapeType.rect, { x: 0.65, y: 1.05, w: 0.7, h: 0.06, fill: { color: palette.brassHex } })
    s.addText('FIVE-PART COMMERCIAL CONCEPT PROPOSAL · 商业概念提案', {
      x: 0.65,
      y: 1.26,
      w: 4.95,
      h: 0.32,
      fontSize: 9.5,
      bold: true,
      color: palette.brassHex,
      charSpacing: 1.2
    })
    s.addText(safeTitle, {
      x: 0.65,
      y: 1.72,
      w: 4.9,
      h: 1.38,
      fontSize: 28,
      bold: true,
      color: palette.fgHex,
      valign: 'top'
    })
    s.addText(
      cleanText(request.subtitle, '五段式概念设计提案 · 需求复述 × 三案对比 × 风格意向 × 预算排期'),
      {
        x: 0.65,
        y: 3.18,
        w: 4.9,
        h: 0.72,
        fontSize: 12,
        color: palette.mutedHex,
        valign: 'top'
      }
    )

    const metaRows: Array<[string, string]> = [
      ['业主 / 项目', locationLabel ? `${clientLabel} · ${locationLabel}` : clientLabel],
      ['面积与户型', `约 ${areaM2} ㎡  ·  ${layoutLabel}`],
      ['设计风格', styleDisplayName],
      [
        '主案与日期',
        [
          brandCtx.leadDesigner ? `主案 ${brandCtx.leadDesigner}` : '',
          brief?.budgetWan !== undefined && Number.isFinite(brief.budgetWan)
            ? `预算约 ${brief.budgetWan} 万`
            : '',
          proposalDate
        ]
          .filter(Boolean)
          .join('  ·  ')
      ]
    ]
    metaRows.forEach(([k, v], idx) => {
      const y = 4.32 + idx * 0.52
      s.addText(k, { x: 0.65, y, w: 1.35, h: 0.34, fontSize: 10, color: palette.mutedHex })
      s.addText(truncateText(v, 36), {
        x: 2.02,
        y,
        w: 3.55,
        h: 0.34,
        fontSize: 11,
        bold: true,
        color: palette.fgHex
      })
      s.addShape(pres.ShapeType.line, {
        x: 0.65,
        y: y + 0.39,
        w: 4.85,
        h: 0,
        line: { color: palette.borderHex, width: 0.5 }
      })
    })

    const coverFooterLine = [brandCtx.studioName, brandCtx.contactLine].filter(Boolean).join('  ｜  ')
    s.addText(truncateText(coverFooterLine, 70), {
      x: 0.65,
      y: 6.92,
      w: 5.05,
      h: 0.32,
      fontSize: 8.5,
      color: palette.mutedHex
    })
  }

  // -------------------------------------------------------------------------
  // Slide 2 — 第一部分 · 需求复述与业主底线红线
  // -------------------------------------------------------------------------
  {
    const s = pres.addSlide()
    slideCount++
    s.background = { color: palette.bgHex }

    s.addText('PART 01 / BRIEF RECAP & MANDATORY REDLINES', {
      x: 0.65,
      y: 0.36,
      w: 9.0,
      h: 0.26,
      fontSize: 9.5,
      bold: true,
      color: palette.brassHex,
      charSpacing: 1.3
    })
    s.addText('第一部分 · 需求复述与业主底线红线', {
      x: 0.65,
      y: 0.64,
      w: 11.9,
      h: 0.44,
      fontSize: 22,
      bold: true,
      color: palette.fgHex
    })
    s.addText(
      `业主：${clientLabel}  ｜  户型：${layoutLabel}（约 ${areaM2} ㎡）  ｜  风格定调：${styleDisplayName}`,
      {
        x: 0.65,
        y: 1.1,
        w: 12.0,
        h: 0.28,
        fontSize: 10.5,
        color: palette.mutedHex
      }
    )

    // 左侧面板：九维度核心诉求 & 刚需清单 + 设备清单
    s.addShape(pres.ShapeType.roundRect, {
      x: 0.65,
      y: 1.48,
      w: 6.15,
      h: 5.32,
      fill: { color: palette.cardHex },
      line: { color: palette.borderHex, width: 0.9 },
      rectRadius: 0.06
    })
    s.addText('九维度核心诉求与刚需功能清单', {
      x: 0.88,
      y: 1.65,
      w: 5.65,
      h: 0.32,
      fontSize: 13,
      bold: true,
      color: palette.brassHex
    })

    const mustHaves =
      brief?.mustHaves && brief.mustHaves.length > 0
        ? brief.mustHaves.slice(0, 7)
        : [
            cleanText(brief?.nineDimensions?.peopleAndTime, '满足家庭日常起居与高频互动动线'),
            cleanText(brief?.nineDimensions?.circulationAndHabits, '动静分区清晰，保证玄关—餐厨—客卧顺手回流'),
            cleanText(brief?.nineDimensions?.storageAndItems, '定制高容量分类收纳体系，保持长居整洁')
          ]
    const mustText = mustHaves.map((item, i) => `${i + 1}. ${truncateText(item, 44)}`).join('\n')
    s.addText(mustText, {
      x: 0.88,
      y: 2.02,
      w: 5.68,
      h: 2.65,
      fontSize: 10.2,
      color: palette.fgHex,
      valign: 'top',
      paraSpaceAfter: 4
    })

    s.addShape(pres.ShapeType.line, {
      x: 0.88,
      y: 4.78,
      w: 5.68,
      h: 0,
      line: { color: palette.borderHex, width: 0.6 }
    })
    s.addText('全屋前置设备与水电预留清单', {
      x: 0.88,
      y: 4.9,
      w: 5.65,
      h: 0.3,
      fontSize: 11.5,
      bold: true,
      color: palette.brassHex
    })

    const equipmentList =
      brief?.equipmentList && brief.equipmentList.length > 0
        ? brief.equipmentList
        : ['中央空调 / 全屋新风预留', '全屋净水与厨下专线', '智能多回路调光开关']
    const equipSummary = equipmentList.slice(0, 12).map((e) => `▪ ${cleanText(e)}`).join('   ')
    s.addText(truncateText(equipSummary, 210), {
      x: 0.88,
      y: 5.24,
      w: 5.68,
      h: 1.4,
      fontSize: 9.8,
      color: palette.mutedHex,
      valign: 'top'
    })

    // 右侧上卡片（醒目深红警示）：业主绝对底线红线
    const redlineCardY = 1.48
    const hasMissing = Boolean(brief?.missingRiskItems && brief.missingRiskItems.length > 0)
    const redlineCardH = hasMissing ? 3.12 : 5.32
    s.addShape(pres.ShapeType.roundRect, {
      x: 7.05,
      y: redlineCardY,
      w: 5.63,
      h: redlineCardH,
      fill: { color: palette.crimsonBgHex },
      line: { color: palette.crimsonBorderHex, width: 1.4 },
      rectRadius: 0.06
    })
    s.addShape(pres.ShapeType.rect, {
      x: 7.05,
      y: redlineCardY,
      w: 0.1,
      h: redlineCardH,
      fill: { color: palette.crimsonBorderHex }
    })
    s.addText('业主绝对底线红线（绝不妥协项）', {
      x: 7.3,
      y: redlineCardY + 0.16,
      w: 5.2,
      h: 0.34,
      fontSize: 13.5,
      bold: true,
      color: palette.crimsonHex
    })
    const redlines =
      brief?.redlines && brief.redlines.length > 0
        ? brief.redlines.slice(0, hasMissing ? 6 : 9)
        : ['暂未录入特殊否定红线项，请在阶段一任务书签字前再次向业主复核全屋禁忌事项。']
    const redlineBody = redlines
      .map((r, i) => (brief?.redlines?.length ? `✕ 红线 ${i + 1}：${truncateText(r, 42)}` : r))
      .join('\n')
    s.addText(redlineBody, {
      x: 7.3,
      y: redlineCardY + 0.56,
      w: 5.18,
      h: redlineCardH - 0.72,
      fontSize: 10.5,
      bold: Boolean(brief?.redlines?.length),
      color: palette.fgHex,
      valign: 'top',
      paraSpaceAfter: 5
    })

    // 右侧下卡片：待补确认风险项（如有）
    if (hasMissing && brief) {
      const riskY = 4.78
      const riskH = 2.02
      s.addShape(pres.ShapeType.roundRect, {
        x: 7.05,
        y: riskY,
        w: 5.63,
        h: riskH,
        fill: { color: palette.cardHex },
        line: { color: palette.brassHex, width: 1 },
        rectRadius: 0.06
      })
      s.addText(`待补确认风险项（共 ${brief.missingRiskItems.length} 项 · 冻结前须追问）`, {
        x: 7.26,
        y: riskY + 0.14,
        w: 5.22,
        h: 0.3,
        fontSize: 11.5,
        bold: true,
        color: palette.brassHex
      })
      const riskText = brief.missingRiskItems
        .slice(0, 4)
        .map((m) => {
          const sev = m.severity === 'high' ? '【高风险】' : '【中风险】'
          return `${sev}${cleanText(m.field)}：${truncateText(m.followUpQuestion, 38)}`
        })
        .join('\n')
      s.addText(riskText, {
        x: 7.26,
        y: riskY + 0.48,
        w: 5.22,
        h: riskH - 0.58,
        fontSize: 9.5,
        color: palette.fgHex,
        valign: 'top',
        paraSpaceAfter: 3
      })
    }

    addProposalFooter(s, safeTitle, slideCount, palette, brandCtx.footerBrandText)
  }

  // -------------------------------------------------------------------------
  // Slide 3 — 第二部分 · 材质 × 色彩 × 灯光三板块风格意向板
  // -------------------------------------------------------------------------
  {
    const s = pres.addSlide()
    slideCount++
    s.background = { color: palette.bgHex }

    s.addText('PART 02 / STYLE MOODBOARD · MATERIAL × COLOR × LIGHTING', {
      x: 0.65,
      y: 0.36,
      w: 9.5,
      h: 0.26,
      fontSize: 9.5,
      bold: true,
      color: palette.brassHex,
      charSpacing: 1.3
    })
    s.addText('第二部分 · 材质 × 色彩 × 灯光三板块风格意向板', {
      x: 0.65,
      y: 0.64,
      w: 11.9,
      h: 0.44,
      fontSize: 22,
      bold: true,
      color: palette.fgHex
    })
    s.addText(`全屋风格定调：${styleDisplayName}  ·  ${cleanText(styleBible.subtitle, '统一材质与色温秩序')}`, {
      x: 0.65,
      y: 1.1,
      w: 12.0,
      h: 0.28,
      fontSize: 10.5,
      color: palette.mutedHex
    })

    const colW = 3.85
    const colH = 5.28
    const colY = 1.5
    const colXs = [0.65, 4.74, 8.83]

    // 专栏底卡
    colXs.forEach((cx) => {
      s.addShape(pres.ShapeType.roundRect, {
        x: cx,
        y: colY,
        w: colW,
        h: colH,
        fill: { color: palette.cardHex },
        line: { color: palette.borderHex, width: 0.9 },
        rectRadius: 0.06
      })
      s.addShape(pres.ShapeType.rect, {
        x: cx,
        y: colY,
        w: colW,
        h: 0.07,
        fill: { color: palette.brassHex }
      })
    })

    // ① 核心落地材质
    s.addText('① 核心落地材质', {
      x: colXs[0] + 0.22,
      y: colY + 0.22,
      w: colW - 0.44,
      h: 0.34,
      fontSize: 13.5,
      bold: true,
      color: palette.brassHex
    })
    const materials =
      brief?.stylePalette?.materials && brief.stylePalette.materials.length > 0
        ? brief.stylePalette.materials.slice(0, 5)
        : [styleBible.primaryWood, styleBible.primaryStone, styleBible.metalAccent]
    materials.forEach((mat, idx) => {
      const chipY = colY + 0.7 + idx * 0.72
      s.addShape(pres.ShapeType.roundRect, {
        x: colXs[0] + 0.22,
        y: chipY,
        w: colW - 0.44,
        h: 0.6,
        fill: { color: palette.subCardHex },
        line: { color: palette.borderHex, width: 0.6 },
        rectRadius: 0.05
      })
      s.addText(`CMF 0${idx + 1} · ${truncateText(mat, 34)}`, {
        x: colXs[0] + 0.36,
        y: chipY + 0.08,
        w: colW - 0.72,
        h: 0.44,
        fontSize: 9.8,
        color: palette.fgHex,
        valign: 'middle'
      })
    })
    s.addText(`金属收口参考：${truncateText(styleBible.metalAccent, 38)}`, {
      x: colXs[0] + 0.22,
      y: colY + colH - 0.56,
      w: colW - 0.44,
      h: 0.42,
      fontSize: 9,
      color: palette.mutedHex,
      valign: 'bottom'
    })

    // ② 空间色彩体系（带真实色板圆点）
    s.addText('② 空间色彩体系', {
      x: colXs[1] + 0.22,
      y: colY + 0.22,
      w: colW - 0.44,
      h: 0.34,
      fontSize: 13.5,
      bold: true,
      color: palette.brassHex
    })
    const colorLabels =
      brief?.stylePalette?.colors && brief.stylePalette.colors.length > 0
        ? brief.stylePalette.colors.slice(0, 6)
        : styleBible.swatches.map((hex, i) => `主色调 #${i + 1} (${hex.toUpperCase()})`)
    const colorRoles = ['大面基调色', '核心主题色', '空间强调色', '软装点缀色', '过渡中性色', '细节收口色']
    colorLabels.forEach((label, idx) => {
      const sy = colY + 0.72 + idx * 0.64
      const swatchHex = resolveColorSwatchHex(label, styleBible.swatches[idx % styleBible.swatches.length])
      s.addShape(pres.ShapeType.ellipse, {
        x: colXs[1] + 0.24,
        y: sy + 0.05,
        w: 0.42,
        h: 0.42,
        fill: { color: swatchHex },
        line: { color: palette.borderHex, width: 0.9 }
      })
      s.addText(truncateText(label, 18), {
        x: colXs[1] + 0.8,
        y: sy + 0.03,
        w: colW - 1.05,
        h: 0.24,
        fontSize: 11,
        bold: true,
        color: palette.fgHex
      })
      s.addText(`${colorRoles[idx] || '辅色点缀'}  ·  #${swatchHex}`, {
        x: colXs[1] + 0.8,
        y: sy + 0.27,
        w: colW - 1.05,
        h: 0.22,
        fontSize: 8.8,
        color: palette.mutedHex
      })
    })
    s.addText('黄金配比建议：60% 墙顶基调 / 30% 柜体家具 / 10% 金属软装', {
      x: colXs[1] + 0.22,
      y: colY + colH - 0.56,
      w: colW - 0.44,
      h: 0.42,
      fontSize: 9,
      color: palette.mutedHex,
      valign: 'bottom'
    })

    // ③ 灯光色温与氛围策略
    s.addText('③ 灯光色温与氛围策略', {
      x: colXs[2] + 0.22,
      y: colY + 0.22,
      w: colW - 0.44,
      h: 0.34,
      fontSize: 13.5,
      bold: true,
      color: palette.brassHex
    })
    const lightingNote = cleanText(brief?.stylePalette?.lightingNote, styleBible.lightingKelvin)
    s.addShape(pres.ShapeType.roundRect, {
      x: colXs[2] + 0.22,
      y: colY + 0.72,
      w: colW - 0.44,
      h: 1.48,
      fill: { color: palette.subCardHex },
      line: { color: palette.borderHex, width: 0.6 },
      rectRadius: 0.05
    })
    s.addText('全屋照明策略', {
      x: colXs[2] + 0.36,
      y: colY + 0.82,
      w: colW - 0.72,
      h: 0.26,
      fontSize: 10,
      bold: true,
      color: palette.brassHex
    })
    s.addText(truncateText(lightingNote, 115), {
      x: colXs[2] + 0.36,
      y: colY + 1.1,
      w: colW - 0.72,
      h: 1.02,
      fontSize: 10,
      color: palette.fgHex,
      valign: 'top'
    })

    // 灯光专项红线（例如镜前灯带忌射灯）
    const lightingRedlines = (brief?.redlines || []).filter((r) => /灯|射灯|镜前|化妆|眩光|光/.test(r))
    const lightingRedlineText =
      lightingRedlines.length > 0
        ? lightingRedlines.join('；')
        : /射灯|镜前|灯带/.test(lightingNote)
          ? '严格遵循镜前柔光灯带照明，镜前与床头严禁直照射灯造成面部阴影。'
          : `避免色温混杂与炫光直射；${cleanText(styleBible.forbidden, '全屋保持高显指 Ra≥95 防眩照明')}`

    s.addShape(pres.ShapeType.roundRect, {
      x: colXs[2] + 0.22,
      y: colY + 2.38,
      w: colW - 0.44,
      h: 1.38,
      fill: { color: palette.crimsonBgHex },
      line: { color: palette.crimsonBorderHex, width: 1.0 },
      rectRadius: 0.05
    })
    s.addText('灯光红线与防眩纪律', {
      x: colXs[2] + 0.36,
      y: colY + 2.48,
      w: colW - 0.72,
      h: 0.26,
      fontSize: 10,
      bold: true,
      color: palette.crimsonHex
    })
    s.addText(truncateText(lightingRedlineText, 95), {
      x: colXs[2] + 0.36,
      y: colY + 2.76,
      w: colW - 0.72,
      h: 0.92,
      fontSize: 9.8,
      color: palette.fgHex,
      valign: 'top'
    })

    s.addText(
      '• 建议色温：3000K–3500K 暖中性防眩\n• 显色指数：Ra≥95（重点还原木纹/肤色/画作）\n• 智能控制：多回路分区情景调光（会客/用餐/起夜）',
      {
        x: colXs[2] + 0.24,
        y: colY + 3.92,
        w: colW - 0.48,
        h: 1.15,
        fontSize: 9.2,
        color: palette.mutedHex,
        valign: 'top'
      }
    )

    addProposalFooter(s, safeTitle, slideCount, palette, brandCtx.footerBrandText)
  }

  // -------------------------------------------------------------------------
  // Slide 4 — 第三部分 · 三案差异化对比总表（解决什么 vs 牺牲什么）
  // -------------------------------------------------------------------------
  {
    const s = pres.addSlide()
    slideCount++
    s.background = { color: palette.bgHex }

    s.addText('PART 03 / THREE-OPTION CONCEPT COMPARISON', {
      x: 0.65,
      y: 0.36,
      w: 9.0,
      h: 0.26,
      fontSize: 9.5,
      bold: true,
      color: palette.brassHex,
      charSpacing: 1.3
    })
    s.addText('第三部分 · 三案差异化对比总表（解决什么 vs 牺牲什么）', {
      x: 0.65,
      y: 0.64,
      w: 11.9,
      h: 0.44,
      fontSize: 21,
      bold: true,
      color: palette.fgHex
    })
    s.addText('严守红线前提下对比 A / B / C 三套布局的核心收益与取舍代价，聚焦高效决策', {
      x: 0.65,
      y: 1.1,
      w: 12.0,
      h: 0.28,
      fontSize: 10.5,
      color: palette.mutedHex
    })

    const headerCells: PptxGenJS.TableCell[] = [
      '方案名称',
      '定位策略',
      '解决核心痛点',
      '牺牲与妥协',
      '一句话取舍',
      '初步造价区间'
    ].map((text) => ({
      text,
      options: {
        fill: { color: palette.tableHeaderBgHex },
        color: palette.tableHeaderFgHex,
        bold: true,
        fontSize: 10,
        align: 'center',
        valign: 'middle',
        margin: [6, 6, 6, 6],
        border: { type: 'solid', pt: 0.75, color: palette.borderHex }
      }
    }))

    const bodyRows: PptxGenJS.TableRow[] = conceptOptions.map((opt, idx) => {
      const isRec = Boolean(opt.recommended)
      const rowFill = isRec ? palette.brassSoftHex : idx % 2 === 0 ? palette.cardHex : palette.subCardHex
      const rowBorderColor = isRec ? palette.brassHex : palette.borderHex
      const borderSpec = { type: 'solid' as const, pt: isRec ? 1.1 : 0.6, color: rowBorderColor }

      const nameLabel = isRec
        ? `★ 推荐\n${truncateText(cleanText(opt.title, `方案 ${opt.optionId}`), 30)}`
        : truncateText(cleanText(opt.title, `方案 ${opt.optionId}`), 32)
      const solvesText =
        opt.solves && opt.solves.length > 0
          ? opt.solves.slice(0, 3).map((x) => `✓ ${truncateText(x, 34)}`).join('\n')
          : '✓ 严格满足核心功能诉求'
      const sacrificesText =
        opt.sacrifices && opt.sacrifices.length > 0
          ? opt.sacrifices.slice(0, 2).map((x) => `△ ${truncateText(x, 32)}`).join('\n')
          : '△ 常规工期与拆改取舍'

      return [
        {
          text: nameLabel,
          options: {
            fill: { color: rowFill },
            color: isRec ? palette.brassHex : palette.fgHex,
            bold: true,
            fontSize: 9.5,
            valign: 'middle',
            margin: [6, 6, 6, 6],
            border: borderSpec
          }
        },
        {
          text: truncateText(cleanText(opt.focusTag, '全屋优化'), 42),
          options: {
            fill: { color: rowFill },
            color: palette.fgHex,
            fontSize: 9,
            valign: 'middle',
            margin: [6, 6, 6, 6],
            border: borderSpec
          }
        },
        {
          text: solvesText,
          options: {
            fill: { color: rowFill },
            color: palette.fgHex,
            fontSize: 8.8,
            valign: 'top',
            margin: [6, 6, 6, 6],
            border: borderSpec
          }
        },
        {
          text: sacrificesText,
          options: {
            fill: { color: rowFill },
            color: palette.mutedHex,
            fontSize: 8.8,
            valign: 'top',
            margin: [6, 6, 6, 6],
            border: borderSpec
          }
        },
        {
          text: truncateText(cleanText(opt.oneLineTradeoff, '平衡功能与成本'), 64),
          options: {
            fill: { color: rowFill },
            color: palette.fgHex,
            fontSize: 8.8,
            valign: 'middle',
            margin: [6, 6, 6, 6],
            border: borderSpec
          }
        },
        {
          text: cleanText(opt.budgetRangeWan, '待测算'),
          options: {
            fill: { color: rowFill },
            color: isRec ? palette.brassHex : palette.fgHex,
            bold: true,
            fontSize: 9.8,
            align: 'center',
            valign: 'middle',
            margin: [6, 6, 6, 6],
            border: borderSpec
          }
        }
      ]
    })

    s.addTable([headerCells, ...bodyRows], {
      x: 0.55,
      y: 1.5,
      w: 12.23,
      colW: [1.95, 1.65, 2.75, 2.35, 2.28, 1.25],
      rowH: [0.46, 1.55, 1.55, 1.55].slice(0, 1 + bodyRows.length),
      autoPage: false
    })

    addProposalFooter(s, safeTitle, slideCount, palette, brandCtx.footerBrandText)
  }

  // -------------------------------------------------------------------------
  // Slide 5 (条件页) — 基准平面 / 方案图展示页 (fitContainBox 零畸变)
  // -------------------------------------------------------------------------
  if (resolvedPlanEntries.length > 0) {
    const s = pres.addSlide()
    slideCount++
    s.background = { color: palette.bgHex }

    s.addText('PART 03B / BASE CAD & CONCEPT FLOORPLAN', {
      x: 0.65,
      y: 0.36,
      w: 9.0,
      h: 0.26,
      fontSize: 9.5,
      bold: true,
      color: palette.brassHex,
      charSpacing: 1.3
    })
    s.addText('基准平面 / 概念布局方案图展示', {
      x: 0.65,
      y: 0.64,
      w: 11.9,
      h: 0.44,
      fontSize: 22,
      bold: true,
      color: palette.fgHex
    })

    // 去重相同 URL 的平面图
    const uniquePlans: Array<{
      url: string
      asset: ResolvedPptxImage
      options: ConceptOptionItem[]
    }> = []
    for (const entry of resolvedPlanEntries) {
      const existing = uniquePlans.find((u) => u.url === entry.url)
      if (existing) {
        existing.options.push(entry.option)
      } else {
        uniquePlans.push({ url: entry.url, asset: entry.asset, options: [entry.option] })
      }
    }

    if (uniquePlans.length === 1) {
      const plan = uniquePlans[0]
      const heroFrame = { x: 0.65, y: 1.28, w: 8.8, h: 5.42 }
      s.addShape(pres.ShapeType.rect, {
        x: heroFrame.x,
        y: heroFrame.y,
        w: heroFrame.w,
        h: heroFrame.h,
        fill: { color: palette.cardHex },
        line: { color: palette.borderHex, width: 0.9 }
      })
      const fitted = fitContainBox(
        { x: heroFrame.x + 0.12, y: heroFrame.y + 0.12, w: heroFrame.w - 0.24, h: heroFrame.h - 0.24 },
        plan.asset.width,
        plan.asset.height
      )
      s.addImage({
        data: plan.asset.data,
        x: fitted.x,
        y: fitted.y,
        w: fitted.w,
        h: fitted.h
      })

      s.addShape(pres.ShapeType.roundRect, {
        x: 9.68,
        y: 1.28,
        w: 3.0,
        h: 5.42,
        fill: { color: palette.cardHex },
        line: { color: palette.borderHex, width: 0.9 },
        rectRadius: 0.06
      })
      s.addText('平面基准动线说明', {
        x: 9.88,
        y: 1.48,
        w: 2.6,
        h: 0.3,
        fontSize: 12,
        bold: true,
        color: palette.brassHex
      })
      const refSummary = conceptOptions
        .map(
          (opt) =>
            `${opt.recommended ? '★ ' : ''}方案 ${opt.optionId} · ${truncateText(cleanText(opt.focusTag), 20)}\n${truncateText(cleanText(opt.circulationSummary, opt.oneLineTradeoff), 54)}`
        )
        .join('\n\n')
      s.addText(refSummary, {
        x: 9.88,
        y: 1.88,
        w: 2.6,
        h: 4.65,
        fontSize: 9.2,
        color: palette.fgHex,
        valign: 'top'
      })
    } else {
      const shown = uniquePlans.slice(0, 3)
      const gap = 0.24
      const cardW = (12.03 - gap * (shown.length - 1)) / shown.length
      shown.forEach((plan, idx) => {
        const cx = 0.65 + idx * (cardW + gap)
        const opt = plan.options[0]
        const isRec = plan.options.some((o) => o.recommended)
        s.addShape(pres.ShapeType.roundRect, {
          x: cx,
          y: 1.28,
          w: cardW,
          h: 5.42,
          fill: { color: palette.cardHex },
          line: { color: isRec ? palette.brassHex : palette.borderHex, width: isRec ? 1.5 : 0.9 },
          rectRadius: 0.06
        })
        const imgFrame = { x: cx + 0.14, y: 1.42, w: cardW - 0.28, h: 3.88 }
        const fitted = fitContainBox(imgFrame, plan.asset.width, plan.asset.height)
        s.addImage({
          data: plan.asset.data,
          x: fitted.x,
          y: fitted.y,
          w: fitted.w,
          h: fitted.h
        })
        s.addText(
          `${isRec ? '★ ' : ''}${truncateText(cleanText(opt.title, `方案 ${opt.optionId}`), 24)}`,
          {
            x: cx + 0.16,
            y: 5.42,
            w: cardW - 0.32,
            h: 0.32,
            fontSize: 10.5,
            bold: true,
            color: isRec ? palette.brassHex : palette.fgHex
          }
        )
        s.addText(truncateText(cleanText(opt.oneLineTradeoff, opt.focusTag), 52), {
          x: cx + 0.16,
          y: 5.76,
          w: cardW - 0.32,
          h: 0.82,
          fontSize: 8.8,
          color: palette.mutedHex,
          valign: 'top'
        })
      })
    }

    addProposalFooter(s, safeTitle, slideCount, palette, brandCtx.footerBrandText)
  }

  // -------------------------------------------------------------------------
  // Slide 6 — 第四部分 · 设计师推荐方案与理由 + 三档造价与取舍关系
  // -------------------------------------------------------------------------
  {
    const s = pres.addSlide()
    slideCount++
    s.background = { color: palette.bgHex }

    s.addText('PART 04 / DESIGNER RECOMMENDATION & 3-TIER BUDGET', {
      x: 0.65,
      y: 0.36,
      w: 9.5,
      h: 0.26,
      fontSize: 9.5,
      bold: true,
      color: palette.brassHex,
      charSpacing: 1.3
    })
    s.addText('第四部分 · 设计师推荐方案与理由 + 三档造价与取舍关系', {
      x: 0.65,
      y: 0.64,
      w: 11.9,
      h: 0.44,
      fontSize: 21,
      bold: true,
      color: palette.fgHex
    })

    const recOption = conceptOptions.find((o) => o.recommended) || conceptOptions[0]
    s.addShape(pres.ShapeType.roundRect, {
      x: 0.65,
      y: 1.24,
      w: 12.03,
      h: 1.72,
      fill: { color: palette.brassSoftHex },
      line: { color: palette.brassHex, width: 1.5 },
      rectRadius: 0.08
    })
    s.addText(
      `★ 主案设计师推荐：${cleanText(recOption.title, `方案 ${recOption.optionId}`)}   ｜   参考造价区间：${cleanText(recOption.budgetRangeWan, '待测算')}`,
      {
        x: 0.9,
        y: 1.38,
        w: 11.5,
        h: 0.36,
        fontSize: 13.5,
        bold: true,
        color: palette.brassHex
      }
    )
    const reasonBody = cleanText(recOption.recommendReason, recOption.oneLineTradeoff)
    s.addText(`推荐理由：${truncateText(reasonBody, 130)}`, {
      x: 0.9,
      y: 1.78,
      w: 11.5,
      h: 0.66,
      fontSize: 10.5,
      color: palette.fgHex,
      valign: 'top'
    })
    s.addText(`一句话取舍：${truncateText(cleanText(recOption.oneLineTradeoff), 80)}`, {
      x: 0.9,
      y: 2.48,
      w: 11.5,
      h: 0.34,
      fontSize: 9.8,
      bold: true,
      color: palette.mutedHex
    })

    // 下方三档造价表（经济轻装 / 品质精装 / 私宅高定）
    const econTotal = Math.round((areaM2 * 2200) / 1000) / 10
    const luxTotal = Math.round((areaM2 * 3800) / 1000) / 10
    const bespokeTotal = Math.round((areaM2 * 6200) / 1000) / 10

    const budgetHeaders: PptxGenJS.TableCell[] = [
      '造价档位',
      '综合单价参考',
      `按 ${areaM2} ㎡ 估算总额`,
      '核心主材与设备配置',
      '取舍与适配建议'
    ].map((text) => ({
      text,
      options: {
        fill: { color: palette.tableHeaderBgHex },
        color: palette.tableHeaderFgHex,
        bold: true,
        fontSize: 10,
        align: 'center',
        valign: 'middle',
        margin: [6, 6, 6, 6],
        border: { type: 'solid', pt: 0.75, color: palette.borderHex }
      }
    }))

    const tierRowsData: Array<{
      tier: string
      unit: string
      total: string
      spec: string
      tradeoff: string
      highlight?: boolean
    }> = [
      {
        tier: '经济轻装',
        unit: '¥2,200 / ㎡',
        total: `约 ¥${econTotal} 万`,
        spec: '环保乳胶漆 + 实木复合地板 + 常规板式定制柜 + 基础防眩灯光',
        tradeoff: '严守预算上限，保留全部核心刚需与红线，削减墙面造型与大面石材'
      },
      {
        tier: '品质精装（推荐）',
        unit: '¥3,800 / ㎡',
        total: `约 ¥${luxTotal} 万`,
        spec: '轻法式/实木护墙线条 + 天然岩板/洞石 + 锁牌五金高定柜 + 镜前柔光灯带与多回路调光',
        tradeoff: '颜值、耐用度与 10 年居住体验综合性价比最优，完整匹配主案推荐方案',
        highlight: true
      },
      {
        tier: '私宅高定',
        unit: '¥6,200 / ㎡',
        total: `约 ¥${bespokeTotal} 万`,
        spec: '对纹天然奢石大板 + 进口鱼骨拼实木 + 恒温大酒柜/防尘展柜 + 全宅智能调光与原创软装',
        tradeoff: '追求极致工艺收口与收藏级私宅气场，需预留较长主材与定制周期'
      }
    ]

    const budgetRows: PptxGenJS.TableRow[] = tierRowsData.map((row, idx) => {
      const fill = row.highlight ? palette.brassSoftHex : idx % 2 === 0 ? palette.cardHex : palette.subCardHex
      const bColor = row.highlight ? palette.brassHex : palette.borderHex
      const border = { type: 'solid' as const, pt: row.highlight ? 1.1 : 0.6, color: bColor }
      return [
        {
          text: row.tier,
          options: {
            fill: { color: fill },
            color: row.highlight ? palette.brassHex : palette.fgHex,
            bold: true,
            fontSize: 10,
            align: 'center',
            valign: 'middle',
            margin: [6, 6, 6, 6],
            border
          }
        },
        {
          text: row.unit,
          options: {
            fill: { color: fill },
            color: palette.fgHex,
            fontSize: 9.8,
            align: 'center',
            valign: 'middle',
            margin: [6, 6, 6, 6],
            border
          }
        },
        {
          text: row.total,
          options: {
            fill: { color: fill },
            color: row.highlight ? palette.brassHex : palette.fgHex,
            bold: true,
            fontSize: 11,
            align: 'center',
            valign: 'middle',
            margin: [6, 6, 6, 6],
            border
          }
        },
        {
          text: row.spec,
          options: {
            fill: { color: fill },
            color: palette.fgHex,
            fontSize: 9,
            valign: 'middle',
            margin: [6, 6, 6, 6],
            border
          }
        },
        {
          text: row.tradeoff,
          options: {
            fill: { color: fill },
            color: palette.mutedHex,
            fontSize: 9,
            valign: 'middle',
            margin: [6, 6, 6, 6],
            border
          }
        }
      ]
    })

    s.addTable([budgetHeaders, ...budgetRows], {
      x: 0.65,
      y: 3.18,
      w: 12.03,
      colW: [1.85, 1.5, 1.85, 3.83, 3.0],
      rowH: [0.44, 0.92, 0.98, 0.92],
      autoPage: false
    })

    s.addText(
      '注：详细工程分项、主材含损采购总表、独立锁牌防替换五金表与水电点位请见配套导出的《全屋造价与6表联动BOM.xlsx》。',
      {
        x: 0.65,
        y: 6.56,
        w: 12.03,
        h: 0.3,
        fontSize: 9,
        color: palette.mutedHex
      }
    )

    addProposalFooter(s, safeTitle, slideCount, palette, brandCtx.footerBrandText)
  }

  // -------------------------------------------------------------------------
  // 条件页 — 预算减配优化对照表（Budget Trade-Off Simulator）
  // -------------------------------------------------------------------------
  if (appliedTradeoffs.length > 0) {
    slideCount++
    addBudgetTradeoffSlide({
      pres,
      safeTitle,
      slideNum: slideCount,
      areaM2,
      palette,
      brandCtx,
      appliedTradeoffs,
      targetBudgetWan: request.targetBudgetWan ?? brief?.budgetWan
    })
  }

  // -------------------------------------------------------------------------
  // Slides 7..N — 核心空间效果图意向展示页 (fitContainBox 零畸变，上限 12 页)
  // -------------------------------------------------------------------------
  const cappedRenders = resolvedRenders.slice(0, 12)
  cappedRenders.forEach((render, idx) => {
    const s = pres.addSlide()
    slideCount++
    s.background = { color: palette.bgHex }

    const num = String(idx + 1).padStart(2, '0')
    s.addText(`VIEW ${num} / ${String(cappedRenders.length).padStart(2, '0')}  ·  ${render.roomTag}`, {
      x: 0.65,
      y: 0.36,
      w: 8.5,
      h: 0.28,
      fontSize: 10,
      bold: true,
      color: palette.brassHex,
      charSpacing: 1.2
    })
    s.addText(render.title, {
      x: 0.65,
      y: 0.64,
      w: 11.8,
      h: 0.44,
      fontSize: 20,
      bold: true,
      color: palette.fgHex
    })

    const heroFrame = { x: 0.65, y: 1.18, w: 9.4, h: 5.29 }
    const fitted = fitContainBox(heroFrame, render.width, render.height)
    s.addShape(pres.ShapeType.rect, {
      x: heroFrame.x,
      y: heroFrame.y,
      w: heroFrame.w,
      h: heroFrame.h,
      fill: { color: palette.cardHex },
      line: { color: palette.borderHex, width: 0.8 }
    })
    s.addImage({
      data: render.data,
      x: fitted.x,
      y: fitted.y,
      w: fitted.w,
      h: fitted.h
    })

    s.addShape(pres.ShapeType.roundRect, {
      x: 10.25,
      y: 1.18,
      w: 2.45,
      h: 5.29,
      fill: { color: palette.cardHex },
      line: { color: palette.borderHex, width: 0.8 },
      rectRadius: 0.06
    })
    s.addText('空间设计要点', {
      x: 10.42,
      y: 1.38,
      w: 2.1,
      h: 0.3,
      fontSize: 11,
      bold: true,
      color: palette.brassHex
    })
    s.addText(render.notes, {
      x: 10.42,
      y: 1.75,
      w: 2.1,
      h: 2.55,
      fontSize: 10,
      color: palette.fgHex,
      valign: 'top'
    })
    s.addShape(pres.ShapeType.line, {
      x: 10.42,
      y: 4.5,
      w: 2.1,
      h: 0,
      line: { color: palette.borderHex, width: 0.5 }
    })
    s.addText('统一风格与红线约束', {
      x: 10.42,
      y: 4.66,
      w: 2.1,
      h: 0.25,
      fontSize: 9.5,
      bold: true,
      color: palette.mutedHex
    })
    const matLines = [
      `• 风格：${styleDisplayName}`,
      `• 材质：${truncateText(brief?.stylePalette?.materials?.[0] || styleBible.primaryWood, 24)}`,
      `• 灯光：${truncateText(brief?.stylePalette?.lightingNote || styleBible.lightingKelvin, 26)}`
    ].join('\n')
    s.addText(matLines, {
      x: 10.42,
      y: 4.96,
      w: 2.1,
      h: 1.38,
      fontSize: 9,
      color: palette.mutedHex,
      valign: 'top'
    })

    addProposalFooter(s, safeTitle, slideCount, palette, brandCtx.footerBrandText)
  })

  // -------------------------------------------------------------------------
  // Final Slide — 第五部分 · 确认冻结节点与四阶段项目时间表
  // -------------------------------------------------------------------------
  {
    const s = pres.addSlide()
    slideCount++
    s.background = { color: palette.bgHex }

    s.addText('PART 05 / FREEZE MILESTONES & 4-STAGE PROJECT SCHEDULE', {
      x: 0.65,
      y: 0.36,
      w: 9.5,
      h: 0.26,
      fontSize: 9.5,
      bold: true,
      color: palette.brassHex,
      charSpacing: 1.3
    })
    s.addText('第五部分 · 确认冻结节点与四阶段项目时间表', {
      x: 0.65,
      y: 0.64,
      w: 11.9,
      h: 0.44,
      fontSize: 22,
      bold: true,
      color: palette.fgHex
    })
    const timeMeta = [
      cleanText(brief?.handoverDate) ? `交房节点：${cleanText(brief?.handoverDate)}` : '',
      cleanText(brief?.moveInDate) ? `计划入住：${cleanText(brief?.moveInDate)}` : '',
      '遵循“一阶段一冻结”原则，签字后锁定当期成果，避免施工期返工与预算失控'
    ]
      .filter(Boolean)
      .join('  ｜  ')
    s.addText(timeMeta, {
      x: 0.65,
      y: 1.1,
      w: 12.0,
      h: 0.28,
      fontSize: 10.2,
      color: palette.mutedHex
    })

    const scheduleHeaders: PptxGenJS.TableCell[] = [
      '项目阶段',
      '核心交付成果',
      '预计周期',
      '签字冻结门控（下一阶段准入条件）'
    ].map((text) => ({
      text,
      options: {
        fill: { color: palette.tableHeaderBgHex },
        color: palette.tableHeaderFgHex,
        bold: true,
        fontSize: 10,
        align: 'center',
        valign: 'middle',
        margin: [6, 6, 6, 6],
        border: { type: 'solid', pt: 0.75, color: palette.borderHex }
      }
    }))

    const milestones: Array<[string, string, string, string]> = [
      [
        '阶段一 需求定向与量房',
        '九维度《设计任务书》、红线底线清单、现场复尺与原始结构校核',
        '第 1–2 周',
        '业主确认九维度需求、缺失追问项与底线红线并签字定调'
      ],
      [
        '阶段二 概念方案冻结',
        'A/B/C 三案差异化对比、五段式商业提案、核心空间效果图意向',
        '第 3–4 周',
        '选定唯一平面布局方案与造价档位，签字冻结不再大改格局'
      ],
      [
        '阶段三 深化图纸/材料/预算会审',
        '9 项施工图全套校审、6 表联动预算/主材/锁牌五金表、主材留样',
        '第 5–8 周',
        '三方图纸会审通过 + 主材留样签字 + 工程预算锁定封存'
      ],
      [
        '阶段四 施工交底与软装竣工',
        '四方开工交底、6 节点隐蔽验收留档、变更签证台账、交付 6 项自查',
        '第 9–24 周',
        '隐蔽留档齐全、变更签证闭环、软装摆场与竣工验收交付'
      ]
    ]

    const scheduleRows: PptxGenJS.TableRow[] = milestones.map(([stage, deliverables, duration, gate], idx) => {
      const isCurrent = idx === 1
      const fill = isCurrent ? palette.brassSoftHex : idx % 2 === 0 ? palette.cardHex : palette.subCardHex
      const bColor = isCurrent ? palette.brassHex : palette.borderHex
      const border = { type: 'solid' as const, pt: isCurrent ? 1.1 : 0.6, color: bColor }
      return [
        {
          text: stage,
          options: {
            fill: { color: fill },
            color: isCurrent ? palette.brassHex : palette.fgHex,
            bold: true,
            fontSize: 10,
            valign: 'middle',
            margin: [6, 8, 6, 8],
            border
          }
        },
        {
          text: deliverables,
          options: {
            fill: { color: fill },
            color: palette.fgHex,
            fontSize: 9.3,
            valign: 'middle',
            margin: [6, 8, 6, 8],
            border
          }
        },
        {
          text: duration,
          options: {
            fill: { color: fill },
            color: palette.brassHex,
            bold: true,
            fontSize: 9.8,
            align: 'center',
            valign: 'middle',
            margin: [6, 6, 6, 6],
            border
          }
        },
        {
          text: gate,
          options: {
            fill: { color: fill },
            color: palette.fgHex,
            fontSize: 9.3,
            valign: 'middle',
            margin: [6, 8, 6, 8],
            border
          }
        }
      ]
    })

    s.addTable([scheduleHeaders, ...scheduleRows], {
      x: 0.65,
      y: 1.5,
      w: 12.03,
      colW: [2.65, 4.15, 1.38, 3.85],
      rowH: [0.44, 0.84, 0.84, 0.84, 0.84],
      autoPage: false
    })

    // 底部客户签字冻结确认栏
    s.addShape(pres.ShapeType.roundRect, {
      x: 0.65,
      y: 5.52,
      w: 12.03,
      h: 1.24,
      fill: { color: palette.cardHex },
      line: { color: palette.brassHex, width: 1.3 },
      rectRadius: 0.06
    })
    s.addText('概念方案冻结确认栏（签字即锁定选定平面方案、风格色板与预算档位，进入阶段三施工图深化）', {
      x: 0.9,
      y: 5.66,
      w: 11.5,
      h: 0.3,
      fontSize: 10.5,
      bold: true,
      color: palette.brassHex
    })
    s.addText(
      '选定冻结方案：☐ 方案 A   ☐ 方案 B   ☐ 方案 C      ｜      方案冻结签字：__________  日期：____年__月__日',
      {
        x: 0.9,
        y: 6.1,
        w: 11.5,
        h: 0.44,
        fontSize: 12,
        bold: true,
        color: palette.fgHex,
        valign: 'middle'
      }
    )

    addProposalFooter(s, safeTitle, slideCount, palette, brandCtx.footerBrandText)
  }

  // -------------------------------------------------------------------------
  // 条件尾页 — 白标工作室联系卡片与微信二维码
  // -------------------------------------------------------------------------
  if (brandCtx.hasContactCard) {
    slideCount++
    addBrandClosingContactSlide({
      pres,
      safeTitle,
      slideNum: slideCount,
      palette,
      brandCtx
    })
  }

  return slideCount
}

/**
 * 导出真正可二次编辑的原生 PowerPoint (.pptx) 建筑/室内全案提案演示稿（基于 PptxGenJS，零外部软件依赖）
 */
export async function exportEditablePptxDeck(
  request: PptxDeckExportRequest,
  projectDir: string,
  options?: {
    resolveProtocolBytes?: (url: string) => Promise<{ bytes: Uint8Array; mimeType: string } | null>
  }
): Promise<PptxDeckExportResult> {
  const safeTitle = request.projectTitle?.trim() || '全屋空间设计概念提案'
  const brandCtx = await resolveBrandContext(request.brandProfile)
  const appliedTradeoffs: BudgetTradeoffItem[] = Array.isArray(request.budgetTradeoffs)
    ? request.budgetTradeoffs.filter((t) => Boolean(t && t.applied))
    : []

  const pres = new PptxGenJS()
  pres.layout = 'LAYOUT_WIDE' // 13.333 x 7.5 in (16:9)
  pres.author = brandCtx.leadDesigner ? `${brandCtx.studioName} · ${brandCtx.leadDesigner}` : brandCtx.studioName
  pres.company = brandCtx.studioName
  pres.title = safeTitle

  const isLight = request.theme === 'ivory'
  const bgHex = isLight ? 'F7F5F0' : '111216'
  const cardHex = isLight ? 'FFFFFF' : '1A1C22'
  const fgHex = isLight ? '1A1B1E' : 'F6F2E9'
  const mutedHex = isLight ? '6A6D75' : '9DA3AE'
  const brassHex = isLight ? '8A6520' : 'C8A45E'
  const borderHex = isLight ? 'E2DDD2' : '2D303A'
  const palette: ProposalThemePalette = {
    isLight,
    bgHex,
    cardHex,
    subCardHex: isLight ? 'F1EDE4' : '22252E',
    fgHex,
    mutedHex,
    brassHex,
    brassSoftHex: isLight ? 'F4EBD6' : '2A2418',
    borderHex,
    crimsonHex: isLight ? 'B91C1C' : 'F87171',
    crimsonBgHex: isLight ? 'FEF2F2' : '271519',
    crimsonBorderHex: isLight ? 'DC2626' : '991B1B',
    tableHeaderBgHex: isLight ? '23262E' : '262A35',
    tableHeaderFgHex: 'F6F2E9'
  }

  const rawArea = request.areaM2 !== undefined ? request.areaM2 : request.brief?.areaM2
  const areaM2 = normalizeAreaM2(rawArea)
  const styleBible =
    (request.styleBibleId && STYLE_BIBLE_PRESETS.find((b) => b.id === request.styleBibleId)) ||
    STYLE_BIBLE_PRESETS[0]

  // 预解析所有效果图数据与自然分辨率
  const resolvedRenders: ResolvedRenderSlideItem[] = []
  for (const r of request.renders || []) {
    const asset = await resolveImageToPptxAsset(r.url, options?.resolveProtocolBytes)
    if (asset) {
      resolvedRenders.push({
        title: r.title || '空间效果图',
        roomTag: r.roomTag || '空间方案',
        notes: r.notes || '严格锁定原始建筑结构与自然光影关系，材质与灯光色温保持全屋统一。',
        data: asset.data,
        width: asset.width,
        height: asset.height
      })
    }
  }

  const useFivePartProposal =
    request.mode === 'five-part-proposal' ||
    (request.mode !== 'gallery' &&
      (Boolean(request.brief) || (Array.isArray(request.conceptOptions) && request.conceptOptions.length > 0)))

  if (useFivePartProposal) {
    const slideCount = await buildFivePartCommercialProposalSlides({
      pres,
      request,
      safeTitle,
      areaM2,
      styleBible,
      palette,
      brandCtx,
      appliedTradeoffs,
      resolvedRenders,
      resolveProtocolBytes: options?.resolveProtocolBytes
    })

    const outDir = join(projectDir, 'presentations')
    mkdirSync(outDir, { recursive: true })
    const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)
    const rand = Math.random().toString(36).slice(2, 6).padEnd(4, '0')
    const fileName = `${safeFileName(safeTitle)}_五段式概念提案_${stamp}_${rand}.pptx`
    const pptxPath = join(outDir, fileName)
    await pres.writeFile({ fileName: pptxPath })

    return {
      pptxPath,
      slideCount,
      bytes: statSync(pptxPath).size,
      theme: request.theme || 'obsidian'
    }
  }

  let slideCount = 0

  // -------------------------------------------------------------------------
  // Slide 1: 封面页（支持全幅头图 + 可编辑标题与项目概况）
  // -------------------------------------------------------------------------
  {
    const s = pres.addSlide()
    slideCount++
    s.background = { color: bgHex }

    if (resolvedRenders[0]) {
      const hero = resolvedRenders[0]
      const coverBox = { x: 5.7, y: 0.55, w: 7.1, h: 6.4 }
      if (hero.width && hero.height && hero.width > 0 && hero.height > 0) {
        s.addImage({
          data: hero.data,
          x: coverBox.x,
          y: coverBox.y,
          w: coverBox.w,
          h: coverBox.w * (hero.height / hero.width),
          sizing: { type: 'cover', w: coverBox.w, h: coverBox.h }
        })
      } else {
        s.addImage({
          data: hero.data,
          x: coverBox.x,
          y: coverBox.y,
          w: coverBox.w,
          h: coverBox.h
        })
      }
      s.addShape(pres.ShapeType.rect, {
        x: coverBox.x,
        y: coverBox.y,
        w: coverBox.w,
        h: coverBox.h,
        line: { color: brassHex, width: 1 }
      })
    }

    // 顶部白标工作室品牌识别区（可选嵌入 Logo）
    if (brandCtx.logoAsset) {
      const fittedLogo = fitContainBox(
        { x: 0.7, y: 0.42, w: 1.25, h: 0.56 },
        brandCtx.logoAsset.width,
        brandCtx.logoAsset.height
      )
      s.addImage({
        data: brandCtx.logoAsset.data,
        x: fittedLogo.x,
        y: fittedLogo.y,
        w: fittedLogo.w,
        h: fittedLogo.h
      })
      s.addText(truncateText(brandCtx.studioName, 24), {
        x: 2.08,
        y: 0.44,
        w: 3.45,
        h: 0.28,
        fontSize: 12.5,
        bold: true,
        color: fgHex
      })
      s.addText(truncateText(brandCtx.tagline, 36), {
        x: 2.08,
        y: 0.74,
        w: 3.45,
        h: 0.24,
        fontSize: 8.2,
        color: mutedHex
      })
    } else {
      s.addText(truncateText(brandCtx.studioName, 30), {
        x: 0.7,
        y: 0.46,
        w: 4.8,
        h: 0.3,
        fontSize: 13,
        bold: true,
        color: fgHex
      })
      s.addText(truncateText(brandCtx.tagline, 46), {
        x: 0.7,
        y: 0.78,
        w: 4.8,
        h: 0.24,
        fontSize: 8.5,
        color: mutedHex
      })
    }

    s.addShape(pres.ShapeType.rect, { x: 0.7, y: 1.25, w: 0.65, h: 0.06, fill: { color: brassHex } })
    s.addText('ARCHITECTURAL CONCEPT PROPOSAL · 全案设计提案', {
      x: 0.7,
      y: 1.48,
      w: 4.8,
      h: 0.35,
      fontSize: 10,
      color: brassHex,
      bold: true,
      charSpacing: 1.5
    })
    s.addText(safeTitle, {
      x: 0.7,
      y: 1.95,
      w: 4.75,
      h: 1.4,
      fontSize: 30,
      bold: true,
      color: fgHex,
      valign: 'top'
    })
    s.addText(
      request.subtitle || `${styleBible.nameZh}  ·  约 ${areaM2} ㎡全屋空间规划与实景效果提案`,
      {
        x: 0.7,
        y: 3.45,
        w: 4.7,
        h: 0.75,
        fontSize: 13,
        color: mutedHex
      }
    )

    // 关键项目指标卡
    const metaRows = [
      ['设计风格体系', styleBible.nameZh],
      ['预估套内面积', `${areaM2} ㎡`],
      ['主案设计师', brandCtx.leadDesigner],
      ['空间与日期', `${resolvedRenders.length} 视角  ·  ${new Date().toISOString().slice(0, 10)}`]
    ]
    metaRows.forEach(([k, v], idx) => {
      const y = 4.6 + idx * 0.46
      s.addText(k, { x: 0.7, y, w: 1.6, h: 0.35, fontSize: 10, color: mutedHex })
      s.addText(truncateText(v, 30), { x: 2.35, y, w: 3.1, h: 0.35, fontSize: 11, bold: true, color: fgHex })
      s.addShape(pres.ShapeType.line, { x: 0.7, y: y + 0.36, w: 4.6, h: 0, line: { color: borderHex, width: 0.5 } })
    })

    const galleryCoverFooter = [brandCtx.studioName, brandCtx.contactLine].filter(Boolean).join('  ｜  ')
    s.addText(truncateText(galleryCoverFooter, 68), {
      x: 0.7,
      y: 6.85,
      w: 4.85,
      h: 0.3,
      fontSize: 8.8,
      color: mutedHex
    })
  }

  // -------------------------------------------------------------------------
  // Slide 2: 全屋风格圣经 & CMF 主材色板页
  // -------------------------------------------------------------------------
  {
    const s = pres.addSlide()
    slideCount++
    s.background = { color: bgHex }

    s.addText('01 / STYLE BIBLE & CMF MATERIAL BOARD', {
      x: 0.7,
      y: 0.5,
      w: 8,
      h: 0.3,
      fontSize: 10,
      color: brassHex,
      bold: true,
      charSpacing: 1.4
    })
    s.addText(`全屋风格圣经 · ${styleBible.nameZh}`, {
      x: 0.7,
      y: 0.85,
      w: 11.8,
      h: 0.55,
      fontSize: 24,
      bold: true,
      color: fgHex
    })
    s.addText(styleBible.subtitle, {
      x: 0.7,
      y: 1.42,
      w: 11.8,
      h: 0.35,
      fontSize: 12,
      color: mutedHex
    })

    // 4 色块主调色板
    styleBible.swatches.forEach((hex, idx) => {
      const x = 0.7 + idx * 3.05
      const cleanHex = hex.replace('#', '')
      s.addShape(pres.ShapeType.roundRect, {
        x,
        y: 2.05,
        w: 2.8,
        h: 1.6,
        fill: { color: cleanHex },
        line: { color: borderHex, width: 1 },
        rectRadius: 0.08
      })
      s.addText(`主色调 #${idx + 1}  ·  ${hex.toUpperCase()}`, {
        x,
        y: 3.74,
        w: 2.8,
        h: 0.3,
        fontSize: 10,
        bold: true,
        color: fgHex
      })
    })

    // 5 维 CMF 规范卡片
    const specs: Array<[string, string]> = [
      ['主木饰面与地板', styleBible.primaryWood],
      ['主石材与墙面体系', styleBible.primaryStone],
      ['五金与金属收口', styleBible.metalAccent],
      ['灯光色温与氛围策略', styleBible.lightingKelvin],
      ['落地避坑红线（禁忌项）', styleBible.forbidden]
    ]
    specs.forEach(([label, val], idx) => {
      const col = idx < 3 ? 0 : 1
      const row = idx < 3 ? idx : idx - 3
      const x = col === 0 ? 0.7 : 6.8
      const y = 4.35 + row * 0.92
      const w = col === 0 ? 5.8 : 5.8
      s.addShape(pres.ShapeType.roundRect, {
        x,
        y,
        w,
        h: 0.78,
        fill: { color: cardHex },
        line: { color: borderHex, width: 0.75 },
        rectRadius: 0.06
      })
      s.addText(label, { x: x + 0.18, y: y + 0.1, w: w - 0.36, h: 0.24, fontSize: 10, bold: true, color: brassHex })
      s.addText(val, { x: x + 0.18, y: y + 0.36, w: w - 0.36, h: 0.34, fontSize: 11, color: fgHex })
    })

    addProposalFooter(s, safeTitle, slideCount, palette, brandCtx.footerBrandText)
  }

  // -------------------------------------------------------------------------
  // Slide 3..N: 逐空间大图展示页（可编辑标题、空间亮点与材质说明）
  // -------------------------------------------------------------------------
  resolvedRenders.forEach((render, idx) => {
    const s = pres.addSlide()
    slideCount++
    s.background = { color: bgHex }

    const num = String(idx + 1).padStart(2, '0')
    s.addText(`VIEW ${num} / ${String(resolvedRenders.length).padStart(2, '0')}  ·  ${render.roomTag}`, {
      x: 0.65,
      y: 0.36,
      w: 8.0,
      h: 0.28,
      fontSize: 10,
      bold: true,
      color: brassHex,
      charSpacing: 1.2
    })
    s.addText(render.title, {
      x: 0.65,
      y: 0.64,
      w: 11.8,
      h: 0.44,
      fontSize: 20,
      bold: true,
      color: fgHex
    })

    // 主视觉大画框（按自然宽高比精确居中 contain，跨 PowerPoint / Keynote / WPS 零拉伸畸变）
    const heroFrame = { x: 0.65, y: 1.18, w: 9.4, h: 5.29 }
    const fitted = fitContainBox(heroFrame, render.width, render.height)
    s.addShape(pres.ShapeType.rect, {
      x: heroFrame.x,
      y: heroFrame.y,
      w: heroFrame.w,
      h: heroFrame.h,
      fill: { color: cardHex },
      line: { color: borderHex, width: 0.8 }
    })
    s.addImage({
      data: render.data,
      x: fitted.x,
      y: fitted.y,
      w: fitted.w,
      h: fitted.h
    })

    // 右侧可编辑设计说明栏
    s.addShape(pres.ShapeType.roundRect, {
      x: 10.25,
      y: 1.18,
      w: 2.45,
      h: 5.29,
      fill: { color: cardHex },
      line: { color: borderHex, width: 0.8 },
      rectRadius: 0.06
    })
    s.addText('空间设计要点', {
      x: 10.42,
      y: 1.38,
      w: 2.1,
      h: 0.3,
      fontSize: 11,
      bold: true,
      color: brassHex
    })
    s.addText(render.notes, {
      x: 10.42,
      y: 1.75,
      w: 2.1,
      h: 2.6,
      fontSize: 10.5,
      color: fgHex,
      valign: 'top'
    })
    s.addShape(pres.ShapeType.line, {
      x: 10.42,
      y: 4.55,
      w: 2.1,
      h: 0,
      line: { color: borderHex, width: 0.5 }
    })
    s.addText('统一材质约束', {
      x: 10.42,
      y: 4.7,
      w: 2.1,
      h: 0.25,
      fontSize: 9.5,
      bold: true,
      color: mutedHex
    })
    s.addText(`• ${styleBible.primaryWood}\n• ${styleBible.primaryStone}\n• ${styleBible.lightingKelvin}`, {
      x: 10.42,
      y: 5.0,
      w: 2.1,
      h: 1.3,
      fontSize: 9.5,
      color: mutedHex,
      valign: 'top'
    })

    addProposalFooter(s, safeTitle, slideCount, palette, brandCtx.footerBrandText)
  })

  // -------------------------------------------------------------------------
  // Final Slide: 三档初装预算概览与下一步交付里程碑
  // -------------------------------------------------------------------------
  {
    const s = pres.addSlide()
    slideCount++
    s.background = { color: bgHex }

    s.addText('BUDGET OVERVIEW & NEXT STEPS', {
      x: 0.7,
      y: 0.5,
      w: 8,
      h: 0.3,
      fontSize: 10,
      bold: true,
      color: brassHex,
      charSpacing: 1.4
    })
    s.addText(`全屋三档造价初估参考（按套内 ${areaM2} ㎡测算）`, {
      x: 0.7,
      y: 0.85,
      w: 11.8,
      h: 0.5,
      fontSize: 22,
      bold: true,
      color: fgHex
    })

    const econTotal = Math.round((areaM2 * 2200) / 1000) / 10
    const luxTotal = Math.round((areaM2 * 3800) / 1000) / 10
    const bespokeTotal = Math.round((areaM2 * 6200) / 1000) / 10

    const tiers = [
      {
        name: '经济轻装档',
        unit: '¥2,200 / ㎡',
        total: `约 ¥${econTotal} 万`,
        desc: '环保乳胶漆 + 实木复合地板 + 成品基础灯具与常规板式定制柜体，高性价比落地。'
      },
      {
        name: '意式轻奢档（推荐）',
        unit: '¥3,800 / ㎡',
        total: `约 ¥${luxTotal} 万`,
        desc: '烟熏橡木饰面 + 天然岩板/大理石背景 + 全屋无主灯线性光 + 高定肤感/茶玻定制柜体。'
      },
      {
        name: '顶豪高定档',
        unit: '¥6,200 / ㎡',
        total: `约 ¥${bespokeTotal} 万`,
        desc: '对纹天然奢石大板 + 进口鱼骨拼实木 + 全屋智能调光系统 + 设计师款原创家具灯具。'
      }
    ]

    tiers.forEach((tier, i) => {
      const x = 0.7 + i * 4.05
      const isRec = i === 1
      s.addShape(pres.ShapeType.roundRect, {
        x,
        y: 1.55,
        w: 3.8,
        h: 3.25,
        fill: { color: cardHex },
        line: { color: isRec ? brassHex : borderHex, width: isRec ? 1.8 : 0.8 },
        rectRadius: 0.08
      })
      s.addText(tier.name, { x: x + 0.22, y: 1.78, w: 3.35, h: 0.36, fontSize: 15, bold: true, color: isRec ? brassHex : fgHex })
      s.addText(tier.total, { x: x + 0.22, y: 2.24, w: 3.35, h: 0.52, fontSize: 26, bold: true, color: fgHex })
      s.addText(`折合综合单价 ${tier.unit}`, { x: x + 0.22, y: 2.82, w: 3.35, h: 0.28, fontSize: 10.5, color: brassHex })
      s.addText(tier.desc, { x: x + 0.22, y: 3.22, w: 3.35, h: 1.35, fontSize: 10.5, color: mutedHex, valign: 'top' })
    })

    s.addText(
      '注：详细分项单价、12区家具 BOM 尺寸及水电点位表请见配套导出的《全屋三档造价与BOM清单.xlsx》；本 PPT 全部文字、色板与图片均可在 PowerPoint / Keynote / WPS 中自由二次编辑。',
      {
        x: 0.7,
        y: 4.95,
        w: 11.9,
        h: 0.48,
        fontSize: 9.8,
        color: mutedHex
      }
    )

    if (appliedTradeoffs.length === 0 && brandCtx.hasContactCard) {
      // 在画廊模式尾页下方嵌入精致白标联系名片与二维码
      s.addShape(pres.ShapeType.roundRect, {
        x: 0.7,
        y: 5.52,
        w: 11.9,
        h: 1.28,
        fill: { color: cardHex },
        line: { color: brassHex, width: 1.1 },
        rectRadius: 0.08
      })
      const cardTextW = brandCtx.qrAsset ? 9.8 : 11.4
      s.addText(`${brandCtx.studioName}  ·  THANK YOU · 期待共筑理想居所`, {
        x: 0.96,
        y: 5.66,
        w: cardTextW,
        h: 0.34,
        fontSize: 13,
        bold: true,
        color: brassHex
      })
      const contactDetail = [
        brandCtx.leadDesigner ? `主案设计师：${brandCtx.leadDesigner}` : '',
        brandCtx.contactPhone ? `联系电话：${brandCtx.contactPhone}` : '',
        brandCtx.wechatId ? `微信对接：${brandCtx.wechatId}` : ''
      ]
        .filter(Boolean)
        .join('   ｜   ')
      s.addText(truncateText(contactDetail || brandCtx.tagline, 90), {
        x: 0.96,
        y: 6.06,
        w: cardTextW,
        h: 0.28,
        fontSize: 10.5,
        bold: true,
        color: fgHex
      })
      s.addText(truncateText(brandCtx.tagline, 80), {
        x: 0.96,
        y: 6.38,
        w: cardTextW,
        h: 0.26,
        fontSize: 9,
        color: mutedHex
      })
      if (brandCtx.qrAsset) {
        const fittedQr = fitContainBox(
          { x: 11.35, y: 5.64, w: 1.04, h: 1.04 },
          brandCtx.qrAsset.width,
          brandCtx.qrAsset.height
        )
        s.addImage({
          data: brandCtx.qrAsset.data,
          x: fittedQr.x,
          y: fittedQr.y,
          w: fittedQr.w,
          h: fittedQr.h
        })
      }
    } else {
      s.addText(`${brandCtx.studioName}  ·  THANK YOU · 期待共筑理想居所`, {
        x: 0.7,
        y: 6.18,
        w: 11.9,
        h: 0.45,
        fontSize: 14,
        bold: true,
        color: brassHex,
        align: 'center',
        charSpacing: 1.6
      })
    }

    addProposalFooter(s, safeTitle, slideCount, palette, brandCtx.footerBrandText)
  }

  // 条件页 — 预算减配优化对照表（Budget Trade-Off Simulator）
  if (appliedTradeoffs.length > 0) {
    slideCount++
    addBudgetTradeoffSlide({
      pres,
      safeTitle,
      slideNum: slideCount,
      areaM2,
      palette,
      brandCtx,
      appliedTradeoffs,
      targetBudgetWan: request.targetBudgetWan ?? request.brief?.budgetWan
    })
    if (brandCtx.hasContactCard) {
      slideCount++
      addBrandClosingContactSlide({
        pres,
        safeTitle,
        slideNum: slideCount,
        palette,
        brandCtx
      })
    }
  }

  const outDir = join(projectDir, 'presentations')
  mkdirSync(outDir, { recursive: true })
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)
  const rand = Math.random().toString(36).slice(2, 6).padEnd(4, '0')
  const fileName = `${safeFileName(safeTitle)}_可编辑提案_${stamp}_${rand}.pptx`
  const pptxPath = join(outDir, fileName)
  await pres.writeFile({ fileName: pptxPath })

  return {
    pptxPath,
    slideCount,
    bytes: statSync(pptxPath).size,
    theme: request.theme || 'obsidian'
  }
}
