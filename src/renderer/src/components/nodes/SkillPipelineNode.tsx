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
    <div className="wb-node w-[296px] overflow-hidden text-[#f4f4f5]">
      <Handle
        id="in:planAsset"
        type="target"
        position={Position.Left}
        className="!w-3 !h-3 !bg-[#5eead4] !border-2 !border-[#141418]"
      />

      <div className="flex items-center justify-between px-3.5 py-2.5 border-b border-white/[0.06]">
        <div className="flex items-center gap-2 text-xs font-medium text-[#f4f4f5]">
          <span className="w-2 h-2 rounded-full bg-[#d4b483]" />
          <Layers className="w-3.5 h-3.5 text-[#d4b483]" />
          <span>平面转立面 5步流水线</span>
        </div>
        <span className="text-[10px] font-mono tabular-nums text-[#d4b483]">{currentStep}/5</span>
      </div>

      <div className="p-3.5 space-y-1.5">
        {STEPS.map((label, idx) => {
          const stepNum = idx + 1
          const active = stepNum <= currentStep
          return (
            <button
              key={label}
              onClick={() => updateNodeData(id, { currentStep: stepNum })}
              className={`nodrag w-full text-left px-3 py-2 rounded-lg text-[11px] flex items-center justify-between transition cursor-pointer ${
                active
                  ? 'bg-[#d4b483]/12 text-[#f4f4f5] border border-[#d4b483]/30'
                  : 'bg-[#0e0e11] text-[#71717a] border border-white/[0.05] hover:border-white/[0.12] hover:text-[#d4d4d8]'
              }`}
            >
              <span>{label}</span>
              {active && <CheckCircle2 className="w-3.5 h-3.5 text-[#d4b483]" />}
            </button>
          )
        })}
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
