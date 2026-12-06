import { SCENE_SCHEMA_VERSION, validateWallProposal, type DxfUnit, type Vec2, type WallProposal } from '../sceneContract'

const DETECTOR_VERSION = 'dxf-model-space-1'
const INITIAL_CALIBRATION_REVISION = 0
const MAX_DXF_CHARACTERS = 16 * 1024 * 1024
const MAX_DXF_GROUPS = 500_000
const MAX_DXF_SEGMENTS = 100_000
const DXF_UNITS: Partial<Record<number, DxfUnit>> = { 0: 'unitless', 1: 'inch', 2: 'foot', 4: 'mm', 5: 'cm', 6: 'm' }
const VALID_ASSET_ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/

interface Group { code: number; value: string }
interface EntitySource { entityId: string; entityType: string; layer: string }
export interface DxfSegment extends EntitySource {
  entityType: 'LINE' | 'LWPOLYLINE'; entityIndex: number; segmentIndex: number; start: Vec2; end: Vec2
}
export interface DxfDiagnostic {
  code: 'unsupported-entity' | 'external-reference' | 'curved-segment' | 'non-planar-entity' | 'invalid-geometry' | 'unsupported-units'
  message: string; entityId?: string; entityType?: string; layer?: string; segmentIndex?: number
}
export interface DxfParseResult {
  assetId: string; units: DxfUnit; layers: string[]; geometryLayers: string[]
  segments: DxfSegment[]; diagnostics: DxfDiagnostic[]; proposals: WallProposal[]
}

const field = (groups: Group[], code: number): string | undefined => groups.find((g) => g.code === code)?.value
const decimal = (v: string | undefined): number => (v !== undefined && /^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(v) ? Number(v) : NaN)
const numericField = (groups: Group[], code: number, fallback = NaN): number => { const v = field(groups, code); return v === undefined ? fallback : decimal(v) }

function* readRecords(text: string): Generator<Group[]> {
  if (text.length > MAX_DXF_CHARACTERS) throw new Error('DXF text exceeds the size limit')
  if (text.includes('\0')) throw new Error('Only text DXF files are supported')
  const lineLimit = MAX_DXF_GROUPS * 2 + 2
  const lines = text.split(/\r\n?|\n/, lineLimit)
  if (lines.length === lineLimit) throw new Error('DXF group count exceeds the limit')
  let record: Group[] = [], appDataDepth = 0
  for (let off = 0; off < lines.length; off += 2) {
    const codeText = lines[off].trim()
    if (!codeText && lines.slice(off).every((l) => l.trim() === '')) break
    if (!/^\d+$/.test(codeText) || off + 1 >= lines.length || Number(codeText) > 1071) throw new Error(`Invalid DXF group at line ${off + 1}`)
    const code = Number(codeText), value = lines[off + 1].trim()
    if (code === 102 && value.startsWith('{')) { appDataDepth++; continue }
    if (code === 102 && value === '}' && appDataDepth > 0) { appDataDepth--; continue }
    if (appDataDepth > 0 || code === 999) continue
    if (code === 0 && record.length) { yield record; record = [] }
    record.push({ code, value })
  }
  if (appDataDepth > 0) throw new Error('Unterminated DXF application data group')
  if (record.length) yield record
}

function readDrawingUnits(groups: Group[], diagnostics: DxfDiagnostic[]): DxfUnit {
  const start = groups.findIndex((g) => g.code === 9 && g.value.toUpperCase() === '$INSUNITS')
  if (start === -1) return 'unitless'
  const end = groups.findIndex((g, i) => i > start && g.code === 9)
  const value = field(groups.slice(start + 1, end === -1 ? undefined : end), 70)
  const units = DXF_UNITS[value !== undefined && /^\d+$/.test(value) ? Number(value) : NaN]
  if (units) return units
  diagnostics.push({ code: 'unsupported-units', message: `无法识别 $INSUNITS（${value ?? '缺值'}），请手工标定。` })
  return 'unitless'
}

type SegmentWriter = (start: Vec2, end: Vec2, segmentIndex: number) => void
type DiagnosticWriter = (code: DxfDiagnostic['code'], message: string, segmentIndex?: number) => void

function readLine(groups: Group[], write: SegmentWriter, report: DiagnosticWriter): void {
  const start: Vec2 = [numericField(groups, 10), numericField(groups, 20)]
  const end: Vec2 = [numericField(groups, 11), numericField(groups, 21)]
  const startZ = numericField(groups, 30, 0), endZ = numericField(groups, 31, 0)
  if (![...start, ...end, startZ, endZ].every(Number.isFinite)) report('invalid-geometry', 'LINE 缺少有效的端点坐标。')
  else if (startZ !== endZ) report('non-planar-entity', 'LINE 的两个端点不在同一水平面。')
  else write(start, end, 0)
}

function readPolyline(groups: Group[], write: SegmentWriter, report: DiagnosticWriter): void {
  const normal = [numericField(groups, 210, 0), numericField(groups, 220, 0), numericField(groups, 230, 1)]
  const flags = numericField(groups, 70, 0), elevation = numericField(groups, 38, 0)
  const invalid = () => report('invalid-geometry', 'LWPOLYLINE 的顶点或属性无效。')
  if (!normal.every(Number.isFinite) || !Number.isFinite(elevation) || !Number.isSafeInteger(flags) || flags < 0) return invalid()
  const [nx, ny, nz] = normal
  if (nx !== 0 || ny !== 0 || nz === 0) return report('non-planar-entity', 'LWPOLYLINE 的绘图平面与 XY 平面不平行。')
  const xSign = nz < 0 ? -1 : 1
  const vertices: Array<{ x: number; y?: number; bulge?: number }> = []
  for (const { code, value } of groups) {
    if (code === 10) vertices.push({ x: xSign * decimal(value) })
    else if (code === 20 || code === 42) {
      const v = vertices.at(-1), prop = code === 20 ? 'y' : 'bulge'
      if (!v || v[prop] !== undefined) return invalid()
      v[prop] = decimal(value)
    }
  }
  if (numericField(groups, 90, vertices.length) !== vertices.length || vertices.length < 2 ||
      vertices.some((v) => ![v.x, v.y, v.bulge ?? 0].every(Number.isFinite))) return invalid()
  const points: Vec2[] = vertices.map(({ x, y }) => [x, y!])
  const count = vertices.length - ((flags & 1) === 1 ? 0 : 1)
  for (let i = 0; i < count; i++) {
    if ((vertices[i].bulge ?? 0) !== 0) report('curved-segment', '已跳过 LWPOLYLINE 的圆弧段。', i)
    else write(points[i], points[(i + 1) % points.length], i)
  }
}

function proposalAssetKey(assetId: string): string {
  let hash = 2166136261
  for (let i = 0; i < assetId.length; i++) hash = Math.imul(hash ^ assetId.charCodeAt(i), 16777619)
  return (hash >>> 0).toString(36)
}

function normalizeAssetId(raw: string): string {
  const trimmed = typeof raw === 'string' ? raw.trim() : ''
  if (VALID_ASSET_ID.test(trimmed)) return trimmed
  const cleaned = trimmed.replace(/[^A-Za-z0-9_-]+/g, '_').replace(/^[^A-Za-z0-9]+/, '').slice(0, 112)
  const suffix = proposalAssetKey(trimmed || 'dxf')
  return cleaned ? `${cleaned}_${suffix}`.slice(0, 128) : `dxf_${suffix}`
}

export function filterDxfWallProposals(
  result: Pick<DxfParseResult, 'assetId' | 'segments'>, layers?: readonly string[], calibrationRevision = INITIAL_CALIBRATION_REVISION
): WallProposal[] {
  const safeAssetId = normalizeAssetId(result.assetId)
  const selected = layers && new Set(layers.map((l) => l.toUpperCase()))
  const key = proposalAssetKey(safeAssetId)
  return result.segments
    .filter((s) => !selected || selected.has(s.layer.toUpperCase()))
    .map((s) => validateWallProposal({
      schemaVersion: SCENE_SCHEMA_VERSION,
      proposalId: `dxf-${key}-${calibrationRevision}-${s.entityIndex}-${s.segmentIndex}`,
      sourceAssetId: safeAssetId, calibrationRevision, detectorVersion: DETECTOR_VERSION,
      sourceSegment: [[...s.start], [...s.end]], evidence: { kind: 'dxf', space: 'model', entityIds: [s.entityId] },
      confidence: 'low', status: 'pending'
    }))
}

export function parseDxfModelSpace(dxfText: string, assetId: string): DxfParseResult {
  const safeAssetId = normalizeAssetId(assetId)
  const diagnostics: DxfDiagnostic[] = [], segments: DxfSegment[] = []
  const layers = new Map<string, string>(), geometryLayers = new Map<string, string>()
  const externalBlocks = new Set<string>(), localBlocks = new Map<string, Array<{ start: Vec2; end: Vec2; layer: string }>>()
  const blockInserts: Array<{ diagnostic: DxfDiagnostic; blockName: string }> = []
  const addTo = (map: Map<string, string>, name: string) => { const k = name.toUpperCase(); if (!map.has(k)) map.set(k, name) }

  let currentBlock: string | undefined, currentBlockExternal = false
  let pendingPoly: { closed: boolean; layer: string; entityId: string; index: number; points: Vec2[] } | undefined
  let units: DxfUnit = 'unitless', section: string | undefined, hasEntities = false, ended = false, entityIndex = 0

  for (const groups of readRecords(dxfText)) {
    const [record] = groups, type = record.value.toUpperCase()
    if (ended || record.code !== 0 || !type) throw new Error('Invalid DXF record')
    if (type === 'SECTION') {
      const name = field(groups, 2)?.toUpperCase()
      if (section || !name) throw new Error('Invalid DXF section')
      section = name
      if (name === 'HEADER') units = readDrawingUnits(groups, diagnostics)
      if (name === 'ENTITIES') hasEntities = true
      continue
    }
    if (type === 'ENDSEC') { if (!section) throw new Error('Unexpected DXF ENDSEC'); section = undefined; continue }
    if (type === 'EOF') { if (section) throw new Error('DXF section is missing ENDSEC'); ended = true; continue }
    if (!section) throw new Error('DXF record is outside a section')

    if (section === 'TABLES' && type === 'LAYER') { const n = field(groups, 2); if (n) addTo(layers, n) }
    if (section === 'BLOCKS') {
      const layer = field(groups, 8) || '0', name = field(groups, 2)
      if (type === 'BLOCK') {
        currentBlock = name?.toUpperCase()
        currentBlockExternal = Boolean(name && ((numericField(groups, 70, 0) & 12) !== 0 || field(groups, 1)))
        if (currentBlock && currentBlockExternal) {
          externalBlocks.add(currentBlock)
          diagnostics.push({ code: 'external-reference', message: `未加载外部参照 ${name}。`, entityId: field(groups, 5) || name, entityType: 'XREF', layer })
        } else if (currentBlock) localBlocks.set(currentBlock, [])
      } else if (type === 'ENDBLK') { currentBlock = undefined; currentBlockExternal = false; pendingPoly = undefined }
      else if (currentBlock && !currentBlockExternal) {
        const bucket = localBlocks.get(currentBlock)
        if (bucket) {
          const writeSeg: SegmentWriter = (s, e) => { if ([...s, ...e].every(Number.isFinite)) bucket.push({ start: s, end: e, layer }) }
          if (type === 'LINE') readLine(groups, writeSeg, () => {})
          else if (type === 'LWPOLYLINE') readPolyline(groups, writeSeg, () => {})
        }
      }
      continue
    }
    if (section !== 'ENTITIES') continue

    if (type === 'POLYLINE') {
      const pLayer = field(groups, 8) || '0', pLayout = field(groups, 410)?.toUpperCase()
      if (numericField(groups, 67, 0) === 0 && (!pLayout || pLayout === 'MODEL' || pLayout === '*MODEL_SPACE')) {
        addTo(layers, pLayer)
        pendingPoly = { closed: (numericField(groups, 70, 0) & 1) !== 0, layer: pLayer, entityId: field(groups, 5) || `entity-${entityIndex + 1}`, index: entityIndex++, points: [] }
      }
      continue
    }
    if (type === 'VERTEX' && pendingPoly) {
      const vx = numericField(groups, 10, NaN), vy = numericField(groups, 20, NaN)
      if (Number.isFinite(vx) && Number.isFinite(vy)) pendingPoly.points.push([vx, vy])
      continue
    }
    if (type === 'SEQEND' && pendingPoly) {
      const poly = pendingPoly; pendingPoly = undefined
      const pts = poly.points, segTotal = poly.closed ? pts.length : pts.length - 1
      for (let i = 0; i < segTotal; i++) {
        const start = pts[i], end = pts[(i + 1) % pts.length]
        if (!start || !end) continue
        const len = Math.hypot(end[0] - start[0], end[1] - start[1])
        if (!Number.isFinite(len) || len < 1e-6) continue
        segments.push({ entityId: poly.entityId, entityType: 'LWPOLYLINE', layer: poly.layer, entityIndex: poly.index, segmentIndex: i, start, end })
        addTo(geometryLayers, poly.layer)
      }
      continue
    }

    const index = entityIndex++, layer = field(groups, 8) || '0', layout = field(groups, 410)?.toUpperCase()
    addTo(layers, layer)
    if (numericField(groups, 67, 0) !== 0 || (layout && layout !== 'MODEL' && layout !== '*MODEL_SPACE')) continue
    const source = { entityId: field(groups, 5) || `entity-${index + 1}`, entityType: type, layer }

    if (type === 'INSERT') {
      const blockName = field(groups, 2), key = blockName?.toUpperCase()
      const localSegs = key && !externalBlocks.has(key) ? localBlocks.get(key) : undefined
      if (localSegs && localSegs.length > 0) {
        const tx = numericField(groups, 10, 0), ty = numericField(groups, 20, 0)
        const sx = numericField(groups, 41, 1), sy = numericField(groups, 42, 1)
        const rot = (numericField(groups, 50, 0) * Math.PI) / 180, cos = Math.cos(rot), sin = Math.sin(rot)
        const xform = (p: Vec2): Vec2 => { const px = p[0] * sx, py = p[1] * sy; return [tx + px * cos - py * sin, ty + px * sin + py * cos] }
        localSegs.forEach((seg, segIdx) => {
          const start = xform(seg.start), end = xform(seg.end), len = Math.hypot(end[0] - start[0], end[1] - start[1])
          if (!Number.isFinite(len) || len < 1e-6) return
          const effLayer = seg.layer === '0' ? layer : seg.layer
          addTo(layers, effLayer); addTo(geometryLayers, effLayer)
          segments.push({ entityId: source.entityId, entityType: 'LINE', layer: effLayer, entityIndex: index, segmentIndex: segIdx, start, end })
        })
        continue
      }
      const diagnostic: DxfDiagnostic = { ...source, code: 'unsupported-entity', message: '已跳过不支持的 DXF 实体 INSERT。' }
      diagnostics.push(diagnostic)
      if (blockName) blockInserts.push({ diagnostic, blockName })
      continue
    }

    if (type !== 'LINE' && type !== 'LWPOLYLINE') {
      diagnostics.push(type === 'XREF'
        ? { ...source, code: 'external-reference', message: '未加载外部参照 XREF。' }
        : { ...source, code: 'unsupported-entity', message: `已跳过不支持的 DXF 实体 ${type}。` })
      continue
    }

    const report: DiagnosticWriter = (code, message, segmentIndex) =>
      diagnostics.push({ ...source, code, message, ...(segmentIndex !== undefined ? { segmentIndex } : {}) })
    const write: SegmentWriter = (start, end, segmentIndex) => {
      const dx = end[0] - start[0], dy = end[1] - start[1], len = Math.hypot(dx, dy)
      if (!Number.isFinite(dx) || !Number.isFinite(dy) || !Number.isFinite(len)) return report('invalid-geometry', '已跳过坐标或长度溢出的极端线段。', segmentIndex)
      if (len === 0) return report('invalid-geometry', '已跳过零长度线段。', segmentIndex)
      if (segments.length >= MAX_DXF_SEGMENTS) throw new Error('DXF segment count exceeds the limit')
      addTo(geometryLayers, layer)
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
  const result = { assetId: safeAssetId, units, layers: [...layers.values()], geometryLayers: [...geometryLayers.values()], segments, diagnostics }
  return { ...result, proposals: filterDxfWallProposals(result) }
}
