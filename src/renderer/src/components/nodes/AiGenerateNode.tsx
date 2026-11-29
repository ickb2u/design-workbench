import React, { useState } from 'react'
import { Handle, Position, NodeProps } from '@xyflow/react'
import { Sparkles, Loader2, Send } from 'lucide-react'
import { useWorkbenchStore } from '../../store/useWorkbenchStore'

export const AiGenerateNode: React.FC<NodeProps> = ({ id, data }) => {
  const updateNodeData = useWorkbenchStore((s) => s.updateNodeData)
  const sendNodeToCode = useWorkbenchStore((s) => s.sendNodeToCode)
  const [running, setRunning] = useState(false)

  const prompt = (data.prompt as string) || ''
  const model = (data.model as string) || 'Nano Banana 2 / GPT Image'
  const ratio = (data.ratio as string) || '16:9'
  const count = (data.count as number) || 4
  const outputs = (data.outputs as Array<{ id: string; title: string; url: string }>) || []

  const handleRun = async () => {
    setRunning(true)
    try {
      const res = window.workbenchApi
        ? await window.workbenchApi.gateway.generateImages({
            prompt,
            count,
            ratio,
            model,
            nodeType: 'AI绘图渲染'
          })
        : []
      updateNodeData(id, { outputs: res })
    } finally {
      setRunning(false)
    }
  }

  return (
    <div className="w-[330px] rounded-xl bg-[#151821] border border-indigo-500/30 shadow-2xl overflow-hidden text-slate-200">
      <Handle type="target" position={Position.Left} className="!w-3 !h-3 !bg-indigo-400 !border-2 !border-[#151821]" />

      <div className="flex items-center justify-between px-3 py-2 bg-indigo-500/10 border-b border-white/10">
        <div className="flex items-center gap-1.5 text-xs font-semibold text-indigo-300">
          <Sparkles className="w-3.5 h-3.5" />
          <span>{(data.label as string) || 'AI 绘图渲染'}</span>
        </div>
        <span className="text-[10px] px-1.5 py-0.5 rounded bg-white/5 text-slate-400">最多引用 14 图</span>
      </div>

      <div className="p-3 space-y-2.5">
        <textarea
          value={prompt}
          onChange={(e) => updateNodeData(id, { prompt: e.target.value })}
          rows={3}
          placeholder="描述风格、材质、光影，或连接参考图自动提取..."
          className="nodrag w-full rounded-lg bg-[#0d0f15] border border-white/10 p-2 text-xs text-slate-200 focus:outline-none focus:border-indigo-400 resize-none"
        />

        <div className="grid grid-cols-3 gap-1.5 text-[11px]">
          <select
            value={ratio}
            onChange={(e) => updateNodeData(id, { ratio: e.target.value })}
            className="nodrag bg-[#0d0f15] border border-white/10 rounded px-1.5 py-1 text-slate-300"
          >
            <option value="16:9">16:9</option>
            <option value="4:3">4:3</option>
            <option value="3:4">3:4</option>
            <option value="1:1">1:1</option>
          </select>
          <select
            value={count}
            onChange={(e) => updateNodeData(id, { count: Number(e.target.value) })}
            className="nodrag bg-[#0d0f15] border border-white/10 rounded px-1.5 py-1 text-slate-300"
          >
            <option value={1}>1 张</option>
            <option value={4}>4 张并发</option>
            <option value={9}>9 宫格</option>
          </select>
          <div className="bg-[#0d0f15] border border-white/10 rounded px-1.5 py-1 text-center text-cyan-300">
            2K · 异步
          </div>
        </div>

        <div className="flex items-center justify-between gap-2">
          <div className="text-[10px] text-slate-400 truncate flex-1">{model}</div>
          <button
            onClick={handleRun}
            disabled={running}
            className="nodrag px-3 py-1.5 rounded-lg bg-indigo-500 hover:bg-indigo-400 disabled:opacity-60 text-white text-xs font-medium flex items-center gap-1.5 transition"
          >
            {running ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
            {running ? '并发渲染中...' : '生成效果图'}
          </button>
        </div>

        {outputs.length > 0 && (
          <div className="grid grid-cols-2 gap-1.5 pt-1 border-t border-white/10">
            {outputs.map((img) => (
              <div key={img.id} className="group relative rounded overflow-hidden border border-white/10">
                <img src={img.url} alt={img.title} className="w-full h-16 object-cover" />
                <button
                  onClick={() => sendNodeToCode(img.title, img.url)}
                  className="opacity-0 group-hover:opacity-100 absolute inset-0 bg-black/65 flex items-center justify-center text-[10px] text-white gap-1 transition"
                >
                  <Send className="w-2.5 h-2.5" /> 回传 Code
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      <Handle type="source" position={Position.Right} className="!w-3 !h-3 !bg-indigo-400 !border-2 !border-[#151821]" />
    </div>
  )
}
