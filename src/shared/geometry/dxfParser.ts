import {
  SCENE_SCHEMA_VERSION,
  validateWallProposal,
  type DxfUnit,
  type Vec2,
  type WallProposal
} from '../sceneContract'

const DETECTOR_VERSION = 'dxf-model-space-1'
const INITIAL_CALIBRATION_REVISION = 0
const MAX_DXF_CHARACTERS = 16 * 1024 * 1024
const MAX_DXF_GROUPS = 500_000
const MAX_DXF_SEGMENTS = 100_000

const DXF_UNITS: Partial<Record<number, DxfUnit>> = {
  0: 'unitless', 1: 'inch', 2: 'foot', 4: 'mm', 5: 'cm', 6: 'm'
}

interface Group {
  code: number
  value: string
}

interface EntitySource {
  entityId: string
  entityType: string
  layer: string
}

export interface DxfSegment extends EntitySource {
  entityType: 'LINE' | 'LWPOLYLINE'
  entityIndex: number
  segmentIndex: number
  /** XY endpoints in source drawing units. */
  start: Vec2
  end: Vec2
}

export interface DxfDiagnostic {
  code: 'unsupported-entity' | 'external-reference' | 'curved-segment' |
    'non-planar-entity' | 'invalid-geometry' | 'unsupported-units'
  message: string
  entityId?: string
  entityType?: string
  layer?: string
  segmentIndex?: number
}

export interface DxfParseResult {
  assetId: string
  units: DxfUnit
  layers: string[]
  geometryLayers: string[]
  segments: DxfSegment[]
  diagnostics: DxfDiagnostic[]
  proposals: WallProposal[]
}

function field(groups: Group[], code: number): string | undefined {
  return groups.find(group => group.code === code)?.value
}

function decimal(value: string | undefined): number {
  return value !== undefined && /^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(value)
    ? Number(value) : NaN
}

function numericField(groups: Group[], code: number, fallback = NaN): number {
  const value = field(groups, code)
  return value === undefined ? fallback : decimal(value)
}

function* readRecords(text: string): Generator<Group[]> {
  if (text.length > MAX_DXF_CHARACTERS) throw new Error('DXF text exceeds the size limit')
  if (text.includes('\0')) throw new Error('Only text DXF files are supported')
  const lineLimit = MAX_DXF_GROUPS * 2 + 2
  const lines = text.split(/\r\n?|\n/, lineLimit)
  if (lines.length === lineLimit) throw new Error('DXF group count exceeds the limit')
  let record: Group[] = []
  let appDataDepth = 0
  for (let offset = 0; offset < lines.length; offset += 2) {
    const codeText = lines[offset].trim()
    if (!codeText && lines.slice(offset).every(line => line.trim() === '')) break
    if (!/^\d+$/.test(codeText) || offset + 1 >= lines.length || Number(codeText) > 1071) {
      throw new Error(`Invalid DXF group at line ${offset + 1}`)
    }
    const code = Number(codeText)
    const value = lines[offset + 1].trim()
    if (code === 102 && value.startsWith('{')) {
      appDataDepth++
      continue
    }
    if (code === 102 && value === '}' && appDataDepth > 0) {
      appDataDepth--
      continue
    }
    if (appDataDepth > 0 || code === 999) continue
    if (code === 0 && record.length) {
      yield record
      record = []
    }
    record.push({ code, value })
  }
  if (appDataDepth > 0) throw new Error('Unterminated DXF application data group')
  if (record.length) yield record
}

function readDrawingUnits(groups: Group[], diagnostics: DxfDiagnostic[]): DxfUnit {
  const start = groups.findIndex(group => group.code === 9 && group.value.toUpperCase() === '$INSUNITS')
  if (start === -1) return 'unitless'
  const end = groups.findIndex((group, index) => index > start && group.code === 9)
  const value = field(groups.slice(start + 1, end === -1 ? undefined : end), 70)
  const code = value !== undefined && /^\d+$/.test(value) ? Number(value) : NaN
  const units = DXF_UNITS[code]
  if (units) return units
  diagnostics.push({ code: 'unsupported-units', message: `无法识别 $INSUNITS（${value ?? '缺值'}），请手工标定。` })
  return 'unitless'
}

type SegmentWriter = (start: Vec2, end: Vec2, segmentIndex: number) => void
type DiagnosticWriter = (code: DxfDiagnostic['code'], message: string, segmentIndex?: number) => void

function readLine(groups: Group[], write: SegmentWriter, report: DiagnosticWriter): void {
  const start: Vec2 = [numericField(groups, 10), numericField(groups, 20)]
  const end: Vec2 = [numericField(groups, 11), numericField(groups, 21)]
  const startZ = numericField(groups, 30, 0)
  const endZ = numericField(groups, 31, 0)
  if (![...start, ...end, startZ, endZ].every(Number.isFinite)) {
    report('invalid-geometry', 'LINE 缺少有效的端点坐标。')
  } else if (startZ !== endZ) {
    report('non-planar-entity', 'LINE 的两个端点不在同一水平面。')
  } else {
    write(start, end, 0)
  }
}

function readPolyline(groups: Group[], write: SegmentWriter, report: DiagnosticWriter): void {
  const normal = [numericField(groups, 210, 0), numericField(groups, 220, 0), numericField(groups, 230, 1)]
  const flags = numericField(groups, 70, 0)
  const elevation = numericField(groups, 38, 0)
  const vertices: Array<{ x: number; y?: number; bulge?: number }> = []
  const invalid = () => report('invalid-geometry', 'LWPOLYLINE 的顶点或属性无效。')
  if (!normal.every(Number.isFinite) || !Number.isFinite(elevation) || !Number.isSafeInteger(flags) || flags < 0) {
    return invalid()
  }
  const [nx, ny, nz] = normal
  if (nx !== 0 || ny !== 0 || nz === 0) {
    return report('non-planar-entity', 'LWPOLYLINE 的绘图平面与 XY 平面不平行。')
  }
  // For an OCS normal of -Z, the arbitrary-axis convention reverses the X basis.
  const xSign = nz < 0 ? -1 : 1
  for (const { code, value } of groups) {
    if (code === 10) {
      vertices.push({ x: xSign * decimal(value) })
    } else if (code === 20 || code === 42) {
      const vertex = vertices.at(-1)
      const property = code === 20 ? 'y' : 'bulge'
      if (!vertex || vertex[property] !== undefined) return invalid()
      vertex[property] = decimal(value)
    }
  }
  const declaredCount = numericField(groups, 90, vertices.length)
  if (declaredCount !== vertices.length || vertices.length < 2 ||
      vertices.some(vertex => ![vertex.x, vertex.y, vertex.bulge ?? 0].every(Number.isFinite))) {
    return invalid()
  }
  const points: Vec2[] = vertices.map(({ x, y }) => [x, y!])
  const segmentCount = vertices.length - ((flags & 1) === 1 ? 0 : 1)
  for (let index = 0; index < segmentCount; index++) {
    if ((vertices[index].bulge ?? 0) !== 0) {
      report('curved-segment', '已跳过 LWPOLYLINE 的圆弧段。', index)
    } else {
      write(points[index], points[(index + 1) % points.length], index)
    }
  }
}

const VALID_ASSET_ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/

function proposalAssetKey(assetId: string): string {
  let hash = 2166136261
  for (let index = 0; index < assetId.length; index++) hash = Math.imul(hash ^ assetId.charCodeAt(index), 16777619)
  return (hash >>> 0).toString(36)
}

function normalizeAssetId(raw: string): string {
  const trimmed = typeof raw === 'string' ? raw.trim() : ''
  if (VALID_ASSET_ID.test(trimmed)) return trimmed
  const cleaned = trimmed
    .replace(/[^A-Za-z0-9_-]+/g, '_')
    .replace(/^[^A-Za-z0-9]+/, '')
    .slice(0, 112)
  const suffix = proposalAssetKey(trimmed || 'dxf')
  return cleaned ? `${cleaned}_${suffix}`.slice(0, 128) : `dxf_${suffix}`
}

/** Select pending centerline candidates by DXF layer name. Omit layers to select all. */
export function filterDxfWallProposals(
  result: Pick<DxfParseResult, 'assetId' | 'segments'>,
  layers?: readonly string[],
  calibrationRevision = INITIAL_CALIBRATION_REVISION
): WallProposal[] {
  const safeAssetId = normalizeAssetId(result.assetId)
  const selected = layers && new Set(layers.map(layer => layer.toUpperCase()))
  const key = proposalAssetKey(safeAssetId)
  return result.segments
    .filter(segment => !selected || selected.has(segment.layer.toUpperCase()))
    .map(segment => validateWallProposal({
      schemaVersion: SCENE_SCHEMA_VERSION,
      proposalId: `dxf-${key}-${calibrationRevision}-${segment.entityIndex}-${segment.segmentIndex}`,
      sourceAssetId: safeAssetId,
      calibrationRevision,
      detectorVersion: DETECTOR_VERSION,
      sourceSegment: [[...segment.start], [...segment.end]],
      evidence: { kind: 'dxf', space: 'model', entityIds: [segment.entityId] },
      confidence: 'low',
      status: 'pending'
    }))
}

/** Extract planar, straight model-space segments without expanding block references. */
export function parseDxfModelSpace(dxfText: string, assetId: string): DxfParseResult {
  const safeAssetId = normalizeAssetId(assetId)
  const diagnostics: DxfDiagnostic[] = []
  const segments: DxfSegment[] = []
  const layers = new Map<string, string>()
  const geometryLayers = new Map<string, string>()
  const externalBlocks = new Set<string>()
  const localBlocks = new Map<string, Array<{ start: Vec2; end: Vec2; layer: string }>>()
  let currentBlockName: string | undefined
  let currentBlockIsExternal = false
  let pendingPolyline:
    | {
        inBlock: boolean
        closed: boolean
        layer: string
        entityId: string
        index: number
        points: Vec2[]
      }
    | undefined
  const blockInserts: Array<{ diagnostic: DxfDiagnostic; blockName: string }> = []
  const addLayer = (name: string) => {
    const key = name.toUpperCase()
    if (!layers.has(key)) layers.set(key, name)
  }
  const addGeometryLayer = (name: string) => {
    const key = name.toUpperCase()
    if (!geometryLayers.has(key)) geometryLayers.set(key, name)
  }

  let units: DxfUnit = 'unitless'
  let section: string | undefined
  let hasEntities = false
  let ended = false
  let entityIndex = 0
  for (const groups of readRecords(dxfText)) {
    const [record] = groups
    const type = record.value.toUpperCase()
    if (ended || record.code !== 0 || !type) throw new Error('Invalid DXF record')
    if (type === 'SECTION') {
      const name = field(groups, 2)?.toUpperCase()
      if (section || !name) throw new Error('Invalid DXF section')
      section = name
      if (name === 'HEADER') units = readDrawingUnits(groups, diagnostics)
      if (name === 'ENTITIES') hasEntities = true
      continue
    }
    if (type === 'ENDSEC') {
      if (!section) throw new Error('Unexpected DXF ENDSEC')
      section = undefined
      continue
    }
    if (type === 'EOF') {
      if (section) throw new Error('DXF section is missing ENDSEC')
      ended = true
      continue
    }
    if (!section) throw new Error('DXF record is outside a section')

    if (section === 'TABLES' && type === 'LAYER') {
      const name = field(groups, 2)
      if (name) addLayer(name)
    }
    if (section === 'BLOCKS') {
      const layer = field(groups, 8) || '0'
      const name = field(groups, 2)
      if (type === 'BLOCK') {
        currentBlockName = name?.toUpperCase()
        currentBlockIsExternal = Boolean(name && ((numericField(groups, 70, 0) & 12) !== 0 || field(groups, 1)))
        if (currentBlockName && currentBlockIsExternal) {
          externalBlocks.add(currentBlockName)
          diagnostics.push({
            code: 'external-reference', message: `未加载外部参照 ${name}。`,
            entityId: field(groups, 5) || name, entityType: 'XREF', layer
          })
        } else if (currentBlockName) {
          localBlocks.set(currentBlockName, [])
        }
        continue
      }
      if (type === 'ENDBLK') {
        currentBlockName = undefined
        currentBlockIsExternal = false
        pendingPolyline = undefined
        continue
      }
      if (currentBlockName && !currentBlockIsExternal) {
        const bucket = localBlocks.get(currentBlockName)
        if (bucket) {
          const noopReport: DiagnosticWriter = () => {}
          const writeBlockSeg: SegmentWriter = (start, end) => {
            if (Number.isFinite(start[0]) && Number.isFinite(start[1]) && Number.isFinite(end[0]) && Number.isFinite(end[1])) {
              bucket.push({ start, end, layer })
            }
          }
          if (type === 'LINE') readLine(groups, writeBlockSeg, noopReport)
          else if (type === 'LWPOLYLINE') readPolyline(groups, writeBlockSeg, noopReport)
        }
      }
      continue
    }
    if (section !== 'ENTITIES') continue

    // 处理旧版 POLYLINE -> VERTEX* -> SEQEND
    if (type === 'POLYLINE') {
      const pLayer = field(groups, 8) || '0'
      const pLayout = field(groups, 410)?.toUpperCase()
      if (numericField(groups, 67, 0) === 0 && (!pLayout || pLayout === 'MODEL' || pLayout === '*MODEL_SPACE')) {
        addLayer(pLayer)
        pendingPolyline = {
          inBlock: false,
          closed: (numericField(groups, 70, 0) & 1) !== 0,
          layer: pLayer,
          entityId: field(groups, 5) || `entity-${entityIndex + 1}`,
          index: entityIndex++,
          points: []
        }
      }
      continue
    }
    if (type === 'VERTEX' && pendingPolyline) {
      const vx = numericField(groups, 10, NaN)
      const vy = numericField(groups, 20, NaN)
      if (Number.isFinite(vx) && Number.isFinite(vy)) {
        pendingPolyline.points.push([vx, vy])
      }
      continue
    }
    if (type === 'SEQEND' && pendingPolyline) {
      const poly = pendingPolyline
      pendingPolyline = undefined
      const pts = poly.points
      const segTotal = poly.closed ? pts.length : pts.length - 1
      for (let i = 0; i < segTotal; i++) {
        const start = pts[i]
        const end = pts[(i + 1) % pts.length]
        if (!start || !end) continue
        const dx = end[0] - start[0]
        const dy = end[1] - start[1]
        const length = Math.hypot(dx, dy)
        if (!Number.isFinite(length) || length < 1e-6) continue
        segments.push({
          entityId: poly.entityId,
          entityType: 'LWPOLYLINE',
          layer: poly.layer,
          entityIndex: poly.index,
          segmentIndex: i,
          start,
          end
        })
        addGeometryLayer(poly.layer)
      }
      continue
    }

    const index = entityIndex++
    const layer = field(groups, 8) || '0'
    addLayer(layer)
    const layout = field(groups, 410)?.toUpperCase()
    if (numericField(groups, 67, 0) !== 0 || (layout && layout !== 'MODEL' && layout !== '*MODEL_SPACE')) continue

    const source = { entityId: field(groups, 5) || `entity-${index + 1}`, entityType: type, layer }
    // 本地 BLOCK 的 INSERT 仿射展开（天正/AutoCAD 墙体与门窗图块支持）
    if (type === 'INSERT') {
      const blockName = field(groups, 2)
      const key = blockName?.toUpperCase()
      const localSegs = key && !externalBlocks.has(key) ? localBlocks.get(key) : undefined
      if (localSegs && localSegs.length > 0) {
        const tx = numericField(groups, 10, 0)
        const ty = numericField(groups, 20, 0)
        const sx = numericField(groups, 41, 1)
        const sy = numericField(groups, 42, 1)
        const rotRad = (numericField(groups, 50, 0) * Math.PI) / 180
        const cos = Math.cos(rotRad)
        const sin = Math.sin(rotRad)
        const xform = (p: Vec2): Vec2 => {
          const px = p[0] * sx
          const py = p[1] * sy
          return [tx + px * cos - py * sin, ty + px * sin + py * cos]
        }
        localSegs.forEach((seg, segIdx) => {
          const start = xform(seg.start)
          const end = xform(seg.end)
          const length = Math.hypot(end[0] - start[0], end[1] - start[1])
          if (!Number.isFinite(length) || length < 1e-6) return
          const effectiveLayer = seg.layer === '0' ? layer : seg.layer
          addLayer(effectiveLayer)
          addGeometryLayer(effectiveLayer)
          segments.push({
            entityId: source.entityId,
            entityType: 'LINE',
            layer: effectiveLayer,
            entityIndex: index,
            segmentIndex: segIdx,
            start,
            end
          })
        })
        continue
      }
      const diagnostic: DxfDiagnostic = {
        ...source,
        code: 'unsupported-entity',
        message: `已跳过不支持的 DXF 实体 INSERT。`
      }
      diagnostics.push(diagnostic)
      if (blockName) blockInserts.push({ diagnostic, blockName })
      continue
    }

    if (type !== 'LINE' && type !== 'LWPOLYLINE') {
      const diagnostic: DxfDiagnostic = type === 'XREF'
        ? { ...source, code: 'external-reference', message: '未加载外部参照 XREF。' }
        : { ...source, code: 'unsupported-entity', message: `已跳过不支持的 DXF 实体 ${type}。` }
      diagnostics.push(diagnostic)
      continue
    }

    const report: DiagnosticWriter = (code, message, segmentIndex) => {
      diagnostics.push({ ...source, code, message, ...(segmentIndex !== undefined ? { segmentIndex } : {}) })
    }
    const write: SegmentWriter = (start, end, segmentIndex) => {
      const dx = end[0] - start[0]
      const dy = end[1] - start[1]
      const length = Math.hypot(dx, dy)
      if (!Number.isFinite(dx) || !Number.isFinite(dy) || !Number.isFinite(length)) {
        report('invalid-geometry', '已跳过坐标或长度溢出的极端线段。', segmentIndex)
        return
      }
      if (length === 0) {
        report('invalid-geometry', '已跳过零长度线段。', segmentIndex)
        return
      }
      if (segments.length >= MAX_DXF_SEGMENTS) throw new Error('DXF segment count exceeds the limit')
      addGeometryLayer(layer)
      segments.push({ ...source, entityType: type, entityIndex: index, segmentIndex, start, end })
    }
    if (type === 'LINE') readLine(groups, write, report)
    else readPolyline(groups, write, report)
  }

  if (!ended || !hasEntities) throw new Error('DXF must contain an ENTITIES section and an EOF record')
  for (const { diagnostic, blockName } of blockInserts) {
    if (!externalBlocks.has(blockName.toUpperCase())) continue
    diagnostic.code = 'external-reference'
    diagnostic.message = `已跳过外部参照 ${blockName} 的 INSERT 实体。`
  }
  const result = {
    assetId: safeAssetId,
    units,
    layers: Array.from(layers.values()),
    geometryLayers: Array.from(geometryLayers.values()),
    segments,
    diagnostics
  }
  return { ...result, proposals: filterDxfWallProposals(result) }
}
