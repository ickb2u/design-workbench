import {
  SCENE_COORDINATES, SCENE_SCHEMA_VERSION, validateFloorplanSceneIR,
  type CameraSpec, type FloorplanSceneIR, type QuaternionXyzw, type SceneVertex, type SceneWall, type Vec2, type Vec3
} from '../sceneContract'

export interface RawWallSegment { start: Vec2; end: Vec2; layer?: string }
export interface BuildSceneFromSegmentsOptions {
  sceneId: string; sourceAssetId: string; calibrationRevision?: number; wallHeightMm?: number
  defaultThicknessMm?: number; minWallLengthMm?: number; snapToleranceMm?: number; normalizeOrigin?: boolean
}
export interface BuiltSceneReport {
  scene: FloorplanSceneIR; pairedDoubleWalls: number; singleWalls: number
  detectedThicknessesMm: number[]; wallCount: number; vertexCount: number
}
interface CenterlineWall { ax: number; ay: number; bx: number; by: number; thicknessMm: number }

export function lookAtQuat(eyeMm: Vec3, targetMm: Vec3): QuaternionXyzw {
  const dx = targetMm[0] - eyeMm[0], dy = targetMm[1] - eyeMm[1], dz = targetMm[2] - eyeMm[2]
  const fLen = Math.hypot(dx, dy, dz) || 1
  const fx = dx / fLen, fy = dy / fLen, fz = dz / fLen
  const rLen = Math.hypot(fy, -fx) || 1
  const rx = fy / rLen, ry = -fx / rLen, rz = 0
  const ux = ry * fz - rz * fy, uy = rz * fx - rx * fz, uz = rx * fy - ry * fx
  const m00 = rx, m01 = ux, m02 = -fx, m10 = ry, m11 = uy, m12 = -fy, m20 = rz, m21 = uz, m22 = -fz
  const trace = m00 + m11 + m22
  let qx = 0, qy = 0, qz = 0, qw = 1
  if (trace > 0) {
    const s = Math.sqrt(trace + 1) * 2
    qw = 0.25 * s; qx = (m21 - m12) / s; qy = (m02 - m20) / s; qz = (m10 - m01) / s
  } else if (m00 > m11 && m00 > m22) {
    const s = Math.sqrt(1 + m00 - m11 - m22) * 2
    qw = (m21 - m12) / s; qx = 0.25 * s; qy = (m01 + m10) / s; qz = (m02 + m20) / s
  } else if (m11 > m22) {
    const s = Math.sqrt(1 + m11 - m00 - m22) * 2
    qw = (m02 - m20) / s; qx = (m01 + m10) / s; qy = 0.25 * s; qz = (m12 + m21) / s
  } else {
    const s = Math.sqrt(1 + m22 - m00 - m11) * 2
    qw = (m10 - m01) / s; qx = (m02 + m20) / s; qy = (m12 + m21) / s; qz = 0.25 * s
  }
  const n = Math.hypot(qx, qy, qz, qw) || 1
  return [qx / n, qy / n, qz / n, qw / n]
}

function snapOrthogonal(start: Vec2, end: Vec2): [Vec2, Vec2] {
  const dx = end[0] - start[0], dy = end[1] - start[1]
  if (Math.hypot(dx, dy) < 1e-3) return [start, end]
  const deg = (Math.atan2(Math.abs(dy), Math.abs(dx)) * 180) / Math.PI
  if (deg <= 3) { const y = (start[1] + end[1]) / 2; return [[start[0], y], [end[0], y]] }
  if (deg >= 87) { const x = (start[0] + end[0]) / 2; return [[x, start[1]], [x, end[1]]] }
  return [start, end]
}

function pairParallelDoubleLines(segs: Array<{ a: Vec2; b: Vec2 }>, defaultThicknessMm: number, minWallLengthMm: number) {
  const used = new Set<number>(), walls: CenterlineWall[] = []
  let pairedDoubleWalls = 0, singleWalls = 0
  const meta = segs.map((s) => {
    const dx = s.b[0] - s.a[0], dy = s.b[1] - s.a[1], len = Math.hypot(dx, dy) || 1
    let ux = dx / len, uy = dy / len
    if (ux < -1e-6 || (Math.abs(ux) <= 1e-6 && uy < 0)) { ux = -ux; uy = -uy }
    return { ...s, len, ux, uy, nx: -uy, ny: ux }
  })
  const order = meta.map((_, i) => i).sort((i, j) => meta[j].len - meta[i].len)

  for (const i of order) {
    if (used.has(i)) continue
    const si = meta[i]
    if (si.len < 300) continue
    let bestJ = -1, bestScore = Infinity, bestDist = 0, bestSpan: [number, number] = [0, 0]
    const p1 = si.a[0] * si.ux + si.a[1] * si.uy, p2 = si.b[0] * si.ux + si.b[1] * si.uy
    const iMin = Math.min(p1, p2), iMax = Math.max(p1, p2), nI = si.a[0] * si.nx + si.a[1] * si.ny

    for (const j of order) {
      if (j === i || used.has(j)) continue
      const sj = meta[j]
      if (sj.len < 300 || Math.abs(si.ux * sj.ux + si.uy * sj.uy) < 0.996) continue
      const dist = Math.abs(sj.a[0] * si.nx + sj.a[1] * si.ny - nI)
      if (dist < 80 || dist > 420) continue
      const q1 = sj.a[0] * si.ux + sj.a[1] * si.uy, q2 = sj.b[0] * si.ux + sj.b[1] * si.uy
      const jMin = Math.min(q1, q2), jMax = Math.max(q1, q2)
      if (Math.min(iMax, jMax) - Math.max(iMin, jMin) < Math.min(400, Math.min(si.len, sj.len) * 0.55)) continue
      const score = dist + Math.abs(iMin - jMin) * 0.15 + Math.abs(iMax - jMax) * 0.15
      if (score < bestScore) { bestScore = score; bestJ = j; bestDist = dist; bestSpan = [Math.min(iMin, jMin), Math.max(iMax, jMax)] }
    }

    if (bestJ >= 0) {
      used.add(i); used.add(bestJ)
      const sj = meta[bestJ], nMid = (nI + sj.a[0] * si.nx + sj.a[1] * si.ny) / 2
      const [t0, t1] = bestSpan, thicknessMm = Math.max(80, Math.min(450, Math.round(bestDist / 10) * 10))
      walls.push({ ax: si.ux * t0 + si.nx * nMid, ay: si.uy * t0 + si.ny * nMid, bx: si.ux * t1 + si.nx * nMid, by: si.uy * t1 + si.ny * nMid, thicknessMm })
      pairedDoubleWalls++
    } else if (si.len >= minWallLengthMm) {
      used.add(i)
      walls.push({ ax: si.a[0], ay: si.a[1], bx: si.b[0], by: si.b[1], thicknessMm: defaultThicknessMm })
      singleWalls++
    }
  }
  return { walls, pairedDoubleWalls, singleWalls }
}

const finiteOr = (v: unknown, def: number, minValid = -Infinity): number =>
  typeof v === 'number' && Number.isFinite(v) && v >= minValid ? v : def

export function buildSceneFromSegments(rawSegments: readonly RawWallSegment[], options: BuildSceneFromSegmentsOptions): BuiltSceneReport {
  const wallHeightMm = Math.max(2000, Math.min(6500, Math.round(finiteOr(options.wallHeightMm, 2800))))
  const defaultThicknessMm = Math.max(80, Math.min(450, Math.round(finiteOr(options.defaultThicknessMm, 120))))
  const minWallLengthMm = typeof options.minWallLengthMm === 'number' && Number.isFinite(options.minWallLengthMm) && options.minWallLengthMm > 0 ? options.minWallLengthMm : 500
  const snapTol = finiteOr(options.snapToleranceMm, 180, 0)

  const cleaned: Array<{ a: Vec2; b: Vec2 }> = []
  for (const s of rawSegments) {
    if (![s.start[0], s.start[1], s.end[0], s.end[1]].every(Number.isFinite)) continue
    if (Math.hypot(s.end[0] - s.start[0], s.end[1] - s.start[1]) < 240) continue
    const [a, b] = snapOrthogonal(s.start, s.end)
    cleaned.push({ a, b })
  }
  if (!cleaned.length) throw new Error('没有可用的有效墙体线段，请确认已选中包含墙体的图层或先执行识墙')

  const { walls: paired, pairedDoubleWalls, singleWalls } = pairParallelDoubleLines(cleaned, defaultThicknessMm, minWallLengthMm)
  if (!paired.length) throw new Error('未能合成有效墙体中心线，请调低最小墙长或检查输入单位')

  let minX = Infinity, minY = Infinity
  for (const w of paired) { minX = Math.min(minX, w.ax, w.bx); minY = Math.min(minY, w.ay, w.by) }
  const shiftX = options.normalizeOrigin === false ? 0 : Math.round(minX)
  const shiftY = options.normalizeOrigin === false ? 0 : Math.round(minY)
  const shifted: CenterlineWall[] = paired.map((w) => ({
    ax: Math.round(w.ax - shiftX), ay: Math.round(w.ay - shiftY),
    bx: Math.round(w.bx - shiftX), by: Math.round(w.by - shiftY), thicknessMm: w.thicknessMm
  }))

  // Snap near-orthogonal wall endpoints to close corner gaps
  for (let i = 0; i < shifted.length; i++) {
    const wi = shifted[i], lenI = Math.hypot(wi.bx - wi.ax, wi.by - wi.ay) || 1
    const uix = (wi.bx - wi.ax) / lenI, uiy = (wi.by - wi.ay) / lenI
    for (const endKind of ['a', 'b'] as const) {
      const ex = endKind === 'a' ? wi.ax : wi.bx, ey = endKind === 'a' ? wi.ay : wi.by
      for (let j = 0; j < shifted.length; j++) {
        if (i === j) continue
        const wj = shifted[j], lenJ = Math.hypot(wj.bx - wj.ax, wj.by - wj.ay) || 1
        const ujx = (wj.bx - wj.ax) / lenJ, ujy = (wj.by - wj.ay) / lenJ
        if (Math.abs(uix * ujx + uiy * ujy) > 0.25) continue
        const proj = (ex - wj.ax) * ujx + (ey - wj.ay) * ujy
        if (proj < -snapTol || proj > lenJ + snapTol) continue
        const cl = Math.max(0, Math.min(lenJ, proj)), px = wj.ax + ujx * cl, py = wj.ay + ujy * cl
        const dist = Math.hypot(ex - px, ey - py)
        if (dist > 1 && dist <= snapTol) {
          if (endKind === 'a') { wi.ax = Math.round(px); wi.ay = Math.round(py) }
          else { wi.bx = Math.round(px); wi.by = Math.round(py) }
          break
        }
      }
    }
  }

  // Collect T-junction and cross-intersection split parameters (35mm margin)
  const splitParams: number[][] = shifted.map(() => [0, 1])
  for (let i = 0; i < shifted.length; i++) {
    const wi = shifted[i], dxi = wi.bx - wi.ax, dyi = wi.by - wi.ay, lenI = Math.hypot(dxi, dyi) || 1
    const uix = dxi / lenI, uiy = dyi / lenI
    for (let j = 0; j < shifted.length; j++) {
      if (i === j) continue
      const wj = shifted[j]
      for (const [px, py] of [[wj.ax, wj.ay], [wj.bx, wj.by]]) {
        const proj = (px - wi.ax) * uix + (py - wi.ay) * uiy
        if (proj >= 35 && proj <= lenI - 35 && Math.hypot(px - (wi.ax + uix * proj), py - (wi.ay + uiy * proj)) <= 40) {
          splitParams[i].push(proj / lenI)
        }
      }
      if (j > i) {
        const dxj = wj.bx - wj.ax, dyj = wj.by - wj.ay, lenJ = Math.hypot(dxj, dyj) || 1
        const denom = dxi * dyj - dyi * dxj
        if (Math.abs(denom) > 1e-3) {
          const ti = ((wj.ax - wi.ax) * dyj - (wj.ay - wi.ay) * dxj) / denom
          const tj = ((wj.ax - wi.ax) * dyi - (wj.ay - wi.ay) * dxi) / denom
          if (ti * lenI >= 35 && (1 - ti) * lenI >= 35 && tj * lenJ >= 35 && (1 - tj) * lenJ >= 35) {
            splitParams[i].push(ti); splitParams[j].push(tj)
          }
        }
      }
    }
  }

  // Weld vertices (5mm grid, 35mm weld tolerance) & deduplicate edges
  const vertices: SceneVertex[] = []
  const getOrAddVertex = (x: number, y: number): string => {
    const rx = Math.round(x / 5) * 5, ry = Math.round(y / 5) * 5
    const hit = vertices.find((v) => Math.hypot(v.xMm - rx, v.yMm - ry) <= 35)
    if (hit) return hit.vertexId
    const vertexId = `v_${vertices.length + 1}`
    vertices.push({ vertexId, xMm: rx, yMm: ry })
    return vertexId
  }

  const walls: SceneWall[] = [], edgeSet = new Set<string>(), thicknesses = new Set<number>()
  for (let i = 0; i < shifted.length; i++) {
    const wi = shifted[i]
    const ts = [...new Set(splitParams[i].map((t) => Math.round(t * 10000) / 10000))].sort((a, b) => a - b)
    for (let k = 0; k < ts.length - 1; k++) {
      const t0 = ts[k], t1 = ts[k + 1]
      const ax = wi.ax + (wi.bx - wi.ax) * t0, ay = wi.ay + (wi.by - wi.ay) * t0
      const bx = wi.ax + (wi.bx - wi.ax) * t1, by = wi.ay + (wi.by - wi.ay) * t1
      if (Math.hypot(bx - ax, by - ay) < 320) continue
      const va = getOrAddVertex(ax, ay), vb = getOrAddVertex(bx, by)
      const edgeKey = va < vb ? `${va}:${vb}` : `${vb}:${va}`
      if (va === vb || edgeSet.has(edgeKey)) continue
      edgeSet.add(edgeKey); thicknesses.add(wi.thicknessMm)
      walls.push({ wallId: `w_${walls.length + 1}`, startVertexId: va, endVertexId: vb, thicknessMm: wi.thicknessMm, heightMm: wallHeightMm })
    }
  }

  const usedVerts = new Set(walls.flatMap((w) => [w.startVertexId, w.endVertexId]))
  const finalVertices = vertices.filter((v) => usedVerts.has(v.vertexId))
  if (!walls.length || !finalVertices.length) {
    throw new Error('过滤短墙与重复边后无剩余有效墙体，请调低最小墙长或检查输入线段比例')
  }

  const xs = finalVertices.map((v) => v.xMm), ys = finalVertices.map((v) => v.yMm)
  const bMinX = Math.min(...xs), bMaxX = Math.max(...xs), bMinY = Math.min(...ys), bMaxY = Math.max(...ys)
  const cx = Math.round((bMinX + bMaxX) / 2), cy = Math.round((bMinY + bMaxY) / 2)
  const eyeZ = Math.min(1650, Math.round(wallHeightMm * 0.56))
  const mkCam = (cameraId: string, eye: Vec3): CameraSpec => ({
    cameraId, cameraRevision: 1, positionMm: eye, orientationXyzw: lookAtQuat(eye, [cx, cy, Math.round(eyeZ * 0.85)]),
    projection: 'perspective', verticalFovDeg: 54, nearMm: 100, farMm: 30000
  })

  const scene = validateFloorplanSceneIR({
    schemaVersion: SCENE_SCHEMA_VERSION, sceneId: options.sceneId, revision: 1, coordinates: SCENE_COORDINATES,
    source: { assetId: options.sourceAssetId, calibrationRevision: options.calibrationRevision ?? 1 },
    level: { levelId: '1F', elevationMm: 0 }, vertices: finalVertices, walls, openings: [], furnitureBoxes: [],
    cameras: [
      mkCam('camera-a', [Math.round(bMinX + (bMaxX - bMinX) * 0.16), Math.round(bMinY + (bMaxY - bMinY) * 0.16), eyeZ]),
      mkCam('camera-b', [Math.round(bMaxX - (bMaxX - bMinX) * 0.16), Math.round(bMinY + (bMaxY - bMinY) * 0.18), eyeZ])
    ]
  })
  return { scene, pairedDoubleWalls, singleWalls, detectedThicknessesMm: [...thicknesses].sort((a, b) => a - b), wallCount: walls.length, vertexCount: finalVertices.length }
}
