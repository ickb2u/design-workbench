import React, { useMemo, useState } from 'react'
import {
  X,
  BookOpen,
  Rocket,
  Layout,
  Sparkles,
  Layers,
  Workflow,
  FileCode2,
  ShieldCheck,
  Keyboard,
  Search,
  CheckCircle2,
  Circle,
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  Copy,
  Check,
  Palette,
  Box,
  Package,
  Settings,
  Users,
  Presentation,
  FolderOpen,
  AlertTriangle,
  HelpCircle
} from 'lucide-react'
import { BrandMark } from './BrandMark'
import type { ViewMode } from '../types/workbench'

export type GuideSkinId = 'obsidian-brass' | 'ivory-studio' | 'emerald-gallery' | 'graphite-cyan'

interface OnboardingGuideModalProps {
  open: boolean
  onClose: () => void
  currentSkin: GuideSkinId
  onSelectSkin: (skin: GuideSkinId) => void
  onNavigateView: (mode: ViewMode) => void
  onOpenIntegrated: () => void
  onOpenAssetPack: () => void
  onOpenOutputs: () => void
  onOpenSettings: () => void
  onOpenUserMgmt?: () => void
  autoShowOnStart: boolean
  onToggleAutoShow: (enabled: boolean) => void
}

type ChapterId =
  | 'welcome'
  | 'workspace'
  | 'agent-skills'
  | 'integrated-flow'
  | 'canvas-3d'
  | 'delivery'
  | 'sop-standards'
  | 'shortcuts-faq'

interface ChapterMeta {
  id: ChapterId
  num: string
  title: string
  subtitle: string
  keywords: string[]
  icon: React.ReactNode
}

const CHAPTERS: ChapterMeta[] = [
  {
    id: 'welcome',
    num: '01',
    title: '欢迎与 5 分钟上手',
    subtitle: '核心理念 · 3 种视图 · 首次必做清单',
    keywords: ['新手', '快速开始', '上手', '介绍', '双屏', '核心优势'],
    icon: <Rocket className="w-3.5 h-3.5" />
  },
  {
    id: 'workspace',
    num: '02',
    title: '界面分区与 4 套皮肤',
    subtitle: '五大工作区域 · 顶栏工具胶囊 · 日夜主题切换',
    keywords: ['界面', '布局', '顶栏', '侧边栏', '素材库', '交付中心', '局部重绘', '拉杆对比', '漫游视频', '成果库', '皮肤', '换肤', '极简宣纸', '黑金曜石'],
    icon: <Layout className="w-3.5 h-3.5" />
  },
  {
    id: 'agent-skills',
    num: '03',
    title: 'AI 智能体与 21 项技能',
    subtitle: '10 大一键工坊 · 4 位大师人设 · 局部重绘换材',
    keywords: ['智能体', 'skill', '技能', '工坊', '10大', '局部重绘', '换灯', '提示词', 'prompt', '人设', '语音', '建3D'],
    icon: <Sparkles className="w-3.5 h-3.5" />
  },
  {
    id: 'integrated-flow',
    num: '04',
    title: '4 阶段多列集成工作流',
    subtitle: '红箭头标位 · 白模深化 · 排除布局 · 反 CG',
    keywords: ['4阶段', '集成流', '白模', '红箭头', '标记模式', '排除布局', '反CG', 'GI', '灯箱', '拉杆对比'],
    icon: <Layers className="w-3.5 h-3.5" />
  },
  {
    id: 'canvas-3d',
    num: '05',
    title: '无限画布与 GPU 实时光追 3D',
    subtitle: '7 大节点 · 强类型端口 · GPU 光追 · 防幻觉质量门',
    keywords: ['画布', '节点', '端口', 'planAsset', 'renderBundle', '3D', '光追', '层高', 'Blender', 'SketchUp', '右键'],
    icon: <Workflow className="w-3.5 h-3.5" />
  },
  {
    id: 'delivery',
    num: '06',
    title: '素材库、交付中心与漫游视频',
    subtitle: '可编辑 .pptx · 带公式 .xlsx · 720° VR · 全屋漫游',
    keywords: ['CAD', 'DXF', 'DraftSeal', 'BOM', '水电', 'PBR', 'CMF', 'RAL', '素材库', '交付中心', 'PPTX', 'XLSX', 'VR', '720', '漫游视频', '剪映'],
    icon: <FileCode2 className="w-3.5 h-3.5" />
  },
  {
    id: 'sop-standards',
    num: '07',
    title: '使用规范、权限与算力桥接',
    subtitle: '企业 SOP 红线 · 角色配额 · Mock/Live 网关',
    keywords: ['规范', 'SOP', '账号', '权限', '额度', '网关', 'Magpie', 'ComfyUI', 'DeepSeek', '目录'],
    icon: <ShieldCheck className="w-3.5 h-3.5" />
  },
  {
    id: 'shortcuts-faq',
    num: '08',
    title: '快捷键速查与常见问题',
    subtitle: '全键盘效率操作 · 高频排错指南',
    keywords: ['快捷键', 'Esc', 'Delete', 'FAQ', '问题', '报错', '排错', '连线'],
    icon: <Keyboard className="w-3.5 h-3.5" />
  }
]

const GOLDEN_PROMPTS = [
  {
    id: 'p-villa',
    title: '私宅全案客餐厅主视角（结构锁定 + 自然光影）',
    tag: '推荐模板',
    text: '基于已上传的首层平面图，按红箭头视向生成现代东方静谧大宅客餐厅透视：烟熏直纹橡木护墙板、哑光浅灰微水泥地面、低矮米白羊羔绒模块化沙发、拉丝香槟铜细框收口；3000K 隐藏线性洗墙光 + 东南向落地窗自然柔光；严格锁定墙体门窗与承重柱位置，严禁私自改墙，无文字无水印无畸变。'
  },
  {
    id: 'p-grid',
    title: '2×2 四视角风格同生（单次锁定全屋材质统一）',
    tag: '多视角宫格',
    text: '生成 2×2 四视角联排室内效果图：左上客厅主沙发、右上开放式西厨岛台、左下主卧套房、右下入户玄关端景；四个空间统一采用暖胡桃木 + 罗马洞石 + 3200K 暖色温灯光，保证全屋木纹色相与石材纹理高度一致，自动拆切高清单图。'
  },
  {
    id: 'p-bom',
    title: '国标 4 套 CAD 施工图 + 全屋 12 区 BOM 水电表',
    tag: '工程交付',
    text: '基于当前 3D 闭合户型场景，自动核查 MakeNest 定制柜体模数（衣柜/橱柜 600mm 进深、餐边柜 400mm 进深），导出平面布置/墙体拆改/水电点位/吊顶灯位 4 套国标 DXF 图纸，并同步生成 Excel 兼容的《全屋 12 区家具 BOM 清单.csv》与《水电点位汇总表.csv》。'
  }
]

const SKILL_GROUPS = [
  {
    group: '空间结构与 CAD / 3D 内核（5 项）',
    items: [
      { id: 'cad-to-3d-white-model', name: 'CAD 转 3D 防幻觉白模', desc: '户型分类质量门 + 墙体/门洞几何校验' },
      { id: 'draftseal-cad-engineering', name: 'DraftSeal 国标 CAD 制图', desc: '离线输出 4 套国标多图层 DXF 与质检报告' },
      { id: 'nl-to-3d-mcp', name: '自然语言直建 3D 户型', desc: '文字描述秒建毫米级闭合墙体与家具白模' },
      { id: 'cad-layout-bomb', name: 'CAD 平面拆解与动线诊断', desc: '识别承重结构、采光面与功能分区冲突' },
      { id: 'cad-su-delivery-gate', name: 'CAD / SU / Blender 交付门', desc: '校验模型闭合性并一键导出 .fbx/.obj/.glb' }
    ]
  },
  {
    group: '效果表现与控图精修（9 项）',
    items: [
      { id: 'floorplan-to-elevation', name: '平面转立面 5 步流水线', desc: '红箭头定视角 → 白模 → 软装 → 风格 → PBR' },
      { id: 'multiview-grid-workshop', name: '2×2 / 3×2 多视角宫格同生', desc: '同批次锁定全屋风格，自动拆切放大单图' },
      { id: 'style-ref-extract-no-layout', name: '风格参考提取（排除布局）', desc: '仅迁移材质/色温/光影，绝不照搬参考图格局' },
      { id: 'anti-cg-gi-refinement', name: '反 CG / 色彩渗透（GI）精修', desc: '消除电脑渲染塑料感，补强真实光影漫反射' },
      { id: 'multi-material-swap', name: '局部红字材质精准替换', desc: '罗马洞石/鱼骨木/微水泥/长虹玻璃一键换材' },
      { id: 'rough-room-staging', name: '毛坯房 / 实景照片精装', desc: '保留真实窗洞梁柱与透视，直接硬软装落地' },
      { id: 'remove-furniture-empty', name: '二手房一键清空旧家具', desc: '还原干净毛坯/空房底图，便于二次改造' },
      { id: 'exterior-courtyard-redesign', name: '建筑立面与庭院景观改造', desc: '私宅外立面、围墙水景、铺装与夜灯表现' },
      { id: 'colored-floorplan', name: '彩平图 / 鸟瞰平面表现', desc: '一键输出带材质投影的高级汇报彩平图' }
    ]
  },
  {
    group: '全案交付、清单与设计品控（7 项）',
    items: [
      { id: 'interior-design-director', name: '全案主案设计总监路由', desc: '端到端编排概念、效果图、CAD 与汇报包' },
      { id: 'pbr-assets-and-bom-schedule', name: 'PBR 素材库与 12 区 BOM 水电', desc: '48 CMF + 28 灯具家具 + 48 RAL + 3,000+ 云端 CC0 实拍库' },
      { id: 'cmf-material-board', name: 'CMF 材质物料板生成', desc: '自动排版色卡、石材木皮金属织物拼贴板' },
      { id: 'element-decomposition-4x4', name: '软装单品 4×4 拆解图鉴', desc: '拆解沙发/灯具/主材单品便于甲方采购落地' },
      { id: 'style-ref-extract-zh', name: '中文美学语汇与意向提炼', desc: '将意向图转为可执行中文材质光影描述词' },
      { id: 'consistency-qa-loop', name: '多视角一致性 QA 闭环复检', desc: '自动检查窗洞/色调/拼写偏差并触发修图重试' },
      { id: 'apple-design-engineering', name: '多端提案交付品控引擎', desc: '原生可编辑 .pptx / 带公式 .xlsx / 离线 720° VR / 3MB 微信提案' }
    ]
  }
]

const QUICK_CHECKLIST_ITEMS = [
  { id: 'c1', label: '导入一张原始户型平面图（PNG / JPG / DXF）至左侧资产栏，并锁定「全屋风格圣经」', actionLabel: '切到双屏协同' },
  { id: 'c2', label: '在「智能体」选 10 大一键工坊模板出图，并用顶栏「局部重绘」画笔/魔棒一键抠选换灯换材', actionLabel: '进入智能体' },
  { id: 'c3', label: '打开「4 阶段集成流」跑通反 CG 精修，并在「拉杆对比」灯箱钉点审图或制作「漫游视频」', actionLabel: '打开 4 阶段集成流' },
  { id: 'c4', label: '浏览「素材库」（48 CMF + 28 灯具家具 + 48 RAL + 3,000+ 云端 CC0），再由「交付中心」导出 .pptx / .xlsx / 720° VR', actionLabel: '打开素材库' }
]

const SKINS_INFO: Array<{ id: GuideSkinId; name: string; swatch: string; scenario: string }> = [
  { id: 'obsidian-brass', name: '黑金曜石', swatch: '#d4b483', scenario: '默认推荐 · 沉浸看图与高对比暗黑画廊质感' },
  { id: 'ivory-studio', name: '极简宣纸', swatch: '#f5f3ee', scenario: '白天办公、会议室投影仪或客户面对面汇报' },
  { id: 'emerald-gallery', name: '松江墨翠', swatch: '#1d4d3a', scenario: '新中式 / 江南私宅 / 东方静谧项目专属氛围' },
  { id: 'graphite-cyan', name: '工业冷灰', swatch: '#38bdf8', scenario: 'CAD 施工图深化、BIM 与 3D 几何体量校核' }
]

const FAQ_ITEMS = [
  {
    q: '画布里两个节点连不上，并且顶部弹出红色拒绝提示？',
    a: '这是工作台的「强类型端口保护机制」，防止把未经结构锁定的平面图误接到不兼容节点。请遵循端口颜色：青色 planAsset → 3D 预览或 5 步流水线；琥珀金 renderBundle → AI 渲染 / 重打光 / 摄像机 / 分镜剪映。'
  },
  {
    q: '如何避免 AI 生成效果图时乱改承重墙、乱增窗户或照搬参考图格局？',
    a: '请优先走「4 阶段集成流」或「3D 预览轻建模」导出双锁定机位包（RGB + 16-bit Depth）；在阶段 ③ 上传风格参考图时，系统已自动启用「排除布局（style-ref-extract-no-layout）」指令，仅迁移材质与色温。'
  },
  {
    q: '离线没配 API Key 时能演示和熟悉全部流程吗？',
    a: '完全可以。点击右上角「设置（齿轮图标）」，将运行模式保持在「Mock 演练模式（离线免 Key）」即可零成本演练智能体、画布、3D 建模、CAD 导出与提案生成；正式出图时切至「Live 真实网关模式」并点击「测试 Magpie 生图」验证即可。'
  },
  {
    q: '导出的方案提案 PDF 体积太大，微信发不出去怎么办？',
    a: '工作台内置了暗黑画廊 HTML/PDF 引擎与微信压缩策略：提案导出时会自动优化分页排版并支持压缩至 3MB 以内；同时每页自动附带户型缩略导航图与红色视锥角（FOV），客户手机端滑动即看懂空间方位。'
  },
  {
    q: '为什么客户端安装包很小？本地素材库与 3,000+ 云端 CC0 实拍库怎么用？',
    a: '为保证 Mac（.dmg）和 Windows（.exe）轻量秒装，客户端内置 48 款本地 CMF 材质 + 28 款灯具家具 + 48 RAL 色卡 + 18 套实景灵感，并在顶栏「素材库」直连 3,000+ 云端 CC0 实拍库（ambientCG / Poly Haven / Unsplash）。扩展包亦可随时解压至 userData/asset-packs/ 自动识别。'
  },
  {
    q: '团队多人使用时如何管理体验账号和生图额度？',
    a: '使用管理员账号（默认 admin / admin123）登录后，点击顶栏「用户管理」即可一键创建主案设计师或 7 天体验账号、分配/充值生图额度、重置密码或随时禁用离职/到期账号。'
  }
]

const STORAGE_CHECKLIST_KEY = 'wb-onboarding-checklist-v1'

export const OnboardingGuideModal: React.FC<OnboardingGuideModalProps> = ({
  open,
  onClose,
  currentSkin,
  onSelectSkin,
  onNavigateView,
  onOpenIntegrated,
  onOpenAssetPack,
  onOpenOutputs,
  onOpenSettings,
  onOpenUserMgmt,
  autoShowOnStart,
  onToggleAutoShow
}) => {
  const [activeChapter, setActiveChapter] = useState<ChapterId>('welcome')
  const [searchQuery, setSearchQuery] = useState('')
  const [copiedId, setCopiedId] = useState<string | null>(null)
  const [checkedSteps, setCheckedSteps] = useState<Record<string, boolean>>(() => {
    try {
      const raw = window.localStorage.getItem(STORAGE_CHECKLIST_KEY)
      return raw ? (JSON.parse(raw) as Record<string, boolean>) : {}
    } catch {
      return {}
    }
  })

  const filteredChapters = useMemo(() => {
    const q = searchQuery.trim().toLowerCase()
    if (!q) return CHAPTERS
    return CHAPTERS.filter(
      (c) =>
        c.title.toLowerCase().includes(q) ||
        c.subtitle.toLowerCase().includes(q) ||
        c.keywords.some((k) => k.toLowerCase().includes(q))
    )
  }, [searchQuery])

  if (!open) return null

  const currentIdx = CHAPTERS.findIndex((c) => c.id === activeChapter)
  const completedCount = QUICK_CHECKLIST_ITEMS.filter((it) => checkedSteps[it.id]).length

  const toggleCheck = (id: string) => {
    setCheckedSteps((prev) => {
      const next = { ...prev, [id]: !prev[id] }
      try {
        window.localStorage.setItem(STORAGE_CHECKLIST_KEY, JSON.stringify(next))
      } catch {
        // ignore quota errors
      }
      return next
    })
  }

  const copyText = (id: string, text: string) => {
    navigator.clipboard?.writeText(text).catch(() => {})
    setCopiedId(id)
    setTimeout(() => setCopiedId(null), 1800)
  }

  const triggerChecklistAction = (stepId: string) => {
    if (!checkedSteps[stepId]) toggleCheck(stepId)
    if (stepId === 'c1') {
      onNavigateView('split')
      onClose()
    } else if (stepId === 'c2') {
      onNavigateView('code')
      onClose()
    } else if (stepId === 'c3') {
      onClose()
      onOpenIntegrated()
    } else if (stepId === 'c4') {
      onClose()
      onOpenAssetPack()
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 bg-black/60 backdrop-blur-md flex items-center justify-center p-5"
      onClick={onClose}
    >
      <div
        className="apple-modal-panel w-full max-w-[1120px] h-[86vh] rounded-[22px] flex flex-col overflow-hidden"
        style={{ color: 'var(--text-primary)' }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* 顶栏 */}
        <div
          className="h-[58px] shrink-0 px-5 flex items-center justify-between gap-4"
          style={{ background: 'var(--bg-base)', borderBottom: '1px solid var(--border-default)' }}
        >
          <div className="flex items-center gap-3 min-w-0">
            <BrandMark size={32} className="shrink-0" />
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="font-editorial text-[16px] font-semibold tracking-tight truncate">
                  造境工作台 · 新手引导与官方使用规范
                </span>
                <span
                  className="text-[10px] font-mono px-2 py-0.5 rounded-full shrink-0"
                  style={{
                    background: 'var(--accent-brass-soft)',
                    color: 'var(--accent-brass)',
                    border: '1px solid var(--accent-brass-border)'
                  }}
                >
                  v1.0 STUDIO MANUAL
                </span>
              </div>
              <div className="text-[11px] truncate" style={{ color: 'var(--text-muted)' }}>
                面向零基础设计师与全案团队的交互式能力图谱、作业标准（SOP）与交付品控说明文档
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <div
              className="hidden md:flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] tabular-nums"
              style={{ background: 'var(--bg-surface)', color: 'var(--text-secondary)' }}
            >
              <BookOpen className="w-3.5 h-3.5" style={{ color: 'var(--accent-brass)' }} />
              <span>上手进度 {completedCount}/{QUICK_CHECKLIST_ITEMS.length}</span>
            </div>
            <button onClick={onClose} className="wb-btn-secondary p-1.5 rounded-[9px] cursor-pointer" title="关闭（Esc）">
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* 主体双栏：左侧目录 + 右侧文档内容 */}
        <div className="flex-1 flex min-h-0 overflow-hidden">
          {/* 左侧章节导航 */}
          <aside
            className="w-[268px] shrink-0 flex flex-col p-3 gap-2.5 overflow-y-auto"
            style={{ background: 'var(--bg-base)', borderRight: '1px solid var(--border-default)' }}
          >
            <div className="apple-input flex items-center gap-2 rounded-[10px] px-2.5 py-1.5">
              <Search className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--text-muted)' }} />
              <input
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="搜索模块、端口、CAD、快捷键..."
                className="flex-1 bg-transparent text-[11px] outline-none"
                style={{ color: 'var(--text-primary)' }}
              />
            </div>

            <div className="space-y-1 flex-1">
              {filteredChapters.map((ch) => {
                const active = activeChapter === ch.id
                return (
                  <button
                    key={ch.id}
                    onClick={() => setActiveChapter(ch.id)}
                    className="w-full text-left px-3 py-2.5 rounded-[12px] transition-colors cursor-pointer flex items-start gap-2.5"
                    style={
                      active
                        ? {
                            background: 'var(--accent-brass-soft)',
                            border: '1px solid var(--accent-brass-border)',
                            color: 'var(--text-primary)'
                          }
                        : {
                            background: 'transparent',
                            border: '1px solid transparent',
                            color: 'var(--text-secondary)'
                          }
                    }
                  >
                    <span
                      className="mt-0.5 shrink-0"
                      style={{ color: active ? 'var(--accent-brass)' : 'var(--text-muted)' }}
                    >
                      {ch.icon}
                    </span>
                    <div className="min-w-0">
                      <div className="text-[12px] font-medium leading-snug flex items-center gap-1.5">
                        <span className="font-mono text-[10px] opacity-65">{ch.num}</span>
                        <span className="truncate">{ch.title}</span>
                      </div>
                      <div className="text-[10px] mt-0.5 truncate" style={{ color: 'var(--text-muted)' }}>
                        {ch.subtitle}
                      </div>
                    </div>
                  </button>
                )
              })}
              {filteredChapters.length === 0 && (
                <div className="text-center py-8 text-[11px]" style={{ color: 'var(--text-muted)' }}>
                  未找到匹配章节，请尝试其他关键词
                </div>
              )}
            </div>

            <div
              className="rounded-[12px] p-3 text-[10px] space-y-1"
              style={{ background: 'var(--bg-elevated)', border: '1px solid var(--border-subtle)', color: 'var(--text-muted)' }}
            >
              <div className="font-medium" style={{ color: 'var(--text-secondary)' }}>
                离线完整文档同步维护
              </div>
              <div className="leading-relaxed">
                项目根目录 <code style={{ color: 'var(--accent-brass)' }}>docs/USER_GUIDE.md</code> 已同步提供完整 Markdown 手册，方便打印或分发给团队成员。
              </div>
            </div>
          </aside>

          {/* 右侧正文内容区 */}
          <div className="flex-1 overflow-y-auto px-7 py-6 space-y-6">
            {/* CHAPTER 01: 欢迎与 5 分钟上手 */}
            {activeChapter === 'welcome' && (
              <div className="space-y-6">
                <div
                  className="rounded-[18px] p-6 relative overflow-hidden"
                  style={{
                    background:
                      'radial-gradient(640px 260px at 90% 10%, var(--accent-brass-soft), transparent 68%), var(--bg-base)',
                    border: '1px solid var(--accent-brass-border)'
                  }}
                >
                  <div
                    className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-medium mb-3"
                    style={{ background: 'var(--accent-brass-soft)', color: 'var(--accent-brass)' }}
                  >
                    <Sparkles className="w-3 h-3" />
                    欢迎使用造境工作台（ZAOJING STUDIO）
                  </div>
                  <h2 className="font-editorial text-[24px] font-semibold leading-tight tracking-tight">
                    从一张原始平面图出发，5 分钟交付可施工落地的全案成果
                  </h2>
                  <p className="text-[12.5px] mt-2.5 leading-relaxed max-w-2xl" style={{ color: 'var(--text-secondary)' }}>
                    造境工作台将 <strong>对话式 AI 智能体（10 大一键工坊）</strong>、<strong>画笔/魔棒一键抠选局部重绘</strong>、<strong>GPU 实时光追 3D 工作室</strong>、<strong>4 阶段多列批处理</strong>、<strong>房主第一视角漫游视频</strong> 与 <strong>可编辑 .pptx / 带公式 .xlsx / 离线 720° VR 交付中心</strong> 融为一体。即使从未接触过复杂参数或提示词，只需按本手册 4 步即可上手。
                  </p>
                  <div className="grid grid-cols-4 gap-2.5 mt-5">
                    {[
                      { k: '10 大工坊', v: '21 项行业专业技能' },
                      { k: '3,000+', v: '本地 CMF/RAL + 云端 CC0' },
                      { k: 'GPU 光追', v: '真 3D + 4 套国标 CAD' },
                      { k: '4 合 1 交付', v: '.pptx / .xlsx / 720° VR' }
                    ].map((stat) => (
                      <div
                        key={stat.v}
                        className="rounded-[12px] px-3 py-2.5"
                        style={{ background: 'var(--bg-elevated)', border: '1px solid var(--border-subtle)' }}
                      >
                        <div className="text-[16px] font-semibold font-mono tabular-nums" style={{ color: 'var(--accent-brass)' }}>
                          {stat.k}
                        </div>
                        <div className="text-[10px] mt-0.5" style={{ color: 'var(--text-muted)' }}>
                          {stat.v}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                {/* 三种核心视图模式 */}
                <div className="space-y-2.5">
                  <h3 className="text-[14px] font-semibold">一、顶栏三种工作模式怎么选？</h3>
                  <div className="grid grid-cols-3 gap-3">
                    {[
                      {
                        mode: 'code' as ViewMode,
                        title: '智能体模式（小白首选）',
                        desc: '用自然语言或中文语音下达需求，直接套用 10 大一键工坊和 21 项技能，支持画笔/魔棒局部重绘与拉杆对比审图。',
                        cta: '切到智能体'
                      },
                      {
                        mode: 'split' as ViewMode,
                        title: '双屏协同（全案主力）',
                        desc: '左侧对话指挥 AI + 右侧实时节点画布，效果图一键「送入画布」，画布节点也可「回传智能体」精修。',
                        cta: '切到双屏协同'
                      },
                      {
                        mode: 'canvas' as ViewMode,
                        title: '无限画布（资深控图）',
                        desc: '全屏节点编排：平面输入 → 3D 锁定机位 → AI 渲染 → 球形重打光 → 剪映分镜成片，流程可原子保存复用。',
                        cta: '切到无限画布'
                      }
                    ].map((card) => (
                      <div
                        key={card.mode}
                        className="rounded-[14px] p-4 flex flex-col justify-between gap-3"
                        style={{ background: 'var(--bg-base)', border: '1px solid var(--border-default)' }}
                      >
                        <div>
                          <div className="text-[13px] font-semibold">{card.title}</div>
                          <p className="text-[11.5px] mt-1.5 leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                            {card.desc}
                          </p>
                        </div>
                        <button
                          onClick={() => {
                            onNavigateView(card.mode)
                            onClose()
                          }}
                          className="wb-btn-secondary self-start px-3 py-1.5 rounded-[8px] text-[11px] flex items-center gap-1 cursor-pointer"
                          style={{ color: 'var(--accent-brass)' }}
                        >
                          {card.cta} <ArrowRight className="w-3 h-3" />
                        </button>
                      </div>
                    ))}
                  </div>
                </div>

                {/* 5 分钟交互式上手任务清单 */}
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between">
                    <h3 className="text-[14px] font-semibold">二、5 分钟首次体验打卡清单（可点击直达）</h3>
                    <span className="text-[11px] font-mono tabular-nums" style={{ color: 'var(--accent-brass)' }}>
                      已完成 {completedCount} / {QUICK_CHECKLIST_ITEMS.length}
                    </span>
                  </div>
                  <div className="space-y-2">
                    {QUICK_CHECKLIST_ITEMS.map((step, idx) => {
                      const done = Boolean(checkedSteps[step.id])
                      return (
                        <div
                          key={step.id}
                          className="rounded-[12px] px-4 py-3 flex items-center justify-between gap-3"
                          style={{
                            background: 'var(--bg-base)',
                            border: done ? '1px solid var(--accent-brass-border)' : '1px solid var(--border-default)'
                          }}
                        >
                          <button
                            onClick={() => toggleCheck(step.id)}
                            className="flex items-center gap-3 text-left flex-1 cursor-pointer"
                          >
                            {done ? (
                              <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
                            ) : (
                              <Circle className="w-4 h-4 shrink-0" style={{ color: 'var(--text-muted)' }} />
                            )}
                            <span
                              className={`text-[12px] ${done ? 'line-through opacity-70' : ''}`}
                              style={{ color: 'var(--text-primary)' }}
                            >
                              <strong>Step {idx + 1}.</strong> {step.label}
                            </span>
                          </button>
                          <button
                            onClick={() => triggerChecklistAction(step.id)}
                            className="wb-btn-primary shrink-0 px-3 py-1 rounded-[8px] text-[11px] cursor-pointer"
                          >
                            {step.actionLabel}
                          </button>
                        </div>
                      )
                    })}
                  </div>
                </div>
              </div>
            )}

            {/* CHAPTER 02: 界面分区与 4 套主题皮肤 */}
            {activeChapter === 'workspace' && (
              <div className="space-y-6">
                <div>
                  <h2 className="font-editorial text-[20px] font-semibold">界面五大核心分区说明</h2>
                  <p className="text-[12px] mt-1" style={{ color: 'var(--text-secondary)' }}>
                    采用 Apple macOS 视觉层级：底层工作画布（z-0）→ 毛玻璃顶栏（z-30）→ 右侧滑出成果抽屉（z-40）→ 专业弹窗与弹层（z-50+），所有弹层均支持 Esc 与点击空白处快速关闭。
                  </p>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  {[
                    {
                      icon: <Layers className="w-4 h-4" />,
                      name: '① 顶部毛玻璃控制栏',
                      desc: '集成「智能体 / 双屏协同 / 无限画布」分段视图切换、「4 阶段集成流」主入口、工具胶囊（局部重绘 / 拉杆对比 / 漫游视频 / 素材库 / 成果库 / 交付中心）及「换肤 / 使用指南 / 用户管理 / 设置」。'
                    },
                    {
                      icon: <FolderOpen className="w-4 h-4" />,
                      name: '② 左侧项目资产树（Sidebar）',
                      desc: '顶部支持锁定「全屋风格圣经」，下方按 5 大目录自动归档本地文件。悬停任意图片可一键进入「局部重绘」或送入无限画布。'
                    },
                    {
                      icon: <Sparkles className="w-4 h-4" />,
                      name: '③ 中央 AI 智能体协同区',
                      desc: '包含 10 大一键工坊、21 项技能场景卡片、流式执行进度条、一致性 QA 复检报告、左右拉帘对比器，以及底部的语音/技能/人设/建 3D 命令栏。'
                    },
                    {
                      icon: <Workflow className="w-4 h-4" />,
                      name: '④ 右侧无限画布 & 成果库抽屉',
                      desc: '无限画布支持右键径向菜单建节点、强类型连线防呆校验与本地原子保存；顶栏「成果库」按中文分类检索历史资产并支持审图定稿与局部精修。'
                    }
                  ].map((z) => (
                    <div
                      key={z.name}
                      className="rounded-[14px] p-4 space-y-2"
                      style={{ background: 'var(--bg-base)', border: '1px solid var(--border-default)' }}
                    >
                      <div className="flex items-center gap-2 text-[13px] font-semibold">
                        <span style={{ color: 'var(--accent-brass)' }}>{z.icon}</span>
                        <span>{z.name}</span>
                      </div>
                      <p className="text-[11.5px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                        {z.desc}
                      </p>
                    </div>
                  ))}
                </div>

                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="text-[14px] font-semibold flex items-center gap-2">
                      <Palette className="w-4 h-4" style={{ color: 'var(--accent-brass)' }} />
                      4 套专业主题皮肤（点击卡片立即切换预览）
                    </h3>
                    <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                      皮肤偏好自动保存在本地
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    {SKINS_INFO.map((s) => {
                      const active = currentSkin === s.id
                      return (
                        <button
                          key={s.id}
                          onClick={() => onSelectSkin(s.id)}
                          className="wb-card-interactive text-left rounded-[14px] p-3.5 flex items-center justify-between gap-3 cursor-pointer"
                          style={
                            active
                              ? { borderColor: 'var(--accent-brass-border)', background: 'var(--accent-brass-soft)' }
                              : undefined
                          }
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            <span
                              className="w-8 h-8 rounded-full shrink-0 shadow-sm"
                              style={{ background: s.swatch, border: '1px solid var(--border-strong)' }}
                            />
                            <div className="min-w-0">
                              <div className="text-[13px] font-semibold flex items-center gap-1.5">
                                {s.name}
                                {active && (
                                  <span
                                    className="text-[9px] px-1.5 py-0.5 rounded"
                                    style={{ background: 'var(--bg-elevated)', color: 'var(--accent-brass)' }}
                                  >
                                    当前使用
                                  </span>
                                )}
                              </div>
                              <div className="text-[11px] mt-0.5" style={{ color: 'var(--text-secondary)' }}>
                                {s.scenario}
                              </div>
                            </div>
                          </div>
                          {active && <Check className="w-4 h-4 shrink-0" style={{ color: 'var(--accent-brass)' }} />}
                        </button>
                      )
                    })}
                  </div>
                </div>
              </div>
            )}

            {/* CHAPTER 03: AI 智能体与 21 项技能 */}
            {activeChapter === 'agent-skills' && (
              <div className="space-y-6">
                <div>
                  <h2 className="font-editorial text-[20px] font-semibold">AI 智能体、21 项技能与提示词黄金规范</h2>
                  <p className="text-[12px] mt-1" style={{ color: 'var(--text-secondary)' }}>
                    在智能体底部输入框中，你可以选择「Skills：自动智能路由」让系统自动匹配最优技能，也可手动指定具体技能 + 设计师人设（如极简静谧大宅、新江南东方、法式复古或商务现代），支持点击麦克风直接中文语音输入，或点击「建 3D」直接从文字生成闭合 3D 户型。
                  </p>
                </div>

                {/* 21 项技能全景分组 */}
                <div className="space-y-3.5">
                  <h3 className="text-[14px] font-semibold">一、内置 21 项核心专业技能图谱</h3>
                  {SKILL_GROUPS.map((grp) => (
                    <div
                      key={grp.group}
                      className="rounded-[14px] p-4 space-y-2.5"
                      style={{ background: 'var(--bg-base)', border: '1px solid var(--border-default)' }}
                    >
                      <div className="text-[12px] font-semibold" style={{ color: 'var(--accent-brass)' }}>
                        {grp.group}
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        {grp.items.map((sk) => (
                          <div
                            key={sk.id}
                            className="rounded-[10px] px-3 py-2"
                            style={{ background: 'var(--bg-elevated)', border: '1px solid var(--border-subtle)' }}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-[11.5px] font-medium">{sk.name}</span>
                              <code className="text-[9px] font-mono opacity-65 truncate max-w-[130px]">{sk.id}</code>
                            </div>
                            <div className="text-[10.5px] mt-0.5" style={{ color: 'var(--text-secondary)' }}>
                              {sk.desc}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>

                {/* 提示词黄金模板 */}
                <div className="space-y-2.5">
                  <h3 className="text-[14px] font-semibold">二、高质量指令编写规范 & 可一键复制模板</h3>
                  <div
                    className="rounded-[12px] px-4 py-3 text-[11.5px] leading-relaxed"
                    style={{
                      background: 'var(--accent-brass-soft)',
                      border: '1px solid var(--accent-brass-border)',
                      color: 'var(--text-primary)'
                    }}
                  >
                    <strong>黄金五要素公式：</strong>【底图与机位视角】+【空间功能与尺度】+【主/辅 CMF 材质】+【色温与自然光方向】+【负面防跑偏约束（严格锁定墙体门窗、无文字水印、无畸变）】。
                  </div>
                  <div className="space-y-2">
                    {GOLDEN_PROMPTS.map((gp) => (
                      <div
                        key={gp.id}
                        className="rounded-[12px] p-3.5 space-y-2"
                        style={{ background: 'var(--bg-base)', border: '1px solid var(--border-default)' }}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <span className="text-[12px] font-semibold">{gp.title}</span>
                            <span
                              className="text-[9.5px] px-1.5 py-0.5 rounded"
                              style={{ background: 'var(--bg-surface)', color: 'var(--accent-brass)' }}
                            >
                              {gp.tag}
                            </span>
                          </div>
                          <button
                            onClick={() => copyText(gp.id, gp.text)}
                            className="wb-btn-secondary px-2.5 py-1 rounded-[7px] text-[10.5px] flex items-center gap-1 cursor-pointer"
                            style={{ color: 'var(--accent-brass)' }}
                          >
                            {copiedId === gp.id ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                            {copiedId === gp.id ? '已复制' : '复制指令'}
                          </button>
                        </div>
                        <p className="text-[11px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                          {gp.text}
                        </p>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {/* CHAPTER 04: 4 阶段多列集成工作流 */}
            {activeChapter === 'integrated-flow' && (
              <div className="space-y-6">
                <div className="flex items-start justify-between gap-4">
                  <div>
                    <h2 className="font-editorial text-[20px] font-semibold">家装平面图 · 4 阶段多列集成工作流 SOP</h2>
                    <p className="text-[12px] mt-1" style={{ color: 'var(--text-secondary)' }}>
                      针对全屋多空间（支持 2–10 列并行：客厅/餐厅/厨房/主卧/客卧/儿童房/卫浴/玄关/庭院）打造的工业化批处理工作流，彻底解决「结构跑偏、全屋风格不统一、画面 CG 塑料感」三大行业痛点。
                    </p>
                  </div>
                  <button
                    onClick={() => {
                      onClose()
                      onOpenIntegrated()
                    }}
                    className="wb-btn-primary shrink-0 px-3.5 py-2 rounded-[10px] text-[12px] flex items-center gap-1.5 cursor-pointer"
                  >
                    <Layers className="w-3.5 h-3.5" /> 立即打开 4 阶段流
                  </button>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  {[
                    {
                      step: 'STAGE 01',
                      title: '① 平面标位 → 结构白模',
                      points: [
                        '为每一列上传原始平面图或 3D 白模截图，并选择对应房间类型。',
                        '点击列右上角「标记模式」，选择「↗ 画红箭头」：先点相机站位，再点看向朝向，自动推算精确人视角方位。',
                        '切换「▢ 框选标字」标出落地窗、主沙发、岛台等重点，再点顶部「① 批量白模」一次出齐所有房间白模。'
                      ]
                    },
                    {
                      step: 'STAGE 02',
                      title: '② 软装体量 + 光影深化（纯白模态）',
                      points: [
                        '先在无材质干扰的白模状态下调整软装体量、家具摆放比例与自然天光入射方向。',
                        '每列已内置按空间自动匹配的默认软装清单，可直接微调后执行「② 批量软装深化」或单列深化。',
                        '规范建议：结构与构图未确认前，切勿直接跳步到上材质阶段！'
                      ]
                    },
                    {
                      step: 'STAGE 03',
                      title: '③ 风格参考「排除布局」批量渲染',
                      points: [
                        '在顶部上传 1 张「全局风格参考图」，并确认「全局材质光影提取词」——系统自动锁死布局，只迁移木饰面/石材/色温/光影情绪。',
                        '点击「以图 1 同步配置」可确保全屋风格统一；若厨房或卫浴需微调，可在该列「本列局部材质覆写」栏单独补充。',
                        '点击「③ 一键风格渲染」并发出图。'
                      ]
                    },
                    {
                      step: 'STAGE 04',
                      title: '④ 反 CG / 色彩渗透（GI）结构锁定精修',
                      points: [
                        '针对已出图的空间一键执行「④ 一键反 CG 精修」，增强全局光照漫反射（色彩互渗）、微粗糙度、织物肌理与镜头自然景深。',
                        '双击任意参考图或成品图即可呼出全屏滚轮缩放灯箱（50%–300%），支持滚轮缩放与 Esc 退出逐像素验收。'
                      ]
                    }
                  ].map((st) => (
                    <div
                      key={st.step}
                      className="rounded-[14px] p-4 space-y-2.5"
                      style={{ background: 'var(--bg-base)', border: '1px solid var(--border-default)' }}
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-[13px] font-semibold">{st.title}</span>
                        <span
                          className="text-[9.5px] font-mono px-2 py-0.5 rounded"
                          style={{ background: 'var(--accent-brass-soft)', color: 'var(--accent-brass)' }}
                        >
                          {st.step}
                        </span>
                      </div>
                      <ul className="space-y-1.5 text-[11.5px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                        {st.points.map((pt, i) => (
                          <li key={i} className="flex items-start gap-2">
                            <span style={{ color: 'var(--accent-brass)' }}>•</span>
                            <span>{pt}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* CHAPTER 05: 无限画布与 3D 轻建模 */}
            {activeChapter === 'canvas-3d' && (
              <div className="space-y-6">
                <div className="flex items-start justify-between gap-4">
                  <div>
                    <h2 className="font-editorial text-[20px] font-semibold">无限画布节点体系、端口契约与 3D 轻建模</h2>
                    <p className="text-[12px] mt-1" style={{ color: 'var(--text-secondary)' }}>
                      无限画布采用「强类型端口（Typed Port）」设计，保证上游几何修订号（scene@rev）与下游机位包严格一致；支持画布任意空白处右键呼出径向菜单新建节点。
                    </p>
                  </div>
                  <button
                    onClick={() => {
                      onNavigateView('canvas')
                      onClose()
                    }}
                    className="wb-btn-secondary shrink-0 px-3 py-1.5 rounded-[10px] text-[12px] flex items-center gap-1.5 cursor-pointer"
                    style={{ color: 'var(--accent-brass)' }}
                  >
                    <Workflow className="w-3.5 h-3.5" /> 进入无限画布
                  </button>
                </div>

                {/* 端口连线颜色规范 */}
                <div
                  className="rounded-[14px] p-4 space-y-2.5"
                  style={{ background: 'var(--bg-base)', border: '1px solid var(--border-default)' }}
                >
                  <div className="text-[13px] font-semibold">一、三色强类型端口连线规范（防错连红线）</div>
                  <div className="grid grid-cols-3 gap-2.5 text-[11px]">
                    <div
                      className="rounded-[10px] p-3 space-y-1"
                      style={{ background: 'var(--bg-elevated)', border: '1px solid var(--border-subtle)' }}
                    >
                      <div className="flex items-center gap-2 font-mono font-semibold" style={{ color: 'var(--port-plan)' }}>
                        <span className="w-2.5 h-2.5 rounded-full" style={{ background: 'var(--port-plan)' }} /> planAsset
                      </div>
                      <div style={{ color: 'var(--text-secondary)' }}>
                        已标定比例尺的平面/CAD 源资产。仅允许连接至「3D 预览轻建模」或「5 步流水线」。
                      </div>
                    </div>
                    <div
                      className="rounded-[10px] p-3 space-y-1"
                      style={{ background: 'var(--bg-elevated)', border: '1px solid var(--border-subtle)' }}
                    >
                      <div className="flex items-center gap-2 font-mono font-semibold" style={{ color: 'var(--port-scene)' }}>
                        <span className="w-2.5 h-2.5 rounded-full" style={{ background: 'var(--port-scene)' }} /> scene
                      </div>
                      <div style={{ color: 'var(--text-secondary)' }}>
                        毫米级闭合 3D 场景 IR（含墙体、门窗洞口、家具包围盒与 `scene@revision` 版本号）。
                      </div>
                    </div>
                    <div
                      className="rounded-[10px] p-3 space-y-1"
                      style={{ background: 'var(--bg-elevated)', border: '1px solid var(--border-subtle)' }}
                    >
                      <div className="flex items-center gap-2 font-mono font-semibold" style={{ color: 'var(--accent-brass)' }}>
                        <span className="w-2.5 h-2.5 rounded-full" style={{ background: 'var(--accent-brass)' }} /> renderBundle
                      </div>
                      <div style={{ color: 'var(--text-secondary)' }}>
                        锁定机位渲染包（RGB + 16-bit Depth + 自动红字标注）。驱动「AI 渲染 / 重打光 / 摄像机 / 分镜剪映」。
                      </div>
                    </div>
                  </div>
                </div>

                {/* 7 大节点速查 */}
                <div className="space-y-2.5">
                  <div className="text-[13px] font-semibold">二、画布 7 大核心节点功能表</div>
                  <div className="grid grid-cols-2 gap-2.5 text-[11px]">
                    {[
                      { name: '1. 平面图输入（ImageInput）', desc: '绑定本地平面资产，内置 6 种快捷红字换材标签（罗马洞石/鱼骨胡桃木/微水泥等）与「清空旧家具」标签，支持一键回传智能体。' },
                      { name: '2. 3D 预览轻建模（Preview3D）', desc: '实时调节层高（2400–4500mm）、添加家具占位盒，点击「展开 3D 工作室」进入完整 2D 描墙 + 3D 漫游编辑器。' },
                      { name: '3. AI 空间渲染（AiGenerate）', desc: '自动校验上游机位包结构合法性，支持 16:9/4:3/3:4/1:1 与 1/4/9 张并发，生成图悬停可回传智能体。' },
                      { name: '4. 球形重打光（Relight）', desc: '360° 拖动太阳方位角 + 午后暖阳 3500K / 清晨 5200K / 夜景 2700K / 建筑蓝调预设，重绘空间光影。' },
                      { name: '5. AI 摄像机视角（Camera）', desc: '精细微调水平旋转（Yaw ±90°）与俯仰角（Pitch ±45°），在锁结构前提下拓展多机位视角。' },
                      { name: '6. 5 步流水线（SkillPipeline）', desc: '将「红箭头标注 → 白模 → 软装优化 → 风格渲染 → PBR 精修」固化为可视化进度节点。' },
                      { name: '7. 分镜板 · 剪映成片（Storyboard）', desc: '自动归集 6 镜效果图，支持「仿视频拆解」、开关「统一植入漫游人物」并一键写入本地剪映草稿目录。' }
                    ].map((n) => (
                      <div
                        key={n.name}
                        className="rounded-[12px] p-3"
                        style={{ background: 'var(--bg-base)', border: '1px solid var(--border-default)' }}
                      >
                        <div className="font-semibold text-[12px]">{n.name}</div>
                        <div className="mt-1 leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                          {n.desc}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                {/* 3D 工作室 + CAD-to-3D 防幻觉规范 */}
                <div
                  className="rounded-[14px] p-4 space-y-2"
                  style={{ background: 'var(--bg-base)', border: '1px solid var(--accent-brass-border)' }}
                >
                  <div className="text-[13px] font-semibold flex items-center gap-2">
                    <Box className="w-4 h-4" style={{ color: 'var(--accent-brass)' }} />
                    三、GPU 实时光追 3D 工作室与防幻觉质量门（Typology Anti-Hallucination Gate）
                  </div>
                  <p className="text-[11.5px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                    在 3D 工作室中导入 DXF 或描墙建模时，先完成 <strong>比例尺标定（Calibrate）</strong> 与 <strong>全局层高设定（2000–6500mm，含复式挑空）</strong>，可一键开启 <strong>WebGL GPU 实时路径光追</strong> 预览真实漫反射与自然天光。系统内置 CAD-to-3D 防幻觉质量门，自动拦截外墙未闭合、门洞越界与面积畸变，并一键导出 <strong>.blend / .glb / .obj / .fbx + SketchUp 导入脚本</strong>。
                  </p>
                </div>
              </div>
            )}

            {/* CHAPTER 06: 素材库、交付中心与漫游视频 */}
            {activeChapter === 'delivery' && (
              <div className="space-y-6">
                <div>
                  <h2 className="font-editorial text-[20px] font-semibold">全链路产品级交付能力矩阵</h2>
                  <p className="text-[12px] mt-1" style={{ color: 'var(--text-secondary)' }}>
                    造境工作台打通「画笔/魔棒局部重绘 → 素材库实拍选材 → 国标施工图 → 可编辑 .pptx / 带公式 .xlsx / 离线 720° VR 看房 → 房主第一视角全屋漫游视频」完整落地闭环。
                  </p>
                </div>

                <div className="grid grid-cols-2 gap-3.5">
                  <div
                    className="rounded-[14px] p-4 space-y-2.5"
                    style={{ background: 'var(--bg-base)', border: '1px solid var(--border-default)' }}
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-[13px] font-semibold flex items-center gap-1.5">
                        <FileCode2 className="w-4 h-4" style={{ color: 'var(--accent-brass)' }} />
                        1. DraftSeal 国标 4 套 CAD 施工图
                      </span>
                      <span className="text-[10px] font-mono text-emerald-700 dark:text-emerald-400">离线直出 DXF</span>
                    </div>
                    <p className="text-[11.5px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                      在 3D 工作室顶栏点击「导出全套 CAD」，本地 Python DraftSeal 内核直接生成 <strong>① 平面布置图、② 墙体拆改图、③ 水电点位图、④ 吊顶灯位图</strong> 4 张多图层 DXF，同时输出高清审图 PNG 与几何质量检验 `qa.json`。
                    </p>
                  </div>

                  <div
                    className="rounded-[14px] p-4 space-y-2.5"
                    style={{ background: 'var(--bg-base)', border: '1px solid var(--border-default)' }}
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-[13px] font-semibold flex items-center gap-1.5">
                        <Package className="w-4 h-4" style={{ color: 'var(--accent-brass)' }} />
                        2. 素材库（本地 CMF/RAL + 云端 CC0）&amp; 12 区 BOM
                      </span>
                      <button
                        onClick={() => {
                          onClose()
                          onOpenAssetPack()
                        }}
                        className="text-[10.5px] hover:underline cursor-pointer"
                        style={{ color: 'var(--accent-brass)' }}
                      >
                        打开素材库 →
                      </button>
                    </div>
                    <p className="text-[11.5px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                      顶栏「素材库」内置 <strong>48 款本地 CMF + 28 款灯具家具 + 48 RAL 色卡 + 18 套实景灵感</strong> 并直连 <strong>3,000+ 云端 CC0 实拍库</strong>，支持一键做同款与局部重绘试搭；同步导出 <strong>12 区家具 BOM 清单</strong> 与水电点位汇总表。
                    </p>
                  </div>

                  <div
                    className="rounded-[14px] p-4 space-y-2.5"
                    style={{ background: 'var(--bg-base)', border: '1px solid var(--border-default)' }}
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-[13px] font-semibold flex items-center gap-1.5">
                        <Presentation className="w-4 h-4" style={{ color: 'var(--accent-brass)' }} />
                        3. 交付中心（.pptx / .xlsx / 720° VR / 微信画册）
                      </span>
                      <span className="text-[10px] font-mono" style={{ color: 'var(--accent-brass)' }}>四合一交付</span>
                    </div>
                    <p className="text-[11.5px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                      点击顶栏「交付中心」一键导出 <strong>原生可编辑 .pptx 汇报稿</strong>、<strong>带公式自动汇总的 .xlsx 三档报价单</strong>、<strong>离线 720° VR 全景看房（HTML 单文件）</strong> 与 ≤ 3MB 微信暗黑画廊提案（每页自带平面小地图与红色 FOV 视锥）。
                    </p>
                  </div>

                  <div
                    className="rounded-[14px] p-4 space-y-2.5"
                    style={{ background: 'var(--bg-base)', border: '1px solid var(--border-default)' }}
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-[13px] font-semibold flex items-center gap-1.5">
                        <FolderOpen className="w-4 h-4" style={{ color: 'var(--accent-brass)' }} />
                        4. 房主第一视角全屋动态漫游视频 &amp; 局部重绘审图
                      </span>
                      <button
                        onClick={() => {
                          onClose()
                          onOpenOutputs()
                        }}
                        className="text-[10.5px] hover:underline cursor-pointer"
                        style={{ color: 'var(--accent-brass)' }}
                      >
                        打开成果库 →
                      </button>
                    </div>
                    <p className="text-[11.5px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                      顶栏「漫游视频」支持在户型图上串联房主第一视角动线，由 Google Flow Omni / 小云雀 Seedance 生成全屋动态漫游短片并写入剪映草稿；搭配「局部重绘」画笔/魔棒抠选换灯换材与「拉杆对比」全屏审图，成果全部自动归档至「成果库」。
                    </p>
                  </div>
                </div>
              </div>
            )}

            {/* CHAPTER 07: 使用规范、权限与算力桥接 */}
            {activeChapter === 'sop-standards' && (
              <div className="space-y-6">
                <div>
                  <h2 className="font-editorial text-[20px] font-semibold">企业级作业规范（SOP）、权限管控与算力桥接</h2>
                  <p className="text-[12px] mt-1" style={{ color: 'var(--text-secondary)' }}>
                    为保障团队协作稳定性、客户数据安全与出图结构可落地，请全体主案与助理设计师遵循以下标准作业规范。
                  </p>
                </div>

                {/* 交付前 6 大质检红线 */}
                <div
                  className="rounded-[14px] p-4 space-y-2.5"
                  style={{ background: 'var(--bg-base)', border: '1px solid var(--accent-brass-border)' }}
                >
                  <div className="text-[13px] font-semibold flex items-center gap-2">
                    <AlertTriangle className="w-4 h-4" style={{ color: 'var(--accent-brass)' }} />
                    一、客户交付前 6 条强制品控红线
                  </div>
                  <div className="grid grid-cols-2 gap-2 text-[11.5px]" style={{ color: 'var(--text-secondary)' }}>
                    {[
                      '1. 几何红线：原始平面承重墙、剪力墙、烟道井严禁 AI 擅自拆除或移位。',
                      '2. 尺度红线：进入 3D 工作室必须完成比例尺标定，衣柜/橱柜净深严格按 600mm 复核。',
                      '3. 视角红线：每张效果图须与平面红箭头机位一致，提案页必须带有 FOV 缩略图。',
                      '4. 风格红线：使用参考图渲染时强制启用「排除布局」，全屋木纹与色温保持统一。',
                      '5. 画面红线：所有交付成图须执行反 CG 精修，并双击灯箱核查无乱码文字、无多手畸变。',
                      '6. 文件红线：最终向客户发送的 PDF 提案建议压至 3MB 以内，CAD 套图须附带 qa.json 复检通过记录。'
                    ].map((rule, i) => (
                      <div
                        key={i}
                        className="rounded-[9px] px-3 py-2"
                        style={{ background: 'var(--bg-elevated)', border: '1px solid var(--border-subtle)' }}
                      >
                        {rule}
                      </div>
                    ))}
                  </div>
                </div>

                {/* 角色与算力配置 */}
                <div className="grid grid-cols-2 gap-3.5">
                  <div
                    className="rounded-[14px] p-4 space-y-2.5"
                    style={{ background: 'var(--bg-base)', border: '1px solid var(--border-default)' }}
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-[13px] font-semibold flex items-center gap-1.5">
                        <Users className="w-4 h-4" style={{ color: 'var(--accent-brass)' }} />
                        二、三层团队账号权限规范
                      </span>
                      {onOpenUserMgmt && (
                        <button
                          onClick={() => {
                            onClose()
                            onOpenUserMgmt()
                          }}
                          className="text-[10.5px] hover:underline cursor-pointer"
                          style={{ color: 'var(--accent-brass)' }}
                        >
                          打开用户管理 →
                        </button>
                      )}
                    </div>
                    <ul className="space-y-1.5 text-[11.5px]" style={{ color: 'var(--text-secondary)' }}>
                      <li>• <strong>管理员（admin）</strong>：拥有团队成员开通、额度充值、密码重置、启停账号权限，无限生图额度。</li>
                      <li>• <strong>主案设计师（designer）</strong>：完整使用智能体、画布、3D/CAD 与提案交付能力。</li>
                      <li>• <strong>体验版用户（trial）</strong>：支持客户自助注册 7 天体验账号，自动受配额与有效期保护。</li>
                    </ul>
                  </div>

                  <div
                    className="rounded-[14px] p-4 space-y-2.5"
                    style={{ background: 'var(--bg-base)', border: '1px solid var(--border-default)' }}
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-[13px] font-semibold flex items-center gap-1.5">
                        <Settings className="w-4 h-4" style={{ color: 'var(--accent-brass)' }} />
                        三、算力网关与本地桥接配置
                      </span>
                      <button
                        onClick={() => {
                          onClose()
                          onOpenSettings()
                        }}
                        className="text-[10.5px] hover:underline cursor-pointer"
                        style={{ color: 'var(--accent-brass)' }}
                      >
                        打开算力设置 →
                      </button>
                    </div>
                    <ul className="space-y-1.5 text-[11.5px]" style={{ color: 'var(--text-secondary)' }}>
                      <li>• <strong>Mock 演练模式</strong>：无需 API Key，离线跑通全流程培训与客户功能演示。</li>
                      <li>• <strong>Live 真实网关</strong>：配置 Magpie GPT 号池、DeepSeek Harness、Blender MCP、ComfyUI 与剪映草稿路径。</li>
                      <li>• <strong>一键探测联调</strong>：在设置页可直接点击「测试 Magpie 生图」「探测 ComfyUI」「探测 DraftSeal」秒级验证连通性。</li>
                    </ul>
                  </div>
                </div>
              </div>
            )}

            {/* CHAPTER 08: 快捷键速查与 FAQ */}
            {activeChapter === 'shortcuts-faq' && (
              <div className="space-y-6">
                <div>
                  <h2 className="font-editorial text-[20px] font-semibold">快捷键速查表与常见问题排查（FAQ）</h2>
                  <p className="text-[12px] mt-1" style={{ color: 'var(--text-secondary)' }}>
                    掌握以下核心高频操作，可让日常方案推演与改图效率提升 3 倍以上。
                  </p>
                </div>

                {/* 快捷键表格 */}
                <div
                  className="rounded-[14px] overflow-hidden"
                  style={{ background: 'var(--bg-base)', border: '1px solid var(--border-default)' }}
                >
                  <table className="w-full text-[11.5px] border-collapse">
                    <thead>
                      <tr style={{ background: 'var(--bg-surface)', color: 'var(--text-secondary)' }}>
                        <th className="text-left py-2.5 px-4 font-medium w-[190px]">快捷键 / 手势</th>
                        <th className="text-left py-2.5 px-4 font-medium w-[160px]">生效区域</th>
                        <th className="text-left py-2.5 px-4 font-medium">操作说明</th>
                      </tr>
                    </thead>
                    <tbody>
                      {[
                        { key: 'Esc', scope: '全局任意界面', desc: '严格按视觉层级由顶向下关闭：审图灯箱 → 局部重绘 → 交付中心 → 换肤弹层 → 弹窗 → 成果库抽屉 / 径向菜单' },
                        { key: 'Enter / Shift+Enter', scope: '智能体命令栏', desc: '直接发送执行指令（自动兼容中文输入法组词）；Shift+Enter 换行' },
                        { key: '画布右键', scope: '无限画布', desc: '原地呼出 7 节点圆形径向菜单，快速新建节点（自动防边缘溢出）' },
                        { key: '滚轮 / 空格+拖拽', scope: '无限画布', desc: '滚轮无极缩放视野，按住空格并拖拽平滑漫游画布' },
                        { key: 'Delete / Shift+点击', scope: '无限画布', desc: '删除选中节点或连线；Shift+点击进行多选批量排版' },
                        { key: '双击图片 + 滚轮', scope: '4 阶段集成流', desc: '打开全屏无损审图灯箱，滚轮 50%–300% 缩放检查材质与细节' }
                      ].map((row) => (
                        <tr key={row.key} style={{ borderTop: '1px solid var(--border-subtle)' }}>
                          <td className="py-2.5 px-4 font-mono font-medium" style={{ color: 'var(--accent-brass)' }}>
                            {row.key}
                          </td>
                          <td className="py-2.5 px-4" style={{ color: 'var(--text-secondary)' }}>
                            {row.scope}
                          </td>
                          <td className="py-2.5 px-4">{row.desc}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {/* FAQ */}
                <div className="space-y-2.5">
                  <h3 className="text-[14px] font-semibold flex items-center gap-2">
                    <HelpCircle className="w-4 h-4" style={{ color: 'var(--accent-brass)' }} />
                    高频使用问题解答
                  </h3>
                  <div className="space-y-2">
                    {FAQ_ITEMS.map((item, idx) => (
                      <div
                        key={idx}
                        className="rounded-[12px] p-3.5 space-y-1.5"
                        style={{ background: 'var(--bg-base)', border: '1px solid var(--border-default)' }}
                      >
                        <div className="text-[12px] font-semibold">
                          Q{idx + 1}：{item.q}
                        </div>
                        <div className="text-[11.5px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                          {item.a}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* 底部导航与首次启动控制 */}
        <div
          className="h-[54px] shrink-0 px-5 flex items-center justify-between gap-4"
          style={{ background: 'var(--bg-base)', borderTop: '1px solid var(--border-default)' }}
        >
          <label className="flex items-center gap-2 text-[11.5px] cursor-pointer" style={{ color: 'var(--text-secondary)' }}>
            <input
              type="checkbox"
              checked={autoShowOnStart}
              onChange={(e) => onToggleAutoShow(e.target.checked)}
              className="accent-[var(--accent-brass)] cursor-pointer"
            />
            <span>下次打开工作台时自动展示此引导手册（随时可在顶栏「使用指南」重开）</span>
          </label>

          <div className="flex items-center gap-2">
            <button
              disabled={currentIdx <= 0}
              onClick={() => {
                if (currentIdx > 0) setActiveChapter(CHAPTERS[currentIdx - 1].id)
              }}
              className="wb-btn-secondary px-3 py-1.5 rounded-[9px] text-[12px] flex items-center gap-1 cursor-pointer disabled:opacity-40"
            >
              <ChevronLeft className="w-3.5 h-3.5" /> 上一章
            </button>
            {currentIdx < CHAPTERS.length - 1 ? (
              <button
                onClick={() => setActiveChapter(CHAPTERS[currentIdx + 1].id)}
                className="wb-btn-secondary px-3 py-1.5 rounded-[9px] text-[12px] flex items-center gap-1 cursor-pointer"
                style={{ color: 'var(--accent-brass)' }}
              >
                下一章 <ChevronRight className="w-3.5 h-3.5" />
              </button>
            ) : null}
            <button
              onClick={onClose}
              className="wb-btn-primary px-4 py-1.5 rounded-[9px] text-[12px] flex items-center gap-1.5 cursor-pointer"
            >
              <span>开始造境创作</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
