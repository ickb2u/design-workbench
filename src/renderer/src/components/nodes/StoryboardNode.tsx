import React from 'react'
import { Handle, Position, NodeProps } from '@xyflow/react'
import { Film, Scissors } from 'lucide-react'
import { useWorkbenchStore } from '../../store/useWorkbenchStore'

export const StoryboardNode: React.FC<NodeProps> = ({ id, data }) => {
  const updateNodeData = useWorkbenchStore((s) => s.updateNodeData)
  const gridMode = (data.gridMode as string) || '3x3'
  const includeHuman = Boolean(data.includeHuman)
  const videoModel = (data.videoModel as string) || 'Veo 3.1 / Seedance 2.0'

  return (
    <div className="w-[290px] rounded-xl bg-[#151821] border border-fuchsia-500/30 shadow-2xl overflow-hidden text-slate-200">
      <Handle type="target" position={Position.Left} className="!w-3 !h-3 !bg-fuchsia-400 !border-2 !border-[#151821]" />

      <div className="flex items-center justify-between px-3 py-2 bg-fuchsia-500/10 border-b border-white/10">
        <div className="flex items-center gap-1.5 text-xs font-semibold text-fuchsia-300">
          <Film className="w-3.5 h-3.5" />
          <span>{(data.label as string) || '分镜板 · 剪映成片'}</span>
        </div>
        <span className="text-[10px] px-1.5 py-0.5 rounded bg-fuchsia-500/20 text-fuchsia-200">{gridMode} 拆切</span>
      </div>

      <div className="p-3 space-y-2.5 text-[11px]">
        <div className="grid grid-cols-3 gap-1">
          {Array.from({ length: 6 }).map((_, idx) => (
            <div
              key={idx}
              className="h-10 rounded bg-[#0d0f15] border border-white/10 flex items-center justify-center text-[10px] text-slate-500"
            >
              镜 {idx + 1}
            </div>
          ))}
        </div>

        <label className="nodrag flex items-center justify-between text-slate-300 cursor-pointer">
          <span>统一植入漫游人物</span>
          <input
            type="checkbox"
            checked={includeHuman}
            onChange={(e) => updateNodeData(id, { includeHuman: e.target.checked })}
            className="accent-fuchsia-500"
          />
        </label>

        <div className="text-[10px] text-slate-400">视频模型：{videoModel}</div>

        <button className="nodrag w-full py-1.5 rounded-lg bg-fuchsia-600/80 hover:bg-fuchsia-500 text-white text-xs font-medium flex items-center justify-center gap-1.5">
          <Scissors className="w-3.5 h-3.5" /> 批量生视频 + 写入剪映草稿
        </button>
      </div>

      <Handle type="source" position={Position.Right} className="!w-3 !h-3 !bg-fuchsia-400 !border-2 !border-[#151821]" />
    </div>
  )
}
