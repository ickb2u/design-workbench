import React, { useState } from 'react'
import { X, Server, Check, Sparkles, Loader2 } from 'lucide-react'
import { useWorkbenchStore } from '../store/useWorkbenchStore'
import { GatewaySettings } from '../types/workbench'
import type { ComfyProbeResult, DraftSealProbeResult, MagpieImageTestResult } from '../../../shared/bridgeApi'

export const SettingsModal: React.FC = () => {
  const { settingsOpen, setSettingsOpen, gatewayConfig, updateGatewayConfig } = useWorkbenchStore()
  const [draft, setDraft] = useState<GatewaySettings>(gatewayConfig)
  const [testingMagpie, setTestingMagpie] = useState(false)
  const [magpieResult, setMagpieResult] = useState<MagpieImageTestResult | null>(null)
  const [comfyResult, setComfyResult] = useState<ComfyProbeResult | null>(null)
  const [draftSealResult, setDraftSealResult] = useState<DraftSealProbeResult | null>(null)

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

  const handleProbeDraftSeal = async () => {
    if (!window.workbenchApi) return
    const res = await window.workbenchApi.workspace.probeDraftSeal()
    setDraftSealResult(res)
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
    <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-md flex items-center justify-center p-4">
      <div
        className="apple-modal-panel w-full max-w-xl rounded-[20px] overflow-hidden"
        style={{ color: 'var(--text-primary)' }}
      >
        <div
          className="px-6 py-4 flex items-center justify-between"
          style={{ borderBottom: '1px solid var(--border-default)' }}
        >
          <div className="flex items-center gap-2.5 text-sm font-semibold tracking-tight">
            <Server className="w-4 h-4" style={{ color: 'var(--accent-brass)' }} />
            <span>算力网关与本地桥接配置</span>
          </div>
          <button onClick={() => setSettingsOpen(false)} className="wb-btn-secondary p-1.5 rounded-[8px] cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 space-y-4 text-xs max-h-[70vh] overflow-y-auto">
          <div className="grid grid-cols-2 gap-3.5">
            <label className="space-y-1.5">
              <span className="text-[#a1a1aa]">运行模式</span>
              <select
                value={draft.mode}
                onChange={(e) => setDraft({ ...draft, mode: e.target.value as 'mock' | 'live' })}
                className="w-full rounded-lg bg-[#0e0e11] border border-white/[0.09] px-3 py-2 text-[#f4f4f5] focus:outline-none focus:border-[#d4b483]/50"
              >
                <option value="mock">Mock 演练模式（离线免 Key）</option>
                <option value="live">Live 真实网关模式</option>
              </select>
            </label>
            <label className="space-y-1.5">
              <span className="text-[#a1a1aa]">DeepSeek Harness 模型</span>
              <input
                value={draft.deepseekModel}
                onChange={(e) => setDraft({ ...draft, deepseekModel: e.target.value })}
                className="w-full rounded-lg bg-[#0e0e11] border border-white/[0.09] px-3 py-2 text-[#f4f4f5] focus:outline-none focus:border-[#d4b483]/50"
              />
            </label>
          </div>

          <label className="block space-y-1.5">
            <span className="text-[#a1a1aa]">Magpie GPT 号池网关地址（OpenAI 兼容）</span>
            <input
              value={draft.gptPoolEndpoint}
              onChange={(e) => setDraft({ ...draft, gptPoolEndpoint: e.target.value })}
              className="w-full rounded-lg bg-[#0e0e11] border border-white/[0.09] px-3 py-2 font-mono text-[#f4f4f5] focus:outline-none focus:border-[#d4b483]/50"
            />
          </label>

          <label className="block space-y-1.5">
            <span className="text-[#a1a1aa]">DeepSeek Harness 服务地址</span>
            <input
              value={draft.deepseekHarnessEndpoint}
              onChange={(e) => setDraft({ ...draft, deepseekHarnessEndpoint: e.target.value })}
              className="w-full rounded-lg bg-[#0e0e11] border border-white/[0.09] px-3 py-2 font-mono text-[#f4f4f5] focus:outline-none focus:border-[#d4b483]/50"
            />
          </label>

          <div className="grid grid-cols-2 gap-3.5">
            <label className="space-y-1.5">
              <span className="text-[#a1a1aa]">Blender MCP 地址</span>
              <input
                value={draft.blenderMcpEndpoint}
                onChange={(e) => setDraft({ ...draft, blenderMcpEndpoint: e.target.value })}
                className="w-full rounded-lg bg-[#0e0e11] border border-white/[0.09] px-3 py-2 font-mono text-[#f4f4f5]"
              />
            </label>
            <label className="space-y-1.5">
              <span className="text-[#a1a1aa]">ComfyUI 服务地址</span>
              <input
                value={draft.comfyuiEndpoint}
                onChange={(e) => setDraft({ ...draft, comfyuiEndpoint: e.target.value })}
                className="w-full rounded-lg bg-[#0e0e11] border border-white/[0.09] px-3 py-2 font-mono text-[#f4f4f5]"
              />
            </label>
          </div>

          <label className="block space-y-1.5">
            <span className="text-[#a1a1aa]">本地剪映草稿目录（JianyingPro Drafts）</span>
            <input
              value={draft.jianyingDraftDir}
              onChange={(e) => setDraft({ ...draft, jianyingDraftDir: e.target.value })}
              className="w-full rounded-lg bg-[#0e0e11] border border-white/[0.09] px-3 py-2 font-mono text-[#f4f4f5]"
            />
          </label>

          <div className="rounded-xl bg-[#0e0e11] border border-white/[0.08] p-3.5 space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-[#e4e4e7] font-medium">Magpie 本地 GPT 号池生图联调</span>
              <button
                type="button"
                onClick={handleTestMagpie}
                disabled={testingMagpie}
                className="px-3 py-1 rounded-lg bg-[#d4b483] hover:bg-[#e4c99b] disabled:opacity-50 text-[#09090b] font-semibold text-[11px] flex items-center gap-1 cursor-pointer"
              >
                {testingMagpie ? <Loader2 className="w-3 h-3 animate-spin" /> : <Sparkles className="w-3 h-3" />}
                {testingMagpie ? '调用中...' : '测试 Magpie 生图'}
              </button>
            </div>
            {magpieResult && magpieResult.status === 'succeeded' && (
              <div className="flex items-center gap-2.5 text-[#6ee7b7]">
                <img src={magpieResult.image.url} alt="Magpie 测试图" className="w-20 h-12 object-cover rounded-lg border border-white/10" />
                <span>生图成功：{magpieResult.image.title}</span>
              </div>
            )}
            {magpieResult && magpieResult.status === 'failed' && (
              <div className="text-rose-400 text-[11px]">测试返回：{magpieResult.error}</div>
            )}

            <div className="pt-2.5 border-t border-white/[0.06] flex items-center justify-between">
              <span className="text-[#e4e4e7] font-medium">云端 / 本地 ComfyUI 算力探测</span>
              <button
                type="button"
                onClick={handleProbeComfy}
                className="px-3 py-1 rounded-lg bg-[#1b1b21] hover:bg-[#23232b] border border-white/[0.08] text-[#d4d4d8] text-[11px] cursor-pointer"
              >
                探测 ComfyUI
              </button>
            </div>
            {comfyResult && comfyResult.available && (
              <div className="text-[#6ee7b7] text-[11px]">
                在线 · v{comfyResult.version} · GPU: {comfyResult.deviceName}
              </div>
            )}
            {comfyResult && !comfyResult.available && (
              <div className="text-amber-300 text-[11px]">离线：{comfyResult.error}</div>
            )}

            <div className="pt-2.5 border-t border-white/[0.06] flex items-center justify-between">
              <span className="text-[#e4e4e7] font-medium">DraftSeal 离线国标 CAD 制图内核</span>
              <button
                type="button"
                onClick={handleProbeDraftSeal}
                className="px-3 py-1 rounded-lg bg-[#1b1b21] hover:bg-[#23232b] border border-white/[0.08] text-[#d4b483] text-[11px] cursor-pointer"
              >
                探测 DraftSeal
              </button>
            </div>
            {draftSealResult && draftSealResult.available && (
              <div className="text-[#6ee7b7] text-[11px]">
                就绪 · DraftSeal v{draftSealResult.version} · ezdxf {draftSealResult.ezdxfVersion} ({draftSealResult.transport})
              </div>
            )}
            {draftSealResult && !draftSealResult.available && (
              <div className="text-amber-300 text-[11px]">未就绪：{draftSealResult.error}</div>
            )}
          </div>
        </div>

        <div className="px-6 py-3.5 border-t border-white/[0.07] flex justify-end gap-2 bg-[#0e0e11]">
          <button
            onClick={() => setSettingsOpen(false)}
            className="px-4 py-1.5 rounded-lg bg-[#1b1b21] hover:bg-[#23232b] text-xs text-[#d4d4d8] cursor-pointer"
          >
            取消
          </button>
          <button
            onClick={handleSave}
            className="px-4 py-1.5 rounded-lg bg-[#d4b483] hover:bg-[#e4c99b] text-xs text-[#09090b] font-semibold flex items-center gap-1 cursor-pointer"
          >
            <Check className="w-3.5 h-3.5" /> 保存配置
          </button>
        </div>
      </div>
    </div>
  )
}
