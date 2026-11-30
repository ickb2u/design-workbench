import React, { useEffect, useState } from 'react'
import { Cpu, Workflow, Columns2, Settings, Presentation, Compass, Layers, FolderOpen, Package } from 'lucide-react'
import { useWorkbenchStore } from './store/useWorkbenchStore'
import { Sidebar } from './components/Sidebar'
import { CodeModePanel } from './components/CodeModePanel'
import { CanvasWorkspace } from './components/CanvasWorkspace'
import { SettingsModal } from './components/SettingsModal'
import { Studio3DModal } from './components/studio3d/Studio3DModal'
import { IntegratedWorkflowModal } from './components/IntegratedWorkflowModal'
import { OutputsDrawer } from './components/OutputsDrawer'
import { AssetPackAndBomModal } from './components/AssetPackAndBomModal'

export const App: React.FC = () => {
  const { viewMode, setViewMode, setSettingsOpen, initWorkspace, projectName, projectSession, assets } =
    useWorkbenchStore()
  const [exportingDeck, setExportingDeck] = useState(false)
  const [integratedOpen, setIntegratedOpen] = useState(false)
  const [outputsOpen, setOutputsOpen] = useState(false)
  const [assetPackOpen, setAssetPackOpen] = useState(false)

  useEffect(() => {
    initWorkspace()
  }, [initWorkspace])

  const handleExportDeck = async () => {
    if (!window.workbenchApi || !projectSession) return
    setExportingDeck(true)
    try {
      const floorplan = assets.find((a) => a.category === 'floorplans' && a.previewUrl)
      const renders = assets
        .filter((a) => a.category === 'renders' && a.previewUrl)
        .slice(0, 8)
        .map((a) => ({ title: a.name.replace(/\.png$/i, ''), url: a.previewUrl! }))

      await window.workbenchApi.workspace.exportPresentationHtml(
        {
          title: `${projectName} · 空间设计提案`,
          subtitle: 'QUIET IS NOT EMPTY · 全链路 AI 辅助空间表现与 3D 结构交付',
          floorplanUrl: floorplan?.previewUrl,
          renders,
          openInBrowser: true
        },
        projectSession
      )
    } finally {
      setExportingDeck(false)
    }
  }

  return (
    <div className="h-screen w-screen flex flex-col bg-[#09090b] text-[#f4f4f5] overflow-hidden">
      {/* 极简工业级顶栏（Obsidian & Warm Brass） */}
      <header className="app-drag-region h-13 py-2 shrink-0 px-4 pl-20 bg-[#0e0e11] border-b border-white/[0.07] flex items-center justify-between">
        <div className="flex items-center gap-2.5">
          <div className="w-7 h-7 rounded-lg bg-[#1b1b21] border border-[#d4b483]/35 flex items-center justify-center shadow-inner">
            <Compass className="w-3.5 h-3.5 text-[#d4b483]" />
          </div>
          <div className="flex items-baseline gap-2">
            <span className="font-editorial text-[15px] font-semibold tracking-wider text-[#f4f4f5]">造境</span>
            <span className="text-[10px] tracking-[0.22em] uppercase text-[#a1a1aa]">STUDIO</span>
          </div>
        </div>

        {/* 精密三态分段控制器 */}
        <div className="app-no-drag flex items-center gap-0.5 p-1 rounded-full bg-[#141418] border border-white/[0.08]">
          {[
            { id: 'code' as const, label: '智能体', icon: <Cpu className="w-3.5 h-3.5" /> },
            { id: 'split' as const, label: '双屏协同', icon: <Columns2 className="w-3.5 h-3.5" /> },
            { id: 'canvas' as const, label: '无限画布', icon: <Workflow className="w-3.5 h-3.5" /> }
          ].map((tab) => {
            const active = viewMode === tab.id
            return (
              <button
                key={tab.id}
                onClick={() => setViewMode(tab.id)}
                className={`px-3.5 py-1 rounded-full text-xs font-medium flex items-center gap-1.5 transition-all cursor-pointer ${
                  active
                    ? 'bg-[#d4b483] text-[#09090b] shadow-sm'
                    : 'text-[#a1a1aa] hover:text-[#f4f4f5]'
                }`}
              >
                {tab.icon}
                <span>{tab.label}</span>
              </button>
            )
          })}
        </div>

        <div className="app-no-drag flex items-center gap-2">
          <button
            onClick={() => setIntegratedOpen(true)}
            className="px-3 py-1.5 rounded-lg bg-[#d4b483]/18 hover:bg-[#d4b483]/28 border border-[#d4b483]/45 text-xs text-[#f0d8ab] font-medium flex items-center gap-1.5 transition cursor-pointer"
          >
            <Layers className="w-3.5 h-3.5" />
            <span>4 阶段集成流</span>
          </button>
          <button
            onClick={() => setAssetPackOpen(true)}
            className="px-2.5 py-1.5 rounded-lg bg-[#141418] hover:bg-[#1b1b21] border border-white/[0.08] text-xs text-[#d4d4d8] flex items-center gap-1.5 transition cursor-pointer"
          >
            <Package className="w-3.5 h-3.5 text-[#d4b483]" />
            <span>资产包 &amp; BOM</span>
          </button>
          <button
            onClick={() => setOutputsOpen((v) => !v)}
            className="px-2.5 py-1.5 rounded-lg bg-[#141418] hover:bg-[#1b1b21] border border-white/[0.08] text-xs text-[#d4d4d8] flex items-center gap-1.5 transition cursor-pointer"
          >
            <FolderOpen className="w-3.5 h-3.5 text-[#d4b483]" />
            <span>成果库</span>
          </button>
          <button
            onClick={handleExportDeck}
            disabled={exportingDeck}
            className="px-3 py-1.5 rounded-lg bg-[#d4b483]/12 hover:bg-[#d4b483]/20 border border-[#d4b483]/30 text-xs text-[#e4c99b] font-medium flex items-center gap-1.5 transition cursor-pointer disabled:opacity-50"
          >
            <Presentation className="w-3.5 h-3.5" />
            <span>{exportingDeck ? '生成提案中...' : '导出提案 PPT'}</span>
          </button>
          <button
            onClick={() => setSettingsOpen(true)}
            className="px-3 py-1.5 rounded-lg bg-[#141418] hover:bg-[#1b1b21] border border-white/[0.08] text-xs text-[#d4d4d8] flex items-center gap-1.5 transition cursor-pointer"
          >
            <Settings className="w-3.5 h-3.5 text-[#a1a1aa]" />
            <span>算力与桥接</span>
          </button>
        </div>
      </header>

      {/* 主工作区 */}
      <main className="flex-1 flex min-h-0 overflow-hidden">
        <Sidebar />

        <div className="flex-1 flex min-w-0">
          {(viewMode === 'code' || viewMode === 'split') && (
            <div className={viewMode === 'split' ? 'w-[41%] min-w-[390px] h-full' : 'w-full h-full'}>
              <CodeModePanel />
            </div>
          )}

          {(viewMode === 'canvas' || viewMode === 'split') && (
            <div className="flex-1 h-full min-w-0">
              <CanvasWorkspace />
            </div>
          )}
        </div>
      </main>

      <SettingsModal />
      <Studio3DModal />
      <IntegratedWorkflowModal open={integratedOpen} onClose={() => setIntegratedOpen(false)} />
      <OutputsDrawer open={outputsOpen} onClose={() => setOutputsOpen(false)} />
      <AssetPackAndBomModal open={assetPackOpen} onClose={() => setAssetPackOpen(false)} />
    </div>
  )
}

export default App
