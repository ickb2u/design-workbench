import { mkdirSync, mkdtempSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import ExcelJS from 'exceljs'
import type { ExcelQuoteExportRequest, ExcelQuoteExportResult } from '../../shared/bridgeApi'
import { SCENE_COORDINATES, type FloorplanSceneIR } from '../../shared/sceneContract'
import { generateHouseBomAndMep } from './bomMepGenerator'

function normalizeAreaM2(raw: unknown): number {
  if (raw === undefined || raw === null || raw === '') return 160
  const n = Number(raw)
  if (!Number.isFinite(n)) return 160
  return Math.max(25, Math.min(10000, n))
}

function safeFileName(raw: string): string {
  return (
    (raw || '全屋造价与BOM')
      .replace(/[^\w\u4e00-\u9fa5-]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 32) || '全屋造价与BOM'
  )
}

/**
 * 导出真正带 Excel 动态汇总公式（=SUM / =B*C）与样式的 4 工作表《全屋三档造价与12区BOM水电清单.xlsx》
 * 设计师在 Excel / WPS / Numbers 中修改套内面积（B4）或任意单价，三档总价自动实时重算！
 */
export async function exportExcelQuotationAndBom(
  request: ExcelQuoteExportRequest,
  projectDir: string
): Promise<ExcelQuoteExportResult> {
  const areaM2 = normalizeAreaM2(request.areaM2)
  const projectTitle = request.projectTitle?.trim() || '全屋空间设计方案'

  const wb = new ExcelJS.Workbook()
  wb.creator = '造境工作台 Design Workbench'
  wb.created = new Date()

  const headerFill: ExcelJS.Fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E222A' } }
  const brassFill: ExcelJS.Fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF5ECD9' } }
  const zebraFill: ExcelJS.Fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF8F9FA' } }
  const headerFont: Partial<ExcelJS.Font> = { bold: true, color: { argb: 'FFF4E3BC' }, size: 11 }
  const borderThin: Partial<ExcelJS.Borders> = {
    top: { style: 'thin', color: { argb: 'FFD9DDE3' } },
    bottom: { style: 'thin', color: { argb: 'FFD9DDE3' } },
    left: { style: 'thin', color: { argb: 'FFD9DDE3' } },
    right: { style: 'thin', color: { argb: 'FFD9DDE3' } }
  }

  // =========================================================================
  // Sheet 1: 三档造价总览（改 B4 套内面积自动重算三档总预算！）
  // =========================================================================
  const s1 = wb.addWorksheet('三档造价总览')
  s1.columns = [
    { width: 26 },
    { width: 16 },
    { width: 18 },
    { width: 18 },
    { width: 18 },
    { width: 40 }
  ]

  s1.mergeCells('A1:F1')
  s1.getCell('A1').value = `${projectTitle} · 全屋三档装修造价初估总表`
  s1.getCell('A1').font = { bold: true, size: 15, color: { argb: 'FF1A1D24' } }
  s1.getRow(1).height = 30

  s1.mergeCells('A2:F2')
  s1.getCell('A2').value = '提示：直接修改下方 B4 单元格「套内测算面积」，全表分项金额与三档总价将通过 Excel 公式自动实时重算。'
  s1.getCell('A2').font = { italic: true, size: 10, color: { argb: 'FF666E7A' } }

  s1.getCell('A4').value = '套内测算面积 (㎡)'
  s1.getCell('A4').font = { bold: true, size: 11 }
  s1.getCell('B4').value = areaM2
  s1.getCell('B4').font = { bold: true, size: 12, color: { argb: 'FF9E6B1E' } }
  s1.getCell('B4').fill = brassFill
  s1.getCell('B4').numFmt = '#,##0.0'
  s1.getCell('C4').value = '设计风格体系'
  s1.getCell('C4').font = { bold: true }
  s1.mergeCells('D4:F4')
  s1.getCell('D4').value = request.styleName || '意式港风 · 深木奢石'

  const s1Headers = ['工程大项', '测算基准', '经济轻装档 (元)', '意式轻奢档 (元·推荐)', '顶豪高定档 (元)', '核心工艺与主材配置说明']
  const hRow1 = s1.getRow(6)
  hRow1.values = s1Headers
  hRow1.height = 24
  hRow1.eachCell((cell) => {
    cell.fill = headerFill
    cell.font = headerFont
    cell.alignment = { vertical: 'middle', horizontal: 'center' }
    cell.border = borderThin
  })

  const tradePackages: Array<[string, string, number, number, number, string]> = [
    ['1. 基础拆改与水电隐蔽工程', '按套内面积', 480, 680, 950, '强弱电换线、给排水改造、防水闭水、找平与基础吊顶木工'],
    ['2. 地面铺贴与实木地板', '按套内面积', 320, 620, 1180, '经济: 强化/常规瓷砖 | 轻奢: 哑光石灰岩+暖橡人字拼 | 高定: 进口鱼骨拼+大板奢石'],
    ['3. 墙面涂装、木饰面与奢石背景', '按套内面积', 280, 760, 1450, '经济: 乳胶漆 | 轻奢: 烟熏直纹橡木护墙+微水泥+黑白根背景 | 高定: 对纹天然奢石+洞石'],
    ['4. 全屋定制柜体（衣柜/橱柜/餐边柜）', '按套内面积', 520, 880, 1380, '遵循 600mm 橱衣柜 & 400mm 餐边柜标准模数，轻奢起配肤感门板与茶玻背光展示柜'],
    ['5. 厨卫洁具、系统窗与五金门套', '按套内面积', 260, 420, 680, '悬挑智能马桶、无框淋浴房、极窄黑框玻璃移门与隐形门五金'],
    ['6. 灯光系统（无主灯/吊灯）与高定软装', '按套内面积', 340, 440, 560, '3000K 隐藏线性洗墙光槽、防眩射灯、餐厅雕塑吊灯、沙发餐桌床品窗帘']
  ]

  tradePackages.forEach(([name, basis, pEcon, pLux, pBespoke, note], idx) => {
    const rNum = 7 + idx
    const row = s1.getRow(rNum)
    row.height = 24
    row.getCell(1).value = name
    row.getCell(2).value = basis
    row.getCell(3).value = { formula: `$B$4*${pEcon}`, result: Math.round(areaM2 * pEcon) }
    row.getCell(4).value = { formula: `$B$4*${pLux}`, result: Math.round(areaM2 * pLux) }
    row.getCell(5).value = { formula: `$B$4*${pBespoke}`, result: Math.round(areaM2 * pBespoke) }
    row.getCell(6).value = note
    row.eachCell((cell, colNumber) => {
      cell.border = borderThin
      if (idx % 2 === 1) cell.fill = zebraFill
      if (colNumber >= 3 && colNumber <= 5) {
        cell.numFmt = '¥#,##0'
        cell.alignment = { horizontal: 'right', vertical: 'middle' }
      } else {
        cell.alignment = { vertical: 'middle', wrapText: true }
      }
    })
  })

  const totalRow = s1.getRow(13)
  totalRow.height = 28
  totalRow.getCell(1).value = '全屋预估总造价合计 (元)'
  totalRow.getCell(2).value = '自动公式汇总'
  totalRow.getCell(3).value = { formula: 'SUM(C7:C12)', result: Math.round(areaM2 * 2200) }
  totalRow.getCell(4).value = { formula: 'SUM(D7:D12)', result: Math.round(areaM2 * 3800) }
  totalRow.getCell(5).value = { formula: 'SUM(E7:E12)', result: Math.round(areaM2 * 6200) }
  totalRow.getCell(6).value = '含主材、基础硬装、定制柜体与主要软装灯具（不含土建加建与家电）'
  totalRow.eachCell((cell, colNumber) => {
    cell.fill = brassFill
    cell.font = { bold: true, size: 11, color: { argb: 'FF1E222A' } }
    cell.border = borderThin
    if (colNumber >= 3 && colNumber <= 5) {
      cell.numFmt = '¥#,##0'
      cell.alignment = { horizontal: 'right', vertical: 'middle' }
    }
  })

  const unitRow = s1.getRow(14)
  unitRow.height = 24
  unitRow.getCell(1).value = '折合每平米综合造价 (元/㎡)'
  unitRow.getCell(2).value = '总价 ÷ 套内面积'
  unitRow.getCell(3).value = { formula: 'IF($B$4>0,C13/$B$4,0)', result: 2200 }
  unitRow.getCell(4).value = { formula: 'IF($B$4>0,D13/$B$4,0)', result: 3800 }
  unitRow.getCell(5).value = { formula: 'IF($B$4>0,E13/$B$4,0)', result: 6200 }
  unitRow.getCell(6).value = ''
  unitRow.eachCell({ includeEmpty: true }, (cell, colNumber) => {
    cell.border = borderThin
    cell.font = { bold: true, color: { argb: 'FF6A5326' } }
    if (colNumber >= 3 && colNumber <= 5) {
      cell.numFmt = '¥#,##0"/㎡"'
      cell.alignment = { horizontal: 'right', vertical: 'middle' }
    }
  })

  // =========================================================================
  // Sheet 2: 分项主材参考单价明细（工程量动态联动 Sheet 1 $B$4，小计 =D*F）
  // =========================================================================
  const s2 = wb.addWorksheet('核心主材估算明细')
  s2.columns = [
    { width: 8 },
    { width: 16 },
    { width: 26 },
    { width: 12 },
    { width: 10 },
    { width: 14 },
    { width: 16 },
    { width: 30 }
  ]
  const s2Head = s2.getRow(1)
  s2Head.values = ['序号', '分类', '推荐主材 / 灯具名称', '预估工程量', '单位', '参考综合单价', '小计金额 (元)', '施工与选材备注']
  s2Head.height = 24
  s2Head.eachCell((c) => {
    c.fill = headerFill
    c.font = headerFont
    c.alignment = { horizontal: 'center', vertical: 'middle' }
    c.border = borderThin
  })

  const matRows: Array<{
    cat: string
    name: string
    qtyFormula: string
    qtyResult: number
    unit: string
    price: number
    note: string
  }> = [
    {
      cat: '石材与岩板',
      name: '哑光深灰石灰岩大板（客餐厨地面）',
      qtyFormula: "ROUND('三档造价总览'!$B$4*0.55,0)",
      qtyResult: Math.round(areaM2 * 0.55),
      unit: '㎡',
      price: 560,
      note: '含密缝铺贴与同色哑光美缝'
    },
    {
      cat: '木饰面与地板',
      name: '暖橡木 / 黑胡桃鱼骨拼地板（卧室/书房）',
      qtyFormula: "ROUND('三档造价总览'!$B$4*0.42,0)",
      qtyResult: Math.round(areaM2 * 0.42),
      unit: '㎡',
      price: 650,
      note: '含自流平基层找平与极窄收边条'
    },
    {
      cat: '石材与岩板',
      name: '黑白根天然奢石大理石（电视/壁炉主墙）',
      qtyFormula: "MAX(8,ROUND('三档造价总览'!$B$4*0.1,0))",
      qtyResult: Math.max(8, Math.round(areaM2 * 0.1)),
      unit: '㎡',
      price: 1680,
      note: '六面防护+金属干挂基层'
    },
    {
      cat: '木饰面与地板',
      name: '烟熏深灰直纹橡木护墙板与隐形门',
      qtyFormula: "MAX(18,ROUND('三档造价总览'!$B$4*0.25,0))",
      qtyResult: Math.max(18, Math.round(areaM2 * 0.25)),
      unit: '㎡',
      price: 680,
      note: '开放漆哑光质感，预留灯槽'
    },
    {
      cat: '墙面与微水泥',
      name: '暖米灰微水泥 / 蛋壳光艺术漆通刷',
      qtyFormula: "ROUND('三档造价总览'!$B$4*1.8,0)",
      qtyResult: Math.round(areaM2 * 1.8),
      unit: '㎡',
      price: 240,
      note: '顶墙通刷耐擦洗无接缝'
    },
    {
      cat: '定制柜体与门板',
      name: '肤感深灰烤漆橱柜 + 茶玻背光高柜',
      qtyFormula: "MAX(16,ROUND('三档造价总览'!$B$4*0.22,0))",
      qtyResult: Math.max(16, Math.round(areaM2 * 0.22)),
      unit: '㎡',
      price: 1420,
      note: '按投影面积计，含阻尼五金与层板灯'
    },
    {
      cat: '金属与玻璃',
      name: '超白长虹玻璃 / 极窄黑框联动移门',
      qtyFormula: "MAX(6,ROUND('三档造价总览'!$B$4*0.06,0))",
      qtyResult: Math.max(6, Math.round(areaM2 * 0.06)),
      unit: '㎡',
      price: 520,
      note: '地轨极简暗埋或吊轨无下轨'
    },
    {
      cat: '灯具与灯光',
      name: '全屋无主灯磁吸轨道 + 3000K 洗墙灯带',
      qtyFormula: "ROUND('三档造价总览'!$B$4*1,0)",
      qtyResult: Math.round(areaM2),
      unit: '㎡',
      price: 145,
      note: '含深防眩射灯、线性灯槽与调光电源'
    },
    {
      cat: '灯具与灯光',
      name: '客餐厅及主卧雕塑主吊灯/落地灯组合',
      qtyFormula: "MAX(1,ROUND('三档造价总览'!$B$4/160,0))",
      qtyResult: Math.max(1, Math.round(areaM2 / 160)),
      unit: '套',
      price: 18500,
      note: '分子玻璃球吊灯/双环灯/黄铜穹顶灯'
    }
  ]

  matRows.forEach(({ cat, name, qtyFormula, qtyResult, unit, price, note }, i) => {
    const r = s2.getRow(2 + i)
    r.height = 22
    r.getCell(1).value = i + 1
    r.getCell(2).value = cat
    r.getCell(3).value = name
    r.getCell(4).value = { formula: qtyFormula, result: qtyResult }
    r.getCell(5).value = unit
    r.getCell(6).value = price
    r.getCell(7).value = { formula: `D${2 + i}*F${2 + i}`, result: qtyResult * price }
    r.getCell(8).value = note
    r.eachCell((cell, col) => {
      cell.border = borderThin
      if (i % 2 === 1) cell.fill = zebraFill
      if (col === 6 || col === 7) {
        cell.numFmt = '¥#,##0'
        cell.alignment = { horizontal: 'right', vertical: 'middle' }
      } else if (col === 1 || col === 4 || col === 5) {
        cell.alignment = { horizontal: 'center', vertical: 'middle' }
      }
    })
  })

  const s2SumRow = s2.getRow(2 + matRows.length)
  s2SumRow.height = 26
  s2SumRow.getCell(1).value = '合计'
  s2SumRow.getCell(3).value = '核心主材与灯光分项汇总（修改 Sheet 1 B4 自动联动重算）'
  s2SumRow.getCell(7).value = {
    formula: `SUM(G2:G${1 + matRows.length})`,
    result: matRows.reduce((acc, m) => acc + m.qtyResult * m.price, 0)
  }
  s2SumRow.getCell(8).value = ''
  s2SumRow.eachCell({ includeEmpty: true }, (c, col) => {
    c.fill = brassFill
    c.font = { bold: true }
    c.border = borderThin
    if (col === 7) {
      c.numFmt = '¥#,##0'
      c.alignment = { horizontal: 'right', vertical: 'middle' }
    }
  })

  // =========================================================================
  // Sheet 3 & 4: 12 区家具 BOM 与全屋水电点位表
  // =========================================================================
  const defaultScene: FloorplanSceneIR = request.scene || {
    schemaVersion: 1,
    sceneId: 'default',
    revision: 1,
    coordinates: SCENE_COORDINATES,
    source: { assetId: 'default', calibrationRevision: 1 },
    level: { levelId: '1f', elevationMm: 0 },
    vertices: [],
    walls: [],
    openings: [],
    furnitureBoxes: [
      { furnitureId: 'f1', name: '玄关端景鞋柜', positionMm: [0, 0, 0], sizeMm: [1800, 400, 2400], orientationXyzw: [0, 0, 0, 1] },
      { furnitureId: 'f2', name: '会客厅L型模块沙发', positionMm: [0, 0, 0], sizeMm: [3400, 1050, 780], orientationXyzw: [0, 0, 0, 1] },
      { furnitureId: 'f3', name: '黑白根6人圆餐桌', positionMm: [0, 0, 0], sizeMm: [1500, 1500, 750], orientationXyzw: [0, 0, 0, 1] },
      { furnitureId: 'f4', name: '餐厅通顶水吧餐边柜', positionMm: [0, 0, 0], sizeMm: [2800, 420, 2600], orientationXyzw: [0, 0, 0, 1] },
      { furnitureId: 'f5', name: '现代U型哑光橱柜', positionMm: [0, 0, 0], sizeMm: [3600, 600, 2400], orientationXyzw: [0, 0, 0, 1] },
      { furnitureId: 'f6', name: '主卧软包大床', positionMm: [0, 0, 0], sizeMm: [2000, 2200, 1050], orientationXyzw: [0, 0, 0, 1] },
      { furnitureId: 'f7', name: '主卧茶玻背光通顶衣柜', positionMm: [0, 0, 0], sizeMm: [3200, 600, 2600], orientationXyzw: [0, 0, 0, 1] },
      { furnitureId: 'f8', name: '书房定制悬浮书桌与书柜', positionMm: [0, 0, 0], sizeMm: [2400, 600, 2400], orientationXyzw: [0, 0, 0, 1] },
      { furnitureId: 'f9', name: '主卫双悬挑石材台盆', positionMm: [0, 0, 0], sizeMm: [1800, 550, 820], orientationXyzw: [0, 0, 0, 1] }
    ],
    cameras: []
  }
  const bomOutTmp = mkdtempSync(join(tmpdir(), 'dw-bom-cache-'))
  let bomData: ReturnType<typeof generateHouseBomAndMep>
  try {
    bomData = generateHouseBomAndMep(defaultScene, bomOutTmp, projectTitle)
  } finally {
    rmSync(bomOutTmp, { recursive: true, force: true })
  }

  const s3 = wb.addWorksheet('12区家具BOM清单')
  s3.columns = [
    { width: 8 },
    { width: 12 },
    { width: 26 },
    { width: 14 },
    { width: 8 },
    { width: 12 },
    { width: 12 },
    { width: 12 },
    { width: 32 }
  ]
  const s3Head = s3.getRow(1)
  s3Head.values = ['序号', '功能区', '家具/柜体名称', '类别', '数量', '宽(mm)', '深(mm)', '高(mm)', '定制柜模数进深校核']
  s3Head.height = 24
  s3Head.eachCell((c) => {
    c.fill = headerFill
    c.font = headerFont
    c.alignment = { horizontal: 'center', vertical: 'middle' }
    c.border = borderThin
  })
  bomData.bomItems.forEach((b, i) => {
    const r = s3.getRow(2 + i)
    r.values = [b.index, b.zone, b.name, b.category, b.qty, b.widthMm, b.depthMm, b.heightMm, b.millworkAudit]
    r.eachCell((c) => {
      c.border = borderThin
      if (i % 2 === 1) c.fill = zebraFill
    })
  })

  const s4 = wb.addWorksheet('全屋水电点位表')
  s4.columns = [
    { width: 14 },
    { width: 12 },
    { width: 12 },
    { width: 12 },
    { width: 12 },
    { width: 12 },
    { width: 10 },
    { width: 46 }
  ]
  const s4Head = s4.getRow(1)
  s4Head.values = ['功能区', '开关位', '五孔插座', '16A专线', 'Cat6A网口', '冷热给水', '地漏数', '强弱电及给排水施工要点']
  s4Head.height = 24
  s4Head.eachCell((c) => {
    c.fill = headerFill
    c.font = headerFont
    c.alignment = { horizontal: 'center', vertical: 'middle' }
    c.border = borderThin
  })
  bomData.mepSchedule.forEach((m, i) => {
    const r = s4.getRow(2 + i)
    r.values = [m.zone, m.switches, m.outlets5Hole, m.outlets16A, m.lanPorts, m.waterColdHot, m.floorDrains, m.notes]
    r.eachCell((c, col) => {
      c.border = borderThin
      if (i % 2 === 1) c.fill = zebraFill
      if (col >= 2 && col <= 7) c.alignment = { horizontal: 'center' }
    })
  })
  const mEnd = 1 + bomData.mepSchedule.length
  const s4Total = s4.getRow(mEnd + 1)
  s4Total.values = [
    '点位合计',
    { formula: `SUM(B2:B${mEnd})`, result: bomData.mepSchedule.reduce((a, b) => a + b.switches, 0) },
    { formula: `SUM(C2:C${mEnd})`, result: bomData.mepSchedule.reduce((a, b) => a + b.outlets5Hole, 0) },
    { formula: `SUM(D2:D${mEnd})`, result: bomData.mepSchedule.reduce((a, b) => a + b.outlets16A, 0) },
    { formula: `SUM(E2:E${mEnd})`, result: bomData.mepSchedule.reduce((a, b) => a + b.lanPorts, 0) },
    { formula: `SUM(F2:F${mEnd})`, result: bomData.mepSchedule.reduce((a, b) => a + b.waterColdHot, 0) },
    { formula: `SUM(G2:G${mEnd})`, result: bomData.mepSchedule.reduce((a, b) => a + b.floorDrains, 0) },
    '以上点位支持开工水电交底直接对照核验'
  ]
  s4Total.eachCell((c) => {
    c.fill = brassFill
    c.font = { bold: true }
    c.border = borderThin
  })

  const outDir = join(projectDir, 'presentations')
  mkdirSync(outDir, { recursive: true })
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)
  const rand = Math.random().toString(36).slice(2, 6).padEnd(4, '0')
  const xlsxPath = join(outDir, `${safeFileName(projectTitle)}_三档造价与BOM清单_${stamp}_${rand}.xlsx`)
  await wb.xlsx.writeFile(xlsxPath)

  return {
    xlsxPath,
    bytes: statSync(xlsxPath).size,
    areaM2,
    totalsCny: {
      economic: Math.round(areaM2 * 2200),
      luxury: Math.round(areaM2 * 3800),
      bespoke: Math.round(areaM2 * 6200)
    },
    sheetNames: wb.worksheets.map((w) => w.name)
  }
}
