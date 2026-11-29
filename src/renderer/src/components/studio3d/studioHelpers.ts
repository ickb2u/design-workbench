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

export function createDefaultCameras(): CameraSpec[] {
  return [
    {
      cameraId: 'camera-a',
      cameraRevision: 1,
      positionMm: [900, 900, 1550],
      orientationXyzw: lookAtQuaternionScene([900, 900, 1550], [4200, 3800, 1250]),
      projection: 'perspective',
      verticalFovDeg: 52,
      nearMm: 100,
      farMm: 20000
    },
    {
      cameraId: 'camera-b',
      cameraRevision: 1,
      positionMm: [5400, 950, 1600],
      orientationXyzw: lookAtQuaternionScene([5400, 950, 1600], [1800, 3900, 1200]),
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
  wallHeightMm = 2800
): FloorplanSceneIR {
  return {
    schemaVersion: SCENE_SCHEMA_VERSION,
    sceneId,
    revision: 1,
    coordinates: SCENE_COORDINATES,
    source: { assetId: sourceAssetId, calibrationRevision },
    level: { levelId: 'level-1f', elevationMm: 0 },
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
        positionMm: [2100, 3400, 420],
        sizeMm: [2200, 950, 840],
        orientationXyzw: [0, 0, 0, 1]
      },
      {
        furnitureId: 'furn-island',
        name: '开放式岛台',
        positionMm: [4900, 3600, 460],
        sizeMm: [1800, 850, 920],
        orientationXyzw: [0, 0, 0, 1]
      },
      {
        furnitureId: 'furn-table',
        name: '圆角茶几',
        positionMm: [2100, 2250, 220],
        sizeMm: [1100, 650, 440],
        orientationXyzw: [0, 0, 0, 1]
      }
    ],
    cameras: createDefaultCameras()
  }
}

export interface BuildThreeSceneOptions {
  selectedFurnitureId?: string | null
  openDoorIds?: Set<string>
}

export function buildThreeSceneFromCompiled(
  compiled: CompiledSceneGeometry,
  floorplan?: FloorplanSceneIR,
  options: BuildThreeSceneOptions = {}
): THREE.Group {
  const group = new THREE.Group()
  const buckets = new Map<string, number[]>()
  const useProceduralFurniture = Boolean(floorplan)

  for (const tri of compiled.triangles) {
    if (useProceduralFurniture && tri.faceTag === 'furniture') continue
    const key = tri.faceTag === 'slab' ? 'slab' : tri.faceTag === 'furniture' ? 'furniture' : 'wall'
    let list = buckets.get(key)
    if (!list) {
      list = []
      buckets.set(key, list)
    }
    for (const v of tri.verticesMm) {
      const [tx, ty, tz] = toThreeGlTFPosition(v)
      list.push(tx, ty, tz)
    }
  }

  const materials: Record<string, THREE.MeshStandardMaterial> = {
    wall: new THREE.MeshStandardMaterial({ color: 0xe8e4dc, roughness: 0.86, metalness: 0.03 }),
    slab: new THREE.MeshStandardMaterial({ color: 0x3b3834, roughness: 0.9, metalness: 0.02 }),
    furniture: new THREE.MeshStandardMaterial({ color: 0x60a5fa, roughness: 0.65, metalness: 0.08 })
  }

  for (const [key, coords] of buckets.entries()) {
    const geom = new THREE.BufferGeometry()
    geom.setAttribute('position', new THREE.Float32BufferAttribute(coords, 3))
    geom.computeVertexNormals()
    const mesh = new THREE.Mesh(geom, materials[key] ?? materials.wall)
    mesh.castShadow = key !== 'slab'
    mesh.receiveShadow = true
    group.add(mesh)
  }

  if (floorplan) {
    const furnRoot = new THREE.Group()
    furnRoot.name = 'procedural-furniture'
    for (const box of floorplan.furnitureBoxes) {
      furnRoot.add(buildProceduralFurnitureMesh(box, options.selectedFurnitureId === box.furnitureId))
    }
    group.add(furnRoot)
    group.add(buildInteractiveDoorsGroup(floorplan, options.openDoorIds ?? new Set()))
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
  isNight: boolean
): void {
  const clamped = Math.max(7, Math.min(18, sunHour))
  const t = (clamped - 6) / 12
  const az = Math.PI * (0.15 + t * 0.7)
  const el = Math.sin(Math.PI * t) * 1.05 + 0.15
  const warm = 1 - Math.sin(Math.PI * t)

  sunLight.position.set(
    3.2 + Math.cos(az) * 14,
    Math.sin(el) * 16 + 2.5,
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
