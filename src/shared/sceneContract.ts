export const SCENE_SCHEMA_VERSION = 1

export type Vec2 = [number, number]
export type Vec3 = [number, number, number]
export type QuaternionXyzw = [number, number, number, number]
/** Maps (x, y) to (a*x + c*y + e, b*x + d*y + f) in millimetres. */
export type SourceToWorld = [a: number, b: number, c: number, d: number, e: number, f: number]
export type DxfUnit = 'unitless' | 'mm' | 'cm' | 'm' | 'inch' | 'foot'
export type PlanFormat = 'png' | 'jpeg' | 'webp' | 'dxf'

export interface BitmapPlanSource {
  kind: 'bitmap'
  page: 0
  /** Decoded dimensions in the top-left pixel coordinate system, after EXIF orientation. */
  width: number
  height: number
  /** Original EXIF orientation. 1 also represents no orientation tag. */
  orientation: 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8
}

export interface DxfPlanSource {
  kind: 'dxf'
  space: 'model'
  units: DxfUnit
}

export type CalibrationBasis =
  | { type: 'two-point'; sourcePoints: [Vec2, Vec2]; distanceMm: number }
  | { type: 'dxf-units'; units: Exclude<DxfUnit, 'unitless'> }

export type Calibration =
  | { revision: number; status: 'uncalibrated'; reason?: string }
  | { revision: number; status: 'confirmed'; sourceToWorld: SourceToWorld; basis: CalibrationBasis }

export interface PlanAsset {
  schemaVersion: 1
  assetId: string
  format: PlanFormat
  sourceSha256: string
  source: BitmapPlanSource | DxfPlanSource
  calibration: Calibration
}

export interface PlanAssetRef {
  projectId: string
  assetId: string
  calibrationRevision?: number
}

export interface SceneRef {
  projectId: string
  sceneId: string
  sceneRevision: number
}

export interface RenderBundleRef extends SceneRef {
  bundleId: string
  cameraId: string
  cameraRevision: number
  /** Set only when the caller deliberately selects a superseded revision. */
  allowHistorical?: boolean
}

export type PortType = 'planAsset' | 'scene' | 'renderBundle'

export interface PortReference {
  planAsset: PlanAssetRef
  scene: SceneRef
  renderBundle: RenderBundleRef
}

export interface WallProposal {
  schemaVersion: 1
  proposalId: string
  sourceAssetId: string
  calibrationRevision: number
  detectorVersion: string
  sourceSegment: [Vec2, Vec2]
  evidence:
    | { kind: 'bitmap'; page: 0; region: { x: number; y: number; width: number; height: number } }
    | { kind: 'dxf'; space: 'model'; entityIds: string[] }
  confidence: 'low' | 'medium' | 'high'
  status: 'pending' | 'accepted' | 'rejected'
}

export const SCENE_COORDINATES = {
  unit: 'mm',
  handedness: 'right',
  plane: 'XY',
  up: '+Z',
  origin: 'local'
} as const

export interface SceneSource {
  assetId: string
  calibrationRevision: number
}

export interface SceneLevel {
  levelId: string
  elevationMm: number
}

export interface SceneVertex {
  vertexId: string
  xMm: number
  yMm: number
}

/** Directed centreline. Its endpoints are vertex IDs shared by every wall at a joint. */
export interface SceneWall {
  wallId: string
  startVertexId: string
  endVertexId: string
  thicknessMm: number
  heightMm: number
}

export interface SceneOpening {
  openingId: string
  wallId: string
  kind: 'door' | 'window'
  /** Distances along the wall from its start vertex. */
  startMm: number
  endMm: number
  /** Heights relative to the level elevation. */
  bottomMm: number
  topMm: number
}

export interface FurnitureBox {
  furnitureId: string
  name: string
  positionMm: Vec3
  orientationXyzw: QuaternionXyzw
  sizeMm: Vec3
}

export interface DerivedRoom {
  roomId: string
  status: 'closed' | 'open' | 'unresolved'
  outlineMm: Vec2[]
}

export interface CameraSpec {
  cameraId: string
  cameraRevision: number
  positionMm: Vec3
  /** Rotation from camera local space (-Z forward, +Y up) to scene space. */
  orientationXyzw: QuaternionXyzw
  projection: 'perspective'
  verticalFovDeg: number
  nearMm: number
  farMm: number
}

export interface FloorplanSceneIR {
  schemaVersion: 1
  sceneId: string
  revision: number
  source: SceneSource
  coordinates: typeof SCENE_COORDINATES
  level: SceneLevel
  vertices: SceneVertex[]
  walls: SceneWall[]
  openings: SceneOpening[]
  furnitureBoxes: FurnitureBox[]
  cameras: CameraSpec[]
  /** Derived from the wall graph and invalidated by changes to its boundaries. */
  rooms?: DerivedRoom[]
}

export type SceneOperation =
  | { type: 'putVertex'; vertex: SceneVertex }
  | { type: 'removeVertex'; vertexId: string }
  | { type: 'putWall'; wall: SceneWall }
  | { type: 'reverseWall'; wallId: string }
  | { type: 'splitWall'; wallId: string; vertexId: string; newWallId: string; atMm: number }
  | { type: 'removeWall'; wallId: string; openingPolicy?: 'remove' }
  | { type: 'putOpening'; opening: SceneOpening }
  | { type: 'removeOpening'; openingId: string }
  | { type: 'putFurnitureBox'; furnitureBox: FurnitureBox }
  | { type: 'removeFurnitureBox'; furnitureId: string }
  | { type: 'putCamera'; camera: CameraSpec }
  | { type: 'removeCamera'; cameraId: string }
  | { type: 'setSource'; source: SceneSource }

export interface ScenePatch {
  schemaVersion: 1
  baseRevision: number
  operations: SceneOperation[]
}

export interface MeshArtifact {
  schemaVersion: 1
  projectId: string
  sceneId: string
  sceneRevision: number
  assetId: string
  sha256: string
  geometryHash: string
  compilerVersion: string
  coordinates: typeof SCENE_COORDINATES
  components: Array<{ entityId: string; faceLabels: string[] }>
}

export interface RenderProfile {
  profileId: string
  version: string
  width: number
  height: number
  pixelAspectRatio: 1
  imageOrigin: 'top-left'
  pixelCenter: 'half-pixel'
  occlusion: 'opaque-with-openings'
}

const CHANNEL_ENCODINGS = {
  rgb: 'srgb-png',
  depth: 'linear-mm-gray16-png',
  annotations: 'json',
  'annotation-overlay': 'srgb-overlay-png'
} as const

export type RenderChannelType = keyof typeof CHANNEL_ENCODINGS

export type RenderChannel = {
  [Type in RenderChannelType]: {
    type: Type
    encoding: typeof CHANNEL_ENCODINGS[Type]
    width: number
    height: number
    assetId: string
    sha256: string
  }
}[RenderChannelType]

interface RenderSpec extends SceneRef {
  cameraId: string
  cameraRevision: number
  renderProfile: RenderProfile
  compilerVersion: string
  backend: { id: string; version: string }
}

export interface RenderBundle extends RenderSpec {
  schemaVersion: 1
  bundleId: string
  channels: RenderChannel[]
  annotationFailure?: string
}

export interface RenderRequest extends RenderSpec {
  schemaVersion: 1
  channels: RenderChannelType[]
}

export interface RenderAnnotations {
  schemaVersion: 1
  sceneId: string
  sceneRevision: number
  cameraId: string
  cameraRevision: number
  annotations: Array<{ entityId: string; text: string; pixelCenter: Vec2 }>
}

export type ExportFormat = 'renderBundle' | 'blend' | 'glb'
export type ArtifactKind = ExportFormat | 'mesh'

export interface ExportSpec {
  request: RenderRequest
  formats: ExportFormat[]
  /** SHA-256 over the canonical request and export parameters, including version identifiers. */
  specHash: string
}

interface ExportJobBase extends ExportSpec {
  schemaVersion: 1
  jobId: string
  sessionId: number
}

export type ExportJob = ExportJobBase & (
  | { status: 'queued' | 'running' }
  | { status: 'succeeded'; manifestId: string }
  | { status: 'failed'; failure: { code: string; message: string } }
  | { status: 'cancelled'; reason?: string }
)

export interface ArtifactManifest extends ExportSpec {
  schemaVersion: 1
  manifestId: string
  jobId: string
  artifacts: Array<{ kind: ArtifactKind; assetId: string; sha256: string; sizeBytes: number }>
}

const EPSILON_MM = 1e-6
const PORT_TYPES = ['planAsset', 'scene', 'renderBundle'] as const
const DXF_UNITS = ['unitless', 'mm', 'cm', 'm', 'inch', 'foot'] as const
export const DXF_MM_PER_UNIT = { mm: 1, cm: 10, m: 1000, inch: 25.4, foot: 304.8 } as const
const EXPORT_FORMATS = ['renderBundle', 'blend', 'glb'] as const

function requireValue(condition: unknown, path: string, reason: string): asserts condition {
  if (!condition) throw new Error(`${path}: ${reason}`)
}

function object(value: unknown, path: string): Record<string, unknown> {
  requireValue(value !== null && typeof value === 'object' && !Array.isArray(value), path, 'expected an object')
  return value as Record<string, unknown>
}

function array(value: unknown, path: string): unknown[] {
  requireValue(Array.isArray(value), path, 'expected an array')
  return value
}

function string(value: unknown, path: string): string {
  requireValue(typeof value === 'string' && value.trim().length > 0, path, 'expected a non-empty string')
  return value
}

function id(value: unknown, path: string): string {
  const identifier = string(value, path)
  requireValue(/^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/.test(identifier), path, 'invalid identifier')
  return identifier
}

function digest(value: unknown, path: string): void {
  requireValue(typeof value === 'string' && /^[a-f0-9]{64}$/.test(value), path, 'expected a lowercase SHA-256 digest')
}

function finite(value: unknown, path: string): number {
  requireValue(typeof value === 'number' && Number.isFinite(value), path, 'expected a finite number')
  return value
}

function positive(value: unknown, path: string): number {
  const number = finite(value, path)
  requireValue(number > 0, path, 'must be positive')
  return number
}

function integer(value: unknown, path: string, minimum = 0): number {
  const number = finite(value, path)
  requireValue(Number.isSafeInteger(number) && number >= minimum, path, `expected an integer >= ${minimum}`)
  return number
}

function oneOf<T>(value: unknown, choices: readonly T[], path: string): T {
  requireValue(choices.includes(value as T), path, `expected one of ${choices.join(', ')}`)
  return value as T
}

function version(value: Record<string, unknown>, path: string): void {
  requireValue(value.schemaVersion === SCENE_SCHEMA_VERSION, `${path}.schemaVersion`, 'unsupported schema version')
}

function tuple(value: unknown, size: number, path: string): number[] {
  const numbers = array(value, path)
  requireValue(numbers.length === size, path, `expected ${size} components`)
  return Array.from(numbers, (component, index) => finite(component, `${path}[${index}]`))
}

function quaternion(value: unknown, path: string): void {
  const components = tuple(value, 4, path)
  requireValue(Math.abs(Math.hypot(...components) - 1) <= 1e-6, path, 'expected a unit quaternion in XYZW order')
}

function checkedArray<T>(value: unknown, path: string, check: (item: unknown, where: string) => T): T[] {
  return Array.from(array(value, path), (item, index) => check(item, `${path}[${index}]`))
}

function unique<T>(values: T[], key: (value: T) => string, path: string): Map<string, T> {
  const result = new Map<string, T>()
  for (const value of values) {
    const name = key(value)
    requireValue(!result.has(name), path, `duplicate ${name}`)
    result.set(name, value)
  }
  return result
}

function coordinates(value: unknown, path: string): void {
  const system = object(value, path)
  for (const [key, expected] of Object.entries(SCENE_COORDINATES)) {
    requireValue(system[key] === expected, `${path}.${key}`, `expected ${expected}`)
  }
}

export function validateCalibration(value: unknown): Calibration {
  const root = 'Calibration'
  const calibration = object(value, root)
  integer(calibration.revision, `${root}.revision`)
  oneOf(calibration.status, ['uncalibrated', 'confirmed'], `${root}.status`)
  if (calibration.status === 'uncalibrated') {
    if (calibration.reason !== undefined) string(calibration.reason, `${root}.reason`)
    return value as Calibration
  }

  const [a, b, c, d] = tuple(calibration.sourceToWorld, 6, `${root}.sourceToWorld`)
  const horizontalScale = Math.hypot(a, b)
  const verticalScale = Math.hypot(c, d)
  const determinant = a * d - b * c
  requireValue(Number.isFinite(determinant) && Math.abs(determinant) > horizontalScale * verticalScale * 1e-9,
    `${root}.sourceToWorld`, 'affine transform is singular')
  const basis = object(calibration.basis, `${root}.basis`)
  const basisType = oneOf(basis.type, ['two-point', 'dxf-units'], `${root}.basis.type`)
  if (basisType === 'two-point') {
    const points = checkedArray(basis.sourcePoints, `${root}.basis.sourcePoints`, (point, path) => tuple(point, 2, path))
    requireValue(points.length === 2, `${root}.basis.sourcePoints`, 'expected exactly two points')
    const [first, second] = points
    const dx = second[0] - first[0]
    const dy = second[1] - first[1]
    const measured = Math.hypot(a * dx + c * dy, b * dx + d * dy)
    const distance = positive(basis.distanceMm, `${root}.basis.distanceMm`)
    requireValue(Math.abs(measured - distance) <= distance * 1e-6,
      `${root}.basis.distanceMm`, 'does not match the transformed reference points')
  } else {
    const unit = oneOf(basis.units, ['mm', 'cm', 'm', 'inch', 'foot'] as const, `${root}.basis.units`)
    const expectedScale = DXF_MM_PER_UNIT[unit]
    const tolerance = expectedScale * 1e-6
    requireValue(Math.abs(horizontalScale - expectedScale) <= tolerance && Math.abs(verticalScale - expectedScale) <= tolerance
      && Math.abs(a * c + b * d) <= tolerance * expectedScale,
    `${root}.sourceToWorld`, 'does not match the declared DXF unit scale')
  }
  return value as Calibration
}

export function validatePlanAsset(value: unknown): PlanAsset {
  const root = 'PlanAsset'
  const asset = object(value, root)
  version(asset, root)
  id(asset.assetId, `${root}.assetId`)
  digest(asset.sourceSha256, `${root}.sourceSha256`)
  const format = oneOf(asset.format, ['png', 'jpeg', 'webp', 'dxf'], `${root}.format`)
  const source = object(asset.source, `${root}.source`)
  const calibration = validateCalibration(asset.calibration)
  if (format === 'dxf') {
    requireValue(source.kind === 'dxf' && source.space === 'model', `${root}.source`, 'expected DXF model space')
    const units = oneOf(source.units, DXF_UNITS, `${root}.source.units`)
    if (calibration.status === 'confirmed' && calibration.basis.type === 'dxf-units') {
      requireValue(calibration.basis.units === units, `${root}.calibration.basis`, 'DXF source units do not match')
    }
  } else {
    requireValue(source.kind === 'bitmap' && source.page === 0, `${root}.source`, 'expected the first bitmap page')
    const width = integer(source.width, `${root}.source.width`, 1)
    const height = integer(source.height, `${root}.source.height`, 1)
    oneOf(source.orientation, [1, 2, 3, 4, 5, 6, 7, 8], `${root}.source.orientation`)
    if (calibration.status === 'confirmed') {
      requireValue(calibration.basis.type === 'two-point', `${root}.calibration.basis`, 'expected bitmap reference points')
      for (const [x, y] of calibration.basis.sourcePoints) {
        requireValue(x >= 0 && y >= 0 && x <= width && y <= height,
          `${root}.calibration.basis.sourcePoints`, 'reference point outside the decoded bitmap')
      }
    }
  }
  return value as PlanAsset
}

export function validatePlanAssetRef(value: unknown): PlanAssetRef {
  const ref = object(value, 'PlanAssetRef')
  id(ref.projectId, 'PlanAssetRef.projectId')
  id(ref.assetId, 'PlanAssetRef.assetId')
  if (ref.calibrationRevision !== undefined) integer(ref.calibrationRevision, 'PlanAssetRef.calibrationRevision')
  return value as PlanAssetRef
}

function sceneRef(value: Record<string, unknown>, path: string): void {
  id(value.projectId, `${path}.projectId`)
  id(value.sceneId, `${path}.sceneId`)
  integer(value.sceneRevision, `${path}.sceneRevision`)
}

export function validateSceneRef(value: unknown): SceneRef {
  sceneRef(object(value, 'SceneRef'), 'SceneRef')
  return value as SceneRef
}

function cameraRef(value: Record<string, unknown>, path: string): void {
  id(value.cameraId, `${path}.cameraId`)
  integer(value.cameraRevision, `${path}.cameraRevision`)
}

export function validateRenderBundleRef(value: unknown): RenderBundleRef {
  const ref = object(value, 'RenderBundleRef')
  sceneRef(ref, 'RenderBundleRef')
  cameraRef(ref, 'RenderBundleRef')
  id(ref.bundleId, 'RenderBundleRef.bundleId')
  if (ref.allowHistorical !== undefined) {
    requireValue(typeof ref.allowHistorical === 'boolean', 'RenderBundleRef.allowHistorical', 'expected a boolean')
  }
  return value as RenderBundleRef
}

export function validatePortType(value: unknown): PortType {
  return oneOf(value, PORT_TYPES, 'PortType')
}

export function canConnectPorts(output: unknown, input: unknown): boolean {
  return output === input && PORT_TYPES.includes(output as PortType)
}

export function validatePortConnection(output: unknown, input: unknown): void {
  const from = validatePortType(output)
  const to = validatePortType(input)
  requireValue(from === to, 'PortConnection', `cannot connect ${from} to ${to}`)
}

const PORT_REFERENCE_VALIDATORS: { [Type in PortType]: (value: unknown) => PortReference[Type] } = {
  planAsset: validatePlanAssetRef,
  scene: validateSceneRef,
  renderBundle: validateRenderBundleRef
}

export function validatePortReference<Type extends PortType>(type: Type, value: unknown): PortReference[Type] {
  validatePortType(type)
  return PORT_REFERENCE_VALIDATORS[type](value)
}

export function validateWallProposal(value: unknown, plan?: PlanAsset): WallProposal {
  const root = 'WallProposal'
  const proposal = object(value, root)
  version(proposal, root)
  id(proposal.proposalId, `${root}.proposalId`)
  id(proposal.sourceAssetId, `${root}.sourceAssetId`)
  integer(proposal.calibrationRevision, `${root}.calibrationRevision`)
  string(proposal.detectorVersion, `${root}.detectorVersion`)
  const points = checkedArray(proposal.sourceSegment, `${root}.sourceSegment`, (point, path) => tuple(point, 2, path))
  requireValue(points.length === 2 && (points[0][0] !== points[1][0] || points[0][1] !== points[1][1]),
    `${root}.sourceSegment`, 'expected two distinct endpoints')
  const evidence = object(proposal.evidence, `${root}.evidence`)
  if (oneOf(evidence.kind, ['bitmap', 'dxf'], `${root}.evidence.kind`) === 'bitmap') {
    requireValue(evidence.page === 0, `${root}.evidence.page`, 'expected first bitmap page')
    const region = object(evidence.region, `${root}.evidence.region`)
    requireValue(finite(region.x, 'region.x') >= 0 && finite(region.y, 'region.y') >= 0, 'region', 'origin outside bitmap')
    positive(region.width, 'region.width')
    positive(region.height, 'region.height')
  } else {
    requireValue(evidence.space === 'model', `${root}.evidence.space`, 'expected DXF model space')
    const entities = checkedArray(evidence.entityIds, `${root}.evidence.entityIds`, string)
    requireValue(entities.length > 0 && new Set(entities).size === entities.length,
      `${root}.evidence.entityIds`, 'expected unique entity references')
  }
  oneOf(proposal.confidence, ['low', 'medium', 'high'], `${root}.confidence`)
  oneOf(proposal.status, ['pending', 'accepted', 'rejected'], `${root}.status`)
  if (plan) {
    requireValue(proposal.sourceAssetId === plan.assetId && evidence.kind === plan.source.kind,
      `${root}.sourceAssetId`, 'proposal belongs to a different plan source')
    requireValue(proposal.calibrationRevision === plan.calibration.revision,
      `${root}.calibrationRevision`, 'proposal was produced for a different calibration revision')
  }
  return value as WallProposal
}

function sceneSource(value: unknown, path: string): void {
  const source = object(value, path)
  id(source.assetId, `${path}.assetId`)
  integer(source.calibrationRevision, `${path}.calibrationRevision`)
}

function vertex(value: unknown, path: string): SceneVertex {
  const entry = object(value, path)
  id(entry.vertexId, `${path}.vertexId`)
  finite(entry.xMm, `${path}.xMm`)
  finite(entry.yMm, `${path}.yMm`)
  return value as SceneVertex
}

function wall(value: unknown, path: string): SceneWall {
  const entry = object(value, path)
  id(entry.wallId, `${path}.wallId`)
  id(entry.startVertexId, `${path}.startVertexId`)
  id(entry.endVertexId, `${path}.endVertexId`)
  positive(entry.thicknessMm, `${path}.thicknessMm`)
  positive(entry.heightMm, `${path}.heightMm`)
  return value as SceneWall
}

function opening(value: unknown, path: string): SceneOpening {
  const entry = object(value, path)
  id(entry.openingId, `${path}.openingId`)
  id(entry.wallId, `${path}.wallId`)
  oneOf(entry.kind, ['door', 'window'], `${path}.kind`)
  const start = finite(entry.startMm, `${path}.startMm`)
  const end = finite(entry.endMm, `${path}.endMm`)
  const bottom = finite(entry.bottomMm, `${path}.bottomMm`)
  const top = finite(entry.topMm, `${path}.topMm`)
  requireValue(start >= 0 && end - start > EPSILON_MM && bottom >= 0 && top - bottom > EPSILON_MM,
    path, 'expected positive opening dimensions and non-negative offsets')
  return value as SceneOpening
}

function furnitureBox(value: unknown, path: string): FurnitureBox {
  const box = object(value, path)
  id(box.furnitureId, `${path}.furnitureId`)
  string(box.name, `${path}.name`)
  tuple(box.positionMm, 3, `${path}.positionMm`)
  quaternion(box.orientationXyzw, `${path}.orientationXyzw`)
  requireValue(tuple(box.sizeMm, 3, `${path}.sizeMm`).every((dimension) => dimension > 0),
    `${path}.sizeMm`, 'expected positive dimensions')
  return value as FurnitureBox
}

function camera(value: unknown, path: string): CameraSpec {
  const entry = object(value, path)
  cameraRef(entry, path)
  tuple(entry.positionMm, 3, `${path}.positionMm`)
  quaternion(entry.orientationXyzw, `${path}.orientationXyzw`)
  requireValue(entry.projection === 'perspective', `${path}.projection`, 'expected a centered perspective projection')
  const fov = finite(entry.verticalFovDeg, `${path}.verticalFovDeg`)
  const near = finite(entry.nearMm, `${path}.nearMm`)
  const far = finite(entry.farMm, `${path}.farMm`)
  requireValue(fov > 0 && fov < 180, `${path}.verticalFovDeg`, 'expected 0 < vertical FOV < 180')
  requireValue(near >= 1 && far > near && far <= 65535, path, 'expected 1 mm <= near < far <= 65535 mm')
  return value as CameraSpec
}

export function validateCameraSpec(value: unknown): CameraSpec {
  return camera(value, 'CameraSpec')
}

function room(value: unknown, path: string): DerivedRoom {
  const entry = object(value, path)
  id(entry.roomId, `${path}.roomId`)
  const status = oneOf(entry.status, ['closed', 'open', 'unresolved'], `${path}.status`)
  const outline = checkedArray(entry.outlineMm, `${path}.outlineMm`, (point, where) => tuple(point, 2, where))
  requireValue(status !== 'closed' || outline.length >= 3, `${path}.outlineMm`, 'closed room needs at least three points')
  return value as DerivedRoom
}

interface WallSegment {
  wall: SceneWall
  start: SceneVertex
  end: SceneVertex
  ux: number
  uy: number
  length: number
}

function segment(wall: SceneWall, vertices: Map<string, SceneVertex>): WallSegment {
  const start = vertices.get(wall.startVertexId)
  const end = vertices.get(wall.endVertexId)
  requireValue(start && end, `wall ${wall.wallId}`, 'missing start or end vertex')
  const dx = end.xMm - start.xMm
  const dy = end.yMm - start.yMm
  const length = Math.hypot(dx, dy)
  requireValue(Number.isFinite(length) && length > EPSILON_MM, `wall ${wall.wallId}`, 'zero or invalid wall length')
  return { wall, start, end, length, ux: dx / length, uy: dy / length }
}

function along(segment: WallSegment, vertex: SceneVertex): number {
  return segment.ux * (vertex.xMm - segment.start.xMm) + segment.uy * (vertex.yMm - segment.start.yMm)
}

function side(segment: WallSegment, vertex: SceneVertex): number {
  return segment.ux * (vertex.yMm - segment.start.yMm) - segment.uy * (vertex.xMm - segment.start.xMm)
}

function overlaps(minA: number, maxA: number, minB: number, maxB: number): number {
  return Math.min(maxA, maxB) - Math.max(minA, minB)
}

function insideSegment(segment: WallSegment, vertex: SceneVertex, signedDistance: number): boolean {
  const offset = along(segment, vertex)
  return Math.abs(signedDistance) <= EPSILON_MM && offset >= -EPSILON_MM && offset <= segment.length + EPSILON_MM
}

function validateJunction(first: WallSegment, second: WallSegment): void {
  const [a, b, c, d] = [
    side(first, second.start), side(first, second.end),
    side(second, first.start), side(second, first.end)
  ]
  const shared = first.start === second.start || first.start === second.end
    || first.end === second.start || first.end === second.end
  const label = `walls ${first.wall.wallId} and ${second.wall.wallId}`

  if ([a, b, c, d].every((distance) => Math.abs(distance) <= EPSILON_MM)) {
    const from = along(first, second.start)
    const to = along(first, second.end)
    const overlap = overlaps(0, first.length, Math.min(from, to), Math.max(from, to))
    requireValue(overlap <= EPSILON_MM, label, 'overlapping wall centrelines')
    requireValue(overlap < -EPSILON_MM || shared, label, 'touching walls must share a vertex')
    return
  }

  if (shared) return
  const crosses = ((a > EPSILON_MM && b < -EPSILON_MM) || (b > EPSILON_MM && a < -EPSILON_MM))
    && ((c > EPSILON_MM && d < -EPSILON_MM) || (d > EPSILON_MM && c < -EPSILON_MM))
  const touches = insideSegment(first, second.start, a) || insideSegment(first, second.end, b)
    || insideSegment(second, first.start, c) || insideSegment(second, first.end, d)
  requireValue(!crosses && !touches, label, 'wall intersections require a shared endpoint vertex; split a T junction first')
}

function junctionClearance(segment: WallSegment, joining: WallSegment[]): number {
  let clearance = 0
  for (const other of joining) {
    if (segment === other) continue
    const sine = Math.abs(segment.ux * other.uy - segment.uy * other.ux)
    if (sine <= 1e-9) continue
    const cosine = Math.abs(segment.ux * other.ux + segment.uy * other.uy)
    // Use the intersection of the two wall strips to keep an opening clear of a corner.
    const distance = (other.wall.thicknessMm + cosine * segment.wall.thicknessMm) / (2 * sine)
    clearance = Math.max(clearance, distance)
  }
  return clearance
}

function miterSetbacksAtVertex(
  segment: WallSegment,
  vertex: SceneVertex,
  joining: WallSegment[]
): { left: number; right: number } {
  const fromStart = segment.start === vertex
  const dirSx = fromStart ? segment.ux : -segment.ux
  const dirSy = fromStart ? segment.uy : -segment.uy
  // Left normal relative to segment's canonical start->end direction.
  const leftNx = -segment.uy
  const leftNy = segment.ux
  const hS = segment.wall.thicknessMm / 2
  let left = 0
  let right = 0
  for (const other of joining) {
    if (other === segment) continue
    const otherFromStart = other.start === vertex
    const dirOx = otherFromStart ? other.ux : -other.ux
    const dirOy = otherFromStart ? other.uy : -other.uy
    const sine = Math.abs(dirSx * dirOy - dirSy * dirOx)
    if (sine <= 1e-9) continue
    const cosine = dirSx * dirOx + dirSy * dirOy
    const hO = other.wall.thicknessMm / 2
    const distance = (hO + hS * cosine) / sine
    if (cosine < 0 && Math.abs(distance) > 4 * Math.max(hS, hO)) continue
    if (distance <= 0) continue
    const sideDot = dirOx * leftNx + dirOy * leftNy
    if (sideDot > 0) left = Math.max(left, distance)
    else if (sideDot < 0) right = Math.max(right, distance)
  }
  return { left, right }
}

function validateTopology(scene: FloorplanSceneIR): void {
  const vertices = unique(scene.vertices, (value) => value.vertexId, 'FloorplanSceneIR.vertices')
  const walls = unique(scene.walls.map((entry) => segment(entry, vertices)),
    (value) => value.wall.wallId, 'FloorplanSceneIR.walls')
  unique(scene.openings, (value) => value.openingId, 'FloorplanSceneIR.openings')
  const attached = new Map<string, WallSegment[]>()
  const segments = Array.from(walls.values())
  for (const [index, current] of segments.entries()) {
    for (const vertexId of [current.start.vertexId, current.end.vertexId]) {
      const group = attached.get(vertexId) ?? []
      group.push(current)
      attached.set(vertexId, group)
    }
    for (let other = index + 1; other < segments.length; other++) {
      validateJunction(current, segments[other])
    }
  }

  for (const current of segments) {
    const startSetback = miterSetbacksAtVertex(current, current.start, attached.get(current.start.vertexId) ?? [])
    const endSetback = miterSetbacksAtVertex(current, current.end, attached.get(current.end.vertexId) ?? [])
    requireValue(
      startSetback.left + endSetback.left <= current.length + EPSILON_MM &&
        startSetback.right + endSetback.right <= current.length + EPSILON_MM,
      `wall ${current.wall.wallId}`,
      'wall length is too short for corner miter geometry'
    )
  }

  const byWall = new Map<string, SceneOpening[]>()
  for (const current of scene.openings) {
    const label = `opening ${current.openingId}`
    const host = walls.get(current.wallId)
    requireValue(host, label, 'missing host wall')
    requireValue(current.endMm <= host.length && current.topMm <= host.wall.heightMm, label, 'outside its host wall')
    const startClearance = junctionClearance(host, attached.get(host.start.vertexId) ?? [])
    const endClearance = junctionClearance(host, attached.get(host.end.vertexId) ?? [])
    requireValue(current.startMm + EPSILON_MM >= startClearance
      && host.length - current.endMm + EPSILON_MM >= endClearance, label, 'overlaps a wall junction')
    const openings = byWall.get(current.wallId) ?? []
    for (const other of openings) {
      requireValue(overlaps(current.startMm, current.endMm, other.startMm, other.endMm) <= EPSILON_MM
        || overlaps(current.bottomMm, current.topMm, other.bottomMm, other.topMm) <= EPSILON_MM,
      label, `overlaps opening ${other.openingId}`)
    }
    openings.push(current)
    byWall.set(current.wallId, openings)
  }
}

export function validateFloorplanSceneIR(value: unknown): FloorplanSceneIR {
  const root = 'FloorplanSceneIR'
  const scene = object(value, root)
  version(scene, root)
  id(scene.sceneId, `${root}.sceneId`)
  integer(scene.revision, `${root}.revision`)
  sceneSource(scene.source, `${root}.source`)
  coordinates(scene.coordinates, `${root}.coordinates`)
  const level = object(scene.level, `${root}.level`)
  requireValue(scene.levels === undefined, `${root}.levels`, 'only one level is supported')
  id(level.levelId, `${root}.level.levelId`)
  finite(level.elevationMm, `${root}.level.elevationMm`)
  checkedArray(scene.vertices, `${root}.vertices`, vertex)
  checkedArray(scene.walls, `${root}.walls`, wall)
  checkedArray(scene.openings, `${root}.openings`, opening)
  unique(checkedArray(scene.furnitureBoxes, `${root}.furnitureBoxes`, furnitureBox),
    (box) => box.furnitureId, `${root}.furnitureBoxes`)
  unique(checkedArray(scene.cameras, `${root}.cameras`, camera), (view) => view.cameraId, `${root}.cameras`)
  if (scene.rooms !== undefined) {
    unique(checkedArray(scene.rooms, `${root}.rooms`, room), (entry) => entry.roomId, `${root}.rooms`)
  }
  validateTopology(value as FloorplanSceneIR)
  return value as FloorplanSceneIR
}

function operation(value: unknown, path: string): SceneOperation {
  const entry = object(value, path)
  switch (entry.type) {
    case 'putVertex': vertex(entry.vertex, `${path}.vertex`); break
    case 'removeVertex': id(entry.vertexId, `${path}.vertexId`); break
    case 'putWall': wall(entry.wall, `${path}.wall`); break
    case 'reverseWall': id(entry.wallId, `${path}.wallId`); break
    case 'splitWall':
      id(entry.wallId, `${path}.wallId`)
      id(entry.vertexId, `${path}.vertexId`)
      id(entry.newWallId, `${path}.newWallId`)
      positive(entry.atMm, `${path}.atMm`)
      break
    case 'removeWall':
      id(entry.wallId, `${path}.wallId`)
      if (entry.openingPolicy !== undefined) {
        requireValue(entry.openingPolicy === 'remove', `${path}.openingPolicy`, 'expected explicit remove policy')
      }
      break
    case 'putOpening': opening(entry.opening, `${path}.opening`); break
    case 'removeOpening': id(entry.openingId, `${path}.openingId`); break
    case 'putFurnitureBox': furnitureBox(entry.furnitureBox, `${path}.furnitureBox`); break
    case 'removeFurnitureBox': id(entry.furnitureId, `${path}.furnitureId`); break
    case 'putCamera': camera(entry.camera, `${path}.camera`); break
    case 'removeCamera': id(entry.cameraId, `${path}.cameraId`); break
    case 'setSource': sceneSource(entry.source, `${path}.source`); break
    default: throw new Error(`${path}.type: unsupported scene operation`)
  }
  return value as SceneOperation
}

export function validateScenePatch(value: unknown): ScenePatch {
  const root = 'ScenePatch'
  const patch = object(value, root)
  version(patch, root)
  integer(patch.baseRevision, `${root}.baseRevision`)
  const operations = checkedArray(patch.operations, `${root}.operations`, operation)
  requireValue(operations.length > 0, `${root}.operations`, 'empty patch')
  return value as ScenePatch
}

function putEntity<T, K extends keyof T>(entries: T[], key: K, entity: T): void {
  const index = entries.findIndex((item) => item[key] === entity[key])
  if (index === -1) entries.push(entity)
  else entries[index] = entity
}

function removeEntity<T, K extends keyof T>(entries: T[], key: K, value: T[K]): void {
  const index = entries.findIndex((item) => item[key] === value)
  requireValue(index !== -1, 'ScenePatch', `unknown ${String(key)} ${value}`)
  entries.splice(index, 1)
}

function editWall(scene: FloorplanSceneIR, edit: Extract<SceneOperation, { type: 'reverseWall' | 'splitWall' }>): void {
  const host = scene.walls.find((wall) => wall.wallId === edit.wallId)
  requireValue(host, 'ScenePatch', `unknown wall ${edit.wallId}`)
  const vertices = new Map(scene.vertices.map((vertex) => [vertex.vertexId, vertex]))
  const original = segment(host, vertices)
  const openings = scene.openings.filter((opening) => opening.wallId === host.wallId)

  if (edit.type === 'reverseWall') {
    host.startVertexId = original.end.vertexId
    host.endVertexId = original.start.vertexId
    for (const opening of openings) {
      const { startMm, endMm } = opening
      opening.startMm = original.length - endMm
      opening.endMm = original.length - startMm
    }
    return
  }

  requireValue(edit.atMm > EPSILON_MM && edit.atMm < original.length - EPSILON_MM,
    'ScenePatch.splitWall', 'split must be inside the wall')
  requireValue(!scene.walls.some((wall) => wall.wallId === edit.newWallId),
    'ScenePatch.splitWall', `wall ${edit.newWallId} already exists`)
  const splitVertex = {
    vertexId: edit.vertexId,
    xMm: original.start.xMm + edit.atMm * original.ux,
    yMm: original.start.yMm + edit.atMm * original.uy
  }
  const existing = vertices.get(edit.vertexId)
  if (existing) {
    requireValue(Math.hypot(existing.xMm - splitVertex.xMm, existing.yMm - splitVertex.yMm) <= EPSILON_MM,
      'ScenePatch.splitWall', 'existing vertex is not at the requested split position')
  } else {
    scene.vertices.push(splitVertex)
  }
  // Distances are relative to the actual shared vertex so a snapped endpoint uses its true position.
  vertices.set(edit.vertexId, existing ?? splitVertex)
  const secondWall = { ...host, wallId: edit.newWallId, startVertexId: edit.vertexId }
  const firstLength = segment({ ...host, endVertexId: edit.vertexId }, vertices).length
  const secondLength = segment(secondWall, vertices).length
  for (const opening of openings) {
    if (opening.endMm <= firstLength + EPSILON_MM) {
      opening.endMm = Math.min(opening.endMm, firstLength)
      continue
    }
    requireValue(opening.startMm >= firstLength - EPSILON_MM, 'ScenePatch.splitWall', `split crosses opening ${opening.openingId}`)
    opening.wallId = edit.newWallId
    opening.startMm = Math.max(0, opening.startMm - firstLength)
    opening.endMm = Math.min(secondLength, opening.endMm - firstLength)
  }
  scene.walls.push(secondWall)
  host.endVertexId = edit.vertexId
}

export function applyScenePatch(scene: FloorplanSceneIR, patch: ScenePatch): FloorplanSceneIR {
  validateFloorplanSceneIR(scene)
  validateScenePatch(patch)
  requireValue(patch.baseRevision === scene.revision, 'ScenePatch.baseRevision', `expected revision ${scene.revision}`)
  const draft = structuredClone(scene)
  const { operations } = structuredClone(patch)
  for (const edit of operations) {
    switch (edit.type) {
      case 'putVertex':
        putEntity(draft.vertices, 'vertexId', edit.vertex)
        delete draft.rooms
        break
      case 'removeVertex':
        removeEntity(draft.vertices, 'vertexId', edit.vertexId)
        delete draft.rooms
        break
      case 'putWall': {
        const previous = draft.walls.find((wall) => wall.wallId === edit.wall.wallId)
        if (previous && (previous.startVertexId !== edit.wall.startVertexId || previous.endVertexId !== edit.wall.endVertexId)) {
          requireValue(!draft.openings.some((opening) => opening.wallId === previous.wallId),
            'ScenePatch.putWall', 'wall with openings requires explicit reversal, splitting or opening relocation')
        }
        putEntity(draft.walls, 'wallId', edit.wall)
        delete draft.rooms
        break
      }
      case 'reverseWall':
      case 'splitWall':
        editWall(draft, edit)
        delete draft.rooms
        break
      case 'removeWall':
        requireValue(edit.openingPolicy === 'remove' || !draft.openings.some((opening) => opening.wallId === edit.wallId),
          'ScenePatch.removeWall', 'wall has openings; relocate them or explicitly remove them')
        removeEntity(draft.walls, 'wallId', edit.wallId)
        if (edit.openingPolicy === 'remove') {
          draft.openings = draft.openings.filter((opening) => opening.wallId !== edit.wallId)
        }
        delete draft.rooms
        break
      case 'putOpening':
        putEntity(draft.openings, 'openingId', edit.opening)
        delete draft.rooms
        break
      case 'removeOpening':
        removeEntity(draft.openings, 'openingId', edit.openingId)
        delete draft.rooms
        break
      case 'putFurnitureBox':
        putEntity(draft.furnitureBoxes, 'furnitureId', edit.furnitureBox)
        break
      case 'removeFurnitureBox':
        removeEntity(draft.furnitureBoxes, 'furnitureId', edit.furnitureId)
        break
      case 'putCamera': {
        const previous = draft.cameras.find((camera) => camera.cameraId === edit.camera.cameraId)
          ?? scene.cameras.find((camera) => camera.cameraId === edit.camera.cameraId)
        requireValue(!previous || edit.camera.cameraRevision > previous.cameraRevision,
          'ScenePatch.putCamera', 'camera revision must increase')
        putEntity(draft.cameras, 'cameraId', edit.camera)
        break
      }
      case 'removeCamera':
        removeEntity(draft.cameras, 'cameraId', edit.cameraId)
        break
      case 'setSource':
        draft.source = edit.source
        break
    }
  }
  draft.revision += 1
  return validateFloorplanSceneIR(draft)
}

export function validateMeshArtifact(value: unknown): MeshArtifact {
  const root = 'MeshArtifact'
  const mesh = object(value, root)
  version(mesh, root)
  sceneRef(mesh, root)
  id(mesh.assetId, `${root}.assetId`)
  digest(mesh.sha256, `${root}.sha256`)
  digest(mesh.geometryHash, `${root}.geometryHash`)
  string(mesh.compilerVersion, `${root}.compilerVersion`)
  coordinates(mesh.coordinates, `${root}.coordinates`)
  const entities = checkedArray(mesh.components, `${root}.components`, (value, path) => {
    const component = object(value, path)
    const labels = checkedArray(component.faceLabels, `${path}.faceLabels`, string)
    requireValue(labels.length > 0, `${path}.faceLabels`, 'expected a label for every face')
    return id(component.entityId, `${path}.entityId`)
  })
  requireValue(new Set(entities).size === entities.length, `${root}.components`, 'duplicate entity ID')
  return value as MeshArtifact
}

export function validateRenderProfile(value: unknown): RenderProfile {
  const root = 'RenderProfile'
  const profile = object(value, root)
  id(profile.profileId, `${root}.profileId`)
  string(profile.version, `${root}.version`)
  const width = integer(profile.width, `${root}.width`, 1)
  const height = integer(profile.height, `${root}.height`, 1)
  requireValue(Number.isSafeInteger(width * height), root, 'pixel grid exceeds safe integer range')
  requireValue(profile.pixelAspectRatio === 1, `${root}.pixelAspectRatio`, 'expected square pixels')
  requireValue(profile.imageOrigin === 'top-left', `${root}.imageOrigin`, 'expected a top-left image origin')
  requireValue(profile.pixelCenter === 'half-pixel', `${root}.pixelCenter`, 'expected half-pixel centres')
  requireValue(profile.occlusion === 'opaque-with-openings', `${root}.occlusion`, 'expected opaque surfaces with open door/window cutouts')
  return value as RenderProfile
}

function renderSpec(value: Record<string, unknown>, path: string): RenderProfile {
  version(value, path)
  sceneRef(value, path)
  cameraRef(value, path)
  string(value.compilerVersion, `${path}.compilerVersion`)
  const backend = object(value.backend, `${path}.backend`)
  id(backend.id, `${path}.backend.id`)
  string(backend.version, `${path}.backend.version`)
  return validateRenderProfile(value.renderProfile)
}

const CHANNEL_TYPES = ['rgb', 'depth', 'annotations', 'annotation-overlay'] as const

function renderChannel(value: unknown, path: string, profile: RenderProfile): RenderChannel {
  const channel = object(value, path)
  const type = oneOf(channel.type, CHANNEL_TYPES, `${path}.type`)
  requireValue(channel.encoding === CHANNEL_ENCODINGS[type], `${path}.encoding`, `expected ${CHANNEL_ENCODINGS[type]}`)
  requireValue(channel.width === profile.width && channel.height === profile.height, path, 'dimensions must match the render profile')
  id(channel.assetId, `${path}.assetId`)
  digest(channel.sha256, `${path}.sha256`)
  return value as RenderChannel
}

export function validateRenderBundle(value: unknown): RenderBundle {
  const root = 'RenderBundle'
  const bundle = object(value, root)
  const profile = renderSpec(bundle, root)
  id(bundle.bundleId, `${root}.bundleId`)
  const channels = checkedArray(bundle.channels, `${root}.channels`, (channel, path) => renderChannel(channel, path, profile))
  unique(channels, (channel) => channel.type, `${root}.channels`)
  unique(channels, (channel) => channel.assetId, `${root}.channels.assetId`)
  if (bundle.annotationFailure !== undefined) {
    string(bundle.annotationFailure, `${root}.annotationFailure`)
    requireValue(!channels.some((channel) => channel.type === 'annotations' || channel.type === 'annotation-overlay'),
      `${root}.annotationFailure`, 'annotation channels require successful annotation generation')
  }
  return value as RenderBundle
}

export function validateRenderRequest(value: unknown): RenderRequest {
  const root = 'RenderRequest'
  const request = object(value, root)
  renderSpec(request, root)
  const channels = checkedArray(request.channels, `${root}.channels`, (channel, path) => oneOf(channel, CHANNEL_TYPES, path))
  requireValue(channels.length === new Set(channels).size, `${root}.channels`, 'duplicate channel type')
  return value as RenderRequest
}

export function validateRenderAnnotations(value: unknown): RenderAnnotations {
  const root = 'RenderAnnotations'
  const document = object(value, root)
  version(document, root)
  id(document.sceneId, `${root}.sceneId`)
  integer(document.sceneRevision, `${root}.sceneRevision`)
  cameraRef(document, root)
  const entities = checkedArray(document.annotations, `${root}.annotations`, (value, path) => {
    const annotation = object(value, path)
    string(annotation.text, `${path}.text`)
    const anchor = tuple(annotation.pixelCenter, 2, `${path}.pixelCenter`)
    requireValue(anchor.every((coordinate) => Number.isSafeInteger(coordinate - 0.5) && coordinate >= 0.5),
      `${path}.pixelCenter`, 'expected a half-pixel image coordinate')
    return id(annotation.entityId, `${path}.entityId`)
  })
  requireValue(new Set(entities).size === entities.length, `${root}.annotations`, 'duplicate entity anchor')
  return value as RenderAnnotations
}

function exportSpec(value: Record<string, unknown>, path: string): ExportFormat[] {
  version(value, path)
  validateRenderRequest(value.request)
  digest(value.specHash, `${path}.specHash`)
  const formats = checkedArray(value.formats, `${path}.formats`, (format, where) => oneOf(format, EXPORT_FORMATS, where))
  requireValue(formats.length > 0 && new Set(formats).size === formats.length, `${path}.formats`, 'expected unique export formats')
  return formats
}

export function validateExportJob(value: unknown): ExportJob {
  const root = 'ExportJob'
  const job = object(value, root)
  exportSpec(job, root)
  id(job.jobId, `${root}.jobId`)
  integer(job.sessionId, `${root}.sessionId`, 1)
  switch (oneOf(job.status, ['queued', 'running', 'succeeded', 'failed', 'cancelled'], `${root}.status`)) {
    case 'succeeded':
      id(job.manifestId, `${root}.manifestId`)
      break
    case 'failed': {
      const failure = object(job.failure, `${root}.failure`)
      id(failure.code, `${root}.failure.code`)
      string(failure.message, `${root}.failure.message`)
      break
    }
    case 'cancelled':
      if (job.reason !== undefined) string(job.reason, `${root}.reason`)
      break
  }
  return value as ExportJob
}

export function validateArtifactManifest(value: unknown): ArtifactManifest {
  const root = 'ArtifactManifest'
  const manifest = object(value, root)
  const formats = exportSpec(manifest, root)
  id(manifest.manifestId, `${root}.manifestId`)
  id(manifest.jobId, `${root}.jobId`)
  const entries = checkedArray(manifest.artifacts, `${root}.artifacts`, (value, path) => {
    const artifact = object(value, path)
    const kind = oneOf(artifact.kind, [...EXPORT_FORMATS, 'mesh'], `${path}.kind`)
    const assetId = id(artifact.assetId, `${path}.assetId`)
    digest(artifact.sha256, `${path}.sha256`)
    integer(artifact.sizeBytes, `${path}.sizeBytes`, 1)
    return { kind, assetId }
  })
  unique(entries, (entry) => entry.assetId, `${root}.artifacts`)
  requireValue(formats.every((format) => entries.some((entry) => entry.kind === format)), `${root}.artifacts`, 'requested format missing')
  return value as ArtifactManifest
}
