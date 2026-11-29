import React from 'react'
import { Handle, Position, NodeProps } from '@xyflow/react'
import { Box, Plus, Link2, Maximize2 } from 'lucide-react'
import { useWorkbenchStore } from '../../store/useWorkbenchStore'
import { resolveUpstreamRef } from '../../utils/portRegistry'
import type { RenderBundleRef, SceneRef } from '../../../../shared/sceneContract'

export const Preview3DNode: React.FC<NodeProps> = ({ id, data }) => {
  const updateNodeData = useWorkbenchStore((s) => s.updateNodeData)
  const openStudio3D = useWorkbenchStore((s) => s.openStudio3D)
  const nodes = useWorkbenchStore((s) => s.nodes)
  const edges = useWorkbenchStore((s) => s.edges)
  const renderBundles = useWorkbenchStore((s) => s.renderBundles)

  const wallHeight = (data.wallHeight as number) || 2800
  const boxes = (data.boxes as string[]) || ['双人沙发', '岛台']
  const sceneRef = data.sceneRef as SceneRef | undefined
  const renderBundleRef = data.renderBundleRef as RenderBundleRef | undefined
  const thumbnailUrl = (data.thumbnailUrl as string) || ''

  const upstreamPlan = resolveUpstreamRef(id, 'planAsset', nodes, edges)
  const matchedBundleStatus = renderBundleRef
    ? renderBundles.find((b) => b.ref.bundleId === renderBundleRef.bundleId)?.status
    : undefined

  const addFurniture = (name: string) => {
    updateNodeData(id, { boxes: [...boxes, name] })
  }

  return (
    <div className="wb-node w-[316px] overflow-hidden text-[#f4f4f5]">
      <Handle
        id="in:planAsset"
        type="target"
        position={Position.Left}
        className="!w-3 !h-3 !bg-[#5eead4] !border-2 !border-[#141418]"
      />

      <div className="flex items-center justify-between px-3.5 py-2.5 border-b border-white/[0.06]">
        <div className="flex items-center gap-2 text-xs font-medium text-[#f4f4f5]">
          <span className="w-2 h-2 rounded-full bg-[#6ee7b7]" />
          <Box className="w-3.5 h-3.5 text-[#a1a1aa]" />
          <span>{(data.label as string) || '3D 预览轻建模'}</span>
        </div>
        <span className="text-[10px] font-mono text-[#a1a1aa]">
          {sceneRef ? `scene@${sceneRef.sceneRevision}` : '待建模'}
        </span>
      </div>

      <div className="p-3.5 space-y-3">
        <div className="rounded-lg bg-[#0e0e11] border border-white/[0.06] px-2.5 py-1.5 text-[10px] flex items-center justify-between">
          <span className="text-[#a1a1aa] flex items-center gap-1.5 truncate">
            <Link2 className="w-3 h-3 text-[#5eead4] shrink-0" />
            {upstreamPlan ? `源图：${upstreamPlan.sourceLabel}` : '未连接上游 planAsset'}
          </span>
          {upstreamPlan && (
            <span className="font-mono text-[#5eead4] shrink-0 ml-1">
              cal@{upstreamPlan.ref.calibrationRevision ?? 0}
            </span>
          )}
        </div>

        <div className="h-30 rounded-xl bg-[#09090b] border border-white/[0.07] relative flex items-center justify-center overflow-hidden">
          {thumbnailUrl ? (
            <img src={thumbnailUrl} alt="3D 白模缩略图" className="w-full h-28 object-cover" />
          ) : (
            <svg viewBox="0 0 220 110" className="w-full h-28">
              <polygon
                points="110,16 190,46 110,76 30,46"
                fill="rgba(212,180,131,0.06)"
                stroke="rgba(212,180,131,0.45)"
                strokeWidth="1.1"
              />
              <polygon
                points="30,46 110,76 110,98 30,68"
                fill="rgba(212,180,131,0.11)"
                stroke="rgba(212,180,131,0.32)"
                strokeWidth="1"
              />
              <polygon
                points="190,46 110,76 110,98 190,68"
                fill="rgba(255,255,255,0.03)"
                stroke="rgba(212,180,131,0.32)"
                strokeWidth="1"
              />
              <text x="110" y="52" textAnchor="middle" fill="#d4b483" fontSize="10" fontFamily="monospace">
                H={wallHeight}mm · {boxes.length} Box
              </text>
            </svg>
          )}
          <button
            onClick={() => openStudio3D(id)}
            className="nodrag absolute bottom-2 right-2 px-2.5 py-1 rounded-lg bg-[#d4b483] hover:bg-[#e4c99b] text-[10px] text-[#09090b] font-semibold flex items-center gap-1 shadow-lg transition cursor-pointer"
          >
            <Maximize2 className="w-3 h-3" /> 展开 3D 工作室
          </button>
        </div>

        <div className="space-y-1">
          <div className="flex items-center justify-between text-[11px]">
            <span className="text-[#a1a1aa]">默认层高</span>
            <span className="font-mono tabular-nums text-[#d4b483]">{wallHeight} mm</span>
          </div>
          <input
            type="range"
            min={2400}
            max={4500}
            step={100}
            value={wallHeight}
            onChange={(e) => updateNodeData(id, { wallHeight: Number(e.target.value) })}
            className="nodrag w-full accent-[#d4b483]"
          />
        </div>

        <div className="flex flex-wrap gap-1">
          {boxes.map((b, i) => (
            <span key={i} className="text-[10px] px-2 py-0.5 rounded-md bg-[#1b1b21] text-[#d4d4d8] border border-white/[0.06]">
              {b}
            </span>
          ))}
        </div>

        {renderBundles.length > 0 && (
          <select
            value={renderBundleRef?.bundleId || ''}
            onChange={(e) => {
              const found = renderBundles.find((b) => b.ref.bundleId === e.target.value)
              updateNodeData(id, { renderBundleRef: found?.ref })
            }}
            className="nodrag w-full bg-[#0e0e11] border border-white/[0.08] rounded-lg px-2 py-1.5 text-[10px] text-[#d4d4d8]"
          >
            <option value="">选择输出机位包 (RenderBundle)...</option>
            {renderBundles.map((item) => (
              <option key={item.ref.bundleId} value={item.ref.bundleId}>
                {item.ref.cameraId} · s@{item.ref.sceneRevision} ({item.status === 'current' ? '当前' : '过期'})
              </option>
            ))}
          </select>
        )}

        <div className="flex items-center justify-between pt-2 border-t border-white/[0.06]">
          <div className="flex items-center gap-1">
            {['餐桌', '双人床', '衣柜'].map((item) => (
              <button
                key={item}
                onClick={() => addFurniture(item)}
                className="nodrag text-[10px] px-2 py-1 rounded-md bg-[#1b1b21] hover:bg-[#23232b] text-[#a1a1aa] hover:text-[#f4f4f5] flex items-center gap-0.5 transition cursor-pointer"
              >
                <Plus className="w-2.5 h-2.5" /> {item}
              </button>
            ))}
          </div>
          {matchedBundleStatus && (
            <span
              className={`text-[10px] px-1.5 py-0.5 rounded font-mono ${
                matchedBundleStatus === 'current'
                  ? 'bg-[#6ee7b7]/15 text-[#6ee7b7]'
                  : 'bg-amber-500/15 text-amber-300'
              }`}
            >
              {matchedBundleStatus}
            </span>
          )}
        </div>
      </div>

      <Handle
        id="out:scene"
        type="source"
        position={Position.Right}
        style={{ top: '34%' }}
        className="!w-3 !h-3 !bg-[#6ee7b7] !border-2 !border-[#141418]"
      />
      <Handle
        id="out:renderBundle"
        type="source"
        position={Position.Right}
        style={{ top: '70%' }}
        className="!w-3 !h-3 !bg-[#d4b483] !border-2 !border-[#141418]"
      />
    </div>
  )
}
