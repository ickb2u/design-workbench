import { randomUUID } from 'node:crypto'
import { execFile } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { promisify } from 'node:util'
import type { DraftSealExportResult, DraftSealProbeResult } from '../../shared/bridgeApi'
import type { FloorplanSceneIR } from '../../shared/sceneContract'

const execFileAsync = promisify(execFile)

function resolveDraftSealRoot(customRoot?: string): string | null {
  const candidates = [
    ...(customRoot ? [customRoot] : []),
    resolve(process.cwd(), 'vendor', 'draftseal'),
    resolve(process.cwd(), 'vendor', 'luomu-cad')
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

  const walls = scene.walls
    .map((w) => {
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
    .filter(Boolean)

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

  const wallSegments: Array<[[number, number], [number, number]]> = walls
    .map((w) => w?.axis as [[number, number], [number, number]] | undefined)
    .filter((a): a is [[number, number], [number, number]] => Boolean(a))

  const distPointToSeg = (
    px: number,
    py: number,
    ax: number,
    ay: number,
    bx: number,
    by: number
  ): number => {
    const dx = bx - ax
    const dy = by - ay
    const lenSq = dx * dx + dy * dy
    if (lenSq < 1e-6) return Math.hypot(px - ax, py - ay)
    const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lenSq))
    return Math.hypot(px - (ax + t * dx), py - (ay + t * dy))
  }

  let bestX = Math.round((minX + maxX) / 2)
  let bestY = Math.round((minY + maxY) / 2)
  let bestClearance = -1
  const spanX = Math.max(1000, maxX - minX)
  const spanY = Math.max(1000, maxY - minY)
  for (let gx = 1; gx <= 7; gx++) {
    for (let gy = 1; gy <= 7; gy++) {
      const px = minX + (spanX * (0.12 + 0.76 * (gx / 8)))
      const py = minY + (spanY * (0.12 + 0.76 * (gy / 8)))
      let minDist = Infinity
      for (const [[ax, ay], [bx, by]] of wallSegments) {
        const d = distPointToSeg(px, py, ax, ay, bx, by)
        if (d < minDist) minDist = d
      }
      if (minDist > bestClearance) {
        bestClearance = minDist
        bestX = Math.round(px)
        bestY = Math.round(py)
      }
    }
  }

  const rooms = [
    {
      id: 'R1',
      name: scene.level.levelId ? `${scene.level.levelId} 主空间` : '主空间',
      number: '01',
      at: [bestX, bestY]
    }
  ]

  const scheduleX = Math.round(maxX + 1400)
  const schedules: Array<Record<string, unknown>> = [
    { kind: 'rooms', at: [scheduleX, Math.round(minY + 1200)] }
  ]
  if (openings.some((o) => o.kind === 'door')) {
    schedules.unshift({ kind: 'doors', at: [scheduleX, Math.round(maxY)] })
  }
  if (openings.some((o) => o.kind === 'window')) {
    schedules.splice(1, 0, { kind: 'windows', at: [scheduleX, Math.round((minY + maxY) / 2)] })
  }

  return {
    sheet: {
      intent: intent?.trim() || `${scene.sceneId} (rev ${scene.revision}) 室内施工平面图`,
      sheet_size: 'A3',
      scale: 50
    },
    lang: 'zh',
    walls,
    openings,
    rooms,
    chains: { sides: ['bottom', 'left'] },
    schedules
  }
}

export async function exportDraftSealCad(
  scene: FloorplanSceneIR,
  projectDir: string,
  intent?: string,
  customRoot?: string
): Promise<DraftSealExportResult> {
  const probe = await probeDraftSeal(customRoot)
  if (!probe.available) {
    throw new Error(probe.error)
  }

  const jobId = `cad_${scene.sceneId.replace(/[^\w-]+/g, '_')}_r${scene.revision}_${randomUUID().slice(0, 6)}`
  const targetDir = join(projectDir, 'cad', jobId)
  mkdirSync(targetDir, { recursive: true })

  const spec = compileSceneToDraftSealSpec(scene, intent)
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
        errors?: unknown[]
        issues?: unknown[]
      }
      const list = qaDoc.errors ?? qaDoc.issues ?? []
      qaIssueCount = Array.isArray(list) ? list.length : 0
      qaPassed = qaDoc.ok ?? qaDoc.passed ?? qaIssueCount === 0
    } catch {
      // keep default
    }
  }

  const previewDataUrl = existsSync(dstPreview)
    ? `data:image/png;base64,${readFileSync(dstPreview).toString('base64')}`
    : undefined

  return {
    jobId,
    outputDir: targetDir,
    dxfPath: dstDxf,
    previewPath: dstPreview,
    qaPath: dstQa,
    manifestPath: dstManifest,
    qaPassed,
    qaIssueCount,
    previewDataUrl
  }
}
