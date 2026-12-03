import React, { useEffect, useState } from 'react'
import { X, Server, Check, Sparkles, Loader2, Film } from 'lucide-react'
import { useWorkbenchStore } from '../store/useWorkbenchStore'
import { GatewaySettings } from '../types/workbench'
import type { ComfyProbeResult, DraftSealProbeResult, MagpieImageTestResult, SeedanceProbeResult } from '../../../shared/bridgeApi'

export const SettingsModal: React.FC = () => {
  const { settingsOpen, setSettingsOpen, gatewayConfig, updateGatewayConfig } = useWorkbenchStore()
  const [draft, setDraft] = useState<GatewaySettings>(gatewayConfig)
  const [seedanceKeyInput, setSeedanceKeyInput] = useState('')
  const [testingMagpie, setTestingMagpie] = useState(false)
  const [magpieResult, setMagpieResult] = useState<MagpieImageTestResult | null>(null)
  const [comfyResult, setComfyResult] = useState<ComfyProbeResult | null>(null)
  const [draftSealResult, setDraftSealResult] = useState<DraftSealProbeResult | null>(null)
  const [probingSeedance, setProbingSeedance] = useState(false)
  const [seedanceResult, setSeedanceResult] = useState<SeedanceProbeResult | null>(null)

  const hasDesktopBridge = typeof window !== 'undefined' && Boolean(window.workbenchApi)

  useEffect(() => {
    if (settingsOpen) {
      setDraft(gatewayConfig)
    }
  }, [settingsOpen, gatewayConfig])

  if (!settingsOpen) return null

  const handleSave = async () => {
    await updateGatewayConfig({
      ...draft,
      ...(seedanceKeyInput.trim() ? { seedanceApiKey: seedanceKeyInput.trim() } : {})
    })
    setSeedanceKeyInput('')
    setSettingsOpen(false)
  }

  const handleProbeSeedance = async () => {
    if (!window.workbenchApi?.gateway?.probeSeedance) {
      setSeedanceResult({
        available: false,
        error: '浏览器预览模式未连接 Electron 桌面桥接，请在桌面客户端中探测小云雀积分'
      })
      return
    }
    setProbingSeedance(true)
    try {
      const cleaned = seedanceKeyInput.trim()
      if (cleaned) {
        await window.workbenchApi.gateway.saveSeedanceKey(cleaned)
      }
      const res = await window.workbenchApi.gateway.probeSeedance(cleaned || undefined)
      setSeedanceResult(res)
    } finally {
      setProbingSeedance(false)
    }
  }

  const handleProbeComfy = async () => {
    if (!window.workbenchApi) {
      setComfyResult({
        available: false,
        endpoint: draft.comfyuiEndpoint,
        error: '浏览器预览模式未连接 Electron 桌面桥接，请在桌面客户端中探测 ComfyUI'
      })
      return
    }
    await updateGatewayConfig(draft)
    const res = await window.workbenchApi.gateway.probeComfyUI()
    setComfyResult(res)
  }

  const handleProbeDraftSeal = async () => {
    if (!window.workbenchApi) {
      setDraftSealResult({
        available: false,
        error: '浏览器预览模式未连接 Electron 桌面桥接，请在桌面客户端中探测 DraftSeal CAD 内核'
      })
      return
    }
    const res = await window.workbenchApi.workspace.probeDraftSeal()
    setDraftSealResult(res)
  }

  const handleTestMagpie = async () => {
    if (!window.workbenchApi) {
      setMagpieResult({
        status: 'failed',
        error: '浏览器预览模式未连接 Electron 桌面桥接，请在桌面客户端中联调 Magpie 生图'
      })
      return
    }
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
    <div
      className="fixed inset-0 z-50 bg-black/60 backdrop-blur-md flex items-center justify-center p-4"
      onClick={() => setSettingsOpen(false)}
    >
      <div
        className="apple-modal-panel w-full max-w-xl rounded-[20px] overflow-hidden"
        style={{ color: 'var(--text-primary)' }}
        onClick={(e) => e.stopPropagation()}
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
          {!hasDesktopBridge && (
            <div className="rounded-xl px-3.5 py-2.5 text-[11px] leading-relaxed bg-amber-500/15 border border-amber-500/35 text-amber-700 dark:text-amber-300">
              当前处于浏览器预览模式（未连接 Electron 本地桌面桥接）。探测小云雀、测试 Magpie 生图、探测 ComfyUI 与 DraftSeal 内核仅在桌面客户端中可用；下方配置仍可正常编辑保存。
            </div>
          )}
          <div className="grid grid-cols-2 gap-3.5">
            <label className="space-y-1.5">
              <span style={{ color: 'var(--text-secondary)' }}>运行模式</span>
              <select
                value={draft.mode}
                onChange={(e) => setDraft({ ...draft, mode: e.target.value as 'mock' | 'live' })}
                className="apple-input w-full rounded-lg px-3 py-2"
              >
                <option value="mock">Mock 演练模式（离线免 Key）</option>
                <option value="live">Live 真实网关模式</option>
              </select>
            </label>
            <label className="space-y-1.5">
              <span style={{ color: 'var(--text-secondary)' }}>DeepSeek Harness 模型</span>
              <input
                value={draft.deepseekModel}
                onChange={(e) => setDraft({ ...draft, deepseekModel: e.target.value })}
                className="apple-input w-full rounded-lg px-3 py-2"
              />
            </label>
          </div>

          <label className="block space-y-1.5">
            <span style={{ color: 'var(--text-secondary)' }}>Magpie GPT 号池网关地址（OpenAI 兼容）</span>
            <input
              value={draft.gptPoolEndpoint}
              onChange={(e) => setDraft({ ...draft, gptPoolEndpoint: e.target.value })}
              className="apple-input w-full rounded-lg px-3 py-2 font-mono"
            />
          </label>

          <label className="block space-y-1.5">
            <span style={{ color: 'var(--text-secondary)' }}>DeepSeek Harness 服务地址</span>
            <input
              value={draft.deepseekHarnessEndpoint}
              onChange={(e) => setDraft({ ...draft, deepseekHarnessEndpoint: e.target.value })}
              className="apple-input w-full rounded-lg px-3 py-2 font-mono"
            />
          </label>

          <div className="grid grid-cols-2 gap-3.5">
            <label className="space-y-1.5">
              <span style={{ color: 'var(--text-secondary)' }}>Blender MCP 地址</span>
              <input
                value={draft.blenderMcpEndpoint}
                onChange={(e) => setDraft({ ...draft, blenderMcpEndpoint: e.target.value })}
                className="apple-input w-full rounded-lg px-3 py-2 font-mono"
              />
            </label>
            <label className="space-y-1.5">
              <span style={{ color: 'var(--text-secondary)' }}>ComfyUI 服务地址</span>
              <input
                value={draft.comfyuiEndpoint}
                onChange={(e) => setDraft({ ...draft, comfyuiEndpoint: e.target.value })}
                className="apple-input w-full rounded-lg px-3 py-2 font-mono"
              />
            </label>
          </div>

          <label className="block space-y-1.5">
            <span style={{ color: 'var(--text-secondary)' }}>本地剪映草稿目录（JianyingPro Drafts）</span>
            <input
              value={draft.jianyingDraftDir}
              onChange={(e) => setDraft({ ...draft, jianyingDraftDir: e.target.value })}
              className="apple-input w-full rounded-lg px-3 py-2 font-mono"
            />
          </label>

          {/* 小云雀 Seedance 首尾帧视频网关（密钥仅保存在本机 0600 私有文件，不入代码库） */}
          <div
            className="rounded-xl p-3.5 space-y-2.5"
            style={{ background: 'var(--bg-base)', border: '1px solid var(--accent-brass-border)' }}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 font-medium" style={{ color: 'var(--text-primary)' }}>
                <Film className="w-3.5 h-3.5" style={{ color: 'var(--accent-brass)' }} />
                <span>小云雀 Seedance 首尾帧漫游视频算力</span>
                {gatewayConfig.seedanceHasKey && (
                  <span className="text-[10px] px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-500 font-normal">
                    本机已配置 Key
                  </span>
                )}
              </div>
              <button
                type="button"
                onClick={handleProbeSeedance}
                disabled={probingSeedance}
                className="wb-btn-primary px-3 py-1 rounded-lg disabled:opacity-50 text-[11px] flex items-center gap-1 cursor-pointer"
              >
                {probingSeedance ? <Loader2 className="w-3 h-3 animate-spin" /> : <Sparkles className="w-3 h-3" />}
                {probingSeedance ? '探测中...' : '探测小云雀 & 查积分'}
              </button>
            </div>
            <div className="grid grid-cols-12 gap-2">
              <input
                type="password"
                value={seedanceKeyInput}
                onChange={(e) => setSeedanceKeyInput(e.target.value)}
                placeholder={
                  gatewayConfig.seedanceHasKey
                    ? '已安全保存本机 Access Key（留空保持不变，输入新 Key 覆盖）'
                    : '输入小云雀 Access Key（ak-...，仅存本机私有文件）'
                }
                className="apple-input col-span-7 rounded-lg px-2.5 py-1.5 font-mono text-[11px]"
              />
              <select
                value={draft.seedanceModel || 'Seedance_2.5_flash'}
                onChange={(e) => setDraft({ ...draft, seedanceModel: e.target.value })}
                className="apple-input col-span-3 rounded-lg px-2 py-1.5 text-[11px]"
              >
                <option value="Seedance_2.5_flash">Seedance 2.5 Flash</option>
                <option value="Seedance_2.5">Seedance 2.5</option>
                <option value="seedance2.0_fast_vision">Seedance 2.0 Fast VIP</option>
                <option value="Seedance_2.0_mini">Seedance 2.0 Mini</option>
              </select>
              <select
                value={draft.seedanceResolution || '720p'}
                onChange={(e) => setDraft({ ...draft, seedanceResolution: e.target.value as '480p' | '720p' | '1080p' })}
                className="apple-input col-span-2 rounded-lg px-2 py-1.5 text-[11px]"
              >
                <option value="480p">480p</option>
                <option value="720p">720p</option>
                <option value="1080p">1080p</option>
              </select>
            </div>
            {seedanceResult && seedanceResult.available && seedanceResult.loggedIn && (
              <div className="text-emerald-500 text-[11px]">
                在线 · {seedanceResult.spaceName} · 剩余 {seedanceResult.creditBalance ?? '--'} 积分 · 可用视频模型 {seedanceResult.models.length} 个
              </div>
            )}
            {seedanceResult && (!seedanceResult.available || !seedanceResult.loggedIn) && (
              <div className="text-amber-500 text-[11px]">
                {seedanceResult.available ? '未登录或 Key 无效，请填写有效的 ak- Access Key' : seedanceResult.error}
              </div>
            )}
          </div>

          <div
            className="rounded-xl p-3.5 space-y-2.5"
            style={{ background: 'var(--bg-base)', border: '1px solid var(--border-default)' }}
          >
            <div className="flex items-center justify-between">
              <span className="font-medium" style={{ color: 'var(--text-primary)' }}>
                Magpie 本地 GPT 号池生图联调
              </span>
              <button
                type="button"
                onClick={handleTestMagpie}
                disabled={testingMagpie}
                className="wb-btn-primary px-3 py-1 rounded-lg disabled:opacity-50 text-[11px] flex items-center gap-1 cursor-pointer"
              >
                {testingMagpie ? <Loader2 className="w-3 h-3 animate-spin" /> : <Sparkles className="w-3 h-3" />}
                {testingMagpie ? '调用中...' : '测试 Magpie 生图'}
              </button>
            </div>
            {magpieResult && magpieResult.status === 'succeeded' && (
              <div className="flex items-center gap-2.5 text-emerald-500">
                <img
                  src={magpieResult.image.url}
                  alt="Magpie 测试图"
                  className="w-20 h-12 object-cover rounded-lg"
                  style={{ border: '1px solid var(--border-default)' }}
                />
                <span>生图成功：{magpieResult.image.title}</span>
              </div>
            )}
            {magpieResult && magpieResult.status === 'failed' && (
              <div className="text-rose-500 text-[11px]">测试返回：{magpieResult.error}</div>
            )}

            <div className="pt-2.5 flex items-center justify-between" style={{ borderTop: '1px solid var(--border-subtle)' }}>
              <span className="font-medium" style={{ color: 'var(--text-primary)' }}>
                云端 / 本地 ComfyUI 算力探测
              </span>
              <button
                type="button"
                onClick={handleProbeComfy}
                className="wb-btn-secondary px-3 py-1 rounded-lg text-[11px] cursor-pointer"
              >
                探测 ComfyUI
              </button>
            </div>
            {comfyResult && comfyResult.available && (
              <div className="text-emerald-500 text-[11px]">
                在线 · v{comfyResult.version} · GPU: {comfyResult.deviceName}
              </div>
            )}
            {comfyResult && !comfyResult.available && (
              <div className="text-amber-500 text-[11px]">离线：{comfyResult.error}</div>
            )}

            <div className="pt-2.5 flex items-center justify-between" style={{ borderTop: '1px solid var(--border-subtle)' }}>
              <span className="font-medium" style={{ color: 'var(--text-primary)' }}>
                DraftSeal 离线国标 CAD 制图内核
              </span>
              <button
                type="button"
                onClick={handleProbeDraftSeal}
                className="wb-btn-secondary px-3 py-1 rounded-lg text-[11px] cursor-pointer"
                style={{ color: 'var(--accent-brass)' }}
              >
                探测 DraftSeal
              </button>
            </div>
            {draftSealResult && draftSealResult.available && (
              <div className="text-emerald-500 text-[11px]">
                就绪 · DraftSeal v{draftSealResult.version} · ezdxf {draftSealResult.ezdxfVersion} ({draftSealResult.transport})
              </div>
            )}
            {draftSealResult && !draftSealResult.available && (
              <div className="text-amber-500 text-[11px]">未就绪：{draftSealResult.error}</div>
            )}
          </div>
        </div>

        <div
          className="px-6 py-3.5 flex justify-end gap-2"
          style={{ background: 'var(--bg-base)', borderTop: '1px solid var(--border-default)' }}
        >
          <button
            onClick={() => setSettingsOpen(false)}
            className="wb-btn-secondary px-4 py-1.5 rounded-lg text-xs cursor-pointer"
          >
            取消
          </button>
          <button
            onClick={handleSave}
            className="wb-btn-primary px-4 py-1.5 rounded-lg text-xs flex items-center gap-1 cursor-pointer"
          >
            <Check className="w-3.5 h-3.5" /> 保存配置
          </button>
        </div>
      </div>
    </div>
  )
}
