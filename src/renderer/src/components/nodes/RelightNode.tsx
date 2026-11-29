import React from 'react'
import { Handle, Position, NodeProps } from '@xyflow/react'
import { Sun } from 'lucide-react'
import { useWorkbenchStore } from '../../store/useWorkbenchStore'

export const RelightNode: React.FC<NodeProps> = ({ id, data }) => {
  const updateNodeData = useWorkbenchStore((s) => s.updateNodeData)
  const azimuth = (data.azimuth as number) ?? 45
  const preset = (data.preset as string) || '午后暖阳 3500K'

  const rad = (azimuth * Math.PI) / 180
  const dotX = 48 + Math.cos(rad) * 32
  const dotY = 48 + Math.sin(rad) * 32

  return (
    <div className="wb-node w-[274px] overflow-hidden text-[#f4f4f5]">
      <Handle
        id="in:renderBundle"
        type="target"
        position={Position.Left}
        className="!w-3 !h-3 !bg-[#d4b483] !border-2 !border-[#141418]"
      />

      <div className="flex items-center justify-between px-3.5 py-2.5 border-b border-white/[0.06]">
        <div className="flex items-center gap-2 text-xs font-medium text-[#f4f4f5]">
          <span className="w-2 h-2 rounded-full bg-[#d4b483]" />
          <Sun className="w-3.5 h-3.5 text-[#d4b483]" />
          <span>{(data.label as string) || '球形重打光'}</span>
        </div>
        <span className="text-[10px] font-mono tabular-nums text-[#d4b483]">{azimuth}°</span>
      </div>

      <div className="p-3.5 flex items-center gap-3.5">
        <div className="relative w-22 h-22 rounded-full bg-[#09090b] border border-[#d4b483]/30 shrink-0">
          <svg viewBox="0 0 96 96" className="w-22 h-22">
            <circle cx="48" cy="48" r="32" fill="none" stroke="rgba(212,180,131,0.22)" strokeDasharray="3 3" />
            <line x1="48" y1="48" x2={dotX} y2={dotY} stroke="rgba(212,180,131,0.65)" strokeWidth="1.5" />
            <circle cx={dotX} cy={dotY} r="5.5" fill="#d4b483" />
          </svg>
        </div>

        <div className="flex-1 space-y-2.5">
          <div>
            <div className="text-[10px] text-[#a1a1aa] mb-1">光源方位角</div>
            <input
              type="range"
              min={0}
              max={360}
              value={azimuth}
              onChange={(e) => updateNodeData(id, { azimuth: Number(e.target.value) })}
              className="nodrag w-full accent-[#d4b483]"
            />
          </div>
          <select
            value={preset}
            onChange={(e) => updateNodeData(id, { preset: e.target.value })}
            className="nodrag w-full bg-[#0e0e11] border border-white/[0.08] rounded-lg px-2 py-1.5 text-[11px] text-[#d4d4d8]"
          >
            <option>午后暖阳 3500K</option>
            <option>清晨柔光 5200K</option>
            <option>夜景氛围灯 2700K</option>
            <option>建筑蓝调时刻</option>
          </select>
        </div>
      </div>

      <Handle
        id="out:renderBundle"
        type="source"
        position={Position.Right}
        className="!w-3 !h-3 !bg-[#d4b483] !border-2 !border-[#141418]"
      />
    </div>
  )
}
