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

const CanvasInner: React.FC = () => {
  const {
    nodes,
    edges,
    connectionError,
    clearConnectionError,
    onNodesChange,
    onEdgesChange,
    onConnect,
    addNodeAt,
    saveCanvasToDisk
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
    await saveCanvasToDisk()
    setSavedToast(true)
    setTimeout(() => setSavedToast(false), 1800)
  }

  return (
    <div className="relative w-full h-full bg-[#09090b]">
      {/* 极简浮动工具条 */}
      <div className="absolute top-3.5 left-3.5 right-3.5 z-10 flex items-center justify-between pointer-events-none">
        <div className="pointer-events-auto flex items-center gap-1 px-2 py-1.5 rounded-xl bg-[#141418]/92 backdrop-blur-md border border-white/[0.08] shadow-xl">
          <span className="text-[11px] text-[#71717a] px-2">右键呼出径向菜单</span>
          <div className="h-3.5 w-px bg-white/[0.08] mx-0.5" />
          {[
            { type: 'preview3d' as const, label: '3D 预览', icon: <Box className="w-3.5 h-3.5 text-[#6ee7b7]" />, x: 240 },
            { type: 'aiGenerate' as const, label: 'AI 渲染', icon: <Sparkles className="w-3.5 h-3.5 text-[#d4b483]" />, x: 420 },
            { type: 'skillPipeline' as const, label: '5步流水线', icon: <Layers className="w-3.5 h-3.5 text-[#a1a1aa]" />, x: 560 },
            { type: 'storyboard' as const, label: '分镜剪映', icon: <Film className="w-3.5 h-3.5 text-[#a1a1aa]" />, x: 760 }
          ].map((btn) => (
            <button
              key={btn.type}
              onClick={() => addNodeAt(btn.type, { x: btn.x, y: 260 })}
              className="text-[11px] px-2.5 py-1 rounded-lg hover:bg-[#1b1b21] text-[#d4d4d8] hover:text-[#f4f4f5] flex items-center gap-1.5 transition cursor-pointer"
            >
              {btn.icon}
              <span>{btn.label}</span>
            </button>
          ))}
        </div>

        <div className="pointer-events-auto flex items-center gap-2">
          <div className="hidden xl:flex items-center gap-3 px-3 py-1.5 rounded-xl bg-[#141418]/92 border border-white/[0.08] text-[10px] font-mono text-[#a1a1aa]">
            <span className="flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-[#5eead4]" /> planAsset
            </span>
            <span className="flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-[#6ee7b7]" /> scene
            </span>
            <span className="flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-[#d4b483]" /> renderBundle
            </span>
          </div>

          <button
            onClick={handleSave}
            className="px-3.5 py-1.5 rounded-xl bg-[#141418]/92 hover:bg-[#1b1b21] border border-white/[0.10] text-xs text-[#f4f4f5] flex items-center gap-1.5 shadow-xl transition cursor-pointer"
          >
            {savedToast ? <Check className="w-3.5 h-3.5 text-[#6ee7b7]" /> : <Save className="w-3.5 h-3.5 text-[#d4b483]" />}
            <span>{savedToast ? '已原子保存' : '保存画布'}</span>
          </button>
        </div>
      </div>

      {/* 错连端口拒绝提示条 */}
      {connectionError && (
        <div className="absolute top-16 left-1/2 -translate-x-1/2 z-20 px-4 py-2.5 rounded-xl bg-[#1c1315]/95 border border-rose-500/40 text-xs text-rose-200 shadow-2xl flex items-center gap-2.5 backdrop-blur-md">
          <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
          <span>{connectionError}</span>
          <button onClick={clearConnectionError} className="text-rose-300 hover:text-white cursor-pointer">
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
        colorMode="dark"
      >
        <Background variant={BackgroundVariant.Dots} gap={24} size={1} color="#27272a" />
        <Controls />
        <MiniMap
          nodeColor={(n) => {
            if (n.type === 'preview3d') return '#6ee7b7'
            if (n.type === 'imageInput') return '#5eead4'
            return '#d4b483'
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

      {/* 底部画布快捷键提示条 */}
      <div className="pointer-events-none absolute bottom-3 left-1/2 -translate-x-1/2 z-10 flex items-center gap-3 px-3.5 py-1.5 rounded-full bg-[#111115]/85 backdrop-blur-md border border-white/[0.08] text-[10px] text-[#a1a1aa]">
        <span><strong className="text-[#d4b483]">右键 / 双击</strong> 添加节点</span>
        <span>·</span>
        <span><strong className="text-[#e4e4e7]">滚轮</strong> 缩放</span>
        <span>·</span>
        <span><strong className="text-[#e4e4e7]">空格+拖拽</strong> 平移</span>
        <span>·</span>
        <span><strong className="text-[#e4e4e7]">Delete</strong> 删除选中</span>
        <span>·</span>
        <span><strong className="text-[#e4e4e7]">Shift+点击</strong> 多选</span>
      </div>
    </div>
  )
}

export const CanvasWorkspace: React.FC = () => (
  <ReactFlowProvider>
    <CanvasInner />
  </ReactFlowProvider>
)
