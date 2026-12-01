import React from 'react'
import { Handle, Position, NodeProps } from '@xyflow/react'
import { Layers, CheckCircle2 } from 'lucide-react'
import { useWorkbenchStore } from '../../store/useWorkbenchStore'

const STEPS = [
  '1. 平面分空间红箭头标注',
  '2. Skill 生成人视角白模',
  '3. 软装效果优化技能',
  '4. 参考图风格统一渲染',
  '5. PBR 物理光影精修'
]

export const SkillPipelineNode: React.FC<NodeProps> = ({ id, data }) => {
  const updateNodeData = useWorkbenchStore((s) => s.updateNodeData)
  const currentStep = (data.currentStep as number) || 1

  return (
    <div className="wb-node w-[296px] overflow-hidden" style={{ color: 'var(--text-primary)' }}>
      <Handle
        id="in:planAsset"
        type="target"
        position={Position.Left}
        className="!w-3 !h-3 !bg-[#5eead4] !border-2 !border-[var(--bg-elevated)]"
      />

      <div
        className="flex items-center justify-between px-3.5 py-2.5"
        style={{ borderBottom: '1px solid var(--border-subtle)' }}
      >
        <div className="flex items-center gap-2 text-xs font-medium">
          <span className="w-2 h-2 rounded-full" style={{ background: 'var(--accent-brass)' }} />
          <Layers className="w-3.5 h-3.5" style={{ color: 'var(--accent-brass)' }} />
          <span>平面转立面 5步流水线</span>
        </div>
        <span className="text-[10px] font-mono tabular-nums" style={{ color: 'var(--accent-brass)' }}>
          {currentStep}/5
        </span>
      </div>

      <div className="p-3.5 space-y-1.5">
        {STEPS.map((label, idx) => {
          const stepNum = idx + 1
          const active = stepNum <= currentStep
          return (
            <button
              key={label}
              onClick={() => updateNodeData(id, { currentStep: stepNum })}
              className="nodrag w-full text-left px-3 py-2 rounded-lg text-[11px] flex items-center justify-between transition-colors cursor-pointer"
              style={
                active
                  ? {
                      background: 'var(--accent-brass-soft)',
                      color: 'var(--text-primary)',
                      border: '1px solid var(--accent-brass-border)'
                    }
                  : {
                      background: 'var(--bg-base)',
                      color: 'var(--text-muted)',
                      border: '1px solid var(--border-subtle)'
                    }
              }
            >
              <span>{label}</span>
              {active && <CheckCircle2 className="w-3.5 h-3.5" style={{ color: 'var(--accent-brass)' }} />}
            </button>
          )
        })}
      </div>

      <Handle
        id="out:renderBundle"
        type="source"
        position={Position.Right}
        className="!w-3 !h-3 !bg-[#d4b483] !border-2 !border-[var(--bg-elevated)]"
      />
    </div>
  )
}
