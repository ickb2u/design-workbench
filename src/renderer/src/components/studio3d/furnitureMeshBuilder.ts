/**
 * 纯 Three.js 离线程序化家具几何体构建器 + 可交互开关门扇构建器
 *
 * 致谢：程序化室内家具造型与材质配色灵感参考自开源项目
 * wy51ai/floorplan-3d (MIT License: https://github.com/wy51ai/floorplan-3d)，
 * 已重构为模块化 TypeScript 并对齐 FloorplanSceneIR 坐标系 (glTF/Three.js: X=x, Y=z, Z=-y, 单位 m)。
 */

import * as THREE from 'three'
import type { FloorplanSceneIR, FurnitureBox, Vec3 } from '../../../../shared/sceneContract'
import { quaternionAxes, toThreeGlTFPosition } from '../../../../shared/geometry/compiler'
import { resolveCatalogForFurnitureBox } from './furnitureCatalog'

function shadeHex(hex: string, factor: number): number {
  const c = new THREE.Color(hex)
  c.multiplyScalar(factor)
  return c.getHex()
}

function stdMat(
  color: string | number,
  opts: { roughness?: number; metalness?: number; transparent?: boolean; opacity?: number; emissive?: string | number; emissiveIntensity?: number } = {}
): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color,
    roughness: opts.roughness ?? 0.72,
    metalness: opts.metalness ?? 0.05,
    transparent: opts.transparent ?? false,
    opacity: opts.opacity ?? 1,
    emissive: opts.emissive !== undefined ? new THREE.Color(opts.emissive) : new THREE.Color(0x000000),
    emissiveIntensity: opts.emissiveIntensity ?? 0
  })
}

function addBox(
  parent: THREE.Group,
  w: number,
  h: number,
  d: number,
  mat: THREE.Material,
  x = 0,
  y = 0,
  z = 0
): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(Math.max(0.01, w), Math.max(0.01, h), Math.max(0.01, d)), mat)
  mesh.position.set(x, y + h / 2, z)
  mesh.castShadow = true
  mesh.receiveShadow = true
  parent.add(mesh)
  return mesh
}

function addCyl(
  parent: THREE.Group,
  rt: number,
  rb: number,
  h: number,
  mat: THREE.Material,
  x = 0,
  y = 0,
  z = 0,
  segs = 18
): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, Math.max(0.01, h), segs), mat)
  mesh.position.set(x, y + h / 2, z)
  mesh.castShadow = true
  mesh.receiveShadow = true
  parent.add(mesh)
  return mesh
}

function addLegs(parent: THREE.Group, w: number, d: number, h: number, mat: THREE.Material, inset = 0.06, r = 0.018): void {
  const xs = [-w / 2 + inset, w / 2 - inset]
  const zs = [-d / 2 + inset, d / 2 - inset]
  for (const x of xs) {
    for (const z of zs) {
      addCyl(parent, r, r * 0.85, h, mat, x, 0, z, 10)
    }
  }
}

/**
 * 为单个 FurnitureBox 构建程序化 Three.js 家具 Group，
 * 自动对齐到 FloorplanSceneIR 的世界坐标与四元数朝向。
 */
export function buildProceduralFurnitureMesh(box: FurnitureBox, isSelected = false): THREE.Group {
  const { type, colorHex } = resolveCatalogForFurnitureBox(box)
  const w = Math.max(0.15, box.sizeMm[0] / 1000)
  const d = Math.max(0.06, box.sizeMm[1] / 1000)
  const h = Math.max(0.02, box.sizeMm[2] / 1000)
  const bz = -d / 2

  const root = new THREE.Group()
  root.name = box.furnitureId
  root.userData = { furnitureId: box.furnitureId, furnitureName: box.name, catalogType: type }

  // 局部容器：底部中心在 y = 0，随后整体下移 h/2 以匹配 positionMm (几何中心)
  const g = new THREE.Group()
  g.position.set(0, -h / 2, 0)
  root.add(g)

  const wood = stdMat(0x8c6d51, { roughness: 0.68 })
  const darkWood = stdMat(0x4a3a2d, { roughness: 0.72 })
  const metal = stdMat(0x2d3138, { roughness: 0.35, metalness: 0.75 })
  const brass = stdMat(0xd4b483, { roughness: 0.3, metalness: 0.85 })
  const ceramic = stdMat(0xf8fafc, { roughness: 0.22, metalness: 0.05 })
  const glass = stdMat(0xcbe5f5, { roughness: 0.1, metalness: 0.1, transparent: true, opacity: 0.38 })
  const fabric = stdMat(colorHex, { roughness: 0.9 })
  const fabricDark = stdMat(shadeHex(colorHex, 0.84), { roughness: 0.92 })
  const bodyMat = stdMat(colorHex, { roughness: 0.58 })

  switch (type) {
    case 'bed':
    case 'crib': {
      const fh = Math.min(0.3, h * 0.28)
      const mt = Math.min(0.22, h * 0.22)
      addBox(g, w - 0.08, 0.06, d - 0.1, darkWood, 0, 0, 0.02)
      addBox(g, w, fh - 0.06, d - 0.06, wood, 0, 0.06, 0.02)
      addBox(g, w, Math.min(h, 1.06), 0.07, wood, 0, 0, bz + 0.035)
      addBox(g, w - 0.08, Math.min(0.62, h * 0.58), 0.06, fabricDark, 0, 0.36, bz + 0.09)
      addBox(g, w - 0.06, mt, d - 0.12, ceramic, 0, fh, 0.04)
      addBox(g, w + 0.02, 0.16, d * 0.62, fabric, 0, fh + mt - 0.08, d * 0.16)
      addBox(g, w + 0.03, 0.17, 0.34, fabricDark, 0, fh + mt - 0.08, d / 2 - 0.22)
      const nPillow = w >= 1.35 ? 2 : 1
      const pw = (w - 0.2 - (nPillow - 1) * 0.08) / nPillow
      for (let i = 0; i < nPillow; i++) {
        const px = -w / 2 + 0.1 + pw / 2 + i * (pw + 0.08)
        addBox(g, pw, 0.12, 0.36, ceramic, px, fh + mt, bz + 0.3)
      }
      break
    }

    case 'sofa':
    case 'armchair': {
      const arm = Math.min(0.16, w * 0.14)
      const lh = 0.12
      const bd = Math.min(0.2, d * 0.24)
      addLegs(g, w, d, lh, darkWood, 0.07, 0.02)
      addBox(g, w, 0.16, d, fabricDark, 0, lh, 0)
      addBox(g, w, Math.max(0.55, h - lh), bd, fabricDark, 0, lh, bz + bd / 2)
      addBox(g, arm, 0.48, d, fabricDark, -w / 2 + arm / 2, lh, 0)
      addBox(g, arm, 0.48, d, fabricDark, w / 2 - arm / 2, lh, 0)
      const seats = type === 'armchair' ? 1 : w > 2.1 ? 3 : 2
      const cw = (w - arm * 2) / seats
      for (let i = 0; i < seats; i++) {
        const cx = -w / 2 + arm + cw * (i + 0.5)
        addBox(g, cw - 0.02, 0.15, d - bd - 0.04, fabric, cx, lh + 0.16, bd / 2)
        addBox(g, cw - 0.04, 0.36, 0.14, fabric, cx, lh + 0.31, bz + bd + 0.09)
      }
      break
    }

    case 'cornersofa': {
      const k = Math.min(0.92, d * 0.52, w * 0.4)
      const lh = 0.1
      addLegs(g, w, d, lh, darkWood, 0.08, 0.02)
      addBox(g, w, 0.28, k, fabric, 0, lh, bz + k / 2)
      addBox(g, k, 0.28, d - k, fabric, -w / 2 + k / 2, lh, bz + k + (d - k) / 2)
      addBox(g, w, 0.68, 0.18, fabricDark, 0, lh, bz + 0.09)
      addBox(g, 0.18, 0.68, d, fabricDark, -w / 2 + 0.09, lh, 0)
      addBox(g, 0.16, 0.46, k, fabricDark, w / 2 - 0.08, lh, bz + k / 2)
      break
    }

    case 'beanbag': {
      const mesh = new THREE.Mesh(new THREE.SphereGeometry(Math.min(w, d) * 0.48, 20, 14), fabric)
      mesh.scale.set(1, h / Math.min(w, d), 1)
      mesh.position.set(0, h * 0.45, 0)
      mesh.castShadow = true
      g.add(mesh)
      break
    }

    case 'coffeetable':
    case 'sidetable':
    case 'table': {
      const topH = 0.04
      addLegs(g, w, d, h - topH, darkWood, Math.min(0.08, w * 0.12), 0.022)
      addBox(g, w, topH, d, bodyMat, 0, h - topH, 0)
      if (type === 'coffeetable') {
        addBox(g, w - 0.14, 0.02, d - 0.14, darkWood, 0, 0.12, 0)
      }
      break
    }

    case 'roundtable': {
      const r = Math.min(w, d) / 2
      addCyl(g, r, r, 0.04, bodyMat, 0, h - 0.04, 0, 28)
      addCyl(g, 0.06, 0.18, h - 0.04, darkWood, 0, 0, 0, 16)
      break
    }

    case 'desk': {
      addLegs(g, w, d, h - 0.03, metal, 0.06, 0.018)
      addBox(g, w, 0.03, d, bodyMat, 0, h - 0.03, 0)
      // 显示器 + 底座
      addBox(g, 0.56, 0.34, 0.025, metal, 0, h + 0.12, bz + 0.14)
      addBox(g, 0.52, 0.3, 0.005, stdMat(0x1e3a5f, { emissive: 0x1d4ed8, emissiveIntensity: 0.25 }), 0, h + 0.14, bz + 0.155)
      addBox(g, 0.18, 0.015, 0.14, metal, 0, h, bz + 0.14)
      break
    }

    case 'chair':
    case 'officechair':
    case 'barstool': {
      const sy = type === 'barstool' ? h * 0.82 : h * 0.5
      if (type === 'officechair' || type === 'barstool') {
        addCyl(g, 0.2, 0.22, 0.03, metal, 0, 0, 0, 14)
        addCyl(g, 0.025, 0.03, sy, metal, 0, 0.03, 0, 12)
      } else {
        addLegs(g, w, d, sy, darkWood, 0.04, 0.015)
      }
      addBox(g, w - 0.04, 0.06, d - 0.06, fabric, 0, sy, 0)
      if (type !== 'barstool') {
        addBox(g, w - 0.06, h - sy - 0.06, 0.05, fabric, 0, sy + 0.06, bz + 0.05)
      }
      break
    }

    case 'wardrobe':
    case 'cabinet':
    case 'shoecab':
    case 'tvstand':
    case 'nightstand':
    case 'ovencol': {
      const baseH = type === 'shoecab' ? 0.14 : 0.08
      addBox(g, w - 0.04, baseH, d - 0.06, darkWood, 0, 0, -0.02)
      addBox(g, w, h - baseH, d - 0.02, bodyMat, 0, baseH, -0.01)
      const cols = Math.max(1, Math.round(w / 0.55))
      const cw = (w - 0.04) / cols
      for (let i = 0; i < cols; i++) {
        const cx = -w / 2 + 0.02 + cw * (i + 0.5)
        addBox(g, cw - 0.012, h - baseH - 0.04, 0.018, stdMat(shadeHex(colorHex, 0.94), { roughness: 0.45 }), cx, baseH + 0.02, d / 2 - 0.009)
        addBox(g, 0.012, Math.min(0.28, (h - baseH) * 0.28), 0.024, brass, cx + cw * 0.32, baseH + (h - baseH) * 0.42, d / 2 + 0.012)
      }
      if (type === 'ovencol') {
        addBox(g, w - 0.08, 0.46, 0.03, metal, 0, 1.05, d / 2)
      }
      break
    }

    case 'bookshelf': {
      addBox(g, w, h, 0.02, darkWood, 0, 0, bz + 0.01)
      addBox(g, 0.025, h, d, bodyMat, -w / 2 + 0.012, 0, 0)
      addBox(g, 0.025, h, d, bodyMat, w / 2 - 0.012, 0, 0)
      const shelves = 5
      for (let i = 0; i <= shelves; i++) {
        const sy = (h - 0.03) * (i / shelves)
        addBox(g, w - 0.05, 0.024, d, bodyMat, 0, sy, 0)
      }
      break
    }

    case 'dresser': {
      addLegs(g, w, d, 0.58, wood, 0.05, 0.015)
      addBox(g, w, 0.16, d, bodyMat, 0, 0.58, 0)
      const mirrorR = Math.min(0.32, w * 0.28)
      const mirror = new THREE.Mesh(new THREE.CylinderGeometry(mirrorR, mirrorR, 0.025, 28), stdMat(0xdbeafe, { roughness: 0.08, metalness: 0.85 }))
      mirror.rotation.x = Math.PI / 2
      mirror.position.set(0, 0.78 + mirrorR, bz + 0.04)
      g.add(mirror)
      break
    }

    case 'island':
    case 'counter':
    case 'stove':
    case 'ksink': {
      const topMat = stdMat(0xf1eee8, { roughness: 0.28 })
      addBox(g, w - 0.04, 0.08, d - 0.08, darkWood, 0, 0, 0)
      addBox(g, w, h - 0.13, d - 0.04, bodyMat, 0, 0.08, 0)
      addBox(g, w + 0.02, 0.05, d + 0.02, topMat, 0, h - 0.05, 0)
      if (type === 'stove') {
        addBox(g, w * 0.82, 0.02, d * 0.76, metal, 0, h, 0)
        addCyl(g, 0.09, 0.09, 0.025, brass, -w * 0.2, h + 0.015, 0, 16)
        addCyl(g, 0.09, 0.09, 0.025, brass, w * 0.2, h + 0.015, 0, 16)
      } else if (type === 'ksink') {
        addBox(g, w * 0.72, 0.015, d * 0.68, metal, 0, h, 0)
        addCyl(g, 0.015, 0.015, 0.24, brass, 0, h, bz + 0.08, 12)
      }
      break
    }

    case 'fridge':
    case 'washer':
    case 'dryer':
    case 'dishwasher':
    case 'aircon':
    case 'acwall':
    case 'waterheater':
    case 'purifier': {
      const appMat = stdMat(colorHex, { roughness: 0.32, metalness: 0.22 })
      addBox(g, w, h, d, appMat, 0, 0, 0)
      if (type === 'fridge') {
        addBox(g, 0.012, h * 0.85, 0.025, metal, 0, h * 0.08, d / 2 + 0.01)
      } else if (type === 'washer' || type === 'dryer') {
        const door = new THREE.Mesh(new THREE.CylinderGeometry(w * 0.3, w * 0.3, 0.03, 24), metal)
        door.rotation.x = Math.PI / 2
        door.position.set(0, h * 0.45, d / 2 + 0.015)
        g.add(door)
      }
      break
    }

    case 'tv': {
      addBox(g, w, h, d, metal, 0, 0, 0)
      addBox(g, w - 0.04, h - 0.05, 0.01, stdMat(0x0f172a, { roughness: 0.12, metalness: 0.5, emissive: 0x1e293b, emissiveIntensity: 0.25 }), 0, 0.025, d / 2 + 0.004)
      break
    }

    case 'toilet': {
      addBox(g, w * 0.88, h * 0.92, d * 0.3, ceramic, 0, 0, bz + d * 0.16)
      addCyl(g, w * 0.46, w * 0.36, h * 0.52, ceramic, 0, 0, d * 0.14, 20)
      break
    }

    case 'vanity': {
      addBox(g, w, h - 0.18, d - 0.02, bodyMat, 0, 0.14, 0)
      addBox(g, w + 0.02, 0.04, d + 0.02, ceramic, 0, h - 0.04, 0)
      addBox(g, w * 0.88, 0.72, 0.025, stdMat(0xdbeafe, { roughness: 0.08, metalness: 0.85 }), 0, h + 0.18, bz + 0.02)
      break
    }

    case 'shower': {
      addBox(g, w, 0.06, d, ceramic, 0, 0, 0)
      addBox(g, w, h - 0.06, 0.02, glass, 0, 0.06, d / 2 - 0.01)
      addBox(g, 0.02, h - 0.06, d, glass, w / 2 - 0.01, 0.06, 0)
      addBox(g, w, 0.03, 0.03, metal, 0, h - 0.03, d / 2 - 0.015)
      break
    }

    case 'bathtub': {
      addBox(g, w, h, d, ceramic, 0, 0, 0)
      addBox(g, w - 0.14, h * 0.25, d - 0.14, stdMat(0xdbeafe, { roughness: 0.15 }), 0, h * 0.76, 0)
      break
    }

    case 'floorlamp': {
      addCyl(g, 0.16, 0.18, 0.025, metal, 0, 0, 0, 18)
      addCyl(g, 0.014, 0.016, h - 0.32, brass, 0, 0.025, 0, 12)
      addCyl(
        g,
        0.13,
        0.2,
        0.3,
        stdMat(0xfff7e6, { roughness: 0.5, emissive: 0xffd28a, emissiveIntensity: 0.65 }),
        0,
        h - 0.32,
        0,
        18
      )
      break
    }

    case 'plant': {
      const potH = Math.min(0.36, h * 0.32)
      addCyl(g, w * 0.28, w * 0.22, potH, stdMat(0xd8cfc2, { roughness: 0.75 }), 0, 0, 0, 16)
      addCyl(g, 0.02, 0.026, h * 0.45, darkWood, 0, potH, 0, 8)
      const leafMat = stdMat(colorHex, { roughness: 0.8 })
      for (let i = 0; i < 4; i++) {
        const ang = (i * Math.PI) / 2 + 0.3
        const sp = new THREE.Mesh(new THREE.SphereGeometry(w * 0.26, 12, 10), leafMat)
        sp.position.set(Math.cos(ang) * w * 0.14, potH + h * (0.34 + (i % 2) * 0.14), Math.sin(ang) * w * 0.14)
        sp.castShadow = true
        g.add(sp)
      }
      break
    }

    case 'rug':
    case 'baycushion': {
      addBox(g, w, h, d, fabric, 0, 0, 0)
      break
    }

    case 'piano': {
      addBox(g, w, h, d * 0.62, metal, 0, 0, bz + d * 0.31)
      addBox(g, w - 0.04, 0.14, d * 0.38, metal, 0, 0.68, d * 0.28)
      addBox(g, w - 0.12, 0.04, d * 0.28, ceramic, 0, 0.8, d * 0.28)
      break
    }

    case 'treadmill': {
      addBox(g, w, 0.12, d, metal, 0, 0, 0)
      addBox(g, w - 0.12, 0.02, d - 0.18, stdMat(0x18181b, { roughness: 0.9 }), 0, 0.12, 0.04)
      addBox(g, 0.05, h - 0.12, 0.05, metal, -w / 2 + 0.06, 0.12, bz + 0.18)
      addBox(g, 0.05, h - 0.12, 0.05, metal, w / 2 - 0.06, 0.12, bz + 0.18)
      addBox(g, w, 0.12, 0.24, metal, 0, h - 0.12, bz + 0.22)
      break
    }

    default: {
      addBox(g, w, h, d, bodyMat, 0, 0, 0)
      break
    }
  }

  // 选中态金色高亮线框
  if (isSelected) {
    const wire = new THREE.LineSegments(
      new THREE.EdgesGeometry(new THREE.BoxGeometry(w + 0.03, h + 0.03, d + 0.03)),
      new THREE.LineBasicMaterial({ color: 0xd4b483 })
    )
    root.add(wire)
  }

  // 对齐到 FloorplanSceneIR 世界坐标与四元数（局部 +Y=高 对齐场景 +Z，局部 +Z=深 对齐场景 -Y，行列式 +1）
  const [px, py, pz] = toThreeGlTFPosition(box.positionMm)
  root.position.set(px, py, pz)
  const [axisX, axisY, axisZ] = quaternionAxes(box.orientationXyzw)
  const toThreeDir = ([x, y, z]: Vec3) => new THREE.Vector3(x, z, -y)
  const basis = new THREE.Matrix4().makeBasis(
    toThreeDir(axisX),
    toThreeDir(axisZ),
    toThreeDir([-axisY[0], -axisY[1], -axisY[2]])
  )
  root.quaternion.setFromRotationMatrix(basis)

  return root
}

/**
 * 为 FloorplanSceneIR 中所有 door 洞口生成可交互开关的 3D 木门扇
 * 点击门扇可切换开启（80°）/ 关闭状态，增强第一人称漫游沉浸感。
 */
export function buildInteractiveDoorsGroup(
  scene: FloorplanSceneIR,
  openDoorIds: Set<string>
): THREE.Group {
  const doorsGroup = new THREE.Group()
  doorsGroup.name = 'interactive-doors'
  const vMap = new Map(scene.vertices.map((v) => [v.vertexId, v]))
  const doorWood = stdMat(0x7c5c43, { roughness: 0.58 })
  const handleMat = stdMat(0xd4b483, { roughness: 0.25, metalness: 0.85 })

  for (const op of scene.openings) {
    if (op.kind !== 'door') continue
    const wall = scene.walls.find((w) => w.wallId === op.wallId)
    if (!wall) continue
    const a = vMap.get(wall.startVertexId)
    const b = vMap.get(wall.endVertexId)
    if (!a || !b) continue

    const lenMm = Math.hypot(b.xMm - a.xMm, b.yMm - a.yMm)
    if (lenMm < 100) continue
    const ux = (b.xMm - a.xMm) / lenMm
    const uy = (b.yMm - a.yMm) / lenMm

    const doorWidthM = Math.max(0.4, (op.endMm - op.startMm) / 1000)
    const doorHeightM = Math.max(1.5, (op.topMm - op.bottomMm) / 1000)
    const hingeMm: Vec3 = [
      a.xMm + ux * op.startMm,
      a.yMm + uy * op.startMm,
      scene.level.elevationMm + op.bottomMm
    ]
    const [hx, hy, hz] = toThreeGlTFPosition(hingeMm)

    // 墙方向向量在 Three.js (x, z, -y) 空间里的水平角度
    const wallAngleThree = Math.atan2(-uy, ux)
    const isOpen = openDoorIds.has(op.openingId)

    const pivot = new THREE.Group()
    pivot.position.set(hx, hy, hz)
    pivot.rotation.y = -wallAngleThree + (isOpen ? Math.PI * 0.44 : 0)
    pivot.userData = { interactiveDoorId: op.openingId }

    const leaf = new THREE.Mesh(new THREE.BoxGeometry(doorWidthM, doorHeightM, 0.045), doorWood)
    leaf.position.set(doorWidthM / 2, doorHeightM / 2, 0)
    leaf.castShadow = true
    leaf.receiveShadow = true
    leaf.userData = { interactiveDoorId: op.openingId }
    pivot.add(leaf)

    const knob = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.022, 0.095), handleMat)
    knob.position.set(doorWidthM - 0.1, 1.0, 0)
    knob.userData = { interactiveDoorId: op.openingId }
    pivot.add(knob)

    doorsGroup.add(pivot)
  }

  return doorsGroup
}
