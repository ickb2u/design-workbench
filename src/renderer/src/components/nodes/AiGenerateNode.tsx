import React, { useState } from 'react'
import { Handle, Position, NodeProps } from '@xyflow/react'
import { Sparkles, Loader2, Send, ShieldCheck, AlertCircle, Link2, Paintbrush, Columns2 } from 'lucide-react'
import { useWorkbenchStore } from '../../store/useWorkbenchStore'
import { resolveUpstreamRef } from '../../utils/portRegistry'
import type { RenderBundleConsumption } from '../../../../shared/bridgeApi'

export const AiGenerateNode: React.FC<NodeProps> = ({ id, data }) => {
  const updateNodeData = useWorkbenchStore((s) => s.updateNodeData)
  const sendNodeToCode = useWorkbenchStore((s) => s.sendNodeToCode)
  const openInpaintStudio = useWorkbenchStore((s) => s.openInpaintStudio)
  const openCompareLightbox = useWorkbenchStore((s) => s.openCompareLightbox)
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
    <div className="wb-node w-[346px] overflow-hidden" style={{ color: 'var(--text-primary)' }}>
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
          <Sparkles className="w-3.5 h-3.5" style={{ color: 'var(--accent-brass)' }} />
          <span>{(data.label as string) || 'AI 空间渲染'}</span>
        </div>
        <span className="text-[10px] font-mono" style={{ color: 'var(--text-muted)' }}>
          {simulationTag || 'renderBundle'}
        </span>
      </div>

      <div className="p-3.5 space-y-3">
        <div
          className="rounded-lg px-2.5 py-1.5 text-[10px] flex items-center justify-between"
          style={{ background: 'var(--bg-base)', border: '1px solid var(--border-subtle)' }}
        >
          <span className="flex items-center gap-1.5 truncate" style={{ color: 'var(--text-secondary)' }}>
            <Link2 className="w-3 h-3 shrink-0" style={{ color: 'var(--accent-brass)' }} />
            {upstreamBundle
              ? `锁定机位包：${upstreamBundle.ref.cameraId}`
              : '未锁定上游机位包（纯文生图）'}
          </span>
          {upstreamBundle && (
            <span className="font-mono shrink-0 ml-1" style={{ color: 'var(--accent-brass)' }}>
              s@{upstreamBundle.ref.sceneRevision}
            </span>
          )}
        </div>

        <textarea
          value={prompt}
          onChange={(e) => updateNodeData(id, { prompt: e.target.value })}
          rows={3}
          placeholder="描述材质、灯光色温与氛围，连接上游 3D 机位包自动锁死结构..."
          className="nodrag apple-input w-full rounded-xl p-2.5 text-xs resize-none leading-relaxed"
        />

        <div className="grid grid-cols-3 gap-1.5 text-[11px]">
          <select
            value={ratio}
            onChange={(e) => updateNodeData(id, { ratio: e.target.value })}
            className="nodrag apple-input rounded-lg px-2 py-1.5"
          >
            <option value="16:9">16:9</option>
            <option value="4:3">4:3</option>
            <option value="3:4">3:4</option>
            <option value="1:1">1:1</option>
          </select>
          <select
            value={count}
            onChange={(e) => updateNodeData(id, { count: Number(e.target.value) })}
            className="nodrag apple-input rounded-lg px-2 py-1.5"
          >
            <option value={1}>1 张</option>
            <option value={4}>4 张并发</option>
            <option value={9}>9 宫格</option>
          </select>
          <div
            className="rounded-lg px-2 py-1.5 text-center font-mono"
            style={{ background: 'var(--bg-base)', border: '1px solid var(--border-subtle)', color: 'var(--text-secondary)' }}
          >
            2K · 异步
          </div>
        </div>

        <div className="flex items-center justify-between gap-2">
          <div className="text-[10px] truncate flex-1" style={{ color: 'var(--text-muted)' }}>
            {model}
          </div>
          <button
            onClick={handleRun}
            disabled={running}
            className="nodrag wb-btn-primary px-3.5 py-1.5 rounded-lg disabled:opacity-50 text-xs flex items-center gap-1.5 cursor-pointer"
          >
            {running ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
            {running ? '渲染中...' : '生成效果图'}
          </button>
        </div>

        {consumption && consumption.status === 'validated' && (
          <div
            className="rounded-xl p-2.5 text-[10px] space-y-0.5"
            style={{ background: 'var(--bg-base)', border: '1px solid rgba(16, 185, 129, 0.30)' }}
          >
            <div className="flex items-center gap-1.5 font-medium text-emerald-500">
              <ShieldCheck className="w-3.5 h-3.5" /> 机位包结构校验通过
            </div>
            <div className="font-mono text-[9px]" style={{ color: 'var(--text-secondary)' }}>
              {consumption.bundleId} · scene@{consumption.sceneRevision}
            </div>
            <div className="text-[9px]" style={{ color: 'var(--text-secondary)' }}>
              通道：{consumption.channels.map((c) => c.type.toUpperCase()).join(' + ')}
            </div>
          </div>
        )}

        {consumption && consumption.status === 'rejected' && (
          <div className="rounded-xl bg-rose-500/15 border border-rose-500/35 p-2.5 text-[10px] text-rose-500 flex items-start gap-1.5">
            <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
            <span>校验被拒：{consumption.reason}</span>
          </div>
        )}

        {outputs.length > 0 && (
          <div
            className="grid grid-cols-2 gap-2 pt-2"
            style={{ borderTop: '1px solid var(--border-subtle)' }}
          >
            {outputs.map((img) => (
              <div
                key={img.id}
                className="group relative rounded-lg overflow-hidden"
                style={{ border: '1px solid var(--border-default)' }}
              >
                <img src={img.url} alt={img.title} className="w-full h-[72px] object-cover" />
                <div className="opacity-0 group-hover:opacity-100 absolute inset-0 bg-black/80 flex flex-col items-center justify-center gap-1 p-1 transition-opacity">
                  <button
                    onClick={() => openInpaintStudio({ imageUrl: img.url, title: img.title })}
                    className="nodrag w-full py-0.5 rounded bg-[#c8a567] text-[#141518] text-[9.5px] font-semibold flex items-center justify-center gap-1 cursor-pointer"
                  >
                    <Paintbrush className="w-2.5 h-2.5" /> 局部换灯/材
                  </button>
                  <div className="w-full grid grid-cols-2 gap-1">
                    <button
                      onClick={() => openCompareLightbox({ primaryUrl: img.url, primaryTitle: img.title, mode: 'inspect' })}
                      className="nodrag py-0.5 rounded bg-white/15 text-white text-[9px] flex items-center justify-center gap-0.5 cursor-pointer"
                    >
                      <Columns2 className="w-2.5 h-2.5" /> 审图
                    </button>
                    <button
                      onClick={() => sendNodeToCode(img.title, img.url)}
                      className="nodrag py-0.5 rounded bg-white/15 text-[#f3dfb8] text-[9px] flex items-center justify-center gap-0.5 cursor-pointer"
                    >
                      <Send className="w-2.5 h-2.5" /> 回传
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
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
