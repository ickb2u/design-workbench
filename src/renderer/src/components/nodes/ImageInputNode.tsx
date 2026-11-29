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
    <div className="w-[280px] rounded-xl bg-[#151821] border border-white/10 shadow-2xl overflow-hidden text-slate-200">
      <div className="flex items-center justify-between px-3 py-2 bg-white/[0.03] border-b border-white/10">
        <div className="flex items-center gap-1.5 text-xs font-medium text-cyan-300">
          <ImageIcon className="w-3.5 h-3.5" />
          <span>{(data.label as string) || '图片输入'}</span>
        </div>
        <button
          onClick={() => sendNodeToCode(title, previewUrl)}
          className="nodrag text-[10px] px-1.5 py-0.5 rounded bg-indigo-500/20 text-indigo-300 hover:bg-indigo-500/40 flex items-center gap-1"
          title="同步回 Code 模式"
        >
          <Send className="w-2.5 h-2.5" /> 回传Code
        </button>
      </div>

      <div className="p-3 space-y-2.5">
        <div className="h-32 rounded-lg bg-[#0d0f15] border border-dashed border-white/15 flex items-center justify-center overflow-hidden relative">
          {previewUrl ? (
            <img src={previewUrl} alt={title} className="w-full h-full object-cover" />
          ) : (
            <div className="text-center px-3">
              <div className="text-xs text-slate-400">{title}</div>
              <div className="text-[10px] text-slate-500 mt-1">支持 CAD 平面图 / 白模 / 参考图</div>
            </div>
          )}
          {annotations.length > 0 && (
            <div className="absolute bottom-1.5 left-1.5 right-1.5 flex flex-wrap gap-1">
              {annotations.map((tag, i) => (
                <span
                  key={i}
                  className="text-[10px] px-1.5 py-0.5 rounded bg-rose-500/85 text-white font-medium shadow"
                >
                  {tag}
                </span>
              ))}
            </div>
          )}
        </div>

        {/* 源图 PlanAssetRef 绑定状态（兼容旧节点重新绑定真实导入图纸） */}
        <div className="rounded-lg bg-[#0d0f15] border border-white/10 p-2 space-y-1.5">
          <div className="flex items-center justify-between text-[10px]">
            <span className="text-slate-400 flex items-center gap-1">
              <Link2 className="w-3 h-3 text-cyan-400" />
              {planAssetRef ? `已绑定 ${planAssetRef.assetId.slice(0, 12)}` : '未绑定真实 PlanAsset（旧节点）'}
            </span>
            {planAssetRef && (
              <span className="px-1.5 py-0.5 rounded bg-cyan-500/15 text-cyan-300 font-mono">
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
              className="nodrag w-full bg-[#151821] border border-white/10 rounded px-1.5 py-1 text-[10px] text-slate-300"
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
            className="nodrag text-[11px] px-2 py-1 rounded-md bg-white/5 hover:bg-white/10 text-slate-300 flex items-center gap-1"
          >
            <Tag className="w-3 h-3 text-rose-400" /> 红字空间标注
          </button>
          <span className="text-[10px] text-cyan-400 font-mono">planAsset →</span>
        </div>
      </div>

      <Handle
        id="out:planAsset"
        type="source"
        position={Position.Right}
        className="!w-3 !h-3 !bg-cyan-400 !border-2 !border-[#151821]"
      />
    </div>
  )
}
