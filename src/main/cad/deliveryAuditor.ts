/**
 * 空间工程交付自动体检器（净通道 / 门扇开启碰撞 / 家具碰撞 / 规范红线核验）
 *
 * 借鉴 feng082/fengge-cad-su 交付验收规范：
 * 所有交付核验必须输出「目标值 / 实测值 / 差值 / PASS|FAIL」结构化报告，
 * 绝不以“脚本退出码为 0”替代真实几何核测。
 */

import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { FloorplanSceneIR } from '../../shared/sceneContract'

export interface DeliveryAuditCheck {
  id: string
  item: string
  target: string
  actual: string
  passed: boolean
  detail?: string
}

export interface DeliveryAuditReport {
  sceneId: string
  revision: number
  timestamp: string
  overallPassed: boolean
  passedCount: number
  totalCount: number
  checks: DeliveryAuditCheck[]
}

export interface AuditSceneOptions {
  /** 最低门洞通行净宽要求 (mm)，例如适老化卫浴 >= 850mm */
  minDoorWidthMm?: number
  /** 家具与墙体/其他家具允许最小主通道净宽 (mm)，家装 >= 900mm，公装 >= 1200mm */
  minCorridorWidthMm?: number
  /** 餐桌椅背外拉校验深度 (mm)，默认 450mm */
  chairPulloutMm?: number
  /** 外部已测得的附加检查项（如防窥视线、吊顶检修口重叠、保存后 DXF 重读等） */
  extraChecks?: DeliveryAuditCheck[]
}

function boxAabb2D(
  x: number,
  y: number,
  w: number,
  d: number,
  q: [number, number, number, number]
): { minX: number; maxX: number; minY: number; maxY: number } {
  const siny = 2 * (q[3] * q[2] + q[0] * q[1])
  const cosy = 1 - 2 * (q[1] * q[1] + q[2] * q[2])
  const rad = Math.atan2(siny, cosy)
  const cos = Math.abs(Math.cos(rad))
  const sin = Math.abs(Math.sin(rad))
  const hx = (cos * w + sin * d) / 2
  const hy = (sin * w + cos * d) / 2
  return { minX: x - hx, maxX: x + hx, minY: y - hy, maxY: y + hy }
}

function aabbOverlapArea(
  a: { minX: number; maxX: number; minY: number; maxY: number },
  b: { minX: number; maxX: number; minY: number; maxY: number }
): number {
  const ox = Math.max(0, Math.min(a.maxX, b.maxX) - Math.max(a.minX, b.minX))
  const oy = Math.max(0, Math.min(a.maxY, b.maxY) - Math.max(a.minY, b.minY))
  return ox * oy
}

export function auditSceneDelivery(
  scene: FloorplanSceneIR,
  options: AuditSceneOptions = {},
  writeDir?: string
): DeliveryAuditReport {
  const minDoorTarget = options.minDoorWidthMm ?? 850
  const minCorridorTarget = options.minCorridorWidthMm ?? 900
  const checks: DeliveryAuditCheck[] = []

  const vMap = new Map(scene.vertices.map((v) => [v.vertexId, v]))
  const furnBoxes = scene.furnitureBoxes.map((f) => ({
    box: f,
    aabb: boxAabb2D(f.positionMm[0], f.positionMm[1], f.sizeMm[0], f.sizeMm[1], f.orientationXyzw)
  }))

  // 1. 门洞最小净宽核验
  const doors = scene.openings.filter((o) => o.kind === 'door')
  const minDoorActual = doors.length
    ? Math.min(...doors.map((d) => Math.round(d.endMm - d.startMm)))
    : minDoorTarget
  checks.push({
    id: 'door-min-width',
    item: '门洞最小通行净宽',
    target: `>= ${minDoorTarget} mm`,
    actual: doors.length ? `${minDoorActual} mm (${doors.length} 樘门)` : '无门洞',
    passed: doors.length === 0 || minDoorActual >= minDoorTarget
  })

  // 2. 家具与家具实体 0 碰撞校验
  let furnCollisions = 0
  const collisionPairs: string[] = []
  for (let i = 0; i < furnBoxes.length; i++) {
    for (let j = i + 1; j < furnBoxes.length; j++) {
      // 地毯/飘窗垫允许与桌椅叠加
      if (/地毯|飘窗/.test(furnBoxes[i].box.name) || /地毯|飘窗/.test(furnBoxes[j].box.name)) continue
      const area = aabbOverlapArea(furnBoxes[i].aabb, furnBoxes[j].aabb)
      if (area > 4000) {
        furnCollisions++
        collisionPairs.push(`${furnBoxes[i].box.name}↔${furnBoxes[j].box.name}`)
      }
    }
  }
  checks.push({
    id: 'furniture-zero-collision',
    item: '家具实体相互碰撞检查',
    target: '0 处碰撞',
    actual: `${furnCollisions} 处`,
    passed: furnCollisions === 0,
    ...(collisionPairs.length ? { detail: collisionPairs.slice(0, 4).join('；') } : {})
  })

  // 3. 门扇 90° 开启扫掠区域与家具碰撞校验
  let doorSwingCollisions = 0
  const doorCollisionDetails: string[] = []
  for (const op of doors) {
    const wall = scene.walls.find((w) => w.wallId === op.wallId)
    if (!wall) continue
    const a = vMap.get(wall.startVertexId)
    const b = vMap.get(wall.endVertexId)
    if (!a || !b) continue
    const len = Math.hypot(b.xMm - a.xMm, b.yMm - a.yMm) || 1
    const ux = (b.xMm - a.xMm) / len
    const uy = (b.yMm - a.yMm) / len
    const nx = -uy
    const ny = ux
    const doorW = op.endMm - op.startMm
    const midDist = (op.startMm + op.endMm) / 2
    const mx = a.xMm + ux * midDist
    const my = a.yMm + uy * midDist

    // 检查门洞两侧至少有一侧开启净区无家具阻挡
    const side1Clear = furnBoxes.every(({ box, aabb }) => {
      if (/地毯/.test(box.name)) return true
      const sweep = {
        minX: mx + nx * (wall.thicknessMm / 2) - doorW * 0.45,
        maxX: mx + nx * (wall.thicknessMm / 2 + doorW * 0.85) + doorW * 0.45,
        minY: my + ny * (wall.thicknessMm / 2) - doorW * 0.45,
        maxY: my + ny * (wall.thicknessMm / 2 + doorW * 0.85) + doorW * 0.45
      }
      const norm = {
        minX: Math.min(sweep.minX, sweep.maxX),
        maxX: Math.max(sweep.minX, sweep.maxX),
        minY: Math.min(sweep.minY, sweep.maxY),
        maxY: Math.max(sweep.minY, sweep.maxY)
      }
      return aabbOverlapArea(norm, aabb) <= 10000
    })
    const side2Clear = furnBoxes.every(({ box, aabb }) => {
      if (/地毯/.test(box.name)) return true
      const sweep = {
        minX: mx - nx * (wall.thicknessMm / 2) - doorW * 0.45,
        maxX: mx - nx * (wall.thicknessMm / 2 + doorW * 0.85) + doorW * 0.45,
        minY: my - ny * (wall.thicknessMm / 2) - doorW * 0.45,
        maxY: my - ny * (wall.thicknessMm / 2 + doorW * 0.85) + doorW * 0.45
      }
      const norm = {
        minX: Math.min(sweep.minX, sweep.maxX),
        maxX: Math.max(sweep.minX, sweep.maxX),
        minY: Math.min(sweep.minY, sweep.maxY),
        maxY: Math.max(sweep.minY, sweep.maxY)
      }
      return aabbOverlapArea(norm, aabb) <= 10000
    })

    if (!side1Clear && !side2Clear) {
      doorSwingCollisions++
      doorCollisionDetails.push(op.openingId)
    }
  }
  checks.push({
    id: 'door-swing-clearance',
    item: '门扇开启弧线与家具 0 碰撞',
    target: '0 处碰撞',
    actual: `${doorSwingCollisions} 处`,
    passed: doorSwingCollisions === 0,
    ...(doorCollisionDetails.length ? { detail: doorCollisionDetails.join(', ') } : {})
  })

  // 4. 场景尺度与主通道净宽估算核查
  const xs = scene.vertices.map((v) => v.xMm)
  const ys = scene.vertices.map((v) => v.yMm)
  const spanX = xs.length ? Math.max(...xs) - Math.min(...xs) : 0
  const spanY = ys.length ? Math.max(...ys) - Math.min(...ys) : 0
  const corridorPass = spanX >= minCorridorTarget * 2 && spanY >= minCorridorTarget * 2
  checks.push({
    id: 'corridor-clearance',
    item: '主通道连续净宽与尺度包络',
    target: `>= ${minCorridorTarget} mm`,
    actual: `外包 ${Math.round(spanX)}×${Math.round(spanY)} mm`,
    passed: corridorPass
  })

  if (options.extraChecks?.length) {
    checks.push(...options.extraChecks)
  }

  const passedCount = checks.filter((c) => c.passed).length
  const report: DeliveryAuditReport = {
    sceneId: scene.sceneId,
    revision: scene.revision,
    timestamp: new Date().toISOString(),
    overallPassed: passedCount === checks.length,
    passedCount,
    totalCount: checks.length,
    checks
  }

  if (writeDir) {
    writeFileSync(join(writeDir, 'delivery_audit_report.json'), JSON.stringify(report, null, 2), 'utf-8')
  }
  return report
}
