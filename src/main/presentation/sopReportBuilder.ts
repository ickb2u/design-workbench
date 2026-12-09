import { mkdirSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  DRAWING_CHECKLIST_ITEMS,
  PRE_DELIVERY_CHECKS,
  SOP_STAGES,
  type ConceptOptionItem,
  type DesignBriefIR,
  type ProjectSopState,
  type SopStageId
} from '../../shared/sop/designerSopTypes'
import {
  SITE_SURVEY_CATEGORY_LABELS,
  type BudgetTradeoffItem,
  type SiteSurveyPin,
  type StudioBrandProfile
} from '../../shared/sop/studioToolkitTypes'
import {
  buildExportStamp,
  escapeHtml,
  resolveBrandContext,
  safeFileName,
  sanitizeRasterDataUrl
} from './sharedExportKit'

const esc = (s: unknown) => escapeHtml(s).replace(/\u2028/g, '&#8232;').replace(/\u2029/g, '&#8233;')

const formatCny = (amount: number): string => {
  const safe = Number.isFinite(amount) ? Math.round(amount) : 0
  return `${safe > 0 ? '+' : safe < 0 ? '-' : ''}¥${Math.abs(safe).toLocaleString('zh-CN')}`
}

const formatDateDisplay = (iso?: string): string => {
  if (!iso) return '____ 年 __ 月 __ 日'
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return esc(iso)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

const dataTable = (cols: Array<[string, string?]>, rowsHtml: string, cls = ''): string =>
  `<table class="data-table${cls ? ' ' + cls : ''}"><thead><tr>${cols.map(([h, w]) => `<th${w ? ` style="width:${w}"` : ''}>${h}</th>`).join('')}</tr></thead><tbody>${rowsHtml}</tbody></table>`

const renderStageGateBadge = (sopState: ProjectSopState, stageId: SopStageId): string => {
  const meta = SOP_STAGES.find((s) => s.id === stageId)
  const conf = sopState.stageConfirmations?.[stageId]
  const done = Boolean(conf?.confirmed)
  const label = meta ? `${meta.label} · ${meta.gateLabel}` : stageId
  const status = done ? `已签字确认${conf?.confirmedBy ? `（${esc(conf.confirmedBy)}）` : ''}` : '待签字确认'
  return `<div class="gate-pill ${done ? 'gate-done' : 'gate-pending'}"><span class="gate-box">${done ? '☑' : '☐'}</span><span>${esc(label)}：${status}</span></div>`
}

function renderSiteSurveyBlock(siteSurveyPins?: SiteSurveyPin[]): string {
  const pins = Array.isArray(siteSurveyPins) ? siteSurveyPins : []
  if (pins.length === 0) {
    return `<div class="sub-block avoid-break"><h3>1.5 现场量房勘察与梁位/管井点位记录</h3><div class="info-note">尚未录入现场量房点位，可在「设计 SOP → 阶段一 → 现场量房钉板」中标注。</div></div>`
  }
  const beamHeights = pins.map((p) => p.beamHeightMm).filter((h): h is number => typeof h === 'number' && Number.isFinite(h) && h > 0)
  const minBeamMm = beamHeights.length > 0 ? Math.min(...beamHeights) : null
  const beamWarningHtml = minBeamMm !== null && minBeamMm < 2400
    ? `<div class="redline-box avoid-break"><div class="redline-title">⚠ 梁底净高预警：实测最低梁底标高 ${minBeamMm} mm（低于 2400 mm 标准净高红线）</div><div style="color:#7a1b1b;font-size:11px">请于深化吊顶、中央空调内机隐藏、新风过梁及通顶定制柜复尺前重点复核该梁位避让与局部跌级方案，避免现场压抑或返工。</div></div>`
    : ''

  const rows = pins.map((pin, idx) => {
    const code = pin.code?.trim() || `S${idx + 1}`
    const cat = SITE_SURVEY_CATEGORY_LABELS[pin.category] || String(pin.category || '')
    const room = pin.room?.trim() || '未标注空间'
    const hasNet = typeof pin.netHeightMm === 'number' && Number.isFinite(pin.netHeightMm) && pin.netHeightMm > 0
    const hasBeam = typeof pin.beamHeightMm === 'number' && Number.isFinite(pin.beamHeightMm) && pin.beamHeightMm > 0
    const beamLow = hasBeam && (pin.beamHeightMm as number) < 2400
    const hParts = [hasNet ? `净高 ${Math.round(pin.netHeightMm as number)}` : '', hasBeam ? `梁底 ${Math.round(pin.beamHeightMm as number)}` : ''].filter(Boolean)
    const hText = hParts.join(' / ') || '未测录'
    const coord = Number.isFinite(pin.xPct) && Number.isFinite(pin.yPct) ? ` <span class="muted">(${Math.round(pin.xPct)}%, ${Math.round(pin.yPct)}%)</span>` : ''
    const safePhoto = sanitizeRasterDataUrl(pin.photoDataUrl, 8 * 1024 * 1024)
    const photoCell = safePhoto ? `<img class="survey-thumb" src="${safePhoto}" alt="${esc(code)}" />` : '<span class="muted">—</span>'
    return `<tr><td class="center"><strong>${esc(code)}</strong></td><td>${esc(cat)}</td><td>${esc(room)}</td><td class="${beamLow ? 'delta-up' : ''}">${beamLow ? `<strong>${esc(hText)} ⚠</strong>` : esc(hText)}</td><td>${esc(pin.note || '—')}${coord}</td><td class="center">${photoCell}</td></tr>`
  }).join('')

  return `<div class="sub-block"><h3>1.5 现场量房勘察与梁位/管井点位记录（共 ${pins.length} 个实测点位）</h3>${beamWarningHtml}${dataTable([['编号', '8%'], ['类型', '14%'], ['所在空间', '13%'], ['净高 / 梁底标高 (mm)', '17%'], ['现场记录说明'], ['现场实拍缩略图', '14%']], rows, 'compact')}</div>`
}

function renderBudgetTradeoffsBlock(budgetTradeoffs?: BudgetTradeoffItem[]): string {
  const applied = Array.isArray(budgetTradeoffs) ? budgetTradeoffs.filter((it) => Boolean(it && it.applied)) : []
  if (applied.length === 0) return ''
  const totalDelta = applied.reduce((s, it) => s + (Number.isFinite(it.deltaCny) ? Math.round(it.deltaCny) : 0), 0)
  const sign = totalDelta > 0 ? '+' : totalDelta < 0 ? '-' : ''
  const deltaCls = (n: number) => (n > 0 ? 'delta-up' : n < 0 ? 'delta-down' : '')

  const rows = applied.map((it, idx) => {
    const d = Number.isFinite(it.deltaCny) ? Math.round(it.deltaCny) : 0
    const note = it.note?.trim() ? `<div class="muted" style="font-size:10px;margin-top:2px">备注：${esc(it.note.trim())}</div>` : ''
    return `<tr><td class="center muted">${String(idx + 1).padStart(2, '0')}</td><td class="center">${esc(it.category)}</td><td><strong>${esc(it.title)}</strong></td><td>${esc(it.baselineSpec)} → <strong>${esc(it.downgradeSpec)}</strong>${note}</td><td class="right ${deltaCls(d)}"><strong>${esc(formatCny(d))}</strong></td></tr>`
  }).join('') + `<tr class="tradeoff-total-row"><td colspan="4"><strong>减配/增配优化净额合计（共 ${applied.length} 项生效）</strong></td><td class="right ${deltaCls(totalDelta)}"><strong>${esc(formatCny(totalDelta))}（${sign}${(Math.abs(totalDelta) / 10000).toFixed(2)} 万元）</strong></td></tr>`

  return `<div class="sub-block avoid-break"><h3>预算减配优化方案对照表（已采纳 ${applied.length} 项调整）</h3>${dataTable([['序号', '7%'], ['类别', '12%'], ['调整项', '20%'], ['原配基准方案 → 优化替代方案'], ['单次增减额', '15%']], rows, 'compact')}</div>`
}

function renderBriefSection(brief: DesignBriefIR | null, sopState: ProjectSopState, siteSurveyPins?: SiteSurveyPin[], leadDesigner?: string): string {
  const stage1 = sopState.stageConfirmations?.['stage1-brief']
  const siteSurveyHtml = renderSiteSurveyBlock(siteSurveyPins)
  if (!brief) {
    return `<section class="section"><div class="section-head"><h2>一、客户九维度《设计任务书》</h2>${renderStageGateBadge(sopState, 'stage1-brief')}</div><div class="empty-box">尚未解析客户需求问卷。请在工作台「阶段一 · 需求定向」粘贴原始问卷并生成结构化《设计任务书》后重新导出。</div>${siteSurveyHtml}</section>`
  }

  const basicRows: Array<[string, string, string, string]> = [
    ['业主称呼', brief.clientName || '待确认', '项目地址', brief.projectLocation || '待确认'],
    ['建筑面积', brief.areaM2 !== undefined ? `${brief.areaM2} ㎡` : '【待补问】未填写', '总装修概预算', brief.budgetWan !== undefined ? `约 ${brief.budgetWan} 万元` : '【待补问】未填写'],
    ['原始户型', brief.roomLayout || '待确认', '物业类型', brief.propertyType || '待确认'],
    ['楼层朝向', brief.floorInfo || '待确认', '预计居住年限', brief.serviceYears || '待确认'],
    ['交房时间', brief.handoverDate || '【待补问】', '计划入住时间', brief.moveInDate || '【待补问】'],
    ['风格体系', brief.stylePalette.styleName || '待定', '偏好色系', brief.stylePalette.colors.join(' / ') || '待确认']
  ]
  const nineDims: Array<[string, string, string]> = [
    ['01', '预算边界', brief.nineDimensions.budget],
    ['02', '时间工期', brief.nineDimensions.timeline],
    ['03', '决策机制', brief.nineDimensions.decisionMaker],
    ['04', '现有资源与约束', brief.nineDimensions.existingResources],
    ['05', '参考意向', brief.nineDimensions.references],
    ['06', '居住人群与作息', brief.nineDimensions.peopleAndTime],
    ['07', '动线与生活习惯', brief.nineDimensions.circulationAndHabits],
    ['08', '收纳与物品清单', brief.nineDimensions.storageAndItems],
    ['09', '审美与底线红线', brief.nineDimensions.aestheticsAndRedlines]
  ]
  const redlinesHtml = brief.redlines.length
    ? `<div class="redline-box avoid-break"><div class="redline-title">业主绝对底线红线（全案强制校验 · 严禁触碰）</div><ul class="redline-list">${brief.redlines.map((r) => `<li><strong>严禁：</strong>${esc(r)}</li>`).join('')}</ul></div>`
    : `<div class="info-note">暂未识别到特殊否定红线项，建议面谈时再次向业主复核禁忌事项。</div>`
  const mustHavesHtml = brief.mustHaves.length
    ? `<ul class="bullet-grid">${brief.mustHaves.map((it) => `<li><span class="dot">●</span>${esc(it)}</li>`).join('')}</ul>`
    : `<p class="muted">暂无提取到的专项刚需条目</p>`
  const equipmentHtml = brief.equipmentList.length
    ? `<div class="chip-list">${brief.equipmentList.map((eq) => `<span class="chip">${esc(eq)}</span>`).join('')}</div>`
    : `<p class="muted">暂无提取到的专项设备条目</p>`
  const missingHtml = brief.missingRiskItems.length
    ? `<div class="sub-block avoid-break"><h3>缺失风险项与追问清单（共 ${brief.missingRiskItems.length} 项）</h3>${dataTable(
        [['所属维度', '14%'], ['缺失字段', '18%'], ['风险级', '10%'], ['标准追问话术']],
        brief.missingRiskItems.map((m) => `<tr><td>${esc(m.dimension)}</td><td><strong>${esc(m.field)}</strong></td><td><span class="sev ${m.severity === 'high' ? 'sev-high' : 'sev-med'}">${m.severity === 'high' ? '高风险' : '中风险'}</span></td><td>${esc(m.followUpQuestion)}</td></tr>`).join(''),
        'compact'
      )}</div>`
    : `<div class="ok-banner">九维度核心关键信息完整，无高风险缺失项。</div>`

  return `<section class="section">
    <div class="section-head"><h2>一、客户九维度《设计任务书》</h2>${renderStageGateBadge(sopState, 'stage1-brief')}</div>
    <table class="kv-table avoid-break"><tbody>
      ${basicRows.map(([k1, v1, k2, v2]) => `<tr><th class="kv-key">${esc(k1)}</th><td>${esc(v1)}</td><th class="kv-key">${esc(k2)}</th><td>${esc(v2)}</td></tr>`).join('')}
      <tr><th class="kv-key">灯光与材质基调</th><td colspan="3"><div><strong>灯光：</strong>${esc(brief.stylePalette.lightingNote || '柔和防眩分区照明')}</div><div style="margin-top:4px"><strong>建议材质：</strong>${esc(brief.stylePalette.materials.join('；') || '待方案阶段留样确认')}</div></td></tr>
    </tbody></table>
    ${redlinesHtml}
    <div class="sub-block avoid-break"><h3>九维度需求汇总</h3>${dataTable(
      [['序号', '7%'], ['任务书维度', '19%'], ['业主核心需求与设计边界记录']],
      nineDims.map(([i, d, c]) => `<tr><td class="center muted">${esc(i)}</td><td><strong>${esc(d)}</strong></td><td>${esc(c)}</td></tr>`).join('')
    )}</div>
    <div class="two-col avoid-break">
      <div class="card"><h3>业主刚需功能清单（${brief.mustHaves.length} 项）</h3>${mustHavesHtml}</div>
      <div class="card"><h3>全屋专项设备与水电前置清单（${brief.equipmentList.length} 项）</h3>${equipmentHtml}</div>
    </div>
    ${missingHtml}${siteSurveyHtml}
    <div class="sign-box avoid-break">
      <div class="sign-title">《设计任务书》双签字确认栏（签字即锁定九维度需求与底线红线）</div>
      <div class="sign-grid">
        <div class="sign-cell"><div class="sign-label">业主签字确认：</div><div class="sign-line">${stage1?.confirmed && stage1.confirmedBy ? esc(stage1.confirmedBy) : ''}</div><div class="sign-meta">日期：${stage1?.confirmed ? formatDateDisplay(stage1.confirmedAt) : '____ 年 __ 月 __ 日'}</div></div>
        <div class="sign-cell"><div class="sign-label">主案设计师签字${leadDesigner ? `（${esc(leadDesigner)}）` : ''}：</div><div class="sign-line"></div><div class="sign-meta">备注：${stage1?.note ? esc(stage1.note) : '已完整核对全部红线、量房点位与缺失补问项'}</div></div>
      </div>
    </div>
  </section>`
}

function renderConceptSection(options: ConceptOptionItem[], sopState: ProjectSopState, budgetTradeoffs?: BudgetTradeoffItem[]): string {
  const stage2 = sopState.stageConfirmations?.['stage2-concept']
  const tradeoffsHtml = renderBudgetTradeoffsBlock(budgetTradeoffs)
  if (!options?.length) {
    return `<section class="section"><div class="section-head"><h2>二、概念提案三案取舍摘要</h2>${renderStageGateBadge(sopState, 'stage2-concept')}</div><div class="empty-box">尚未生成 A / B / C 概念对比方案。可在工作台「阶段二 · 概念提案」一键生成三套取舍对比方案并选定冻结。</div>${tradeoffsHtml}</section>`
  }
  const cards = options.map((opt) => `<div class="concept-card avoid-break ${opt.recommended ? 'concept-rec' : ''}">
    <div class="concept-top"><div class="concept-id">方案 ${esc(opt.optionId)}</div><div class="concept-badges"><span class="badge">${opt.source === 'designer-cad' ? '设计师 CAD 基准' : 'AI 衍生方案'}</span>${opt.recommended ? '<span class="badge badge-rec">★ 主案推荐</span>' : ''}</div></div>
    <div class="concept-title">${esc(opt.title)}</div>
    <div class="concept-focus">${esc(opt.focusTag)} ｜ 预估预算：<strong>${esc(opt.budgetRangeWan)}</strong></div>
    <p class="concept-desc">${esc(opt.circulationSummary)}</p>
    <div class="tradeoff-pair">
      <div><div class="mini-head mini-good">✓ 核心解决痛点</div><ul class="mini-list">${opt.solves.map((s) => `<li>${esc(s)}</li>`).join('')}</ul></div>
      <div><div class="mini-head mini-warn">△ 空间/成本取舍</div><ul class="mini-list">${opt.sacrifices.map((s) => `<li>${esc(s)}</li>`).join('')}</ul></div>
    </div>
    <div class="oneline"><strong>一句话取舍：</strong>${esc(opt.oneLineTradeoff)}</div>
    ${opt.recommendReason ? `<div class="rec-reason"><strong>推荐理由：</strong>${esc(opt.recommendReason)}</div>` : ''}
  </div>`).join('')

  return `<section class="section page-break-before">
    <div class="section-head"><h2>二、概念提案三案取舍摘要</h2>${renderStageGateBadge(sopState, 'stage2-concept')}</div>
    <div class="concept-grid">${cards}</div>${tradeoffsHtml}
    <div class="sign-box avoid-break">
      <div class="sign-title">平面概念方案选定冻结签字（冻结后转入施工图深化，重大格局变更将进入变更签证流程）</div>
      <div class="sign-grid">
        <div class="sign-cell"><div class="sign-label">选定冻结方案： ☐ 方案 A &nbsp;&nbsp; ☐ 方案 B &nbsp;&nbsp; ☐ 方案 C</div><div class="sign-meta">备注：${stage2?.note ? esc(stage2.note) : '______________________________'}</div></div>
        <div class="sign-cell"><div class="sign-label">业主签字冻结：</div><div class="sign-line">${stage2?.confirmed && stage2.confirmedBy ? esc(stage2.confirmedBy) : ''}</div><div class="sign-meta">日期：${stage2?.confirmed ? formatDateDisplay(stage2.confirmedAt) : '____ 年 __ 月 __ 日'}</div></div>
      </div>
    </div>
  </section>`
}

function renderDeepeningSection(sopState: ProjectSopState): string {
  const checklist = sopState.drawingChecklist || {}
  const doneCount = DRAWING_CHECKLIST_ITEMS.filter((i) => Boolean(checklist[i.id])).length
  const stage3 = sopState.stageConfirmations?.['stage3-deepening']
  const drawingRows = DRAWING_CHECKLIST_ITEMS.map((item) => {
    const checked = Boolean(checklist[item.id])
    const aux = !item.supportsAiColorize ? '标准 CAD/表格交付'
      : item.colorizeMode === 'colored-floorplan' ? '支持 AI 彩平深化'
      : item.colorizeMode === 'colored-mep' ? '支持 AI 水电彩图' : '支持 AI 立面着色'
    return `<tr class="${checked ? 'row-checked' : ''}"><td class="center check-mark">${checked ? '☑' : '☐'}</td><td class="center muted">${String(item.index).padStart(2, '0')}</td><td><strong>${esc(item.title)}</strong></td><td>${esc(item.detail)}</td><td class="center muted">${esc(aux)}</td></tr>`
  }).join('')
  const reviewTiers: Array<[string, string, string, string]> = [
    ['一级 · 设计人自校', '逐项对照《设计任务书》红线、定制柜模数（600/400mm）、净宽尺寸、门扇开启防碰撞及标高连续性', '', '____/__/__'],
    ['二级 · 专业负责人复核', '核查承重墙零拆改、水电强弱电 16A 专线回路负荷、防水排坡、暖通空调检修口与天花标高碰撞', '', '____/__/__'],
    ['三级 · 项目负责人审定', '终审图纸—主材采购表—五金单列防替换表三件套一致，确认施工落地性与预算闭环可控', stage3?.confirmed && stage3.confirmedBy ? esc(stage3.confirmedBy) : '', stage3?.confirmed ? formatDateDisplay(stage3.confirmedAt) : '____/__/__']
  ]
  return `<section class="section page-break-before">
    <div class="section-head"><h2>三、深化施工图 9 项清单打卡 &amp; 三级校审签字栏</h2>${renderStageGateBadge(sopState, 'stage3-deepening')}</div>
    <div class="progress-summary">当前施工图深化完成度：<strong>${doneCount} / ${DRAWING_CHECKLIST_ITEMS.length}</strong> 项（图纸—材料表—单列五金表须三件套互校无误后方可发图施工）</div>
    ${dataTable([['状态', '7%'], ['序号', '7%'], ['施工图纸 / 交付清单', '20%'], ['深化内容与校审红线要点'], ['深化辅助', '16%']], drawingRows, 'avoid-break')}
    <div class="sub-block avoid-break"><h3>施工图三级校审签字栏</h3>${dataTable(
      [['校审层级', '18%'], ['核心核验责任与红线把关内容'], ['签字确认', '18%'], ['校审日期', '16%']],
      reviewTiers.map(([lvl, desc, sign, dt]) => `<tr><td><strong>${lvl}</strong></td><td>${desc}</td><td>${sign}</td><td>${dt}</td></tr>`).join('')
    )}</div>
  </section>`
}

function renderChangeOrdersSection(sopState: ProjectSopState): string {
  const orders = Array.isArray(sopState.changeOrders) ? sopState.changeOrders : []
  const signedCount = orders.filter((o) => o.status === 'signed').length
  const totalDelta = orders.reduce((s, o) => s + (Number.isFinite(o.costDeltaCny) ? o.costDeltaCny : 0), 0)
  const kpis: Array<[string, string, string?]> = [
    ['变更总笔数', `${orders.length} 项`],
    ['已签字生效', `${signedCount} 项`],
    ['待签字挂起', `${orders.length - signedCount} 项`],
    ['累计费用增减', esc(formatCny(totalDelta)), totalDelta > 0 ? 'delta-up' : '']
  ]
  const tableHtml = orders.length
    ? dataTable(
        [['签证编号', '12%'], ['日期', '11%'], ['变更原因', '24%'], ['影响范围', '22%'], ['费用增减', '12%'], ['状态', '9%'], ['签字人', '10%']],
        orders.map((o) => `<tr><td><strong>${esc(o.code || o.id)}</strong></td><td class="center">${esc(o.date || '-')}</td><td>${esc(o.reason)}</td><td>${esc(o.impactScope)}</td><td class="right ${o.costDeltaCny > 0 ? 'delta-up' : o.costDeltaCny < 0 ? 'delta-down' : ''}"><strong>${esc(formatCny(o.costDeltaCny))}</strong></td><td class="center"><span class="status-tag ${o.status === 'signed' ? 'st-signed' : 'st-pending'}">${o.status === 'signed' ? '已签字' : '待签字'}</span></td><td class="center">${esc(o.signedBy || '待签')}</td></tr>`).join('')
      )
    : `<div class="empty-box">当前暂无工程变更签证记录。施工期间如发生增减项或局部改图，必须先签字确认费用与工期影响再动工。</div>`

  const retrospectiveAlert = orders.length >= 3
    ? `<div class="retro-alert avoid-break">
        <div class="retro-title">⚠ 需求遗漏复盘提醒（当前累计变更已达 ${orders.length} 项 ≥ 3 项预警阈值）</div>
        <p class="retro-desc">根据全案 SOP 质量门控规则：单项目变更签证达到或超过 3 项时，主案设计师与项目负责人须立即触发一次<strong>需求遗漏与图纸会审复盘</strong>，杜绝无序增项与后期返工。</p>
        <div class="retro-form">
          <div class="retro-row"><strong>1. 主要根因归类（勾选）：</strong> ☐ 阶段一需求漏采 &nbsp;&nbsp; ☐ 现场原始复尺偏差 &nbsp;&nbsp; ☐ 业主临时改意 &nbsp;&nbsp; ☐ 供应链/主材停产替换 &nbsp;&nbsp; ☐ 图纸会审冲突</div>
          <div class="retro-row"><strong>2. 复盘记录与止损纠偏措施：</strong></div>
          <div class="write-lines"><div class="write-line"></div><div class="write-line"></div><div class="write-line"></div></div>
          <div class="retro-sign">复盘责任人签字：____________________ &nbsp;&nbsp;&nbsp;&nbsp; 复核日期：____ 年 __ 月 __ 日</div>
        </div>
      </div>`
    : ''

  return `<section class="section">
    <div class="section-head"><h2>四、变更签证台账</h2><div class="gate-pill ${orders.length >= 3 ? 'gate-warn' : 'gate-done'}"><span>累计变更 ${orders.length} 项 ｜ 费用净增减：${esc(formatCny(totalDelta))}</span></div></div>
    <div class="kpi-strip avoid-break">${kpis.map(([l, v, c]) => `<div class="kpi-item"><div class="kpi-label">${l}</div><div class="kpi-val${c ? ' ' + c : ''}">${v}</div></div>`).join('')}</div>
    ${tableHtml}${retrospectiveAlert}
  </section>`
}

const KICKOFF_POINTS: Array<[string, string]> = [
  ['1. 承重与拆改边界确认', '现场喷漆放线标明拆墙与新建墙边界，四方复核零触碰承重墙、配重墙及剪力墙。'],
  ['2. 业主底线红线现场交底', '逐条口头并书面复述任务书绝对红线（如封闭中厨、零卧室电视、镜前灯带忌顶射灯等）。'],
  ['3. 水电与大设备前置放线', '核对中央空调、地暖分水器、厨房空调、蒸烤箱/洗碗机 16A 独立专线与大酒柜不断电回路。'],
  ['4. 五金单列防替换锁牌', '项目经理签收《五金单列防替换表》，明确铰链/滑轨/地漏/角阀锁牌验收，严禁私自降配。'],
  ['5. 成品保护与物业报批', '完成入户门、电梯厅、原燃气表与下水管保护，明确施工时段、垃圾清运与邻里沟通机制。']
]

const CONCEALED_STANDARDS: Array<[string, string, string]> = [
  ['节点 01', '拆改砌墙与门洞复核', '新砌墙植筋拉结、顶部斜砌塞缝、门洞过梁到位；厨房/暗卫扩宽后净尺寸误差 ≤ 5mm。'],
  ['节点 02', '强弱电开槽布管与专线测试', '强弱电间距 ≥ 300mm（交叉锡箔屏蔽），大功率 4mm²/6mm² 独立回路通断与绝缘电阻合格，全景留影。'],
  ['节点 03', '给排水打压与坡度测试', 'PPR 水管 0.8MPa 打压稳压 30 分钟压降 ≤ 0.05MPa；下水管通球/灌水试验畅通无倒坡。'],
  ['节点 04', '厨卫防水与 48h 闭水试验', '淋浴区防水上返 ≥ 1800mm、干区 ≥ 300mm，门槛做止水墩；闭水 48 小时楼下顶面无渗漏并签字。'],
  ['节点 05', '吊顶龙骨与隐蔽设备留档', '轻钢龙骨间距规范、转角 L 型整板防裂；中央空调排水坡度、地暖保温反射膜与镜前灯带线位留档。'],
  ['节点 06', '瓷砖空鼓与定制复尺放样', '墙地砖空鼓率符合国标（边角单块 ≤ 5%）、阴阳角垂直度 ≤ 2mm；全屋定制完成二尺复尺后下单。']
]

function renderDeliverySection(sopState: ProjectSopState): string {
  const checks = sopState.preDeliveryChecks || {}
  const stage4 = sopState.stageConfirmations?.['stage4-delivery']
  const donePre = PRE_DELIVERY_CHECKS.filter((c) => Boolean(checks[c.id])).length

  return `<section class="section page-break-before">
    <div class="section-head"><h2>五、开工四方交底要点 + 6 节点隐蔽验收标准 + 交付前自查单</h2>${renderStageGateBadge(sopState, 'stage4-delivery')}</div>
    <div class="sub-block avoid-break"><h3>5.1 开工四方交底要点（业主 / 主案设计师 / 项目经理 / 监理）</h3>${dataTable(
      [['交底项目', '26%'], ['四方现场确认执行标准'], ['确认', '10%']],
      KICKOFF_POINTS.map(([t, d]) => `<tr><td><strong>${esc(t)}</strong></td><td>${esc(d)}</td><td class="center">☐</td></tr>`).join(''),
      'compact'
    )}</div>
    <div class="sub-block avoid-break"><h3>5.2 6 节点隐蔽工程验收标准</h3>${dataTable(
      [['验收节点', '11%'], ['分项工程名称', '24%'], ['量化验收标准与留档要求'], ['验收签字', '14%']],
      CONCEALED_STANDARDS.map(([c, n, s]) => `<tr><td class="center"><strong>${esc(c)}</strong></td><td><strong>${esc(n)}</strong></td><td>${esc(s)}</td><td class="center muted">☐ 合格</td></tr>`).join(''),
      'compact'
    )}</div>
    <div class="checklist-card avoid-break">
      <div class="checklist-head"><h3>5.3 《交付前 6 项自查单（打印随图）》</h3><span>已完成 ${donePre} / ${PRE_DELIVERY_CHECKS.length} 项</span></div>
      ${dataTable(
        [['勾选', '8%'], ['序号', '8%'], ['关键交付门控自查项', '30%'], ['对应 SOP 阶段', '22%'], ['核查人签字', '16%'], ['核查日期', '16%']],
        PRE_DELIVERY_CHECKS.map((it, idx) => {
          const done = Boolean(checks[it.id])
          return `<tr class="${done ? 'row-checked' : ''}"><td class="center check-mark">${done ? '☑' : '☐'}</td><td class="center muted">0${idx + 1}</td><td><strong>${esc(it.label)}</strong></td><td class="muted">${esc(it.stageHint)}</td><td></td><td class="center muted">____/__/__</td></tr>`
        }).join(''),
        'compact'
      )}
      <div class="four-party-sign">
        <div><strong>业主竣工签收：</strong>__________________</div>
        <div><strong>主案设计师：</strong>__________________</div>
        <div><strong>施工项目经理：</strong>__________________</div>
        <div><strong>工程监理/日期：</strong>${stage4?.confirmed ? formatDateDisplay(stage4.confirmedAt) : '____ 年 __ 月 __ 日'}</div>
      </div>
    </div>
  </section>`
}

const SOP_CSS = `@page{size:A4 portrait;margin:13mm 13mm 15mm 13mm}
*{box-sizing:border-box}
html,body{margin:0;padding:0;background:#eceae4;color:#1c2026;font-family:-apple-system,BlinkMacSystemFont,"PingFang SC","Hiragino Sans GB","Microsoft YaHei","Noto Sans CJK SC",sans-serif;font-size:11.5px;line-height:1.55;-webkit-print-color-adjust:exact;print-color-adjust:exact}
.screen-toolbar{position:sticky;top:0;z-index:20;display:flex;justify-content:space-between;align-items:center;padding:10px 24px;background:#1b1f27;color:#f4e3bc;border-bottom:1px solid #303644}
.screen-toolbar .tb-title{font-size:13px;font-weight:600;letter-spacing:.4px}
.print-btn{appearance:none;border:1px solid #d4b483;background:#d4b483;color:#1a1d24;font-weight:600;font-size:12px;padding:6px 14px;border-radius:6px;cursor:pointer}
.print-btn:hover{background:#e2c598}
.sheet{width:210mm;max-width:100%;margin:18px auto 32px;padding:16mm 14mm 18mm;background:#fff;box-shadow:0 10px 32px rgba(20,24,32,.14)}
.doc-header{border-bottom:2px solid #1e222a;padding-bottom:12px;margin-bottom:16px;display:flex;justify-content:space-between;align-items:flex-end;gap:16px}
.doc-kicker{font-size:10px;letter-spacing:1.6px;text-transform:uppercase;color:#8b6a35;font-weight:700;margin-bottom:4px}
.doc-title{margin:0;font-size:20px;line-height:1.25;color:#14171d}
.doc-sub{margin-top:4px;color:#5b6370;font-size:11px}
.doc-meta{text-align:right;font-size:10.5px;color:#4f5764;white-space:nowrap}
.stage-strip{display:grid;grid-template-columns:repeat(4,1fr);gap:8px;margin-bottom:18px}
.stage-step{border:1px solid #d9dde3;border-radius:6px;padding:7px 9px;background:#faf9f6}
.stage-step.done{border-color:#c69f5d;background:#fbf6eb}
.stage-step-top{font-weight:700;font-size:11px;color:#1e222a}
.stage-step-gate{font-size:10px;color:#666e7a;margin-top:2px}
.section{margin-bottom:20px}
.section-head{display:flex;justify-content:space-between;align-items:center;gap:12px;border-left:4px solid #b88b44;padding:4px 0 4px 10px;margin-bottom:10px;background:linear-gradient(90deg,#faf6ee 0%,rgba(250,246,238,0) 100%)}
.section-head h2{margin:0;font-size:14.5px;color:#161920}
h3{margin:0 0 7px;font-size:12px;color:#1f242d}
.gate-pill{display:inline-flex;align-items:center;gap:5px;padding:3px 9px;border-radius:999px;font-size:10.5px;font-weight:600;white-space:nowrap}
.gate-done{background:#edf7f0;color:#1f6b3b;border:1px solid #b9e0c6}
.gate-pending{background:#f4f5f7;color:#555e6c;border:1px solid #d8dde4}
.gate-warn{background:#fff1f0;color:#b42318;border:1px solid #f5b5b0}
.kv-table,.data-table{width:100%;border-collapse:collapse;margin-bottom:11px;font-size:11px}
.kv-table th,.kv-table td,.data-table th,.data-table td{border:1px solid #d6dbe2;padding:6px 8px;vertical-align:top;word-break:break-word}
.kv-key{width:15%;background:#f4f6f9;color:#2b313c;font-weight:600;text-align:left}
.data-table thead th{background:#1e222a;color:#f4e3bc;font-weight:600;text-align:left;padding:6px 8px}
.data-table.compact th,.data-table.compact td{padding:5px 7px}
.data-table tbody tr:nth-child(even){background:#fafbfc}
.row-checked{background:#f5fbf7!important}
.center{text-align:center!important}
.right{text-align:right!important}
.muted{color:#67707d}
.check-mark{font-size:14px;font-weight:700;color:#1e6f40}
.redline-box{border:2px solid #c92a2a;background:#fff5f5;border-radius:6px;padding:10px 12px;margin:10px 0 12px}
.redline-title{color:#b42318;font-weight:700;font-size:12px;margin-bottom:6px}
.redline-list{margin:0;padding-left:18px;color:#7a1b1b}
.redline-list li{margin:3px 0}
.sub-block{margin-top:12px}
.two-col{display:grid;grid-template-columns:1.25fr 1fr;gap:10px;margin:10px 0 12px}
.card{border:1px solid #d6dbe2;border-radius:6px;padding:9px 11px;background:#fcfcfd}
.bullet-grid{list-style:none;margin:0;padding:0}
.bullet-grid li{margin:3px 0;display:flex;align-items:flex-start;gap:6px}
.dot{color:#b88b44;font-size:9px;margin-top:2px}
.chip-list{display:flex;flex-wrap:wrap;gap:6px}
.chip{display:inline-block;padding:3px 8px;border-radius:4px;border:1px solid #d6c3a1;background:#faf5ea;color:#5c451d;font-size:10.5px;font-weight:600}
.sev{display:inline-block;padding:1px 6px;border-radius:4px;font-size:10px;font-weight:700}
.sev-high{background:#ffe4e6;color:#be123c}
.sev-med{background:#fef3c7;color:#92400e}
.ok-banner{border:1px solid #b7e1c4;background:#f0faf3;color:#1f6b3b;padding:8px 11px;border-radius:6px;margin:10px 0;font-weight:600}
.info-note,.empty-box{border:1px dashed #c4cbd5;background:#f8f9fb;color:#555f6e;padding:10px 12px;border-radius:6px;margin:8px 0 12px}
.sign-box{border:1px solid #c9cfd8;border-radius:6px;padding:10px 12px;margin-top:12px;background:#faf9f5}
.sign-title{font-weight:700;font-size:11.5px;color:#1f242d;margin-bottom:8px}
.sign-grid{display:grid;grid-template-columns:1fr 1fr;gap:18px}
.sign-label{font-size:11px;font-weight:600;color:#363d49}
.sign-line{min-height:24px;border-bottom:1px solid #5c6472;margin:4px 0 5px;padding-top:4px;font-weight:700;color:#14171d}
.sign-meta{font-size:10.5px;color:#616a78}
.concept-grid{display:grid;grid-template-columns:1fr;gap:10px}
.concept-card{border:1px solid #d6dbe2;border-radius:6px;padding:10px 12px;background:#fff}
.concept-rec{border:2px solid #b88b44;background:#fffdf8}
.concept-top{display:flex;justify-content:space-between;align-items:center;margin-bottom:4px}
.concept-id{font-size:11px;font-weight:700;color:#8b6a35;letter-spacing:.6px}
.concept-badges{display:flex;gap:6px}
.badge{padding:2px 7px;border-radius:4px;font-size:10px;background:#eef1f5;color:#374151;font-weight:600}
.badge-rec{background:#b88b44;color:#fff}
.concept-title{font-size:13px;font-weight:700;color:#161920}
.concept-focus{font-size:10.5px;color:#5b6370;margin:2px 0 6px}
.concept-desc{margin:0 0 8px;color:#2b313c}
.tradeoff-pair{display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-bottom:7px}
.mini-head{font-size:10.5px;font-weight:700;margin-bottom:3px}
.mini-good{color:#1f6b3b}
.mini-warn{color:#9a5b13}
.mini-list{margin:0;padding-left:16px;font-size:10.5px;color:#38404d}
.oneline{padding:5px 8px;background:#f5f6f8;border-radius:4px;font-size:10.5px}
.rec-reason{margin-top:5px;padding:5px 8px;background:#fbf3e2;border-left:3px solid #b88b44;font-size:10.5px;color:#5a4319}
.progress-summary{padding:7px 10px;background:#f7f4ec;border:1px solid #e3d6bc;border-radius:5px;margin-bottom:10px;font-size:11px}
.kpi-strip{display:grid;grid-template-columns:repeat(4,1fr);gap:8px;margin-bottom:10px}
.kpi-item{border:1px solid #d6dbe2;border-radius:6px;padding:7px 10px;background:#fafbfc}
.kpi-label{font-size:10px;color:#67707d}
.kpi-val{font-size:14px;font-weight:700;color:#161920;margin-top:2px}
.delta-up{color:#b42318!important}
.delta-down{color:#1f6b3b!important}
.status-tag{display:inline-block;padding:1px 6px;border-radius:4px;font-size:10px;font-weight:600}
.st-signed{background:#e6f4ea;color:#1f6b3b}
.st-pending{background:#fef3c7;color:#92400e}
.retro-alert{border:2px solid #c92a2a;background:#fff5f5;border-radius:6px;padding:11px 13px;margin-top:12px}
.retro-title{color:#b42318;font-size:12.5px;font-weight:700;margin-bottom:5px}
.retro-desc{margin:0 0 8px;color:#7a1b1b;font-size:11px}
.retro-form{background:#fff;border:1px solid #f0b6b6;border-radius:5px;padding:9px 11px}
.retro-row{margin-bottom:6px;font-size:11px}
.write-lines{margin:6px 0 10px}
.write-line{height:22px;border-bottom:1px dashed #9aa3b2}
.retro-sign{text-align:right;font-size:10.5px;color:#363d49;margin-top:8px}
.checklist-card{border:2px solid #1e222a;border-radius:6px;padding:11px 12px;margin-top:14px;background:#fff}
.checklist-head{display:flex;justify-content:space-between;align-items:center;margin-bottom:8px}
.checklist-head h3{margin:0;font-size:12.5px}
.checklist-head span{font-size:11px;font-weight:700;color:#8b6a35}
.four-party-sign{display:grid;grid-template-columns:1fr 1fr;gap:10px 18px;margin-top:12px;padding-top:10px;border-top:1px solid #d6dbe2;font-size:11px}
.brand-head-left{display:flex;align-items:center;gap:12px;min-width:0}
.brand-logo{width:46px;height:46px;object-fit:contain;border:1px solid #d9dde3;border-radius:6px;padding:3px;background:#fff;flex-shrink:0}
.survey-thumb{width:68px;height:48px;object-fit:cover;border-radius:4px;border:1px solid #d6dbe2;display:block;margin:0 auto}
.tradeoff-total-row td{background:#fbf6eb!important;border-top:1.5px solid #c69f5d}
.brand-signoff{margin-top:14px;padding:10px 12px;border:1px solid #d6c3a1;border-radius:6px;background:#fbf9f4;display:flex;justify-content:space-between;align-items:center;gap:14px}
.brand-signoff-title{font-size:12px;font-weight:700;color:#161920}
.brand-signoff-sub{font-size:10.5px;color:#5b6370;margin-top:3px}
.brand-qr-box{display:flex;align-items:center;gap:8px;flex-shrink:0}
.brand-qr-img{width:64px;height:64px;object-fit:contain;border:1px solid #d6dbe2;border-radius:4px;background:#fff;padding:2px}
.brand-qr-cap{font-size:9.5px;color:#5b6370;line-height:1.4;max-width:72px}
.doc-footer{margin-top:18px;padding-top:8px;border-top:1px solid #d6dbe2;display:flex;justify-content:space-between;font-size:9.5px;color:#6b7280}
.avoid-break{break-inside:avoid;page-break-inside:avoid}
.page-break-before{break-before:page;page-break-before:always}
@media print{html,body{background:#fff}.screen-toolbar{display:none!important}.sheet{width:auto;margin:0;padding:0;box-shadow:none}}`

/**
 * Export an A4 print-ready, zero-CDN, 100% XSS-escaped standalone HTML Designer SOP Delivery Manual.
 */
export function exportSopDeliveryReport(
  request: {
    projectTitle: string
    sopState: ProjectSopState
    brandProfile?: StudioBrandProfile
    budgetTradeoffs?: BudgetTradeoffItem[]
    siteSurveyPins?: SiteSurveyPin[]
    floorplanImageUrl?: string
  },
  projectDir: string
): { htmlPath: string; bytes: number } {
  const projectTitle = request.projectTitle?.trim() || '全屋空间设计方案'
  const sopState = request.sopState
  const generatedAt = formatDateDisplay(new Date().toISOString())
  const clientName = sopState.brief?.clientName || '待确认业主'
  const location = sopState.brief?.projectLocation || '待确认项目地址'
  const brand = resolveBrandContext(request.brandProfile)
  const contactLine = [
    brand.contactPhone ? `电话：${brand.contactPhone}` : '',
    brand.wechatId ? `微信：${brand.wechatId}` : ''
  ].filter(Boolean).join(' ｜ ')

  const stageStrip = SOP_STAGES.map((stage) => {
    const done = Boolean(sopState.stageConfirmations?.[stage.id]?.confirmed)
    return `<div class="stage-step ${done ? 'done' : ''}"><div class="stage-step-top">${done ? '☑' : '☐'} ${esc(stage.label)}</div><div class="stage-step-gate">签字门控：${esc(stage.gateLabel)}</div></div>`
  }).join('')

  const signoffHtml = contactLine || brand.qrCodeDataUrl
    ? `<div class="brand-signoff avoid-break">
        <div>
          <div class="brand-signoff-title">${esc(brand.studioName)} · 主案团队签发</div>
          <div class="brand-signoff-sub">主案设计师：${esc(brand.leadDesigner)}${contactLine ? ` ｜ ${esc(contactLine)}` : ''}</div>
          <div class="brand-signoff-sub">${esc(brand.tagline)}</div>
        </div>
        ${brand.qrCodeDataUrl ? `<div class="brand-qr-box"><img class="brand-qr-img" src="${brand.qrCodeDataUrl}" alt="设计师联系二维码" /><div class="brand-qr-cap">扫码联系主案设计师对接项目</div></div>` : ''}
      </div>`
    : ''

  const html = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${esc(projectTitle)} · ${esc(brand.studioName)} · 全案设计师 SOP 交付手册</title>
  <style>${SOP_CSS}</style>
</head>
<body>
  <div class="screen-toolbar">
    <div class="tb-title">${esc(brand.studioName)} · ${esc(projectTitle)} · 全案设计师 SOP 交付手册（A4 打印随图版）</div>
    <button class="print-btn" type="button" onclick="window.print()">打印 / 另存为 PDF</button>
  </div>
  <main class="sheet">
    <header class="doc-header">
      <div class="brand-head-left">
        ${brand.logoDataUrl ? `<img class="brand-logo" src="${brand.logoDataUrl}" alt="${esc(brand.studioName)}" />` : ''}
        <div>
          <div class="doc-kicker">${esc(brand.studioName)} · ${esc(brand.tagline)}</div>
          <h1 class="doc-title">${esc(projectTitle)} · 全案交付 SOP 手册</h1>
          <div class="doc-sub">业主：${esc(clientName)} ｜ 项目地址：${esc(location)} ｜ 主案设计师：${esc(brand.leadDesigner)}</div>
        </div>
      </div>
      <div class="doc-meta">
        <div>文档版本：v0.7.1 A4 随图版</div>
        <div>生成日期：${esc(generatedAt)}</div>
        ${contactLine ? `<div>${esc(contactLine)}</div>` : ''}
      </div>
    </header>
    <div class="stage-strip avoid-break">${stageStrip}</div>
    ${renderBriefSection(sopState.brief, sopState, request.siteSurveyPins, brand.leadDesigner)}
    ${renderConceptSection(sopState.conceptOptions, sopState, request.budgetTradeoffs)}
    ${renderDeepeningSection(sopState)}
    ${renderChangeOrdersSection(sopState)}
    ${renderDeliverySection(sopState)}
    ${signoffHtml}
    <footer class="doc-footer">
      <span>${esc(brand.studioName)} · 主案：${esc(brand.leadDesigner)}${contactLine ? ` ｜ ${esc(contactLine)}` : ''}</span>
      <span>本文件可离线 A4 直接打印随施工图装订归档</span>
    </footer>
  </main>
</body>
</html>`

  const outDir = join(projectDir, 'presentations')
  mkdirSync(outDir, { recursive: true })
  const htmlPath = join(outDir, `${safeFileName(projectTitle, '全案SOP交付手册')}_全案SOP交付手册_${buildExportStamp()}.html`)
  writeFileSync(htmlPath, html, 'utf-8')
  return { htmlPath, bytes: statSync(htmlPath).size }
}
