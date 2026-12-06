import React, { useEffect, useRef, useState } from 'react'
import { Server, Check, Sparkles, Loader2, Film, Building2, Upload, RotateCcw, Trash2, QrCode, Image as ImageIcon } from 'lucide-react'
import { useWorkbenchStore } from '../store/useWorkbenchStore'
import { GatewaySettings } from '../types/workbench'
import type { ComfyProbeResult, DraftSealProbeResult, MagpieImageTestResult, SeedanceProbeResult } from '../../../shared/bridgeApi'
import { DEFAULT_STUDIO_BRAND, type StudioBrandProfile } from '../../../shared/sop/studioToolkitTypes'
import { ModalShell } from './shared/ModalShell'

async function resizeImageFileToPngDataUrl(file: File, maxDim = 320, maxBytes = 150 * 1024): Promise<string> {
  const objectUrl = URL.createObjectURL(file)
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image()
      el.onload = () => resolve(el)
      el.onerror = () => reject(new Error('无法解析所选图片文件，请选择有效的 PNG/JPG/WebP 图片'))
      el.src = objectUrl
    })
    const srcW = Math.max(1, img.naturalWidth || img.width), srcH = Math.max(1, img.naturalHeight || img.height)
    let lastDataUrl = ''
    for (const mult of [1, 0.8, 0.65, 0.5, 0.35]) {
      const ratio = Math.min(1, Math.max(64, Math.round(maxDim * mult)) / Math.max(srcW, srcH))
      const dstW = Math.max(1, Math.round(srcW * ratio)), dstH = Math.max(1, Math.round(srcH * ratio))
      const canvas = document.createElement('canvas')
      canvas.width = dstW; canvas.height = dstH
      const ctx = canvas.getContext('2d')
      if (!ctx) throw new Error('浏览器 Canvas 上下文不可用')
      ctx.clearRect(0, 0, dstW, dstH); ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high'
      ctx.drawImage(img, 0, 0, dstW, dstH)
      const pngUrl = canvas.toDataURL('image/png')
      lastDataUrl = pngUrl
      const comma = pngUrl.indexOf(',')
      const approxBytes = comma >= 0 ? Math.ceil(((pngUrl.length - comma - 1) * 3) / 4) : pngUrl.length
      if (approxBytes <= maxBytes) return pngUrl
    }
    return lastDataUrl
  } finally { URL.revokeObjectURL(objectUrl) }
}

const normalizeBrand = (src: StudioBrandProfile): StudioBrandProfile => ({
  studioName: src.studioName.trim() || DEFAULT_STUDIO_BRAND.studioName,
  tagline: src.tagline.trim(),
  leadDesigner: src.leadDesigner.trim() || DEFAULT_STUDIO_BRAND.leadDesigner,
  contactPhone: src.contactPhone.trim(),
  wechatId: src.wechatId.trim(),
  defaultTheme: src.defaultTheme === 'ivory' ? 'ivory' : 'obsidian',
  ...(src.logoDataUrl ? { logoDataUrl: src.logoDataUrl } : {}),
  ...(src.qrCodeDataUrl ? { qrCodeDataUrl: src.qrCodeDataUrl } : {})
})

const GATEWAY_TEXT_FIELDS: Array<{ key: keyof GatewaySettings; label: string; half?: boolean }> = [
  { key: 'gptPoolEndpoint', label: 'Magpie GPT 号池网关地址（OpenAI 兼容）' },
  { key: 'deepseekHarnessEndpoint', label: 'DeepSeek Harness 服务地址' },
  { key: 'blenderMcpEndpoint', label: 'Blender MCP 地址', half: true },
  { key: 'comfyuiEndpoint', label: 'ComfyUI 服务地址', half: true },
  { key: 'jianyingDraftDir', label: '本地剪映草稿目录（JianyingPro Drafts）' }
]

const SEEDANCE_MODELS = [
  ['Seedance_2.5_flash', 'Seedance 2.5 Flash'],
  ['Seedance_2.5', 'Seedance 2.5'],
  ['seedance2.0_fast_vision', 'Seedance 2.0 Fast VIP'],
  ['Seedance_2.0_mini', 'Seedance 2.0 Mini']
] as const

export const SettingsModal: React.FC = () => {
  const {
    settingsOpen, setSettingsOpen, gatewayConfig, updateGatewayConfig,
    brandProfile, updateBrandProfile, resetBrandProfile, pushToast
  } = useWorkbenchStore()
  const [activeTab, setActiveTab] = useState<'gateway' | 'brand'>('gateway')
  const [draft, setDraft] = useState<GatewaySettings>(gatewayConfig)
  const [brandDraft, setBrandDraft] = useState<StudioBrandProfile>(brandProfile)
  const [uploadingKind, setUploadingKind] = useState<'logo' | 'qr' | null>(null)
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
  useEffect(() => { if (settingsOpen) { setDraft(gatewayConfig); setBrandDraft(brandProfile) } }, [settingsOpen, gatewayConfig, brandProfile])

  const handleSave = async () => {
    await updateGatewayConfig({ ...draft, ...(seedanceKeyInput.trim() ? { seedanceApiKey: seedanceKeyInput.trim() } : {}) })
    const normalized = normalizeBrand(brandDraft)
    updateBrandProfile({ ...normalized, logoDataUrl: normalized.logoDataUrl, qrCodeDataUrl: normalized.qrCodeDataUrl })
    setSeedanceKeyInput('')
    pushToast({ kind: 'success', title: '已保存算力配置与工作室白标品牌', detail: `${normalized.studioName} · ${normalized.leadDesigner}` })
    setSettingsOpen(false)
  }

  const handleApplyBrandOnly = () => {
    const normalized = normalizeBrand(brandDraft)
    setBrandDraft(normalized)
    updateBrandProfile({ ...normalized, logoDataUrl: normalized.logoDataUrl, qrCodeDataUrl: normalized.qrCodeDataUrl })
    pushToast({ kind: 'success', title: '工作室白标品牌已生效', detail: `后续导出的 PPTX / Excel / VR / A4 报告与手机问卷将自动落款「${normalized.studioName}」` })
  }

  const handleResetBrand = () => {
    resetBrandProfile(); setBrandDraft({ ...DEFAULT_STUDIO_BRAND })
    pushToast({ kind: 'info', title: '已重置为默认白标品牌', detail: `${DEFAULT_STUDIO_BRAND.studioName} · ${DEFAULT_STUDIO_BRAND.leadDesigner}` })
  }

  const handleBrandImageUpload = async (kind: 'logo' | 'qr', e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]; e.target.value = ''
    if (!file) return
    setUploadingKind(kind)
    try {
      const dataUrl = await resizeImageFileToPngDataUrl(file, 320, 150 * 1024)
      const field = kind === 'logo' ? 'logoDataUrl' : 'qrCodeDataUrl'
      setBrandDraft((prev) => ({ ...prev, [field]: dataUrl })); updateBrandProfile({ [field]: dataUrl })
      pushToast({
        kind: 'success',
        title: kind === 'logo' ? '工作室 Logo 已上传并压缩就绪' : '微信二维码已上传并压缩就绪',
        detail: kind === 'logo' ? '已自动优化至 ≤320×320 PNG，将同步用于所有客户交付物封面与落款' : '将自动嵌入提案封底、A4 报告与手机互动问卷页'
      })
    } catch (err) {
      pushToast({ kind: 'error', title: kind === 'logo' ? '上传工作室 Logo 失败' : '上传微信二维码失败', detail: err instanceof Error ? err.message : String(err) })
    } finally { setUploadingKind(null) }
  }

  const handleClearBrandImage = (kind: 'logo' | 'qr') => {
    const field = kind === 'logo' ? 'logoDataUrl' : 'qrCodeDataUrl'
    setBrandDraft((prev) => { const next = { ...prev }; delete next[field]; return next })
    updateBrandProfile({ [field]: undefined })
    pushToast({ kind: 'info', title: kind === 'logo' ? '已清除工作室 Logo' : '已清除微信二维码' })
  }

  const noBridgeMsg = (what: string) => `浏览器预览模式未连接 Electron 桌面桥接，请在桌面客户端中${what}`
  const handleProbeSeedance = async () => {
    if (!window.workbenchApi?.gateway?.probeSeedance) { setSeedanceResult({ available: false, error: noBridgeMsg('探测小云雀积分') }); return }
    setProbingSeedance(true)
    try {
      const cleaned = seedanceKeyInput.trim()
      if (cleaned) await window.workbenchApi.gateway.saveSeedanceKey(cleaned)
      setSeedanceResult(await window.workbenchApi.gateway.probeSeedance(cleaned || undefined))
    } finally { setProbingSeedance(false) }
  }
  const handleProbeComfy = async () => {
    if (!window.workbenchApi) { setComfyResult({ available: false, endpoint: draft.comfyuiEndpoint, error: noBridgeMsg('探测 ComfyUI') }); return }
    await updateGatewayConfig(draft); setComfyResult(await window.workbenchApi.gateway.probeComfyUI())
  }
  const handleProbeDraftSeal = async () => {
    if (!window.workbenchApi) { setDraftSealResult({ available: false, error: noBridgeMsg('探测 DraftSeal CAD 内核') }); return }
    setDraftSealResult(await window.workbenchApi.workspace.probeDraftSeal())
  }
  const handleTestMagpie = async () => {
    if (!window.workbenchApi) { setMagpieResult({ status: 'failed', error: noBridgeMsg('联调 Magpie 生图') }); return }
    setTestingMagpie(true); setMagpieResult(null)
    try {
      await updateGatewayConfig(draft)
      setMagpieResult(await window.workbenchApi.gateway.testMagpieImage('Minimalist warm walnut living room interior render, natural daylight, 16:9'))
    } catch (err) {
      setMagpieResult({ status: 'failed', error: err instanceof Error ? err.message : String(err) })
    } finally { setTestingMagpie(false) }
  }

  const isIvory = brandDraft.defaultTheme === 'ivory'
  const brandUploadCards = [
    { kind: 'logo' as const, title: '工作室 Logo', icon: <ImageIcon className="w-3.5 h-3.5" style={{ color: 'var(--accent-brass)' }} />, url: brandDraft.logoDataUrl, alt: '工作室 Logo 预览', imgCls: 'p-1', emptyIcon: <Building2 className="w-6 h-6" style={{ color: 'var(--text-muted)' }} />, hint: '建议上传透明底 PNG 或高清徽标，自动压缩至 ≤150KB 本地离线保存。', ref: logoInputRef, uploadLbl: brandDraft.logoDataUrl ? '更换 Logo' : '上传 Logo', clearTitle: '清除工作室 Logo' },
    { kind: 'qr' as const, title: '联系微信二维码', icon: <QrCode className="w-3.5 h-3.5" style={{ color: 'var(--accent-brass)' }} />, url: brandDraft.qrCodeDataUrl, alt: '微信二维码预览', imgCls: 'p-1 bg-white', emptyIcon: <QrCode className="w-6 h-6" style={{ color: 'var(--text-muted)' }} />, hint: '嵌入 PPTX 封底、A4 交付手册与手机端问卷，方便业主扫码直接联系主案。', ref: qrInputRef, uploadLbl: brandDraft.qrCodeDataUrl ? '更换二维码' : '上传二维码', clearTitle: '清除微信二维码' }
  ]

  return (
    <ModalShell
      open={settingsOpen} onClose={() => setSettingsOpen(false)} maxWidthClass="max-w-2xl" heightClass="max-h-[88vh]"
      icon={activeTab === 'gateway' ? <Server className="w-4 h-4" /> : <Building2 className="w-4 h-4" />}
      title="系统设置 · 算力网关与工作室白标品牌"
      footer={
        <div className="w-full flex justify-end gap-2">
          <button onClick={() => setSettingsOpen(false)} className="wb-btn-secondary px-4 py-1.5 rounded-lg text-xs cursor-pointer">取消</button>
          <button onClick={handleSave} className="wb-btn-primary px-4 py-1.5 rounded-lg text-xs flex items-center gap-1 cursor-pointer"><Check className="w-3.5 h-3.5" /> 保存配置</button>
        </div>
      }
    >
      <div className="px-6 py-2.5 flex items-center gap-2 shrink-0" style={{ background: 'var(--bg-base)', borderBottom: '1px solid var(--border-default)' }}>
        {([['gateway', '算力网关与本地桥接', Server], ['brand', '工作室白标品牌（White-Label）', Building2]] as const).map(([tab, label, Icon]) => (
          <button key={tab} type="button" onClick={() => setActiveTab(tab)} className={`px-3 py-1.5 rounded-[9px] text-[11.5px] font-medium flex items-center gap-1.5 cursor-pointer ${activeTab === tab ? 'wb-btn-primary' : 'wb-btn-secondary'}`}>
            <Icon className="w-3.5 h-3.5" /><span>{label}</span>
          </button>
        ))}
      </div>

      <div className="p-6 space-y-4 text-xs flex-1 overflow-y-auto">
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
                <select value={draft.mode} onChange={(e) => setDraft({ ...draft, mode: e.target.value as 'mock' | 'live' })} className="apple-input w-full rounded-lg px-3 py-2">
                  <option value="mock">Mock 演练模式（离线免 Key）</option>
                  <option value="live">Live 真实网关模式</option>
                </select>
              </label>
              <label className="space-y-1.5">
                <span style={{ color: 'var(--text-secondary)' }}>DeepSeek Harness 模型</span>
                <input value={draft.deepseekModel} onChange={(e) => setDraft({ ...draft, deepseekModel: e.target.value })} className="apple-input w-full rounded-lg px-3 py-2" />
              </label>
              {GATEWAY_TEXT_FIELDS.map((f) => (
                <label key={f.key} className={`space-y-1.5 ${f.half ? '' : 'col-span-2'}`}>
                  <span style={{ color: 'var(--text-secondary)' }}>{f.label}</span>
                  <input value={String(draft[f.key] ?? '')} onChange={(e) => setDraft({ ...draft, [f.key]: e.target.value })} className="apple-input w-full rounded-lg px-3 py-2 font-mono" />
                </label>
              ))}
            </div>

            <div className="rounded-xl p-3.5 space-y-2.5" style={{ background: 'var(--bg-base)', border: '1px solid var(--accent-brass-border)' }}>
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 font-medium">
                  <Film className="w-3.5 h-3.5" style={{ color: 'var(--accent-brass)' }} /><span>小云雀 Seedance 首尾帧漫游视频算力</span>
                  {gatewayConfig.seedanceHasKey && <span className="text-[10px] px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-500 font-normal">本机已配置 Key</span>}
                </div>
                <button type="button" onClick={handleProbeSeedance} disabled={probingSeedance} className="wb-btn-primary px-3 py-1 rounded-lg disabled:opacity-50 text-[11px] flex items-center gap-1 cursor-pointer">
                  {probingSeedance ? <Loader2 className="w-3 h-3 animate-spin" /> : <Sparkles className="w-3 h-3" />}{probingSeedance ? '探测中...' : '探测小云雀 & 查积分'}
                </button>
              </div>
              <div className="grid grid-cols-12 gap-2">
                <input type="password" value={seedanceKeyInput} onChange={(e) => setSeedanceKeyInput(e.target.value)} placeholder={gatewayConfig.seedanceHasKey ? '已安全保存本机 Access Key（留空保持不变，输入新 Key 覆盖）' : '输入小云雀 Access Key（ak-...，仅存本机私有文件）'} className="apple-input col-span-7 rounded-lg px-2.5 py-1.5 font-mono text-[11px]" />
                <select value={draft.seedanceModel || 'Seedance_2.5_flash'} onChange={(e) => setDraft({ ...draft, seedanceModel: e.target.value })} className="apple-input col-span-3 rounded-lg px-2 py-1.5 text-[11px]">
                  {SEEDANCE_MODELS.map(([val, lbl]) => <option key={val} value={val}>{lbl}</option>)}
                </select>
                <select value={draft.seedanceResolution || '720p'} onChange={(e) => setDraft({ ...draft, seedanceResolution: e.target.value as '480p' | '720p' | '1080p' })} className="apple-input col-span-2 rounded-lg px-2 py-1.5 text-[11px]">
                  {(['480p', '720p', '1080p'] as const).map((r) => <option key={r} value={r}>{r}</option>)}
                </select>
              </div>
              {seedanceResult && (seedanceResult.available && seedanceResult.loggedIn
                ? <div className="text-emerald-500 text-[11px]">在线 · {seedanceResult.spaceName} · 剩余 {seedanceResult.creditBalance ?? '--'} 积分 · 可用视频模型 {seedanceResult.models.length} 个</div>
                : <div className="text-amber-500 text-[11px]">{seedanceResult.available ? '未登录或 Key 无效，请填写有效的 ak- Access Key' : seedanceResult.error}</div>)}
            </div>

            <div className="rounded-xl p-3.5 space-y-2.5" style={{ background: 'var(--bg-base)', border: '1px solid var(--border-default)' }}>
              <div className="flex items-center justify-between">
                <span className="font-medium">Magpie 本地 GPT 号池生图联调</span>
                <button type="button" onClick={handleTestMagpie} disabled={testingMagpie} className="wb-btn-primary px-3 py-1 rounded-lg disabled:opacity-50 text-[11px] flex items-center gap-1 cursor-pointer">
                  {testingMagpie ? <Loader2 className="w-3 h-3 animate-spin" /> : <Sparkles className="w-3 h-3" />}{testingMagpie ? '调用中...' : '测试 Magpie 生图'}
                </button>
              </div>
              {magpieResult?.status === 'succeeded' && (
                <div className="flex items-center gap-2.5 text-emerald-500">
                  <img src={magpieResult.image.url} alt="Magpie 测试图" className="w-20 h-12 object-cover rounded-lg" style={{ border: '1px solid var(--border-default)' }} />
                  <span>生图成功：{magpieResult.image.title}</span>
                </div>
              )}
              {magpieResult?.status === 'failed' && <div className="text-rose-500 text-[11px]">测试返回：{magpieResult.error}</div>}

              <div className="pt-2.5 flex items-center justify-between" style={{ borderTop: '1px solid var(--border-subtle)' }}>
                <span className="font-medium">云端 / 本地 ComfyUI 算力探测</span>
                <button type="button" onClick={handleProbeComfy} className="wb-btn-secondary px-3 py-1 rounded-lg text-[11px] cursor-pointer">探测 ComfyUI</button>
              </div>
              {comfyResult && (comfyResult.available ? <div className="text-emerald-500 text-[11px]">在线 · v{comfyResult.version} · GPU: {comfyResult.deviceName}</div> : <div className="text-amber-500 text-[11px]">离线：{comfyResult.error}</div>)}

              <div className="pt-2.5 flex items-center justify-between" style={{ borderTop: '1px solid var(--border-subtle)' }}>
                <span className="font-medium">DraftSeal 离线国标 CAD 制图内核</span>
                <button type="button" onClick={handleProbeDraftSeal} className="wb-btn-secondary px-3 py-1 rounded-lg text-[11px] cursor-pointer" style={{ color: 'var(--accent-brass)' }}>探测 DraftSeal</button>
              </div>
              {draftSealResult && (draftSealResult.available ? <div className="text-emerald-500 text-[11px]">就绪 · DraftSeal v{draftSealResult.version} · ezdxf {draftSealResult.ezdxfVersion} ({draftSealResult.transport})</div> : <div className="text-amber-500 text-[11px]">未就绪：{draftSealResult.error}</div>)}
            </div>
          </>
        ) : (
          <div className="space-y-4">
            <div className="rounded-xl px-3.5 py-2.5 text-[11px] leading-relaxed" style={{ background: 'var(--accent-brass-soft)', border: '1px solid var(--accent-brass-border)' }}>
              配置后，本工作台导出的 <strong>PPTX 提案、6 表 Excel 报价单、720° VR 看房展厅、A4 可打印 SOP 报告、业主手机问卷与情绪板</strong> 将自动切换为贵工作室的白标抬头、设计师署名、Logo 与微信二维码。
            </div>

            <div className="grid grid-cols-2 gap-3.5">
              {([['studioName', '工作室 / 设计事务所名称', '如：造境设计事务所'], ['leadDesigner', '主案设计师姓名', '如：林致远 · 主案设计总监']] as const).map(([k, lbl, ph]) => (
                <label key={k} className="space-y-1.5">
                  <span style={{ color: 'var(--text-secondary)' }}>{lbl}</span>
                  <input value={brandDraft[k]} onChange={(e) => setBrandDraft({ ...brandDraft, [k]: e.target.value })} placeholder={ph} className="apple-input w-full rounded-lg px-3 py-2" />
                </label>
              ))}
              <label className="col-span-2 space-y-1.5">
                <span style={{ color: 'var(--text-secondary)' }}>品牌副标题 / Slogan</span>
                <input value={brandDraft.tagline} onChange={(e) => setBrandDraft({ ...brandDraft, tagline: e.target.value })} placeholder="QUIET IS NOT EMPTY · 全案空间设计与落地交付" className="apple-input w-full rounded-lg px-3 py-2" />
              </label>
            </div>

            <div className="grid grid-cols-3 gap-3.5">
              {([['contactPhone', '联系电话', '138-0000-0000'], ['wechatId', '微信号', 'studio_wechat']] as const).map(([k, lbl, ph]) => (
                <label key={k} className="space-y-1.5">
                  <span style={{ color: 'var(--text-secondary)' }}>{lbl}</span>
                  <input value={brandDraft[k]} onChange={(e) => setBrandDraft({ ...brandDraft, [k]: e.target.value })} placeholder={ph} className="apple-input w-full rounded-lg px-3 py-2 font-mono" />
                </label>
              ))}
              <label className="space-y-1.5">
                <span style={{ color: 'var(--text-secondary)' }}>默认汇报交付皮肤</span>
                <select value={brandDraft.defaultTheme} onChange={(e) => setBrandDraft({ ...brandDraft, defaultTheme: e.target.value === 'ivory' ? 'ivory' : 'obsidian' })} className="apple-input w-full rounded-lg px-3 py-2">
                  <option value="obsidian">黑曜石 Obsidian</option><option value="ivory">象牙白 Ivory</option>
                </select>
              </label>
            </div>

            <div className="grid grid-cols-2 gap-3.5">
              {brandUploadCards.map((c) => {
                const busy = uploadingKind === c.kind
                return (
                  <div key={c.kind} className="rounded-xl p-3.5 space-y-2.5" style={{ background: 'var(--bg-base)', border: '1px solid var(--border-default)' }}>
                    <div className="flex items-center justify-between"><span className="font-medium flex items-center gap-1.5">{c.icon}{c.title}</span><span className="text-[10px]" style={{ color: 'var(--text-muted)' }}>≤320×320 PNG</span></div>
                    <div className="flex items-center gap-3">
                      <div className="w-16 h-16 rounded-xl flex items-center justify-center overflow-hidden shrink-0" style={{ background: 'var(--bg-surface)', border: '1px dashed var(--border-default)' }}>
                        {c.url ? <img src={c.url} alt={c.alt} className={`w-full h-full object-contain ${c.imgCls}`} /> : c.emptyIcon}
                      </div>
                      <div className="flex-1 min-w-0 space-y-2">
                        <div className="text-[10.5px] leading-snug" style={{ color: 'var(--text-muted)' }}>{c.hint}</div>
                        <div className="flex items-center gap-1.5">
                          <input ref={c.ref} type="file" accept="image/png,image/jpeg,image/webp" onChange={(e) => handleBrandImageUpload(c.kind, e)} className="hidden" />
                          <button type="button" onClick={() => c.ref.current?.click()} disabled={busy} className="wb-btn-secondary px-2.5 py-1 rounded-lg text-[11px] flex items-center gap-1 cursor-pointer disabled:opacity-50">
                            {busy ? <Loader2 className="w-3 h-3 animate-spin" /> : <Upload className="w-3 h-3" />}{busy ? '压缩中...' : c.uploadLbl}
                          </button>
                          {c.url && <button type="button" onClick={() => handleClearBrandImage(c.kind)} className="wb-btn-secondary px-2 py-1 rounded-lg text-[11px] text-rose-500 flex items-center gap-1 cursor-pointer" title={c.clearTitle}><Trash2 className="w-3 h-3" />清除</button>}
                        </div>
                      </div>
                    </div>
                  </div>
                )
              })}
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="font-medium" style={{ color: 'var(--text-secondary)' }}>白标落款实时预览（PPTX / Excel / VR / A4 报告 / 手机问卷）</span>
                <span className="text-[10px]" style={{ color: 'var(--text-muted)' }}>皮肤：{isIvory ? '象牙白 Ivory' : '黑曜石 Obsidian'}</span>
              </div>
              <div className="rounded-xl px-4 py-3.5 flex items-center justify-between gap-4" style={isIvory ? { background: '#faf8f4', border: '1px solid rgba(154,115,64,0.35)', color: '#1d1d1f' } : { background: '#111216', border: '1px solid rgba(212,180,131,0.4)', color: '#f5f5f7' }}>
                <div className="flex items-center gap-3 min-w-0">
                  {brandDraft.logoDataUrl ? (
                    <img src={brandDraft.logoDataUrl} alt="品牌落款 Logo" className="w-11 h-11 rounded-lg object-contain shrink-0 p-1" style={{ background: isIvory ? 'rgba(154,115,64,0.1)' : 'rgba(212,180,131,0.14)' }} />
                  ) : (
                    <div className="w-11 h-11 rounded-lg flex items-center justify-center text-sm font-semibold shrink-0" style={{ background: isIvory ? 'rgba(154,115,64,0.15)' : 'rgba(212,180,131,0.18)', color: isIvory ? '#8c6635' : '#d4b483' }}>
                      {(brandDraft.studioName.trim() || DEFAULT_STUDIO_BRAND.studioName).slice(0, 2)}
                    </div>
                  )}
                  <div className="min-w-0 space-y-0.5">
                    <div className="text-[13px] font-semibold tracking-tight truncate">{brandDraft.studioName.trim() || DEFAULT_STUDIO_BRAND.studioName}</div>
                    <div className="text-[10px] tracking-wide truncate" style={{ color: isIvory ? '#8c6635' : '#d4b483' }}>{brandDraft.tagline.trim() || DEFAULT_STUDIO_BRAND.tagline}</div>
                    <div className="text-[10px] truncate" style={{ color: isIvory ? '#515154' : '#a1a1aa' }}>
                      {[`主案：${brandDraft.leadDesigner.trim() || DEFAULT_STUDIO_BRAND.leadDesigner}`, brandDraft.contactPhone.trim() ? `电话：${brandDraft.contactPhone.trim()}` : '', brandDraft.wechatId.trim() ? `微信：${brandDraft.wechatId.trim()}` : ''].filter(Boolean).join(' ｜ ')}
                    </div>
                  </div>
                </div>
                {brandDraft.qrCodeDataUrl && <img src={brandDraft.qrCodeDataUrl} alt="微信二维码" className="w-12 h-12 rounded-md object-contain bg-white p-0.5 shrink-0" />}
              </div>
            </div>

            <div className="flex items-center justify-between pt-1">
              <button type="button" onClick={handleResetBrand} className="wb-btn-secondary px-3 py-1.5 rounded-lg text-[11px] flex items-center gap-1.5 cursor-pointer"><RotateCcw className="w-3.5 h-3.5" />重置默认品牌</button>
              <button type="button" onClick={handleApplyBrandOnly} className="wb-btn-secondary px-3 py-1.5 rounded-lg text-[11px] font-medium flex items-center gap-1.5 cursor-pointer" style={{ color: 'var(--accent-brass)', borderColor: 'var(--accent-brass-border)' }}><Check className="w-3.5 h-3.5" />立即应用白标品牌</button>
            </div>
          </div>
        )}
      </div>
    </ModalShell>
  )
}
