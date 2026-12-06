import type { DesignBriefIR } from './designerSopTypes'
import type {
  BatchRoomRenderItem, BudgetTradeoffCategory, BudgetTradeoffItem,
  ClientReviewImageFeedback, ClientReviewPinFeedback, ClientReviewReceipt
} from './studioToolkitTypes'

const isPlainRecord = (val: unknown): val is Record<string, unknown> =>
  typeof val === 'object' && val !== null && !Array.isArray(val)

const roundTo500 = (val: number): number => Math.round(val / 500) * 500

const sanitizeSingleLine = (val: unknown, maxLen = 200): string =>
  typeof val === 'string' ? val.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s{2,}/g, ' ').trim().slice(0, maxLen) : ''

const sanitizeMultiline = (val: unknown, maxLen = 2000): string =>
  typeof val === 'string' ? val.replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').trim().slice(0, maxLen) : ''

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
  let n: number
  if (typeof val === 'number') n = val
  else if (typeof val === 'string') {
    const m = val.trim().match(/(\d+(?:\.\d+)?)/)
    if (!m) return undefined
    n = Number(m[1])
  } else return undefined
  return Number.isFinite(n) && n >= min && n <= max ? Math.round(n * 10) / 10 : undefined
}

export function clampPct(val: unknown): number {
  let n: number
  if (typeof val === 'number') n = val
  else if (typeof val === 'string') {
    const trimmed = val.trim()
    if (!trimmed) return 50
    n = Number(trimmed)
  } else return 50
  if (!Number.isFinite(n)) return 50
  return Math.round(Math.max(0, Math.min(100, n)) * 100) / 100
}

function scanBalancedJsonObjectEnd(rawText: string, objStart: number): number {
  if (objStart < 0 || objStart >= rawText.length || rawText[objStart] !== '{') return -1
  let depth = 0, inString = false, escaped = false
  for (let i = objStart; i < rawText.length; i++) {
    const ch = rawText[i]
    if (inString) {
      if (escaped) escaped = false
      else if (ch === '\\') escaped = true
      else if (ch === '"') inString = false
      continue
    }
    if (ch === '"') inString = true
    else if (ch === '{') depth += 1
    else if (ch === '}' && --depth === 0) return i + 1
  }
  return -1
}

function tryParseValidatedObject(
  candidate: string,
  validate: (obj: Record<string, unknown>) => boolean
): Record<string, unknown> | null {
  try {
    const parsed: unknown = JSON.parse(candidate)
    if (isPlainRecord(parsed) && validate(parsed)) return parsed
  } catch { /* ignore */ }
  return null
}

function extractTaggedJsonObject(
  rawText: string,
  tagName: string,
  validate: (obj: Record<string, unknown>) => boolean
): Record<string, unknown> | null {
  const openRe = new RegExp(`\\[${tagName}\\]`, 'gi')
  const closeRe = new RegExp(`\\[\\/${tagName}\\]`, 'gi')
  const openMatches: Array<{ start: number; end: number }> = []
  const closeMatches: Array<{ start: number; end: number }> = []
  let m: RegExpExecArray | null
  while ((m = openRe.exec(rawText)) !== null) openMatches.push({ start: m.index, end: m.index + m[0].length })
  while ((m = closeRe.exec(rawText)) !== null) closeMatches.push({ start: m.index, end: m.index + m[0].length })
  if (!openMatches.length || !closeMatches.length) return null

  let lastValid: Record<string, unknown> | null = null
  let consumedUntil = 0
  for (const open of openMatches) {
    if (open.start < consumedUntil) continue
    if (!closeMatches.some((c) => c.start >= open.end)) break

    let objStart = open.end
    while (objStart < rawText.length && /\s/.test(rawText[objStart])) objStart += 1
    if (objStart < rawText.length && rawText[objStart] === '{') {
      const objEnd = scanBalancedJsonObjectEnd(rawText, objStart)
      if (objEnd > objStart) {
        const matchedClose = closeMatches.find((c) => c.start >= objEnd && rawText.slice(objEnd, c.start).trim() === '')
        if (matchedClose) {
          const parsed = tryParseValidatedObject(rawText.slice(objStart, objEnd), validate)
          if (parsed) { lastValid = parsed; consumedUntil = matchedClose.end; continue }
        }
      }
    }

    for (let ci = closeMatches.length - 1; ci >= 0; ci--) {
      const close = closeMatches[ci]
      if (close.start <= open.end) break
      const inner = rawText.slice(open.end, close.start).trim()
      if (!inner) continue
      let parsed = tryParseValidatedObject(inner, validate)
      if (!parsed) {
        const firstBrace = inner.indexOf('{'), lastBrace = inner.lastIndexOf('}')
        if (firstBrace !== -1 && lastBrace > firstBrace) parsed = tryParseValidatedObject(inner.slice(firstBrace, lastBrace + 1), validate)
      }
      if (parsed) { lastValid = parsed; consumedUntil = close.end; break }
    }
  }
  return lastValid
}

export function buildDefaultBudgetTradeoffs(brief: DesignBriefIR | null, areaM2 = 160): BudgetTradeoffItem[] {
  const rawArea = typeof areaM2 === 'number' && Number.isFinite(areaM2) && areaM2 > 0
    ? areaM2 : typeof brief?.areaM2 === 'number' && Number.isFinite(brief.areaM2) && brief.areaM2 > 0 ? brief.areaM2 : 160
  const effectiveArea = Math.max(40, Math.min(1200, rawArea))
  const scale = Math.max(0.55, Math.min(2.8, effectiveArea / 160))
  const clampS = (lo: number, hi: number): number => Math.max(lo, Math.min(hi, scale))

  const hasPets = Boolean(brief?.mustHaves.some((m) => /宠物/.test(m)))
  const hasWine = Boolean(brief?.mustHaves.some((m) => /酒柜|藏酒/.test(m)))
  const hasKitchenAc = Boolean(brief?.equipmentList.some((e) => e.includes('厨房专用空调')) || brief?.mustHaves.some((m) => m.includes('厨房专用空调')))
  const hasFloorHeating = Boolean(brief?.equipmentList.some((e) => /地暖/.test(e)))
  const hasMirrorRedline = Boolean(brief?.redlines.some((r) => /镜前|射灯/.test(r)) || brief?.stylePalette.lightingNote.includes('镜前'))
  const hasDarkBath = Boolean(brief?.mustHaves.some((m) => /阴面卫生间|干湿分离/.test(m)))
  const styleLabel = brief?.stylePalette.styleName || '全案定制风格'

  type Row = [string, BudgetTradeoffCategory, string, string, string, number, string]
  const rows: Row[] = [
    ['tradeoff-floor-herringbone', '地面', '实木人字拼地板 → 一线强化人字拼地板',
      `进口三层实木复合人字拼地板（约 ${Math.round(effectiveArea * 0.65)} ㎡，含自流平及 12% 拼花损耗）`,
      '一线大牌高耐磨强化人字拼地板（视觉纹理接近，维护成本低）', roundTo500(-28000 * scale),
      hasPets ? '任务书含宠物同住，高耐磨强化地板比软木实木更抗抓挠且兼顾性价比' : `保留「${styleLabel}」拼花视觉调性，同时降低地板材料与损耗成本`],
    ['tradeoff-wine-cabinet', '木作定制', '恒温大酒柜 → 常规防尘展示酒柜',
      '全嵌入式双温区压缩机恒温大酒柜 + 铝框超白玻璃高定门板',
      '定制常规防尘展示酒柜 + 局部预留独立台式小酒柜电源位', roundTo500(-22000 * clampS(0.85, 1.6)),
      hasWine ? '保留任务书大酒柜展示气场与藏品收纳，仅剥离昂贵嵌入式双温区压缩机模块' : '大幅降低非高频恒温设备购置与散热检修节点造价'],
    ['tradeoff-hardware-tier', '五金卫浴', '全进口五金 → 高频区进口 + 次要区国产一线',
      '全屋橱柜/衣帽间/储物柜 100% 进口百隆（Blum）/海蒂诗阻尼五金',
      '厨房与主卧高频拉篮/抽屉锁定百隆，客卧/吊柜/次要储物改用东泰/悍高一线阻尼', roundTo500(-14000 * scale),
      '坚持「高频锁进口、低频控预算」，施工五金防替换单列管理不受影响'],
    ['tradeoff-microcement', '地面', '全屋微水泥 → 仅公区微水泥 + 卧室乳胶漆',
      `客餐厅/走道/卧室通刷进口双组分微水泥及艺术漆（约 ${Math.round(effectiveArea * 1.4)} ㎡）`,
      '仅保留玄关/客厅核心背景微水泥质感，卧室与次要墙面改用高品质蛋壳光乳胶漆', roundTo500(-32000 * scale),
      '主视觉面零降级，且蛋壳光乳胶漆后期局部修补挂画钉孔更便捷'],
    ['tradeoff-smart-dimming', '智能灯光', '全屋智能调光 → 仅客餐厅智能开关',
      '全屋 DALI/Zigbee 恒流深度调光驱动 + 全部空间场景面板与人体传感',
      '仅客餐厅核心氛围区配置智能调光开关，卧室与次要空间采用标准零火智能/双控开关', roundTo500(-16000 * scale),
      hasMirrorRedline ? '控费时务必完整保留卫生间镜前高显指柔光灯带，严禁回退为顶射灯' : '保留最常用的公区回家/会客/观影场景切换，省去大量调光电源与调试费'],
    ['tradeoff-sintered-stone', '软装石材', '进口岩板岛台与背景 → 国产一线岩板',
      '意大利进口拉米娜/德赛斯 12mm 通体岩板（岛台、餐台及背景墙面）',
      '国产一线大牌 12mm 高密通体岩板（同色系哑光肌理，含倒角加工与安装）', roundTo500(-18500 * clampS(0.8, 1.8)),
      '日常抗污耐高温性能接近，显著缩短进口板材订货周期与异形加工费'],
    ['tradeoff-kitchen-ac', '暖通设备', '厨房专用空调 → 暂缓安装仅预留电源',
      '防油烟厨房专用嵌入式内机 + 独立冷凝排水与防油过滤网安装',
      '本期暂缓购机，吊顶内预留 16A 专线、检修口及冷凝水管位便于后期加装', -9500,
      hasKitchenAc ? '任务书已明确中厨高频爆炒需要厨房空调，非预算极端吃紧不建议勾选此项' : '适合低频开火家庭，预留管线即可保留后期升级弹性'],
    ['tradeoff-hvac-vrf', '暖通设备', '中央空调一拖五 → 客厅风管机 + 卧室挂机',
      '全屋直流变频多联机中央空调（一拖五/六，全隐藏吊顶风口）',
      '客餐厅保留美观一拖一风管机，卧室改用一级能效静音壁挂空调（免局部下吊）', roundTo500(-24000 * clampS(0.75, 1.9)),
      '不仅节省暖通设备款，同时释放卧室局部净高并减少木工吊顶面积'],
    ['tradeoff-floor-heating', '暖通设备', '全屋水地暖 → 保留核心公区 / 暂缓实施',
      `全屋进口壁挂炉 + 阻氧管水地暖全覆盖（含回填找平，约 ${Math.round(effectiveArea * 0.78)} ㎡）`,
      '仅保留客餐厅与主卫采暖，或结合空调制热暂缓全屋水地暖铺设', roundTo500(-29000 * scale),
      hasFloorHeating ? '任务书设备清单包含全屋地暖，减配前需与家人充分确认冬季采暖舒适度预期' : '同步节省约 60–80mm 地面抬高净空与回填人工费'],
    ['tradeoff-shower-screen', '五金卫浴', '定制极简全景淋浴屏 → 标准窄边淋浴房',
      '非标预埋槽极窄金属框通顶全景玻璃淋浴屏（定制防爆超白玻璃）',
      '一线品牌标准极窄边成品淋浴房（3C 认证钢化玻璃 + 防爆膜）', roundTo500(-8500 * clampS(0.85, 1.8)),
      hasDarkBath ? '严格保留干湿分离与挡水密封要求，标准窄边成品房工期更短且防水更稳妥' : '降低非标玻璃测量定制误差与超高电梯搬运风险'],
    ['tradeoff-magnetic-track', '智能灯光', '无主灯全预埋磁吸 → 明装极简轨道',
      '全屋大平顶满吊 + 无边框预埋磁吸轨道（含精准开槽、抗裂网与多次批灰）',
      '局部边吊 + 明装超薄 6mm 极简线性轨道，减少满吊石膏板与人工损耗', roundTo500(-15000 * scale),
      '兼顾极简线条观感与净高保留，同时显著降低天花石膏板开裂风险'],
    ['tradeoff-invisible-doors', '木作定制', '定制全屋实木踢脚与隐形门 → 局部标准木门',
      '全屋 4–5 樘通顶隐形门 + 暗藏实木极窄踢脚线 + 全墙护墙收口',
      '仅客厅主背景保留 1 樘隐形门，其余卧室与卫浴改用极简窄边标准静音木门 + 成品极窄金属踢脚', roundTo500(-19000 * clampS(0.75, 1.8)),
      '避开隐形门长期高频开合易脏污变形痛点，隔音密封性能反而更稳定']
  ]
  return rows.map(([id, category, title, baselineSpec, downgradeSpec, deltaCny, note]) =>
    ({ id, category, title, baselineSpec, downgradeSpec, deltaCny, applied: false, note }))
}

export function buildBatchRoomMatrixFromBrief(brief: DesignBriefIR | null): BatchRoomRenderItem[] {
  const style = brief?.stylePalette.styleName || '轻法式现代雅致'
  const colors = brief?.stylePalette.colors?.length ? brief.stylePalette.colors.join('、') : '暖白色、浅灰色、温润木色'
  const materials = brief?.stylePalette.materials?.length ? brief.stylePalette.materials.slice(0, 2).join('，') : '暖白蛋壳光墙漆、木饰面与哑光天然石材'
  const redlines = brief?.redlines ?? [], mustHaves = brief?.mustHaves ?? [], equipment = brief?.equipmentList ?? []
  const hasR = (re: RegExp): boolean => redlines.some((r) => re.test(r))
  const hasM = (re: RegExp): boolean => mustHaves.some((m) => re.test(m))
  const hasE = (re: RegExp): boolean => equipment.some((e) => re.test(e))

  const hasClosedKitchen = hasR(/开放式厨房/) || hasM(/封闭式/)
  const hasStoveSinkSwap = hasM(/对调/)
  const hasKitchenAc = hasE(/厨房.*空调/) || hasM(/厨房.*空调/)
  const hasNoBedroomTv = hasR(/电视|视听/), hasNoProjector = hasR(/投影/), hasNoFishTank = hasR(/鱼缸/)
  const hasMirrorStrip = hasR(/镜前|射灯/) || Boolean(brief?.stylePalette.lightingNote.includes('镜前'))
  const hasNoVanityDesk = hasR(/梳妆台/), hasWineCabinet = hasM(/酒柜|藏酒/), hasDisplayCabinet = hasM(/收藏|展示/)
  const hasSixDining = hasM(/6人|餐桌/), hasWalkInCloset = hasM(/衣帽间/), hasBedSofa = hasM(/床尾.*沙发|休闲沙发/)
  const hasDualDeskStudy = hasM(/两张书桌|双桌|3人|多人/), hasPiano = hasM(/钢琴/)
  const hasBigShoeCabinet = hasM(/鞋柜|20\+双|长筒靴/), hasPets = hasM(/宠物/)
  const hasDarkBathWiden = hasM(/阴面卫生间|干湿分离|暗卫/), hasBalcony = hasM(/阳台|鲜切花|绿植/)
  const hasWallArt = hasM(/挂画|墙面承重/)
  const hasSmartDimming = hasE(/调光|智能开关/) || Boolean(brief?.stylePalette.lightingNote.includes('调光'))

  const publicRedlineGuard = [hasNoProjector ? '严禁出现投影仪或投影幕布' : '', hasNoFishTank ? '严禁出现鱼缸' : ''].filter(Boolean).join('，')
  const kitchenRedlineClause = hasClosedKitchen ? '严格封闭式中式厨房（配备细框长虹/超白玻璃联动移门隔绝油烟，严禁做成开放式厨房）' : '通透高效现代中厨布局'
  const kitchenDetailClause = [
    hasStoveSinkSwap ? '炉灶与水槽位置对调形成流畅洗切炒黄金三角' : '高效洗切炒台面动线',
    hasKitchenAc ? '吊顶预留厨房专用空调出风口' : '',
    '强吸力油烟机、防油污哑光大砖与嵌入式蒸烤箱洗碗机'
  ].filter(Boolean).join('，')

  const shot = (id: string, roomName: string, angleLabel: string, prompt: string, selected: boolean): BatchRoomRenderItem =>
    ({ id, roomName, angleLabel, prompt, selected, status: 'idle' })

  return [
    shot('shot-entry', '入户玄关', '推门迎宾正视视角',
      `室内建筑摄影写实效果图，${style}风格入户玄关，主色系${colors}，核心材质${materials}。${hasBigShoeCabinet ? '定制通顶大容量玄关鞋柜（容纳20+双鞋及独立长筒靴高格），中部镂空暖光随手台用于放置口罩、充电宝与钥匙，底部留空常鞋位配感应洗地灯带' : '通顶极简定制玄关柜配换鞋凳与中部随手置物暖光镂空台'}，柔和3000K迎宾层次光效，真实自然材质肌理，建筑广角透视。`,
      hasBigShoeCabinet || !brief),
    shot('shot-living', '客厅公区', '客厅主景广角视角',
      `室内建筑摄影写实效果图，${style}风格大宅客厅主景，主色系${colors}，核心材质${materials}。${hasWineCabinet || hasDisplayCabinet ? '侧墙延伸精致防尘收藏品展示柜与独立大酒柜视觉呼应，超白玻璃门内置柔光层板灯' : '舒展大气的会客沙发区与精致留白背景墙'}。${hasPets ? '地面采用宠物友好防滑耐磨人字拼纹理，沙发选用耐抓易清洁高定面料，保留通畅洄游动线' : '精选低饱和艺术布艺沙发与天然石材茶几'}。${hasWallArt ? '墙面预留承重挂画轨道与精选艺术装饰画。' : ''}${hasSmartDimming ? '智能多回路柔和防眩光照明层次丰富。' : '柔和自然采光叠加温润间接灯带。'}${publicRedlineGuard ? `严格约束：${publicRedlineGuard}。` : ''}`,
      true),
    shot('shot-dining', '餐厅与酒柜', '餐厅望向大酒柜与中厨视角',
      `室内建筑摄影写实效果图，${style}风格餐厅公区，主色系${colors}。${hasSixDining ? '居中摆放宽敞 6 人日常家庭大餐桌，满足高频每日三餐聚餐动线' : '雅致家庭大餐桌配简约艺术吊灯'}；${hasWineCabinet ? '整面定制独立大酒柜与防尘藏酒展示立面，温润灯带勾勒酒格与杯具陈列' : '一体式餐边水吧高柜收纳整洁'}；旁侧衔接${hasClosedKitchen ? '封闭式中厨细框玻璃移门，兼顾通透采光与完全隔绝油烟（绝非开放式厨房）' : '高效备餐厨房入口'}。${publicRedlineGuard ? `严格约束：${publicRedlineGuard}。` : ''}`,
      true),
    shot('shot-kitchen', '中式厨房', '封闭中厨操作台透视视角',
      `室内建筑摄影写实效果图，${style}风格${kitchenRedlineClause}，配色与全屋${colors}协调统一。${kitchenDetailClause}，零渗透岩板台面配橱柜底部操作灯带，干净利落易清洁，写实建筑室内光线。`,
      true),
    shot('shot-master-bed', '主卧套房', '主卧静谧全景视角',
      `室内建筑摄影写实效果图，${style}风格静谧主卧套房，主色系${colors}，核心材质${materials}。${hasNoBedroomTv ? '严格约束：床尾对面墙面严禁出现任何电视机、投影仪或视听屏幕，保持纯粹克制的护墙板线条与艺术留白；' : '柔和舒缓的卧室休憩立面；'}${hasBedSofa ? '床尾优雅配置一张轻盈休闲阅读沙发；' : ''}${hasNoVanityDesk ? '卧室不设独立梳妆台，释放更宽敞的步行与收纳尺度；' : ''}3000K 柔和防眩床头壁灯与暗藏窗帘盒灯带，静谧高级睡眠氛围。`,
      true),
    shot('shot-closet', '步入式衣帽间', '衣帽间收纳轴线视角',
      `室内建筑摄影写实效果图，${style}风格${hasWalkInCloset ? '独立步入式衣帽间' : '主卧一体化高定衣帽区'}，主色系${colors}。内部采用精细多隔断分类收纳（长短挂衣区、叠放抽屉、饰品玻璃中岛格与箱包高格），嵌入高显指 3500K 柔和柜内感应灯带，温润木纹与肤感烤漆门板交融。`,
      hasWalkInCloset),
    shot('shot-study', '多功能书房', hasPiano ? '双桌书房与立式钢琴视角' : '静谧书房办公视角',
      `室内建筑摄影写实效果图，${style}风格多功能书房，主色系${colors}。${hasDualDeskStudy ? '宽敞布局同时容纳两张独立书桌，支持 3 人并行学习办公，互不干扰且储书墙井然有序' : '定制长书桌与通顶书架展示墙'}；${hasPiano ? '在远离空调直吹与直射阳光的独立墙面专设一台立式钢琴摆放位，搭配吸音木饰面与柔和乐谱阅读照明' : '引入自然采光与安静阅读角'}。`,
      true),
    shot('shot-bath', hasDarkBathWiden ? '扩宽主卫与干湿分离' : '主卫干湿分离空间', '镜前梳妆与洗漱台视角',
      `室内建筑摄影写实效果图，${style}风格高品质卫浴空间，主色系${colors}。${hasDarkBathWiden ? '扩宽阴面暗卫空间尺度，严格实现干湿分离（独立淋浴区+宽敞干区洗漱台），大面积浅色哑光石材提亮空间' : '严格干湿分离卫浴布局，石材台盆与壁龛收纳精致克制'}。${hasMirrorStrip ? '严格灯光红线：化妆镜四周采用高显指 Ra95+ 柔光防雾镜前灯带提供均匀面光，镜子正上方天花严禁出现任何刺眼顶射灯！' : '配置防雾柔光镜前灯带与均匀防眩基础照明。'}`,
      true),
    shot('shot-balcony', '多功能景观阳台', '阳台花台与休闲区视角',
      `室内建筑摄影写实效果图，${style}风格多功能阳台，与客餐厅${colors}色调自然衔接。一侧隐蔽式家政晾晒与洗烘高柜整洁收口，另一侧打造阳光休闲单椅角落与专属绿植鲜切花打理花台，自然日光穿透薄纱帘洒在防滑哑光砖面。`,
      hasBalcony)
  ]
}

export function parseClientReviewReceipt(rawText: string): ClientReviewReceipt | null {
  if (typeof rawText !== 'string' || !rawText.trim()) return null
  const isReviewPayload = (obj: Record<string, unknown>): boolean => obj.version === 1 && Array.isArray(obj.items)
  let parsed = extractTaggedJsonObject(rawText, 'DW_REVIEW_V1', isReviewPayload)
  if (!parsed) {
    const trimmed = rawText.trim()
    const start = trimmed.indexOf('{'), end = trimmed.lastIndexOf('}')
    if (start !== -1 && end > start) parsed = tryParseValidatedObject(trimmed.slice(start, end + 1), isReviewPayload)
  }
  if (!parsed || !Array.isArray(parsed.items)) return null

  const projectTitle = sanitizeSingleLine(parsed.projectTitle, 120) || '未命名设计方案'
  const reviewerName = sanitizeSingleLine(parsed.reviewerName, 60)
  const overallNote = sanitizeMultiline(parsed.overallNote, 2000)
  const rawSubmitted = sanitizeSingleLine(parsed.submittedAt, 64)
  const submittedAt = rawSubmitted && !Number.isNaN(Date.parse(rawSubmitted)) ? rawSubmitted : new Date().toISOString()

  const items: ClientReviewImageFeedback[] = []
  const capped = parsed.items.slice(0, 200)
  for (let i = 0; i < capped.length; i++) {
    const rawItem = capped[i]
    if (!isPlainRecord(rawItem)) continue
    const index = typeof rawItem.index === 'number' && Number.isInteger(rawItem.index) && rawItem.index >= 0 ? rawItem.index : i
    const title = sanitizeSingleLine(rawItem.title, 120) || `空间效果图 ${i + 1}`
    const status: ClientReviewImageFeedback['status'] =
      rawItem.status === 'approved' || rawItem.status === 'revise' || rawItem.status === 'pending' ? rawItem.status : 'pending'
    const comment = sanitizeMultiline(rawItem.comment, 1000)
    const pins: ClientReviewPinFeedback[] = Array.isArray(rawItem.pins)
      ? rawItem.pins.slice(0, 50).filter(isPlainRecord).map((p) => ({
          xPct: clampPct(p.xPct), yPct: clampPct(p.yPct), note: sanitizeMultiline(p.note, 500) || '局部修改标注'
        }))
      : []
    items.push({ index, title, status, pins, ...(comment ? { comment } : {}) })
  }
  return { version: 1, projectTitle, submittedAt, items, ...(reviewerName ? { reviewerName } : {}), ...(overallNote ? { overallNote } : {}) }
}

export function encodeInteractiveIntakeReceipt(payload: Record<string, unknown>): string {
  const normalized: Record<string, unknown> = { version: 1, ...(isPlainRecord(payload) ? payload : {}) }
  const safeJson = JSON.stringify(normalized).replace(/\[\/(DW_)/gi, '[\\/$1')
  return `[DW_INTAKE_V1]\n${safeJson}\n[/DW_INTAKE_V1]`
}

export function parseInteractiveIntakeReceipt(rawText: string): Partial<DesignBriefIR> | null {
  if (typeof rawText !== 'string' || !rawText.trim()) return null
  const parsed = extractTaggedJsonObject(rawText, 'DW_INTAKE_V1', (obj) => obj.version === undefined || obj.version === 1)
  if (!parsed) return null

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

  const redlines = sanitizeStringArray(parsed.redlines, 30, 160)
  const customRedline = sanitizeMultiline(parsed.customRedline, 400)
  if (customRedline) {
    for (const part of customRedline.split(/[\n；;，,]+/).map((s) => sanitizeSingleLine(s, 140)).filter(Boolean)) {
      if (!redlines.includes(part)) redlines.push(part)
    }
  }
  const mustHaves = sanitizeStringArray(parsed.mustHaves, 40, 160)
  const equipmentList = sanitizeStringArray(parsed.equipmentList, 40, 120)

  const rawPalette = isPlainRecord(parsed.stylePalette) ? parsed.stylePalette : {}
  const stylesArr = sanitizeStringArray(parsed.styles, 8, 40)
  const styleName = sanitizeSingleLine(rawPalette.styleName, 120) || sanitizeSingleLine(parsed.styleName, 120) || stylesArr.join(' · ')
  const colors = sanitizeStringArray(Array.isArray(rawPalette.colors) ? rawPalette.colors : parsed.colors, 12, 40)
  const lightingPrefs = sanitizeStringArray(parsed.lightingPrefs, 10, 120)
  const lightingNote = sanitizeSingleLine(rawPalette.lightingNote, 300) || sanitizeSingleLine(parsed.lightingNote, 300) || lightingPrefs.join('；')
  const materials = sanitizeStringArray(Array.isArray(rawPalette.materials) ? rawPalette.materials : parsed.materials, 12, 140)

  const rawNine = isPlainRecord(parsed.nineDimensions) ? parsed.nineDimensions : {}
  const pickDim = (key: keyof DesignBriefIR['nineDimensions']): string => sanitizeMultiline(rawNine[key], 500)
  const nineDimensions: DesignBriefIR['nineDimensions'] = {
    budget: pickDim('budget') || (budgetWan !== undefined ? `总预算约 ${budgetWan} 万元（建议预留 10% 不可预见金用于主材升级与隐蔽收口）` : ''),
    timeline: pickDim('timeline') || [handoverDate && `交房：${handoverDate}`, moveInDate && `计划入住：${moveInDate}`, serviceYears && `预计居住：${serviceYears}`].filter(Boolean).join(' ｜ '),
    decisionMaker: pickDim('decisionMaker') || decisionMaker,
    existingResources: pickDim('existingResources') || existingResources,
    references: pickDim('references') || references || (styleName ? `以「${styleName}」为基调${colors.length ? `，偏好${colors.join('、')}配色` : ''}` : ''),
    peopleAndTime: pickDim('peopleAndTime') || residents,
    circulationAndHabits: pickDim('circulationAndHabits') || [...mustHaves.filter((m) => /中厨|餐桌|书房|卫生间|阳台|动线/.test(m)), lightingNote, extraNotes && `补充说明：${extraNotes}`].filter(Boolean).join('；'),
    storageAndItems: pickDim('storageAndItems') || mustHaves.filter((m) => /鞋柜|酒柜|收藏|衣帽间|钢琴|挂画|收纳/.test(m)).join('；'),
    aestheticsAndRedlines: pickDim('aestheticsAndRedlines') || [styleName && `${styleName}${colors.length ? `（${colors.join(' / ')}）` : ''}`, redlines.length && `硬性红线 ${redlines.length} 条：${redlines.join('；')}`].filter(Boolean).join('；')
  }

  return {
    nineDimensions, stylePalette: { styleName, colors, lightingNote, materials }, redlines, mustHaves, equipmentList,
    ...(clientName ? { clientName } : {}), ...(projectLocation ? { projectLocation } : {}),
    ...(areaM2 !== undefined ? { areaM2 } : {}), ...(budgetWan !== undefined ? { budgetWan } : {}),
    ...(roomLayout ? { roomLayout } : {}), ...(propertyType ? { propertyType } : {}),
    ...(floorInfo ? { floorInfo } : {}), ...(handoverDate ? { handoverDate } : {}),
    ...(moveInDate ? { moveInDate } : {}), ...(serviceYears ? { serviceYears } : {})
  }
}
