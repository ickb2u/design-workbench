import { SCENE_SCHEMA_VERSION, validateCalibration, validateWallProposal, type Calibration, type Vec2, type WallProposal } from '../sceneContract'

export const WALL_DETECTOR_VERSION = 'bitmap-axis-bands-1'
const MIN_LENGTH_MM = 600, MIN_THICKNESS_MM = 75, MAX_THICKNESS_MM = 600, THICKNESS_BIN_MM = 25

interface Run { from: number; to: number }
interface Track { near: number; runs: Run[] }
interface Band extends Run { near: number; far: number; consistency: number }
interface Candidate extends Band { confidence: WallProposal['confidence'] }
interface Pair extends Band { first: Band; second: Band; overlap: number; mismatch: number; thicknessMm: number; bin: number }

const overlap = (a: Run, b: Run) => Math.max(0, Math.min(a.to, b.to) - Math.max(a.from, b.from))
const overlapRatio = (a: Run, b: Run) => overlap(a, b) / Math.max(a.to - a.from, b.to - b.from)
const median = (vals: number[]) => { vals.sort((a, b) => a - b); return vals[Math.floor(vals.length / 2)] }

function inkThreshold(hist: Uint32Array, count: number, sum: number): number {
  let darkCount = 0, darkSum = 0, bestVar = 0, threshold = -1
  for (let shade = 0; shade < 255; shade++) {
    darkCount += hist[shade]; darkSum += hist[shade] * shade
    if (darkCount === 0 || darkCount === count || hist[shade] === 0) continue
    const darkMean = darkSum / darkCount, lightMean = (sum - darkSum) / (count - darkCount), contrast = lightMean - darkMean
    const variance = darkCount * (count - darkCount) * contrast ** 2
    if (variance > bestVar) { bestVar = variance; threshold = contrast >= 30 ? Math.min(210, Math.floor((darkMean + lightMean) / 2)) : -1 }
  }
  return threshold
}

function thresholdLuma(luma: ArrayLike<number>, size: number): Uint8Array | undefined {
  const hist = new Uint32Array(256)
  let sum = 0
  for (let i = 0; i < size; i++) {
    const s = luma[i]
    if (!Number.isFinite(s) || s < 0 || s > 255) throw new RangeError('Wall detection expects luminance samples in [0, 255]')
    const shade = Math.floor(s)
    hist[shade]++; sum += shade
  }
  const threshold = inkThreshold(hist, size, sum)
  if (threshold < 0) return
  const mask = new Uint8Array(size)
  for (let i = 0; i < size; i++) mask[i] = Number(Math.floor(luma[i]) <= threshold)
  return mask
}

function finishTrack(track: Track, far: number): Band {
  const from = median(track.runs.map((r) => r.from)), to = median(track.runs.map((r) => r.to))
  const consistency = track.runs.reduce((t, r) => t + overlapRatio(r, { from, to }), 0) / track.runs.length
  return { from, to, near: track.near, far, consistency }
}

function scanBands(mask: Uint8Array, width: number, height: number, horizontal: boolean, alongMmPerPx: number): Band[] {
  const alongSize = horizontal ? width : height, acrossSize = horizontal ? height : width, stride = horizontal ? 1 : width
  const minLength = Math.max(12, Math.ceil(MIN_LENGTH_MM / alongMmPerPx))
  if (minLength > alongSize) return []
  const bands: Band[] = []
  let previous: Track[] = []
  for (let across = 0; across < acrossSize; across++) {
    const off = horizontal ? across * width : across, next: Track[] = [], continued = new Set<Track>()
    let prevIdx = 0
    for (let from = 0; from < alongSize;) {
      if (!mask[off + from * stride]) { from++; continue }
      let to = from + 1, missing = 0
      while (to < alongSize) {
        if (mask[off + to * stride]) to++
        else if (alongMmPerPx <= 30 && to + 1 < alongSize && mask[off + (to + 1) * stride]) { missing++; to += 2 }
        else break
      }
      const run = { from, to }
      from = to
      if (to - run.from < minLength || missing > (to - run.from) * 0.06) continue
      while (prevIdx < previous.length && previous[prevIdx].runs.at(-1)!.to <= run.from) prevIdx++
      let track: Track | undefined
      for (let i = prevIdx; i < previous.length; i++) {
        const cand = previous[i], last = cand.runs.at(-1)!
        if (last.from >= run.to) break
        if (overlapRatio(run, last) >= 0.6) { track = cand; continued.add(cand); break }
      }
      track ??= { near: across, runs: [] }
      track.runs.push(run); next.push(track)
    }
    for (const t of previous) if (!continued.has(t)) bands.push(finishTrack(t, across))
    previous = next
  }
  for (const t of previous) bands.push(finishTrack(t, acrossSize))
  return bands.sort((a, b) => a.near - b.near || a.from - b.from)
}

function findCandidates(bands: Band[], alongScale: number, acrossScale: number): Candidate[] {
  const strokes = bands.filter((b) => b.far - b.near <= 3 || (b.far - b.near) * acrossScale < MIN_THICKNESS_MM)
  const thicknessSupport = new Map<number, number>(), pairs: Pair[] = []
  for (let i = 0; i < strokes.length; i++) {
    const first = strokes[i]
    for (let j = i + 1; j < strokes.length; j++) {
      const second = strokes[j]
      if ((second.near - first.near) * acrossScale > MAX_THICKNESS_MM) break
      const gap = second.near - first.far, widthPx = second.far - first.near, thicknessMm = widthPx * acrossScale
      if (gap < Math.max(1, (widthPx - 1) * 0.45) || thicknessMm < MIN_THICKNESS_MM || thicknessMm > MAX_THICKNESS_MM) continue
      const shared = overlapRatio(first, second), from = Math.max(first.from, second.from), to = Math.min(first.to, second.to)
      if (shared < 0.6 || (to - from) * alongScale < Math.max(MIN_LENGTH_MM, 3 * thicknessMm)) continue
      const mismatch = Math.max(Math.abs(first.from - second.from), Math.abs(first.to - second.to)) * alongScale
      const bin = Math.round(thicknessMm / THICKNESS_BIN_MM)
      if (shared >= 0.85 && mismatch <= thicknessMm) thicknessSupport.set(bin, (thicknessSupport.get(bin) ?? 0) + 1)
      pairs.push({ first, second, from, to, overlap: shared, mismatch, thicknessMm, bin, near: first.near, far: second.far, consistency: Math.min(first.consistency, second.consistency) })
    }
  }
  const score = (p: Pair) => {
    const sup = (thicknessSupport.get(p.bin - 1) ?? 0) + (thicknessSupport.get(p.bin) ?? 0) + (thicknessSupport.get(p.bin + 1) ?? 0)
    return p.overlap + p.consistency * 0.2 + Math.min(3, sup) * 0.015 - Math.min(1, p.mismatch / p.thicknessMm) * 0.16 - p.thicknessMm * 0.0001
  }
  pairs.sort((a, b) => score(b) - score(a) || a.thicknessMm - b.thicknessMm)

  const candidates: Candidate[] = [], pairedExtents = new Map<Band, Run[]>()
  for (const p of pairs) {
    const u1 = pairedExtents.get(p.first) ?? [], u2 = pairedExtents.get(p.second) ?? []
    if (u1.some((r) => overlap(r, p) > 0) || u2.some((r) => overlap(r, p) > 0)) continue
    u1.push(p); u2.push(p); pairedExtents.set(p.first, u1); pairedExtents.set(p.second, u2)
    const lenMm = (p.to - p.from) * alongScale
    const high = p.overlap >= 0.85 && p.mismatch <= p.thicknessMm && p.consistency >= 0.85 && lenMm >= Math.max(900, 4 * p.thicknessMm)
    candidates.push({ ...p, confidence: high ? 'high' : p.overlap >= 0.73 && p.consistency >= 0.75 ? 'medium' : 'low' })
  }
  for (const b of bands) {
    if (pairedExtents.has(b)) continue
    const widthPx = b.far - b.near, thicknessMm = widthPx * acrossScale, lenMm = (b.to - b.from) * alongScale
    if (widthPx < 3 || thicknessMm < MIN_THICKNESS_MM || thicknessMm > MAX_THICKNESS_MM || lenMm < Math.max(MIN_LENGTH_MM, 3 * thicknessMm)) continue
    const high = widthPx >= 4 && b.consistency >= 0.85 && lenMm >= Math.max(900, 4 * thicknessMm)
    candidates.push({ ...b, confidence: high ? 'high' : b.consistency >= 0.75 ? 'medium' : 'low' })
  }
  return candidates.sort((a, b) => a.near - b.near || a.from - b.from || a.far - b.far || a.to - b.to)
}

function assetKey(assetId: string): string {
  let hash = 2166136261
  for (let i = 0; i < assetId.length; i++) hash = Math.imul(hash ^ assetId.charCodeAt(i), 16777619)
  return (hash >>> 0).toString(36)
}

export function detectWallProposalsFromLuma(
  luma: ArrayLike<number>, width: number, height: number, assetId: string, calibration: Calibration
): WallProposal[] {
  const size = width * height
  if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width <= 0 || height <= 0 || !Number.isSafeInteger(size) || luma.length !== size) {
    throw new RangeError('Wall detection expects one luminance sample per source pixel')
  }
  validateCalibration(calibration)
  const mask = thresholdLuma(luma, size)
  if (!mask) return []
  const est = Math.min(32, 6000 / Math.min(width, height))
  const [a, b, c, d] = calibration.status === 'confirmed' ? calibration.sourceToWorld : [est, 0, 0, est]
  const areaScale = Math.abs(a * d - b * c), key = assetKey(assetId), proposals: WallProposal[] = []
  for (const horizontal of [true, false]) {
    const alongScale = horizontal ? Math.hypot(a, b) : Math.hypot(c, d), acrossScale = areaScale / alongScale
    for (const { from, to, near, far, confidence } of findCandidates(scanBands(mask, width, height, horizontal, alongScale), alongScale, acrossScale)) {
      const center = (near + far) / 2
      const sourceSegment: [Vec2, Vec2] = horizontal ? [[from, center], [to, center]] : [[center, from], [center, to]]
      const region = horizontal ? { x: from, y: near, width: to - from, height: far - near } : { x: near, y: from, width: far - near, height: to - from }
      proposals.push(validateWallProposal({
        schemaVersion: SCENE_SCHEMA_VERSION,
        proposalId: `wall-${key}-${calibration.revision}-${horizontal ? 'h' : 'v'}-${from}-${to}-${near}-${far}`,
        sourceAssetId: assetId, calibrationRevision: calibration.revision, detectorVersion: WALL_DETECTOR_VERSION,
        sourceSegment, evidence: { kind: 'bitmap', page: 0, region }, confidence, status: 'pending'
      }))
    }
  }
  return proposals
}
