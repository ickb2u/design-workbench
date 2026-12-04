import React, { useEffect, useRef, useState } from 'react'
import {
  X,
  Server,
  Check,
  Sparkles,
  Loader2,
  Film,
  Building2,
  Upload,
  RotateCcw,
  Trash2,
  QrCode,
  Image as ImageIcon
} from 'lucide-react'
import { useWorkbenchStore } from '../store/useWorkbenchStore'
import { GatewaySettings } from '../types/workbench'
import type { ComfyProbeResult, DraftSealProbeResult, MagpieImageTestResult, SeedanceProbeResult } from '../../../shared/bridgeApi'
import { DEFAULT_STUDIO_BRAND, type StudioBrandProfile } from '../../../shared/sop/studioToolkitTypes'

async function resizeImageFileToPngDataUrl(
  file: File,
  maxDim = 320,
  maxBytes = 150 * 1024
): Promise<string> {
  const objectUrl = URL.createObjectURL(file)
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image()
      el.onload = () => resolve(el)
      el.onerror = () => reject(new Error('无法解析所选图片文件，请选择有效的 PNG/JPG/WebP 图片'))
      el.src = objectUrl
    })
    const srcW = Math.max(1, img.naturalWidth || img.width)
    const srcH = Math.max(1, img.naturalHeight || img.height)

    const scales = [1, 0.8, 0.65, 0.5, 0.35]
    let lastDataUrl = ''
    for (const mult of scales) {
      const limit = Math.max(64, Math.round(maxDim * mult))
      const ratio = Math.min(1, limit / Math.max(srcW, srcH))
      const dstW = Math.max(1, Math.round(srcW * ratio))
      const dstH = Math.max(1, Math.round(srcH * ratio))

      const canvas = document.createElement('canvas')
      canvas.width = dstW
      canvas.height = dstH
      const ctx = canvas.getContext('2d')
      if (!ctx) throw new Error('浏览器 Canvas 上下文不可用')
      ctx.clearRect(0, 0, dstW, dstH)
      ctx.imageSmoothingEnabled = true
      ctx.imageSmoothingQuality = 'high'
      ctx.drawImage(img, 0, 0, dstW, dstH)

      const pngUrl = canvas.toDataURL('image/png')
      lastDataUrl = pngUrl
      const commaIdx = pngUrl.indexOf(',')
      const approxBytes = commaIdx >= 0 ? Math.ceil(((pngUrl.length - commaIdx - 1) * 3) / 4) : pngUrl.length
      if (approxBytes <= maxBytes) {
        return pngUrl
      }
    }
    return lastDataUrl
  } finally {
    URL.revokeObjectURL(objectUrl)
  }
}

export const SettingsModal: React.FC = () => {
  const {
    settingsOpen,
    setSettingsOpen,
    gatewayConfig,
    updateGatewayConfig,
    brandProfile,
    updateBrandProfile,
    resetBrandProfile,
    pushToast
  } = useWorkbenchStore()
  const [activeTab, setActiveTab] = useState<'gateway' | 'brand'>('gateway')
  const [draft, setDraft] = useState<GatewaySettings>(gatewayConfig)
  const [brandDraft, setBrandDraft] = useState<StudioBrandProfile>(brandProfile)
  const [uploadingLogo, setUploadingLogo] = useState(false)
  const [uploadingQr, setUploadingQr] = useState(false)
  const logoInputRef = useRef<HTMLInputElement | null>(null)
  const qrInputRef = useRef<HTMLInputElement | null>(null)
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
      setBrandDraft(brandProfile)
    }
  }, [settingsOpen, gatewayConfig, brandProfile])

  if (!settingsOpen) return null

  const normalizeBrandDraft = (src: StudioBrandProfile): StudioBrandProfile => {
    const normalized: StudioBrandProfile = {
      studioName: src.studioName.trim() || DEFAULT_STUDIO_BRAND.studioName,
      tagline: src.tagline.trim(),
      leadDesigner: src.leadDesigner.trim() || DEFAULT_STUDIO_BRAND.leadDesigner,
      contactPhone: src.contactPhone.trim(),
      wechatId: src.wechatId.trim(),
      defaultTheme: src.defaultTheme === 'ivory' ? 'ivory' : 'obsidian'
    }
    if (src.logoDataUrl) normalized.logoDataUrl = src.logoDataUrl
    if (src.qrCodeDataUrl) normalized.qrCodeDataUrl = src.qrCodeDataUrl
    return normalized
  }

  const handleSave = async () => {
    await updateGatewayConfig({
      ...draft,
      ...(seedanceKeyInput.trim() ? { seedanceApiKey: seedanceKeyInput.trim() } : {})
    })
    const normalizedBrand = normalizeBrandDraft(brandDraft)
    updateBrandProfile({
      ...normalizedBrand,
      logoDataUrl: normalizedBrand.logoDataUrl,
      qrCodeDataUrl: normalizedBrand.qrCodeDataUrl
    })
    setSeedanceKeyInput('')
    pushToast({
      kind: 'success',
      title: '已保存算力配置与工作室白标品牌',
      detail: `${normalizedBrand.studioName} · ${normalizedBrand.leadDesigner}`
    })
    setSettingsOpen(false)
  }

  const handleApplyBrandOnly = () => {
    const normalizedBrand = normalizeBrandDraft(brandDraft)
    setBrandDraft(normalizedBrand)
    updateBrandProfile({
      ...normalizedBrand,
      logoDataUrl: normalizedBrand.logoDataUrl,
      qrCodeDataUrl: normalizedBrand.qrCodeDataUrl
    })
    pushToast({
      kind: 'success',
      title: '工作室白标品牌已生效',
      detail: `后续导出的 PPTX / Excel / VR / A4 报告与手机问卷将自动落款「${normalizedBrand.studioName}」`
    })
  }

  const handleResetBrand = () => {
    resetBrandProfile()
    setBrandDraft({ ...DEFAULT_STUDIO_BRAND })
    pushToast({
      kind: 'info',
      title: '已重置为默认白标品牌',
      detail: `${DEFAULT_STUDIO_BRAND.studioName} · ${DEFAULT_STUDIO_BRAND.leadDesigner}`
    })
  }

  const handleBrandImageUpload = async (
    kind: 'logo' | 'qr',
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    if (kind === 'logo') setUploadingLogo(true)
    else setUploadingQr(true)
    try {
      const dataUrl = await resizeImageFileToPngDataUrl(file, 320, 150 * 1024)
      if (kind === 'logo') {
        setBrandDraft((prev) => ({ ...prev, logoDataUrl: dataUrl }))
        updateBrandProfile({ logoDataUrl: dataUrl })
        pushToast({
          kind: 'success',
          title: '工作室 Logo 已上传并压缩就绪',
          detail: '已自动优化至 ≤320×320 PNG，将同步用于所有客户交付物封面与落款'
        })
      } else {
        setBrandDraft((prev) => ({ ...prev, qrCodeDataUrl: dataUrl }))
        updateBrandProfile({ qrCodeDataUrl: dataUrl })
        pushToast({
          kind: 'success',
          title: '微信二维码已上传并压缩就绪',
          detail: '将自动嵌入提案封底、A4 报告与手机互动问卷页'
        })
      }
    } catch (err) {
      pushToast({
        kind: 'error',
        title: kind === 'logo' ? '上传工作室 Logo 失败' : '上传微信二维码失败',
        detail: err instanceof Error ? err.message : String(err)
      })
    } finally {
      if (kind === 'logo') setUploadingLogo(false)
      else setUploadingQr(false)
    }
  }

  const handleClearBrandImage = (kind: 'logo' | 'qr') => {
    if (kind === 'logo') {
      setBrandDraft((prev) => {
        const next = { ...prev }
        delete next.logoDataUrl
        return next
      })
      updateBrandProfile({ logoDataUrl: undefined })
      pushToast({ kind: 'info', title: '已清除工作室 Logo' })
    } else {
      setBrandDraft((prev) => {
        const next = { ...prev }
        delete next.qrCodeDataUrl
        return next
      })
      updateBrandProfile({ qrCodeDataUrl: undefined })
      pushToast({ kind: 'info', title: '已清除微信二维码' })
    }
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
        className="apple-modal-panel w-full max-w-2xl rounded-[20px] overflow-hidden"
        style={{ color: 'var(--text-primary)' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div
          className="px-6 py-4 flex items-center justify-between"
          style={{ borderBottom: '1px solid var(--border-default)' }}
        >
          <div className="flex items-center gap-2.5 text-sm font-semibold tracking-tight">
            {activeTab === 'gateway' ? (
              <Server className="w-4 h-4" style={{ color: 'var(--accent-brass)' }} />
            ) : (
              <Building2 className="w-4 h-4" style={{ color: 'var(--accent-brass)' }} />
            )}
            <span>系统设置 · 算力网关与工作室白标品牌</span>
          </div>
          <button onClick={() => setSettingsOpen(false)} className="wb-btn-secondary p-1.5 rounded-[8px] cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* 二级切换标签 */}
        <div
          className="px-6 py-2.5 flex items-center gap-2"
          style={{ background: 'var(--bg-base)', borderBottom: '1px solid var(--border-default)' }}
        >
          <button
            type="button"
            onClick={() => setActiveTab('gateway')}
            className={`px-3 py-1.5 rounded-[9px] text-[11.5px] font-medium flex items-center gap-1.5 cursor-pointer ${
              activeTab === 'gateway' ? 'wb-btn-primary' : 'wb-btn-secondary'
            }`}
          >
            <Server className="w-3.5 h-3.5" />
            <span>算力网关与本地桥接</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('brand')}
            className={`px-3 py-1.5 rounded-[9px] text-[11.5px] font-medium flex items-center gap-1.5 cursor-pointer ${
              activeTab === 'brand' ? 'wb-btn-primary' : 'wb-btn-secondary'
            }`}
          >
            <Building2 className="w-3.5 h-3.5" />
            <span>工作室白标品牌（White-Label）</span>
          </button>
        </div>

        <div className="p-6 space-y-4 text-xs max-h-[68vh] overflow-y-auto">
          {activeTab === 'gateway' ? (
            <>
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
            </>
          ) : (
            <div className="space-y-4">
              <div
                className="rounded-xl px-3.5 py-2.5 text-[11px] leading-relaxed"
                style={{
                  background: 'var(--accent-brass-soft)',
                  border: '1px solid var(--accent-brass-border)',
                  color: 'var(--text-primary)'
                }}
              >
                配置后，本工作台导出的 <strong>PPTX 提案、6 表 Excel 报价单、720° VR 看房展厅、A4 可打印 SOP 报告、业主手机问卷与情绪板</strong> 将自动切换为贵工作室的白标抬头、设计师署名、Logo 与微信二维码。
              </div>

              <div className="grid grid-cols-2 gap-3.5">
                <label className="space-y-1.5">
                  <span style={{ color: 'var(--text-secondary)' }}>工作室 / 设计事务所名称</span>
                  <input
                    value={brandDraft.studioName}
                    onChange={(e) => setBrandDraft({ ...brandDraft, studioName: e.target.value })}
                    placeholder="如：造境设计事务所"
                    className="apple-input w-full rounded-lg px-3 py-2"
                  />
                </label>
                <label className="space-y-1.5">
                  <span style={{ color: 'var(--text-secondary)' }}>主案设计师姓名</span>
                  <input
                    value={brandDraft.leadDesigner}
                    onChange={(e) => setBrandDraft({ ...brandDraft, leadDesigner: e.target.value })}
                    placeholder="如：林致远 · 主案设计总监"
                    className="apple-input w-full rounded-lg px-3 py-2"
                  />
                </label>
              </div>

              <label className="block space-y-1.5">
                <span style={{ color: 'var(--text-secondary)' }}>品牌副标题 / Slogan</span>
                <input
                  value={brandDraft.tagline}
                  onChange={(e) => setBrandDraft({ ...brandDraft, tagline: e.target.value })}
                  placeholder="QUIET IS NOT EMPTY · 全案空间设计与落地交付"
                  className="apple-input w-full rounded-lg px-3 py-2"
                />
              </label>

              <div className="grid grid-cols-3 gap-3.5">
                <label className="space-y-1.5">
                  <span style={{ color: 'var(--text-secondary)' }}>联系电话</span>
                  <input
                    value={brandDraft.contactPhone}
                    onChange={(e) => setBrandDraft({ ...brandDraft, contactPhone: e.target.value })}
                    placeholder="138-0000-0000"
                    className="apple-input w-full rounded-lg px-3 py-2 font-mono"
                  />
                </label>
                <label className="space-y-1.5">
                  <span style={{ color: 'var(--text-secondary)' }}>微信号</span>
                  <input
                    value={brandDraft.wechatId}
                    onChange={(e) => setBrandDraft({ ...brandDraft, wechatId: e.target.value })}
                    placeholder="studio_wechat"
                    className="apple-input w-full rounded-lg px-3 py-2 font-mono"
                  />
                </label>
                <label className="space-y-1.5">
                  <span style={{ color: 'var(--text-secondary)' }}>默认汇报交付皮肤</span>
                  <select
                    value={brandDraft.defaultTheme}
                    onChange={(e) =>
                      setBrandDraft({
                        ...brandDraft,
                        defaultTheme: e.target.value === 'ivory' ? 'ivory' : 'obsidian'
                      })
                    }
                    className="apple-input w-full rounded-lg px-3 py-2"
                  >
                    <option value="obsidian">黑曜石 Obsidian</option>
                    <option value="ivory">象牙白 Ivory</option>
                  </select>
                </label>
              </div>

              {/* Logo 与微信二维码上传（离线 Canvas 压缩至 ≤320x320 PNG ≤150KB） */}
              <div className="grid grid-cols-2 gap-3.5">
                <div
                  className="rounded-xl p-3.5 space-y-2.5"
                  style={{ background: 'var(--bg-base)', border: '1px solid var(--border-default)' }}
                >
                  <div className="flex items-center justify-between">
                    <span className="font-medium flex items-center gap-1.5" style={{ color: 'var(--text-primary)' }}>
                      <ImageIcon className="w-3.5 h-3.5" style={{ color: 'var(--accent-brass)' }} />
                      工作室 Logo
                    </span>
                    <span className="text-[10px]" style={{ color: 'var(--text-muted)' }}>
                      ≤320×320 PNG
                    </span>
                  </div>
                  <div className="flex items-center gap-3">
                    <div
                      className="w-16 h-16 rounded-xl flex items-center justify-center overflow-hidden shrink-0"
                      style={{ background: 'var(--bg-surface)', border: '1px dashed var(--border-default)' }}
                    >
                      {brandDraft.logoDataUrl ? (
                        <img
                          src={brandDraft.logoDataUrl}
                          alt="工作室 Logo 预览"
                          className="w-full h-full object-contain p-1"
                        />
                      ) : (
                        <Building2 className="w-6 h-6" style={{ color: 'var(--text-muted)' }} />
                      )}
                    </div>
                    <div className="flex-1 min-w-0 space-y-2">
                      <div className="text-[10.5px] leading-snug" style={{ color: 'var(--text-muted)' }}>
                        建议上传透明底 PNG 或高清徽标，自动压缩至 ≤150KB 本地离线保存。
                      </div>
                      <div className="flex items-center gap-1.5">
                        <input
                          ref={logoInputRef}
                          type="file"
                          accept="image/png,image/jpeg,image/webp"
                          onChange={(e) => handleBrandImageUpload('logo', e)}
                          className="hidden"
                        />
                        <button
                          type="button"
                          onClick={() => logoInputRef.current?.click()}
                          disabled={uploadingLogo}
                          className="wb-btn-secondary px-2.5 py-1 rounded-lg text-[11px] flex items-center gap-1 cursor-pointer disabled:opacity-50"
                        >
                          {uploadingLogo ? <Loader2 className="w-3 h-3 animate-spin" /> : <Upload className="w-3 h-3" />}
                          {uploadingLogo ? '压缩中...' : brandDraft.logoDataUrl ? '更换 Logo' : '上传 Logo'}
                        </button>
                        {brandDraft.logoDataUrl && (
                          <button
                            type="button"
                            onClick={() => handleClearBrandImage('logo')}
                            className="wb-btn-secondary px-2 py-1 rounded-lg text-[11px] text-rose-500 flex items-center gap-1 cursor-pointer"
                            title="清除工作室 Logo"
                          >
                            <Trash2 className="w-3 h-3" />
                            清除
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                </div>

                <div
                  className="rounded-xl p-3.5 space-y-2.5"
                  style={{ background: 'var(--bg-base)', border: '1px solid var(--border-default)' }}
                >
                  <div className="flex items-center justify-between">
                    <span className="font-medium flex items-center gap-1.5" style={{ color: 'var(--text-primary)' }}>
                      <QrCode className="w-3.5 h-3.5" style={{ color: 'var(--accent-brass)' }} />
                      联系微信二维码
                    </span>
                    <span className="text-[10px]" style={{ color: 'var(--text-muted)' }}>
                      ≤320×320 PNG
                    </span>
                  </div>
                  <div className="flex items-center gap-3">
                    <div
                      className="w-16 h-16 rounded-xl flex items-center justify-center overflow-hidden shrink-0"
                      style={{ background: 'var(--bg-surface)', border: '1px dashed var(--border-default)' }}
                    >
                      {brandDraft.qrCodeDataUrl ? (
                        <img
                          src={brandDraft.qrCodeDataUrl}
                          alt="微信二维码预览"
                          className="w-full h-full object-contain p-1 bg-white"
                        />
                      ) : (
                        <QrCode className="w-6 h-6" style={{ color: 'var(--text-muted)' }} />
                      )}
                    </div>
                    <div className="flex-1 min-w-0 space-y-2">
                      <div className="text-[10.5px] leading-snug" style={{ color: 'var(--text-muted)' }}>
                        嵌入 PPTX 封底、A4 交付手册与手机端问卷，方便业主扫码直接联系主案。
                      </div>
                      <div className="flex items-center gap-1.5">
                        <input
                          ref={qrInputRef}
                          type="file"
                          accept="image/png,image/jpeg,image/webp"
                          onChange={(e) => handleBrandImageUpload('qr', e)}
                          className="hidden"
                        />
                        <button
                          type="button"
                          onClick={() => qrInputRef.current?.click()}
                          disabled={uploadingQr}
                          className="wb-btn-secondary px-2.5 py-1 rounded-lg text-[11px] flex items-center gap-1 cursor-pointer disabled:opacity-50"
                        >
                          {uploadingQr ? <Loader2 className="w-3 h-3 animate-spin" /> : <Upload className="w-3 h-3" />}
                          {uploadingQr ? '压缩中...' : brandDraft.qrCodeDataUrl ? '更换二维码' : '上传二维码'}
                        </button>
                        {brandDraft.qrCodeDataUrl && (
                          <button
                            type="button"
                            onClick={() => handleClearBrandImage('qr')}
                            className="wb-btn-secondary px-2 py-1 rounded-lg text-[11px] text-rose-500 flex items-center gap-1 cursor-pointer"
                            title="清除微信二维码"
                          >
                            <Trash2 className="w-3 h-3" />
                            清除
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              {/* 白标落款实时预览 */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="font-medium" style={{ color: 'var(--text-secondary)' }}>
                    白标落款实时预览（PPTX / Excel / VR / A4 报告 / 手机问卷）
                  </span>
                  <span className="text-[10px]" style={{ color: 'var(--text-muted)' }}>
                    皮肤：{brandDraft.defaultTheme === 'ivory' ? '象牙白 Ivory' : '黑曜石 Obsidian'}
                  </span>
                </div>
                <div
                  className="rounded-xl px-4 py-3.5 flex items-center justify-between gap-4"
                  style={
                    brandDraft.defaultTheme === 'ivory'
                      ? {
                          background: '#faf8f4',
                          border: '1px solid rgba(154, 115, 64, 0.35)',
                          color: '#1d1d1f'
                        }
                      : {
                          background: '#111216',
                          border: '1px solid rgba(212, 180, 131, 0.4)',
                          color: '#f5f5f7'
                        }
                  }
                >
                  <div className="flex items-center gap-3 min-w-0">
                    {brandDraft.logoDataUrl ? (
                      <img
                        src={brandDraft.logoDataUrl}
                        alt="品牌落款 Logo"
                        className="w-11 h-11 rounded-lg object-contain shrink-0 p-1"
                        style={{
                          background:
                            brandDraft.defaultTheme === 'ivory'
                              ? 'rgba(154, 115, 64, 0.1)'
                              : 'rgba(212, 180, 131, 0.14)'
                        }}
                      />
                    ) : (
                      <div
                        className="w-11 h-11 rounded-lg flex items-center justify-center text-sm font-semibold shrink-0"
                        style={{
                          background:
                            brandDraft.defaultTheme === 'ivory'
                              ? 'rgba(154, 115, 64, 0.15)'
                              : 'rgba(212, 180, 131, 0.18)',
                          color: brandDraft.defaultTheme === 'ivory' ? '#8c6635' : '#d4b483'
                        }}
                      >
                        {(brandDraft.studioName.trim() || DEFAULT_STUDIO_BRAND.studioName).slice(0, 2)}
                      </div>
                    )}
                    <div className="min-w-0 space-y-0.5">
                      <div className="text-[13px] font-semibold tracking-tight truncate">
                        {brandDraft.studioName.trim() || DEFAULT_STUDIO_BRAND.studioName}
                      </div>
                      <div
                        className="text-[10px] tracking-wide truncate"
                        style={{ color: brandDraft.defaultTheme === 'ivory' ? '#8c6635' : '#d4b483' }}
                      >
                        {brandDraft.tagline.trim() || DEFAULT_STUDIO_BRAND.tagline}
                      </div>
                      <div
                        className="text-[10px] truncate"
                        style={{
                          color: brandDraft.defaultTheme === 'ivory' ? '#515154' : '#a1a1aa'
                        }}
                      >
                        {[
                          `主案：${brandDraft.leadDesigner.trim() || DEFAULT_STUDIO_BRAND.leadDesigner}`,
                          brandDraft.contactPhone.trim() ? `电话：${brandDraft.contactPhone.trim()}` : '',
                          brandDraft.wechatId.trim() ? `微信：${brandDraft.wechatId.trim()}` : ''
                        ]
                          .filter(Boolean)
                          .join(' ｜ ')}
                      </div>
                    </div>
                  </div>
                  {brandDraft.qrCodeDataUrl && (
                    <img
                      src={brandDraft.qrCodeDataUrl}
                      alt="微信二维码"
                      className="w-12 h-12 rounded-md object-contain bg-white p-0.5 shrink-0"
                    />
                  )}
                </div>
              </div>

              <div className="flex items-center justify-between pt-1">
                <button
                  type="button"
                  onClick={handleResetBrand}
                  className="wb-btn-secondary px-3 py-1.5 rounded-lg text-[11px] flex items-center gap-1.5 cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  重置默认品牌
                </button>
                <button
                  type="button"
                  onClick={handleApplyBrandOnly}
                  className="wb-btn-secondary px-3 py-1.5 rounded-lg text-[11px] font-medium flex items-center gap-1.5 cursor-pointer"
                  style={{ color: 'var(--accent-brass)', borderColor: 'var(--accent-brass-border)' }}
                >
                  <Check className="w-3.5 h-3.5" />
                  立即应用白标品牌
                </button>
              </div>
            </div>
          )}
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
