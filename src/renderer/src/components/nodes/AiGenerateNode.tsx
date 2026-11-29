import React, { useState } from 'react'
import { Handle, Position, NodeProps } from '@xyflow/react'
import { Sparkles, Loader2, Send, ShieldCheck, AlertCircle, Link2 } from 'lucide-react'
import { useWorkbenchStore } from '../../store/useWorkbenchStore'
import { resolveUpstreamRef } from '../../utils/portRegistry'
import type { RenderBundleConsumption } from '../../../../shared/bridgeApi'

export const AiGenerateNode: React.FC<NodeProps> = ({ id, data }) => {
  const updateNodeData = useWorkbenchStore((s) => s.updateNodeData)
  const sendNodeToCode = useWorkbenchStore((s) => s.sendNodeToCode)
  const nodes = useWorkbenchStore((s) => s.nodes)
  const edges = useWorkbenchStore((s) => s.edges)
  const projectSession = useWorkbenchStore((s) => s.projectSession)

  const [running, setRunning] = useState(false)
  const [simulationTag, setSimulationTag] = useState<string>('')
  const [consumption, setConsumption] = useState<RenderBundleConsumption | null>(null)

  const prompt = (data.prompt as string) || ''
  const model = (data.model as string) || 'Magpie GPT Image / Nano Banana 2'
  const ratio = (data.ratio as string) || '16:9'
  const count = (data.count as number) || 4
  const outputs = (data.outputs as Array<{ id: string; title: string; url: string }>) || []

  const upstreamBundle = resolveUpstreamRef(id, 'renderBundle', nodes, edges)

  const handleRun = async () => {
    setRunning(true)
    try {
      if (window.workbenchApi && projectSession) {
        const res = await window.workbenchApi.gateway.generateImages({
          prompt,
          count,
          ratio,
          model,
          nodeType: 'AI绘图渲染',
          session: projectSession,
          ...(upstreamBundle ? { renderBundleRef: upstreamBundle.ref } : {})
        })
        setSimulationTag(res.simulationStatus)
        setConsumption(res.consumption)
        updateNodeData(id, { outputs: res.images })
      } else if (window.workbenchApi) {
        const res = await window.workbenchApi.gateway.generateImages({
          prompt,
          count,
          ratio,
          model,
          nodeType: 'AI绘图渲染'
        })
        setSimulationTag('legacy-mock')
        setConsumption({ status: 'not-requested' })
        updateNodeData(id, { outputs: res })
      }
    } finally {
      setRunning(false)
    }
  }

  return (
    <div className="wb-node w-[346px] overflow-hidden text-[#f4f4f5]">
      <Handle
        id="in:renderBundle"
        type="target"
        position={Position.Left}
        className="!w-3 !h-3 !bg-[#d4b483] !border-2 !border-[#141418]"
      />

      <div className="flex items-center justify-between px-3.5 py-2.5 border-b border-white/[0.06]">
        <div className="flex items-center gap-2 text-xs font-medium text-[#f4f4f5]">
          <span className="w-2 h-2 rounded-full bg-[#d4b483]" />
          <Sparkles className="w-3.5 h-3.5 text-[#d4b483]" />
          <span>{(data.label as string) || 'AI 空间渲染'}</span>
        </div>
        <span className="text-[10px] font-mono text-[#a1a1aa]">
          {simulationTag || 'renderBundle'}
        </span>
      </div>

      <div className="p-3.5 space-y-3">
        <div className="rounded-lg bg-[#0e0e11] border border-white/[0.06] px-2.5 py-1.5 text-[10px] flex items-center justify-between">
          <span className="text-[#a1a1aa] flex items-center gap-1.5 truncate">
            <Link2 className="w-3 h-3 text-[#d4b483] shrink-0" />
            {upstreamBundle
              ? `锁定机位包：${upstreamBundle.ref.cameraId}`
              : '未锁定上游机位包（纯文生图）'}
          </span>
          {upstreamBundle && (
            <span className="font-mono text-[#d4b483] shrink-0 ml-1">
              s@{upstreamBundle.ref.sceneRevision}
            </span>
          )}
        </div>

        <textarea
          value={prompt}
          onChange={(e) => updateNodeData(id, { prompt: e.target.value })}
          rows={3}
          placeholder="描述材质、灯光色温与氛围，连接上游 3D 机位包自动锁死结构..."
          className="nodrag w-full rounded-xl bg-[#0e0e11] border border-white/[0.08] p-2.5 text-xs text-[#f4f4f5] placeholder:text-[#71717a] focus:outline-none focus:border-[#d4b483]/50 resize-none leading-relaxed"
        />

        <div className="grid grid-cols-3 gap-1.5 text-[11px]">
          <select
            value={ratio}
            onChange={(e) => updateNodeData(id, { ratio: e.target.value })}
            className="nodrag bg-[#0e0e11] border border-white/[0.08] rounded-lg px-2 py-1.5 text-[#d4d4d8]"
          >
            <option value="16:9">16:9</option>
            <option value="4:3">4:3</option>
            <option value="3:4">3:4</option>
            <option value="1:1">1:1</option>
          </select>
          <select
            value={count}
            onChange={(e) => updateNodeData(id, { count: Number(e.target.value) })}
            className="nodrag bg-[#0e0e11] border border-white/[0.08] rounded-lg px-2 py-1.5 text-[#d4d4d8]"
          >
            <option value={1}>1 张</option>
            <option value={4}>4 张并发</option>
            <option value={9}>9 宫格</option>
          </select>
          <div className="bg-[#0e0e11] border border-white/[0.06] rounded-lg px-2 py-1.5 text-center font-mono text-[#a1a1aa]">
            2K · 异步
          </div>
        </div>

        <div className="flex items-center justify-between gap-2">
          <div className="text-[10px] text-[#71717a] truncate flex-1">{model}</div>
          <button
            onClick={handleRun}
            disabled={running}
            className="nodrag px-3.5 py-1.5 rounded-lg bg-[#d4b483] hover:bg-[#e4c99b] disabled:opacity-50 text-[#09090b] text-xs font-semibold flex items-center gap-1.5 transition cursor-pointer"
          >
            {running ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
            {running ? '渲染中...' : '生成效果图'}
          </button>
        </div>

        {consumption && consumption.status === 'validated' && (
          <div className="rounded-xl bg-[#0e0e11] border border-[#6ee7b7]/25 p-2.5 text-[10px] text-[#d4d4d8] space-y-0.5">
            <div className="flex items-center gap-1.5 font-medium text-[#6ee7b7]">
              <ShieldCheck className="w-3.5 h-3.5" /> 机位包结构校验通过
            </div>
            <div className="font-mono text-[9px] text-[#a1a1aa]">
              {consumption.bundleId} · scene@{consumption.sceneRevision}
            </div>
            <div className="text-[9px] text-[#a1a1aa]">
              通道：{consumption.channels.map((c) => c.type.toUpperCase()).join(' + ')}
            </div>
          </div>
        )}

        {consumption && consumption.status === 'rejected' && (
          <div className="rounded-xl bg-[#1c1315] border border-rose-500/35 p-2.5 text-[10px] text-rose-200 flex items-start gap-1.5">
            <AlertCircle className="w-3.5 h-3.5 text-rose-400 shrink-0 mt-0.5" />
            <span>校验被拒：{consumption.reason}</span>
          </div>
        )}

        {outputs.length > 0 && (
          <div className="grid grid-cols-2 gap-2 pt-2 border-t border-white/[0.06]">
            {outputs.map((img) => (
              <div key={img.id} className="group relative rounded-lg overflow-hidden border border-white/[0.08]">
                <img src={img.url} alt={img.title} className="w-full h-18 object-cover" />
                <button
                  onClick={() => sendNodeToCode(img.title, img.url)}
                  className="opacity-0 group-hover:opacity-100 absolute inset-0 bg-[#09090b]/75 flex items-center justify-center text-[10px] text-[#e4c99b] gap-1 transition cursor-pointer"
                >
                  <Send className="w-2.5 h-2.5" /> 回传智能体
                </button>
              </div>
            ))}
          </div>
        )}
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
