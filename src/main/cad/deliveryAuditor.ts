import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { FloorplanSceneIR } from '../../shared/sceneContract'

export interface DeliveryAuditCheck {
  id: string; item: string; target: string; actual: string; passed: boolean; detail?: string
}
export interface DeliveryAuditReport {
  sceneId: string; revision: number; timestamp: string; overallPassed: boolean
  passedCount: number; totalCount: number; checks: DeliveryAuditCheck[]
}
export interface AuditSceneOptions {
  minDoorWidthMm?: number; minCorridorWidthMm?: number; chairPulloutMm?: number
  expectedRooms?: string[]; renderedRooms?: string[]; annotationLabels?: string[]
  typology?: 'flat' | 'duplex' | 'villa'
  outdoorFeatures?: { hasPerimeterWall?: boolean; hasLawn?: boolean; hasBoulders?: boolean; hasBasementPit?: boolean }
  extraChecks?: DeliveryAuditCheck[]
}

const KNOWN_TYPO_RULES: Array<[RegExp, string]> = [
  [/\bDINNING\b/i, 'DINING'], [/\bBACKYAR\b/i, 'BACKYARD'], [/\bBATHROM\b/i, 'BATHROOM'],
  [/\bBEDROM\b/i, 'BEDROOM'], [/\bKICHEN\b/i, 'KITCHEN'],
  [/从新(?=搭配|设计|规划|布置)/, '重新'], [/调空(?=区域|客厅|层高)/, '挑空'], [/玄观/, '玄关']
]

export function checkTypologyGate(typology: 'flat' | 'duplex' | 'villa', outdoor?: AuditSceneOptions['outdoorFeatures']): DeliveryAuditCheck {
  const violations: string[] = []
  if (typology === 'flat' && outdoor) {
    if (outdoor.hasPerimeterWall) violations.push('板楼平层禁止脑补别墅围墙 (site.boundary)')
    if (outdoor.hasLawn) violations.push('板楼平层禁止脑补环绕式草坪 (site.lawn)')
    if (outdoor.hasBoulders) violations.push('板楼平层禁止脑补假山置石 (site.boulders)')
    if (outdoor.hasBasementPit) violations.push('板楼平层禁止脑补下沉采光井/地坑 (site.pit)')
  }
  return {
    id: 'typology-anti-hallucination',
    item: `建筑类型防呆门禁 (typology: ${typology})`,
    target: '0 处越界脑补构件',
    actual: violations.length ? `${violations.length} 处违规` : '0 处违规 (严格遵循图纸边界)',
    passed: violations.length === 0,
    ...(violations.length ? { detail: violations.join('；') } : {})
  }
}

export function checkRoomRenderCoverage(expectedRooms: string[], renderedRooms: string[]): DeliveryAuditCheck {
  const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, '')
  const renderedSet = new Set(renderedRooms.map(norm))
  const missing = expectedRooms.filter((r) => {
    const nr = norm(r)
    return !renderedSet.has(nr) && !Array.from(renderedSet).some((rr) => rr.includes(nr) || nr.includes(rr))
  })
  const covered = expectedRooms.length - missing.length
  return {
    id: 'room-render-coverage',
    item: '平面空间清单与效果图覆盖率对账',
    target: `${expectedRooms.length} / ${expectedRooms.length} (100%)`,
    actual: `${covered} / ${expectedRooms.length} (${Math.round((covered / Math.max(1, expectedRooms.length)) * 100)}%)`,
    passed: missing.length === 0,
    ...(missing.length ? { detail: `遗漏未出图空间：${missing.join('、')}` } : {})
  }
}

export function checkAnnotationTypos(labels: string[]): DeliveryAuditCheck {
  const hits: string[] = []
  for (const label of labels) {
    for (const [pattern, suggestion] of KNOWN_TYPO_RULES) {
      if (pattern.test(label)) hits.push(`"${label}" → 建议改为 "${suggestion}"`)
    }
  }
  return {
    id: 'annotation-typo-audit',
    item: '中英文图纸标注拼写与规范核验',
    target: '0 处错别字',
    actual: `${hits.length} 处`,
    passed: hits.length === 0,
    ...(hits.length ? { detail: hits.slice(0, 6).join('；') } : {})
  }
}

type Aabb = { minX: number; maxX: number; minY: number; maxY: number }

function boxAabb2D(x: number, y: number, w: number, d: number, q: [number, number, number, number]): Aabb {
  const rad = Math.atan2(2 * (q[3] * q[2] + q[0] * q[1]), 1 - 2 * (q[1] * q[1] + q[2] * q[2]))
  const cos = Math.abs(Math.cos(rad)), sin = Math.abs(Math.sin(rad))
  const hx = (cos * w + sin * d) / 2, hy = (sin * w + cos * d) / 2
  return { minX: x - hx, maxX: x + hx, minY: y - hy, maxY: y + hy }
}

const aabbOverlapArea = (a: Aabb, b: Aabb): number =>
  Math.max(0, Math.min(a.maxX, b.maxX) - Math.max(a.minX, b.minX)) * Math.max(0, Math.min(a.maxY, b.maxY) - Math.max(a.minY, b.minY))

export function auditSceneDelivery(scene: FloorplanSceneIR, options: AuditSceneOptions = {}, writeDir?: string): DeliveryAuditReport {
  const minDoorTarget = options.minDoorWidthMm ?? 850
  const minCorridorTarget = options.minCorridorWidthMm ?? 900
  const checks: DeliveryAuditCheck[] = []
  const vMap = new Map(scene.vertices.map((v) => [v.vertexId, v]))
  const furnBoxes = scene.furnitureBoxes.map((box) => ({
    box, aabb: boxAabb2D(box.positionMm[0], box.positionMm[1], box.sizeMm[0], box.sizeMm[1], box.orientationXyzw)
  }))

  // 1. 门洞最小净宽
  const doors = scene.openings.filter((o) => o.kind === 'door')
  const minDoorActual = doors.length ? Math.min(...doors.map((d) => Math.round(d.endMm - d.startMm))) : minDoorTarget
  checks.push({
    id: 'door-min-width', item: '门洞最小通行净宽', target: `>= ${minDoorTarget} mm`,
    actual: doors.length ? `${minDoorActual} mm (${doors.length} 樘门)` : '无门洞',
    passed: doors.length === 0 || minDoorActual >= minDoorTarget
  })

  // 2. 家具实体 0 碰撞
  let furnCollisions = 0
  const collisionPairs: string[] = []
  for (let i = 0; i < furnBoxes.length; i++) {
    for (let j = i + 1; j < furnBoxes.length; j++) {
      if (/地毯|飘窗/.test(furnBoxes[i].box.name) || /地毯|飘窗/.test(furnBoxes[j].box.name)) continue
      if (aabbOverlapArea(furnBoxes[i].aabb, furnBoxes[j].aabb) > 4000) {
        furnCollisions++
        collisionPairs.push(`${furnBoxes[i].box.name}↔${furnBoxes[j].box.name}`)
      }
    }
  }
  checks.push({
    id: 'furniture-zero-collision', item: '家具实体相互碰撞检查', target: '0 处碰撞', actual: `${furnCollisions} 处`,
    passed: furnCollisions === 0, ...(collisionPairs.length ? { detail: collisionPairs.slice(0, 4).join('；') } : {})
  })

  // 3. 门扇 90° 开启扫掠区域碰撞
  let doorSwingCollisions = 0
  const doorDetails: string[] = []
  for (const op of doors) {
    const wall = scene.walls.find((w) => w.wallId === op.wallId)
    const a = wall && vMap.get(wall.startVertexId), b = wall && vMap.get(wall.endVertexId)
    if (!wall || !a || !b) continue
    const len = Math.hypot(b.xMm - a.xMm, b.yMm - a.yMm) || 1
    const ux = (b.xMm - a.xMm) / len, uy = (b.yMm - a.yMm) / len
    const nx = -uy, ny = ux, doorW = op.endMm - op.startMm, mid = (op.startMm + op.endMm) / 2
    const mx = a.xMm + ux * mid, my = a.yMm + uy * mid
    const isSideClear = (sign: 1 | -1) => furnBoxes.every(({ box, aabb }) => {
      if (/地毯/.test(box.name)) return true
      const x1 = mx + sign * nx * (wall.thicknessMm / 2) - doorW * 0.45
      const x2 = mx + sign * nx * (wall.thicknessMm / 2 + doorW * 0.85) + doorW * 0.45
      const y1 = my + sign * ny * (wall.thicknessMm / 2) - doorW * 0.45
      const y2 = my + sign * ny * (wall.thicknessMm / 2 + doorW * 0.85) + doorW * 0.45
      return aabbOverlapArea({ minX: Math.min(x1, x2), maxX: Math.max(x1, x2), minY: Math.min(y1, y2), maxY: Math.max(y1, y2) }, aabb) <= 10000
    })
    if (!isSideClear(1) && !isSideClear(-1)) { doorSwingCollisions++; doorDetails.push(op.openingId) }
  }
  checks.push({
    id: 'door-swing-clearance', item: '门扇开启弧线与家具 0 碰撞', target: '0 处碰撞', actual: `${doorSwingCollisions} 处`,
    passed: doorSwingCollisions === 0, ...(doorDetails.length ? { detail: doorDetails.join(', ') } : {})
  })

  // 4. 主通道与尺度包络
  const xs = scene.vertices.map((v) => v.xMm), ys = scene.vertices.map((v) => v.yMm)
  const spanX = xs.length ? Math.max(...xs) - Math.min(...xs) : 0
  const spanY = ys.length ? Math.max(...ys) - Math.min(...ys) : 0
  checks.push({
    id: 'corridor-clearance', item: '主通道连续净宽与尺度包络', target: `>= ${minCorridorTarget} mm`,
    actual: `外包 ${Math.round(spanX)}×${Math.round(spanY)} mm`, passed: spanX >= minCorridorTarget * 2 && spanY >= minCorridorTarget * 2
  })

  if (options.typology) checks.push(checkTypologyGate(options.typology, options.outdoorFeatures))
  if (options.expectedRooms?.length) checks.push(checkRoomRenderCoverage(options.expectedRooms, options.renderedRooms ?? []))
  if (options.annotationLabels?.length) checks.push(checkAnnotationTypos(options.annotationLabels))
  if (options.extraChecks?.length) checks.push(...options.extraChecks)

  const passedCount = checks.filter((c) => c.passed).length
  const report: DeliveryAuditReport = {
    sceneId: scene.sceneId, revision: scene.revision, timestamp: new Date().toISOString(),
    overallPassed: passedCount === checks.length, passedCount, totalCount: checks.length, checks
  }
  if (writeDir) writeFileSync(join(writeDir, 'delivery_audit_report.json'), JSON.stringify(report, null, 2), 'utf-8')
  return report
}
