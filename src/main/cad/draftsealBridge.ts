import { randomUUID } from 'node:crypto'
import { execFile } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { promisify } from 'node:util'
import type {
  CadSheetKind,
  DraftSealExportResult,
  DraftSealProbeResult,
  DraftSealSpecialtySheet
} from '../../shared/bridgeApi'
import type { FloorplanSceneIR } from '../../shared/sceneContract'

const execFileAsync = promisify(execFile)

function resolveDraftSealRoot(customRoot?: string): string | null {
  const resourcesPath = (process as NodeJS.Process & { resourcesPath?: string }).resourcesPath
  const candidates = [
    ...(customRoot ? [customRoot] : []),
    ...(resourcesPath
      ? [
          resolve(resourcesPath, 'vendor', 'draftseal'),
          resolve(resourcesPath, 'vendor', 'luomu-cad'),
          resolve(resourcesPath, 'draftseal')
        ]
      : []),
    resolve(process.cwd(), 'vendor', 'draftseal'),
    resolve(process.cwd(), 'vendor', 'luomu-cad'),
    resolve(__dirname, '../../vendor/draftseal'),
    resolve(__dirname, '../../vendor/luomu-cad')
  ]
  for (const dir of candidates) {
    if (existsSync(join(dir, 'scripts', 'entry.py'))) {
      return dir
    }
  }
  return null
}

function resolveDraftSealPython(root: string): { command: string; prefixArgs: string[] } {
  const venvUnix = join(root, '.venv', 'bin', 'python')
  if (existsSync(venvUnix)) return { command: venvUnix, prefixArgs: ['-u'] }
  const venvWin = join(root, '.venv', 'Scripts', 'python.exe')
  if (existsSync(venvWin)) return { command: venvWin, prefixArgs: ['-u'] }
  return { command: 'uv', prefixArgs: ['--directory', root, 'run', '--no-sync', 'python', '-u'] }
}

export async function probeDraftSeal(customRoot?: string): Promise<DraftSealProbeResult> {
  const root = resolveDraftSealRoot(customRoot)
  if (!root) {
    return {
      available: false,
      error: '未检测到 vendor/draftseal 目录，请先克隆 luomufanye-cloud/draftseal 并执行 uv sync'
    }
  }

  const py = resolveDraftSealPython(root)
  const entry = join(root, 'scripts', 'entry.py')
  try {
    const { stdout } = await execFileAsync(py.command, [...py.prefixArgs, entry, 'health'], {
      cwd: root,
      timeout: 20_000,
      env: { ...process.env, LUOMU_CAD_ROOT: root, LUOMU_CAD_LIVE_WRITES: '0' }
    })
    const parsed = JSON.parse(stdout.trim()) as {
      ok?: boolean
      version?: string
      transport?: string
      dependencies?: Record<string, string>
    }
    if (!parsed.ok) {
      return { available: false, error: 'DraftSeal health 返回 ok=false' }
    }
    return {
      available: true,
      root,
      version: parsed.version || '1.0.0',
      transport: parsed.transport || 'stdio-mcp',
      ezdxfVersion: parsed.dependencies?.ezdxf || 'unknown'
    }
  } catch (err) {
    return {
      available: false,
      error: err instanceof Error ? err.message : 'DraftSeal health 检查失败'
    }
  }
}

type Point2D = [number, number]

interface WallSpecEntry {
  id: string
  axis: [Point2D, Point2D]
  thickness: number
  material: string
}

function signedPolygonArea(poly: readonly Point2D[]): number {
  let sum = 0
  for (let i = 0; i < poly.length; i++) {
    const [x1, y1] = poly[i]
    const [x2, y2] = poly[(i + 1) % poly.length]
    sum += x1 * y2 - x2 * y1
  }
  return sum / 2
}

function simplifyCollinearPolygon(poly: readonly Point2D[]): Point2D[] {
  if (poly.length < 3) return [...poly]
  const pts: Point2D[] = []
  for (const p of poly) {
    const prev = pts[pts.length - 1]
    if (!prev || prev[0] !== p[0] || prev[1] !== p[1]) pts.push(p)
  }
  if (pts.length >= 2 && pts[0][0] === pts[pts.length - 1][0] && pts[0][1] === pts[pts.length - 1][1]) {
    pts.pop()
  }
  let changed = true
  while (changed && pts.length >= 3) {
    changed = false
    for (let i = 0; i < pts.length; i++) {
      const a = pts[(i - 1 + pts.length) % pts.length]
      const b = pts[i]
      const c = pts[(i + 1) % pts.length]
      const cross = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0])
      if (Math.abs(cross) <= 1e-6) {
        pts.splice(i, 1)
        changed = true
        break
      }
    }
  }
  return pts
}

function isSimplePolygon(poly: readonly Point2D[]): boolean {
  if (poly.length < 3) return false
  const seen = new Set<string>()
  for (const [x, y] of poly) {
    const k = `${x},${y}`
    if (seen.has(k)) return false
    seen.add(k)
  }
  const orient = (a: Point2D, b: Point2D, c: Point2D): number =>
    (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
  const n = poly.length
  for (let i = 0; i < n; i++) {
    const a1 = poly[i]
    const a2 = poly[(i + 1) % n]
    for (let j = i + 2; j < n; j++) {
      if (i === 0 && j === n - 1) continue
      const b1 = poly[j]
      const b2 = poly[(j + 1) % n]
      const o1 = orient(a1, a2, b1)
      const o2 = orient(a1, a2, b2)
      const o3 = orient(b1, b2, a1)
      const o4 = orient(b1, b2, a2)
      if (((o1 > 0 && o2 < 0) || (o1 < 0 && o2 > 0)) && ((o3 > 0 && o4 < 0) || (o3 < 0 && o4 > 0))) {
        return false
      }
    }
  }
  return Math.abs(signedPolygonArea(poly)) >= 1
}

function pointInPolygon(px: number, py: number, poly: readonly Point2D[]): boolean {
  let inside = false
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i]
    const [xj, yj] = poly[j]
    const intersects = (yi > py) !== (yj > py) && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi
    if (intersects) inside = !inside
  }
  return inside
}

function distPointToSeg(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number
): number {
  const dx = bx - ax
  const dy = by - ay
  const lenSq = dx * dx + dy * dy
  if (lenSq < 1e-6) return Math.hypot(px - ax, py - ay)
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lenSq))
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy))
}

function extractPlanarFaces(wallSpecs: readonly WallSpecEntry[]): {
  floorBoundary: Point2D[] | null
  interiorFaces: Point2D[][]
} {
  const nodes = new Map<string, Point2D>()
  const adj = new Map<string, Set<string>>()
  const ensureNode = (p: Point2D): string => {
    const k = `${p[0]},${p[1]}`
    if (!nodes.has(k)) {
      nodes.set(k, p)
      adj.set(k, new Set())
    }
    return k
  }
  for (const w of wallSpecs) {
    const a = ensureNode(w.axis[0])
    const b = ensureNode(w.axis[1])
    if (a === b) continue
    adj.get(a)!.add(b)
    adj.get(b)!.add(a)
  }

  // Prune degree <= 1 vertices (2-core) so interior stub walls don't break face tracing.
  const queue: string[] = []
  for (const [k, nbrs] of adj) {
    if (nbrs.size <= 1) queue.push(k)
  }
  while (queue.length > 0) {
    const k = queue.pop()!
    const nbrs = adj.get(k)
    if (!nbrs) continue
    for (const n of nbrs) {
      const nSet = adj.get(n)
      if (nSet) {
        nSet.delete(k)
        if (nSet.size === 1) queue.push(n)
      }
    }
    adj.delete(k)
  }

  // Build sorted outgoing half-edges at every remaining vertex.
  const outgoing = new Map<string, string[]>()
  for (const [u, nbrs] of adj) {
    if (nbrs.size < 2) continue
    const [ux, uy] = nodes.get(u)!
    const sorted = Array.from(nbrs).sort((a, b) => {
      const [ax, ay] = nodes.get(a)!
      const [bx, by] = nodes.get(b)!
      return Math.atan2(ay - uy, ax - ux) - Math.atan2(by - uy, bx - ux)
    })
    outgoing.set(u, sorted)
  }

  const visited = new Set<string>()
  const edgeKey = (u: string, v: string) => `${u}->${v}`
  const outerCandidates: Array<{ poly: Point2D[]; area: number }> = []
  const interiorFaces: Point2D[][] = []

  const maxSteps = Array.from(outgoing.values()).reduce((sum, list) => sum + list.length, 0) + 2

  for (const [startU, nbrs] of outgoing) {
    for (const startV of nbrs) {
      const startKey = edgeKey(startU, startV)
      if (visited.has(startKey)) continue
      const cycle: Point2D[] = []
      let u = startU
      let v = startV
      let closed = false
      for (let step = 0; step < maxSteps; step++) {
        const ek = edgeKey(u, v)
        if (visited.has(ek)) {
          closed = ek === startKey
          break
        }
        visited.add(ek)
        cycle.push(nodes.get(u)!)
        const vOut = outgoing.get(v)
        if (!vOut || vOut.length < 2) break
        const revIdx = vOut.indexOf(u)
        if (revIdx === -1) break
        const nextV = vOut[(revIdx - 1 + vOut.length) % vOut.length]
        u = v
        v = nextV
      }
      if (!closed || cycle.length < 3) continue
      const area = signedPolygonArea(cycle)
      if (area < -1) {
        const ccw = simplifyCollinearPolygon([...cycle].reverse())
        if (isSimplePolygon(ccw)) {
          outerCandidates.push({ poly: ccw, area: Math.abs(area) })
        }
      } else if (area > 1) {
        const simplified = simplifyCollinearPolygon(cycle)
        if (simplified.length >= 3 && Math.abs(signedPolygonArea(simplified)) >= 1) {
          interiorFaces.push(simplified)
        }
      }
    }
  }

  outerCandidates.sort((a, b) => b.area - a.area)
  const floorBoundary = outerCandidates[0]?.poly ?? null
  return { floorBoundary, interiorFaces }
}

function findInteriorLabelPoint(
  poly: readonly Point2D[],
  wallSpecs: readonly WallSpecEntry[],
  floorBoundary: readonly Point2D[] | null
): { at: Point2D; clearance: number } | null {
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  let sumX = 0
  let sumY = 0
  for (const [x, y] of poly) {
    if (x < minX) minX = x
    if (y < minY) minY = y
    if (x > maxX) maxX = x
    if (y > maxY) maxY = y
    sumX += x
    sumY += y
  }
  const spanX = maxX - minX
  const spanY = maxY - minY
  if (spanX < 2 || spanY < 2) return null

  const candidates: Point2D[] = [[sumX / poly.length, sumY / poly.length]]
  const gridN = 15
  for (let gx = 1; gx <= gridN; gx++) {
    const px = minX + (spanX * gx) / (gridN + 1)
    for (let gy = 1; gy <= gridN; gy++) {
      const py = minY + (spanY * gy) / (gridN + 1)
      candidates.push([px, py])
    }
  }
  for (let i = 0; i < poly.length; i++) {
    for (let j = i + 2; j < poly.length; j++) {
      candidates.push([(poly[i][0] + poly[j][0]) / 2, (poly[i][1] + poly[j][1]) / 2])
    }
  }

  let bestAt: Point2D | null = null
  let bestClearance = 1 // Must be strictly clear of all wall thickness bands (> 1 mm).

  for (const [cx, cy] of candidates) {
    const rx = Math.round(cx)
    const ry = Math.round(cy)
    if (!pointInPolygon(rx, ry, poly)) continue
    if (floorBoundary && !pointInPolygon(rx, ry, floorBoundary)) continue
    let minClearance = Infinity
    for (const w of wallSpecs) {
      const [[ax, ay], [bx, by]] = w.axis
      const d = distPointToSeg(rx, ry, ax, ay, bx, by) - w.thickness / 2
      if (d < minClearance) minClearance = d
    }
    if (minClearance > bestClearance) {
      bestClearance = minClearance
      bestAt = [rx, ry]
    }
  }

  return bestAt ? { at: bestAt, clearance: bestClearance } : null
}

export function compileSceneToDraftSealSpec(scene: FloorplanSceneIR, intent?: string): Record<string, unknown> {
  const vMap = new Map(scene.vertices.map((v) => [v.vertexId, v]))
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity

  for (const v of scene.vertices) {
    if (v.xMm < minX) minX = v.xMm
    if (v.yMm < minY) minY = v.yMm
    if (v.xMm > maxX) maxX = v.xMm
    if (v.yMm > maxY) maxY = v.yMm
  }
  if (!Number.isFinite(minX)) {
    minX = 0
    minY = 0
    maxX = 6000
    maxY = 5000
  }

  const walls: WallSpecEntry[] = scene.walls
    .map((w): WallSpecEntry | null => {
      const a = vMap.get(w.startVertexId)
      const b = vMap.get(w.endVertexId)
      if (!a || !b) return null
      return {
        id: w.wallId,
        axis: [
          [Math.round(a.xMm), Math.round(a.yMm)],
          [Math.round(b.xMm), Math.round(b.yMm)]
        ],
        thickness: Math.round(w.thicknessMm),
        material: w.thicknessMm >= 200 ? 'brick' : 'aac'
      }
    })
    .filter((entry): entry is WallSpecEntry => entry !== null)

  let doorIdx = 1
  let winIdx = 1
  const openings = scene.openings.map((op) => {
    const tag = op.kind === 'door' ? `M${doorIdx++}` : `C${winIdx++}`
    return {
      id: tag,
      wall: op.wallId,
      kind: op.kind,
      offset: Math.round(op.startMm),
      width: Math.round(op.endMm - op.startMm),
      ...(op.kind === 'window'
        ? { sill: Math.round(op.bottomMm), height: Math.round(op.topMm - op.bottomMm) }
        : { height: Math.round(op.topMm - op.bottomMm) }),
      tag
    }
  })

  const { floorBoundary, interiorFaces } = extractPlanarFaces(walls)

  const detectedRooms: Array<{ at: Point2D; area: number }> = []
  if (floorBoundary) {
    for (const face of interiorFaces) {
      const sample = findInteriorLabelPoint(face, walls, floorBoundary)
      if (sample) {
        detectedRooms.push({ at: sample.at, area: Math.abs(signedPolygonArea(face)) })
      }
    }
    if (detectedRooms.length === 0) {
      const fallbackInside = findInteriorLabelPoint(floorBoundary, walls, null)
      if (fallbackInside) {
        detectedRooms.push({ at: fallbackInside.at, area: Math.abs(signedPolygonArea(floorBoundary)) })
      }
    }
  }

  detectedRooms.sort((a, b) => b.area - a.area || b.at[1] - a.at[1] || a.at[0] - b.at[0])

  let rooms: Array<{ id: string; name: string; number: string; at: Point2D }>
  const emitFloorBoundary = Boolean(floorBoundary && detectedRooms.length > 0)

  if (detectedRooms.length > 0) {
    rooms = detectedRooms.map((r, idx) => ({
      id: `R${idx + 1}`,
      name:
        detectedRooms.length === 1
          ? scene.level.levelId
            ? `${scene.level.levelId} 主空间`
            : '主空间'
          : `空间 ${String(idx + 1).padStart(2, '0')}`,
      number: String(idx + 1).padStart(2, '0'),
      at: r.at
    }))
  } else {
    let bestX = Math.round((minX + maxX) / 2)
    let bestY = Math.round((minY + maxY) / 2)
    let bestClearance = -Infinity
    const spanX = Math.max(1000, maxX - minX)
    const spanY = Math.max(1000, maxY - minY)
    for (let gx = 1; gx <= 9; gx++) {
      for (let gy = 1; gy <= 9; gy++) {
        const px = Math.round(minX + spanX * (0.1 + 0.8 * (gx / 10)))
        const py = Math.round(minY + spanY * (0.1 + 0.8 * (gy / 10)))
        let minDist = Infinity
        for (const w of walls) {
          const [[ax, ay], [bx, by]] = w.axis
          const d = distPointToSeg(px, py, ax, ay, bx, by) - w.thickness / 2
          if (d < minDist) minDist = d
        }
        if (minDist > bestClearance) {
          bestClearance = minDist
          bestX = px
          bestY = py
        }
      }
    }
    rooms = [
      {
        id: 'R1',
        name: scene.level.levelId ? `${scene.level.levelId} 主空间` : '主空间',
        number: '01',
        at: [bestX, bestY]
      }
    ]
  }

  const scale = 50
  const rowStep = 7 * scale
  const scheduleX = Math.round(maxX + 1400)
  let scheduleY = Math.round(maxY)
  const schedules: Array<Record<string, unknown>> = []
  const doorCount = openings.filter((o) => o.kind === 'door').length
  const windowCount = openings.filter((o) => o.kind === 'window').length
  if (doorCount > 0) {
    schedules.push({ kind: 'doors', at: [scheduleX, scheduleY] })
    scheduleY -= (doorCount + 2) * rowStep
  }
  if (windowCount > 0) {
    schedules.push({ kind: 'windows', at: [scheduleX, scheduleY] })
    scheduleY -= (windowCount + 2) * rowStep
  }
  schedules.push({ kind: 'rooms', at: [scheduleX, scheduleY] })

  return {
    sheet: {
      intent: intent?.trim() || `${scene.sceneId} (rev ${scene.revision}) 室内施工平面图`,
      sheet_size: 'A3',
      scale
    },
    lang: 'zh',
    walls,
    ...(emitFloorBoundary && floorBoundary ? { floor_boundary: floorBoundary } : {}),
    openings,
    rooms,
    chains: { sides: ['bottom', 'left'] },
    schedules
  }
}

function resolveSpecialtyScriptPath(): string | null {
  const resourcesPath = (process as NodeJS.Process & { resourcesPath?: string }).resourcesPath
  const candidates = [
    ...(resourcesPath
      ? [
          resolve(resourcesPath, 'scripts', 'draftseal_specialty_sheets.py'),
          resolve(resourcesPath, 'draftseal_specialty_sheets.py')
        ]
      : []),
    resolve(process.cwd(), 'scripts', 'draftseal_specialty_sheets.py'),
    resolve(process.cwd(), '..', 'scripts', 'draftseal_specialty_sheets.py'),
    resolve(__dirname, '../../scripts/draftseal_specialty_sheets.py')
  ]
  for (const p of candidates) {
    if (existsSync(p)) return p
  }
  return null
}

export async function exportDraftSealCad(
  scene: FloorplanSceneIR,
  projectDir: string,
  intent?: string,
  customRoot?: string,
  sheets?: CadSheetKind[]
): Promise<DraftSealExportResult> {
  if (!Array.isArray(scene.walls) || scene.walls.length === 0) {
    throw new Error('当前场景没有可导出的墙体，请至少绘制一面墙后再导出 CAD 施工图')
  }

  const spec = compileSceneToDraftSealSpec(scene, intent)
  const specWalls = Array.isArray(spec.walls) ? spec.walls : []
  if (specWalls.length === 0) {
    throw new Error('当前场景没有有效的墙体顶点拓扑，无法导出 CAD 施工图')
  }

  const probe = await probeDraftSeal(customRoot)
  if (!probe.available) {
    throw new Error(probe.error)
  }

  const jobId = `cad_${scene.sceneId.replace(/[^\w-]+/g, '_')}_r${scene.revision}_${randomUUID().slice(0, 6)}`
  const targetDir = join(projectDir, 'cad', jobId)
  mkdirSync(targetDir, { recursive: true })

  const specPath = join(targetDir, 'spec.input.json')
  writeFileSync(specPath, JSON.stringify(spec, null, 2), 'utf-8')

  const py = resolveDraftSealPython(probe.root)
  const entry = join(probe.root, 'scripts', 'entry.py')

  const { stdout } = await execFileAsync(
    py.command,
    [...py.prefixArgs, entry, 'generate', specPath, '--job', jobId],
    {
      cwd: probe.root,
      timeout: 60_000,
      env: { ...process.env, LUOMU_CAD_ROOT: probe.root, LUOMU_CAD_LIVE_WRITES: '0' }
    }
  )

  const outJson = JSON.parse(stdout.trim()) as {
    ok?: boolean
    dxf_path?: string
    preview_path?: string
    qa_path?: string
    manifest_path?: string
    qa?: { ok?: boolean; passed?: boolean; issues?: unknown[] }
    error?: string
  }

  if (!outJson.ok) {
    throw new Error(`DraftSeal 出图失败：${outJson.error || stdout.slice(0, 300)}`)
  }

  const srcDxf = outJson.dxf_path || join(probe.root, 'outputs', jobId, 'plan.dxf')
  const srcPreview = outJson.preview_path || join(probe.root, 'outputs', jobId, 'preview.png')
  const srcQa = outJson.qa_path || join(probe.root, 'outputs', jobId, 'qa.json')
  const srcManifest = outJson.manifest_path || join(probe.root, 'outputs', jobId, 'manifest.json')

  const dstDxf = join(targetDir, 'plan.dxf')
  const dstPreview = join(targetDir, 'preview.png')
  const dstQa = join(targetDir, 'qa.json')
  const dstManifest = join(targetDir, 'manifest.json')

  if (existsSync(srcDxf)) copyFileSync(srcDxf, dstDxf)
  if (existsSync(srcPreview)) copyFileSync(srcPreview, dstPreview)
  if (existsSync(srcQa)) copyFileSync(srcQa, dstQa)
  if (existsSync(srcManifest)) copyFileSync(srcManifest, dstManifest)

  let qaPassed = true
  let qaIssueCount = 0
  if (existsSync(dstQa)) {
    try {
      const qaDoc = JSON.parse(readFileSync(dstQa, 'utf-8')) as {
        ok?: boolean
        passed?: boolean
        checks_status?: string
        findings?: unknown[]
        errors?: unknown[]
        issues?: unknown[]
      }
      const list = qaDoc.findings ?? qaDoc.errors ?? qaDoc.issues ?? []
      qaIssueCount = Array.isArray(list) ? list.length : 0
      qaPassed =
        qaDoc.ok ??
        qaDoc.passed ??
        (qaDoc.checks_status ? qaDoc.checks_status === 'PASS' : qaIssueCount === 0)
    } catch {
      qaPassed = false
    }
  }

  const previewDataUrl = existsSync(dstPreview)
    ? `data:image/png;base64,${readFileSync(dstPreview).toString('base64')}`
    : undefined

  // 可选扩展导出：墙体拆改图 (demolition) / 水电点位图 (mep) / 天花吊顶图 (ceiling)
  const requestedSpecialties = (sheets ?? []).filter(
    (s): s is Exclude<CadSheetKind, 'plan'> => s === 'demolition' || s === 'mep' || s === 'ceiling'
  )
  let specialtySheets: DraftSealSpecialtySheet[] | undefined
  let blueprintPdfPath: string | undefined
  let postSaveDxfAudit: DraftSealExportResult['postSaveDxfAudit']
  if (requestedSpecialties.length > 0) {
    const specialtyScript = resolveSpecialtyScriptPath()
    if (specialtyScript) {
      const vMap = new Map(scene.vertices.map((v) => [v.vertexId, v]))
      const wallsPayload = scene.walls
        .map((w) => {
          const a = vMap.get(w.startVertexId)
          const b = vMap.get(w.endVertexId)
          if (!a || !b) return null
          return {
            id: w.wallId,
            a: [Math.round(a.xMm), Math.round(a.yMm)],
            b: [Math.round(b.xMm), Math.round(b.yMm)],
            thickness: Math.round(w.thicknessMm)
          }
        })
        .filter(Boolean)

      const openingsPayload = scene.openings
        .map((op) => {
          const w = scene.walls.find((x) => x.wallId === op.wallId)
          if (!w) return null
          const a = vMap.get(w.startVertexId)
          const b = vMap.get(w.endVertexId)
          if (!a || !b) return null
          const len = Math.hypot(b.xMm - a.xMm, b.yMm - a.yMm) || 1
          const midDist = (op.startMm + op.endMm) / 2
          const mx = a.xMm + ((b.xMm - a.xMm) / len) * midDist
          const my = a.yMm + ((b.yMm - a.yMm) / len) * midDist
          return { id: op.openingId, kind: op.kind, mid: [Math.round(mx), Math.round(my)] }
        })
        .filter(Boolean)

      const { interiorFaces } = extractPlanarFaces(
        wallsPayload.map((w) => ({
          id: w!.id,
          axis: [w!.a as Point2D, w!.b as Point2D],
          thickness: w!.thickness,
          material: w!.thickness >= 200 ? 'brick' : 'aac'
        }))
      )

      const specRooms = Array.isArray(spec.rooms)
        ? (spec.rooms as Array<{ id: string; name: string; at: Point2D }>)
        : []
      const roomsPayload = specRooms.map((rm, idx) => ({
        id: rm.id,
        name: rm.name,
        at: rm.at,
        poly: interiorFaces[idx] ?? []
      }))

      const furniturePayload = scene.furnitureBoxes.map((f) => ({
        id: f.furnitureId,
        name: f.name,
        x: Math.round(f.positionMm[0]),
        y: Math.round(f.positionMm[1]),
        w: Math.round(f.sizeMm[0]),
        d: Math.round(f.sizeMm[1])
      }))

      const specialtyInputPath = join(targetDir, 'specialty.input.json')
      writeFileSync(
        specialtyInputPath,
        JSON.stringify(
          {
            title: intent?.trim() || `${scene.sceneId} (rev ${scene.revision})`,
            sheets: requestedSpecialties,
            walls: wallsPayload,
            openings: openingsPayload,
            rooms: roomsPayload,
            furniture: furniturePayload
          },
          null,
          2
        ),
        'utf-8'
      )

      const { stdout: specStdout } = await execFileAsync(
        py.command,
        [...py.prefixArgs, specialtyScript, specialtyInputPath, targetDir],
        {
          cwd: probe.root,
          timeout: 60_000,
          env: { ...process.env }
        }
      )
      const parsedSpec = JSON.parse(specStdout.trim()) as {
        ok?: boolean
        sheets?: DraftSealSpecialtySheet[]
        blueprintPdfPath?: string
        postSaveDxfAudit?: DraftSealExportResult['postSaveDxfAudit']
      }
      if (parsedSpec.ok && Array.isArray(parsedSpec.sheets)) {
        specialtySheets = parsedSpec.sheets.map((item) => ({
          ...item,
          previewDataUrl: existsSync(item.previewPath)
            ? `data:image/png;base64,${readFileSync(item.previewPath).toString('base64')}`
            : undefined
        }))
        if (parsedSpec.blueprintPdfPath && existsSync(parsedSpec.blueprintPdfPath)) {
          blueprintPdfPath = parsedSpec.blueprintPdfPath
        }
        if (Array.isArray(parsedSpec.postSaveDxfAudit)) {
          postSaveDxfAudit = parsedSpec.postSaveDxfAudit
        }
      }
    }
  }

  return {
    jobId,
    outputDir: targetDir,
    dxfPath: dstDxf,
    previewPath: dstPreview,
    qaPath: dstQa,
    manifestPath: dstManifest,
    qaPassed,
    qaIssueCount,
    previewDataUrl,
    ...(specialtySheets ? { specialtySheets } : {}),
    ...(blueprintPdfPath ? { blueprintPdfPath } : {}),
    ...(postSaveDxfAudit ? { postSaveDxfAudit } : {})
  }
}
