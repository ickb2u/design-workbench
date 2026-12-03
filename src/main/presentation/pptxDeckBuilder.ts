import { existsSync, mkdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import PptxGenJS from 'pptxgenjs'
import { STYLE_BIBLE_PRESETS } from '../../shared/assets/fixtureStyleCatalog'
import type { PptxDeckExportRequest, PptxDeckExportResult } from '../../shared/bridgeApi'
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

  const pres = new PptxGenJS()
  pres.layout = 'LAYOUT_WIDE' // 13.333 x 7.5 in (16:9)
  pres.author = '造境工作台 · Design Workbench'
  pres.company = 'Design Workbench Studio'
  pres.title = safeTitle

  const isLight = request.theme === 'ivory'
  const bgHex = isLight ? 'F7F5F0' : '111216'
  const cardHex = isLight ? 'FFFFFF' : '1A1C22'
  const fgHex = isLight ? '1A1B1E' : 'F6F2E9'
  const mutedHex = isLight ? '6A6D75' : '9DA3AE'
  const brassHex = isLight ? '8A6520' : 'C8A45E'
  const borderHex = isLight ? 'E2DDD2' : '2D303A'

  const areaM2 = normalizeAreaM2(request.areaM2)
  const styleBible =
    (request.styleBibleId && STYLE_BIBLE_PRESETS.find((b) => b.id === request.styleBibleId)) ||
    STYLE_BIBLE_PRESETS[0]

  // 预解析所有效果图数据与自然分辨率
  const resolvedRenders: Array<{
    title: string
    roomTag: string
    notes: string
    data: string
    width?: number
    height?: number
  }> = []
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
      ['空间效果图数量', `${resolvedRenders.length} 视角方案`],
      ['提案日期', new Date().toISOString().slice(0, 10)]
    ]
    metaRows.forEach(([k, v], idx) => {
      const y = 4.6 + idx * 0.46
      s.addText(k, { x: 0.7, y, w: 1.6, h: 0.35, fontSize: 10, color: mutedHex })
      s.addText(v, { x: 2.35, y, w: 3.1, h: 0.35, fontSize: 11, bold: true, color: fgHex })
      s.addShape(pres.ShapeType.line, { x: 0.7, y: y + 0.36, w: 4.6, h: 0, line: { color: borderHex, width: 0.5 } })
    })

    s.addText('Generated by 造境工作台 · 原生可编辑 PowerPoint 汇报稿', {
      x: 0.7,
      y: 6.85,
      w: 4.8,
      h: 0.3,
      fontSize: 9,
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

    s.addText(`${safeTitle}  |  页码 ${slideCount}`, {
      x: 0.65,
      y: 6.9,
      w: 12.0,
      h: 0.28,
      fontSize: 9,
      color: mutedHex,
      align: 'right'
    })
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
        y: 1.65,
        w: 3.8,
        h: 3.3,
        fill: { color: cardHex },
        line: { color: isRec ? brassHex : borderHex, width: isRec ? 1.8 : 0.8 },
        rectRadius: 0.08
      })
      s.addText(tier.name, { x: x + 0.22, y: 1.9, w: 3.35, h: 0.38, fontSize: 15, bold: true, color: isRec ? brassHex : fgHex })
      s.addText(tier.total, { x: x + 0.22, y: 2.38, w: 3.35, h: 0.55, fontSize: 26, bold: true, color: fgHex })
      s.addText(`折合综合单价 ${tier.unit}`, { x: x + 0.22, y: 2.98, w: 3.35, h: 0.3, fontSize: 10.5, color: brassHex })
      s.addText(tier.desc, { x: x + 0.22, y: 3.4, w: 3.35, h: 1.3, fontSize: 10.5, color: mutedHex, valign: 'top' })
    })

    s.addText(
      '注：详细分项单价、12区家具 BOM 尺寸及水电点位表请见配套导出的《全屋三档造价与BOM清单.xlsx》；本 PPT 全部文字、色板与图片均可在 PowerPoint / Keynote / WPS 中自由二次编辑。',
      {
        x: 0.7,
        y: 5.35,
        w: 11.9,
        h: 0.7,
        fontSize: 10.5,
        color: mutedHex
      }
    )

    s.addText('THANK YOU · 期待共筑理想居所', {
      x: 0.7,
      y: 6.45,
      w: 11.9,
      h: 0.45,
      fontSize: 14,
      bold: true,
      color: brassHex,
      align: 'center',
      charSpacing: 2.0
    })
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
