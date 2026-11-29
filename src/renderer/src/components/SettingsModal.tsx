import React, { useState } from 'react'
import { X, Server, Check, Sparkles, Loader2 } from 'lucide-react'
import { useWorkbenchStore } from '../store/useWorkbenchStore'
import { GatewaySettings } from '../types/workbench'
import type { ComfyProbeResult, MagpieImageTestResult } from '../../../shared/bridgeApi'

export const SettingsModal: React.FC = () => {
  const { settingsOpen, setSettingsOpen, gatewayConfig, updateGatewayConfig } = useWorkbenchStore()
  const [draft, setDraft] = useState<GatewaySettings>(gatewayConfig)
  const [testingMagpie, setTestingMagpie] = useState(false)
  const [magpieResult, setMagpieResult] = useState<MagpieImageTestResult | null>(null)
  const [comfyResult, setComfyResult] = useState<ComfyProbeResult | null>(null)

  if (!settingsOpen) return null

  const handleSave = async () => {
    await updateGatewayConfig(draft)
    setSettingsOpen(false)
  }

  const handleProbeComfy = async () => {
    if (!window.workbenchApi) return
    await updateGatewayConfig(draft)
    const res = await window.workbenchApi.gateway.probeComfyUI()
    setComfyResult(res)
  }

  const handleTestMagpie = async () => {
    if (!window.workbenchApi) return
    setTestingMagpie(true)
    setMagpieResult(null)
    try {
      await updateGatewayConfig(draft)
      const res = await window.workbenchApi.gateway.testMagpieImage(
        'Minimalist warm walnut living room interior render, natural daylight, 16:9'
      )
      setMagpieResult(res)
    } catch (err) {
      setMagpieResult({ status: 'failed', error: err instanceof Error ? err.message : String(err) })
    } finally {
      setTestingMagpie(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-xl rounded-2xl bg-[#151821] border border-white/15 shadow-2xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-white/10 flex items-center justify-between">
          <div className="flex items-center gap-2 text-sm font-semibold text-slate-100">
            <Server className="w-4 h-4 text-indigo-400" />
            <span>AI 模型网关与本地工具桥接配置（后期接入位）</span>
          </div>
          <button onClick={() => setSettingsOpen(false)} className="text-slate-400 hover:text-white">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4 text-xs max-h-[70vh] overflow-y-auto">
          <div className="grid grid-cols-2 gap-3">
            <label className="space-y-1">
              <span className="text-slate-400">运行模式</span>
              <select
                value={draft.mode}
                onChange={(e) => setDraft({ ...draft, mode: e.target.value as 'mock' | 'live' })}
                className="w-full rounded-lg bg-[#0d0f15] border border-white/10 px-2.5 py-2 text-slate-100"
              >
                <option value="mock">Mock 演练模式（无需 Key）</option>
                <option value="live">Live 真实网关模式</option>
              </select>
            </label>
            <label className="space-y-1">
              <span className="text-slate-400">DeepSeek Harness 模型</span>
              <input
                value={draft.deepseekModel}
                onChange={(e) => setDraft({ ...draft, deepseekModel: e.target.value })}
                className="w-full rounded-lg bg-[#0d0f15] border border-white/10 px-2.5 py-2 text-slate-100"
              />
            </label>
          </div>

          <label className="block space-y-1">
            <span className="text-slate-400">GPT 号池网关地址（OpenAI 兼容接口）</span>
            <input
              value={draft.gptPoolEndpoint}
              onChange={(e) => setDraft({ ...draft, gptPoolEndpoint: e.target.value })}
              className="w-full rounded-lg bg-[#0d0f15] border border-white/10 px-2.5 py-2 font-mono text-slate-100"
            />
          </label>

          <label className="block space-y-1">
            <span className="text-slate-400">DeepSeek Harness 服务地址</span>
            <input
              value={draft.deepseekHarnessEndpoint}
              onChange={(e) => setDraft({ ...draft, deepseekHarnessEndpoint: e.target.value })}
              className="w-full rounded-lg bg-[#0d0f15] border border-white/10 px-2.5 py-2 font-mono text-slate-100"
            />
          </label>

          <div className="grid grid-cols-2 gap-3">
            <label className="space-y-1">
              <span className="text-slate-400">Blender MCP 地址</span>
              <input
                value={draft.blenderMcpEndpoint}
                onChange={(e) => setDraft({ ...draft, blenderMcpEndpoint: e.target.value })}
                className="w-full rounded-lg bg-[#0d0f15] border border-white/10 px-2.5 py-2 font-mono text-slate-100"
              />
            </label>
            <label className="space-y-1">
              <span className="text-slate-400">ComfyUI 服务地址</span>
              <input
                value={draft.comfyuiEndpoint}
                onChange={(e) => setDraft({ ...draft, comfyuiEndpoint: e.target.value })}
                className="w-full rounded-lg bg-[#0d0f15] border border-white/10 px-2.5 py-2 font-mono text-slate-100"
              />
            </label>
          </div>

          <label className="block space-y-1">
            <span className="text-slate-400">本地剪映草稿目录（pyJianYingDraft 输出路径）</span>
            <input
              value={draft.jianyingDraftDir}
              onChange={(e) => setDraft({ ...draft, jianyingDraftDir: e.target.value })}
              className="w-full rounded-lg bg-[#0d0f15] border border-white/10 px-2.5 py-2 font-mono text-slate-100"
            />
          </label>

          <div className="rounded-xl bg-[#0d0f15] border border-white/10 p-3 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-slate-300 font-medium">Magpie 本地 GPT 号池生图联调</span>
              <button
                type="button"
                onClick={handleTestMagpie}
                disabled={testingMagpie}
                className="px-2.5 py-1 rounded-lg bg-indigo-600/80 hover:bg-indigo-500 disabled:opacity-50 text-white text-[11px] flex items-center gap-1"
              >
                {testingMagpie ? <Loader2 className="w-3 h-3 animate-spin" /> : <Sparkles className="w-3 h-3" />}
                {testingMagpie ? '调用中...' : '测试 Magpie 生图'}
              </button>
            </div>
            {magpieResult && magpieResult.status === 'succeeded' && (
              <div className="flex items-center gap-2 text-emerald-300">
                <img src={magpieResult.image.url} alt="Magpie 测试图" className="w-20 h-12 object-cover rounded border border-white/10" />
                <span>生图成功：{magpieResult.image.title}</span>
              </div>
            )}
            {magpieResult && magpieResult.status === 'failed' && (
              <div className="text-rose-400 text-[11px]">测试返回：{magpieResult.error}</div>
            )}

            <div className="pt-2 border-t border-white/10 flex items-center justify-between">
              <span className="text-slate-300 font-medium">云端 / 本地 ComfyUI 算力探测</span>
              <button
                type="button"
                onClick={handleProbeComfy}
                className="px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/15 text-slate-200 text-[11px]"
              >
                探测 ComfyUI
              </button>
            </div>
            {comfyResult && comfyResult.available && (
              <div className="text-emerald-300 text-[11px]">
                在线 · v{comfyResult.version} · GPU: {comfyResult.deviceName}
              </div>
            )}
            {comfyResult && !comfyResult.available && (
              <div className="text-amber-300 text-[11px]">离线：{comfyResult.error}</div>
            )}
          </div>
        </div>

        <div className="px-5 py-3 border-t border-white/10 flex justify-end gap-2 bg-white/[0.02]">
          <button
            onClick={() => setSettingsOpen(false)}
            className="px-3.5 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-xs text-slate-300"
          >
            取消
          </button>
          <button
            onClick={handleSave}
            className="px-4 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-xs text-white font-medium flex items-center gap-1"
          >
            <Check className="w-3.5 h-3.5" /> 保存配置
          </button>
        </div>
      </div>
    </div>
  )
}
