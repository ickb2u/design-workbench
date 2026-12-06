import * as THREE from 'three'
import {
  SCENE_COORDINATES, SCENE_SCHEMA_VERSION,
  type CameraSpec, type FloorplanSceneIR, type QuaternionXyzw, type RenderAnnotations, type RenderBundle, type RenderProfile, type Vec3
} from '../../../../shared/sceneContract'
import type { RenderChannelPayload } from '../../../../shared/bridgeApi'
import {
  GEOMETRY_COMPILER_VERSION, compileFloorplanScene, quaternionAxes, toThreeGlTFPosition, type CompiledSceneGeometry
} from '../../../../shared/geometry/compiler'
import { encodeDepth16Png, generateFurnitureAnnotations, rasterizeDepthMm } from '../../../../shared/geometry/cameraMath'
import { buildInteractiveDoorsGroup, buildProceduralFurnitureMesh } from './furnitureMeshBuilder'
import { createStudioSurfaceMaterial, getStudioPbrPreset, type StudioSurfaceMaterials } from './pbrThreeMaterials'

export const STUDIO_RENDER_PROFILE: RenderProfile = {
  profileId: 'studio-whitebox-16x9', version: '1.0.0', width: 640, height: 360,
  pixelAspectRatio: 1, imageOrigin: 'top-left', pixelCenter: 'half-pixel', occlusion: 'opaque-with-openings'
}

export interface BuildThreeSceneOptions {
  selectedFurnitureId?: string | null; openDoorIds?: Set<string>
  surfaceMaterials?: StudioSurfaceMaterials; onTextureLoaded?: () => void
}

export function lookAtQuaternionScene(eyeMm: Vec3, targetMm: Vec3): QuaternionXyzw {
  const forward = new THREE.Vector3(targetMm[0] - eyeMm[0], targetMm[1] - eyeMm[1], targetMm[2] - eyeMm[2])
  if (forward.lengthSq() < 1e-12) forward.set(1, 0, 0)
  else forward.normalize()
  const worldUp = Math.abs(forward.z) > 0.999 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(0, 0, 1)
  const right = new THREE.Vector3().crossVectors(forward, worldUp).normalize()
  const up = new THREE.Vector3().crossVectors(right, forward).normalize()
  const q = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(right, up, forward.clone().negate())).normalize()
  return [q.x, q.y, q.z, q.w]
}

export function createDefaultCameras(elevationMm = 0): CameraSpec[] {
  return (
    [
      ['camera-a', [900, 900, elevationMm + 1550], [4200, 3800, elevationMm + 1250]],
      ['camera-b', [5400, 950, elevationMm + 1600], [1800, 3900, elevationMm + 1200]]
    ] as Array<[string, Vec3, Vec3]>
  ).map(([cameraId, positionMm, targetMm]) => ({
    cameraId, cameraRevision: 1, positionMm, orientationXyzw: lookAtQuaternionScene(positionMm, targetMm),
    projection: 'perspective', verticalFovDeg: 52, nearMm: 100, farMm: 20000
  }))
}

const mkWall = (wallId: string, startVertexId: string, endVertexId: string, thicknessMm: number, heightMm: number) => ({
  wallId, startVertexId, endVertexId, thicknessMm, heightMm
})

export function createStarterFloorplanScene(
  sceneId: string, sourceAssetId: string, calibrationRevision: number, wallHeightMm = 2800,
  level: { levelId: string; elevationMm: number } = { levelId: 'level-1f', elevationMm: 0 }
): FloorplanSceneIR {
  const elev = level.elevationMm
  return {
    schemaVersion: SCENE_SCHEMA_VERSION, sceneId, revision: 1, coordinates: SCENE_COORDINATES,
    source: { assetId: sourceAssetId, calibrationRevision }, level: { levelId: level.levelId, elevationMm: elev },
    vertices: [
      { vertexId: 'v1', xMm: 0, yMm: 0 }, { vertexId: 'v2', xMm: 6400, yMm: 0 }, { vertexId: 'v3', xMm: 6400, yMm: 5200 },
      { vertexId: 'v4', xMm: 0, yMm: 5200 }, { vertexId: 'v5', xMm: 3600, yMm: 5200 }, { vertexId: 'v6', xMm: 3600, yMm: 3100 }
    ],
    walls: [
      mkWall('w-south', 'v1', 'v2', 240, wallHeightMm), mkWall('w-east', 'v2', 'v3', 240, wallHeightMm),
      mkWall('w-north-east', 'v3', 'v5', 240, wallHeightMm), mkWall('w-north-west', 'v5', 'v4', 240, wallHeightMm),
      mkWall('w-west', 'v4', 'v1', 240, wallHeightMm), mkWall('w-t-divider', 'v5', 'v6', 180, wallHeightMm)
    ],
    openings: [
      { openingId: 'win-main', wallId: 'w-north-west', kind: 'window', startMm: 600, endMm: 2200, bottomMm: 850, topMm: 2250 },
      { openingId: 'door-entry', wallId: 'w-west', kind: 'door', startMm: 3400, endMm: 4400, bottomMm: 0, topMm: 2150 }
    ],
    furnitureBoxes: [
      { furnitureId: 'furn-sofa', name: '意式双人沙发', positionMm: [2100, 3400, elev + 420], sizeMm: [2200, 950, 840], orientationXyzw: [0, 0, 0, 1] },
      { furnitureId: 'furn-island', name: '开放式岛台', positionMm: [4900, 3600, elev + 460], sizeMm: [1800, 850, 920], orientationXyzw: [0, 0, 0, 1] },
      { furnitureId: 'furn-table', name: '圆角茶几', positionMm: [2100, 2250, elev + 220], sizeMm: [1100, 650, 440], orientationXyzw: [0, 0, 0, 1] }
    ],
    cameras: createDefaultCameras(elev)
  }
}

export function createBlankFloorScene(
  sceneId: string, sourceAssetId: string, calibrationRevision: number,
  level: { levelId: string; elevationMm: number }, wallHeightMm = 3000
): FloorplanSceneIR {
  const elev = level.elevationMm, safeWallH = Math.max(2200, Math.min(6500, Math.round(wallHeightMm)))
  return {
    schemaVersion: SCENE_SCHEMA_VERSION, sceneId, revision: 1, coordinates: SCENE_COORDINATES,
    source: { assetId: sourceAssetId, calibrationRevision }, level: { levelId: level.levelId, elevationMm: elev },
    vertices: [
      { vertexId: 'v1', xMm: 0, yMm: 0 }, { vertexId: 'v2', xMm: 6400, yMm: 0 },
      { vertexId: 'v3', xMm: 6400, yMm: 5200 }, { vertexId: 'v4', xMm: 0, yMm: 5200 }
    ],
    walls: [
      mkWall('w-south', 'v1', 'v2', 240, safeWallH), mkWall('w-east', 'v2', 'v3', 240, safeWallH),
      mkWall('w-north', 'v3', 'v4', 240, safeWallH), mkWall('w-west', 'v4', 'v1', 240, safeWallH)
    ],
    openings: [
      { openingId: 'win-main', wallId: 'w-north', kind: 'window', startMm: 2000, endMm: 4400, bottomMm: 850, topMm: Math.min(2300, safeWallH - 200) },
      { openingId: 'door-entry', wallId: 'w-west', kind: 'door', startMm: 3400, endMm: 4400, bottomMm: 0, topMm: Math.min(2150, safeWallH - 200) }
    ],
    furnitureBoxes: [],
    cameras: createDefaultCameras(elev)
  }
}

function buildWindowGlazingGroup(scene: FloorplanSceneIR): THREE.Group {
  const glazingGroup = new THREE.Group(); glazingGroup.name = 'window-glazing'
  const windows = scene.openings.filter((o) => o.kind === 'window')
  if (windows.length === 0) return glazingGroup
  const vMap = new Map(scene.vertices.map((v) => [v.vertexId, v]))
  const glassMat = new THREE.MeshPhysicalMaterial({
    color: 0xdceeff, roughness: 0.06, metalness: 0.05, transmission: 0.78, ior: 1.48, transparent: true, opacity: 0.26, depthWrite: false
  })
  const frameMat = new THREE.MeshStandardMaterial({ color: 0x2b2f36, roughness: 0.34, metalness: 0.68 })

  for (const op of windows) {
    const wall = scene.walls.find((w) => w.wallId === op.wallId)
    const a = wall && vMap.get(wall.startVertexId), b = wall && vMap.get(wall.endVertexId)
    if (!wall || !a || !b) continue
    const lenMm = Math.hypot(b.xMm - a.xMm, b.yMm - a.yMm)
    if (lenMm < 100) continue
    const ux = (b.xMm - a.xMm) / lenMm, uy = (b.yMm - a.yMm) / lenMm, midMm = (op.startMm + op.endMm) / 2
    const winW = Math.max(0.2, (op.endMm - op.startMm) / 1000), winH = Math.max(0.2, (op.topMm - op.bottomMm) / 1000)
    const [cx, cy, cz] = toThreeGlTFPosition([a.xMm + ux * midMm, a.yMm + uy * midMm, scene.level.elevationMm + (op.bottomMm + op.topMm) / 2])
    const winGroup = new THREE.Group(); winGroup.position.set(cx, cy, cz); winGroup.rotation.y = -Math.atan2(-uy, ux)
    const frameT = 0.036, frameD = Math.min(0.12, Math.max(0.05, (wall.thicknessMm / 1000) * 0.45)), sideH = Math.max(0.04, winH - frameT * 2)
    for (const [bw, bh, bx, by] of [
      [winW, frameT, 0, winH / 2 - frameT / 2], [winW, frameT, 0, -winH / 2 + frameT / 2],
      [frameT, sideH, -winW / 2 + frameT / 2, 0], [frameT, sideH, winW / 2 - frameT / 2, 0]
    ] as Array<[number, number, number, number]>) {
      const bar = new THREE.Mesh(new THREE.BoxGeometry(bw, bh, frameD), frameMat)
      bar.position.set(bx, by, 0); bar.castShadow = true; bar.receiveShadow = true; winGroup.add(bar)
    }
    const pane = new THREE.Mesh(new THREE.BoxGeometry(Math.max(0.05, winW - frameT * 2), Math.max(0.05, winH - frameT * 2), 0.012), glassMat)
    pane.castShadow = false; pane.receiveShadow = false; winGroup.add(pane); glazingGroup.add(winGroup)
  }
  if (glazingGroup.children.length === 0) { glassMat.dispose(); frameMat.dispose() }
  return glazingGroup
}

function disposeMaterialWithTextures(mat: THREE.Material): void {
  const rec = mat as unknown as Record<string, unknown>
  for (const key of ['map', 'bumpMap', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'emissiveMap']) {
    if (rec[key] instanceof THREE.Texture) (rec[key] as THREE.Texture).dispose()
  }
  mat.dispose()
}

export function buildThreeSceneFromCompiled(
  compiled: CompiledSceneGeometry, floorplan?: FloorplanSceneIR, options: BuildThreeSceneOptions = {}
): THREE.Group {
  const group = new THREE.Group(), useProceduralFurniture = Boolean(floorplan), elevM = (floorplan?.level.elevationMm ?? 0) / 1000
  let floorMinX = Infinity, floorMaxX = -Infinity, floorMinZ = Infinity, floorMaxZ = -Infinity, floorMinY = Infinity
  for (const tri of compiled.triangles) {
    if (tri.faceTag !== 'slab') continue
    for (const v of tri.verticesMm) {
      const [tx, ty, tz] = toThreeGlTFPosition(v)
      if (tx < floorMinX) floorMinX = tx; if (tx > floorMaxX) floorMaxX = tx
      if (tz < floorMinZ) floorMinZ = tz; if (tz > floorMaxZ) floorMaxZ = tz; if (ty < floorMinY) floorMinY = ty
    }
  }
  if (!Number.isFinite(floorMinX)) { floorMinX = 0; floorMaxX = 6.4; floorMinZ = -5.2; floorMaxZ = 0; floorMinY = elevM - 0.15 }
  const floorWidthM = Math.max(1, floorMaxX - floorMinX), floorDepthM = Math.max(1, floorMaxZ - floorMinZ)

  let wallRefSpanM = 4.0
  if (floorplan?.walls.length) {
    const vMap = new Map(floorplan.vertices.map((v) => [v.vertexId, v]))
    let sumLenM = 0, count = 0
    for (const w of floorplan.walls) {
      const a = vMap.get(w.startVertexId), b = vMap.get(w.endVertexId)
      if (a && b) { sumLenM += Math.hypot(b.xMm - a.xMm, b.yMm - a.yMm) / 1000; count++ }
    }
    if (count > 0) wallRefSpanM = Math.max(2.0, Math.min(12.0, sumLenM / count))
  }
  const wallRefHeightM = Math.max(2.0, Math.min(6.5, (floorplan?.walls[0]?.heightMm ?? 2800) / 1000))

  const posBuckets = new Map<string, number[]>(), uvBuckets = new Map<string, number[]>()
  for (const tri of compiled.triangles) {
    if (useProceduralFurniture && tri.faceTag === 'furniture') continue
    const key = tri.faceTag === 'slab' ? 'slab' : tri.faceTag === 'furniture' ? 'furniture' : 'wall'
    let posList = posBuckets.get(key), uvList = uvBuckets.get(key)
    if (!posList || !uvList) { posList = []; uvList = []; posBuckets.set(key, posList); uvBuckets.set(key, uvList) }
    const p0 = toThreeGlTFPosition(tri.verticesMm[0]), p1 = toThreeGlTFPosition(tri.verticesMm[1]), p2 = toThreeGlTFPosition(tri.verticesMm[2])
    const e1x = p1[0] - p0[0], e1y = p1[1] - p0[1], e1z = p1[2] - p0[2]
    const e2x = p2[0] - p0[0], e2y = p2[1] - p0[1], e2z = p2[2] - p0[2]
    let nx = e1y * e2z - e1z * e2y, ny = e1z * e2x - e1x * e2z, nz = e1x * e2y - e1y * e2x
    const nLen = Math.hypot(nx, ny, nz) || 1; nx /= nLen; ny /= nLen; nz /= nLen
    const horizLen = Math.hypot(nx, nz) || 1, hx = -nz / horizLen, hz = nx / horizLen

    for (const [tx, ty, tz] of [p0, p1, p2]) {
      posList.push(tx, ty, tz)
      if (key === 'slab') {
        uvList.push(
          Math.abs(ny) >= 0.5 ? (tx - floorMinX) / floorWidthM : (Math.abs(nx) > Math.abs(nz) ? tz - floorMinZ : tx - floorMinX) / floorWidthM,
          Math.abs(ny) >= 0.5 ? (tz - floorMinZ) / floorDepthM : (ty - floorMinY) / floorDepthM
        )
      } else if (key === 'wall') {
        uvList.push((Math.abs(ny) < 0.7 ? tx * hx + tz * hz : tx) / wallRefSpanM, (Math.abs(ny) < 0.7 ? ty - elevM : tz) / wallRefHeightM)
      } else {
        uvList.push(Math.abs(ny) >= 0.7 ? tx : Math.abs(nx) >= 0.7 ? tz : tx, Math.abs(ny) >= 0.7 ? tz : ty - elevM)
      }
    }
  }

  const surf = options.surfaceMaterials, tileScale = Math.max(0.5, Math.min(2.5, surf?.tileScale ?? 1))
  const floorPreset = surf ? getStudioPbrPreset(surf.floorId, 'floor') : null
  const wallPreset = surf ? getStudioPbrPreset(surf.wallId, 'wall') : null
  const furnPreset = surf ? getStudioPbrPreset(surf.furnitureId, 'furniture') : null
  const materials: Record<string, THREE.MeshStandardMaterial> = {}
  if (posBuckets.has('wall')) {
    materials.wall = surf && wallPreset
      ? createStudioSurfaceMaterial(wallPreset, (wallRefSpanM / wallPreset.tileSizeM) * tileScale, (wallRefHeightM / wallPreset.tileSizeM) * tileScale, surf.customWallDataUrl, options.onTextureLoaded)
      : new THREE.MeshStandardMaterial({ color: 0xe8e4dc, roughness: 0.86, metalness: 0.03 })
  }
  if (posBuckets.has('slab')) {
    materials.slab = surf && floorPreset
      ? createStudioSurfaceMaterial(floorPreset, (floorWidthM / floorPreset.tileSizeM) * tileScale, (floorDepthM / floorPreset.tileSizeM) * tileScale, surf.customFloorDataUrl, options.onTextureLoaded)
      : new THREE.MeshStandardMaterial({ color: 0x3b3834, roughness: 0.9, metalness: 0.02 })
  }
  if (posBuckets.has('furniture')) {
    materials.furniture = surf && furnPreset
      ? createStudioSurfaceMaterial(furnPreset, (1.2 / furnPreset.tileSizeM) * tileScale, (1.2 / furnPreset.tileSizeM) * tileScale)
      : new THREE.MeshStandardMaterial({ color: 0x60a5fa, roughness: 0.65, metalness: 0.08 })
  }

  for (const [key, coords] of posBuckets.entries()) {
    const geom = new THREE.BufferGeometry()
    geom.setAttribute('position', new THREE.Float32BufferAttribute(coords, 3))
    const uvs = uvBuckets.get(key)
    if (uvs) geom.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2))
    geom.computeVertexNormals()
    const mesh = new THREE.Mesh(geom, materials[key] ?? materials.wall)
    mesh.castShadow = key !== 'slab'; mesh.receiveShadow = true; group.add(mesh)
  }

  if (floorplan) {
    const furnRoot = new THREE.Group(); furnRoot.name = 'procedural-furniture'
    let furnPbrMat: THREE.MeshStandardMaterial | null = null, selFurnPbrMat: THREE.MeshStandardMaterial | null = null
    let furnUsed = false, selUsed = false
    const ensureFurnPbrMat = (isSelected: boolean): THREE.MeshStandardMaterial | null => {
      if (!surf || !furnPreset) return null
      const rep = (1.2 / furnPreset.tileSizeM) * tileScale
      if (isSelected) {
        if (!selFurnPbrMat) { selFurnPbrMat = createStudioSurfaceMaterial(furnPreset, rep, rep); selFurnPbrMat.emissive = new THREE.Color(0xd4b483); selFurnPbrMat.emissiveIntensity = 0.14 }
        selUsed = true; return selFurnPbrMat
      }
      if (!furnPbrMat) furnPbrMat = createStudioSurfaceMaterial(furnPreset, rep, rep)
      furnUsed = true; return furnPbrMat
    }
    for (const box of floorplan.furnitureBoxes) {
      const isSelected = options.selectedFurnitureId === box.furnitureId
      const furnGroup = buildProceduralFurnitureMesh(box, isSelected)
      if (surf && furnPreset) {
        const replaced = new Set<THREE.Material>(), kept = new Set<THREE.Material>()
        furnGroup.traverse((child) => {
          if (!(child instanceof THREE.Mesh)) return
          if (Array.isArray(child.material)) { child.material.forEach((m) => kept.add(m)); return }
          const mat = child.material
          if (!(mat instanceof THREE.MeshStandardMaterial)) { kept.add(mat); return }
          const hex = mat.color.getHex()
          const keepSpecial = mat.transparent || mat.emissiveIntensity > 0 || mat.metalness >= 0.45 || hex === 0xf8fafc || hex === 0xf1eee8 || hex === 0xdbeafe
          const pbrMat = keepSpecial ? null : ensureFurnPbrMat(isSelected)
          if (pbrMat) { replaced.add(mat); child.material = pbrMat } else kept.add(mat)
        })
        replaced.forEach((m) => { if (!kept.has(m)) m.dispose() })
      }
      furnRoot.add(furnGroup)
    }
    if (furnPbrMat && !furnUsed) disposeMaterialWithTextures(furnPbrMat)
    if (selFurnPbrMat && !selUsed) disposeMaterialWithTextures(selFurnPbrMat)
    group.add(furnRoot, buildInteractiveDoorsGroup(floorplan, options.openDoorIds ?? new Set()), buildWindowGlazingGroup(floorplan))
  }
  return group
}

/** 第一人称漫游视角 → 标准 CameraSpec（防俯仰奇异点，输出单位四元数） */
export function cameraSpecFromWalkState(eyeMm: Vec3, yawRad: number, pitchRad: number, cameraId: string): CameraSpec {
  const safeYaw = Number.isFinite(yawRad) ? yawRad : 0
  const clampedPitch = Number.isFinite(pitchRad) ? Math.max(-1.55, Math.min(1.55, pitchRad)) : 0
  const cosP = Math.cos(clampedPitch)
  const targetMm: Vec3 = [eyeMm[0] + Math.cos(safeYaw) * cosP * 2000, eyeMm[1] + Math.sin(safeYaw) * cosP * 2000, eyeMm[2] + Math.sin(clampedPitch) * 2000]
  return {
    cameraId, cameraRevision: 1, positionMm: [Math.round(eyeMm[0]), Math.round(eyeMm[1]), Math.round(eyeMm[2])],
    orientationXyzw: lookAtQuaternionScene(eyeMm, targetMm), projection: 'perspective', verticalFovDeg: 55, nearMm: 100, farMm: 22000
  }
}

export function applyDaylightAndNight(
  sunLight: THREE.DirectionalLight, hemiLight: THREE.HemisphereLight, nightPointLights: THREE.PointLight[],
  renderer: THREE.WebGLRenderer, threeScene: THREE.Scene, sunHour: number, isNight: boolean, elevationM = 0
): void {
  const t = (Math.max(7, Math.min(18, sunHour)) - 6) / 12
  const az = Math.PI * (0.15 + t * 0.7), el = Math.sin(Math.PI * t) * 1.05 + 0.15, warm = 1 - Math.sin(Math.PI * t)
  sunLight.position.set(3.2 + Math.cos(az) * 14, elevationM + Math.sin(el) * 16 + 2.5, -2.6 - Math.sin(az) * 10 + 4)
  sunLight.color.setHSL(0.09, 0.45 + warm * 0.4, 0.92 - warm * 0.14)
  sunLight.intensity = isNight ? 0.08 : 1.15 + Math.sin(Math.PI * t) * 1.1
  hemiLight.intensity = isNight ? 0.22 : 0.82
  for (const pt of nightPointLights) pt.intensity = isNight ? 5.5 : 0.35
  const bgHex = isNight ? 0x0b0e17 : 0x161b26
  threeScene.background = new THREE.Color(bgHex); renderer.setClearColor(bgHex, 1)
}

export function applyCameraSpecToThree(camera: THREE.PerspectiveCamera, spec: CameraSpec, profile: RenderProfile): void {
  const [px, py, pz] = toThreeGlTFPosition(spec.positionMm)
  camera.position.set(px, py, pz)
  const [rightS, upS, backS] = quaternionAxes(spec.orientationXyzw)
  const toThreeDir = ([x, y, z]: Vec3) => new THREE.Vector3(x, z, -y)
  camera.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(toThreeDir(rightS), toThreeDir(upS), toThreeDir(backS)))
  camera.fov = spec.verticalFovDeg; camera.aspect = profile.width / profile.height
  camera.near = spec.nearMm / 1000; camera.far = spec.farMm / 1000
  camera.updateProjectionMatrix(); camera.updateMatrixWorld(true)
}

async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const copy = new Uint8Array(bytes.byteLength); copy.set(bytes)
  const digest = await crypto.subtle.digest('SHA-256', copy.buffer)
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('')
}

function canvasToPngBytes(canvas: HTMLCanvasElement): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(async (blob) => (blob ? resolve(new Uint8Array(await blob.arrayBuffer())) : reject(new Error('Failed to encode PNG'))), 'image/png')
  })
}

export function drawAnnotationOverlayCanvas(rgbCanvas: HTMLCanvasElement, annotations: RenderAnnotations): HTMLCanvasElement {
  const out = Object.assign(document.createElement('canvas'), { width: rgbCanvas.width, height: rgbCanvas.height })
  const ctx = out.getContext('2d')!
  ctx.drawImage(rgbCanvas, 0, 0); ctx.font = 'bold 12px system-ui, -apple-system, sans-serif'
  const placed: Array<{ x: number; y: number; w: number; h: number }> = []
  for (const item of annotations.annotations) {
    const [cx, cy] = item.pixelCenter, textW = ctx.measureText(item.text).width + 12, boxH = 20
    const bx = Math.max(4, Math.min(out.width - textW - 4, cx - textW / 2))
    let by = Math.max(4, Math.min(out.height - boxH - 4, cy - boxH / 2))
    if (placed.some((p) => bx < p.x + p.w + 4 && bx + textW + 4 > p.x && by < p.y + p.h + 4 && by + boxH + 4 > p.y)) by = Math.max(4, by - 24)
    placed.push({ x: bx, y: by, w: textW, h: boxH })
    ctx.fillStyle = 'rgba(225, 29, 72, 0.9)'; ctx.fillRect(bx, by, textW, boxH)
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)'; ctx.lineWidth = 1; ctx.strokeRect(bx, by, textW, boxH)
    ctx.fillStyle = '#ffffff'; ctx.fillText(item.text, bx + 6, by + 14)
  }
  return out
}

export async function exportCameraRenderBundle(params: {
  renderer: THREE.WebGLRenderer; threeScene: THREE.Scene; floorplan: FloorplanSceneIR
  cameraSpec: CameraSpec; projectId: string; profile?: RenderProfile
}): Promise<{
  bundle: RenderBundle; payloads: RenderChannelPayload[]; annotations: RenderAnnotations; rgbDataUrl: string; overlayDataUrl: string
}> {
  const profile = params.profile ?? STUDIO_RENDER_PROFILE, compiled = compileFloorplanScene(params.floorplan)
  const target = new THREE.WebGLRenderTarget(profile.width, profile.height, { type: THREE.UnsignedByteType, format: THREE.RGBAFormat })
  const exportCamera = new THREE.PerspectiveCamera(); applyCameraSpecToThree(exportCamera, params.cameraSpec, profile)
  const prevTarget = params.renderer.getRenderTarget()
  params.renderer.setRenderTarget(target); params.renderer.render(params.threeScene, exportCamera)
  const pixels = new Uint8Array(profile.width * profile.height * 4)
  params.renderer.readRenderTargetPixels(target, 0, 0, profile.width, profile.height, pixels)
  params.renderer.setRenderTarget(prevTarget); target.dispose()

  const rgbCanvas = Object.assign(document.createElement('canvas'), { width: profile.width, height: profile.height })
  const ctx = rgbCanvas.getContext('2d')!, imgData = ctx.createImageData(profile.width, profile.height)
  for (let y = 0; y < profile.height; y++) {
    const srcRow = (profile.height - 1 - y) * profile.width * 4
    imgData.data.set(pixels.subarray(srcRow, srcRow + profile.width * 4), y * profile.width * 4)
  }
  ctx.putImageData(imgData, 0, 0)
  const rgbBytes = await canvasToPngBytes(rgbCanvas), rgbDataUrl = rgbCanvas.toDataURL('image/png')
  const depthGrid = rasterizeDepthMm(compiled, params.cameraSpec, profile)
  const depthBytes = await encodeDepth16Png(depthGrid, profile.width, profile.height)
  const annotations = generateFurnitureAnnotations(params.floorplan, params.cameraSpec, profile, depthGrid)
  const annotationsBytes = new TextEncoder().encode(JSON.stringify(annotations, null, 2))
  const overlayCanvas = drawAnnotationOverlayCanvas(rgbCanvas, annotations)
  const overlayBytes = await canvasToPngBytes(overlayCanvas), overlayDataUrl = overlayCanvas.toDataURL('image/png')

  const bundleId = `bundle_${params.cameraSpec.cameraId}_r${params.floorplan.revision}_${Date.now()}`
  const specs: Array<(
    | { type: 'rgb'; encoding: 'srgb-png' }
    | { type: 'depth'; encoding: 'linear-mm-gray16-png' }
    | { type: 'annotations'; encoding: 'json' }
    | { type: 'annotation-overlay'; encoding: 'srgb-overlay-png' }
  ) & { suffix: string; bytes: Uint8Array }> = [
    { type: 'rgb', encoding: 'srgb-png', suffix: 'rgb', bytes: rgbBytes },
    { type: 'depth', encoding: 'linear-mm-gray16-png', suffix: 'depth', bytes: depthBytes },
    { type: 'annotations', encoding: 'json', suffix: 'annotations', bytes: annotationsBytes },
    { type: 'annotation-overlay', encoding: 'srgb-overlay-png', suffix: 'overlay', bytes: overlayBytes }
  ]
  const hashes = await Promise.all(specs.map((s) => sha256Hex(s.bytes)))
  const bundle: RenderBundle = {
    schemaVersion: SCENE_SCHEMA_VERSION, bundleId, projectId: params.projectId, sceneId: params.floorplan.sceneId,
    sceneRevision: params.floorplan.revision, cameraId: params.cameraSpec.cameraId, cameraRevision: params.cameraSpec.cameraRevision,
    compilerVersion: GEOMETRY_COMPILER_VERSION, backend: { id: 'threejs-studio', version: THREE.REVISION }, renderProfile: profile,
    channels: specs.map((s, i) => ({ ...s, width: profile.width, height: profile.height, assetId: `${bundleId}_${s.suffix}`, sha256: hashes[i] })) as RenderBundle['channels']
  }
  return { bundle, payloads: specs.map((s) => ({ assetId: `${bundleId}_${s.suffix}`, bytes: s.bytes })), annotations, rgbDataUrl, overlayDataUrl }
}
