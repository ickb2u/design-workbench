/** 纯 Three.js 离线程序化家具几何体构建器 + 可交互开关门扇构建器（对齐 FloorplanSceneIR glTF/Three.js +Y 向上） */
import * as THREE from 'three'
import type { FloorplanSceneIR, FurnitureBox, Vec3 } from '../../../../shared/sceneContract'
import { quaternionAxes, toThreeGlTFPosition } from '../../../../shared/geometry/compiler'
import { resolveCatalogForFurnitureBox } from './furnitureCatalog'

type MatOpts = { roughness?: number; metalness?: number; transparent?: boolean; opacity?: number; emissive?: string | number; emissiveIntensity?: number }
const shadeHex = (hex: string, factor: number): number => new THREE.Color(hex).multiplyScalar(factor).getHex()
const stdMat = (color: string | number, opts: MatOpts = {}): THREE.MeshStandardMaterial =>
  new THREE.MeshStandardMaterial({
    color, roughness: opts.roughness ?? 0.72, metalness: opts.metalness ?? 0.05,
    transparent: opts.transparent ?? false, opacity: opts.opacity ?? 1,
    emissive: new THREE.Color(opts.emissive ?? 0x000000), emissiveIntensity: opts.emissiveIntensity ?? 0
  })

function addBox(parent: THREE.Group, w: number, h: number, d: number, mat: THREE.Material, x = 0, y = 0, z = 0): void {
  const m = new THREE.Mesh(new THREE.BoxGeometry(Math.max(0.01, w), Math.max(0.01, h), Math.max(0.01, d)), mat)
  m.position.set(x, y + h / 2, z); m.castShadow = true; m.receiveShadow = true; parent.add(m)
}
function addCyl(parent: THREE.Group, rt: number, rb: number, h: number, mat: THREE.Material, x = 0, y = 0, z = 0, segs = 18): void {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, Math.max(0.01, h), segs), mat)
  m.position.set(x, y + h / 2, z); m.castShadow = true; m.receiveShadow = true; parent.add(m)
}
function addDisc(parent: THREE.Group, r: number, t: number, mat: THREE.Material, x: number, y: number, z: number, segs = 24): void {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, t, segs), mat)
  m.rotation.x = Math.PI / 2; m.position.set(x, y, z); parent.add(m)
}
function addLegs(parent: THREE.Group, w: number, d: number, h: number, mat: THREE.Material, inset = 0.06, r = 0.018): void {
  for (const x of [-w / 2 + inset, w / 2 - inset]) for (const z of [-d / 2 + inset, d / 2 - inset]) addCyl(parent, r, r * 0.85, h, mat, x, 0, z, 10)
}

export function buildProceduralFurnitureMesh(box: FurnitureBox, isSelected = false): THREE.Group {
  const { type, colorHex } = resolveCatalogForFurnitureBox(box)
  const w = Math.max(0.15, box.sizeMm[0] / 1000), d = Math.max(0.06, box.sizeMm[1] / 1000), h = Math.max(0.02, box.sizeMm[2] / 1000), bz = -d / 2
  const root = new THREE.Group()
  root.name = box.furnitureId
  root.userData = { furnitureId: box.furnitureId, furnitureName: box.name, catalogType: type }
  const g = new THREE.Group(); g.position.set(0, -h / 2, 0); root.add(g)

  const wood = stdMat(0x8c6d51, { roughness: 0.68 }), darkWood = stdMat(0x4a3a2d, { roughness: 0.72 })
  const metal = stdMat(0x2d3138, { roughness: 0.35, metalness: 0.75 }), brass = stdMat(0xd4b483, { roughness: 0.3, metalness: 0.85 })
  const ceramic = stdMat(0xf8fafc, { roughness: 0.22, metalness: 0.05 })
  const glass = stdMat(0xcbe5f5, { roughness: 0.1, metalness: 0.1, transparent: true, opacity: 0.38 })
  const fabric = stdMat(colorHex, { roughness: 0.9 }), fabricDark = stdMat(shadeHex(colorHex, 0.84), { roughness: 0.92 })
  const bodyMat = stdMat(colorHex, { roughness: 0.58 })
  const B = (bw: number, bh: number, bd: number, m: THREE.Material, x = 0, y = 0, z = 0) => addBox(g, bw, bh, bd, m, x, y, z)
  const C = (rt: number, rb: number, ch: number, m: THREE.Material, x = 0, y = 0, z = 0, segs = 18) => addCyl(g, rt, rb, ch, m, x, y, z, segs)

  switch (type) {
    case 'bed': case 'crib': {
      const fh = Math.min(0.3, h * 0.28), mt = Math.min(0.22, h * 0.22), nP = w >= 1.35 ? 2 : 1, pw = (w - 0.2 - (nP - 1) * 0.08) / nP
      B(w - 0.08, 0.06, d - 0.1, darkWood, 0, 0, 0.02); B(w, fh - 0.06, d - 0.06, wood, 0, 0.06, 0.02)
      B(w, Math.min(h, 1.06), 0.07, wood, 0, 0, bz + 0.035); B(w - 0.08, Math.min(0.62, h * 0.58), 0.06, fabricDark, 0, 0.36, bz + 0.09)
      B(w - 0.06, mt, d - 0.12, ceramic, 0, fh, 0.04); B(w + 0.02, 0.16, d * 0.62, fabric, 0, fh + mt - 0.08, d * 0.16)
      B(w + 0.03, 0.17, 0.34, fabricDark, 0, fh + mt - 0.08, d / 2 - 0.22)
      for (let i = 0; i < nP; i++) B(pw, 0.12, 0.36, ceramic, -w / 2 + 0.1 + pw / 2 + i * (pw + 0.08), fh + mt, bz + 0.3)
      break
    }
    case 'sofa': case 'armchair': {
      const arm = Math.min(0.16, w * 0.14), lh = 0.12, bd = Math.min(0.2, d * 0.24), seats = type === 'armchair' ? 1 : w > 2.1 ? 3 : 2, cw = (w - arm * 2) / seats
      addLegs(g, w, d, lh, darkWood, 0.07, 0.02); B(w, 0.16, d, fabricDark, 0, lh, 0); B(w, Math.max(0.55, h - lh), bd, fabricDark, 0, lh, bz + bd / 2)
      B(arm, 0.48, d, fabricDark, -w / 2 + arm / 2, lh, 0); B(arm, 0.48, d, fabricDark, w / 2 - arm / 2, lh, 0)
      for (let i = 0; i < seats; i++) {
        const cx = -w / 2 + arm + cw * (i + 0.5)
        B(cw - 0.02, 0.15, d - bd - 0.04, fabric, cx, lh + 0.16, bd / 2); B(cw - 0.04, 0.36, 0.14, fabric, cx, lh + 0.31, bz + bd + 0.09)
      }
      break
    }
    case 'cornersofa': {
      const k = Math.min(0.92, d * 0.52, w * 0.4), lh = 0.1
      addLegs(g, w, d, lh, darkWood, 0.08, 0.02); B(w, 0.28, k, fabric, 0, lh, bz + k / 2)
      B(k, 0.28, d - k, fabric, -w / 2 + k / 2, lh, bz + k + (d - k) / 2); B(w, 0.68, 0.18, fabricDark, 0, lh, bz + 0.09)
      B(0.18, 0.68, d, fabricDark, -w / 2 + 0.09, lh, 0); B(0.16, 0.46, k, fabricDark, w / 2 - 0.08, lh, bz + k / 2)
      break
    }
    case 'beanbag': {
      const m = new THREE.Mesh(new THREE.SphereGeometry(Math.min(w, d) * 0.48, 20, 14), fabric)
      m.scale.set(1, h / Math.min(w, d), 1); m.position.set(0, h * 0.45, 0); m.castShadow = true; g.add(m); break
    }
    case 'coffeetable': case 'sidetable': case 'table':
      addLegs(g, w, d, h - 0.04, darkWood, Math.min(0.08, w * 0.12), 0.022); B(w, 0.04, d, bodyMat, 0, h - 0.04, 0)
      if (type === 'coffeetable') B(w - 0.14, 0.02, d - 0.14, darkWood, 0, 0.12, 0)
      break
    case 'roundtable': { const r = Math.min(w, d) / 2; C(r, r, 0.04, bodyMat, 0, h - 0.04, 0, 28); C(0.06, 0.18, h - 0.04, darkWood, 0, 0, 0, 16); break }
    case 'desk':
      addLegs(g, w, d, h - 0.03, metal, 0.06, 0.018); B(w, 0.03, d, bodyMat, 0, h - 0.03, 0); B(0.56, 0.34, 0.025, metal, 0, h + 0.12, bz + 0.14)
      B(0.52, 0.3, 0.005, stdMat(0x1e3a5f, { emissive: 0x1d4ed8, emissiveIntensity: 0.25 }), 0, h + 0.14, bz + 0.155); B(0.18, 0.015, 0.14, metal, 0, h, bz + 0.14)
      break
    case 'chair': case 'officechair': case 'barstool': {
      const sy = type === 'barstool' ? h * 0.82 : h * 0.5
      if (type === 'officechair' || type === 'barstool') { C(0.2, 0.22, 0.03, metal, 0, 0, 0, 14); C(0.025, 0.03, sy, metal, 0, 0.03, 0, 12) }
      else addLegs(g, w, d, sy, darkWood, 0.04, 0.015)
      B(w - 0.04, 0.06, d - 0.06, fabric, 0, sy, 0)
      if (type !== 'barstool') B(w - 0.06, h - sy - 0.06, 0.05, fabric, 0, sy + 0.06, bz + 0.05)
      break
    }
    case 'wardrobe': case 'cabinet': case 'shoecab': case 'tvstand': case 'nightstand': case 'ovencol': {
      const baseH = type === 'shoecab' ? 0.14 : 0.08, cols = Math.max(1, Math.round(w / 0.55)), cw = (w - 0.04) / cols
      const doorMat = stdMat(shadeHex(colorHex, 0.94), { roughness: 0.45 })
      B(w - 0.04, baseH, d - 0.06, darkWood, 0, 0, -0.02); B(w, h - baseH, d - 0.02, bodyMat, 0, baseH, -0.01)
      for (let i = 0; i < cols; i++) {
        const cx = -w / 2 + 0.02 + cw * (i + 0.5)
        B(cw - 0.012, h - baseH - 0.04, 0.018, doorMat, cx, baseH + 0.02, d / 2 - 0.009)
        B(0.012, Math.min(0.28, (h - baseH) * 0.28), 0.024, brass, cx + cw * 0.32, baseH + (h - baseH) * 0.42, d / 2 + 0.012)
      }
      if (type === 'ovencol') B(w - 0.08, 0.46, 0.03, metal, 0, 1.05, d / 2)
      break
    }
    case 'bookshelf':
      B(w, h, 0.02, darkWood, 0, 0, bz + 0.01); B(0.025, h, d, bodyMat, -w / 2 + 0.012, 0, 0); B(0.025, h, d, bodyMat, w / 2 - 0.012, 0, 0)
      for (let i = 0; i <= 5; i++) B(w - 0.05, 0.024, d, bodyMat, 0, (h - 0.03) * (i / 5), 0)
      break
    case 'dresser': {
      const mR = Math.min(0.32, w * 0.28)
      addLegs(g, w, d, 0.58, wood, 0.05, 0.015); B(w, 0.16, d, bodyMat, 0, 0.58, 0)
      addDisc(g, mR, 0.025, stdMat(0xdbeafe, { roughness: 0.08, metalness: 0.85 }), 0, 0.78 + mR, bz + 0.04, 28)
      break
    }
    case 'island': case 'counter': case 'stove': case 'ksink':
      B(w - 0.04, 0.08, d - 0.08, darkWood, 0, 0, 0); B(w, h - 0.13, d - 0.04, bodyMat, 0, 0.08, 0)
      B(w + 0.02, 0.05, d + 0.02, stdMat(0xf1eee8, { roughness: 0.28 }), 0, h - 0.05, 0)
      if (type === 'stove') { B(w * 0.82, 0.02, d * 0.76, metal, 0, h, 0); C(0.09, 0.09, 0.025, brass, -w * 0.2, h + 0.015, 0, 16); C(0.09, 0.09, 0.025, brass, w * 0.2, h + 0.015, 0, 16) }
      else if (type === 'ksink') { B(w * 0.72, 0.015, d * 0.68, metal, 0, h, 0); C(0.015, 0.015, 0.24, brass, 0, h, bz + 0.08, 12) }
      break
    case 'fridge': case 'washer': case 'dryer': case 'dishwasher': case 'aircon': case 'acwall': case 'waterheater': case 'purifier':
      B(w, h, d, stdMat(colorHex, { roughness: 0.32, metalness: 0.22 }), 0, 0, 0)
      if (type === 'fridge') B(0.012, h * 0.85, 0.025, metal, 0, h * 0.08, d / 2 + 0.01)
      else if (type === 'washer' || type === 'dryer') addDisc(g, w * 0.3, 0.03, metal, 0, h * 0.45, d / 2 + 0.015, 24)
      break
    case 'tv':
      B(w, h, d, metal, 0, 0, 0); B(w - 0.04, h - 0.05, 0.01, stdMat(0x0f172a, { roughness: 0.12, metalness: 0.5, emissive: 0x1e293b, emissiveIntensity: 0.25 }), 0, 0.025, d / 2 + 0.004)
      break
    case 'toilet': B(w * 0.88, h * 0.92, d * 0.3, ceramic, 0, 0, bz + d * 0.16); C(w * 0.46, w * 0.36, h * 0.52, ceramic, 0, 0, d * 0.14, 20); break
    case 'vanity':
      B(w, h - 0.18, d - 0.02, bodyMat, 0, 0.14, 0); B(w + 0.02, 0.04, d + 0.02, ceramic, 0, h - 0.04, 0)
      B(w * 0.88, 0.72, 0.025, stdMat(0xdbeafe, { roughness: 0.08, metalness: 0.85 }), 0, h + 0.18, bz + 0.02)
      break
    case 'shower':
      B(w, 0.06, d, ceramic, 0, 0, 0); B(w, h - 0.06, 0.02, glass, 0, 0.06, d / 2 - 0.01)
      B(0.02, h - 0.06, d, glass, w / 2 - 0.01, 0.06, 0); B(w, 0.03, 0.03, metal, 0, h - 0.03, d / 2 - 0.015)
      break
    case 'bathtub': B(w, h, d, ceramic, 0, 0, 0); B(w - 0.14, h * 0.25, d - 0.14, stdMat(0xdbeafe, { roughness: 0.15 }), 0, h * 0.76, 0); break
    case 'floorlamp':
      C(0.16, 0.18, 0.025, metal, 0, 0, 0, 18); C(0.014, 0.016, h - 0.32, brass, 0, 0.025, 0, 12)
      C(0.13, 0.2, 0.3, stdMat(0xfff7e6, { roughness: 0.5, emissive: 0xffd28a, emissiveIntensity: 0.65 }), 0, h - 0.32, 0, 18)
      break
    case 'plant': {
      const potH = Math.min(0.36, h * 0.32), leafMat = stdMat(colorHex, { roughness: 0.8 })
      C(w * 0.28, w * 0.22, potH, stdMat(0xd8cfc2, { roughness: 0.75 }), 0, 0, 0, 16); C(0.02, 0.026, h * 0.45, darkWood, 0, potH, 0, 8)
      for (let i = 0; i < 4; i++) {
        const ang = (i * Math.PI) / 2 + 0.3, sp = new THREE.Mesh(new THREE.SphereGeometry(w * 0.26, 12, 10), leafMat)
        sp.position.set(Math.cos(ang) * w * 0.14, potH + h * (0.34 + (i % 2) * 0.14), Math.sin(ang) * w * 0.14); sp.castShadow = true; g.add(sp)
      }
      break
    }
    case 'rug': case 'baycushion': B(w, h, d, fabric, 0, 0, 0); break
    case 'piano':
      B(w, h, d * 0.62, metal, 0, 0, bz + d * 0.31); B(w - 0.04, 0.14, d * 0.38, metal, 0, 0.68, d * 0.28); B(w - 0.12, 0.04, d * 0.28, ceramic, 0, 0.8, d * 0.28)
      break
    case 'treadmill':
      B(w, 0.12, d, metal, 0, 0, 0); B(w - 0.12, 0.02, d - 0.18, stdMat(0x18181b, { roughness: 0.9 }), 0, 0.12, 0.04)
      B(0.05, h - 0.12, 0.05, metal, -w / 2 + 0.06, 0.12, bz + 0.18); B(0.05, h - 0.12, 0.05, metal, w / 2 - 0.06, 0.12, bz + 0.18)
      B(w, 0.12, 0.24, metal, 0, h - 0.12, bz + 0.22)
      break
    default: B(w, h, d, bodyMat, 0, 0, 0); break
  }

  if (isSelected) root.add(new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(w + 0.03, h + 0.03, d + 0.03)), new THREE.LineBasicMaterial({ color: 0xd4b483 })))

  // 对齐 FloorplanSceneIR 世界坐标与四元数（局部 +Y=高 对齐场景 +Z，局部 +Z=深 对齐场景 -Y，行列式 +1）
  const [px, py, pz] = toThreeGlTFPosition(box.positionMm)
  root.position.set(px, py, pz)
  const [axisX, axisY, axisZ] = quaternionAxes(box.orientationXyzw)
  const toThreeDir = ([x, y, z]: Vec3) => new THREE.Vector3(x, z, -y)
  root.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(toThreeDir(axisX), toThreeDir(axisZ), toThreeDir([-axisY[0], -axisY[1], -axisY[2]])))
  return root
}

/** 为 FloorplanSceneIR 中所有 door 洞口生成可交互开关（80°）的 3D 木门扇 */
export function buildInteractiveDoorsGroup(scene: FloorplanSceneIR, openDoorIds: Set<string>): THREE.Group {
  const doorsGroup = new THREE.Group(); doorsGroup.name = 'interactive-doors'
  const vMap = new Map(scene.vertices.map((v) => [v.vertexId, v]))
  const doorWood = stdMat(0x7c5c43, { roughness: 0.58 }), handleMat = stdMat(0xd4b483, { roughness: 0.25, metalness: 0.85 })

  for (const op of scene.openings) {
    if (op.kind !== 'door') continue
    const wall = scene.walls.find((w) => w.wallId === op.wallId)
    const a = wall && vMap.get(wall.startVertexId), b = wall && vMap.get(wall.endVertexId)
    if (!a || !b) continue
    const lenMm = Math.hypot(b.xMm - a.xMm, b.yMm - a.yMm)
    if (lenMm < 100) continue
    const ux = (b.xMm - a.xMm) / lenMm, uy = (b.yMm - a.yMm) / lenMm
    const doorWidthM = Math.max(0.4, (op.endMm - op.startMm) / 1000), doorHeightM = Math.max(1.5, (op.topMm - op.bottomMm) / 1000)
    const [hx, hy, hz] = toThreeGlTFPosition([a.xMm + ux * op.startMm, a.yMm + uy * op.startMm, scene.level.elevationMm + op.bottomMm])

    const pivot = new THREE.Group()
    pivot.position.set(hx, hy, hz); pivot.rotation.y = -Math.atan2(-uy, ux) + (openDoorIds.has(op.openingId) ? Math.PI * 0.44 : 0)
    pivot.userData = { interactiveDoorId: op.openingId }
    const leaf = new THREE.Mesh(new THREE.BoxGeometry(doorWidthM, doorHeightM, 0.045), doorWood)
    leaf.position.set(doorWidthM / 2, doorHeightM / 2, 0); leaf.castShadow = true; leaf.receiveShadow = true; leaf.userData = { interactiveDoorId: op.openingId }
    const knob = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.022, 0.095), handleMat)
    knob.position.set(doorWidthM - 0.1, 1.0, 0); knob.userData = { interactiveDoorId: op.openingId }
    pivot.add(leaf, knob); doorsGroup.add(pivot)
  }
  return doorsGroup
}
