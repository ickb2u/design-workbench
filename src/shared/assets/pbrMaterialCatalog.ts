export type MaterialCategory =
  | '木饰面与地板' | '石材与岩板' | '墙面与微水泥' | '布艺与皮革' | '金属与玻璃' | '定制柜体与门板' | '庭院户外'

export interface PbrMaterialSpec {
  id: string; nameZh: string; nameEn: string; category: MaterialCategory; baseColor: string
  roughness: number; metalness: number; tileScaleMm: number; sourceRef: string; promptSnippet: string; unitPriceCny?: number
}
export interface OfflineAssetPackSpec {
  id: string; title: string; version: string; license: 'CC0-1.0' | 'MIT'
  sourceEcosystem: string; estimatedSizeMb: number; itemCount: number; description: string
}

type MatRow = [string, string, string, MaterialCategory, string, number, number, number, string, number, string]
const MAT_ROWS: MatRow[] = [
  // 1. 木饰面与地板 (8)
  ['wood-smoked-oak', '烟熏深灰直纹橡木', 'Smoked Straight-Grain Oak', '木饰面与地板', '#4A3C31', 0.62, 0, 1200, 'ambientCG/Wood066', 680, 'matte open-pore smoked dark-espresso straight-grain oak wood veneer'],
  ['wood-walnut-herringbone', '北美黑胡桃鱼骨拼', 'Walnut Herringbone Parquet', '木饰面与地板', '#6E4F3A', 0.52, 0, 900, 'ambientCG/WoodFloor043', 720, 'matte American black walnut herringbone engineered wood flooring'],
  ['wood-natural-oak', '原木浅橡木饰面', 'Natural Matte White Oak', '木饰面与地板', '#B89B78', 0.65, 0, 1200, 'ambientCG/Wood051', 540, 'natural matte light white oak vertical wood paneling'],
  ['wood-warm-oak-chevron', '暖橡木人字拼地板', 'Warm Oak Chevron Flooring', '木饰面与地板', '#C5A680', 0.56, 0, 900, 'ambientCG/WoodFloor051', 580, 'warm natural white oak matte chevron parquet wood flooring with fine wood grain'],
  ['wood-walnut-fluted', '深胡桃木竖向格栅', 'Dark Walnut Vertical Fluted Slats', '木饰面与地板', '#563D2D', 0.6, 0, 600, 'ambientCG/Wood072', 760, 'architectural vertical fluted dark walnut timber wall slats with crisp linear shadow gaps'],
  ['wood-french-versailles', '法式凡尔赛复古拼花', 'French Versailles Oak Parquet', '木饰面与地板', '#8B6849', 0.48, 0, 1000, 'ambientCG/WoodFloor048', 880, 'classic French Versailles square-panel satin-matte aged oak parquet flooring'],
  ['wood-charred-ebony', '深炭黑直纹科技木', 'Charred Matte Ebony Veneer', '木饰面与地板', '#292624', 0.66, 0, 1200, 'ambientCG/Wood082', 690, 'deep matte charred ebony straight-grain brushed architectural wood veneer'],
  ['wood-teak-slats', '户外防腐柚木格栅', 'Exterior Thermo-Teak Slats', '木饰面与地板', '#8B6242', 0.72, 0, 800, 'PolyHaven/weathered_planks', 620, 'warm exterior thermo-treated teak wood deck slats'],
  // 2. 石材与岩板 (8)
  ['stone-nero-marquina', '黑白根奢石大理石', 'Nero Marquina Veined Marble', '石材与岩板', '#1E1D1A', 0.24, 0, 1600, 'ambientCG/Marble016', 1680, 'honed dramatic black-and-white veined Nero Marquina luxury marble'],
  ['stone-charcoal-slate', '哑光深灰石灰岩大板', 'Honed Charcoal Limestone', '石材与岩板', '#3A3B3D', 0.58, 0, 1200, 'ambientCG/Tiles107', 560, 'large-format matte dark charcoal honed limestone floor slabs'],
  ['stone-roman-travertine', '罗马米黄洞石', 'Roman Cream Travertine', '石材与岩板', '#D9CEBC', 0.64, 0, 1200, 'ambientCG/Rock030', 1180, 'natural open-pore Roman cream travertine horizontal vein-cut stone cladding'],
  ['stone-wavy-landscape', '山水纹奢石岩板', 'Bookmatched Landscape Quartzite', '石材与岩板', '#4E5052', 0.28, 0, 1800, 'ambientCG/Marble021', 1950, 'bookmatched wavy ink-landscape veined dark quartzite feature slab'],
  ['stone-calacatta-white', '鱼肚白 / 爵士白大理石', 'Calacatta Gold Veined White Marble', '石材与岩板', '#EFECE6', 0.22, 0, 1600, 'ambientCG/Marble012', 1450, 'honed Italian Calacatta white marble slab with soft grey-and-warm-gold natural veining'],
  ['stone-pandora-luxury', '潘多拉奢石岩板', 'Pandora Patagonia Luxury Quartzite', '石材与岩板', '#D8CFC2', 0.2, 0, 1800, 'ambientCG/Marble024', 2200, 'dramatic bookmatched Patagonia Pandora luxury stone with cream, obsidian black, and translucent amber quartz veins'],
  ['stone-italian-terrazzo', '意大利米灰水磨石', 'Italian Fine-Aggregate Terrazzo', '石材与岩板', '#CFCAC1', 0.46, 0, 900, 'ambientCG/Terrazzo008', 480, 'matte honed Italian warm-grey terrazzo with delicate natural stone chips'],
  ['stone-warm-limestone', '哑光奶灰莱姆石大砖', 'Honed Warm Greige Limestone Tile', '石材与岩板', '#C9C2B6', 0.62, 0, 1200, 'ambientCG/Tiles093', 420, 'seamless large-format honed warm greige natural limestone floor and wall tiles'],
  // 3. 墙面与微水泥 (8)
  ['wall-greige-microcement', '暖米灰微水泥', 'Warm Greige Micro-Cement', '墙面与微水泥', '#D8D2C5', 0.78, 0, 1500, 'ambientCG/Plaster003', 360, 'seamless hand-troweled warm greige micro-cement plaster walls'],
  ['wall-bone-plaster', '蛋壳光米白艺术漆', 'Bone White Eggshell Plaster', '墙面与微水泥', '#ECE9E2', 0.82, 0, 1500, 'ambientCG/Plaster001', 160, 'matte bone-white limewash architectural plaster ceiling and walls'],
  ['wall-cool-concrete', '清水混凝土肌理', 'Architectural Fair-Faced Concrete', '墙面与微水泥', '#98999B', 0.76, 0, 1200, 'ambientCG/Concrete034', 420, 'refined matte architectural fair-faced concrete panel texture with subtle tie-hole rhythm'],
  ['wall-emerald-accent', '深森墨绿艺术漆', 'Deep Forest Emerald Matte', '墙面与微水泥', '#1A4331', 0.75, 0, 1200, 'ambientCG/Plaster007', 220, 'deep forest emerald matte mineral accent wall finish'],
  ['wall-french-molding', '法式 PU 雕花石膏护墙', 'Parisian Gypsum Wall Molding Panels', '墙面与微水泥', '#F2EFE9', 0.8, 0, 1200, 'ambientCG/Plaster002', 290, 'matte cream-white Parisian architectural wall paneling with slender classical gypsum molding frames'],
  ['wall-wabi-straw-clay', '侘寂稻草泥夯土肌理', 'Wabi-Sabi Organic Straw Clay Plaster', '墙面与微水泥', '#C8B9A4', 0.9, 0, 1500, 'ambientCG/Plaster010', 390, 'organic hand-troweled Wabi-Sabi earthen clay plaster with subtle natural mineral texture'],
  ['wall-mocha-art-paint', '暖咖丝绒艺术漆', 'Warm Mocha Velvet Mineral Paint', '墙面与微水泥', '#7A6859', 0.68, 0, 1400, 'ambientCG/Plaster014', 240, 'soft matte warm mocha-taupe velvet mineral art paint wall surface'],
  ['wall-fluted-leather-panel', '竖纹哑光皮革硬包护墙', 'Vertical Ribbed Matte Leather Headboard', '墙面与微水泥', '#3C3936', 0.54, 0, 900, 'ambientCG/Leather034', 780, 'tailored vertical ribbed matte charcoal-taupe upholstered leather architectural wall panels'],
  // 4. 布艺与皮革 (6)
  ['fabric-oatmeal-boucle', '燕麦米灰粗麻雪尼尔', 'Oatmeal Linen Bouclé', '布艺与皮革', '#DFD9CE', 0.92, 0, 450, 'ambientCG/Fabric051', 260, 'tactile coarse-weave oatmeal-greige linen bouclé upholstery'],
  ['fabric-taupe-leather', '暖棕鞍革头层牛皮', 'Warm Taupe Saddle Leather', '布艺与皮革', '#7A5B47', 0.45, 0, 600, 'ambientCG/Leather028', 680, 'supple matte warm taupe-cognac Italian saddle leather'],
  ['fabric-sheer-white', '透光柔白梦幻纱帘', 'Translucent White Sheer Linen', '布艺与皮革', '#FAF9F6', 0.88, 0, 500, 'ambientCG/Fabric030', 180, 'translucent pure white pleated sheer linen drapery filtering daylight'],
  ['fabric-charcoal-wool', '深炭灰手工羊毛地毯', 'Charcoal Woven Wool Rug', '布艺与皮革', '#3E3E40', 0.95, 0, 800, 'ambientCG/Carpet012', 420, 'hand-tufted dark charcoal textured wool area rug'],
  ['fabric-caramel-velvet', '焦糖暖棕意式丝绒', 'Caramel Matte Italian Velvet', '布艺与皮革', '#8E5A3C', 0.78, 0, 450, 'ambientCG/Fabric061', 340, 'rich matte caramel-amber Italian cotton velvet upholstery with soft tonal sheen'],
  ['fabric-linen-drapery', '亚麻米灰双层遮光帘', 'Warm Greige Linen Blackout Drapery', '布艺与皮革', '#B5AEA3', 0.9, 0, 600, 'ambientCG/Fabric045', 220, 'heavy floor-to-ceiling warm greige natural linen wave-fold drapery'],
  // 5. 金属与玻璃 (6)
  ['metal-champagne-bronze', '拉丝香槟古铜', 'Brushed Champagne Bronze', '金属与玻璃', '#B7AA88', 0.3, 0.88, 400, 'ambientCG/Metal038', 580, 'fine hairline brushed champagne-bronze architectural metal trim'],
  ['metal-black-steel', '哑光黑钛拉丝钢', 'Matte Gunmetal Black Steel', '金属与玻璃', '#222326', 0.36, 0.85, 400, 'ambientCG/Metal042', 520, 'ultra-slim matte black anodized aluminum and brushed gunmetal steel'],
  ['metal-brushed-stainless', '拉丝银不锈钢 / 镀铬', 'Hairline Brushed Stainless Steel', '金属与玻璃', '#C2C7CC', 0.24, 0.92, 400, 'ambientCG/Metal032', 490, 'crisp architectural hairline-brushed satin stainless steel cladding and counter trim'],
  ['glass-fluted-reeded', '超白长虹压花玻璃', 'Low-Iron Fluted Reeded Glass', '金属与玻璃', '#DCE6E8', 0.14, 0.05, 300, 'PolyHaven/fluted_glass', 460, 'low-iron architectural vertical fluted reeded glass partition'],
  ['glass-vintage-begonia', '法式复古海棠花玻璃', 'Vintage Begonia Patterned Glass', '金属与玻璃', '#E5E7E2', 0.18, 0.05, 300, 'PolyHaven/patterned_glass', 520, 'delicate vintage floral begonia-patterned textured privacy glass inside slim wood or black steel frames'],
  ['glass-clear-lowiron', '超白无框采光玻璃', 'Frameless Low-Iron Glass', '金属与玻璃', '#E6F0F2', 0.06, 0.05, 1000, 'PolyHaven/clear_glass', 380, 'crystal-clear frameless low-iron architectural glazing with subtle natural reflection'],
  // 6. 定制柜体与门板 (6)
  ['cab-matte-anthracite', '肤感哑光深灰烤漆柜门', 'Skin-Touch Matte Anthracite Lacquer', '定制柜体与门板', '#36383B', 0.42, 0.05, 1000, 'ambientCG/Plastic013', 1280, 'seamless ultra-matte anti-fingerprint anthracite dark grey lacquered kitchen and wardrobe cabinetry'],
  ['cab-cream-skin-lacquer', '奶白肤感极简无拉手门板', 'Cream Matte Handleless Cabinetry', '定制柜体与门板', '#EFEBE3', 0.44, 0, 1000, 'ambientCG/Plastic010', 1150, 'seamless warm cream matte handleless full-height architectural cabinetry with shadow reveal lines'],
  ['cab-tea-glass-display', '茶色铝框玻璃背光展示门', 'Smoked Bronze-Glass Backlit Display Wardrobe', '定制柜体与门板', '#4E433A', 0.12, 0.15, 1000, 'PolyHaven/tinted_glass', 1650, 'slim black-bronze aluminum framed smoked tea-tinted glass wardrobe doors with warm 3000K interior shelf lighting'],
  ['cab-woven-cane-door', '天然藤编透气柜门', 'Natural Cane Rattan Inlay Cabinet Door', '定制柜体与门板', '#CBB189', 0.84, 0, 400, 'ambientCG/Wicker004', 1420, 'solid warm timber cabinet doors inlaid with fine octagonal woven natural cane rattan mesh'],
  ['cab-woven-metal-mesh', '古铜金属夹丝网纹高柜门', 'Laminated Bronze Metal Mesh Glass Door', '定制柜体与门板', '#695C4C', 0.25, 0.45, 600, 'ambientCG/MetalMesh003', 1850, 'luxury laminated architectural glass cabinet doors embedded with fine woven antique bronze metallic mesh'],
  ['cab-sintered-countertop', '深灰岩板一体化厨岛台面', 'Matte Dark Sintered Stone Island Counter', '定制柜体与门板', '#2E2F31', 0.38, 0, 1600, 'ambientCG/Rock040', 1580, 'monolithic matte charcoal sintered-stone waterfall kitchen island countertop with subtle mineral veining'],
  // 7. 庭院户外 (6)
  ['outdoor-split-granite', '毛面深灰花岗岩', 'Split-Face Charcoal Granite', '庭院户外', '#48494B', 0.85, 0, 900, 'ambientCG/Rock035', 420, 'rough split-face dark charcoal granite garden base wall cladding'],
  ['outdoor-stepping-stone', '江南青石汀步板', 'Jiangnan Bluestone Paver', '庭院户外', '#6C7072', 0.74, 0, 800, 'ambientCG/PavingStones115', 380, 'honed grey Jiangnan bluestone stepping-stone pavers bordered with river pebbles'],
  ['outdoor-raked-gravel', '枯山水细砾石', 'Fine Grey Courtyard Gravel', '庭院户外', '#9A9B99', 0.9, 0, 600, 'ambientCG/Gravel024', 140, 'fine raked grey courtyard gravel and subtle moss joints'],
  ['outdoor-jiangnan-tile', '江南黛瓦灰砖', 'Jiangnan Grey Roof Tile', '庭院户外', '#3C4045', 0.72, 0, 500, 'ambientCG/RoofingTiles010', 320, 'traditional Neo-Jiangnan dark grey clay pitched roof tiles'],
  ['outdoor-bronze-aluminum-slat', '深古铜户外金属隐私格栅', 'Dark Bronze Architectural Privacy Fence Slats', '庭院户外', '#3B3632', 0.45, 0.78, 600, 'ambientCG/Metal046', 540, 'horizontal matte dark bronze aluminum architectural garden privacy fence slats paired with lush greenery'],
  ['outdoor-washed-pebble', '自然洗米石庭院墙地', 'Exposed Washed River-Pebble Aggregate', '庭院户外', '#ADA79C', 0.86, 0, 700, 'ambientCG/Gravel015', 260, 'refined warm-grey washed fine river-pebble exposed aggregate courtyard wall and bench finish']
]

export const CC0_PBR_MATERIALS: PbrMaterialSpec[] = MAT_ROWS.map(
  ([id, nameZh, nameEn, category, baseColor, roughness, metalness, tileScaleMm, sourceRef, unitPriceCny, promptSnippet]) =>
    ({ id, nameZh, nameEn, category, baseColor, roughness, metalness, tileScaleMm, sourceRef, unitPriceCny, promptSnippet })
)

type PackRow = [string, string, string, 'CC0-1.0' | 'MIT', string, number, number, string]
const PACK_ROWS: PackRow[] = [
  ['pbr-core-cc0', 'CC0 建筑级 PBR 材质核心包（48 套 · ambientCG / Poly Haven）', '2.0.0', 'CC0-1.0', 'ambientCG + Poly Haven', 86, 48, '包含 48 套 2K 建筑室内外高频 PBR 贴图（木饰面、奢石岩板、微水泥、布艺、金属玻璃、定制柜门、庭院户外），支持 Three.js、Blender 与局部重绘同步调用。'],
  ['glb-lighting-fixtures', '高定灯具与无主灯款式扩展包（28 款经典灯具）', '1.0.0', 'CC0-1.0', 'Poly Haven + SweetHome3D', 44, 28, '涵盖双环吊灯、线性餐吊灯、分子球灯、法式黄铜水晶灯、侘寂宣纸灯、钓鱼落地灯与磁吸轨道射灯，直接联动「局部换灯」工具。'],
  ['glb-furniture-living-dining', '客餐厅高精 GLB 家具扩展包', '1.1.0', 'CC0-1.0', 'SweetHome3D-Packs + architect3d', 65, 60, '精选意式模块化豆腐块沙发、8 座大理石圆桌、巴塞罗那椅、胡桃木长桌与悬浮电视地台轻量 GLB 模型。'],
  ['glb-furniture-bed-bath-kitchen', '厨卫卧定制柜体 GLB 扩展包', '1.0.0', 'CC0-1.0', 'SweetHome3D-Packs + MakeNest', 54, 55, '覆盖 U/L 型标准 600mm 橱柜、茶玻背光通顶衣柜、悬浮台盆、长虹玻璃淋浴房、悬浮皮床与书桌组合。'],
  ['glb-courtyard-landscape', '新江南庭院绿植与商业门头 GLB 包', '1.1.0', 'CC0-1.0', 'Poly Haven + SweetHome3D', 48, 42, '含鸡爪槭、橄榄树、户外藤编躺椅、青石汀步、磨砂发光圆球景观灯与商业门店铝板门头构件。']
]

export const OFFLINE_ASSET_PACKS: OfflineAssetPackSpec[] = PACK_ROWS.map(
  ([id, title, version, license, sourceEcosystem, estimatedSizeMb, itemCount, description]) =>
    ({ id, title, version, license, sourceEcosystem, estimatedSizeMb, itemCount, description })
)
