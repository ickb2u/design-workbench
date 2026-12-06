export type FixtureCategory = '吊灯与主灯' | '落地灯与壁灯' | '家具与软装' | '门窗与商业改造'
type BlendMode = 'light-blend' | 'strict-lock' | 'full-relight'
type IntentMode = 'fixture-swap' | 'material-swap' | 'remove-object' | 'add-item' | 'free-edit'

export interface FixtureStyleSpec {
  id: string; nameZh: string; nameEn: string; category: FixtureCategory; tag: string
  accentHex: string; secondaryHex: string; summary: string; promptSnippet: string; recommendedBlend: BlendMode
}
export interface StyleBiblePreset {
  id: string; nameZh: string; subtitle: string; swatches: [string, string, string, string]
  primaryWood: string; primaryStone: string; metalAccent: string; lightingKelvin: string; forbidden: string; dnaPrompt: string
}
export interface InpaintIntentChip {
  id: string; label: string; mode: IntentMode; blendMode: BlendMode; promptTemplate: string
}

type FixtureRow = [string, string, string, FixtureCategory, string, string, string, string, string, BlendMode]
const FIXTURE_ROWS: FixtureRow[] = [
  // 吊灯与主灯 (10)
  ['lamp-italian-double-ring', '意式极简双环悬浮吊灯', 'Italian Minimalist Double-Ring Chandelier', '吊灯与主灯', '客厅/圆桌百搭', '#C7A96B', '#232428', '哑光黑钛/香槟金双层错落发光圆环，3000K 柔和下照光晕', 'ultra-slim brushed champagne-bronze and matte black interlocking double-ring LED suspension chandelier emitting soft 3000K warm architectural glow', 'light-blend'],
  ['lamp-linear-bar', '极细悬浮线性长条餐吊灯', 'Ultra-Slim Linear Pendant Bar', '吊灯与主灯', '岛台/长餐桌', '#1F2024', '#F3D89B', '意大利极简超细金属直线吊灯，上下双向洗光不挡视线', 'ultra-minimalist Italian matte black anodized aluminum linear bar pendant lamp suspended on thin steel cables with soft 3000K downward warm wash', 'light-blend'],
  ['lamp-molecular-globe', '分子磨砂玻璃球艺术吊灯', 'Molecular Frosted Glass Globe Chandelier', '吊灯与主灯', '现代轻奢/挑空', '#E8D2A0', '#F7F4EC', '拉丝黄铜细枝搭配多颗乳白磨砂玻璃发光球，雕塑感强', 'sculptural modern branching brushed brass chandelier with staggered opal-white frosted glass glowing globes casting warm diffused light', 'light-blend'],
  ['lamp-french-brass-crystal', '法式复古黄铜水晶吊灯', 'French Vintage Brass & Crystal Chandelier', '吊灯与主灯', '法式中古/豪宅', '#D1A954', '#FFF6E0', '做旧黄铜灯架垂挂竖条水晶棱柱，精致复古光影折射', 'refined French vintage aged-brass tiered chandelier with vertical fluted clear crystal prisms casting delicate warm sparkle', 'light-blend'],
  ['lamp-wabi-silk-cloud', '侘寂手工蚕丝/宣纸云朵吊灯', 'Wabi-Sabi Handcrafted Silk Lantern Pendant', '吊灯与主灯', '侘寂/日式原木', '#EDE6D8', '#A69074', 'Akari 风格手工宣纸与蚕丝有机造型，静谧柔和漫射暖光', 'sculptural Noguchi Akari-inspired handmade rice-paper and raw silk organic cloud pendant lantern glowing softly with warm 2700K diffused light', 'light-blend'],
  ['lamp-ph-layered-ufo', '丹麦 PH 叠层飞碟吊灯', 'Danish Layered Shade Pendant (PH Style)', '吊灯与主灯', '北欧/中古餐厅', '#F4F1EA', '#D8A35D', '经典多层渐变金属灯罩，完全防眩且桌面聚光极具氛围', 'iconic Danish mid-century layered matte-white and warm-brass reflective multi-shade pendant lamp providing glare-free warm pools of dining light', 'light-blend'],
  ['lamp-black-gold-branch', '现代黑金艺术枝型吊灯', 'Modern Black & Gold Sculptural Branch Chandelier', '吊灯与主灯', '意式港风/别墅', '#252427', '#C9A45A', '黑金几何金属枝干配透明柱形灯头，适合深木大宅客厅', 'contemporary luxury matte black and brushed gold sculptural horizontal branch chandelier with warm cylindrical alabaster-diffused light tips', 'light-blend'],
  ['lamp-bauhaus-chrome', '包豪斯镀铬镜面球吊灯', 'Bauhaus Polished Chrome Orb Pendant', '吊灯与主灯', '包豪斯/潮玩书房', '#C5CCD3', '#35383F', '高反光镀铬不锈钢圆球+简约机械吊杆，极简现代感', 'iconic Bauhaus polished chrome stainless steel spherical pendant fixture with crisp specular reflections and warm recessed downlight', 'light-blend'],
  ['lamp-no-main-magnetic-track', '无主灯磁吸轨道 + 防眩射灯', 'Recessed Trimless Magnetic Track & Anti-Glare Spots', '吊灯与主灯', '极简去主灯', '#1C1E22', '#E8D5A8', '移除笨重吊灯，改为平顶预埋极窄黑槽磁吸轨道与深防眩射灯', 'clean flat architectural ceiling with flush trimless matte black recessed magnetic track lighting and deep anti-glare 3000K accent spotlights, no hanging chandelier', 'light-blend'],
  ['lamp-oriental-alabaster', '新中式雪花石黄铜吊灯', 'Neo-Oriental Spanish Alabaster & Brass Chandelier', '吊灯与主灯', '新中式/东方雅奢', '#EFE8D8', '#B89554', '西班牙天然雪花透光云石片配细拉丝黄铜骨架，温润如玉', 'contemporary Neo-Chinese luxury chandelier crafted from translucent veined Spanish alabaster stone discs framed in slender brushed bronze, glowing warmly like jade', 'light-blend'],
  // 落地灯与壁灯 (6)
  ['lamp-arco-floor', '意式钓鱼弧形大理石落地灯', 'Italian Arco Curved Floor Lamp', '落地灯与壁灯', '沙发角标配', '#D8DCE0', '#28292D', '大跨度不锈钢/黑钛抛物线灯杆配大理石底座，客厅画龙点睛', 'iconic Italian curved stainless steel arc floor lamp anchored by a solid honed marble block base arching gracefully over the seating area with warm glow', 'light-blend'],
  ['lamp-brass-dome-floor', '黄铜穹顶蘑菇落地灯', 'Brushed Brass Dome Floor Lamp', '落地灯与壁灯', '主卧/阅读角', '#CFA85C', '#4A3A24', '经典极简拉丝古铜半圆穹顶灯罩，营造安静暖调睡前氛围', 'minimalist luxury brushed brass dome-shade standing floor lamp casting soft downward 2700K warm ambient glow', 'light-blend'],
  ['lamp-alabaster-sconce', '雪花石黄铜床头壁灯', 'Alabaster & Bronze Linear Wall Sconce', '落地灯与壁灯', '卧室/过道端景', '#EDE5D2', '#9F8046', '竖向柱状天然云石壁灯，上下洗墙光效细腻高级', 'architectural vertical cylindrical Spanish alabaster stone wall sconce with brushed bronze end-caps emitting warm 2700K wall-washing glow', 'light-blend'],
  ['lamp-hidden-cove-wash', '极简隐藏线性洗墙灯槽', 'Hidden Architectural Cove Wall-Wash LED', '落地灯与壁灯', '氛围层次升级', '#F3D28B', '#3A342B', '见光不见灯的 3000K 隐藏式线性洗墙灯带，凸显石材与木纹肌理', 'seamless recessed architectural 3000K warm linear LED cove wall-washing lighting grazing smoothly across wall textures with zero visible fixture glare', 'light-blend'],
  ['lamp-pleated-table', '法式褶皱布艺中古台灯', 'French Pleated Linen Vintage Table Lamp', '落地灯与壁灯', '床头/边几', '#F2EAD9', '#7A5B3E', '米白手打褶皱亚麻灯罩配胡桃木/陶瓷底座，松弛温柔', 'warm French-vintage pleated cream linen shade table lamp on a sculpted dark ceramic and walnut base radiating cozy 2700K glow', 'light-blend'],
  ['lamp-garden-orb', '庭院磨砂玻璃圆球景观灯', 'Outdoor Frosted Glass Orb Garden Lamp', '落地灯与壁灯', '庭院/露台夜景', '#FCE8B6', '#4C5450', '户外防水磨砂发光圆球草坪/露台灯，点亮蓝调庭院氛围', 'minimalist outdoor frosted glass glowing orb landscape lamp sitting naturally among greenery and stone paving emitting soft 2700K moonlight-warm glow', 'light-blend'],
  // 家具与软装 (8)
  ['furn-tofu-modular-sofa', '意式模块化豆腐块布艺沙发', 'Italian Modular Bouclé Block Sofa', '家具与软装', '客厅主沙发', '#DFD9CE', '#9C9488', 'B&B / Minotti 风低矮宽大燕麦色粗麻模块沙发，松弛显大', 'low-profile Italian luxury modular block sectional sofa upholstered in oatmeal-greige tactile bouclé linen fabric with plush deep cushions', 'light-blend'],
  ['furn-curved-cream-sofa', '极简弧形奶油羊羔绒沙发', 'Sculptural Curved Cream Bouclé Sofa', '家具与软装', '奶油/法式客厅', '#F3EDE2', '#C7B8A1', '柔美弧线靠背搭配奶白羊羔绒肌理，软化空间硬朗线条', 'sculptural curved contemporary cream-white bouclé lounge sofa with rounded organic armrests and soft neutral accent pillows', 'light-blend'],
  ['furn-barcelona-chair', '经典黑皮巴塞罗那休闲椅', 'Classic Black Leather Barcelona Lounge Chair', '家具与软装', '大宅/主卧单椅', '#222225', '#B8BEC4', '包豪斯经典拉扣头层黑牛皮+交叉镀铬钢架单人休闲椅', 'iconic tufted matte black aniline leather Barcelona lounge chair on a slender polished stainless steel X-frame', 'strict-lock'],
  ['furn-nero-round-dining', '黑白根大理石 6 人圆餐桌', 'Nero Marquina Marble Round Dining Table', '家具与软装', '大宅餐厅', '#21201D', '#C4BBA8', '天然黑白根大理石圆桌面配建筑感圆柱底座与咖色皮餐椅', 'luxury 6-seater honed black-and-white veined Nero Marquina marble round dining table with sculpted fluted cylindrical base and taupe leather dining chairs', 'light-blend'],
  ['furn-walnut-dining-table', '北美黑胡桃极简长餐桌', 'American Black Walnut Minimalist Dining Table', '家具与软装', '原木/中古餐厅', '#634431', '#A98A6C', '整板直拼北美黑胡桃实木长桌，温润厚重、百搭中古与原木风', 'solid American black walnut minimalist architectural slab dining table with tapered beveled edge and natural matte oil finish', 'light-blend'],
  ['furn-floating-stone-tv', '悬浮岩板极简电视地台', 'Cantilevered Dark Stone Floating TV Console', '家具与软装', '客厅电视墙', '#333437', '#E8C984', '无落地腿极简悬挑深灰岩板电视柜，底部暗藏 3000K 暖光灯带', 'ultra-clean cantilevered floating dark charcoal sintered-stone TV console with concealed 3000K warm under-cabinet LED glow', 'light-blend'],
  ['furn-floating-leather-bed', '极简黑皮软包悬浮大床', 'Minimalist Dark Saddle Leather Platform Bed', '家具与软装', '主卧床具', '#2C2A29', '#D8D1C7', '意式低背头层深灰/黑皮床架配高支棉麻素色酒店级床品', 'Italian minimalist low-profile matte charcoal saddle leather platform bed dressed in crisp hotel-grade off-white and taupe linen bedding', 'light-blend'],
  ['furn-rattan-dining-chair', '中古实木藤编餐椅组合', 'Mid-Century Solid Wood & Cane Rattan Chair', '家具与软装', '法式/日式软装', '#8C6443', '#D9C39A', '樱桃木/黑胡桃骨架配天然八角手工编织藤面，轻盈透气', 'mid-century modern warm walnut wood dining chair with hand-woven natural cane rattan backrest and cushioned oatmeal linen seat', 'strict-lock'],
  // 门窗与商业改造 (4)
  ['arch-slim-panoramic-window', '极窄黑框落地全景玻璃窗', 'Ultra-Slim Black Steel Floor-to-Ceiling Window', '门窗与商业改造', '封窗/采光改造', '#1D2024', '#C9DCE3', '移除厚重旧窗框，改为极窄黑铝大面落地玻璃引入饱满自然光', 'expansive floor-to-ceiling ultra-slim matte black aluminum panoramic window with crystal-clear low-iron glass flooding the room with soft natural daylight', 'full-relight'],
  ['arch-sculptural-olive-tree', '大型造型马醉木 / 室内橄榄树', 'Sculptural Indoor Olive Tree in Stone Planter', '门窗与商业改造', '角落呼吸感', '#56684E', '#D1C8B9', '哑光微水泥/陶土大花盆配高挑轻盈室内造型橄榄树或马醉木', 'tall sculptural indoor olive tree with airy silvery-green foliage planted in a minimalist matte travertine stone architectural planter', 'light-blend'],
  ['arch-linear-fireplace', '极简真火 / 雾化线性壁炉', 'Recessed Minimalist Linear Mist Fireplace', '门窗与商业改造', '豪宅背景墙', '#E07830', '#1E1D1B', '内嵌式超长纤细黑槽真火/雾化壁炉，赋予客厅高级仪式感', 'sleek built-in architectural recessed linear vapor fireplace with gentle warm flickering orange flame tucked cleanly inside a dark stone slot', 'light-blend'],
  ['arch-storefront-signage', '商业门店背发光金属门头招牌', 'Minimalist Backlit Brushed Metal Storefront Facade', '门窗与商业改造', '商业门头改造', '#282C30', '#E7C782', '哑光石材/铝板极简商业门头配 3000K 背发光精工金属立体字与通透橱窗', 'refined contemporary boutique storefront facade clad in honed travertine and brushed bronze trim with warm 3000K halo-backlit minimalist metal signage and crisp glass display window', 'full-relight']
]

export const FIXTURE_STYLE_CATALOG: FixtureStyleSpec[] = FIXTURE_ROWS.map(
  ([id, nameZh, nameEn, category, tag, accentHex, secondaryHex, summary, promptSnippet, recommendedBlend]) =>
    ({ id, nameZh, nameEn, category, tag, accentHex, secondaryHex, summary, promptSnippet, recommendedBlend })
)

type BibleRow = [string, string, string, [string, string, string, string], string, string, string, string, string, string]
const BIBLE_ROWS: BibleRow[] = [
  ['bible-italian-hk-luxury', '意式港风 · 深木奢石', '海上原墅同款 · 黑白根 + 烟熏橡木 + 香槟古铜', ['#232220', '#4A3C31', '#D9D4CB', '#C2A670'], '烟熏深灰直纹橡木饰面', '黑白根天然纹理大理石 + 哑光深灰石灰岩', '拉丝香槟古铜 / 哑光黑钛', '3000K 隐藏线性洗墙光 + 4000K 自然天光平衡', '严禁廉价亮面瓷砖反光、杂乱彩色装饰、过饱和灯光', 'Unified Italian-Hong Kong quiet luxury residential aesthetic: matte open-pore smoked straight-grain oak wood veneer, honed Nero Marquina black-and-white veined marble accents, matte dark charcoal limestone floors, hairline brushed champagne-bronze trim, concealed 3000K warm linear cove lighting balanced with natural daylight, crisp architectural photography, zero clutter, zero glossy CG plastic.'],
  ['bible-cream-healing', '奶油治愈 · 柔光微水泥', '柔和奶白微水泥 + 浅橡木 + 羊羔绒弧形软装', ['#F3EFE8', '#DDD2C0', '#B99C7B', '#FFFFFF'], '浅原木白橡人字拼地板', '罗马米黄洞石 + 奶白微水泥', '极细暖金/哑光米白收口', '3500K 漫射暖白光 + 通透柔纱日光', '严禁深黑重压迫大色块、生硬直角冷光', 'Soft serene creamy healing interior palette: seamless hand-troweled warm cream micro-cement walls, pale matte white oak herringbone flooring, Roman cream travertine tables, curved oatmeal bouclé upholstery, translucent pleated sheer drapery filtering soft 3500K warm sunlight.'],
  ['bible-french-vintage', '法式中古 · 焦糖胡桃', '石膏线条 + 北美黑胡桃鱼骨拼 + 做旧黄铜', ['#ECE6DC', '#6E4F3A', '#8A4F38', '#C59E54'], '北美黑胡桃鱼骨拼地板与中古柜体', '爵士白鱼肚白大理石 + 法式石膏线条', '做旧拉丝黄铜', '2700K 复古吊灯暖光 + 午后斜阳', '严禁冷冰冰的极简科技灯带、现代塑料感家具', 'Refined Parisian French-vintage apartment interior: matte bone-white walls with delicate architectural gypsum crown and wall moldings, American black walnut herringbone parquet flooring, aged brushed brass hardware and crystal/linen fixtures, cognac saddle leather and sculptural mid-century furniture, warm late-afternoon sunlight.'],
  ['bible-japanese-oak', '日式原木 · 静谧自然', '白橡木格栅 + 蛋壳白艺术漆 + 宣纸柔光', ['#F5F1E9', '#C3A682', '#7B6752', '#5A6A52'], '自然哑光白橡木直纹与障子格栅', '浅灰莱姆石与天然水磨石', '极少哑光黑铁点缀', '3000K 纸灯漫射暖光 + 自然庭院借景', '严禁浮夸金碧辉煌、繁复欧式雕花', 'Tranquil Japanese natural wood interior: matte pale white oak slats and joinery, bone-white eggshell mineral plaster walls, Akari rice-paper diffused warm lighting, low-profile linen seating, framed courtyard greenery, serene minimalist balance.'],
  ['bible-wabi-sabi', '侘寂寂静 · 洞石夯土', '稻草泥微水泥 + 原生风化木 + 天然洞石', ['#D4CBBF', '#A39686', '#61564A', '#EAE4DA'], '风化哑光原木实木板', '粗孔罗马洞石 + 手工稻草泥微水泥', '氧化古铜/深黑铁艺', '2700K 低位洗墙暗光 + 天井自然落光', '严禁高光泽抛光面、艳丽高饱和彩色', 'Authentic Wabi-Sabi architectural sanctuary: organic hand-troweled greige clay-lime plaster walls, open-pore Roman travertine slabs, weathered matte raw timber, textured coarse linen and ceramic vessels, poetic low-key natural skylight shadows.'],
  ['bible-neo-oriental', '东方雅奢 · 新江南大宅', '山水纹奢石 + 深胡桃格栅 + 雪花云石古铜', ['#2C2A29', '#5A4332', '#E5DED0', '#B5965C'], '深色黑胡桃木屏风与格栅', '书画对纹山水奢石 + 江南青石', '拉丝古铜线条', '3000K 柔和玉石漫射光', '严禁老气红木堆砌、杂乱传统符文', 'Contemporary Neo-Oriental luxury estate interior: dark walnut vertical timber screens, bookmatched ink-landscape quartzite slabs, translucent Spanish alabaster and brushed bronze lighting, serene symmetrical Eastern spatial proportions with modern Italian furniture restraint.'],
  ['bible-boutique-cafe', '精品商业 · 轻奢咖啡/买手店', '清水混凝土 + 拉丝不锈钢 + 暖调吧台洗光', ['#9A9B9D', '#C9CED2', '#6C503A', '#E6C27A'], '深烘橡木/柚木吧台饰面', '清水混凝土 + 意大利水磨石', '拉丝不锈钢 / 香槟铜', '3000K 重点展陈射灯 + 吧台暖光', '严禁杂乱廉价海报、过亮白炽日光灯管', 'High-end architectural boutique cafe and showroom design: fair-faced concrete and honed terrazzo surfaces, brushed stainless steel counter detailing, warm oak joinery, museum-grade 3000K track spotlights highlighting display merchandise and seating.'],
  ['bible-minimal-gallery', '极简画廊 · 黑白灰无主灯', '大板深灰岩板 + 纯白留白 + 隐藏磁吸轨', ['#F6F6F5', '#8C8E92', '#26272A', '#D5C3A1'], '极少量深烟熏木局部点缀', '大规格哑光深灰石灰岩 + 爵士白岩板', '极窄哑光黑铝型材', '3500K 极简隐藏磁吸无主灯', '严禁繁复花哨软装、多余装饰线条', 'Museum-grade minimalist monochrome gallery residence: crisp matte gallery-white planes, large-format matte charcoal limestone flooring, flush trimless recessed lighting slots, architectural shadows, disciplined negative space.']
]

export const STYLE_BIBLE_PRESETS: StyleBiblePreset[] = BIBLE_ROWS.map(
  ([id, nameZh, subtitle, swatches, primaryWood, primaryStone, metalAccent, lightingKelvin, forbidden, dnaPrompt]) =>
    ({ id, nameZh, subtitle, swatches, primaryWood, primaryStone, metalAccent, lightingKelvin, forbidden, dnaPrompt })
)

type ChipRow = [string, string, IntentMode, BlendMode, string]
const CHIP_ROWS: ChipRow[] = [
  ['chip-swap-chandelier', '✨ 替换吊灯款式', 'fixture-swap', 'light-blend', '将涂抹区域的现有吊灯替换为新的高定吊灯款式，自然融入原有吊顶结构与3000K暖光漫射效果'],
  ['chip-no-main-light', '✨ 改极简无主灯', 'fixture-swap', 'light-blend', '移除涂抹区域的吊灯，恢复平整哑光天花板并改为嵌入式极窄防眩射灯与隐藏洗墙灯槽'],
  ['chip-swap-tv-stone', '✨ 背景墙换奢石/洞石', 'material-swap', 'strict-lock', '仅将涂抹区域的墙面材质替换为高定天然石材肌理，严格保留电视尺寸、壁炉与周边柜体不变'],
  ['chip-swap-floor', '✨ 替换鱼骨拼木地板', 'material-swap', 'strict-lock', '仅将涂抹区域的地面材质替换为哑光鱼骨拼实木地板，严格对齐原始空间透视与家具接触阴影'],
  ['chip-swap-sofa', '✨ 替换沙发/单椅款式', 'fixture-swap', 'light-blend', '将涂抹区域的沙发/座椅替换为新的设计款式，保持人体工学比例、地面阴影和周围茶几地毯完全连贯'],
  ['chip-floor-window', '✨ 改造成落地全景窗', 'free-edit', 'full-relight', '将涂抹区域的旧窗改造成极窄哑光黑框大面落地全景玻璃窗，引入柔和自然天光与窗外通透景致'],
  ['chip-remove-clutter', '✨ 清除杂物/多余摆件', 'remove-object', 'strict-lock', '彻底干净移除涂抹区域内的杂物/旧家具，无缝延展补全后方的原有墙面与地面材质纹理'],
  ['chip-add-plant', '✨ 角落增设造型绿植', 'add-item', 'light-blend', '在涂抹区域的角落自然置入一株高挑轻盈的室内造型橄榄树/马醉木，配哑光石材花盆与真实地面阴影']
]

export const INPAINT_INTENT_CHIPS: InpaintIntentChip[] = CHIP_ROWS.map(
  ([id, label, mode, blendMode, promptTemplate]) => ({ id, label, mode, blendMode, promptTemplate })
)
