import React, { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Cpu, Workflow, Columns2, Settings, Presentation, Layers, FolderOpen, Package, Palette, Users, LogOut, Check, BookOpen, Footprints, Paintbrush } from 'lucide-react'
import { useWorkbenchStore } from './store/useWorkbenchStore'
import { useAuthStore } from './store/useAuthStore'
import { BrandMark } from './components/BrandMark'
import { Sidebar } from './components/Sidebar'
import { CodeModePanel } from './components/CodeModePanel'
import { CanvasWorkspace } from './components/CanvasWorkspace'
import { SettingsModal } from './components/SettingsModal'
import { Studio3DModal } from './components/studio3d/Studio3DModal'
import { IntegratedWorkflowModal } from './components/IntegratedWorkflowModal'
import { OutputsDrawer } from './components/OutputsDrawer'
import { AssetPackAndBomModal, type AssetHubTab } from './components/AssetPackAndBomModal'
import { LoginScreen } from './components/LoginScreen'
import { UserManagementModal } from './components/UserManagementModal'
import { OnboardingGuideModal } from './components/OnboardingGuideModal'
import { WalkthroughStudioModal } from './components/WalkthroughStudioModal'
import { InpaintMaskModal } from './components/InpaintMaskModal'
import { ImageCompareLightboxModal } from './components/ImageCompareLightboxModal'
import { DeliveryExportModal } from './components/DeliveryExportModal'
import { MoodboardStudioModal } from './components/MoodboardStudioModal'
import { DesignerSopModal } from './components/DesignerSopModal'
import { ToastViewport } from './components/ToastViewport'

type WorkbenchSkin = 'obsidian-brass' | 'ivory-studio' | 'emerald-gallery' | 'graphite-cyan'

const WORKBENCH_SKINS: Array<{ id: WorkbenchSkin; name: string; swatch: string; desc: string }> = [
  { id: 'obsidian-brass', name: '黑金曜石', swatch: '#d4b483', desc: '经典奢华暗黑画廊' },
  { id: 'ivory-studio', name: '极简宣纸', swatch: '#f5f3ee', desc: '白天汇报明亮纸感' },
  { id: 'emerald-gallery', name: '松江墨翠', swatch: '#1d4d3a', desc: '新江南东方静谧' },
  { id: 'graphite-cyan', name: '工业冷灰', swatch: '#38bdf8', desc: 'CAD / BIM 极客蓝图' }
]

export const App: React.FC = () => {
  const {
    viewMode,
    setViewMode,
    settingsOpen,
    setSettingsOpen,
    inpaintModal,
    openInpaintStudio,
    closeInpaintStudio,
    compareLightbox,
    openCompareLightbox,
    closeCompareLightbox,
    deliveryModalOpen,
    setDeliveryModalOpen,
    moodboardModalOpen,
    setMoodboardModalOpen,
    sopModalOpen,
    setSopModalOpen,
    initWorkspace
  } = useWorkbenchStore()
  const { session, logout } = useAuthStore()
  const [integratedOpen, setIntegratedOpen] = useState(false)
  const [walkthroughOpen, setWalkthroughOpen] = useState(false)
  const [outputsOpen, setOutputsOpen] = useState(false)
  const [assetPackOpen, setAssetPackOpen] = useState(false)
  const [assetHubTab, setAssetHubTab] = useState<AssetHubTab>('inspiration')
  const [userMgmtOpen, setUserMgmtOpen] = useState(false)
  const [autoShowGuide, setAutoShowGuide] = useState<boolean>(() => {
    if (typeof window === 'undefined') return true
    return window.localStorage.getItem('wb-onboarding-autoshow') !== '0'
  })
  const [guideOpen, setGuideOpen] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false
    return window.localStorage.getItem('wb-onboarding-autoshow') !== '0'
  })
  const [skinMenuOpen, setSkinMenuOpen] = useState(false)
  const [skinPopoverPos, setSkinPopoverPos] = useState<{ top: number; right: number }>({ top: 58, right: 16 })
  const skinBtnRef = useRef<HTMLButtonElement | null>(null)
  const [skin, setSkin] = useState<WorkbenchSkin>(() => {
    const saved = typeof window !== 'undefined' ? window.localStorage.getItem('wb-skin') : null
    return (saved as WorkbenchSkin) || 'obsidian-brass'
  })

  const isMacElectron =
    typeof navigator !== 'undefined' &&
    /Mac/i.test(navigator.platform) &&
    Boolean((window as unknown as { workbenchApi?: unknown }).workbenchApi)

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', skin)
    document.documentElement.classList.toggle('dark', skin !== 'ivory-studio')
    window.localStorage.setItem('wb-skin', skin)
  }, [skin])

  const handleToggleAutoShowGuide = (enabled: boolean) => {
    setAutoShowGuide(enabled)
    window.localStorage.setItem('wb-onboarding-autoshow', enabled ? '1' : '0')
  }

  useEffect(() => {
    if (session) initWorkspace()
  }, [initWorkspace, session])

  // 全局 Escape 键严格按视觉 z-index 由高到低关闭最顶层弹层 / 弹窗 / 抽屉
  // （Studio3DModal 与 RadialMenu 各自在 capture 阶段独立处理 Escape）
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      if (compareLightbox.open) {
        closeCompareLightbox()
      } else if (inpaintModal.open) {
        closeInpaintStudio()
      } else if (deliveryModalOpen) {
        setDeliveryModalOpen(false)
      } else if (moodboardModalOpen) {
        setMoodboardModalOpen(false)
      } else if (sopModalOpen) {
        setSopModalOpen(false)
      } else if (skinMenuOpen) {
        setSkinMenuOpen(false)
      } else if (guideOpen) {
        setGuideOpen(false)
      } else if (settingsOpen) {
        setSettingsOpen(false)
      } else if (userMgmtOpen) {
        setUserMgmtOpen(false)
      } else if (assetPackOpen) {
        setAssetPackOpen(false)
      } else if (walkthroughOpen) {
        setWalkthroughOpen(false)
      } else if (integratedOpen) {
        setIntegratedOpen(false)
      } else if (outputsOpen) {
        setOutputsOpen(false)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [compareLightbox.open, closeCompareLightbox, inpaintModal.open, closeInpaintStudio, deliveryModalOpen, setDeliveryModalOpen, moodboardModalOpen, setMoodboardModalOpen, sopModalOpen, setSopModalOpen, skinMenuOpen, guideOpen, settingsOpen, userMgmtOpen, assetPackOpen, walkthroughOpen, integratedOpen, outputsOpen, setSettingsOpen])

  // 窗口缩放时自动重算换肤弹出菜单锚点
  useEffect(() => {
    if (!skinMenuOpen) return
    const syncPos = () => {
      const rect = skinBtnRef.current?.getBoundingClientRect()
      if (!rect) return
      setSkinPopoverPos({
        top: Math.round(rect.bottom + 8),
        right: Math.max(12, Math.round(window.innerWidth - rect.right))
      })
    }
    syncPos()
    window.addEventListener('resize', syncPos)
    return () => window.removeEventListener('resize', syncPos)
  }, [skinMenuOpen])

  if (!session) {
    return <LoginScreen />
  }

  return (
    <div
      className="h-screen w-screen flex flex-col overflow-hidden transition-colors duration-200"
      style={{ background: 'var(--bg-canvas)', color: 'var(--text-primary)' }}
    >
      {/* Apple macOS 毛玻璃顶栏（自适应 4 皮肤 + 显式 z-30 隔离层 + 1180/1280/1440px 零水平溢出） */}
      <header
        className={`wb-header relative z-30 app-drag-region h-[52px] shrink-0 pr-3.5 ${
          isMacElectron ? 'pl-[78px]' : 'pl-3.5'
        } flex items-center justify-between gap-1.5`}
      >
        <div className="flex items-center gap-1.5 shrink-0">
          <BrandMark size={28} className="shrink-0 drop-shadow-sm" />
          <div className="flex items-baseline gap-1.5">
            <span className="font-editorial text-[14.5px] font-semibold tracking-tight whitespace-nowrap">造境工作台</span>
            <span
              className="hidden 2xl:inline-block text-[9px] font-medium tracking-[0.22em] uppercase px-1.5 py-0.5 rounded-md"
              style={{
                color: 'var(--accent-brass)',
                background: 'var(--accent-brass-soft)'
              }}
            >
              STUDIO
            </span>
          </div>
        </div>

        {/* Apple 分段视图控制器 */}
        <div className="wb-seg-track app-no-drag shrink-0 flex items-center gap-0.5 p-[3px] rounded-full">
          {[
            { id: 'code' as const, label: '智能体', icon: <Cpu className="w-3.5 h-3.5 shrink-0" /> },
            { id: 'split' as const, label: '双屏协同', icon: <Columns2 className="w-3.5 h-3.5 shrink-0" /> },
            { id: 'canvas' as const, label: '无限画布', icon: <Workflow className="w-3.5 h-3.5 shrink-0" /> }
          ].map((tab) => {
            const active = viewMode === tab.id
            return (
              <button
                key={tab.id}
                onClick={() => setViewMode(tab.id)}
                className={`h-[26px] px-2 xl:px-2.5 rounded-full text-[11.5px] whitespace-nowrap flex items-center gap-1 cursor-pointer transition-[background-color,color,transform] duration-150 ${
                  active ? 'wb-btn-primary' : 'opacity-75 hover:opacity-100'
                }`}
                style={active ? undefined : { color: 'var(--text-secondary)' }}
              >
                {tab.icon}
                <span>{tab.label}</span>
              </button>
            )
          })}
        </div>

        <div className="app-no-drag shrink-0 flex items-center gap-1 relative">
          {/* 主操作高光按钮 */}
          <button
            onClick={() => setIntegratedOpen(true)}
            className="wb-btn-primary h-[30px] px-2 2xl:px-2.5 rounded-[9px] text-[11.5px] whitespace-nowrap flex items-center gap-1 cursor-pointer"
            title="家装平面图 4 阶段多列集成工作流"
          >
            <Layers className="w-3.5 h-3.5 shrink-0" />
            <span className="hidden 2xl:inline">4 阶段集成流</span>
            <span className="2xl:hidden">4阶段流</span>
          </button>

          {/* 精炼 Apple 分组工具胶囊 */}
          <div className="wb-tool-group h-[30px] shrink-0">
            <button onClick={() => openInpaintStudio()} className="wb-tool-item h-[24px] whitespace-nowrap cursor-pointer" title="画笔涂抹局部重绘 · 换吊灯/换材/家具单品试搭">
              <Paintbrush className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--accent-brass)' }} />
              <span>局部重绘</span>
            </button>
            <button onClick={() => openCompareLightbox({ mode: 'compare' })} className="wb-tool-item h-[24px] whitespace-nowrap cursor-pointer" title="全屏审图灯箱 · 前后拉杆对比与钉点批注">
              <Columns2 className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--accent-brass)' }} />
              <span>拉杆对比</span>
            </button>
            <button onClick={() => setWalkthroughOpen(true)} className="wb-tool-item h-[24px] whitespace-nowrap cursor-pointer" title="房主第一视角全屋动态漫游视频（Google Flow Omni / Seedance）">
              <Footprints className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--accent-brass)' }} />
              <span>漫游视频</span>
            </button>
            <button
              onClick={() => {
                setAssetHubTab('inspiration')
                setAssetPackOpen(true)
              }}
              className="wb-tool-item h-[24px] whitespace-nowrap cursor-pointer"
              title="精选成片方案灵感库 & 本地/云端 CMF 材质库（一键做同款）"
            >
              <Package className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--accent-brass)' }} />
              <span>素材库</span>
            </button>
            <button onClick={() => setOutputsOpen((v) => !v)} className="wb-tool-item h-[24px] whitespace-nowrap cursor-pointer" title="成果库 / 生成历史">
              <FolderOpen className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--accent-brass)' }} />
              <span>成果库</span>
            </button>
            <button
              onClick={() => setDeliveryModalOpen(true)}
              className="wb-tool-item h-[24px] whitespace-nowrap cursor-pointer"
              title="客户交付中心：一键导出可编辑 PPTX / 带公式 Excel 报价单 / 离线 720° VR 全景漫游"
            >
              <Presentation className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--accent-brass)' }} />
              <span>交付中心</span>
            </button>
          </div>

          {/* 4 皮肤 Origin-Aware Portal 弹出切换器（完全免疫 backdrop-filter 层叠上下文） */}
          <button
            ref={skinBtnRef}
            onClick={() => setSkinMenuOpen((v) => !v)}
            aria-expanded={skinMenuOpen}
            aria-label="切换工作台主题皮肤"
            className="wb-btn-secondary h-[28px] w-[28px] 2xl:h-[30px] 2xl:w-auto 2xl:px-2.5 shrink-0 rounded-[9px] text-[11.5px] whitespace-nowrap flex items-center justify-center gap-1.5 cursor-pointer"
            style={skinMenuOpen ? { borderColor: 'var(--accent-brass-border)', background: 'var(--bg-surface)' } : undefined}
            title="换肤 · 切换工作台主题皮肤"
          >
            <Palette className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--accent-brass)' }} />
            <span className="hidden 2xl:inline">换肤</span>
          </button>

          {/* 新手引导与产品使用规范手册 */}
          <button
            onClick={() => setGuideOpen(true)}
            aria-label="新手引导与官方使用规范手册"
            className="wb-btn-secondary h-[28px] w-[28px] 2xl:h-[30px] 2xl:w-auto 2xl:px-2.5 shrink-0 rounded-[9px] text-[11.5px] whitespace-nowrap flex items-center justify-center gap-1.5 cursor-pointer"
            title="使用指南 · 新手引导与官方使用规范手册"
          >
            <BookOpen className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--accent-brass)' }} />
            <span className="hidden 2xl:inline">使用指南</span>
          </button>

          {session.user.role === 'admin' && (
            <button
              onClick={() => setUserMgmtOpen(true)}
              aria-label="团队与体验账号管理"
              className="wb-btn-secondary h-[28px] w-[28px] 2xl:h-[30px] 2xl:w-auto 2xl:px-2.5 shrink-0 rounded-[9px] text-[11.5px] whitespace-nowrap flex items-center justify-center gap-1.5 cursor-pointer"
              title="用户管理 · 团队与体验账号管理"
            >
              <Users className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--accent-brass)' }} />
              <span className="hidden 2xl:inline">用户管理</span>
            </button>
          )}

          <button
            onClick={() => setSettingsOpen(true)}
            aria-label="算力与桥接设置"
            className="wb-btn-secondary h-[28px] w-[28px] 2xl:h-[30px] 2xl:w-auto 2xl:px-2.5 shrink-0 rounded-[9px] text-[11.5px] whitespace-nowrap flex items-center justify-center gap-1.5 cursor-pointer"
            title="设置 · 算力与桥接设置"
          >
            <Settings className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--text-secondary)' }} />
            <span className="hidden 2xl:inline">设置</span>
          </button>

          <button
            onClick={logout}
            aria-label="退出登录"
            className="wb-btn-secondary h-[28px] 2xl:h-[30px] px-2 2xl:px-2.5 shrink-0 rounded-[9px] text-[11px] whitespace-nowrap flex items-center justify-center gap-1.5 cursor-pointer"
            title={`当前：${session.user.displayName} · 点击退出登录`}
          >
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 shrink-0" />
            <span className="max-w-[66px] truncate hidden 2xl:inline">{session.user.displayName}</span>
            <LogOut className="w-3.5 h-3.5 opacity-75 shrink-0" />
          </button>
        </div>
      </header>

      {/* Portal 渲染的换肤选择弹层：挂载于 document.body 最顶层，彻底摆脱 header backdrop-filter 遮挡与裁切 */}
      {skinMenuOpen &&
        createPortal(
          <div className="fixed inset-0 z-[55]" onClick={() => setSkinMenuOpen(false)}>
            <div
              className="apple-glass-popover fixed w-60 rounded-[14px] p-1.5 z-[56]"
              style={{ top: skinPopoverPos.top, right: skinPopoverPos.right }}
              onClick={(e) => e.stopPropagation()}
            >
              <div
                className="px-2.5 py-1.5 text-[10px] font-medium tracking-[0.14em] uppercase"
                style={{ color: 'var(--text-muted)' }}
              >
                工作台主题皮肤 · 4 款
              </div>
              {WORKBENCH_SKINS.map((s) => (
                <button
                  key={s.id}
                  onClick={() => {
                    setSkin(s.id)
                    setSkinMenuOpen(false)
                  }}
                  className="w-full text-left px-2.5 py-2 rounded-[9px] flex items-center justify-between gap-2.5 text-xs cursor-pointer transition-colors hover:bg-[var(--bg-surface)]"
                  style={{
                    background: skin === s.id ? 'var(--accent-brass-soft)' : undefined,
                    color: 'var(--text-primary)'
                  }}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span
                      className="w-4 h-4 rounded-full shrink-0"
                      style={{ background: s.swatch, border: '1px solid var(--border-strong)' }}
                    />
                    <div className="min-w-0">
                      <div className="font-medium leading-tight">{s.name}</div>
                      <div className="text-[10px] mt-0.5" style={{ color: 'var(--text-muted)' }}>
                        {s.desc}
                      </div>
                    </div>
                  </div>
                  {skin === s.id && <Check className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--accent-brass)' }} />}
                </button>
              ))}
            </div>
          </div>,
          document.body
        )}

      {/* 主工作区（显式 z-0，确保永远在顶栏弹层与抽屉下方） */}
      <main className="relative z-0 flex-1 flex min-h-0 overflow-hidden">
        <Sidebar onOpenGuide={() => setGuideOpen(true)} />

        <div className="flex-1 flex min-w-0">
          {(viewMode === 'code' || viewMode === 'split') && (
            <div className={viewMode === 'split' ? 'w-[41%] min-w-[390px] h-full' : 'w-full h-full'}>
              <CodeModePanel />
            </div>
          )}

          {(viewMode === 'canvas' || viewMode === 'split') && (
            <div className="flex-1 h-full min-w-0">
              <CanvasWorkspace isLightSkin={skin === 'ivory-studio'} />
            </div>
          )}
        </div>
      </main>

      <SettingsModal />
      <Studio3DModal />
      <IntegratedWorkflowModal open={integratedOpen} onClose={() => setIntegratedOpen(false)} />
      <WalkthroughStudioModal open={walkthroughOpen} onClose={() => setWalkthroughOpen(false)} />
      <InpaintMaskModal />
      <ImageCompareLightboxModal />
      <OutputsDrawer open={outputsOpen} onClose={() => setOutputsOpen(false)} />
      <AssetPackAndBomModal open={assetPackOpen} initialTab={assetHubTab} onClose={() => setAssetPackOpen(false)} />
      <DeliveryExportModal open={deliveryModalOpen} onClose={() => setDeliveryModalOpen(false)} />
      <MoodboardStudioModal />
      <DesignerSopModal />
      <UserManagementModal open={userMgmtOpen} onClose={() => setUserMgmtOpen(false)} />
      <OnboardingGuideModal
        open={guideOpen}
        onClose={() => setGuideOpen(false)}
        currentSkin={skin}
        onSelectSkin={(nextSkin) => setSkin(nextSkin)}
        onNavigateView={(mode) => setViewMode(mode)}
        onOpenIntegrated={() => setIntegratedOpen(true)}
        onOpenAssetPack={() => setAssetPackOpen(true)}
        onOpenOutputs={() => setOutputsOpen(true)}
        onOpenSettings={() => setSettingsOpen(true)}
        onOpenUserMgmt={session.user.role === 'admin' ? () => setUserMgmtOpen(true) : undefined}
        autoShowOnStart={autoShowGuide}
        onToggleAutoShow={handleToggleAutoShowGuide}
      />
      <ToastViewport />
    </div>
  )
}

export default App
