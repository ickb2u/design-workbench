import React from 'react'
import { Image as ImageIcon, Sparkles, Box, Sun, Camera, Film, Layers } from 'lucide-react'
import { CustomNodeType } from '../types/workbench'

interface RadialMenuProps {
  x: number
  y: number
  onSelect: (type: CustomNodeType) => void
  onClose: () => void
}

const ITEMS: Array<{ type: CustomNodeType; label: string; icon: React.ReactNode; color: string }> = [
  { type: 'imageInput', label: '图片输入', icon: <ImageIcon className="w-3.5 h-3.5" />, color: 'text-cyan-300' },
  { type: 'aiGenerate', label: 'AI 绘图', icon: <Sparkles className="w-3.5 h-3.5" />, color: 'text-indigo-300' },
  { type: 'preview3d', label: '3D 预览', icon: <Box className="w-3.5 h-3.5" />, color: 'text-emerald-300' },
  { type: 'relight', label: '重打光', icon: <Sun className="w-3.5 h-3.5" />, color: 'text-amber-300' },
  { type: 'camera', label: 'AI 摄像机', icon: <Camera className="w-3.5 h-3.5" />, color: 'text-sky-300' },
  { type: 'storyboard', label: '分镜板', icon: <Film className="w-3.5 h-3.5" />, color: 'text-fuchsia-300' },
  { type: 'skillPipeline', label: '5步Skill', icon: <Layers className="w-3.5 h-3.5" />, color: 'text-violet-300' }
]

export const RadialMenu: React.FC<RadialMenuProps> = ({ x, y, onSelect, onClose }) => {
  const radius = 92

  return (
    <div
      className="fixed inset-0 z-50"
      onClick={onClose}
      onContextMenu={(e) => {
        e.preventDefault()
        onClose()
      }}
    >
      <div
        className="absolute"
        style={{ left: x, top: y }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* 中心圆环提示 */}
        <div className="absolute -translate-x-1/2 -translate-y-1/2 w-14 h-14 rounded-full bg-[#151821]/95 border border-indigo-400/40 shadow-2xl flex items-center justify-center text-[10px] text-slate-300 text-center leading-tight pointer-events-none">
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
              className="absolute px-2.5 py-1.5 rounded-full bg-[#181c27]/95 hover:bg-indigo-600 border border-white/15 hover:border-indigo-300 shadow-xl flex items-center gap-1.5 text-xs text-slate-100 whitespace-nowrap transition-colors"
            >
              <span className={item.color}>{item.icon}</span>
              <span>{item.label}</span>
            </button>
          )
        })}
      </div>
    </div>
  )
}
