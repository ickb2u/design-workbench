import React from 'react'
import { Image as ImageIcon, Sparkles, Box, Sun, Camera, Film, Layers } from 'lucide-react'
import { CustomNodeType } from '../types/workbench'

interface RadialMenuProps {
  x: number
  y: number
  onSelect: (type: CustomNodeType) => void
  onClose: () => void
}

const ITEMS: Array<{ type: CustomNodeType; label: string; icon: React.ReactNode }> = [
  { type: 'imageInput', label: '平面输入', icon: <ImageIcon className="w-3.5 h-3.5 text-[#5eead4]" /> },
  { type: 'aiGenerate', label: 'AI 渲染', icon: <Sparkles className="w-3.5 h-3.5 text-[#d4b483]" /> },
  { type: 'preview3d', label: '3D 预览', icon: <Box className="w-3.5 h-3.5 text-[#6ee7b7]" /> },
  { type: 'relight', label: '重打光', icon: <Sun className="w-3.5 h-3.5 text-[#d4b483]" /> },
  { type: 'camera', label: 'AI 摄像机', icon: <Camera className="w-3.5 h-3.5 text-[#a1a1aa]" /> },
  { type: 'storyboard', label: '分镜剪映', icon: <Film className="w-3.5 h-3.5 text-[#a1a1aa]" /> },
  { type: 'skillPipeline', label: '5步流水线', icon: <Layers className="w-3.5 h-3.5 text-[#d4b483]" /> }
]

export const RadialMenu: React.FC<RadialMenuProps> = ({ x, y, onSelect, onClose }) => {
  const radius = 94

  return (
    <div
      className="fixed inset-0 z-50"
      onClick={onClose}
      onContextMenu={(e) => {
        e.preventDefault()
        onClose()
      }}
    >
      <div className="absolute" style={{ left: x, top: y }} onClick={(e) => e.stopPropagation()}>
        <div className="absolute -translate-x-1/2 -translate-y-1/2 w-14 h-14 rounded-full bg-[#141418]/95 border border-[#d4b483]/35 shadow-2xl flex items-center justify-center text-[10px] text-[#d4b483] text-center leading-tight pointer-events-none backdrop-blur-md">
          新建<br />节点
        </div>

        {ITEMS.map((item, idx) => {
          const angle = (idx / ITEMS.length) * Math.PI * 2 - Math.PI / 2
          const dx = Math.cos(angle) * radius
          const dy = Math.sin(angle) * radius
          return (
            <button
              key={item.type}
              onClick={() => {
                onSelect(item.type)
                onClose()
              }}
              style={{ transform: `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px))` }}
              className="absolute px-3 py-1.5 rounded-full bg-[#141418]/95 hover:bg-[#23232b] border border-white/[0.12] hover:border-[#d4b483]/50 shadow-2xl flex items-center gap-1.5 text-xs text-[#f4f4f5] whitespace-nowrap transition-colors backdrop-blur-md cursor-pointer"
            >
              {item.icon}
              <span>{item.label}</span>
            </button>
          )
        })}
      </div>
    </div>
  )
}
