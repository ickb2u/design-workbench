import React, { useMemo, useState } from 'react'
import { X, Package, Palette, ClipboardList, Check, Copy, HardDrive, Lamp, Paintbrush, Search } from 'lucide-react'
import {
  CC0_PBR_MATERIALS,
  OFFLINE_ASSET_PACKS,
  type MaterialCategory
} from '../../../shared/assets/pbrMaterialCatalog'
import {
  FIXTURE_STYLE_CATALOG,
  type FixtureCategory
} from '../../../shared/assets/fixtureStyleCatalog'
import { useWorkbenchStore } from '../store/useWorkbenchStore'

interface Props {
  open: boolean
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

export const AssetPackAndBomModal: React.FC<Props> = ({ open, onClose }) => {
  const { sendCodePrompt, openInpaintStudio } = useWorkbenchStore()
  const [tab, setTab] = useState<'pbr' | 'fixtures' | 'packs' | 'bom'>('pbr')
  const [cat, setCat] = useState<'全部' | MaterialCategory>('全部')
  const [fixtureCat, setFixtureCat] = useState<'全部' | FixtureCategory>('全部')
  const [search, setSearch] = useState('')
  const [copiedId, setCopiedId] = useState<string | null>(null)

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

  if (!open) return null

  const copyPrompt = (id: string, text: string) => {
    navigator.clipboard?.writeText(text).catch(() => {})
    setCopiedId(id)
    setTimeout(() => setCopiedId(null), 1800)
  }

  return (
    <div
      className="fixed inset-0 z-50 bg-black/60 backdrop-blur-md flex items-center justify-center p-6"
      onClick={onClose}
    >
      <div
        className="apple-modal-panel w-full max-w-[960px] h-[80vh] rounded-[20px] flex flex-col overflow-hidden"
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
                CC0 资产包中心 &amp; 全屋 12 区 BOM 水电清单
              </div>
              <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                Mac / Win 轻量安装包架构：基础包极简，离线 PBR 材质与 GLB 模型包支持自主安装与升级
              </div>
            </div>
          </div>
          <button
            onClick={onClose}
            className="wb-btn-secondary p-1.5 rounded-[8px] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Tabs */}
        <div
          className="px-5 py-2.5 flex flex-wrap items-center justify-between gap-2 shrink-0"
          style={{ background: 'var(--bg-base)', borderBottom: '1px solid var(--border-default)' }}
        >
          <div className="flex items-center gap-2 flex-wrap">
            {[
              { id: 'pbr' as const, label: `建筑 CMF 材质库 (${CC0_PBR_MATERIALS.length})`, icon: <Palette className="w-3.5 h-3.5" /> },
              { id: 'fixtures' as const, label: `灯具与软装款式库 (${FIXTURE_STYLE_CATALOG.length})`, icon: <Lamp className="w-3.5 h-3.5" /> },
              { id: 'packs' as const, label: `离线扩展包 (${OFFLINE_ASSET_PACKS.length})`, icon: <HardDrive className="w-3.5 h-3.5" /> },
              { id: 'bom' as const, label: '12 区家具 BOM & 水电点位', icon: <ClipboardList className="w-3.5 h-3.5" /> }
            ].map((t) => (
              <button
                key={t.id}
                onClick={() => setTab(t.id)}
                className={`px-3 py-1.5 rounded-lg text-xs flex items-center gap-1.5 cursor-pointer ${
                  tab === t.id ? 'wb-btn-primary' : 'wb-btn-secondary'
                }`}
              >
                {t.icon}
                {t.label}
              </button>
            ))}
          </div>
          {(tab === 'pbr' || tab === 'fixtures') && (
            <div className="apple-input flex items-center gap-1.5 rounded-lg px-2.5 py-1 w-[210px]">
              <Search className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--text-muted)' }} />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={tab === 'pbr' ? '搜索材质名称...' : '搜索吊灯/家具款式...'}
                className="flex-1 bg-transparent text-[11px] outline-none"
                style={{ color: 'var(--text-primary)' }}
              />
            </div>
          )}
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5">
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
            </div>
          )}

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
              <div className="grid grid-cols-3 gap-3">
                {visibleFixtures.map((f) => (
                  <div
                    key={f.id}
                    className="rounded-xl p-3 flex flex-col gap-2"
                    style={{ background: 'var(--bg-base)', border: '1px solid var(--border-default)' }}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5">
                        <span
                          className="w-4 h-4 rounded-full inline-block"
                          style={{ background: f.accentHex, border: '1px solid rgba(128,128,128,0.35)' }}
                        />
                        <span
                          className="w-3 h-3 rounded-full inline-block -ml-2"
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
            </div>
          )}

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
                Mac（`.dmg`）与 Windows（`.exe`）安装包默认内置 60 款程序化 3D 家具与 24 款 PBR 参数，体积小巧秒装；同事可随时将离线资源包解压或拷贝至{' '}
                <code style={{ color: 'var(--accent-brass)' }}>userData/asset-packs/</code>，实现零重新打包自主升级。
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

          {tab === 'bom' && (
            <div className="space-y-4">
              <div
                className="rounded-xl p-4 space-y-2 text-[12px]"
                style={{ background: 'var(--bg-base)', border: '1px solid var(--border-default)' }}
              >
                <div className="font-semibold" style={{ color: 'var(--text-primary)' }}>
                  全屋 12 大功能区自动算量 &amp; MakeNest 定制柜体模数核查
                </div>
                <p className="text-[11px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                  从当前 3D 场景（FloorplanSceneIR）一键导出 Excel 兼容 UTF-8 BOM 格式的《全屋家具 BOM 清单.csv》《全屋水电点位表.csv》与《Markdown 汇报附表》，自动校验衣柜/橱柜 600mm 进深、餐边柜/玄关柜 400mm 进深以及各功能区开关/16A 专线/网口/地漏点位。
                </p>
                <button
                  onClick={() => {
                    sendCodePrompt(
                      '请基于当前 3D 户型场景，自动生成全屋 12 区家具 BOM 采购清单（含 MakeNest 定制柜体模数核查）与分区域水电点位汇总表，并导出 Excel CSV 与 Markdown 汇报附表。',
                      'pbr-assets-and-bom-schedule'
                    )
                    onClose()
                  }}
                  className="wb-btn-primary mt-2 px-4 py-2 rounded-lg text-xs cursor-pointer"
                >
                  一键触发全屋 12 区 BOM 与水电点位导出
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
