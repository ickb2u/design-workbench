import React from 'react'
import {
  FolderOpen,
  Upload,
  FileImage,
  Box,
  Film,
  Presentation,
  ArrowRightCircle
} from 'lucide-react'
import { useWorkbenchStore } from '../store/useWorkbenchStore'
import { AssetCategory } from '../types/workbench'

const CATEGORIES: Array<{ key: AssetCategory; label: string; icon: React.ReactNode }> = [
  { key: 'floorplans', label: '平面图 / CAD', icon: <FileImage className="w-3.5 h-3.5 text-cyan-400" /> },
  { key: 'models3d', label: '3D 原始模型', icon: <Box className="w-3.5 h-3.5 text-emerald-400" /> },
  { key: 'renders', label: 'AI 效果图', icon: <FileImage className="w-3.5 h-3.5 text-indigo-400" /> },
  { key: 'videos', label: '漫游分镜视频', icon: <Film className="w-3.5 h-3.5 text-fuchsia-400" /> },
  { key: 'presentations', label: '汇报 PPT / 网页', icon: <Presentation className="w-3.5 h-3.5 text-amber-400" /> }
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
    <aside className="w-[228px] shrink-0 h-full bg-[#101218] border-r border-white/10 flex flex-col">
      <div className="p-3 border-b border-white/10 space-y-2">
        <div className="flex items-center justify-between">
          <div className="text-xs font-semibold text-slate-200 truncate">{projectName}</div>
          <button
            onClick={openProjectFolder}
            title="打开本地项目文件夹"
            className="p-1 rounded hover:bg-white/10 text-slate-400 hover:text-slate-200"
          >
            <FolderOpen className="w-3.5 h-3.5" />
          </button>
        </div>
        <div className="grid grid-cols-2 gap-1.5">
          <button
            onClick={() => importLocalAssets('floorplans')}
            className="text-[11px] py-1.5 px-2 rounded-lg bg-indigo-600/80 hover:bg-indigo-500 text-white flex items-center justify-center gap-1"
          >
            <Upload className="w-3 h-3" /> 导入图纸
          </button>
          <button
            onClick={selectProjectDir}
            className="text-[11px] py-1.5 px-2 rounded-lg bg-white/5 hover:bg-white/10 text-slate-300"
          >
            切换项目
          </button>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-2.5 space-y-4">
        {CATEGORIES.map((cat) => {
          const items = assets.filter((a) => a.category === cat.key)
          return (
            <div key={cat.key} className="space-y-1">
              <div className="flex items-center justify-between px-1.5 text-[11px] font-medium text-slate-400">
                <span className="flex items-center gap-1.5">
                  {cat.icon}
                  {cat.label}
                </span>
                <span className="text-[10px] text-slate-500">{items.length}</span>
              </div>

              {items.length === 0 ? (
                <div className="px-2 py-1.5 text-[10px] text-slate-600">暂无资产</div>
              ) : (
                items.map((item) => (
                  <div
                    key={item.id}
                    className="group flex items-center justify-between px-2 py-1.5 rounded-lg hover:bg-white/5 text-[11px] text-slate-300"
                  >
                    <span className="truncate flex-1 pr-1">{item.name}</span>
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
                        className="opacity-0 group-hover:opacity-100 text-indigo-400 hover:text-indigo-300"
                      >
                        <ArrowRightCircle className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                ))
              )}
            </div>
          )
        })}
      </div>
    </aside>
  )
}
