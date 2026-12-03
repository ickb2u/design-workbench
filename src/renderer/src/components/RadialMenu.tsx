import React, { useEffect } from 'react'
import { createPortal } from 'react-dom'
import { Image as ImageIcon, Sparkles, Box, Sun, Camera, Film, Layers } from 'lucide-react'
import { CustomNodeType } from '../types/workbench'

interface RadialMenuProps {
  x: number
  y: number
  onSelect: (type: CustomNodeType) => void
  onClose: () => void
}

const ITEMS: Array<{ type: CustomNodeType; label: string; icon: React.ReactNode }> = [
  { type: 'imageInput', label: '平面输入', icon: <ImageIcon className="w-3.5 h-3.5" style={{ color: 'var(--port-plan)' }} /> },
  { type: 'aiGenerate', label: 'AI 渲染', icon: <Sparkles className="w-3.5 h-3.5" style={{ color: 'var(--accent-brass)' }} /> },
  { type: 'preview3d', label: '3D 预览', icon: <Box className="w-3.5 h-3.5" style={{ color: 'var(--port-scene)' }} /> },
  { type: 'relight', label: '重打光', icon: <Sun className="w-3.5 h-3.5" style={{ color: 'var(--accent-brass)' }} /> },
  { type: 'camera', label: 'AI 摄像机', icon: <Camera className="w-3.5 h-3.5" style={{ color: 'var(--text-secondary)' }} /> },
  { type: 'storyboard', label: '分镜剪映', icon: <Film className="w-3.5 h-3.5" style={{ color: 'var(--text-secondary)' }} /> },
  { type: 'skillPipeline', label: '5步流水线', icon: <Layers className="w-3.5 h-3.5" style={{ color: 'var(--accent-brass)' }} /> }
]

export const RadialMenu: React.FC<RadialMenuProps> = ({ x, y, onSelect, onClose }) => {
  const radius = 94
  const pad = 148
  const clampedX =
    typeof window !== 'undefined' ? Math.max(pad, Math.min(window.innerWidth - pad, x)) : x
  const clampedY =
    typeof window !== 'undefined' ? Math.max(pad + 20, Math.min(window.innerHeight - pad, y)) : y

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopImmediatePropagation()
        onClose()
      }
    }
    window.addEventListener('keydown', onKeyDown, true)
    return () => window.removeEventListener('keydown', onKeyDown, true)
  }, [onClose])

  return createPortal(
    <div
      className="fixed inset-0 z-50"
      onClick={onClose}
      onContextMenu={(e) => {
        e.preventDefault()
        onClose()
      }}
    >
      <div className="absolute" style={{ left: clampedX, top: clampedY }} onClick={(e) => e.stopPropagation()}>
        <div
          className="apple-glass-sheet absolute -translate-x-1/2 -translate-y-1/2 w-14 h-14 rounded-full flex items-center justify-center text-[10px] text-center leading-tight pointer-events-none"
          style={{ color: 'var(--accent-brass)', borderColor: 'var(--accent-brass-border)' }}
        >
          新建<br />节点
        </div>

        {ITEMS.map((item, idx) => {
          const angle = (idx / ITEMS.length) * Math.PI * 2 - Math.PI / 2
          const dx = Math.cos(angle) * radius
          const dy = Math.sin(angle) * radius
          return (
            <div
              key={item.type}
              className="absolute"
              style={{ transform: `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px))` }}
            >
              <button
                onClick={() => {
                  onSelect(item.type)
                  onClose()
                }}
                className="apple-glass-sheet wb-btn-secondary px-3 py-1.5 rounded-full flex items-center gap-1.5 text-xs whitespace-nowrap cursor-pointer"
              >
                {item.icon}
                <span>{item.label}</span>
              </button>
            </div>
          )
        })}
      </div>
    </div>,
    document.body
  )
}
