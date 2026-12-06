import { mkdirSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { StudioBrandProfile } from '../../shared/sop/studioToolkitTypes'
import {
  buildExportStamp,
  escapeHtml,
  resolveBrandContext,
  safeFileName,
  safeJsonForScript
} from './sharedExportKit'

const esc = (s: unknown) => escapeHtml(s).replace(/\u2028/g, '&#8232;').replace(/\u2029/g, '&#8233;')
const toOpts = (xs: Array<string | [string, string]>) =>
  xs.map((x) => (typeof x === 'string' ? { label: x, value: x } : { label: x[0], value: x[1] }))

const STYLE_OPTIONS = toOpts(['轻法式', '意式静奢', '现代极简', '原木侘寂', '新宋风', '中古复古', '现代轻奢', ['奶油柔雅', '奶油风']])
const COLOR_OPTIONS = toOpts(['暖白色', '浅灰色', '深蓝色', '牛仔色', ['炭黑色', '黑色'], '原木色', '胡桃木色', ['燕麦米色', '米色'], '香槟金', ['墨绿色', '复古绿']])
const LIGHTING_OPTIONS = toOpts([
  ['镜前用柔光灯带（忌顶射灯）', '镜前采用柔光灯带，严禁在梳妆镜正上方打顶射灯'],
  ['智能多回路分区调光', '配置智能多回路分区调光开关，满足昼夜氛围切换'],
  ['无主灯柔和层次光效', '全屋注重柔和层次光效与低眩光洗墙照明'],
  ['温暖 3000K 酒店松弛氛围', '整体偏好 3000K-3500K 柔和防眩基础照明']
])
const REDLINE_SWITCHES = [
  { id: 'rl-closed-kitchen', title: '绝不接受开放式厨房', sub: '中餐爆炒为主，必须独立封闭式强排烟中厨', value: '严禁开放式厨房（必须封闭式强排烟中厨）' },
  { id: 'rl-no-bedroom-tv', title: '卧室不要电视或视听设备', sub: '回归纯粹静谧睡眠氛围，不留电视背景墙', value: '卧室严禁配置电视或视听设备' },
  { id: 'rl-no-projector', title: '全屋不要投影仪', sub: '无需预埋幕布盒与吊装投影线路', value: '全屋严禁配置投影仪' },
  { id: 'rl-no-fishtank', title: '全屋不要鱼缸', sub: '不预留鱼缸承重台与独立给排水位', value: '全屋严禁配置鱼缸' },
  { id: 'rl-mirror-strip', title: '镜前用灯带，忌顶射灯', sub: '化妆镜正上方严禁刺眼顶射灯，必须高显指镜前柔光灯带', value: '卫生间镜前严禁顶射灯（必须改用镜前灯带）' },
  { id: 'rl-no-vanity-desk', title: '主卧不要独立梳妆台', sub: '直接在卫浴镜前灯带下化妆，释放卧室空间', value: '主卧无需独立梳妆台（结合卫浴镜前灯带化妆）' }
]
const MUST_HAVE_OPTIONS = toOpts([
  ['6人日常中餐大餐桌', '6人日常大餐桌（几乎每日三餐在家）'],
  ['独立大酒柜藏酒', '独立大酒柜与藏酒展示区'],
  ['防尘收藏展示柜', '封闭/防尘收藏品展示柜'],
  ['步入式衣帽间多隔断', '步入式衣帽间 + 精细分区隔断收纳'],
  ['主卧床尾休闲沙发', '主卧床尾休闲沙发'],
  ['3人双桌书房', '3人共用书房（至少容纳两张书桌）'],
  ['独立钢琴摆放位', '独立钢琴摆放区与声学预留'],
  ['20+双鞋/长筒靴/随手台', '入户玄关大容量鞋柜（20+双鞋 + 长筒靴区 + 出门小物收纳格）'],
  ['宠物友好耐抓材质', '宠物活动区与耐抓易清洁材质预留'],
  ['干湿分离 + 扩宽暗卫', '卫生间严格干湿分离 + 扩宽两个阴面卫生间尺度'],
  ['封闭中厨灶水对调', '封闭式易清洁中厨（强吸力烟机 + 炉灶与水池位置对调）'],
  ['阳台晾晒+休闲+绿植鲜花', '多功能阳台（晾晒 + 休闲 + 绿植鲜切花区）'],
  ['墙面承重/挂画轨道', '局部墙面承重/挂画轨道预留']
])
const EQUIPMENT_OPTIONS = toOpts([
  '中央空调', '全屋地暖', '新风系统', '厨房专用空调', '嵌入式烤箱', '嵌入式蒸箱', '洗碗机',
  ['净水机 / 全屋净水', '净水机'], '厨余垃圾处理器', '智能多回路调光开关', '洗烘套装', '扫地机器人上下水', '智能马桶'
])
const PROPERTY_TYPE_OPTIONS = ['大平层', '高层住宅', '复式 / 跃层', '别墅 / 叠拼', '老房改造', '精装微改']

const field = (id: string, label: string, inputHtml: string, req = false, style = '') =>
  `<div class="field"${req ? ` id="wrap-${id}"` : ''}${style ? ` style="${style}"` : ''}><label for="${id}">${req ? '<span class="req-dot"></span>' : ''}${label}${req ? ' <span class="req-tag">必填</span>' : ''}</label>${inputHtml}</div>`
const secCard = (id: string, num: string, title: string, sub: string, body: string, cls = '') =>
  `<section class="card${cls ? ' ' + cls : ''}" id="${id}"><div class="card-head"><div class="sec-num">${num}</div><div><div class="card-title">${title}</div><div class="card-sub">${sub}</div></div></div>${body}</section>`

const QUESTIONNAIRE_CSS = `:root{--paper:#faf7f2;--surface:#ffffff;--surface-soft:#f4eee4;--ink:#1f1d1a;--ink-2:#5b5349;--ink-3:#8b8175;--line:#e6ddd0;--brass:#a88246;--brass-deep:#86632d;--brass-soft:rgba(168,130,70,.12);--brass-border:rgba(168,130,70,.36);--danger:#c23b3b;--danger-soft:rgba(194,59,59,.09);--danger-border:rgba(194,59,59,.35);--ok:#257a55;--ok-soft:rgba(37,122,85,.1);--radius:16px}
*{box-sizing:border-box;-webkit-tap-highlight-color:transparent}
html,body{margin:0;padding:0;background:var(--paper);color:var(--ink);font-family:-apple-system,BlinkMacSystemFont,'PingFang SC','Hiragino Sans GB','Microsoft YaHei',sans-serif;line-height:1.55;-webkit-font-smoothing:antialiased}
body{padding-bottom:132px}
.shell{max-width:680px;margin:0 auto;padding:16px 14px 32px}
.brand-header{background:linear-gradient(145deg,#ffffff 0%,#f6efe4 100%);border:1px solid var(--brass-border);border-radius:20px;padding:18px 18px 16px;box-shadow:0 10px 30px rgba(68,49,21,.06);position:relative;overflow:hidden;margin-bottom:14px}
.brand-header::before{content:'';position:absolute;top:0;left:0;right:0;height:3px;background:linear-gradient(90deg,var(--brass-deep),#d9b77a,var(--brass-deep))}
.brand-top{display:flex;align-items:center;gap:12px}
.brand-logo{width:46px;height:46px;border-radius:12px;object-fit:contain;background:#fff;border:1px solid var(--line);padding:4px;flex-shrink:0}
.brand-monogram{width:46px;height:46px;border-radius:12px;background:linear-gradient(135deg,#2a2621,#161411);color:#e4c58a;display:flex;align-items:center;justify-content:center;font-weight:700;font-size:18px;letter-spacing:1px;flex-shrink:0;border:1px solid var(--brass-border)}
.brand-name{font-size:18px;font-weight:700;color:var(--ink);letter-spacing:.4px}
.brand-tagline{font-size:11px;color:var(--ink-3);letter-spacing:.6px;margin-top:2px}
.proj-pill{display:inline-flex;align-items:center;gap:6px;margin-top:12px;padding:6px 12px;border-radius:999px;background:var(--brass-soft);border:1px solid var(--brass-border);color:var(--brass-deep);font-size:12px;font-weight:600}
.designer-meta{display:flex;flex-wrap:wrap;gap:8px 16px;margin-top:10px;padding-top:10px;border-top:1px dashed var(--line);font-size:12px;color:var(--ink-2)}
.progress-card{background:var(--surface);border:1px solid var(--line);border-radius:14px;padding:12px 14px;margin-bottom:14px;display:flex;align-items:center;justify-content:space-between;gap:12px}
.progress-text{font-size:12px;color:var(--ink-2)}
.progress-text strong{color:var(--brass-deep)}
.progress-bar-wrap{flex:1;max-width:160px;height:7px;background:var(--surface-soft);border-radius:999px;overflow:hidden}
.progress-bar{height:100%;width:0%;background:linear-gradient(90deg,var(--brass),#d6b372);border-radius:999px;transition:width .25s ease}
.card{background:var(--surface);border:1px solid var(--line);border-radius:var(--radius);padding:18px 16px;margin-bottom:14px;box-shadow:0 4px 16px rgba(42,32,16,.03)}
.card-head{display:flex;align-items:flex-start;gap:10px;margin-bottom:14px}
.sec-num{width:28px;height:28px;border-radius:9px;background:var(--brass-soft);border:1px solid var(--brass-border);color:var(--brass-deep);font-size:13px;font-weight:700;display:flex;align-items:center;justify-content:center;flex-shrink:0;margin-top:1px}
.card-title{font-size:16px;font-weight:700;color:var(--ink)}
.card-sub{font-size:12px;color:var(--ink-3);margin-top:2px}
.red-card{border-color:var(--danger-border);background:linear-gradient(180deg,#fffaf9 0%,#ffffff 100%)}
.red-card .sec-num{background:var(--danger-soft);border-color:var(--danger-border);color:var(--danger)}
.grid-2{display:grid;grid-template-columns:1fr 1fr;gap:12px}
@media(max-width:520px){.grid-2{grid-template-columns:1fr}}
.field{display:flex;flex-direction:column;gap:6px;margin-bottom:12px}
.field:last-child{margin-bottom:0}
.field label{font-size:13px;font-weight:600;color:var(--ink);display:flex;align-items:center;gap:5px}
.req-dot{width:7px;height:7px;border-radius:50%;background:var(--danger);display:inline-block;flex-shrink:0}
.req-tag{font-size:10px;font-weight:600;color:var(--danger);background:var(--danger-soft);padding:1px 6px;border-radius:999px;margin-left:auto}
.field input,.field textarea,.field select{width:100%;min-height:44px;padding:10px 12px;border-radius:11px;border:1px solid #dbd0c0;background:#fcfaf6;color:var(--ink);font-size:15px;font-family:inherit;outline:none;transition:border-color .18s,box-shadow .18s,background .18s}
.field textarea{min-height:84px;resize:vertical;line-height:1.5}
.field input:focus,.field textarea:focus,.field select:focus{border-color:var(--brass);background:#fff;box-shadow:0 0 0 3px var(--brass-soft)}
.field.invalid input,.field.invalid textarea{border-color:var(--danger);background:#fff7f7;box-shadow:0 0 0 3px var(--danger-soft)}
.field-hint{font-size:11px;color:var(--ink-3)}
.group-label{font-size:13px;font-weight:600;color:var(--ink-2);margin:14px 0 8px;display:flex;align-items:center;justify-content:space-between}
.group-label:first-of-type{margin-top:2px}
.chip-grid{display:flex;flex-wrap:wrap;gap:8px}
.chip{min-height:40px;padding:8px 13px;border-radius:999px;border:1px solid var(--line);background:#fbf8f3;color:var(--ink-2);font-size:13px;font-weight:500;cursor:pointer;display:inline-flex;align-items:center;gap:6px;transition:all .16s ease;user-select:none}
.chip:active{transform:scale(.97)}
.chip.active{background:var(--brass);border-color:var(--brass-deep);color:#fff;font-weight:600;box-shadow:0 3px 10px rgba(168,130,70,.24)}
.switch-list{display:flex;flex-direction:column;gap:10px}
.switch-row{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:12px 13px;border-radius:12px;border:1px solid var(--line);background:#fff;cursor:pointer;transition:all .16s ease;width:100%;text-align:left;font-family:inherit}
.switch-row.active{border-color:var(--danger-border);background:var(--danger-soft)}
.switch-title{font-size:14px;font-weight:600;color:var(--ink)}
.switch-row.active .switch-title{color:var(--danger)}
.switch-sub{font-size:12px;color:var(--ink-3);margin-top:2px}
.toggle-pill{width:46px;height:26px;border-radius:999px;background:#ddd4c7;position:relative;flex-shrink:0;transition:background .18s}
.toggle-knob{width:22px;height:22px;border-radius:50%;background:#fff;position:absolute;top:2px;left:2px;box-shadow:0 1px 4px rgba(0,0,0,.22);transition:transform .18s}
.switch-row.active .toggle-pill{background:var(--danger)}
.switch-row.active .toggle-knob{transform:translateX(20px)}
.alert-banner{display:none;padding:12px 14px;border-radius:12px;margin-bottom:14px;font-size:13px;line-height:1.5}
.alert-banner.show{display:block}
.alert-banner.warn{background:var(--danger-soft);border:1px solid var(--danger-border);color:#8f2424}
.alert-banner.ok{background:var(--ok-soft);border:1px solid rgba(37,122,85,.32);color:#18583c}
.alert-actions{margin-top:8px;display:flex;gap:8px;flex-wrap:wrap}
.mini-btn{padding:6px 11px;border-radius:8px;border:1px solid currentColor;background:transparent;color:inherit;font-size:12px;font-weight:600;cursor:pointer}
.receipt-box{display:none;background:var(--surface);border:1px solid var(--brass-border);border-radius:var(--radius);padding:16px;margin-top:14px}
.receipt-box.show{display:block}
.receipt-box textarea{width:100%;min-height:160px;padding:10px;border-radius:10px;border:1px solid var(--line);background:#faf7f2;color:var(--ink);font-size:12px;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;line-height:1.5}
.qr-footer{margin-top:14px;padding:14px;border-radius:14px;border:1px dashed var(--line);background:#fff;display:flex;align-items:center;gap:12px;font-size:12px;color:var(--ink-2)}
.qr-footer img{width:68px;height:68px;border-radius:8px;border:1px solid var(--line);object-fit:contain;background:#fff}
.sticky-cta{position:fixed;left:0;right:0;bottom:0;background:rgba(250,247,242,.95);border-top:1px solid var(--line);backdrop-filter:blur(12px);padding:10px 14px calc(10px + env(safe-area-inset-bottom));z-index:40}
.cta-inner{max-width:680px;margin:0 auto;display:flex;flex-direction:column;gap:8px}
.cta-row{display:flex;gap:8px}
.btn-primary{flex:1;min-height:48px;border:none;border-radius:12px;background:linear-gradient(135deg,#29241e 0%,#15120f 100%);color:#f3d8a3;font-size:15px;font-weight:700;letter-spacing:.3px;cursor:pointer;padding:10px 14px;box-shadow:0 6px 18px rgba(24,18,12,.22)}
.btn-primary:active{transform:scale(.99)}
.btn-secondary{min-height:48px;padding:10px 14px;border-radius:12px;border:1px solid var(--brass-border);background:#fff;color:var(--brass-deep);font-size:13px;font-weight:600;cursor:pointer;white-space:nowrap}
.toast{position:fixed;top:16px;left:50%;transform:translateX(-50%) translateY(-16px);opacity:0;pointer-events:none;background:#1f1d1a;color:#f5dfb1;padding:10px 16px;border-radius:999px;font-size:13px;font-weight:600;box-shadow:0 8px 24px rgba(0,0,0,.22);z-index:80;transition:all .22s ease;max-width:90vw;text-align:center}
.toast.show{opacity:1;transform:translateX(-50%) translateY(0)}`

export function exportMobileClientQuestionnaire(
  request: { projectTitle: string; brandProfile?: StudioBrandProfile },
  projectDir: string
): { htmlPath: string; bytes: number } {
  const projectTitle = request.projectTitle?.trim() || '住宅全案设计项目'
  const brand = resolveBrandContext(request.brandProfile)

  const configPayload = safeJsonForScript({
    projectTitle,
    studioName: brand.studioName,
    leadDesigner: brand.leadDesigner,
    styles: STYLE_OPTIONS,
    colors: COLOR_OPTIONS,
    lighting: LIGHTING_OPTIONS,
    redlines: REDLINE_SWITCHES,
    mustHaves: MUST_HAVE_OPTIONS,
    equipment: EQUIPMENT_OPTIONS,
    propertyTypes: PROPERTY_TYPE_OPTIONS
  })

  const basicBody = [
    `<div class="grid-2">${field('clientName', '客户称呼', '<input id="clientName" type="text" placeholder="例：林女士 / 陈先生" autocomplete="name" />', true)}${field('projectLocation', '小区 / 项目地点', '<input id="projectLocation" type="text" placeholder="例：杭州滨江·云栖澜庭" />', true)}</div>`,
    `<div class="grid-2">${field('areaM2', '建筑面积（㎡）', '<input id="areaM2" type="number" inputmode="decimal" min="15" max="5000" step="0.5" placeholder="例：168" />', true)}${field('budgetWan', '总装修预算（万元）', '<input id="budgetWan" type="number" inputmode="decimal" min="3" max="5000" step="1" placeholder="例：80（含硬装/定制/设备）" />', true)}</div>`,
    `<div class="grid-2">${field('handoverDate', '交房 / 拿钥匙时间', '<input id="handoverDate" type="text" placeholder="例：已交房 / 2026年8月" />')}${field('moveInDate', '计划入住时间', '<input id="moveInDate" type="text" placeholder="例：2027年春节前" />')}</div>`,
    `<div class="grid-2">${field('roomLayout', '原始房型', '<input id="roomLayout" type="text" placeholder="例：四室两厅三卫" />')}${field('propertyType', '物业类型', '<select id="propertyType"></select>')}</div>`,
    field('residents', '常住人口与家庭成员（含孩子年龄/老人同住）', '<input id="residents" type="text" placeholder="例：4人常住（夫妻 + 9岁女儿 + 老人偶尔同住），预计居住10年以上" />'),
    `<div class="grid-2">${field('decisionMaker', '主要拍板人 / 决策权重', '<input id="decisionMaker" type="text" placeholder="例：女主人定审美，男主人定预算设备" />')}${field('existingResources', '沿用旧家具 / 既有资源', '<input id="existingResources" type="text" placeholder="例：需沿用立式钢琴（宽150cm），无指定施工队" />')}</div>`
  ].join('\n')

  const html = `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,viewport-fit=cover" />
<title>${esc(projectTitle)} · 业主需求互动问卷</title>
<style>${QUESTIONNAIRE_CSS}</style>
</head>
<body>
<div class="toast" id="toast" role="status" aria-live="polite"></div>
<main class="shell">
  <header class="brand-header">
    <div class="brand-top">
      ${brand.logoDataUrl ? `<img class="brand-logo" src="${esc(brand.logoDataUrl)}" alt="${esc(brand.studioName)}" />` : `<div class="brand-monogram" aria-hidden="true">${esc(brand.studioName.slice(0, 1))}</div>`}
      <div><div class="brand-name">${esc(brand.studioName)}</div><div class="brand-tagline">${esc(brand.tagline)}</div></div>
    </div>
    <div class="proj-pill">✦ 业主专属需求互动问卷 · ${esc(projectTitle)}</div>
    <div class="designer-meta">
      <span>主案设计师：${esc(brand.leadDesigner)}</span>
      ${brand.contactPhone ? `<span>联系：${esc(brand.contactPhone)}</span>` : ''}
      ${brand.wechatId ? `<span>微信：${esc(brand.wechatId)}</span>` : ''}
      <span>约 2 分钟完成 · 离线可用</span>
    </div>
  </header>
  <div class="progress-card">
    <div class="progress-text">必填核心项完成度：<strong id="progressLabel">0 / 4</strong></div>
    <div class="progress-bar-wrap"><div class="progress-bar" id="progressBar"></div></div>
  </div>
  <div class="alert-banner" id="alertBanner" role="alert"></div>
  ${secCard('sec-basic', '01', '项目基础信息', '红点标注为排期与控预算核心项，便于一次精准出图', basicBody)}
  ${secCard('sec-style', '02', '审美与风格意向', '支持多选组合，帮助设计师迅速锚定材质与灯光氛围', '<div class="group-label"><span>偏好设计风格（可多选）</span></div><div class="chip-grid" id="styleChips"></div><div class="group-label"><span>喜爱主色系（可多选）</span></div><div class="chip-grid" id="colorChips"></div><div class="group-label"><span>灯光与照明偏好（可多选）</span></div><div class="chip-grid" id="lightingChips"></div>')}
  ${secCard('sec-redlines', '03', '绝对底线红线开关', '开启后将写入全案硬性约束，方案、效果图与施工图严格禁越', '<div class="switch-list" id="redlineSwitches"></div>' + field('customRedline', '其他自定义禁忌 / 绝对不能接受的设计', '<input id="customRedline" type="text" placeholder="例：不要复杂叠级吊顶、不要亮面地砖、卫生间不要暗槽" />', false, 'margin-top:14px'), 'red-card')}
  ${secCard('sec-musthaves', '04', '空间功能与收纳刚需', '点选您家日常生活的高频刚需，优先分配空间尺度', '<div class="chip-grid" id="mustHaveChips"></div>')}
  ${secCard('sec-equipment', '05', '暖通与全屋设备 · 给设计师留言', '提前锁定机电点位与吊顶标高，避免施工中途返工增项', '<div class="chip-grid" id="equipmentChips"></div>' + field('extraNotes', '给设计师的补充留言 / 意向参考说明', '<textarea id="extraNotes" placeholder="可补充您的生活作息、喜爱的酒店风格、特殊藏品尺寸或预算侧重点..."></textarea>', false, 'margin-top:14px'))}
  <section class="receipt-box" id="receiptBox">
    <div class="group-label" style="margin-top:0"><span>已生成答卷回执（可直接粘贴发回微信给设计师）</span><button type="button" class="mini-btn" id="btnSelectReceipt">全选文本</button></div>
    <textarea id="receiptOutput" readonly></textarea>
  </section>
  ${brand.qrCodeDataUrl ? `<div class="qr-footer"><img src="${esc(brand.qrCodeDataUrl)}" alt="设计师微信二维码" /><div><strong>填写完毕后直接发回给设计师</strong><div>点击下方按钮复制答卷回执，粘贴发送给 ${esc(brand.leadDesigner)}，工作台将自动无损解析并生成《设计任务书》。</div></div></div>` : ''}
</main>
<div class="sticky-cta"><div class="cta-inner"><div class="cta-row"><button type="button" class="btn-primary" id="btnCopyReceipt">✦ 生成并复制答卷回执（发回微信给设计师）</button><button type="button" class="btn-secondary" id="btnDownloadReceipt">下载回执文件 (.txt)</button></div></div></div>
<script id="dw-config" type="application/json">${configPayload}</script>
<script>
(function () {
  var $ = function (id) { return document.getElementById(id); };
  var el = function (tag, cls, txt) { var n = document.createElement(tag); if (cls) n.className = cls; if (txt !== undefined) n.textContent = txt; return n; };
  var clear = function (n) { while (n && n.firstChild) n.removeChild(n.firstChild); };
  var CFG = JSON.parse(($('dw-config') && $('dw-config').textContent) || '{}');
  var state = { styles: [], colors: [], lighting: [], redlines: [], mustHaves: [], equipment: [] };
  var REQUIRED = [
    { id: 'clientName', label: '客户称呼' },
    { id: 'projectLocation', label: '小区 / 项目地点' },
    { id: 'areaM2', label: '建筑面积（㎡）' },
    { id: 'budgetWan', label: '总装修预算（万元）' }
  ];
  var toastTimer = null;
  function showToast(msg) {
    var t = $('toast'); if (!t) return;
    t.textContent = msg; t.classList.add('show');
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.classList.remove('show'); }, 2800);
  }
  function toggleVal(list, val) {
    var i = list.indexOf(val);
    if (i === -1) { list.push(val); return true; }
    list.splice(i, 1); return false;
  }
  function renderChipGroup(id, opts, arr) {
    var box = $(id); if (!box) return; clear(box);
    (opts || []).forEach(function (opt) {
      var btn = el('button', 'chip', opt.label); btn.type = 'button'; btn.setAttribute('aria-pressed', 'false');
      btn.addEventListener('click', function () {
        var on = toggleVal(arr, opt.value);
        btn.classList.toggle('active', on); btn.setAttribute('aria-pressed', on ? 'true' : 'false');
      });
      box.appendChild(btn);
    });
  }
  function renderRedlines() {
    var box = $('redlineSwitches'); if (!box) return; clear(box);
    (CFG.redlines || []).forEach(function (item) {
      var row = el('button', 'switch-row'); row.type = 'button'; row.setAttribute('aria-pressed', 'false');
      var left = el('div'); left.appendChild(el('div', 'switch-title', item.title)); left.appendChild(el('div', 'switch-sub', item.sub));
      var pill = el('div', 'toggle-pill'); pill.appendChild(el('div', 'toggle-knob'));
      row.appendChild(left); row.appendChild(pill);
      row.addEventListener('click', function () {
        var on = toggleVal(state.redlines, item.value);
        row.classList.toggle('active', on); row.setAttribute('aria-pressed', on ? 'true' : 'false');
      });
      box.appendChild(row);
    });
  }
  var val = function (id) { var n = $(id); return n && typeof n.value === 'string' ? n.value.trim() : ''; };
  function updateProgress() {
    var filled = 0;
    REQUIRED.forEach(function (f) {
      if (val(f.id)) { filled++; var w = $('wrap-' + f.id); if (w) w.classList.remove('invalid'); }
    });
    if ($('progressLabel')) $('progressLabel').textContent = filled + ' / ' + REQUIRED.length;
    if ($('progressBar')) $('progressBar').style.width = Math.round((filled / REQUIRED.length) * 100) + '%';
  }
  function validateRequired() {
    return REQUIRED.filter(function (f) {
      var ok = Boolean(val(f.id)), w = $('wrap-' + f.id);
      if (w) w.classList.toggle('invalid', !ok);
      return !ok;
    });
  }
  function stripMarkers(s) { return typeof s === 'string' ? s.replace(/\\[(\\/?DW_INTAKE_V1)\\]/gi, '［$1］') : ''; }
  function sanitizeMarkers(v) {
    if (typeof v === 'string') return stripMarkers(v);
    if (Array.isArray(v)) return v.map(sanitizeMarkers);
    if (v && typeof v === 'object') { var o = {}; Object.keys(v).forEach(function (k) { o[k] = sanitizeMarkers(v[k]); }); return o; }
    return v;
  }
  function buildPayload() {
    var areaNum = val('areaM2') ? Number(val('areaM2')) : undefined;
    var budgetNum = val('budgetWan') ? Number(val('budgetWan')) : undefined;
    var p = {
      version: 1, submittedAt: new Date().toISOString(), projectTitle: stripMarkers(CFG.projectTitle || ''),
      clientName: stripMarkers(val('clientName')), projectLocation: stripMarkers(val('projectLocation')),
      roomLayout: stripMarkers(val('roomLayout')), propertyType: stripMarkers(val('propertyType')),
      handoverDate: stripMarkers(val('handoverDate')), moveInDate: stripMarkers(val('moveInDate')),
      residents: stripMarkers(val('residents')), decisionMaker: stripMarkers(val('decisionMaker')),
      existingResources: stripMarkers(val('existingResources')), styles: sanitizeMarkers(state.styles.slice()),
      colors: sanitizeMarkers(state.colors.slice()), lightingPrefs: sanitizeMarkers(state.lighting.slice()),
      redlines: sanitizeMarkers(state.redlines.slice()), customRedline: stripMarkers(val('customRedline')),
      mustHaves: sanitizeMarkers(state.mustHaves.slice()), equipmentList: sanitizeMarkers(state.equipment.slice()),
      extraNotes: stripMarkers(val('extraNotes'))
    };
    if (typeof areaNum === 'number' && isFinite(areaNum) && areaNum > 0) p.areaM2 = areaNum;
    if (typeof budgetNum === 'number' && isFinite(budgetNum) && budgetNum > 0) p.budgetWan = budgetNum;
    return p;
  }
  function buildReceiptText(payload) {
    var sp = sanitizeMarkers(payload || {}), lines = ['【' + stripMarkers(CFG.studioName || '设计事务所') + ' · 业主需求答卷回执】'];
    if (sp.clientName) lines.push('客户称呼：' + sp.clientName);
    if (sp.projectLocation) lines.push('项目地点：' + sp.projectLocation);
    if (sp.areaM2 !== undefined) lines.push('建筑面积：' + sp.areaM2 + ' ㎡');
    if (sp.budgetWan !== undefined) lines.push('总装修预算：约 ' + sp.budgetWan + ' 万元');
    if (sp.roomLayout) lines.push('原始房型：' + sp.roomLayout + (sp.propertyType ? '（' + sp.propertyType + '）' : ''));
    if (sp.handoverDate || sp.moveInDate) lines.push('工期节点：交房 ' + (sp.handoverDate || '待定') + ' / 计划入住 ' + (sp.moveInDate || '待定'));
    if (sp.styles && sp.styles.length) lines.push('偏好风格：' + sp.styles.join(' · '));
    if (sp.colors && sp.colors.length) lines.push('主色系：' + sp.colors.join('、'));
    var allRl = (sp.redlines || []).concat(sp.customRedline ? [sp.customRedline] : []);
    if (allRl.length) lines.push('绝对红线：' + allRl.join('；'));
    if (sp.mustHaves && sp.mustHaves.length) lines.push('空间刚需：' + sp.mustHaves.join('、'));
    if (sp.equipmentList && sp.equipmentList.length) lines.push('设备清单：' + sp.equipmentList.join('、'));
    if (sp.extraNotes) lines.push('补充留言：' + sp.extraNotes);
    lines.push('', '（以下为工作台无损导入校验码，请整段复制发给设计师）', '[DW_INTAKE_V1]', JSON.stringify(sp), '[/DW_INTAKE_V1]');
    return lines.join('\\n');
  }
  function showBanner(type, msg, actLabel, onAct) {
    var b = $('alertBanner'); if (!b) return; clear(b); b.className = 'alert-banner show ' + type;
    b.appendChild(el('div', '', msg));
    if (actLabel && typeof onAct === 'function') {
      var w = el('div', 'alert-actions'), btn = el('button', 'mini-btn', actLabel);
      btn.type = 'button'; btn.addEventListener('click', onAct); w.appendChild(btn); b.appendChild(w);
    }
  }
  function fallbackCopy(text) {
    var ta = el('textarea'); ta.value = text; ta.setAttribute('readonly', 'readonly');
    ta.style.cssText = 'position:fixed;top:-9999px;left:-9999px';
    document.body.appendChild(ta); ta.focus(); ta.select();
    try { ta.setSelectionRange(0, text.length); } catch (e) {}
    var ok = false; try { ok = document.execCommand('copy'); } catch (e) {}
    document.body.removeChild(ta); return ok;
  }
  function copyReceiptText(text) {
    if ($('receiptOutput')) $('receiptOutput').value = text;
    if ($('receiptBox')) $('receiptBox').classList.add('show');
    var afterFallback = function () {
      var ok = fallbackCopy(text);
      showToast(ok ? '✓ 已复制答卷回执，请粘贴发给设计师' : '已生成回执，请在下方文本框全选复制');
      showBanner('ok', ok ? '答卷回执已复制！直接粘贴发回微信给设计师，即可在工作台一键无损生成《设计任务书》。' : '请在下方回执框点击「全选文本」手动复制发回微信，或点击右下角下载回执文件。');
    };
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      navigator.clipboard.writeText(text).then(function () {
        showToast('✓ 已复制答卷回执，请直接粘贴发回微信给设计师');
        showBanner('ok', '答卷回执已复制到剪贴板！直接打开微信粘贴发送给设计师，即可在工作台一键无损生成《设计任务书》。');
      }, afterFallback);
    } else afterFallback();
  }
  function runSubmit(mode, forceDraft) {
    var missing = validateRequired();
    if (missing.length > 0 && !forceDraft) {
      showBanner('warn', '还有 ' + missing.length + ' 项核心必填未补充：' + missing.map(function (m) { return m.label; }).join('、') + '（已用红框为您标出）。补全后设计师报价与排期更精准。', '暂不确定，先生成草稿回执', function () { runSubmit(mode, true); });
      var first = $(missing[0].id);
      if (first && typeof first.scrollIntoView === 'function') { first.scrollIntoView({ behavior: 'smooth', block: 'center' }); first.focus(); }
      showToast('请先补充红点必填项'); return;
    }
    var text = buildReceiptText(buildPayload());
    if (mode === 'download') {
      if ($('receiptOutput')) $('receiptOutput').value = text;
      if ($('receiptBox')) $('receiptBox').classList.add('show');
      var url = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' })), a = el('a');
      a.href = url; a.download = (CFG.projectTitle || '需求问卷') + '_' + (val('clientName') || '业主') + '_答卷回执.txt';
      document.body.appendChild(a); a.click(); document.body.removeChild(a);
      setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
      showToast('✓ 已开始下载回执文件 (.txt)');
    } else copyReceiptText(text);
  }
  var sel = $('propertyType');
  if (sel) (CFG.propertyTypes || []).forEach(function (t) { var o = el('option', '', t); o.value = t; sel.appendChild(o); });
  renderChipGroup('styleChips', CFG.styles, state.styles);
  renderChipGroup('colorChips', CFG.colors, state.colors);
  renderChipGroup('lightingChips', CFG.lighting, state.lighting);
  renderRedlines();
  renderChipGroup('mustHaveChips', CFG.mustHaves, state.mustHaves);
  renderChipGroup('equipmentChips', CFG.equipment, state.equipment);
  REQUIRED.forEach(function (f) { var n = $(f.id); if (n) n.addEventListener('input', updateProgress); });
  updateProgress();
  if ($('btnCopyReceipt')) $('btnCopyReceipt').addEventListener('click', function () { runSubmit('copy', false); });
  if ($('btnDownloadReceipt')) $('btnDownloadReceipt').addEventListener('click', function () { runSubmit('download', false); });
  if ($('btnSelectReceipt')) $('btnSelectReceipt').addEventListener('click', function () {
    var out = $('receiptOutput'); if (!out) return;
    out.focus(); out.select(); try { out.setSelectionRange(0, out.value.length); } catch (e) {}
    showToast('已全选回执文本');
  });
})();
</script>
</body>
</html>`

  const outDir = join(projectDir, 'presentations')
  mkdirSync(outDir, { recursive: true })
  const htmlPath = join(outDir, `业主手机互动需求问卷_${safeFileName(projectTitle, '住宅全案设计')}_${buildExportStamp()}.html`)
  writeFileSync(htmlPath, html, 'utf8')
  return { htmlPath, bytes: statSync(htmlPath).size }
}
