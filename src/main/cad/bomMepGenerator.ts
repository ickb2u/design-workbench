/**
 * 全屋 12 区家具 BOM 采购清单 & 水电点位自动汇总生成器
 * 借鉴：
 * - Visuals-AI/house-design-showcase（12 功能区空间清单 + 水电点位汇总）
 * - GeekAtTeam/MakeNest（全屋定制柜体标准模数核查：衣柜/橱柜 600mm 进深、餐边柜 400mm 进深）
 */

import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { FloorplanSceneIR } from '../../shared/sceneContract'

export type HouseZone12 =
  | '玄关'
  | '会客厅'
  | '餐厅'
  | '厨房'
  | '主卧'
  | '客卧'
  | '儿童房'
  | '书房'
  | '卫生间'
  | '阳台'
  | '楼梯/电梯'
  | '庭院'

export interface BomItem {
  index: number
  zone: HouseZone12
  name: string
  category: '成品家具' | '全屋定制柜' | '厨卫洁具' | '灯具软装'
  qty: number
  widthMm: number
  depthMm: number
  heightMm: number
  millworkAudit: string
}

export interface MepZonePoints {
  zone: HouseZone12
  switches: number
  outlets5Hole: number
  outlets16A: number
  lanPorts: number
  waterColdHot: number
  floorDrains: number
  notes: string
}

export interface BomMepExportResult {
  projectTitle: string
  totalFurnitureCount: number
  totalMepPoints: number
  zonesCovered: HouseZone12[]
  bomItems: BomItem[]
  mepSchedule: MepZonePoints[]
  markdownPath: string
  bomCsvPath: string
  mepCsvPath: string
  jsonPath: string
}

function classifyZone(name: string): HouseZone12 {
  // 1. 优先匹配显式空间/房间名称关键词，避免被通用家具词（床/衣柜/沙发/台盆/桌等）误判
  if (/儿童|婴儿/.test(name)) return '儿童房'
  if (/主卫|次卫|客卫|公卫|卫浴|卫生间|浴室/.test(name)) return '卫生间'
  if (/书房|茶室|办公区|工作室/.test(name)) return '书房'
  if (/阳台|露台/.test(name)) return '阳台'
  if (/庭院|花园|院子/.test(name)) return '庭院'
  if (/楼梯|电梯/.test(name)) return '楼梯/电梯'
  if (/厨房|厨/.test(name)) return '厨房'
  if (/餐厅|餐边|酒柜/.test(name)) return '餐厅'
  if (/玄关|入户/.test(name)) return '玄关'
  if (/主卧/.test(name)) return '主卧'
  if (/客卧|次卧/.test(name)) return '客卧'
  if (/客厅|会客/.test(name)) return '会客厅'

  // 2. 再按典型家具/洁具单品归类
  if (/鞋柜/.test(name)) return '玄关'
  if (/马桶|台盆|淋浴|浴缸|花洒/.test(name)) return '卫生间'
  if (/橱柜|灶|水槽|冰箱|电器柜/.test(name)) return '厨房'
  if (/餐桌|餐椅|吧台|岛台/.test(name)) return '餐厅'
  if (/书桌|书柜|办公|工位/.test(name)) return '书房'
  if (/大床|双人床|梳妆/.test(name)) return '主卧'
  if (/床|衣柜/.test(name)) return '客卧'
  if (/洗衣/.test(name)) return '阳台'
  if (/遮阳|躺椅|汀步/.test(name)) return '庭院'
  if (/沙发|茶几|电视/.test(name)) return '会客厅'
  return '会客厅'
}

function classifyCategory(name: string): BomItem['category'] {
  if (/衣柜|橱柜|餐边柜|玄关柜|鞋柜|书柜|电器柜|定制/.test(name)) return '全屋定制柜'
  if (/马桶|台盆|淋浴|浴缸|水槽|灶|冰箱/.test(name)) return '厨卫洁具'
  if (/灯|地毯|窗帘|花/.test(name)) return '灯具软装'
  return '成品家具'
}

function auditMillworkDepth(name: string, depthMm: number): string {
  if (/衣柜|橱柜|电器柜/.test(name)) {
    return depthMm >= 550 && depthMm <= 680 ? '✓ 符合 600mm 标准定制模数' : `⚠ 实测进深 ${depthMm}mm（建议 580–650mm）`
  }
  if (/餐边柜|玄关柜|鞋柜/.test(name)) {
    return depthMm >= 340 && depthMm <= 480 ? '✓ 符合 400mm 标准柜体模数' : `⚠ 实测进深 ${depthMm}mm（建议 350–450mm）`
  }
  return '标准成品尺度'
}

const DEFAULT_MEP_BY_ZONE: Record<HouseZone12, Omit<MepZonePoints, 'zone'>> = {
  玄关: { switches: 2, outlets5Hole: 2, outlets16A: 0, lanPorts: 1, waterColdHot: 0, floorDrains: 0, notes: '入户总控开关 + 鞋柜感应灯带 + 弱电箱预留' },
  会客厅: { switches: 4, outlets5Hole: 8, outlets16A: 1, lanPorts: 2, waterColdHot: 0, floorDrains: 0, notes: '电视墙预埋 50 管 + 沙发两侧 USB 插座 + 电动窗帘盒电源' },
  餐厅: { switches: 2, outlets5Hole: 5, outlets16A: 0, lanPorts: 0, waterColdHot: 1, floorDrains: 0, notes: '餐边柜轨道插座 + 咖啡机/直饮水预留 + 餐桌地插' },
  厨房: { switches: 2, outlets5Hole: 6, outlets16A: 2, lanPorts: 0, waterColdHot: 2, floorDrains: 1, notes: '蒸烤箱/洗碗机 16A 专线 + 冰箱独立回路 + 橱柜底灯带' },
  主卧: { switches: 3, outlets5Hole: 6, outlets16A: 1, lanPorts: 1, waterColdHot: 0, floorDrains: 0, notes: '床头双控开关 + 电动窗帘电源 + 梳妆台吹风机插座' },
  客卧: { switches: 2, outlets5Hole: 5, outlets16A: 1, lanPorts: 1, waterColdHot: 0, floorDrains: 0, notes: '床头双控 + 书桌五孔插座 + 空调 16A' },
  儿童房: { switches: 2, outlets5Hole: 5, outlets16A: 1, lanPorts: 1, waterColdHot: 0, floorDrains: 0, notes: '安全保护门插座 + 护眼台灯点位' },
  书房: { switches: 2, outlets5Hole: 6, outlets16A: 1, lanPorts: 2, waterColdHot: 0, floorDrains: 0, notes: '书桌双网口 Cat6A + 显示器/主机多孔位' },
  卫生间: { switches: 2, outlets5Hole: 3, outlets16A: 1, lanPorts: 0, waterColdHot: 3, floorDrains: 2, notes: '防溅盒 + 智能马桶电源 + 镜前灯带 + 干湿双地漏' },
  阳台: { switches: 1, outlets5Hole: 3, outlets16A: 0, lanPorts: 0, waterColdHot: 2, floorDrains: 2, notes: '洗烘套装双防溅插座 + 电动晾衣架电源' },
  '楼梯/电梯': { switches: 2, outlets5Hole: 2, outlets16A: 1, lanPorts: 0, waterColdHot: 0, floorDrains: 0, notes: '踏步感应灯带变压器位 + 家用电梯专用空开' },
  庭院: { switches: 2, outlets5Hole: 2, outlets16A: 0, lanPorts: 0, waterColdHot: 1, floorDrains: 2, notes: 'IP65 防水户外插座 + 庭院洗墙灯回路 + 灌溉龙头' }
}

function toCsvCell(v: string | number): string {
  const s = String(v)
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

export function generateHouseBomAndMep(
  scene: FloorplanSceneIR,
  outDir: string,
  projectTitle = '全屋空间设计方案'
): BomMepExportResult {
  mkdirSync(outDir, { recursive: true })

  // 合并同类同尺寸家具
  const grouped = new Map<string, BomItem>()
  for (const box of scene.furnitureBoxes) {
    const zone = classifyZone(box.name)
    const w = Math.round(box.sizeMm[0])
    const d = Math.round(box.sizeMm[1])
    const h = Math.round(box.sizeMm[2])
    const key = `${zone}|${box.name}|${w}x${d}x${h}`
    const existing = grouped.get(key)
    if (existing) {
      existing.qty++
    } else {
      grouped.set(key, {
        index: grouped.size + 1,
        zone,
        name: box.name,
        category: classifyCategory(box.name),
        qty: 1,
        widthMm: w,
        depthMm: d,
        heightMm: h,
        millworkAudit: auditMillworkDepth(box.name, d)
      })
    }
  }

  const bomItems = Array.from(grouped.values())
  const zonesSet = new Set<HouseZone12>(bomItems.map((b) => b.zone))
  if (zonesSet.size === 0) {
    zonesSet.add('会客厅')
    zonesSet.add('餐厅')
    zonesSet.add('厨房')
    zonesSet.add('主卧')
    zonesSet.add('卫生间')
  }
  const zonesCovered = Array.from(zonesSet)

  const mepSchedule: MepZonePoints[] = zonesCovered.map((zone) => ({
    zone,
    ...DEFAULT_MEP_BY_ZONE[zone]
  }))

  const totalFurnitureCount = bomItems.reduce((acc, i) => acc + i.qty, 0)
  const totalMepPoints = mepSchedule.reduce(
    (acc, m) => acc + m.switches + m.outlets5Hole + m.outlets16A + m.lanPorts + m.waterColdHot + m.floorDrains,
    0
  )

  // 1. UTF-8 BOM CSV（Mac/Win Excel 直接打开中文不乱码）
  const bomCsvHeader = '序号,功能区,名称,类别,数量,宽(mm),深(mm),高(mm),定制模数核查\n'
  const bomCsvRows = bomItems
    .map((b) =>
      [b.index, b.zone, b.name, b.category, b.qty, b.widthMm, b.depthMm, b.heightMm, b.millworkAudit]
        .map(toCsvCell)
        .join(',')
    )
    .join('\n')
  const bomCsvPath = join(outDir, '全屋家具BOM清单.csv')
  writeFileSync(bomCsvPath, `\uFEFF${bomCsvHeader}${bomCsvRows}\n`, 'utf-8')

  const mepCsvHeader = '功能区,开关,五孔插座,16A大功率插座,网口Cat6A,冷热水点位,地漏,施工备注\n'
  const mepCsvRows = mepSchedule
    .map((m) =>
      [m.zone, m.switches, m.outlets5Hole, m.outlets16A, m.lanPorts, m.waterColdHot, m.floorDrains, m.notes]
        .map(toCsvCell)
        .join(',')
    )
    .join('\n')
  const mepCsvPath = join(outDir, '全屋水电点位表.csv')
  writeFileSync(mepCsvPath, `\uFEFF${mepCsvHeader}${mepCsvRows}\n`, 'utf-8')

  // 2. Markdown 汇报附表
  const mdLines = [
    `# ${projectTitle} · 全屋家具 BOM 与水电点位清单`,
    '',
    `- **覆盖功能区**：${zonesCovered.length} 个（${zonesCovered.join(' / ')}）`,
    `- **家具与定制件总数**：${totalFurnitureCount} 件`,
    `- **水电点位合计**：${totalMepPoints} 个点位`,
    '',
    '## 一、全屋家具与定制柜体 BOM 清单',
    '',
    '| 序号 | 功能区 | 名称 | 类别 | 数量 | 尺寸 (W×D×H mm) | 定制模数核查 |',
    '| :---: | :--- | :--- | :--- | :---: | :--- | :--- |',
    ...bomItems.map(
      (b) =>
        `| ${b.index} | ${b.zone} | ${b.name} | ${b.category} | ${b.qty} | ${b.widthMm}×${b.depthMm}×${b.heightMm} | ${b.millworkAudit} |`
    ),
    '',
    '## 二、分区域水电点位汇总表',
    '',
    '| 功能区 | 开关 | 五孔插座 | 16A 插座 | 网口 | 给水点 | 地漏 | 关键施工备注 |',
    '| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :--- |',
    ...mepSchedule.map(
      (m) =>
        `| ${m.zone} | ${m.switches} | ${m.outlets5Hole} | ${m.outlets16A} | ${m.lanPorts} | ${m.waterColdHot} | ${m.floorDrains} | ${m.notes} |`
    )
  ]
  const markdownPath = join(outDir, '全屋家具BOM与水电点位清单.md')
  writeFileSync(markdownPath, mdLines.join('\n'), 'utf-8')

  const jsonPath = join(outDir, 'bom_mep_summary.json')
  const result: BomMepExportResult = {
    projectTitle,
    totalFurnitureCount,
    totalMepPoints,
    zonesCovered,
    bomItems,
    mepSchedule,
    markdownPath,
    bomCsvPath,
    mepCsvPath,
    jsonPath
  }
  writeFileSync(jsonPath, JSON.stringify(result, null, 2), 'utf-8')
  return result
}
