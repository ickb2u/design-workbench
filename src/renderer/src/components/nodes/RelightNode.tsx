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
    <div className="w-[260px] rounded-xl bg-[#151821] border border-amber-500/30 shadow-2xl overflow-hidden text-slate-200">
      <Handle type="target" position={Position.Left} className="!w-3 !h-3 !bg-amber-400 !border-2 !border-[#151821]" />

      <div className="flex items-center justify-between px-3 py-2 bg-amber-500/10 border-b border-white/10">
        <div className="flex items-center gap-1.5 text-xs font-semibold text-amber-300">
          <Sun className="w-3.5 h-3.5" />
          <span>{(data.label as string) || '球形重打光'}</span>
        </div>
        <span className="text-[10px] font-mono text-amber-200/80">{azimuth}°</span>
      </div>

      <div className="p-3 flex items-center gap-3">
        <div className="relative w-24 h-24 rounded-full bg-gradient-to-br from-amber-400/20 via-[#10131c] to-black border border-amber-400/30 shrink-0">
          <svg viewBox="0 0 96 96" className="w-full h-full">
            <circle cx="48" cy="48" r="32" fill="none" stroke="rgba(251,191,36,0.2)" strokeDasharray="3 3" />
            <line x1="48" y1="48" x2={dotX} y2={dotY} stroke="rgba(251,191,36,0.6)" strokeWidth="1.5" />
            <circle cx={dotX} cy={dotY} r="6" fill="#fbbf24" />
          </svg>
        </div>

        <div className="flex-1 space-y-2">
          <div>
            <div className="text-[10px] text-slate-400 mb-1">光源方位角</div>
            <input
              type="range"
              min={0}
              max={360}
              value={azimuth}
              onChange={(e) => updateNodeData(id, { azimuth: Number(e.target.value) })}
              className="nodrag w-full accent-amber-400"
            />
          </div>
          <select
            value={preset}
            onChange={(e) => updateNodeData(id, { preset: e.target.value })}
            className="nodrag w-full bg-[#0d0f15] border border-white/10 rounded px-1.5 py-1 text-[11px] text-slate-200"
          >
            <option>午后暖阳 3500K</option>
            <option>清晨柔光 5200K</option>
            <option>夜景氛围灯 2700K</option>
            <option>建筑蓝调时刻</option>
          </select>
        </div>
      </div>

      <Handle type="source" position={Position.Right} className="!w-3 !h-3 !bg-amber-400 !border-2 !border-[#151821]" />
    </div>
  )
}
