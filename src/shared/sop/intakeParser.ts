import type {
  ConceptOptionItem,
  DesignBriefIR,
  MissingRiskItem
} from './designerSopTypes'
import { parseInteractiveIntakeReceipt } from './studioToolkitHelpers'

function normalizeRawText(raw: string): string {
  return (raw || '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .replace(/\u3000/g, ' ')
    .replace(/\t/g, ' ')
    .trim()
}

function cleanValue(val: string | undefined): string {
  if (!val) return ''
  return val
    .replace(/^[\s|：:>\-•*]+/, '')
    .replace(/[\s|]+$/, '')
    .replace(/\s{2,}/g, ' ')
    .trim()
}

function isPlaceholderOrEmpty(val: string): boolean {
  const v = cleanValue(val)
  if (!v) return true
  return /^(无|暂无|待定|未定|未填|未填写|暂未确定|暂未|不详|未知|待确认|待补|略|none|n\/a|tbd|-+|_+|\?+|？+)$/i.test(
    v
  )
}

/**
 * Extract structured key-value pairs from markdown tables (`| k | v |`) and `字段：值` lines.
 */
function extractFieldMap(lines: string[]): Array<{ key: string; value: string; raw: string }> {
  const entries: Array<{ key: string; value: string; raw: string }> = []
  for (const rawLine of lines) {
    const line = rawLine.trim()
    if (!line) continue
    // Skip markdown table separator rows
    if (/^\|?[\s:-]+\|[\s|:-]*$/.test(line)) continue

    if (line.includes('|')) {
      const cells = line
        .split('|')
        .map((c) => cleanValue(c))
        .filter((c, idx, arr) => !(c === '' && (idx === 0 || idx === arr.length - 1)))
      if (cells.length >= 2) {
        // Pair adjacent cells in 2-col or 4-col forms (`| 姓名 | 张三 | 面积 | 140 |`)
        for (let i = 0; i + 1 < cells.length; i += 2) {
          const k = cells[i]
          const v = cells[i + 1]
          if (k && !/^(调研项目|项目|字段|类别|序号)$/.test(k)) {
            entries.push({ key: k, value: v, raw: line })
          }
        }
        continue
      }
    }

    const kvMatch = line.match(/^(?:[-*•\d.、\s]*)?([^：:\n]{2,24})[：:]\s*(.*)$/)
    if (kvMatch) {
      const k = cleanValue(kvMatch[1])
      const v = cleanValue(kvMatch[2])
      if (k) {
        entries.push({ key: k, value: v, raw: line })
      }
    }
  }
  return entries
}

function findFieldValue(
  fields: Array<{ key: string; value: string; raw: string }>,
  keyPattern: RegExp
): string {
  for (const entry of fields) {
    if (keyPattern.test(entry.key) && !isPlaceholderOrEmpty(entry.value)) {
      return entry.value
    }
  }
  return ''
}

function parseAreaM2(text: string, fields: Array<{ key: string; value: string; raw: string }>): number | undefined {
  const fieldVal = findFieldValue(fields, /(?:建筑面积|套内面积|实用面积|房屋面积|面积)/)
  const sources = [fieldVal, text].filter(Boolean)
  for (const src of sources) {
    const fromField = src === fieldVal
    const regex = fromField
      ? /(\d{2,4}(?:\.\d+)?)\s*(?:㎡|m²|m2|平米|平方米|平)?/i
      : /(?:建筑面积|套内面积|实用面积|房屋面积|面积)[^\n\d]{0,10}(\d{2,4}(?:\.\d+)?)\s*(?:㎡|m²|m2|平米|平方米|平)/i
    const m = src.match(regex)
    if (m) {
      const n = Number(m[1])
      if (Number.isFinite(n) && n >= 20 && n <= 5000) {
        return Math.round(n * 10) / 10
      }
    }
  }
  return undefined
}

function parseBudgetWan(text: string, fields: Array<{ key: string; value: string; raw: string }>): number | undefined {
  const fieldVal = findFieldValue(fields, /(?:总装修概预算|装修预算|总预算|概预算|预算范围|预算)/)
  const parseNumericBudget = (rawVal: string): number | undefined => {
    if (!rawVal || isPlaceholderOrEmpty(rawVal)) return undefined
    // Range like "50-70万" or "50~70万"
    const rangeMatch = rawVal.match(/(\d+(?:\.\d+)?)\s*[-~～到至]\s*(\d+(?:\.\d+)?)\s*(?:万|w|W)/)
    if (rangeMatch) {
      const avg = (Number(rangeMatch[1]) + Number(rangeMatch[2])) / 2
      if (Number.isFinite(avg) && avg >= 3 && avg <= 5000) return Math.round(avg * 10) / 10
    }
    const wanMatch = rawVal.match(/(\d+(?:\.\d+)?)\s*(?:万元|万|w|W)/)
    if (wanMatch) {
      const n = Number(wanMatch[1])
      if (Number.isFinite(n) && n >= 3 && n <= 5000) return Math.round(n * 10) / 10
    }
    const yuanMatch = rawVal.match(/(\d{5,8})\s*(?:元|RMB|CNY)?/)
    if (yuanMatch) {
      const wan = Number(yuanMatch[1]) / 10000
      if (Number.isFinite(wan) && wan >= 3 && wan <= 5000) return Math.round(wan * 10) / 10
    }
    const bareMatch = rawVal.match(/^(\d{1,4}(?:\.\d+)?)$/)
    if (bareMatch) {
      const n = Number(bareMatch[1])
      if (n >= 5 && n <= 3000) return n
    }
    return undefined
  }

  const fromField = parseNumericBudget(fieldVal)
  if (fromField !== undefined) return fromField

  const inlineMatch = text.match(/(?:总装修概预算|装修预算|总预算|概预算|预算)[^\n\d]{0,10}(\d+(?:\.\d+)?(?:\s*[-~～至]\s*\d+(?:\.\d+)?)?\s*(?:万元|万|w|W|元))/i)
  if (inlineMatch) {
    return parseNumericBudget(inlineMatch[1])
  }
  return undefined
}

function getRelevantLines(lines: string[], keywordRe: RegExp): string[] {
  return lines.filter((line) => keywordRe.test(line))
}

function extractClauseForKeyword(line: string, keywordRe: RegExp): string {
  const clauses = line.split(/[；;。！？!?]+/)
  for (const clause of clauses) {
    if (keywordRe.test(clause)) return clause
  }
  return line
}

function isNegatedChoice(line: string, keywordRe?: RegExp): boolean {
  const scope = keywordRe ? extractClauseForKeyword(line, keywordRe) : line
  const checkedNo =
    /(?:[☑√✓■●]|\[[xX]\])\s*(?:否|无|没有|不需要|不要|不考虑|不养|不装)/.test(scope) ||
    /(?:否|不需要|不要)\s*(?:[☑√✓■●]|\[[xX]\])/.test(scope)
  if (checkedNo) return true

  if (keywordRe) {
    const subClauses = scope.split(/[，,]+/)
    const targetSub = subClauses.find((c) => keywordRe.test(c)) ?? scope
    const match = targetSub.match(keywordRe)
    if (match && match.index !== undefined) {
      const start = Math.max(0, match.index - 16)
      const end = Math.min(targetSub.length, match.index + match[0].length + 16)
      const snippet = targetSub.slice(start, end)
      if (
        /(?:完全不能接受|绝对不能|不能接受|我不想要|不想要|不需要|不要|不装|不放|没有|拒绝|严禁|忌|不养|无需|(?:^|[^\u4e00-\u9fa5])无(?![主缝限框尘眩]))/.test(
          snippet
        )
      ) {
        return true
      }
    }
  }
  return false
}

function hasPositiveMention(lines: string[], keywordRe: RegExp): boolean {
  const matched = getRelevantLines(lines, keywordRe)
  if (matched.length === 0) return false
  return matched.some((line) => !isNegatedChoice(line, keywordRe))
}

function dedupeList(items: string[]): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  for (const item of items) {
    const cleaned = item.trim()
    if (!cleaned || seen.has(cleaned)) continue
    seen.add(cleaned)
    out.push(cleaned)
  }
  return out
}

function extractStyles(text: string, fields: Array<{ key: string; value: string; raw: string }>): string {
  const styleCatalog: Array<{ label: string; re: RegExp }> = [
    { label: '轻法式', re: /轻法式/ },
    { label: '法式复古', re: /法式复古/ },
    { label: '意式极简', re: /意式极简/ },
    { label: '意式轻奢', re: /意式轻奢/ },
    { label: '新中式', re: /新中式/ },
    { label: '宋式美学', re: /宋式/ },
    { label: '现代极简', re: /现代极简/ },
    { label: '现代轻奢', re: /现代轻奢/ },
    { label: '侘寂风', re: /侘寂/ },
    { label: '奶油风', re: /奶油风|奶油/ },
    { label: '中古风', re: /中古风|中古/ },
    { label: '原木风', re: /日式原木|原木风|原木/ },
    { label: '美式轻奢', re: /美式/ },
    { label: '港式轻奢', re: /港风|港式/ },
    { label: '法式', re: /法式/ },
    { label: '现代简约', re: /现代简约/ },
    { label: '工业风', re: /工业风/ }
  ]

  const found: string[] = []
  for (const item of styleCatalog) {
    if (item.re.test(text)) {
      // Avoid adding generic "法式" if "轻法式" or "法式复古" already matched
      if (item.label === '法式' && found.some((s) => s.includes('法式'))) continue
      found.push(item.label)
    }
  }
  if (found.length > 0) return dedupeList(found).slice(0, 3).join(' · ')

  const styleField = findFieldValue(fields, /(?:偏好风格|风格偏好|设计风格|喜欢风格|装修风格)/)
  if (styleField) return styleField
  return '现代雅致（待进一步确认风格意向图）'
}

function extractColors(text: string): string[] {
  const colorCatalog: Array<{ label: string; re: RegExp; parent?: string }> = [
    { label: '奶白色', re: /奶白/ },
    { label: '米白色', re: /米白/ },
    { label: '白色', re: /(?:^|[^奶米乳灰])白色?|(?:纯白|象牙白)/ },
    { label: '深蓝色', re: /深蓝|藏蓝|海军蓝/ },
    { label: '牛仔色', re: /牛仔色|牛仔蓝/ },
    { label: '雾霾蓝', re: /雾霾蓝/ },
    { label: '黑色', re: /黑色|炭黑|哑光黑/ },
    { label: '浅灰色', re: /浅灰/ },
    { label: '暖灰色', re: /暖灰/ },
    { label: '灰色', re: /(?:^|[^浅暖深])灰色|高级灰/ },
    { label: '原木色', re: /原木色|暖橡木|橡木色/ },
    { label: '胡桃木色', re: /胡桃木|黑胡桃/ },
    { label: '米色', re: /米色|燕麦色|杏色/ },
    { label: '香槟金', re: /香槟金|黄铜|拉丝金/ },
    { label: '复古绿', re: /复古绿|墨绿|鼠尾草绿/ },
    { label: '焦糖色', re: /焦糖|棕咖|咖色/ }
  ]
  const colors: string[] = []
  for (const c of colorCatalog) {
    if (c.re.test(text)) {
      colors.push(c.label)
    }
  }
  if (colors.length === 0 && /浅色|明亮|清爽/.test(text)) {
    colors.push('暖白色', '浅米灰')
  }
  return dedupeList(colors)
}

function extractMaterials(text: string, styleName: string, hasPets: boolean): string[] {
  const materials: string[] = []
  if (/轻法式|法式/.test(styleName)) {
    materials.push('暖白蛋壳光墙漆 + 极简石膏线条/护墙板')
    materials.push('暖橡木人字拼/鱼骨拼实木复合地板')
  } else if (/意式|轻奢|港式/.test(styleName)) {
    materials.push('哑光石灰岩大板 + 烟熏橡木护墙板')
    materials.push('天然纹理奢石 / 岩板饰面')
  } else if (/新中式|宋式/.test(styleName)) {
    materials.push('温润胡桃木/柚木饰面 + 素雅肌理艺术漆')
  } else if (/侘寂|奶油/.test(styleName)) {
    materials.push('暖米微水泥 + 哑光柔抛肌理砖')
  } else if (/原木/.test(styleName)) {
    materials.push('本色白橡木饰面 + 浅色低饱和哑光砖')
  } else {
    materials.push('哑光耐擦洗艺术漆 + 实木复合地板')
  }

  if (/易清洁|中餐|爆炒|防油污/.test(text)) {
    materials.push('中厨防油污哑光柔抛大规格瓷砖 + 零渗透岩板台面')
  }
  if (/酒柜|收藏|展示品/.test(text)) {
    materials.push('超白防尘玻璃展示门 + 肤感哑光烤漆高定柜体')
  }
  if (hasPets) {
    materials.push('宠物友好防滑耐磨地板 + 耐抓易清洁科技布/头层牛皮')
  }
  if (/深蓝|牛仔/.test(text)) {
    materials.push('深蓝/牛仔蓝局部法式烤漆或软装跳色点缀')
  }
  return dedupeList(materials)
}

function buildMissingRiskItemsAndFollowUp(params: {
  clientName: string
  styleName: string
  colors: string[]
  redlines: string[]
  mustHaves: string[]
  budgetWan?: number
  areaM2?: number
  handoverDate: string
  moveInDate: string
  hasResidentAgeInfo: boolean
  decisionMakerField: string
  existingResourcesField: string
  hasPiano: boolean
}): { missingRiskItems: MissingRiskItem[]; followUpScript: string } {
  const {
    clientName,
    styleName,
    colors,
    redlines,
    mustHaves,
    budgetWan,
    areaM2,
    handoverDate,
    moveInDate,
    hasResidentAgeInfo,
    decisionMakerField,
    existingResourcesField,
    hasPiano
  } = params

  const missingRiskItems: MissingRiskItem[] = []

  if (budgetWan === undefined) {
    missingRiskItems.push({
      id: 'missing-budget',
      dimension: '一 · 预算边界',
      field: '总装修概预算',
      severity: 'high',
      followUpQuestion:
        '本次装修的总预算区间大概是多少万元？是否包含定制柜体、厨电设备（中央空调/地暖/蒸烤箱/洗碗机等）以及家具软装？'
    })
  }

  if (areaM2 === undefined) {
    missingRiskItems.push({
      id: 'missing-area',
      dimension: '二 · 房屋尺标',
      field: '建筑面积 / 套内实测面积',
      severity: 'high',
      followUpQuestion:
        '麻烦提供一下房屋建筑面积/套内面积以及开发商原始户型图（或预约现场激光复尺时间），便于精确核算预算与平面比例。'
    })
  }

  if (!handoverDate && !moveInDate) {
    missingRiskItems.push({
      id: 'missing-timeline',
      dimension: '三 · 工期节点',
      field: '交房/计划入住时间',
      severity: 'high',
      followUpQuestion:
        '房屋预计什么时候交房，最晚希望什么时间入住？我们要据此倒排设计周期、长交期主材定制与施工工期。'
    })
  } else if (!handoverDate || !moveInDate) {
    missingRiskItems.push({
      id: 'missing-timeline-partial',
      dimension: '三 · 工期节点',
      field: !handoverDate ? '交房时间' : '计划入住时间',
      severity: 'medium',
      followUpQuestion: !handoverDate
        ? '麻烦确认下具体交房/拿钥匙时间，便于安排首批复尺与物业报批。'
        : '麻烦确认下期望入住时间（含通风散味周期），以便锁定总工期里程碑。'
    })
  }

  if (!hasResidentAgeInfo) {
    missingRiskItems.push({
      id: 'missing-residents',
      dimension: '六 · 居住人群与作息',
      field: '居室常住人数与孩子年龄',
      severity: 'high',
      followUpQuestion:
        '平时常住有几位家庭成员？如有孩子或老人，麻烦告知孩子当前年龄及未来 5–10 年成长需求（以便合理分配卧室尺度、3人书房工位与静音隔声）。'
    })
  }

  if (!decisionMakerField) {
    missingRiskItems.push({
      id: 'missing-decision-maker',
      dimension: '四 · 决策机制',
      field: '决策人权重',
      severity: 'medium',
      followUpQuestion:
        '家庭成员中，后续在空间布局、审美风格、预算拍板环节分别以哪位家人的意见为主？避免后期多方反复返工。'
    })
  }

  if (!existingResourcesField) {
    missingRiskItems.push({
      id: 'missing-existing-resources',
      dimension: '五 · 现有资源与约束',
      field: '现有沿用家具/施工方渠道',
      severity: 'medium',
      followUpQuestion: hasPiano
        ? '除立式钢琴（麻烦提供长宽高尺寸及是否沿用旧琴）外，还有哪些现有家具、藏酒尺寸或自选施工/主材渠道需要提前纳入设计？'
        : '是否有需要沿用的旧家具/收藏品尺寸（长宽高）或自选施工方/供应链渠道需要我们在出图前提前对接？'
    })
  }

  const cleanClientGreeting = clientName === '待确认业主' ? '您好' : `${clientName}您好`
  const confirmedHighlights = [
    `整体定调「${styleName}」${colors.length > 0 ? `（${colors.slice(0, 4).join('/')}系）` : ''}`,
    redlines.length > 0 ? `已牢记您的核心底线（如${redlines.slice(0, 2).join('、')}）` : '',
    mustHaves.length > 0 ? `重点功能（${mustHaves.slice(0, 3).join('、')}等）已完整建档` : ''
  ].filter(Boolean)

  const followUpScript =
    missingRiskItems.length > 0
      ? `${cleanClientGreeting}！感谢您填写详细的需求问卷，我们已经整理好初步《设计任务书》：${confirmedHighlights.join('，')}。\n\n为确保接下来平面概念方案一次精准落地、不漏项、不超支，麻烦抽空补充确认以下 ${missingRiskItems.length} 个关键信息：\n${missingRiskItems
          .map((item, idx) => `${idx + 1}. 【${item.field}】${item.followUpQuestion}`)
          .join('\n')}\n\n确认后我们将立即为您出图并预约首次方案沟通，谢谢配合！`
      : `${cleanClientGreeting}！您的需求问卷九维度信息非常完整：${confirmedHighlights.join('，')}。我们已整理生成《设计任务书》，请您审阅签字确认后即刻启动 A/B/C 概念平面方案推演！`

  return { missingRiskItems, followUpScript }
}

function isFilledDimension(val: string | undefined): boolean {
  if (!val) return false
  const trimmed = val.trim()
  if (!trimmed || trimmed.startsWith('【待补问】')) return false
  return !isPlaceholderOrEmpty(trimmed)
}

function hydrateBriefFromInteractiveReceipt(receipt: Partial<DesignBriefIR>): DesignBriefIR {
  const clientName = receipt.clientName?.trim() || '待确认业主'
  const projectLocation = receipt.projectLocation?.trim() || '待确认项目地址'
  const areaM2 = receipt.areaM2
  const budgetWan = receipt.budgetWan
  const roomLayout = receipt.roomLayout?.trim() || '待确认户型'
  const propertyType = receipt.propertyType?.trim() || '住宅（待确认物业类型）'
  const floorInfo = receipt.floorInfo?.trim() || '待确认'
  const handoverDate = receipt.handoverDate?.trim() || ''
  const moveInDate = receipt.moveInDate?.trim() || ''
  const serviceYears = receipt.serviceYears?.trim() || ''

  const redlines = dedupeList(receipt.redlines ?? [])
  const mustHaves = dedupeList(receipt.mustHaves ?? [])
  const equipmentList = dedupeList(receipt.equipmentList ?? [])

  const styleName =
    receipt.stylePalette?.styleName?.trim() || '现代雅致（待进一步确认风格意向图）'
  const rawColors = dedupeList(receipt.stylePalette?.colors ?? [])
  const colors = rawColors.length > 0 ? rawColors : ['暖白色', '浅灰色']

  const hasMirrorRedline = redlines.some((r) => /镜前|射灯/.test(r))
  const lightingNote =
    receipt.stylePalette?.lightingNote?.trim() ||
    (hasMirrorRedline
      ? '镜前采用柔光灯带，严禁在梳妆镜正上方打顶射灯；搭配柔和防眩基础照明'
      : '3000K-3500K 柔和防眩基础照明 + 重点功能区局部补光')

  const hasPets = mustHaves.some((m) => /宠物/.test(m))
  const hasPiano = mustHaves.some((m) => /钢琴/.test(m))
  const materials =
    receipt.stylePalette?.materials && receipt.stylePalette.materials.length > 0
      ? dedupeList(receipt.stylePalette.materials)
      : extractMaterials([...mustHaves, ...colors, ...redlines].join(' '), styleName, hasPets)

  const srcNine = receipt.nineDimensions
  const decisionMakerField = isFilledDimension(srcNine?.decisionMaker)
    ? srcNine!.decisionMaker.trim()
    : ''
  const existingResourcesField = isFilledDimension(srcNine?.existingResources)
    ? srcNine!.existingResources.trim()
    : ''
  const referencesField = isFilledDimension(srcNine?.references)
    ? srcNine!.references.trim()
    : ''
  const residentField = isFilledDimension(srcNine?.peopleAndTime)
    ? srcNine!.peopleAndTime.trim()
    : ''
  const hasResidentAgeInfo = Boolean(residentField)

  const { missingRiskItems, followUpScript } = buildMissingRiskItemsAndFollowUp({
    clientName,
    styleName,
    colors: rawColors,
    redlines,
    mustHaves,
    budgetWan,
    areaM2,
    handoverDate,
    moveInDate,
    hasResidentAgeInfo,
    decisionMakerField,
    existingResourcesField,
    hasPiano
  })

  const nineDimensions: DesignBriefIR['nineDimensions'] = {
    budget: isFilledDimension(srcNine?.budget)
      ? srcNine!.budget.trim()
      : budgetWan !== undefined
        ? `总预算约 ${budgetWan} 万元（建议预留 10% 不可预见金用于主材升级与隐蔽收口）`
        : '【待补问】尚未明确总装修概预算及硬装/定制/设备/软装拆分比例',
    timeline: isFilledDimension(srcNine?.timeline)
      ? srcNine!.timeline.trim()
      : handoverDate || moveInDate || serviceYears
        ? [
            handoverDate ? `交房：${handoverDate}` : '交房时间待补',
            moveInDate ? `计划入住：${moveInDate}` : '入住时间待补',
            serviceYears ? `预计居住：${serviceYears}` : ''
          ]
            .filter(Boolean)
            .join(' ｜ ')
        : '【待补问】交房时间、计划入住节点与预计居住周期尚未明确',
    decisionMaker:
      decisionMakerField || '【待补问】尚未明确家庭核心拍板人及审美/预算/功能决策权重',
    existingResources:
      existingResourcesField ||
      (hasPiano
        ? '【待补问】需确认钢琴精准尺寸、藏酒/收藏品规格及是否有沿用旧家具/自选施工方'
        : '【待补问】需确认沿用旧家具清单、物业施工约束及既有供应链资源'),
    references:
      referencesField ||
      `以「${styleName}」为基调${rawColors.length > 0 ? `，偏好${rawColors.join('、')}配色` : ''}；建议补充 5–8 张喜爱的实景参考图锁定质感`,
    peopleAndTime:
      residentField ||
      `【待补问】常住人口与孩子年龄待明确${hasPets ? '（已捕捉：有宠物同住）' : ''}`,
    circulationAndHabits: isFilledDimension(srcNine?.circulationAndHabits)
      ? srcNine!.circulationAndHabits.trim()
      : [...mustHaves.slice(0, 5), lightingNote].filter(Boolean).join('；') ||
        '待结合现场复尺与日常动线习惯细化',
    storageAndItems: isFilledDimension(srcNine?.storageAndItems)
      ? srcNine!.storageAndItems.trim()
      : mustHaves
          .filter((m) => /鞋柜|酒柜|收藏|衣帽间|钢琴|挂画|收纳/.test(m))
          .join('；') || '常规玄关/餐边/衣帽间分区收纳体系',
    aestheticsAndRedlines: isFilledDimension(srcNine?.aestheticsAndRedlines)
      ? srcNine!.aestheticsAndRedlines.trim()
      : `${styleName}${rawColors.length > 0 ? `（${rawColors.join(' / ')}）` : ''}；${
          redlines.length > 0
            ? `硬性红线 ${redlines.length} 条：${redlines.join('；')}`
            : '暂无特殊禁忌红线，待二次访谈确认'
        }`
  }

  return {
    clientName,
    projectLocation,
    areaM2,
    roomLayout,
    propertyType,
    floorInfo,
    handoverDate,
    moveInDate,
    serviceYears,
    budgetWan,
    nineDimensions,
    stylePalette: {
      styleName,
      colors,
      lightingNote,
      materials
    },
    redlines,
    mustHaves,
    equipmentList,
    missingRiskItems,
    followUpScript
  }
}

/**
 * Parse raw homeowner questionnaire text / markdown tables / checkboxes / `[DW_INTAKE_V1]` receipts into structured DesignBriefIR.
 */
export function parseQuestionnaireToBrief(rawText: string): DesignBriefIR {
  const interactiveReceipt = parseInteractiveIntakeReceipt(rawText)
  if (interactiveReceipt) {
    return hydrateBriefFromInteractiveReceipt(interactiveReceipt)
  }

  const normalized = normalizeRawText(rawText)
  const lines = normalized.split('\n')
  const fields = extractFieldMap(lines)

  const clientName =
    findFieldValue(fields, /(?:客户姓名|业主姓名|业主称呼|姓名|称呼|委托人)/) || '待确认业主'
  const projectLocation =
    findFieldValue(fields, /(?:项目地址|楼盘名称|小区名称|项目位置|楼盘|小区|地址)/) ||
    '待确认项目地址'
  const areaM2 = parseAreaM2(normalized, fields)
  const budgetWan = parseBudgetWan(normalized, fields)

  let roomLayout = findFieldValue(fields, /(?:原始户型|户型结构|户型|房型)/)
  if (!roomLayout) {
    const layoutMatch = normalized.match(/([一二三四五六七八\d]+[室房][一二三四五\d]+厅(?:[一二三四五\d]+卫)?(?:[一二三四\d]+厨)?(?:[一二三四\d]+阳)?)/)
    roomLayout = layoutMatch ? layoutMatch[1] : '待确认户型'
  }

  let propertyType = findFieldValue(fields, /(?:物业类型|建筑类型|房屋类型|房源类型)/)
  if (!propertyType) {
    const propMatch = normalized.match(/(大平层|平层|复式|跃层|独栋别墅|联排别墅|叠拼别墅|别墅|洋房|高层住宅|高层|老房改造|精装改造|毛坯房)/)
    propertyType = propMatch ? propMatch[1] : '住宅（待确认物业类型）'
  }

  const floorInfo =
    findFieldValue(fields, /(?:楼层朝向|楼层|层高|朝向)/) ||
    (normalized.match(/(\d+层(?:\s*[/／,，]\s*[^\n|]{2,14})?)/)?.[1] ?? '待确认')

  const handoverDate = findFieldValue(fields, /(?:交房时间|交房日期|收房时间|收房日期|交房)/)
  const moveInDate = findFieldValue(fields, /(?:计划入住时间|预计入住时间|入住时间|入住日期|计划入住)/)
  const serviceYears = findFieldValue(fields, /(?:预计居住年限|居住年限|使用年限|居住周期)/)

  // Style, color palette & lighting
  const styleName = extractStyles(normalized, fields)
  const colors = extractColors(normalized)

  const hasMirrorStripPref =
    /镜子?前[^\n]{0,16}灯带/.test(normalized) ||
    /射灯下化妆不好看|忌射灯|化妆[^\n]{0,12}不用射灯|不要顶射灯/.test(normalized)
  const lightingNotes: string[] = []
  if (hasMirrorStripPref) {
    lightingNotes.push('镜前采用柔光灯带，严禁在梳妆镜正上方打顶射灯')
  }
  if (/调光|多回路|智能开关/.test(normalized)) {
    lightingNotes.push('配置智能多回路分区调光开关，满足昼夜氛围切换')
  }
  if (/无主灯|洗墙|线性灯|氛围灯|柔和/.test(normalized)) {
    lightingNotes.push('全屋注重柔和层次光效与低眩光洗墙照明')
  }
  const lightingField = findFieldValue(fields, /(?:灯光要求|照明需求|灯光偏好|灯光)/)
  if (lightingNotes.length === 0 && lightingField) {
    lightingNotes.push(lightingField)
  }
  const lightingNote =
    lightingNotes.length > 0
      ? dedupeList(lightingNotes).join('；')
      : '3000K-3500K 柔和防眩基础照明 + 重点功能区局部补光'

  // Hard Redlines (strictly forbidden)
  const redlines: string[] = []
  if (
    getRelevantLines(lines, /开放式厨房|开放式/).some(
      (line) =>
        /开放式厨房/.test(line) &&
        /(?:完全不能接受|绝对不能|不能接受|不要|拒绝|严禁|不接受|不喜欢|讨厌)/.test(line)
    ) ||
    /(?:完全不能接受|不能接受|严禁|拒绝)[^\n]{0,18}开放式厨房/.test(normalized)
  ) {
    redlines.push('严禁开放式厨房（必须封闭式强排烟中厨）')
  }

  if (
    getRelevantLines(lines, /视听|电视/).some(
      (line) =>
        /(?:我不想要|不想要|不需要|不要|不装|不放|取消|拒绝|严禁)/.test(line) &&
        (/(?:卧室|主卧|房间)/.test(line) || /视听/.test(line))
    )
  ) {
    redlines.push('卧室严禁配置电视或视听设备')
  }

  if (getRelevantLines(lines, /投影仪|投影/).some((line) => isNegatedChoice(line, /投影仪|投影/))) {
    redlines.push('全屋严禁配置投影仪')
  }

  if (getRelevantLines(lines, /鱼缸/).some((line) => isNegatedChoice(line, /鱼缸/))) {
    redlines.push('全屋严禁配置鱼缸')
  }

  if (/射灯下化妆不好看|忌射灯|镜子?前[^\n]{0,18}(?:不用|不要|严禁|忌)[^\n]{0,8}射灯/.test(normalized)) {
    redlines.push('卫生间镜前严禁顶射灯（必须改用镜前灯带）')
  }

  if (/不需要额外梳妆台|不要梳妆台|无需(?:独立|额外)?梳妆台|不设独立梳妆台/.test(normalized)) {
    redlines.push('主卧无需独立梳妆台（结合卫浴镜前灯带化妆）')
  }

  // Catch any additional explicit redline clauses in general questionnaires
  for (const line of lines) {
    if (/(?:绝对禁忌|绝对不能|最不能接受|装修禁忌|避雷红线)[：:]/.test(line)) {
      const extra = cleanValue(line.split(/[：:]/).slice(1).join('：'))
      if (
        extra &&
        !isPlaceholderOrEmpty(extra) &&
        !redlines.some((r) => extra.includes('开放式') && r.includes('开放式'))
      ) {
        redlines.push(`业主明确红线：${extra}`)
      }
    }
  }

  // Must-Haves (positive hard functional requirements)
  const mustHaves: string[] = []
  if (hasPositiveMention(lines, /大酒柜|藏酒|红酒柜|酒柜/)) {
    mustHaves.push('独立大酒柜与藏酒展示区')
  }
  if (hasPositiveMention(lines, /收藏品?|展示品|展示柜|藏品|手办/)) {
    mustHaves.push('封闭/防尘收藏品展示柜')
  }
  const diningMatch = normalized.match(/(?:常在家就餐的人数|常在家就餐|就餐人数|用餐人数)[^\n\d]{0,16}(\d+)/)
  if (
    (diningMatch && Number(diningMatch[1]) >= 6) ||
    /6人[^\n]{0,8}(?:餐桌|就餐|用餐)|几乎每日三餐|三餐都在家/.test(normalized)
  ) {
    const count = diningMatch ? Number(diningMatch[1]) : 6
    mustHaves.push(`${count}人日常大餐桌（几乎每日三餐在家）`)
  } else if (diningMatch) {
    mustHaves.push(`${diningMatch[1]}人日常家庭餐桌与高效备餐动线`)
  }

  const kitchenClauses: string[] = []
  if (/抽油烟机|强吸力|爆炒/.test(normalized)) kitchenClauses.push('强吸力烟机')
  if (/厨房[^\n]{0,8}空调/.test(normalized)) kitchenClauses.push('厨房专用空调')
  if (/灶[^\n]{0,12}水池[^\n]{0,8}对调|水池[^\n]{0,12}灶[^\n]{0,8}对调/.test(normalized)) {
    kitchenClauses.push('炉灶与水池位置对调')
  }
  if (/中餐为主|封闭式/.test(normalized) || kitchenClauses.length > 0) {
    const detail = kitchenClauses.length > 0 ? `（${kitchenClauses.join(' + ')}）` : '（强排烟易清洁）'
    mustHaves.push(`封闭式易清洁中厨${detail}`)
  }

  if (hasPositiveMention(lines, /步入式衣帽间|衣帽间|橱柜多做隔断|衣柜[^\n]{0,8}隔断/)) {
    const hasPartition = /隔断|分类收纳|精细分区/.test(normalized)
    mustHaves.push(hasPartition ? '步入式衣帽间 + 精细分区隔断收纳' : '独立步入式衣帽间')
  }

  if (hasPositiveMention(lines, /床尾[^\n]{0,12}沙发|主卧[^\n]{0,12}沙发/)) {
    mustHaves.push('主卧床尾休闲沙发')
  }

  const hasDryWet = /干[、,，/\s]?湿分离/.test(normalized)
  const hasWidenDarkBath =
    /两个阴面[^\n]{0,16}(?:厕所|卫生间)|阴面[^\n]{0,12}(?:厕所|卫生间)[^\n]{0,16}宽敞|暗卫[^\n]{0,12}宽敞/.test(
      normalized
    )
  if (hasDryWet && hasWidenDarkBath) {
    mustHaves.push('卫生间严格干湿分离 + 扩宽两个阴面卫生间尺度')
  } else if (hasDryWet) {
    mustHaves.push('卫生间严格干湿分离')
  } else if (hasWidenDarkBath) {
    mustHaves.push('扩宽两个阴面卫生间尺度并增强补光排风')
  }

  const studyUsersMatch = normalized.match(/(\d+)\s*人[^\n]{0,10}同时使用书房|同时使用书房[^\n\d]{0,10}(\d+)/)
  const studyUsers = studyUsersMatch ? Number(studyUsersMatch[1] || studyUsersMatch[2]) : 0
  if (studyUsers >= 3 || /两个桌子|两张书桌|双人书桌/.test(normalized)) {
    const labelCount = studyUsers >= 2 ? studyUsers : 3
    mustHaves.push(`${labelCount}人共用书房（至少容纳两张书桌）`)
  } else if (hasPositiveMention(lines, /书房|办公区/)) {
    mustHaves.push('独立静音书房与高效办公收纳')
  }

  if (hasPositiveMention(lines, /钢琴/)) {
    mustHaves.push('独立钢琴摆放区与声学预留')
  }

  if (/大于20双|超过20双|20双以上|长筒靴|口罩|充电宝/.test(normalized)) {
    const shoeDetails: string[] = []
    if (/20双|大于20|超过20/.test(normalized)) shoeDetails.push('20+双鞋')
    if (/长筒靴|靴子/.test(normalized)) shoeDetails.push('长筒靴区')
    if (/口罩|充电宝|钥匙|出门小物/.test(normalized)) shoeDetails.push('出门小物收纳格')
    mustHaves.push(
      `入户玄关大容量鞋柜（${shoeDetails.length > 0 ? shoeDetails.join(' + ') : '大容量分区收纳'}）`
    )
  }

  const hasPets = hasPositiveMention(lines, /宠物|养猫|养狗|猫咪|狗狗/)
  if (hasPets) {
    mustHaves.push('宠物活动区与耐抓易清洁材质预留')
  }

  if (/阳台/.test(normalized)) {
    const balconyUses: string[] = []
    const balconyLines = getRelevantLines(lines, /阳台|晒衣|晾晒|养植|鲜切花/)
    const balconyBlob = balconyLines.join(' ')
    if (/晒衣|晾晒|晾衣/.test(balconyBlob)) balconyUses.push('晾晒')
    if (/休息|休闲|喝茶|看书/.test(balconyBlob)) balconyUses.push('休闲')
    if (/养植|绿植|鲜切花|养花|花草/.test(balconyBlob)) balconyUses.push('绿植鲜切花区')
    if (balconyUses.length > 0) {
      mustHaves.push(`多功能阳台（${balconyUses.join(' + ')}）`)
    }
  }

  if (hasPositiveMention(lines, /墙上挂东西|挂画|挂艺|墙面承重|挂画轨道/)) {
    mustHaves.push('局部墙面承重/挂画轨道预留')
  }

  // Equipment List
  const equipmentCatalog: Array<{ label: string; re: RegExp }> = [
    { label: '中央空调', re: /中央空调|风管机/ },
    { label: '全屋地暖', re: /全屋地暖|地暖/ },
    { label: '厨房专用空调', re: /厨房专用空调|厨房空调/ },
    { label: '嵌入式烤箱', re: /嵌入式烤箱|烤箱|蒸烤一体/ },
    { label: '洗碗机', re: /洗碗机/ },
    { label: '嵌入式蒸箱', re: /嵌入式蒸箱|蒸箱/ },
    { label: '净水机', re: /净水机|净水器|全屋净水|直饮机/ },
    { label: '厨余垃圾处理器', re: /厨余垃圾处理器|垃圾处理器/ },
    { label: '智能多回路调光开关', re: /智能多回路调光开关|调光开关|多回路调光|智能开关/ },
    { label: '新风系统', re: /新风系统|新风/ },
    { label: '洗烘套装', re: /洗烘套装|烘干机/ },
    { label: '扫地机器人上下水', re: /扫地机器人/ },
    { label: '智能马桶', re: /智能马桶/ }
  ]
  const equipmentList: string[] = []
  for (const eq of equipmentCatalog) {
    if (hasPositiveMention(lines, eq.re)) {
      equipmentList.push(eq.label)
    }
  }

  const materials = extractMaterials(normalized, styleName, hasPets)

  // Detect Missing Risk Items
  const decisionMakerField = findFieldValue(fields, /(?:决策人|主要决策|拍板人|沟通负责人|决策权重)/)
  const existingResourcesField = findFieldValue(
    fields,
    /(?:现有家具|沿用家具|保留家具|施工方|施工渠道|现有资源|物业要求)/
  )
  const referencesField = findFieldValue(fields, /(?:参考图|意向图|参考案例|参考酒店|灵感来源)/)
  const residentField = findFieldValue(fields, /(?:常住人口|常住人数|家庭成员|居住人员|成员年龄)/)
  const hasResidentAgeInfo =
    Boolean(residentField) ||
    /(?:常住\s*\d+\s*人|一家[三四五六\d]口|孩子\s*\d+\s*岁|小孩\s*\d+\s*岁|老人同住|夫妻二人)/.test(
      normalized
    )

  const { missingRiskItems, followUpScript } = buildMissingRiskItemsAndFollowUp({
    clientName,
    styleName,
    colors,
    redlines,
    mustHaves,
    budgetWan,
    areaM2,
    handoverDate,
    moveInDate,
    hasResidentAgeInfo,
    decisionMakerField,
    existingResourcesField,
    hasPiano: hasPositiveMention(lines, /钢琴/)
  })

  // Synthesize Nine Dimensions summary
  const nineDimensions: DesignBriefIR['nineDimensions'] = {
    budget:
      budgetWan !== undefined
        ? `总预算约 ${budgetWan} 万元（建议预留 10% 不可预见金用于主材升级与隐蔽收口）`
        : '【待补问】尚未明确总装修概预算及硬装/定制/设备/软装拆分比例',
    timeline:
      handoverDate || moveInDate || serviceYears
        ? [
            handoverDate ? `交房：${handoverDate}` : '交房时间待补',
            moveInDate ? `计划入住：${moveInDate}` : '入住时间待补',
            serviceYears ? `预计居住：${serviceYears}` : ''
          ]
            .filter(Boolean)
            .join(' ｜ ')
        : '【待补问】交房时间、计划入住节点与预计居住周期尚未明确',
    decisionMaker:
      decisionMakerField || '【待补问】尚未明确家庭核心拍板人及审美/预算/功能决策权重',
    existingResources:
      existingResourcesField ||
      (hasPositiveMention(lines, /钢琴/)
        ? '【待补问】需确认钢琴精准尺寸、藏酒/收藏品规格及是否有沿用旧家具/自选施工方'
        : '【待补问】需确认沿用旧家具清单、物业施工约束及既有供应链资源'),
    references:
      referencesField ||
      `以「${styleName}」为基调${colors.length > 0 ? `，偏好${colors.join('、')}配色` : ''}；建议补充 5–8 张喜爱的实景参考图锁定质感`,
    peopleAndTime: hasResidentAgeInfo
      ? `${residentField || '已提供基础成员信息'}${studyUsers >= 2 ? `；含 ${studyUsers} 人同时使用书房场景` : ''}${hasPets ? '；有宠物同住' : ''}`
      : `【待补问】常住人口与孩子年龄待明确（已捕捉：${
          diningMatch ? `常在家就餐 ${diningMatch[1]} 人` : '家庭日常三餐高频'
        }${studyUsers >= 2 ? `、${studyUsers} 人共用书房` : ''}${hasPets ? '、宠物同住' : ''}）`,
    circulationAndHabits:
      [
        mustHaves.find((m) => m.includes('中厨')),
        mustHaves.find((m) => m.includes('餐桌')),
        mustHaves.find((m) => m.includes('书房')),
        mustHaves.find((m) => m.includes('卫生间')),
        mustHaves.find((m) => m.includes('阳台')),
        lightingNote
      ]
        .filter(Boolean)
        .join('；') || '待结合现场复尺与日常动线习惯细化',
    storageAndItems:
      [
        mustHaves.find((m) => m.includes('鞋柜')),
        mustHaves.find((m) => m.includes('大酒柜')),
        mustHaves.find((m) => m.includes('收藏品')),
        mustHaves.find((m) => m.includes('衣帽间')),
        mustHaves.find((m) => m.includes('钢琴')),
        mustHaves.find((m) => m.includes('挂画'))
      ]
        .filter(Boolean)
        .join('；') || '常规玄关/餐边/衣帽间分区收纳体系',
    aestheticsAndRedlines: `${styleName}${colors.length > 0 ? `（${colors.join(' / ')}）` : ''}；${
      redlines.length > 0 ? `硬性红线 ${redlines.length} 条：${redlines.join('；')}` : '暂无特殊禁忌红线，待二次访谈确认'
    }`
  }

  return {
    clientName,
    projectLocation,
    areaM2,
    roomLayout,
    propertyType,
    floorInfo,
    handoverDate,
    moveInDate,
    serviceYears,
    budgetWan,
    nineDimensions,
    stylePalette: {
      styleName,
      colors: colors.length > 0 ? colors : ['暖白色', '浅灰色'],
      lightingNote,
      materials
    },
    redlines: dedupeList(redlines),
    mustHaves: dedupeList(mustHaves),
    equipmentList: dedupeList(equipmentList),
    missingRiskItems,
    followUpScript
  }
}

/**
 * Compile a concise global prompt guard injected into Code Agent, Inpaint & Concept Generation.
 */
export function buildGlobalBriefPromptGuard(brief: DesignBriefIR | null): string {
  if (!brief) return ''
  const parts: string[] = []
  parts.push(
    `[DESIGN BRIEF LOCK] Style: ${brief.stylePalette.styleName}; Palette: ${brief.stylePalette.colors.join(', ')}; Lighting: ${brief.stylePalette.lightingNote}.`
  )
  if (brief.stylePalette.materials.length > 0) {
    parts.push(`Key Materials: ${brief.stylePalette.materials.slice(0, 3).join('; ')}.`)
  }
  if (brief.mustHaves.length > 0) {
    parts.push(`Top Must-Haves: ${brief.mustHaves.slice(0, 6).join('; ')}.`)
  }
  if (brief.redlines.length > 0) {
    parts.push(`MANDATORY REDLINES (STRICTLY FORBIDDEN): ${brief.redlines.join('; ')}.`)
  }
  return parts.join('\n')
}

/**
 * Generate 3 genuinely differentiated architectural concept options tailored to DesignBriefIR.
 */
export function generateThreeConceptOptions(
  brief: DesignBriefIR,
  basePlanUrl?: string
): ConceptOptionItem[] {
  const area = brief.areaM2 ?? 160
  const baseWan =
    brief.budgetWan !== undefined ? brief.budgetWan : Math.round((area * 3800) / 10000)
  const clampWan = (n: number) => Math.max(15, Math.round(n))

  const hasWineOrCloset = brief.mustHaves.some((m) => /酒柜|衣帽间|收藏|鞋柜/.test(m))
  const hasDarkBathOrPiano = brief.mustHaves.some((m) => /阴面卫生间|钢琴|书房/.test(m))
  const hasClosedKitchen =
    brief.redlines.some((r) => r.includes('开放式厨房')) ||
    brief.mustHaves.some((m) => m.includes('封闭式'))
  const hasNoBedroomTv = brief.redlines.some((r) => r.includes('电视'))
  const styleLabel = brief.stylePalette.styleName

  const kitchenPhrase = hasClosedKitchen
    ? '独立封闭中厨（炉灶/水槽对调 + 强排烟 + 厨房空调）'
    : '高效洗切炒封闭中厨'

  const optionA: ConceptOptionItem = {
    optionId: 'A',
    title: '方案 A · 设计师基准均衡优化方案',
    source: 'designer-cad',
    focusTag: '动线均衡 · 拆改克制 · 严守红线',
    circulationSummary: `保留主体承重格局，玄关大容量鞋柜衔接客餐轴线，${kitchenPhrase}紧邻6人餐区，动静分区清晰。`,
    solves: [
      `100% 落实全部 ${Math.max(1, brief.redlines.length)} 条业主底线红线，零违规拆改`,
      `${kitchenPhrase}与 6 人日常餐桌形成最短端菜动线`,
      `以「${styleLabel}」均衡分配客餐厅、书房与主卧比例，土建拆改成本最低`
    ],
    sacrifices: [
      '两个阴面卫生间仅做局部微调，拓展幅度相对温和',
      '大酒柜与收藏品展示柜需合设于餐厅单侧立面，独立展示气场弱于方案 B'
    ],
    oneLineTradeoff: '最稳健省钱的基准布局，拆改风险最低，但大酒柜展示面与暗卫扩容幅度较克制。',
    budgetRangeWan: `${clampWan(baseWan * 0.92)}–${clampWan(baseWan * 1.04)} 万`,
    recommended: !hasWineOrCloset && !hasDarkBathOrPiano,
    recommendReason:
      !hasWineOrCloset && !hasDarkBathOrPiano
        ? '在预算、工期与空间均衡度上综合最优，适合快速落地。'
        : undefined,
    planImageUrl: basePlanUrl
  }

  const optionB: ConceptOptionItem = {
    optionId: 'B',
    title: '方案 B · 极致收纳与大酒柜/衣帽间优先方案 [AI 衍生]',
    source: 'ai-variant',
    focusTag: '高密收纳 · 独立大酒柜 · 步入式衣帽间',
    circulationSummary: `利用玄关—餐厅双面柜体释放 20+ 双鞋/长筒靴及独立恒温大酒柜+防尘收藏展示墙，主卧内退走道形成 L/U 型步入式衣帽间与床尾沙发区${hasNoBedroomTv ? '（零电视纯静谧）' : ''}。`,
    solves: [
      '入户玄关满墙大容量鞋柜（20+双鞋 + 长筒靴 + 口罩充电宝随手台）一步到位',
      '客餐厅视觉焦点打造独立大酒柜 + 封闭防尘收藏展示柜，兼顾高颜值与藏酒恒温',
      '主卧重构步入式衣帽间（内部精细多隔断）并保留床尾休闲沙发，卫浴镜前全系柔光灯带',
      '同步落实封闭中厨灶水对调、3人双桌书房及钢琴声学独立位'
    ],
    sacrifices: [
      '全屋高定柜体投影面积增加约 18%–22%，定制与锁牌五金预算高于基准方案',
      '过道与次卧净尺略作微压缩，以换取核心公共收纳与主卧套房体量'
    ],
    oneLineTradeoff: '以多约 10% 的定制柜预算，彻底根治全家鞋包、藏酒、收藏品与衣物精细分类收纳痛点。',
    budgetRangeWan: `${clampWan(baseWan * 1.04)}–${clampWan(baseWan * 1.18)} 万`,
    recommended: hasWineOrCloset || !hasDarkBathOrPiano,
    recommendReason:
      hasWineOrCloset || !hasDarkBathOrPiano
        ? '最贴合业主“20+双鞋与长筒靴、大酒柜与收藏展示、步入式衣帽间多隔断、日常6人居家高频生活”的核心痛点，入住 10 年仍保持整洁高级。'
        : undefined,
    planImageUrl: basePlanUrl
  }

  const optionC: ConceptOptionItem = {
    optionId: 'C',
    title: '方案 C · 采光通透、双暗卫扩宽与亲子钢琴书房方案 [AI 衍生]',
    source: 'ai-variant',
    focusTag: '双暗卫扩容 · 钢琴书房 · 社交采光',
    circulationSummary: `通过外移非承重隔墙显著扩宽两个阴面卫生间并做严格干湿分离（配高显指镜前防雾灯带），打通书房半通透法式长虹玻璃门联动客餐厅采光，容纳双书桌+立式钢琴与宠物洄游动线。`,
    solves: [
      '重点攻克两个阴面卫生间局促痛点，实现宽敞干湿分离 + 镜前柔光灯带（零顶射灯）',
      '书房采用双人/三人双书桌布局 + 独立钢琴区，借助玻璃隔断引入南向自然采光',
      '强化客餐厅与多功能阳台（晾晒/休闲/鲜切花绿植）的视觉延展与宠物活动洄游动线'
    ],
    sacrifices: [
      '涉及较多非承重墙拆改、防水重建与玻璃移门工序，施工周期延长约 10–15 天',
      '书房改半通透后绝对隔音弱于全实体墙，需加配声学静音门套与密封条'
    ],
    oneLineTradeoff: '把空间舒适度与采光尺度拉到极致，彻底解决双暗卫压抑感，但拆改施工量与工期略增。',
    budgetRangeWan: `${clampWan(baseWan * 1.0)}–${clampWan(baseWan * 1.14)} 万`,
    recommended: !hasWineOrCloset && hasDarkBathOrPiano,
    recommendReason:
      !hasWineOrCloset && hasDarkBathOrPiano
        ? '精准优先解决双阴面卫生间尺度压抑与多人书房钢琴采光问题。'
        : undefined,
    planImageUrl: basePlanUrl
  }

  return [optionA, optionB, optionC]
}

/**
 * Generate an entry-sequence situational homeowner walkthrough dialogue script.
 */
export function buildHomeownerDialogueScript(
  brief: DesignBriefIR | null,
  rooms?: string[]
): string {
  const client = brief?.clientName && brief.clientName !== '待确认业主' ? brief.clientName : '您'
  const style = brief?.stylePalette.styleName || '轻法式雅致'
  const colors = brief?.stylePalette.colors?.length ? brief.stylePalette.colors.join('、') : '暖白与柔和中性色'
  const roomLine = rooms && rooms.length > 0 ? `（本次重点漫游空间：${rooms.join(' → ')}）` : ''

  const hasWine = brief?.mustHaves.some((m) => m.includes('酒柜')) ?? true
  const hasShoes = brief?.mustHaves.some((m) => m.includes('鞋柜')) ?? true
  const hasClosedKitchen =
    (brief?.redlines.some((r) => r.includes('开放式厨房')) ||
      brief?.mustHaves.some((m) => m.includes('封闭式'))) ??
    true
  const hasPiano = brief?.mustHaves.some((m) => m.includes('钢琴')) ?? false
  const hasStudy = brief?.mustHaves.some((m) => m.includes('书房')) ?? true
  const hasNoBedroomTv = brief?.redlines.some((r) => r.includes('电视')) ?? false
  const hasBedSofa = brief?.mustHaves.some((m) => m.includes('床尾')) ?? false
  const hasMirrorStrip =
    (brief?.redlines.some((r) => r.includes('射灯')) ||
      brief?.stylePalette.lightingNote.includes('镜前')) ??
    true
  const hasPets = brief?.mustHaves.some((m) => m.includes('宠物')) ?? false

  return [
    `【开场问候】${client}好，欢迎走进您未来家的「${style}」实景漫游${roomLine}。整个家以${colors}为基调，完全按照您的日常生活动线与红线习惯量身推演。`,
    `【一 · 进门玄关】推门进来，第一眼是柔和的迎宾灯带。${
      hasShoes
        ? '右手边为您定制了可容纳 20 双以上常穿鞋与长筒靴的高容量玄关柜，中部镂空随手台刚好顺手放口罩、充电宝和钥匙，出门不再手忙脚乱。'
        : '入户柜兼顾换鞋凳与随手小物台面，让归家第一刻就井井有条。'
    }`,
    `【二 · 客厅与阳台】步入客厅，柔和的调光照明衬托出克制的线条与留白墙面（已为您预留承重挂画位）。${
      hasWine
        ? '视线焦点是整面独立大酒柜与封闭防尘收藏品展示柜，既保护珍藏又自带迎宾仪式感。'
        : '公区尺度开阔通透，兼顾家人团聚与朋友来访。'
    }${
      hasPets
        ? '地面与沙发特意选用了宠物友好防滑耐抓面料，毛孩子自由奔跑也很好打理。'
        : ''
    }向外延伸至多功能阳台，晾晒区隐蔽收口，留出阳光休闲角和您打理绿植、插鲜切花的专属花台。`,
    `【三 · 餐厅与封闭中厨】来到餐厅，宽敞的 6 人日常大餐桌轻松满足一家人几乎每日三餐的烟火气。${
      hasClosedKitchen
        ? '旁边是您最看重的封闭式易清洁中厨——我们严守红线绝不做开放式，将炉灶与水池对调顺畅洗切炒动线，配强吸力抽油烟机与厨房专用空调，蒸烤箱、洗碗机、净水机与垃圾处理器全部精准嵌入，夏天爆炒也清爽舒心。'
        : '厨房采用高效洗切炒动线与全套嵌入式厨电，清爽易打理。'
    }`,
    `【四 · 书房与主卧套房】穿过静谧走道进入书房，${
      hasStudy ? '轻松容纳两张书桌供三人同时学习办公，' : ''
    }${
      hasPiano ? '并在远离直吹与热源的声学黄金位预留了立式钢琴区。' : '收纳与采光兼得。'
    }最后走进主卧：${
      hasNoBedroomTv ? '按您的要求彻底告别电视与视听干扰，回归纯粹睡眠氛围；' : ''
    }${
      hasBedSofa ? '床尾放一张轻盈休闲沙发，睡前阅读小憩格外惬意；' : ''
    }旁侧衔接内部多隔断的步入式衣帽间，衣物分类一目了然。两个阴面卫生间已为您扩宽尺度并严格做干湿分离，${
      hasMirrorStrip
        ? '镜前采用高显指柔光防雾灯带、彻底取消化妆镜上方刺眼顶射灯，让您每天清晨都拥有自然柔和的梳妆光线。'
        : '配合防雾镜前柔光照明，兼顾日常洗漱与精致梳妆体验。'
    }`
  ].join('\n\n')
}
