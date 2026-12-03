/**
 * 设计师工作坊一键模板库（覆盖住宅全案、局部换灯换材、商业空间、临街门头、全屋视频漫游）
 *
 * 将复杂的节点连线、提示词工程与工程门禁封装成设计师一眼能懂的一键场景卡片。
 */

import type { ContactSheetLayout } from './multiViewGrid'

export interface WorkshopPreset {
  id: string
  title: string
  subtitle: string
  badge: string
  category: '多视角一致' | '全案交付' | '光影与换材' | '商业与门头' | '视频漫游'
  skillId: string
  stages: string[]
  recommendedGrid?: ContactSheetLayout
  /** 可选：点击后直接打开某个专属工作室弹窗而非纯聊天发送 */
  launchAction?: 'inpaint' | 'walkthrough'
  prompt: string
}

export const WORKSHOP_PRESETS: WorkshopPreset[] = [
  {
    id: 'local-inpaint-lamp-material',
    title: '画笔局部精修 · 换灯具 / 换材 / 试搭',
    subtitle: '涂抹哪里只改哪里：一键换吊灯款式、换奢石/木地板、置入真实品牌家具参考图，其余 95% 像素锁死',
    badge: '高频改稿神器',
    category: '光影与换材',
    skillId: 'multi-material-swap',
    launchAction: 'inpaint',
    stages: ['涂抹目标区域', '选款式/材质或传产品图', 'Nano Banana 2 精准重绘', '光影羽化锁定 + 拉杆对比'],
    prompt:
      '请启动「局部精准重绘」模式：锁定未修改区域的墙体结构、门窗与家具，仅对指定局部区域执行灯具换款或 CMF 材质替换，确保自然阴影与 3000K 光晕真实衔接。'
  },
  {
    id: 'multi-view-grid-4',
    title: '4 视角宫格同生 · 切分放大',
    subtitle: '2×2 拼图一次渲染锁定全屋木石/光影/跨镜家具，自动切分 4 张高清大图，省 70% 成本',
    badge: '一致性强烈推荐',
    category: '多视角一致',
    skillId: 'multiview-grid-workshop',
    stages: ['3D 白模 4 机位', '2×2 宫格拼图', '同框一致性渲染', '自动切分 + 2K 放大'],
    recommendedGrid: '2x2',
    prompt:
      '请启动「多视角宫格同生」工作流：将当前 3D 场景的会客厅、餐厅、厨房、玄关 4 个白模机位拼成 2×2 联系表同框渲染（意式轻奢×烟熏橡木×黑白根奢石×3000K 隐藏线性光），随后自动宫格切分并高清放大为 4 张独立成品图。'
  },
  {
    id: 'villa-full-package',
    title: '别墅全案一键交付流',
    subtitle: '平面/DXF → 3D 白模 → 6 视角宫格出图 → 带左下角 SVG 机位小地图的 3MB 微信提案 PDF',
    badge: '全链路旗舰',
    category: '全案交付',
    skillId: 'multiview-grid-workshop',
    stages: ['平面/DXF 解析', '3D 体块与相机锁定', '3×2 宫格同生切分', '暗黑画廊 PDF + 微信压缩'],
    recommendedGrid: '3x2',
    prompt:
      '请按「别墅全案一键交付流」执行：依据当前平面图生成 3,400mm 层高 3D 体块与 6 个精准相机位，执行 3×2 多视角宫格一致性出图与自动切分放大，校核 100% 空间覆盖率与零拼写错漏，并导出暗黑画廊风格提案（含左下角 SVG 平面小地图与红色机位视锥）及 3MB 微信分享版 PDF。'
  },
  {
    id: 'multi-ref-control',
    title: '三图同参精准控图',
    subtitle: '白模结构图 + 意向氛围图 + 真实石材/木纹小样三图联动，免写长提示词指哪换哪',
    badge: '零提示词',
    category: '光影与换材',
    skillId: 'multi-material-swap',
    stages: ['结构底图锁定', '风格氛围参考', '局部 CMF 材质小样', '结构锁定精修出图'],
    prompt:
      '请启用「三图同参精准控图」模式：严格锁定当前 3D 白模结构透视，吸收风格参考图的漫射自然光与软装比例，并将地面锁定为哑光深灰石灰岩、墙面锁定为烟熏直纹橡木格栅、台面锁定为黑白根奢石。'
  },
  {
    id: 'day-to-dusk-pair',
    title: '同机位日景 → 蓝调黄昏',
    subtitle: '99.9% 像素锁定几何结构，一键生成 5500K 午后日景与 2700K 蓝调时刻双光影对比',
    badge: '像素级锁定',
    category: '光影与换材',
    skillId: 'exterior-courtyard-redesign',
    stages: ['日景基准图', '像素锁定重打光', '2700K 洗墙与庭院泛光', '同页日夜拉杆对比'],
    prompt:
      '保持当前场景建筑几何、家具与庭院绿植 100% 像素级锁定，将 5500K 午后日景一键转换为 2700K 蓝调黄昏时刻，点亮隐形灯带、庭院地灯与室内暖光，输出同机位日夜对比方案。'
  },
  {
    id: 'rough-to-luxury',
    title: '毛坯/旧房一键软装精装',
    subtitle: '保留原始梁柱窗洞，一键清空杂物或直出 3 套高定硬装+软装实拍提案',
    badge: '签单利器',
    category: '全案交付',
    skillId: 'rough-room-staging',
    stages: ['原房结构锁定', '旧物擦除 / 净空', '多风格实景生成', '改造前后拉杆对比'],
    prompt:
      '请保留上传实拍图的原始窗洞、梁柱与视角，先净空冗余杂物，再生成意式极简与法式中古 2 套高定实景精装对比方案。'
  },
  {
    id: 'commercial-store-design',
    title: '商业空间（咖啡/餐饮/展厅）一键提案',
    subtitle: '保留原始商铺梁柱与挑高，快速生成清水混凝土、拉丝不锈钢与暖光吧台展陈方案',
    badge: '商装拓客',
    category: '商业与门头',
    skillId: 'interior-design-director',
    stages: ['商铺实拍锁定', '业态动线与吧台布局', '重点展陈灯光渲染', 'A/B 商业方案对比'],
    prompt:
      '请针对当前商铺空间生成两套高定商业设计提案（方案一：清水混凝土+拉丝不锈钢精品咖啡馆；方案二：罗马洞石+深烘橡木轻奢买手展厅），严格锁定原结构柱网与层高，强化吧台洗光与展陈焦点照明。'
  },
  {
    id: 'storefront-facade-signage',
    title: '临街门店门头招牌改造',
    subtitle: '保留周边街景与卷帘门洞口，一键换装洞石/金属铝板门头、背发光立体字与通透橱窗',
    badge: '门头秒出',
    category: '商业与门头',
    skillId: 'exterior-courtyard-redesign',
    stages: ['原门头结构锁定', '立面材质与招牌排版', '日景+蓝调亮灯双版', '施工落地图参考'],
    prompt:
      '请保留当前临街商铺原有建筑开口与周边邻铺结构，将破旧门头改造为「罗马洞石 + 拉丝香槟古铜收口 + 3000K 背发光极简金属招牌 + 极窄黑框通透落地橱窗」，并同步输出日景与傍晚亮灯双版方案。'
  },
  {
    id: 'homeowner-walkthrough-omni',
    title: '房主第一视角全屋动态漫游视频',
    subtitle: 'Google Flow Omni 1.2 Flash 低成本首尾帧 + 动态小地图 + 直进式样板间轻音乐（支持 15~90s）',
    badge: '王牌交付大片',
    category: '视频漫游',
    skillId: 'walkthrough-video-seedance',
    launchAction: 'walkthrough',
    stages: ['多房间机位规划', 'Omni 1.2 Flash 首尾帧', '动态平面小地图合成', '1080P + 微信直发版'],
    prompt:
      '请启动房主第一视角全屋漫游工作流，串联各空间效果图生成带动态户型小地图与高端样板间轻音乐的 1080P 交付视频与微信压缩版。'
  },
  {
    id: 'growth-walkthrough-video',
    title: '毛坯→精装生长蜕变 & 剪映多轨草稿',
    subtitle: '同机位毛坯图做首帧、精装图做尾帧，一键生成施工生长蜕变短片或剪映 60s 多轨草稿',
    badge: '获客 / 汇报视频',
    category: '视频漫游',
    skillId: 'walkthrough-video-seedance',
    launchAction: 'walkthrough',
    stages: ['毛坯首帧 + 精装尾帧', 'Omni 1.2 Flash 生长演进', '样板间直进轻音乐', '1080P + 剪映草稿'],
    prompt:
      '请将当前毛坯实拍图作为首帧、对应精装成品图作为尾帧，生成 6 秒平滑施工生长蜕变短片，并自动搭配高端样板间轻音乐输出高清成片与剪映草稿。'
  }
]
