import {
  SCENE_SCHEMA_VERSION,
  validateCalibration,
  validateWallProposal,
  type Calibration,
  type Vec2,
  type WallProposal
} from '../sceneContract'

export const WALL_DETECTOR_VERSION = 'bitmap-axis-bands-1'

const MIN_LENGTH_MM = 600
const MIN_THICKNESS_MM = 75
const MAX_THICKNESS_MM = 600
const THICKNESS_BIN_MM = 25

// Along-axis extents and transverse extents use half-open original pixel bounds.
interface Run {
  from: number
  to: number
}

interface Track {
  near: number
  runs: Run[]
}

interface Band extends Run {
  near: number
  far: number
  consistency: number
}

interface Candidate extends Band {
  confidence: WallProposal['confidence']
}

interface Pair extends Band {
  first: Band
  second: Band
  overlap: number
  mismatch: number
  thicknessMm: number
  bin: number
}

function inkThreshold(histogram: Uint32Array, count: number, sum: number): number {
  let darkCount = 0
  let darkSum = 0
  let bestVariance = 0
  let threshold = -1
  for (let shade = 0; shade < 255; shade++) {
    darkCount += histogram[shade]
    darkSum += histogram[shade] * shade
    if (darkCount === 0 || darkCount === count || histogram[shade] === 0) continue
    const darkMean = darkSum / darkCount
    const lightMean = (sum - darkSum) / (count - darkCount)
    const contrast = lightMean - darkMean
    const variance = darkCount * (count - darkCount) * contrast ** 2
    if (variance > bestVariance) {
      bestVariance = variance
      threshold = contrast >= 30 ? Math.min(210, Math.floor((darkMean + lightMean) / 2)) : -1
    }
  }
  return threshold
}

function thresholdLuma(luma: ArrayLike<number>, size: number): Uint8Array | undefined {
  const histogram = new Uint32Array(256)
  let sum = 0
  for (let index = 0; index < size; index++) {
    const sample = luma[index]
    if (!Number.isFinite(sample) || sample < 0 || sample > 255) {
      throw new RangeError('Wall detection expects luminance samples in [0, 255]')
    }
    const shade = Math.floor(sample)
    histogram[shade]++
    sum += shade
  }
  const threshold = inkThreshold(histogram, size, sum)
  if (threshold < 0) return
  const mask = new Uint8Array(size)
  for (let index = 0; index < size; index++) mask[index] = Number(Math.floor(luma[index]) <= threshold)
  return mask
}

function overlap(first: Run, second: Run): number {
  return Math.max(0, Math.min(first.to, second.to) - Math.max(first.from, second.from))
}

function overlapRatio(first: Run, second: Run): number {
  return overlap(first, second) / Math.max(first.to - first.from, second.to - second.from)
}

function median(values: number[]): number {
  values.sort((first, second) => first - second)
  return values[Math.floor(values.length / 2)]
}

function finishTrack(track: Track, far: number): Band {
  const from = median(track.runs.map((run) => run.from))
  const to = median(track.runs.map((run) => run.to))
  const consistency = track.runs.reduce((total, run) => total + overlapRatio(run, { from, to }), 0) / track.runs.length
  return { from, to, near: track.near, far, consistency }
}

function scanBands(
  mask: Uint8Array,
  width: number,
  height: number,
  horizontal: boolean,
  alongMmPerPx: number
): Band[] {
  const alongSize = horizontal ? width : height
  const acrossSize = horizontal ? height : width
  const stride = horizontal ? 1 : width
  const minLength = Math.max(12, Math.ceil(MIN_LENGTH_MM / alongMmPerPx))
  if (minLength > alongSize) return []

  const bands: Band[] = []
  let previous: Track[] = []
  for (let across = 0; across < acrossSize; across++) {
    const offset = horizontal ? across * width : across
    const next: Track[] = []
    const continued = new Set<Track>()
    let previousIndex = 0
    for (let from = 0; from < alongSize;) {
      if (!mask[offset + from * stride]) {
        from++
        continue
      }
      let to = from + 1
      // Forgive a single scan speck at fine resolutions, keeping architectural breaks separate.
      let missing = 0
      while (to < alongSize) {
        if (mask[offset + to * stride]) {
          to++
        } else if (alongMmPerPx <= 30 && to + 1 < alongSize && mask[offset + (to + 1) * stride]) {
          missing++
          to += 2
        } else break
      }
      const run = { from, to }
      from = to
      if (to - run.from < minLength || missing > (to - run.from) * 0.06) continue

      while (previousIndex < previous.length && previous[previousIndex].runs.at(-1)!.to <= run.from) previousIndex++
      let track: Track | undefined
      for (let index = previousIndex; index < previous.length; index++) {
        const candidate = previous[index]
        const last = candidate.runs.at(-1)!
        if (last.from >= run.to) break
        // A majority of both disjoint runs makes the association unambiguous at a corner.
        if (overlapRatio(run, last) >= 0.6) {
          track = candidate
          continued.add(candidate)
          break
        }
      }
      track ??= { near: across, runs: [] }
      track.runs.push(run)
      next.push(track)
    }
    for (const track of previous) {
      if (!continued.has(track)) bands.push(finishTrack(track, across))
    }
    previous = next
  }
  for (const track of previous) bands.push(finishTrack(track, acrossSize))
  return bands.sort((first, second) => first.near - second.near || first.from - second.from)
}

function findCandidates(bands: Band[], alongScale: number, acrossScale: number): Candidate[] {
  const isStroke = (band: Band) => band.far - band.near <= 3 || (band.far - band.near) * acrossScale < MIN_THICKNESS_MM
  const strokes = bands.filter(isStroke)
  const thicknessSupport = new Map<number, number>()
  const pairs: Pair[] = []
  for (let index = 0; index < strokes.length; index++) {
    const first = strokes[index]
    for (let other = index + 1; other < strokes.length; other++) {
      const second = strokes[other]
      if ((second.near - first.near) * acrossScale > MAX_THICKNESS_MM) break
      const gap = second.near - first.far
      const widthPx = second.far - first.near
      const thicknessMm = widthPx * acrossScale
      if (gap < Math.max(1, (widthPx - 1) * 0.45) || thicknessMm < MIN_THICKNESS_MM || thicknessMm > MAX_THICKNESS_MM) continue

      const shared = overlapRatio(first, second)
      const from = Math.max(first.from, second.from)
      const to = Math.min(first.to, second.to)
      const lengthMm = (to - from) * alongScale
      if (shared < 0.6 || lengthMm < Math.max(MIN_LENGTH_MM, 3 * thicknessMm)) continue
      const mismatch = Math.max(Math.abs(first.from - second.from), Math.abs(first.to - second.to)) * alongScale
      const bin = Math.round(thicknessMm / THICKNESS_BIN_MM)
      if (shared >= 0.85 && mismatch <= thicknessMm) thicknessSupport.set(bin, (thicknessSupport.get(bin) ?? 0) + 1)
      pairs.push({
        first, second, from, to, overlap: shared, mismatch, thicknessMm, bin,
        near: first.near, far: second.far,
        consistency: Math.min(first.consistency, second.consistency)
      })
    }
  }

  const pairingScore = (pair: Pair) => {
    const support = (thicknessSupport.get(pair.bin - 1) ?? 0) + (thicknessSupport.get(pair.bin) ?? 0)
      + (thicknessSupport.get(pair.bin + 1) ?? 0)
    return pair.overlap + pair.consistency * 0.2 + Math.min(3, support) * 0.015
      - Math.min(1, pair.mismatch / pair.thicknessMm) * 0.16 - pair.thicknessMm * 0.0001
  }
  pairs.sort((first, second) => pairingScore(second) - pairingScore(first) || first.thicknessMm - second.thicknessMm)

  const candidates: Candidate[] = []
  const pairedExtents = new Map<Band, Run[]>()
  for (const pair of pairs) {
    const firstUsed = pairedExtents.get(pair.first) ?? []
    const secondUsed = pairedExtents.get(pair.second) ?? []
    if (firstUsed.some((run) => overlap(run, pair) > 0) || secondUsed.some((run) => overlap(run, pair) > 0)) continue
    firstUsed.push(pair)
    secondUsed.push(pair)
    pairedExtents.set(pair.first, firstUsed)
    pairedExtents.set(pair.second, secondUsed)
    const lengthMm = (pair.to - pair.from) * alongScale
    const high = pair.overlap >= 0.85 && pair.mismatch <= pair.thicknessMm &&
      pair.consistency >= 0.85 && lengthMm >= Math.max(900, 4 * pair.thicknessMm)
    const confidence = high ? 'high' : pair.overlap >= 0.73 && pair.consistency >= 0.75 ? 'medium' : 'low'
    candidates.push({ ...pair, confidence })
  }
  for (const band of bands) {
    if (pairedExtents.has(band)) continue
    const widthPx = band.far - band.near
    const thicknessMm = widthPx * acrossScale
    const lengthMm = (band.to - band.from) * alongScale
    if (widthPx < 3 || thicknessMm < MIN_THICKNESS_MM || thicknessMm > MAX_THICKNESS_MM ||
        lengthMm < Math.max(MIN_LENGTH_MM, 3 * thicknessMm)) continue
    const high = widthPx >= 4 && band.consistency >= 0.85 && lengthMm >= Math.max(900, 4 * thicknessMm)
    const confidence = high ? 'high' : band.consistency >= 0.75 ? 'medium' : 'low'
    candidates.push({ ...band, confidence })
  }

  return candidates.sort((first, second) =>
    first.near - second.near || first.from - second.from || first.far - second.far || first.to - second.to)
}

function assetKey(assetId: string): string {
  let hash = 2166136261
  for (let index = 0; index < assetId.length; index++) hash = Math.imul(hash ^ assetId.charCodeAt(index), 16777619)
  return (hash >>> 0).toString(36)
}

/** Deterministic H/V candidates for a rectified, top-left 8-bit luminance raster. */
export function detectWallProposalsFromLuma(
  luma: ArrayLike<number>,
  width: number,
  height: number,
  assetId: string,
  calibration: Calibration
): WallProposal[] {
  const size = width * height
  if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width <= 0 || height <= 0 ||
      !Number.isSafeInteger(size) || luma.length !== size) {
    throw new RangeError('Wall detection expects one luminance sample per source pixel')
  }
  validateCalibration(calibration)
  const mask = thresholdLuma(luma, size)
  if (!mask) return []

  // The fallback sizes image heuristics only. The caller still owns physical calibration.
  const estimatedScale = Math.min(32, 6000 / Math.min(width, height))
  const [a, b, c, d] = calibration.status === 'confirmed'
    ? calibration.sourceToWorld
    : [estimatedScale, 0, 0, estimatedScale]
  const areaScale = Math.abs(a * d - b * c)
  const key = assetKey(assetId)
  const proposals: WallProposal[] = []
  for (const horizontal of [true, false]) {
    const alongScale = horizontal ? Math.hypot(a, b) : Math.hypot(c, d)
    const acrossScale = areaScale / alongScale
    const bands = scanBands(mask, width, height, horizontal, alongScale)
    for (const { from, to, near, far, confidence } of findCandidates(bands, alongScale, acrossScale)) {
      const center = (near + far) / 2
      const sourceSegment: [Vec2, Vec2] = horizontal
        ? [[from, center], [to, center]]
        : [[center, from], [center, to]]
      const region = horizontal
        ? { x: from, y: near, width: to - from, height: far - near }
        : { x: near, y: from, width: far - near, height: to - from }
      proposals.push(validateWallProposal({
        schemaVersion: SCENE_SCHEMA_VERSION,
        proposalId: `wall-${key}-${calibration.revision}-${horizontal ? 'h' : 'v'}-${from}-${to}-${near}-${far}`,
        sourceAssetId: assetId,
        calibrationRevision: calibration.revision,
        detectorVersion: WALL_DETECTOR_VERSION,
        sourceSegment,
        evidence: { kind: 'bitmap', page: 0, region },
        confidence,
        status: 'pending'
      }))
    }
  }
  return proposals
}
