import { createHash } from 'node:crypto'
import { open, type FileHandle } from 'node:fs/promises'
import { inflateSync } from 'node:zlib'
import { validateRenderAnnotations, type PlanAsset, type RenderBundle } from '../shared/sceneContract'

type BitmapSource = Extract<PlanAsset['source'], { kind: 'bitmap' }>
type DxfSource = Extract<PlanAsset['source'], { kind: 'dxf' }>
type Orientation = BitmapSource['orientation']
type RasterSize = readonly [width: number, height: number]
type ReadAt = (offset: number, length: number) => Promise<Buffer>

const PNG_SIG = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])
const EXIF_SIG = Buffer.from('Exif\0\0', 'ascii')
const MAX_META = 1024 * 1024
const MAX_SCANLINE = 128 * 1024 * 1024
const DXF_UNITS: Partial<Record<string, DxfSource['units']>> = { '1': 'inch', '2': 'foot', '4': 'mm', '5': 'cm', '6': 'm' }
const ADAM7 = [[0, 0, 8, 8], [4, 0, 8, 8], [0, 4, 4, 8], [2, 0, 4, 4], [0, 2, 2, 4], [1, 0, 2, 2], [0, 1, 1, 2]]
const CRC_TABLE = Uint32Array.from({ length: 256 }, (_, byte) => {
  let c = byte
  for (let b = 0; b < 8; b++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  return c >>> 0
})

function requireData(cond: unknown, msg: string): asserts cond { if (!cond) throw new Error(msg) }

async function readAt(file: FileHandle, offset: number, length: number): Promise<Buffer> {
  const bytes = Buffer.alloc(length)
  for (let total = 0; total < length;) {
    const { bytesRead } = await file.read(bytes, total, length - total, offset + total)
    requireData(bytesRead > 0, 'Unexpected end of asset file')
    total += bytesRead
  }
  return bytes
}

function exifOrientation(input: Buffer): Orientation | undefined {
  const bytes = input.subarray(0, 6).equals(EXIF_SIG) ? input.subarray(6) : input
  const order = bytes.toString('ascii', 0, 2)
  if (bytes.length < 8 || (order !== 'II' && order !== 'MM')) return
  const u16 = (o: number) => (order === 'II' ? bytes.readUInt16LE(o) : bytes.readUInt16BE(o))
  const u32 = (o: number) => (order === 'II' ? bytes.readUInt32LE(o) : bytes.readUInt32BE(o))
  if (u16(2) !== 42) return
  const dir = u32(4)
  if (dir < 8 || dir + 2 > bytes.length) return
  const entries = u16(dir)
  for (let i = 0; i < entries; i++) {
    const off = dir + 2 + 12 * i
    if (off + 12 > bytes.length) return
    if (u16(off) === 0x0112 && u16(off + 2) === 3 && u32(off + 4) === 1) {
      const ori = u16(off + 8)
      return ori >= 1 && ori <= 8 ? (ori as Orientation) : undefined
    }
  }
}

async function readPngMetadata(read: ReadAt, length: number) {
  const hdr = await read(0, 33)
  requireData(hdr.subarray(0, 8).equals(PNG_SIG) && hdr.readUInt32BE(8) === 13 && hdr.toString('ascii', 12, 16) === 'IHDR', 'Invalid PNG header')
  const size: RasterSize = [hdr.readUInt32BE(16), hdr.readUInt32BE(20)]
  let orientation: Orientation | undefined
  for (let off = 33; off + 12 <= length;) {
    const chunk = await read(off, 8)
    const len = chunk.readUInt32BE(0)
    const kind = chunk.toString('ascii', 4)
    requireData(off + len + 12 <= length, `Truncated PNG ${kind} chunk`)
    if (kind === 'IDAT') return { size, orientation }
    if (kind === 'IEND') break
    if (kind === 'eXIf' && len <= MAX_META) orientation ??= exifOrientation(await read(off + 8, len))
    off += len + 12
  }
  throw new Error(`PNG ${size[0]}×${size[1]} is missing image data`)
}

async function readJpegMetadata(read: ReadAt, length: number) {
  requireData((await read(0, 2)).readUInt16BE(0) === 0xffd8, 'Invalid JPEG header')
  let off = 2, size: RasterSize | undefined, orientation: Orientation | undefined
  while (off + 2 <= length) {
    const mh = await read(off, 2)
    requireData(mh[0] === 0xff, 'Invalid JPEG marker')
    let marker = mh[1]
    off += 2
    while (marker === 0xff) marker = (await read(off++, 1))[0]
    if (marker === 0xd9 || marker === 0xda) break
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue
    const segLen = (await read(off, 2)).readUInt16BE(0)
    requireData(segLen >= 2 && off + segLen <= length, 'Truncated JPEG segment')
    if (marker === 0xe1 && segLen >= 8 && (await read(off + 2, 6)).equals(EXIF_SIG)) {
      orientation ??= exifOrientation(await read(off + 8, segLen - 8))
    } else if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
      requireData(segLen >= 8, 'Invalid JPEG frame')
      const frame = await read(off + 3, 4)
      size = [frame.readUInt16BE(2), frame.readUInt16BE(0)]
    }
    off += segLen
  }
  requireData(size, 'JPEG is missing a frame header')
  return { size, orientation }
}

async function readWebpMetadata(read: ReadAt, length: number) {
  const hdr = await read(0, 12)
  const end = hdr.readUInt32LE(4) + 8
  requireData(hdr.toString('ascii', 0, 4) === 'RIFF' && hdr.toString('ascii', 8, 12) === 'WEBP' && end === length, 'Invalid WebP container')
  let size: RasterSize | undefined, frameFound = false, orientation: Orientation | undefined
  for (let off = 12; off < end;) {
    requireData(off + 8 <= end, 'Truncated WebP chunk header')
    const chunk = await read(off, 8)
    const kind = chunk.toString('ascii', 0, 4)
    const len = chunk.readUInt32LE(4)
    const content = off + 8
    off = content + len + (len % 2)
    requireData(off <= end, `Truncated WebP ${kind} chunk`)
    if (kind === 'VP8X') {
      requireData(len === 10, 'Invalid WebP extended header')
      const f = await read(content, 10)
      size = [f.readUIntLE(4, 3) + 1, f.readUIntLE(7, 3) + 1]
    } else if (kind === 'VP8 ') {
      requireData(len >= 10, 'Invalid WebP VP8 frame')
      const f = await read(content, 10)
      requireData((f[0] & 1) === 0 && f.readUIntBE(3, 3) === 0x9d012a, 'Invalid WebP VP8 keyframe')
      size ??= [f.readUInt16LE(6) & 0x3fff, f.readUInt16LE(8) & 0x3fff]
      frameFound = true
    } else if (kind === 'VP8L') {
      requireData(len >= 5, 'Invalid WebP VP8L frame')
      const f = await read(content, 5)
      requireData(f[0] === 0x2f, 'Invalid WebP VP8L signature')
      const dim = f.readUInt32LE(1)
      size ??= [(dim & 0x3fff) + 1, ((dim >>> 14) & 0x3fff) + 1]
      frameFound = true
    } else if (kind === 'ANMF') frameFound = true
    else if (kind === 'EXIF' && len <= MAX_META) orientation ??= exifOrientation(await read(content, len))
  }
  requireData(size && frameFound, 'WebP is missing frame data')
  return { size, orientation }
}

const bitmapReaders = { png: readPngMetadata, jpeg: readJpegMetadata, webp: readWebpMetadata }

export async function readBitmapSource(filePath: string, format: keyof typeof bitmapReaders): Promise<BitmapSource> {
  const file = await open(filePath, 'r')
  try {
    const { size: fileSize } = await file.stat()
    const { size, orientation = 1 } = await bitmapReaders[format]((o, l) => readAt(file, o, l), fileSize)
    const [width, height] = orientation >= 5 ? [size[1], size[0]] : size
    requireData(width > 0 && height > 0, 'Invalid bitmap dimensions')
    return { kind: 'bitmap', page: 0, width, height, orientation }
  } finally { await file.close() }
}

export async function readDxfSource(filePath: string): Promise<DxfSource> {
  const file = await open(filePath, 'r')
  try {
    const { size } = await file.stat()
    const hdr = await readAt(file, 0, Math.min(size, MAX_META))
    const m = /^[\t ]*9[\t ]*\r?\n[\t ]*\$INSUNITS[\t ]*\r?\n[\t ]*70[\t ]*\r?\n[\t ]*(\d+)[\t ]*\r?$/m.exec(hdr.toString('ascii'))
    return { kind: 'dxf', space: 'model', units: (m && DXF_UNITS[m[1]]) || 'unitless' }
  } finally { await file.close() }
}

function chunkCrc(bytes: Buffer, start: number, end: number): number {
  let c = 0xffffffff
  for (let i = start; i < end; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

function validatePngScanlines(compressed: Buffer[], width: number, height: number, bpp: number, interlaced: boolean): void {
  const scanlines = (interlaced ? ADAM7 : [[0, 0, 1, 1]]).map(([x, y, dx, dy]) => {
    const cols = Math.max(0, Math.ceil((width - x) / dx))
    return { rows: cols > 0 ? Math.max(0, Math.ceil((height - y) / dy)) : 0, stride: 1 + cols * bpp }
  })
  const expected = scanlines.reduce((s, { rows, stride }) => s + rows * stride, 0)
  requireData(expected <= MAX_SCANLINE, 'Render PNG exceeds the decoded image size limit')
  const data = inflateSync(Buffer.concat(compressed), { maxOutputLength: expected })
  requireData(data.length === expected, 'Incorrect PNG scanline length')
  let off = 0
  for (const { rows, stride } of scanlines) {
    for (let r = 0; r < rows; r++, off += stride) requireData(data[off] <= 4, 'Invalid PNG scanline filter')
  }
}

function validateRenderPng(channel: RenderBundle['channels'][number], bytes: Buffer): void {
  requireData(bytes.length >= 33 && bytes.subarray(0, 8).equals(PNG_SIG) && bytes.readUInt32BE(8) === 13 &&
    bytes.toString('ascii', 12, 16) === 'IHDR', `Invalid ${channel.type} PNG header`)
  const width = bytes.readUInt32BE(16), height = bytes.readUInt32BE(20)
  requireData(width === channel.width && height === channel.height, `${channel.type} PNG dimensions do not match the channel`)
  const [bits, color, comp, filt, interlace] = bytes.subarray(24, 29)
  const depth = channel.type === 'depth'
  const validColor = channel.type === 'annotation-overlay' ? color === 6 : color === 2 || color === 6
  requireData(depth ? bits === 16 && color === 0 : bits === 8 && validColor, `Invalid ${channel.type} PNG bit depth or color type`)
  requireData(comp === 0 && filt === 0 && interlace <= 1, 'Unsupported PNG compression, filter, or interlace method')

  const idat: Buffer[] = []
  let idatEnded = false
  for (let off = 8; off + 12 <= bytes.length;) {
    const len = bytes.readUInt32BE(off), kind = bytes.toString('ascii', off + 4, off + 8)
    const start = off + 8, end = start + len
    requireData(end + 4 <= bytes.length && /^[A-Za-z]{2}[A-Z][A-Za-z]$/.test(kind), `Invalid PNG ${kind} chunk`)
    requireData(chunkCrc(bytes, off + 4, end) === bytes.readUInt32BE(end), `Invalid PNG ${kind} checksum`)
    if (kind === 'IEND') {
      requireData(len === 0 && end + 4 === bytes.length && idat.length > 0, 'Invalid PNG end or missing image data')
      return validatePngScanlines(idat, width, height, depth ? 2 : color === 6 ? 4 : 3, interlace === 1)
    }
    if (kind === 'IDAT') { requireData(!idatEnded, 'PNG image data must be contiguous'); idat.push(bytes.subarray(start, end)) }
    else {
      idatEnded ||= idat.length > 0
      requireData(kind !== 'IHDR' || off === 8, 'Duplicate PNG header')
      requireData(kind[0] !== kind[0].toUpperCase() || kind === 'IHDR' || (kind === 'PLTE' && !depth && !idatEnded), `Unsupported PNG critical chunk ${kind}`)
      requireData(!['acTL', 'fcTL', 'fdAT', 'eXIf', 'iCCP', 'cICP', 'mDCV', 'cLLI'].includes(kind), `Unsupported PNG ${kind} metadata`)
      if (depth) requireData(!['sRGB', 'gAMA', 'cHRM', 'sBIT', 'tRNS'].includes(kind), `Depth PNG must preserve raw samples (${kind})`)
      if (kind === 'gAMA') requireData(len === 4 && bytes.readUInt32BE(start) === 45455, 'RGB PNG gamma must follow sRGB')
      if (kind === 'cHRM') {
        const srgb = [31270, 32900, 64000, 33000, 30000, 60000, 15000, 6000]
        requireData(len === 32 && srgb.every((v, i) => bytes.readUInt32BE(start + i * 4) === v), 'RGB PNG chromaticities must follow sRGB')
      }
      if (kind === 'sRGB') requireData(len === 1 && bytes[start] <= 3, 'Invalid PNG sRGB rendering intent')
    }
    off = end + 4
  }
  throw new Error('PNG is missing a valid IEND chunk')
}

export function validateRenderChannelBytes(channel: RenderBundle['channels'][number], data: Uint8Array, bundle: RenderBundle): void {
  requireData(createHash('sha256').update(data).digest('hex') === channel.sha256.toLowerCase(), `${channel.type} channel SHA-256 mismatch`)
  if (channel.type !== 'annotations') return validateRenderPng(channel, Buffer.from(data.buffer, data.byteOffset, data.byteLength))
  const ann = validateRenderAnnotations(JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(data)))
  requireData(ann.sceneId === bundle.sceneId && ann.sceneRevision === bundle.sceneRevision &&
    ann.cameraId === bundle.cameraId && ann.cameraRevision === bundle.cameraRevision, 'Annotations do not match the bundle scene or camera revision')
  for (const anchor of ann.annotations) {
    const [x, y] = anchor.pixelCenter
    requireData(x >= 0.5 && x < bundle.renderProfile.width && y >= 0.5 && y < bundle.renderProfile.height, 'Annotation anchor is outside the bundle raster')
  }
}
