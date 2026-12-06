import type { CameraSpec, FloorplanSceneIR, FurnitureBox, RenderProfile } from '../sceneContract'
import { createDepthProjector, rasterizeDepthMm } from './cameraMath'
import { compileFloorplanScene, type CompiledSceneGeometry, type SceneTriangle } from './compiler'

export type CameraImpactStatus = 'visible-changed' | 'occluded' | 'out-of-frame' | 'undetermined'
export type ImpactComponentKind = 'opening' | 'wall' | 'furniture' | 'slab'
export interface ChangedBBoxPx { x: number; y: number; width: number; height: number }
export interface ComponentCameraImpact {
  entityId: string; kind: ImpactComponentKind; status: CameraImpactStatus
  changedPixelCount: number; changedBBoxPx: ChangedBBoxPx | null; summary: string
}
export interface CameraImpactDiff {
  sceneId: string; prevSceneRevision: number; nextSceneRevision: number; cameraId: string; cameraRevision: number
  components: ComponentCameraImpact[]; summary: string
}

type Aperture = Pick<FurnitureBox, 'positionMm' | 'sizeMm' | 'orientationXyzw'>
interface Component {
  entityId: string; label: string; signature: string
  shape: { kind: 'opening'; aperture: Aperture } | { kind: Exclude<ImpactComponentKind, 'opening'>; triangles: SceneTriangle[] }
}
interface PixelBounds { minX: number; minY: number; maxX: number; maxY: number }
interface ProjectedDepths { front: Uint16Array; back: Uint16Array }

const DEPTH_TOLERANCE_MM = 2
const emptyBounds = (): PixelBounds => ({ minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity })
const includePixel = (b: PixelBounds, x: number, y: number): void => {
  b.minX = Math.min(b.minX, x); b.minY = Math.min(b.minY, y); b.maxX = Math.max(b.maxX, x); b.maxY = Math.max(b.maxY, y)
}
const depthChanged = (a: number, b: number) => (a === 0) !== (b === 0) || Math.abs(a - b) > DEPTH_TOLERANCE_MM
const nearerThanSurface = (m: number, s: number) => m !== 0 && m < s - DEPTH_TOLERANCE_MM
const matchingSurface = (m: number, s: number) => m !== 0 && s !== 0 && Math.abs(m - s) <= DEPTH_TOLERANCE_MM

function sceneComponents(scene: FloorplanSceneIR, geometry: CompiledSceneGeometry): Map<string, Component> {
  const components = new Map<string, Component>()
  const add = (part: Component) => components.set(`${part.shape.kind}:${part.entityId}`, part)
  const meshes = new Map<string, SceneTriangle[]>()
  for (const tri of geometry.triangles) {
    const list = meshes.get(tri.entityId) ?? []
    list.push(tri); meshes.set(tri.entityId, list)
  }
  for (const { entityId, triangles } of geometry.blenderEditable.walls) {
    add({ entityId, label: `墙体 ${entityId}`, signature: JSON.stringify(triangles), shape: { kind: 'wall', triangles: meshes.get(entityId) ?? [] } })
  }
  for (const box of scene.furnitureBoxes) {
    const triangles = meshes.get(box.furnitureId) ?? []
    add({ entityId: box.furnitureId, label: `家具 ${box.name}`, signature: JSON.stringify([box.name, triangles]), shape: { kind: 'furniture', triangles } })
  }
  const slab = geometry.triangles.find((t) => t.faceTag === 'slab')
  if (slab) {
    const triangles = meshes.get(slab.entityId) ?? []
    add({ entityId: slab.entityId, label: `楼板 ${slab.entityId}`, signature: JSON.stringify(triangles), shape: { kind: 'slab', triangles } })
  }
  const verts = new Map(scene.vertices.map((v) => [v.vertexId, v]))
  const walls = new Map(scene.walls.map((w) => [w.wallId, w]))
  const cutters = new Map(geometry.blenderEditable.cutters.map((c) => [c.entityId, c]))
  for (const op of scene.openings) {
    const wall = walls.get(op.wallId)!, s = verts.get(wall.startVertexId)!, e = verts.get(wall.endVertexId)!
    const dx = e.xMm - s.xMm, dy = e.yMm - s.yMm, t = (op.startMm + op.endMm) / (2 * Math.hypot(dx, dy))
    const aperture: Aperture = {
      positionMm: [s.xMm + t * dx, s.yMm + t * dy, scene.level.elevationMm + (op.bottomMm + op.topMm) / 2],
      sizeMm: [op.endMm - op.startMm, wall.thicknessMm, op.topMm - op.bottomMm],
      orientationXyzw: cutters.get(op.openingId)!.orientationXyzw
    }
    add({ entityId: op.openingId, label: `${op.kind === 'window' ? '窗' : '门'} ${op.openingId}`, signature: JSON.stringify([op.kind, op.wallId, aperture]), shape: { kind: 'opening', aperture } })
  }
  return components
}

function projectComponent(
  part: Component | undefined, projector: ReturnType<typeof createDepthProjector>,
  depths: ProjectedDepths, width: number, bounds: PixelBounds
): boolean {
  if (!part) return false
  if (part.shape.kind === 'opening') {
    return projector.visitBox(part.shape.aperture, (off, entry, exit) => {
      depths.front[off] = Math.round(entry); depths.back[off] = Math.round(exit); includePixel(bounds, off % width, Math.floor(off / width))
    })
  }
  return projector.visitTriangles(part.shape.triangles, (off, depthMm) => {
    const rounded = Math.round(depthMm), cur = depths.front[off]
    if (cur === 0 || rounded < cur) depths.front[off] = rounded
    includePixel(bounds, off % width, Math.floor(off / width))
  })
}

function opensAt(depth: number, closedFront: number, closedBack: number, openFront: number, openBack: number): boolean {
  if (openFront === 0 || depth < openFront - DEPTH_TOLERANCE_MM || depth > openBack + DEPTH_TOLERANCE_MM) return false
  return closedFront === 0 ||
    (openFront < closedFront && depth <= closedFront + DEPTH_TOLERANCE_MM) ||
    (openBack > closedBack && depth >= closedBack - DEPTH_TOLERANCE_MM)
}

function componentImpact(
  before: Component | undefined, after: Component | undefined,
  projector: ReturnType<typeof createDepthProjector>, width: number,
  previousDepth: Uint16Array, nextDepth: Uint16Array, previousShape: ProjectedDepths, nextShape: ProjectedDepths
): ComponentCameraImpact {
  const part = (after ?? before)!, kind = part.shape.kind, bounds = emptyBounds(), changed = emptyBounds()
  const prevInFrame = projectComponent(before, projector, previousShape, width, bounds)
  const nextInFrame = projectComponent(after, projector, nextShape, width, bounds)
  let changedPixelCount = 0, prevSampled = false, nextSampled = false, allOccluded = true

  for (let y = bounds.minY; y <= bounds.maxY; y++) {
    for (let x = bounds.minX; x <= bounds.maxX; x++) {
      const off = y * width + x, prevFront = previousShape.front[off], nextFront = nextShape.front[off]
      if (prevFront === 0 && nextFront === 0) continue
      const prevBack = previousShape.back[off], nextBack = nextShape.back[off]
      previousShape.front[off] = previousShape.back[off] = nextShape.front[off] = nextShape.back[off] = 0
      const prevDepth = previousDepth[off], newDepth = nextDepth[off]
      prevSampled ||= prevFront !== 0; nextSampled ||= nextFront !== 0
      if ((prevFront && !nearerThanSurface(prevDepth, prevFront)) || (nextFront && !nearerThanSurface(newDepth, nextFront))) allOccluded = false
      if (!depthChanged(prevDepth, newDepth)) continue

      const attributable = kind === 'opening'
        ? (newDepth === 0 || (prevDepth > 0 && prevDepth < newDepth)
          ? opensAt(prevDepth, prevFront, prevBack, nextFront, nextBack)
          : opensAt(newDepth, nextFront, nextBack, prevFront, prevBack))
        : (depthChanged(prevFront, nextFront) && (matchingSurface(prevDepth, prevFront) || matchingSurface(newDepth, nextFront)))
      if (!attributable) continue
      changedPixelCount++; includePixel(changed, x, y)
    }
  }

  const occlusionConfirmed = allOccluded && (!prevInFrame || prevSampled) && (!nextInFrame || nextSampled)
  const status: CameraImpactStatus = changedPixelCount > 0 ? 'visible-changed' : !prevInFrame && !nextInFrame ? 'out-of-frame' : occlusionConfirmed ? 'occluded' : 'undetermined'
  const changedBBoxPx = changedPixelCount > 0 ? { x: changed.minX, y: changed.minY, width: changed.maxX - changed.minX + 1, height: changed.maxY - changed.minY + 1 } : null
  const desc: Record<CameraImpactStatus, string> = {
    'visible-changed': `有 ${changedPixelCount} 个像素发生深度变化`, occluded: '投影被更近的表面遮挡',
    'out-of-frame': '变更前后的投影均在画幅外', undetermined: '深度样本不足以判定可见变化'
  }
  return { entityId: part.entityId, kind, status, changedPixelCount, changedBBoxPx, summary: `${part.label}：${desc[status]}` }
}

export function computeCameraImpactDiff(
  prevScene: FloorplanSceneIR, nextScene: FloorplanSceneIR, camera: CameraSpec, profile: RenderProfile
): CameraImpactDiff {
  if (prevScene.sceneId !== nextScene.sceneId) throw new Error('Camera impact requires revisions of the same scene')
  const projector = createDepthProjector(camera, profile)
  const before = compileFloorplanScene(prevScene), after = compileFloorplanScene(nextScene)
  const oldParts = sceneComponents(prevScene, before), newParts = sceneComponents(nextScene, after)
  const changed = [...new Set([...oldParts.keys(), ...newParts.keys()])].sort()
    .filter((k) => oldParts.get(k)?.signature !== newParts.get(k)?.signature)

  const components: ComponentCameraImpact[] = []
  if (changed.length > 0) {
    const prevDepth = rasterizeDepthMm(before, camera, profile), nextDepth = rasterizeDepthMm(after, camera, profile)
    const prevShape = { front: new Uint16Array(prevDepth.length), back: new Uint16Array(prevDepth.length) }
    const nextShape = { front: new Uint16Array(nextDepth.length), back: new Uint16Array(nextDepth.length) }
    for (const k of changed) components.push(componentImpact(oldParts.get(k), newParts.get(k), projector, profile.width, prevDepth, nextDepth, prevShape, nextShape))
  }
  const counts: Record<CameraImpactStatus, number> = { 'visible-changed': 0, occluded: 0, 'out-of-frame': 0, undetermined: 0 }
  for (const part of components) counts[part.status]++
  return {
    sceneId: nextScene.sceneId, prevSceneRevision: prevScene.revision, nextSceneRevision: nextScene.revision,
    cameraId: camera.cameraId, cameraRevision: camera.cameraRevision, components,
    summary: components.length === 0 ? '未发现构件变更' :
      `共 ${components.length} 个变动构件，${counts['visible-changed']} 个可见变化，${counts.occluded} 个被遮挡，${counts['out-of-frame']} 个出画，${counts.undetermined} 个无法判定`
  }
}
