import React, { useMemo, useState } from 'react'
import { X, Search, FolderOpen, Image as ImageIcon, FileText, Film, Layers } from 'lucide-react'
import { useWorkbenchStore } from '../store/useWorkbenchStore'

interface Props {
  open: boolean
  onClose: () => void
}

type OutputTab = 'all' | 'images' | 'videos' | 'docs'

export const OutputsDrawer: React.FC<Props> = ({ open, onClose }) => {
  const { assets, syncImageToCanvas } = useWorkbenchStore()
  const [tab, setTab] = useState<OutputTab>('all')
  const [query, setQuery] = useState('')

  const filtered = useMemo(() => {
    return assets.filter((a) => {
      if (query.trim() && !a.name.toLowerCase().includes(query.trim().toLowerCase())) return false
      if (tab === 'all') return true
      if (tab === 'images') return /\.(png|jpe?g|webp)$/i.test(a.name) || a.category === 'renders'
      if (tab === 'videos') return /\.(mp4|mov|webm)$/i.test(a.name)
      return /\.(pdf|html|dxf|blend|glb|json|md)$/i.test(a.name)
    })
  }, [assets, tab, query])

  if (!open) return null

  return (
    <div className="fixed inset-0 z-40 flex justify-end">
      <div className="fixed inset-0 bg-black/35 backdrop-blur-[2px]" onClick={onClose} />
      <div className="apple-drawer-right relative z-10 h-full w-[360px] flex flex-col">
      <div
        className="h-[52px] shrink-0 px-4 flex items-center justify-between"
        style={{ borderBottom: '1px solid var(--border-default)' }}
      >
        <div className="flex items-center gap-2 text-[13px] font-semibold" style={{ color: 'var(--text-primary)' }}>
          <FolderOpen className="w-4 h-4" style={{ color: 'var(--accent-brass)' }} />
          成果库 / 生成历史
          <span className="text-[10px] font-mono tabular-nums" style={{ color: 'var(--text-muted)' }}>
            ({filtered.length})
          </span>
        </div>
        <button onClick={onClose} className="wb-btn-secondary p-1.5 rounded-[8px] cursor-pointer">
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      <div className="p-3 space-y-2.5" style={{ borderBottom: '1px solid var(--border-subtle)' }}>
        <div className="apple-input flex items-center gap-2 rounded-[10px] px-2.5 py-1.5">
          <Search className="w-3.5 h-3.5" style={{ color: 'var(--text-muted)' }} />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="搜索文件名（如：会客厅、PDF、DXF）..."
            className="flex-1 bg-transparent text-[11px] outline-none"
            style={{ color: 'var(--text-primary)' }}
          />
        </div>
        <div className="grid grid-cols-4 gap-1">
          {[
            { id: 'all' as const, label: '全部', icon: <Layers className="w-3 h-3" /> },
            { id: 'images' as const, label: '图片', icon: <ImageIcon className="w-3 h-3" /> },
            { id: 'videos' as const, label: '视频', icon: <Film className="w-3 h-3" /> },
            { id: 'docs' as const, label: '文档', icon: <FileText className="w-3 h-3" /> }
          ].map((t) => (
            <button
              key={t.id}
              onClick={() => setTab(t.id)}
              className={`py-1 rounded-[7px] text-[11px] flex items-center justify-center gap-1 cursor-pointer ${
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
        {filtered.length === 0 ? (
          <div className="text-center text-[11px] py-12" style={{ color: 'var(--text-muted)' }}>
            暂无匹配成果，生成后将自动归档至此
          </div>
        ) : (
          filtered.map((item) => (
            <div
              key={item.id}
              className="wb-card-interactive rounded-[11px] p-2 flex items-center gap-2.5"
            >
              <div
                className="w-12 h-12 rounded-[8px] overflow-hidden shrink-0 flex items-center justify-center"
                style={{ background: 'var(--bg-canvas)' }}
              >
                {item.previewUrl ? (
                  <img src={item.previewUrl} alt={item.name} className="w-full h-full object-cover" />
                ) : (
                  <FileText className="w-4 h-4" style={{ color: 'var(--text-muted)' }} />
                )}
              </div>
              <div className="min-w-0 flex-1">
                <div className="text-[11px] truncate font-medium" style={{ color: 'var(--text-primary)' }}>
                  {item.name}
                </div>
                <div className="text-[10px] mt-0.5" style={{ color: 'var(--text-muted)' }}>
                  {item.category}
                </div>
              </div>
              {item.previewUrl && (
                <button
                  onClick={() =>
                    syncImageToCanvas({
                      id: item.id,
                      title: item.name,
                      url: item.previewUrl!
                    })
                  }
                  className="wb-btn-primary shrink-0 px-2.5 py-1 rounded-[7px] text-[10px] cursor-pointer"
                >
                  上画布
                </button>
              )}
            </div>
          ))
        )}
      </div>
      </div>
    </div>
  )
}
