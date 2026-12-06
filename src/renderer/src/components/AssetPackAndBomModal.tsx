import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Package, Palette, ClipboardList, Check, Copy, HardDrive, Lamp, Paintbrush, Search, Globe, Sparkles, Loader2, ExternalLink, Columns2, BookmarkPlus, SwatchBook } from 'lucide-react'
import { CC0_PBR_MATERIALS, OFFLINE_ASSET_PACKS, type MaterialCategory } from '../../../shared/assets/pbrMaterialCatalog'
import { FIXTURE_STYLE_CATALOG, type FixtureCategory } from '../../../shared/assets/fixtureStyleCatalog'
import { RAL_ARCHITECTURAL_COLORS, type RalColorGroup } from '../../../shared/assets/ralColorCatalog'
import type { InspirationGalleryItem, InspirationRoomCategory, OpenAssetItem, OpenAssetSource } from '../../../shared/bridgeApi'
import { useWorkbenchStore } from '../store/useWorkbenchStore'
import { ModalShell } from './shared/ModalShell'
import { copyTextToClipboard } from '../utils/uiHelpers'

export type AssetHubTab = 'inspiration' | 'cloud' | 'pbr' | 'fixtures' | 'ral' | 'packs' | 'bom'
interface Props { open: boolean; initialTab?: AssetHubTab; onClose: () => void }

const CATEGORIES: Array<'全部' | MaterialCategory> = ['全部', '木饰面与地板', '石材与岩板', '墙面与微水泥', '布艺与皮革', '金属与玻璃', '定制柜体与门板', '庭院户外']
const FIXTURE_CATS: Array<'全部' | FixtureCategory> = ['全部', '吊灯与主灯', '落地灯与壁灯', '家具与软装', '门窗与商业改造']
const RAL_GROUPS: Array<'全部' | RalColorGroup> = ['全部', '白与暖奶油', '高级灰与炭黑', '原木咖与陶土', '森绿与静谧蓝', '点缀与金属漆']
const ROOM_CATS: InspirationRoomCategory[] = ['全部', '客餐厅', '卧室主套', '书房与儿童房', '挑空影音与娱乐', '厨房与主卫', '室外庭院']
const CLOUD_QUICK_CHIPS: Array<[string, string, OpenAssetSource]> = [
  ['🪵 木地板', '木地板', 'all'], ['🪨 大理石奢石', '大理石', 'ambientcg'], ['🏛 洞石岩板', '洞石', 'ambientcg'],
  ['🧱 微水泥混凝土', '微水泥', 'all'], ['🔲 水磨石瓷砖', '水磨石', 'ambientcg'], ['💡 吊灯灯具', '吊灯', 'polyhaven-models'],
  ['🛋 沙发单椅', '沙发', 'polyhaven-models'], ['🪵 餐桌边柜', '餐桌', 'polyhaven-models'], ['🧶 地毯布艺', '地毯', 'ambientcg'],
  ['✨ 金属黄铜', '黄铜', 'ambientcg'], ['🌅 夜景/室内HDRI', '室内', 'polyhaven-hdris']
]
const CLOUD_SOURCES: Array<[OpenAssetSource, string]> = [
  ['all', '全部开源源 (3,400+)'], ['ambientcg', 'ambientCG 建筑材质 (2,047)'], ['polyhaven-textures', 'Poly Haven 材质 (874)'],
  ['polyhaven-models', 'Poly Haven 吊灯/家具模型 (522)'], ['polyhaven-hdris', 'Poly Haven 实景 HDRI (1,000)']
]
const cardStyle: React.CSSProperties = { background: 'var(--bg-base)', border: '1px solid var(--border-default)' }

function FilterPills<T extends string>({ items, active, onSelect }: { items: readonly T[]; active: T; onSelect: (v: T) => void }) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {items.map((c) => (
        <button key={c} onClick={() => onSelect(c)} className={`px-2.5 py-1 rounded-full text-[11px] cursor-pointer ${active === c ? 'wb-btn-primary' : 'wb-btn-secondary'}`}>{c}</button>
      ))}
    </div>
  )
}

const EmptyCatalog: React.FC<{ title: string; subtitle: string; actionLabel?: string; onAction?: () => void }> = ({ title, subtitle, actionLabel, onAction }) => (
  <div className="py-14 px-6 rounded-xl text-center space-y-2" style={{ background: 'var(--bg-base)', border: '1px dashed var(--border-default)', color: 'var(--text-muted)' }}>
    <div className="text-[12.5px] font-medium" style={{ color: 'var(--text-primary)' }}>{title}</div>
    <div className="text-[11px]">{subtitle}</div>
    {actionLabel && onAction && <button onClick={onAction} className="wb-btn-secondary mt-1 px-3 py-1 rounded-lg text-[11px] cursor-pointer">{actionLabel}</button>}
  </div>
)

export const AssetPackAndBomModal: React.FC<Props> = ({ open, initialTab, onClose }) => {
  const { sendCodePrompt, openInpaintStudio, openCompareLightbox, setActiveStyleBibleId, setMoodboardModalOpen, assets, pushToast } = useWorkbenchStore()

  const [tab, setTab] = useState<AssetHubTab>(initialTab || 'inspiration')
  const [cat, setCat] = useState<'全部' | MaterialCategory>('全部')
  const [fixtureCat, setFixtureCat] = useState<'全部' | FixtureCategory>('全部')
  const [ralGroup, setRalGroup] = useState<'全部' | RalColorGroup>('全部')
  const [roomCat, setRoomCat] = useState<InspirationRoomCategory>('全部')
  const [search, setSearch] = useState('')
  const [copiedId, setCopiedId] = useState<string | null>(null)

  const [inspirations, setInspirations] = useState<InspirationGalleryItem[]>([])
  const [loadingInsp, setLoadingInsp] = useState(false)
  const [showSaveDrawer, setShowSaveDrawer] = useState(false)
  const [saveForm, setSaveForm] = useState({
    url: '', title: '', room: '客餐厅' as Exclude<InspirationRoomCategory, '全部'>,
    style: '意式轻奢', floor: '人字拼暖橡木地板', marble: '黑白根天然大理石', lighting: '极简双环吊灯'
  })
  const [savingInsp, setSavingInsp] = useState(false)
  const [saveInspError, setSaveInspError] = useState<string | null>(null)

  const [cloudQuery, setCloudQuery] = useState('大理石')
  const [cloudSource, setCloudSource] = useState<OpenAssetSource>('all')
  const [cloudItems, setCloudItems] = useState<OpenAssetItem[]>([])
  const [cloudTotal, setCloudTotal] = useState(0)
  const [cloudTranslated, setCloudTranslated] = useState('')
  const [cloudLoading, setCloudLoading] = useState(false)
  const [cloudError, setCloudError] = useState<string | null>(null)
  const [resolvingId, setResolvingId] = useState<string | null>(null)

  // P0-10 离线/单次拉取门控：关闭弹窗后重置，防止离线场景反复自动重拉
  const hasFetchedCloudRef = useRef(false)
  const hasFetchedInspRef = useRef(false)
  const cloudMetaRef = useRef({ cloudQuery, cloudSource, cloudLen: cloudItems.length, inspLen: inspirations.length })
  cloudMetaRef.current = { cloudQuery, cloudSource, cloudLen: cloudItems.length, inspLen: inspirations.length }

  const projectImageAssets = useMemo(
    () => assets.filter((a) => Boolean(a.previewUrl) && (/\.(png|jpe?g|webp)$/i.test(a.name) || a.category === 'renders')),
    [assets]
  )

  useEffect(() => {
    if (projectImageAssets.length === 0) { setSaveForm((f) => ({ ...f, url: '' })); return }
    if (!saveForm.url || !projectImageAssets.some((a) => a.previewUrl === saveForm.url)) {
      const first = projectImageAssets[0]
      if (first?.previewUrl) setSaveForm((f) => ({ ...f, url: first.previewUrl!, title: f.title || first.name.replace(/\.[^.]+$/, '') }))
    }
  }, [projectImageAssets, saveForm.url])

  useEffect(() => { if (open && initialTab) { setTab(initialTab); setSearch('') } }, [open, initialTab])

  const loadInspirations = useCallback(async () => {
    if (!window.workbenchApi?.workspace?.listInspirationGallery) return
    setLoadingInsp(true)
    try { setInspirations(await window.workbenchApi.workspace.listInspirationGallery()) } catch { /* ignore */ } finally { setLoadingInsp(false) }
  }, [])

  const runCloudSearch = useCallback(async (qStr: string, src: OpenAssetSource) => {
    if (!window.workbenchApi?.workspace?.searchOpenAssetLibrary) return
    setCloudLoading(true); setCloudError(null)
    try {
      const res = await window.workbenchApi.workspace.searchOpenAssetLibrary({ query: qStr, source: src, limit: 24 })
      setCloudItems(res.items); setCloudTotal(res.totalMatched); setCloudTranslated(res.translatedQuery)
      if (res.errors?.length && res.items.length === 0) setCloudError(res.errors.join('；'))
    } catch (err) { setCloudError(err instanceof Error ? err.message : String(err)) } finally { setCloudLoading(false) }
  }, [])

  useEffect(() => {
    if (!open) { hasFetchedCloudRef.current = false; hasFetchedInspRef.current = false; setSaveInspError(null); return }
    if (tab === 'inspiration' && !hasFetchedInspRef.current) {
      hasFetchedInspRef.current = true
      if (cloudMetaRef.current.inspLen === 0) loadInspirations()
    }
    if (tab === 'cloud' && !hasFetchedCloudRef.current) {
      hasFetchedCloudRef.current = true
      if (cloudMetaRef.current.cloudLen === 0) runCloudSearch(cloudMetaRef.current.cloudQuery, cloudMetaRef.current.cloudSource)
    }
  }, [open, tab, loadInspirations, runCloudSearch])

  const q = search.trim().toLowerCase()
  const matchesQ = (fields: string[]) => !q || fields.some((f) => f.toLowerCase().includes(q))
  const visibleInspirations = useMemo(() => inspirations.filter((it) => (roomCat === '全部' || it.roomCategory === roomCat) && matchesQ([it.title, it.styleLabel, it.flooringTag, it.marbleWallTag, it.lightingTag, it.summary])), [inspirations, roomCat, q])
  const visibleMats = useMemo(() => CC0_PBR_MATERIALS.filter((m) => (cat === '全部' || m.category === cat) && matchesQ([m.nameZh, m.nameEn])), [cat, q])
  const visibleFixtures = useMemo(() => FIXTURE_STYLE_CATALOG.filter((f) => (fixtureCat === '全部' || f.category === fixtureCat) && matchesQ([f.nameZh, f.nameEn, f.tag, f.summary])), [fixtureCat, q])
  const visibleRal = useMemo(() => RAL_ARCHITECTURAL_COLORS.filter((r) => (ralGroup === '全部' || r.group === ralGroup) && matchesQ([r.code, r.nameZh, r.nameEn, r.usage])), [ralGroup, q])

  if (!open) return null

  const copyPrompt = (id: string, text: string) => { void copyTextToClipboard(text); setCopiedId(id); setTimeout(() => setCopiedId(null), 1800) }
  const renderCopyBtn = (id: string, text: string, idleLabel: string, compact = false) => (
    <button onClick={() => copyPrompt(id, text)} className={`wb-btn-secondary py-1 rounded-md ${compact ? 'text-[9.5px]' : 'text-[10px]'} flex items-center justify-center gap-1 cursor-pointer`} style={{ color: 'var(--accent-brass)' }}>
      {copiedId === id ? <Check className={compact ? 'w-2.5 h-2.5' : 'w-3 h-3'} /> : <Copy className={compact ? 'w-2.5 h-2.5' : 'w-3 h-3'} />}
      {copiedId === id ? '已复制' : idleLabel}
    </button>
  )

  const handleUseCloudAssetForInpaint = async (item: OpenAssetItem) => {
    setResolvingId(item.id)
    try {
      const dataUrl = window.workbenchApi?.workspace?.resolveOpenAssetImage ? await window.workbenchApi.workspace.resolveOpenAssetImage(item.highResPreviewUrl) : item.highResPreviewUrl
      const isMat = item.source === 'ambientcg' || item.kind === 'material'
      onClose()
      openInpaintStudio({
        initialRefItemUrl: dataUrl, initialRefItemName: `${item.title} (${item.source})`,
        initialTaskMode: isMat ? 'material-swap' : 'fixture-swap', initialBlendMode: isMat ? 'strict-lock' : 'light-blend',
        initialPrompt: item.kind === 'model'
          ? `将涂抹区域的灯具/家具替换为参考图中的「${item.title}」（${item.promptSnippet}），自然匹配透视尺度与室内灯光。`
          : `仅将涂抹区域的表面材质替换为参考图中的「${item.title}」（${item.promptSnippet}），严格保持周围结构与家具不变。`
      })
    } catch (err) { setCloudError(err instanceof Error ? err.message : '加载云端参考图失败') } finally { setResolvingId(null) }
  }

  const handleSaveCustomInspiration = async () => {
    if (!saveForm.url || !saveForm.title.trim()) return
    if (!window.workbenchApi?.workspace?.saveToInspirationGallery) { setSaveInspError('当前未连接桌面端工作区接口，无法保存至团队灵感库。'); return }
    setSavingInsp(true); setSaveInspError(null)
    try {
      const added = await window.workbenchApi.workspace.saveToInspirationGallery({
        title: saveForm.title.trim(), roomCategory: saveForm.room, styleLabel: saveForm.style.trim() || '定制风格',
        flooringTag: saveForm.floor.trim(), marbleWallTag: saveForm.marble.trim(), lightingTag: saveForm.lighting.trim(), imageSourceUrl: saveForm.url
      })
      setInspirations((prev) => [added, ...prev]); setShowSaveDrawer(false); setSaveForm((f) => ({ ...f, title: '' }))
      pushToast({ kind: 'success', title: `已收藏至团队灵感库「${added.title}」`, detail: `${added.roomCategory} · ${added.styleLabel}` })
    } catch (err) { setSaveInspError(err instanceof Error ? err.message : '保存成片至灵感库失败，请重试。') } finally { setSavingInsp(false) }
  }

  const tabs: Array<[AssetHubTab, string, React.ReactNode]> = [
    ['inspiration', `成片灵感库 (${inspirations.length})`, <Sparkles key="i" className="w-3.5 h-3.5" />],
    ['cloud', '云端 CC0 实拍库 (3,000+)', <Globe key="c" className="w-3.5 h-3.5" />],
    ['pbr', `本地 CMF (${CC0_PBR_MATERIALS.length})`, <Palette key="p" className="w-3.5 h-3.5" />],
    ['fixtures', `灯具家具 (${FIXTURE_STYLE_CATALOG.length})`, <Lamp key="f" className="w-3.5 h-3.5" />],
    ['ral', `RAL色卡 (${RAL_ARCHITECTURAL_COLORS.length})`, <SwatchBook key="r" className="w-3.5 h-3.5" />],
    ['packs', '离线包', <HardDrive key="k" className="w-3.5 h-3.5" />],
    ['bom', '12区 BOM', <ClipboardList key="b" className="w-3.5 h-3.5" />]
  ]

  return (
    <ModalShell
      open={open} onClose={onClose} maxWidthClass="max-w-[1160px]" heightClass="h-[88vh]" icon={<Package className="w-4 h-4" />}
      title="全能设计素材中心 · 成片灵感 / 云端 CC0 实拍库 (3,000+) / 材质灯具 / RAL 色卡 / BOM"
      subtitle="直连 ambientCG (2,047) & Poly Haven (2,396) 零版权开源接口 · 支持一键做同款与实拍图局部替换"
      headerExtra={
        <button type="button" onClick={() => { onClose(); setMoodboardModalOpen(true) }} className="wb-btn-primary px-3 py-1.5 rounded-[9px] text-[11.5px] font-semibold flex items-center gap-1.5 cursor-pointer shrink-0" title="打开空间物料情绪板工坊，拼装主视觉 + CMF 材质卡 + RAL 色卡并导出 1080P 大图">
          <Sparkles className="w-3.5 h-3.5 shrink-0" /><span>✦ 拼空间物料情绪板</span>
        </button>
      }
    >
      <div className="px-5 py-2.5 flex flex-wrap items-center justify-between gap-2 shrink-0" style={{ background: 'var(--bg-base)', borderBottom: '1px solid var(--border-default)' }}>
        <div className="flex items-center gap-1.5 flex-wrap">
          {tabs.map(([id, label, icon]) => (
            <button key={id} onClick={() => { setTab(id); setSearch('') }} className={`px-2.5 py-1.5 rounded-lg text-[11.5px] flex items-center gap-1.5 cursor-pointer ${tab === id ? 'wb-btn-primary' : 'wb-btn-secondary'}`}>{icon}{label}</button>
          ))}
        </div>
        {tab !== 'cloud' && tab !== 'packs' && tab !== 'bom' && (
          <div className="apple-input flex items-center gap-1.5 rounded-lg px-2.5 py-1 w-[210px]">
            <Search className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--text-muted)' }} />
            <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder={tab === 'inspiration' ? '搜空间/地板/大理石/吊灯...' : tab === 'ral' ? '搜色号如 RAL 7016 / 奶油白...' : '搜索名称...'} className="flex-1 bg-transparent text-[11px] outline-none" style={{ color: 'var(--text-primary)' }} />
          </div>
        )}
      </div>

      <div className="flex-1 overflow-y-auto p-5">
        {tab === 'inspiration' && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <FilterPills items={ROOM_CATS} active={roomCat} onSelect={setRoomCat} />
              {projectImageAssets.length > 0 && (
                <button
                  onClick={() => {
                    setShowSaveDrawer((v) => !v)
                    if (!saveForm.url && projectImageAssets[0]?.previewUrl) {
                      setSaveForm((f) => ({ ...f, url: projectImageAssets[0].previewUrl!, title: projectImageAssets[0].name.replace(/\.[^.]+$/, '') }))
                    }
                  }}
                  className="wb-btn-secondary px-3 py-1.5 rounded-lg text-[11px] flex items-center gap-1.5 cursor-pointer" style={{ color: 'var(--accent-brass)' }}
                >
                  <BookmarkPlus className="w-3.5 h-3.5" />收藏当前项目成片入团队库
                </button>
              )}
            </div>

            {showSaveDrawer && (
              <div className="rounded-xl p-3.5 grid grid-cols-12 gap-3 items-end" style={{ background: 'var(--bg-base)', border: '1px solid var(--accent-brass-border)' }}>
                <div className="col-span-3 space-y-1">
                  <div className="text-[10px]" style={{ color: 'var(--text-muted)' }}>选择项目成片</div>
                  <select value={saveForm.url} onChange={(e) => setSaveForm((f) => ({ ...f, url: e.target.value }))} className="apple-input w-full rounded-lg px-2 py-1.5 text-[11px]">
                    {projectImageAssets.map((a) => <option key={a.id} value={a.previewUrl}>{a.name}</option>)}
                  </select>
                </div>
                <div className="col-span-3 space-y-1">
                  <div className="text-[10px]" style={{ color: 'var(--text-muted)' }}>方案标题</div>
                  <input value={saveForm.title} onChange={(e) => setSaveForm((f) => ({ ...f, title: e.target.value }))} placeholder="如：法式中古客厅鱼骨拼" className="apple-input w-full rounded-lg px-2 py-1.5 text-[11px]" />
                </div>
                <div className="col-span-2 space-y-1">
                  <div className="text-[10px]" style={{ color: 'var(--text-muted)' }}>空间分类</div>
                  <select value={saveForm.room} onChange={(e) => setSaveForm((f) => ({ ...f, room: e.target.value as Exclude<InspirationRoomCategory, '全部'> }))} className="apple-input w-full rounded-lg px-2 py-1.5 text-[11px]">
                    {ROOM_CATS.filter((r) => r !== '全部').map((r) => <option key={r} value={r}>{r}</option>)}
                  </select>
                </div>
                <div className="col-span-2 space-y-1">
                  <div className="text-[10px]" style={{ color: 'var(--text-muted)' }}>风格 / 地板 / 石材</div>
                  <input value={saveForm.style} onChange={(e) => setSaveForm((f) => ({ ...f, style: e.target.value }))} placeholder="如：法式中古" className="apple-input w-full rounded-lg px-2 py-1.5 text-[11px]" />
                </div>
                <div className="col-span-2 flex gap-1.5">
                  <button onClick={handleSaveCustomInspiration} disabled={savingInsp || !saveForm.title.trim()} className="wb-btn-primary flex-1 py-1.5 rounded-lg text-[11px] font-semibold cursor-pointer disabled:opacity-50">{savingInsp ? '保存中...' : '确认入库'}</button>
                </div>
                {([['地板标签', 'floor'], ['大理石 / 墙面标签', 'marble'], ['吊灯 / 灯光标签', 'lighting']] as const).map(([label, key]) => (
                  <div key={key} className="col-span-4 space-y-1">
                    <div className="text-[10px]" style={{ color: 'var(--text-muted)' }}>{label}</div>
                    <input value={saveForm[key]} onChange={(e) => setSaveForm((f) => ({ ...f, [key]: e.target.value }))} className="apple-input w-full rounded-lg px-2 py-1 text-[10.5px]" />
                  </div>
                ))}
                {saveInspError && <div className="col-span-12 rounded-lg px-3 py-2 text-[11px] bg-red-500/15 border border-red-500/35 text-red-400">{saveInspError}</div>}
              </div>
            )}

            {loadingInsp ? (
              <div className="py-16 flex items-center justify-center gap-2 text-xs" style={{ color: 'var(--text-muted)' }}><Loader2 className="w-4 h-4 animate-spin" /> 正在载入成片方案灵感库...</div>
            ) : visibleInspirations.length === 0 ? (
              <EmptyCatalog
                title="未找到匹配的成片方案灵感"
                subtitle={search.trim() || roomCat !== '全部' ? '请尝试切换空间分类或清空搜索词。' : '当前暂无本地灵感案例，可先收藏当前项目成片或点击上方标签探索云端 CC0 实拍库。'}
                actionLabel={search.trim() || roomCat !== '全部' ? '重置筛选条件' : undefined}
                onAction={() => { setRoomCat('全部'); setSearch('') }}
              />
            ) : (
              <div className="grid grid-cols-3 gap-4">
                {visibleInspirations.map((item) => (
                  <div key={item.id} className="rounded-[14px] overflow-hidden flex flex-col" style={cardStyle}>
                    <div className="relative aspect-video overflow-hidden group">
                      <img src={item.previewUrl} alt={item.title} className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-300" />
                      <div className="absolute top-2 left-2 flex items-center gap-1">
                        <span className="px-2 py-0.5 rounded-full bg-black/75 text-[#f4dfb0] text-[9.5px] font-semibold backdrop-blur">{item.styleLabel}</span>
                        <span className="px-2 py-0.5 rounded-full bg-black/65 text-white/90 text-[9.5px] backdrop-blur">{item.roomCategory}</span>
                      </div>
                      <button onClick={() => openCompareLightbox({ primaryUrl: item.previewUrl, primaryTitle: item.title, mode: 'inspect' })} className="opacity-0 group-hover:opacity-100 absolute top-2 right-2 p-1.5 rounded-lg bg-black/75 text-white transition-opacity cursor-pointer" title="全屏大图审图">
                        <Columns2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <div className="p-3 flex-1 flex flex-col gap-2">
                      <div><div className="text-[12.5px] font-semibold leading-snug">{item.title}</div><div className="text-[10px] mt-0.5" style={{ color: 'var(--text-muted)' }}>{item.projectLabel}</div></div>
                      <div className="flex flex-wrap gap-1 text-[9.5px]">
                        <span className="px-1.5 py-0.5 rounded" style={{ background: 'var(--bg-surface)', color: 'var(--text-secondary)' }}>🪵 {item.flooringTag}</span>
                        <span className="px-1.5 py-0.5 rounded" style={{ background: 'var(--bg-surface)', color: 'var(--text-secondary)' }}>🪨 {item.marbleWallTag}</span>
                        <span className="px-1.5 py-0.5 rounded" style={{ background: 'var(--bg-surface)', color: 'var(--accent-brass)' }}>💡 {item.lightingTag}</span>
                      </div>
                      <div className="grid grid-cols-2 gap-1.5 mt-auto pt-1.5" style={{ borderTop: '1px solid var(--border-subtle)' }}>
                        <button
                          onClick={() => { setActiveStyleBibleId(item.styleBibleId); pushToast({ kind: 'success', title: `已启动「${item.title}」一键做同款`, detail: `已锁定「${item.styleLabel}」风格 DNA 并派发至智能体` }); onClose(); sendCodePrompt(item.replicatePrompt) }}
                          className="wb-btn-primary py-1.5 rounded-lg text-[10.5px] font-semibold flex items-center justify-center gap-1 cursor-pointer"
                        >
                          <Sparkles className="w-3 h-3" />✦ 一键做同款
                        </button>
                        <button onClick={() => { onClose(); openInpaintStudio({ imageUrl: item.previewUrl, title: item.title }) }} className="wb-btn-secondary py-1.5 rounded-lg text-[10.5px] flex items-center justify-center gap-1 cursor-pointer" style={{ color: 'var(--accent-brass)' }}>
                          <Paintbrush className="w-3 h-3" />进局部重绘试改
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {tab === 'cloud' && (
          <div className="space-y-4">
            <form onSubmit={(e) => { e.preventDefault(); runCloudSearch(cloudQuery, cloudSource) }} className="flex flex-wrap items-center gap-2">
              <div className="apple-input flex-1 min-w-[260px] flex items-center gap-2 rounded-xl px-3 py-2">
                <Search className="w-4 h-4 shrink-0" style={{ color: 'var(--text-muted)' }} />
                <input value={cloudQuery} onChange={(e) => setCloudQuery(e.target.value)} placeholder="输入中文或英文实时搜全球 CC0 实拍库：如 大理石、木地板、洞石、吊灯、沙发、微水泥..." className="flex-1 bg-transparent text-[12px] outline-none" style={{ color: 'var(--text-primary)' }} />
              </div>
              <select value={cloudSource} onChange={(e) => { const next = e.target.value as OpenAssetSource; setCloudSource(next); runCloudSearch(cloudQuery, next) }} className="apple-input rounded-xl px-2.5 py-2 text-[11px]">
                {CLOUD_SOURCES.map(([val, label]) => <option key={val} value={val}>{label}</option>)}
              </select>
              <button type="submit" disabled={cloudLoading} className="wb-btn-primary px-4 py-2 rounded-xl text-[12px] font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-50">
                {cloudLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Globe className="w-3.5 h-3.5" />}实时搜索
              </button>
            </form>
            <div className="flex flex-wrap items-center gap-1.5">
              {CLOUD_QUICK_CHIPS.map(([label, query, src]) => (
                <button key={label} onClick={() => { setCloudQuery(query); setCloudSource(src); runCloudSearch(query, src) }} className={`px-2.5 py-1 rounded-full text-[10.5px] cursor-pointer ${cloudQuery === query && cloudSource === src ? 'wb-btn-primary' : 'wb-btn-secondary'}`}>{label}</button>
              ))}
            </div>
            {cloudTranslated && (
              <div className="flex items-center justify-between text-[10.5px]" style={{ color: 'var(--text-muted)' }}>
                <span>已自动映射建筑检索词：<code style={{ color: 'var(--accent-brass)' }}>{cloudTranslated}</code> · 展示 {cloudItems.length} 项（源库共 {cloudTotal} 项 · 100% CC0 可免费商用）</span>
                <span>点击「以此实拍图局部替换」将自动下载无损真图并送入局部重绘参考图槽！</span>
              </div>
            )}
            {cloudError && <div className="rounded-xl p-3 text-[11px] bg-amber-500/15 border border-amber-500/35 text-amber-400">云端接口提示：{cloudError}</div>}
            {cloudLoading ? (
              <div className="py-16 flex flex-col items-center justify-center gap-2 text-xs" style={{ color: 'var(--text-muted)' }}>
                <Loader2 className="w-6 h-6 animate-spin" style={{ color: 'var(--accent-brass)' }} /><span>正在实时查询 ambientCG &amp; Poly Haven 全球 CC0 开源实拍库...</span>
              </div>
            ) : cloudItems.length === 0 ? (
              <EmptyCatalog title="暂未检索到匹配的云端 CC0 实拍资产" subtitle="请更换中英文关键词（如「大理石」「木地板」「吊灯」「sofa」）、切换开源源或点击下方重试。" actionLabel="重新检索云端库" onAction={() => runCloudSearch(cloudQuery, cloudSource)} />
            ) : (
              <div className="grid grid-cols-4 gap-3">
                {cloudItems.map((item) => (
                  <div key={item.id} className="rounded-xl overflow-hidden flex flex-col" style={cardStyle}>
                    <div className="relative aspect-square bg-black/20 overflow-hidden">
                      <img src={item.thumbnailUrl} alt={item.title} loading="lazy" className="w-full h-full object-cover" />
                      <span className="absolute top-1.5 left-1.5 px-1.5 py-0.5 rounded bg-black/75 text-emerald-400 text-[9px] font-mono">CC0</span>
                      <a href={item.sourcePageUrl} target="_blank" rel="noreferrer" className="absolute top-1.5 right-1.5 p-1 rounded bg-black/65 text-white/80 hover:text-white" title="在源站查看 4K PBR/GLB 下载页"><ExternalLink className="w-3 h-3" /></a>
                    </div>
                    <div className="p-2.5 flex-1 flex flex-col gap-1.5">
                      <div className="text-[11.5px] font-semibold truncate" title={item.title}>{item.title}</div>
                      <div className="text-[9.5px] truncate" style={{ color: 'var(--text-muted)' }}>{item.subtitle}</div>
                      <div className="grid grid-cols-2 gap-1 mt-auto pt-1">
                        <button onClick={() => handleUseCloudAssetForInpaint(item)} disabled={resolvingId === item.id} className="wb-btn-primary py-1 rounded-md text-[9.5px] font-medium flex items-center justify-center gap-1 cursor-pointer disabled:opacity-50">
                          {resolvingId === item.id ? <Loader2 className="w-3 h-3 animate-spin" /> : <Paintbrush className="w-3 h-3" />}实拍图换款
                        </button>
                        {renderCopyBtn(item.id, item.promptSnippet, '复制词', true)}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {tab === 'pbr' && (
          <div className="space-y-4">
            <FilterPills items={CATEGORIES} active={cat} onSelect={setCat} />
            {visibleMats.length === 0 ? (
              <EmptyCatalog title="没有匹配的本地 CMF 材质" subtitle="请尝试清空搜索词或切换材质分类。" actionLabel="显示全部材质" onAction={() => { setCat('全部'); setSearch('') }} />
            ) : (
              <div className="grid grid-cols-3 gap-3">
                {visibleMats.map((m) => (
                  <div key={m.id} className="rounded-xl p-3 flex flex-col gap-2" style={cardStyle}>
                    <div className="flex items-center gap-2.5">
                      <div className="w-10 h-10 rounded-lg shrink-0 shadow-inner" style={{ background: m.baseColor, border: '1px solid var(--border-strong)' }} />
                      <div className="min-w-0 flex-1">
                        <div className="text-[12px] font-medium truncate" style={{ color: 'var(--text-primary)' }}>{m.nameZh}</div>
                        <div className="text-[10px] truncate" style={{ color: 'var(--text-muted)' }}>{m.sourceRef}{m.unitPriceCny ? ` · ~¥${m.unitPriceCny}/㎡` : ''}</div>
                      </div>
                    </div>
                    <div className="text-[10px] font-mono tabular-nums" style={{ color: 'var(--text-secondary)' }}>Roughness {m.roughness} · Metal {m.metalness} · {m.tileScaleMm}mm</div>
                    <div className="grid grid-cols-2 gap-1.5 mt-auto">
                      <button onClick={() => { onClose(); openInpaintStudio({ initialMaterialId: m.id }) }} className="wb-btn-primary py-1 rounded-md text-[10px] flex items-center justify-center gap-1 cursor-pointer"><Paintbrush className="w-3 h-3" />局部换此材</button>
                      {renderCopyBtn(m.id, m.promptSnippet, '复制控图词')}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {tab === 'fixtures' && (
          <div className="space-y-4">
            <FilterPills items={FIXTURE_CATS} active={fixtureCat} onSelect={setFixtureCat} />
            {visibleFixtures.length === 0 ? (
              <EmptyCatalog title="没有匹配的灯具与软装款式" subtitle="请尝试更换搜索词或切回「全部」分类。" actionLabel="显示全部款式" onAction={() => { setFixtureCat('全部'); setSearch('') }} />
            ) : (
              <div className="grid grid-cols-3 gap-3">
                {visibleFixtures.map((f) => (
                  <div key={f.id} className="rounded-xl p-3 flex flex-col gap-2" style={cardStyle}>
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="w-4 h-4 rounded-full inline-block shrink-0" style={{ background: f.accentHex, border: '1px solid rgba(128,128,128,0.35)' }} />
                        <span className="w-3 h-3 rounded-full inline-block shrink-0 -ml-2" style={{ background: f.secondaryHex, border: '1px solid rgba(128,128,128,0.35)' }} />
                        <span className="text-[12px] font-semibold truncate">{f.nameZh}</span>
                      </div>
                      <span className="text-[9.5px] px-1.5 py-0.5 rounded shrink-0" style={{ background: 'var(--accent-brass-soft)', color: 'var(--accent-brass)' }}>{f.tag}</span>
                    </div>
                    <div className="text-[10.5px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>{f.summary}</div>
                    <div className="grid grid-cols-2 gap-1.5 mt-auto pt-1">
                      <button onClick={() => { onClose(); openInpaintStudio({ initialFixtureId: f.id }) }} className="wb-btn-primary py-1 rounded-md text-[10px] flex items-center justify-center gap-1 cursor-pointer"><Paintbrush className="w-3 h-3" />局部换此款</button>
                      {renderCopyBtn(f.id, f.promptSnippet, '复制英文词')}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {tab === 'ral' && (
          <div className="space-y-4">
            <FilterPills items={RAL_GROUPS} active={ralGroup} onSelect={setRalGroup} />
            {visibleRal.length === 0 ? (
              <EmptyCatalog title="没有匹配的 RAL 建筑色卡" subtitle="请尝试清空搜索词或切回「全部」色系。" actionLabel="显示全部色卡" onAction={() => { setRalGroup('全部'); setSearch('') }} />
            ) : (
              <div className="grid grid-cols-4 gap-3">
                {visibleRal.map((r) => (
                  <div key={r.code} className="rounded-xl overflow-hidden flex flex-col" style={cardStyle}>
                    <div className="h-16 w-full relative" style={{ background: r.hex }}>
                      <span className="absolute bottom-1.5 left-2 px-1.5 py-0.5 rounded bg-black/60 text-white text-[9.5px] font-mono">{r.code}</span>
                      <span className="absolute bottom-1.5 right-2 px-1.5 py-0.5 rounded bg-black/50 text-white/90 text-[9px] font-mono">{r.hex}</span>
                    </div>
                    <div className="p-2.5 flex-1 flex flex-col gap-1.5">
                      <div className="text-[12px] font-semibold truncate">{r.nameZh}</div>
                      <div className="text-[9.5px] truncate" style={{ color: 'var(--text-muted)' }}>{r.usage}</div>
                      <div className="grid grid-cols-2 gap-1 mt-auto pt-1">
                        <button
                          onClick={() => {
                            onClose()
                            openInpaintStudio({
                              initialTaskMode: 'material-swap', initialBlendMode: 'strict-lock',
                              initialPrompt: `仅将涂抹区域的墙面/柜门颜色精准替换为国际标准色号「${r.code} ${r.nameZh}」（${r.hex} · ${r.promptSnippet}），保持质感哑光自然、周边家具与光线不变。`
                            })
                          }}
                          className="wb-btn-primary py-1 rounded-md text-[9.5px] flex items-center justify-center gap-1 cursor-pointer"
                        >
                          <Paintbrush className="w-2.5 h-2.5" />局部上色
                        </button>
                        {renderCopyBtn(r.code, `${r.code} ${r.nameZh} (${r.hex}): ${r.promptSnippet}`, '色号词', true)}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {tab === 'packs' && (
          <div className="space-y-3">
            <div className="rounded-xl p-3.5 text-[12px] leading-relaxed" style={{ background: 'var(--bg-base)', border: '1px solid var(--accent-brass-border)', color: 'var(--text-secondary)' }}>
              <strong style={{ color: 'var(--text-primary)' }}>跨平台轻量分发设计：</strong>
              Mac（`.dmg`）与 Windows（`.exe`）安装包默认内置 18 套标杆成片、48 款 CMF 材质、28 款灯具家具与 48 款 RAL 色卡，并可免 Key 在线直连 ambientCG &amp; Poly Haven 3,000+ 开源资产；在线实拍图自动缓存至 <code style={{ color: 'var(--accent-brass)' }}>userData/open-asset-cache/</code>，团队自建灵感归档于 <code style={{ color: 'var(--accent-brass)' }}>userData/studio-inspiration/</code>。
            </div>
            <div className="grid grid-cols-2 gap-3">
              {OFFLINE_ASSET_PACKS.map((p) => (
                <div key={p.id} className="rounded-xl p-4 flex flex-col justify-between gap-3" style={cardStyle}>
                  <div>
                    <div className="flex items-center justify-between gap-2"><span className="text-[13px] font-semibold" style={{ color: 'var(--text-primary)' }}>{p.title}</span><span className="text-[10px] px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-500 font-mono">{p.license}</span></div>
                    <div className="text-[11px] mt-1.5 leading-relaxed" style={{ color: 'var(--text-secondary)' }}>{p.description}</div>
                  </div>
                  <div className="flex items-center justify-between text-[10px] pt-2.5" style={{ color: 'var(--text-muted)', borderTop: '1px solid var(--border-subtle)' }}>
                    <span>来源：{p.sourceEcosystem} · {p.itemCount} 项 · ~{p.estimatedSizeMb} MB</span>
                    <span className="font-mono" style={{ color: 'var(--accent-brass)' }}>v{p.version}</span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {tab === 'bom' && (
          <div className="rounded-xl p-4 space-y-2 text-[12px]" style={cardStyle}>
            <div className="font-semibold" style={{ color: 'var(--text-primary)' }}>全屋 12 功能区家具 BOM &amp; 水电点位施工清单</div>
            <p className="text-[11px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
              从当前 3D 场景（FloorplanSceneIR）一键导出 Excel 兼容 UTF-8 BOM 格式的《全屋家具 BOM 清单.csv》《全屋水电点位表.csv》与《Markdown 汇报附表》，自动校验衣柜/橱柜 600mm 进深、餐边柜/玄关柜 400mm 进深以及各功能区开关/16A 专线/网口/地漏点位。
            </p>
            <button onClick={() => { onClose(); sendCodePrompt('请为当前方案一键生成全屋 12 区家具 BOM 明细表与强弱电/给排水点位表，执行 600mm 橱柜与 400mm 餐边柜进深校验，并输出完整工程汇报清单。', 'pbr-assets-and-bom-schedule') }} className="wb-btn-primary mt-2 px-4 py-2 rounded-lg text-xs cursor-pointer">
              立即通过智能体生成 BOM &amp; 水电施工表
            </button>
          </div>
        )}
      </div>
    </ModalShell>
  )
}
