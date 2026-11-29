import React from 'react'
import { Handle, Position, NodeProps } from '@xyflow/react'
import { Image as ImageIcon, Tag, Send, Link2 } from 'lucide-react'
import { useWorkbenchStore } from '../../store/useWorkbenchStore'
import type { PlanAssetRef } from '../../../../shared/sceneContract'

export const ImageInputNode: React.FC<NodeProps> = ({ id, data }) => {
  const sendNodeToCode = useWorkbenchStore((s) => s.sendNodeToCode)
  const updateNodeData = useWorkbenchStore((s) => s.updateNodeData)
  const bindPlanAssetToNode = useWorkbenchStore((s) => s.bindPlanAssetToNode)
  const assets = useWorkbenchStore((s) => s.assets)

  const title = (data.title as string) || '未命名图片'
  const previewUrl = (data.previewUrl as string) || ''
  const annotations = (data.annotations as string[]) || []
  const planAssetRef = data.planAssetRef as PlanAssetRef | undefined

  const bindablePlans = assets.filter((a) => a.category === 'floorplans' && a.planAssetRef)

  const handleAddAnnotation = () => {
    const samples = ['极简吊顶', '双人沙发', '落地窗采光', '胡桃木背景墙', '岛台餐桌']
    const next = samples[annotations.length % samples.length]
    updateNodeData(id, { annotations: [...annotations, next] })
  }

  return (
    <div className="wb-node w-[288px] overflow-hidden text-[#f4f4f5]">
      <div className="flex items-center justify-between px-3.5 py-2.5 border-b border-white/[0.06]">
        <div className="flex items-center gap-2 text-xs font-medium text-[#f4f4f5]">
          <span className="w-2 h-2 rounded-full bg-[#5eead4]" />
          <ImageIcon className="w-3.5 h-3.5 text-[#a1a1aa]" />
          <span>{(data.label as string) || '平面图输入'}</span>
        </div>
        <button
          onClick={() => sendNodeToCode(title, previewUrl)}
          className="nodrag text-[10px] px-2 py-0.5 rounded-md bg-[#1b1b21] hover:bg-[#23232b] border border-white/[0.08] text-[#d4b483] flex items-center gap-1 transition cursor-pointer"
        >
          <Send className="w-2.5 h-2.5" /> 回传
        </button>
      </div>

      <div className="p-3.5 space-y-3">
        <div className="h-32 rounded-xl bg-[#09090b] border border-white/[0.07] flex items-center justify-center overflow-hidden relative">
          {previewUrl ? (
            <img src={previewUrl} alt={title} className="w-full h-full object-cover" />
          ) : (
            <div className="text-center px-3">
              <div className="text-xs text-[#d4d4d8]">{title}</div>
              <div className="text-[10px] text-[#71717a] mt-1">CAD 平面图 / 白模 / 意向参考图</div>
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

        <div className="rounded-lg bg-[#0e0e11] border border-white/[0.06] p-2 space-y-1.5">
          <div className="flex items-center justify-between text-[10px]">
            <span className="text-[#a1a1aa] flex items-center gap-1.5">
              <Link2 className="w-3 h-3 text-[#5eead4]" />
              {planAssetRef ? `已绑定 ${planAssetRef.assetId.slice(0, 12)}` : '未绑定 PlanAsset'}
            </span>
            {planAssetRef && (
              <span className="px-1.5 py-0.5 rounded bg-[#1b1b21] text-[#5eead4] font-mono">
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
              className="nodrag w-full bg-[#141418] border border-white/[0.08] rounded-md px-2 py-1 text-[10px] text-[#d4d4d8]"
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

        <div className="flex items-center justify-between">
          <button
            onClick={handleAddAnnotation}
            className="nodrag text-[11px] px-2.5 py-1 rounded-lg bg-[#1b1b21] hover:bg-[#23232b] border border-white/[0.07] text-[#d4d4d8] flex items-center gap-1.5 transition cursor-pointer"
          >
            <Tag className="w-3 h-3 text-rose-400" /> 红字标注
          </button>
          <span className="text-[10px] text-[#5eead4] font-mono">planAsset →</span>
        </div>
      </div>

      <Handle
        id="out:planAsset"
        type="source"
        position={Position.Right}
        className="!w-3 !h-3 !bg-[#5eead4] !border-2 !border-[#141418]"
      />
    </div>
  )
}
