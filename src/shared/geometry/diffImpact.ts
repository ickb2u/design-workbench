import type { CameraSpec, FloorplanSceneIR, FurnitureBox, RenderProfile } from '../sceneContract'
import { createDepthProjector, rasterizeDepthMm } from './cameraMath'
import { compileFloorplanScene, type CompiledSceneGeometry, type SceneTriangle } from './compiler'

export type CameraImpactStatus = 'visible-changed' | 'occluded' | 'out-of-frame' | 'undetermined'
export type ImpactComponentKind = 'opening' | 'wall' | 'furniture' | 'slab'

export interface ChangedBBoxPx {
  /** Top-left pixel index, with width and height counted in whole pixels. */
  x: number
  y: number
  width: number
  height: number
}

export interface ComponentCameraImpact {
  entityId: string
  kind: ImpactComponentKind
  status: CameraImpactStatus
  changedPixelCount: number
  changedBBoxPx: ChangedBBoxPx | null
  summary: string
}

export interface CameraImpactDiff {
  sceneId: string
  prevSceneRevision: number
  nextSceneRevision: number
  cameraId: string
  cameraRevision: number
  components: ComponentCameraImpact[]
  summary: string
}

type Aperture = Pick<FurnitureBox, 'positionMm' | 'sizeMm' | 'orientationXyzw'>
interface Component {
  entityId: string
  label: string
  signature: string
  shape: { kind: 'opening'; aperture: Aperture } | {
    kind: Exclude<ImpactComponentKind, 'opening'>
    triangles: SceneTriangle[]
  }
}

const DEPTH_TOLERANCE_MM = 2

function sceneComponents(scene: FloorplanSceneIR, geometry: CompiledSceneGeometry): Map<string, Component> {
  const components = new Map<string, Component>()
  const add = (part: Component) => components.set(`${part.shape.kind}:${part.entityId}`, part)
  const meshes = new Map<string, SceneTriangle[]>()
  for (const triangle of geometry.triangles) {
    const faces = meshes.get(triangle.entityId) ?? []
    faces.push(triangle)
    meshes.set(triangle.entityId, faces)
  }

  for (const { entityId, triangles } of geometry.blenderEditable.walls) {
    // Compare wall solids before openings are cut. A window edit changes the
    // render triangles of its host wall, but is a change to the window itself.
    add({ entityId, label: `墙体 ${entityId}`, signature: JSON.stringify(triangles),
      shape: { kind: 'wall', triangles: meshes.get(entityId) ?? [] } })
  }
  for (const box of scene.furnitureBoxes) {
    const entityId = box.furnitureId
    const triangles = meshes.get(entityId) ?? []
    add({ entityId, label: `家具 ${box.name}`, signature: JSON.stringify([box.name, triangles]),
      shape: { kind: 'furniture', triangles } })
  }
  const slab = geometry.triangles.find(triangle => triangle.faceTag === 'slab')
  if (slab) {
    const triangles = meshes.get(slab.entityId) ?? []
    add({ entityId: slab.entityId, label: `楼板 ${slab.entityId}`, signature: JSON.stringify(triangles),
      shape: { kind: 'slab', triangles } })
  }

  const vertices = new Map(scene.vertices.map(vertex => [vertex.vertexId, vertex]))
  const walls = new Map(scene.walls.map(wall => [wall.wallId, wall]))
  const cutters = new Map(geometry.blenderEditable.cutters.map(cutter => [cutter.entityId, cutter]))
  for (const opening of scene.openings) {
    const entityId = opening.openingId
    const wall = walls.get(opening.wallId)!
    const start = vertices.get(wall.startVertexId)!
    const end = vertices.get(wall.endVertexId)!
    const dx = end.xMm - start.xMm
    const dy = end.yMm - start.yMm
    const t = (opening.startMm + opening.endMm) / (2 * Math.hypot(dx, dy))
    // The Blender cutter deliberately overruns boundary faces. Project the
    // actual opening dimensions so the diff follows the render mesh.
    const aperture: Aperture = {
      positionMm: [start.xMm + t * dx, start.yMm + t * dy,
        scene.level.elevationMm + (opening.bottomMm + opening.topMm) / 2],
      sizeMm: [opening.endMm - opening.startMm, wall.thicknessMm, opening.topMm - opening.bottomMm],
      orientationXyzw: cutters.get(entityId)!.orientationXyzw
    }
    add({ entityId, label: `${opening.kind === 'window' ? '窗' : '门'} ${entityId}`,
      signature: JSON.stringify([opening.kind, opening.wallId, aperture]), shape: { kind: 'opening', aperture } })
  }
  return components
}

interface PixelBounds {
  minX: number
  minY: number
  maxX: number
  maxY: number
}

function emptyBounds(): PixelBounds {
  return { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity }
}

function includePixel(bounds: PixelBounds, x: number, y: number): void {
  bounds.minX = Math.min(bounds.minX, x)
  bounds.minY = Math.min(bounds.minY, y)
  bounds.maxX = Math.max(bounds.maxX, x)
  bounds.maxY = Math.max(bounds.maxY, y)
}

interface ProjectedDepths {
  front: Uint16Array
  back: Uint16Array
}

function projectComponent(
  part: Component | undefined, projector: ReturnType<typeof createDepthProjector>,
  depths: ProjectedDepths, width: number, bounds: PixelBounds
): boolean {
  if (!part) return false
  const { shape } = part
  if (shape.kind === 'opening') {
    return projector.visitBox(shape.aperture, (offset, entry, exit) => {
      depths.front[offset] = Math.round(entry)
      depths.back[offset] = Math.round(exit)
      includePixel(bounds, offset % width, Math.floor(offset / width))
    })
  }
  return projector.visitTriangles(shape.triangles, (offset, depthMm) => {
    const rounded = Math.round(depthMm)
    const current = depths.front[offset]
    if (current === 0 || rounded < current) depths.front[offset] = rounded
    includePixel(bounds, offset % width, Math.floor(offset / width))
  })
}

function depthChanged(a: number, b: number): boolean {
  return (a === 0) !== (b === 0) || Math.abs(a - b) > DEPTH_TOLERANCE_MM
}

function nearerThanSurface(measured: number, surface: number): boolean {
  return measured !== 0 && measured < surface - DEPTH_TOLERANCE_MM
}

function matchingSurface(measured: number, surface: number): boolean {
  return measured !== 0 && surface !== 0 && Math.abs(measured - surface) <= DEPTH_TOLERANCE_MM
}

function opensAt(depth: number, closedFront: number, closedBack: number, openFront: number, openBack: number): boolean {
  if (openFront === 0 || depth < openFront - DEPTH_TOLERANCE_MM || depth > openBack + DEPTH_TOLERANCE_MM) return false
  // The nearer scene hit must lie where the other revision has an aperture
  // and this one does not. Depth changes behind both apertures are unrelated.
  return closedFront === 0 ||
    (openFront < closedFront && depth <= closedFront + DEPTH_TOLERANCE_MM) ||
    (openBack > closedBack && depth >= closedBack - DEPTH_TOLERANCE_MM)
}

function componentImpact(
  before: Component | undefined, after: Component | undefined,
  projector: ReturnType<typeof createDepthProjector>, width: number,
  previousDepth: Uint16Array, nextDepth: Uint16Array, previousShape: ProjectedDepths, nextShape: ProjectedDepths
): ComponentCameraImpact {
  const part = (after ?? before)!
  const kind = part.shape.kind
  const bounds = emptyBounds()
  const prevInFrame = projectComponent(before, projector, previousShape, width, bounds)
  const nextInFrame = projectComponent(after, projector, nextShape, width, bounds)
  const changed = emptyBounds()
  let changedPixelCount = 0
  let prevSampled = false
  let nextSampled = false
  let allCoveredSamplesOccluded = true

  for (let y = bounds.minY; y <= bounds.maxY; y++) {
    for (let x = bounds.minX; x <= bounds.maxX; x++) {
      const offset = y * width + x
      const prevFront = previousShape.front[offset]
      const nextFront = nextShape.front[offset]
      if (prevFront === 0 && nextFront === 0) continue
      const prevBack = previousShape.back[offset]
      const nextBack = nextShape.back[offset]
      previousShape.front[offset] = previousShape.back[offset] = 0
      nextShape.front[offset] = nextShape.back[offset] = 0
      const prevDepth = previousDepth[offset]
      const newDepth = nextDepth[offset]
      prevSampled ||= prevFront !== 0
      nextSampled ||= nextFront !== 0
      if ((prevFront && !nearerThanSurface(prevDepth, prevFront)) ||
          (nextFront && !nearerThanSurface(newDepth, nextFront))) allCoveredSamplesOccluded = false
      if (!depthChanged(prevDepth, newDepth)) continue

      let attributable: boolean
      if (kind === 'opening') {
        const previousIsNearer = newDepth === 0 || (prevDepth > 0 && prevDepth < newDepth)
        attributable = previousIsNearer
          ? opensAt(prevDepth, prevFront, prevBack, nextFront, nextBack)
          : opensAt(newDepth, nextFront, nextBack, prevFront, prevBack)
      } else {
        attributable = depthChanged(prevFront, nextFront) &&
          (matchingSurface(prevDepth, prevFront) || matchingSurface(newDepth, nextFront))
      }
      if (!attributable) continue
      changedPixelCount++
      includePixel(changed, x, y)
    }
  }

  const occlusionConfirmed = allCoveredSamplesOccluded && (!prevInFrame || prevSampled) && (!nextInFrame || nextSampled)
  const status = changedPixelCount > 0 ? 'visible-changed'
    : !prevInFrame && !nextInFrame ? 'out-of-frame'
    : occlusionConfirmed ? 'occluded'
    : 'undetermined'
  const changedBBoxPx = changedPixelCount > 0 ? {
    x: changed.minX, y: changed.minY,
    width: changed.maxX - changed.minX + 1, height: changed.maxY - changed.minY + 1
  } : null
  const explanation = {
    'visible-changed': `有 ${changedPixelCount} 个像素发生深度变化`,
    occluded: '投影被更近的表面遮挡',
    'out-of-frame': '变更前后的投影均在画幅外',
    undetermined: '深度样本不足以判定可见变化'
  }
  return { entityId: part.entityId, kind, status, changedPixelCount, changedBBoxPx,
    summary: `${part.label}：${explanation[status]}` }
}

/** Compare scene revisions using the same locked camera and raster profile. */
export function computeCameraImpactDiff(
  prevScene: FloorplanSceneIR, nextScene: FloorplanSceneIR, camera: CameraSpec, profile: RenderProfile
): CameraImpactDiff {
  if (prevScene.sceneId !== nextScene.sceneId) throw new Error('Camera impact requires revisions of the same scene')
  const projector = createDepthProjector(camera, profile)
  const before = compileFloorplanScene(prevScene)
  const after = compileFloorplanScene(nextScene)
  const oldParts = sceneComponents(prevScene, before)
  const newParts = sceneComponents(nextScene, after)
  const changed = [...new Set([...oldParts.keys(), ...newParts.keys()])].sort()
    .filter(key => oldParts.get(key)?.signature !== newParts.get(key)?.signature)

  const components: ComponentCameraImpact[] = []
  if (changed.length > 0) {
    const previousDepth = rasterizeDepthMm(before, camera, profile)
    const nextDepth = rasterizeDepthMm(after, camera, profile)
    const previousShape = { front: new Uint16Array(previousDepth.length), back: new Uint16Array(previousDepth.length) }
    const nextShape = { front: new Uint16Array(nextDepth.length), back: new Uint16Array(nextDepth.length) }
    for (const key of changed) {
      components.push(componentImpact(oldParts.get(key), newParts.get(key), projector, profile.width,
        previousDepth, nextDepth, previousShape, nextShape))
    }
  }

  const counts: Record<CameraImpactStatus, number> = { 'visible-changed': 0, occluded: 0, 'out-of-frame': 0, undetermined: 0 }
  for (const part of components) counts[part.status]++
  return {
    sceneId: nextScene.sceneId, prevSceneRevision: prevScene.revision, nextSceneRevision: nextScene.revision,
    cameraId: camera.cameraId, cameraRevision: camera.cameraRevision, components,
    summary: components.length === 0 ? '未发现构件变更' :
      `共 ${components.length} 个变动构件，${counts['visible-changed']} 个可见变化，${counts.occluded} 个被遮挡，` +
      `${counts['out-of-frame']} 个出画，${counts.undetermined} 个无法判定`
  }
}
