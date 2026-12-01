import React, { useState } from 'react'
import { X, Package, Palette, ClipboardList, Check, Copy, HardDrive } from 'lucide-react'
import {
  CC0_PBR_MATERIALS,
  OFFLINE_ASSET_PACKS,
  type MaterialCategory
} from '../../../shared/assets/pbrMaterialCatalog'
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
  '庭院户外'
]

export const AssetPackAndBomModal: React.FC<Props> = ({ open, onClose }) => {
  const { sendCodePrompt } = useWorkbenchStore()
  const [tab, setTab] = useState<'pbr' | 'packs' | 'bom'>('pbr')
  const [cat, setCat] = useState<'全部' | MaterialCategory>('全部')
  const [copiedId, setCopiedId] = useState<string | null>(null)

  if (!open) return null

  const visibleMats =
    cat === '全部' ? CC0_PBR_MATERIALS : CC0_PBR_MATERIALS.filter((m) => m.category === cat)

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
          className="px-5 py-2.5 flex items-center gap-2 shrink-0"
          style={{ background: 'var(--bg-base)', borderBottom: '1px solid var(--border-default)' }}
        >
          {[
            { id: 'pbr' as const, label: `CC0 PBR 材质库 (${CC0_PBR_MATERIALS.length})`, icon: <Palette className="w-3.5 h-3.5" /> },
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
                      <div className="min-w-0">
                        <div className="text-[12px] font-medium truncate" style={{ color: 'var(--text-primary)' }}>
                          {m.nameZh}
                        </div>
                        <div className="text-[10px] truncate" style={{ color: 'var(--text-muted)' }}>
                          {m.sourceRef}
                        </div>
                      </div>
                    </div>
                    <div className="text-[10px] font-mono tabular-nums" style={{ color: 'var(--text-secondary)' }}>
                      Roughness {m.roughness} · Metal {m.metalness} · {m.tileScaleMm}mm
                    </div>
                    <button
                      onClick={() => copyPrompt(m.id, m.promptSnippet)}
                      className="wb-btn-secondary mt-auto py-1 rounded-md text-[10px] flex items-center justify-center gap-1 cursor-pointer"
                      style={{ color: 'var(--accent-brass)' }}
                    >
                      {copiedId === m.id ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                      {copiedId === m.id ? '已复制材质控图词' : '复制 AI 材质控图词'}
                    </button>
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
