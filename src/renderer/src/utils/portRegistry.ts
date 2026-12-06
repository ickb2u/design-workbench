import type { Connection, Edge, Node } from '@xyflow/react'
import { PortReference, PortType, validatePortConnection, validatePortReference } from '../../../shared/sceneContract'

export const PORT_LABELS: Record<PortType, string> = {
  planAsset: '平面资产 (planAsset)',
  scene: '3D 场景 (scene)',
  renderBundle: '机位包 (renderBundle)'
}

const NODE_DEFAULT_OUTPUT_PORT: Record<string, PortType> = {
  imageInput: 'planAsset', preview3d: 'renderBundle', aiGenerate: 'renderBundle',
  relight: 'renderBundle', camera: 'renderBundle', storyboard: 'renderBundle', skillPipeline: 'renderBundle'
}

const NODE_DEFAULT_INPUT_PORT: Record<string, PortType> = {
  preview3d: 'planAsset', aiGenerate: 'renderBundle', relight: 'renderBundle',
  camera: 'renderBundle', storyboard: 'renderBundle', skillPipeline: 'planAsset'
}

export function extractPortTypeFromHandle(
  handleId: string | null | undefined,
  direction: 'out' | 'in',
  nodeType?: string
): PortType | null {
  if (handleId?.startsWith(`${direction}:`)) {
    const candidate = handleId.slice(direction.length + 1)
    if (candidate === 'planAsset' || candidate === 'scene' || candidate === 'renderBundle') return candidate
  }
  if (!nodeType) return null
  return (direction === 'out' ? NODE_DEFAULT_OUTPUT_PORT : NODE_DEFAULT_INPUT_PORT)[nodeType] ?? null
}

export function checkTypedConnection(
  connection: Connection,
  nodes: Node[]
): { ok: true; portType: PortType } | { ok: false; reason: string } {
  if (!connection.source || !connection.target) return { ok: false, reason: '连线缺少起点或终点节点' }
  if (connection.source === connection.target) return { ok: false, reason: '不允许将节点连接到自身' }
  const outType = extractPortTypeFromHandle(connection.sourceHandle, 'out', nodes.find((n) => n.id === connection.source)?.type)
  const inType = extractPortTypeFromHandle(connection.targetHandle, 'in', nodes.find((n) => n.id === connection.target)?.type)
  if (!outType || !inType) return { ok: false, reason: '节点端口未声明有效的契约类型' }
  try {
    validatePortConnection(outType, inType)
    return { ok: true, portType: outType }
  } catch {
    return { ok: false, reason: `端口类型不匹配：无法将 ${PORT_LABELS[outType]} 接入 ${PORT_LABELS[inType]}` }
  }
}

export interface ResolvedUpstream<T extends PortType> {
  sourceNodeId: string
  sourceLabel: string
  ref: PortReference[T]
}

export function resolveUpstreamRef<T extends PortType>(
  targetNodeId: string,
  expectedPort: T,
  nodes: Node[],
  edges: Edge[]
): ResolvedUpstream<T> | null {
  const targetType = nodes.find((n) => n.id === targetNodeId)?.type
  for (const edge of edges) {
    if (edge.target !== targetNodeId) continue
    const sourceNode = nodes.find((n) => n.id === edge.source)
    if (!sourceNode) continue
    if (
      extractPortTypeFromHandle(edge.sourceHandle, 'out', sourceNode.type) !== expectedPort ||
      extractPortTypeFromHandle(edge.targetHandle, 'in', targetType) !== expectedPort
    ) continue
    const data = (sourceNode.data ?? {}) as Record<string, unknown>
    const rawRef = expectedPort === 'planAsset' ? data.planAssetRef : expectedPort === 'scene' ? data.sceneRef : data.renderBundleRef
    if (!rawRef) continue
    try {
      return {
        sourceNodeId: sourceNode.id,
        sourceLabel: String(data.title || data.label || sourceNode.id),
        ref: validatePortReference(expectedPort, rawRef)
      }
    } catch { continue }
  }
  return null
}
