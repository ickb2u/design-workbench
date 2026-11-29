import React, { useEffect, useRef } from 'react'
import {
  Sparkles,
  Mic,
  Send,
  ArrowUpRight,
  Cpu,
  Box,
  Palette,
  Sofa,
  Wand2,
  Presentation,
  Loader2,
  CheckCircle2
} from 'lucide-react'
import { useWorkbenchStore } from '../store/useWorkbenchStore'

const QUICK_SCENES = [
  {
    title: '全屋效果图',
    desc: '平面图 + 风格图直出多视角一致效果图',
    skill: 'interior-design-director',
    prompt: '请根据我上传的四层别墅平面图与风格参考图，生成16:9多角度一致的客餐厅及主卧效果图，不要出现文字和人物。',
    icon: <Sparkles className="w-4 h-4 text-indigo-400" />
  },
  {
    title: 'AI 自动 3D 建模',
    desc: '调用 Blender/SU/3dsMax MCP 自动建白模',
    skill: 'blender-mcp-modeling',
    prompt: '基于首层平面图调用 Blender MCP 自动生成带墙体、门窗与基础软装布局的3D白模，并导出多角度白模截图。',
    icon: <Box className="w-4 h-4 text-emerald-400" />
  },
  {
    title: '风格参考提取',
    desc: '拆解参考图材质、色卡、灯光与叙事锚点',
    skill: 'style-ref-extract-zh',
    prompt: '请提取这张参考图的材质体系、灯光色温和软装风格参数，作为当前项目的全局渲染风格锚点。',
    icon: <Palette className="w-4 h-4 text-amber-400" />
  },
  {
    title: '软装替换精修',
    desc: '保持硬装与光影不变，精准替换家具单品',
    skill: 'furniture-swap-qa',
    prompt: '保持当前客厅硬装吊顶与自然光影完全不变，将沙发替换为意式低矮模块化布艺沙发并做PBR材质精修。',
    icon: <Sofa className="w-4 h-4 text-cyan-400" />
  },
  {
    title: '漫游动画成片',
    desc: '统一植入人物 → 分镜视频 → 剪映自动剪辑',
    skill: 'jianying-auto-edit',
    prompt: '把当前选中的全屋效果图统一植入人物生成漫游分镜，合成动画视频并配乐写入本地剪映草稿。',
    icon: <Wand2 className="w-4 h-4 text-fuchsia-400" />
  },
  {
    title: '交互式汇报 PPT',
    desc: '平面图 + 效果图 + 色卡 + 视频一键排网页/PPT',
    skill: 'presentation-builder',
    prompt: '请将本项目的平面图、全屋效果图与漫游动画整合成高审美交互式 HTML 方案汇报 PPT，并自动提取配色色卡。',
    icon: <Presentation className="w-4 h-4 text-violet-400" />
  }
]

export const CodeModePanel: React.FC = () => {
  const {
    messages,
    isRunningAgent,
    pendingCodePrompt,
    setPendingCodePrompt,
    sendCodePrompt,
    syncImageToCanvas,
    gatewayConfig
  } = useWorkbenchStore()

  const endRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages, isRunningAgent])

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    if (!pendingCodePrompt.trim() || isRunningAgent) return
    sendCodePrompt(pendingCodePrompt)
  }

  return (
    <div className="flex flex-col h-full bg-[#0e1017] border-r border-white/10">
      {/* 顶部状态提示 */}
      <div className="px-4 py-2.5 border-b border-white/10 flex items-center justify-between bg-white/[0.02]">
        <div className="flex items-center gap-2">
          <Cpu className="w-4 h-4 text-indigo-400" />
          <span className="text-xs font-semibold text-slate-200">Code 智能体工作台</span>
          <span className="text-[10px] px-2 py-0.5 rounded-full bg-indigo-500/15 text-indigo-300 border border-indigo-500/25">
            {gatewayConfig.mode === 'mock' ? '演练模式 · 待接号池/Harness' : gatewayConfig.deepseekModel}
          </span>
        </div>
        <span className="text-[10px] text-slate-500">文件与画布全局共享</span>
      </div>

      {/* 主对话区域 */}
      <div className="flex-1 overflow-y-auto px-4 py-5 space-y-5">
        {messages.length === 0 ? (
          <div className="max-w-xl mx-auto pt-4 space-y-6">
            <div className="text-center space-y-1.5">
              <div className="text-xl font-bold tracking-tight bg-gradient-to-r from-indigo-300 via-cyan-200 to-violet-300 bg-clip-text text-transparent">
                把灵感，变成可交付作品
              </div>
              <p className="text-xs text-slate-400">
                一句话调度 DeepSeek Harness、3D MCP、并发渲染与剪映自动成片
              </p>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              {QUICK_SCENES.map((scene) => (
                <button
                  key={scene.title}
                  onClick={() => sendCodePrompt(scene.prompt, scene.skill)}
                  className="text-left p-3 rounded-xl bg-[#151821] hover:bg-[#1c202d] border border-white/10 hover:border-indigo-400/40 transition group"
                >
                  <div className="flex items-center justify-between mb-1.5">
                    <div className="p-1.5 rounded-lg bg-white/5">{scene.icon}</div>
                    <ArrowUpRight className="w-3.5 h-3.5 text-slate-500 group-hover:text-indigo-300 transition" />
                  </div>
                  <div className="text-xs font-semibold text-slate-100">{scene.title}</div>
                  <div className="text-[11px] text-slate-400 mt-0.5 leading-relaxed">{scene.desc}</div>
                </button>
              ))}
            </div>
          </div>
        ) : (
          messages.map((msg) => (
            <div key={msg.id} className={msg.role === 'user' ? 'flex justify-end' : 'space-y-2.5'}>
              {msg.role === 'user' ? (
                <div className="max-w-[85%] rounded-2xl rounded-tr-sm bg-indigo-600/85 px-3.5 py-2.5 text-xs text-white leading-relaxed shadow">
                  {msg.content}
                </div>
              ) : (
                <div className="rounded-xl bg-[#151821] border border-white/10 p-3.5 space-y-3">
                  {msg.loadedSkills && (
                    <div className="flex flex-wrap gap-1.5">
                      {msg.loadedSkills.map((sk) => (
                        <span
                          key={sk}
                          className="text-[10px] font-mono px-2 py-0.5 rounded bg-violet-500/15 text-violet-300 border border-violet-500/25"
                        >
                          skill: {sk}
                        </span>
                      ))}
                    </div>
                  )}

                  {msg.steps && (
                    <div className="space-y-1 bg-[#0b0d13] rounded-lg p-2.5 border border-white/5 font-mono text-[11px] text-slate-400">
                      {msg.steps.map((st, idx) => (
                        <div key={idx} className="flex items-start gap-1.5">
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0 mt-0.5" />
                          <span>{st}</span>
                        </div>
                      ))}
                    </div>
                  )}

                  <p className="text-xs text-slate-200 leading-relaxed">{msg.content}</p>

                  {msg.images && msg.images.length > 0 && (
                    <div className="grid grid-cols-2 gap-2">
                      {msg.images.map((img) => (
                        <div
                          key={img.id}
                          className="group relative rounded-lg overflow-hidden border border-white/10 bg-[#0b0d13]"
                        >
                          <img src={img.url} alt={img.title} className="w-full h-28 object-cover" />
                          <div className="px-2 py-1 text-[10px] text-slate-300 truncate">{img.title}</div>
                          <button
                            onClick={() => syncImageToCanvas(img)}
                            className="opacity-0 group-hover:opacity-100 absolute top-1.5 right-1.5 px-2 py-1 rounded-md bg-indigo-600 hover:bg-indigo-500 text-[10px] text-white font-medium shadow transition"
                          >
                            同步到画布 →
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          ))
        )}

        {isRunningAgent && (
          <div className="flex items-center gap-2 text-xs text-indigo-300 px-2">
            <Loader2 className="w-4 h-4 animate-spin" />
            <span>正在解析设计意图并并发调度渲染与一致性自检...</span>
          </div>
        )}
        <div ref={endRef} />
      </div>

      {/* 底部指令输入框 */}
      <form onSubmit={handleSubmit} className="p-3 border-t border-white/10 bg-[#11131b]">
        <div className="rounded-xl bg-[#171a24] border border-white/10 focus-within:border-indigo-400/60 p-2.5 space-y-2">
          <textarea
            value={pendingCodePrompt}
            onChange={(e) => setPendingCodePrompt(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault()
                handleSubmit(e)
              }
            }}
            rows={2}
            placeholder="输入或语音描述你的设计需求（例：把四层别墅平面图做成现代东方风格10张效果图，再生成漫游视频和PPT）..."
            className="w-full bg-transparent text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none resize-none"
          />
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-1.5 text-[10px] text-slate-400">
              <span className="px-1.5 py-0.5 rounded bg-white/5">Skills 自动路由</span>
              <span className="px-1.5 py-0.5 rounded bg-white/5">Blender MCP</span>
              <span className="px-1.5 py-0.5 rounded bg-white/5">剪映草稿</span>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                title="语音指令（后期接入 Whisper/实时语音）"
                className="p-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-slate-300"
              >
                <Mic className="w-3.5 h-3.5" />
              </button>
              <button
                type="submit"
                disabled={isRunningAgent || !pendingCodePrompt.trim()}
                className="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white text-xs font-medium flex items-center gap-1"
              >
                <Send className="w-3.5 h-3.5" /> 发送
              </button>
            </div>
          </div>
        </div>
      </form>
    </div>
  )
}
