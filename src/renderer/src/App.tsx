import React, { useEffect } from 'react'
import { Cpu, Workflow, Columns2, Settings, Sparkles } from 'lucide-react'
import { useWorkbenchStore } from './store/useWorkbenchStore'
import { Sidebar } from './components/Sidebar'
import { CodeModePanel } from './components/CodeModePanel'
import { CanvasWorkspace } from './components/CanvasWorkspace'
import { SettingsModal } from './components/SettingsModal'
import { Studio3DModal } from './components/studio3d/Studio3DModal'

export const App: React.FC = () => {
  const { viewMode, setViewMode, setSettingsOpen, initWorkspace } = useWorkbenchStore()

  useEffect(() => {
    initWorkspace()
  }, [initWorkspace])

  return (
    <div className="h-screen w-screen flex flex-col bg-[#0a0b0f] text-slate-100 overflow-hidden">
      {/* 顶部跨平台标题栏（兼容 macOS 红绿灯与 Windows） */}
      <header className="app-drag-region h-12 shrink-0 px-4 pl-20 bg-[#101218] border-b border-white/10 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <div className="w-6 h-6 rounded-lg bg-gradient-to-br from-indigo-500 to-cyan-400 flex items-center justify-center shadow">
            <Sparkles className="w-3.5 h-3.5 text-white" />
          </div>
          <span className="text-sm font-bold tracking-wide">造境工作台</span>
          <span className="text-[10px] px-1.5 py-0.5 rounded bg-white/5 text-slate-400">v0.1 Desktop</span>
        </div>

        {/* 双引擎模式切换器 */}
        <div className="app-no-drag flex items-center gap-1 p-1 rounded-xl bg-[#0a0b0f] border border-white/10">
          <button
            onClick={() => setViewMode('code')}
            className={`px-3 py-1 rounded-lg text-xs font-medium flex items-center gap-1.5 transition ${
              viewMode === 'code' ? 'bg-indigo-600 text-white shadow' : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <Cpu className="w-3.5 h-3.5" /> Code 模式
          </button>
          <button
            onClick={() => setViewMode('split')}
            className={`px-3 py-1 rounded-lg text-xs font-medium flex items-center gap-1.5 transition ${
              viewMode === 'split' ? 'bg-indigo-600 text-white shadow' : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <Columns2 className="w-3.5 h-3.5" /> 双屏联动
          </button>
          <button
            onClick={() => setViewMode('canvas')}
            className={`px-3 py-1 rounded-lg text-xs font-medium flex items-center gap-1.5 transition ${
              viewMode === 'canvas' ? 'bg-indigo-600 text-white shadow' : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <Workflow className="w-3.5 h-3.5" /> 自由画布
          </button>
        </div>

        <div className="app-no-drag flex items-center gap-2">
          <button
            onClick={() => setSettingsOpen(true)}
            className="px-2.5 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-xs text-slate-300 flex items-center gap-1.5"
          >
            <Settings className="w-3.5 h-3.5" /> 模型与桥接配置
          </button>
        </div>
      </header>

      {/* 主工作区 */}
      <main className="flex-1 flex min-h-0 overflow-hidden">
        <Sidebar />

        <div className="flex-1 flex min-w-0">
          {(viewMode === 'code' || viewMode === 'split') && (
            <div className={viewMode === 'split' ? 'w-[42%] min-w-[380px] h-full' : 'w-full h-full'}>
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
    </div>
  )
}

export default App
