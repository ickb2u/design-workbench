/**
 * 工业级 DXF / 平面图线段 → 闭合 3D 体块 (FloorplanSceneIR) 自动转模引擎
 *
 * 核心管线：
 * 1. 正交角度吸附 (<=3°) 与噪点短线过滤
 * 2. 平行双线自动合中线（间距 80–420mm 自动配对并实测还原真实墙厚 thicknessMm）
 * 3. 端点自动焊接（消除双线转角半墙厚缺口）与 T/十字接头自动打断共享顶点
 * 4. 归零原点、应用用户设定层高 (2000–6500mm)、生成双视角默认机位并通过 IR 强校验
 */

import {
  SCENE_COORDINATES,
  SCENE_SCHEMA_VERSION,
  validateFloorplanSceneIR,
  type CameraSpec,
  type FloorplanSceneIR,
  type QuaternionXyzw,
  type SceneVertex,
  type SceneWall,
  type Vec2,
  type Vec3
} from '../sceneContract'

export interface RawWallSegment {
  start: Vec2
  end: Vec2
  layer?: string
}

export interface BuildSceneFromSegmentsOptions {
  sceneId: string
  sourceAssetId: string
  calibrationRevision?: number
  wallHeightMm?: number
  defaultThicknessMm?: number
  minWallLengthMm?: number
  snapToleranceMm?: number
  normalizeOrigin?: boolean
}

export interface BuiltSceneReport {
  scene: FloorplanSceneIR
  pairedDoubleWalls: number
  singleWalls: number
  detectedThicknessesMm: number[]
  wallCount: number
  vertexCount: number
}

interface CenterlineWall {
  ax: number
  ay: number
  bx: number
  by: number
  thicknessMm: number
}

function lookAtQuat(eyeMm: Vec3, targetMm: Vec3): QuaternionXyzw {
  let fx = targetMm[0] - eyeMm[0]
  let fy = targetMm[1] - eyeMm[1]
  let fz = targetMm[2] - eyeMm[2]
  const fLen = Math.hypot(fx, fy, fz) || 1
  fx /= fLen
  fy /= fLen
  fz /= fLen

  // worldUp = (0, 0, 1)
  let rx = fy * 1 - fz * 0
  let ry = fz * 0 - fx * 1
  let rz = fx * 0 - fy * 0
  const rLen = Math.hypot(rx, ry, rz) || 1
  rx /= rLen
  ry /= rLen
  rz /= rLen

  const ux = ry * fz - rz * fy
  const uy = rz * fx - rx * fz
  const uz = rx * fy - ry * fx

  const bx = -fx
  const by = -fy
  const bz = -fz

  // Rotation matrix columns: [r, u, b]
  const m00 = rx, m01 = ux, m02 = bx
  const m10 = ry, m11 = uy, m12 = by
  const m20 = rz, m21 = uz, m22 = bz

  const trace = m00 + m11 + m22
  let qx = 0, qy = 0, qz = 0, qw = 1
  if (trace > 0) {
    const s = Math.sqrt(trace + 1.0) * 2
    qw = 0.25 * s
    qx = (m21 - m12) / s
    qy = (m02 - m20) / s
    qz = (m10 - m01) / s
  } else if (m00 > m11 && m00 > m22) {
    const s = Math.sqrt(1.0 + m00 - m11 - m22) * 2
    qw = (m21 - m12) / s
    qx = 0.25 * s
    qy = (m01 + m10) / s
    qz = (m02 + m20) / s
  } else if (m11 > m22) {
    const s = Math.sqrt(1.0 + m11 - m00 - m22) * 2
    qw = (m02 - m20) / s
    qx = (m01 + m10) / s
    qy = 0.25 * s
    qz = (m12 + m21) / s
  } else {
    const s = Math.sqrt(1.0 + m22 - m00 - m11) * 2
    qw = (m10 - m01) / s
    qx = (m02 + m20) / s
    qy = (m12 + m21) / s
    qz = 0.25 * s
  }
  const n = Math.hypot(qx, qy, qz, qw) || 1
  return [qx / n, qy / n, qz / n, qw / n]
}

function snapOrthogonal(start: Vec2, end: Vec2): [Vec2, Vec2] {
  const dx = end[0] - start[0]
  const dy = end[1] - start[1]
  const len = Math.hypot(dx, dy)
  if (len < 1e-3) return [start, end]
  const deg = (Math.atan2(Math.abs(dy), Math.abs(dx)) * 180) / Math.PI
  if (deg <= 3) {
    const midY = (start[1] + end[1]) / 2
    return [[start[0], midY], [end[0], midY]]
  }
  if (deg >= 87) {
    const midX = (start[0] + end[0]) / 2
    return [[midX, start[1]], [midX, end[1]]]
  }
  return [start, end]
}

/** 平行双线配对合中线（间距 80–420mm） */
function pairParallelDoubleLines(
  segs: Array<{ a: Vec2; b: Vec2 }>,
  defaultThicknessMm: number,
  minWallLengthMm: number
): { walls: CenterlineWall[]; pairedDoubleWalls: number; singleWalls: number } {
  const used = new Set<number>()
  const walls: CenterlineWall[] = []
  let pairedDoubleWalls = 0
  let singleWalls = 0

  const meta = segs.map((s) => {
    const dx = s.b[0] - s.a[0]
    const dy = s.b[1] - s.a[1]
    const len = Math.hypot(dx, dy) || 1
    let ux = dx / len
    let uy = dy / len
    // 统一方向（x 优先正，或 x=0 时 y 正）便于平行比较
    if (ux < -1e-6 || (Math.abs(ux) <= 1e-6 && uy < 0)) {
      ux = -ux
      uy = -uy
    }
    return { ...s, len, ux, uy, nx: -uy, ny: ux }
  })

  // 按长度降序优先配对长墙
  const order = meta.map((_, i) => i).sort((i, j) => meta[j].len - meta[i].len)

  for (const i of order) {
    if (used.has(i)) continue
    const si = meta[i]
    if (si.len < 300) continue

    let bestJ = -1
    let bestScore = Infinity
    let bestDist = 0
    let bestSpan: [number, number] = [0, 0]

    const projI1 = si.a[0] * si.ux + si.a[1] * si.uy
    const projI2 = si.b[0] * si.ux + si.b[1] * si.uy
    const iMin = Math.min(projI1, projI2)
    const iMax = Math.max(projI1, projI2)
    const nI = si.a[0] * si.nx + si.a[1] * si.ny

    for (const j of order) {
      if (j === i || used.has(j)) continue
      const sj = meta[j]
      if (sj.len < 300) continue
      const dot = Math.abs(si.ux * sj.ux + si.uy * sj.uy)
      if (dot < 0.996) continue // 夹角须 <= 5°

      const nJ = sj.a[0] * si.nx + sj.a[1] * si.ny
      const dist = Math.abs(nJ - nI)
      if (dist < 80 || dist > 420) continue

      const projJ1 = sj.a[0] * si.ux + sj.a[1] * si.uy
      const projJ2 = sj.b[0] * si.ux + sj.b[1] * si.uy
      const jMin = Math.min(projJ1, projJ2)
      const jMax = Math.max(projJ1, projJ2)
      const overlap = Math.min(iMax, jMax) - Math.max(iMin, jMin)
      if (overlap < Math.min(400, Math.min(si.len, sj.len) * 0.55)) continue

      // 优先选择间距合理且重合度高的双线对
      const score = dist + Math.abs(iMin - jMin) * 0.15 + Math.abs(iMax - jMax) * 0.15
      if (score < bestScore) {
        bestScore = score
        bestJ = j
        bestDist = dist
        bestSpan = [Math.min(iMin, jMin), Math.max(iMax, jMax)]
      }
    }

    if (bestJ >= 0) {
      used.add(i)
      used.add(bestJ)
      const sj = meta[bestJ]
      const nMid = (nI + (sj.a[0] * si.nx + sj.a[1] * si.ny)) / 2
      const t0 = bestSpan[0]
      const t1 = bestSpan[1]
      const thickness = Math.max(80, Math.min(450, Math.round(bestDist / 10) * 10))
      walls.push({
        ax: si.ux * t0 + si.nx * nMid,
        ay: si.uy * t0 + si.ny * nMid,
        bx: si.ux * t1 + si.nx * nMid,
        by: si.uy * t1 + si.ny * nMid,
        thicknessMm: thickness
      })
      pairedDoubleWalls++
    } else if (si.len >= minWallLengthMm) {
      used.add(i)
      walls.push({
        ax: si.a[0],
        ay: si.a[1],
        bx: si.b[0],
        by: si.b[1],
        thicknessMm: defaultThicknessMm
      })
      singleWalls++
    }
  }

  return { walls, pairedDoubleWalls, singleWalls }
}

/**
 * 将 DXF 解析线段或图片识墙候选线段一键编译为闭合合法的 FloorplanSceneIR 3D 体块
 */
export function buildSceneFromSegments(
  rawSegments: readonly RawWallSegment[],
  options: BuildSceneFromSegmentsOptions
): BuiltSceneReport {
  const wallHeightMm = Math.max(2000, Math.min(6500, Math.round(options.wallHeightMm ?? 2800)))
  const defaultThicknessMm = Math.max(80, Math.min(450, Math.round(options.defaultThicknessMm ?? 200)))
  const minWallLengthMm = options.minWallLengthMm ?? 500
  const snapTol = options.snapToleranceMm ?? 180

  const cleaned: Array<{ a: Vec2; b: Vec2 }> = []
  for (const s of rawSegments) {
    if (
      !Number.isFinite(s.start[0]) ||
      !Number.isFinite(s.start[1]) ||
      !Number.isFinite(s.end[0]) ||
      !Number.isFinite(s.end[1])
    ) {
      continue
    }
    const len = Math.hypot(s.end[0] - s.start[0], s.end[1] - s.start[1])
    if (len < 240) continue
    const [a, b] = snapOrthogonal(s.start, s.end)
    cleaned.push({ a, b })
  }

  if (cleaned.length === 0) {
    throw new Error('没有可用的有效墙体线段，请确认已选中包含墙体的图层或先执行识墙')
  }

  const { walls: paired, pairedDoubleWalls, singleWalls } = pairParallelDoubleLines(
    cleaned,
    defaultThicknessMm,
    minWallLengthMm
  )

  if (paired.length === 0) {
    throw new Error('未能合成有效墙体中心线，请调低最小墙长或检查导入单位')
  }

  // 归零原点
  let minX = Infinity
  let minY = Infinity
  for (const w of paired) {
    minX = Math.min(minX, w.ax, w.bx)
    minY = Math.min(minY, w.ay, w.by)
  }
  const shiftX = options.normalizeOrigin === false ? 0 : Math.round(minX)
  const shiftY = options.normalizeOrigin === false ? 0 : Math.round(minY)
  const shifted: CenterlineWall[] = paired.map((w) => ({
    ax: Math.round(w.ax - shiftX),
    ay: Math.round(w.ay - shiftY),
    bx: Math.round(w.bx - shiftX),
    by: Math.round(w.by - shiftY),
    thicknessMm: w.thicknessMm
  }))

  // 自动延伸/吸附至近邻垂直墙（闭合双线转角产生的半墙厚缺口）
  for (let i = 0; i < shifted.length; i++) {
    const wi = shifted[i]
    const lenI = Math.hypot(wi.bx - wi.ax, wi.by - wi.ay) || 1
    const uix = (wi.bx - wi.ax) / lenI
    const uiy = (wi.by - wi.ay) / lenI

    for (const endKind of ['a', 'b'] as const) {
      const ex = endKind === 'a' ? wi.ax : wi.bx
      const ey = endKind === 'a' ? wi.ay : wi.by
      for (let j = 0; j < shifted.length; j++) {
        if (i === j) continue
        const wj = shifted[j]
        const lenJ = Math.hypot(wj.bx - wj.ax, wj.by - wj.ay) || 1
        const ujx = (wj.bx - wj.ax) / lenJ
        const ujy = (wj.by - wj.ay) / lenJ
        if (Math.abs(uix * ujx + uiy * ujy) > 0.25) continue // 仅吸附近正交墙

        const proj = (ex - wj.ax) * ujx + (ey - wj.ay) * ujy
        if (proj < -snapTol || proj > lenJ + snapTol) continue
        const clamped = Math.max(0, Math.min(lenJ, proj))
        const px = wj.ax + ujx * clamped
        const py = wj.ay + ujy * clamped
        const dist = Math.hypot(ex - px, ey - py)
        if (dist > 1 && dist <= snapTol) {
          if (endKind === 'a') {
            wi.ax = Math.round(px)
            wi.ay = Math.round(py)
          } else {
            wi.bx = Math.round(px)
            wi.by = Math.round(py)
          }
          break
        }
      }
    }
  }

  // 自动收集所有 T 接头与十字交叉打断点
  const splitParams: number[][] = shifted.map(() => [0, 1])
  for (let i = 0; i < shifted.length; i++) {
    const wi = shifted[i]
    const dxi = wi.bx - wi.ax
    const dyi = wi.by - wi.ay
    const lenI = Math.hypot(dxi, dyi) || 1
    const uix = dxi / lenI
    const uiy = dyi / lenI

    for (let j = 0; j < shifted.length; j++) {
      if (i === j) continue
      const wj = shifted[j]
      // 1. 检查 wj 端点是否落在 wi 中段（T 接头）
      for (const [px, py] of [[wj.ax, wj.ay], [wj.bx, wj.by]]) {
        const proj = (px - wi.ax) * uix + (py - wi.ay) * uiy
        if (proj <= 260 || proj >= lenI - 260) continue
        const perp = Math.hypot(px - (wi.ax + uix * proj), py - (wi.ay + uiy * proj))
        if (perp <= 40) {
          splitParams[i].push(proj / lenI)
        }
      }
      // 2. 检查 wi 与 wj 真交叉（十字接头）
      if (j > i) {
        const dxj = wj.bx - wj.ax
        const dyj = wj.by - wj.ay
        const denom = dxi * dyj - dyi * dxj
        if (Math.abs(denom) > 1e-3) {
          const ti = ((wj.ax - wi.ax) * dyj - (wj.ay - wi.ay) * dxj) / denom
          const tj = ((wj.ax - wi.ax) * dyi - (wj.ay - wi.ay) * dxi) / denom
          if (ti > 0.02 && ti < 0.98 && tj > 0.02 && tj < 0.98) {
            splitParams[i].push(ti)
            splitParams[j].push(tj)
          }
        }
      }
    }
  }

  // 焊接顶点并生成最终无重复墙体列表（正交墙体按 5mm 网格对齐，杜绝 1mm 舍入误差导致 179.97° 伪拐角）
  const vertices: SceneVertex[] = []
  const getOrAddVertex = (x: number, y: number): string => {
    const rx = Math.round(x / 5) * 5
    const ry = Math.round(y / 5) * 5
    for (const v of vertices) {
      if (Math.hypot(v.xMm - rx, v.yMm - ry) <= 35) return v.vertexId
    }
    const id = `v_${vertices.length + 1}`
    vertices.push({ vertexId: id, xMm: rx, yMm: ry })
    return id
  }

  const walls: SceneWall[] = []
  const edgeSet = new Set<string>()
  const thicknesses = new Set<number>()

  for (let i = 0; i < shifted.length; i++) {
    const wi = shifted[i]
    const ts = Array.from(new Set(splitParams[i].map((t) => Math.round(t * 10000) / 10000))).sort((a, b) => a - b)
    for (let k = 0; k < ts.length - 1; k++) {
      const t0 = ts[k]
      const t1 = ts[k + 1]
      const ax = wi.ax + (wi.bx - wi.ax) * t0
      const ay = wi.ay + (wi.by - wi.ay) * t0
      const bx = wi.ax + (wi.bx - wi.ax) * t1
      const by = wi.ay + (wi.by - wi.ay) * t1
      if (Math.hypot(bx - ax, by - ay) < 320) continue
      const va = getOrAddVertex(ax, ay)
      const vb = getOrAddVertex(bx, by)
      if (va === vb) continue
      const edgeKey = va < vb ? `${va}:${vb}` : `${vb}:${va}`
      if (edgeSet.has(edgeKey)) continue
      edgeSet.add(edgeKey)
      thicknesses.add(wi.thicknessMm)
      walls.push({
        wallId: `w_${walls.length + 1}`,
        startVertexId: va,
        endVertexId: vb,
        thicknessMm: wi.thicknessMm,
        heightMm: wallHeightMm
      })
    }
  }

  // 移除孤立未引用顶点
  const usedVerts = new Set<string>()
  for (const w of walls) {
    usedVerts.add(w.startVertexId)
    usedVerts.add(w.endVertexId)
  }
  const finalVertices = vertices.filter((v) => usedVerts.has(v.vertexId))

  // 根据包围盒生成双对角锁定机位
  const xs = finalVertices.map((v) => v.xMm)
  const ys = finalVertices.map((v) => v.yMm)
  const bMinX = Math.min(...xs)
  const bMaxX = Math.max(...xs)
  const bMinY = Math.min(...ys)
  const bMaxY = Math.max(...ys)
  const cx = Math.round((bMinX + bMaxX) / 2)
  const cy = Math.round((bMinY + bMaxY) / 2)
  const eyeZ = Math.min(1650, Math.round(wallHeightMm * 0.56))

  const eyeA: Vec3 = [Math.round(bMinX + (bMaxX - bMinX) * 0.16), Math.round(bMinY + (bMaxY - bMinY) * 0.16), eyeZ]
  const eyeB: Vec3 = [Math.round(bMaxX - (bMaxX - bMinX) * 0.16), Math.round(bMinY + (bMaxY - bMinY) * 0.18), eyeZ]
  const cameras: CameraSpec[] = [
    {
      cameraId: 'camera-a',
      cameraRevision: 1,
      positionMm: eyeA,
      orientationXyzw: lookAtQuat(eyeA, [cx, cy, Math.round(eyeZ * 0.85)]),
      projection: 'perspective',
      verticalFovDeg: 54,
      nearMm: 100,
      farMm: 30000
    },
    {
      cameraId: 'camera-b',
      cameraRevision: 1,
      positionMm: eyeB,
      orientationXyzw: lookAtQuat(eyeB, [cx, cy, Math.round(eyeZ * 0.85)]),
      projection: 'perspective',
      verticalFovDeg: 54,
      nearMm: 100,
      farMm: 30000
    }
  ]

  const scene = validateFloorplanSceneIR({
    schemaVersion: SCENE_SCHEMA_VERSION,
    sceneId: options.sceneId,
    revision: 1,
    coordinates: SCENE_COORDINATES,
    source: {
      assetId: options.sourceAssetId,
      calibrationRevision: options.calibrationRevision ?? 1
    },
    level: { levelId: '1F', elevationMm: 0 },
    vertices: finalVertices,
    walls,
    openings: [],
    furnitureBoxes: [],
    cameras
  })

  return {
    scene,
    pairedDoubleWalls,
    singleWalls,
    detectedThicknessesMm: Array.from(thicknesses).sort((a, b) => a - b),
    wallCount: walls.length,
    vertexCount: finalVertices.length
  }
}
