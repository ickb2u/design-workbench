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
    <div className="w-[310px] rounded-xl bg-[#151821] border border-emerald-500/30 shadow-2xl overflow-hidden text-slate-200">
      <Handle
        id="in:planAsset"
        type="target"
        position={Position.Left}
        className="!w-3 !h-3 !bg-cyan-400 !border-2 !border-[#151821]"
      />

      <div className="flex items-center justify-between px-3 py-2 bg-emerald-500/10 border-b border-white/10">
        <div className="flex items-center gap-1.5 text-xs font-semibold text-emerald-300">
          <Box className="w-3.5 h-3.5" />
          <span>{(data.label as string) || '3D 预览轻建模'}</span>
        </div>
        <span className="text-[10px] text-emerald-400/80">
          {sceneRef ? `scene@${sceneRef.sceneRevision}` : '待建模'}
        </span>
      </div>

      <div className="p-3 space-y-2.5">
        {/* 上游 PlanAssetRef 运行时状态 */}
        <div className="rounded-lg bg-[#0d0f15] border border-white/10 px-2 py-1.5 text-[10px] flex items-center justify-between">
          <span className="text-slate-400 flex items-center gap-1 truncate">
            <Link2 className="w-3 h-3 text-cyan-400 shrink-0" />
            {upstreamPlan
              ? `源图：${upstreamPlan.sourceLabel}`
              : '未连接有效 planAsset（可先在左侧导入图纸）'}
          </span>
          {upstreamPlan && (
            <span className="font-mono text-cyan-300 shrink-0 ml-1">
              cal@{upstreamPlan.ref.calibrationRevision ?? 0}
            </span>
          )}
        </div>

        {/* 静态白模缩略图（零 WebGL 上下文占用），点击进入单实例 3D 工作室 */}
        <div className="h-28 rounded-lg bg-[#0c1014] border border-white/10 relative flex items-center justify-center overflow-hidden group">
          {thumbnailUrl ? (
            <img src={thumbnailUrl} alt="3D 白模缩略图" className="w-full h-full object-cover" />
          ) : (
            <svg viewBox="0 0 220 110" className="w-full h-full">
              <polygon
                points="110,16 190,46 110,76 30,46"
                fill="rgba(16,185,129,0.08)"
                stroke="rgba(52,211,153,0.55)"
                strokeWidth="1.2"
              />
              <polygon
                points="30,46 110,76 110,98 30,68"
                fill="rgba(16,185,129,0.14)"
                stroke="rgba(52,211,153,0.4)"
                strokeWidth="1"
              />
              <polygon
                points="190,46 110,76 110,98 190,68"
                fill="rgba(16,185,129,0.05)"
                stroke="rgba(52,211,153,0.4)"
                strokeWidth="1"
              />
              <text x="110" y="52" textAnchor="middle" fill="#a7f3d0" fontSize="10" fontFamily="monospace">
                H={wallHeight}mm · {boxes.length} Box
              </text>
            </svg>
          )}
          <button
            onClick={() => openStudio3D(id)}
            className="nodrag absolute bottom-1.5 right-1.5 px-2 py-1 rounded-md bg-emerald-600/90 hover:bg-emerald-500 text-[10px] text-white font-medium flex items-center gap-1 shadow"
          >
            <Maximize2 className="w-3 h-3" /> 展开 3D 工作室
          </button>
        </div>

        <div className="space-y-1">
          <div className="flex items-center justify-between text-[11px]">
            <span className="text-slate-400">默认墙体高度</span>
            <span className="font-mono text-emerald-300">{wallHeight} mm</span>
          </div>
          <input
            type="range"
            min={2400}
            max={4500}
            step={100}
            value={wallHeight}
            onChange={(e) => updateNodeData(id, { wallHeight: Number(e.target.value) })}
            className="nodrag w-full accent-emerald-400"
          />
        </div>

        <div className="flex flex-wrap gap-1">
          {boxes.map((b, i) => (
            <span key={i} className="text-[10px] px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-200 border border-emerald-500/20">
              {b}
            </span>
          ))}
        </div>

        {/* 可选绑定当前项目已发布机位包 */}
        {renderBundles.length > 0 && (
          <select
            value={renderBundleRef?.bundleId || ''}
            onChange={(e) => {
              const found = renderBundles.find((b) => b.ref.bundleId === e.target.value)
              updateNodeData(id, { renderBundleRef: found?.ref })
            }}
            className="nodrag w-full bg-[#0d0f15] border border-white/10 rounded px-1.5 py-1 text-[10px] text-slate-300"
          >
            <option value="">选择输出的机位包 (RenderBundle)...</option>
            {renderBundles.map((item) => (
              <option key={item.ref.bundleId} value={item.ref.bundleId}>
                {item.ref.bundleId} · {item.ref.cameraId} ({item.status === 'current' ? '当前' : '历史过期'})
              </option>
            ))}
          </select>
        )}

        <div className="flex items-center justify-between pt-1 border-t border-white/10">
          <div className="flex items-center gap-1">
            {['餐桌', '双人床', '极简衣柜'].map((item) => (
              <button
                key={item}
                onClick={() => addFurniture(item)}
                className="nodrag text-[10px] px-1.5 py-1 rounded bg-white/5 hover:bg-white/10 text-slate-300 flex items-center gap-0.5"
              >
                <Plus className="w-2.5 h-2.5" /> {item}
              </button>
            ))}
          </div>
          {matchedBundleStatus && (
            <span
              className={`text-[9px] px-1.5 py-0.5 rounded font-mono ${
                matchedBundleStatus === 'current'
                  ? 'bg-indigo-500/20 text-indigo-300'
                  : 'bg-amber-500/20 text-amber-300'
              }`}
            >
              {matchedBundleStatus}
            </span>
          )}
        </div>
      </div>

      {/* 双类型化输出端口：scene（上半）与 renderBundle（下半） */}
      <Handle
        id="out:scene"
        type="source"
        position={Position.Right}
        style={{ top: '34%' }}
        className="!w-3 !h-3 !bg-emerald-400 !border-2 !border-[#151821]"
      />
      <Handle
        id="out:renderBundle"
        type="source"
        position={Position.Right}
        style={{ top: '70%' }}
        className="!w-3 !h-3 !bg-indigo-400 !border-2 !border-[#151821]"
      />
    </div>
  )
}
