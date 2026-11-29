import {
  SCENE_SCHEMA_VERSION,
  validateCameraSpec,
  validateRenderProfile,
  type CameraSpec,
  type FloorplanSceneIR,
  type FurnitureBox,
  type RenderAnnotations,
  type RenderProfile,
  type Vec2,
  type Vec3
} from '../sceneContract'
import { quaternionAxes, type CompiledSceneGeometry, type SceneTriangle } from './compiler'

export type Matrix4 = [
  number, number, number, number,
  number, number, number, number,
  number, number, number, number,
  number, number, number, number
]

export interface CameraMatrices {
  /** Column-major scene millimetres to camera millimetres. */
  viewMatrix: Matrix4
  /** Column-major camera millimetres to WebGL clip coordinates (NDC Z in [-1, 1]). */
  projectionMatrix: Matrix4
}

export interface ProjectedPoint {
  /** Top-left raster coordinates. Pixel (i, j) is centered at (i + 0.5, j + 0.5). */
  pixelCenter: Vec2
  depthMm: number
  inFrame: boolean
}

export interface DecodedDepth16Png {
  width: number
  height: number
  /** Row-major unsigned axial millimetres, with 0 for invalid samples. */
  depthMmGrid: Uint16Array
}

const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const minus = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]

function transform([x, y, z]: Vec3, [right, up, back]: [Vec3, Vec3, Vec3]): Vec3 {
  return [
    x * right[0] + y * up[0] + z * back[0],
    x * right[1] + y * up[1] + z * back[1],
    x * right[2] + y * up[2] + z * back[2]
  ]
}

function inverseTransform(point: Vec3, axes: [Vec3, Vec3, Vec3]): Vec3 {
  return [dot(point, axes[0]), dot(point, axes[1]), dot(point, axes[2])]
}

function cameraModel(camera: CameraSpec, profile: RenderProfile) {
  validateCameraSpec(camera)
  validateRenderProfile(profile)
  return {
    axes: quaternionAxes(camera.orientationXyzw),
    position: camera.positionMm,
    focalPx: profile.height / (2 * Math.tan(camera.verticalFovDeg * Math.PI / 360)),
    cx: profile.width / 2,
    cy: profile.height / 2,
    near: camera.nearMm,
    far: camera.farMm
  }
}
type CameraModel = ReturnType<typeof cameraModel>

export function createCameraMatrices(camera: CameraSpec, profile: RenderProfile): CameraMatrices {
  const { axes: [right, up, back], position, focalPx, cx, cy, near, far } = cameraModel(camera, profile)
  const range = far - near
  return {
    viewMatrix: [
      right[0], up[0], back[0], 0,
      right[1], up[1], back[1], 0,
      right[2], up[2], back[2], 0,
      -dot(position, right), -dot(position, up), -dot(position, back), 1
    ],
    projectionMatrix: [
      focalPx / cx, 0, 0, 0,
      0, focalPx / cy, 0, 0,
      0, 0, -(far + near) / range, -1,
      0, 0, -2 * far * near / range, 0
    ]
  }
}

function cameraPoint(point: Vec3, model: CameraModel): Vec3 {
  return inverseTransform(minus(point, model.position), model.axes)
}

function projectCameraPoint([x, y, z]: Vec3, { cx, cy, focalPx }: CameraModel): Vec2 {
  return [cx + focalPx * (x / -z), cy - focalPx * (y / -z)]
}

export function projectWorldToPixel(pointMm: Vec3, camera: CameraSpec, profile: RenderProfile): ProjectedPoint | null {
  const model = cameraModel(camera, profile)
  const point = cameraPoint(pointMm, model)
  const depthMm = -point[2]
  if (depthMm < model.near || depthMm > model.far || !Number.isFinite(depthMm)) return null
  const pixelCenter = projectCameraPoint(point, model)
  const [x, y] = pixelCenter
  return { pixelCenter, depthMm, inFrame: x >= 0 && y >= 0 && x < profile.width && y < profile.height }
}

function atDepth(a: Vec3, b: Vec3, depth: number): Vec3 {
  const t = (-depth - a[2]) / (b[2] - a[2])
  return [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1]), -depth]
}

function clipAtDepth(polygon: Vec3[], depth: number, nearPlane: boolean): Vec3[] {
  const clipped: Vec3[] = []
  for (let i = 0; i < polygon.length; i++) {
    const a = polygon[i]
    const b = polygon[(i + 1) % polygon.length]
    const inside = nearPlane ? -a[2] >= depth : -a[2] <= depth
    const nextInside = nearPlane ? -b[2] >= depth : -b[2] <= depth
    if (inside) clipped.push(a)
    if (inside !== nextInside) clipped.push(atDepth(a, b, depth))
  }
  return clipped
}

function edge(a: Vec2, b: Vec2, x: number, y: number): number {
  return (b[0] - a[0]) * (y - a[1]) - (b[1] - a[1]) * (x - a[0])
}

function pixelBounds(polygon: Vec2[], width: number, height: number) {
  return {
    minX: Math.max(0, Math.ceil(Math.min(...polygon.map(p => p[0])) - 0.5)),
    maxX: Math.min(width - 1, Math.floor(Math.max(...polygon.map(p => p[0])) - 0.5)),
    minY: Math.max(0, Math.ceil(Math.min(...polygon.map(p => p[1])) - 0.5)),
    maxY: Math.min(height - 1, Math.floor(Math.max(...polygon.map(p => p[1])) - 0.5))
  }
}

function intersectsRaster(polygon: Vec2[], { width, height }: RenderProfile): boolean {
  // Clip the continuous polygon separately from pixel sampling so a subpixel
  // projection inside the frame still counts as in-frame.
  let clipped = polygon
  for (const [axis, limit, sign] of [[0, 0, 1], [0, width, -1], [1, 0, 1], [1, height, -1]]) {
    const input = clipped
    clipped = []
    for (let index = 0; index < input.length; index++) {
      const a = input[index]
      const b = input[(index + 1) % input.length]
      const da = (a[axis] - limit) * sign
      const db = (b[axis] - limit) * sign
      if (da >= 0) clipped.push(a)
      if ((da >= 0) !== (db >= 0)) {
        const fraction = da / (da - db)
        clipped.push([a[0] + (b[0] - a[0]) * fraction, a[1] + (b[1] - a[1]) * fraction])
      }
    }
    if (clipped.length < 3) return false
  }
  return clipped.slice(2).some((point, index) => Math.abs(edge(clipped[0], clipped[index + 1], ...point)) > 1e-12)
}

function visitTriangleDepth(
  triangles: readonly SceneTriangle[], model: CameraModel, profile: RenderProfile,
  sample: (offset: number, depthMm: number) => void
): boolean {
  const { width, height } = profile
  let inFrame = false
  for (const triangle of triangles) {
    const points = triangle.verticesMm.map(p => cameraPoint(p, model))
    const polygon = clipAtDepth(clipAtDepth(points, model.near, true), model.far, false)
    const projected = polygon.map(p => projectCameraPoint(p, model))
    for (let index = 1; index + 1 < polygon.length; index++) {
      const [a, b, c] = [projected[0], projected[index], projected[index + 1]]
      const area = edge(a, b, c[0], c[1])
      if (!Number.isFinite(area) || Math.abs(area) < 1e-12) continue
      const inverseA = -1 / polygon[0][2]
      const inverseB = -1 / polygon[index][2]
      const inverseC = -1 / polygon[index + 1][2]
      const { minX, maxX, minY, maxY } = pixelBounds([a, b, c], width, height)
      for (let j = minY; j <= maxY; j++) {
        for (let i = minX; i <= maxX; i++) {
          const x = i + 0.5
          const y = j + 0.5
          const u = edge(b, c, x, y) / area
          const v = edge(c, a, x, y) / area
          const w = edge(a, b, x, y) / area
          if (Math.min(u, v, w) < -1e-10) continue
          const depth = 1 / (u * inverseA + v * inverseB + w * inverseC)
          sample(j * width + i, depth)
          inFrame = true
        }
      }
    }
    inFrame ||= intersectsRaster(projected, profile)
  }
  return inFrame
}

/** Two-sided CPU reference rasterizer with perspective-correct axial depth. */
export function rasterizeDepthMm(
  geometry: CompiledSceneGeometry, camera: CameraSpec, profile: RenderProfile
): Uint16Array {
  const model = cameraModel(camera, profile)
  const closest = new Float64Array(profile.width * profile.height)
  closest.fill(Infinity)
  visitTriangleDepth(geometry.triangles, model, profile, (offset, depth) => {
    if (depth < closest[offset]) closest[offset] = depth
  })
  return Uint16Array.from(closest, depth =>
    Number.isFinite(depth) ? Math.min(65535, Math.max(1, Math.round(depth))) : 0
  )
}

function convexHull(points: Vec2[]): Vec2[] {
  points.sort((a, b) => a[0] - b[0] || a[1] - b[1])
  const chain = (ordered: Vec2[]) => {
    const result: Vec2[] = []
    for (const point of ordered) {
      while (result.length >= 2 && edge(result[result.length - 2], result[result.length - 1], ...point) <= 0) result.pop()
      result.push(point)
    }
    result.pop()
    return result
  }
  return [...chain(points), ...chain(points.reverse())]
}

type ProjectedBox = Pick<FurnitureBox, 'positionMm' | 'sizeMm' | 'orientationXyzw'>

function boxSilhouette(box: ProjectedBox, axes: [Vec3, Vec3, Vec3], half: Vec3, model: CameraModel): Vec2[] {
  const center = cameraPoint(box.positionMm, model)
  const localAxes = axes.map(axis => inverseTransform(axis, model.axes)) as [Vec3, Vec3, Vec3]
  const corners = Array.from({ length: 8 }, (_, index): Vec3 => {
    const delta = transform([
      (index & 1 ? 1 : -1) * half[0], (index & 2 ? 1 : -1) * half[1], (index & 4 ? 1 : -1) * half[2]
    ], localAxes)
    return [center[0] + delta[0], center[1] + delta[1], center[2] + delta[2]]
  })
  const vertices = corners.filter(point => -point[2] >= model.near && -point[2] <= model.far)
  // Include box-edge intersections with both clip planes before taking the 2D hull.
  for (let i = 0; i < corners.length; i++) {
    for (const bit of [1, 2, 4]) {
      if (i & bit) continue
      const a = corners[i]
      const b = corners[i | bit]
      for (const plane of [model.near, model.far]) {
        if (Math.min(-a[2], -b[2]) < plane && plane < Math.max(-a[2], -b[2])) vertices.push(atDepth(a, b, plane))
      }
    }
  }
  return convexHull(vertices.map(point => projectCameraPoint(point, model)))
}

function boxRayRange(origin: Vec3, direction: Vec3, half: Vec3): [number, number] | undefined {
  let entry = -Infinity
  let exit = Infinity
  for (let axis = 0; axis < 3; axis++) {
    if (Math.abs(direction[axis]) < 1e-12) {
      if (Math.abs(origin[axis]) > half[axis]) return
      continue
    }
    const a = (-half[axis] - origin[axis]) / direction[axis]
    const b = (half[axis] - origin[axis]) / direction[axis]
    entry = Math.max(entry, Math.min(a, b))
    exit = Math.min(exit, Math.max(a, b))
    if (entry > exit) return
  }
  return [entry, exit]
}

export function createDepthProjector(camera: CameraSpec, profile: RenderProfile) {
  const model = cameraModel(camera, profile)
  return {
    /** Visit surface samples without allocating an image. Return continuous frustum overlap. */
    visitTriangles: (triangles: readonly SceneTriangle[], sample: (offset: number, depthMm: number) => void) =>
      visitTriangleDepth(triangles, model, profile, sample),
    /** Visit the clipped axial depth interval through an oriented volume at each pixel center. */
    visitBox: (box: ProjectedBox, sample: (offset: number, entryMm: number, exitMm: number) => void): boolean => {
      const axes = quaternionAxes(box.orientationXyzw)
      const half: Vec3 = [box.sizeMm[0] / 2, box.sizeMm[1] / 2, box.sizeMm[2] / 2]
      const silhouette = boxSilhouette(box, axes, half, model)
      if (!intersectsRaster(silhouette, profile)) return false
      const origin = inverseTransform(minus(model.position, box.positionMm), axes)
      const directions = model.axes.map(axis => inverseTransform(axis, axes)) as [Vec3, Vec3, Vec3]
      const { minX, maxX, minY, maxY } = pixelBounds(silhouette, profile.width, profile.height)
      for (let y = minY; y <= maxY; y++) {
        for (let x = minX; x <= maxX; x++) {
          const direction = transform([(x + 0.5 - model.cx) / model.focalPx, (model.cy - y - 0.5) / model.focalPx, -1], directions)
          const range = boxRayRange(origin, direction, half)
          if (!range) continue
          const entry = Math.max(range[0], model.near)
          const exit = Math.min(range[1], model.far)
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
    return { a, b, inverseLength: 1 / Math.hypot(b[0] - a[0], b[1] - a[1]) }
  })
  const origin = inverseTransform(minus(model.position, box.positionMm), boxAxes)
  const directions = model.axes.map(axis => inverseTransform(axis, boxAxes)) as [Vec3, Vec3, Vec3]
  const { minX, maxX, minY, maxY } = pixelBounds(polygon, profile.width, profile.height)
  const minDepthSample = Math.round(model.near)
  const maxDepthSample = Math.round(model.far)
  let anchor: Vec2 | undefined
  let bestClearance = -Infinity
  for (let j = minY; j <= maxY; j++) {
    for (let i = minX; i <= maxX; i++) {
      const measured = grid[j * profile.width + i]
      if (measured < minDepthSample || measured > maxDepthSample) continue
      const x = i + 0.5
      const y = j + 0.5
      let clearance = Infinity
      for (const { a, b, inverseLength } of edges) clearance = Math.min(clearance, edge(a, b, x, y) * inverseLength)
      if (clearance < 1.5 || clearance <= bestClearance) continue
      // Camera ray's local Z is -1, so its parameter is axial depth in mm.
      const direction = transform([(x - model.cx) / model.focalPx, (model.cy - y) / model.focalPx, -1], directions)
      const range = boxRayRange(origin, direction, half)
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
  const boxes = [...scene.furnitureBoxes].sort((a, b) => a.furnitureId < b.furnitureId ? -1 : Number(a.furnitureId > b.furnitureId))
  for (const box of boxes) {
    const pixelCenter = findFurnitureAnchor(box, model, profile, depthMmGrid)
    if (pixelCenter) annotations.push({ entityId: box.furnitureId, text: box.name, pixelCenter })
  }
  return {
    schemaVersion: SCENE_SCHEMA_VERSION,
    sceneId: scene.sceneId, sceneRevision: scene.revision,
    cameraId: camera.cameraId, cameraRevision: camera.cameraRevision, annotations
  }
}

const PNG_SIGNATURE = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10])
const MAX_SCANLINE_BYTES = 128 * 1024 * 1024
const CRC_TABLE = Uint32Array.from({ length: 256 }, (_, byte) => {
  for (let bit = 0; bit < 8; bit++) byte = byte & 1 ? 0xedb88320 ^ (byte >>> 1) : byte >>> 1
  return byte
})
const ADAM7 = [[0, 0, 8, 8], [4, 0, 8, 8], [0, 4, 4, 8], [2, 0, 4, 4], [0, 2, 2, 4], [1, 0, 2, 2], [0, 1, 1, 2]]

function checkPng(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message)
}

function validatePngDimensions(width: number, height: number): void {
  checkPng(Number.isSafeInteger(width) && Number.isSafeInteger(height) && width > 0 && height > 0 &&
    (2 * width + 1) * height <= MAX_SCANLINE_BYTES, 'Invalid or oversized depth PNG dimensions')
}

function crc32(bytes: Uint8Array, start: number, end: number): number {
  let crc = 0xffffffff
  for (let i = start; i < end; i++) crc = CRC_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8)
  return (crc ^ 0xffffffff) >>> 0
}

function pngChunk(type: string, data: Uint8Array): Uint8Array {
  const chunk = new Uint8Array(data.length + 12)
  const view = new DataView(chunk.buffer)
  view.setUint32(0, data.length)
  for (let i = 0; i < 4; i++) chunk[4 + i] = type.charCodeAt(i)
  chunk.set(data, 8)
  view.setUint32(8 + data.length, crc32(chunk, 4, 8 + data.length))
  return chunk
}

function joinBytes(parts: Uint8Array[]): Uint8Array {
  const output = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0))
  let offset = 0
  for (const part of parts) {
    output.set(part, offset)
    offset += part.length
  }
  return output
}

function byteStream(parts: Uint8Array[]): ReadableStream<BufferSource> {
  let index = 0
  return new ReadableStream({
    pull(controller) {
      if (index >= parts.length) {
        controller.close()
        return
      }
      const part = parts[index++]
      controller.enqueue(part.buffer instanceof ArrayBuffer
        ? new Uint8Array(part.buffer, part.byteOffset, part.byteLength)
        : new Uint8Array(part))
    }
  })
}

export async function encodeDepth16Png(depthMmGrid: Uint16Array, width: number, height: number): Promise<Uint8Array> {
  validatePngDimensions(width, height)
  checkPng(depthMmGrid instanceof Uint16Array && depthMmGrid.length === width * height, 'Depth grid must contain width × height uint16 samples')
  const stride = 2 * width + 1
  const scanlines = new Uint8Array(stride * height)
  const view = new DataView(scanlines.buffer)
  for (let j = 0; j < height; j++) {
    for (let i = 0; i < width; i++) view.setUint16(j * stride + 1 + 2 * i, depthMmGrid[j * width + i])
  }
  const compressed = await new Response(byteStream([scanlines]).pipeThrough(new CompressionStream('deflate'))).arrayBuffer()
  const header = new Uint8Array(13)
  const fields = new DataView(header.buffer)
  fields.setUint32(0, width)
  fields.setUint32(4, height)
  header[8] = 16
  return joinBytes([
    PNG_SIGNATURE, pngChunk('IHDR', header), pngChunk('IDAT', new Uint8Array(compressed)), pngChunk('IEND', new Uint8Array())
  ])
}

function paeth(left: number, up: number, corner: number): number {
  const p = left + up - corner
  const a = Math.abs(p - left)
  const b = Math.abs(p - up)
  const c = Math.abs(p - corner)
  return a <= b && a <= c ? left : b <= c ? up : corner
}

async function inflateScanlines(parts: Uint8Array[], length: number): Promise<Uint8Array> {
  const reader = byteStream(parts).pipeThrough(new DecompressionStream('deflate')).getReader()
  const scanlines = new Uint8Array(length)
  let offset = 0
  try {
    while (true) {
      const { value, done } = await reader.read()
      if (done) break
      if (offset + value.length > length) {
        await reader.cancel()
        throw new Error('Depth PNG has excess scanline data')
      }
      scanlines.set(value, offset)
      offset += value.length
    }
  } finally {
    reader.releaseLock()
  }
  checkPng(offset === length, 'Depth PNG has truncated scanlines')
  return scanlines
}

export async function decodeDepth16Png(bytes: Uint8Array): Promise<DecodedDepth16Png> {
  checkPng(PNG_SIGNATURE.every((byte, index) => bytes[index] === byte), 'Invalid depth PNG signature')
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  let width = 0
  let height = 0
  let interlaced = false
  let ended = false
  let dataEnded = false
  const parts: Uint8Array[] = []
  let offset = PNG_SIGNATURE.length
  while (offset + 12 <= bytes.length) {
    const length = view.getUint32(offset)
    const start = offset + 8
    const end = start + length
    checkPng(end + 4 <= bytes.length, 'Truncated depth PNG chunk')
    const type = String.fromCharCode(...bytes.subarray(offset + 4, start))
    checkPng(crc32(bytes, offset + 4, end) === view.getUint32(end), `Invalid depth PNG ${type} CRC`)
    checkPng(width > 0 || type === 'IHDR', 'Depth PNG must begin with IHDR')
    if (type === 'IHDR') {
      checkPng(offset === 8 && length === 13, 'Invalid depth PNG header')
      width = view.getUint32(start)
      height = view.getUint32(start + 4)
      validatePngDimensions(width, height)
      checkPng(bytes[start + 8] === 16 && bytes[start + 9] === 0 && bytes[start + 10] === 0 &&
        bytes[start + 11] === 0 && bytes[start + 12] <= 1, 'Expected a 16-bit single-channel grayscale PNG')
      interlaced = bytes[start + 12] === 1
    } else if (type === 'IDAT') {
      checkPng(!dataEnded, 'Depth PNG IDAT chunks must be consecutive')
      parts.push(bytes.subarray(start, end))
    } else if (type === 'IEND') {
      checkPng(length === 0 && end + 4 === bytes.length, 'Invalid depth PNG end chunk')
      ended = true
      break
    } else {
      checkPng((bytes[offset + 4] & 0x20) !== 0, `Unsupported depth PNG chunk ${type}`)
      dataEnded ||= parts.length > 0
    }
    offset = end + 4
  }
  checkPng(ended && parts.length > 0, 'Depth PNG is missing IDAT or IEND')
  const passes = (interlaced ? ADAM7 : [[0, 0, 1, 1]]).map(([x, y, dx, dy]) => ({
    x, y, dx, dy, cols: Math.max(0, Math.ceil((width - x) / dx)), rows: Math.max(0, Math.ceil((height - y) / dy))
  })).filter(pass => pass.cols && pass.rows)
  const length = passes.reduce((sum, pass) => sum + (2 * pass.cols + 1) * pass.rows, 0)
  checkPng(length <= MAX_SCANLINE_BYTES, 'Interlaced depth PNG exceeds the scanline limit')
  const scanlines = await inflateScanlines(parts, length)
  const depthMmGrid = new Uint16Array(width * height)
  let scanOffset = 0
  for (const { x, y, dx, dy, cols, rows } of passes) {
    const stride = 2 * cols + 1
    for (let row = 0; row < rows; row++) {
      const filter = scanlines[scanOffset++]
      checkPng(filter <= 4, 'Invalid depth PNG scanline filter')
      for (let i = 0; i < 2 * cols; i++) {
        const left = i >= 2 ? scanlines[scanOffset + i - 2] : 0
        const up = row > 0 ? scanlines[scanOffset + i - stride] : 0
        const corner = row > 0 && i >= 2 ? scanlines[scanOffset + i - stride - 2] : 0
        switch (filter) {
          case 1: scanlines[scanOffset + i] += left; break
          case 2: scanlines[scanOffset + i] += up; break
          case 3: scanlines[scanOffset + i] += (left + up) >>> 1; break
          case 4: scanlines[scanOffset + i] += paeth(left, up, corner); break
        }
      }
      for (let col = 0; col < cols; col++) {
        depthMmGrid[(y + row * dy) * width + x + col * dx] =
          (scanlines[scanOffset + 2 * col] << 8) | scanlines[scanOffset + 2 * col + 1]
      }
      scanOffset += 2 * cols
    }
  }
  return { width, height, depthMmGrid }
}
