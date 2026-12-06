import { randomUUID } from 'node:crypto'
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import type { CadSheetKind, DraftSealExportResult, DraftSealProbeResult, DraftSealSpecialtySheet } from '../../shared/bridgeApi'
import type { FloorplanSceneIR } from '../../shared/sceneContract'
import { runExecFile } from '../shared/cliAndImageUtils'

type Point2D = [number, number]
interface WallSpecEntry { id: string; axis: [Point2D, Point2D]; thickness: number; material: string }

function resolveDraftSealRoot(customRoot?: string): string | null {
  const res = (process as NodeJS.Process & { resourcesPath?: string }).resourcesPath
  const cands = [
    ...(customRoot ? [customRoot] : []),
    ...(res ? [resolve(res, 'vendor', 'draftseal'), resolve(res, 'vendor', 'luomu-cad'), resolve(res, 'draftseal')] : []),
    resolve(process.cwd(), 'vendor', 'draftseal'), resolve(process.cwd(), 'vendor', 'luomu-cad'),
    resolve(__dirname, '../../vendor/draftseal'), resolve(__dirname, '../../vendor/luomu-cad')
  ]
  return cands.find((d) => existsSync(join(d, 'scripts', 'entry.py'))) ?? null
}

function resolveDraftSealPython(root: string): { command: string; prefixArgs: string[] } {
  const unix = join(root, '.venv', 'bin', 'python'), win = join(root, '.venv', 'Scripts', 'python.exe')
  if (existsSync(unix)) return { command: unix, prefixArgs: ['-u'] }
  if (existsSync(win)) return { command: win, prefixArgs: ['-u'] }
  return { command: 'uv', prefixArgs: ['--directory', root, 'run', '--no-sync', 'python', '-u'] }
}

export async function probeDraftSeal(customRoot?: string): Promise<DraftSealProbeResult> {
  const root = resolveDraftSealRoot(customRoot)
  if (!root) return { available: false, error: '未检测到 vendor/draftseal 目录，请先克隆 luomufanye-cloud/draftseal 并执行 uv sync' }
  const py = resolveDraftSealPython(root)
  try {
    const { stdout } = await runExecFile(py.command, [...py.prefixArgs, join(root, 'scripts', 'entry.py'), 'health'], {
      cwd: root, timeout: 20_000, env: { ...process.env, LUOMU_CAD_ROOT: root, LUOMU_CAD_LIVE_WRITES: '0' }
    })
    const p = JSON.parse(stdout.trim()) as { ok?: boolean; version?: string; transport?: string; dependencies?: Record<string, string> }
    if (!p.ok) return { available: false, error: 'DraftSeal health 返回 ok=false' }
    return { available: true, root, version: p.version || '1.0.0', transport: p.transport || 'stdio-mcp', ezdxfVersion: p.dependencies?.ezdxf || 'unknown' }
  } catch (err) {
    return { available: false, error: err instanceof Error ? err.message : 'DraftSeal health 检查失败' }
  }
}

function signedPolygonArea(poly: readonly Point2D[]): number {
  let sum = 0
  for (let i = 0; i < poly.length; i++) { const [x1, y1] = poly[i], [x2, y2] = poly[(i + 1) % poly.length]; sum += x1 * y2 - x2 * y1 }
  return sum / 2
}

function simplifyCollinearPolygon(poly: readonly Point2D[]): Point2D[] {
  if (poly.length < 3) return [...poly]
  const pts: Point2D[] = []
  for (const p of poly) { const prev = pts[pts.length - 1]; if (!prev || prev[0] !== p[0] || prev[1] !== p[1]) pts.push(p) }
  if (pts.length >= 2 && pts[0][0] === pts[pts.length - 1][0] && pts[0][1] === pts[pts.length - 1][1]) pts.pop()
  for (let changed = true; changed && pts.length >= 3;) {
    changed = false
    for (let i = 0; i < pts.length; i++) {
      const a = pts[(i - 1 + pts.length) % pts.length], b = pts[i], c = pts[(i + 1) % pts.length]
      if (Math.abs((b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0])) <= 1e-6) { pts.splice(i, 1); changed = true; break }
    }
  }
  return pts
}

function isSimplePolygon(poly: readonly Point2D[]): boolean {
  if (poly.length < 3) return false
  const seen = new Set<string>()
  for (const [x, y] of poly) { const k = `${x},${y}`; if (seen.has(k)) return false; seen.add(k) }
  const orient = (a: Point2D, b: Point2D, c: Point2D) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
  for (let i = 0; i < poly.length; i++) {
    const a1 = poly[i], a2 = poly[(i + 1) % poly.length]
    for (let j = i + 2; j < poly.length; j++) {
      if (i === 0 && j === poly.length - 1) continue
      const b1 = poly[j], b2 = poly[(j + 1) % poly.length]
      const o1 = orient(a1, a2, b1), o2 = orient(a1, a2, b2), o3 = orient(b1, b2, a1), o4 = orient(b1, b2, a2)
      if (((o1 > 0 && o2 < 0) || (o1 < 0 && o2 > 0)) && ((o3 > 0 && o4 < 0) || (o3 < 0 && o4 > 0))) return false
    }
  }
  return Math.abs(signedPolygonArea(poly)) >= 1
}

function pointInPolygon(px: number, py: number, poly: readonly Point2D[]): boolean {
  let inside = false
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j]
    if ((yi > py) !== (yj > py) && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi) inside = !inside
  }
  return inside
}

function distPointToSeg(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax, dy = by - ay, lenSq = dx * dx + dy * dy
  if (lenSq < 1e-6) return Math.hypot(px - ax, py - ay)
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lenSq))
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy))
}

function minWallClearance(px: number, py: number, wallSpecs: readonly WallSpecEntry[]): number {
  let minD = Infinity
  for (const w of wallSpecs) {
    const [[ax, ay], [bx, by]] = w.axis, d = distPointToSeg(px, py, ax, ay, bx, by) - w.thickness / 2
    if (d < minD) minD = d
  }
  return minD
}

function extractPlanarFaces(wallSpecs: readonly WallSpecEntry[]): { floorBoundary: Point2D[] | null; interiorFaces: Point2D[][] } {
  const nodes = new Map<string, Point2D>(), adj = new Map<string, Set<string>>()
  const ensure = (p: Point2D): string => { const k = `${p[0]},${p[1]}`; if (!nodes.has(k)) { nodes.set(k, p); adj.set(k, new Set()) }; return k }
  for (const w of wallSpecs) { const a = ensure(w.axis[0]), b = ensure(w.axis[1]); if (a !== b) { adj.get(a)!.add(b); adj.get(b)!.add(a) } }

  const queue = Array.from(adj.entries()).filter(([, nbrs]) => nbrs.size <= 1).map(([k]) => k)
  while (queue.length > 0) {
    const k = queue.pop()!, nbrs = adj.get(k)
    if (!nbrs) continue
    for (const n of nbrs) { const s = adj.get(n); if (s) { s.delete(k); if (s.size === 1) queue.push(n) } }
    adj.delete(k)
  }

  const outgoing = new Map<string, string[]>()
  for (const [u, nbrs] of adj) {
    if (nbrs.size < 2) continue
    const [ux, uy] = nodes.get(u)!
    outgoing.set(u, Array.from(nbrs).sort((a, b) => {
      const [ax, ay] = nodes.get(a)!, [bx, by] = nodes.get(b)!
      return Math.atan2(ay - uy, ax - ux) - Math.atan2(by - uy, bx - ux)
    }))
  }

  const visited = new Set<string>(), outer: Array<{ poly: Point2D[]; area: number }> = [], interiorFaces: Point2D[][] = []
  const maxSteps = Array.from(outgoing.values()).reduce((s, l) => s + l.length, 0) + 2
  for (const [su, nbrs] of outgoing) {
    for (const sv of nbrs) {
      const sk = `${su}->${sv}`
      if (visited.has(sk)) continue
      const cycle: Point2D[] = []
      let u = su, v = sv, closed = false
      for (let step = 0; step < maxSteps; step++) {
        const ek = `${u}->${v}`
        if (visited.has(ek)) { closed = ek === sk; break }
        visited.add(ek); cycle.push(nodes.get(u)!)
        const vo = outgoing.get(v), ri = vo && vo.length >= 2 ? vo.indexOf(u) : -1
        if (ri === -1) break
        const nv = vo![(ri - 1 + vo!.length) % vo!.length]
        u = v; v = nv
      }
      if (!closed || cycle.length < 3) continue
      const area = signedPolygonArea(cycle)
      if (area < -1) { const ccw = simplifyCollinearPolygon([...cycle].reverse()); if (isSimplePolygon(ccw)) outer.push({ poly: ccw, area: Math.abs(area) }) }
      else if (area > 1) { const simp = simplifyCollinearPolygon(cycle); if (simp.length >= 3 && Math.abs(signedPolygonArea(simp)) >= 1) interiorFaces.push(simp) }
    }
  }
  outer.sort((a, b) => b.area - a.area)
  return { floorBoundary: outer[0]?.poly ?? null, interiorFaces }
}

function findInteriorLabelPoint(poly: readonly Point2D[], wallSpecs: readonly WallSpecEntry[], floorBoundary: readonly Point2D[] | null): { at: Point2D; clearance: number } | null {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity, sumX = 0, sumY = 0
  for (const [x, y] of poly) { minX = Math.min(minX, x); minY = Math.min(minY, y); maxX = Math.max(maxX, x); maxY = Math.max(maxY, y); sumX += x; sumY += y }
  const spanX = maxX - minX, spanY = maxY - minY
  if (spanX < 2 || spanY < 2) return null

  const cands: Point2D[] = [[sumX / poly.length, sumY / poly.length]]
  for (let gx = 1; gx <= 15; gx++) for (let gy = 1; gy <= 15; gy++) cands.push([minX + (spanX * gx) / 16, minY + (spanY * gy) / 16])
  for (let i = 0; i < poly.length; i++) for (let j = i + 2; j < poly.length; j++) cands.push([(poly[i][0] + poly[j][0]) / 2, (poly[i][1] + poly[j][1]) / 2])

  let bestAt: Point2D | null = null, bestClearance = 1
  for (const [cx, cy] of cands) {
    const rx = Math.round(cx), ry = Math.round(cy)
    if (!pointInPolygon(rx, ry, poly) || (floorBoundary && !pointInPolygon(rx, ry, floorBoundary))) continue
    const cl = minWallClearance(rx, ry, wallSpecs)
    if (cl > bestClearance) { bestClearance = cl; bestAt = [rx, ry] }
  }
  return bestAt ? { at: bestAt, clearance: bestClearance } : null
}

function buildWallEntries(scene: FloorplanSceneIR): WallSpecEntry[] {
  const vMap = new Map(scene.vertices.map((v) => [v.vertexId, v]))
  return scene.walls.flatMap((w): WallSpecEntry[] => {
    const a = vMap.get(w.startVertexId), b = vMap.get(w.endVertexId)
    return a && b ? [{ id: w.wallId, axis: [[Math.round(a.xMm), Math.round(a.yMm)], [Math.round(b.xMm), Math.round(b.yMm)]], thickness: Math.round(w.thicknessMm), material: w.thicknessMm >= 200 ? 'brick' : 'aac' }] : []
  })
}

export function compileSceneToDraftSealSpec(scene: FloorplanSceneIR, intent?: string): Record<string, unknown> {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity
  for (const v of scene.vertices) { minX = Math.min(minX, v.xMm); minY = Math.min(minY, v.yMm); maxX = Math.max(maxX, v.xMm); maxY = Math.max(maxY, v.yMm) }
  if (!Number.isFinite(minX)) { minX = 0; minY = 0; maxX = 6000; maxY = 5000 }

  const walls = buildWallEntries(scene)
  let doorIdx = 1, winIdx = 1
  const openings = scene.openings.map((op) => {
    const tag = op.kind === 'door' ? `M${doorIdx++}` : `C${winIdx++}`
    return {
      id: tag, wall: op.wallId, kind: op.kind, offset: Math.round(op.startMm), width: Math.round(op.endMm - op.startMm),
      ...(op.kind === 'window' ? { sill: Math.round(op.bottomMm) } : {}), height: Math.round(op.topMm - op.bottomMm), tag
    }
  })

  const { floorBoundary, interiorFaces } = extractPlanarFaces(walls)
  const detected: Array<{ at: Point2D; area: number }> = []
  if (floorBoundary) {
    for (const face of interiorFaces) {
      const sample = findInteriorLabelPoint(face, walls, floorBoundary)
      if (sample) detected.push({ at: sample.at, area: Math.abs(signedPolygonArea(face)) })
    }
    if (detected.length === 0) {
      const fb = findInteriorLabelPoint(floorBoundary, walls, null)
      if (fb) detected.push({ at: fb.at, area: Math.abs(signedPolygonArea(floorBoundary)) })
    }
  }
  detected.sort((a, b) => b.area - a.area || b.at[1] - a.at[1] || a.at[0] - b.at[0])

  const emitFloorBoundary = Boolean(floorBoundary && detected.length > 0)
  const primaryName = scene.level.levelId ? `${scene.level.levelId} 主空间` : '主空间'
  let rooms: Array<{ id: string; name: string; number: string; at: Point2D }>
  if (detected.length > 0) {
    rooms = detected.map((r, i) => ({ id: `R${i + 1}`, name: detected.length === 1 ? primaryName : `空间 ${String(i + 1).padStart(2, '0')}`, number: String(i + 1).padStart(2, '0'), at: r.at }))
  } else {
    let bestX = Math.round((minX + maxX) / 2), bestY = Math.round((minY + maxY) / 2), bestCl = -Infinity
    const sx = Math.max(1000, maxX - minX), sy = Math.max(1000, maxY - minY)
    for (let gx = 1; gx <= 9; gx++) for (let gy = 1; gy <= 9; gy++) {
      const px = Math.round(minX + sx * (0.1 + 0.8 * (gx / 10))), py = Math.round(minY + sy * (0.1 + 0.8 * (gy / 10))), d = minWallClearance(px, py, walls)
      if (d > bestCl) { bestCl = d; bestX = px; bestY = py }
    }
    rooms = [{ id: 'R1', name: primaryName, number: '01', at: [bestX, bestY] }]
  }

  const scale = 50, rowStep = 7 * scale, sx = Math.round(maxX + 1400)
  let sy = Math.round(maxY)
  const schedules: Array<Record<string, unknown>> = []
  const dCnt = openings.filter((o) => o.kind === 'door').length, wCnt = openings.filter((o) => o.kind === 'window').length
  if (dCnt > 0) { schedules.push({ kind: 'doors', at: [sx, sy] }); sy -= (dCnt + 2) * rowStep }
  if (wCnt > 0) { schedules.push({ kind: 'windows', at: [sx, sy] }); sy -= (wCnt + 2) * rowStep }
  schedules.push({ kind: 'rooms', at: [sx, sy] })

  return {
    sheet: { intent: intent?.trim() || `${scene.sceneId} (rev ${scene.revision}) 室内施工平面图`, sheet_size: 'A3', scale },
    lang: 'zh', walls, ...(emitFloorBoundary && floorBoundary ? { floor_boundary: floorBoundary } : {}), openings, rooms, chains: { sides: ['bottom', 'left'] }, schedules
  }
}

function resolveSpecialtyScriptPath(): string | null {
  const res = (process as NodeJS.Process & { resourcesPath?: string }).resourcesPath
  const cands = [
    ...(res ? [resolve(res, 'scripts', 'draftseal_specialty_sheets.py'), resolve(res, 'draftseal_specialty_sheets.py')] : []),
    resolve(process.cwd(), 'scripts', 'draftseal_specialty_sheets.py'), resolve(process.cwd(), '..', 'scripts', 'draftseal_specialty_sheets.py'),
    resolve(__dirname, '../../scripts/draftseal_specialty_sheets.py')
  ]
  return cands.find((p) => existsSync(p)) ?? null
}

export async function exportDraftSealCad(
  scene: FloorplanSceneIR, projectDir: string, intent?: string, customRoot?: string, sheets?: CadSheetKind[]
): Promise<DraftSealExportResult> {
  if (!Array.isArray(scene.walls) || scene.walls.length === 0) throw new Error('当前场景没有可导出的墙体，请至少绘制一面墙后再导出 CAD 施工图')
  const spec = compileSceneToDraftSealSpec(scene, intent)
  if (!Array.isArray(spec.walls) || spec.walls.length === 0) throw new Error('当前场景没有有效的墙体顶点拓扑，无法导出 CAD 施工图')
  const probe = await probeDraftSeal(customRoot)
  if (!probe.available) throw new Error(probe.error)

  const jobId = `cad_${scene.sceneId.replace(/[^\w-]+/g, '_')}_r${scene.revision}_${randomUUID().slice(0, 6)}`
  const targetDir = join(projectDir, 'cad', jobId)
  mkdirSync(targetDir, { recursive: true })
  const specPath = join(targetDir, 'spec.input.json')
  writeFileSync(specPath, JSON.stringify(spec, null, 2), 'utf-8')

  const py = resolveDraftSealPython(probe.root)
  const { stdout } = await runExecFile(py.command, [...py.prefixArgs, join(probe.root, 'scripts', 'entry.py'), 'generate', specPath, '--job', jobId], {
    cwd: probe.root, timeout: 60_000, env: { ...process.env, LUOMU_CAD_ROOT: probe.root, LUOMU_CAD_LIVE_WRITES: '0' }
  })
  const out = JSON.parse(stdout.trim()) as { ok?: boolean; dxf_path?: string; preview_path?: string; qa_path?: string; manifest_path?: string; error?: string }
  if (!out.ok) throw new Error(`DraftSeal 出图失败：${out.error || stdout.slice(0, 300)}`)

  const outBase = join(probe.root, 'outputs', jobId)
  const copyOut = (src: string | undefined, name: string) => { const s = src || join(outBase, name), d = join(targetDir, name); if (existsSync(s)) copyFileSync(s, d); return d }
  const dstDxf = copyOut(out.dxf_path, 'plan.dxf'), dstPreview = copyOut(out.preview_path, 'preview.png')
  const dstQa = copyOut(out.qa_path, 'qa.json'), dstManifest = copyOut(out.manifest_path, 'manifest.json')

  let qaPassed = true, qaIssueCount = 0
  if (existsSync(dstQa)) {
    try {
      const qa = JSON.parse(readFileSync(dstQa, 'utf-8')) as { ok?: boolean; passed?: boolean; checks_status?: string; findings?: unknown[]; errors?: unknown[]; issues?: unknown[] }
      const list = qa.findings ?? qa.errors ?? qa.issues ?? []
      qaIssueCount = Array.isArray(list) ? list.length : 0
      qaPassed = qa.ok ?? qa.passed ?? (qa.checks_status ? qa.checks_status === 'PASS' : qaIssueCount === 0)
    } catch { qaPassed = false }
  }
  const previewDataUrl = existsSync(dstPreview) ? `data:image/png;base64,${readFileSync(dstPreview).toString('base64')}` : undefined

  const requestedSpecialties = (sheets ?? []).filter((s): s is Exclude<CadSheetKind, 'plan'> => s === 'demolition' || s === 'mep' || s === 'ceiling')
  let specialtySheets: DraftSealSpecialtySheet[] | undefined, blueprintPdfPath: string | undefined, postSaveDxfAudit: DraftSealExportResult['postSaveDxfAudit']
  const specialtyScript = requestedSpecialties.length > 0 ? resolveSpecialtyScriptPath() : null
  if (specialtyScript) {
    const vMap = new Map(scene.vertices.map((v) => [v.vertexId, v])), wallEntries = buildWallEntries(scene)
    const { interiorFaces } = extractPlanarFaces(wallEntries)
    const openingsPayload = scene.openings.flatMap((op) => {
      const w = scene.walls.find((x) => x.wallId === op.wallId), a = w && vMap.get(w.startVertexId), b = w && vMap.get(w.endVertexId)
      if (!a || !b) return []
      const len = Math.hypot(b.xMm - a.xMm, b.yMm - a.yMm) || 1, mid = (op.startMm + op.endMm) / 2
      return [{ id: op.openingId, kind: op.kind, mid: [Math.round(a.xMm + ((b.xMm - a.xMm) / len) * mid), Math.round(a.yMm + ((b.yMm - a.yMm) / len) * mid)] }]
    })
    const specRooms = Array.isArray(spec.rooms) ? (spec.rooms as Array<{ id: string; name: string; at: Point2D }>) : []
    const specialtyInputPath = join(targetDir, 'specialty.input.json')
    writeFileSync(specialtyInputPath, JSON.stringify({
      title: intent?.trim() || `${scene.sceneId} (rev ${scene.revision})`, sheets: requestedSpecialties,
      walls: wallEntries.map((w) => ({ id: w.id, a: w.axis[0], b: w.axis[1], thickness: w.thickness })),
      openings: openingsPayload,
      rooms: specRooms.map((rm, idx) => ({ id: rm.id, name: rm.name, at: rm.at, poly: interiorFaces[idx] ?? [] })),
      furniture: scene.furnitureBoxes.map((f) => ({ id: f.furnitureId, name: f.name, x: Math.round(f.positionMm[0]), y: Math.round(f.positionMm[1]), w: Math.round(f.sizeMm[0]), d: Math.round(f.sizeMm[1]) }))
    }, null, 2), 'utf-8')
    const { stdout: specOut } = await runExecFile(py.command, [...py.prefixArgs, specialtyScript, specialtyInputPath, targetDir], { cwd: probe.root, timeout: 60_000, env: { ...process.env } })
    const p = JSON.parse(specOut.trim()) as { ok?: boolean; sheets?: DraftSealSpecialtySheet[]; blueprintPdfPath?: string; postSaveDxfAudit?: DraftSealExportResult['postSaveDxfAudit'] }
    if (p.ok && Array.isArray(p.sheets)) {
      specialtySheets = p.sheets.map((item) => ({ ...item, previewDataUrl: existsSync(item.previewPath) ? `data:image/png;base64,${readFileSync(item.previewPath).toString('base64')}` : undefined }))
      if (p.blueprintPdfPath && existsSync(p.blueprintPdfPath)) blueprintPdfPath = p.blueprintPdfPath
      if (Array.isArray(p.postSaveDxfAudit)) postSaveDxfAudit = p.postSaveDxfAudit
    }
  }
  return {
    jobId, outputDir: targetDir, dxfPath: dstDxf, previewPath: dstPreview, qaPath: dstQa, manifestPath: dstManifest, qaPassed, qaIssueCount, previewDataUrl,
    ...(specialtySheets ? { specialtySheets } : {}), ...(blueprintPdfPath ? { blueprintPdfPath } : {}), ...(postSaveDxfAudit ? { postSaveDxfAudit } : {})
  }
}
