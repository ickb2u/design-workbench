import {
  SCENE_COORDINATES,
  validateFloorplanSceneIR,
  type FloorplanSceneIR,
  type FurnitureBox,
  type QuaternionXyzw,
  type SceneOpening,
  type Vec2,
  type Vec3
} from '../sceneContract'

export const GEOMETRY_COMPILER_VERSION = 'm2.2.1'
export const FLOOR_SLAB_THICKNESS_MM = 150

export type FaceTag =
  | 'wall-side' | 'wall-end' | 'wall-top' | 'wall-bottom'
  | 'opening-jamb' | 'opening-sill' | 'opening-head' | 'slab' | 'furniture'

export interface SceneTriangle {
  entityId: string
  faceTag: FaceTag
  verticesMm: [Vec3, Vec3, Vec3]
}

export interface BlenderEditableSpec {
  /** Closed, uncut wall solids with the same junction seams as the render mesh. */
  walls: Array<{ entityId: string; triangles: SceneTriangle[] }>
  cutters: Array<{
    entityId: string
    wallId: string
    kind: SceneOpening['kind']
    positionMm: Vec3
    sizeMm: Vec3
    orientationXyzw: QuaternionXyzw
  }>
}

export interface CompiledSceneGeometry {
  compilerVersion: string
  coordinates: typeof SCENE_COORDINATES
  geometryHash: string
  triangles: SceneTriangle[]
  blenderEditable: BlenderEditableSpec
}

/** This basis change preserves handedness and triangle winding. */
export function toThreeGlTFPosition([x, y, z]: readonly [number, number, number]): Vec3 {
  return [x / 1000, z / 1000, y === 0 ? 0 : -y / 1000]
}

/** Unit rotation basis columns (local axes in scene coordinates). */
export function quaternionAxes([x, y, z, w]: QuaternionXyzw): [Vec3, Vec3, Vec3] {
  const factor = 2 / (x * x + y * y + z * z + w * w)
  return [
    [1 - factor * (y * y + z * z), factor * (x * y + z * w), factor * (x * z - y * w)],
    [factor * (x * y - z * w), 1 - factor * (x * x + z * z), factor * (y * z + x * w)],
    [factor * (x * z + y * w), factor * (y * z - x * w), 1 - factor * (x * x + y * y)]
  ]
}

interface JunctionSide {
  point: Vec2
  split?: Vec2
  sideCuts?: Vec2[]
}
interface WallEnd {
  center: Vec2
  capCenter?: Vec2
  direction: Vec2
  halfWidth: number
  left: JunctionSide
  right: JunctionSide
}
interface Wall {
  id: string
  start: WallEnd
  end: WallEnd
  length: number
  height: number
  openings: SceneOpening[]
}
interface WallCell {
  wall: Wall
  polygon: Vec2[]
  openingBands: SceneOpening[]
  occupied: boolean[]
}
interface CellEdge {
  cell: WallCell
  from: Vec2
  to: Vec2
}
type Section = [center: Vec2, left: JunctionSide, right: JunctionSide]

const signOrder = (first: string, second: string) => first < second ? -1 : Number(first > second)
const dot2 = (a: Vec2, b: Vec2) => a[0] * b[0] + a[1] * b[1]
const cross2 = (a: Vec2, b: Vec2) => a[0] * b[1] - a[1] * b[0]
const minus2 = (a: Vec2, b: Vec2): Vec2 => [a[0] - b[0], a[1] - b[1]]
const offset2 = (point: Vec2, direction: Vec2, length: number): Vec2 =>
  [point[0] + direction[0] * length, point[1] + direction[1] * length]
const leftNormal = ([x, y]: Vec2): Vec2 => [-y, x]
const pointKey = ([x, y]: Vec2): string => `${x},${y}`
const PARALLEL_TOLERANCE = 1e-12
const SECTION_TOLERANCE_MM = 1e-6

function wallEnd(center: Vec2, direction: Vec2, halfWidth: number): WallEnd {
  const normal = leftNormal(direction)
  return {
    center, direction, halfWidth,
    left: { point: offset2(center, normal, halfWidth) },
    right: { point: offset2(center, normal, -halfWidth) }
  }
}

/** A straight, equal-width through wall owns the entire T intersection at its full height. */
function joinThroughWall(ends: WallEnd[]): boolean {
  if (ends.length !== 3) return false
  for (let i = 0; i < 3; i++) {
    const branch = ends[i]
    const a = ends[(i + 1) % 3]
    const b = ends[(i + 2) % 3]
    if (a.halfWidth !== b.halfWidth || Math.abs(cross2(a.direction, b.direction)) > PARALLEL_TOLERANCE ||
        dot2(a.direction, b.direction) >= 0) continue
    const u = a.direction
    const left = leftNormal(u)
    const leftSide = dot2(branch.direction, left) > 0
    const normal: Vec2 = leftSide ? left : [-left[0], -left[1]]
    const sine = dot2(branch.direction, normal)
    if (sine <= PARALLEL_TOLERANCE) continue
    const joint = offset2(a.center, normal, a.halfWidth)
    const opposite = offset2(a.center, normal, -a.halfWidth)
    const station = a.halfWidth * dot2(branch.direction, u) / sine
    const halfCap = branch.halfWidth / sine
    const atStation = (distance: number) => Math.abs(distance) < 1e-9 ? joint : offset2(joint, u, distance)
    const capCenter = atStation(station)
    const low = atStation(station - halfCap)
    const high = atStation(station + halfCap)
    const cap = [low, capCenter, high].filter(point => point !== joint)
    const throughSide = (direction: Vec2): JunctionSide => {
      const sideCuts = cap.filter(point => dot2(minus2(point, joint), direction) > 0)
        .sort((p, q) => dot2(minus2(p, q), direction))
      return { point: joint, sideCuts }
    }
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
  const aExtent = a.halfWidth / dot2(leftNormal(a.direction), bisector)
  const bExtent = -b.halfWidth / dot2(leftNormal(b.direction), bisector)
  const sharedExtent = Math.min(aExtent, bExtent)
  const shared = offset2(a.center, bisector, sharedExtent)
  // Split the longer end edge at the shorter end to make the common seam conforming.
  const side = (extent: number): JunctionSide => extent - sharedExtent <= 1e-9
    ? { point: shared }
    : { point: offset2(a.center, bisector, extent), split: shared }
  a.left = side(aExtent)
  b.right = side(bExtent)
}

function joinWallEnds(ends: WallEnd[]): void {
  if (ends.length < 2) return
  if (joinThroughWall(ends)) return
  const angle = ([x, y]: Vec2) => Math.atan2(y, x)
  ends.sort((a, b) => angle(a.direction) - angle(b.direction))
  for (let index = 0; index < ends.length; index++) {
    const a = ends[index]
    const b = ends[(index + 1) % ends.length]
    const sine = cross2(a.direction, b.direction)
    const cosine = dot2(a.direction, b.direction)
    if (Math.abs(sine) <= PARALLEL_TOLERANCE && cosine < 0) {
      joinOnBisector(a, b, leftNormal(a.direction))
      continue
    }
    // The two offset side lines meet at one shared vertex. The centre-to-miter
    // segment partitions the join between the two incident walls.
    const distance = (b.halfWidth + a.halfWidth * cosine) / sine
    if (cosine < 0 && Math.abs(distance) > 4 * Math.max(a.halfWidth, b.halfWidth)) {
      // A shallow bend between unequal widths can send the offset intersection far
      // along the wall. Meet on a common end line with an exposed thickness step.
      const sum: Vec2 = [a.direction[0] + b.direction[0], a.direction[1] + b.direction[1]]
      const factor = Math.sign(sine) / Math.hypot(...sum)
      joinOnBisector(a, b, [sum[0] * factor, sum[1] * factor])
      continue
    }
    const point = offset2(a.left.point, a.direction, distance)
    if (!point.every(Number.isFinite)) throw new Error(`Cannot resolve wall junction at ${pointKey(a.center)} mm`)
    a.left = b.right = { point }
  }
}

function buildWalls(scene: FloorplanSceneIR): Wall[] {
  const positions = new Map(scene.vertices.map((v): [string, Vec2] => [v.vertexId, [v.xMm, v.yMm]]))
  const ends = new Map<string, WallEnd[]>()
  const openings = new Map<string, SceneOpening[]>()
  for (const opening of [...scene.openings].sort((a, b) => signOrder(a.openingId, b.openingId))) {
    const entries = openings.get(opening.wallId) ?? []
    entries.push(opening)
    openings.set(opening.wallId, entries)
  }
  const walls = [...scene.walls].sort((a, b) => signOrder(a.wallId, b.wallId)).map((entry): Wall => {
    const startPoint = positions.get(entry.startVertexId)!
    const endPoint = positions.get(entry.endVertexId)!
    const [dx, dy] = minus2(endPoint, startPoint)
    const length = Math.hypot(dx, dy)
    const start = wallEnd(startPoint, [dx / length, dy / length], entry.thicknessMm / 2)
    const end = wallEnd(endPoint, [-dx / length, -dy / length], entry.thicknessMm / 2)
    for (const [id, endpoint] of [[entry.startVertexId, start], [entry.endVertexId, end]] as const) {
      const group = ends.get(id) ?? []
      group.push(endpoint)
      ends.set(id, group)
    }
    return { id: entry.wallId, start, end, length, height: entry.heightMm, openings: openings.get(entry.wallId) ?? [] }
  })
  for (const group of ends.values()) joinWallEnds(group)
  return walls
}

function wallCells(wall: Wall, heights: number[], cutOpenings: boolean): WallCell[] {
  const { start, end, length } = wall
  const normal = leftNormal(start.direction)
  const openings = cutOpenings ? wall.openings : []
  const stations = [...new Set([0, length, ...openings.flatMap(o => [o.startMm, o.endMm])])].sort((a, b) => a - b)
  const outermost = (side: JunctionSide): Vec2 => side.sideCuts?.at(-1) ?? side.point
  const sideAt = (point: Vec2, near: JunctionSide, far: JunctionSide): JunctionSide => {
    // The contract permits an opening exactly at the miter clearance.
    // Reuse that endpoint when the two calculations differ only by roundoff.
    for (const side of [near, far]) {
      const target = outermost(side)
      if (Math.hypot(...minus2(point, target)) <= SECTION_TOLERANCE_MM) return { point: target }
    }
    return { point }
  }
  const sections = stations.map((station): Section => {
    if (station === 0) return [start.capCenter ?? start.center, start.left, start.right]
    if (station === length) return [end.capCenter ?? end.center, end.right, end.left]
    const center = offset2(start.center, start.direction, station)
    return [center, sideAt(offset2(center, normal, start.halfWidth), start.left, end.right),
      sideAt(offset2(center, normal, -start.halfWidth), start.right, end.left)]
  })
  const cells: WallCell[] = []
  for (let index = 0; index + 1 < sections.length; index++) {
    const [a, leftA, rightA] = sections[index]
    const [b, leftB, rightB] = sections[index + 1]
    const openingBands = openings.filter(o => o.startMm <= stations[index] && stations[index + 1] <= o.endMm)
    const occupied = heights.slice(1).map((top, band) =>
      top <= wall.height && !openingBands.some(o => o.bottomMm <= heights[band] && top <= o.topMm))
    const previous = cells.at(-1)?.occupied
    if (previous) {
      for (let band = 1; band < occupied.length; band++) {
        if (previous[band - 1] !== previous[band] && previous[band - 1] === occupied[band] &&
            previous[band] === occupied[band - 1]) {
          throw new Error(`Wall ${wall.id} has a non-manifold opening at station ${stations[index]} mm, height ${heights[band]} mm`)
        }
      }
    }
    const validateSide = (aSide: JunctionSide, bSide: JunctionSide): boolean => {
      return dot2(minus2(outermost(bSide), outermost(aSide)), start.direction) >= 0
    }
    if (dot2(minus2(b, a), start.direction) <= 0 || !validateSide(leftA, leftB) || !validateSide(rightA, rightB)) {
      throw new Error(`Wall ${wall.id} has intersecting miter and section boundaries near ${pointKey(a)} mm`)
    }
    const left = [a, b, ...(leftB.split ? [leftB.split] : []), leftB.point,
      ...(leftB.sideCuts ?? []), ...(leftA.sideCuts ?? []).slice().reverse(),
      leftA.point, ...(leftA.split ? [leftA.split] : [])]
    const right = [b, a, ...(rightA.split ? [rightA.split] : []), rightA.point,
      ...(rightA.sideCuts ?? []), ...(rightB.sideCuts ?? []).slice().reverse(),
      rightB.point, ...(rightB.split ? [rightB.split] : [])]
    for (const polygon of [left, right]) {
      const distinct = polygon.filter((point, i) => pointKey(point) !== pointKey(polygon[(i + 1) % polygon.length]))
      cells.push({ wall, polygon: distinct, openingBands, occupied })
    }
  }
  return cells
}

function validateWallFootprints(cells: WallCell[]): void {
  const bounds = cells.map(({ polygon, wall }) => ({
    polygon, wall,
    minX: Math.min(...polygon.map(p => p[0])), maxX: Math.max(...polygon.map(p => p[0])),
    minY: Math.min(...polygon.map(p => p[1])), maxY: Math.max(...polygon.map(p => p[1]))
  })).sort((a, b) => a.minX - b.minX)
  const separates = (first: Vec2[], second: Vec2[]): boolean => first.some((point, index) => {
    const axis = leftNormal(minus2(first[(index + 1) % first.length], point))
    const length = Math.hypot(...axis)
    const project = (p: Vec2) => dot2(minus2(p, point), axis) / length
    const a = first.map(project)
    const b = second.map(project)
    return Math.min(Math.max(...a), Math.max(...b)) - Math.max(Math.min(...a), Math.min(...b)) <= SECTION_TOLERANCE_MM
  })
  for (const [index, a] of bounds.entries()) {
    for (let other = index + 1; other < bounds.length; other++) {
      const b = bounds[other]
      if (b.minX >= a.maxX - SECTION_TOLERANCE_MM) break
      if (a.wall === b.wall || Math.min(a.maxY, b.maxY) - Math.max(a.minY, b.minY) <= SECTION_TOLERANCE_MM) continue
      if (!separates(a.polygon, b.polygon) && !separates(b.polygon, a.polygon)) {
        throw new Error(`Wall footprints ${a.wall.id} and ${b.wall.id} overlap near ${Math.max(a.minX, b.minX)},${Math.max(a.minY, b.minY)} mm`)
      }
    }
  }
}

function triangle(result: SceneTriangle[], entityId: string, faceTag: FaceTag, a: Vec3, b: Vec3, c: Vec3): void {
  const u = b.map((value, axis) => value - a[axis])
  const v = c.map((value, axis) => value - a[axis])
  const area = Math.hypot(u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0])
  if (!Number.isFinite(area) || area === 0) throw new Error(`Entity ${entityId} produced an invalid ${faceTag} triangle`)
  result.push({ entityId, faceTag, verticesMm: [a, b, c] })
}

function atHeight([x, y]: Vec2, z: number): Vec3 {
  return [x, y, z]
}

function horizontalFace(result: SceneTriangle[], cell: WallCell, z: number, tag: FaceTag, up: boolean): void {
  const { polygon, wall } = cell
  // An interior fan preserves every boundary vertex, including collinear seam splits.
  const origin = polygon[0]
  const centroid = polygon.reduce((sum, point): Vec2 =>
    offset2(sum, minus2(point, origin), 1 / polygon.length), [...origin])
  const center = atHeight(centroid, z)
  for (let i = 0; i < polygon.length; i++) {
    const a = atHeight(polygon[i], z)
    const b = atHeight(polygon[(i + 1) % polygon.length], z)
    triangle(result, wall.id, tag, center, up ? a : b, up ? b : a)
  }
}

function wallSurfaces(cells: WallCell[], heights: number[], elevation: number): SceneTriangle[] {
  const result: SceneTriangle[] = []
  const edges = new Map<string, CellEdge[]>()
  for (const cell of cells) {
    for (let band = 0; band < heights.length; band++) {
      const below = cell.occupied[band - 1] ?? false
      const above = cell.occupied[band] ?? false
      if (below === above) continue
      const height = heights[band]
      const tag = cell.openingBands.some(o => (below ? o.bottomMm : o.topMm) === height)
        ? (below ? 'opening-sill' : 'opening-head') : (below ? 'wall-top' : 'wall-bottom')
      horizontalFace(result, cell, elevation + height, tag, below)
    }
    for (let i = 0; i < cell.polygon.length; i++) {
      const from = cell.polygon[i]
      const to = cell.polygon[(i + 1) % cell.polygon.length]
      const key = [pointKey(from), pointKey(to)].sort().join('/')
      const entries = edges.get(key) ?? []
      entries.push({ cell, from, to })
      edges.set(key, entries)
    }
  }
  for (const entries of edges.values()) {
    const [first, second] = entries
    if (entries.length > 2 || (second && pointKey(first.from) !== pointKey(second.to))) {
      throw new Error(`Overlapping wall boundaries near ${pointKey(first.from)} mm (${entries.map(e => e.cell.wall.id).join(', ')})`)
    }
    for (let band = 0; band + 1 < heights.length; band++) {
      const a = first.cell.occupied[band]
      const b = second?.cell.occupied[band] ?? false
      if (a === b) continue
      const { cell, from, to } = a ? first : second
      const tag = second
        ? first.cell.wall === second.cell.wall ? 'opening-jamb' : 'wall-end'
        : Math.abs(dot2(minus2(to, from), leftNormal(cell.wall.start.direction))) < 1e-7 ? 'wall-side' : 'wall-end'
      const z0 = elevation + heights[band]
      const z1 = elevation + heights[band + 1]
      const p = atHeight(from, z0)
      const q = atHeight(to, z0)
      const r = atHeight(to, z1)
      const s = atHeight(from, z1)
      triangle(result, cell.wall.id, tag, p, q, r)
      triangle(result, cell.wall.id, tag, p, r, s)
    }
  }
  return result
}

function boxTriangles(result: SceneTriangle[], id: string, tag: 'furniture' | 'slab',
  position: Vec3, size: Vec3, orientation: QuaternionXyzw): void {
  const [x, y, z] = quaternionAxes(orientation)
  const corners = Array.from({ length: 8 }, (_, index): Vec3 => {
    const u = size[0] * (index & 1 ? 0.5 : -0.5)
    const v = size[1] * (index & 2 ? 0.5 : -0.5)
    const w = size[2] * (index & 4 ? 0.5 : -0.5)
    return [
      position[0] + u * x[0] + v * y[0] + w * z[0],
      position[1] + u * x[1] + v * y[1] + w * z[1],
      position[2] + u * x[2] + v * y[2] + w * z[2]
    ]
  })
  for (const [a, b, c, d] of [[0, 2, 3, 1], [4, 5, 7, 6], [0, 1, 5, 4],
    [2, 6, 7, 3], [0, 4, 6, 2], [1, 3, 7, 5]]) {
    triangle(result, id, tag, corners[a], corners[b], corners[c])
    triangle(result, id, tag, corners[a], corners[c], corners[d])
  }
}

function addSlab(result: SceneTriangle[], scene: FloorplanSceneIR, cells: WallCell[]): void {
  if (!cells.length) return
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity
  for (const { polygon } of cells) {
    for (const [x, y] of polygon) {
      minX = Math.min(minX, x)
      minY = Math.min(minY, y)
      maxX = Math.max(maxX, x)
      maxY = Math.max(maxY, y)
    }
  }
  const entityIds = new Set([...scene.walls.map(w => w.wallId), ...scene.furnitureBoxes.map(b => b.furnitureId)])
  const slabBase = `slab-${scene.level.levelId}`
  let slabId = slabBase.slice(0, 128)
  for (let index = 1; entityIds.has(slabId); index++) {
    const suffix = `-${index}`
    slabId = slabBase.slice(0, 128 - suffix.length) + suffix
  }
  boxTriangles(result, slabId, 'slab',
    [minX + (maxX - minX) / 2, minY + (maxY - minY) / 2, scene.level.elevationMm - FLOOR_SLAB_THICKNESS_MM / 2],
    [maxX - minX, maxY - minY, FLOOR_SLAB_THICKNESS_MM], [0, 0, 0, 1])
}

function cutter(wall: Wall, opening: SceneOpening, elevation: number): BlenderEditableSpec['cutters'][number] {
  // Keep the opening's interior boundaries exact and overrun exterior faces by 1 mm for Blender.
  const start = opening.startMm === 0 ? -1 : opening.startMm
  const end = opening.endMm === wall.length ? wall.length + 1 : opening.endMm
  const bottom = opening.bottomMm === 0 ? -1 : opening.bottomMm
  const top = opening.topMm === wall.height ? wall.height + 1 : opening.topMm
  const center = offset2(wall.start.center, wall.start.direction, (start + end) / 2)
  const halfAngle = Math.atan2(wall.start.direction[1], wall.start.direction[0]) / 2
  return {
    entityId: opening.openingId, wallId: wall.id, kind: opening.kind,
    positionMm: [center[0], center[1], elevation + (bottom + top) / 2],
    sizeMm: [end - start, 2 * wall.start.halfWidth + 2, top - bottom],
    orientationXyzw: [0, 0, Math.sin(halfAngle), Math.cos(halfAngle)]
  }
}

export function compileFloorplanScene(scene: FloorplanSceneIR): CompiledSceneGeometry {
  validateFloorplanSceneIR(scene)
  const walls = buildWalls(scene)
  const wallIds = new Set(walls.map(wall => wall.id))
  const conflictingBox = scene.furnitureBoxes.find(box => wallIds.has(box.furnitureId))
  if (conflictingBox) throw new Error(`Wall and furniture must have distinct entity IDs: ${conflictingBox.furnitureId}`)
  const elevation = scene.level.elevationMm
  const uncut = walls.map(wall => wallCells(wall, [0, wall.height], false))
  const footprints = uncut.flat()
  validateWallFootprints(footprints)
  const heights = [...new Set([0, ...walls.flatMap(w => [w.height, ...w.openings.flatMap(o => [o.bottomMm, o.topMm])])])]
    .sort((a, b) => a - b)
  const cells = walls.flatMap(wall => wallCells(wall, heights, true))
  const triangles = wallSurfaces(cells, heights, elevation)
  addSlab(triangles, scene, footprints)
  for (const box of [...scene.furnitureBoxes].sort((a: FurnitureBox, b) => signOrder(a.furnitureId, b.furnitureId))) {
    boxTriangles(triangles, box.furnitureId, 'furniture', box.positionMm, box.sizeMm, box.orientationXyzw)
  }
  const blenderEditable: BlenderEditableSpec = {
    walls: walls.map((wall, index) => ({
      entityId: wall.id,
      triangles: wallSurfaces(uncut[index], [0, wall.height], elevation)
    })),
    cutters: walls.flatMap(wall => wall.openings.map(opening => cutter(wall, opening, elevation)))
  }
  const geometryHash = sha256(JSON.stringify([GEOMETRY_COMPILER_VERSION, triangles, blenderEditable]))
  return { compilerVersion: GEOMETRY_COMPILER_VERSION, coordinates: SCENE_COORDINATES, geometryHash, triangles, blenderEditable }
}

// Synchronous SHA-256 keeps the compiler usable in the renderer as well as Node.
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
const rotateRight = (word: number, bits: number) => (word >>> bits) | (word << (32 - bits))

function sha256(value: string): string {
  const input = new TextEncoder().encode(value)
  const padded = new Uint8Array(Math.ceil((input.length + 9) / 64) * 64)
  padded.set(input)
  padded[input.length] = 0x80
  const view = new DataView(padded.buffer)
  view.setBigUint64(padded.length - 8, BigInt(input.length) * 8n)
  const hash = new Uint32Array([0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
    0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19])
  const words = new Uint32Array(64)
  for (let offset = 0; offset < padded.length; offset += 64) {
    for (let i = 0; i < 16; i++) words[i] = view.getUint32(offset + 4 * i)
    for (let i = 16; i < 64; i++) {
      const a = words[i - 15]
      const b = words[i - 2]
      const s0 = rotateRight(a, 7) ^ rotateRight(a, 18) ^ (a >>> 3)
      const s1 = rotateRight(b, 17) ^ rotateRight(b, 19) ^ (b >>> 10)
      words[i] = words[i - 16] + s0 + words[i - 7] + s1
    }
    let [a, b, c, d, e, f, g, h] = hash
    for (let i = 0; i < 64; i++) {
      const s1 = rotateRight(e, 6) ^ rotateRight(e, 11) ^ rotateRight(e, 25)
      const choice = (e & f) ^ (~e & g)
      const first = h + s1 + choice + SHA_ROUND[i] + words[i]
      const s0 = rotateRight(a, 2) ^ rotateRight(a, 13) ^ rotateRight(a, 22)
      const majority = (a & b) ^ (a & c) ^ (b & c)
      h = g
      g = f
      f = e
      e = (d + first) >>> 0
      d = c
      c = b
      b = a
      a = (first + s0 + majority) >>> 0
    }
    for (const [i, word] of [a, b, c, d, e, f, g, h].entries()) hash[i] += word
  }
  return Array.from(hash, word => word.toString(16).padStart(8, '0')).join('')
}
