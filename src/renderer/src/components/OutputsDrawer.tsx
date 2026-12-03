import React, { useMemo, useState } from 'react'
import {
  X,
  Search,
  FolderOpen,
  Image as ImageIcon,
  FileText,
  Film,
  Layers,
  Paintbrush,
  Columns2,
  CheckCircle2,
  Star,
  Sparkles,
  Loader2
} from 'lucide-react'
import { useWorkbenchStore } from '../store/useWorkbenchStore'

interface Props {
  open: boolean
  onClose: () => void
}

type OutputTab = 'all' | 'images' | 'videos' | 'docs' | 'approved'

const CATEGORY_LABELS: Record<string, string> = {
  floorplans: '平面图 / CAD',
  models3d: '3D 模型',
  renders: '效果图',
  videos: '漫游视频',
  presentations: '交付提案'
}

export const OutputsDrawer: React.FC<Props> = ({ open, onClose }) => {
  const {
    assets,
    assetStatuses,
    syncImageToCanvas,
    openInpaintStudio,
    openCompareLightbox,
    loadSampleVillaProject,
    pushToast
  } = useWorkbenchStore()
  const [tab, setTab] = useState<OutputTab>('all')
  const [query, setQuery] = useState('')
  const [loadingSample, setLoadingSample] = useState(false)

  const handleLoadSampleVilla = async () => {
    if (loadingSample) return
    setLoadingSample(true)
    try {
      await loadSampleVillaProject()
    } finally {
      setLoadingSample(false)
    }
  }

  const filtered = useMemo(() => {
    return assets.filter((a) => {
      if (query.trim() && !a.name.toLowerCase().includes(query.trim().toLowerCase())) return false
      if (tab === 'all') return true
      if (tab === 'approved') return assetStatuses[a.id] === 'approved'
      if (tab === 'images') return Boolean(a.previewUrl) && (/\.(png|jpe?g|webp)$/i.test(a.name) || a.category === 'renders')
      if (tab === 'videos') return /\.(mp4|mov|webm)$/i.test(a.name)
      return /\.(pdf|html|dxf|blend|glb|json|md)$/i.test(a.name)
    })
  }, [assets, assetStatuses, tab, query])

  if (!open) return null

  return (
    <div className="fixed inset-0 z-40 flex justify-end">
      <div className="fixed inset-0 bg-black/35 backdrop-blur-[2px]" onClick={onClose} />
      <div className="apple-drawer-right relative z-10 h-full w-[410px] flex flex-col">
        <div
          className="h-[52px] shrink-0 px-4 flex items-center justify-between gap-2"
          style={{ borderBottom: '1px solid var(--border-default)' }}
        >
          <div className="flex items-center gap-2 text-[13px] font-semibold" style={{ color: 'var(--text-primary)' }}>
            <FolderOpen className="w-4 h-4" style={{ color: 'var(--accent-brass)' }} />
            成果库 / 生成历史
            <span className="text-[10px] font-mono tabular-nums" style={{ color: 'var(--text-muted)' }}>
              ({filtered.length})
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              onClick={() => openCompareLightbox({ mode: 'compare' })}
              className="wb-btn-secondary px-2 py-1 rounded-[8px] text-[10.5px] flex items-center gap-1 cursor-pointer"
              title="打开双图拉杆对比审图灯箱"
            >
              <Columns2 className="w-3 h-3" style={{ color: 'var(--accent-brass)' }} />
              拉杆对比
            </button>
            <button onClick={onClose} className="wb-btn-secondary p-1.5 rounded-[8px] cursor-pointer">
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        <div className="p-3 space-y-2.5" style={{ borderBottom: '1px solid var(--border-subtle)' }}>
          <div className="apple-input flex items-center gap-2 rounded-[10px] px-2.5 py-1.5">
            <Search className="w-3.5 h-3.5" style={{ color: 'var(--text-muted)' }} />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="搜索文件名（如：会客厅、局部精修、PDF、DXF）..."
              className="flex-1 bg-transparent text-[11px] outline-none"
              style={{ color: 'var(--text-primary)' }}
            />
          </div>
          <div className="grid grid-cols-5 gap-1">
            {[
              { id: 'all' as const, label: '全部', icon: <Layers className="w-3 h-3" /> },
              { id: 'images' as const, label: '图片', icon: <ImageIcon className="w-3 h-3" /> },
              { id: 'approved' as const, label: '已定稿', icon: <CheckCircle2 className="w-3 h-3" /> },
              { id: 'videos' as const, label: '视频', icon: <Film className="w-3 h-3" /> },
              { id: 'docs' as const, label: '文档', icon: <FileText className="w-3 h-3" /> }
            ].map((t) => (
              <button
                key={t.id}
                onClick={() => setTab(t.id)}
                className={`py-1 rounded-[7px] text-[10.5px] flex items-center justify-center gap-1 cursor-pointer ${
                  tab === t.id ? 'wb-btn-primary' : 'wb-btn-secondary'
                }`}
              >
                {t.icon}
                {t.label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-3 space-y-2">
          {!query.trim() && !assets.some((a) => a.category === 'renders' && Boolean(a.previewUrl)) && filtered.length > 0 && (
            <div
              className="rounded-[11px] p-2.5 flex items-center justify-between gap-2"
              style={{ background: 'var(--bg-surface)', border: '1px solid var(--accent-brass-border)' }}
            >
              <span className="text-[10.5px] leading-snug" style={{ color: 'var(--text-secondary)' }}>
                尚无实景效果图，可 1 键导入 6 张标杆别墅全案
              </span>
              <button
                type="button"
                onClick={handleLoadSampleVilla}
                disabled={loadingSample}
                className="wb-btn-primary px-2.5 py-1.5 rounded-[8px] text-[10.5px] font-semibold shrink-0 inline-flex items-center gap-1 cursor-pointer disabled:opacity-60"
              >
                {loadingSample ? <Loader2 className="w-3 h-3 animate-spin" /> : <Sparkles className="w-3 h-3" />}
                <span>✦ 载入示例别墅</span>
              </button>
            </div>
          )}
          {filtered.length === 0 ? (
            <div className="text-center text-[11px] py-10 px-4 space-y-3" style={{ color: 'var(--text-muted)' }}>
              <div>
                {assets.length === 0
                  ? '暂无项目成果，生成、局部精修或一键载入示例别墅后将自动归档至此'
                  : '暂无匹配成果，生成或局部精修后将自动归档至此'}
              </div>
              {!query.trim() && (assets.length === 0 || tab === 'images') && (
                <button
                  type="button"
                  onClick={handleLoadSampleVilla}
                  disabled={loadingSample}
                  className="wb-btn-primary mx-auto px-3.5 py-2 rounded-[9px] text-[11.5px] font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60"
                >
                  {loadingSample ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                      <span>正在载入示例别墅...</span>
                    </>
                  ) : (
                    <>
                      <Sparkles className="w-3.5 h-3.5 shrink-0" />
                      <span>✦ 载入示例别墅全案</span>
                    </>
                  )}
                </button>
              )}
            </div>
          ) : (
            filtered.map((item) => {
              const status = assetStatuses[item.id]
              return (
                <div
                  key={item.id}
                  className="wb-card-interactive rounded-[11px] p-2.5 space-y-2"
                >
                  <div className="flex items-center gap-2.5">
                    <div
                      onClick={() => {
                        if (item.previewUrl) {
                          openCompareLightbox({
                            primaryUrl: item.previewUrl,
                            primaryTitle: item.name,
                            primaryAssetId: item.id,
                            mode: 'inspect'
                          })
                        }
                      }}
                      className="w-14 h-12 rounded-[8px] overflow-hidden shrink-0 flex items-center justify-center cursor-pointer relative group"
                      style={{ background: 'var(--bg-canvas)' }}
                      title="点击全屏高清审图 & 批注"
                    >
                      {item.previewUrl ? (
                        <img src={item.previewUrl} alt={item.name} className="w-full h-full object-cover group-hover:scale-105 transition-transform" />
                      ) : (
                        <FileText className="w-4 h-4" style={{ color: 'var(--text-muted)' }} />
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <div className="text-[11.5px] truncate font-medium flex-1" style={{ color: 'var(--text-primary)' }}>
                          {item.name}
                        </div>
                        {status === 'approved' && (
                          <span className="shrink-0 px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-500 text-[9px] font-semibold flex items-center gap-0.5">
                            <CheckCircle2 className="w-2.5 h-2.5" /> 定稿
                          </span>
                        )}
                        {status === 'candidate' && (
                          <span className="shrink-0 px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-500 text-[9px] font-semibold flex items-center gap-0.5">
                            <Star className="w-2.5 h-2.5" /> 候选
                          </span>
                        )}
                      </div>
                      <div className="text-[10px] mt-0.5" style={{ color: 'var(--text-muted)' }}>
                        {CATEGORY_LABELS[item.category] || item.category}
                      </div>
                    </div>
                  </div>

                  {item.previewUrl && (
                    <div className="grid grid-cols-3 gap-1.5 pt-1" style={{ borderTop: '1px solid var(--border-subtle)' }}>
                      <button
                        onClick={() =>
                          openInpaintStudio({
                            imageUrl: item.previewUrl!,
                            title: item.name.replace(/\.[^.]+$/, '')
                          })
                        }
                        className="wb-btn-primary py-1 rounded-[7px] text-[10px] font-medium flex items-center justify-center gap-1 cursor-pointer"
                      >
                        <Paintbrush className="w-3 h-3" />
                        局部重绘
                      </button>
                      <button
                        onClick={() =>
                          openCompareLightbox({
                            primaryUrl: item.previewUrl!,
                            primaryTitle: item.name,
                            primaryAssetId: item.id,
                            mode: 'inspect'
                          })
                        }
                        className="wb-btn-secondary py-1 rounded-[7px] text-[10px] flex items-center justify-center gap-1 cursor-pointer"
                      >
                        <Columns2 className="w-3 h-3" />
                        审图对比
                      </button>
                      <button
                        onClick={() => {
                          syncImageToCanvas({
                            id: item.id,
                            title: item.name,
                            url: item.previewUrl!
                          })
                          pushToast({
                            kind: 'info',
                            title: '已加入无限画布',
                            detail: item.name
                          })
                        }}
                        className="wb-btn-secondary py-1 rounded-[7px] text-[10px] cursor-pointer"
                      >
                        入画布
                      </button>
                    </div>
                  )}
                </div>
              )
            })
          )}
        </div>
      </div>
    </div>
  )
}
