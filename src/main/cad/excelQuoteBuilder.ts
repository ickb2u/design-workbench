import { mkdirSync, mkdtempSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import ExcelJS from 'exceljs'
import type { ExcelQuoteExportRequest, ExcelQuoteExportResult } from '../../shared/bridgeApi'
import { SCENE_COORDINATES, type FloorplanSceneIR } from '../../shared/sceneContract'
import type { DesignBriefIR } from '../../shared/sop/designerSopTypes'
import {
  DEFAULT_STUDIO_BRAND,
  type BudgetTradeoffItem,
  type StudioBrandProfile
} from '../../shared/sop/studioToolkitTypes'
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

interface ExtraMepRow {
  zone: string
  switches: number
  outlets5Hole: number
  outlets16A: number
  lanPorts: number
  waterColdHot: number
  floorDrains: number
  notes: string
}

interface MaterialProcurementItem {
  room: string
  part: string
  name: string
  brandTier: string
  modelColor: string
  spec: string
  netQty: number
  lossRate: number
  unitPrice: number
  supplier: string
  leadDays: number
}

interface HardwareLockItem {
  category: string
  name: string
  brandSeries: string
  materialFinish: string
  unit: string
  qty: number
  unitPrice: number
  inspectionRule: string
}

function buildBriefMepRows(brief?: DesignBriefIR): ExtraMepRow[] {
  if (!brief) return []
  const rows: ExtraMepRow[] = []
  const eqBlob = (brief.equipmentList || []).join(' ')
  const reqBlob = `${(brief.mustHaves || []).join(' ')} ${(brief.redlines || []).join(' ')} ${brief.stylePalette?.lightingNote || ''}`

  if (/中央空调/.test(eqBlob)) {
    rows.push({
      zone: '专项·中央空调',
      switches: 1,
      outlets5Hole: 0,
      outlets16A: 1,
      lanPorts: 0,
      waterColdHot: 0,
      floorDrains: 1,
      notes: '中央空调专用回路（4-6mm² 独立空开）+ 冷凝水重力排水防返味'
    })
  }
  if (/地暖/.test(eqBlob)) {
    rows.push({
      zone: '专项·全屋地暖',
      switches: 4,
      outlets5Hole: 1,
      outlets16A: 1,
      lanPorts: 0,
      waterColdHot: 2,
      floorDrains: 0,
      notes: '地暖分水器预留（避开衣柜/钢琴区）+ 采暖壁挂炉 16A 专线与各区温控底盒'
    })
  }
  if (/厨房(?:专用)?空调/.test(eqBlob) || /厨房(?:专用)?空调/.test(reqBlob)) {
    rows.push({
      zone: '专项·厨房空调',
      switches: 1,
      outlets5Hole: 0,
      outlets16A: 1,
      lanPorts: 0,
      waterColdHot: 0,
      floorDrains: 0,
      notes: '厨房空调 16A 专插 + 防油烟吊顶检修口与冷媒管穿墙预埋'
    })
  }
  if (/烤箱|蒸箱|洗碗机/.test(eqBlob)) {
    const matched = ['蒸箱', '烤箱', '洗碗机'].filter((k) => eqBlob.includes(k))
    rows.push({
      zone: '专项·嵌装厨电',
      switches: 0,
      outlets5Hole: 1,
      outlets16A: Math.max(2, matched.length),
      lanPorts: 0,
      waterColdHot: matched.includes('洗碗机') ? 1 : 0,
      floorDrains: matched.includes('洗碗机') ? 1 : 0,
      notes: `${matched.join('/') || '蒸箱/烤箱/洗碗机'}独立 16A 回路（每台 4mm² 专线，插座置邻柜严禁被机器顶住）`
    })
  }
  if (/净水机|垃圾处理器/.test(eqBlob)) {
    rows.push({
      zone: '专项·厨下设备',
      switches: 1,
      outlets5Hole: 2,
      outlets16A: 0,
      lanPorts: 0,
      waterColdHot: 2,
      floorDrains: 0,
      notes: '净水机+垃圾处理器厨下双五孔（配防溅盒与台面空气开关预留孔）'
    })
  }
  if (/调光|智能开关/.test(eqBlob) || /调光/.test(reqBlob)) {
    rows.push({
      zone: '专项·智能调光',
      switches: 6,
      outlets5Hole: 0,
      outlets16A: 0,
      lanPorts: 1,
      waterColdHot: 0,
      floorDrains: 0,
      notes: '智能多回路调光开关全屋预留零火线 + 线性灯带恒压驱动检修位'
    })
  }
  if (/镜前|灯带|射灯/.test(reqBlob)) {
    rows.push({
      zone: '专项·卫浴镜前',
      switches: 2,
      outlets5Hole: 2,
      outlets16A: 0,
      lanPorts: 0,
      waterColdHot: 0,
      floorDrains: 0,
      notes: '卫浴镜前灯带专用线（避开顶射灯红线，选用 Ra≥95 4000K 防雾柔光灯带）'
    })
  }
  if (/酒柜|藏酒/.test(reqBlob)) {
    rows.push({
      zone: '专项·大酒柜',
      switches: 1,
      outlets5Hole: 1,
      outlets16A: 1,
      lanPorts: 0,
      waterColdHot: 0,
      floorDrains: 0,
      notes: '大酒柜恒温专插（接入冰箱不断电回路）+ 柜内无眩光层板灯带电源'
    })
  }
  if (/钢琴/.test(reqBlob)) {
    rows.push({
      zone: '专项·钢琴区',
      switches: 1,
      outlets5Hole: 2,
      outlets16A: 0,
      lanPorts: 0,
      waterColdHot: 0,
      floorDrains: 0,
      notes: '钢琴区防潮专插（配地插/低位五孔防潮管电源，远离空调风口与地暖集水器）'
    })
  }

  return rows
}

function buildMaterialProcurementRows(
  areaM2: number,
  styleName: string,
  brief?: DesignBriefIR
): MaterialProcurementItem[] {
  const isFrench = /法式|奶油/.test(styleName)
  const paletteLabel =
    brief?.stylePalette?.colors && brief.stylePalette.colors.length > 0
      ? brief.stylePalette.colors.slice(0, 3).join('/')
      : isFrench
        ? '奶白/深蓝/浅灰'
        : '暖灰/深木/哑黑'
  const scale = areaM2 / 160

  return [
    {
      room: '客餐厅/卧室',
      part: '地面铺装',
      name: isFrench ? '轻法式暖橡人字拼实木复合地板' : '宽幅哑光烟熏橡木实木复合地板',
      brandTier: '必美 / 书香门第（中高端）',
      modelColor: isFrench ? 'FR-204 奶橡暖白' : 'IT-308 烟熏灰橡',
      spec: '910×125×15mm',
      netQty: Math.max(25, Math.round(areaM2 * 0.56)),
      lossRate: 0.1,
      unitPrice: 460,
      supplier: '品牌直营展厅（含地暖胶粘）',
      leadDays: 20
    },
    {
      room: '封闭中厨',
      part: '墙面与地面',
      name: '哑光柔抛防油污大规格厨砖',
      brandTier: '简一 / 马可波罗高端线',
      modelColor: 'MY-8012 柔雾米灰',
      spec: '750×1500×9mm',
      netQty: Math.max(18, Math.round(32 * scale)),
      lossRate: 0.08,
      unitPrice: 285,
      supplier: '本地建材总代',
      leadDays: 12
    },
    {
      room: '客餐厅/走道',
      part: '墙面造型',
      name: isFrench ? '奶白轻法式高密度石膏线与护墙板' : '烟熏直纹橡木护墙板与极窄金属收边',
      brandTier: '欧派克 / 本地高定木作厂',
      modelColor: isFrench ? 'RAL9001 蛋壳奶白' : 'DW-19 深木哑光',
      spec: '定制模数 / 厚18mm',
      netQty: Math.max(16, Math.round(28 * scale)),
      lossRate: 0.06,
      unitPrice: 540,
      supplier: '全屋高定木作协作厂',
      leadDays: 35
    },
    {
      room: '全屋墙顶',
      part: '墙面涂装',
      name: `环保耐擦洗蛋壳光艺术乳胶漆（${paletteLabel}）`,
      brandTier: '芬琳 / 佐敦 / 宣伟进口线',
      modelColor: isFrench ? 'F497 暖白 + S4030 深蓝跳色' : 'J-1024 暖石灰',
      spec: '5L/桶（约涂刷35㎡两遍）',
      netQty: Math.max(120, Math.round(areaM2 * 2.1)),
      lossRate: 0.05,
      unitPrice: 78,
      supplier: '进口漆授权门店（现场调色留样）',
      leadDays: 7
    },
    {
      room: '封闭中厨',
      part: '门洞隔断',
      name: '封闭中厨极窄金属超白玻璃联动密封移门',
      brandTier: '皇派 / 派雅 / 极简系统门',
      modelColor: '哑光炭黑 / 8mm超白钢化',
      spec: '非标定制（含静音防油烟毛条）',
      netQty: Math.max(4.5, Math.round(5.4 * Math.min(1.4, Math.max(0.85, scale)) * 10) / 10),
      lossRate: 0.05,
      unitPrice: 1380,
      supplier: '系统门窗定制商',
      leadDays: 30
    },
    {
      room: '双卫生间',
      part: '干湿分离',
      name: '干湿分离极简无框夹胶玻璃淋浴屏（双卫）',
      brandTier: '玫瑰岛 / 朗斯（高端线）',
      modelColor: '拉丝枪灰/黄铜 + 超白防爆膜',
      spec: '10mm钢化夹胶玻璃',
      netQty: Math.max(4, Math.round(6.8 * Math.min(1.3, Math.max(0.9, scale)) * 10) / 10),
      lossRate: 0.05,
      unitPrice: 1260,
      supplier: '卫浴定制门店（贴砖后复尺）',
      leadDays: 22
    },
    {
      room: '餐厅公区',
      part: '高定展示柜',
      name: '恒温大酒柜 + 封闭防尘收藏品展示高柜',
      brandTier: '本土高定全屋定制（ENF级）',
      modelColor: isFrench ? '肤感奶白+牛仔蓝内衬+超白玻璃' : '深烟熏橡木+茶玻背光',
      spec: '进深400-450mm通顶投影',
      netQty: Math.max(6, Math.round(9.5 * scale * 10) / 10),
      lossRate: 0.05,
      unitPrice: 1680,
      supplier: '全屋高定工厂（含层板灯槽）',
      leadDays: 42
    },
    {
      room: '主卧衣帽间',
      part: '定制收纳',
      name: '步入式衣帽间多隔断精细分区高定衣柜',
      brandTier: '爱格板/克诺斯邦 ENF 级高定',
      modelColor: 'W1000 至尊白 + 浅亚麻纹柜体',
      spec: '标准600mm进深投影',
      netQty: Math.max(10, Math.round(16.5 * scale * 10) / 10),
      lossRate: 0.05,
      unitPrice: 1320,
      supplier: '全屋高定工厂（含抽屉隔断）',
      leadDays: 40
    },
    {
      room: '入户玄关',
      part: '定制鞋柜',
      name: '入户大容量鞋柜（20+双鞋/长筒靴/小物台）',
      brandTier: '爱格板/烤漆混油 ENF 级',
      modelColor: isFrench ? '奶白吸塑线框门板' : '哑光深灰肤感门板',
      spec: '进深380-400mm通顶投影',
      netQty: Math.max(4, Math.round(5.6 * scale * 10) / 10),
      lossRate: 0.05,
      unitPrice: 1280,
      supplier: '全屋高定工厂',
      leadDays: 35
    },
    {
      room: '封闭中厨',
      part: '台面与橱柜',
      name: '零渗透耐磨岩板台面 + 防潮防油烟中厨橱柜',
      brandTier: '拉米娜岩板 + ENF多层防潮柜体',
      modelColor: '雪花白哑面岩板（厚20mm）',
      spec: '延米（含地柜+吊柜+台面）',
      netQty: Math.max(4.5, Math.round(6.2 * Math.min(1.4, Math.max(0.85, scale)) * 10) / 10),
      lossRate: 0.06,
      unitPrice: 3650,
      supplier: '整体橱柜专业定制商',
      leadDays: 38
    },
    {
      room: '双卫/全屋',
      part: '照明系统',
      name: '卫浴镜前防雾高显指灯带 + 全屋调光线性照明',
      brandTier: '西顿 / 企一 / 雷特驱动',
      modelColor: 'Ra≥95 3000K/4000K 无频闪',
      spec: '延米（含铝槽与调光电源）',
      netQty: Math.max(18, Math.round(34 * scale)),
      lossRate: 0.1,
      unitPrice: 185,
      supplier: '专业灯光设计渠道',
      leadDays: 14
    },
    {
      room: '双卫/阳台',
      part: '防滑瓷砖',
      name: '双暗卫提亮柔光防滑砖 + 阳台花区耐磨砖',
      brandTier: '诺贝尔 / 东鹏高端柔光系列',
      modelColor: '暖白浅灰微哑防滑（R10级）',
      spec: '600×1200mm 密缝铺贴',
      netQty: Math.max(24, Math.round(42 * scale)),
      lossRate: 0.08,
      unitPrice: 230,
      supplier: '本地建材总代',
      leadDays: 10
    }
  ]
}

function buildHardwareLockRows(areaM2: number): HardwareLockItem[] {
  const factor = Math.max(0.75, Math.min(2.2, areaM2 / 160))
  const scaleInt = (base: number, minVal: number) => Math.max(minVal, Math.round(base * factor))

  return [
    {
      category: '柜体基础五金',
      name: '全屋定制柜门阻尼快装铰链（含底座装饰盖）',
      brandSeries: '百隆 Blum CLIP top BLUMOTION / 海蒂诗 Sensys',
      materialFinish: '冷轧钢镀镍（内置液压阻尼，开合≥20万次）',
      unit: '个',
      qty: scaleInt(120, 64),
      unitPrice: 38,
      inspectionRule: '核验钢印防伪码与原厂包装，严禁国产贴牌替代；潮湿区须配304不锈钢款'
    },
    {
      category: '柜体功能五金',
      name: '全拉出托底静音阻尼抽屉滑轨（厨柜/衣帽间）',
      brandSeries: '百隆 Blum TANDEM / 海蒂诗 Quadro V6',
      materialFinish: '镀锌高强钢（承重30-40kg，同步顺滑）',
      unit: '副',
      qty: scaleInt(26, 14),
      unitPrice: 165,
      inspectionRule: '抽拉无侧摆晃动，须带百隆/海蒂诗原厂刻字；严禁替换为普通三节滚珠轨'
    },
    {
      category: '室内门五金',
      name: '极简分体磁吸静音木门锁（卧室/书房/双卫）',
      brandSeries: '顶固 / 汇泰龙 / 雅洁 静音磁吸系列',
      materialFinish: '锌合金/纯铜精铸 · 哑光黑/拉丝黄铜电镀',
      unit: '套',
      qty: scaleInt(6, 4),
      unitPrice: 320,
      inspectionRule: '核验磁吸舌无声回弹与锁体防撞缓冲胶条，卫浴款须支持外部应急解锁'
    },
    {
      category: '室内门五金',
      name: '304不锈钢三维可调隐藏合页 / 加厚轴承合页',
      brandSeries: '海福乐 Hafele / 汇泰龙 304加厚系列',
      materialFinish: 'SUS304 实心不锈钢（厚≥3.0mm，双轴承）',
      unit: '副',
      qty: scaleInt(18, 12),
      unitPrice: 95,
      inspectionRule: '每扇实木复合门标配3片，现场用磁铁与药水抽检真304材质防锈下垂'
    },
    {
      category: '室内门五金',
      name: '地埋隐形强磁门吸（防踢脚防撞定位）',
      brandSeries: '顶固 / 坚朗 强磁隐形系列',
      materialFinish: '304不锈钢拉丝 / 哑光烤漆',
      unit: '个',
      qty: scaleInt(6, 4),
      unitPrice: 68,
      inspectionRule: '与地板/瓷砖齐平暗埋不绊脚，强磁吸合稳固无金属撞击异响'
    },
    {
      category: '给排水五金',
      name: '深水封防臭304不锈钢地漏（双暗卫/厨房/阳台）',
      brandSeries: '潜水艇 Submarine T型磁吸+深水封系列',
      materialFinish: '全精铜/SUS304加厚拉丝（配防虫滤网）',
      unit: '个',
      qty: scaleInt(7, 5),
      unitPrice: 148,
      inspectionRule: '淋浴区用大排量长条/重力芯、干区与洗衣机用专配防返水芯，严禁塑料杂牌芯'
    },
    {
      category: '水路安全五金',
      name: '全铜加厚陶瓷阀芯角阀 + 304不锈钢防爆编织管',
      brandSeries: '潜水艇 / 科勒 / 摩恩 全铜加厚款',
      materialFinish: 'HPb59国标黄铜一体铸造 + 食品级EPDM内管',
      unit: '套',
      qty: scaleInt(18, 12),
      unitPrice: 85,
      inspectionRule: '冷水蓝标/热水红标清晰，核验阀体克重与全铜螺纹，严禁锌合金易断阀'
    },
    {
      category: '厨房核心五金',
      name: '双出水抽拉式防溅冷热厨房水龙头（含重力球）',
      brandSeries: '汉斯格雅 / 高仪 / 摩恩 抽拉系列',
      materialFinish: '全铜主体 · PVD拉丝枪灰/镀铬 + 进口陶瓷阀芯',
      unit: '套',
      qty: 1,
      unitPrice: 1680,
      inspectionRule: '核验原厂质保编码、抽拉回弹顺畅无卡滞、花洒/柱状双水花切换清脆无滴漏'
    },
    {
      category: '定制门板五金',
      name: '极简铝镁合金拉手 / 进口强力按压反弹器',
      brandSeries: '百隆 TIP-ON 反弹器 + 高定氧化拉丝拉手',
      materialFinish: '实心氧化铝镁合金 / 黄铜拉丝（防指纹工艺）',
      unit: '件',
      qty: scaleInt(42, 24),
      unitPrice: 45,
      inspectionRule: '同一空间色差零容忍，按压反弹器需预留标准3mm门缝并现场逐扇调试'
    },
    {
      category: '卫浴功能五金',
      name: '双卫全铜PVD电镀挂件套装（毛巾杆/纸巾盒/挂钩）',
      brandSeries: '汉斯格雅 / 科勒 / 恒洁 全铜系列',
      materialFinish: 'H59实心精铜 · 多层PVD耐腐蚀拉丝工艺',
      unit: '套',
      qty: 2,
      unitPrice: 760,
      inspectionRule: '膨胀螺丝打孔避开水管走线图，核验实心铜底座防潮不氧化起泡'
    }
  ]
}

/**
 * 导出真正带 Excel 动态汇总公式（=SUM / =B*C / =ROUND / 跨表三件套互校）与样式的 6 工作表
 * 《全屋三档造价、主材交期与单列防替换五金清单.xlsx》
 * 设计师在 Excel / WPS / Numbers 中修改套内面积（B4）或任意单价，三档总价与互校汇总自动实时重算！
 */
export async function exportExcelQuotationAndBom(
  request: ExcelQuoteExportRequest,
  projectDir: string
): Promise<ExcelQuoteExportResult> {
  const brief = (request as ExcelQuoteExportRequest & { brief?: DesignBriefIR }).brief
  const areaM2 = normalizeAreaM2(request.areaM2)
  const projectTitle = request.projectTitle?.trim() || '全屋空间设计方案'
  const resolvedStyleName = request.styleName || brief?.stylePalette.styleName || '意式港风 · 深木奢石'
  const brand: StudioBrandProfile = {
    ...DEFAULT_STUDIO_BRAND,
    ...(request.brandProfile || {})
  }
  const studioName = brand.studioName?.trim() || DEFAULT_STUDIO_BRAND.studioName
  const leadDesigner = brand.leadDesigner?.trim() || DEFAULT_STUDIO_BRAND.leadDesigner
  const contactPhone = brand.contactPhone?.trim() || ''
  const wechatId = brand.wechatId?.trim() || ''
  const brandContactParts = [
    contactPhone ? `电话：${contactPhone}` : '',
    wechatId ? `微信：${wechatId}` : ''
  ].filter(Boolean)
  const brandBannerText = [
    `设计机构：${studioName}`,
    leadDesigner ? `主案设计师：${leadDesigner}` : '',
    brandContactParts.join(' ｜ ')
  ]
    .filter(Boolean)
    .join('  ｜  ')

  const wb = new ExcelJS.Workbook()
  wb.creator = studioName
  wb.created = new Date()

  const applyBrandHeaderFooter = (sheet: ExcelJS.Worksheet): void => {
    sheet.headerFooter = {
      oddHeader: `&L${studioName}&R${projectTitle}`,
      oddFooter: `&L${brandBannerText}&R第 &P 页 / 共 &N 页`
    }
  }

  const headerFill: ExcelJS.Fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E222A' } }
  const brassFill: ExcelJS.Fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF5ECD9' } }
  const zebraFill: ExcelJS.Fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF8F9FA' } }
  const alertFill: ExcelJS.Fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFDECEC' } }
  const softGreenFill: ExcelJS.Fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFEDF7F0' } }
  const brandSubFill: ExcelJS.Fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFAF6EE' } }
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
  applyBrandHeaderFooter(s1)
  s1.columns = [
    { width: 26 },
    { width: 16 },
    { width: 18 },
    { width: 18 },
    { width: 18 },
    { width: 40 }
  ]

  s1.mergeCells('A1:F1')
  s1.getCell('A1').value = `${studioName} · ${projectTitle} · 全屋三档装修造价初估总表`
  s1.getCell('A1').font = { bold: true, size: 15, color: { argb: 'FF1A1D24' } }
  s1.getRow(1).height = 30

  s1.mergeCells('A2:F2')
  s1.getCell('A2').value = '提示：直接修改下方 B4 单元格「套内测算面积」，全表分项金额与三档总价将通过 Excel 公式自动实时重算。'
  s1.getCell('A2').font = { italic: true, size: 10, color: { argb: 'FF666E7A' } }

  s1.mergeCells('A3:F3')
  s1.getCell('A3').value = brandBannerText
  s1.getCell('A3').font = { bold: true, size: 10, color: { argb: 'FF7A561E' } }
  s1.getCell('A3').fill = brandSubFill
  s1.getCell('A3').alignment = { vertical: 'middle', horizontal: 'left' }
  s1.getRow(3).height = 20

  s1.getCell('A4').value = '套内测算面积 (㎡)'
  s1.getCell('A4').font = { bold: true, size: 11 }
  s1.getCell('B4').value = areaM2
  s1.getCell('B4').font = { bold: true, size: 12, color: { argb: 'FF9E6B1E' } }
  s1.getCell('B4').fill = brassFill
  s1.getCell('B4').numFmt = '#,##0.0'
  s1.getCell('C4').value = '设计风格体系'
  s1.getCell('C4').font = { bold: true }
  s1.mergeCells('D4:F4')
  s1.getCell('D4').value = resolvedStyleName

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

  // Budget Trade-Off Simulator 实时联动区（位于 Row 16+，完全不影响现有 B4 / C7:E14 坐标与跨表引用）
  const appliedTradeoffs: BudgetTradeoffItem[] = Array.isArray(request.budgetTradeoffs)
    ? request.budgetTradeoffs.filter((item) => Boolean(item && item.applied))
    : []
  if (appliedTradeoffs.length > 0) {
    const baseLuxuryTotal = Math.round(areaM2 * 3800)
    const totalDeltaCny = appliedTradeoffs.reduce(
      (sum, item) => sum + (Number.isFinite(item.deltaCny) ? Math.round(item.deltaCny) : 0),
      0
    )

    s1.mergeCells('A16:F16')
    s1.getCell('A16').value = '五、预算减配优化明细（Budget Trade-Off 实时联动）'
    s1.getCell('A16').fill = headerFill
    s1.getCell('A16').font = headerFont
    s1.getCell('A16').alignment = { vertical: 'middle', horizontal: 'left' }
    s1.getRow(16).height = 24

    const tradeoffHeadRow = s1.getRow(17)
    tradeoffHeadRow.values = ['序号', '类别', '调整项', '原配方案 → 优化替代方案', '单次增减额 (元)', '优化说明']
    tradeoffHeadRow.height = 22
    tradeoffHeadRow.eachCell((cell) => {
      cell.fill = zebraFill
      cell.font = { bold: true, color: { argb: 'FF1E222A' }, size: 10.5 }
      cell.alignment = { horizontal: 'center', vertical: 'middle' }
      cell.border = borderThin
    })

    const startRow = 18
    appliedTradeoffs.forEach((item, idx) => {
      const rNum = startRow + idx
      const delta = Number.isFinite(item.deltaCny) ? Math.round(item.deltaCny) : 0
      const row = s1.getRow(rNum)
      row.height = 24
      row.getCell(1).value = idx + 1
      row.getCell(2).value = item.category
      row.getCell(3).value = item.title
      row.getCell(4).value = `${item.baselineSpec} → ${item.downgradeSpec}`
      row.getCell(5).value = delta
      row.getCell(6).value = item.note?.trim() || '已纳入预算减配优化测算'
      row.eachCell((cell, colNumber) => {
        cell.border = borderThin
        if (idx % 2 === 1) cell.fill = zebraFill
        if (colNumber === 1 || colNumber === 2) {
          cell.alignment = { horizontal: 'center', vertical: 'middle' }
        } else if (colNumber === 5) {
          cell.numFmt = '+¥#,##0;-¥#,##0;¥0'
          cell.font = { bold: true, color: { argb: delta <= 0 ? 'FF1F6B3B' : 'FFB42318' } }
          cell.alignment = { horizontal: 'right', vertical: 'middle' }
        } else {
          cell.alignment = { vertical: 'middle', wrapText: true }
        }
      })
    })

    const endRow = startRow + appliedTradeoffs.length - 1
    const sumRowNum = endRow + 1
    const sumRow = s1.getRow(sumRowNum)
    sumRow.height = 25
    sumRow.getCell(1).value = '合计'
    sumRow.getCell(2).value = '减配合计 (元)'
    s1.mergeCells(`C${sumRowNum}:D${sumRowNum}`)
    sumRow.getCell(3).value = `已采纳 ${appliedTradeoffs.length} 项优化调整（修改 E 列金额自动实时汇总）`
    sumRow.getCell(5).value = {
      formula: `SUM(E${startRow}:E${endRow})`,
      result: totalDeltaCny
    }
    sumRow.getCell(6).value = `折合约 ${(totalDeltaCny / 10000).toFixed(2)} 万元`
    sumRow.eachCell({ includeEmpty: true }, (cell, colNumber) => {
      cell.fill = softGreenFill
      cell.font = { bold: true, color: { argb: 'FF1E222A' } }
      cell.border = borderThin
      if (colNumber === 1 || colNumber === 2) {
        cell.alignment = { horizontal: 'center', vertical: 'middle' }
      } else if (colNumber === 5) {
        cell.numFmt = '+¥#,##0;-¥#,##0;¥0'
        cell.font = { bold: true, color: { argb: totalDeltaCny <= 0 ? 'FF1F6B3B' : 'FFB42318' } }
        cell.alignment = { horizontal: 'right', vertical: 'middle' }
      } else {
        cell.alignment = { vertical: 'middle', wrapText: true }
      }
    })

    const adjustedRowNum = sumRowNum + 1
    const adjustedLuxuryTotal = baseLuxuryTotal + totalDeltaCny
    const adjustedRow = s1.getRow(adjustedRowNum)
    adjustedRow.height = 26
    adjustedRow.getCell(1).value = '优'
    adjustedRow.getCell(2).value = '优化后预估总造价 (元)'
    s1.mergeCells(`C${adjustedRowNum}:D${adjustedRowNum}`)
    adjustedRow.getCell(3).value = '意式轻奢推荐档总造价 (D13) + 减配合计'
    adjustedRow.getCell(5).value = {
      formula: `D13+E${sumRowNum}`,
      result: adjustedLuxuryTotal
    }
    adjustedRow.getCell(6).value = `约 ¥${(adjustedLuxuryTotal / 10000).toFixed(1)} 万（联动 B4 面积自动重算）`
    adjustedRow.eachCell({ includeEmpty: true }, (cell, colNumber) => {
      cell.fill = brassFill
      cell.font = { bold: true, size: 11, color: { argb: 'FF1E222A' } }
      cell.border = borderThin
      if (colNumber === 1 || colNumber === 2) {
        cell.alignment = { horizontal: 'center', vertical: 'middle' }
      } else if (colNumber === 5) {
        cell.numFmt = '¥#,##0'
        cell.alignment = { horizontal: 'right', vertical: 'middle' }
      } else {
        cell.alignment = { vertical: 'middle', wrapText: true }
      }
    })

    if (
      typeof request.targetBudgetWan === 'number' &&
      Number.isFinite(request.targetBudgetWan) &&
      request.targetBudgetWan > 0
    ) {
      const targetRowNum = adjustedRowNum + 1
      const targetCny = Math.round(request.targetBudgetWan * 10000)
      const diffCny = adjustedLuxuryTotal - targetCny
      const targetRow = s1.getRow(targetRowNum)
      targetRow.height = 25
      targetRow.getCell(1).value = '标'
      targetRow.getCell(2).value = '目标预算对比'
      targetRow.getCell(3).value = `业主目标预算（${request.targetBudgetWan} 万元）`
      targetRow.getCell(4).value = targetCny
      targetRow.getCell(5).value = {
        formula: `E${adjustedRowNum}-D${targetRowNum}`,
        result: diffCny
      }
      targetRow.getCell(6).value = {
        formula: `IF(E${adjustedRowNum}<=D${targetRowNum},"✓ 优化后造价已控制在目标预算内","⚠ 较目标预算尚超支，建议继续勾选减配优化项")`,
        result:
          diffCny <= 0
            ? '✓ 优化后造价已控制在目标预算内'
            : '⚠ 较目标预算尚超支，建议继续勾选减配优化项'
      }
      const targetFill = diffCny <= 0 ? softGreenFill : alertFill
      targetRow.eachCell({ includeEmpty: true }, (cell, colNumber) => {
        cell.fill = targetFill
        cell.font = { bold: true, color: { argb: 'FF1E222A' } }
        cell.border = borderThin
        if (colNumber === 1 || colNumber === 2) {
          cell.alignment = { horizontal: 'center', vertical: 'middle' }
        } else if (colNumber === 4) {
          cell.numFmt = '¥#,##0'
          cell.alignment = { horizontal: 'right', vertical: 'middle' }
        } else if (colNumber === 5) {
          cell.numFmt = '+¥#,##0;-¥#,##0;¥0'
          cell.font = { bold: true, color: { argb: diffCny <= 0 ? 'FF1F6B3B' : 'FFB42318' } }
          cell.alignment = { horizontal: 'right', vertical: 'middle' }
        } else {
          cell.alignment = { vertical: 'middle', wrapText: true }
        }
      })
    }
  }

  // =========================================================================
  // Sheet 2: 分项主材参考单价明细（工程量动态联动 Sheet 1 $B$4，小计 =D*F）
  // =========================================================================
  const s2 = wb.addWorksheet('核心主材估算明细')
  applyBrandHeaderFooter(s2)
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
  applyBrandHeaderFooter(s3)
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
  applyBrandHeaderFooter(s4)
  s4.columns = [
    { width: 18 },
    { width: 12 },
    { width: 12 },
    { width: 12 },
    { width: 12 },
    { width: 12 },
    { width: 10 },
    { width: 52 }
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
  const extraBriefMepRows = buildBriefMepRows(brief)
  const combinedMepRows: ExtraMepRow[] = [
    ...bomData.mepSchedule.map((m) => ({
      zone: m.zone,
      switches: m.switches,
      outlets5Hole: m.outlets5Hole,
      outlets16A: m.outlets16A,
      lanPorts: m.lanPorts,
      waterColdHot: m.waterColdHot,
      floorDrains: m.floorDrains,
      notes: m.notes
    })),
    ...extraBriefMepRows
  ]
  combinedMepRows.forEach((m, i) => {
    const r = s4.getRow(2 + i)
    r.values = [m.zone, m.switches, m.outlets5Hole, m.outlets16A, m.lanPorts, m.waterColdHot, m.floorDrains, m.notes]
    const isBriefDedicated = i >= bomData.mepSchedule.length
    r.eachCell((c, col) => {
      c.border = borderThin
      if (isBriefDedicated) {
        c.fill = softGreenFill
      } else if (i % 2 === 1) {
        c.fill = zebraFill
      }
      if (col >= 2 && col <= 7) c.alignment = { horizontal: 'center', vertical: 'middle' }
      else c.alignment = { vertical: 'middle', wrapText: true }
    })
  })
  const mEnd = 1 + combinedMepRows.length
  const s4Total = s4.getRow(mEnd + 1)
  s4Total.values = [
    '点位合计',
    { formula: `SUM(B2:B${mEnd})`, result: combinedMepRows.reduce((a, b) => a + b.switches, 0) },
    { formula: `SUM(C2:C${mEnd})`, result: combinedMepRows.reduce((a, b) => a + b.outlets5Hole, 0) },
    { formula: `SUM(D2:D${mEnd})`, result: combinedMepRows.reduce((a, b) => a + b.outlets16A, 0) },
    { formula: `SUM(E2:E${mEnd})`, result: combinedMepRows.reduce((a, b) => a + b.lanPorts, 0) },
    { formula: `SUM(F2:F${mEnd})`, result: combinedMepRows.reduce((a, b) => a + b.waterColdHot, 0) },
    { formula: `SUM(G2:G${mEnd})`, result: combinedMepRows.reduce((a, b) => a + b.floorDrains, 0) },
    extraBriefMepRows.length > 0
      ? `含 ${extraBriefMepRows.length} 项任务书业主专项水电点位，支持开工交底直接核验`
      : '以上点位支持开工水电交底直接对照核验'
  ]
  s4Total.eachCell((c, col) => {
    c.fill = brassFill
    c.font = { bold: true }
    c.border = borderThin
    if (col >= 2 && col <= 7) c.alignment = { horizontal: 'center', vertical: 'middle' }
  })

  // =========================================================================
  // Sheet 5: 主材采购与交期表（14列 × 12项核心主材，含损耗公式 + 预算小计公式）
  // =========================================================================
  const s5 = wb.addWorksheet('主材采购与交期表')
  applyBrandHeaderFooter(s5)
  s5.columns = [
    { width: 7 },
    { width: 13 },
    { width: 12 },
    { width: 32 },
    { width: 22 },
    { width: 22 },
    { width: 20 },
    { width: 10 },
    { width: 10 },
    { width: 11 },
    { width: 13 },
    { width: 14 },
    { width: 22 },
    { width: 10 }
  ]

  s5.mergeCells('A1:N1')
  s5.getCell('A1').value = `${projectTitle} · 主材采购、含损用量与交期管控表`
  s5.getCell('A1').font = { bold: true, size: 14, color: { argb: 'FF1A1D24' } }
  s5.getRow(1).height = 28

  s5.mergeCells('A2:N2')
  s5.getCell('A2').value = `风格体系：${resolvedStyleName} ｜ 公式说明：含损用量 = ROUND(净用量×(1+损耗率), 1)，预算小计 = ROUND(含损用量×参考单价, 0)，合计自动联动 Sheet 6 三件套互校。`
  s5.getCell('A2').font = { italic: true, size: 10, color: { argb: 'FF666E7A' } }
  s5.getRow(2).height = 20

  const s5Head = s5.getRow(3)
  s5Head.values = [
    '序号',
    '空间',
    '部位',
    '材料名称',
    '推荐品牌/档次',
    '型号/色号',
    '规格',
    '净用量',
    '损耗率',
    '含损用量',
    '参考单价(¥)',
    '预算小计(¥)',
    '供应商/渠道',
    '交期(天)'
  ]
  s5Head.height = 24
  s5Head.eachCell((c) => {
    c.fill = headerFill
    c.font = headerFont
    c.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true }
    c.border = borderThin
  })

  const materialProcurementRows = buildMaterialProcurementRows(areaM2, resolvedStyleName, brief)
  let s5Total = 0
  materialProcurementRows.forEach((item, idx) => {
    const rNum = 4 + idx
    const qtyWithLoss = Math.round(item.netQty * (1 + item.lossRate) * 10) / 10
    const lineSubtotal = Math.round(qtyWithLoss * item.unitPrice)
    s5Total += lineSubtotal

    const row = s5.getRow(rNum)
    row.height = 24
    row.getCell(1).value = idx + 1
    row.getCell(2).value = item.room
    row.getCell(3).value = item.part
    row.getCell(4).value = item.name
    row.getCell(5).value = item.brandTier
    row.getCell(6).value = item.modelColor
    row.getCell(7).value = item.spec
    row.getCell(8).value = item.netQty
    row.getCell(9).value = item.lossRate
    row.getCell(10).value = { formula: `ROUND(H${rNum}*(1+I${rNum}),1)`, result: qtyWithLoss }
    row.getCell(11).value = item.unitPrice
    row.getCell(12).value = { formula: `ROUND(J${rNum}*K${rNum},0)`, result: lineSubtotal }
    row.getCell(13).value = item.supplier
    row.getCell(14).value = item.leadDays

    row.eachCell((cell, col) => {
      cell.border = borderThin
      if (idx % 2 === 1) cell.fill = zebraFill
      if (col === 1 || col === 14) {
        cell.alignment = { horizontal: 'center', vertical: 'middle' }
      } else if (col === 8 || col === 10) {
        cell.numFmt = '#,##0.0'
        cell.alignment = { horizontal: 'right', vertical: 'middle' }
      } else if (col === 9) {
        cell.numFmt = '0.0%'
        cell.alignment = { horizontal: 'right', vertical: 'middle' }
      } else if (col === 11 || col === 12) {
        cell.numFmt = '¥#,##0'
        cell.alignment = { horizontal: 'right', vertical: 'middle' }
      } else {
        cell.alignment = { vertical: 'middle', wrapText: true }
      }
    })
  })

  const s5TotalRow = s5.getRow(16)
  s5TotalRow.height = 26
  s5TotalRow.getCell(1).value = '合计'
  s5TotalRow.getCell(4).value = '主材采购含损耗预算总计（自动联动 Sheet 6 三件套互校）'
  s5TotalRow.getCell(12).value = { formula: 'SUM(L4:L15)', result: s5Total }
  s5TotalRow.getCell(14).value = ''
  s5TotalRow.eachCell({ includeEmpty: true }, (c, col) => {
    c.fill = brassFill
    c.font = { bold: true, color: { argb: 'FF1E222A' } }
    c.border = borderThin
    if (col === 12) {
      c.numFmt = '¥#,##0'
      c.alignment = { horizontal: 'right', vertical: 'middle' }
    } else if (col === 1) {
      c.alignment = { horizontal: 'center', vertical: 'middle' }
    }
  })

  // =========================================================================
  // Sheet 6: 五金单列防替换表（10大关键五金锁牌 + 图纸—材料—预算三件套互校块）
  // =========================================================================
  const s6 = wb.addWorksheet('五金单列防替换表')
  applyBrandHeaderFooter(s6)
  s6.columns = [
    { width: 7 },
    { width: 14 },
    { width: 30 },
    { width: 32 },
    { width: 28 },
    { width: 8 },
    { width: 11 },
    { width: 12 },
    { width: 14 },
    { width: 42 }
  ]

  s6.mergeCells('A1:J1')
  s6.getCell('A1').value = `${projectTitle} · 五金单列防替换锁牌总表`
  s6.getCell('A1').font = { bold: true, size: 14, color: { argb: 'FF1A1D24' } }
  s6.getRow(1).height = 28

  s6.mergeCells('A2:J2')
  s6.getCell('A2').value = '五金独立锁牌清单 · 严禁施工方私自低价替换（图纸—材料—预算三件套互校）'
  s6.getCell('A2').fill = alertFill
  s6.getCell('A2').font = { bold: true, size: 11, color: { argb: 'FFB42318' } }
  s6.getCell('A2').alignment = { vertical: 'middle', horizontal: 'center' }
  s6.getCell('A2').border = borderThin
  s6.getRow(2).height = 26

  s6.mergeCells('A3:J3')
  s6.getCell('A3').value = '验收红线：所有铰链、滑轨、门锁、合页、地漏、角阀与龙头进场前均须按本表核对原厂防伪钢印与包装，设计师与业主双签字后方可安装。'
  s6.getCell('A3').font = { italic: true, size: 10, color: { argb: 'FF666E7A' } }
  s6.getRow(3).height = 20

  const s6Head = s6.getRow(4)
  s6Head.values = [
    '序号',
    '分类',
    '五金名称',
    '锁定品牌/系列',
    '材质与表面工艺',
    '单位',
    '预估数量',
    '单价(¥)',
    '小计(¥)',
    '防替换验收要点'
  ]
  s6Head.height = 24
  s6Head.eachCell((c) => {
    c.fill = headerFill
    c.font = headerFont
    c.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true }
    c.border = borderThin
  })

  const hardwareRows = buildHardwareLockRows(areaM2)
  let s6Total = 0
  hardwareRows.forEach((item, idx) => {
    const rNum = 5 + idx
    const lineTotal = item.qty * item.unitPrice
    s6Total += lineTotal

    const row = s6.getRow(rNum)
    row.height = 26
    row.getCell(1).value = idx + 1
    row.getCell(2).value = item.category
    row.getCell(3).value = item.name
    row.getCell(4).value = item.brandSeries
    row.getCell(5).value = item.materialFinish
    row.getCell(6).value = item.unit
    row.getCell(7).value = item.qty
    row.getCell(8).value = item.unitPrice
    row.getCell(9).value = { formula: `G${rNum}*H${rNum}`, result: lineTotal }
    row.getCell(10).value = item.inspectionRule

    row.eachCell((cell, col) => {
      cell.border = borderThin
      if (idx % 2 === 1) cell.fill = zebraFill
      if (col === 1 || col === 6 || col === 7) {
        cell.alignment = { horizontal: 'center', vertical: 'middle' }
      } else if (col === 8 || col === 9) {
        cell.numFmt = '¥#,##0'
        cell.alignment = { horizontal: 'right', vertical: 'middle' }
      } else {
        cell.alignment = { vertical: 'middle', wrapText: true }
      }
    })
  })

  const s6TotalRow = s6.getRow(15)
  s6TotalRow.height = 26
  s6TotalRow.getCell(1).value = '合计'
  s6TotalRow.getCell(3).value = '单列锁牌五金合计（独立列支，严禁混入施工辅材低价替换）'
  s6TotalRow.getCell(9).value = { formula: 'SUM(I5:I14)', result: s6Total }
  s6TotalRow.getCell(10).value = ''
  s6TotalRow.eachCell({ includeEmpty: true }, (c, col) => {
    c.fill = brassFill
    c.font = { bold: true, color: { argb: 'FF1E222A' } }
    c.border = borderThin
    if (col === 9) {
      c.numFmt = '¥#,##0'
      c.alignment = { horizontal: 'right', vertical: 'middle' }
    } else if (col === 1) {
      c.alignment = { horizontal: 'center', vertical: 'middle' }
    }
  })

  // Bottom: 三件套互校汇总块 (Rows 17..22)
  const luxuryTotal = Math.round(areaM2 * 3800)
  const combinedProcure = s5Total + s6Total

  s6.mergeCells('A17:J17')
  s6.getCell('A17').value = '图纸 — 材料 — 预算 三件套自动互校汇总块'
  s6.getCell('A17').fill = headerFill
  s6.getCell('A17').font = headerFont
  s6.getCell('A17').alignment = { vertical: 'middle', horizontal: 'left' }
  s6.getRow(17).height = 24

  const auditHeaderRow = s6.getRow(18)
  auditHeaderRow.height = 22
  auditHeaderRow.getCell(1).value = '项'
  auditHeaderRow.getCell(2).value = '互校维度'
  auditHeaderRow.getCell(3).value = '关联工作表来源'
  auditHeaderRow.getCell(4).value = '联动汇总金额(¥)'
  auditHeaderRow.getCell(5).value = '占推荐档总预算比'
  s6.mergeCells('F18:J18')
  auditHeaderRow.getCell(6).value = '三件套一致性校核说明'
  auditHeaderRow.eachCell({ includeEmpty: true }, (c) => {
    c.fill = zebraFill
    c.font = { bold: true, color: { argb: 'FF1E222A' } }
    c.border = borderThin
    c.alignment = { horizontal: 'center', vertical: 'middle' }
  })

  const auditRows: Array<{
    tag: string
    label: string
    source: string
    amountFormula: string
    amountResult: number
    ratioFormula: string
    ratioResult: number
    note: string | { formula: string; result: string }
    highlight?: ExcelJS.Fill
  }> = [
    {
      tag: '1',
      label: '全屋推荐档总预算',
      source: "Sheet 1 · 三档造价总览 (D13)",
      amountFormula: "'三档造价总览'!D13",
      amountResult: luxuryTotal,
      ratioFormula: '1',
      ratioResult: 1,
      note: '预算控制基准红线（修改 Sheet 1 B4 面积后本互校块同步自动重算）'
    },
    {
      tag: '2',
      label: '主材采购含损总计',
      source: "Sheet 5 · 主材采购与交期表 (L16)",
      amountFormula: "'主材采购与交期表'!L16",
      amountResult: s5Total,
      ratioFormula: 'IF(D19>0,D20/D19,0)',
      ratioResult: luxuryTotal > 0 ? s5Total / luxuryTotal : 0,
      note: '含损耗系数实时核算（建议主材占比控制在总预算 35%–60% 区间）'
    },
    {
      tag: '3',
      label: '单列锁牌五金总计',
      source: "Sheet 6 · 五金单列防替换表 (I15)",
      amountFormula: "'五金单列防替换表'!I15",
      amountResult: s6Total,
      ratioFormula: 'IF(D19>0,D21/D19,0)',
      ratioResult: luxuryTotal > 0 ? s6Total / luxuryTotal : 0,
      note: '独立锁牌五金列支，保障橱衣柜/门窗/水路耐用度，杜绝低价偷换'
    },
    {
      tag: '核',
      label: '主材+五金合计对照',
      source: 'D20 + D21 对比 D19',
      amountFormula: 'D20+D21',
      amountResult: combinedProcure,
      ratioFormula: 'IF(D19>0,D22/D19,0)',
      ratioResult: luxuryTotal > 0 ? combinedProcure / luxuryTotal : 0,
      note: {
        formula:
          'IF(D22<=D19,"✓ 主材+五金采购总额可控，剩余预算覆盖人工、水电隐蔽与软装","⚠ 主材+五金总额已超推荐档总预算，请立即复核选材单价或面积")',
        result:
          combinedProcure <= luxuryTotal
            ? '✓ 主材+五金采购总额可控，剩余预算覆盖人工、水电隐蔽与软装'
            : '⚠ 主材+五金总额已超推荐档总预算，请立即复核选材单价或面积'
      },
      highlight: combinedProcure <= luxuryTotal ? softGreenFill : alertFill
    }
  ]

  auditRows.forEach((ar, idx) => {
    const rNum = 19 + idx
    const row = s6.getRow(rNum)
    row.height = 24
    row.getCell(1).value = ar.tag
    row.getCell(2).value = ar.label
    row.getCell(3).value = ar.source
    row.getCell(4).value = { formula: ar.amountFormula, result: ar.amountResult }
    row.getCell(5).value = { formula: ar.ratioFormula, result: ar.ratioResult }
    s6.mergeCells(`F${rNum}:J${rNum}`)
    row.getCell(6).value = ar.note
    row.eachCell({ includeEmpty: true }, (c, col) => {
      c.border = borderThin
      if (ar.highlight) {
        c.fill = ar.highlight
        c.font = { bold: true, color: { argb: 'FF1E222A' } }
      }
      if (col === 1) {
        c.alignment = { horizontal: 'center', vertical: 'middle' }
      } else if (col === 4) {
        c.numFmt = '¥#,##0'
        c.alignment = { horizontal: 'right', vertical: 'middle' }
      } else if (col === 5) {
        c.numFmt = '0.0%'
        c.alignment = { horizontal: 'right', vertical: 'middle' }
      } else {
        c.alignment = { vertical: 'middle', wrapText: true }
      }
    })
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
