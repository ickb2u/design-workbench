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
    <div className="wb-node w-[260px] overflow-hidden" style={{ color: 'var(--text-primary)' }}>
      <Handle id="in:renderBundle" type="target" position={Position.Left} className="!w-3 !h-3 !bg-[#d4b483] !border-2 !border-[var(--bg-elevated)]" />

      <div className="flex items-center justify-between px-3.5 py-2.5" style={{ borderBottom: '1px solid var(--border-subtle)' }}>
        <div className="flex items-center gap-2 text-xs font-medium">
          <span className="w-2 h-2 rounded-full" style={{ background: 'var(--text-secondary)' }} />
          <Camera className="w-3.5 h-3.5" style={{ color: 'var(--text-secondary)' }} />
          <span>{(data.label as string) || 'AI 摄像机视角'}</span>
        </div>
        <span className="text-[10px] font-mono" style={{ color: 'var(--text-muted)' }}>{lens}</span>
      </div>

      <div className="p-3.5 space-y-2.5 text-[11px]">
        {([
          ['yaw', '水平旋转 (Yaw)', yaw, -90, 90],
          ['pitch', '俯仰角 (Pitch)', pitch, -45, 45]
        ] as const).map(([key, label, val, min, max]) => (
          <div key={key}>
            <div className="flex justify-between mb-1" style={{ color: 'var(--text-secondary)' }}>
              <span>{label}</span>
              <span className="font-mono tabular-nums" style={{ color: 'var(--accent-brass)' }}>{val}°</span>
            </div>
            <input type="range" min={min} max={max} value={val} onChange={(e) => updateNodeData(id, { [key]: Number(e.target.value) })} className="nodrag w-full accent-[#d4b483]" />
          </div>
        ))}
      </div>

      <Handle id="out:renderBundle" type="source" position={Position.Right} className="!w-3 !h-3 !bg-[#d4b483] !border-2 !border-[var(--bg-elevated)]" />
    </div>
  )
}
