/**
 * 设计师工作坊一键模板库（借鉴 Lynkvis AI 橙绘 /workshop 工作坊体验）
 *
 * 将复杂的节点连线、提示词工程与工程门禁封装成设计师一眼能懂的一键场景卡片。
 */

import type { ContactSheetLayout } from './multiViewGrid'

export interface WorkshopPreset {
  id: string
  title: string
  subtitle: string
  badge: string
  category: '多视角一致' | '全案交付' | '光影与换材' | '视频漫游'
  skillId: string
  stages: string[]
  recommendedGrid?: ContactSheetLayout
  prompt: string
}

export const WORKSHOP_PRESETS: WorkshopPreset[] = [
  {
    id: 'multi-view-grid-4',
    title: '4 视角宫格同生 · 切分放大',
    subtitle: '2×2 拼图一次渲染锁定全屋木石/光影/跨镜家具，自动切分 4 张高清大图，省 70% 成本',
    badge: '橙绘同款 · 强烈推荐',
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
    id: 'growth-walkthrough-video',
    title: '室内生长动画 & 60s 漫游短片',
    subtitle: '效果图自动拆解运镜脚本，一键生成空房软装生长动画或带配乐的 60 秒剪映漫游草稿',
    badge: '获客 / 汇报视频',
    category: '视频漫游',
    skillId: 'jianying-video-draft',
    stages: ['多视角成品图', '运镜分镜脚本', '图生视频 / 生长动画', '剪映 60s 多轨草稿'],
    prompt:
      '请将当前已生成的全屋多视角效果图串联为 60 秒空间漫游分镜脚本（推进、平移与日转黄昏转场），自动生成带字幕与配乐时间轴的剪映多轨草稿包，并给出图生视频运镜提示词。'
  }
]
