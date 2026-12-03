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
    <div className="wb-node w-[274px] overflow-hidden" style={{ color: 'var(--text-primary)' }}>
      <Handle
        id="in:renderBundle"
        type="target"
        position={Position.Left}
        style={{ background: 'var(--accent-brass)' }}
        className="!w-3 !h-3 !border-2 !border-[var(--bg-elevated)]"
      />

      <div
        className="flex items-center justify-between px-3.5 py-2.5"
        style={{ borderBottom: '1px solid var(--border-subtle)' }}
      >
        <div className="flex items-center gap-2 text-xs font-medium">
          <span className="w-2 h-2 rounded-full" style={{ background: 'var(--accent-brass)' }} />
          <Sun className="w-3.5 h-3.5" style={{ color: 'var(--accent-brass)' }} />
          <span>{(data.label as string) || '球形重打光'}</span>
        </div>
        <span className="text-[10px] font-mono tabular-nums" style={{ color: 'var(--accent-brass)' }}>
          {azimuth}°
        </span>
      </div>

      <div className="p-3.5 flex items-center gap-3.5">
        <div
          className="relative w-[88px] h-[88px] rounded-full shrink-0"
          style={{ background: 'var(--bg-canvas)', border: '1px solid var(--accent-brass-border)' }}
        >
          <svg viewBox="0 0 96 96" className="w-[88px] h-[88px]">
            <circle cx="48" cy="48" r="32" fill="none" stroke="var(--accent-brass-border)" strokeDasharray="3 3" />
            <line x1="48" y1="48" x2={dotX} y2={dotY} stroke="var(--accent-brass)" strokeWidth="1.5" />
            <circle cx={dotX} cy={dotY} r="5.5" fill="var(--accent-brass)" />
          </svg>
        </div>

        <div className="flex-1 space-y-2.5">
          <div>
            <div className="text-[10px] mb-1" style={{ color: 'var(--text-secondary)' }}>
              光源方位角
            </div>
            <input
              type="range"
              min={0}
              max={360}
              value={azimuth}
              onChange={(e) => updateNodeData(id, { azimuth: Number(e.target.value) })}
              className="nodrag w-full accent-[var(--accent-brass)]"
            />
          </div>
          <select
            value={preset}
            onChange={(e) => updateNodeData(id, { preset: e.target.value })}
            className="nodrag apple-input w-full rounded-lg px-2 py-1.5 text-[11px]"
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
        style={{ background: 'var(--accent-brass)' }}
        className="!w-3 !h-3 !border-2 !border-[var(--bg-elevated)]"
      />
    </div>
  )
}
