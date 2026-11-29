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
    <div className="w-[290px] rounded-xl bg-[#151821] border border-violet-500/35 shadow-2xl overflow-hidden text-slate-200">
      <Handle type="target" position={Position.Left} className="!w-3 !h-3 !bg-violet-400 !border-2 !border-[#151821]" />

      <div className="flex items-center justify-between px-3 py-2 bg-violet-500/15 border-b border-white/10">
        <div className="flex items-center gap-1.5 text-xs font-semibold text-violet-300">
          <Layers className="w-3.5 h-3.5" />
          <span>平面转立面 5步集成 Skill</span>
        </div>
        <span className="text-[10px] text-violet-200">{currentStep}/5</span>
      </div>

      <div className="p-3 space-y-1.5">
        {STEPS.map((label, idx) => {
          const stepNum = idx + 1
          const active = stepNum <= currentStep
          return (
            <button
              key={label}
              onClick={() => updateNodeData(id, { currentStep: stepNum })}
              className={`nodrag w-full text-left px-2.5 py-1.5 rounded-lg text-[11px] flex items-center justify-between transition ${
                active
                  ? 'bg-violet-500/20 text-violet-100 border border-violet-400/30'
                  : 'bg-[#0d0f15] text-slate-400 border border-white/5 hover:border-white/15'
              }`}
            >
              <span>{label}</span>
              {active && <CheckCircle2 className="w-3.5 h-3.5 text-violet-300" />}
            </button>
          )
        })}
      </div>

      <Handle type="source" position={Position.Right} className="!w-3 !h-3 !bg-violet-400 !border-2 !border-[#151821]" />
    </div>
  )
}
