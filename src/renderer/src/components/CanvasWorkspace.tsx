import React, { useCallback, useMemo, useState } from 'react'
import {
  ReactFlow,
  Background,
  Controls,
  MiniMap,
  BackgroundVariant,
  ReactFlowProvider,
  useReactFlow
} from '@xyflow/react'
import { Save, Check, Sparkles, Box, Layers, Film, AlertTriangle, X } from 'lucide-react'
import { useWorkbenchStore } from '../store/useWorkbenchStore'
import { CustomNodeType } from '../types/workbench'
import { RadialMenu } from './RadialMenu'
import { ImageInputNode } from './nodes/ImageInputNode'
import { AiGenerateNode } from './nodes/AiGenerateNode'
import { Preview3DNode } from './nodes/Preview3DNode'
import { RelightNode } from './nodes/RelightNode'
import { CameraNode } from './nodes/CameraNode'
import { StoryboardNode } from './nodes/StoryboardNode'
import { SkillPipelineNode } from './nodes/SkillPipelineNode'

interface CanvasWorkspaceProps {
  isLightSkin?: boolean
}

const CanvasInner: React.FC<CanvasWorkspaceProps> = ({ isLightSkin = false }) => {
  const {
    viewMode,
    nodes,
    edges,
    connectionError,
    clearConnectionError,
    onNodesChange,
    onEdgesChange,
    onConnect,
    addNodeAt,
    saveCanvasToDisk,
    pushToast
  } = useWorkbenchStore()
  const { screenToFlowPosition } = useReactFlow()
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null)
  const [savedToast, setSavedToast] = useState(false)

  const nodeTypes = useMemo(
    () => ({
      imageInput: ImageInputNode,
      aiGenerate: AiGenerateNode,
      preview3d: Preview3DNode,
      relight: RelightNode,
      camera: CameraNode,
      storyboard: StoryboardNode,
      skillPipeline: SkillPipelineNode
    }),
    []
  )

  const handlePaneContextMenu = useCallback((event: React.MouseEvent | MouseEvent) => {
    event.preventDefault()
    setMenu({ x: event.clientX, y: event.clientY })
  }, [])

  const handleAddFromMenu = (type: CustomNodeType) => {
    if (!menu) return
    const pos = screenToFlowPosition({ x: menu.x, y: menu.y })
    addNodeAt(type, pos)
  }

  const handleSave = async () => {
    try {
      await saveCanvasToDisk()
      setSavedToast(true)
      pushToast({
        kind: 'success',
        title: '画布已保存',
        detail: `已同步写入 ${nodes.length} 个节点与 ${edges.length} 条连线`
      })
      setTimeout(() => setSavedToast(false), 1800)
    } catch (err) {
      pushToast({
        kind: 'error',
        title: '画布保存失败',
        detail: err instanceof Error ? err.message : String(err)
      })
    }
  }

  return (
    <div className="relative w-full h-full" style={{ background: 'var(--bg-canvas)' }}>
      {/* 极简 Apple 毛玻璃浮动工具条 */}
      <div className="absolute top-3.5 left-3.5 right-3.5 z-10 flex items-center justify-between gap-2 pointer-events-none">
        <div className="apple-glass-sheet pointer-events-auto flex items-center gap-1 px-1.5 py-1.5 rounded-xl min-w-0">
          <span
            className={`${
              viewMode === 'split' ? 'hidden 2xl:inline' : 'hidden xl:inline'
            } text-[11px] px-2 whitespace-nowrap`}
            style={{ color: 'var(--text-muted)' }}
          >
            右键呼出径向菜单
          </span>
          <div
            className={`${
              viewMode === 'split' ? 'hidden 2xl:block' : 'hidden xl:block'
            } h-3.5 w-px mx-0.5`}
            style={{ background: 'var(--border-default)' }}
          />
          {[
            { type: 'preview3d' as const, label: '3D 预览', icon: <Box className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--port-scene)' }} />, x: 240 },
            { type: 'aiGenerate' as const, label: 'AI 渲染', icon: <Sparkles className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--accent-brass)' }} />, x: 420 },
            { type: 'skillPipeline' as const, label: '5步流水线', icon: <Layers className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--text-secondary)' }} />, x: 560 },
            { type: 'storyboard' as const, label: '分镜剪映', icon: <Film className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--text-secondary)' }} />, x: 760 }
          ].map((btn) => (
            <button
              key={btn.type}
              onClick={() => addNodeAt(btn.type, { x: btn.x, y: 260 })}
              className="wb-tool-item text-[11px] px-2 py-1 rounded-lg whitespace-nowrap cursor-pointer"
            >
              {btn.icon}
              <span>{btn.label}</span>
            </button>
          ))}
        </div>

        <div className="pointer-events-auto shrink-0 flex items-center gap-2">
          <div
            className={`apple-glass-sheet ${
              viewMode === 'canvas' ? 'hidden xl:flex' : 'hidden'
            } items-center gap-3 px-3 py-1.5 rounded-xl text-[10px] font-mono`}
            style={{ color: 'var(--text-secondary)' }}
          >
            <span className="flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full" style={{ background: 'var(--port-plan)' }} /> planAsset
            </span>
            <span className="flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full" style={{ background: 'var(--port-scene)' }} /> scene
            </span>
            <span className="flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full" style={{ background: 'var(--accent-brass)' }} /> renderBundle
            </span>
          </div>

          <button
            onClick={handleSave}
            className="apple-glass-sheet wb-btn-secondary px-3 py-1.5 rounded-xl text-xs whitespace-nowrap flex items-center gap-1.5 cursor-pointer shrink-0"
          >
            {savedToast ? (
              <Check className="w-3.5 h-3.5 text-emerald-500" />
            ) : (
              <Save className="w-3.5 h-3.5" style={{ color: 'var(--accent-brass)' }} />
            )}
            <span>{savedToast ? '已原子保存' : '保存画布'}</span>
          </button>
        </div>
      </div>

      {/* 错连端口拒绝提示条 */}
      {connectionError && (
        <div
          className="apple-glass-sheet absolute top-16 left-1/2 -translate-x-1/2 z-20 px-4 py-2.5 rounded-xl border-rose-500/45 text-xs flex items-center gap-2.5"
          style={{ color: 'var(--text-primary)' }}
        >
          <AlertTriangle className="w-4 h-4 text-rose-500 shrink-0" />
          <span>{connectionError}</span>
          <button onClick={clearConnectionError} className="opacity-70 hover:opacity-100 cursor-pointer">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      <ReactFlow
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        onNodesChange={onNodesChange}
        onEdgesChange={onEdgesChange}
        onConnect={onConnect}
        onPaneContextMenu={handlePaneContextMenu}
        fitView
        colorMode={isLightSkin ? 'light' : 'dark'}
      >
        <Background
          variant={BackgroundVariant.Dots}
          gap={24}
          size={1.2}
          color={isLightSkin ? 'rgba(24, 24, 27, 0.22)' : 'rgba(255, 255, 255, 0.14)'}
        />
        <Controls />
        <MiniMap
          nodeColor={(n) => {
            if (n.type === 'preview3d') return isLightSkin ? '#059669' : 'var(--port-scene)'
            if (n.type === 'imageInput') return isLightSkin ? '#0d9488' : 'var(--port-plan)'
            return isLightSkin ? '#9a6e2e' : 'var(--accent-brass)'
          }}
        />
      </ReactFlow>

      {menu && (
        <RadialMenu
          x={menu.x}
          y={menu.y}
          onSelect={handleAddFromMenu}
          onClose={() => setMenu(null)}
        />
      )}

      {/* 底部画布快捷键提示条（窄窗 / 分屏自动隐藏，避免与 Controls 或 MiniMap 重叠） */}
      <div
        className={`apple-glass-sheet pointer-events-none absolute bottom-3 left-1/2 -translate-x-1/2 z-10 ${
          viewMode === 'canvas' ? 'hidden xl:flex' : 'hidden 2xl:flex'
        } items-center gap-2 px-3 py-1 rounded-full text-[10px] whitespace-nowrap`}
        style={{ color: 'var(--text-secondary)' }}
      >
        <span>
          <strong style={{ color: 'var(--accent-brass)' }}>右键</strong> 添加节点
        </span>
        <span>·</span>
        <span>
          <strong style={{ color: 'var(--text-primary)' }}>滚轮</strong> 缩放
        </span>
        <span>·</span>
        <span>
          <strong style={{ color: 'var(--text-primary)' }}>空格+拖拽</strong> 平移
        </span>
        <span>·</span>
        <span>
          <strong style={{ color: 'var(--text-primary)' }}>Delete</strong> 删除选中
        </span>
        <span>·</span>
        <span>
          <strong style={{ color: 'var(--text-primary)' }}>Shift+点击</strong> 多选
        </span>
      </div>
    </div>
  )
}

export const CanvasWorkspace: React.FC<CanvasWorkspaceProps> = ({ isLightSkin = false }) => (
  <ReactFlowProvider>
    <CanvasInner isLightSkin={isLightSkin} />
  </ReactFlowProvider>
)
