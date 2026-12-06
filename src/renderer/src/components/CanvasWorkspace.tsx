import React, { useCallback, useMemo, useState } from 'react'
import { ReactFlow, Background, Controls, MiniMap, BackgroundVariant, ReactFlowProvider, useReactFlow } from '@xyflow/react'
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

interface CanvasWorkspaceProps { isLightSkin?: boolean }

const QUICK_NODES = [
  { type: 'preview3d' as const, label: '3D 预览', Icon: Box, color: 'var(--port-scene)', x: 240 },
  { type: 'aiGenerate' as const, label: 'AI 渲染', Icon: Sparkles, color: 'var(--accent-brass)', x: 420 },
  { type: 'skillPipeline' as const, label: '5步流水线', Icon: Layers, color: 'var(--text-secondary)', x: 560 },
  { type: 'storyboard' as const, label: '分镜剪映', Icon: Film, color: 'var(--text-secondary)', x: 760 }
]

const SHORTCUTS: Array<[string, string, boolean?]> = [
  ['右键', '添加节点', true], ['滚轮', '缩放'], ['空格+拖拽', '平移'], ['Delete', '删除选中'], ['Shift+点击', '多选']
]

const CanvasInner: React.FC<CanvasWorkspaceProps> = ({ isLightSkin = false }) => {
  const {
    viewMode, nodes, edges, connectionError, clearConnectionError,
    onNodesChange, onEdgesChange, onConnect, addNodeAt, saveCanvasToDisk, pushToast
  } = useWorkbenchStore()
  const { screenToFlowPosition } = useReactFlow()
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null)
  const [savedToast, setSavedToast] = useState(false)

  const nodeTypes = useMemo(() => ({
    imageInput: ImageInputNode, aiGenerate: AiGenerateNode, preview3d: Preview3DNode,
    relight: RelightNode, camera: CameraNode, storyboard: StoryboardNode, skillPipeline: SkillPipelineNode
  }), [])

  const handlePaneContextMenu = useCallback((event: React.MouseEvent | MouseEvent) => {
    event.preventDefault()
    setMenu({ x: event.clientX, y: event.clientY })
  }, [])

  const handleAddFromMenu = (type: CustomNodeType) => {
    if (menu) addNodeAt(type, screenToFlowPosition({ x: menu.x, y: menu.y }))
  }

  const handleSave = async () => {
    try {
      await saveCanvasToDisk()
      setSavedToast(true)
      pushToast({ kind: 'success', title: '画布已保存', detail: `已同步写入 ${nodes.length} 个节点与 ${edges.length} 条连线` })
      setTimeout(() => setSavedToast(false), 1800)
    } catch (err) {
      pushToast({ kind: 'error', title: '画布保存失败', detail: err instanceof Error ? err.message : String(err) })
    }
  }

  return (
    <div className="relative w-full h-full" style={{ background: 'var(--bg-canvas)' }}>
      <div className="absolute top-3.5 left-3.5 right-3.5 z-10 flex items-center justify-between gap-2 pointer-events-none">
        <div className="apple-glass-sheet pointer-events-auto flex items-center gap-1 px-1.5 py-1.5 rounded-xl min-w-0">
          <span className={`${viewMode === 'split' ? 'hidden 2xl:inline' : 'hidden xl:inline'} text-[11px] px-2 whitespace-nowrap`} style={{ color: 'var(--text-muted)' }}>
            右键呼出径向菜单
          </span>
          <div className={`${viewMode === 'split' ? 'hidden 2xl:block' : 'hidden xl:block'} h-3.5 w-px mx-0.5`} style={{ background: 'var(--border-default)' }} />
          {QUICK_NODES.map(({ type, label, Icon, color, x }) => (
            <button key={type} onClick={() => addNodeAt(type, { x, y: 260 })} className="wb-tool-item text-[11px] px-2 py-1 rounded-lg whitespace-nowrap cursor-pointer">
              <Icon className="w-3.5 h-3.5 shrink-0" style={{ color }} /><span>{label}</span>
            </button>
          ))}
        </div>

        <div className="pointer-events-auto shrink-0 flex items-center gap-2">
          <div className={`apple-glass-sheet ${viewMode === 'canvas' ? 'hidden xl:flex' : 'hidden'} items-center gap-3 px-3 py-1.5 rounded-xl text-[10px] font-mono`} style={{ color: 'var(--text-secondary)' }}>
            {[['var(--port-plan)', 'planAsset'], ['var(--port-scene)', 'scene'], ['var(--accent-brass)', 'renderBundle']].map(([bg, name]) => (
              <span key={name} className="flex items-center gap-1.5"><span className="w-2 h-2 rounded-full" style={{ background: bg }} /> {name}</span>
            ))}
          </div>
          <button onClick={handleSave} className="apple-glass-sheet wb-btn-secondary px-3 py-1.5 rounded-xl text-xs whitespace-nowrap flex items-center gap-1.5 cursor-pointer shrink-0">
            {savedToast ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Save className="w-3.5 h-3.5" style={{ color: 'var(--accent-brass)' }} />}
            <span>{savedToast ? '已原子保存' : '保存画布'}</span>
          </button>
        </div>
      </div>

      {connectionError && (
        <div className="apple-glass-sheet absolute top-16 left-1/2 -translate-x-1/2 z-20 px-4 py-2.5 rounded-xl border-rose-500/45 text-xs flex items-center gap-2.5" style={{ color: 'var(--text-primary)' }}>
          <AlertTriangle className="w-4 h-4 text-rose-500 shrink-0" />
          <span>{connectionError}</span>
          <button onClick={clearConnectionError} className="opacity-70 hover:opacity-100 cursor-pointer"><X className="w-3.5 h-3.5" /></button>
        </div>
      )}

      <ReactFlow
        nodes={nodes} edges={edges} nodeTypes={nodeTypes}
        onNodesChange={onNodesChange} onEdgesChange={onEdgesChange} onConnect={onConnect}
        onPaneContextMenu={handlePaneContextMenu} fitView colorMode={isLightSkin ? 'light' : 'dark'}
      >
        <Background variant={BackgroundVariant.Dots} gap={24} size={1.2} color={isLightSkin ? 'rgba(24,24,27,0.22)' : 'rgba(255,255,255,0.14)'} />
        <Controls />
        <MiniMap nodeColor={(n) => n.type === 'preview3d' ? (isLightSkin ? '#059669' : 'var(--port-scene)') : n.type === 'imageInput' ? (isLightSkin ? '#0d9488' : 'var(--port-plan)') : (isLightSkin ? '#9a6e2e' : 'var(--accent-brass)')} />
      </ReactFlow>

      {menu && <RadialMenu x={menu.x} y={menu.y} onSelect={handleAddFromMenu} onClose={() => setMenu(null)} />}

      <div className={`apple-glass-sheet pointer-events-none absolute bottom-3 left-1/2 -translate-x-1/2 z-10 ${viewMode === 'canvas' ? 'hidden xl:flex' : 'hidden 2xl:flex'} items-center gap-2 px-3 py-1 rounded-full text-[10px] whitespace-nowrap`} style={{ color: 'var(--text-secondary)' }}>
        {SHORTCUTS.map(([k, desc, accent], i) => (
          <React.Fragment key={k}>
            {i > 0 && <span>·</span>}
            <span><strong style={{ color: accent ? 'var(--accent-brass)' : 'var(--text-primary)' }}>{k}</strong> {desc}</span>
          </React.Fragment>
        ))}
      </div>
    </div>
  )
}

export const CanvasWorkspace: React.FC<CanvasWorkspaceProps> = ({ isLightSkin = false }) => (
  <ReactFlowProvider><CanvasInner isLightSkin={isLightSkin} /></ReactFlowProvider>
)
