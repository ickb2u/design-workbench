import React, { useEffect, useRef, useState } from 'react'
import {
  Sparkles,
  Mic,
  MicOff,
  Send,
  ArrowUpRight,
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
    title: '全屋一致性效果图',
    desc: '平面图 + 风格图直出多视角统一表现',
    skill: 'interior-design-director',
    prompt: '请根据我上传的四层别墅平面图与风格参考图，生成16:9多角度一致的客餐厅及主卧效果图，不要出现文字和人物。',
    icon: <Sparkles className="w-4 h-4 text-[#d4b483]" />
  },
  {
    title: '平面转立面 5步',
    desc: '红箭头白模 → 软装优化 → PBR 精修',
    skill: 'floorplan-to-elevation',
    prompt: '按平面转立面5步流水线处理当前户型图，生成客餐厅白模立面、软装优化、参考图风格渲染与PBR光影精修。',
    icon: <Box className="w-4 h-4 text-[#d4b483]" />
  },
  {
    title: '风格与色卡提取',
    desc: '结构化拆解材质、色温与软装基调',
    skill: 'style-ref-extract-zh',
    prompt: '请提取这张参考图的材质体系、灯光色温和软装风格参数，作为当前项目的全局渲染风格锚点。',
    icon: <Palette className="w-4 h-4 text-[#d4b483]" />
  },
  {
    title: 'QA 一致性复检',
    desc: '视觉质检材质色温偏差并自动修图',
    skill: 'consistency-qa-loop',
    prompt: '请对全屋客餐厅多角度效果图执行一致性 QA 审查，若存在材质或色温不一致则自动重试修图（qa-retry）。',
    icon: <Sofa className="w-4 h-4 text-[#d4b483]" />
  },
  {
    title: 'CAD 承重墙平面灵感',
    desc: '锁定承重结构批量推演布局与材料表',
    skill: 'cad-layout-bomb',
    prompt: '保留原始CAD中的黑色承重墙结构不可拆除，批量生成多套平面布置方案与彩平图，并整理主材清单。',
    icon: <Wand2 className="w-4 h-4 text-[#d4b483]" />
  },
  {
    title: '方案提案策划',
    desc: '串联平面、实图、色卡与漫游脚本',
    skill: 'interior-design-director',
    prompt: '请将本项目的平面图、全屋效果图与漫游动画整合成高审美交互式方案汇报结构，并提取主色调色卡。',
    icon: <Presentation className="w-4 h-4 text-[#d4b483]" />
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

  useEffect(() => {
    return () => {
      if (recognitionRef.current) {
        try {
          recognitionRef.current.stop()
        } catch {
          // ignore stop error on unmount
        }
        recognitionRef.current = null
      }
    }
  }, [])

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
        const latestPrompt = useWorkbenchStore.getState().pendingCodePrompt
        setPendingCodePrompt(latestPrompt ? `${latestPrompt} ${text}` : text)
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
    <div className="flex flex-col h-full bg-[#0e0e11] border-r border-white/[0.07]">
      {/* 极简状态条 */}
      <div className="px-5 py-3 border-b border-white/[0.07] flex items-center justify-between">
        <div className="flex items-center gap-2.5">
          <span className="w-2 h-2 rounded-full bg-[#d4b483]" />
          <span className="text-xs font-medium text-[#f4f4f5] tracking-wide">设计智能体</span>
          <span className="text-[11px] px-2 py-0.5 rounded-full bg-[#1b1b21] text-[#a1a1aa] border border-white/[0.07]">
            {gatewayConfig.mode === 'mock' ? '演练模式' : `Live · ${gatewayConfig.deepseekModel}`}
          </span>
        </div>
        <span className="text-[11px] font-mono tabular-nums text-[#71717a]">
          {skills.length} Skills Ready
        </span>
      </div>

      {/* 主对话与画廊区 */}
      <div className="flex-1 overflow-y-auto px-5 py-6 space-y-6">
        {messages.length === 0 ? (
          <div className="max-w-lg mx-auto pt-6 space-y-8">
            <div className="space-y-2.5">
              <div className="text-[11px] uppercase tracking-[0.24em] text-[#d4b483]">
                Spatial Intelligence Workbench
              </div>
              <h1 className="font-editorial text-[28px] font-medium tracking-wide text-[#f4f4f5] leading-snug">
                一念造境，空间自生。
              </h1>
              <p className="text-[13px] text-[#a1a1aa] leading-relaxed">
                以自然语言调度空间编排、3D 毫米建模、多视角一致性复检与交互式提案交付。
              </p>
            </div>

            <div className="grid grid-cols-2 gap-3">
              {QUICK_SCENES.map((scene) => (
                <button
                  key={scene.title}
                  onClick={() => sendCodePrompt(scene.prompt, scene.skill)}
                  className="text-left p-3.5 rounded-xl bg-[#141418] hover:bg-[#1b1b21] border border-white/[0.07] hover:border-[#d4b483]/35 transition-all group cursor-pointer"
                >
                  <div className="flex items-center justify-between mb-2.5">
                    <div className="w-8 h-8 rounded-lg bg-[#1b1b21] border border-white/[0.06] flex items-center justify-center group-hover:border-[#d4b483]/30 transition">
                      {scene.icon}
                    </div>
                    <ArrowUpRight className="w-3.5 h-3.5 text-[#52525b] group-hover:text-[#d4b483] transition" />
                  </div>
                  <div className="text-[13px] font-medium text-[#f4f4f5]">{scene.title}</div>
                  <div className="text-[11px] text-[#a1a1aa] mt-1 leading-relaxed">{scene.desc}</div>
                </button>
              ))}
            </div>
          </div>
        ) : (
          messages.map((msg) => (
            <div key={msg.id} className={msg.role === 'user' ? 'flex justify-end' : 'space-y-3'}>
              {msg.role === 'user' ? (
                <div className="max-w-[84%] rounded-2xl rounded-tr-sm bg-[#23232b] border border-white/[0.08] px-4 py-3 text-[13px] text-[#f4f4f5] leading-relaxed">
                  {msg.content}
                </div>
              ) : (
                <div className="rounded-2xl bg-[#141418] border border-white/[0.08] p-4 space-y-3.5">
                  {msg.loadedSkills && (
                    <div className="flex flex-wrap items-center gap-1.5">
                      {msg.loadedSkills.map((sk) => (
                        <span
                          key={sk}
                          className="text-[10px] font-mono px-2 py-0.5 rounded-md bg-[#1b1b21] text-[#d4b483] border border-[#d4b483]/20"
                        >
                          {sk}
                        </span>
                      ))}
                      {msg.simulationStatus && (
                        <span className="text-[10px] px-2 py-0.5 rounded-md bg-white/[0.04] text-[#a1a1aa]">
                          {msg.simulationStatus === 'live' ? 'Live 真实网关' : 'Mock 演练'}
                        </span>
                      )}
                    </div>
                  )}

                  {msg.steps && (
                    <div className="space-y-1.5 bg-[#0e0e11] rounded-xl p-3 border border-white/[0.06] font-mono text-[11px] text-[#a1a1aa]">
                      {msg.steps.map((st, idx) => (
                        <div key={idx} className="flex items-start gap-2">
                          <CheckCircle2 className="w-3.5 h-3.5 text-[#6ee7b7] shrink-0 mt-0.5" />
                          <span>{st}</span>
                        </div>
                      ))}
                    </div>
                  )}

                  {msg.qaReport && (
                    <div className="rounded-xl bg-[#0e0e11] border border-[#6ee7b7]/25 p-3 space-y-1.5">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-medium text-[#6ee7b7] flex items-center gap-1.5">
                          <ShieldCheck className="w-3.5 h-3.5" />
                          一致性 QA 复检：{msg.qaReport.passed ? '通过' : '需关注'}
                        </span>
                        <span className="font-mono text-[10px] text-[#a1a1aa]">
                          自动修图重试 {msg.qaReport.retries} 次
                        </span>
                      </div>
                      <div className="space-y-1 text-[11px] text-[#a1a1aa]">
                        {msg.qaReport.checks.map((c, idx) => (
                          <div key={idx}>
                            · <span className="text-[#e4e4e7]">{c.item}</span> — {c.detail}
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  <p className="text-[13px] text-[#e4e4e7] leading-relaxed">{msg.content}</p>

                  {msg.images && msg.images.length > 0 && (
                    <div className="space-y-2.5 pt-1">
                      <div className="flex items-center justify-between">
                        <span className="text-[11px] text-[#a1a1aa]">产出 {msg.images.length} 张空间效果图</span>
                        <button
                          onClick={() => syncAllImagesToCanvas(msg.images!)}
                          className="text-[11px] px-2.5 py-1 rounded-lg bg-[#d4b483] hover:bg-[#e4c99b] text-[#09090b] font-medium flex items-center gap-1 transition cursor-pointer"
                        >
                          <Layers className="w-3 h-3" /> 全部同步至画布
                        </button>
                      </div>
                      <div className="grid grid-cols-2 gap-2.5">
                        {msg.images.map((img) => (
                          <div
                            key={img.id}
                            className="group relative rounded-xl overflow-hidden border border-white/[0.08] bg-[#09090b]"
                          >
                            <img src={img.url} alt={img.title} className="w-full h-28 object-cover" />
                            <div className="px-2.5 py-1.5 text-[11px] text-[#d4d4d8] truncate">{img.title}</div>
                            <button
                              onClick={() => syncImageToCanvas(img)}
                              className="opacity-0 group-hover:opacity-100 absolute top-2 right-2 px-2 py-1 rounded-md bg-[#09090b]/85 border border-[#d4b483]/40 text-[10px] text-[#e4c99b] font-medium backdrop-blur transition cursor-pointer"
                            >
                              送入画布 →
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

        {/* 流式实时执行卡片 */}
        {isRunningAgent && (
          <div className="rounded-2xl bg-[#141418] border border-[#d4b483]/30 p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs text-[#e4c99b] font-medium">
                <Loader2 className="w-4 h-4 animate-spin text-[#d4b483]" />
                <span>{latestProgress?.message || '正在调度技能路由与 DeepSeek Harness...'}</span>
              </div>
              <button
                onClick={cancelActiveAgentTask}
                className="px-2.5 py-1 rounded-lg bg-[#1b1b21] hover:bg-rose-500/20 text-[#f87171] border border-white/[0.08] text-[11px] flex items-center gap-1 cursor-pointer"
              >
                <Square className="w-2.5 h-2.5 fill-current" /> 停止
              </button>
            </div>
            <div className="w-full h-1 rounded-full bg-white/[0.07] overflow-hidden">
              <div
                className="h-full bg-[#d4b483] transition-all duration-300"
                style={{ width: `${latestProgress?.progress ?? 12}%` }}
              />
            </div>
            {liveProgressEvents.length > 0 && (
              <div className="space-y-1 font-mono text-[10px] text-[#a1a1aa]">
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

      {/* 底部悬浮质感命令栏 */}
      <form onSubmit={handleSubmit} className="p-4 border-t border-white/[0.07] bg-[#0e0e11]">
        {voiceTip && <div className="text-[11px] text-[#d4b483] mb-2 px-1">{voiceTip}</div>}
        <div className="rounded-2xl bg-[#141418] border border-white/[0.10] focus-within:border-[#d4b483]/50 p-3 space-y-2.5 transition">
          <textarea
            value={pendingCodePrompt}
            onChange={(e) => setPendingCodePrompt(e.target.value)}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing || e.keyCode === 229) return
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault()
                handleSubmit(e)
              }
            }}
            rows={2}
            placeholder="描述空间设计意图，或点击麦克风语音下达指令..."
            className="w-full bg-transparent text-[13px] text-[#f4f4f5] placeholder:text-[#71717a] focus:outline-none resize-none leading-relaxed"
          />
          <div className="flex items-center justify-between gap-2 pt-1 border-t border-white/[0.06]">
            <select
              value={selectedSkillId}
              onChange={(e) => setSelectedSkillId(e.target.value)}
              className="bg-[#1b1b21] border border-white/[0.08] rounded-lg px-2.5 py-1.5 text-[11px] text-[#d4d4d8] max-w-[210px] focus:outline-none"
            >
              <option value="">Skills：自动智能路由</option>
              {skills.map((sk) => (
                <option key={sk.id} value={sk.id}>
                  {sk.name}
                </option>
              ))}
            </select>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={toggleVoiceInput}
                title="中文语音指令"
                className={`p-2 rounded-lg border transition cursor-pointer ${
                  listening
                    ? 'bg-rose-500/20 border-rose-400/50 text-rose-300 animate-pulse'
                    : 'bg-[#1b1b21] hover:bg-[#23232b] border-white/[0.08] text-[#a1a1aa] hover:text-[#f4f4f5]'
                }`}
              >
                {listening ? <MicOff className="w-3.5 h-3.5" /> : <Mic className="w-3.5 h-3.5" />}
              </button>
              <button
                type="submit"
                disabled={isRunningAgent || !pendingCodePrompt.trim()}
                className="px-4 py-1.5 rounded-lg bg-[#d4b483] hover:bg-[#e4c99b] disabled:opacity-40 text-[#09090b] text-xs font-semibold flex items-center gap-1.5 transition cursor-pointer"
              >
                <Send className="w-3.5 h-3.5" /> 执行
              </button>
            </div>
          </div>
        </div>
      </form>
    </div>
  )
}
