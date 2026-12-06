export const SCENE_SCHEMA_VERSION = 1

export type Vec2 = [number, number]
export type Vec3 = [number, number, number]
export type QuaternionXyzw = [number, number, number, number]
export type SourceToWorld = [a: number, b: number, c: number, d: number, e: number, f: number]
export type DxfUnit = 'unitless' | 'mm' | 'cm' | 'm' | 'inch' | 'foot'
export type PlanFormat = 'png' | 'jpeg' | 'webp' | 'dxf'

export interface BitmapPlanSource { kind: 'bitmap'; page: 0; width: number; height: number; orientation: 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 }
export interface DxfPlanSource { kind: 'dxf'; space: 'model'; units: DxfUnit }
export type CalibrationBasis =
  | { type: 'two-point'; sourcePoints: [Vec2, Vec2]; distanceMm: number }
  | { type: 'dxf-units'; units: Exclude<DxfUnit, 'unitless'> }
export type Calibration =
  | { revision: number; status: 'uncalibrated'; reason?: string }
  | { revision: number; status: 'confirmed'; sourceToWorld: SourceToWorld; basis: CalibrationBasis }

export interface PlanAsset { schemaVersion: 1; assetId: string; format: PlanFormat; sourceSha256: string; source: BitmapPlanSource | DxfPlanSource; calibration: Calibration }
export interface PlanAssetRef { projectId: string; assetId: string; calibrationRevision?: number }
export interface SceneRef { projectId: string; sceneId: string; sceneRevision: number }
export interface RenderBundleRef extends SceneRef { bundleId: string; cameraId: string; cameraRevision: number; allowHistorical?: boolean }
export type PortType = 'planAsset' | 'scene' | 'renderBundle'
export interface PortReference { planAsset: PlanAssetRef; scene: SceneRef; renderBundle: RenderBundleRef }

export interface WallProposal {
  schemaVersion: 1; proposalId: string; sourceAssetId: string; calibrationRevision: number; detectorVersion: string
  sourceSegment: [Vec2, Vec2]
  evidence: { kind: 'bitmap'; page: 0; region: { x: number; y: number; width: number; height: number } } | { kind: 'dxf'; space: 'model'; entityIds: string[] }
  confidence: 'low' | 'medium' | 'high'; status: 'pending' | 'accepted' | 'rejected'
}

export const SCENE_COORDINATES = { unit: 'mm', handedness: 'right', plane: 'XY', up: '+Z', origin: 'local' } as const
export interface SceneSource { assetId: string; calibrationRevision: number }
export interface SceneLevel { levelId: string; elevationMm: number }
export interface SceneVertex { vertexId: string; xMm: number; yMm: number }
export interface SceneWall { wallId: string; startVertexId: string; endVertexId: string; thicknessMm: number; heightMm: number }
export interface SceneOpening { openingId: string; wallId: string; kind: 'door' | 'window'; startMm: number; endMm: number; bottomMm: number; topMm: number }
export interface FurnitureBox { furnitureId: string; name: string; positionMm: Vec3; orientationXyzw: QuaternionXyzw; sizeMm: Vec3 }
export interface DerivedRoom { roomId: string; status: 'closed' | 'open' | 'unresolved'; outlineMm: Vec2[] }
export interface CameraSpec {
  cameraId: string; cameraRevision: number; positionMm: Vec3; orientationXyzw: QuaternionXyzw
  projection: 'perspective'; verticalFovDeg: number; nearMm: number; farMm: number
}
export interface FloorplanSceneIR {
  schemaVersion: 1; sceneId: string; revision: number; source: SceneSource; coordinates: typeof SCENE_COORDINATES
  level: SceneLevel; vertices: SceneVertex[]; walls: SceneWall[]; openings: SceneOpening[]
  furnitureBoxes: FurnitureBox[]; cameras: CameraSpec[]; rooms?: DerivedRoom[]
}

export type SceneOperation =
  | { type: 'putVertex'; vertex: SceneVertex } | { type: 'removeVertex'; vertexId: string }
  | { type: 'putWall'; wall: SceneWall } | { type: 'reverseWall'; wallId: string }
  | { type: 'splitWall'; wallId: string; vertexId: string; newWallId: string; atMm: number }
  | { type: 'removeWall'; wallId: string; openingPolicy?: 'remove' }
  | { type: 'putOpening'; opening: SceneOpening } | { type: 'removeOpening'; openingId: string }
  | { type: 'putFurnitureBox'; furnitureBox: FurnitureBox } | { type: 'removeFurnitureBox'; furnitureId: string }
  | { type: 'putCamera'; camera: CameraSpec } | { type: 'removeCamera'; cameraId: string }
  | { type: 'setSource'; source: SceneSource }
export interface ScenePatch { schemaVersion: 1; baseRevision: number; operations: SceneOperation[] }

export interface RenderProfile {
  profileId: string; version: string; width: number; height: number
  pixelAspectRatio: 1; imageOrigin: 'top-left'; pixelCenter: 'half-pixel'; occlusion: 'opaque-with-openings'
}
const CHANNEL_ENCODINGS = { rgb: 'srgb-png', depth: 'linear-mm-gray16-png', annotations: 'json', 'annotation-overlay': 'srgb-overlay-png' } as const
export type RenderChannelType = keyof typeof CHANNEL_ENCODINGS
export type RenderChannel = { [T in RenderChannelType]: { type: T; encoding: typeof CHANNEL_ENCODINGS[T]; width: number; height: number; assetId: string; sha256: string } }[RenderChannelType]
interface RenderSpec extends SceneRef { cameraId: string; cameraRevision: number; renderProfile: RenderProfile; compilerVersion: string; backend: { id: string; version: string } }
export interface RenderBundle extends RenderSpec { schemaVersion: 1; bundleId: string; channels: RenderChannel[]; annotationFailure?: string }
export interface RenderRequest extends RenderSpec { schemaVersion: 1; channels: RenderChannelType[] }
export interface RenderAnnotations {
  schemaVersion: 1; sceneId: string; sceneRevision: number; cameraId: string; cameraRevision: number
  annotations: Array<{ entityId: string; text: string; pixelCenter: Vec2 }>
}

export type ExportFormat = 'renderBundle' | 'blend' | 'glb'
export type ArtifactKind = ExportFormat | 'mesh'
export interface ExportSpec { request: RenderRequest; formats: ExportFormat[]; specHash: string }
interface ExportJobBase extends ExportSpec { schemaVersion: 1; jobId: string; sessionId: number }
export type ExportJob = ExportJobBase & (
  | { status: 'queued' | 'running' } | { status: 'succeeded'; manifestId: string }
  | { status: 'failed'; failure: { code: string; message: string } } | { status: 'cancelled'; reason?: string }
)
export interface ArtifactManifest extends ExportSpec {
  schemaVersion: 1; manifestId: string; jobId: string
  artifacts: Array<{ kind: ArtifactKind; assetId: string; sha256: string; sizeBytes: number }>
}

const EPSILON_MM = 1e-6
const PORT_TYPES = ['planAsset', 'scene', 'renderBundle'] as const
const DXF_UNITS = ['unitless', 'mm', 'cm', 'm', 'inch', 'foot'] as const
export const DXF_MM_PER_UNIT = { mm: 1, cm: 10, m: 1000, inch: 25.4, foot: 304.8 } as const
const EXPORT_FORMATS = ['renderBundle', 'blend', 'glb'] as const
const CHANNEL_TYPES = ['rgb', 'depth', 'annotations', 'annotation-overlay'] as const

function req(cond: unknown, path: string, reason: string): asserts cond { if (!cond) throw new Error(`${path}: ${reason}`) }
function obj(v: unknown, path: string): Record<string, unknown> { req(v !== null && typeof v === 'object' && !Array.isArray(v), path, 'expected an object'); return v as Record<string, unknown> }
function arr(v: unknown, path: string): unknown[] { req(Array.isArray(v), path, 'expected an array'); return v }
function reqStr(v: unknown, path: string): string { req(typeof v === 'string' && v.trim().length > 0, path, 'expected a non-empty string'); return v }
function reqId(v: unknown, path: string): string { const s = reqStr(v, path); req(/^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/.test(s), path, 'invalid identifier'); return s }
function reqDigest(v: unknown, path: string): void { req(typeof v === 'string' && /^[a-f0-9]{64}$/.test(v), path, 'expected a lowercase SHA-256 digest') }
function reqFinite(v: unknown, path: string): number { req(typeof v === 'number' && Number.isFinite(v), path, 'expected a finite number'); return v }
function reqPos(v: unknown, path: string): number { const n = reqFinite(v, path); req(n > 0, path, 'must be positive'); return n }
function reqInt(v: unknown, path: string, min = 0): number { const n = reqFinite(v, path); req(Number.isSafeInteger(n) && n >= min, path, `expected an integer >= ${min}`); return n }
function oneOf<T>(v: unknown, choices: readonly T[], path: string): T { req(choices.includes(v as T), path, `expected one of ${choices.join(', ')}`); return v as T }
function ver(v: Record<string, unknown>, path: string): void { req(v.schemaVersion === SCENE_SCHEMA_VERSION, `${path}.schemaVersion`, 'unsupported schema version') }
function tuple(v: unknown, size: number, path: string): number[] { const ns = arr(v, path); req(ns.length === size, path, `expected ${size} components`); return Array.from(ns, (c, i) => reqFinite(c, `${path}[${i}]`)) }
function quat(v: unknown, path: string): void { req(Math.abs(Math.hypot(...tuple(v, 4, path)) - 1) <= 1e-6, path, 'expected a unit quaternion in XYZW order') }
function checkArr<T>(v: unknown, path: string, check: (item: unknown, where: string) => T): T[] { return Array.from(arr(v, path), (item, i) => check(item, `${path}[${i}]`)) }
function unique<T>(vals: T[], key: (v: T) => string, path: string): Map<string, T> {
  const m = new Map<string, T>()
  for (const v of vals) { const k = key(v); req(!m.has(k), path, `duplicate ${k}`); m.set(k, v) }
  return m
}
function checkCoords(v: unknown, path: string): void {
  const sys = obj(v, path)
  for (const [k, exp] of Object.entries(SCENE_COORDINATES)) req(sys[k] === exp, `${path}.${k}`, `expected ${exp}`)
}

export function validateCalibration(value: unknown): Calibration {
  const r = 'Calibration', cal = obj(value, r)
  reqInt(cal.revision, `${r}.revision`)
  oneOf(cal.status, ['uncalibrated', 'confirmed'], `${r}.status`)
  if (cal.status === 'uncalibrated') { if (cal.reason !== undefined) reqStr(cal.reason, `${r}.reason`); return value as Calibration }

  const [a, b, c, d] = tuple(cal.sourceToWorld, 6, `${r}.sourceToWorld`)
  const hScale = Math.hypot(a, b), vScale = Math.hypot(c, d), det = a * d - b * c
  req(Number.isFinite(det) && Math.abs(det) > hScale * vScale * 1e-9, `${r}.sourceToWorld`, 'affine transform is singular')
  const basis = obj(cal.basis, `${r}.basis`)
  if (oneOf(basis.type, ['two-point', 'dxf-units'], `${r}.basis.type`) === 'two-point') {
    const pts = checkArr(basis.sourcePoints, `${r}.basis.sourcePoints`, (pt, p) => tuple(pt, 2, p))
    req(pts.length === 2, `${r}.basis.sourcePoints`, 'expected exactly two points')
    const dx = pts[1][0] - pts[0][0], dy = pts[1][1] - pts[0][1]
    const measured = Math.hypot(a * dx + c * dy, b * dx + d * dy), dist = reqPos(basis.distanceMm, `${r}.basis.distanceMm`)
    req(Math.abs(measured - dist) <= dist * 1e-6, `${r}.basis.distanceMm`, 'does not match the transformed reference points')
  } else {
    const exp = DXF_MM_PER_UNIT[oneOf(basis.units, ['mm', 'cm', 'm', 'inch', 'foot'] as const, `${r}.basis.units`)], tol = exp * 1e-6
    req(Math.abs(hScale - exp) <= tol && Math.abs(vScale - exp) <= tol && Math.abs(a * c + b * d) <= tol * exp,
      `${r}.sourceToWorld`, 'does not match the declared DXF unit scale')
  }
  return value as Calibration
}

export function validatePlanAsset(value: unknown): PlanAsset {
  const r = 'PlanAsset', asset = obj(value, r)
  ver(asset, r); reqId(asset.assetId, `${r}.assetId`); reqDigest(asset.sourceSha256, `${r}.sourceSha256`)
  const format = oneOf(asset.format, ['png', 'jpeg', 'webp', 'dxf'], `${r}.format`)
  const source = obj(asset.source, `${r}.source`), cal = validateCalibration(asset.calibration)
  if (format === 'dxf') {
    req(source.kind === 'dxf' && source.space === 'model', `${r}.source`, 'expected DXF model space')
    const units = oneOf(source.units, DXF_UNITS, `${r}.source.units`)
    if (cal.status === 'confirmed' && cal.basis.type === 'dxf-units') req(cal.basis.units === units, `${r}.calibration.basis`, 'DXF source units do not match')
  } else {
    req(source.kind === 'bitmap' && source.page === 0, `${r}.source`, 'expected the first bitmap page')
    const w = reqInt(source.width, `${r}.source.width`, 1), h = reqInt(source.height, `${r}.source.height`, 1)
    oneOf(source.orientation, [1, 2, 3, 4, 5, 6, 7, 8], `${r}.source.orientation`)
    if (cal.status === 'confirmed') {
      req(cal.basis.type === 'two-point', `${r}.calibration.basis`, 'expected bitmap reference points')
      for (const [x, y] of cal.basis.sourcePoints) req(x >= 0 && y >= 0 && x <= w && y <= h, `${r}.calibration.basis.sourcePoints`, 'reference point outside the decoded bitmap')
    }
  }
  return value as PlanAsset
}

export function validatePlanAssetRef(value: unknown): PlanAssetRef {
  const ref = obj(value, 'PlanAssetRef')
  reqId(ref.projectId, 'PlanAssetRef.projectId'); reqId(ref.assetId, 'PlanAssetRef.assetId')
  if (ref.calibrationRevision !== undefined) reqInt(ref.calibrationRevision, 'PlanAssetRef.calibrationRevision')
  return value as PlanAssetRef
}
const sceneRef = (v: Record<string, unknown>, p: string) => { reqId(v.projectId, `${p}.projectId`); reqId(v.sceneId, `${p}.sceneId`); reqInt(v.sceneRevision, `${p}.sceneRevision`) }
const cameraRef = (v: Record<string, unknown>, p: string) => { reqId(v.cameraId, `${p}.cameraId`); reqInt(v.cameraRevision, `${p}.cameraRevision`) }
export function validateSceneRef(value: unknown): SceneRef { sceneRef(obj(value, 'SceneRef'), 'SceneRef'); return value as SceneRef }
export function validateRenderBundleRef(value: unknown): RenderBundleRef {
  const ref = obj(value, 'RenderBundleRef')
  sceneRef(ref, 'RenderBundleRef'); cameraRef(ref, 'RenderBundleRef'); reqId(ref.bundleId, 'RenderBundleRef.bundleId')
  if (ref.allowHistorical !== undefined) req(typeof ref.allowHistorical === 'boolean', 'RenderBundleRef.allowHistorical', 'expected a boolean')
  return value as RenderBundleRef
}

export const validatePortType = (value: unknown): PortType => oneOf(value, PORT_TYPES, 'PortType')
export function validatePortConnection(output: unknown, input: unknown): void {
  const from = validatePortType(output), to = validatePortType(input)
  req(from === to, 'PortConnection', `cannot connect ${from} to ${to}`)
}
const PORT_VALIDATORS: { [T in PortType]: (v: unknown) => PortReference[T] } = {
  planAsset: validatePlanAssetRef, scene: validateSceneRef, renderBundle: validateRenderBundleRef
}
export function validatePortReference<T extends PortType>(type: T, value: unknown): PortReference[T] {
  validatePortType(type); return PORT_VALIDATORS[type](value)
}

export function validateWallProposal(value: unknown, plan?: PlanAsset): WallProposal {
  const r = 'WallProposal', p = obj(value, r)
  ver(p, r); reqId(p.proposalId, `${r}.proposalId`); reqId(p.sourceAssetId, `${r}.sourceAssetId`)
  reqInt(p.calibrationRevision, `${r}.calibrationRevision`); reqStr(p.detectorVersion, `${r}.detectorVersion`)
  const pts = checkArr(p.sourceSegment, `${r}.sourceSegment`, (pt, w) => tuple(pt, 2, w))
  req(pts.length === 2 && (pts[0][0] !== pts[1][0] || pts[0][1] !== pts[1][1]), `${r}.sourceSegment`, 'expected two distinct endpoints')
  const ev = obj(p.evidence, `${r}.evidence`)
  if (oneOf(ev.kind, ['bitmap', 'dxf'], `${r}.evidence.kind`) === 'bitmap') {
    req(ev.page === 0, `${r}.evidence.page`, 'expected first bitmap page')
    const reg = obj(ev.region, `${r}.evidence.region`)
    req(reqFinite(reg.x, 'region.x') >= 0 && reqFinite(reg.y, 'region.y') >= 0, 'region', 'origin outside bitmap')
    reqPos(reg.width, 'region.width'); reqPos(reg.height, 'region.height')
  } else {
    req(ev.space === 'model', `${r}.evidence.space`, 'expected DXF model space')
    const ids = checkArr(ev.entityIds, `${r}.evidence.entityIds`, reqStr)
    req(ids.length > 0 && new Set(ids).size === ids.length, `${r}.evidence.entityIds`, 'expected unique entity references')
  }
  oneOf(p.confidence, ['low', 'medium', 'high'], `${r}.confidence`)
  oneOf(p.status, ['pending', 'accepted', 'rejected'], `${r}.status`)
  if (plan) {
    req(p.sourceAssetId === plan.assetId && ev.kind === plan.source.kind, `${r}.sourceAssetId`, 'proposal belongs to a different plan source')
    req(p.calibrationRevision === plan.calibration.revision, `${r}.calibrationRevision`, 'proposal was produced for a different calibration revision')
  }
  return value as WallProposal
}

function sceneSource(v: unknown, p: string): void { const s = obj(v, p); reqId(s.assetId, `${p}.assetId`); reqInt(s.calibrationRevision, `${p}.calibrationRevision`) }
function vertex(v: unknown, p: string): SceneVertex { const e = obj(v, p); reqId(e.vertexId, `${p}.vertexId`); reqFinite(e.xMm, `${p}.xMm`); reqFinite(e.yMm, `${p}.yMm`); return v as SceneVertex }
function wall(v: unknown, p: string): SceneWall {
  const e = obj(v, p)
  reqId(e.wallId, `${p}.wallId`); reqId(e.startVertexId, `${p}.startVertexId`); reqId(e.endVertexId, `${p}.endVertexId`)
  reqPos(e.thicknessMm, `${p}.thicknessMm`); reqPos(e.heightMm, `${p}.heightMm`)
  return v as SceneWall
}
function opening(v: unknown, p: string): SceneOpening {
  const e = obj(v, p)
  reqId(e.openingId, `${p}.openingId`); reqId(e.wallId, `${p}.wallId`); oneOf(e.kind, ['door', 'window'], `${p}.kind`)
  const s = reqFinite(e.startMm, `${p}.startMm`), end = reqFinite(e.endMm, `${p}.endMm`)
  const b = reqFinite(e.bottomMm, `${p}.bottomMm`), t = reqFinite(e.topMm, `${p}.topMm`)
  req(s >= 0 && end - s > EPSILON_MM && b >= 0 && t - b > EPSILON_MM, p, 'expected positive opening dimensions and non-negative offsets')
  return v as SceneOpening
}
function furnitureBox(v: unknown, p: string): FurnitureBox {
  const b = obj(v, p)
  reqId(b.furnitureId, `${p}.furnitureId`); reqStr(b.name, `${p}.name`)
  tuple(b.positionMm, 3, `${p}.positionMm`); quat(b.orientationXyzw, `${p}.orientationXyzw`)
  req(tuple(b.sizeMm, 3, `${p}.sizeMm`).every((d) => d > 0), `${p}.sizeMm`, 'expected positive dimensions')
  return v as FurnitureBox
}
function camera(v: unknown, p: string): CameraSpec {
  const e = obj(v, p)
  cameraRef(e, p); tuple(e.positionMm, 3, `${p}.positionMm`); quat(e.orientationXyzw, `${p}.orientationXyzw`)
  req(e.projection === 'perspective', `${p}.projection`, 'expected a centered perspective projection')
  const fov = reqFinite(e.verticalFovDeg, `${p}.verticalFovDeg`), near = reqFinite(e.nearMm, `${p}.nearMm`), far = reqFinite(e.farMm, `${p}.farMm`)
  req(fov > 0 && fov < 180, `${p}.verticalFovDeg`, 'expected 0 < vertical FOV < 180')
  req(near >= 1 && far > near && far <= 65535, p, 'expected 1 mm <= near < far <= 65535 mm')
  return v as CameraSpec
}
export const validateCameraSpec = (value: unknown): CameraSpec => camera(value, 'CameraSpec')

function room(v: unknown, p: string): DerivedRoom {
  const e = obj(v, p); reqId(e.roomId, `${p}.roomId`)
  const status = oneOf(e.status, ['closed', 'open', 'unresolved'], `${p}.status`)
  const outline = checkArr(e.outlineMm, `${p}.outlineMm`, (pt, w) => tuple(pt, 2, w))
  req(status !== 'closed' || outline.length >= 3, `${p}.outlineMm`, 'closed room needs at least three points')
  return v as DerivedRoom
}

interface WallSegment { wall: SceneWall; start: SceneVertex; end: SceneVertex; ux: number; uy: number; length: number }
function segment(w: SceneWall, verts: Map<string, SceneVertex>): WallSegment {
  const start = verts.get(w.startVertexId), end = verts.get(w.endVertexId)
  req(start && end, `wall ${w.wallId}`, 'missing start or end vertex')
  const dx = end.xMm - start.xMm, dy = end.yMm - start.yMm, length = Math.hypot(dx, dy)
  req(Number.isFinite(length) && length > EPSILON_MM, `wall ${w.wallId}`, 'zero or invalid wall length')
  return { wall: w, start, end, length, ux: dx / length, uy: dy / length }
}
const along = (s: WallSegment, v: SceneVertex) => s.ux * (v.xMm - s.start.xMm) + s.uy * (v.yMm - s.start.yMm)
const side = (s: WallSegment, v: SceneVertex) => s.ux * (v.yMm - s.start.yMm) - s.uy * (v.xMm - s.start.xMm)
const overlaps = (a0: number, a1: number, b0: number, b1: number) => Math.min(a1, b1) - Math.max(a0, b0)
const insideSeg = (s: WallSegment, v: SceneVertex, sd: number) => {
  const off = along(s, v); return Math.abs(sd) <= EPSILON_MM && off >= -EPSILON_MM && off <= s.length + EPSILON_MM
}

function validateJunction(first: WallSegment, second: WallSegment): void {
  const [a, b, c, d] = [side(first, second.start), side(first, second.end), side(second, first.start), side(second, first.end)]
  const shared = first.start === second.start || first.start === second.end || first.end === second.start || first.end === second.end
  const label = `walls ${first.wall.wallId} and ${second.wall.wallId}`
  if ([a, b, c, d].every((dist) => Math.abs(dist) <= EPSILON_MM)) {
    const from = along(first, second.start), to = along(first, second.end)
    const ov = overlaps(0, first.length, Math.min(from, to), Math.max(from, to))
    req(ov <= EPSILON_MM, label, 'overlapping wall centrelines')
    req(ov < -EPSILON_MM || shared, label, 'touching walls must share a vertex')
    return
  }
  if (shared) return
  const crosses = ((a > EPSILON_MM && b < -EPSILON_MM) || (b > EPSILON_MM && a < -EPSILON_MM)) &&
    ((c > EPSILON_MM && d < -EPSILON_MM) || (d > EPSILON_MM && c < -EPSILON_MM))
  const touches = insideSeg(first, second.start, a) || insideSeg(first, second.end, b) || insideSeg(second, first.start, c) || insideSeg(second, first.end, d)
  req(!crosses && !touches, label, 'wall intersections require a shared endpoint vertex; split a T junction first')
}

function junctionClearance(seg: WallSegment, joining: WallSegment[]): number {
  let clearance = 0
  for (const other of joining) {
    if (seg === other) continue
    const sine = Math.abs(seg.ux * other.uy - seg.uy * other.ux)
    if (sine <= 1e-9) continue
    const cosine = Math.abs(seg.ux * other.ux + seg.uy * other.uy)
    clearance = Math.max(clearance, (other.wall.thicknessMm + cosine * seg.wall.thicknessMm) / (2 * sine))
  }
  return clearance
}

function miterSetbacksAtVertex(seg: WallSegment, v: SceneVertex, joining: WallSegment[]): { left: number; right: number } {
  const sgn = seg.start === v ? 1 : -1, dirSx = sgn * seg.ux, dirSy = sgn * seg.uy
  const leftNx = -seg.uy, leftNy = seg.ux, hS = seg.wall.thicknessMm / 2
  let left = 0, right = 0
  for (const other of joining) {
    if (other === seg) continue
    const oSgn = other.start === v ? 1 : -1, dirOx = oSgn * other.ux, dirOy = oSgn * other.uy
    const sine = Math.abs(dirSx * dirOy - dirSy * dirOx)
    if (sine <= 1e-9) continue
    const cosine = dirSx * dirOx + dirSy * dirOy, hO = other.wall.thicknessMm / 2, dist = (hO + hS * cosine) / sine
    if ((cosine < 0 && Math.abs(dist) > 4 * Math.max(hS, hO)) || dist <= 0) continue
    const sideDot = dirOx * leftNx + dirOy * leftNy
    if (sideDot > 0) left = Math.max(left, dist)
    else if (sideDot < 0) right = Math.max(right, dist)
  }
  return { left, right }
}

function validateTopology(scene: FloorplanSceneIR): void {
  const verts = unique(scene.vertices, (v) => v.vertexId, 'FloorplanSceneIR.vertices')
  const walls = unique(scene.walls.map((w) => segment(w, verts)), (s) => s.wall.wallId, 'FloorplanSceneIR.walls')
  unique(scene.openings, (o) => o.openingId, 'FloorplanSceneIR.openings')
  const attached = new Map<string, WallSegment[]>(), segs = [...walls.values()]
  for (const [idx, cur] of segs.entries()) {
    for (const vid of [cur.start.vertexId, cur.end.vertexId]) {
      const g = attached.get(vid) ?? []; g.push(cur); attached.set(vid, g)
    }
    for (let j = idx + 1; j < segs.length; j++) validateJunction(cur, segs[j])
  }
  for (const cur of segs) {
    const s = miterSetbacksAtVertex(cur, cur.start, attached.get(cur.start.vertexId) ?? [])
    const e = miterSetbacksAtVertex(cur, cur.end, attached.get(cur.end.vertexId) ?? [])
    req(s.left + e.left <= cur.length + EPSILON_MM && s.right + e.right <= cur.length + EPSILON_MM, `wall ${cur.wall.wallId}`, 'wall length is too short for corner miter geometry')
  }
  const byWall = new Map<string, SceneOpening[]>()
  for (const op of scene.openings) {
    const label = `opening ${op.openingId}`, host = walls.get(op.wallId)
    req(host, label, 'missing host wall')
    req(op.endMm <= host.length && op.topMm <= host.wall.heightMm, label, 'outside its host wall')
    const sc = junctionClearance(host, attached.get(host.start.vertexId) ?? [])
    const ec = junctionClearance(host, attached.get(host.end.vertexId) ?? [])
    req(op.startMm + EPSILON_MM >= sc && host.length - op.endMm + EPSILON_MM >= ec, label, 'overlaps a wall junction')
    const list = byWall.get(op.wallId) ?? []
    for (const o of list) req(overlaps(op.startMm, op.endMm, o.startMm, o.endMm) <= EPSILON_MM || overlaps(op.bottomMm, op.topMm, o.bottomMm, o.topMm) <= EPSILON_MM, label, `overlaps opening ${o.openingId}`)
    list.push(op); byWall.set(op.wallId, list)
  }
}

export function validateFloorplanSceneIR(value: unknown): FloorplanSceneIR {
  const r = 'FloorplanSceneIR', sc = obj(value, r)
  ver(sc, r); reqId(sc.sceneId, `${r}.sceneId`); reqInt(sc.revision, `${r}.revision`)
  sceneSource(sc.source, `${r}.source`); checkCoords(sc.coordinates, `${r}.coordinates`)
  const level = obj(sc.level, `${r}.level`)
  req(sc.levels === undefined, `${r}.levels`, 'only one level is supported')
  reqId(level.levelId, `${r}.level.levelId`); reqFinite(level.elevationMm, `${r}.level.elevationMm`)
  checkArr(sc.vertices, `${r}.vertices`, vertex); checkArr(sc.walls, `${r}.walls`, wall); checkArr(sc.openings, `${r}.openings`, opening)
  unique(checkArr(sc.furnitureBoxes, `${r}.furnitureBoxes`, furnitureBox), (b) => b.furnitureId, `${r}.furnitureBoxes`)
  unique(checkArr(sc.cameras, `${r}.cameras`, camera), (c) => c.cameraId, `${r}.cameras`)
  if (sc.rooms !== undefined) unique(checkArr(sc.rooms, `${r}.rooms`, room), (rm) => rm.roomId, `${r}.rooms`)
  validateTopology(value as FloorplanSceneIR)
  return value as FloorplanSceneIR
}

function operation(v: unknown, p: string): SceneOperation {
  const e = obj(v, p)
  switch (e.type) {
    case 'putVertex': vertex(e.vertex, `${p}.vertex`); break
    case 'removeVertex': reqId(e.vertexId, `${p}.vertexId`); break
    case 'putWall': wall(e.wall, `${p}.wall`); break
    case 'reverseWall': reqId(e.wallId, `${p}.wallId`); break
    case 'splitWall': reqId(e.wallId, `${p}.wallId`); reqId(e.vertexId, `${p}.vertexId`); reqId(e.newWallId, `${p}.newWallId`); reqPos(e.atMm, `${p}.atMm`); break
    case 'removeWall':
      reqId(e.wallId, `${p}.wallId`)
      if (e.openingPolicy !== undefined) req(e.openingPolicy === 'remove', `${p}.openingPolicy`, 'expected explicit remove policy')
      break
    case 'putOpening': opening(e.opening, `${p}.opening`); break
    case 'removeOpening': reqId(e.openingId, `${p}.openingId`); break
    case 'putFurnitureBox': furnitureBox(e.furnitureBox, `${p}.furnitureBox`); break
    case 'removeFurnitureBox': reqId(e.furnitureId, `${p}.furnitureId`); break
    case 'putCamera': camera(e.camera, `${p}.camera`); break
    case 'removeCamera': reqId(e.cameraId, `${p}.cameraId`); break
    case 'setSource': sceneSource(e.source, `${p}.source`); break
    default: throw new Error(`${p}.type: unsupported scene operation`)
  }
  return v as SceneOperation
}

export function validateScenePatch(value: unknown): ScenePatch {
  const r = 'ScenePatch', patch = obj(value, r)
  ver(patch, r); reqInt(patch.baseRevision, `${r}.baseRevision`)
  req(checkArr(patch.operations, `${r}.operations`, operation).length > 0, `${r}.operations`, 'empty patch')
  return value as ScenePatch
}

function putEntity<T, K extends keyof T>(entries: T[], key: K, entity: T): void {
  const idx = entries.findIndex((item) => item[key] === entity[key])
  if (idx === -1) entries.push(entity); else entries[idx] = entity
}
function removeEntity<T, K extends keyof T>(entries: T[], key: K, val: T[K]): void {
  const idx = entries.findIndex((item) => item[key] === val)
  req(idx !== -1, 'ScenePatch', `unknown ${String(key)} ${val}`)
  entries.splice(idx, 1)
}

function editWall(scene: FloorplanSceneIR, edit: Extract<SceneOperation, { type: 'reverseWall' | 'splitWall' }>): void {
  const host = scene.walls.find((w) => w.wallId === edit.wallId)
  req(host, 'ScenePatch', `unknown wall ${edit.wallId}`)
  const verts = new Map(scene.vertices.map((v) => [v.vertexId, v]))
  const orig = segment(host, verts), ops = scene.openings.filter((o) => o.wallId === host.wallId)
  if (edit.type === 'reverseWall') {
    host.startVertexId = orig.end.vertexId; host.endVertexId = orig.start.vertexId
    for (const op of ops) { const { startMm, endMm } = op; op.startMm = orig.length - endMm; op.endMm = orig.length - startMm }
    return
  }
  req(edit.atMm > EPSILON_MM && edit.atMm < orig.length - EPSILON_MM, 'ScenePatch.splitWall', 'split must be inside the wall')
  req(!scene.walls.some((w) => w.wallId === edit.newWallId), 'ScenePatch.splitWall', `wall ${edit.newWallId} already exists`)
  const splitV = { vertexId: edit.vertexId, xMm: orig.start.xMm + edit.atMm * orig.ux, yMm: orig.start.yMm + edit.atMm * orig.uy }
  const existing = verts.get(edit.vertexId)
  if (existing) req(Math.hypot(existing.xMm - splitV.xMm, existing.yMm - splitV.yMm) <= EPSILON_MM, 'ScenePatch.splitWall', 'existing vertex is not at the requested split position')
  else scene.vertices.push(splitV)
  verts.set(edit.vertexId, existing ?? splitV)
  const secondWall = { ...host, wallId: edit.newWallId, startVertexId: edit.vertexId }
  const firstLen = segment({ ...host, endVertexId: edit.vertexId }, verts).length
  const secondLen = segment(secondWall, verts).length
  for (const op of ops) {
    if (op.endMm <= firstLen + EPSILON_MM) { op.endMm = Math.min(op.endMm, firstLen); continue }
    req(op.startMm >= firstLen - EPSILON_MM, 'ScenePatch.splitWall', `split crosses opening ${op.openingId}`)
    op.wallId = edit.newWallId; op.startMm = Math.max(0, op.startMm - firstLen); op.endMm = Math.min(secondLen, op.endMm - firstLen)
  }
  scene.walls.push(secondWall); host.endVertexId = edit.vertexId
}

export function applyScenePatch(scene: FloorplanSceneIR, patch: ScenePatch): FloorplanSceneIR {
  validateFloorplanSceneIR(scene); validateScenePatch(patch)
  req(patch.baseRevision === scene.revision, 'ScenePatch.baseRevision', `expected revision ${scene.revision}`)
  const draft = structuredClone(scene), { operations } = structuredClone(patch)
  for (const edit of operations) {
    switch (edit.type) {
      case 'putVertex': putEntity(draft.vertices, 'vertexId', edit.vertex); delete draft.rooms; break
      case 'removeVertex': removeEntity(draft.vertices, 'vertexId', edit.vertexId); delete draft.rooms; break
      case 'putWall': {
        const prev = draft.walls.find((w) => w.wallId === edit.wall.wallId)
        if (prev && (prev.startVertexId !== edit.wall.startVertexId || prev.endVertexId !== edit.wall.endVertexId)) {
          req(!draft.openings.some((o) => o.wallId === prev.wallId), 'ScenePatch.putWall', 'wall with openings requires explicit reversal, splitting or opening relocation')
        }
        putEntity(draft.walls, 'wallId', edit.wall); delete draft.rooms; break
      }
      case 'reverseWall': case 'splitWall': editWall(draft, edit); delete draft.rooms; break
      case 'removeWall':
        req(edit.openingPolicy === 'remove' || !draft.openings.some((o) => o.wallId === edit.wallId), 'ScenePatch.removeWall', 'wall has openings; relocate them or explicitly remove them')
        removeEntity(draft.walls, 'wallId', edit.wallId)
        if (edit.openingPolicy === 'remove') draft.openings = draft.openings.filter((o) => o.wallId !== edit.wallId)
        delete draft.rooms; break
      case 'putOpening': putEntity(draft.openings, 'openingId', edit.opening); delete draft.rooms; break
      case 'removeOpening': removeEntity(draft.openings, 'openingId', edit.openingId); delete draft.rooms; break
      case 'putFurnitureBox': putEntity(draft.furnitureBoxes, 'furnitureId', edit.furnitureBox); break
      case 'removeFurnitureBox': removeEntity(draft.furnitureBoxes, 'furnitureId', edit.furnitureId); break
      case 'putCamera': {
        const prev = draft.cameras.find((c) => c.cameraId === edit.camera.cameraId) ?? scene.cameras.find((c) => c.cameraId === edit.camera.cameraId)
        req(!prev || edit.camera.cameraRevision > prev.cameraRevision, 'ScenePatch.putCamera', 'camera revision must increase')
        putEntity(draft.cameras, 'cameraId', edit.camera); break
      }
      case 'removeCamera': removeEntity(draft.cameras, 'cameraId', edit.cameraId); break
      case 'setSource': draft.source = edit.source; break
    }
  }
  draft.revision += 1
  return validateFloorplanSceneIR(draft)
}

export function validateRenderProfile(value: unknown): RenderProfile {
  const r = 'RenderProfile', p = obj(value, r)
  reqId(p.profileId, `${r}.profileId`); reqStr(p.version, `${r}.version`)
  const w = reqInt(p.width, `${r}.width`, 1), h = reqInt(p.height, `${r}.height`, 1)
  req(Number.isSafeInteger(w * h), r, 'pixel grid exceeds safe integer range')
  req(p.pixelAspectRatio === 1, `${r}.pixelAspectRatio`, 'expected square pixels')
  req(p.imageOrigin === 'top-left', `${r}.imageOrigin`, 'expected a top-left image origin')
  req(p.pixelCenter === 'half-pixel', `${r}.pixelCenter`, 'expected half-pixel centres')
  req(p.occlusion === 'opaque-with-openings', `${r}.occlusion`, 'expected opaque surfaces with open door/window cutouts')
  return value as RenderProfile
}

function renderSpec(v: Record<string, unknown>, p: string): RenderProfile {
  ver(v, p); sceneRef(v, p); cameraRef(v, p); reqStr(v.compilerVersion, `${p}.compilerVersion`)
  const b = obj(v.backend, `${p}.backend`); reqId(b.id, `${p}.backend.id`); reqStr(b.version, `${p}.backend.version`)
  return validateRenderProfile(v.renderProfile)
}

function renderChannel(v: unknown, p: string, profile: RenderProfile): RenderChannel {
  const ch = obj(v, p), type = oneOf(ch.type, CHANNEL_TYPES, `${p}.type`)
  req(ch.encoding === CHANNEL_ENCODINGS[type], `${p}.encoding`, `expected ${CHANNEL_ENCODINGS[type]}`)
  req(ch.width === profile.width && ch.height === profile.height, p, 'dimensions must match the render profile')
  reqId(ch.assetId, `${p}.assetId`); reqDigest(ch.sha256, `${p}.sha256`)
  return v as RenderChannel
}

export function validateRenderBundle(value: unknown): RenderBundle {
  const r = 'RenderBundle', b = obj(value, r), profile = renderSpec(b, r)
  reqId(b.bundleId, `${r}.bundleId`)
  const chs = checkArr(b.channels, `${r}.channels`, (c, p) => renderChannel(c, p, profile))
  unique(chs, (c) => c.type, `${r}.channels`); unique(chs, (c) => c.assetId, `${r}.channels.assetId`)
  if (b.annotationFailure !== undefined) {
    reqStr(b.annotationFailure, `${r}.annotationFailure`)
    req(!chs.some((c) => c.type === 'annotations' || c.type === 'annotation-overlay'), `${r}.annotationFailure`, 'annotation channels require successful annotation generation')
  }
  return value as RenderBundle
}

export function validateRenderRequest(value: unknown): RenderRequest {
  const r = 'RenderRequest', rq = obj(value, r)
  renderSpec(rq, r)
  const chs = checkArr(rq.channels, `${r}.channels`, (c, p) => oneOf(c, CHANNEL_TYPES, p))
  req(chs.length === new Set(chs).size, `${r}.channels`, 'duplicate channel type')
  return value as RenderRequest
}

export function validateRenderAnnotations(value: unknown): RenderAnnotations {
  const r = 'RenderAnnotations', doc = obj(value, r)
  ver(doc, r); reqId(doc.sceneId, `${r}.sceneId`); reqInt(doc.sceneRevision, `${r}.sceneRevision`); cameraRef(doc, r)
  const ids = checkArr(doc.annotations, `${r}.annotations`, (item, p) => {
    const a = obj(item, p); reqStr(a.text, `${p}.text`)
    req(tuple(a.pixelCenter, 2, `${p}.pixelCenter`).every((c) => Number.isSafeInteger(c - 0.5) && c >= 0.5), `${p}.pixelCenter`, 'expected a half-pixel image coordinate')
    return reqId(a.entityId, `${p}.entityId`)
  })
  req(new Set(ids).size === ids.length, `${r}.annotations`, 'duplicate entity anchor')
  return value as RenderAnnotations
}

function exportSpec(v: Record<string, unknown>, p: string): ExportFormat[] {
  ver(v, p); validateRenderRequest(v.request); reqDigest(v.specHash, `${p}.specHash`)
  const formats = checkArr(v.formats, `${p}.formats`, (f, w) => oneOf(f, EXPORT_FORMATS, w))
  req(formats.length > 0 && new Set(formats).size === formats.length, `${p}.formats`, 'expected unique export formats')
  return formats
}

export function validateExportJob(value: unknown): ExportJob {
  const r = 'ExportJob', job = obj(value, r)
  exportSpec(job, r); reqId(job.jobId, `${r}.jobId`); reqInt(job.sessionId, `${r}.sessionId`, 1)
  switch (oneOf(job.status, ['queued', 'running', 'succeeded', 'failed', 'cancelled'], `${r}.status`)) {
    case 'succeeded': reqId(job.manifestId, `${r}.manifestId`); break
    case 'failed': { const f = obj(job.failure, `${r}.failure`); reqId(f.code, `${r}.failure.code`); reqStr(f.message, `${r}.failure.message`); break }
    case 'cancelled': if (job.reason !== undefined) reqStr(job.reason, `${r}.reason`); break
  }
  return value as ExportJob
}

export function validateArtifactManifest(value: unknown): ArtifactManifest {
  const r = 'ArtifactManifest', m = obj(value, r), formats = exportSpec(m, r)
  reqId(m.manifestId, `${r}.manifestId`); reqId(m.jobId, `${r}.jobId`)
  const entries = checkArr(m.artifacts, `${r}.artifacts`, (item, p) => {
    const a = obj(item, p), kind = oneOf(a.kind, [...EXPORT_FORMATS, 'mesh'], `${p}.kind`)
    const assetId = reqId(a.assetId, `${p}.assetId`); reqDigest(a.sha256, `${p}.sha256`); reqInt(a.sizeBytes, `${p}.sizeBytes`, 1)
    return { kind, assetId }
  })
  unique(entries, (e) => e.assetId, `${r}.artifacts`)
  req(formats.every((f) => entries.some((e) => e.kind === f)), `${r}.artifacts`, 'requested format missing')
  return value as ArtifactManifest
}
