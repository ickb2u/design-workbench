import React from 'react'
import { Handle, Position, NodeProps } from '@xyflow/react'
import { Camera } from 'lucide-react'
import { useWorkbenchStore } from '../../store/useWorkbenchStore'

export const CameraNode: React.FC<NodeProps> = ({ id, data }) => {
  const updateNodeData = useWorkbenchStore((s) => s.updateNodeData)
  const yaw = (data.yaw as number) ?? 15
  const pitch = (data.pitch as number) ?? 0
  const lens = (data.lens as string) || '24mm 广角'

  return (
    <div className="w-[250px] rounded-xl bg-[#151821] border border-sky-500/30 shadow-2xl overflow-hidden text-slate-200">
      <Handle type="target" position={Position.Left} className="!w-3 !h-3 !bg-sky-400 !border-2 !border-[#151821]" />

      <div className="flex items-center justify-between px-3 py-2 bg-sky-500/10 border-b border-white/10">
        <div className="flex items-center gap-1.5 text-xs font-semibold text-sky-300">
          <Camera className="w-3.5 h-3.5" />
          <span>{(data.label as string) || 'AI 摄像机视角'}</span>
        </div>
        <span className="text-[10px] text-sky-300/80">{lens}</span>
      </div>

      <div className="p-3 space-y-2 text-[11px]">
        <div>
          <div className="flex justify-between text-slate-400">
            <span>水平旋转 (Yaw)</span>
            <span className="font-mono text-sky-300">{yaw}°</span>
          </div>
          <input
            type="range"
            min={-90}
            max={90}
            value={yaw}
            onChange={(e) => updateNodeData(id, { yaw: Number(e.target.value) })}
            className="nodrag w-full accent-sky-400"
          />
        </div>
        <div>
          <div className="flex justify-between text-slate-400">
            <span>俯仰角 (Pitch)</span>
            <span className="font-mono text-sky-300">{pitch}°</span>
          </div>
          <input
            type="range"
            min={-45}
            max={45}
            value={pitch}
            onChange={(e) => updateNodeData(id, { pitch: Number(e.target.value) })}
            className="nodrag w-full accent-sky-400"
          />
        </div>
      </div>

      <Handle type="source" position={Position.Right} className="!w-3 !h-3 !bg-sky-400 !border-2 !border-[#151821]" />
    </div>
  )
}
