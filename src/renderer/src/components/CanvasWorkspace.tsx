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
import { Save, Plus, Sparkles, Box, Layers, Film } from 'lucide-react'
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
  const { nodes, edges, onNodesChange, onEdgesChange, onConnect, addNodeAt, saveCanvasToDisk } =
    useWorkbenchStore()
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
    <div className="relative w-full h-full bg-[#0b0d13]">
      {/* 画布顶部浮动工具栏 */}
      <div className="absolute top-3 left-3 right-3 z-10 flex items-center justify-between pointer-events-none">
        <div className="pointer-events-auto flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-[#151821]/90 backdrop-blur border border-white/10 shadow-lg">
          <span className="text-[11px] text-slate-400 px-1">右键画布呼出径向菜单</span>
          <div className="h-3.5 w-px bg-white/10 mx-1" />
          <button
            onClick={() => addNodeAt('aiGenerate', { x: 420, y: 260 })}
            className="text-[11px] px-2 py-1 rounded-lg bg-white/5 hover:bg-indigo-500/30 text-slate-200 flex items-center gap-1"
          >
            <Sparkles className="w-3 h-3 text-indigo-400" /> +AI绘图
          </button>
          <button
            onClick={() => addNodeAt('preview3d', { x: 240, y: 260 })}
            className="text-[11px] px-2 py-1 rounded-lg bg-white/5 hover:bg-emerald-500/30 text-slate-200 flex items-center gap-1"
          >
            <Box className="w-3 h-3 text-emerald-400" /> +3D预览
          </button>
          <button
            onClick={() => addNodeAt('skillPipeline', { x: 560, y: 260 })}
            className="text-[11px] px-2 py-1 rounded-lg bg-white/5 hover:bg-violet-500/30 text-slate-200 flex items-center gap-1"
          >
            <Layers className="w-3 h-3 text-violet-400" /> +5步Skill
          </button>
          <button
            onClick={() => addNodeAt('storyboard', { x: 760, y: 260 })}
            className="text-[11px] px-2 py-1 rounded-lg bg-white/5 hover:bg-fuchsia-500/30 text-slate-200 flex items-center gap-1"
          >
            <Film className="w-3 h-3 text-fuchsia-400" /> +分镜板
          </button>
        </div>

        <button
          onClick={handleSave}
          className="pointer-events-auto px-3 py-1.5 rounded-xl bg-[#151821]/90 hover:bg-indigo-600 border border-white/10 text-xs text-slate-200 flex items-center gap-1.5 shadow-lg transition"
        >
          {savedToast ? <Plus className="w-3.5 h-3.5 text-emerald-400" /> : <Save className="w-3.5 h-3.5" />}
          {savedToast ? '已保存到工作区' : '保存画布'}
        </button>
      </div>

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
        <Background variant={BackgroundVariant.Dots} gap={22} size={1.2} color="#262c3d" />
        <Controls />
        <MiniMap
          nodeColor={(n) => {
            if (n.type === 'preview3d') return '#34d399'
            if (n.type === 'relight') return '#fbbf24'
            if (n.type === 'storyboard') return '#e879f9'
            return '#6366f1'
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
    </div>
  )
}

export const CanvasWorkspace: React.FC = () => (
  <ReactFlowProvider>
    <CanvasInner />
  </ReactFlowProvider>
)
