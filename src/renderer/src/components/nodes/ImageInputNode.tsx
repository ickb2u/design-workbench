import React from 'react'
import { Handle, Position, NodeProps } from '@xyflow/react'
import { Image as ImageIcon, Tag, Send, Link2, Paintbrush } from 'lucide-react'
import { useWorkbenchStore } from '../../store/useWorkbenchStore'
import type { PlanAssetRef } from '../../../../shared/sceneContract'

export const ImageInputNode: React.FC<NodeProps> = ({ id, data }) => {
  const sendNodeToCode = useWorkbenchStore((s) => s.sendNodeToCode)
  const updateNodeData = useWorkbenchStore((s) => s.updateNodeData)
  const bindPlanAssetToNode = useWorkbenchStore((s) => s.bindPlanAssetToNode)
  const openInpaintStudio = useWorkbenchStore((s) => s.openInpaintStudio)
  const assets = useWorkbenchStore((s) => s.assets)

  const title = (data.title as string) || '未命名图片'
  const previewUrl = (data.previewUrl as string) || ''
  const annotations = (data.annotations as string[]) || []
  const planAssetRef = data.planAssetRef as PlanAssetRef | undefined

  const bindablePlans = assets.filter((a) => a.category === 'floorplans' && a.planAssetRef)

  const MATERIAL_PRESETS = [
    { label: '罗马洞石', tag: '墙面换罗马洞石' },
    { label: '鱼骨胡桃木', tag: '地面换鱼骨拼胡桃木' },
    { label: '微水泥', tag: '墙地换哑光微水泥' },
    { label: '拉丝黄铜', tag: '金属线条换拉丝香槟金' },
    { label: '羊羔绒', tag: '沙发换米白羊羔绒' },
    { label: '长虹玻璃', tag: '隔断换超白长虹玻璃' }
  ]

  const handleAddAnnotation = (customTag?: string) => {
    const samples = ['极简吊顶', '双人沙发', '落地窗采光', '胡桃木背景墙', '岛台餐桌']
    const base = customTag ?? samples[annotations.length % samples.length]
    const numbered = `#${annotations.length + 1} ${base}`
    updateNodeData(id, { annotations: [...annotations, numbered] })
  }

  const handleClearAnnotations = () => {
    updateNodeData(id, { annotations: [] })
  }

  return (
    <div className="wb-node w-[288px] overflow-hidden" style={{ color: 'var(--text-primary)' }}>
      <div
        className="flex items-center justify-between px-3.5 py-2.5"
        style={{ borderBottom: '1px solid var(--border-subtle)' }}
      >
        <div className="flex items-center gap-2 text-xs font-medium">
          <span className="w-2 h-2 rounded-full bg-[#5eead4]" />
          <ImageIcon className="w-3.5 h-3.5" style={{ color: 'var(--text-secondary)' }} />
          <span>{(data.label as string) || '平面图输入'}</span>
        </div>
        <div className="flex items-center gap-1">
          {previewUrl && (
            <button
              onClick={() => openInpaintStudio({ imageUrl: previewUrl, title })}
              className="nodrag wb-btn-primary text-[10px] px-2 py-0.5 rounded-md flex items-center gap-1 cursor-pointer"
              title="涂抹局部重绘 / 换灯换材"
            >
              <Paintbrush className="w-2.5 h-2.5" /> 局部重绘
            </button>
          )}
          <button
            onClick={() => sendNodeToCode(title, previewUrl)}
            className="nodrag wb-btn-secondary text-[10px] px-2 py-0.5 rounded-md flex items-center gap-1 cursor-pointer"
            style={{ color: 'var(--accent-brass)' }}
          >
            <Send className="w-2.5 h-2.5" /> 回传
          </button>
        </div>
      </div>

      <div className="p-3.5 space-y-3">
        <div
          className="h-32 rounded-xl flex items-center justify-center overflow-hidden relative"
          style={{ background: 'var(--bg-canvas)', border: '1px solid var(--border-default)' }}
        >
          {previewUrl ? (
            <img src={previewUrl} alt={title} className="w-full h-full object-cover" />
          ) : (
            <div className="text-center px-3">
              <div className="text-xs" style={{ color: 'var(--text-primary)' }}>{title}</div>
              <div className="text-[10px] mt-1" style={{ color: 'var(--text-muted)' }}>
                CAD 平面图 / 白模 / 意向参考图
              </div>
            </div>
          )}
          {annotations.length > 0 && (
            <div className="absolute bottom-2 left-2 right-2 flex flex-wrap gap-1">
              {annotations.map((tag, i) => (
                <span
                  key={i}
                  className="text-[10px] px-1.5 py-0.5 rounded bg-rose-600/90 text-white font-medium shadow"
                >
                  {tag}
                </span>
              ))}
            </div>
          )}
        </div>

        <div
          className="rounded-lg p-2 space-y-1.5"
          style={{ background: 'var(--bg-base)', border: '1px solid var(--border-subtle)' }}
        >
          <div className="flex items-center justify-between text-[10px]">
            <span className="flex items-center gap-1.5" style={{ color: 'var(--text-secondary)' }}>
              <Link2 className="w-3 h-3 text-teal-400" />
              {planAssetRef ? `已绑定 ${planAssetRef.assetId.slice(0, 12)}` : '未绑定 PlanAsset'}
            </span>
            {planAssetRef && (
              <span
                className="px-1.5 py-0.5 rounded text-teal-500 font-mono"
                style={{ background: 'var(--bg-surface)' }}
              >
                cal@{planAssetRef.calibrationRevision ?? 0}
              </span>
            )}
          </div>
          {bindablePlans.length > 0 && (
            <select
              value={(data.assetId as string) || ''}
              onChange={(e) => {
                if (e.target.value) bindPlanAssetToNode(id, e.target.value)
              }}
              className="nodrag apple-input w-full rounded-md px-2 py-1 text-[10px]"
            >
              <option value="">重新绑定项目平面图...</option>
              {bindablePlans.map((asset) => (
                <option key={asset.id} value={asset.id}>
                  {asset.name}
                </option>
              ))}
            </select>
          )}
        </div>

        <div className="space-y-2">
          <div className="flex flex-wrap gap-1">
            {MATERIAL_PRESETS.map((preset) => (
              <button
                key={preset.label}
                onClick={() => handleAddAnnotation(preset.tag)}
                className="nodrag wb-btn-secondary text-[10px] px-1.5 py-0.5 rounded cursor-pointer"
              >
                + {preset.label}
              </button>
            ))}
          </div>

          <div className="flex items-center justify-between gap-1.5">
            <div className="flex items-center gap-1">
              <button
                onClick={() => handleAddAnnotation()}
                className="nodrag wb-btn-secondary text-[10px] px-2 py-1 rounded-lg flex items-center gap-1 cursor-pointer"
              >
                <Tag className="w-3 h-3 text-rose-500" /> 红字
              </button>
              <button
                onClick={() => handleAddAnnotation('一键清空旧家具还原空房')}
                className="nodrag wb-btn-secondary text-[10px] px-2 py-1 rounded-lg cursor-pointer"
                style={{ color: 'var(--accent-brass)' }}
              >
                清空旧家具
              </button>
              {annotations.length > 0 && (
                <button
                  onClick={handleClearAnnotations}
                  className="nodrag wb-btn-secondary text-[10px] px-1.5 py-1 rounded-lg hover:text-rose-500 cursor-pointer"
                >
                  清空
                </button>
              )}
            </div>
            <span className="text-[10px] text-teal-500 font-mono">planAsset →</span>
          </div>
        </div>
      </div>

      <Handle
        id="out:planAsset"
        type="source"
        position={Position.Right}
        className="!w-3 !h-3 !bg-[#5eead4] !border-2 !border-[var(--bg-elevated)]"
      />
    </div>
  )
}
