import React, { useEffect, useState } from 'react'
import { Cpu, Workflow, Columns2, Settings, Presentation, Compass, Layers, FolderOpen, Package, Palette, Users, LogOut } from 'lucide-react'
import { useWorkbenchStore } from './store/useWorkbenchStore'
import { useAuthStore } from './store/useAuthStore'
import { Sidebar } from './components/Sidebar'
import { CodeModePanel } from './components/CodeModePanel'
import { CanvasWorkspace } from './components/CanvasWorkspace'
import { SettingsModal } from './components/SettingsModal'
import { Studio3DModal } from './components/studio3d/Studio3DModal'
import { IntegratedWorkflowModal } from './components/IntegratedWorkflowModal'
import { OutputsDrawer } from './components/OutputsDrawer'
import { AssetPackAndBomModal } from './components/AssetPackAndBomModal'
import { LoginScreen } from './components/LoginScreen'
import { UserManagementModal } from './components/UserManagementModal'

type WorkbenchSkin = 'obsidian-brass' | 'ivory-studio' | 'emerald-gallery' | 'graphite-cyan'

const WORKBENCH_SKINS: Array<{ id: WorkbenchSkin; name: string; swatch: string; desc: string }> = [
  { id: 'obsidian-brass', name: '黑金曜石', swatch: '#d4b483', desc: '经典奢华暗黑画廊' },
  { id: 'ivory-studio', name: '极简宣纸', swatch: '#f5f3ee', desc: '白天汇报明亮纸感' },
  { id: 'emerald-gallery', name: '松江墨翠', swatch: '#1d4d3a', desc: '新江南东方静谧' },
  { id: 'graphite-cyan', name: '工业冷灰', swatch: '#38bdf8', desc: 'CAD / BIM 极客蓝图' }
]

export const App: React.FC = () => {
  const { viewMode, setViewMode, setSettingsOpen, initWorkspace, projectName, projectSession, assets } =
    useWorkbenchStore()
  const { session, logout } = useAuthStore()
  const [exportingDeck, setExportingDeck] = useState(false)
  const [integratedOpen, setIntegratedOpen] = useState(false)
  const [outputsOpen, setOutputsOpen] = useState(false)
  const [assetPackOpen, setAssetPackOpen] = useState(false)
  const [userMgmtOpen, setUserMgmtOpen] = useState(false)
  const [skinMenuOpen, setSkinMenuOpen] = useState(false)
  const [skin, setSkin] = useState<WorkbenchSkin>(() => {
    const saved = typeof window !== 'undefined' ? window.localStorage.getItem('wb-skin') : null
    return (saved as WorkbenchSkin) || 'obsidian-brass'
  })

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', skin)
    window.localStorage.setItem('wb-skin', skin)
  }, [skin])

  useEffect(() => {
    if (session) initWorkspace()
  }, [initWorkspace, session])

  if (!session) {
    return <LoginScreen />
  }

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
    <div
      className="h-screen w-screen flex flex-col overflow-hidden transition-colors duration-200"
      style={{ background: 'var(--bg-canvas)', color: 'var(--text-primary)' }}
    >
      {/* 极简工业级顶栏（多皮肤自适应 + 分组微质感按钮） */}
      <header className="wb-header app-drag-region h-13 py-2 shrink-0 px-4 pl-20 flex items-center justify-between">
        <div className="flex items-center gap-2.5">
          <div
            className="w-7 h-7 rounded-lg flex items-center justify-center shadow-inner"
            style={{ background: 'var(--bg-surface)', border: '1px solid var(--accent-brass-border)' }}
          >
            <Compass className="w-3.5 h-3.5" style={{ color: 'var(--accent-brass)' }} />
          </div>
          <div className="flex items-baseline gap-2">
            <span className="font-editorial text-[15px] font-semibold tracking-wider">造境</span>
            <span className="text-[10px] tracking-[0.22em] uppercase" style={{ color: 'var(--text-secondary)' }}>
              STUDIO
            </span>
          </div>
        </div>

        {/* 精密三态分段控制器 */}
        <div className="wb-seg-track app-no-drag flex items-center gap-0.5 p-1 rounded-full">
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
                className={`px-3.5 py-1 rounded-full text-xs flex items-center gap-1.5 transition-all cursor-pointer ${
                  active ? 'wb-btn-primary' : 'hover:opacity-100 opacity-75'
                }`}
                style={active ? undefined : { color: 'var(--text-secondary)' }}
              >
                {tab.icon}
                <span>{tab.label}</span>
              </button>
            )
          })}
        </div>

        <div className="app-no-drag flex items-center gap-2 relative">
          {/* 主操作高光按钮 */}
          <button
            onClick={() => setIntegratedOpen(true)}
            className="wb-btn-primary px-3 py-1.5 rounded-lg text-xs flex items-center gap-1.5 cursor-pointer"
          >
            <Layers className="w-3.5 h-3.5" />
            <span>4 阶段集成流</span>
          </button>

          {/* 精炼分组工具条 */}
          <div className="wb-tool-group">
            <button onClick={() => setAssetPackOpen(true)} className="wb-tool-item cursor-pointer" title="CC0 资产包 & 12区 BOM">
              <Package className="w-3.5 h-3.5" style={{ color: 'var(--accent-brass)' }} />
              <span>资产 &amp; BOM</span>
            </button>
            <button onClick={() => setOutputsOpen((v) => !v)} className="wb-tool-item cursor-pointer" title="成果库 / 生成历史">
              <FolderOpen className="w-3.5 h-3.5" style={{ color: 'var(--accent-brass)' }} />
              <span>成果库</span>
            </button>
            <button
              onClick={handleExportDeck}
              disabled={exportingDeck}
              className="wb-tool-item cursor-pointer disabled:opacity-50"
              title="导出暗黑画廊交互式提案"
            >
              <Presentation className="w-3.5 h-3.5" style={{ color: 'var(--accent-brass)' }} />
              <span>{exportingDeck ? '生成中...' : '提案 PPT'}</span>
            </button>
          </div>

          {/* 4 皮肤一键切换器 */}
          <div className="relative">
            <button
              onClick={() => setSkinMenuOpen((v) => !v)}
              className="wb-btn-secondary px-2.5 py-1.5 rounded-lg text-xs flex items-center gap-1.5 cursor-pointer"
              title="切换工作台主题皮肤"
            >
              <Palette className="w-3.5 h-3.5" style={{ color: 'var(--accent-brass)' }} />
              <span>换肤</span>
            </button>
            {skinMenuOpen && (
              <div
                className="absolute right-0 mt-2 w-52 rounded-xl p-1.5 shadow-2xl z-50"
                style={{ background: 'var(--bg-elevated)', border: '1px solid var(--border-strong)' }}
              >
                {WORKBENCH_SKINS.map((s) => (
                  <button
                    key={s.id}
                    onClick={() => {
                      setSkin(s.id)
                      setSkinMenuOpen(false)
                    }}
                    className="w-full text-left px-2.5 py-2 rounded-lg flex items-center gap-2.5 text-xs cursor-pointer transition"
                    style={{
                      background: skin === s.id ? 'var(--accent-brass-soft)' : 'transparent',
                      color: 'var(--text-primary)'
                    }}
                  >
                    <span
                      className="w-4 h-4 rounded-full shrink-0 border border-white/25"
                      style={{ background: s.swatch }}
                    />
                    <div className="min-w-0">
                      <div className="font-medium leading-tight">{s.name}</div>
                      <div className="text-[10px]" style={{ color: 'var(--text-muted)' }}>
                        {s.desc}
                      </div>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>

          {session.user.role === 'admin' && (
            <button
              onClick={() => setUserMgmtOpen(true)}
              className="wb-btn-secondary px-2.5 py-1.5 rounded-lg text-xs flex items-center gap-1.5 cursor-pointer"
              title="团队与体验账号管理"
            >
              <Users className="w-3.5 h-3.5" style={{ color: 'var(--accent-brass)' }} />
              <span>用户管理</span>
            </button>
          )}

          <button
            onClick={() => setSettingsOpen(true)}
            className="wb-btn-secondary p-1.5 rounded-lg cursor-pointer"
            title="算力与桥接设置"
          >
            <Settings className="w-3.5 h-3.5" style={{ color: 'var(--text-secondary)' }} />
          </button>

          <button
            onClick={logout}
            className="wb-btn-secondary px-2 py-1.5 rounded-lg text-[11px] flex items-center gap-1 cursor-pointer"
            title={`当前：${session.user.displayName} · 点击退出登录`}
          >
            <span className="max-w-[72px] truncate">{session.user.displayName}</span>
            <LogOut className="w-3 h-3 opacity-75" />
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
      <UserManagementModal open={userMgmtOpen} onClose={() => setUserMgmtOpen(false)} />
    </div>
  )
}

export default App
