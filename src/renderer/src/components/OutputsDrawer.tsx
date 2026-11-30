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
    <div className="fixed inset-y-0 right-0 z-40 w-[360px] bg-[#0f0f13] border-l border-white/[0.08] shadow-2xl flex flex-col">
      <div className="h-13 px-4 border-b border-white/[0.08] flex items-center justify-between">
        <div className="flex items-center gap-2 text-[13px] font-semibold text-[#f4f4f5]">
          <FolderOpen className="w-4 h-4 text-[#d4b483]" />
          成果库 / 生成历史
          <span className="text-[10px] font-mono text-[#71717a]">({filtered.length})</span>
        </div>
        <button
          onClick={onClose}
          className="p-1 rounded-lg hover:bg-white/[0.08] text-[#a1a1aa] hover:text-white cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="p-3 space-y-2.5 border-b border-white/[0.06]">
        <div className="flex items-center gap-2 bg-[#17171d] border border-white/[0.08] rounded-lg px-2.5 py-1.5">
          <Search className="w-3.5 h-3.5 text-[#71717a]" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="搜索文件名（如：会客厅、PDF、DXF）..."
            className="flex-1 bg-transparent text-[11px] text-[#f4f4f5] outline-none"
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
              className={`py-1 rounded-md text-[11px] flex items-center justify-center gap-1 cursor-pointer transition ${
                tab === t.id
                  ? 'bg-[#d4b483] text-[#09090b] font-semibold'
                  : 'bg-[#17171d] text-[#a1a1aa] hover:text-white'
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
          <div className="text-center text-[11px] text-[#71717a] py-12">暂无匹配成果，生成后将自动归档至此</div>
        ) : (
          filtered.map((item) => (
            <div
              key={item.id}
              className="rounded-lg bg-[#16161c] border border-white/[0.07] p-2 flex items-center gap-2.5 hover:border-[#d4b483]/35 transition"
            >
              <div className="w-12 h-12 rounded bg-[#0c0c0f] overflow-hidden shrink-0 flex items-center justify-center">
                {item.previewUrl ? (
                  <img src={item.previewUrl} alt={item.name} className="w-full h-full object-cover" />
                ) : (
                  <FileText className="w-4 h-4 text-[#71717a]" />
                )}
              </div>
              <div className="min-w-0 flex-1">
                <div className="text-[11px] text-[#f4f4f5] truncate font-medium">{item.name}</div>
                <div className="text-[10px] text-[#71717a] mt-0.5">{item.category}</div>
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
                  className="shrink-0 px-2 py-1 rounded bg-[#d4b483]/15 hover:bg-[#d4b483]/25 text-[10px] text-[#d4b483] cursor-pointer"
                >
                  上画布
                </button>
              )}
            </div>
          ))
        )}
      </div>
    </div>
  )
}
