import type { DesignBriefIR } from './designerSopTypes'
import type {
  BatchRoomRenderItem,
  BudgetTradeoffItem,
  ClientReviewImageFeedback,
  ClientReviewPinFeedback,
  ClientReviewReceipt
} from './studioToolkitTypes'

function sanitizeSingleLine(val: unknown, maxLen = 200): string {
  if (typeof val !== 'string') return ''
  return val
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim()
    .slice(0, maxLen)
}

function sanitizeMultiline(val: unknown, maxLen = 2000): string {
  if (typeof val !== 'string') return ''
  return val
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '')
    .trim()
    .slice(0, maxLen)
}

function sanitizeStringArray(val: unknown, maxItems = 40, maxItemLen = 160): string[] {
  if (!Array.isArray(val)) return []
  const seen = new Set<string>()
  const out: string[] = []
  for (const item of val) {
    if (out.length >= maxItems) break
    const cleaned = sanitizeSingleLine(item, maxItemLen)
    if (!cleaned || seen.has(cleaned)) continue
    seen.add(cleaned)
    out.push(cleaned)
  }
  return out
}

function parseOptionalNumber(val: unknown, min: number, max: number): number | undefined {
  if (typeof val === 'number') {
    if (!Number.isFinite(val) || val < min || val > max) return undefined
    return Math.round(val * 10) / 10
  }
  if (typeof val === 'string') {
    const m = val.trim().match(/(\d+(?:\.\d+)?)/)
    if (!m) return undefined
    const n = Number(m[1])
    if (!Number.isFinite(n) || n < min || n > max) return undefined
    return Math.round(n * 10) / 10
  }
  return undefined
}

function clampPct(val: unknown): number {
  const n = typeof val === 'number' ? val : Number(val)
  if (!Number.isFinite(n)) return 50
  return Math.round(Math.max(0, Math.min(100, n)) * 100) / 100
}

function roundTo500(val: number): number {
  return Math.round(val / 500) * 500
}

function isPlainRecord(val: unknown): val is Record<string, unknown> {
  return typeof val === 'object' && val !== null && !Array.isArray(val)
}

/**
 * Generates 12 realistic residential cost trade-off levers dynamically scaled by areaM2 and brief.
 */
export function buildDefaultBudgetTradeoffs(
  brief: DesignBriefIR | null,
  areaM2 = 160
): BudgetTradeoffItem[] {
  const rawArea =
    typeof areaM2 === 'number' && Number.isFinite(areaM2) && areaM2 > 0
      ? areaM2
      : typeof brief?.areaM2 === 'number' && Number.isFinite(brief.areaM2) && brief.areaM2 > 0
        ? brief.areaM2
        : 160
  const effectiveArea = Math.max(40, Math.min(1200, rawArea))
  const scale = Math.max(0.55, Math.min(2.8, effectiveArea / 160))

  const hasPets = Boolean(brief?.mustHaves.some((m) => /宠物/.test(m)))
  const hasWine = Boolean(brief?.mustHaves.some((m) => /酒柜|藏酒/.test(m)))
  const hasKitchenAc = Boolean(
    brief?.equipmentList.some((e) => e.includes('厨房专用空调')) ||
      brief?.mustHaves.some((m) => m.includes('厨房专用空调'))
  )
  const hasFloorHeating = Boolean(brief?.equipmentList.some((e) => /地暖/.test(e)))
  const hasMirrorRedline = Boolean(
    brief?.redlines.some((r) => /镜前|射灯/.test(r)) ||
      brief?.stylePalette.lightingNote.includes('镜前')
  )
  const hasDarkBath = Boolean(brief?.mustHaves.some((m) => /阴面卫生间|干湿分离/.test(m)))
  const styleLabel = brief?.stylePalette.styleName || '全案定制风格'

  return [
    {
      id: 'tradeoff-floor-herringbone',
      category: '地面',
      title: '实木人字拼地板 → 一线强化人字拼地板',
      baselineSpec: `进口三层实木复合人字拼地板（约 ${Math.round(effectiveArea * 0.65)} ㎡，含自流平及 12% 拼花损耗）`,
      downgradeSpec: '一线大牌高耐磨强化人字拼地板（视觉纹理接近，维护成本低）',
      deltaCny: roundTo500(-28000 * scale),
      applied: false,
      note: hasPets
        ? '任务书含宠物同住，高耐磨强化地板比软木实木更抗抓挠且兼顾性价比'
        : `保留「${styleLabel}」拼花视觉调性，同时降低地板材料与损耗成本`
    },
    {
      id: 'tradeoff-wine-cabinet',
      category: '木作定制',
      title: '恒温大酒柜 → 常规防尘展示酒柜',
      baselineSpec: '全嵌入式双温区压缩机恒温大酒柜 + 铝框超白玻璃高定门板',
      downgradeSpec: '定制常规防尘展示酒柜 + 局部预留独立台式小酒柜电源位',
      deltaCny: roundTo500(-22000 * Math.max(0.85, Math.min(1.6, scale))),
      applied: false,
      note: hasWine
        ? '保留任务书大酒柜展示气场与藏品收纳，仅剥离昂贵嵌入式双温区压缩机模块'
        : '大幅降低非高频恒温设备购置与散热检修节点造价'
    },
    {
      id: 'tradeoff-hardware-tier',
      category: '五金卫浴',
      title: '全进口五金 → 高频区进口 + 次要区国产一线',
      baselineSpec: '全屋橱柜/衣帽间/储物柜 100% 进口百隆（Blum）/海蒂诗阻尼五金',
      downgradeSpec: '厨房与主卧高频拉篮/抽屉锁定百隆，客卧/吊柜/次要储物改用东泰/悍高一线阻尼',
      deltaCny: roundTo500(-14000 * scale),
      applied: false,
      note: '坚持「高频锁进口、低频控预算」，施工五金防替换单列管理不受影响'
    },
    {
      id: 'tradeoff-microcement',
      category: '地面',
      title: '全屋微水泥 → 仅公区微水泥 + 卧室乳胶漆',
      baselineSpec: `客餐厅/走道/卧室通刷进口双组分微水泥及艺术漆（约 ${Math.round(effectiveArea * 1.4)} ㎡）`,
      downgradeSpec: '仅保留玄关/客厅核心背景微水泥质感，卧室与次要墙面改用高品质蛋壳光乳胶漆',
      deltaCny: roundTo500(-32000 * scale),
      applied: false,
      note: '主视觉面零降级，且蛋壳光乳胶漆后期局部修补挂画钉孔更便捷'
    },
    {
      id: 'tradeoff-smart-dimming',
      category: '智能灯光',
      title: '全屋智能调光 → 仅客餐厅智能开关',
      baselineSpec: '全屋 DALI/Zigbee 恒流深度调光驱动 + 全部空间场景面板与人体传感',
      downgradeSpec: '仅客餐厅核心氛围区配置智能调光开关，卧室与次要空间采用标准零火智能/双控开关',
      deltaCny: roundTo500(-16000 * scale),
      applied: false,
      note: hasMirrorRedline
        ? '控费时务必完整保留卫生间镜前高显指柔光灯带，严禁回退为顶射灯'
        : '保留最常用的公区回家/会客/观影场景切换，省去大量调光电源与调试费'
    },
    {
      id: 'tradeoff-sintered-stone',
      category: '软装石材',
      title: '进口岩板岛台与背景 → 国产一线岩板',
      baselineSpec: '意大利进口拉米娜/德赛斯 12mm 通体岩板（岛台、餐台及背景墙面）',
      downgradeSpec: '国产一线大牌 12mm 高密通体岩板（同色系哑光肌理，含倒角加工与安装）',
      deltaCny: roundTo500(-18500 * Math.max(0.8, Math.min(1.8, scale))),
      applied: false,
      note: '日常抗污耐高温性能接近，显著缩短进口板材订货周期与异形加工费'
    },
    {
      id: 'tradeoff-kitchen-ac',
      category: '暖通设备',
      title: '厨房专用空调 → 暂缓安装仅预留电源',
      baselineSpec: '防油烟厨房专用嵌入式内机 + 独立冷凝排水与防油过滤网安装',
      downgradeSpec: '本期暂缓购机，吊顶内预留 16A 专线、检修口及冷凝水管位便于后期加装',
      deltaCny: -9500,
      applied: false,
      note: hasKitchenAc
        ? '任务书已明确中厨高频爆炒需要厨房空调，非预算极端吃紧不建议勾选此项'
        : '适合低频开火家庭，预留管线即可保留后期升级弹性'
    },
    {
      id: 'tradeoff-hvac-vrf',
      category: '暖通设备',
      title: '中央空调一拖五 → 客厅风管机 + 卧室挂机',
      baselineSpec: '全屋直流变频多联机中央空调（一拖五/六，全隐藏吊顶风口）',
      downgradeSpec: '客餐厅保留美观一拖一风管机，卧室改用一级能效静音壁挂空调（免局部下吊）',
      deltaCny: roundTo500(-24000 * Math.max(0.75, Math.min(1.9, scale))),
      applied: false,
      note: '不仅节省暖通设备款，同时释放卧室局部净高并减少木工吊顶面积'
    },
    {
      id: 'tradeoff-floor-heating',
      category: '暖通设备',
      title: '全屋水地暖 → 保留核心公区 / 暂缓实施',
      baselineSpec: `全屋进口壁挂炉 + 阻氧管水地暖全覆盖（含回填找平，约 ${Math.round(effectiveArea * 0.78)} ㎡）`,
      downgradeSpec: '仅保留客餐厅与主卫采暖，或结合空调制热暂缓全屋水地暖铺设',
      deltaCny: roundTo500(-29000 * scale),
      applied: false,
      note: hasFloorHeating
        ? '任务书设备清单包含全屋地暖，减配前需与家人充分确认冬季采暖舒适度预期'
        : '同步节省约 60–80mm 地面抬高净空与回填人工费'
    },
    {
      id: 'tradeoff-shower-screen',
      category: '五金卫浴',
      title: '定制极简全景淋浴屏 → 标准窄边淋浴房',
      baselineSpec: '非标预埋槽极窄金属框通顶全景玻璃淋浴屏（定制防爆超白玻璃）',
      downgradeSpec: '一线品牌标准极窄边成品淋浴房（3C 认证钢化玻璃 + 防爆膜）',
      deltaCny: roundTo500(-8500 * Math.max(0.85, Math.min(1.8, scale))),
      applied: false,
      note: hasDarkBath
        ? '严格保留干湿分离与挡水密封要求，标准窄边成品房工期更短且防水更稳妥'
        : '降低非标玻璃测量定制误差与超高电梯搬运风险'
    },
    {
      id: 'tradeoff-magnetic-track',
      category: '智能灯光',
      title: '无主灯全预埋磁吸 → 明装极简轨道',
      baselineSpec: '全屋大平顶满吊 + 无边框预埋磁吸轨道（含精准开槽、抗裂网与多次批灰）',
      downgradeSpec: '局部边吊 + 明装超薄 6mm 极简线性轨道，减少满吊石膏板与人工损耗',
      deltaCny: roundTo500(-15000 * scale),
      applied: false,
      note: '兼顾极简线条观感与净高保留，同时显著降低天花石膏板开裂风险'
    },
    {
      id: 'tradeoff-invisible-doors',
      category: '木作定制',
      title: '定制全屋实木踢脚与隐形门 → 局部标准木门',
      baselineSpec: '全屋 4–5 樘通顶隐形门 + 暗藏实木极窄踢脚线 + 全墙护墙收口',
      downgradeSpec: '仅客厅主背景保留 1 樘隐形门，其余卧室与卫浴改用极简窄边标准静音木门 + 成品极窄金属踢脚',
      deltaCny: roundTo500(-19000 * Math.max(0.75, Math.min(1.8, scale))),
      applied: false,
      note: '避开隐形门长期高频开合易脏污变形痛点，隔音密封性能反而更稳定'
    }
  ]
}

/**
 * Deterministically builds 8-9 tailored room shot cards from DesignBriefIR,
 * faithfully enforcing redlines, style palette, and functional must-haves.
 */
export function buildBatchRoomMatrixFromBrief(brief: DesignBriefIR | null): BatchRoomRenderItem[] {
  const style = brief?.stylePalette.styleName || '轻法式现代雅致'
  const colors = brief?.stylePalette.colors?.length
    ? brief.stylePalette.colors.join('、')
    : '暖白色、浅灰色、温润木色'
  const materials = brief?.stylePalette.materials?.length
    ? brief.stylePalette.materials.slice(0, 2).join('，')
    : '暖白蛋壳光墙漆、木饰面与哑光天然石材'

  const redlines = brief?.redlines ?? []
  const mustHaves = brief?.mustHaves ?? []
  const equipment = brief?.equipmentList ?? []

  const hasClosedKitchen =
    redlines.some((r) => /开放式厨房/.test(r)) || mustHaves.some((m) => /封闭式/.test(m))
  const hasStoveSinkSwap = mustHaves.some((m) => /对调/.test(m))
  const hasKitchenAc =
    equipment.some((e) => /厨房.*空调/.test(e)) || mustHaves.some((m) => /厨房.*空调/.test(m))
  const hasNoBedroomTv = redlines.some((r) => /电视|视听/.test(r))
  const hasNoProjector = redlines.some((r) => /投影/.test(r))
  const hasNoFishTank = redlines.some((r) => /鱼缸/.test(r))
  const hasMirrorStrip =
    redlines.some((r) => /镜前|射灯/.test(r)) ||
    Boolean(brief?.stylePalette.lightingNote.includes('镜前'))
  const hasNoVanityDesk = redlines.some((r) => /梳妆台/.test(r))

  const hasWineCabinet = mustHaves.some((m) => /酒柜|藏酒/.test(m))
  const hasDisplayCabinet = mustHaves.some((m) => /收藏|展示/.test(m))
  const hasSixDining = mustHaves.some((m) => /6人|餐桌/.test(m))
  const hasWalkInCloset = mustHaves.some((m) => /衣帽间/.test(m))
  const hasBedSofa = mustHaves.some((m) => /床尾.*沙发|休闲沙发/.test(m))
  const hasDualDeskStudy = mustHaves.some((m) => /两张书桌|双桌|3人|多人/.test(m))
  const hasPiano = mustHaves.some((m) => /钢琴/.test(m))
  const hasBigShoeCabinet = mustHaves.some((m) => /鞋柜|20\+双|长筒靴/.test(m))
  const hasPets = mustHaves.some((m) => /宠物/.test(m))
  const hasDarkBathWiden = mustHaves.some((m) => /阴面卫生间|干湿分离|暗卫/.test(m))
  const hasBalcony = mustHaves.some((m) => /阳台|鲜切花|绿植/.test(m))
  const hasWallArt = mustHaves.some((m) => /挂画|墙面承重/.test(m))
  const hasSmartDimming =
    equipment.some((e) => /调光|智能开关/.test(e)) ||
    Boolean(brief?.stylePalette.lightingNote.includes('调光'))

  const publicRedlineGuard = [
    hasNoProjector ? '严禁出现投影仪或投影幕布' : '',
    hasNoFishTank ? '严禁出现鱼缸' : ''
  ]
    .filter(Boolean)
    .join('，')

  const kitchenRedlineClause = hasClosedKitchen
    ? '严格封闭式中式厨房（配备细框长虹/超白玻璃联动移门隔绝油烟，严禁做成开放式厨房）'
    : '通透高效现代中厨布局'

  const kitchenDetailClause = [
    hasStoveSinkSwap ? '炉灶与水槽位置对调形成流畅洗切炒黄金三角' : '高效洗切炒台面动线',
    hasKitchenAc ? '吊顶预留厨房专用空调出风口' : '',
    '强吸力油烟机、防油污哑光大砖与嵌入式蒸烤箱洗碗机'
  ]
    .filter(Boolean)
    .join('，')

  return [
    {
      id: 'shot-entry',
      roomName: '入户玄关',
      angleLabel: '推门迎宾正视视角',
      prompt: `室内建筑摄影写实效果图，${style}风格入户玄关，主色系${colors}，核心材质${materials}。${
        hasBigShoeCabinet
          ? '定制通顶大容量玄关鞋柜（容纳20+双鞋及独立长筒靴高格），中部镂空暖光随手台用于放置口罩、充电宝与钥匙，底部留空常鞋位配感应洗地灯带'
          : '通顶极简定制玄关柜配换鞋凳与中部随手置物暖光镂空台'
      }，柔和3000K迎宾层次光效，真实自然材质肌理，建筑广角透视。`,
      selected: hasBigShoeCabinet || !brief,
      status: 'idle'
    },
    {
      id: 'shot-living',
      roomName: '客厅公区',
      angleLabel: '客厅主景广角视角',
      prompt: `室内建筑摄影写实效果图，${style}风格大宅客厅主景，主色系${colors}，核心材质${materials}。${
        hasWineCabinet || hasDisplayCabinet
          ? '侧墙延伸精致防尘收藏品展示柜与独立大酒柜视觉呼应，超白玻璃门内置柔光层板灯'
          : '舒展大气的会客沙发区与精致留白背景墙'
      }。${
        hasPets
          ? '地面采用宠物友好防滑耐磨人字拼纹理，沙发选用耐抓易清洁高定面料，保留通畅洄游动线'
          : '精选低饱和艺术布艺沙发与天然石材茶几'
      }。${hasWallArt ? '墙面预留承重挂画轨道与精选艺术装饰画。' : ''}${
        hasSmartDimming ? '智能多回路柔和防眩光照明层次丰富。' : '柔和自然采光叠加温润间接灯带。'
      }${publicRedlineGuard ? `严格约束：${publicRedlineGuard}。` : ''}`,
      selected: true,
      status: 'idle'
    },
    {
      id: 'shot-dining',
      roomName: '餐厅与酒柜',
      angleLabel: '餐厅望向大酒柜与中厨视角',
      prompt: `室内建筑摄影写实效果图，${style}风格餐厅公区，主色系${colors}。${
        hasSixDining
          ? '居中摆放宽敞 6 人日常家庭大餐桌，满足高频每日三餐聚餐动线'
          : '雅致家庭大餐桌配简约艺术吊灯'
      }；${
        hasWineCabinet
          ? '整面定制独立大酒柜与防尘藏酒展示立面，温润灯带勾勒酒格与杯具陈列'
          : '一体式餐边水吧高柜收纳整洁'
      }；旁侧衔接${
        hasClosedKitchen
          ? '封闭式中厨细框玻璃移门，兼顾通透采光与完全隔绝油烟（绝非开放式厨房）'
          : '高效备餐厨房入口'
      }。${publicRedlineGuard ? `严格约束：${publicRedlineGuard}。` : ''}`,
      selected: true,
      status: 'idle'
    },
    {
      id: 'shot-kitchen',
      roomName: '中式厨房',
      angleLabel: '封闭中厨操作台透视视角',
      prompt: `室内建筑摄影写实效果图，${style}风格${kitchenRedlineClause}，配色与全屋${colors}协调统一。${kitchenDetailClause}，零渗透岩板台面配橱柜底部操作灯带，干净利落易清洁，写实建筑室内光线。`,
      selected: true,
      status: 'idle'
    },
    {
      id: 'shot-master-bed',
      roomName: '主卧套房',
      angleLabel: '主卧静谧全景视角',
      prompt: `室内建筑摄影写实效果图，${style}风格静谧主卧套房，主色系${colors}，核心材质${materials}。${
        hasNoBedroomTv
          ? '严格约束：床尾对面墙面严禁出现任何电视机、投影仪或视听屏幕，保持纯粹克制的护墙板线条与艺术留白；'
          : '柔和舒缓的卧室休憩立面；'
      }${
        hasBedSofa ? '床尾优雅配置一张轻盈休闲阅读沙发；' : ''
      }${
        hasNoVanityDesk ? '卧室不设独立梳妆台，释放更宽敞的步行与收纳尺度；' : ''
      }3000K 柔和防眩床头壁灯与暗藏窗帘盒灯带，静谧高级睡眠氛围。`,
      selected: true,
      status: 'idle'
    },
    {
      id: 'shot-closet',
      roomName: '步入式衣帽间',
      angleLabel: '衣帽间收纳轴线视角',
      prompt: `室内建筑摄影写实效果图，${style}风格${
        hasWalkInCloset ? '独立步入式衣帽间' : '主卧一体化高定衣帽区'
      }，主色系${colors}。内部采用精细多隔断分类收纳（长短挂衣区、叠放抽屉、饰品玻璃中岛格与箱包高格），嵌入高显指 3500K 柔和柜内感应灯带，温润木纹与肤感烤漆门板交融。`,
      selected: hasWalkInCloset,
      status: 'idle'
    },
    {
      id: 'shot-study',
      roomName: '多功能书房',
      angleLabel: hasPiano ? '双桌书房与立式钢琴视角' : '静谧书房办公视角',
      prompt: `室内建筑摄影写实效果图，${style}风格多功能书房，主色系${colors}。${
        hasDualDeskStudy
          ? '宽敞布局同时容纳两张独立书桌，支持 3 人并行学习办公，互不干扰且储书墙井然有序'
          : '定制长书桌与通顶书架展示墙'
      }；${
        hasPiano
          ? '在远离空调直吹与直射阳光的独立墙面专设一台立式钢琴摆放位，搭配吸音木饰面与柔和乐谱阅读照明'
          : '引入自然采光与安静阅读角'
      }。`,
      selected: true,
      status: 'idle'
    },
    {
      id: 'shot-bath',
      roomName: hasDarkBathWiden ? '扩宽主卫与干湿分离' : '主卫干湿分离空间',
      angleLabel: '镜前梳妆与洗漱台视角',
      prompt: `室内建筑摄影写实效果图，${style}风格高品质卫浴空间，主色系${colors}。${
        hasDarkBathWiden
          ? '扩宽阴面暗卫空间尺度，严格实现干湿分离（独立淋浴区+宽敞干区洗漱台），大面积浅色哑光石材提亮空间'
          : '严格干湿分离卫浴布局，石材台盆与壁龛收纳精致克制'
      }。${
        hasMirrorStrip
          ? '严格灯光红线：化妆镜四周采用高显指 Ra95+ 柔光防雾镜前灯带提供均匀面光，镜子正上方天花严禁出现任何刺眼顶射灯！'
          : '配置防雾柔光镜前灯带与均匀防眩基础照明。'
      }`,
      selected: true,
      status: 'idle'
    },
    {
      id: 'shot-balcony',
      roomName: '多功能景观阳台',
      angleLabel: '阳台花台与休闲区视角',
      prompt: `室内建筑摄影写实效果图，${style}风格多功能阳台，与客餐厅${colors}色调自然衔接。一侧隐蔽式家政晾晒与洗烘高柜整洁收口，另一侧打造阳光休闲单椅角落与专属绿植鲜切花打理花台，自然日光穿透薄纱帘洒在防滑哑光砖面。`,
      selected: hasBalcony,
      status: 'idle'
    }
  ]
}

/**
 * Safely extracts and validates a `[DW_REVIEW_V1]...[/DW_REVIEW_V1]` JSON receipt (or raw JSON),
 * clamping all pin coordinates to 0..100 and sanitizing every string field.
 */
export function parseClientReviewReceipt(rawText: string): ClientReviewReceipt | null {
  if (typeof rawText !== 'string' || !rawText.trim()) return null

  const taggedMatch = rawText.match(/\[DW_REVIEW_V1\]([\s\S]*?)\[\/DW_REVIEW_V1\]/i)
  let jsonCandidate = ''
  if (taggedMatch && taggedMatch[1]) {
    jsonCandidate = taggedMatch[1].trim()
  } else {
    const trimmed = rawText.trim()
    if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
      jsonCandidate = trimmed
    } else {
      const start = trimmed.indexOf('{')
      const end = trimmed.lastIndexOf('}')
      if (start !== -1 && end > start) {
        jsonCandidate = trimmed.slice(start, end + 1)
      }
    }
  }

  if (!jsonCandidate) return null

  let parsed: unknown
  try {
    parsed = JSON.parse(jsonCandidate)
  } catch {
    return null
  }

  if (!isPlainRecord(parsed)) return null
  if (parsed.version !== 1) return null
  if (!Array.isArray(parsed.items)) return null

  const projectTitle = sanitizeSingleLine(parsed.projectTitle, 120) || '未命名设计方案'
  const reviewerName = sanitizeSingleLine(parsed.reviewerName, 60)
  const overallNote = sanitizeMultiline(parsed.overallNote, 2000)
  const rawSubmitted = sanitizeSingleLine(parsed.submittedAt, 64)
  const submittedAt =
    rawSubmitted && !Number.isNaN(Date.parse(rawSubmitted))
      ? rawSubmitted
      : new Date().toISOString()

  const items: ClientReviewImageFeedback[] = []
  const cappedItems = parsed.items.slice(0, 200)

  for (let i = 0; i < cappedItems.length; i++) {
    const rawItem = cappedItems[i]
    if (!isPlainRecord(rawItem)) continue

    const rawIndex = rawItem.index
    const index =
      typeof rawIndex === 'number' && Number.isInteger(rawIndex) && rawIndex >= 0 ? rawIndex : i

    const title = sanitizeSingleLine(rawItem.title, 120) || `空间效果图 ${i + 1}`
    const statusRaw = rawItem.status
    const status: ClientReviewImageFeedback['status'] =
      statusRaw === 'approved' || statusRaw === 'revise' || statusRaw === 'pending'
        ? statusRaw
        : 'pending'

    const comment = sanitizeMultiline(rawItem.comment, 1000)
    const pins: ClientReviewPinFeedback[] = []

    if (Array.isArray(rawItem.pins)) {
      for (const rawPin of rawItem.pins.slice(0, 50)) {
        if (!isPlainRecord(rawPin)) continue
        const xPct = clampPct(rawPin.xPct)
        const yPct = clampPct(rawPin.yPct)
        const note = sanitizeMultiline(rawPin.note, 500) || '局部修改标注'
        pins.push({ xPct, yPct, note })
      }
    }

    const item: ClientReviewImageFeedback = {
      index,
      title,
      status,
      pins
    }
    if (comment) {
      item.comment = comment
    }
    items.push(item)
  }

  const receipt: ClientReviewReceipt = {
    version: 1,
    projectTitle,
    submittedAt,
    items
  }
  if (reviewerName) receipt.reviewerName = reviewerName
  if (overallNote) receipt.overallNote = overallNote

  return receipt
}

/**
 * Encodes an interactive mobile questionnaire payload into a `[DW_INTAKE_V1]...[/DW_INTAKE_V1]` receipt block.
 */
export function encodeInteractiveIntakeReceipt(payload: Record<string, unknown>): string {
  const safePayload = isPlainRecord(payload) ? payload : {}
  const normalized: Record<string, unknown> = {
    version: 1,
    ...safePayload
  }
  return `[DW_INTAKE_V1]\n${JSON.stringify(normalized)}\n[/DW_INTAKE_V1]`
}

/**
 * Parses a `[DW_INTAKE_V1]...[/DW_INTAKE_V1]` receipt emitted by the mobile client questionnaire
 * into a lossless `Partial<DesignBriefIR>` object. Returns `null` if no valid receipt block exists.
 */
export function parseInteractiveIntakeReceipt(rawText: string): Partial<DesignBriefIR> | null {
  if (typeof rawText !== 'string' || !rawText.trim()) return null

  const match = rawText.match(/\[DW_INTAKE_V1\]([\s\S]*?)\[\/DW_INTAKE_V1\]/i)
  if (!match || !match[1]) return null

  let parsed: unknown
  try {
    parsed = JSON.parse(match[1].trim())
  } catch {
    return null
  }

  if (!isPlainRecord(parsed)) return null
  if (parsed.version !== undefined && parsed.version !== 1) return null

  const clientName = sanitizeSingleLine(parsed.clientName, 60)
  const projectLocation = sanitizeSingleLine(parsed.projectLocation, 140)
  const areaM2 = parseOptionalNumber(parsed.areaM2, 10, 10000)
  const budgetWan = parseOptionalNumber(parsed.budgetWan, 1, 10000)
  const roomLayout = sanitizeSingleLine(parsed.roomLayout, 60)
  const propertyType = sanitizeSingleLine(parsed.propertyType, 60)
  const floorInfo = sanitizeSingleLine(parsed.floorInfo, 80)
  const handoverDate = sanitizeSingleLine(parsed.handoverDate, 60)
  const moveInDate = sanitizeSingleLine(parsed.moveInDate, 60)
  const serviceYears = sanitizeSingleLine(parsed.serviceYears, 60)

  const residents = sanitizeSingleLine(parsed.residents, 160)
  const decisionMaker = sanitizeSingleLine(parsed.decisionMaker, 160)
  const existingResources = sanitizeSingleLine(parsed.existingResources, 300)
  const references = sanitizeSingleLine(parsed.references, 300)
  const extraNotes = sanitizeMultiline(parsed.extraNotes, 1200)

  // Redlines (preset toggles + custom redlines)
  const redlines = sanitizeStringArray(parsed.redlines, 30, 160)
  const customRedline = sanitizeMultiline(parsed.customRedline, 400)
  if (customRedline) {
    const parts = customRedline
      .split(/[\n；;，,]+/)
      .map((s) => sanitizeSingleLine(s, 140))
      .filter(Boolean)
    for (const part of parts) {
      if (!redlines.includes(part)) {
        redlines.push(part)
      }
    }
  }

  const mustHaves = sanitizeStringArray(parsed.mustHaves, 40, 160)
  const equipmentList = sanitizeStringArray(parsed.equipmentList, 40, 120)

  // Style palette (supports both flat fields and nested stylePalette)
  const rawPalette = isPlainRecord(parsed.stylePalette) ? parsed.stylePalette : {}
  const stylesArr = sanitizeStringArray(parsed.styles, 8, 40)
  const styleName =
    sanitizeSingleLine(rawPalette.styleName, 120) ||
    sanitizeSingleLine(parsed.styleName, 120) ||
    (stylesArr.length > 0 ? stylesArr.join(' · ') : '')

  const colors = sanitizeStringArray(
    Array.isArray(rawPalette.colors) ? rawPalette.colors : parsed.colors,
    12,
    40
  )

  const lightingPrefs = sanitizeStringArray(parsed.lightingPrefs, 10, 120)
  const lightingNote =
    sanitizeSingleLine(rawPalette.lightingNote, 300) ||
    sanitizeSingleLine(parsed.lightingNote, 300) ||
    (lightingPrefs.length > 0 ? lightingPrefs.join('；') : '')

  const materials = sanitizeStringArray(
    Array.isArray(rawPalette.materials) ? rawPalette.materials : parsed.materials,
    12,
    140
  )

  // Nine dimensions (supports nested nineDimensions plus direct fields; leaves genuinely missing ones empty)
  const rawNine = isPlainRecord(parsed.nineDimensions) ? parsed.nineDimensions : {}
  const pickDim = (key: keyof DesignBriefIR['nineDimensions']): string =>
    sanitizeMultiline(rawNine[key], 500)

  const nineDimensions: DesignBriefIR['nineDimensions'] = {
    budget:
      pickDim('budget') ||
      (budgetWan !== undefined
        ? `总预算约 ${budgetWan} 万元（建议预留 10% 不可预见金用于主材升级与隐蔽收口）`
        : ''),
    timeline:
      pickDim('timeline') ||
      (handoverDate || moveInDate || serviceYears
        ? [
            handoverDate ? `交房：${handoverDate}` : '',
            moveInDate ? `计划入住：${moveInDate}` : '',
            serviceYears ? `预计居住：${serviceYears}` : ''
          ]
            .filter(Boolean)
            .join(' ｜ ')
        : ''),
    decisionMaker: pickDim('decisionMaker') || decisionMaker,
    existingResources: pickDim('existingResources') || existingResources,
    references:
      pickDim('references') ||
      references ||
      (styleName
        ? `以「${styleName}」为基调${colors.length > 0 ? `，偏好${colors.join('、')}配色` : ''}`
        : ''),
    peopleAndTime: pickDim('peopleAndTime') || residents,
    circulationAndHabits:
      pickDim('circulationAndHabits') ||
      [
        ...mustHaves.filter((m) => /中厨|餐桌|书房|卫生间|阳台|动线/.test(m)),
        lightingNote,
        extraNotes ? `补充说明：${extraNotes}` : ''
      ]
        .filter(Boolean)
        .join('；'),
    storageAndItems:
      pickDim('storageAndItems') ||
      mustHaves
        .filter((m) => /鞋柜|酒柜|收藏|衣帽间|钢琴|挂画|收纳/.test(m))
        .join('；'),
    aestheticsAndRedlines:
      pickDim('aestheticsAndRedlines') ||
      [
        styleName ? `${styleName}${colors.length > 0 ? `（${colors.join(' / ')}）` : ''}` : '',
        redlines.length > 0 ? `硬性红线 ${redlines.length} 条：${redlines.join('；')}` : ''
      ]
        .filter(Boolean)
        .join('；')
  }

  const partial: Partial<DesignBriefIR> = {
    nineDimensions,
    stylePalette: {
      styleName,
      colors,
      lightingNote,
      materials
    },
    redlines,
    mustHaves,
    equipmentList
  }

  if (clientName) partial.clientName = clientName
  if (projectLocation) partial.projectLocation = projectLocation
  if (areaM2 !== undefined) partial.areaM2 = areaM2
  if (budgetWan !== undefined) partial.budgetWan = budgetWan
  if (roomLayout) partial.roomLayout = roomLayout
  if (propertyType) partial.propertyType = propertyType
  if (floorInfo) partial.floorInfo = floorInfo
  if (handoverDate) partial.handoverDate = handoverDate
  if (moveInDate) partial.moveInDate = moveInDate
  if (serviceYears) partial.serviceYears = serviceYears

  return partial
}
