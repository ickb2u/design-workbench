/**
 * 高频灯具、家具与软装款式速选库 + 项目级风格圣经（Style Bible）预设库
 * 专为室内设计局部精准重绘（换吊灯、换主灯、换沙发、换窗景、商业门头）设计
 */

export type FixtureCategory = '吊灯与主灯' | '落地灯与壁灯' | '家具与软装' | '门窗与商业改造'

export interface FixtureStyleSpec {
  id: string
  nameZh: string
  nameEn: string
  category: FixtureCategory
  tag: string
  accentHex: string
  secondaryHex: string
  summary: string
  promptSnippet: string
  recommendedBlend: 'light-blend' | 'strict-lock' | 'full-relight'
}

export interface StyleBiblePreset {
  id: string
  nameZh: string
  subtitle: string
  swatches: [string, string, string, string]
  primaryWood: string
  primaryStone: string
  metalAccent: string
  lightingKelvin: string
  forbidden: string
  dnaPrompt: string
}

export interface InpaintIntentChip {
  id: string
  label: string
  mode: 'fixture-swap' | 'material-swap' | 'remove-object' | 'add-item' | 'free-edit'
  blendMode: 'strict-lock' | 'light-blend' | 'full-relight'
  promptTemplate: string
}

export const FIXTURE_STYLE_CATALOG: FixtureStyleSpec[] = [
  // 吊灯与主灯 (10)
  {
    id: 'lamp-italian-double-ring',
    nameZh: '意式极简双环悬浮吊灯',
    nameEn: 'Italian Minimalist Double-Ring Chandelier',
    category: '吊灯与主灯',
    tag: '客厅/圆桌百搭',
    accentHex: '#C7A96B',
    secondaryHex: '#232428',
    summary: '哑光黑钛/香槟金双层错落发光圆环，3000K 柔和下照光晕',
    promptSnippet: 'ultra-slim brushed champagne-bronze and matte black interlocking double-ring LED suspension chandelier emitting soft 3000K warm architectural glow',
    recommendedBlend: 'light-blend'
  },
  {
    id: 'lamp-linear-bar',
    nameZh: '极细悬浮线性长条餐吊灯',
    nameEn: 'Ultra-Slim Linear Pendant Bar',
    category: '吊灯与主灯',
    tag: '岛台/长餐桌',
    accentHex: '#1F2024',
    secondaryHex: '#F3D89B',
    summary: '意大利极简超细金属直线吊灯，上下双向洗光不挡视线',
    promptSnippet: 'ultra-minimalist Italian matte black anodized aluminum linear bar pendant lamp suspended on thin steel cables with soft 3000K downward warm wash',
    recommendedBlend: 'light-blend'
  },
  {
    id: 'lamp-molecular-globe',
    nameZh: '分子磨砂玻璃球艺术吊灯',
    nameEn: 'Molecular Frosted Glass Globe Chandelier',
    category: '吊灯与主灯',
    tag: '现代轻奢/挑空',
    accentHex: '#E8D2A0',
    secondaryHex: '#F7F4EC',
    summary: '拉丝黄铜细枝搭配多颗乳白磨砂玻璃发光球，雕塑感强',
    promptSnippet: 'sculptural modern branching brushed brass chandelier with staggered opal-white frosted glass glowing globes casting warm diffused light',
    recommendedBlend: 'light-blend'
  },
  {
    id: 'lamp-french-brass-crystal',
    nameZh: '法式复古黄铜水晶吊灯',
    nameEn: 'French Vintage Brass & Crystal Chandelier',
    category: '吊灯与主灯',
    tag: '法式中古/豪宅',
    accentHex: '#D1A954',
    secondaryHex: '#FFF6E0',
    summary: '做旧黄铜灯架垂挂竖条水晶棱柱，精致复古光影折射',
    promptSnippet: 'refined French vintage aged-brass tiered chandelier with vertical fluted clear crystal prisms casting delicate warm sparkle',
    recommendedBlend: 'light-blend'
  },
  {
    id: 'lamp-wabi-silk-cloud',
    nameZh: '侘寂手工蚕丝/宣纸云朵吊灯',
    nameEn: 'Wabi-Sabi Handcrafted Silk Lantern Pendant',
    category: '吊灯与主灯',
    tag: '侘寂/日式原木',
    accentHex: '#EDE6D8',
    secondaryHex: '#A69074',
    summary: 'Akari 风格手工宣纸与蚕丝有机造型，静谧柔和漫射暖光',
    promptSnippet: 'sculptural Noguchi Akari-inspired handmade rice-paper and raw silk organic cloud pendant lantern glowing softly with warm 2700K diffused light',
    recommendedBlend: 'light-blend'
  },
  {
    id: 'lamp-ph-layered-ufo',
    nameZh: '丹麦 PH 叠层飞碟吊灯',
    nameEn: 'Danish Layered Shade Pendant (PH Style)',
    category: '吊灯与主灯',
    tag: '北欧/中古餐厅',
    accentHex: '#F4F1EA',
    secondaryHex: '#D8A35D',
    summary: '经典多层渐变金属灯罩，完全防眩且桌面聚光极具氛围',
    promptSnippet: 'iconic Danish mid-century layered matte-white and warm-brass reflective multi-shade pendant lamp providing glare-free warm pools of dining light',
    recommendedBlend: 'light-blend'
  },
  {
    id: 'lamp-black-gold-branch',
    nameZh: '现代黑金艺术枝型吊灯',
    nameEn: 'Modern Black & Gold Sculptural Branch Chandelier',
    category: '吊灯与主灯',
    tag: '意式港风/别墅',
    accentHex: '#252427',
    secondaryHex: '#C9A45A',
    summary: '黑金几何金属枝干配透明柱形灯头，适合深木大宅客厅',
    promptSnippet: 'contemporary luxury matte black and brushed gold sculptural horizontal branch chandelier with warm cylindrical alabaster-diffused light tips',
    recommendedBlend: 'light-blend'
  },
  {
    id: 'lamp-bauhaus-chrome',
    nameZh: '包豪斯镀铬镜面球吊灯',
    nameEn: 'Bauhaus Polished Chrome Orb Pendant',
    category: '吊灯与主灯',
    tag: '包豪斯/潮玩书房',
    accentHex: '#C5CCD3',
    secondaryHex: '#35383F',
    summary: '高反光镀铬不锈钢圆球+简约机械吊杆，极简现代感',
    promptSnippet: 'iconic Bauhaus polished chrome stainless steel spherical pendant fixture with crisp specular reflections and warm recessed downlight',
    recommendedBlend: 'light-blend'
  },
  {
    id: 'lamp-no-main-magnetic-track',
    nameZh: '无主灯磁吸轨道 + 防眩射灯',
    nameEn: 'Recessed Trimless Magnetic Track & Anti-Glare Spots',
    category: '吊灯与主灯',
    tag: '极简去主灯',
    accentHex: '#1C1E22',
    secondaryHex: '#E8D5A8',
    summary: '移除笨重吊灯，改为平顶预埋极窄黑槽磁吸轨道与深防眩射灯',
    promptSnippet: 'clean flat architectural ceiling with flush trimless matte black recessed magnetic track lighting and deep anti-glare 3000K accent spotlights, no hanging chandelier',
    recommendedBlend: 'light-blend'
  },
  {
    id: 'lamp-oriental-alabaster',
    nameZh: '新中式雪花石黄铜吊灯',
    nameEn: 'Neo-Oriental Spanish Alabaster & Brass Chandelier',
    category: '吊灯与主灯',
    tag: '新中式/东方雅奢',
    accentHex: '#EFE8D8',
    secondaryHex: '#B89554',
    summary: '西班牙天然雪花透光云石片配细拉丝黄铜骨架，温润如玉',
    promptSnippet: 'contemporary Neo-Chinese luxury chandelier crafted from translucent veined Spanish alabaster stone discs framed in slender brushed bronze, glowing warmly like jade',
    recommendedBlend: 'light-blend'
  },

  // 落地灯与壁灯 (6)
  {
    id: 'lamp-arco-floor',
    nameZh: '意式钓鱼弧形大理石落地灯',
    nameEn: 'Italian Arco Curved Floor Lamp',
    category: '落地灯与壁灯',
    tag: '沙发角标配',
    accentHex: '#D8DCE0',
    secondaryHex: '#28292D',
    summary: '大跨度不锈钢/黑钛抛物线灯杆配大理石底座，客厅画龙点睛',
    promptSnippet: 'iconic Italian curved stainless steel arc floor lamp anchored by a solid honed marble block base arching gracefully over the seating area with warm glow',
    recommendedBlend: 'light-blend'
  },
  {
    id: 'lamp-brass-dome-floor',
    nameZh: '黄铜穹顶蘑菇落地灯',
    nameEn: 'Brushed Brass Dome Floor Lamp',
    category: '落地灯与壁灯',
    tag: '主卧/阅读角',
    accentHex: '#CFA85C',
    secondaryHex: '#4A3A24',
    summary: '经典极简拉丝古铜半圆穹顶灯罩，营造安静暖调睡前氛围',
    promptSnippet: 'minimalist luxury brushed brass dome-shade standing floor lamp casting soft downward 2700K warm ambient glow',
    recommendedBlend: 'light-blend'
  },
  {
    id: 'lamp-alabaster-sconce',
    nameZh: '雪花石黄铜床头壁灯',
    nameEn: 'Alabaster & Bronze Linear Wall Sconce',
    category: '落地灯与壁灯',
    tag: '卧室/过道端景',
    accentHex: '#EDE5D2',
    secondaryHex: '#9F8046',
    summary: '竖向柱状天然云石壁灯，上下洗墙光效细腻高级',
    promptSnippet: 'architectural vertical cylindrical Spanish alabaster stone wall sconce with brushed bronze end-caps emitting warm 2700K wall-washing glow',
    recommendedBlend: 'light-blend'
  },
  {
    id: 'lamp-hidden-cove-wash',
    nameZh: '极简隐藏线性洗墙灯槽',
    nameEn: 'Hidden Architectural Cove Wall-Wash LED',
    category: '落地灯与壁灯',
    tag: '氛围层次升级',
    accentHex: '#F3D28B',
    secondaryHex: '#3A342B',
    summary: '见光不见灯的 3000K 隐藏式线性洗墙灯带，凸显石材与木纹肌理',
    promptSnippet: 'seamless recessed architectural 3000K warm linear LED cove wall-washing lighting grazing smoothly across wall textures with zero visible fixture glare',
    recommendedBlend: 'light-blend'
  },
  {
    id: 'lamp-pleated-table',
    nameZh: '法式褶皱布艺中古台灯',
    nameEn: 'French Pleated Linen Vintage Table Lamp',
    category: '落地灯与壁灯',
    tag: '床头/边几',
    accentHex: '#F2EAD9',
    secondaryHex: '#7A5B3E',
    summary: '米白手打褶皱亚麻灯罩配胡桃木/陶瓷底座，松弛温柔',
    promptSnippet: 'warm French-vintage pleated cream linen shade table lamp on a sculpted dark ceramic and walnut base radiating cozy 2700K glow',
    recommendedBlend: 'light-blend'
  },
  {
    id: 'lamp-garden-orb',
    nameZh: '庭院磨砂玻璃圆球景观灯',
    nameEn: 'Outdoor Frosted Glass Orb Garden Lamp',
    category: '落地灯与壁灯',
    tag: '庭院/露台夜景',
    accentHex: '#FCE8B6',
    secondaryHex: '#4C5450',
    summary: '户外防水磨砂发光圆球草坪/露台灯，点亮蓝调庭院氛围',
    promptSnippet: 'minimalist outdoor frosted glass glowing orb landscape lamp sitting naturally among greenery and stone paving emitting soft 2700K moonlight-warm glow',
    recommendedBlend: 'light-blend'
  },

  // 家具与软装 (8)
  {
    id: 'furn-tofu-modular-sofa',
    nameZh: '意式模块化豆腐块布艺沙发',
    nameEn: 'Italian Modular Bouclé Block Sofa',
    category: '家具与软装',
    tag: '客厅主沙发',
    accentHex: '#DFD9CE',
    secondaryHex: '#9C9488',
    summary: 'B&B / Minotti 风低矮宽大燕麦色粗麻模块沙发，松弛显大',
    promptSnippet: 'low-profile Italian luxury modular block sectional sofa upholstered in oatmeal-greige tactile bouclé linen fabric with plush deep cushions',
    recommendedBlend: 'light-blend'
  },
  {
    id: 'furn-curved-cream-sofa',
    nameZh: '极简弧形奶油羊羔绒沙发',
    nameEn: 'Sculptural Curved Cream Bouclé Sofa',
    category: '家具与软装',
    tag: '奶油/法式客厅',
    accentHex: '#F3EDE2',
    secondaryHex: '#C7B8A1',
    summary: '柔美弧线靠背搭配奶白羊羔绒肌理，软化空间硬朗线条',
    promptSnippet: 'sculptural curved contemporary cream-white bouclé lounge sofa with rounded organic armrests and soft neutral accent pillows',
    recommendedBlend: 'light-blend'
  },
  {
    id: 'furn-barcelona-chair',
    nameZh: '经典黑皮巴塞罗那休闲椅',
    nameEn: 'Classic Black Leather Barcelona Lounge Chair',
    category: '家具与软装',
    tag: '大宅/主卧单椅',
    accentHex: '#222225',
    secondaryHex: '#B8BEC4',
    summary: '包豪斯经典拉扣头层黑牛皮+交叉镀铬钢架单人休闲椅',
    promptSnippet: 'iconic tufted matte black aniline leather Barcelona lounge chair on a slender polished stainless steel X-frame',
    recommendedBlend: 'strict-lock'
  },
  {
    id: 'furn-nero-round-dining',
    nameZh: '黑白根大理石 6 人圆餐桌',
    nameEn: 'Nero Marquina Marble Round Dining Table',
    category: '家具与软装',
    tag: '大宅餐厅',
    accentHex: '#21201D',
    secondaryHex: '#C4BBA8',
    summary: '天然黑白根大理石圆桌面配建筑感圆柱底座与咖色皮餐椅',
    promptSnippet: 'luxury 6-seater honed black-and-white veined Nero Marquina marble round dining table with sculpted fluted cylindrical base and taupe leather dining chairs',
    recommendedBlend: 'light-blend'
  },
  {
    id: 'furn-walnut-dining-table',
    nameZh: '北美黑胡桃极简长餐桌',
    nameEn: 'American Black Walnut Minimalist Dining Table',
    category: '家具与软装',
    tag: '原木/中古餐厅',
    accentHex: '#634431',
    secondaryHex: '#A98A6C',
    summary: '整板直拼北美黑胡桃实木长桌，温润厚重、百搭中古与原木风',
    promptSnippet: 'solid American black walnut minimalist architectural slab dining table with tapered beveled edge and natural matte oil finish',
    recommendedBlend: 'light-blend'
  },
  {
    id: 'furn-floating-stone-tv',
    nameZh: '悬浮岩板极简电视地台',
    nameEn: 'Cantilevered Dark Stone Floating TV Console',
    category: '家具与软装',
    tag: '客厅电视墙',
    accentHex: '#333437',
    secondaryHex: '#E8C984',
    summary: '无落地腿极简悬挑深灰岩板电视柜，底部暗藏 3000K 暖光灯带',
    promptSnippet: 'ultra-clean cantilevered floating dark charcoal sintered-stone TV console with concealed 3000K warm under-cabinet LED glow',
    recommendedBlend: 'light-blend'
  },
  {
    id: 'furn-floating-leather-bed',
    nameZh: '极简黑皮软包悬浮大床',
    nameEn: 'Minimalist Dark Saddle Leather Platform Bed',
    category: '家具与软装',
    tag: '主卧床具',
    accentHex: '#2C2A29',
    secondaryHex: '#D8D1C7',
    summary: '意式低背头层深灰/黑皮床架配高支棉麻素色酒店级床品',
    promptSnippet: 'Italian minimalist low-profile matte charcoal saddle leather platform bed dressed in crisp hotel-grade off-white and taupe linen bedding',
    recommendedBlend: 'light-blend'
  },
  {
    id: 'furn-rattan-dining-chair',
    nameZh: '中古实木藤编餐椅组合',
    nameEn: 'Mid-Century Solid Wood & Cane Rattan Chair',
    category: '家具与软装',
    tag: '法式/日式软装',
    accentHex: '#8C6443',
    secondaryHex: '#D9C39A',
    summary: '樱桃木/黑胡桃骨架配天然八角手工编织藤面，轻盈透气',
    promptSnippet: 'mid-century modern warm walnut wood dining chair with hand-woven natural cane rattan backrest and cushioned oatmeal linen seat',
    recommendedBlend: 'strict-lock'
  },

  // 门窗与商业改造 (4)
  {
    id: 'arch-slim-panoramic-window',
    nameZh: '极窄黑框落地全景玻璃窗',
    nameEn: 'Ultra-Slim Black Steel Floor-to-Ceiling Window',
    category: '门窗与商业改造',
    tag: '封窗/采光改造',
    accentHex: '#1D2024',
    secondaryHex: '#C9DCE3',
    summary: '移除厚重旧窗框，改为极窄黑铝大面落地玻璃引入饱满自然光',
    promptSnippet: 'expansive floor-to-ceiling ultra-slim matte black aluminum panoramic window with crystal-clear low-iron glass flooding the room with soft natural daylight',
    recommendedBlend: 'full-relight'
  },
  {
    id: 'arch-sculptural-olive-tree',
    nameZh: '大型造型马醉木 / 室内橄榄树',
    nameEn: 'Sculptural Indoor Olive Tree in Stone Planter',
    category: '门窗与商业改造',
    tag: '角落呼吸感',
    accentHex: '#56684E',
    secondaryHex: '#D1C8B9',
    summary: '哑光微水泥/陶土大花盆配高挑轻盈室内造型橄榄树或马醉木',
    promptSnippet: 'tall sculptural indoor olive tree with airy silvery-green foliage planted in a minimalist matte travertine stone architectural planter',
    recommendedBlend: 'light-blend'
  },
  {
    id: 'arch-linear-fireplace',
    nameZh: '极简真火 / 雾化线性壁炉',
    nameEn: 'Recessed Minimalist Linear Mist Fireplace',
    category: '门窗与商业改造',
    tag: '豪宅背景墙',
    accentHex: '#E07830',
    secondaryHex: '#1E1D1B',
    summary: '内嵌式超长纤细黑槽真火/雾化壁炉，赋予客厅高级仪式感',
    promptSnippet: 'sleek built-in architectural recessed linear vapor fireplace with gentle warm flickering orange flame tucked cleanly inside a dark stone slot',
    recommendedBlend: 'light-blend'
  },
  {
    id: 'arch-storefront-signage',
    nameZh: '商业门店背发光金属门头招牌',
    nameEn: 'Minimalist Backlit Brushed Metal Storefront Facade',
    category: '门窗与商业改造',
    tag: '商业门头改造',
    accentHex: '#282C30',
    secondaryHex: '#E7C782',
    summary: '哑光石材/铝板极简商业门头配 3000K 背发光精工金属立体字与通透橱窗',
    promptSnippet: 'refined contemporary boutique storefront facade clad in honed travertine and brushed bronze trim with warm 3000K halo-backlit minimalist metal signage and crisp glass display window',
    recommendedBlend: 'full-relight'
  }
]

export const STYLE_BIBLE_PRESETS: StyleBiblePreset[] = [
  {
    id: 'bible-italian-hk-luxury',
    nameZh: '意式港风 · 深木奢石',
    subtitle: '海上原墅同款 · 黑白根 + 烟熏橡木 + 香槟古铜',
    swatches: ['#232220', '#4A3C31', '#D9D4CB', '#C2A670'],
    primaryWood: '烟熏深灰直纹橡木饰面',
    primaryStone: '黑白根天然纹理大理石 + 哑光深灰石灰岩',
    metalAccent: '拉丝香槟古铜 / 哑光黑钛',
    lightingKelvin: '3000K 隐藏线性洗墙光 + 4000K 自然天光平衡',
    forbidden: '严禁廉价亮面瓷砖反光、杂乱彩色装饰、过饱和灯光',
    dnaPrompt:
      'Unified Italian-Hong Kong quiet luxury residential aesthetic: matte open-pore smoked straight-grain oak wood veneer, honed Nero Marquina black-and-white veined marble accents, matte dark charcoal limestone floors, hairline brushed champagne-bronze trim, concealed 3000K warm linear cove lighting balanced with natural daylight, crisp architectural photography, zero clutter, zero glossy CG plastic.'
  },
  {
    id: 'bible-cream-healing',
    nameZh: '奶油治愈 · 柔光微水泥',
    subtitle: '柔和奶白微水泥 + 浅橡木 + 羊羔绒弧形软装',
    swatches: ['#F3EFE8', '#DDD2C0', '#B99C7B', '#FFFFFF'],
    primaryWood: '浅原木白橡人字拼地板',
    primaryStone: '罗马米黄洞石 + 奶白微水泥',
    metalAccent: '极细暖金/哑光米白收口',
    lightingKelvin: '3500K 漫射暖白光 + 通透柔纱日光',
    forbidden: '严禁深黑重压迫大色块、生硬直角冷光',
    dnaPrompt:
      'Soft serene creamy healing interior palette: seamless hand-troweled warm cream micro-cement walls, pale matte white oak herringbone flooring, Roman cream travertine tables, curved oatmeal bouclé upholstery, translucent pleated sheer drapery filtering soft 3500K warm sunlight.'
  },
  {
    id: 'bible-french-vintage',
    nameZh: '法式中古 · 焦糖胡桃',
    subtitle: '石膏线条 + 北美黑胡桃鱼骨拼 + 做旧黄铜',
    swatches: ['#ECE6DC', '#6E4F3A', '#8A4F38', '#C59E54'],
    primaryWood: '北美黑胡桃鱼骨拼地板与中古柜体',
    primaryStone: '爵士白鱼肚白大理石 + 法式石膏线条',
    metalAccent: '做旧拉丝黄铜',
    lightingKelvin: '2700K 复古吊灯暖光 + 午后斜阳',
    forbidden: '严禁冷冰冰的极简科技灯带、现代塑料感家具',
    dnaPrompt:
      'Refined Parisian French-vintage apartment interior: matte bone-white walls with delicate architectural gypsum crown and wall moldings, American black walnut herringbone parquet flooring, aged brushed brass hardware and crystal/linen fixtures, cognac saddle leather and sculptural mid-century furniture, warm late-afternoon sunlight.'
  },
  {
    id: 'bible-japanese-oak',
    nameZh: '日式原木 · 静谧自然',
    subtitle: '白橡木格栅 + 蛋壳白艺术漆 + 宣纸柔光',
    swatches: ['#F5F1E9', '#C3A682', '#7B6752', '#5A6A52'],
    primaryWood: '自然哑光白橡木直纹与障子格栅',
    primaryStone: '浅灰莱姆石与天然水磨石',
    metalAccent: '极少哑光黑铁点缀',
    lightingKelvin: '3000K 纸灯漫射暖光 + 自然庭院借景',
    forbidden: '严禁浮夸金碧辉煌、繁复欧式雕花',
    dnaPrompt:
      'Tranquil Japanese natural wood interior: matte pale white oak slats and joinery, bone-white eggshell mineral plaster walls, Akari rice-paper diffused warm lighting, low-profile linen seating, framed courtyard greenery, serene minimalist balance.'
  },
  {
    id: 'bible-wabi-sabi',
    nameZh: '侘寂寂静 · 洞石夯土',
    subtitle: '稻草泥微水泥 + 原生风化木 + 天然洞石',
    swatches: ['#D4CBBF', '#A39686', '#61564A', '#EAE4DA'],
    primaryWood: '风化哑光原木实木板',
    primaryStone: '粗孔罗马洞石 + 手工稻草泥微水泥',
    metalAccent: '氧化古铜/深黑铁艺',
    lightingKelvin: '2700K 低位洗墙暗光 + 天井自然落光',
    forbidden: '严禁高光泽抛光面、艳丽高饱和彩色',
    dnaPrompt:
      'Authentic Wabi-Sabi architectural sanctuary: organic hand-troweled greige clay-lime plaster walls, open-pore Roman travertine slabs, weathered matte raw timber, textured coarse linen and ceramic vessels, poetic low-key natural skylight shadows.'
  },
  {
    id: 'bible-neo-oriental',
    nameZh: '东方雅奢 · 新江南大宅',
    subtitle: '山水纹奢石 + 深胡桃格栅 + 雪花云石古铜',
    swatches: ['#2C2A29', '#5A4332', '#E5DED0', '#B5965C'],
    primaryWood: '深色黑胡桃木屏风与格栅',
    primaryStone: '书画对纹山水奢石 + 江南青石',
    metalAccent: '拉丝古铜线条',
    lightingKelvin: '3000K 柔和玉石漫射光',
    forbidden: '严禁老气红木堆砌、杂乱传统符文',
    dnaPrompt:
      'Contemporary Neo-Oriental luxury estate interior: dark walnut vertical timber screens, bookmatched ink-landscape quartzite slabs, translucent Spanish alabaster and brushed bronze lighting, serene symmetrical Eastern spatial proportions with modern Italian furniture restraint.'
  },
  {
    id: 'bible-boutique-cafe',
    nameZh: '精品商业 · 轻奢咖啡/买手店',
    subtitle: '清水混凝土 + 拉丝不锈钢 + 暖调吧台洗光',
    swatches: ['#9A9B9D', '#C9CED2', '#6C503A', '#E6C27A'],
    primaryWood: '深烘橡木/柚木吧台饰面',
    primaryStone: '清水混凝土 + 意大利水磨石',
    metalAccent: '拉丝不锈钢 / 香槟铜',
    lightingKelvin: '3000K 重点展陈射灯 + 吧台暖光',
    forbidden: '严禁杂乱廉价海报、过亮白炽日光灯管',
    dnaPrompt:
      'High-end architectural boutique cafe and showroom design: fair-faced concrete and honed terrazzo surfaces, brushed stainless steel counter detailing, warm oak joinery, museum-grade 3000K track spotlights highlighting display merchandise and seating.'
  },
  {
    id: 'bible-minimal-gallery',
    nameZh: '极简画廊 · 黑白灰无主灯',
    subtitle: '大板深灰岩板 + 纯白留白 + 隐藏磁吸轨',
    swatches: ['#F6F6F5', '#8C8E92', '#26272A', '#D5C3A1'],
    primaryWood: '极少量深烟熏木局部点缀',
    primaryStone: '大规格哑光深灰石灰岩 + 爵士白岩板',
    metalAccent: '极窄哑光黑铝型材',
    lightingKelvin: '3500K 极简隐藏磁吸无主灯',
    forbidden: '严禁繁复花哨软装、多余装饰线条',
    dnaPrompt:
      'Museum-grade minimalist monochrome gallery residence: crisp matte gallery-white planes, large-format matte charcoal limestone flooring, flush trimless recessed lighting slots, architectural shadows, disciplined negative space.'
  }
]

export const INPAINT_INTENT_CHIPS: InpaintIntentChip[] = [
  {
    id: 'chip-swap-chandelier',
    label: '✨ 替换吊灯款式',
    mode: 'fixture-swap',
    blendMode: 'light-blend',
    promptTemplate: '将涂抹区域的现有吊灯替换为新的高定吊灯款式，自然融入原有吊顶结构与3000K暖光漫射效果'
  },
  {
    id: 'chip-no-main-light',
    label: '✨ 改极简无主灯',
    mode: 'fixture-swap',
    blendMode: 'light-blend',
    promptTemplate: '移除涂抹区域的吊灯，恢复平整哑光天花板并改为嵌入式极窄防眩射灯与隐藏洗墙灯槽'
  },
  {
    id: 'chip-swap-tv-stone',
    label: '✨ 背景墙换奢石/洞石',
    mode: 'material-swap',
    blendMode: 'strict-lock',
    promptTemplate: '仅将涂抹区域的墙面材质替换为高定天然石材肌理，严格保留电视尺寸、壁炉与周边柜体不变'
  },
  {
    id: 'chip-swap-floor',
    label: '✨ 替换鱼骨拼木地板',
    mode: 'material-swap',
    blendMode: 'strict-lock',
    promptTemplate: '仅将涂抹区域的地面材质替换为哑光鱼骨拼实木地板，严格对齐原始空间透视与家具接触阴影'
  },
  {
    id: 'chip-swap-sofa',
    label: '✨ 替换沙发/单椅款式',
    mode: 'fixture-swap',
    blendMode: 'light-blend',
    promptTemplate: '将涂抹区域的沙发/座椅替换为新的设计款式，保持人体工学比例、地面阴影和周围茶几地毯完全连贯'
  },
  {
    id: 'chip-floor-window',
    label: '✨ 改造成落地全景窗',
    mode: 'free-edit',
    blendMode: 'full-relight',
    promptTemplate: '将涂抹区域的旧窗改造成极窄哑光黑框大面落地全景玻璃窗，引入柔和自然天光与窗外通透景致'
  },
  {
    id: 'chip-remove-clutter',
    label: '✨ 清除杂物/多余摆件',
    mode: 'remove-object',
    blendMode: 'strict-lock',
    promptTemplate: '彻底干净移除涂抹区域内的杂物/旧家具，无缝延展补全后方的原有墙面与地面材质纹理'
  },
  {
    id: 'chip-add-plant',
    label: '✨ 角落增设造型绿植',
    mode: 'add-item',
    blendMode: 'light-blend',
    promptTemplate: '在涂抹区域的角落自然置入一株高挑轻盈的室内造型橄榄树/马醉木，配哑光石材花盆与真实地面阴影'
  }
]
