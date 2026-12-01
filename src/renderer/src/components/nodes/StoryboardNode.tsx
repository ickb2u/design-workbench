import React, { useState } from 'react'
import { Handle, Position, NodeProps } from '@xyflow/react'
import { Film, Scissors, CheckCircle2, Clapperboard, Loader2 } from 'lucide-react'
import { useWorkbenchStore } from '../../store/useWorkbenchStore'

export const StoryboardNode: React.FC<NodeProps> = ({ id, data }) => {
  const updateNodeData = useWorkbenchStore((s) => s.updateNodeData)
  const assets = useWorkbenchStore((s) => s.assets)
  const projectSession = useWorkbenchStore((s) => s.projectSession)

  const [exporting, setExporting] = useState(false)
  const [draftResult, setDraftResult] = useState<string>('')
  const [mimicBreakdown, setMimicBreakdown] = useState<string[]>([])

  const gridMode = (data.gridMode as string) || '3x3'
  const includeHuman = Boolean(data.includeHuman)
  const videoModel = (data.videoModel as string) || 'Veo 3.1 / Seedance 2.0'

  const renderAssets = assets.filter((a) => a.category === 'renders' && a.previewUrl).slice(0, 6)

  const handleExportJianying = async () => {
    if (!window.workbenchApi || !projectSession) {
      setDraftResult('请在 Electron 项目会话中导出剪映草稿')
      return
    }
    setExporting(true)
    try {
      const shots =
        renderAssets.length > 0
          ? renderAssets.map((a, idx) => ({
              id: a.id,
              title: a.name.replace(/\.png$/i, ''),
              prompt: `Shot ${idx + 1}: smooth cinematic interior dolly`,
              imageUrl: a.previewUrl,
              durationSec: 3.5
            }))
          : [
              { id: 's1', title: '客厅主视角慢推', prompt: 'slow dolly in living room', durationSec: 3.5 },
              { id: 's2', title: '客餐厅联动横移', prompt: 'smooth pan across dining', durationSec: 3.5 },
              { id: 's3', title: '主卧自然光特写', prompt: 'warm daylight detail shot', durationSec: 3.5 }
            ]

      const res = await window.workbenchApi.workspace.exportJianyingDraft(
        {
          draftName: '全屋漫游分镜成片',
          shots,
          includeHuman,
          videoModel,
          bgmTitle: '静谧东方轻音乐 AI BGM'
        },
        projectSession
      )
      setDraftResult(`已写入剪映草稿：${res.shotCount} 镜 / ${res.totalDurationSec}s (${res.draftId})`)
    } catch (err) {
      setDraftResult(`导出失败：${err instanceof Error ? err.message : String(err)}`)
    } finally {
      setExporting(false)
    }
  }

  const handleMimicVideo = () => {
    setMimicBreakdown([
      '镜1 (0-3s) · 全景缓推 · 开门入户见庭院光影',
      '镜2 (3-6s) · 侧面滑轨 · 客厅沙发与胡桃木背景墙',
      '镜3 (6-9s) · 特写跟拍 · 人物手抚岛台与自然绿意'
    ])
  }

  return (
    <div className="wb-node w-[314px] overflow-hidden" style={{ color: 'var(--text-primary)' }}>
      <Handle
        id="in:renderBundle"
        type="target"
        position={Position.Left}
        className="!w-3 !h-3 !bg-[#d4b483] !border-2 !border-[var(--bg-elevated)]"
      />

      <div
        className="flex items-center justify-between px-3.5 py-2.5"
        style={{ borderBottom: '1px solid var(--border-subtle)' }}
      >
        <div className="flex items-center gap-2 text-xs font-medium">
          <span className="w-2 h-2 rounded-full" style={{ background: 'var(--accent-brass)' }} />
          <Film className="w-3.5 h-3.5" style={{ color: 'var(--text-secondary)' }} />
          <span>{(data.label as string) || '分镜板 · 剪映成片'}</span>
        </div>
        <span className="text-[10px] font-mono" style={{ color: 'var(--text-muted)' }}>
          {gridMode} 拆切
        </span>
      </div>

      <div className="p-3.5 space-y-3 text-[11px]">
        <div className="grid grid-cols-3 gap-1.5">
          {Array.from({ length: 6 }).map((_, idx) => {
            const asset = renderAssets[idx]
            return (
              <div
                key={idx}
                className="h-12 rounded-lg flex items-center justify-center text-[10px] overflow-hidden"
                style={{
                  background: 'var(--bg-canvas)',
                  border: '1px solid var(--border-default)',
                  color: 'var(--text-muted)'
                }}
              >
                {asset?.previewUrl ? (
                  <img src={asset.previewUrl} alt={asset.name} className="w-full h-full object-cover" />
                ) : (
                  `镜 ${idx + 1}`
                )}
              </div>
            )
          })}
        </div>

        <label
          className="nodrag flex items-center justify-between cursor-pointer"
          style={{ color: 'var(--text-primary)' }}
        >
          <span>统一植入漫游人物</span>
          <input
            type="checkbox"
            checked={includeHuman}
            onChange={(e) => updateNodeData(id, { includeHuman: e.target.checked })}
            className="accent-[#d4b483]"
          />
        </label>

        <div className="flex items-center justify-between text-[10px]" style={{ color: 'var(--text-secondary)' }}>
          <span>模型：{videoModel}</span>
          <button
            onClick={handleMimicVideo}
            className="nodrag wb-btn-secondary px-2 py-1 rounded-md flex items-center gap-1 cursor-pointer"
            style={{ color: 'var(--accent-brass)' }}
          >
            <Clapperboard className="w-3 h-3" /> 仿视频拆解
          </button>
        </div>

        {mimicBreakdown.length > 0 && (
          <div
            className="rounded-lg p-2 space-y-1 text-[10px]"
            style={{
              background: 'var(--bg-base)',
              border: '1px solid var(--border-subtle)',
              color: 'var(--text-secondary)'
            }}
          >
            {mimicBreakdown.map((line, i) => (
              <div key={i}>{line}</div>
            ))}
          </div>
        )}

        <button
          onClick={handleExportJianying}
          disabled={exporting}
          className="nodrag wb-btn-primary w-full py-2 rounded-lg disabled:opacity-50 text-xs flex items-center justify-center gap-1.5 cursor-pointer"
        >
          {exporting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Scissors className="w-3.5 h-3.5" />}
          {exporting ? '正在生成剪映草稿...' : '批量生视频 + 写入剪映草稿'}
        </button>

        {draftResult && (
          <div className="text-[10px] text-emerald-500 flex items-start gap-1.5">
            <CheckCircle2 className="w-3.5 h-3.5 shrink-0 mt-0.5" />
            <span className="break-all">{draftResult}</span>
          </div>
        )}
      </div>

      <Handle
        id="out:renderBundle"
        type="source"
        position={Position.Right}
        className="!w-3 !h-3 !bg-[#d4b483] !border-2 !border-[var(--bg-elevated)]"
      />
    </div>
  )
}
