export type SopStageId =
  | 'stage1-brief'
  | 'stage2-concept'
  | 'stage3-deepening'
  | 'stage4-delivery'

export interface SopStageMeta {
  id: SopStageId
  index: number
  label: string
  gateLabel: string
  summary: string
}

export const SOP_STAGES: SopStageMeta[] = [
  {
    id: 'stage1-brief',
    index: 1,
    label: '一 · 需求定向',
    gateLabel: '任务书签字',
    summary: '解析客户原始问卷、梳理九维度设计任务书、锁定绝对红线与追问缺失风险项，业主签字定调'
  },
  {
    id: 'stage2-concept',
    index: 2,
    label: '二 · 概念提案',
    gateLabel: '方案选定冻结',
    summary: '基于 CAD 基准图与 AI 衍生构建 A/B/C 三套取舍清晰的布局方案，汇报对比后选定冻结'
  },
  {
    id: 'stage3-deepening',
    index: 3,
    label: '三 · 方案深化',
    gateLabel: '图纸会审材料签字',
    summary: '完成 9 项施工图清单校审、6 表联动预算/主材/防替换五金表与留样签字，图纸会审通过'
  },
  {
    id: 'stage4-delivery',
    index: 4,
    label: '四 · 工程落地',
    gateLabel: '竣工验收',
    summary: '开工四方交底、6 节点隐蔽验收留档、变更签证台账管理与交付前 6 项自查单打印随图'
  }
]

export interface MissingRiskItem {
  id: string
  dimension: string
  field: string
  severity: 'high' | 'medium'
  followUpQuestion: string
}

export interface DesignBriefIR {
  clientName: string
  projectLocation: string
  areaM2?: number
  roomLayout: string
  propertyType: string
  floorInfo: string
  handoverDate: string
  moveInDate: string
  serviceYears: string
  budgetWan?: number
  nineDimensions: {
    budget: string
    timeline: string
    decisionMaker: string
    existingResources: string
    references: string
    peopleAndTime: string
    circulationAndHabits: string
    storageAndItems: string
    aestheticsAndRedlines: string
  }
  stylePalette: {
    styleName: string
    colors: string[]
    lightingNote: string
    materials: string[]
  }
  redlines: string[]
  mustHaves: string[]
  equipmentList: string[]
  missingRiskItems: MissingRiskItem[]
  followUpScript: string
}

export interface ConceptOptionItem {
  optionId: 'A' | 'B' | 'C'
  title: string
  source: 'designer-cad' | 'ai-variant'
  focusTag: string
  circulationSummary: string
  solves: string[]
  sacrifices: string[]
  oneLineTradeoff: string
  budgetRangeWan: string
  recommended?: boolean
  recommendReason?: string
  planImageUrl?: string
}

export interface ChangeOrderItem {
  id: string
  code: string
  date: string
  reason: string
  impactScope: string
  costDeltaCny: number
  status: 'pending' | 'signed'
  signedBy?: string
}

export interface StageConfirmation {
  confirmed: boolean
  confirmedAt?: string
  confirmedBy?: string
  note?: string
}

export interface DrawingChecklistMeta {
  id: string
  index: number
  title: string
  detail: string
  supportsAiColorize?: boolean
  colorizeMode?: 'colored-floorplan' | 'colored-mep' | 'colored-elevation'
}

export const DRAWING_CHECKLIST_ITEMS: DrawingChecklistMeta[] = [
  {
    id: 'original-structure',
    index: 1,
    title: '原始结构图',
    detail: '原始承重墙、梁柱标高、原给排水立管、强弱电箱入户位及现场复尺校核'
  },
  {
    id: 'demolition-build',
    index: 2,
    title: '拆改图',
    detail: '拆除墙体与新建隔墙定位尺寸、门洞扩宽/移位、过梁加固标注（严禁动承重结构）'
  },
  {
    id: 'floorplan-layout',
    index: 3,
    title: '平面布置图',
    detail: '家具尺度、动线净宽（≥850mm）、定制柜 600/400mm 模数及业主红线终审',
    supportsAiColorize: true,
    colorizeMode: 'colored-floorplan'
  },
  {
    id: 'floor-paving',
    index: 4,
    title: '地面铺装图',
    detail: '地板/瓷砖起铺基准线、拼法方向、材质交接收口压条及地暖伸缩缝定位'
  },
  {
    id: 'ceiling-lighting',
    index: 5,
    title: '天花吊顶图',
    detail: '吊顶标高、中央空调风口/检修口、窗帘盒预留、灯带暗槽与避忌射灯位标注'
  },
  {
    id: 'mep-layout',
    index: 6,
    title: '水电点位图',
    detail: '强弱电回路、16A 专线、开关双控逻辑、冷热水与地漏定位及厨下设备预留',
    supportsAiColorize: true,
    colorizeMode: 'colored-mep'
  },
  {
    id: 'room-elevations',
    index: 7,
    title: '各空间立面图',
    detail: '客餐厅、大酒柜、封闭中厨、主卧衣帽间、双暗卫、钢琴书房等立面标高与材质分缝',
    supportsAiColorize: true,
    colorizeMode: 'colored-elevation'
  },
  {
    id: 'detail-sections',
    index: 8,
    title: '节点大样',
    detail: '石膏线/护墙收口、隐形门套、干湿分离挡水条、镜前防雾灯槽与酒柜散热节点大样'
  },
  {
    id: 'material-hardware-schedule',
    index: 9,
    title: '材料表与单列五金表',
    detail: '主材品牌/型号/色号/含损用量/交期总表 + 五金独立锁牌防替换表（三件套互校）'
  }
]

export const PRE_DELIVERY_CHECKS: Array<{ id: string; label: string; stageHint: string }> = [
  { id: 'brief-signed', label: '设计任务书已签字', stageHint: '阶段一 · 需求定向' },
  { id: 'plan-frozen', label: '平面方案已冻结', stageHint: '阶段二 · 概念提案' },
  { id: 'materials-sampled', label: '主材已留样确认', stageHint: '阶段三 · 方案深化' },
  { id: 'drawings-reviewed', label: '图纸会审已通过', stageHint: '阶段三 · 方案深化' },
  { id: 'budget-triparty', label: '预算已三方确认', stageHint: '阶段三 · 方案深化' },
  { id: 'concealed-archived', label: '隐蔽工程已留档', stageHint: '阶段四 · 工程落地' }
]

export interface ProjectSopState {
  rawQuestionnaireText: string
  brief: DesignBriefIR | null
  enforceRedlinesGlobally: boolean
  activeStage: SopStageId
  stageConfirmations: Record<SopStageId, StageConfirmation>
  baseCadPlanUrl?: string
  conceptOptions: ConceptOptionItem[]
  drawingChecklist: Record<string, boolean>
  preDeliveryChecks: Record<string, boolean>
  changeOrders: ChangeOrderItem[]
  digitalHumanAuthorized: boolean
  digitalHumanScript: string
  updatedAt: string
}

export function createDefaultSopState(): ProjectSopState {
  const drawingChecklist: Record<string, boolean> = {}
  for (const item of DRAWING_CHECKLIST_ITEMS) {
    drawingChecklist[item.id] = false
  }

  const preDeliveryChecks: Record<string, boolean> = {}
  for (const check of PRE_DELIVERY_CHECKS) {
    preDeliveryChecks[check.id] = false
  }

  return {
    rawQuestionnaireText: '',
    brief: null,
    enforceRedlinesGlobally: true,
    activeStage: 'stage1-brief',
    stageConfirmations: {
      'stage1-brief': { confirmed: false },
      'stage2-concept': { confirmed: false },
      'stage3-deepening': { confirmed: false },
      'stage4-delivery': { confirmed: false }
    },
    conceptOptions: [],
    drawingChecklist,
    preDeliveryChecks,
    changeOrders: [],
    digitalHumanAuthorized: false,
    digitalHumanScript: '',
    updatedAt: new Date().toISOString()
  }
}

export const SAMPLE_LIGHT_FRENCH_QUESTIONNAIRE = `# 家装设计需求调研问卷（轻法式住宅样板）

| 调研项目 | 业主填写内容 |
| --- | --- |
| 客户姓名 | 林女士 |
| 项目地址 | 杭州滨江·云栖澜庭 |
| 建筑面积 |  |
| 原始户型 | 四室两厅三卫 |
| 物业类型 | 大平层 |
| 楼层朝向 | 15层 / 南北通透 |
| 总装修概预算 |  |
| 交房时间 |  |
| 计划入住时间 |  |
| 预计居住年限 | 10年以上 |

## 一、风格、色彩与灯光偏好
- 偏好风格：轻法式（精致克制，不要过于繁复堆砌）
- 喜爱色彩：白色、深蓝色、黑色、牛仔色、浅灰色
- 灯光要求：全屋偏好柔和层次感，镜子前多用灯带，射灯下化妆不好看；希望配备智能多回路调光开关
- 墙面习惯：后期会在墙上挂东西（装饰画与艺术品），需提前考虑局部承重/挂画轨道

## 二、玄关与公区需求
- 玄关鞋履数量：大于20双，且有长筒靴；门口需要随手放口罩、充电宝、钥匙等出门小物的位置
- 客厅与展示：需要一个大酒柜用来藏酒，同时有收藏品和展示品需要防尘展示柜
- 投影仪：☑否  ☐是
- 鱼缸：☑否  ☐是
- 宠物情况：家里养宠物，地面和沙发面料需考虑耐抓易清洁

## 三、餐厅与厨房（重点）
- 常在家就餐的人数：6人，几乎每日三餐都在家做饭
- 烹饪方式：中餐为主，爆炒较多，完全不能接受开放式厨房！必须封闭式且抽油烟机吸力要强
- 厨房改造诉求：希望炉灶和水池位置对调，动线更顺手；厨房一定要装厨房专用空调，墙地砖要求易清洁
- 厨电设备清单：中央空调、全屋地暖、厨房专用空调、嵌入式烤箱、洗碗机、嵌入式蒸箱、净水机、厨余垃圾处理器

## 四、卧室、卫浴、书房与阳台
- 主卧需求：需要步入式衣帽间，橱柜多做隔断方便分类收纳；床尾放一张休闲沙发；卧室我不想要视听和电视；不需要额外梳妆台（直接在卫生间镜前灯带下化妆）
- 卫生间需求：严格做干、湿分离；原来两个阴面的厕所太小，希望能改得尽量宽敞明亮
- 书房需求：平时会有3人同时使用书房，至少要放得下两个桌子，同时需要摆放一台立式钢琴
- 阳台功能：☑晒衣  ☑休息  ☑养植（喜欢插鲜切花和打理绿植）
`
