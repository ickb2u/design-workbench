import React, { useEffect, useRef, useState } from 'react'
import {
  Sparkles,
  Mic,
  MicOff,
  Send,
  ArrowUpRight,
  Cpu,
  Box,
  Palette,
  Sofa,
  Wand2,
  Presentation,
  Loader2,
  CheckCircle2,
  ShieldCheck,
  Square,
  Layers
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
    title: '平面转立面 5步',
    desc: '红箭头白模 → 软装优化 → 风格渲染 → PBR精修',
    skill: 'floorplan-to-elevation',
    prompt: '按平面转立面5步流水线处理当前户型图，生成客餐厅白模立面、软装优化、参考图风格渲染与PBR光影精修。',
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
    title: 'QA 一致性重试演练',
    desc: '触发多视角材质偏差检测并自动执行修图重试',
    skill: 'consistency-qa-loop',
    prompt: '请对全屋客餐厅多角度效果图执行一致性 QA 审查，若存在材质或色温不一致则自动重试修图（qa-retry）。',
    icon: <Sofa className="w-4 h-4 text-cyan-400" />
  },
  {
    title: 'CAD 承重墙平面灵感',
    desc: '锁定黑色承重墙批量生成平面方案与材料表',
    skill: 'cad-layout-bomb',
    prompt: '保留原始CAD中的黑色承重墙结构不可拆除，批量生成多套平面布置方案与彩平图，并整理主材清单。',
    icon: <Wand2 className="w-4 h-4 text-fuchsia-400" />
  },
  {
    title: '交互式汇报 PPT',
    desc: '平面图 + 效果图 + 色卡 + 视频一键排网页/PPT',
    skill: 'interior-design-director',
    prompt: '请将本项目的平面图、全屋效果图与漫游动画整合成高审美交互式方案汇报结构，并提取主色调色卡。',
    icon: <Presentation className="w-4 h-4 text-violet-400" />
  }
]

interface SpeechRecognitionLike {
  lang: string
  continuous: boolean
  interimResults: boolean
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null
  onerror: (() => void) | null
  onend: (() => void) | null
  start: () => void
  stop: () => void
}

export const CodeModePanel: React.FC = () => {
  const {
    messages,
    skills,
    selectedSkillId,
    setSelectedSkillId,
    liveProgressEvents,
    isRunningAgent,
    pendingCodePrompt,
    setPendingCodePrompt,
    sendCodePrompt,
    cancelActiveAgentTask,
    syncImageToCanvas,
    syncAllImagesToCanvas,
    gatewayConfig
  } = useWorkbenchStore()

  const endRef = useRef<HTMLDivElement>(null)
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null)
  const [listening, setListening] = useState(false)
  const [voiceTip, setVoiceTip] = useState('')

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages, isRunningAgent, liveProgressEvents])

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    if (!pendingCodePrompt.trim() || isRunningAgent) return
    sendCodePrompt(pendingCodePrompt)
  }

  const toggleVoiceInput = () => {
    if (listening && recognitionRef.current) {
      recognitionRef.current.stop()
      setListening(false)
      return
    }
    const win = window as unknown as {
      SpeechRecognition?: new () => SpeechRecognitionLike
      webkitSpeechRecognition?: new () => SpeechRecognitionLike
    }
    const Ctor = win.SpeechRecognition || win.webkitSpeechRecognition
    if (!Ctor) {
      setVoiceTip('当前环境不支持 Web Speech 语音识别，可直接键入指令')
      setTimeout(() => setVoiceTip(''), 3000)
      return
    }
    const rec = new Ctor()
    rec.lang = 'zh-CN'
    rec.continuous = false
    rec.interimResults = false
    rec.onresult = (event) => {
      const text = event.results?.[0]?.[0]?.transcript ?? ''
      if (text) {
        setPendingCodePrompt(pendingCodePrompt ? `${pendingCodePrompt} ${text}` : text)
      }
    }
    rec.onerror = () => setListening(false)
    rec.onend = () => setListening(false)
    recognitionRef.current = rec
    setListening(true)
    rec.start()
  }

  const latestProgress = liveProgressEvents[liveProgressEvents.length - 1]

  return (
    <div className="flex flex-col h-full bg-[#0e1017] border-r border-white/10">
      {/* 顶部状态提示 */}
      <div className="px-4 py-2.5 border-b border-white/10 flex items-center justify-between bg-white/[0.02]">
        <div className="flex items-center gap-2">
          <Cpu className="w-4 h-4 text-indigo-400" />
          <span className="text-xs font-semibold text-slate-200">Code 智能体工作台</span>
          <span className="text-[10px] px-2 py-0.5 rounded-full bg-indigo-500/15 text-indigo-300 border border-indigo-500/25">
            {gatewayConfig.mode === 'mock' ? 'Mock 技能编排模式' : `Live · ${gatewayConfig.deepseekModel}`}
          </span>
        </div>
        <span className="text-[10px] text-slate-400">
          已装载 {skills.length || 5} 个 SKILL.md
        </span>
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
                一句话调度 DeepSeek Harness、领域 SKILL.md、多视角一致性 QA 与无限画布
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
                    <div className="flex flex-wrap items-center gap-1.5">
                      {msg.loadedSkills.map((sk) => (
                        <span
                          key={sk}
                          className="text-[10px] font-mono px-2 py-0.5 rounded bg-violet-500/15 text-violet-300 border border-violet-500/25"
                        >
                          skill: {sk}
                        </span>
                      ))}
                      {msg.simulationStatus && (
                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-white/5 text-slate-400">
                          {msg.simulationStatus === 'live' ? 'Live 真实网关' : 'Mock 演练'}
                        </span>
                      )}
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

                  {msg.qaReport && (
                    <div className="rounded-lg bg-emerald-500/10 border border-emerald-500/25 p-2.5 space-y-1.5">
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="font-semibold text-emerald-300 flex items-center gap-1">
                          <ShieldCheck className="w-3.5 h-3.5" />
                          一致性 QA 复检：{msg.qaReport.passed ? '通过' : '存在告警'}
                        </span>
                        <span className="font-mono text-[10px] text-emerald-200/80">
                          自动修图重试：{msg.qaReport.retries} 次
                        </span>
                      </div>
                      <div className="space-y-0.5 text-[10px] text-slate-300">
                        {msg.qaReport.checks.map((c, idx) => (
                          <div key={idx}>
                            • <span className="text-slate-100 font-medium">{c.item}</span>：{c.detail}
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  <p className="text-xs text-slate-200 leading-relaxed">{msg.content}</p>

                  {msg.images && msg.images.length > 0 && (
                    <div className="space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="text-[10px] text-slate-400">产出 {msg.images.length} 张空间效果图</span>
                        <button
                          onClick={() => syncAllImagesToCanvas(msg.images!)}
                          className="text-[10px] px-2 py-1 rounded-md bg-indigo-600/80 hover:bg-indigo-500 text-white flex items-center gap-1"
                        >
                          <Layers className="w-3 h-3" /> 全部同步到画布
                        </button>
                      </div>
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
                    </div>
                  )}
                </div>
              )}
            </div>
          ))
        )}

        {/* 流式实时执行进度时间线 */}
        {isRunningAgent && (
          <div className="rounded-xl bg-[#151821] border border-indigo-500/30 p-3 space-y-2.5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-xs text-indigo-300 font-medium">
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>{latestProgress?.message || '正在启动技能路由与 DeepSeek Harness 编排...'}</span>
              </div>
              <button
                onClick={cancelActiveAgentTask}
                className="px-2 py-1 rounded-md bg-rose-500/20 hover:bg-rose-500/35 text-rose-300 text-[10px] flex items-center gap-1"
              >
                <Square className="w-2.5 h-2.5 fill-current" /> 停止
              </button>
            </div>
            <div className="w-full h-1.5 rounded-full bg-white/10 overflow-hidden">
              <div
                className="h-full bg-gradient-to-r from-indigo-500 to-cyan-400 transition-all duration-300"
                style={{ width: `${latestProgress?.progress ?? 12}%` }}
              />
            </div>
            {liveProgressEvents.length > 0 && (
              <div className="space-y-1 font-mono text-[10px] text-slate-400">
                {liveProgressEvents.map((ev, i) => (
                  <div key={i} className="truncate">
                    [{ev.progress}%] {ev.message}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
        <div ref={endRef} />
      </div>

      {/* 底部指令输入框 */}
      <form onSubmit={handleSubmit} className="p-3 border-t border-white/10 bg-[#11131b]">
        {voiceTip && <div className="text-[10px] text-amber-300 mb-1.5 px-1">{voiceTip}</div>}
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
            placeholder="输入或语音描述你的设计需求（例：把四层别墅平面图做成现代东方风格效果图，执行一致性 QA 检查）..."
            className="w-full bg-transparent text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none resize-none"
          />
          <div className="flex items-center justify-between gap-2">
            <select
              value={selectedSkillId}
              onChange={(e) => setSelectedSkillId(e.target.value)}
              className="bg-[#0d0f15] border border-white/10 rounded-lg px-2 py-1 text-[10px] text-slate-300 max-w-[200px]"
            >
              <option value="">Skills：自动智能路由</option>
              {skills.map((sk) => (
                <option key={sk.id} value={sk.id}>
                  {sk.name} ({sk.id})
                </option>
              ))}
            </select>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={toggleVoiceInput}
                title="中文语音指令"
                className={`p-1.5 rounded-lg transition ${
                  listening
                    ? 'bg-rose-500 text-white animate-pulse'
                    : 'bg-white/5 hover:bg-white/10 text-slate-300'
                }`}
              >
                {listening ? <MicOff className="w-3.5 h-3.5" /> : <Mic className="w-3.5 h-3.5" />}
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
