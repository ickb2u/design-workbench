import * as THREE from 'three'
import {
  SCENE_COORDINATES,
  SCENE_SCHEMA_VERSION,
  type CameraSpec,
  type FloorplanSceneIR,
  type QuaternionXyzw,
  type RenderAnnotations,
  type RenderBundle,
  type RenderProfile,
  type Vec3
} from '../../../../shared/sceneContract'
import type { RenderChannelPayload } from '../../../../shared/bridgeApi'
import {
  GEOMETRY_COMPILER_VERSION,
  compileFloorplanScene,
  quaternionAxes,
  toThreeGlTFPosition,
  type CompiledSceneGeometry
} from '../../../../shared/geometry/compiler'
import {
  encodeDepth16Png,
  generateFurnitureAnnotations,
  rasterizeDepthMm
} from '../../../../shared/geometry/cameraMath'
import { buildInteractiveDoorsGroup, buildProceduralFurnitureMesh } from './furnitureMeshBuilder'
import {
  createStudioSurfaceMaterial,
  getStudioPbrPreset,
  type StudioSurfaceMaterials
} from './pbrThreeMaterials'

export const STUDIO_RENDER_PROFILE: RenderProfile = {
  profileId: 'studio-whitebox-16x9',
  version: '1.0.0',
  width: 640,
  height: 360,
  pixelAspectRatio: 1,
  imageOrigin: 'top-left',
  pixelCenter: 'half-pixel',
  occlusion: 'opaque-with-openings'
}

export function lookAtQuaternionScene(eyeMm: Vec3, targetMm: Vec3): QuaternionXyzw {
  const forward = new THREE.Vector3(
    targetMm[0] - eyeMm[0],
    targetMm[1] - eyeMm[1],
    targetMm[2] - eyeMm[2]
  )
  if (forward.lengthSq() < 1e-12) {
    forward.set(1, 0, 0)
  } else {
    forward.normalize()
  }
  const worldUp = Math.abs(forward.z) > 0.999 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(0, 0, 1)
  const right = new THREE.Vector3().crossVectors(forward, worldUp).normalize()
  const up = new THREE.Vector3().crossVectors(right, forward).normalize()
  // Camera local: +X right, +Y up, -Z forward => local +Z = -forward
  const back = forward.clone().negate()
  const rot = new THREE.Matrix4().makeBasis(right, up, back)
  const q = new THREE.Quaternion().setFromRotationMatrix(rot).normalize()
  return [q.x, q.y, q.z, q.w]
}

export function createDefaultCameras(elevationMm = 0): CameraSpec[] {
  return [
    {
      cameraId: 'camera-a',
      cameraRevision: 1,
      positionMm: [900, 900, elevationMm + 1550],
      orientationXyzw: lookAtQuaternionScene([900, 900, elevationMm + 1550], [4200, 3800, elevationMm + 1250]),
      projection: 'perspective',
      verticalFovDeg: 52,
      nearMm: 100,
      farMm: 20000
    },
    {
      cameraId: 'camera-b',
      cameraRevision: 1,
      positionMm: [5400, 950, elevationMm + 1600],
      orientationXyzw: lookAtQuaternionScene([5400, 950, elevationMm + 1600], [1800, 3900, elevationMm + 1200]),
      projection: 'perspective',
      verticalFovDeg: 52,
      nearMm: 100,
      farMm: 20000
    }
  ]
}

export function createStarterFloorplanScene(
  sceneId: string,
  sourceAssetId: string,
  calibrationRevision: number,
  wallHeightMm = 2800,
  level: { levelId: string; elevationMm: number } = { levelId: 'level-1f', elevationMm: 0 }
): FloorplanSceneIR {
  const elev = level.elevationMm
  return {
    schemaVersion: SCENE_SCHEMA_VERSION,
    sceneId,
    revision: 1,
    coordinates: SCENE_COORDINATES,
    source: { assetId: sourceAssetId, calibrationRevision },
    level: { levelId: level.levelId, elevationMm: elev },
    vertices: [
      { vertexId: 'v1', xMm: 0, yMm: 0 },
      { vertexId: 'v2', xMm: 6400, yMm: 0 },
      { vertexId: 'v3', xMm: 6400, yMm: 5200 },
      { vertexId: 'v4', xMm: 0, yMm: 5200 },
      { vertexId: 'v5', xMm: 3600, yMm: 5200 },
      { vertexId: 'v6', xMm: 3600, yMm: 3100 }
    ],
    walls: [
      { wallId: 'w-south', startVertexId: 'v1', endVertexId: 'v2', thicknessMm: 240, heightMm: wallHeightMm },
      { wallId: 'w-east', startVertexId: 'v2', endVertexId: 'v3', thicknessMm: 240, heightMm: wallHeightMm },
      { wallId: 'w-north-east', startVertexId: 'v3', endVertexId: 'v5', thicknessMm: 240, heightMm: wallHeightMm },
      { wallId: 'w-north-west', startVertexId: 'v5', endVertexId: 'v4', thicknessMm: 240, heightMm: wallHeightMm },
      { wallId: 'w-west', startVertexId: 'v4', endVertexId: 'v1', thicknessMm: 240, heightMm: wallHeightMm },
      { wallId: 'w-t-divider', startVertexId: 'v5', endVertexId: 'v6', thicknessMm: 180, heightMm: wallHeightMm }
    ],
    openings: [
      {
        openingId: 'win-main',
        wallId: 'w-north-west',
        kind: 'window',
        startMm: 600,
        endMm: 2200,
        bottomMm: 850,
        topMm: 2250
      },
      {
        openingId: 'door-entry',
        wallId: 'w-west',
        kind: 'door',
        startMm: 3400,
        endMm: 4400,
        bottomMm: 0,
        topMm: 2150
      }
    ],
    furnitureBoxes: [
      {
        furnitureId: 'furn-sofa',
        name: '意式双人沙发',
        positionMm: [2100, 3400, elev + 420],
        sizeMm: [2200, 950, 840],
        orientationXyzw: [0, 0, 0, 1]
      },
      {
        furnitureId: 'furn-island',
        name: '开放式岛台',
        positionMm: [4900, 3600, elev + 460],
        sizeMm: [1800, 850, 920],
        orientationXyzw: [0, 0, 0, 1]
      },
      {
        furnitureId: 'furn-table',
        name: '圆角茶几',
        positionMm: [2100, 2250, elev + 220],
        sizeMm: [1100, 650, 440],
        orientationXyzw: [0, 0, 0, 1]
      }
    ],
    cameras: createDefaultCameras(elev)
  }
}

export function createBlankFloorScene(
  sceneId: string,
  sourceAssetId: string,
  calibrationRevision: number,
  level: { levelId: string; elevationMm: number },
  wallHeightMm = 3000
): FloorplanSceneIR {
  const elev = level.elevationMm
  const safeWallH = Math.max(2200, Math.min(6500, Math.round(wallHeightMm)))
  const winTop = Math.min(2300, safeWallH - 200)
  const doorTop = Math.min(2150, safeWallH - 200)
  return {
    schemaVersion: SCENE_SCHEMA_VERSION,
    sceneId,
    revision: 1,
    coordinates: SCENE_COORDINATES,
    source: { assetId: sourceAssetId, calibrationRevision },
    level: { levelId: level.levelId, elevationMm: elev },
    vertices: [
      { vertexId: 'v1', xMm: 0, yMm: 0 },
      { vertexId: 'v2', xMm: 6400, yMm: 0 },
      { vertexId: 'v3', xMm: 6400, yMm: 5200 },
      { vertexId: 'v4', xMm: 0, yMm: 5200 }
    ],
    walls: [
      { wallId: 'w-south', startVertexId: 'v1', endVertexId: 'v2', thicknessMm: 240, heightMm: safeWallH },
      { wallId: 'w-east', startVertexId: 'v2', endVertexId: 'v3', thicknessMm: 240, heightMm: safeWallH },
      { wallId: 'w-north', startVertexId: 'v3', endVertexId: 'v4', thicknessMm: 240, heightMm: safeWallH },
      { wallId: 'w-west', startVertexId: 'v4', endVertexId: 'v1', thicknessMm: 240, heightMm: safeWallH }
    ],
    openings: [
      {
        openingId: 'win-main',
        wallId: 'w-north',
        kind: 'window',
        startMm: 2000,
        endMm: 4400,
        bottomMm: 850,
        topMm: winTop
      },
      {
        openingId: 'door-entry',
        wallId: 'w-west',
        kind: 'door',
        startMm: 3400,
        endMm: 4400,
        bottomMm: 0,
        topMm: doorTop
      }
    ],
    furnitureBoxes: [],
    cameras: createDefaultCameras(elev)
  }
}

export interface BuildThreeSceneOptions {
  selectedFurnitureId?: string | null
  openDoorIds?: Set<string>
  surfaceMaterials?: StudioSurfaceMaterials
  onTextureLoaded?: () => void
}

function buildWindowGlazingGroup(scene: FloorplanSceneIR): THREE.Group {
  const glazingGroup = new THREE.Group()
  glazingGroup.name = 'window-glazing'
  const vMap = new Map(scene.vertices.map((v) => [v.vertexId, v]))
  const windowOpenings = scene.openings.filter((o) => o.kind === 'window')
  if (windowOpenings.length === 0) return glazingGroup

  const glassMat = new THREE.MeshPhysicalMaterial({
    color: 0xdceeff,
    roughness: 0.06,
    metalness: 0.05,
    transmission: 0.78,
    ior: 1.48,
    transparent: true,
    opacity: 0.26,
    depthWrite: false
  })
  const frameMat = new THREE.MeshStandardMaterial({
    color: 0x2b2f36,
    roughness: 0.34,
    metalness: 0.68
  })

  for (const op of windowOpenings) {
    const wall = scene.walls.find((w) => w.wallId === op.wallId)
    if (!wall) continue
    const a = vMap.get(wall.startVertexId)
    const b = vMap.get(wall.endVertexId)
    if (!a || !b) continue

    const lenMm = Math.hypot(b.xMm - a.xMm, b.yMm - a.yMm)
    if (lenMm < 100) continue
    const ux = (b.xMm - a.xMm) / lenMm
    const uy = (b.yMm - a.yMm) / lenMm

    const winW = Math.max(0.2, (op.endMm - op.startMm) / 1000)
    const winH = Math.max(0.2, (op.topMm - op.bottomMm) / 1000)
    const midMm = (op.startMm + op.endMm) / 2
    const centerMm: Vec3 = [
      a.xMm + ux * midMm,
      a.yMm + uy * midMm,
      scene.level.elevationMm + (op.bottomMm + op.topMm) / 2
    ]
    const [cx, cy, cz] = toThreeGlTFPosition(centerMm)
    const wallAngleThree = Math.atan2(-uy, ux)

    const winGroup = new THREE.Group()
    winGroup.position.set(cx, cy, cz)
    winGroup.rotation.y = -wallAngleThree

    const frameT = 0.036
    const frameDepth = Math.min(0.12, Math.max(0.05, (wall.thicknessMm / 1000) * 0.45))

    const topBar = new THREE.Mesh(new THREE.BoxGeometry(winW, frameT, frameDepth), frameMat)
    topBar.position.set(0, winH / 2 - frameT / 2, 0)
    const botBar = new THREE.Mesh(new THREE.BoxGeometry(winW, frameT, frameDepth), frameMat)
    botBar.position.set(0, -winH / 2 + frameT / 2, 0)
    const leftBar = new THREE.Mesh(new THREE.BoxGeometry(frameT, Math.max(0.04, winH - frameT * 2), frameDepth), frameMat)
    leftBar.position.set(-winW / 2 + frameT / 2, 0, 0)
    const rightBar = new THREE.Mesh(new THREE.BoxGeometry(frameT, Math.max(0.04, winH - frameT * 2), frameDepth), frameMat)
    rightBar.position.set(winW / 2 - frameT / 2, 0, 0)
    for (const bar of [topBar, botBar, leftBar, rightBar]) {
      bar.castShadow = true
      bar.receiveShadow = true
      winGroup.add(bar)
    }

    const paneW = Math.max(0.05, winW - frameT * 2)
    const paneH = Math.max(0.05, winH - frameT * 2)
    const pane = new THREE.Mesh(new THREE.BoxGeometry(paneW, paneH, 0.012), glassMat)
    pane.castShadow = false
    pane.receiveShadow = false
    winGroup.add(pane)

    glazingGroup.add(winGroup)
  }

  if (glazingGroup.children.length === 0) {
    glassMat.dispose()
    frameMat.dispose()
  }

  return glazingGroup
}

function disposeMaterialWithTextures(mat: THREE.Material): void {
  const rec = mat as unknown as Record<string, unknown>
  for (const key of ['map', 'bumpMap', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'emissiveMap']) {
    const tex = rec[key]
    if (tex instanceof THREE.Texture) {
      tex.dispose()
    }
  }
  mat.dispose()
}

export function buildThreeSceneFromCompiled(
  compiled: CompiledSceneGeometry,
  floorplan?: FloorplanSceneIR,
  options: BuildThreeSceneOptions = {}
): THREE.Group {
  const group = new THREE.Group()
  const useProceduralFurniture = Boolean(floorplan)
  const elevM = (floorplan?.level.elevationMm ?? 0) / 1000

  // 1. 预计算地面真实尺寸（米）与墙体特征尺度，保证 PBR 纹理物理比例自然不拉伸
  let floorMinX = Infinity
  let floorMaxX = -Infinity
  let floorMinZ = Infinity
  let floorMaxZ = -Infinity
  let floorMinY = Infinity

  for (const tri of compiled.triangles) {
    if (tri.faceTag !== 'slab') continue
    for (const v of tri.verticesMm) {
      const [tx, ty, tz] = toThreeGlTFPosition(v)
      if (tx < floorMinX) floorMinX = tx
      if (tx > floorMaxX) floorMaxX = tx
      if (tz < floorMinZ) floorMinZ = tz
      if (tz > floorMaxZ) floorMaxZ = tz
      if (ty < floorMinY) floorMinY = ty
    }
  }
  if (!Number.isFinite(floorMinX)) {
    floorMinX = 0
    floorMaxX = 6.4
    floorMinZ = -5.2
    floorMaxZ = 0
    floorMinY = elevM - 0.15
  }
  const floorWidthM = Math.max(1, floorMaxX - floorMinX)
  const floorDepthM = Math.max(1, floorMaxZ - floorMinZ)

  let wallRefSpanM = 4.0
  if (floorplan && floorplan.walls.length > 0) {
    const vMap = new Map(floorplan.vertices.map((v) => [v.vertexId, v]))
    let sumLenM = 0
    let count = 0
    for (const w of floorplan.walls) {
      const a = vMap.get(w.startVertexId)
      const b = vMap.get(w.endVertexId)
      if (!a || !b) continue
      sumLenM += Math.hypot(b.xMm - a.xMm, b.yMm - a.yMm) / 1000
      count++
    }
    if (count > 0) {
      wallRefSpanM = Math.max(2.0, Math.min(12.0, sumLenM / count))
    }
  }
  const wallRefHeightM = Math.max(2.0, Math.min(6.5, (floorplan?.walls[0]?.heightMm ?? 2800) / 1000))

  // 2. 分桶收集位置与物理米制 UV 坐标
  const posBuckets = new Map<string, number[]>()
  const uvBuckets = new Map<string, number[]>()

  for (const tri of compiled.triangles) {
    if (useProceduralFurniture && tri.faceTag === 'furniture') continue
    const key = tri.faceTag === 'slab' ? 'slab' : tri.faceTag === 'furniture' ? 'furniture' : 'wall'
    let posList = posBuckets.get(key)
    let uvList = uvBuckets.get(key)
    if (!posList || !uvList) {
      posList = []
      uvList = []
      posBuckets.set(key, posList)
      uvBuckets.set(key, uvList)
    }

    const p0 = toThreeGlTFPosition(tri.verticesMm[0])
    const p1 = toThreeGlTFPosition(tri.verticesMm[1])
    const p2 = toThreeGlTFPosition(tri.verticesMm[2])

    const e1x = p1[0] - p0[0]
    const e1y = p1[1] - p0[1]
    const e1z = p1[2] - p0[2]
    const e2x = p2[0] - p0[0]
    const e2y = p2[1] - p0[1]
    const e2z = p2[2] - p0[2]
    let nx = e1y * e2z - e1z * e2y
    let ny = e1z * e2x - e1x * e2z
    let nz = e1x * e2y - e1y * e2x
    const nLen = Math.hypot(nx, ny, nz) || 1
    nx /= nLen
    ny /= nLen
    nz /= nLen

    const horizLen = Math.hypot(nx, nz) || 1
    const hx = -nz / horizLen
    const hz = nx / horizLen

    for (const [tx, ty, tz] of [p0, p1, p2]) {
      posList.push(tx, ty, tz)
      if (key === 'slab') {
        if (Math.abs(ny) >= 0.5) {
          uvList.push((tx - floorMinX) / floorWidthM, (tz - floorMinZ) / floorDepthM)
        } else {
          const horiz = Math.abs(nx) > Math.abs(nz) ? tz - floorMinZ : tx - floorMinX
          uvList.push(horiz / floorWidthM, (ty - floorMinY) / floorDepthM)
        }
      } else if (key === 'wall') {
        if (Math.abs(ny) < 0.7) {
          const alongWallM = tx * hx + tz * hz
          uvList.push(alongWallM / wallRefSpanM, (ty - elevM) / wallRefHeightM)
        } else {
          uvList.push(tx / wallRefSpanM, tz / wallRefHeightM)
        }
      } else {
        if (Math.abs(ny) >= 0.7) {
          uvList.push(tx, tz)
        } else if (Math.abs(nx) >= 0.7) {
          uvList.push(tz, ty - elevM)
        } else {
          uvList.push(tx, ty - elevM)
        }
      }
    }
  }

  // 3. 构建材质（传入 surfaceMaterials 时启用真实 PBR 贴图，省略时保持 100% 向后兼容白模）
  const surf = options.surfaceMaterials
  const tileScale = Math.max(0.5, Math.min(2.5, surf?.tileScale ?? 1))
  const floorPreset = surf ? getStudioPbrPreset(surf.floorId, 'floor') : null
  const wallPreset = surf ? getStudioPbrPreset(surf.wallId, 'wall') : null
  const furnPreset = surf ? getStudioPbrPreset(surf.furnitureId, 'furniture') : null

  const materials: Record<string, THREE.MeshStandardMaterial> = {}
  if (posBuckets.has('wall')) {
    materials.wall =
      surf && wallPreset
        ? createStudioSurfaceMaterial(
            wallPreset,
            (wallRefSpanM / wallPreset.tileSizeM) * tileScale,
            (wallRefHeightM / wallPreset.tileSizeM) * tileScale,
            surf.customWallDataUrl,
            options.onTextureLoaded
          )
        : new THREE.MeshStandardMaterial({ color: 0xe8e4dc, roughness: 0.86, metalness: 0.03 })
  }
  if (posBuckets.has('slab')) {
    materials.slab =
      surf && floorPreset
        ? createStudioSurfaceMaterial(
            floorPreset,
            (floorWidthM / floorPreset.tileSizeM) * tileScale,
            (floorDepthM / floorPreset.tileSizeM) * tileScale,
            surf.customFloorDataUrl,
            options.onTextureLoaded
          )
        : new THREE.MeshStandardMaterial({ color: 0x3b3834, roughness: 0.9, metalness: 0.02 })
  }
  if (posBuckets.has('furniture')) {
    materials.furniture =
      surf && furnPreset
        ? createStudioSurfaceMaterial(
            furnPreset,
            (1.2 / furnPreset.tileSizeM) * tileScale,
            (1.2 / furnPreset.tileSizeM) * tileScale
          )
        : new THREE.MeshStandardMaterial({ color: 0x60a5fa, roughness: 0.65, metalness: 0.08 })
  }

  for (const [key, coords] of posBuckets.entries()) {
    const geom = new THREE.BufferGeometry()
    geom.setAttribute('position', new THREE.Float32BufferAttribute(coords, 3))
    const uvs = uvBuckets.get(key)
    if (uvs) {
      geom.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2))
    }
    geom.computeVertexNormals()
    const mat = materials[key] ?? materials.wall
    const mesh = new THREE.Mesh(geom, mat)
    mesh.castShadow = key !== 'slab'
    mesh.receiveShadow = true
    group.add(mesh)
  }

  if (floorplan) {
    const furnRoot = new THREE.Group()
    furnRoot.name = 'procedural-furniture'

    let furnPbrMat: THREE.MeshStandardMaterial | null = null
    let selectedFurnPbrMat: THREE.MeshStandardMaterial | null = null
    let furnPbrMatUsed = false
    let selectedFurnPbrMatUsed = false

    const ensureFurnPbrMat = (isSelected: boolean): THREE.MeshStandardMaterial | null => {
      if (!surf || !furnPreset) return null
      const rep = (1.2 / furnPreset.tileSizeM) * tileScale
      if (isSelected) {
        if (!selectedFurnPbrMat) {
          selectedFurnPbrMat = createStudioSurfaceMaterial(furnPreset, rep, rep)
          selectedFurnPbrMat.emissive = new THREE.Color(0xd4b483)
          selectedFurnPbrMat.emissiveIntensity = 0.14
        }
        selectedFurnPbrMatUsed = true
        return selectedFurnPbrMat
      }
      if (!furnPbrMat) {
        furnPbrMat = createStudioSurfaceMaterial(furnPreset, rep, rep)
      }
      furnPbrMatUsed = true
      return furnPbrMat
    }

    for (const box of floorplan.furnitureBoxes) {
      const isSelected = options.selectedFurnitureId === box.furnitureId
      const furnGroup = buildProceduralFurnitureMesh(box, isSelected)

      if (surf && furnPreset) {
        const replacedCandidates = new Set<THREE.Material>()
        const stillReferenced = new Set<THREE.Material>()

        furnGroup.traverse((child) => {
          if (!(child instanceof THREE.Mesh)) return
          if (Array.isArray(child.material)) {
            child.material.forEach((m) => stillReferenced.add(m))
            return
          }
          const mat = child.material
          if (!(mat instanceof THREE.MeshStandardMaterial)) {
            stillReferenced.add(mat)
            return
          }
          const hex = mat.color.getHex()
          const isKeepSpecial =
            mat.transparent ||
            mat.emissiveIntensity > 0 ||
            mat.metalness >= 0.45 ||
            hex === 0xf8fafc ||
            hex === 0xf1eee8 ||
            hex === 0xdbeafe
          if (isKeepSpecial) {
            stillReferenced.add(mat)
            return
          }
          const pbrMat = ensureFurnPbrMat(isSelected)
          if (pbrMat) {
            replacedCandidates.add(mat)
            child.material = pbrMat
          } else {
            stillReferenced.add(mat)
          }
        })

        replacedCandidates.forEach((oldMat) => {
          if (!stillReferenced.has(oldMat)) {
            oldMat.dispose()
          }
        })
      }

      furnRoot.add(furnGroup)
    }

    if (furnPbrMat && !furnPbrMatUsed) disposeMaterialWithTextures(furnPbrMat)
    if (selectedFurnPbrMat && !selectedFurnPbrMatUsed) disposeMaterialWithTextures(selectedFurnPbrMat)

    group.add(furnRoot)
    group.add(buildInteractiveDoorsGroup(floorplan, options.openDoorIds ?? new Set()))
    group.add(buildWindowGlazingGroup(floorplan))
  }

  return group
}

/**
 * 将第一人称漫游视角（场景毫米坐标 + 水平偏航/俯仰角）转为标准 CameraSpec，
 * 以便直接锁死并导出 RGB + 16-bit Depth + 自动红字标注机位包。
 */
export function cameraSpecFromWalkState(
  eyeMm: Vec3,
  yawRad: number,
  pitchRad: number,
  cameraId: string
): CameraSpec {
  const safeYaw = Number.isFinite(yawRad) ? yawRad : 0
  const clampedPitch = Number.isFinite(pitchRad)
    ? Math.max(-1.55, Math.min(1.55, pitchRad))
    : 0
  const cosP = Math.cos(clampedPitch)
  const dirX = Math.cos(safeYaw) * cosP
  const dirY = Math.sin(safeYaw) * cosP
  const dirZ = Math.sin(clampedPitch)
  const targetMm: Vec3 = [
    eyeMm[0] + dirX * 2000,
    eyeMm[1] + dirY * 2000,
    eyeMm[2] + dirZ * 2000
  ]
  return {
    cameraId,
    cameraRevision: 1,
    positionMm: [Math.round(eyeMm[0]), Math.round(eyeMm[1]), Math.round(eyeMm[2])],
    orientationXyzw: lookAtQuaternionScene(eyeMm, targetMm),
    projection: 'perspective',
    verticalFovDeg: 55,
    nearMm: 100,
    farMm: 22000
  }
}

/**
 * 日照时段（07:00-18:00）与夜景暖光照明控制
 * 参考 wy51ai/floorplan-3d (MIT) 日照太阳高度角与色温映射。
 */
export function applyDaylightAndNight(
  sunLight: THREE.DirectionalLight,
  hemiLight: THREE.HemisphereLight,
  nightPointLights: THREE.PointLight[],
  renderer: THREE.WebGLRenderer,
  threeScene: THREE.Scene,
  sunHour: number,
  isNight: boolean,
  elevationM = 0
): void {
  const clamped = Math.max(7, Math.min(18, sunHour))
  const t = (clamped - 6) / 12
  const az = Math.PI * (0.15 + t * 0.7)
  const el = Math.sin(Math.PI * t) * 1.05 + 0.15
  const warm = 1 - Math.sin(Math.PI * t)

  sunLight.position.set(
    3.2 + Math.cos(az) * 14,
    elevationM + Math.sin(el) * 16 + 2.5,
    -2.6 - Math.sin(az) * 10 + 4
  )
  sunLight.color.setHSL(0.09, 0.45 + warm * 0.4, 0.92 - warm * 0.14)
  sunLight.intensity = isNight ? 0.08 : 1.15 + Math.sin(Math.PI * t) * 1.1
  hemiLight.intensity = isNight ? 0.22 : 0.82

  for (const pt of nightPointLights) {
    pt.intensity = isNight ? 5.5 : 0.35
  }

  threeScene.background = new THREE.Color(isNight ? 0x0b0e17 : 0x161b26)
  renderer.setClearColor(isNight ? 0x0b0e17 : 0x161b26, 1)
}

export function applyCameraSpecToThree(camera: THREE.PerspectiveCamera, spec: CameraSpec, profile: RenderProfile): void {
  const [px, py, pz] = toThreeGlTFPosition(spec.positionMm)
  camera.position.set(px, py, pz)
  const [rightS, upS, backS] = quaternionAxes(spec.orientationXyzw)
  const toThreeDir = ([x, y, z]: Vec3) => new THREE.Vector3(x, z, -y)
  const m = new THREE.Matrix4().makeBasis(toThreeDir(rightS), toThreeDir(upS), toThreeDir(backS))
  camera.quaternion.setFromRotationMatrix(m)
  camera.fov = spec.verticalFovDeg
  camera.aspect = profile.width / profile.height
  camera.near = spec.nearMm / 1000
  camera.far = spec.farMm / 1000
  camera.updateProjectionMatrix()
  camera.updateMatrixWorld(true)
}

async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const copy = new Uint8Array(bytes.byteLength)
  copy.set(bytes)
  const digest = await crypto.subtle.digest('SHA-256', copy.buffer)
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('')
}

function canvasToPngBytes(canvas: HTMLCanvasElement): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(async (blob) => {
      if (!blob) return reject(new Error('Failed to encode PNG'))
      const buf = await blob.arrayBuffer()
      resolve(new Uint8Array(buf))
    }, 'image/png')
  })
}

export function drawAnnotationOverlayCanvas(
  rgbCanvas: HTMLCanvasElement,
  annotations: RenderAnnotations
): HTMLCanvasElement {
  const out = document.createElement('canvas')
  out.width = rgbCanvas.width
  out.height = rgbCanvas.height
  const ctx = out.getContext('2d')!
  ctx.drawImage(rgbCanvas, 0, 0)

  ctx.font = 'bold 12px system-ui, -apple-system, sans-serif'
  const placed: Array<{ x: number; y: number; w: number; h: number }> = []

  for (const item of annotations.annotations) {
    const [cx, cy] = item.pixelCenter
    const textW = ctx.measureText(item.text).width + 12
    const boxH = 20
    let bx = Math.max(4, Math.min(out.width - textW - 4, cx - textW / 2))
    let by = Math.max(4, Math.min(out.height - boxH - 4, cy - boxH / 2))

    const overlaps = placed.some(
      (p) => bx < p.x + p.w + 4 && bx + textW + 4 > p.x && by < p.y + p.h + 4 && by + boxH + 4 > p.y
    )
    if (overlaps) {
      by = Math.max(4, by - 24)
    }
    placed.push({ x: bx, y: by, w: textW, h: boxH })

    ctx.fillStyle = 'rgba(225, 29, 72, 0.9)'
    ctx.fillRect(bx, by, textW, boxH)
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)'
    ctx.lineWidth = 1
    ctx.strokeRect(bx, by, textW, boxH)
    ctx.fillStyle = '#ffffff'
    ctx.fillText(item.text, bx + 6, by + 14)
  }

  return out
}

export async function exportCameraRenderBundle(params: {
  renderer: THREE.WebGLRenderer
  threeScene: THREE.Scene
  floorplan: FloorplanSceneIR
  cameraSpec: CameraSpec
  projectId: string
  profile?: RenderProfile
}): Promise<{
  bundle: RenderBundle
  payloads: RenderChannelPayload[]
  annotations: RenderAnnotations
  rgbDataUrl: string
  overlayDataUrl: string
}> {
  const profile = params.profile ?? STUDIO_RENDER_PROFILE
  const compiled = compileFloorplanScene(params.floorplan)

  // 1. 离屏渲染 sRGB 白模 PNG
  const target = new THREE.WebGLRenderTarget(profile.width, profile.height, {
    type: THREE.UnsignedByteType,
    format: THREE.RGBAFormat
  })
  const exportCamera = new THREE.PerspectiveCamera()
  applyCameraSpecToThree(exportCamera, params.cameraSpec, profile)

  const prevTarget = params.renderer.getRenderTarget()
  params.renderer.setRenderTarget(target)
  params.renderer.render(params.threeScene, exportCamera)
  const pixels = new Uint8Array(profile.width * profile.height * 4)
  params.renderer.readRenderTargetPixels(target, 0, 0, profile.width, profile.height, pixels)
  params.renderer.setRenderTarget(prevTarget)
  target.dispose()

  // WebGL 像素 Y 轴翻转回 top-left 图像原点
  const rgbCanvas = document.createElement('canvas')
  rgbCanvas.width = profile.width
  rgbCanvas.height = profile.height
  const ctx = rgbCanvas.getContext('2d')!
  const imgData = ctx.createImageData(profile.width, profile.height)
  for (let y = 0; y < profile.height; y++) {
    const srcRow = (profile.height - 1 - y) * profile.width * 4
    const dstRow = y * profile.width * 4
    imgData.data.set(pixels.subarray(srcRow, srcRow + profile.width * 4), dstRow)
  }
  ctx.putImageData(imgData, 0, 0)
  const rgbBytes = await canvasToPngBytes(rgbCanvas)
  const rgbDataUrl = rgbCanvas.toDataURL('image/png')

  // 2. 精确线性轴向 16-bit 毫米 Depth PNG + 家具 Depth 遮挡自动标注
  const depthGrid = rasterizeDepthMm(compiled, params.cameraSpec, profile)
  const depthBytes = await encodeDepth16Png(depthGrid, profile.width, profile.height)
  const annotations = generateFurnitureAnnotations(params.floorplan, params.cameraSpec, profile, depthGrid)
  const annotationsBytes = new TextEncoder().encode(JSON.stringify(annotations, null, 2))

  // 3. 可选红字叠图 PNG
  const overlayCanvas = drawAnnotationOverlayCanvas(rgbCanvas, annotations)
  const overlayBytes = await canvasToPngBytes(overlayCanvas)
  const overlayDataUrl = overlayCanvas.toDataURL('image/png')

  const stamp = Date.now()
  const bundleId = `bundle_${params.cameraSpec.cameraId}_r${params.floorplan.revision}_${stamp}`
  const rgbAssetId = `${bundleId}_rgb`
  const depthAssetId = `${bundleId}_depth`
  const annAssetId = `${bundleId}_annotations`
  const overlayAssetId = `${bundleId}_overlay`

  const [rgbHash, depthHash, annHash, overlayHash] = await Promise.all([
    sha256Hex(rgbBytes),
    sha256Hex(depthBytes),
    sha256Hex(annotationsBytes),
    sha256Hex(overlayBytes)
  ])

  const bundle: RenderBundle = {
    schemaVersion: SCENE_SCHEMA_VERSION,
    bundleId,
    projectId: params.projectId,
    sceneId: params.floorplan.sceneId,
    sceneRevision: params.floorplan.revision,
    cameraId: params.cameraSpec.cameraId,
    cameraRevision: params.cameraSpec.cameraRevision,
    compilerVersion: GEOMETRY_COMPILER_VERSION,
    backend: { id: 'threejs-studio', version: THREE.REVISION },
    renderProfile: profile,
    channels: [
      {
        type: 'rgb',
        encoding: 'srgb-png',
        width: profile.width,
        height: profile.height,
        assetId: rgbAssetId,
        sha256: rgbHash
      },
      {
        type: 'depth',
        encoding: 'linear-mm-gray16-png',
        width: profile.width,
        height: profile.height,
        assetId: depthAssetId,
        sha256: depthHash
      },
      {
        type: 'annotations',
        encoding: 'json',
        width: profile.width,
        height: profile.height,
        assetId: annAssetId,
        sha256: annHash
      },
      {
        type: 'annotation-overlay',
        encoding: 'srgb-overlay-png',
        width: profile.width,
        height: profile.height,
        assetId: overlayAssetId,
        sha256: overlayHash
      }
    ]
  }

  const payloads: RenderChannelPayload[] = [
    { assetId: rgbAssetId, bytes: rgbBytes },
    { assetId: depthAssetId, bytes: depthBytes },
    { assetId: annAssetId, bytes: annotationsBytes },
    { assetId: overlayAssetId, bytes: overlayBytes }
  ]

  return { bundle, payloads, annotations, rgbDataUrl, overlayDataUrl }
}
