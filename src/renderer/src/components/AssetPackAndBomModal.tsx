import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  X,
  Package,
  Palette,
  ClipboardList,
  Check,
  Copy,
  HardDrive,
  Lamp,
  Paintbrush,
  Search,
  Globe,
  Sparkles,
  Loader2,
  ExternalLink,
  Columns2,
  BookmarkPlus,
  SwatchBook
} from 'lucide-react'
import {
  CC0_PBR_MATERIALS,
  OFFLINE_ASSET_PACKS,
  type MaterialCategory
} from '../../../shared/assets/pbrMaterialCatalog'
import {
  FIXTURE_STYLE_CATALOG,
  type FixtureCategory
} from '../../../shared/assets/fixtureStyleCatalog'
import {
  RAL_ARCHITECTURAL_COLORS,
  type RalColorGroup
} from '../../../shared/assets/ralColorCatalog'
import type {
  InspirationGalleryItem,
  InspirationRoomCategory,
  OpenAssetItem,
  OpenAssetSource
} from '../../../shared/bridgeApi'
import { useWorkbenchStore } from '../store/useWorkbenchStore'

export type AssetHubTab = 'inspiration' | 'cloud' | 'pbr' | 'fixtures' | 'ral' | 'packs' | 'bom'

interface Props {
  open: boolean
  initialTab?: AssetHubTab
  onClose: () => void
}

const CATEGORIES: Array<'全部' | MaterialCategory> = [
  '全部',
  '木饰面与地板',
  '石材与岩板',
  '墙面与微水泥',
  '布艺与皮革',
  '金属与玻璃',
  '定制柜体与门板',
  '庭院户外'
]

const FIXTURE_CATS: Array<'全部' | FixtureCategory> = [
  '全部',
  '吊灯与主灯',
  '落地灯与壁灯',
  '家具与软装',
  '门窗与商业改造'
]

const RAL_GROUPS: Array<'全部' | RalColorGroup> = [
  '全部',
  '白与暖奶油',
  '高级灰与炭黑',
  '原木咖与陶土',
  '森绿与静谧蓝',
  '点缀与金属漆'
]

const ROOM_CATS: InspirationRoomCategory[] = [
  '全部',
  '客餐厅',
  '卧室主套',
  '书房与儿童房',
  '挑空影音与娱乐',
  '厨房与主卫',
  '室外庭院'
]

const CLOUD_QUICK_CHIPS: Array<{ label: string; query: string; source: OpenAssetSource }> = [
  { label: '🪵 木地板', query: '木地板', source: 'all' },
  { label: '🪨 大理石奢石', query: '大理石', source: 'ambientcg' },
  { label: '🏛 洞石岩板', query: '洞石', source: 'ambientcg' },
  { label: '🧱 微水泥混凝土', query: '微水泥', source: 'all' },
  { label: '🔲 水磨石瓷砖', query: '水磨石', source: 'ambientcg' },
  { label: '💡 吊灯灯具', query: '吊灯', source: 'polyhaven-models' },
  { label: '🛋 沙发单椅', query: '沙发', source: 'polyhaven-models' },
  { label: '🪵 餐桌边柜', query: '餐桌', source: 'polyhaven-models' },
  { label: '🧶 地毯布艺', query: '地毯', source: 'ambientcg' },
  { label: '✨ 金属黄铜', query: '黄铜', source: 'ambientcg' },
  { label: '🌅 夜景/室内HDRI', query: '室内', source: 'polyhaven-hdris' }
]

export const AssetPackAndBomModal: React.FC<Props> = ({ open, initialTab, onClose }) => {
  const {
    sendCodePrompt,
    openInpaintStudio,
    openCompareLightbox,
    setActiveStyleBibleId,
    setMoodboardModalOpen,
    assets,
    pushToast
  } = useWorkbenchStore()

  const [tab, setTab] = useState<AssetHubTab>(initialTab || 'inspiration')
  const [cat, setCat] = useState<'全部' | MaterialCategory>('全部')
  const [fixtureCat, setFixtureCat] = useState<'全部' | FixtureCategory>('全部')
  const [ralGroup, setRalGroup] = useState<'全部' | RalColorGroup>('全部')
  const [roomCat, setRoomCat] = useState<InspirationRoomCategory>('全部')
  const [search, setSearch] = useState('')
  const [copiedId, setCopiedId] = useState<string | null>(null)

  // Step 2: 成片方案灵感库
  const [inspirations, setInspirations] = useState<InspirationGalleryItem[]>([])
  const [loadingInsp, setLoadingInsp] = useState(false)
  const [showSaveDrawer, setShowSaveDrawer] = useState(false)
  const [savePickUrl, setSavePickUrl] = useState('')
  const [saveTitle, setSaveTitle] = useState('')
  const [saveRoom, setSaveRoom] = useState<Exclude<InspirationRoomCategory, '全部'>>('客餐厅')
  const [saveStyle, setSaveStyle] = useState('意式轻奢')
  const [saveFloor, setSaveFloor] = useState('人字拼暖橡木地板')
  const [saveMarble, setSaveMarble] = useState('黑白根天然大理石')
  const [saveLighting, setSaveLighting] = useState('极简双环吊灯')
  const [savingInsp, setSavingInsp] = useState(false)
  const [saveInspError, setSaveInspError] = useState<string | null>(null)

  // Step 1: 云端 CC0 开源实拍库 (ambientCG + Poly Haven)
  const [cloudQuery, setCloudQuery] = useState('大理石')
  const [cloudSource, setCloudSource] = useState<OpenAssetSource>('all')
  const [cloudItems, setCloudItems] = useState<OpenAssetItem[]>([])
  const [cloudTotal, setCloudTotal] = useState(0)
  const [cloudTranslated, setCloudTranslated] = useState('')
  const [cloudLoading, setCloudLoading] = useState(false)
  const [cloudError, setCloudError] = useState<string | null>(null)
  const [resolvingId, setResolvingId] = useState<string | null>(null)

  const hasFetchedCloudRef = useRef(false)
  const hasFetchedInspRef = useRef(false)
  const cloudQueryRef = useRef(cloudQuery)
  cloudQueryRef.current = cloudQuery
  const cloudSourceRef = useRef(cloudSource)
  cloudSourceRef.current = cloudSource
  const cloudItemsLenRef = useRef(cloudItems.length)
  cloudItemsLenRef.current = cloudItems.length
  const inspLenRef = useRef(inspirations.length)
  inspLenRef.current = inspirations.length

  const projectImageAssets = useMemo(
    () => assets.filter((a) => Boolean(a.previewUrl) && (/\.(png|jpe?g|webp)$/i.test(a.name) || a.category === 'renders')),
    [assets]
  )

  useEffect(() => {
    if (projectImageAssets.length === 0) {
      setSavePickUrl('')
      return
    }
    if (!savePickUrl || !projectImageAssets.some((a) => a.previewUrl === savePickUrl)) {
      const first = projectImageAssets[0]
      if (first?.previewUrl) {
        setSavePickUrl(first.previewUrl)
        setSaveTitle((prev) => prev || first.name.replace(/\.[^.]+$/, ''))
      }
    }
  }, [projectImageAssets, savePickUrl])

  useEffect(() => {
    if (open && initialTab) {
      setTab(initialTab)
      setSearch('')
    }
  }, [open, initialTab])

  const loadInspirations = useCallback(async () => {
    if (!window.workbenchApi?.workspace?.listInspirationGallery) return
    setLoadingInsp(true)
    try {
      const list = await window.workbenchApi.workspace.listInspirationGallery()
      setInspirations(list)
    } catch {
      // ignore
    } finally {
      setLoadingInsp(false)
    }
  }, [])

  const runCloudSearch = useCallback(async (q: string, src: OpenAssetSource) => {
    if (!window.workbenchApi?.workspace?.searchOpenAssetLibrary) return
    setCloudLoading(true)
    setCloudError(null)
    try {
      const res = await window.workbenchApi.workspace.searchOpenAssetLibrary({
        query: q,
        source: src,
        limit: 24
      })
      setCloudItems(res.items)
      setCloudTotal(res.totalMatched)
      setCloudTranslated(res.translatedQuery)
      if (res.errors?.length && res.items.length === 0) {
        setCloudError(res.errors.join('；'))
      }
    } catch (err) {
      setCloudError(err instanceof Error ? err.message : String(err))
    } finally {
      setCloudLoading(false)
    }
  }, [])

  useEffect(() => {
    if (!open) {
      hasFetchedCloudRef.current = false
      hasFetchedInspRef.current = false
      setSaveInspError(null)
      return
    }
    if (tab === 'inspiration' && !hasFetchedInspRef.current) {
      hasFetchedInspRef.current = true
      if (inspLenRef.current === 0) {
        loadInspirations()
      }
    }
    if (tab === 'cloud' && !hasFetchedCloudRef.current) {
      hasFetchedCloudRef.current = true
      if (cloudItemsLenRef.current === 0) {
        runCloudSearch(cloudQueryRef.current, cloudSourceRef.current)
      }
    }
  }, [open, tab, loadInspirations, runCloudSearch])

  const visibleInspirations = useMemo(() => {
    const q = search.trim().toLowerCase()
    return inspirations.filter((item) => {
      if (roomCat !== '全部' && item.roomCategory !== roomCat) return false
      if (!q) return true
      return (
        item.title.toLowerCase().includes(q) ||
        item.styleLabel.toLowerCase().includes(q) ||
        item.flooringTag.toLowerCase().includes(q) ||
        item.marbleWallTag.toLowerCase().includes(q) ||
        item.lightingTag.toLowerCase().includes(q) ||
        item.summary.toLowerCase().includes(q)
      )
    })
  }, [inspirations, roomCat, search])

  const visibleMats = useMemo(() => {
    const q = search.trim().toLowerCase()
    return CC0_PBR_MATERIALS.filter((m) => {
      if (cat !== '全部' && m.category !== cat) return false
      if (!q) return true
      return m.nameZh.toLowerCase().includes(q) || m.nameEn.toLowerCase().includes(q)
    })
  }, [cat, search])

  const visibleFixtures = useMemo(() => {
    const q = search.trim().toLowerCase()
    return FIXTURE_STYLE_CATALOG.filter((f) => {
      if (fixtureCat !== '全部' && f.category !== fixtureCat) return false
      if (!q) return true
      return (
        f.nameZh.toLowerCase().includes(q) ||
        f.nameEn.toLowerCase().includes(q) ||
        f.tag.toLowerCase().includes(q) ||
        f.summary.toLowerCase().includes(q)
      )
    })
  }, [fixtureCat, search])

  const visibleRal = useMemo(() => {
    const q = search.trim().toLowerCase()
    return RAL_ARCHITECTURAL_COLORS.filter((r) => {
      if (ralGroup !== '全部' && r.group !== ralGroup) return false
      if (!q) return true
      return (
        r.code.toLowerCase().includes(q) ||
        r.nameZh.toLowerCase().includes(q) ||
        r.nameEn.toLowerCase().includes(q) ||
        r.usage.toLowerCase().includes(q)
      )
    })
  }, [ralGroup, search])

  if (!open) return null

  const copyPrompt = (id: string, text: string) => {
    navigator.clipboard?.writeText(text).catch(() => {})
    setCopiedId(id)
    setTimeout(() => setCopiedId(null), 1800)
  }

  const handleUseCloudAssetForInpaint = async (item: OpenAssetItem) => {
    setResolvingId(item.id)
    try {
      const dataUrl = window.workbenchApi?.workspace?.resolveOpenAssetImage
        ? await window.workbenchApi.workspace.resolveOpenAssetImage(item.highResPreviewUrl)
        : item.highResPreviewUrl
      const isMaterial = item.source === 'ambientcg' || item.kind === 'material'
      onClose()
      openInpaintStudio({
        initialRefItemUrl: dataUrl,
        initialRefItemName: `${item.title} (${item.source})`,
        initialTaskMode: isMaterial ? 'material-swap' : 'fixture-swap',
        initialBlendMode: isMaterial ? 'strict-lock' : 'light-blend',
        initialPrompt:
          item.kind === 'model'
            ? `将涂抹区域的灯具/家具替换为参考图中的「${item.title}」（${item.promptSnippet}），自然匹配透视尺度与室内灯光。`
            : `仅将涂抹区域的表面材质替换为参考图中的「${item.title}」（${item.promptSnippet}），严格保持周围结构与家具不变。`
      })
    } catch (err) {
      setCloudError(err instanceof Error ? err.message : '加载云端参考图失败')
    } finally {
      setResolvingId(null)
    }
  }

  const handleSaveCustomInspiration = async () => {
    if (!savePickUrl || !saveTitle.trim()) return
    if (!window.workbenchApi?.workspace?.saveToInspirationGallery) {
      setSaveInspError('当前未连接桌面端工作区接口，无法保存至团队灵感库。')
      return
    }
    setSavingInsp(true)
    setSaveInspError(null)
    try {
      const added = await window.workbenchApi.workspace.saveToInspirationGallery({
        title: saveTitle.trim(),
        roomCategory: saveRoom,
        styleLabel: saveStyle.trim() || '定制风格',
        flooringTag: saveFloor.trim(),
        marbleWallTag: saveMarble.trim(),
        lightingTag: saveLighting.trim(),
        imageSourceUrl: savePickUrl
      })
      setInspirations((prev) => [added, ...prev])
      setShowSaveDrawer(false)
      setSaveTitle('')
      pushToast({
        kind: 'success',
        title: `已收藏至团队灵感库「${added.title}」`,
        detail: `${added.roomCategory} · ${added.styleLabel}`
      })
    } catch (err) {
      setSaveInspError(err instanceof Error ? err.message : '保存成片至灵感库失败，请重试。')
    } finally {
      setSavingInsp(false)
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 bg-black/60 backdrop-blur-md flex items-center justify-center p-4 sm:p-6"
      onClick={onClose}
    >
      <div
        className="apple-modal-panel w-full max-w-[1160px] h-[88vh] rounded-[20px] flex flex-col overflow-hidden"
        style={{ color: 'var(--text-primary)' }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div
          className="h-14 shrink-0 px-5 flex items-center justify-between"
          style={{ borderBottom: '1px solid var(--border-default)' }}
        >
          <div className="flex items-center gap-3">
            <div
              className="w-8 h-8 rounded-[9px] flex items-center justify-center"
              style={{ background: 'var(--accent-brass-soft)', border: '1px solid var(--accent-brass-border)' }}
            >
              <Package className="w-4 h-4" style={{ color: 'var(--accent-brass)' }} />
            </div>
            <div>
              <div className="text-[14px] font-semibold tracking-tight">
                全能设计素材中心 · 成片灵感 / 云端 CC0 实拍库 (3,000+) / 材质灯具 / RAL 色卡 / BOM
              </div>
              <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                直连 ambientCG (2,047) &amp; Poly Haven (2,396) 零版权开源接口 · 支持一键做同款与实拍图局部替换
              </div>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                onClose()
                setMoodboardModalOpen(true)
              }}
              className="wb-btn-primary px-3 py-1.5 rounded-[9px] text-[11.5px] font-semibold flex items-center gap-1.5 cursor-pointer shrink-0"
              title="打开空间物料情绪板工坊，拼装主视觉 + CMF 材质卡 + RAL 色卡并导出 1080P 大图"
            >
              <Sparkles className="w-3.5 h-3.5 shrink-0" />
              <span>✦ 拼空间物料情绪板</span>
            </button>
            <button onClick={onClose} className="wb-btn-secondary p-1.5 rounded-[8px] cursor-pointer">
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Tabs */}
        <div
          className="px-5 py-2.5 flex flex-wrap items-center justify-between gap-2 shrink-0"
          style={{ background: 'var(--bg-base)', borderBottom: '1px solid var(--border-default)' }}
        >
          <div className="flex items-center gap-1.5 flex-wrap">
            {[
              { id: 'inspiration' as const, label: `成片灵感库 (${inspirations.length})`, icon: <Sparkles className="w-3.5 h-3.5" /> },
              { id: 'cloud' as const, label: '云端 CC0 实拍库 (3,000+)', icon: <Globe className="w-3.5 h-3.5" /> },
              { id: 'pbr' as const, label: `本地 CMF (${CC0_PBR_MATERIALS.length})`, icon: <Palette className="w-3.5 h-3.5" /> },
              { id: 'fixtures' as const, label: `灯具家具 (${FIXTURE_STYLE_CATALOG.length})`, icon: <Lamp className="w-3.5 h-3.5" /> },
              { id: 'ral' as const, label: `RAL色卡 (${RAL_ARCHITECTURAL_COLORS.length})`, icon: <SwatchBook className="w-3.5 h-3.5" /> },
              { id: 'packs' as const, label: '离线包', icon: <HardDrive className="w-3.5 h-3.5" /> },
              { id: 'bom' as const, label: '12区 BOM', icon: <ClipboardList className="w-3.5 h-3.5" /> }
            ].map((t) => (
              <button
                key={t.id}
                onClick={() => {
                  setTab(t.id)
                  setSearch('')
                }}
                className={`px-2.5 py-1.5 rounded-lg text-[11.5px] flex items-center gap-1.5 cursor-pointer ${
                  tab === t.id ? 'wb-btn-primary' : 'wb-btn-secondary'
                }`}
              >
                {t.icon}
                {t.label}
              </button>
            ))}
          </div>

          {tab !== 'cloud' && tab !== 'packs' && tab !== 'bom' && (
            <div className="apple-input flex items-center gap-1.5 rounded-lg px-2.5 py-1 w-[210px]">
              <Search className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--text-muted)' }} />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={
                  tab === 'inspiration'
                    ? '搜空间/地板/大理石/吊灯...'
                    : tab === 'ral'
                      ? '搜色号如 RAL 7016 / 奶油白...'
                      : '搜索名称...'
                }
                className="flex-1 bg-transparent text-[11px] outline-none"
                style={{ color: 'var(--text-primary)' }}
              />
            </div>
          )}
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5">
          {/* TAB 1: 成片方案灵感库（Step 2） */}
          {tab === 'inspiration' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap gap-1.5">
                  {ROOM_CATS.map((c) => (
                    <button
                      key={c}
                      onClick={() => setRoomCat(c)}
                      className={`px-2.5 py-1 rounded-full text-[11px] cursor-pointer ${
                        roomCat === c ? 'wb-btn-primary' : 'wb-btn-secondary'
                      }`}
                    >
                      {c}
                    </button>
                  ))}
                </div>
                {projectImageAssets.length > 0 && (
                  <button
                    onClick={() => {
                      setShowSaveDrawer((v) => !v)
                      if (!savePickUrl && projectImageAssets[0]?.previewUrl) {
                        setSavePickUrl(projectImageAssets[0].previewUrl)
                        setSaveTitle(projectImageAssets[0].name.replace(/\.[^.]+$/, ''))
                      }
                    }}
                    className="wb-btn-secondary px-3 py-1.5 rounded-lg text-[11px] flex items-center gap-1.5 cursor-pointer"
                    style={{ color: 'var(--accent-brass)' }}
                  >
                    <BookmarkPlus className="w-3.5 h-3.5" />
                    收藏当前项目成片入团队库
                  </button>
                )}
              </div>

              {showSaveDrawer && (
                <div
                  className="rounded-xl p-3.5 grid grid-cols-12 gap-3 items-end"
                  style={{ background: 'var(--bg-base)', border: '1px solid var(--accent-brass-border)' }}
                >
                  <div className="col-span-3 space-y-1">
                    <div className="text-[10px]" style={{ color: 'var(--text-muted)' }}>选择项目成片</div>
                    <select
                      value={savePickUrl}
                      onChange={(e) => setSavePickUrl(e.target.value)}
                      className="apple-input w-full rounded-lg px-2 py-1.5 text-[11px]"
                    >
                      {projectImageAssets.map((a) => (
                        <option key={a.id} value={a.previewUrl}>{a.name}</option>
                      ))}
                    </select>
                  </div>
                  <div className="col-span-3 space-y-1">
                    <div className="text-[10px]" style={{ color: 'var(--text-muted)' }}>方案标题</div>
                    <input value={saveTitle} onChange={(e) => setSaveTitle(e.target.value)} placeholder="如：法式中古客厅鱼骨拼" className="apple-input w-full rounded-lg px-2 py-1.5 text-[11px]" />
                  </div>
                  <div className="col-span-2 space-y-1">
                    <div className="text-[10px]" style={{ color: 'var(--text-muted)' }}>空间分类</div>
                    <select value={saveRoom} onChange={(e) => setSaveRoom(e.target.value as Exclude<InspirationRoomCategory, '全部'>)} className="apple-input w-full rounded-lg px-2 py-1.5 text-[11px]">
                      {ROOM_CATS.filter((r) => r !== '全部').map((r) => (
                        <option key={r} value={r}>{r}</option>
                      ))}
                    </select>
                  </div>
                  <div className="col-span-2 space-y-1">
                    <div className="text-[10px]" style={{ color: 'var(--text-muted)' }}>风格 / 地板 / 石材</div>
                    <input value={saveStyle} onChange={(e) => setSaveStyle(e.target.value)} placeholder="如：法式中古" className="apple-input w-full rounded-lg px-2 py-1.5 text-[11px]" />
                  </div>
                  <div className="col-span-2 flex gap-1.5">
                    <button
                      onClick={handleSaveCustomInspiration}
                      disabled={savingInsp || !saveTitle.trim()}
                      className="wb-btn-primary flex-1 py-1.5 rounded-lg text-[11px] font-semibold cursor-pointer disabled:opacity-50"
                    >
                      {savingInsp ? '保存中...' : '确认入库'}
                    </button>
                  </div>
                  <div className="col-span-4 space-y-1">
                    <div className="text-[10px]" style={{ color: 'var(--text-muted)' }}>地板标签</div>
                    <input value={saveFloor} onChange={(e) => setSaveFloor(e.target.value)} className="apple-input w-full rounded-lg px-2 py-1 text-[10.5px]" />
                  </div>
                  <div className="col-span-4 space-y-1">
                    <div className="text-[10px]" style={{ color: 'var(--text-muted)' }}>大理石 / 墙面标签</div>
                    <input value={saveMarble} onChange={(e) => setSaveMarble(e.target.value)} className="apple-input w-full rounded-lg px-2 py-1 text-[10.5px]" />
                  </div>
                  <div className="col-span-4 space-y-1">
                    <div className="text-[10px]" style={{ color: 'var(--text-muted)' }}>吊灯 / 灯光标签</div>
                    <input value={saveLighting} onChange={(e) => setSaveLighting(e.target.value)} className="apple-input w-full rounded-lg px-2 py-1 text-[10.5px]" />
                  </div>
                  {saveInspError && (
                    <div className="col-span-12 rounded-lg px-3 py-2 text-[11px] bg-red-500/15 border border-red-500/35 text-red-400">
                      {saveInspError}
                    </div>
                  )}
                </div>
              )}

              {loadingInsp ? (
                <div className="py-16 flex items-center justify-center gap-2 text-xs" style={{ color: 'var(--text-muted)' }}>
                  <Loader2 className="w-4 h-4 animate-spin" /> 正在载入成片方案灵感库...
                </div>
              ) : visibleInspirations.length === 0 ? (
                <div
                  className="py-14 px-6 rounded-xl text-center space-y-2"
                  style={{ background: 'var(--bg-base)', border: '1px dashed var(--border-default)', color: 'var(--text-muted)' }}
                >
                  <div className="text-[12.5px] font-medium" style={{ color: 'var(--text-primary)' }}>
                    未找到匹配的成片方案灵感
                  </div>
                  <div className="text-[11px]">
                    {search.trim() || roomCat !== '全部'
                      ? '请尝试切换空间分类或清空搜索词。'
                      : '当前暂无本地灵感案例，可先收藏当前项目成片或点击上方标签探索云端 CC0 实拍库。'}
                  </div>
                  {(search.trim() || roomCat !== '全部') && (
                    <button
                      onClick={() => {
                        setRoomCat('全部')
                        setSearch('')
                      }}
                      className="wb-btn-secondary mt-1 px-3 py-1 rounded-lg text-[11px] cursor-pointer"
                    >
                      重置筛选条件
                    </button>
                  )}
                </div>
              ) : (
                <div className="grid grid-cols-3 gap-4">
                  {visibleInspirations.map((item) => (
                    <div
                      key={item.id}
                      className="rounded-[14px] overflow-hidden flex flex-col"
                      style={{ background: 'var(--bg-base)', border: '1px solid var(--border-default)' }}
                    >
                      <div className="relative aspect-video overflow-hidden group">
                        <img
                          src={item.previewUrl}
                          alt={item.title}
                          className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-300"
                        />
                        <div className="absolute top-2 left-2 flex items-center gap-1">
                          <span className="px-2 py-0.5 rounded-full bg-black/75 text-[#f4dfb0] text-[9.5px] font-semibold backdrop-blur">
                            {item.styleLabel}
                          </span>
                          <span className="px-2 py-0.5 rounded-full bg-black/65 text-white/90 text-[9.5px] backdrop-blur">
                            {item.roomCategory}
                          </span>
                        </div>
                        <button
                          onClick={() =>
                            openCompareLightbox({
                              primaryUrl: item.previewUrl,
                              primaryTitle: item.title,
                              mode: 'inspect'
                            })
                          }
                          className="opacity-0 group-hover:opacity-100 absolute top-2 right-2 p-1.5 rounded-lg bg-black/75 text-white transition-opacity cursor-pointer"
                          title="全屏大图审图"
                        >
                          <Columns2 className="w-3.5 h-3.5" />
                        </button>
                      </div>

                      <div className="p-3 flex-1 flex flex-col gap-2">
                        <div>
                          <div className="text-[12.5px] font-semibold leading-snug">{item.title}</div>
                          <div className="text-[10px] mt-0.5" style={{ color: 'var(--text-muted)' }}>
                            {item.projectLabel}
                          </div>
                        </div>

                        <div className="flex flex-wrap gap-1 text-[9.5px]">
                          <span className="px-1.5 py-0.5 rounded" style={{ background: 'var(--bg-surface)', color: 'var(--text-secondary)' }}>
                            🪵 {item.flooringTag}
                          </span>
                          <span className="px-1.5 py-0.5 rounded" style={{ background: 'var(--bg-surface)', color: 'var(--text-secondary)' }}>
                            🪨 {item.marbleWallTag}
                          </span>
                          <span className="px-1.5 py-0.5 rounded" style={{ background: 'var(--bg-surface)', color: 'var(--accent-brass)' }}>
                            💡 {item.lightingTag}
                          </span>
                        </div>

                        <div className="grid grid-cols-2 gap-1.5 mt-auto pt-1.5" style={{ borderTop: '1px solid var(--border-subtle)' }}>
                          <button
                            onClick={() => {
                              setActiveStyleBibleId(item.styleBibleId)
                              pushToast({
                                kind: 'success',
                                title: `已启动「${item.title}」一键做同款`,
                                detail: `已锁定「${item.styleLabel}」风格 DNA 并派发至智能体`
                              })
                              onClose()
                              sendCodePrompt(item.replicatePrompt)
                            }}
                            className="wb-btn-primary py-1.5 rounded-lg text-[10.5px] font-semibold flex items-center justify-center gap-1 cursor-pointer"
                          >
                            <Sparkles className="w-3 h-3" />
                            ✦ 一键做同款
                          </button>
                          <button
                            onClick={() => {
                              onClose()
                              openInpaintStudio({
                                imageUrl: item.previewUrl,
                                title: item.title
                              })
                            }}
                            className="wb-btn-secondary py-1.5 rounded-lg text-[10.5px] flex items-center justify-center gap-1 cursor-pointer"
                            style={{ color: 'var(--accent-brass)' }}
                          >
                            <Paintbrush className="w-3 h-3" />
                            进局部重绘试改
                          </button>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* TAB 2: 云端 CC0 开源实拍库 (ambientCG 2,047 + Poly Haven 2,396) */}
          {tab === 'cloud' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center gap-2">
                <form
                  onSubmit={(e) => {
                    e.preventDefault()
                    runCloudSearch(cloudQuery, cloudSource)
                  }}
                  className="flex-1 min-w-[260px] flex items-center gap-2"
                >
                  <div className="apple-input flex-1 flex items-center gap-2 rounded-xl px-3 py-2">
                    <Search className="w-4 h-4 shrink-0" style={{ color: 'var(--text-muted)' }} />
                    <input
                      value={cloudQuery}
                      onChange={(e) => setCloudQuery(e.target.value)}
                      placeholder="输入中文或英文实时搜全球 CC0 实拍库：如 大理石、木地板、洞石、吊灯、沙发、微水泥..."
                      className="flex-1 bg-transparent text-[12px] outline-none"
                      style={{ color: 'var(--text-primary)' }}
                    />
                  </div>
                  <select
                    value={cloudSource}
                    onChange={(e) => {
                      const next = e.target.value as OpenAssetSource
                      setCloudSource(next)
                      runCloudSearch(cloudQuery, next)
                    }}
                    className="apple-input rounded-xl px-2.5 py-2 text-[11px]"
                  >
                    <option value="all">全部开源源 (3,400+)</option>
                    <option value="ambientcg">ambientCG 建筑材质 (2,047)</option>
                    <option value="polyhaven-textures">Poly Haven 材质 (874)</option>
                    <option value="polyhaven-models">Poly Haven 吊灯/家具模型 (522)</option>
                    <option value="polyhaven-hdris">Poly Haven 实景 HDRI (1,000)</option>
                  </select>
                  <button
                    type="submit"
                    disabled={cloudLoading}
                    className="wb-btn-primary px-4 py-2 rounded-xl text-[12px] font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    {cloudLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Globe className="w-3.5 h-3.5" />}
                    实时搜索
                  </button>
                </form>
              </div>

              {/* 高频中文建筑快筛胶囊（地板 / 大理石 / 洞石 / 吊灯 / 沙发 / 微水泥） */}
              <div className="flex flex-wrap items-center gap-1.5">
                {CLOUD_QUICK_CHIPS.map((chip) => (
                  <button
                    key={chip.label}
                    onClick={() => {
                      setCloudQuery(chip.query)
                      setCloudSource(chip.source)
                      runCloudSearch(chip.query, chip.source)
                    }}
                    className={`px-2.5 py-1 rounded-full text-[10.5px] cursor-pointer ${
                      cloudQuery === chip.query && cloudSource === chip.source ? 'wb-btn-primary' : 'wb-btn-secondary'
                    }`}
                  >
                    {chip.label}
                  </button>
                ))}
              </div>

              {cloudTranslated && (
                <div className="flex items-center justify-between text-[10.5px]" style={{ color: 'var(--text-muted)' }}>
                  <span>
                    已自动映射建筑检索词：<code style={{ color: 'var(--accent-brass)' }}>{cloudTranslated}</code> · 展示 {cloudItems.length} 项（源库共 {cloudTotal} 项 · 100% CC0 可免费商用）
                  </span>
                  <span>点击「以此实拍图局部替换」将自动下载无损真图并送入局部重绘参考图槽！</span>
                </div>
              )}

              {cloudError && (
                <div className="rounded-xl p-3 text-[11px] bg-amber-500/15 border border-amber-500/35 text-amber-400">
                  云端接口提示：{cloudError}
                </div>
              )}

              {cloudLoading ? (
                <div className="py-16 flex flex-col items-center justify-center gap-2 text-xs" style={{ color: 'var(--text-muted)' }}>
                  <Loader2 className="w-6 h-6 animate-spin" style={{ color: 'var(--accent-brass)' }} />
                  <span>正在实时查询 ambientCG &amp; Poly Haven 全球 CC0 开源实拍库...</span>
                </div>
              ) : cloudItems.length === 0 ? (
                <div
                  className="py-14 px-6 rounded-xl text-center space-y-2"
                  style={{ background: 'var(--bg-base)', border: '1px dashed var(--border-default)', color: 'var(--text-muted)' }}
                >
                  <div className="text-[12.5px] font-medium" style={{ color: 'var(--text-primary)' }}>
                    暂未检索到匹配的云端 CC0 实拍资产
                  </div>
                  <div className="text-[11px]">
                    请更换中英文关键词（如「大理石」「木地板」「吊灯」「sofa」）、切换开源源或点击下方重试。
                  </div>
                  <button
                    onClick={() => runCloudSearch(cloudQuery, cloudSource)}
                    className="wb-btn-secondary mt-1 px-3 py-1 rounded-lg text-[11px] cursor-pointer"
                  >
                    重新检索云端库
                  </button>
                </div>
              ) : (
                <div className="grid grid-cols-4 gap-3">
                  {cloudItems.map((item) => (
                    <div
                      key={item.id}
                      className="rounded-xl overflow-hidden flex flex-col"
                      style={{ background: 'var(--bg-base)', border: '1px solid var(--border-default)' }}
                    >
                      <div className="relative aspect-square bg-black/20 overflow-hidden">
                        <img
                          src={item.thumbnailUrl}
                          alt={item.title}
                          loading="lazy"
                          className="w-full h-full object-cover"
                        />
                        <span className="absolute top-1.5 left-1.5 px-1.5 py-0.5 rounded bg-black/75 text-emerald-400 text-[9px] font-mono">
                          CC0
                        </span>
                        <a
                          href={item.sourcePageUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="absolute top-1.5 right-1.5 p-1 rounded bg-black/65 text-white/80 hover:text-white"
                          title="在源站查看 4K PBR/GLB 下载页"
                        >
                          <ExternalLink className="w-3 h-3" />
                        </a>
                      </div>
                      <div className="p-2.5 flex-1 flex flex-col gap-1.5">
                        <div className="text-[11.5px] font-semibold truncate" title={item.title}>
                          {item.title}
                        </div>
                        <div className="text-[9.5px] truncate" style={{ color: 'var(--text-muted)' }}>
                          {item.subtitle}
                        </div>
                        <div className="grid grid-cols-2 gap-1 mt-auto pt-1">
                          <button
                            onClick={() => handleUseCloudAssetForInpaint(item)}
                            disabled={resolvingId === item.id}
                            className="wb-btn-primary py-1 rounded-md text-[9.5px] font-medium flex items-center justify-center gap-1 cursor-pointer disabled:opacity-50"
                          >
                            {resolvingId === item.id ? (
                              <Loader2 className="w-3 h-3 animate-spin" />
                            ) : (
                              <Paintbrush className="w-3 h-3" />
                            )}
                            实拍图换款
                          </button>
                          <button
                            onClick={() => copyPrompt(item.id, item.promptSnippet)}
                            className="wb-btn-secondary py-1 rounded-md text-[9.5px] flex items-center justify-center gap-1 cursor-pointer"
                            style={{ color: 'var(--accent-brass)' }}
                          >
                            {copiedId === item.id ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                            {copiedId === item.id ? '已复制' : '复制词'}
                          </button>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* TAB 3: 本地 48 种 CMF 材质 */}
          {tab === 'pbr' && (
            <div className="space-y-4">
              <div className="flex flex-wrap gap-1.5">
                {CATEGORIES.map((c) => (
                  <button
                    key={c}
                    onClick={() => setCat(c)}
                    className={`px-2.5 py-1 rounded-full text-[11px] cursor-pointer ${
                      cat === c ? 'wb-btn-primary' : 'wb-btn-secondary'
                    }`}
                  >
                    {c}
                  </button>
                ))}
              </div>
              {visibleMats.length === 0 ? (
                <div
                  className="py-14 px-6 rounded-xl text-center space-y-2"
                  style={{ background: 'var(--bg-base)', border: '1px dashed var(--border-default)', color: 'var(--text-muted)' }}
                >
                  <div className="text-[12.5px] font-medium" style={{ color: 'var(--text-primary)' }}>
                    没有匹配的本地 CMF 材质
                  </div>
                  <div className="text-[11px]">请尝试清空搜索词或切换材质分类。</div>
                  <button
                    onClick={() => {
                      setCat('全部')
                      setSearch('')
                    }}
                    className="wb-btn-secondary mt-1 px-3 py-1 rounded-lg text-[11px] cursor-pointer"
                  >
                    显示全部材质
                  </button>
                </div>
              ) : (
                <div className="grid grid-cols-3 gap-3">
                  {visibleMats.map((m) => (
                  <div
                    key={m.id}
                    className="rounded-xl p-3 flex flex-col gap-2"
                    style={{ background: 'var(--bg-base)', border: '1px solid var(--border-default)' }}
                  >
                    <div className="flex items-center gap-2.5">
                      <div
                        className="w-10 h-10 rounded-lg shrink-0 shadow-inner"
                        style={{ background: m.baseColor, border: '1px solid var(--border-strong)' }}
                      />
                      <div className="min-w-0 flex-1">
                        <div className="text-[12px] font-medium truncate" style={{ color: 'var(--text-primary)' }}>
                          {m.nameZh}
                        </div>
                        <div className="text-[10px] truncate" style={{ color: 'var(--text-muted)' }}>
                          {m.sourceRef}
                          {m.unitPriceCny ? ` · ~¥${m.unitPriceCny}/㎡` : ''}
                        </div>
                      </div>
                    </div>
                    <div className="text-[10px] font-mono tabular-nums" style={{ color: 'var(--text-secondary)' }}>
                      Roughness {m.roughness} · Metal {m.metalness} · {m.tileScaleMm}mm
                    </div>
                    <div className="grid grid-cols-2 gap-1.5 mt-auto">
                      <button
                        onClick={() => {
                          onClose()
                          openInpaintStudio({ initialMaterialId: m.id })
                        }}
                        className="wb-btn-primary py-1 rounded-md text-[10px] flex items-center justify-center gap-1 cursor-pointer"
                      >
                        <Paintbrush className="w-3 h-3" />
                        局部换此材
                      </button>
                      <button
                        onClick={() => copyPrompt(m.id, m.promptSnippet)}
                        className="wb-btn-secondary py-1 rounded-md text-[10px] flex items-center justify-center gap-1 cursor-pointer"
                        style={{ color: 'var(--accent-brass)' }}
                      >
                        {copiedId === m.id ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                        {copiedId === m.id ? '已复制' : '复制控图词'}
                      </button>
                    </div>
                  </div>
                ))}
                </div>
              )}
            </div>
          )}

          {/* TAB 4: 28 款灯具与软装款式 */}
          {tab === 'fixtures' && (
            <div className="space-y-4">
              <div className="flex flex-wrap gap-1.5">
                {FIXTURE_CATS.map((c) => (
                  <button
                    key={c}
                    onClick={() => setFixtureCat(c)}
                    className={`px-2.5 py-1 rounded-full text-[11px] cursor-pointer ${
                      fixtureCat === c ? 'wb-btn-primary' : 'wb-btn-secondary'
                    }`}
                  >
                    {c}
                  </button>
                ))}
              </div>
              {visibleFixtures.length === 0 ? (
                <div
                  className="py-14 px-6 rounded-xl text-center space-y-2"
                  style={{ background: 'var(--bg-base)', border: '1px dashed var(--border-default)', color: 'var(--text-muted)' }}
                >
                  <div className="text-[12.5px] font-medium" style={{ color: 'var(--text-primary)' }}>
                    没有匹配的灯具与软装款式
                  </div>
                  <div className="text-[11px]">请尝试更换搜索词或切回「全部」分类。</div>
                  <button
                    onClick={() => {
                      setFixtureCat('全部')
                      setSearch('')
                    }}
                    className="wb-btn-secondary mt-1 px-3 py-1 rounded-lg text-[11px] cursor-pointer"
                  >
                    显示全部款式
                  </button>
                </div>
              ) : (
                <div className="grid grid-cols-3 gap-3">
                  {visibleFixtures.map((f) => (
                  <div
                    key={f.id}
                    className="rounded-xl p-3 flex flex-col gap-2"
                    style={{ background: 'var(--bg-base)', border: '1px solid var(--border-default)' }}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span
                          className="w-4 h-4 rounded-full inline-block shrink-0"
                          style={{ background: f.accentHex, border: '1px solid rgba(128,128,128,0.35)' }}
                        />
                        <span
                          className="w-3 h-3 rounded-full inline-block shrink-0 -ml-2"
                          style={{ background: f.secondaryHex, border: '1px solid rgba(128,128,128,0.35)' }}
                        />
                        <span className="text-[12px] font-semibold truncate">{f.nameZh}</span>
                      </div>
                      <span
                        className="text-[9.5px] px-1.5 py-0.5 rounded shrink-0"
                        style={{ background: 'var(--accent-brass-soft)', color: 'var(--accent-brass)' }}
                      >
                        {f.tag}
                      </span>
                    </div>
                    <div className="text-[10.5px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                      {f.summary}
                    </div>
                    <div className="grid grid-cols-2 gap-1.5 mt-auto pt-1">
                      <button
                        onClick={() => {
                          onClose()
                          openInpaintStudio({ initialFixtureId: f.id })
                        }}
                        className="wb-btn-primary py-1 rounded-md text-[10px] flex items-center justify-center gap-1 cursor-pointer"
                      >
                        <Paintbrush className="w-3 h-3" />
                        局部换此款
                      </button>
                      <button
                        onClick={() => copyPrompt(f.id, f.promptSnippet)}
                        className="wb-btn-secondary py-1 rounded-md text-[10px] flex items-center justify-center gap-1 cursor-pointer"
                        style={{ color: 'var(--accent-brass)' }}
                      >
                        {copiedId === f.id ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                        {copiedId === f.id ? '已复制' : '复制英文词'}
                      </button>
                    </div>
                  </div>
                ))}
                </div>
              )}
            </div>
          )}

          {/* TAB 5: RAL 国际建筑色卡 (48色) */}
          {tab === 'ral' && (
            <div className="space-y-4">
              <div className="flex flex-wrap gap-1.5">
                {RAL_GROUPS.map((g) => (
                  <button
                    key={g}
                    onClick={() => setRalGroup(g)}
                    className={`px-2.5 py-1 rounded-full text-[11px] cursor-pointer ${
                      ralGroup === g ? 'wb-btn-primary' : 'wb-btn-secondary'
                    }`}
                  >
                    {g}
                  </button>
                ))}
              </div>
              {visibleRal.length === 0 ? (
                <div
                  className="py-14 px-6 rounded-xl text-center space-y-2"
                  style={{ background: 'var(--bg-base)', border: '1px dashed var(--border-default)', color: 'var(--text-muted)' }}
                >
                  <div className="text-[12.5px] font-medium" style={{ color: 'var(--text-primary)' }}>
                    没有匹配的 RAL 建筑色卡
                  </div>
                  <div className="text-[11px]">请尝试清空搜索词或切回「全部」色系。</div>
                  <button
                    onClick={() => {
                      setRalGroup('全部')
                      setSearch('')
                    }}
                    className="wb-btn-secondary mt-1 px-3 py-1 rounded-lg text-[11px] cursor-pointer"
                  >
                    显示全部色卡
                  </button>
                </div>
              ) : (
                <div className="grid grid-cols-4 gap-3">
                  {visibleRal.map((r) => (
                  <div
                    key={r.code}
                    className="rounded-xl overflow-hidden flex flex-col"
                    style={{ background: 'var(--bg-base)', border: '1px solid var(--border-default)' }}
                  >
                    <div className="h-16 w-full relative" style={{ background: r.hex }}>
                      <span className="absolute bottom-1.5 left-2 px-1.5 py-0.5 rounded bg-black/60 text-white text-[9.5px] font-mono">
                        {r.code}
                      </span>
                      <span className="absolute bottom-1.5 right-2 px-1.5 py-0.5 rounded bg-black/50 text-white/90 text-[9px] font-mono">
                        {r.hex}
                      </span>
                    </div>
                    <div className="p-2.5 flex-1 flex flex-col gap-1.5">
                      <div className="text-[12px] font-semibold truncate">{r.nameZh}</div>
                      <div className="text-[9.5px] truncate" style={{ color: 'var(--text-muted)' }}>
                        {r.usage}
                      </div>
                      <div className="grid grid-cols-2 gap-1 mt-auto pt-1">
                        <button
                          onClick={() => {
                            onClose()
                            openInpaintStudio({
                              initialTaskMode: 'material-swap',
                              initialBlendMode: 'strict-lock',
                              initialPrompt: `仅将涂抹区域的墙面/柜门颜色精准替换为国际标准色号「${r.code} ${r.nameZh}」（${r.hex} · ${r.promptSnippet}），保持质感哑光自然、周边家具与光线不变。`
                            })
                          }}
                          className="wb-btn-primary py-1 rounded-md text-[9.5px] flex items-center justify-center gap-1 cursor-pointer"
                        >
                          <Paintbrush className="w-2.5 h-2.5" />
                          局部上色
                        </button>
                        <button
                          onClick={() => copyPrompt(r.code, `${r.code} ${r.nameZh} (${r.hex}): ${r.promptSnippet}`)}
                          className="wb-btn-secondary py-1 rounded-md text-[9.5px] flex items-center justify-center gap-1 cursor-pointer"
                          style={{ color: 'var(--accent-brass)' }}
                        >
                          {copiedId === r.code ? <Check className="w-2.5 h-2.5" /> : <Copy className="w-2.5 h-2.5" />}
                          {copiedId === r.code ? '已复制' : '色号词'}
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
                </div>
              )}
            </div>
          )}

          {/* TAB 6: 离线扩展包 */}
          {tab === 'packs' && (
            <div className="space-y-3">
              <div
                className="rounded-xl p-3.5 text-[12px] leading-relaxed"
                style={{
                  background: 'var(--bg-base)',
                  border: '1px solid var(--accent-brass-border)',
                  color: 'var(--text-secondary)'
                }}
              >
                <strong style={{ color: 'var(--text-primary)' }}>跨平台轻量分发设计：</strong>
                Mac（`.dmg`）与 Windows（`.exe`）安装包默认内置 18 套标杆成片、48 款 CMF 材质、28 款灯具家具与 48 款 RAL 色卡，并可免 Key 在线直连 ambientCG &amp; Poly Haven 3,000+ 开源资产；大体积离线贴图/GLB 包可随时放至{' '}
                <code style={{ color: 'var(--accent-brass)' }}>userData/asset-packs/</code>。
              </div>
              <div className="grid grid-cols-2 gap-3">
                {OFFLINE_ASSET_PACKS.map((p) => (
                  <div
                    key={p.id}
                    className="rounded-xl p-4 flex flex-col justify-between gap-3"
                    style={{ background: 'var(--bg-base)', border: '1px solid var(--border-default)' }}
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[13px] font-semibold" style={{ color: 'var(--text-primary)' }}>
                          {p.title}
                        </span>
                        <span className="text-[10px] px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-500 font-mono">
                          {p.license}
                        </span>
                      </div>
                      <div className="text-[11px] mt-1.5 leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                        {p.description}
                      </div>
                    </div>
                    <div
                      className="flex items-center justify-between text-[10px] pt-2.5"
                      style={{ color: 'var(--text-muted)', borderTop: '1px solid var(--border-subtle)' }}
                    >
                      <span>
                        来源：{p.sourceEcosystem} · {p.itemCount} 项 · ~{p.estimatedSizeMb} MB
                      </span>
                      <span className="font-mono" style={{ color: 'var(--accent-brass)' }}>
                        v{p.version}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* TAB 7: 12 区 BOM */}
          {tab === 'bom' && (
            <div className="space-y-4">
              <div
                className="rounded-xl p-4 space-y-2 text-[12px]"
                style={{ background: 'var(--bg-base)', border: '1px solid var(--border-default)' }}
              >
                <div className="font-semibold" style={{ color: 'var(--text-primary)' }}>
                  全屋 12 功能区家具 BOM &amp; 水电点位施工清单
                </div>
                <p className="text-[11px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                  从当前 3D 场景（FloorplanSceneIR）一键导出 Excel 兼容 UTF-8 BOM 格式的《全屋家具 BOM 清单.csv》《全屋水电点位表.csv》与《Markdown 汇报附表》，自动校验衣柜/橱柜 600mm 进深、餐边柜/玄关柜 400mm 进深以及各功能区开关/16A 专线/网口/地漏点位。
                </p>
                <button
                  onClick={() => {
                    onClose()
                    sendCodePrompt(
                      '请为当前方案一键生成全屋 12 区家具 BOM 明细表与强弱电/给排水点位表，执行 600mm 橱柜与 400mm 餐边柜进深校验，并输出完整工程汇报清单。',
                      'pbr-assets-and-bom-schedule'
                    )
                  }}
                  className="wb-btn-primary mt-2 px-4 py-2 rounded-lg text-xs cursor-pointer"
                >
                  立即通过智能体生成 BOM &amp; 水电施工表
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
