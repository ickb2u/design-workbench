import {
  SCENE_COORDINATES, validateFloorplanSceneIR,
  type FloorplanSceneIR, type FurnitureBox, type QuaternionXyzw, type SceneOpening, type Vec2, type Vec3
} from '../sceneContract'

export const GEOMETRY_COMPILER_VERSION = 'm2.2.1'
export const FLOOR_SLAB_THICKNESS_MM = 150

export type FaceTag =
  | 'wall-side' | 'wall-end' | 'wall-top' | 'wall-bottom'
  | 'opening-jamb' | 'opening-sill' | 'opening-head' | 'slab' | 'furniture'

export interface SceneTriangle { entityId: string; faceTag: FaceTag; verticesMm: [Vec3, Vec3, Vec3] }
export interface BlenderEditableSpec {
  walls: Array<{ entityId: string; triangles: SceneTriangle[] }>
  cutters: Array<{ entityId: string; wallId: string; kind: SceneOpening['kind']; positionMm: Vec3; sizeMm: Vec3; orientationXyzw: QuaternionXyzw }>
}
export interface CompiledSceneGeometry {
  compilerVersion: string; coordinates: typeof SCENE_COORDINATES; geometryHash: string
  triangles: SceneTriangle[]; blenderEditable: BlenderEditableSpec
}

export const toThreeGlTFPosition = ([x, y, z]: readonly [number, number, number]): Vec3 =>
  [x / 1000, z / 1000, y === 0 ? 0 : -y / 1000]

export function quaternionAxes([x, y, z, w]: QuaternionXyzw): [Vec3, Vec3, Vec3] {
  const f = 2 / (x * x + y * y + z * z + w * w)
  return [
    [1 - f * (y * y + z * z), f * (x * y + z * w), f * (x * z - y * w)],
    [f * (x * y - z * w), 1 - f * (x * x + z * z), f * (y * z + x * w)],
    [f * (x * z + y * w), f * (y * z - x * w), 1 - f * (x * x + y * y)]
  ]
}

interface JunctionSide { point: Vec2; split?: Vec2; sideCuts?: Vec2[] }
interface WallEnd { center: Vec2; capCenter?: Vec2; direction: Vec2; halfWidth: number; left: JunctionSide; right: JunctionSide }
interface Wall { id: string; start: WallEnd; end: WallEnd; length: number; height: number; openings: SceneOpening[] }
interface WallCell { wall: Wall; polygon: Vec2[]; openingBands: SceneOpening[]; occupied: boolean[] }
interface CellEdge { cell: WallCell; from: Vec2; to: Vec2 }
type Section = [center: Vec2, left: JunctionSide, right: JunctionSide]

const signOrder = (a: string, b: string) => (a < b ? -1 : Number(a > b))
const dot2 = (a: Vec2, b: Vec2) => a[0] * b[0] + a[1] * b[1]
const cross2 = (a: Vec2, b: Vec2) => a[0] * b[1] - a[1] * b[0]
const minus2 = (a: Vec2, b: Vec2): Vec2 => [a[0] - b[0], a[1] - b[1]]
const offset2 = (p: Vec2, d: Vec2, len: number): Vec2 => [p[0] + d[0] * len, p[1] + d[1] * len]
const leftNormal = ([x, y]: Vec2): Vec2 => [-y, x]
const atHeight = ([x, y]: Vec2, z: number): Vec3 => [x, y, z]
const POINT_KEY_SCALE = 1e4
const quantizeCoord = (v: number): number => { const s = Math.round(v * POINT_KEY_SCALE); return s === 0 ? 0 : s / POINT_KEY_SCALE }
const pointKey = ([x, y]: Vec2): string => `${quantizeCoord(x)},${quantizeCoord(y)}`
const PARALLEL_TOL = 1e-12
const SECTION_TOL_MM = 1e-6

function wallEnd(center: Vec2, direction: Vec2, halfWidth: number): WallEnd {
  const n = leftNormal(direction)
  return { center, direction, halfWidth, left: { point: offset2(center, n, halfWidth) }, right: { point: offset2(center, n, -halfWidth) } }
}

function joinThroughWall(ends: WallEnd[]): boolean {
  if (ends.length !== 3) return false
  for (let i = 0; i < 3; i++) {
    const branch = ends[i], a = ends[(i + 1) % 3], b = ends[(i + 2) % 3]
    if (a.halfWidth !== b.halfWidth || Math.abs(cross2(a.direction, b.direction)) > PARALLEL_TOL || dot2(a.direction, b.direction) >= 0) continue
    const u = a.direction, left = leftNormal(u), leftSide = dot2(branch.direction, left) > 0
    const normal: Vec2 = leftSide ? left : [-left[0], -left[1]]
    const sine = dot2(branch.direction, normal)
    if (sine <= PARALLEL_TOL) continue
    const joint = offset2(a.center, normal, a.halfWidth), opposite = offset2(a.center, normal, -a.halfWidth)
    const station = a.halfWidth * dot2(branch.direction, u) / sine, halfCap = branch.halfWidth / sine
    const atStation = (d: number) => (Math.abs(d) < 1e-9 ? joint : offset2(joint, u, d))
    const capCenter = atStation(station), low = atStation(station - halfCap), high = atStation(station + halfCap)
    const cap = [low, capCenter, high].filter((p) => p !== joint)
    const throughSide = (dir: Vec2): JunctionSide => ({
      point: joint, sideCuts: cap.filter((p) => dot2(minus2(p, joint), dir) > 0).sort((p, q) => dot2(minus2(p, q), dir))
    })
    a[leftSide ? 'left' : 'right'] = throughSide(a.direction)
    b[leftSide ? 'right' : 'left'] = throughSide(b.direction)
    a[leftSide ? 'right' : 'left'] = b[leftSide ? 'left' : 'right'] = { point: opposite }
    const lowSide = { point: low, split: station > 0 && station - halfCap < 0 && low !== joint && capCenter !== joint ? joint : undefined }
    const highSide = { point: high, split: station < 0 && station + halfCap > 0 && high !== joint && capCenter !== joint ? joint : undefined }
    branch.capCenter = capCenter
    const leftIsHigh = dot2(leftNormal(branch.direction), u) > 0
    branch.left = leftIsHigh ? highSide : lowSide
    branch.right = leftIsHigh ? lowSide : highSide
    return true
  }
  return false
}

function joinOnBisector(a: WallEnd, b: WallEnd, bisector: Vec2): void {
  const aExt = a.halfWidth / dot2(leftNormal(a.direction), bisector), bExt = -b.halfWidth / dot2(leftNormal(b.direction), bisector)
  const sharedExt = Math.min(aExt, bExt), shared = offset2(a.center, bisector, sharedExt)
  const side = (ext: number): JunctionSide => (ext - sharedExt <= 1e-9 ? { point: shared } : { point: offset2(a.center, bisector, ext), split: shared })
  a.left = side(aExt); b.right = side(bExt)
}

function joinWallEnds(ends: WallEnd[]): void {
  if (ends.length < 2 || joinThroughWall(ends)) return
  ends.sort((a, b) => Math.atan2(a.direction[1], a.direction[0]) - Math.atan2(b.direction[1], b.direction[0]))
  for (let i = 0; i < ends.length; i++) {
    const a = ends[i], b = ends[(i + 1) % ends.length]
    const sine = cross2(a.direction, b.direction), cosine = dot2(a.direction, b.direction)
    if (Math.abs(sine) <= PARALLEL_TOL && cosine < 0) { joinOnBisector(a, b, leftNormal(a.direction)); continue }
    const dist = (b.halfWidth + a.halfWidth * cosine) / sine
    if (cosine < 0 && Math.abs(dist) > 4 * Math.max(a.halfWidth, b.halfWidth)) {
      const sum: Vec2 = [a.direction[0] + b.direction[0], a.direction[1] + b.direction[1]]
      const factor = Math.sign(sine) / Math.hypot(...sum)
      joinOnBisector(a, b, [sum[0] * factor, sum[1] * factor]); continue
    }
    const point = offset2(a.left.point, a.direction, dist)
    if (!point.every(Number.isFinite)) throw new Error(`Cannot resolve wall junction at ${pointKey(a.center)} mm`)
    a.left = b.right = { point }
  }
}

function buildWalls(scene: FloorplanSceneIR): Wall[] {
  const positions = new Map(scene.vertices.map((v): [string, Vec2] => [v.vertexId, [v.xMm, v.yMm]]))
  const ends = new Map<string, WallEnd[]>(), openings = new Map<string, SceneOpening[]>()
  for (const op of [...scene.openings].sort((a, b) => signOrder(a.openingId, b.openingId))) {
    const list = openings.get(op.wallId) ?? []; list.push(op); openings.set(op.wallId, list)
  }
  const walls = [...scene.walls].sort((a, b) => signOrder(a.wallId, b.wallId)).map((entry): Wall => {
    const sPt = positions.get(entry.startVertexId)!, ePt = positions.get(entry.endVertexId)!
    const [dx, dy] = minus2(ePt, sPt), length = Math.hypot(dx, dy)
    const start = wallEnd(sPt, [dx / length, dy / length], entry.thicknessMm / 2)
    const end = wallEnd(ePt, [-dx / length, -dy / length], entry.thicknessMm / 2)
    for (const [id, ep] of [[entry.startVertexId, start], [entry.endVertexId, end]] as const) {
      const g = ends.get(id) ?? []; g.push(ep); ends.set(id, g)
    }
    return { id: entry.wallId, start, end, length, height: entry.heightMm, openings: openings.get(entry.wallId) ?? [] }
  })
  for (const g of ends.values()) joinWallEnds(g)
  return walls
}

function wallCells(wall: Wall, heights: number[], cutOpenings: boolean): WallCell[] {
  const { start, end, length } = wall, normal = leftNormal(start.direction)
  const openings = cutOpenings ? wall.openings : []
  const stations = [...new Set([0, length, ...openings.flatMap((o) => [o.startMm, o.endMm])])].sort((a, b) => a - b)
  const outermost = (side: JunctionSide): Vec2 => side.sideCuts?.at(-1) ?? side.point
  const sideAt = (point: Vec2, near: JunctionSide, far: JunctionSide): JunctionSide => {
    for (const s of [near, far]) { const t = outermost(s); if (Math.hypot(...minus2(point, t)) <= SECTION_TOL_MM) return { point: t } }
    return { point }
  }
  const sections = stations.map((st): Section => {
    if (st === 0) return [start.capCenter ?? start.center, start.left, start.right]
    if (st === length) return [end.capCenter ?? end.center, end.right, end.left]
    const c = offset2(start.center, start.direction, st)
    return [c, sideAt(offset2(c, normal, start.halfWidth), start.left, end.right), sideAt(offset2(c, normal, -start.halfWidth), start.right, end.left)]
  })
  const cells: WallCell[] = []
  for (let i = 0; i + 1 < sections.length; i++) {
    const [a, leftA, rightA] = sections[i], [b, leftB, rightB] = sections[i + 1]
    const openingBands = openings.filter((o) => o.startMm <= stations[i] && stations[i + 1] <= o.endMm)
    const occupied = heights.slice(1).map((top, band) => top <= wall.height && !openingBands.some((o) => o.bottomMm <= heights[band] && top <= o.topMm))
    const prev = cells.at(-1)?.occupied
    if (prev) {
      for (let band = 1; band < occupied.length; band++) {
        if (prev[band - 1] !== prev[band] && prev[band - 1] === occupied[band] && prev[band] === occupied[band - 1]) {
          throw new Error(`Wall ${wall.id} has a non-manifold opening at station ${stations[i]} mm, height ${heights[band]} mm`)
        }
      }
    }
    const okSide = (s1: JunctionSide, s2: JunctionSide) => dot2(minus2(outermost(s2), outermost(s1)), start.direction) >= 0
    if (dot2(minus2(b, a), start.direction) <= 0 || !okSide(leftA, leftB) || !okSide(rightA, rightB)) {
      throw new Error(`Wall ${wall.id} has intersecting miter and section boundaries near ${pointKey(a)} mm`)
    }
    const left = [a, b, ...(leftB.split ? [leftB.split] : []), leftB.point, ...(leftB.sideCuts ?? []), ...(leftA.sideCuts ?? []).slice().reverse(), leftA.point, ...(leftA.split ? [leftA.split] : [])]
    const right = [b, a, ...(rightA.split ? [rightA.split] : []), rightA.point, ...(rightA.sideCuts ?? []), ...(rightB.sideCuts ?? []).slice().reverse(), rightB.point, ...(rightB.split ? [rightB.split] : [])]
    for (const poly of [left, right]) {
      cells.push({ wall, polygon: poly.filter((pt, k) => pointKey(pt) !== pointKey(poly[(k + 1) % poly.length])), openingBands, occupied })
    }
  }
  return cells
}

function validateWallFootprints(cells: WallCell[]): void {
  const bounds = cells.map(({ polygon, wall }) => ({
    polygon, wall,
    minX: Math.min(...polygon.map((p) => p[0])), maxX: Math.max(...polygon.map((p) => p[0])),
    minY: Math.min(...polygon.map((p) => p[1])), maxY: Math.max(...polygon.map((p) => p[1]))
  })).sort((a, b) => a.minX - b.minX)
  const separates = (first: Vec2[], second: Vec2[]): boolean => first.some((pt, i) => {
    const axis = leftNormal(minus2(first[(i + 1) % first.length], pt)), len = Math.hypot(...axis)
    const proj = (p: Vec2) => dot2(minus2(p, pt), axis) / len
    const a = first.map(proj), b = second.map(proj)
    return Math.min(Math.max(...a), Math.max(...b)) - Math.max(Math.min(...a), Math.min(...b)) <= SECTION_TOL_MM
  })
  for (const [i, a] of bounds.entries()) {
    for (let j = i + 1; j < bounds.length; j++) {
      const b = bounds[j]
      if (b.minX >= a.maxX - SECTION_TOL_MM) break
      if (a.wall === b.wall || Math.min(a.maxY, b.maxY) - Math.max(a.minY, b.minY) <= SECTION_TOL_MM) continue
      if (!separates(a.polygon, b.polygon) && !separates(b.polygon, a.polygon)) {
        throw new Error(`Wall footprints ${a.wall.id} and ${b.wall.id} overlap near ${Math.max(a.minX, b.minX)},${Math.max(a.minY, b.minY)} mm`)
      }
    }
  }
}

function triangle(result: SceneTriangle[], entityId: string, faceTag: FaceTag, a: Vec3, b: Vec3, c: Vec3): void {
  const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]]
  const area = Math.hypot(u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0])
  if (!Number.isFinite(area) || area === 0) throw new Error(`Entity ${entityId} produced an invalid ${faceTag} triangle`)
  result.push({ entityId, faceTag, verticesMm: [a, b, c] })
}

function horizontalFace(result: SceneTriangle[], cell: WallCell, z: number, tag: FaceTag, up: boolean): void {
  const { polygon, wall } = cell, origin = polygon[0]
  const center = atHeight(polygon.reduce((sum, pt): Vec2 => offset2(sum, minus2(pt, origin), 1 / polygon.length), [...origin]), z)
  for (let i = 0; i < polygon.length; i++) {
    const a = atHeight(polygon[i], z), b = atHeight(polygon[(i + 1) % polygon.length], z)
    triangle(result, wall.id, tag, center, up ? a : b, up ? b : a)
  }
}

function wallSurfaces(cells: WallCell[], heights: number[], elevation: number): SceneTriangle[] {
  const result: SceneTriangle[] = [], edges = new Map<string, CellEdge[]>()
  for (const cell of cells) {
    for (let band = 0; band < heights.length; band++) {
      const below = cell.occupied[band - 1] ?? false, above = cell.occupied[band] ?? false
      if (below === above) continue
      const h = heights[band]
      const tag: FaceTag = cell.openingBands.some((o) => (below ? o.bottomMm : o.topMm) === h)
        ? (below ? 'opening-sill' : 'opening-head') : (below ? 'wall-top' : 'wall-bottom')
      horizontalFace(result, cell, elevation + h, tag, below)
    }
    for (let i = 0; i < cell.polygon.length; i++) {
      const from = cell.polygon[i], to = cell.polygon[(i + 1) % cell.polygon.length]
      const key = [pointKey(from), pointKey(to)].sort().join('/')
      const entries = edges.get(key) ?? []; entries.push({ cell, from, to }); edges.set(key, entries)
    }
  }
  for (const entries of edges.values()) {
    const [first, second] = entries
    if (entries.length > 2 || (second && pointKey(first.from) !== pointKey(second.to))) {
      throw new Error(`Overlapping wall boundaries near ${pointKey(first.from)} mm (${entries.map((e) => e.cell.wall.id).join(', ')})`)
    }
    for (let band = 0; band + 1 < heights.length; band++) {
      const a = first.cell.occupied[band], b = second?.cell.occupied[band] ?? false
      if (a === b) continue
      const { cell, from, to } = a ? first : second
      const tag: FaceTag = second
        ? (first.cell.wall === second.cell.wall ? 'opening-jamb' : 'wall-end')
        : (Math.abs(dot2(minus2(to, from), leftNormal(cell.wall.start.direction))) < 1e-7 ? 'wall-side' : 'wall-end')
      const z0 = elevation + heights[band], z1 = elevation + heights[band + 1]
      const p = atHeight(from, z0), q = atHeight(to, z0), r = atHeight(to, z1), s = atHeight(from, z1)
      triangle(result, cell.wall.id, tag, p, q, r)
      triangle(result, cell.wall.id, tag, p, r, s)
    }
  }
  return result
}

function boxTriangles(result: SceneTriangle[], id: string, tag: 'furniture' | 'slab', pos: Vec3, size: Vec3, ori: QuaternionXyzw): void {
  const [x, y, z] = quaternionAxes(ori)
  const corners = Array.from({ length: 8 }, (_, idx): Vec3 => {
    const u = size[0] * (idx & 1 ? 0.5 : -0.5), v = size[1] * (idx & 2 ? 0.5 : -0.5), w = size[2] * (idx & 4 ? 0.5 : -0.5)
    return [pos[0] + u * x[0] + v * y[0] + w * z[0], pos[1] + u * x[1] + v * y[1] + w * z[1], pos[2] + u * x[2] + v * y[2] + w * z[2]]
  })
  for (const [a, b, c, d] of [[0, 2, 3, 1], [4, 5, 7, 6], [0, 1, 5, 4], [2, 6, 7, 3], [0, 4, 6, 2], [1, 3, 7, 5]]) {
    triangle(result, id, tag, corners[a], corners[b], corners[c])
    triangle(result, id, tag, corners[a], corners[c], corners[d])
  }
}

function addSlab(result: SceneTriangle[], scene: FloorplanSceneIR, cells: WallCell[]): void {
  if (!cells.length) return
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity
  for (const { polygon } of cells) for (const [x, y] of polygon) { minX = Math.min(minX, x); minY = Math.min(minY, y); maxX = Math.max(maxX, x); maxY = Math.max(maxY, y) }
  const entityIds = new Set([...scene.walls.map((w) => w.wallId), ...scene.furnitureBoxes.map((b) => b.furnitureId)])
  const base = `slab-${scene.level.levelId}`
  let slabId = base.slice(0, 128)
  for (let i = 1; entityIds.has(slabId); i++) { const suf = `-${i}`; slabId = base.slice(0, 128 - suf.length) + suf }
  boxTriangles(result, slabId, 'slab',
    [minX + (maxX - minX) / 2, minY + (maxY - minY) / 2, scene.level.elevationMm - FLOOR_SLAB_THICKNESS_MM / 2],
    [maxX - minX, maxY - minY, FLOOR_SLAB_THICKNESS_MM], [0, 0, 0, 1])
}

function cutter(wall: Wall, op: SceneOpening, elevation: number): BlenderEditableSpec['cutters'][number] {
  const start = op.startMm === 0 ? -1 : op.startMm, end = op.endMm === wall.length ? wall.length + 1 : op.endMm
  const bottom = op.bottomMm === 0 ? -1 : op.bottomMm, top = op.topMm === wall.height ? wall.height + 1 : op.topMm
  const center = offset2(wall.start.center, wall.start.direction, (start + end) / 2)
  const halfAngle = Math.atan2(wall.start.direction[1], wall.start.direction[0]) / 2
  return {
    entityId: op.openingId, wallId: wall.id, kind: op.kind,
    positionMm: [center[0], center[1], elevation + (bottom + top) / 2],
    sizeMm: [end - start, 2 * wall.start.halfWidth + 2, top - bottom],
    orientationXyzw: [0, 0, Math.sin(halfAngle), Math.cos(halfAngle)]
  }
}

export function compileFloorplanScene(scene: FloorplanSceneIR): CompiledSceneGeometry {
  validateFloorplanSceneIR(scene)
  const walls = buildWalls(scene), wallIds = new Set(walls.map((w) => w.id))
  const conflict = scene.furnitureBoxes.find((b) => wallIds.has(b.furnitureId))
  if (conflict) throw new Error(`Wall and furniture must have distinct entity IDs: ${conflict.furnitureId}`)
  const elevation = scene.level.elevationMm
  const uncut = walls.map((w) => wallCells(w, [0, w.height], false)), footprints = uncut.flat()
  validateWallFootprints(footprints)
  const heights = [...new Set([0, ...walls.flatMap((w) => [w.height, ...w.openings.flatMap((o) => [o.bottomMm, o.topMm])])])].sort((a, b) => a - b)
  const triangles = wallSurfaces(walls.flatMap((w) => wallCells(w, heights, true)), heights, elevation)
  addSlab(triangles, scene, footprints)
  for (const box of [...scene.furnitureBoxes].sort((a: FurnitureBox, b) => signOrder(a.furnitureId, b.furnitureId))) {
    boxTriangles(triangles, box.furnitureId, 'furniture', box.positionMm, box.sizeMm, box.orientationXyzw)
  }
  const blenderEditable: BlenderEditableSpec = {
    walls: walls.map((w, i) => ({ entityId: w.id, triangles: wallSurfaces(uncut[i], [0, w.height], elevation) })),
    cutters: walls.flatMap((w) => w.openings.map((o) => cutter(w, o, elevation)))
  }
  return {
    compilerVersion: GEOMETRY_COMPILER_VERSION, coordinates: SCENE_COORDINATES,
    geometryHash: sha256(JSON.stringify([GEOMETRY_COMPILER_VERSION, triangles, blenderEditable])), triangles, blenderEditable
  }
}

const SHA_ROUND = [
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2
]
const rotR = (w: number, b: number) => (w >>> b) | (w << (32 - b))

function sha256(value: string): string {
  const input = new TextEncoder().encode(value)
  const padded = new Uint8Array(Math.ceil((input.length + 9) / 64) * 64)
  padded.set(input); padded[input.length] = 0x80
  const view = new DataView(padded.buffer)
  view.setBigUint64(padded.length - 8, BigInt(input.length) * 8n)
  const hash = new Uint32Array([0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19])
  const words = new Uint32Array(64)
  for (let off = 0; off < padded.length; off += 64) {
    for (let i = 0; i < 16; i++) words[i] = view.getUint32(off + 4 * i)
    for (let i = 16; i < 64; i++) {
      const a = words[i - 15], b = words[i - 2]
      words[i] = words[i - 16] + (rotR(a, 7) ^ rotR(a, 18) ^ (a >>> 3)) + words[i - 7] + (rotR(b, 17) ^ rotR(b, 19) ^ (b >>> 10))
    }
    let [a, b, c, d, e, f, g, h] = hash
    for (let i = 0; i < 64; i++) {
      const first = h + (rotR(e, 6) ^ rotR(e, 11) ^ rotR(e, 25)) + ((e & f) ^ (~e & g)) + SHA_ROUND[i] + words[i]
      const second = (rotR(a, 2) ^ rotR(a, 13) ^ rotR(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))
      h = g; g = f; f = e; e = (d + first) >>> 0; d = c; c = b; b = a; a = (first + second) >>> 0
    }
    for (const [i, w] of [a, b, c, d, e, f, g, h].entries()) hash[i] += w
  }
  return Array.from(hash, (w) => w.toString(16).padStart(8, '0')).join('')
}
