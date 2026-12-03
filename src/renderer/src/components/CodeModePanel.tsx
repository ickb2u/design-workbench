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
  Layers,
  Eraser,
  Paintbrush,
  Grid,
  Home,
  UserCheck,
  Columns2
} from 'lucide-react'
import { useWorkbenchStore } from '../store/useWorkbenchStore'
import { WORKSHOP_PRESETS } from '../../../shared/workflow/workshopPresets'

type SkillHubCategory = '全部' | '毛坯与净空' | '彩平与施工' | '换材与物料' | '全案与建筑'

const SKILL_HUB_CATEGORIES: SkillHubCategory[] = ['全部', '毛坯与净空', '彩平与施工', '换材与物料', '全案与建筑']

const DESIGNER_PERSONAS = [
  { id: '', label: '人设：默认均衡', prefix: '' },
  {
    id: 'italian-minimal',
    label: '意式极简豪宅主案',
    prefix: '【设计师人设：意式极简豪宅主案 · 强调大尺幅洞石、烟熏橡木、2700K 无主灯线性洗墙、克制留白】'
  },
  {
    id: 'french-vintage',
    label: '法式中古美学总监',
    prefix: '【设计师人设：法式中古美学总监 · 强调鱼骨拼胡桃木、精致石膏线、拉丝香槟黄铜、暖奶油与焦糖皮质】'
  },
  {
    id: 'song-wabi',
    label: '宋氏原木侘寂学者',
    prefix: '【设计师人设：宋氏原木侘寂学者 · 强调天然微水泥、原木格栅、亚麻织物、禅意自然漫射光】'
  },
  {
    id: 'commercial-arch',
    label: '商业空间与庭院顾问',
    prefix: '【设计师人设：商业空间与庭院顾问 · 强调建筑体块韵律、干挂石材、戏剧性光影与蓝调时刻夜景】'
  }
]

const QUICK_SCENES: Array<{
  title: string
  desc: string
  category: Exclude<SkillHubCategory, '全部'>
  skill: string
  prompt: string
  icon: React.ReactNode
}> = [
  {
    title: '毛坯房翻新直出',
    desc: '锁定实拍窗洞与梁柱，1 分钟出多风格实景',
    category: '毛坯与净空',
    skill: 'rough-room-staging',
    prompt: '保留上传毛坯房照片的原始窗洞、梁柱结构与相机透视，生成 3 套高定现代极简与法式中古硬装+软装实拍方案。',
    icon: <Home className="w-4 h-4" style={{ color: 'var(--accent-brass)' }} />
  },
  {
    title: '二手房一键清空旧家具',
    desc: '无痕擦除杂物旧家具，还原干净空房底图',
    category: '毛坯与净空',
    skill: 'remove-furniture-empty',
    prompt: '请一键清空这张二手房现状照片中的所有旧家具与生活杂物，保留原墙面、窗洞、地板与采光，输出干净空房底图。',
    icon: <Eraser className="w-4 h-4" style={{ color: 'var(--accent-brass)' }} />
  },
  {
    title: '一键汇报级彩平图',
    desc: '黑白 CAD 平面秒变木纹投影彩色平面图',
    category: '彩平与施工',
    skill: 'colored-floorplan',
    prompt: '严格锁定黑白 CAD 平面图的墙体与家具布局，生成正顶视汇报级彩平图（鱼骨拼木地板、暖灰石材、柔和投影与功能分区）。',
    icon: <Grid className="w-4 h-4" style={{ color: 'var(--accent-brass)' }} />
  },
  {
    title: '局部标记 · 多材质替换',
    desc: '锁定原图 90% 构图，仅替换指定区域材质',
    category: '换材与物料',
    skill: 'multi-material-swap',
    prompt: '保持原效果图构图与视角不变，仅执行局部多材质替换：#1 地面换鱼骨拼胡桃木，#2 背景墙换罗马洞石，#3 沙发换米白羊羔绒。',
    icon: <Paintbrush className="w-4 h-4" style={{ color: 'var(--accent-brass)' }} />
  },
  {
    title: '空间 CMF 材质物料板',
    desc: '自动提炼石材/木饰面/布艺/五金杂志级情绪板',
    category: '换材与物料',
    skill: 'cmf-material-board',
    prompt: '请根据当前方案效果图，提炼色彩、石材、木饰面、布艺与拉丝黄铜五金工艺，生成一张 90° 俯拍平铺的杂志级 CMF 材质物料情绪板。',
    icon: <Palette className="w-4 h-4" style={{ color: 'var(--accent-brass)' }} />
  },
  {
    title: '全屋一致性效果图',
    desc: '平面图 + 风格图直出多视角统一表现',
    category: '全案与建筑',
    skill: 'interior-design-director',
    prompt: '请根据我上传的四层别墅平面图与风格参考图，生成16:9多角度一致的客餐厅及主卧效果图，不要出现文字和人物。',
    icon: <Sparkles className="w-4 h-4" style={{ color: 'var(--accent-brass)' }} />
  },
  {
    title: '建筑外立面与庭院改造',
    desc: '别墅外墙、私家庭院与蓝调时刻泛光重塑',
    category: '全案与建筑',
    skill: 'exterior-courtyard-redesign',
    prompt: '保留原有建筑体量与开窗韵律，将建筑外立面与私家庭院改造为现代干挂石材极简风格，并呈现蓝调时刻暖光夜景。',
    icon: <Presentation className="w-4 h-4" style={{ color: 'var(--accent-brass)' }} />
  },
  {
    title: '平面转立面 5步',
    desc: '红箭头白模 → 软装优化 → PBR 精修',
    category: '彩平与施工',
    skill: 'floorplan-to-elevation',
    prompt: '按平面转立面5步流水线处理当前户型图，生成客餐厅白模立面、软装优化、参考图风格渲染与PBR光影精修。',
    icon: <Box className="w-4 h-4" style={{ color: 'var(--accent-brass)' }} />
  },
  {
    title: 'QA 一致性复检',
    desc: '视觉质检材质色温偏差并自动修图',
    category: '全案与建筑',
    skill: 'consistency-qa-loop',
    prompt: '请对全屋客餐厅多角度效果图执行一致性 QA 审查，若存在材质或色温不一致则自动重试修图（qa-retry）。',
    icon: <Sofa className="w-4 h-4" style={{ color: 'var(--accent-brass)' }} />
  },
  {
    title: 'CAD 承重墙平面灵感',
    desc: '锁定承重结构批量推演布局与材料表',
    category: '彩平与施工',
    skill: 'cad-layout-bomb',
    prompt: '保留原始CAD中的黑色承重墙结构不可拆除，批量生成多套平面布置方案与彩平图，并整理主材清单。',
    icon: <Wand2 className="w-4 h-4" style={{ color: 'var(--accent-brass)' }} />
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
    inFlightAgentTaskIds,
    pendingCodePrompt,
    setPendingCodePrompt,
    sendCodePrompt,
    buildSceneFromNaturalLanguage,
    cancelActiveAgentTask,
    syncImageToCanvas,
    syncAllImagesToCanvas,
    openInpaintStudio,
    openCompareLightbox,
    gatewayConfig
  } = useWorkbenchStore()

  const endRef = useRef<HTMLDivElement>(null)
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null)
  const [listening, setListening] = useState(false)
  const [voiceTip, setVoiceTip] = useState('')
  const [activeHubCategory, setActiveHubCategory] = useState<SkillHubCategory>('全部')
  const [selectedPersonaId, setSelectedPersonaId] = useState<string>('')
  const [compareMsgId, setCompareMsgId] = useState<string | null>(null)
  const [comparePos, setComparePos] = useState<number>(50)

  const activePersona = DESIGNER_PERSONAS.find((p) => p.id === selectedPersonaId) ?? DESIGNER_PERSONAS[0]
  const visibleScenes =
    activeHubCategory === '全部'
      ? QUICK_SCENES
      : QUICK_SCENES.filter((s) => s.category === activeHubCategory)

  const dispatchWithPersona = (prompt: string, skill?: string) => {
    const finalPrompt = activePersona.prefix ? `${activePersona.prefix}\n${prompt}` : prompt
    sendCodePrompt(finalPrompt, skill)
  }

  useEffect(() => {
    if (messages.length === 0 && !isRunningAgent) return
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
    dispatchWithPersona(pendingCodePrompt)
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
    <div
      className="flex flex-col h-full"
      style={{ background: 'var(--bg-base)', borderRight: '1px solid var(--border-default)' }}
    >
      {/* 极简 Apple 状态栏 */}
      <div
        className="px-5 py-3 flex items-center justify-between"
        style={{ borderBottom: '1px solid var(--border-default)' }}
      >
        <div className="flex items-center gap-2.5">
          <span className="w-2 h-2 rounded-full" style={{ background: 'var(--accent-brass)' }} />
          <span className="text-xs font-semibold tracking-tight" style={{ color: 'var(--text-primary)' }}>
            设计智能体
          </span>
          <span
            className="text-[11px] px-2 py-0.5 rounded-full"
            style={{
              background: 'var(--bg-elevated)',
              color: 'var(--text-secondary)',
              border: '1px solid var(--border-default)'
            }}
          >
            {gatewayConfig.mode === 'mock' ? '演练模式' : `Live · ${gatewayConfig.deepseekModel}`}
          </span>
        </div>
        <span className="text-[11px] font-mono tabular-nums" style={{ color: 'var(--text-muted)' }}>
          {skills.length} Skills Ready
        </span>
      </div>

      {/* 主对话与画廊区 */}
      <div className="flex-1 overflow-y-auto px-5 py-6 space-y-6">
        {messages.length === 0 ? (
          <div className="max-w-lg mx-auto pt-4 space-y-7">
            <div className="space-y-2">
              <div className="text-[10px] font-medium uppercase tracking-[0.24em]" style={{ color: 'var(--accent-brass)' }}>
                Spatial Intelligence Workbench
              </div>
              <h1
                className="font-editorial text-[28px] font-medium tracking-[-0.02em] leading-snug"
                style={{ color: 'var(--text-primary)' }}
              >
                一念造境，空间自生。
              </h1>
              <p className="text-[13px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                以自然语言调度空间编排、3D 毫米建模、多视角一致性复检与交互式提案交付。
              </p>
            </div>

            <div className="space-y-3.5">
              <div
                className="rounded-2xl p-3.5 space-y-2.5"
                style={{
                  background: 'var(--bg-elevated)',
                  border: '1px solid var(--accent-brass-border)',
                  boxShadow: 'inset 0 1px 0 var(--specular-rim)'
                }}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 text-[12px] font-semibold min-w-0" style={{ color: 'var(--accent-brass)' }}>
                    <Layers className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">工作坊一键流水线（Workshop · 宫格同生 / 三图同参 / 日夜对比）</span>
                  </div>
                  <span className="text-[10px] tabular-nums shrink-0 whitespace-nowrap" style={{ color: 'var(--text-muted)' }}>
                    {WORKSHOP_PRESETS.length} 套模板
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  {WORKSHOP_PRESETS.map((preset) => (
                    <button
                      key={preset.id}
                      onClick={() => {
                        if (preset.launchAction === 'inpaint') {
                          openInpaintStudio({ initialPrompt: preset.prompt })
                          return
                        }
                        dispatchWithPersona(preset.prompt, preset.skillId)
                      }}
                      className="wb-card-interactive text-left p-2.5 rounded-[11px] cursor-pointer group"
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span className="text-[12px] font-medium truncate" style={{ color: 'var(--text-primary)' }}>
                          {preset.title}
                        </span>
                        <span
                          className="shrink-0 text-[9px] px-1.5 py-0.5 rounded-md font-medium"
                          style={{ background: 'var(--accent-brass-soft)', color: 'var(--accent-brass)' }}
                        >
                          {preset.badge}
                        </span>
                      </div>
                      <div className="text-[10px] mt-1 line-clamp-2 leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                        {preset.subtitle}
                      </div>
                      <div className="flex flex-wrap gap-1 mt-1.5">
                        {preset.stages.map((st) => (
                          <span
                            key={st}
                            className="text-[9px] px-1.5 py-0.5 rounded"
                            style={{ background: 'var(--bg-surface)', color: 'var(--text-muted)' }}
                          >
                            {st}
                          </span>
                        ))}
                      </div>
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {SKILL_HUB_CATEGORIES.map((cat) => (
                  <button
                    key={cat}
                    onClick={() => setActiveHubCategory(cat)}
                    className={`px-3 py-1 rounded-full text-[11px] cursor-pointer ${
                      activeHubCategory === cat ? 'wb-btn-primary' : 'wb-btn-secondary'
                    }`}
                  >
                    {cat}
                  </button>
                ))}
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                {visibleScenes.map((scene) => (
                  <button
                    key={scene.title}
                    onClick={() => dispatchWithPersona(scene.prompt, scene.skill)}
                    className="wb-card-interactive text-left p-3.5 rounded-[14px] group cursor-pointer"
                  >
                    <div className="flex items-center justify-between mb-2">
                      <div
                        className="w-8 h-8 rounded-[9px] flex items-center justify-center"
                        style={{ background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)' }}
                      >
                        {scene.icon}
                      </div>
                      <ArrowUpRight className="w-3.5 h-3.5 opacity-45 group-hover:opacity-100 transition-opacity" style={{ color: 'var(--accent-brass)' }} />
                    </div>
                    <div className="text-[13px] font-medium" style={{ color: 'var(--text-primary)' }}>
                      {scene.title}
                    </div>
                    <div className="text-[11px] mt-1 leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                      {scene.desc}
                    </div>
                  </button>
                ))}
              </div>
            </div>
          </div>
        ) : (
          messages.map((msg) => (
            <div key={msg.id} className={msg.role === 'user' ? 'flex justify-end' : 'space-y-3'}>
              {msg.role === 'user' ? (
                <div
                  className="max-w-[84%] rounded-2xl rounded-tr-sm px-4 py-3 text-[13px] leading-relaxed"
                  style={{
                    background: 'var(--bg-surface)',
                    border: '1px solid var(--border-default)',
                    color: 'var(--text-primary)'
                  }}
                >
                  {msg.content}
                </div>
              ) : (
                <div
                  className="rounded-2xl p-4 space-y-3.5"
                  style={{
                    background: 'var(--bg-elevated)',
                    border: '1px solid var(--border-default)'
                  }}
                >
                  {msg.loadedSkills && (
                    <div className="flex flex-wrap items-center gap-1.5">
                      {msg.loadedSkills.map((sk) => (
                        <span
                          key={sk}
                          className="text-[10px] font-mono px-2 py-0.5 rounded-md"
                          style={{
                            background: 'var(--accent-brass-soft)',
                            color: 'var(--accent-brass)',
                            border: '1px solid var(--accent-brass-border)'
                          }}
                        >
                          {sk}
                        </span>
                      ))}
                      {msg.simulationStatus && (
                        <span
                          className="text-[10px] px-2 py-0.5 rounded-md"
                          style={{ background: 'var(--bg-surface)', color: 'var(--text-secondary)' }}
                        >
                          {msg.simulationStatus === 'live' ? 'Live 真实网关' : 'Mock 演练'}
                        </span>
                      )}
                    </div>
                  )}

                  {msg.steps && (
                    <div
                      className="space-y-1.5 rounded-xl p-3 font-mono text-[11px]"
                      style={{
                        background: 'var(--bg-base)',
                        border: '1px solid var(--border-subtle)',
                        color: 'var(--text-secondary)'
                      }}
                    >
                      {msg.steps.map((st, idx) => (
                        <div key={idx} className="flex items-start gap-2">
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0 mt-0.5" />
                          <span>{st}</span>
                        </div>
                      ))}
                    </div>
                  )}

                  {msg.qaReport && (
                    <div
                      className="rounded-xl p-3 space-y-1.5"
                      style={{
                        background: 'var(--bg-base)',
                        border: '1px solid rgba(16, 185, 129, 0.30)'
                      }}
                    >
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-medium text-emerald-500 flex items-center gap-1.5">
                          <ShieldCheck className="w-3.5 h-3.5" />
                          一致性 QA 复检：{msg.qaReport.passed ? '通过' : '需关注'}
                        </span>
                        <span className="font-mono text-[10px]" style={{ color: 'var(--text-muted)' }}>
                          自动修图重试 {msg.qaReport.retries} 次
                        </span>
                      </div>
                      <div className="space-y-1 text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                        {msg.qaReport.checks.map((c, idx) => (
                          <div key={idx}>
                            · <span style={{ color: 'var(--text-primary)' }}>{c.item}</span> — {c.detail}
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  <p className="text-[13px] leading-relaxed" style={{ color: 'var(--text-primary)' }}>
                    {msg.content}
                  </p>

                  {msg.images && msg.images.length > 0 && (
                    <div className="space-y-2.5 pt-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                          产出 {msg.images.length} 张空间效果图
                        </span>
                        <div className="flex items-center gap-1.5">
                          {msg.images.length >= 2 && (
                            <button
                              onClick={() => setCompareMsgId((prev) => (prev === msg.id ? null : msg.id))}
                              className={`text-[11px] px-2 py-1 rounded-lg flex items-center gap-1 cursor-pointer ${
                                compareMsgId === msg.id ? 'wb-btn-primary' : 'wb-btn-secondary'
                              }`}
                            >
                              <Columns2 className="w-3 h-3" /> {compareMsgId === msg.id ? '退出对比' : '左右拉帘对比'}
                            </button>
                          )}
                          <button
                            onClick={() => syncAllImagesToCanvas(msg.images!)}
                            className="wb-btn-primary text-[11px] px-2.5 py-1 rounded-lg flex items-center gap-1 cursor-pointer"
                          >
                            <Layers className="w-3 h-3" /> 全部同步至画布
                          </button>
                        </div>
                      </div>

                      {compareMsgId === msg.id && msg.images.length >= 2 && (
                        <div
                          className="space-y-1.5 rounded-xl p-2"
                          style={{ background: 'var(--bg-canvas)', border: '1px solid var(--accent-brass-border)' }}
                        >
                          <div className="relative h-48 rounded-lg overflow-hidden select-none">
                            <img
                              src={msg.images[1].url}
                              alt={msg.images[1].title}
                              className="absolute inset-0 w-full h-full object-cover"
                            />
                            <div
                              className="absolute inset-0 overflow-hidden"
                              style={{ clipPath: `inset(0 ${100 - comparePos}% 0 0)` }}
                            >
                              <img
                                src={msg.images[0].url}
                                alt={msg.images[0].title}
                                className="w-full h-full object-cover"
                              />
                            </div>
                            <div
                              className="absolute top-0 bottom-0 w-0.5 shadow-[0_0_8px_rgba(212,180,131,0.9)] pointer-events-none"
                              style={{ left: `${comparePos}%`, background: 'var(--accent-brass)' }}
                            />
                            <span className="absolute left-2 top-2 px-2 py-0.5 rounded bg-black/75 text-[10px] text-[#e4c99b]">
                              A · {msg.images[0].title}
                            </span>
                            <span className="absolute right-2 top-2 px-2 py-0.5 rounded bg-black/75 text-[10px] text-[#e4c99b]">
                              B · {msg.images[1].title}
                            </span>
                          </div>
                          <input
                            type="range"
                            min={5}
                            max={95}
                            value={comparePos}
                            onChange={(e) => setComparePos(Number(e.target.value))}
                            className="w-full accent-[var(--accent-brass)] cursor-ew-resize"
                          />
                        </div>
                      )}

                      <div className="grid grid-cols-2 gap-2.5">
                        {msg.images.map((img) => (
                          <div
                            key={img.id}
                            className="group relative rounded-xl overflow-hidden"
                            style={{ background: 'var(--bg-base)', border: '1px solid var(--border-default)' }}
                          >
                            <img src={img.url} alt={img.title} className="w-full h-28 object-cover" />
                            <div className="px-2.5 py-1.5 text-[11px] truncate" style={{ color: 'var(--text-primary)' }}>
                              {img.title}
                            </div>
                            <div className="opacity-0 group-hover:opacity-100 absolute top-2 right-2 flex items-center gap-1 transition-opacity">
                              <button
                                onClick={() => openInpaintStudio({ imageUrl: img.url, title: img.title })}
                                className="px-2 py-1 rounded-md bg-[#c8a567] text-[#141518] text-[10px] font-semibold shadow cursor-pointer"
                              >
                                局部换灯/材
                              </button>
                              <button
                                onClick={() => openCompareLightbox({ primaryUrl: img.url, primaryTitle: img.title, mode: 'inspect' })}
                                className="px-2 py-1 rounded-md bg-black/80 border border-white/25 text-[10px] text-white font-medium backdrop-blur cursor-pointer"
                              >
                                审图
                              </button>
                              <button
                                onClick={() => syncImageToCanvas(img)}
                                className="px-2 py-1 rounded-md bg-black/80 border border-[#d4b483]/50 text-[10px] text-[#f3dfb8] font-medium backdrop-blur cursor-pointer"
                              >
                                入画布 →
                              </button>
                            </div>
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
          <div
            className="rounded-2xl p-4 space-y-3"
            style={{ background: 'var(--bg-elevated)', border: '1px solid var(--accent-brass-border)' }}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-medium min-w-0" style={{ color: 'var(--accent-brass)' }}>
                <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                <span className="truncate">{latestProgress?.message || '正在调度技能路由与 DeepSeek Harness...'}</span>
                {inFlightAgentTaskIds.length > 1 && (
                  <span
                    className="px-1.5 py-0.5 rounded-full text-[10px] font-mono tabular-nums shrink-0"
                    style={{
                      background: 'var(--accent-brass-soft)',
                      border: '1px solid var(--accent-brass-border)',
                      color: 'var(--accent-brass)'
                    }}
                  >
                    {inFlightAgentTaskIds.length} 任务并行
                  </span>
                )}
              </div>
              <button
                onClick={cancelActiveAgentTask}
                className="wb-btn-secondary px-2.5 py-1 rounded-lg hover:bg-rose-500/20 text-rose-500 text-[11px] flex items-center gap-1 cursor-pointer"
              >
                <Square className="w-2.5 h-2.5 fill-current" /> 停止
              </button>
            </div>
            <div className="w-full h-1 rounded-full overflow-hidden" style={{ background: 'var(--bg-surface)' }}>
              <div
                className="h-full transition-all duration-300"
                style={{ width: `${latestProgress?.progress ?? 12}%`, background: 'var(--accent-brass)' }}
              />
            </div>
            {liveProgressEvents.length > 0 && (
              <div className="space-y-1 font-mono text-[10px]" style={{ color: 'var(--text-secondary)' }}>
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

      {/* 底部 Apple 毛玻璃悬浮命令栏 */}
      <form
        onSubmit={handleSubmit}
        className="p-4"
        style={{ background: 'var(--bg-base)', borderTop: '1px solid var(--border-default)' }}
      >
        {voiceTip && (
          <div className="text-[11px] mb-2 px-1" style={{ color: 'var(--accent-brass)' }}>
            {voiceTip}
          </div>
        )}
        <div className="apple-glass-sheet apple-input rounded-2xl p-3 space-y-2.5">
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
            className="w-full bg-transparent text-[13px] focus:outline-none resize-none leading-relaxed"
            style={{ color: 'var(--text-primary)' }}
          />
          <div
            className="flex flex-wrap items-center justify-between gap-2 pt-2"
            style={{ borderTop: '1px solid var(--border-subtle)' }}
          >
            <div className="flex items-center gap-1.5 min-w-0">
              <select
                value={selectedSkillId}
                onChange={(e) => setSelectedSkillId(e.target.value)}
                className="rounded-[9px] px-2.5 py-1 text-[11px] max-w-[160px] focus:outline-none"
                style={{
                  background: 'var(--bg-surface)',
                  border: '1px solid var(--border-default)',
                  color: 'var(--text-primary)'
                }}
              >
                <option value="">Skills：自动智能路由</option>
                {skills.map((sk) => (
                  <option key={sk.id} value={sk.id}>
                    {sk.name}
                  </option>
                ))}
              </select>

              <div
                className="flex items-center gap-1 rounded-[9px] px-2 py-1"
                style={{ background: 'var(--bg-surface)', border: '1px solid var(--border-default)' }}
              >
                <UserCheck className="w-3 h-3 shrink-0" style={{ color: 'var(--accent-brass)' }} />
                <select
                  value={selectedPersonaId}
                  onChange={(e) => setSelectedPersonaId(e.target.value)}
                  className="bg-transparent text-[11px] max-w-[126px] focus:outline-none"
                  style={{ color: 'var(--accent-brass)' }}
                >
                  {DESIGNER_PERSONAS.map((p) => (
                    <option key={p.id || 'default'} value={p.id}>
                      {p.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={toggleVoiceInput}
                title="中文语音指令"
                className={`p-2 rounded-[9px] cursor-pointer ${
                  listening
                    ? 'bg-rose-500/20 border border-rose-400/50 text-rose-400 animate-pulse'
                    : 'wb-btn-secondary'
                }`}
              >
                {listening ? <MicOff className="w-3.5 h-3.5" /> : <Mic className="w-3.5 h-3.5" />}
              </button>
              <button
                type="button"
                disabled={isRunningAgent || !pendingCodePrompt.trim()}
                onClick={() => buildSceneFromNaturalLanguage(pendingCodePrompt)}
                title="根据当前描述直接生成毫米级闭合 3D 户型并打开 3D 工作室"
                className="wb-btn-secondary px-2.5 py-1.5 rounded-[9px] disabled:opacity-40 text-emerald-700 dark:text-emerald-400 text-xs font-medium flex items-center gap-1 cursor-pointer"
              >
                <Box className="w-3.5 h-3.5" /> 建 3D
              </button>
              <button
                type="submit"
                disabled={isRunningAgent || !pendingCodePrompt.trim()}
                className="wb-btn-primary px-4 py-1.5 rounded-[9px] disabled:opacity-40 text-xs flex items-center gap-1.5 cursor-pointer"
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
