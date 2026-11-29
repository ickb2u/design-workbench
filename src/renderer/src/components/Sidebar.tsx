import React from 'react'
import {
  FolderOpen,
  Upload,
  FileImage,
  Box,
  Film,
  Presentation,
  ArrowUpRight,
  FolderSync
} from 'lucide-react'
import { useWorkbenchStore } from '../store/useWorkbenchStore'
import { AssetCategory } from '../types/workbench'

const CATEGORIES: Array<{ key: AssetCategory; label: string; icon: React.ReactNode }> = [
  { key: 'floorplans', label: '平面图 / CAD', icon: <FileImage className="w-3.5 h-3.5 text-[#5eead4]" /> },
  { key: 'models3d', label: '3D 原始模型', icon: <Box className="w-3.5 h-3.5 text-[#6ee7b7]" /> },
  { key: 'renders', label: '空间效果图', icon: <FileImage className="w-3.5 h-3.5 text-[#d4b483]" /> },
  { key: 'videos', label: '漫游与草稿', icon: <Film className="w-3.5 h-3.5 text-[#a1a1aa]" /> },
  { key: 'presentations', label: '提案汇报', icon: <Presentation className="w-3.5 h-3.5 text-[#a1a1aa]" /> }
]

export const Sidebar: React.FC = () => {
  const {
    projectName,
    assets,
    selectProjectDir,
    openProjectFolder,
    importLocalAssets,
    syncImageToCanvas
  } = useWorkbenchStore()

  return (
    <aside className="w-[244px] shrink-0 h-full bg-[#0e0e11] border-r border-white/[0.07] flex flex-col">
      {/* 项目头部 */}
      <div className="p-3.5 border-b border-white/[0.07] space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="text-[10px] uppercase tracking-[0.18em] text-[#71717a]">Workspace</div>
            <div className="text-[13px] font-medium text-[#f4f4f5] truncate mt-0.5">{projectName}</div>
          </div>
          <button
            onClick={openProjectFolder}
            title="在访达/资源管理器中打开"
            className="p-1.5 rounded-lg bg-[#141418] hover:bg-[#1b1b21] border border-white/[0.07] text-[#a1a1aa] hover:text-[#f4f4f5] transition cursor-pointer"
          >
            <FolderOpen className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <button
            onClick={() => importLocalAssets('floorplans')}
            className="text-xs py-1.5 px-2.5 rounded-lg bg-[#d4b483] hover:bg-[#e4c99b] text-[#09090b] font-medium flex items-center justify-center gap-1.5 transition cursor-pointer"
          >
            <Upload className="w-3.5 h-3.5" /> 导入图纸
          </button>
          <button
            onClick={selectProjectDir}
            className="text-xs py-1.5 px-2.5 rounded-lg bg-[#141418] hover:bg-[#1b1b21] border border-white/[0.08] text-[#d4d4d8] flex items-center justify-center gap-1.5 transition cursor-pointer"
          >
            <FolderSync className="w-3.5 h-3.5 text-[#a1a1aa]" /> 切换
          </button>
        </div>
      </div>

      {/* 分类资产树 */}
      <div className="flex-1 overflow-y-auto px-3 py-3.5 space-y-5">
        {CATEGORIES.map((cat) => {
          const items = assets.filter((a) => a.category === cat.key)
          return (
            <div key={cat.key} className="space-y-1.5">
              <div className="flex items-center justify-between px-1.5">
                <span className="flex items-center gap-2 text-[11px] font-medium text-[#a1a1aa] tracking-wide">
                  {cat.icon}
                  {cat.label}
                </span>
                <span className="text-[10px] font-mono tabular-nums text-[#71717a]">{items.length}</span>
              </div>

              {items.length === 0 ? (
                <div className="px-2 py-1 text-[11px] text-[#52525b]">暂无文件</div>
              ) : (
                <div className="space-y-1">
                  {items.map((item) => (
                    <div
                      key={item.id}
                      className="group flex items-center gap-2 px-2 py-1.5 rounded-lg hover:bg-[#1b1b21] transition"
                    >
                      {item.previewUrl ? (
                        <img
                          src={item.previewUrl}
                          alt={item.name}
                          className="w-7 h-7 rounded object-cover border border-white/10 shrink-0 bg-[#09090b]"
                        />
                      ) : (
                        <div className="w-7 h-7 rounded bg-[#141418] border border-white/[0.07] flex items-center justify-center shrink-0 text-[#71717a]">
                          {cat.icon}
                        </div>
                      )}
                      <span className="text-xs text-[#d4d4d8] truncate flex-1">{item.name}</span>
                      {item.previewUrl && (
                        <button
                          onClick={() =>
                            syncImageToCanvas({
                              id: item.id,
                              title: item.name,
                              url: item.previewUrl!
                            })
                          }
                          title="发送到无限画布"
                          className="opacity-0 group-hover:opacity-100 p-1 rounded bg-[#d4b483]/15 text-[#d4b483] hover:bg-[#d4b483] hover:text-[#09090b] transition cursor-pointer"
                        >
                          <ArrowUpRight className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )
        })}
      </div>
    </aside>
  )
}
