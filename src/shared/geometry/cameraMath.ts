import {
  SCENE_SCHEMA_VERSION, validateCameraSpec, validateRenderProfile,
  type CameraSpec, type FloorplanSceneIR, type FurnitureBox, type RenderAnnotations, type RenderProfile, type Vec2, type Vec3
} from '../sceneContract'
import { quaternionAxes, type CompiledSceneGeometry, type SceneTriangle } from './compiler'

export interface DecodedDepth16Png { width: number; height: number; depthMmGrid: Uint16Array }

const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const minus = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
const transform = ([x, y, z]: Vec3, [r, u, b]: [Vec3, Vec3, Vec3]): Vec3 => [
  x * r[0] + y * u[0] + z * b[0], x * r[1] + y * u[1] + z * b[1], x * r[2] + y * u[2] + z * b[2]
]
const inverseTransform = (p: Vec3, axes: [Vec3, Vec3, Vec3]): Vec3 => [dot(p, axes[0]), dot(p, axes[1]), dot(p, axes[2])]

function cameraModel(camera: CameraSpec, profile: RenderProfile) {
  validateCameraSpec(camera)
  validateRenderProfile(profile)
  return {
    axes: quaternionAxes(camera.orientationXyzw), position: camera.positionMm,
    focalPx: profile.height / (2 * Math.tan(camera.verticalFovDeg * Math.PI / 360)),
    cx: profile.width / 2, cy: profile.height / 2, near: camera.nearMm, far: camera.farMm
  }
}
type CameraModel = ReturnType<typeof cameraModel>

const cameraPoint = (point: Vec3, model: CameraModel): Vec3 => inverseTransform(minus(point, model.position), model.axes)
const projectCameraPoint = ([x, y, z]: Vec3, { cx, cy, focalPx }: CameraModel): Vec2 => [cx + focalPx * (x / -z), cy - focalPx * (y / -z)]
const edge = (a: Vec2, b: Vec2, x: number, y: number): number => (b[0] - a[0]) * (y - a[1]) - (b[1] - a[1]) * (x - a[0])

function atDepth(a: Vec3, b: Vec3, depth: number): Vec3 {
  const t = (-depth - a[2]) / (b[2] - a[2])
  return [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1]), -depth]
}

function clipAtDepth(polygon: Vec3[], depth: number, nearPlane: boolean): Vec3[] {
  const clipped: Vec3[] = []
  for (let i = 0; i < polygon.length; i++) {
    const a = polygon[i], b = polygon[(i + 1) % polygon.length]
    const inside = nearPlane ? -a[2] >= depth : -a[2] <= depth
    const nextInside = nearPlane ? -b[2] >= depth : -b[2] <= depth
    if (inside) clipped.push(a)
    if (inside !== nextInside) clipped.push(atDepth(a, b, depth))
  }
  return clipped
}

const pixelBounds = (polygon: Vec2[], width: number, height: number) => ({
  minX: Math.max(0, Math.ceil(Math.min(...polygon.map((p) => p[0])) - 0.5)),
  maxX: Math.min(width - 1, Math.floor(Math.max(...polygon.map((p) => p[0])) - 0.5)),
  minY: Math.max(0, Math.ceil(Math.min(...polygon.map((p) => p[1])) - 0.5)),
  maxY: Math.min(height - 1, Math.floor(Math.max(...polygon.map((p) => p[1])) - 0.5))
})

function intersectsRaster(polygon: Vec2[], { width, height }: RenderProfile): boolean {
  let clipped = polygon
  for (const [axis, limit, sign] of [[0, 0, 1], [0, width, -1], [1, 0, 1], [1, height, -1]]) {
    const input = clipped
    clipped = []
    for (let i = 0; i < input.length; i++) {
      const a = input[i], b = input[(i + 1) % input.length]
      const da = (a[axis] - limit) * sign, db = (b[axis] - limit) * sign
      if (da >= 0) clipped.push(a)
      if ((da >= 0) !== (db >= 0)) {
        const f = da / (da - db)
        clipped.push([a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f])
      }
    }
    if (clipped.length < 3) return false
  }
  return clipped.slice(2).some((pt, idx) => Math.abs(edge(clipped[0], clipped[idx + 1], ...pt)) > 1e-12)
}

function visitTriangleDepth(
  triangles: readonly SceneTriangle[], model: CameraModel, profile: RenderProfile,
  sample: (offset: number, depthMm: number) => void
): boolean {
  const { width, height } = profile
  let inFrame = false
  for (const tri of triangles) {
    const polygon = clipAtDepth(clipAtDepth(tri.verticesMm.map((p) => cameraPoint(p, model)), model.near, true), model.far, false)
    const projected = polygon.map((p) => projectCameraPoint(p, model))
    for (let index = 1; index + 1 < polygon.length; index++) {
      const [a, b, c] = [projected[0], projected[index], projected[index + 1]]
      const area = edge(a, b, c[0], c[1])
      if (!Number.isFinite(area) || Math.abs(area) < 1e-12) continue
      const invA = -1 / polygon[0][2], invB = -1 / polygon[index][2], invC = -1 / polygon[index + 1][2]
      const { minX, maxX, minY, maxY } = pixelBounds([a, b, c], width, height)
      for (let j = minY; j <= maxY; j++) {
        for (let i = minX; i <= maxX; i++) {
          const x = i + 0.5, y = j + 0.5
          const u = edge(b, c, x, y) / area, v = edge(c, a, x, y) / area, w = edge(a, b, x, y) / area
          if (Math.min(u, v, w) < -1e-10) continue
          sample(j * width + i, 1 / (u * invA + v * invB + w * invC))
          inFrame = true
        }
      }
    }
    inFrame ||= intersectsRaster(projected, profile)
  }
  return inFrame
}

export function rasterizeDepthMm(geometry: CompiledSceneGeometry, camera: CameraSpec, profile: RenderProfile): Uint16Array {
  const model = cameraModel(camera, profile)
  const closest = new Float64Array(profile.width * profile.height).fill(Infinity)
  visitTriangleDepth(geometry.triangles, model, profile, (offset, depth) => { if (depth < closest[offset]) closest[offset] = depth })
  return Uint16Array.from(closest, (d) => (Number.isFinite(d) ? Math.min(65535, Math.max(1, Math.round(d))) : 0))
}

function convexHull(points: Vec2[]): Vec2[] {
  points.sort((a, b) => a[0] - b[0] || a[1] - b[1])
  const chain = (ordered: Vec2[]) => {
    const res: Vec2[] = []
    for (const pt of ordered) {
      while (res.length >= 2 && edge(res[res.length - 2], res[res.length - 1], ...pt) <= 0) res.pop()
      res.push(pt)
    }
    res.pop()
    return res
  }
  return [...chain(points), ...chain(points.reverse())]
}

type ProjectedBox = Pick<FurnitureBox, 'positionMm' | 'sizeMm' | 'orientationXyzw'>

function boxSilhouette(box: ProjectedBox, axes: [Vec3, Vec3, Vec3], half: Vec3, model: CameraModel): Vec2[] {
  const center = cameraPoint(box.positionMm, model)
  const localAxes = axes.map((axis) => inverseTransform(axis, model.axes)) as [Vec3, Vec3, Vec3]
  const corners = Array.from({ length: 8 }, (_, idx): Vec3 => {
    const d = transform([(idx & 1 ? 1 : -1) * half[0], (idx & 2 ? 1 : -1) * half[1], (idx & 4 ? 1 : -1) * half[2]], localAxes)
    return [center[0] + d[0], center[1] + d[1], center[2] + d[2]]
  })
  const vertices = corners.filter((p) => -p[2] >= model.near && -p[2] <= model.far)
  for (let i = 0; i < corners.length; i++) {
    for (const bit of [1, 2, 4]) {
      if (i & bit) continue
      const a = corners[i], b = corners[i | bit]
      for (const plane of [model.near, model.far]) {
        if (Math.min(-a[2], -b[2]) < plane && plane < Math.max(-a[2], -b[2])) vertices.push(atDepth(a, b, plane))
      }
    }
  }
  return convexHull(vertices.map((p) => projectCameraPoint(p, model)))
}

function boxRayRange(origin: Vec3, direction: Vec3, half: Vec3): [number, number] | undefined {
  let entry = -Infinity, exit = Infinity
  for (let axis = 0; axis < 3; axis++) {
    if (Math.abs(direction[axis]) < 1e-12) { if (Math.abs(origin[axis]) > half[axis]) return; continue }
    const a = (-half[axis] - origin[axis]) / direction[axis], b = (half[axis] - origin[axis]) / direction[axis]
    entry = Math.max(entry, Math.min(a, b))
    exit = Math.min(exit, Math.max(a, b))
    if (entry > exit) return
  }
  return [entry, exit]
}

export function createDepthProjector(camera: CameraSpec, profile: RenderProfile) {
  const model = cameraModel(camera, profile)
  return {
    visitTriangles: (triangles: readonly SceneTriangle[], sample: (offset: number, depthMm: number) => void) =>
      visitTriangleDepth(triangles, model, profile, sample),
    visitBox: (box: ProjectedBox, sample: (offset: number, entryMm: number, exitMm: number) => void): boolean => {
      const axes = quaternionAxes(box.orientationXyzw)
      const half: Vec3 = [box.sizeMm[0] / 2, box.sizeMm[1] / 2, box.sizeMm[2] / 2]
      const silhouette = boxSilhouette(box, axes, half, model)
      if (!intersectsRaster(silhouette, profile)) return false
      const origin = inverseTransform(minus(model.position, box.positionMm), axes)
      const dirs = model.axes.map((axis) => inverseTransform(axis, axes)) as [Vec3, Vec3, Vec3]
      const { minX, maxX, minY, maxY } = pixelBounds(silhouette, profile.width, profile.height)
      for (let y = minY; y <= maxY; y++) {
        for (let x = minX; x <= maxX; x++) {
          const range = boxRayRange(origin, transform([(x + 0.5 - model.cx) / model.focalPx, (model.cy - y - 0.5) / model.focalPx, -1], dirs), half)
          if (!range) continue
          const entry = Math.max(range[0], model.near), exit = Math.min(range[1], model.far)
          if (entry <= exit) sample(y * profile.width + x, entry, exit)
        }
      }
      return true
    }
  }
}

function findFurnitureAnchor(box: FurnitureBox, model: CameraModel, profile: RenderProfile, grid: Uint16Array): Vec2 | undefined {
  const boxAxes = quaternionAxes(box.orientationXyzw)
  const half: Vec3 = [box.sizeMm[0] / 2, box.sizeMm[1] / 2, box.sizeMm[2] / 2]
  const polygon = boxSilhouette(box, boxAxes, half, model)
  if (polygon.length < 3) return
  const edges = polygon.map((a, i) => {
    const b = polygon[(i + 1) % polygon.length]
    return { a, b, invLen: 1 / Math.hypot(b[0] - a[0], b[1] - a[1]) }
  })
  const origin = inverseTransform(minus(model.position, box.positionMm), boxAxes)
  const dirs = model.axes.map((axis) => inverseTransform(axis, boxAxes)) as [Vec3, Vec3, Vec3]
  const { minX, maxX, minY, maxY } = pixelBounds(polygon, profile.width, profile.height)
  const minDepth = Math.round(model.near), maxDepth = Math.round(model.far)
  let anchor: Vec2 | undefined, bestClearance = -Infinity
  for (let j = minY; j <= maxY; j++) {
    for (let i = minX; i <= maxX; i++) {
      const measured = grid[j * profile.width + i]
      if (measured < minDepth || measured > maxDepth) continue
      const x = i + 0.5, y = j + 0.5
      let clearance = Infinity
      for (const { a, b, invLen } of edges) clearance = Math.min(clearance, edge(a, b, x, y) * invLen)
      if (clearance < 1.5 || clearance <= bestClearance) continue
      const range = boxRayRange(origin, transform([(x - model.cx) / model.focalPx, (model.cy - y) / model.focalPx, -1], dirs), half)
      if (!range) continue
      const depth = range[0] >= model.near ? range[0] : range[1]
      if (!(depth >= model.near && depth <= model.far) || Math.abs(depth - measured) > 2) continue
      bestClearance = clearance
      anchor = [x, y]
    }
  }
  return anchor
}

export function generateFurnitureAnnotations(
  scene: FloorplanSceneIR, camera: CameraSpec, profile: RenderProfile, depthMmGrid: Uint16Array
): RenderAnnotations {
  const model = cameraModel(camera, profile)
  if (depthMmGrid.length !== profile.width * profile.height) throw new RangeError('Depth grid must match the render profile')
  const annotations: RenderAnnotations['annotations'] = []
  for (const box of [...scene.furnitureBoxes].sort((a, b) => (a.furnitureId < b.furnitureId ? -1 : Number(a.furnitureId > b.furnitureId)))) {
    const pixelCenter = findFurnitureAnchor(box, model, profile, depthMmGrid)
    if (pixelCenter) annotations.push({ entityId: box.furnitureId, text: box.name, pixelCenter })
  }
  return { schemaVersion: SCENE_SCHEMA_VERSION, sceneId: scene.sceneId, sceneRevision: scene.revision, cameraId: camera.cameraId, cameraRevision: camera.cameraRevision, annotations }
}

const PNG_SIG = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10])
const MAX_SCANLINE_BYTES = 128 * 1024 * 1024
const CRC_TABLE = Uint32Array.from({ length: 256 }, (_, b) => { for (let k = 0; k < 8; k++) b = b & 1 ? 0xedb88320 ^ (b >>> 1) : b >>> 1; return b })
const ADAM7 = [[0, 0, 8, 8], [4, 0, 8, 8], [0, 4, 4, 8], [2, 0, 4, 4], [0, 2, 2, 4], [1, 0, 2, 2], [0, 1, 1, 2]]

function checkPng(cond: unknown, msg: string): asserts cond { if (!cond) throw new Error(msg) }
function validatePngDims(w: number, h: number): void {
  checkPng(Number.isSafeInteger(w) && Number.isSafeInteger(h) && w > 0 && h > 0 && (2 * w + 1) * h <= MAX_SCANLINE_BYTES, 'Invalid or oversized depth PNG dimensions')
}
function crc32(bytes: Uint8Array, start: number, end: number): number {
  let crc = 0xffffffff
  for (let i = start; i < end; i++) crc = CRC_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8)
  return (crc ^ 0xffffffff) >>> 0
}
function pngChunk(type: string, data: Uint8Array): Uint8Array {
  const chunk = new Uint8Array(data.length + 12), view = new DataView(chunk.buffer)
  view.setUint32(0, data.length)
  for (let i = 0; i < 4; i++) chunk[4 + i] = type.charCodeAt(i)
  chunk.set(data, 8)
  view.setUint32(8 + data.length, crc32(chunk, 4, 8 + data.length))
  return chunk
}
function joinBytes(parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((s, p) => s + p.length, 0))
  let offset = 0
  for (const p of parts) { out.set(p, offset); offset += p.length }
  return out
}
function byteStream(parts: Uint8Array[]): ReadableStream<BufferSource> {
  let i = 0
  return new ReadableStream({
    pull(ctrl) {
      if (i >= parts.length) { ctrl.close(); return }
      const p = parts[i++]
      ctrl.enqueue(p.buffer instanceof ArrayBuffer ? new Uint8Array(p.buffer, p.byteOffset, p.byteLength) : new Uint8Array(p))
    }
  })
}

export async function encodeDepth16Png(depthMmGrid: Uint16Array, width: number, height: number): Promise<Uint8Array> {
  validatePngDims(width, height)
  checkPng(depthMmGrid instanceof Uint16Array && depthMmGrid.length === width * height, 'Depth grid must contain width × height uint16 samples')
  const stride = 2 * width + 1, scanlines = new Uint8Array(stride * height), view = new DataView(scanlines.buffer)
  for (let j = 0; j < height; j++) for (let i = 0; i < width; i++) view.setUint16(j * stride + 1 + 2 * i, depthMmGrid[j * width + i])
  const compressed = await new Response(byteStream([scanlines]).pipeThrough(new CompressionStream('deflate'))).arrayBuffer()
  const header = new Uint8Array(13), fields = new DataView(header.buffer)
  fields.setUint32(0, width); fields.setUint32(4, height); header[8] = 16
  return joinBytes([PNG_SIG, pngChunk('IHDR', header), pngChunk('IDAT', new Uint8Array(compressed)), pngChunk('IEND', new Uint8Array())])
}

function paeth(l: number, u: number, c: number): number {
  const p = l + u - c, a = Math.abs(p - l), b = Math.abs(p - u), d = Math.abs(p - c)
  return a <= b && a <= d ? l : b <= d ? u : c
}

async function inflateScanlines(parts: Uint8Array[], length: number): Promise<Uint8Array> {
  const reader = byteStream(parts).pipeThrough(new DecompressionStream('deflate')).getReader()
  const scanlines = new Uint8Array(length)
  let offset = 0
  try {
    while (true) {
      const { value, done } = await reader.read()
      if (done) break
      if (offset + value.length > length) { await reader.cancel(); throw new Error('Depth PNG has excess scanline data') }
      scanlines.set(value, offset); offset += value.length
    }
  } finally { reader.releaseLock() }
  checkPng(offset === length, 'Depth PNG has truncated scanlines')
  return scanlines
}

export async function decodeDepth16Png(bytes: Uint8Array): Promise<DecodedDepth16Png> {
  checkPng(PNG_SIG.every((b, i) => bytes[i] === b), 'Invalid depth PNG signature')
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  let width = 0, height = 0, interlaced = false, ended = false, dataEnded = false, offset = PNG_SIG.length
  const parts: Uint8Array[] = []
  while (offset + 12 <= bytes.length) {
    const len = view.getUint32(offset), start = offset + 8, end = start + len
    checkPng(end + 4 <= bytes.length, 'Truncated depth PNG chunk')
    const type = String.fromCharCode(...bytes.subarray(offset + 4, start))
    checkPng(crc32(bytes, offset + 4, end) === view.getUint32(end), `Invalid depth PNG ${type} CRC`)
    checkPng(width > 0 || type === 'IHDR', 'Depth PNG must begin with IHDR')
    if (type === 'IHDR') {
      checkPng(offset === 8 && len === 13, 'Invalid depth PNG header')
      width = view.getUint32(start); height = view.getUint32(start + 4); validatePngDims(width, height)
      checkPng(bytes[start + 8] === 16 && bytes[start + 9] === 0 && bytes[start + 10] === 0 && bytes[start + 11] === 0 && bytes[start + 12] <= 1, 'Expected a 16-bit single-channel grayscale PNG')
      interlaced = bytes[start + 12] === 1
    } else if (type === 'IDAT') { checkPng(!dataEnded, 'Depth PNG IDAT chunks must be consecutive'); parts.push(bytes.subarray(start, end)) }
    else if (type === 'IEND') { checkPng(len === 0 && end + 4 === bytes.length, 'Invalid depth PNG end chunk'); ended = true; break }
    else { checkPng((bytes[offset + 4] & 0x20) !== 0, `Unsupported depth PNG chunk ${type}`); dataEnded ||= parts.length > 0 }
    offset = end + 4
  }
  checkPng(ended && parts.length > 0, 'Depth PNG is missing IDAT or IEND')
  const passes = (interlaced ? ADAM7 : [[0, 0, 1, 1]])
    .map(([x, y, dx, dy]) => ({ x, y, dx, dy, cols: Math.max(0, Math.ceil((width - x) / dx)), rows: Math.max(0, Math.ceil((height - y) / dy)) }))
    .filter((p) => p.cols && p.rows)
  const totalLen = passes.reduce((s, p) => s + (2 * p.cols + 1) * p.rows, 0)
  checkPng(totalLen <= MAX_SCANLINE_BYTES, 'Interlaced depth PNG exceeds the scanline limit')
  const scanlines = await inflateScanlines(parts, totalLen)
  const depthMmGrid = new Uint16Array(width * height)
  let scanOffset = 0
  for (const { x, y, dx, dy, cols, rows } of passes) {
    const stride = 2 * cols + 1
    for (let row = 0; row < rows; row++) {
      const filter = scanlines[scanOffset++]
      checkPng(filter <= 4, 'Invalid depth PNG scanline filter')
      for (let i = 0; i < 2 * cols; i++) {
        const l = i >= 2 ? scanlines[scanOffset + i - 2] : 0
        const u = row > 0 ? scanlines[scanOffset + i - stride] : 0
        const c = row > 0 && i >= 2 ? scanlines[scanOffset + i - stride - 2] : 0
        if (filter === 1) scanlines[scanOffset + i] += l
        else if (filter === 2) scanlines[scanOffset + i] += u
        else if (filter === 3) scanlines[scanOffset + i] += (l + u) >>> 1
        else if (filter === 4) scanlines[scanOffset + i] += paeth(l, u, c)
      }
      for (let col = 0; col < cols; col++) {
        depthMmGrid[(y + row * dy) * width + x + col * dx] = (scanlines[scanOffset + 2 * col] << 8) | scanlines[scanOffset + 2 * col + 1]
      }
      scanOffset += 2 * cols
    }
  }
  return { width, height, depthMmGrid }
}
