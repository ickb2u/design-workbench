import { createHash } from 'node:crypto'
import { open, type FileHandle } from 'node:fs/promises'
import { inflateSync } from 'node:zlib'
import { validateRenderAnnotations, type PlanAsset, type RenderBundle } from '../shared/sceneContract'

type BitmapSource = Extract<PlanAsset['source'], { kind: 'bitmap' }>
type DxfSource = Extract<PlanAsset['source'], { kind: 'dxf' }>
type Orientation = BitmapSource['orientation']
type RasterSize = readonly [width: number, height: number]
type ReadAt = (offset: number, length: number) => Promise<Buffer>

const PNG_SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])
const EXIF_SIGNATURE = Buffer.from('Exif\0\0', 'ascii')
const MAX_METADATA_BYTES = 1024 * 1024
const MAX_RENDER_SCANLINE_BYTES = 128 * 1024 * 1024

function requireData(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message)
}

async function readAt(file: FileHandle, offset: number, length: number): Promise<Buffer> {
  const bytes = Buffer.alloc(length)
  let total = 0
  while (total < length) {
    const { bytesRead } = await file.read(bytes, total, length - total, offset + total)
    requireData(bytesRead > 0, 'Unexpected end of asset file')
    total += bytesRead
  }
  return bytes
}

function exifOrientation(input: Buffer): Orientation | undefined {
  const bytes = input.subarray(0, 6).equals(EXIF_SIGNATURE) ? input.subarray(6) : input
  const order = bytes.toString('ascii', 0, 2)
  if (bytes.length < 8 || (order !== 'II' && order !== 'MM')) return
  const uint16 = (offset: number) => order === 'II' ? bytes.readUInt16LE(offset) : bytes.readUInt16BE(offset)
  const uint32 = (offset: number) => order === 'II' ? bytes.readUInt32LE(offset) : bytes.readUInt32BE(offset)
  if (uint16(2) !== 42) return
  const directory = uint32(4)
  if (directory < 8 || directory + 2 > bytes.length) return
  const entries = uint16(directory)
  for (let index = 0; index < entries; index++) {
    const offset = directory + 2 + 12 * index
    if (offset + 12 > bytes.length) return
    if (uint16(offset) === 0x0112 && uint16(offset + 2) === 3 && uint32(offset + 4) === 1) {
      const orientation = uint16(offset + 8)
      return orientation >= 1 && orientation <= 8 ? orientation as Orientation : undefined
    }
  }
}

async function readPngMetadata(read: ReadAt, length: number) {
  const header = await read(0, 33)
  requireData(header.subarray(0, 8).equals(PNG_SIGNATURE) && header.readUInt32BE(8) === 13 &&
    header.toString('ascii', 12, 16) === 'IHDR', 'Invalid PNG header')
  const size: RasterSize = [header.readUInt32BE(16), header.readUInt32BE(20)]
  let orientation: Orientation | undefined
  for (let offset = 33; offset + 12 <= length;) {
    const chunk = await read(offset, 8)
    const chunkLength = chunk.readUInt32BE(0)
    const kind = chunk.toString('ascii', 4)
    requireData(offset + chunkLength + 12 <= length, `Truncated PNG ${kind} chunk`)
    if (kind === 'IDAT') return { size, orientation }
    if (kind === 'IEND') break
    if (kind === 'eXIf' && chunkLength <= MAX_METADATA_BYTES) orientation ??= exifOrientation(await read(offset + 8, chunkLength))
    offset += chunkLength + 12
  }
  throw new Error(`PNG ${size[0]}×${size[1]} is missing image data`)
}

async function readJpegMetadata(read: ReadAt, length: number) {
  requireData((await read(0, 2)).readUInt16BE(0) === 0xffd8, 'Invalid JPEG header')
  let offset = 2
  let size: RasterSize | undefined
  let orientation: Orientation | undefined
  while (offset + 2 <= length) {
    const markerHeader = await read(offset, 2)
    requireData(markerHeader[0] === 0xff, 'Invalid JPEG marker')
    let marker = markerHeader[1]
    offset += 2
    while (marker === 0xff) marker = (await read(offset++, 1))[0]
    if (marker === 0xd9 || marker === 0xda) break
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue
    const segmentLength = (await read(offset, 2)).readUInt16BE(0)
    requireData(segmentLength >= 2 && offset + segmentLength <= length, 'Truncated JPEG segment')
    if (marker === 0xe1 && segmentLength >= 8) {
      const signature = await read(offset + 2, 6)
      if (signature.equals(EXIF_SIGNATURE)) orientation ??= exifOrientation(await read(offset + 8, segmentLength - 8))
    } else if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
      requireData(segmentLength >= 8, 'Invalid JPEG frame')
      const frame = await read(offset + 3, 4)
      size = [frame.readUInt16BE(2), frame.readUInt16BE(0)]
    }
    offset += segmentLength
  }
  requireData(size, 'JPEG is missing a frame header')
  return { size, orientation }
}

async function readWebpMetadata(read: ReadAt, length: number) {
  const header = await read(0, 12)
  const end = header.readUInt32LE(4) + 8
  requireData(header.toString('ascii', 0, 4) === 'RIFF' && header.toString('ascii', 8, 12) === 'WEBP' &&
    end === length, 'Invalid WebP container')
  let size: RasterSize | undefined
  let frameFound = false
  let orientation: Orientation | undefined
  for (let offset = 12; offset < end;) {
    requireData(offset + 8 <= end, 'Truncated WebP chunk header')
    const chunk = await read(offset, 8)
    const kind = chunk.toString('ascii', 0, 4)
    const chunkLength = chunk.readUInt32LE(4)
    const content = offset + 8
    offset = content + chunkLength + (chunkLength % 2)
    requireData(offset <= end, `Truncated WebP ${kind} chunk`)
    switch (kind) {
      case 'VP8X': {
        requireData(chunkLength === 10, 'Invalid WebP extended header')
        const frame = await read(content, 10)
        size = [frame.readUIntLE(4, 3) + 1, frame.readUIntLE(7, 3) + 1]
        break
      }
      case 'VP8 ': {
        requireData(chunkLength >= 10, 'Invalid WebP VP8 frame')
        const frame = await read(content, 10)
        requireData((frame[0] & 1) === 0 && frame.readUIntBE(3, 3) === 0x9d012a, 'Invalid WebP VP8 keyframe')
        size ??= [frame.readUInt16LE(6) & 0x3fff, frame.readUInt16LE(8) & 0x3fff]
        frameFound = true
        break
      }
      case 'VP8L': {
        requireData(chunkLength >= 5, 'Invalid WebP VP8L frame')
        const frame = await read(content, 5)
        requireData(frame[0] === 0x2f, 'Invalid WebP VP8L signature')
        const dimensions = frame.readUInt32LE(1)
        size ??= [(dimensions & 0x3fff) + 1, ((dimensions >>> 14) & 0x3fff) + 1]
        frameFound = true
        break
      }
      case 'ANMF':
        frameFound = true
        break
      case 'EXIF':
        if (chunkLength <= MAX_METADATA_BYTES) orientation ??= exifOrientation(await read(content, chunkLength))
        break
    }
  }
  requireData(size && frameFound, 'WebP is missing frame data')
  return { size, orientation }
}

const bitmapReaders = { png: readPngMetadata, jpeg: readJpegMetadata, webp: readWebpMetadata }

export async function readBitmapSource(filePath: string, format: keyof typeof bitmapReaders): Promise<BitmapSource> {
  const file = await open(filePath, 'r')
  try {
    const { size: fileSize } = await file.stat()
    const { size, orientation = 1 } = await bitmapReaders[format]((offset, length) => readAt(file, offset, length), fileSize)
    const [width, height] = orientation >= 5 ? [size[1], size[0]] : size
    requireData(width > 0 && height > 0, 'Invalid bitmap dimensions')
    return { kind: 'bitmap', page: 0, width, height, orientation }
  } finally {
    await file.close()
  }
}

const dxfUnits: Partial<Record<string, DxfSource['units']>> = {
  '1': 'inch', '2': 'foot', '4': 'mm', '5': 'cm', '6': 'm'
}

export async function readDxfSource(filePath: string): Promise<DxfSource> {
  const file = await open(filePath, 'r')
  try {
    const { size } = await file.stat()
    const header = await readAt(file, 0, Math.min(size, MAX_METADATA_BYTES))
    const match = /^[\t ]*9[\t ]*\r?\n[\t ]*\$INSUNITS[\t ]*\r?\n[\t ]*70[\t ]*\r?\n[\t ]*(\d+)[\t ]*\r?$/m.exec(header.toString('ascii'))
    return { kind: 'dxf', space: 'model', units: (match && dxfUnits[match[1]]) || 'unitless' }
  } finally {
    await file.close()
  }
}

const crcTable = Uint32Array.from({ length: 256 }, (_, byte) => {
  let crc = byte
  for (let bit = 0; bit < 8; bit++) crc = crc & 1 ? 0xedb88320 ^ (crc >>> 1) : crc >>> 1
  return crc >>> 0
})

function chunkCrc(bytes: Buffer, start: number, end: number): number {
  let crc = 0xffffffff
  for (let i = start; i < end; i++) crc = crcTable[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8)
  return (crc ^ 0xffffffff) >>> 0
}

const adam7Passes = [[0, 0, 8, 8], [4, 0, 8, 8], [0, 4, 4, 8], [2, 0, 4, 4], [0, 2, 2, 4], [1, 0, 2, 2], [0, 1, 1, 2]]

function validatePngScanlines(compressed: Buffer[], width: number, height: number, bytesPerPixel: number, interlaced: boolean): void {
  const passes = interlaced ? adam7Passes : [[0, 0, 1, 1]]
  const scanlines = passes.map(([x, y, dx, dy]) => {
    const cols = Math.max(0, Math.ceil((width - x) / dx))
    const rows = cols > 0 ? Math.max(0, Math.ceil((height - y) / dy)) : 0
    return { rows, stride: 1 + cols * bytesPerPixel }
  })
  const expected = scanlines.reduce((bytes, { rows, stride }) => bytes + rows * stride, 0)
  requireData(expected <= MAX_RENDER_SCANLINE_BYTES, 'Render PNG exceeds the decoded image size limit')
  const data = inflateSync(Buffer.concat(compressed), { maxOutputLength: expected })
  requireData(data.length === expected, 'Incorrect PNG scanline length')
  let offset = 0
  for (const { rows, stride } of scanlines) {
    for (let row = 0; row < rows; row++, offset += stride) {
      requireData(data[offset] <= 4, 'Invalid PNG scanline filter')
    }
  }
}

function validateRenderPng(channel: RenderBundle['channels'][number], bytes: Buffer): void {
  requireData(bytes.length >= 33 && bytes.subarray(0, 8).equals(PNG_SIGNATURE) && bytes.readUInt32BE(8) === 13 &&
    bytes.toString('ascii', 12, 16) === 'IHDR', `Invalid ${channel.type} PNG header`)
  const width = bytes.readUInt32BE(16)
  const height = bytes.readUInt32BE(20)
  requireData(width === channel.width && height === channel.height, `${channel.type} PNG dimensions do not match the channel`)
  const [bits, color, compression, filter, interlace] = bytes.subarray(24, 29)
  const depth = channel.type === 'depth'
  const validColor = channel.type === 'annotation-overlay' ? color === 6 : color === 2 || color === 6
  requireData(depth ? bits === 16 && color === 0 : bits === 8 && validColor, `Invalid ${channel.type} PNG bit depth or color type`)
  requireData(compression === 0 && filter === 0 && interlace <= 1, 'Unsupported PNG compression, filter, or interlace method')

  const idat: Buffer[] = []
  let idatEnded = false
  for (let offset = 8; offset + 12 <= bytes.length;) {
    const length = bytes.readUInt32BE(offset)
    const kind = bytes.toString('ascii', offset + 4, offset + 8)
    const start = offset + 8
    const end = start + length
    requireData(end + 4 <= bytes.length && /^[A-Za-z]{2}[A-Z][A-Za-z]$/.test(kind), `Invalid PNG ${kind} chunk`)
    requireData(chunkCrc(bytes, offset + 4, end) === bytes.readUInt32BE(end), `Invalid PNG ${kind} checksum`)
    if (kind === 'IEND') {
      requireData(length === 0 && end + 4 === bytes.length && idat.length > 0, 'Invalid PNG end or missing image data')
      validatePngScanlines(idat, width, height, depth ? 2 : color === 6 ? 4 : 3, interlace === 1)
      return
    }
    if (kind === 'IDAT') {
      requireData(!idatEnded, 'PNG image data must be contiguous')
      idat.push(bytes.subarray(start, end))
    } else {
      idatEnded ||= idat.length > 0
      requireData(kind !== 'IHDR' || offset === 8, 'Duplicate PNG header')
      requireData(kind[0] !== kind[0].toUpperCase() || kind === 'IHDR' || (kind === 'PLTE' && !depth && !idatEnded),
        `Unsupported PNG critical chunk ${kind}`)
      requireData(!['acTL', 'fcTL', 'fdAT', 'eXIf', 'iCCP', 'cICP', 'mDCV', 'cLLI'].includes(kind), `Unsupported PNG ${kind} metadata`)
      if (depth) requireData(!['sRGB', 'gAMA', 'cHRM', 'sBIT', 'tRNS'].includes(kind), `Depth PNG must preserve raw samples (${kind})`)
      if (kind === 'gAMA') requireData(length === 4 && bytes.readUInt32BE(start) === 45455, 'RGB PNG gamma must follow sRGB')
      if (kind === 'cHRM') {
        const srgb = [31270, 32900, 64000, 33000, 30000, 60000, 15000, 6000]
        requireData(length === 32 && srgb.every((value, i) => bytes.readUInt32BE(start + i * 4) === value), 'RGB PNG chromaticities must follow sRGB')
      }
      if (kind === 'sRGB') requireData(length === 1 && bytes[start] <= 3, 'Invalid PNG sRGB rendering intent')
    }
    offset = end + 4
  }
  throw new Error('PNG is missing a valid IEND chunk')
}

export function validateRenderChannelBytes(channel: RenderBundle['channels'][number], data: Uint8Array, bundle: RenderBundle): void {
  requireData(createHash('sha256').update(data).digest('hex') === channel.sha256.toLowerCase(), `${channel.type} channel SHA-256 mismatch`)
  if (channel.type !== 'annotations') {
    validateRenderPng(channel, Buffer.from(data.buffer, data.byteOffset, data.byteLength))
    return
  }

  const annotation = validateRenderAnnotations(JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(data)))
  requireData(annotation.sceneId === bundle.sceneId && annotation.sceneRevision === bundle.sceneRevision &&
    annotation.cameraId === bundle.cameraId && annotation.cameraRevision === bundle.cameraRevision, 'Annotations do not match the bundle scene or camera revision')
  for (const anchor of annotation.annotations) {
    const [x, y] = anchor.pixelCenter
    requireData(x >= 0.5 && x < bundle.renderProfile.width && y >= 0.5 && y < bundle.renderProfile.height, 'Annotation anchor is outside the bundle raster')
  }
}
