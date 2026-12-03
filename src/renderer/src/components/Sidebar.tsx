import React, { useState } from 'react'
import {
  FolderOpen,
  Upload,
  FileImage,
  Box,
  Film,
  Presentation,
  ArrowUpRight,
  FolderSync,
  BookOpen,
  Paintbrush,
  Lock,
  Sparkles,
  Loader2,
  ClipboardCheck,
  ShieldCheck
} from 'lucide-react'
import { useWorkbenchStore } from '../store/useWorkbenchStore'
import { AssetCategory } from '../types/workbench'
import { STYLE_BIBLE_PRESETS } from '../../../shared/assets/fixtureStyleCatalog'
import { SOP_STAGES } from '../../../shared/sop/designerSopTypes'

const CATEGORIES: Array<{ key: AssetCategory; label: string; icon: React.ReactNode }> = [
  { key: 'floorplans', label: '平面图 / CAD', icon: <FileImage className="w-3.5 h-3.5" style={{ color: 'var(--port-plan)' }} /> },
  { key: 'models3d', label: '3D 原始模型', icon: <Box className="w-3.5 h-3.5" style={{ color: 'var(--port-scene)' }} /> },
  { key: 'renders', label: '空间效果图', icon: <FileImage className="w-3.5 h-3.5" style={{ color: 'var(--accent-brass)' }} /> },
  { key: 'videos', label: '漫游与草稿', icon: <Film className="w-3.5 h-3.5" style={{ color: 'var(--text-secondary)' }} /> },
  { key: 'presentations', label: '提案汇报', icon: <Presentation className="w-3.5 h-3.5" style={{ color: 'var(--text-secondary)' }} /> }
]

interface SidebarProps {
  onOpenGuide?: () => void
}

export const Sidebar: React.FC<SidebarProps> = ({ onOpenGuide }) => {
  const {
    projectName,
    assets,
    selectProjectDir,
    openProjectFolder,
    importLocalAssets,
    syncImageToCanvas,
    openInpaintStudio,
    activeStyleBibleId,
    setActiveStyleBibleId,
    sopState,
    setSopModalOpen,
    loadSampleVillaProject,
    pushToast
  } = useWorkbenchStore()
  const [loadingSample, setLoadingSample] = useState(false)

  const activeBible = activeStyleBibleId
    ? STYLE_BIBLE_PRESETS.find((b) => b.id === activeStyleBibleId) || null
    : null
  const activeStageMeta = SOP_STAGES.find((s) => s.id === sopState.activeStage) ?? SOP_STAGES[0]
  const stageNumZh = ['一', '二', '三', '四'][activeStageMeta.index - 1] ?? String(activeStageMeta.index)
  const confirmedStageCount = SOP_STAGES.filter((s) => sopState.stageConfirmations[s.id]?.confirmed).length

  const handleLoadSampleVilla = async () => {
    if (loadingSample) return
    setLoadingSample(true)
    try {
      await loadSampleVillaProject()
    } finally {
      setLoadingSample(false)
    }
  }

  return (
    <aside
      className="w-[244px] shrink-0 h-full flex flex-col"
      style={{ background: 'var(--bg-base)', borderRight: '1px solid var(--border-default)' }}
    >
      {/* 项目头部 */}
      <div className="p-3.5 space-y-3" style={{ borderBottom: '1px solid var(--border-default)' }}>
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="text-[10px] uppercase tracking-[0.18em]" style={{ color: 'var(--text-muted)' }}>
              Workspace
            </div>
            <div className="text-[13px] font-semibold tracking-tight truncate mt-0.5" style={{ color: 'var(--text-primary)' }}>
              {projectName}
            </div>
          </div>
          <button
            onClick={openProjectFolder}
            title="在访达/资源管理器中打开"
            className="wb-btn-secondary p-1.5 rounded-[8px] cursor-pointer"
          >
            <FolderOpen className="w-3.5 h-3.5" style={{ color: 'var(--text-secondary)' }} />
          </button>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <button
            onClick={() => importLocalAssets('floorplans')}
            className="wb-btn-primary text-xs py-1.5 px-2.5 rounded-[9px] flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <Upload className="w-3.5 h-3.5" /> 导入图纸
          </button>
          <button
            onClick={selectProjectDir}
            className="wb-btn-secondary text-xs py-1.5 px-2.5 rounded-[9px] flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <FolderSync className="w-3.5 h-3.5" style={{ color: 'var(--text-secondary)' }} /> 切换
          </button>
        </div>

        {/* 项目风格圣经锁定（确保全屋多图 & 局部重绘材质光影铁板一块） */}
        <div
          className="rounded-[10px] p-2 space-y-1.5"
          style={{ background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)' }}
        >
          <div className="flex items-center justify-between text-[10px]">
            <span className="font-semibold flex items-center gap-1" style={{ color: 'var(--accent-brass)' }}>
              <Lock className="w-3 h-3" />
              全屋风格圣经
            </span>
            {activeBible && (
              <div className="flex items-center gap-0.5">
                {activeBible.swatches.map((hex, idx) => (
                  <span
                    key={idx}
                    className="w-2.5 h-2.5 rounded-full inline-block"
                    style={{ background: hex, border: '1px solid rgba(128,128,128,0.35)' }}
                  />
                ))}
              </div>
            )}
          </div>
          <select
            value={activeStyleBibleId || ''}
            onChange={(e) => {
              const nextId = e.target.value || null
              setActiveStyleBibleId(nextId)
              if (nextId) {
                const preset = STYLE_BIBLE_PRESETS.find((b) => b.id === nextId)
                pushToast({
                  kind: 'success',
                  title: `已锁定风格圣经「${preset?.nameZh || nextId}」`,
                  detail: '全屋出图与局部重绘将自动注入统一材质与色温 DNA'
                })
              } else {
                pushToast({
                  kind: 'info',
                  title: '已取消项目风格圣经锁定',
                  detail: '后续将按单次指令自由发挥'
                })
              }
            }}
            className="apple-input w-full rounded-[7px] px-2 py-1 text-[10.5px]"
          >
            <option value="">不锁定（按单次指令自由发挥）</option>
            {STYLE_BIBLE_PRESETS.map((b) => (
              <option key={b.id} value={b.id}>
                {b.nameZh}
              </option>
            ))}
          </select>
        </div>

        {/* 全流程 SOP · 四阶段工作台 */}
        <div
          className="rounded-[10px] p-2 space-y-1.5"
          style={{
            background: 'var(--bg-surface)',
            border: '1px solid var(--accent-brass-border)'
          }}
        >
          <div className="flex items-center justify-between gap-1 text-[10px]">
            <span className="font-semibold flex items-center gap-1 truncate" style={{ color: 'var(--accent-brass)' }}>
              <ClipboardCheck className="w-3 h-3 shrink-0" />
              全流程 SOP · 四阶段工作台
            </span>
            <span className="text-[9.5px] font-mono tabular-nums shrink-0" style={{ color: 'var(--text-muted)' }}>
              {confirmedStageCount}/4
            </span>
          </div>
          <div className="flex items-center justify-between gap-1.5 text-[10px]">
            <span
              className="px-1.5 py-0.5 rounded-[5px] font-medium truncate"
              style={{
                background: 'var(--accent-brass-soft)',
                color: 'var(--accent-brass)'
              }}
              title={activeStageMeta.summary}
            >
              阶段{stageNumZh} · {activeStageMeta.label.split(' · ')[1] || activeStageMeta.label}
            </span>
            {sopState.brief ? (
              <span
                className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-[5px] text-[9.5px] font-medium shrink-0"
                style={{
                  background: sopState.enforceRedlinesGlobally ? 'rgba(239, 68, 68, 0.14)' : 'var(--bg-elevated)',
                  color: sopState.enforceRedlinesGlobally ? '#ef4444' : 'var(--text-secondary)'
                }}
                title={sopState.brief.redlines.join('；') || '已解析客户设计任务书'}
              >
                <ShieldCheck className="w-2.5 h-2.5 shrink-0" />
                红线 {sopState.brief.redlines.length} 条
              </span>
            ) : (
              <span className="text-[9.5px] shrink-0" style={{ color: 'var(--text-muted)' }}>
                导入需求表
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={() => setSopModalOpen(true)}
            className="wb-btn-secondary w-full py-1.5 px-2 rounded-[7px] text-[10.5px] font-semibold flex items-center justify-center gap-1 cursor-pointer"
            style={{ color: 'var(--accent-brass)' }}
          >
            打开全流程 SOP
          </button>
        </div>
      </div>

      {/* 分类资产树 */}
      <div className="flex-1 overflow-y-auto px-3 py-3.5 space-y-5">
        {!assets.some((a) => a.category === 'renders' && Boolean(a.previewUrl)) && (
          <div
            className="rounded-[12px] p-3 space-y-2"
            style={{
              background: 'var(--bg-surface)',
              border: '1px solid var(--accent-brass-border)'
            }}
          >
            <div className="flex items-center gap-1.5 text-[11.5px] font-semibold" style={{ color: 'var(--text-primary)' }}>
              <Sparkles className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--accent-brass)' }} />
              新项目一键体验全案
            </div>
            <div className="text-[10.5px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
              一键载入 6 张海上原墅实景效果图，立刻试用局部重绘、拉杆对比、全案 PPTX/VR 交付与漫游视频。
            </div>
            <button
              type="button"
              onClick={handleLoadSampleVilla}
              disabled={loadingSample}
              className="wb-btn-primary w-full py-2 px-2.5 rounded-[9px] text-[11px] font-semibold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60"
            >
              {loadingSample ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                  <span>正在载入示例别墅...</span>
                </>
              ) : (
                <span>✦ 载入示例别墅全案（6 张实景）</span>
              )}
            </button>
          </div>
        )}

        {CATEGORIES.map((cat) => {
          const items = assets.filter((a) => a.category === cat.key)
          return (
            <div key={cat.key} className="space-y-1.5">
              <div className="flex items-center justify-between px-1.5">
                <span className="flex items-center gap-2 text-[11px] font-medium tracking-wide" style={{ color: 'var(--text-secondary)' }}>
                  {cat.icon}
                  {cat.label}
                </span>
                <span className="text-[10px] font-mono tabular-nums" style={{ color: 'var(--text-muted)' }}>
                  {items.length}
                </span>
              </div>

              {items.length === 0 ? (
                <div className="px-2 py-1 text-[11px]" style={{ color: 'var(--text-muted)' }}>
                  暂无文件
                </div>
              ) : (
                <div className="space-y-1">
                  {items.map((item) => (
                    <div
                      key={item.id}
                      className="wb-card-interactive group flex items-center gap-2 px-2 py-1.5 rounded-[9px]"
                    >
                      {item.previewUrl ? (
                        <img
                          src={item.previewUrl}
                          alt={item.name}
                          className="w-7 h-7 rounded-[6px] object-cover shrink-0"
                          style={{ border: '1px solid var(--border-default)', background: 'var(--bg-canvas)' }}
                        />
                      ) : (
                        <div
                          className="w-7 h-7 rounded-[6px] flex items-center justify-center shrink-0"
                          style={{ background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)', color: 'var(--text-muted)' }}
                        >
                          {cat.icon}
                        </div>
                      )}
                      <span className="text-xs truncate flex-1" style={{ color: 'var(--text-primary)' }}>
                        {item.name}
                      </span>
                      {item.previewUrl && (
                        <div className="opacity-0 group-hover:opacity-100 flex items-center gap-1 transition-opacity">
                          <button
                            onClick={() =>
                              openInpaintStudio({
                                imageUrl: item.previewUrl!,
                                title: item.name.replace(/\.[^.]+$/, '')
                              })
                            }
                            title="局部重绘 / 换灯具 / 换材"
                            className="wb-btn-secondary p-1 rounded-[6px] cursor-pointer"
                            style={{ color: 'var(--accent-brass)' }}
                          >
                            <Paintbrush className="w-3 h-3" />
                          </button>
                          <button
                            onClick={() => {
                              syncImageToCanvas({
                                id: item.id,
                                title: item.name,
                                url: item.previewUrl!
                              })
                              pushToast({
                                kind: 'success',
                                title: '已加入无限画布',
                                detail: item.name
                              })
                            }}
                            title="发送到无限画布"
                            className="wb-btn-primary p-1 rounded-[6px] cursor-pointer"
                          >
                            <ArrowUpRight className="w-3 h-3" />
                          </button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )
        })}
      </div>

      {/* 底部新手引导与官方规范入口 */}
      {onOpenGuide && (
        <div className="p-3 shrink-0" style={{ borderTop: '1px solid var(--border-default)' }}>
          <button
            onClick={onOpenGuide}
            className="wb-card-interactive w-full px-3 py-2 rounded-[10px] flex items-center gap-2.5 text-left cursor-pointer"
          >
            <div
              className="w-7 h-7 rounded-[8px] shrink-0 flex items-center justify-center"
              style={{ background: 'var(--accent-brass-soft)', border: '1px solid var(--accent-brass-border)' }}
            >
              <BookOpen className="w-3.5 h-3.5" style={{ color: 'var(--accent-brass)' }} />
            </div>
            <div className="min-w-0">
              <div className="text-[11.5px] font-medium truncate" style={{ color: 'var(--text-primary)' }}>
                新手引导与使用规范
              </div>
              <div className="text-[9.5px] truncate" style={{ color: 'var(--text-muted)' }}>
                8 大章节手册 · 21 技能 · SOP
              </div>
            </div>
          </button>
        </div>
      )}
    </aside>
  )
}
