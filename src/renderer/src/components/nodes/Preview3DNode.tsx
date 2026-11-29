import React from 'react'
import { Handle, Position, NodeProps } from '@xyflow/react'
import { Box, Plus } from 'lucide-react'
import { useWorkbenchStore } from '../../store/useWorkbenchStore'

export const Preview3DNode: React.FC<NodeProps> = ({ id, data }) => {
  const updateNodeData = useWorkbenchStore((s) => s.updateNodeData)
  const wallHeight = (data.wallHeight as number) || 2800
  const boxes = (data.boxes as string[]) || ['双人沙发', '岛台']

  const addFurniture = (name: string) => {
    updateNodeData(id, { boxes: [...boxes, name] })
  }

  return (
    <div className="w-[300px] rounded-xl bg-[#151821] border border-emerald-500/30 shadow-2xl overflow-hidden text-slate-200">
      <Handle type="target" position={Position.Left} className="!w-3 !h-3 !bg-emerald-400 !border-2 !border-[#151821]" />

      <div className="flex items-center justify-between px-3 py-2 bg-emerald-500/10 border-b border-white/10">
        <div className="flex items-center gap-1.5 text-xs font-semibold text-emerald-300">
          <Box className="w-3.5 h-3.5" />
          <span>{(data.label as string) || '3D 预览轻建模'}</span>
        </div>
        <span className="text-[10px] text-emerald-400/80">CAD 自动抬墙</span>
      </div>

      <div className="p-3 space-y-2.5">
        {/* 轻量等轴测线框预览占位（Step 2 替换为 Three.js 实时画布） */}
        <div className="h-28 rounded-lg bg-[#0c1014] border border-white/10 relative flex items-center justify-center overflow-hidden">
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

        <div className="flex items-center gap-1 pt-1 border-t border-white/10">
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
      </div>

      <Handle type="source" position={Position.Right} className="!w-3 !h-3 !bg-emerald-400 !border-2 !border-[#151821]" />
    </div>
  )
}
