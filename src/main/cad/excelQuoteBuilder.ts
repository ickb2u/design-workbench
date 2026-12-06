import { mkdirSync, mkdtempSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import ExcelJS from 'exceljs'
import type { ExcelQuoteExportRequest, ExcelQuoteExportResult } from '../../shared/bridgeApi'
import { SCENE_COORDINATES, type FloorplanSceneIR } from '../../shared/sceneContract'
import type { DesignBriefIR } from '../../shared/sop/designerSopTypes'
import type { BudgetTradeoffItem } from '../../shared/sop/studioToolkitTypes'
import {
  buildExportStamp,
  normalizeAreaM2 as normalizeSharedAreaM2,
  resolveBrandContext,
  safeFileName
} from '../presentation/sharedExportKit'
import { generateHouseBomAndMep } from './bomMepGenerator'

const SHEET1_AREA_REF = "'三档造价总览'!$B$4"

type MepCounts = [number, number, number, number, number, number]
interface ExtraMepRow {
  zone: string; switches: number; outlets5Hole: number; outlets16A: number
  lanPorts: number; waterColdHot: number; floorDrains: number; notes: string
}
interface MaterialProcurementItem {
  room: string; part: string; name: string; brandTier: string; modelColor: string; spec: string
  netQty: number; netQtyFormula: string; lossRate: number; unitPrice: number; supplier: string; leadDays: number
}
interface HardwareLockItem {
  category: string; name: string; brandSeries: string; materialFinish: string
  unit: string; qty: number; qtyFormula?: string; unitPrice: number; inspectionRule: string
}

const solidFill = (argb: string): ExcelJS.Fill => ({ type: 'pattern', pattern: 'solid', fgColor: { argb } })
const ALIGN_CENTER: Partial<ExcelJS.Alignment> = { horizontal: 'center', vertical: 'middle' }
const ALIGN_RIGHT: Partial<ExcelJS.Alignment> = { horizontal: 'right', vertical: 'middle' }
const ALIGN_WRAP: Partial<ExcelJS.Alignment> = { vertical: 'middle', wrapText: true }

const PALETTE = {
  header: solidFill('FF1E222A'),
  brass: solidFill('FFF5ECD9'),
  zebra: solidFill('FFF8F9FA'),
  alert: solidFill('FFFDECEC'),
  softGreen: solidFill('FFEDF7F0'),
  brandSub: solidFill('FFFAF6EE'),
  headerFont: { bold: true, color: { argb: 'FFF4E3BC' }, size: 11 } as Partial<ExcelJS.Font>,
  darkBold: { bold: true, color: { argb: 'FF1E222A' } } as Partial<ExcelJS.Font>,
  borderThin: {
    top: { style: 'thin', color: { argb: 'FFD9DDE3' } },
    bottom: { style: 'thin', color: { argb: 'FFD9DDE3' } },
    left: { style: 'thin', color: { argb: 'FFD9DDE3' } },
    right: { style: 'thin', color: { argb: 'FFD9DDE3' } }
  } as Partial<ExcelJS.Borders>
}

type ColFmt = 'cny' | 'cnyM2' | 'signed' | 'qty' | 'pct' | 'center' | 'wrap'
interface CellStyleOpts {
  fill?: ExcelJS.Fill; font?: Partial<ExcelJS.Font>; border?: Partial<ExcelJS.Borders>
  align?: Partial<ExcelJS.Alignment>; numFmt?: string
}

function styleCell(cell: ExcelJS.Cell, opts: CellStyleOpts): void {
  if (opts.fill) cell.fill = opts.fill
  if (opts.font) cell.font = opts.font
  if (opts.border) cell.border = opts.border
  if (opts.align) cell.alignment = opts.align
  if (opts.numFmt) cell.numFmt = opts.numFmt
}

function applyColFmt(cell: ExcelJS.Cell, fmt?: ColFmt, signedVal?: number): void {
  if (fmt === 'cny') styleCell(cell, { numFmt: '¥#,##0', align: ALIGN_RIGHT })
  else if (fmt === 'cnyM2') styleCell(cell, { numFmt: '¥#,##0"/㎡"', align: ALIGN_RIGHT })
  else if (fmt === 'signed')
    styleCell(cell, { numFmt: '+¥#,##0;-¥#,##0;¥0', font: { bold: true, color: { argb: (signedVal ?? 0) <= 0 ? 'FF1F6B3B' : 'FFB42318' } }, align: ALIGN_RIGHT })
  else if (fmt === 'qty') styleCell(cell, { numFmt: '#,##0.0', align: ALIGN_RIGHT })
  else if (fmt === 'pct') styleCell(cell, { numFmt: '0.0%', align: ALIGN_RIGHT })
  else if (fmt === 'center') cell.alignment = ALIGN_CENTER
  else if (fmt === 'wrap') cell.alignment = ALIGN_WRAP
}

function writeBanner(ws: ExcelJS.Worksheet, range: string, text: string, opts: CellStyleOpts & { height?: number }): void {
  ws.mergeCells(range)
  const cell = ws.getCell(range.split(':')[0])
  cell.value = text
  styleCell(cell, opts)
  if (opts.height) ws.getRow(Number(cell.row)).height = opts.height
}

function writeHeaderRow(
  ws: ExcelJS.Worksheet,
  rowNum: number,
  headers: string[],
  opts?: { height?: number; fill?: ExcelJS.Fill; font?: Partial<ExcelJS.Font>; wrapText?: boolean }
): void {
  const row = ws.getRow(rowNum)
  row.values = headers
  row.height = opts?.height ?? 24
  const align: Partial<ExcelJS.Alignment> = opts?.wrapText ? { ...ALIGN_CENTER, wrapText: true } : ALIGN_CENTER
  row.eachCell((cell) => styleCell(cell, { fill: opts?.fill ?? PALETTE.header, font: opts?.font ?? PALETTE.headerFont, align, border: PALETTE.borderThin }))
}

function writeDataRows<T>(
  ws: ExcelJS.Worksheet,
  startRow: number,
  items: T[],
  height: number | undefined,
  buildValues: (item: T, idx: number, rowNum: number) => ExcelJS.CellValue[],
  opts?: {
    colFmts?: Record<number, ColFmt>
    defaultFmt?: ColFmt
    signedVal?: (item: T) => number
    rowFill?: (item: T, idx: number) => ExcelJS.Fill | undefined
  }
): void {
  items.forEach((item, idx) => {
    const rNum = startRow + idx
    const row = ws.getRow(rNum)
    if (height) row.height = height
    buildValues(item, idx, rNum).forEach((v, ci) => { row.getCell(ci + 1).value = v })
    const customFill = opts?.rowFill?.(item, idx)
    row.eachCell((cell, col) => {
      cell.border = PALETTE.borderThin
      if (customFill) cell.fill = customFill
      else if (idx % 2 === 1) cell.fill = PALETTE.zebra
      const fmt = opts?.colFmts?.[col] ?? opts?.defaultFmt
      applyColFmt(cell, fmt, fmt === 'signed' ? opts?.signedVal?.(item) : undefined)
    })
  })
}

function writeSumRow(
  ws: ExcelJS.Worksheet,
  rowNum: number,
  height: number,
  cells: Record<number, ExcelJS.CellValue>,
  opts?: {
    fill?: ExcelJS.Fill | null
    font?: Partial<ExcelJS.Font>
    merge?: string
    colFmts?: Record<number, ColFmt>
    defaultFmt?: ColFmt
    signedVal?: number
  }
): void {
  const row = ws.getRow(rowNum)
  row.height = height
  if (opts?.merge) ws.mergeCells(opts.merge)
  for (const [colStr, val] of Object.entries(cells)) row.getCell(Number(colStr)).value = val
  row.eachCell({ includeEmpty: true }, (cell, col) => {
    styleCell(cell, {
      fill: opts?.fill === null ? undefined : (opts?.fill ?? PALETTE.brass),
      font: opts?.font ?? PALETTE.darkBold,
      border: PALETTE.borderThin
    })
    const fmt = opts?.colFmts?.[col] ?? opts?.defaultFmt
    applyColFmt(cell, fmt, fmt === 'signed' ? opts?.signedVal : undefined)
  })
}

const normalizeArea = (raw: unknown): number => normalizeSharedAreaM2(raw === null || raw === '' ? undefined : raw, 160)

function buildBriefMepRows(brief?: DesignBriefIR): ExtraMepRow[] {
  if (!brief) return []
  const eq = (brief.equipmentList || []).join(' ')
  const req = `${(brief.mustHaves || []).join(' ')} ${(brief.redlines || []).join(' ')} ${brief.stylePalette?.lightingNote || ''}`
  const rows: ExtraMepRow[] = []
  const push = (zone: string, [switches, outlets5Hole, outlets16A, lanPorts, waterColdHot, floorDrains]: MepCounts, notes: string) =>
    rows.push({ zone, switches, outlets5Hole, outlets16A, lanPorts, waterColdHot, floorDrains, notes })

  if (/中央空调/.test(eq)) push('专项·中央空调', [1, 0, 1, 0, 0, 1], '中央空调专用回路（4-6mm² 独立空开）+ 冷凝水重力排水防返味')
  if (/地暖/.test(eq)) push('专项·全屋地暖', [4, 1, 1, 0, 2, 0], '地暖分水器预留（避开衣柜/钢琴区）+ 采暖壁挂炉 16A 专线与各区温控底盒')
  if (/厨房(?:专用)?空调/.test(eq) || /厨房(?:专用)?空调/.test(req))
    push('专项·厨房空调', [1, 0, 1, 0, 0, 0], '厨房空调 16A 专插 + 防油烟吊顶检修口与冷媒管穿墙预埋')
  if (/烤箱|蒸箱|洗碗机/.test(eq)) {
    const matched = ['蒸箱', '烤箱', '洗碗机'].filter((k) => eq.includes(k))
    const hasDw = matched.includes('洗碗机') ? 1 : 0
    push('专项·嵌装厨电', [0, 1, Math.max(2, matched.length), 0, hasDw, hasDw], `${matched.join('/') || '蒸箱/烤箱/洗碗机'}独立 16A 回路（每台 4mm² 专线，插座置邻柜严禁被机器顶住）`)
  }
  if (/净水机|垃圾处理器/.test(eq)) push('专项·厨下设备', [1, 2, 0, 0, 2, 0], '净水机+垃圾处理器厨下双五孔（配防溅盒与台面空气开关预留孔）')
  if (/调光|智能开关/.test(eq) || /调光/.test(req)) push('专项·智能调光', [6, 0, 0, 1, 0, 0], '智能多回路调光开关全屋预留零火线 + 线性灯带恒压驱动检修位')
  if (/镜前|灯带|射灯/.test(req)) push('专项·卫浴镜前', [2, 2, 0, 0, 0, 0], '卫浴镜前灯带专用线（避开顶射灯红线，选用 Ra≥95 4000K 防雾柔光灯带）')
  if (/酒柜|藏酒/.test(req)) push('专项·大酒柜', [1, 1, 1, 0, 0, 0], '大酒柜恒温专插（接入冰箱不断电回路）+ 柜内无眩光层板灯带电源')
  if (/钢琴/.test(req)) push('专项·钢琴区', [1, 2, 0, 0, 0, 0], '钢琴区防潮专插（配地插/低位五孔防潮管电源，远离空调风口与地暖集水器）')
  return rows
}

function buildMaterialProcurementRows(areaM2: number, styleName: string, brief?: DesignBriefIR): MaterialProcurementItem[] {
  const isFr = /法式|奶油/.test(styleName)
  const paletteLabel = brief?.stylePalette?.colors?.length ? brief.stylePalette.colors.slice(0, 3).join('/') : isFr ? '奶白/深蓝/浅灰' : '暖灰/深木/哑黑'
  const s = areaM2 / 160
  const A = SHEET1_AREA_REF
  const r1 = (v: number) => Math.round(v * 10) / 10
  const cs = (lo: number, hi: number) => Math.min(hi, Math.max(lo, s))

  const specs: Array<[string, string, string, string, string, string, number, string, number, number, string, number]> = [
    ['客餐厅/卧室', '地面铺装', isFr ? '轻法式暖橡人字拼实木复合地板' : '宽幅哑光烟熏橡木实木复合地板', '必美 / 书香门第（中高端）', isFr ? 'FR-204 奶橡暖白' : 'IT-308 烟熏灰橡', '910×125×15mm', Math.max(25, Math.round(areaM2 * 0.56)), `MAX(25,ROUND(${A}*0.56,0))`, 0.1, 460, '品牌直营展厅（含地暖胶粘）', 20],
    ['封闭中厨', '墙面与地面', '哑光柔抛防油污大规格厨砖', '简一 / 马可波罗高端线', 'MY-8012 柔雾米灰', '750×1500×9mm', Math.max(18, Math.round(32 * s)), `MAX(18,ROUND(${A}*32/160,0))`, 0.08, 285, '本地建材总代', 12],
    ['客餐厅/走道', '墙面造型', isFr ? '奶白轻法式高密度石膏线与护墙板' : '烟熏直纹橡木护墙板与极窄金属收边', '欧派克 / 本地高定木作厂', isFr ? 'RAL9001 蛋壳奶白' : 'DW-19 深木哑光', '定制模数 / 厚18mm', Math.max(16, Math.round(28 * s)), `MAX(16,ROUND(${A}*28/160,0))`, 0.06, 540, '全屋高定木作协作厂', 35],
    ['全屋墙顶', '墙面涂装', `环保耐擦洗蛋壳光艺术乳胶漆（${paletteLabel}）`, '芬琳 / 佐敦 / 宣伟进口线', isFr ? 'F497 暖白 + S4030 深蓝跳色' : 'J-1024 暖石灰', '5L/桶（约涂刷35㎡两遍）', Math.max(120, Math.round(areaM2 * 2.1)), `MAX(120,ROUND(${A}*2.1,0))`, 0.05, 78, '进口漆授权门店（现场调色留样）', 7],
    ['封闭中厨', '门洞隔断', '封闭中厨极窄金属超白玻璃联动密封移门', '皇派 / 派雅 / 极简系统门', '哑光炭黑 / 8mm超白钢化', '非标定制（含静音防油烟毛条）', Math.max(4.5, r1(5.4 * cs(0.85, 1.4))), `MAX(4.5,ROUND(5.4*MIN(1.4,MAX(0.85,${A}/160)),1))`, 0.05, 1380, '系统门窗定制商', 30],
    ['双卫生间', '干湿分离', '干湿分离极简无框夹胶玻璃淋浴屏（双卫）', '玫瑰岛 / 朗斯（高端线）', '拉丝枪灰/黄铜 + 超白防爆膜', '10mm钢化夹胶玻璃', Math.max(4, r1(6.8 * cs(0.9, 1.3))), `MAX(4,ROUND(6.8*MIN(1.3,MAX(0.9,${A}/160)),1))`, 0.05, 1260, '卫浴定制门店（贴砖后复尺）', 22],
    ['餐厅公区', '高定展示柜', '恒温大酒柜 + 封闭防尘收藏品展示高柜', '本土高定全屋定制（ENF级）', isFr ? '肤感奶白+牛仔蓝内衬+超白玻璃' : '深烟熏橡木+茶玻背光', '进深400-450mm通顶投影', Math.max(6, r1(9.5 * s)), `MAX(6,ROUND(${A}*9.5/160,1))`, 0.05, 1680, '全屋高定工厂（含层板灯槽）', 42],
    ['主卧衣帽间', '定制收纳', '步入式衣帽间多隔断精细分区高定衣柜', '爱格板/克诺斯邦 ENF 级高定', 'W1000 至尊白 + 浅亚麻纹柜体', '标准600mm进深投影', Math.max(10, r1(16.5 * s)), `MAX(10,ROUND(${A}*16.5/160,1))`, 0.05, 1320, '全屋高定工厂（含抽屉隔断）', 40],
    ['入户玄关', '定制鞋柜', '入户大容量鞋柜（20+双鞋/长筒靴/小物台）', '爱格板/烤漆混油 ENF 级', isFr ? '奶白吸塑线框门板' : '哑光深灰肤感门板', '进深380-400mm通顶投影', Math.max(4, r1(5.6 * s)), `MAX(4,ROUND(${A}*5.6/160,1))`, 0.05, 1280, '全屋高定工厂', 35],
    ['封闭中厨', '台面与橱柜', '零渗透耐磨岩板台面 + 防潮防油烟中厨橱柜', '拉米娜岩板 + ENF多层防潮柜体', '雪花白哑面岩板（厚20mm）', '延米（含地柜+吊柜+台面）', Math.max(4.5, r1(6.2 * cs(0.85, 1.4))), `MAX(4.5,ROUND(6.2*MIN(1.4,MAX(0.85,${A}/160)),1))`, 0.06, 3650, '整体橱柜专业定制商', 38],
    ['双卫/全屋', '照明系统', '卫浴镜前防雾高显指灯带 + 全屋调光线性照明', '西顿 / 企一 / 雷特驱动', 'Ra≥95 3000K/4000K 无频闪', '延米（含铝槽与调光电源）', Math.max(18, Math.round(34 * s)), `MAX(18,ROUND(${A}*34/160,0))`, 0.1, 185, '专业灯光设计渠道', 14],
    ['双卫/阳台', '防滑瓷砖', '双暗卫提亮柔光防滑砖 + 阳台花区耐磨砖', '诺贝尔 / 东鹏高端柔光系列', '暖白浅灰微哑防滑（R10级）', '600×1200mm 密缝铺贴', Math.max(24, Math.round(42 * s)), `MAX(24,ROUND(${A}*42/160,0))`, 0.08, 230, '本地建材总代', 10]
  ]
  return specs.map(([room, part, name, brandTier, modelColor, spec, netQty, netQtyFormula, lossRate, unitPrice, supplier, leadDays]) => ({
    room, part, name, brandTier, modelColor, spec, netQty, netQtyFormula, lossRate, unitPrice, supplier, leadDays
  }))
}

function buildHardwareLockRows(areaM2: number): HardwareLockItem[] {
  const factor = Math.max(0.75, Math.min(2.2, areaM2 / 160))
  const scaled = (base: number, minVal: number) => ({
    qty: Math.max(minVal, Math.round(base * factor)),
    qtyFormula: `MAX(${minVal},ROUND(${base}*MAX(0.75,MIN(2.2,${SHEET1_AREA_REF}/160)),0))`
  })
  const specs: Array<[string, string, string, string, string, number | [number, number], number, string]> = [
    ['柜体基础五金', '全屋定制柜门阻尼快装铰链（含底座装饰盖）', '百隆 Blum CLIP top BLUMOTION / 海蒂诗 Sensys', '冷轧钢镀镍（内置液压阻尼，开合≥20万次）', '个', [120, 64], 38, '核验钢印防伪码与原厂包装，严禁国产贴牌替代；潮湿区须配304不锈钢款'],
    ['柜体功能五金', '全拉出托底静音阻尼抽屉滑轨（厨柜/衣帽间）', '百隆 Blum TANDEM / 海蒂诗 Quadro V6', '镀锌高强钢（承重30-40kg，同步顺滑）', '副', [26, 14], 165, '抽拉无侧摆晃动，须带百隆/海蒂诗原厂刻字；严禁替换为普通三节滚珠轨'],
    ['室内门五金', '极简分体磁吸静音木门锁（卧室/书房/双卫）', '顶固 / 汇泰龙 / 雅洁 静音磁吸系列', '锌合金/纯铜精铸 · 哑光黑/拉丝黄铜电镀', '套', [6, 4], 320, '核验磁吸舌无声回弹与锁体防撞缓冲胶条，卫浴款须支持外部应急解锁'],
    ['室内门五金', '304不锈钢三维可调隐藏合页 / 加厚轴承合页', '海福乐 Hafele / 汇泰龙 304加厚系列', 'SUS304 实心不锈钢（厚≥3.0mm，双轴承）', '副', [18, 12], 95, '每扇实木复合门标配3片，现场用磁铁与药水抽检真304材质防锈下垂'],
    ['室内门五金', '地埋隐形强磁门吸（防踢脚防撞定位）', '顶固 / 坚朗 强磁隐形系列', '304不锈钢拉丝 / 哑光烤漆', '个', [6, 4], 68, '与地板/瓷砖齐平暗埋不绊脚，强磁吸合稳固无金属撞击异响'],
    ['给排水五金', '深水封防臭304不锈钢地漏（双暗卫/厨房/阳台）', '潜水艇 Submarine T型磁吸+深水封系列', '全精铜/SUS304加厚拉丝（配防虫滤网）', '个', [7, 5], 148, '淋浴区用大排量长条/重力芯、干区与洗衣机用专配防返水芯，严禁塑料杂牌芯'],
    ['水路安全五金', '全铜加厚陶瓷阀芯角阀 + 304不锈钢防爆编织管', '潜水艇 / 科勒 / 摩恩 全铜加厚款', 'HPb59国标黄铜一体铸造 + 食品级EPDM内管', '套', [18, 12], 85, '冷水蓝标/热水红标清晰，核验阀体克重与全铜螺纹，严禁锌合金易断阀'],
    ['厨房核心五金', '双出水抽拉式防溅冷热厨房水龙头（含重力球）', '汉斯格雅 / 高仪 / 摩恩 抽拉系列', '全铜主体 · PVD拉丝枪灰/镀铬 + 进口陶瓷阀芯', '套', 1, 1680, '核验原厂质保编码、抽拉回弹顺畅无卡滞、花洒/柱状双水花切换清脆无滴漏'],
    ['定制门板五金', '极简铝镁合金拉手 / 进口强力按压反弹器', '百隆 TIP-ON 反弹器 + 高定氧化拉丝拉手', '实心氧化铝镁合金 / 黄铜拉丝（防指纹工艺）', '件', [42, 24], 45, '同一空间色差零容忍，按压反弹器需预留标准3mm门缝并现场逐扇调试'],
    ['卫浴功能五金', '双卫全铜PVD电镀挂件套装（毛巾杆/纸巾盒/挂钩）', '汉斯格雅 / 科勒 / 恒洁 全铜系列', 'H59实心精铜 · 多层PVD耐腐蚀拉丝工艺', '套', 2, 760, '膨胀螺丝打孔避开水管走线图，核验实心铜底座防潮不氧化起泡']
  ]
  return specs.map(([category, name, brandSeries, materialFinish, unit, qtySpec, unitPrice, inspectionRule]) => ({
    category, name, brandSeries, materialFinish, unit,
    ...(Array.isArray(qtySpec) ? scaled(qtySpec[0], qtySpec[1]) : { qty: qtySpec }),
    unitPrice, inspectionRule
  }))
}

const DEFAULT_FURNITURE_BOXES: Array<[string, string, [number, number, number]]> = [
  ['f1', '玄关端景鞋柜', [1800, 400, 2400]], ['f2', '会客厅L型模块沙发', [3400, 1050, 780]],
  ['f3', '黑白根6人圆餐桌', [1500, 1500, 750]], ['f4', '餐厅通顶水吧餐边柜', [2800, 420, 2600]],
  ['f5', '现代U型哑光橱柜', [3600, 600, 2400]], ['f6', '主卧软包大床', [2000, 2200, 1050]],
  ['f7', '主卧茶玻背光通顶衣柜', [3200, 600, 2600]], ['f8', '书房定制悬浮书桌与书柜', [2400, 600, 2400]],
  ['f9', '主卫双悬挑石材台盆', [1800, 550, 820]]
]

const TRADE_PACKAGES: Array<[string, string, number, number, number, string]> = [
  ['1. 基础拆改与水电隐蔽工程', '按套内面积', 480, 680, 950, '强弱电换线、给排水改造、防水闭水、找平与基础吊顶木工'],
  ['2. 地面铺贴与实木地板', '按套内面积', 320, 620, 1180, '经济: 强化/常规瓷砖 | 轻奢: 哑光石灰岩+暖橡人字拼 | 高定: 进口鱼骨拼+大板奢石'],
  ['3. 墙面涂装、木饰面与奢石背景', '按套内面积', 280, 760, 1450, '经济: 乳胶漆 | 轻奢: 烟熏直纹橡木护墙+微水泥+黑白根背景 | 高定: 对纹天然奢石+洞石'],
  ['4. 全屋定制柜体（衣柜/橱柜/餐边柜）', '按套内面积', 520, 880, 1380, '遵循 600mm 橱衣柜 & 400mm 餐边柜标准模数，轻奢起配肤感门板与茶玻背光展示柜'],
  ['5. 厨卫洁具、系统窗与五金门套', '按套内面积', 260, 420, 680, '悬挑智能马桶、无框淋浴房、极窄黑框玻璃移门与隐形门五金'],
  ['6. 灯光系统（无主灯/吊灯）与高定软装', '按套内面积', 340, 440, 560, '3000K 隐藏线性洗墙光槽、防眩射灯、餐厅雕塑吊灯、沙发餐桌床品窗帘']
]

/**
 * 导出真正带 Excel 动态汇总公式（=SUM / =B*C / =ROUND / 跨表三件套互校）与样式的 6 工作表
 * 《全屋三档造价、主材交期与单列防替换五金清单.xlsx》
 */
export async function exportExcelQuotationAndBom(
  request: ExcelQuoteExportRequest,
  projectDir: string
): Promise<ExcelQuoteExportResult> {
  const brief = (request as ExcelQuoteExportRequest & { brief?: DesignBriefIR }).brief
  const areaM2 = normalizeArea(request.areaM2)
  const projectTitle = request.projectTitle?.trim() || '全屋空间设计方案'
  const resolvedStyleName = request.styleName || brief?.stylePalette.styleName || '意式港风 · 深木奢石'
  const brand = resolveBrandContext(request.brandProfile)
  const contactStr = [brand.contactPhone ? `电话：${brand.contactPhone}` : '', brand.wechatId ? `微信：${brand.wechatId}` : ''].filter(Boolean).join(' ｜ ')
  const brandBannerText = [`设计机构：${brand.studioName}`, brand.leadDesigner ? `主案设计师：${brand.leadDesigner}` : '', contactStr].filter(Boolean).join('  ｜  ')

  const wb = new ExcelJS.Workbook()
  wb.creator = brand.studioName
  wb.created = new Date()
  const addSheet = (name: string, widths: number[]): ExcelJS.Worksheet => {
    const ws = wb.addWorksheet(name)
    ws.headerFooter = { oddHeader: `&L${brand.studioName}&R${projectTitle}`, oddFooter: `&L${brandBannerText}&R第 &P 页 / 共 &N 页` }
    ws.columns = widths.map((width) => ({ width }))
    return ws
  }

  // Sheet 1: 三档造价总览（改 B4 套内面积自动重算三档总预算）
  const s1 = addSheet('三档造价总览', [26, 16, 18, 18, 18, 40])
  writeBanner(s1, 'A1:F1', `${brand.studioName} · ${projectTitle} · 全屋三档装修造价初估总表`, { font: { bold: true, size: 15, color: { argb: 'FF1A1D24' } }, height: 30 })
  writeBanner(s1, 'A2:F2', '提示：直接修改下方 B4 单元格「套内测算面积」，全表分项金额与三档总价将通过 Excel 公式自动实时重算。', { font: { italic: true, size: 10, color: { argb: 'FF666E7A' } } })
  writeBanner(s1, 'A3:F3', brandBannerText, { font: { bold: true, size: 10, color: { argb: 'FF7A561E' } }, fill: PALETTE.brandSub, align: { vertical: 'middle', horizontal: 'left' }, height: 20 })

  s1.getCell('A4').value = '套内测算面积 (㎡)'
  styleCell(s1.getCell('A4'), { font: { bold: true, size: 11 } })
  s1.getCell('B4').value = areaM2
  styleCell(s1.getCell('B4'), { font: { bold: true, size: 12, color: { argb: 'FF9E6B1E' } }, fill: PALETTE.brass, numFmt: '#,##0.0' })
  s1.getCell('C4').value = '设计风格体系'
  styleCell(s1.getCell('C4'), { font: { bold: true } })
  s1.mergeCells('D4:F4')
  s1.getCell('D4').value = resolvedStyleName

  writeHeaderRow(s1, 6, ['工程大项', '测算基准', '经济轻装档 (元)', '意式轻奢档 (元·推荐)', '顶豪高定档 (元)', '核心工艺与主材配置说明'])
  writeDataRows(s1, 7, TRADE_PACKAGES, 24, ([name, basis, pE, pL, pB, note]) => [
    name, basis,
    { formula: `$B$4*${pE}`, result: Math.round(areaM2 * pE) },
    { formula: `$B$4*${pL}`, result: Math.round(areaM2 * pL) },
    { formula: `$B$4*${pB}`, result: Math.round(areaM2 * pB) },
    note
  ], { colFmts: { 3: 'cny', 4: 'cny', 5: 'cny' }, defaultFmt: 'wrap' })

  writeSumRow(s1, 13, 28, {
    1: '全屋预估总造价合计 (元)', 2: '自动公式汇总',
    3: { formula: 'SUM(C7:C12)', result: Math.round(areaM2 * 2200) },
    4: { formula: 'SUM(D7:D12)', result: Math.round(areaM2 * 3800) },
    5: { formula: 'SUM(E7:E12)', result: Math.round(areaM2 * 6200) },
    6: '含主材、基础硬装、定制柜体与主要软装灯具（不含土建加建与家电）'
  }, { font: { bold: true, size: 11, color: { argb: 'FF1E222A' } }, colFmts: { 3: 'cny', 4: 'cny', 5: 'cny' } })

  writeSumRow(s1, 14, 24, {
    1: '折合每平米综合造价 (元/㎡)', 2: '总价 ÷ 套内面积',
    3: { formula: 'IF($B$4>0,C13/$B$4,0)', result: 2200 },
    4: { formula: 'IF($B$4>0,D13/$B$4,0)', result: 3800 },
    5: { formula: 'IF($B$4>0,E13/$B$4,0)', result: 6200 }, 6: ''
  }, { fill: null, font: { bold: true, color: { argb: 'FF6A5326' } }, colFmts: { 3: 'cnyM2', 4: 'cnyM2', 5: 'cnyM2' } })

  // Budget Trade-Off Simulator 实时联动区（Row 16+，不改动 B4 / C7:E14 坐标）
  const appliedTradeoffs: BudgetTradeoffItem[] = Array.isArray(request.budgetTradeoffs)
    ? request.budgetTradeoffs.filter((item) => Boolean(item && item.applied))
    : []
  if (appliedTradeoffs.length > 0) {
    const baseLuxuryTotal = Math.round(areaM2 * 3800)
    const totalDeltaCny = appliedTradeoffs.reduce((s, it) => s + (Number.isFinite(it.deltaCny) ? Math.round(it.deltaCny) : 0), 0)
    writeBanner(s1, 'A16:F16', '五、预算减配优化明细（Budget Trade-Off 实时联动）', { fill: PALETTE.header, font: PALETTE.headerFont, align: { vertical: 'middle', horizontal: 'left' }, height: 24 })
    writeHeaderRow(s1, 17, ['序号', '类别', '调整项', '原配方案 → 优化替代方案', '单次增减额 (元)', '优化说明'], {
      height: 22, fill: PALETTE.zebra, font: { bold: true, color: { argb: 'FF1E222A' }, size: 10.5 }
    })

    const startRow = 18
    writeDataRows(s1, startRow, appliedTradeoffs, 24, (item, idx) => [
      idx + 1, item.category, item.title, `${item.baselineSpec} → ${item.downgradeSpec}`,
      Number.isFinite(item.deltaCny) ? Math.round(item.deltaCny) : 0, item.note?.trim() || '已纳入预算减配优化测算'
    ], { colFmts: { 1: 'center', 2: 'center', 5: 'signed' }, defaultFmt: 'wrap', signedVal: (it) => (Number.isFinite(it.deltaCny) ? Math.round(it.deltaCny) : 0) })

    const endRow = startRow + appliedTradeoffs.length - 1
    const sumRowNum = endRow + 1
    writeSumRow(s1, sumRowNum, 25, {
      1: '合计', 2: '减配合计 (元)', 3: `已采纳 ${appliedTradeoffs.length} 项优化调整（修改 E 列金额自动实时汇总）`,
      5: { formula: `SUM(E${startRow}:E${endRow})`, result: totalDeltaCny }, 6: `折合约 ${(totalDeltaCny / 10000).toFixed(2)} 万元`
    }, { fill: PALETTE.softGreen, merge: `C${sumRowNum}:D${sumRowNum}`, colFmts: { 1: 'center', 2: 'center', 5: 'signed' }, defaultFmt: 'wrap', signedVal: totalDeltaCny })

    const adjustedRowNum = sumRowNum + 1
    const adjustedLuxuryTotal = Math.max(0, baseLuxuryTotal + totalDeltaCny)
    writeSumRow(s1, adjustedRowNum, 26, {
      1: '优', 2: '优化后预估总造价 (元)', 3: '意式轻奢推荐档总造价 (D13) + 减配合计',
      5: { formula: `MAX(0,D13+E${sumRowNum})`, result: adjustedLuxuryTotal }, 6: `约 ¥${(adjustedLuxuryTotal / 10000).toFixed(1)} 万（联动 B4 面积自动重算）`
    }, { font: { bold: true, size: 11, color: { argb: 'FF1E222A' } }, merge: `C${adjustedRowNum}:D${adjustedRowNum}`, colFmts: { 1: 'center', 2: 'center', 5: 'cny' }, defaultFmt: 'wrap' })

    if (typeof request.targetBudgetWan === 'number' && Number.isFinite(request.targetBudgetWan) && request.targetBudgetWan > 0) {
      const targetRowNum = adjustedRowNum + 1
      const targetCny = Math.round(request.targetBudgetWan * 10000)
      const diffCny = adjustedLuxuryTotal - targetCny
      writeSumRow(s1, targetRowNum, 25, {
        1: '标', 2: '目标预算对比', 3: `业主目标预算（${request.targetBudgetWan} 万元）`, 4: targetCny,
        5: { formula: `E${adjustedRowNum}-D${targetRowNum}`, result: diffCny },
        6: {
          formula: `IF(E${adjustedRowNum}<=D${targetRowNum},"✓ 优化后造价已控制在目标预算内","⚠ 较目标预算尚超支，建议继续勾选减配优化项")`,
          result: diffCny <= 0 ? '✓ 优化后造价已控制在目标预算内' : '⚠ 较目标预算尚超支，建议继续勾选减配优化项'
        }
      }, { fill: diffCny <= 0 ? PALETTE.softGreen : PALETTE.alert, colFmts: { 1: 'center', 2: 'center', 4: 'cny', 5: 'signed' }, defaultFmt: 'wrap', signedVal: diffCny })
    }
  }

  // Sheet 2: 核心主材估算明细（动态联动 Sheet 1 $B$4，小计 =D*F）
  const s2 = addSheet('核心主材估算明细', [8, 16, 26, 12, 10, 14, 16, 30])
  writeHeaderRow(s2, 1, ['序号', '分类', '推荐主材 / 灯具名称', '预估工程量', '单位', '参考综合单价', '小计金额 (元)', '施工与选材备注'])
  const matSpecs: Array<[string, string, string, number, string, number, string]> = [
    ['石材与岩板', '哑光深灰石灰岩大板（客餐厨地面）', `ROUND(${SHEET1_AREA_REF}*0.55,0)`, Math.round(areaM2 * 0.55), '㎡', 560, '含密缝铺贴与同色哑光美缝'],
    ['木饰面与地板', '暖橡木 / 黑胡桃鱼骨拼地板（卧室/书房）', `ROUND(${SHEET1_AREA_REF}*0.42,0)`, Math.round(areaM2 * 0.42), '㎡', 650, '含自流平基层找平与极窄收边条'],
    ['石材与岩板', '黑白根天然奢石大理石（电视/壁炉主墙）', `MAX(8,ROUND(${SHEET1_AREA_REF}*0.1,0))`, Math.max(8, Math.round(areaM2 * 0.1)), '㎡', 1680, '六面防护+金属干挂基层'],
    ['木饰面与地板', '烟熏深灰直纹橡木护墙板与隐形门', `MAX(18,ROUND(${SHEET1_AREA_REF}*0.25,0))`, Math.max(18, Math.round(areaM2 * 0.25)), '㎡', 680, '开放漆哑光质感，预留灯槽'],
    ['墙面与微水泥', '暖米灰微水泥 / 蛋壳光艺术漆通刷', `ROUND(${SHEET1_AREA_REF}*1.8,0)`, Math.round(areaM2 * 1.8), '㎡', 240, '顶墙通刷耐擦洗无接缝'],
    ['定制柜体与门板', '肤感深灰烤漆橱柜 + 茶玻背光高柜', `MAX(16,ROUND(${SHEET1_AREA_REF}*0.22,0))`, Math.max(16, Math.round(areaM2 * 0.22)), '㎡', 1420, '按投影面积计，含阻尼五金与层板灯'],
    ['金属与玻璃', '超白长虹玻璃 / 极窄黑框联动移门', `MAX(6,ROUND(${SHEET1_AREA_REF}*0.06,0))`, Math.max(6, Math.round(areaM2 * 0.06)), '㎡', 520, '地轨极简暗埋或吊轨无下轨'],
    ['灯具与灯光', '全屋无主灯磁吸轨道 + 3000K 洗墙灯带', `ROUND(${SHEET1_AREA_REF}*1,0)`, Math.round(areaM2), '㎡', 145, '含深防眩射灯、线性灯槽与调光电源'],
    ['灯具与灯光', '客餐厅及主卧雕塑主吊灯/落地灯组合', `MAX(1,ROUND(${SHEET1_AREA_REF}/160,0))`, Math.max(1, Math.round(areaM2 / 160)), '套', 18500, '分子玻璃球吊灯/双环灯/黄铜穹顶灯']
  ]
  writeDataRows(s2, 2, matSpecs, 22, ([cat, name, qF, qR, unit, price, note], i, rNum) => [
    i + 1, cat, name, { formula: qF, result: qR }, unit, price, { formula: `D${rNum}*F${rNum}`, result: qR * price }, note
  ], { colFmts: { 1: 'center', 4: 'center', 5: 'center', 6: 'cny', 7: 'cny' } })
  writeSumRow(s2, 2 + matSpecs.length, 26, {
    1: '合计', 3: '核心主材与灯光分项汇总（修改 Sheet 1 B4 自动联动重算）',
    7: { formula: `SUM(G2:G${1 + matSpecs.length})`, result: matSpecs.reduce((acc, m) => acc + m[3] * m[5], 0) }, 8: ''
  }, { font: { bold: true }, colFmts: { 7: 'cny' } })

  // Sheet 3 & 4: 12 区家具 BOM 与全屋水电点位表（临时目录 finally 强清理）
  const defaultScene: FloorplanSceneIR = request.scene || {
    schemaVersion: 1, sceneId: 'default', revision: 1, coordinates: SCENE_COORDINATES,
    source: { assetId: 'default', calibrationRevision: 1 }, level: { levelId: '1f', elevationMm: 0 },
    vertices: [], walls: [], openings: [], cameras: [],
    furnitureBoxes: DEFAULT_FURNITURE_BOXES.map(([furnitureId, name, sizeMm]) => ({
      furnitureId, name, positionMm: [0, 0, 0], sizeMm, orientationXyzw: [0, 0, 0, 1]
    }))
  }
  const bomOutTmp = mkdtempSync(join(tmpdir(), 'dw-bom-cache-'))
  let bomData: ReturnType<typeof generateHouseBomAndMep>
  try {
    bomData = generateHouseBomAndMep(defaultScene, bomOutTmp, projectTitle)
  } finally {
    rmSync(bomOutTmp, { recursive: true, force: true })
  }

  const s3 = addSheet('12区家具BOM清单', [8, 12, 26, 14, 8, 12, 12, 12, 32])
  writeHeaderRow(s3, 1, ['序号', '功能区', '家具/柜体名称', '类别', '数量', '宽(mm)', '深(mm)', '高(mm)', '定制柜模数进深校核'])
  writeDataRows(s3, 2, bomData.bomItems, undefined, (b) => [b.index, b.zone, b.name, b.category, b.qty, b.widthMm, b.depthMm, b.heightMm, b.millworkAudit])

  const s4 = addSheet('全屋水电点位表', [18, 12, 12, 12, 12, 12, 10, 52])
  writeHeaderRow(s4, 1, ['功能区', '开关位', '五孔插座', '16A专线', 'Cat6A网口', '冷热给水', '地漏数', '强弱电及给排水施工要点'])
  const extraBriefMepRows = buildBriefMepRows(brief)
  const combinedMepRows: ExtraMepRow[] = [
    ...bomData.mepSchedule.map(({ zone, switches, outlets5Hole, outlets16A, lanPorts, waterColdHot, floorDrains, notes }) => ({
      zone, switches, outlets5Hole, outlets16A, lanPorts, waterColdHot, floorDrains, notes
    })),
    ...extraBriefMepRows
  ]
  writeDataRows(s4, 2, combinedMepRows, undefined, (m) => [m.zone, m.switches, m.outlets5Hole, m.outlets16A, m.lanPorts, m.waterColdHot, m.floorDrains, m.notes], {
    colFmts: { 2: 'center', 3: 'center', 4: 'center', 5: 'center', 6: 'center', 7: 'center' },
    defaultFmt: 'wrap',
    rowFill: (_m, idx) => (idx >= bomData.mepSchedule.length ? PALETTE.softGreen : undefined)
  })
  const mEnd = 1 + combinedMepRows.length
  const mepSum = (key: keyof Pick<ExtraMepRow, 'switches' | 'outlets5Hole' | 'outlets16A' | 'lanPorts' | 'waterColdHot' | 'floorDrains'>, colL: string) => ({
    formula: `SUM(${colL}2:${colL}${mEnd})`,
    result: combinedMepRows.reduce((a, b) => a + b[key], 0)
  })
  writeSumRow(s4, mEnd + 1, 22, {
    1: '点位合计', 2: mepSum('switches', 'B'), 3: mepSum('outlets5Hole', 'C'), 4: mepSum('outlets16A', 'D'),
    5: mepSum('lanPorts', 'E'), 6: mepSum('waterColdHot', 'F'), 7: mepSum('floorDrains', 'G'),
    8: extraBriefMepRows.length > 0 ? `含 ${extraBriefMepRows.length} 项任务书业主专项水电点位，支持开工交底直接核验` : '以上点位支持开工水电交底直接对照核验'
  }, { font: { bold: true }, colFmts: { 2: 'center', 3: 'center', 4: 'center', 5: 'center', 6: 'center', 7: 'center' } })

  // Sheet 5: 主材采购与交期表（14列 × 12项核心主材，含损耗公式 + 预算小计公式）
  const s5 = addSheet('主材采购与交期表', [7, 13, 12, 32, 22, 22, 20, 10, 10, 11, 13, 14, 22, 10])
  writeBanner(s5, 'A1:N1', `${projectTitle} · 主材采购、含损用量与交期管控表`, { font: { bold: true, size: 14, color: { argb: 'FF1A1D24' } }, height: 28 })
  writeBanner(s5, 'A2:N2', `风格体系：${resolvedStyleName} ｜ 公式说明：含损用量 = ROUND(净用量×(1+损耗率), 1)，预算小计 = ROUND(含损用量×参考单价, 0)，合计自动联动 Sheet 6 三件套互校。`, { font: { italic: true, size: 10, color: { argb: 'FF666E7A' } }, height: 20 })
  writeHeaderRow(s5, 3, ['序号', '空间', '部位', '材料名称', '推荐品牌/档次', '型号/色号', '规格', '净用量', '损耗率', '含损用量', '参考单价(¥)', '预算小计(¥)', '供应商/渠道', '交期(天)'], { wrapText: true })

  const materialProcurementRows = buildMaterialProcurementRows(areaM2, resolvedStyleName, brief)
  let s5Total = 0
  writeDataRows(s5, 4, materialProcurementRows, 24, (it, idx, rNum) => {
    const qtyWithLoss = Math.round(it.netQty * (1 + it.lossRate) * 10) / 10
    const lineSub = Math.round(qtyWithLoss * it.unitPrice)
    s5Total += lineSub
    return [
      idx + 1, it.room, it.part, it.name, it.brandTier, it.modelColor, it.spec,
      { formula: it.netQtyFormula, result: it.netQty }, it.lossRate,
      { formula: `ROUND(H${rNum}*(1+I${rNum}),1)`, result: qtyWithLoss }, it.unitPrice,
      { formula: `ROUND(J${rNum}*K${rNum},0)`, result: lineSub }, it.supplier, it.leadDays
    ]
  }, { colFmts: { 1: 'center', 8: 'qty', 9: 'pct', 10: 'qty', 11: 'cny', 12: 'cny', 14: 'center' }, defaultFmt: 'wrap' })
  writeSumRow(s5, 16, 26, { 1: '合计', 4: '主材采购含损耗预算总计（自动联动 Sheet 6 三件套互校）', 12: { formula: 'SUM(L4:L15)', result: s5Total }, 14: '' }, { colFmts: { 1: 'center', 12: 'cny' } })

  // Sheet 6: 五金单列防替换表（10大关键五金锁牌 + 图纸—材料—预算三件套互校块）
  const s6 = addSheet('五金单列防替换表', [7, 14, 30, 32, 28, 8, 11, 12, 14, 42])
  writeBanner(s6, 'A1:J1', `${projectTitle} · 五金单列防替换锁牌总表`, { font: { bold: true, size: 14, color: { argb: 'FF1A1D24' } }, height: 28 })
  writeBanner(s6, 'A2:J2', '五金独立锁牌清单 · 严禁施工方私自低价替换（图纸—材料—预算三件套互校）', {
    fill: PALETTE.alert, font: { bold: true, size: 11, color: { argb: 'FFB42318' } }, align: ALIGN_CENTER, border: PALETTE.borderThin, height: 26
  })
  writeBanner(s6, 'A3:J3', '验收红线：所有铰链、滑轨、门锁、合页、地漏、角阀与龙头进场前均须按本表核对原厂防伪钢印与包装，设计师与业主双签字后方可安装。', { font: { italic: true, size: 10, color: { argb: 'FF666E7A' } }, height: 20 })
  writeHeaderRow(s6, 4, ['序号', '分类', '五金名称', '锁定品牌/系列', '材质与表面工艺', '单位', '预估数量', '单价(¥)', '小计(¥)', '防替换验收要点'], { wrapText: true })

  const hardwareRows = buildHardwareLockRows(areaM2)
  let s6Total = 0
  writeDataRows(s6, 5, hardwareRows, 26, (it, idx, rNum) => {
    const lineTotal = it.qty * it.unitPrice
    s6Total += lineTotal
    return [
      idx + 1, it.category, it.name, it.brandSeries, it.materialFinish, it.unit,
      it.qtyFormula ? { formula: it.qtyFormula, result: it.qty } : it.qty,
      it.unitPrice, { formula: `G${rNum}*H${rNum}`, result: lineTotal }, it.inspectionRule
    ]
  }, { colFmts: { 1: 'center', 6: 'center', 7: 'center', 8: 'cny', 9: 'cny' }, defaultFmt: 'wrap' })
  writeSumRow(s6, 15, 26, { 1: '合计', 3: '单列锁牌五金合计（独立列支，严禁混入施工辅材低价替换）', 9: { formula: 'SUM(I5:I14)', result: s6Total }, 10: '' }, { colFmts: { 1: 'center', 9: 'cny' } })

  // Bottom: 三件套互校汇总块 (Rows 17..22)
  const luxuryTotal = Math.round(areaM2 * 3800)
  const combinedProcure = s5Total + s6Total
  writeBanner(s6, 'A17:J17', '图纸 — 材料 — 预算 三件套自动互校汇总块', { fill: PALETTE.header, font: PALETTE.headerFont, align: { vertical: 'middle', horizontal: 'left' }, height: 24 })
  writeSumRow(s6, 18, 22, { 1: '项', 2: '互校维度', 3: '关联工作表来源', 4: '联动汇总金额(¥)', 5: '占推荐档总预算比', 6: '三件套一致性校核说明' }, {
    fill: PALETTE.zebra, merge: 'F18:J18', defaultFmt: 'center'
  })

  const auditRows: Array<[string, string, string, string, number, string, number, ExcelJS.CellValue, ExcelJS.Fill | null]> = [
    ['1', '全屋推荐档总预算', 'Sheet 1 · 三档造价总览 (D13)', "'三档造价总览'!D13", luxuryTotal, '1', 1, '预算控制基准红线（修改 Sheet 1 B4 面积后本互校块同步自动重算）', null],
    ['2', '主材采购含损总计', 'Sheet 5 · 主材采购与交期表 (L16)', "'主材采购与交期表'!L16", s5Total, 'IF(D19>0,D20/D19,0)', luxuryTotal > 0 ? s5Total / luxuryTotal : 0, '含损耗系数实时核算（建议主材占比控制在总预算 35%–60% 区间）', null],
    ['3', '单列锁牌五金总计', 'Sheet 6 · 五金单列防替换表 (I15)', "'五金单列防替换表'!I15", s6Total, 'IF(D19>0,D21/D19,0)', luxuryTotal > 0 ? s6Total / luxuryTotal : 0, '独立锁牌五金列支，保障橱衣柜/门窗/水路耐用度，杜绝低价偷换', null],
    [
      '核', '主材+五金合计对照', 'D20 + D21 对比 D19', 'D20+D21', combinedProcure, 'IF(D19>0,D22/D19,0)', luxuryTotal > 0 ? combinedProcure / luxuryTotal : 0,
      {
        formula: 'IF(D22<=D19,"✓ 主材+五金采购总额可控，剩余预算覆盖人工、水电隐蔽与软装","⚠ 主材+五金总额已超推荐档总预算，请立即复核选材单价或面积")',
        result: combinedProcure <= luxuryTotal ? '✓ 主材+五金采购总额可控，剩余预算覆盖人工、水电隐蔽与软装' : '⚠ 主材+五金总额已超推荐档总预算，请立即复核选材单价或面积'
      },
      combinedProcure <= luxuryTotal ? PALETTE.softGreen : PALETTE.alert
    ]
  ]
  auditRows.forEach(([tag, label, source, amtF, amtR, ratioF, ratioR, note, fill], idx) => {
    const rNum = 19 + idx
    writeSumRow(s6, rNum, 24, {
      1: tag, 2: label, 3: source,
      4: { formula: amtF, result: amtR }, 5: { formula: ratioF, result: ratioR }, 6: note
    }, { fill, font: fill ? PALETTE.darkBold : {}, merge: `F${rNum}:J${rNum}`, colFmts: { 1: 'center', 4: 'cny', 5: 'pct' }, defaultFmt: 'wrap' })
  })

  const outDir = join(projectDir, 'presentations')
  mkdirSync(outDir, { recursive: true })
  const xlsxPath = join(outDir, `${safeFileName(projectTitle, '全屋造价与BOM')}_三档造价与BOM清单_${buildExportStamp()}.xlsx`)
  await wb.xlsx.writeFile(xlsxPath)

  return {
    xlsxPath,
    bytes: statSync(xlsxPath).size,
    areaM2,
    totalsCny: { economic: Math.round(areaM2 * 2200), luxury: Math.round(areaM2 * 3800), bespoke: Math.round(areaM2 * 6200) },
    sheetNames: wb.worksheets.map((w) => w.name)
  }
}
