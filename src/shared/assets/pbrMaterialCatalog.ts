/**
 * CC0 开源 PBR / CMF 建筑材质目录（48 种高频建筑室内外精选材质，7 大专业分类）+ 轻量离线扩展包清单
 * 架构设计：Electron Mac/Win 基础安装包保持极简（零大体积贴图/模型），
 * 同事可按需从本地目录 / 内网 NAS / 云端自主安装或升级离线 PBR 与 GLB 资产包，
 * 同时每种材质自带精准英文架构提示词，支持一键注入局部重绘、节点生图与项目风格圣经。
 */

export type MaterialCategory =
  | '木饰面与地板'
  | '石材与岩板'
  | '墙面与微水泥'
  | '布艺与皮革'
  | '金属与玻璃'
  | '定制柜体与门板'
  | '庭院户外'

export interface PbrMaterialSpec {
  id: string
  nameZh: string
  nameEn: string
  category: MaterialCategory
  baseColor: string
  roughness: number
  metalness: number
  tileScaleMm: number
  sourceRef: string
  promptSnippet: string
  /** 可选参考综合单价（元/㎡，用于初装造价估算参考） */
  unitPriceCny?: number
}

export interface OfflineAssetPackSpec {
  id: string
  title: string
  version: string
  license: 'CC0-1.0' | 'MIT'
  sourceEcosystem: string
  estimatedSizeMb: number
  itemCount: number
  description: string
}

export const CC0_PBR_MATERIALS: PbrMaterialSpec[] = [
  // 1. 木饰面与地板 (8)
  { id: 'wood-smoked-oak', nameZh: '烟熏深灰直纹橡木', nameEn: 'Smoked Straight-Grain Oak', category: '木饰面与地板', baseColor: '#4A3C31', roughness: 0.62, metalness: 0.0, tileScaleMm: 1200, sourceRef: 'ambientCG/Wood066', unitPriceCny: 680, promptSnippet: 'matte open-pore smoked dark-espresso straight-grain oak wood veneer' },
  { id: 'wood-walnut-herringbone', nameZh: '北美黑胡桃鱼骨拼', nameEn: 'Walnut Herringbone Parquet', category: '木饰面与地板', baseColor: '#6E4F3A', roughness: 0.52, metalness: 0.0, tileScaleMm: 900, sourceRef: 'ambientCG/WoodFloor043', unitPriceCny: 720, promptSnippet: 'matte American black walnut herringbone engineered wood flooring' },
  { id: 'wood-natural-oak', nameZh: '原木浅橡木饰面', nameEn: 'Natural Matte White Oak', category: '木饰面与地板', baseColor: '#B89B78', roughness: 0.65, metalness: 0.0, tileScaleMm: 1200, sourceRef: 'ambientCG/Wood051', unitPriceCny: 540, promptSnippet: 'natural matte light white oak vertical wood paneling' },
  { id: 'wood-warm-oak-chevron', nameZh: '暖橡木人字拼地板', nameEn: 'Warm Oak Chevron Flooring', category: '木饰面与地板', baseColor: '#C5A680', roughness: 0.56, metalness: 0.0, tileScaleMm: 900, sourceRef: 'ambientCG/WoodFloor051', unitPriceCny: 580, promptSnippet: 'warm natural white oak matte chevron parquet wood flooring with fine wood grain' },
  { id: 'wood-walnut-fluted', nameZh: '深胡桃木竖向格栅', nameEn: 'Dark Walnut Vertical Fluted Slats', category: '木饰面与地板', baseColor: '#563D2D', roughness: 0.60, metalness: 0.0, tileScaleMm: 600, sourceRef: 'ambientCG/Wood072', unitPriceCny: 760, promptSnippet: 'architectural vertical fluted dark walnut timber wall slats with crisp linear shadow gaps' },
  { id: 'wood-french-versailles', nameZh: '法式凡尔赛复古拼花', nameEn: 'French Versailles Oak Parquet', category: '木饰面与地板', baseColor: '#8B6849', roughness: 0.48, metalness: 0.0, tileScaleMm: 1000, sourceRef: 'ambientCG/WoodFloor048', unitPriceCny: 880, promptSnippet: 'classic French Versailles square-panel satin-matte aged oak parquet flooring' },
  { id: 'wood-charred-ebony', nameZh: '深炭黑直纹科技木', nameEn: 'Charred Matte Ebony Veneer', category: '木饰面与地板', baseColor: '#292624', roughness: 0.66, metalness: 0.0, tileScaleMm: 1200, sourceRef: 'ambientCG/Wood082', unitPriceCny: 690, promptSnippet: 'deep matte charred ebony straight-grain brushed architectural wood veneer' },
  { id: 'wood-teak-slats', nameZh: '户外防腐柚木格栅', nameEn: 'Exterior Thermo-Teak Slats', category: '木饰面与地板', baseColor: '#8B6242', roughness: 0.72, metalness: 0.0, tileScaleMm: 800, sourceRef: 'PolyHaven/weathered_planks', unitPriceCny: 620, promptSnippet: 'warm exterior thermo-treated teak wood deck slats' },

  // 2. 石材与岩板 (8)
  { id: 'stone-nero-marquina', nameZh: '黑白根奢石大理石', nameEn: 'Nero Marquina Veined Marble', category: '石材与岩板', baseColor: '#1E1D1A', roughness: 0.24, metalness: 0.0, tileScaleMm: 1600, sourceRef: 'ambientCG/Marble016', unitPriceCny: 1680, promptSnippet: 'honed dramatic black-and-white veined Nero Marquina luxury marble' },
  { id: 'stone-charcoal-slate', nameZh: '哑光深灰石灰岩大板', nameEn: 'Honed Charcoal Limestone', category: '石材与岩板', baseColor: '#3A3B3D', roughness: 0.58, metalness: 0.0, tileScaleMm: 1200, sourceRef: 'ambientCG/Tiles107', unitPriceCny: 560, promptSnippet: 'large-format matte dark charcoal honed limestone floor slabs' },
  { id: 'stone-roman-travertine', nameZh: '罗马米黄洞石', nameEn: 'Roman Cream Travertine', category: '石材与岩板', baseColor: '#D9CEBC', roughness: 0.64, metalness: 0.0, tileScaleMm: 1200, sourceRef: 'ambientCG/Rock030', unitPriceCny: 1180, promptSnippet: 'natural open-pore Roman cream travertine horizontal vein-cut stone cladding' },
  { id: 'stone-wavy-landscape', nameZh: '山水纹奢石岩板', nameEn: 'Bookmatched Landscape Quartzite', category: '石材与岩板', baseColor: '#4E5052', roughness: 0.28, metalness: 0.0, tileScaleMm: 1800, sourceRef: 'ambientCG/Marble021', unitPriceCny: 1950, promptSnippet: 'bookmatched wavy ink-landscape veined dark quartzite feature slab' },
  { id: 'stone-calacatta-white', nameZh: '鱼肚白 / 爵士白大理石', nameEn: 'Calacatta Gold Veined White Marble', category: '石材与岩板', baseColor: '#EFECE6', roughness: 0.22, metalness: 0.0, tileScaleMm: 1600, sourceRef: 'ambientCG/Marble012', unitPriceCny: 1450, promptSnippet: 'honed Italian Calacatta white marble slab with soft grey-and-warm-gold natural veining' },
  { id: 'stone-pandora-luxury', nameZh: '潘多拉奢石岩板', nameEn: 'Pandora Patagonia Luxury Quartzite', category: '石材与岩板', baseColor: '#D8CFC2', roughness: 0.20, metalness: 0.0, tileScaleMm: 1800, sourceRef: 'ambientCG/Marble024', unitPriceCny: 2200, promptSnippet: 'dramatic bookmatched Patagonia Pandora luxury stone with cream, obsidian black, and translucent amber quartz veins' },
  { id: 'stone-italian-terrazzo', nameZh: '意大利米灰水磨石', nameEn: 'Italian Fine-Aggregate Terrazzo', category: '石材与岩板', baseColor: '#CFCAC1', roughness: 0.46, metalness: 0.0, tileScaleMm: 900, sourceRef: 'ambientCG/Terrazzo008', unitPriceCny: 480, promptSnippet: 'matte honed Italian warm-grey terrazzo with delicate natural stone chips' },
  { id: 'stone-warm-limestone', nameZh: '哑光奶灰莱姆石大砖', nameEn: 'Honed Warm Greige Limestone Tile', category: '石材与岩板', baseColor: '#C9C2B6', roughness: 0.62, metalness: 0.0, tileScaleMm: 1200, sourceRef: 'ambientCG/Tiles093', unitPriceCny: 420, promptSnippet: 'seamless large-format honed warm greige natural limestone floor and wall tiles' },

  // 3. 墙面与微水泥 (8)
  { id: 'wall-greige-microcement', nameZh: '暖米灰微水泥', nameEn: 'Warm Greige Micro-Cement', category: '墙面与微水泥', baseColor: '#D8D2C5', roughness: 0.78, metalness: 0.0, tileScaleMm: 1500, sourceRef: 'ambientCG/Plaster003', unitPriceCny: 360, promptSnippet: 'seamless hand-troweled warm greige micro-cement plaster walls' },
  { id: 'wall-bone-plaster', nameZh: '蛋壳光米白艺术漆', nameEn: 'Bone White Eggshell Plaster', category: '墙面与微水泥', baseColor: '#ECE9E2', roughness: 0.82, metalness: 0.0, tileScaleMm: 1500, sourceRef: 'ambientCG/Plaster001', unitPriceCny: 160, promptSnippet: 'matte bone-white limewash architectural plaster ceiling and walls' },
  { id: 'wall-cool-concrete', nameZh: '清水混凝土肌理', nameEn: 'Architectural Fair-Faced Concrete', category: '墙面与微水泥', baseColor: '#98999B', roughness: 0.76, metalness: 0.0, tileScaleMm: 1200, sourceRef: 'ambientCG/Concrete034', unitPriceCny: 420, promptSnippet: 'refined matte architectural fair-faced concrete panel texture with subtle tie-hole rhythm' },
  { id: 'wall-emerald-accent', nameZh: '深森墨绿艺术漆', nameEn: 'Deep Forest Emerald Matte', category: '墙面与微水泥', baseColor: '#1A4331', roughness: 0.75, metalness: 0.0, tileScaleMm: 1200, sourceRef: 'ambientCG/Plaster007', unitPriceCny: 220, promptSnippet: 'deep forest emerald matte mineral accent wall finish' },
  { id: 'wall-french-molding', nameZh: '法式 PU 雕花石膏护墙', nameEn: 'Parisian Gypsum Wall Molding Panels', category: '墙面与微水泥', baseColor: '#F2EFE9', roughness: 0.80, metalness: 0.0, tileScaleMm: 1200, sourceRef: 'ambientCG/Plaster002', unitPriceCny: 290, promptSnippet: 'matte cream-white Parisian architectural wall paneling with slender classical gypsum molding frames' },
  { id: 'wall-wabi-straw-clay', nameZh: '侘寂稻草泥夯土肌理', nameEn: 'Wabi-Sabi Organic Straw Clay Plaster', category: '墙面与微水泥', baseColor: '#C8B9A4', roughness: 0.90, metalness: 0.0, tileScaleMm: 1500, sourceRef: 'ambientCG/Plaster010', unitPriceCny: 390, promptSnippet: 'organic hand-troweled Wabi-Sabi earthen clay plaster with subtle natural mineral texture' },
  { id: 'wall-mocha-art-paint', nameZh: '暖咖丝绒艺术漆', nameEn: 'Warm Mocha Velvet Mineral Paint', category: '墙面与微水泥', baseColor: '#7A6859', roughness: 0.68, metalness: 0.0, tileScaleMm: 1400, sourceRef: 'ambientCG/Plaster014', unitPriceCny: 240, promptSnippet: 'soft matte warm mocha-taupe velvet mineral art paint wall surface' },
  { id: 'wall-fluted-leather-panel', nameZh: '竖纹哑光皮革硬包护墙', nameEn: 'Vertical Ribbed Matte Leather Headboard', category: '墙面与微水泥', baseColor: '#3C3936', roughness: 0.54, metalness: 0.0, tileScaleMm: 900, sourceRef: 'ambientCG/Leather034', unitPriceCny: 780, promptSnippet: 'tailored vertical ribbed matte charcoal-taupe upholstered leather architectural wall panels' },

  // 4. 布艺与皮革 (6)
  { id: 'fabric-oatmeal-boucle', nameZh: '燕麦米灰粗麻雪尼尔', nameEn: 'Oatmeal Linen Bouclé', category: '布艺与皮革', baseColor: '#DFD9CE', roughness: 0.92, metalness: 0.0, tileScaleMm: 450, sourceRef: 'ambientCG/Fabric051', unitPriceCny: 260, promptSnippet: 'tactile coarse-weave oatmeal-greige linen bouclé upholstery' },
  { id: 'fabric-taupe-leather', nameZh: '暖棕鞍革头层牛皮', nameEn: 'Warm Taupe Saddle Leather', category: '布艺与皮革', baseColor: '#7A5B47', roughness: 0.45, metalness: 0.0, tileScaleMm: 600, sourceRef: 'ambientCG/Leather028', unitPriceCny: 680, promptSnippet: 'supple matte warm taupe-cognac Italian saddle leather' },
  { id: 'fabric-sheer-white', nameZh: '透光柔白梦幻纱帘', nameEn: 'Translucent White Sheer Linen', category: '布艺与皮革', baseColor: '#FAF9F6', roughness: 0.88, metalness: 0.0, tileScaleMm: 500, sourceRef: 'ambientCG/Fabric030', unitPriceCny: 180, promptSnippet: 'translucent pure white pleated sheer linen drapery filtering daylight' },
  { id: 'fabric-charcoal-wool', nameZh: '深炭灰手工羊毛地毯', nameEn: 'Charcoal Woven Wool Rug', category: '布艺与皮革', baseColor: '#3E3E40', roughness: 0.95, metalness: 0.0, tileScaleMm: 800, sourceRef: 'ambientCG/Carpet012', unitPriceCny: 420, promptSnippet: 'hand-tufted dark charcoal textured wool area rug' },
  { id: 'fabric-caramel-velvet', nameZh: '焦糖暖棕意式丝绒', nameEn: 'Caramel Matte Italian Velvet', category: '布艺与皮革', baseColor: '#8E5A3C', roughness: 0.78, metalness: 0.0, tileScaleMm: 450, sourceRef: 'ambientCG/Fabric061', unitPriceCny: 340, promptSnippet: 'rich matte caramel-amber Italian cotton velvet upholstery with soft tonal sheen' },
  { id: 'fabric-linen-drapery', nameZh: '亚麻米灰双层遮光帘', nameEn: 'Warm Greige Linen Blackout Drapery', category: '布艺与皮革', baseColor: '#B5AEA3', roughness: 0.90, metalness: 0.0, tileScaleMm: 600, sourceRef: 'ambientCG/Fabric045', unitPriceCny: 220, promptSnippet: 'heavy floor-to-ceiling warm greige natural linen wave-fold drapery' },

  // 5. 金属与玻璃 (6)
  { id: 'metal-champagne-bronze', nameZh: '拉丝香槟古铜', nameEn: 'Brushed Champagne Bronze', category: '金属与玻璃', baseColor: '#B7AA88', roughness: 0.30, metalness: 0.88, tileScaleMm: 400, sourceRef: 'ambientCG/Metal038', unitPriceCny: 580, promptSnippet: 'fine hairline brushed champagne-bronze architectural metal trim' },
  { id: 'metal-black-steel', nameZh: '哑光黑钛拉丝钢', nameEn: 'Matte Gunmetal Black Steel', category: '金属与玻璃', baseColor: '#222326', roughness: 0.36, metalness: 0.85, tileScaleMm: 400, sourceRef: 'ambientCG/Metal042', unitPriceCny: 520, promptSnippet: 'ultra-slim matte black anodized aluminum and brushed gunmetal steel' },
  { id: 'metal-brushed-stainless', nameZh: '拉丝银不锈钢 / 镀铬', nameEn: 'Hairline Brushed Stainless Steel', category: '金属与玻璃', baseColor: '#C2C7CC', roughness: 0.24, metalness: 0.92, tileScaleMm: 400, sourceRef: 'ambientCG/Metal032', unitPriceCny: 490, promptSnippet: 'crisp architectural hairline-brushed satin stainless steel cladding and counter trim' },
  { id: 'glass-fluted-reeded', nameZh: '超白长虹压花玻璃', nameEn: 'Low-Iron Fluted Reeded Glass', category: '金属与玻璃', baseColor: '#DCE6E8', roughness: 0.14, metalness: 0.05, tileScaleMm: 300, sourceRef: 'PolyHaven/fluted_glass', unitPriceCny: 460, promptSnippet: 'low-iron architectural vertical fluted reeded glass partition' },
  { id: 'glass-vintage-begonia', nameZh: '法式复古海棠花玻璃', nameEn: 'Vintage Begonia Patterned Glass', category: '金属与玻璃', baseColor: '#E5E7E2', roughness: 0.18, metalness: 0.05, tileScaleMm: 300, sourceRef: 'PolyHaven/patterned_glass', unitPriceCny: 520, promptSnippet: 'delicate vintage floral begonia-patterned textured privacy glass inside slim wood or black steel frames' },
  { id: 'glass-clear-lowiron', nameZh: '超白无框采光玻璃', nameEn: 'Frameless Low-Iron Glass', category: '金属与玻璃', baseColor: '#E6F0F2', roughness: 0.06, metalness: 0.05, tileScaleMm: 1000, sourceRef: 'PolyHaven/clear_glass', unitPriceCny: 380, promptSnippet: 'crystal-clear frameless low-iron architectural glazing with subtle natural reflection' },

  // 6. 定制柜体与门板 (6)
  { id: 'cab-matte-anthracite', nameZh: '肤感哑光深灰烤漆柜门', nameEn: 'Skin-Touch Matte Anthracite Lacquer', category: '定制柜体与门板', baseColor: '#36383B', roughness: 0.42, metalness: 0.05, tileScaleMm: 1000, sourceRef: 'ambientCG/Plastic013', unitPriceCny: 1280, promptSnippet: 'seamless ultra-matte anti-fingerprint anthracite dark grey lacquered kitchen and wardrobe cabinetry' },
  { id: 'cab-cream-skin-lacquer', nameZh: '奶白肤感极简无拉手门板', nameEn: 'Cream Matte Handleless Cabinetry', category: '定制柜体与门板', baseColor: '#EFEBE3', roughness: 0.44, metalness: 0.0, tileScaleMm: 1000, sourceRef: 'ambientCG/Plastic010', unitPriceCny: 1150, promptSnippet: 'seamless warm cream matte handleless full-height architectural cabinetry with shadow reveal lines' },
  { id: 'cab-tea-glass-display', nameZh: '茶色铝框玻璃背光展示门', nameEn: 'Smoked Bronze-Glass Backlit Display Wardrobe', category: '定制柜体与门板', baseColor: '#4E433A', roughness: 0.12, metalness: 0.15, tileScaleMm: 1000, sourceRef: 'PolyHaven/tinted_glass', unitPriceCny: 1650, promptSnippet: 'slim black-bronze aluminum framed smoked tea-tinted glass wardrobe doors with warm 3000K interior shelf lighting' },
  { id: 'cab-woven-cane-door', nameZh: '天然藤编透气柜门', nameEn: 'Natural Cane Rattan Inlay Cabinet Door', category: '定制柜体与门板', baseColor: '#CBB189', roughness: 0.84, metalness: 0.0, tileScaleMm: 400, sourceRef: 'ambientCG/Wicker004', unitPriceCny: 1420, promptSnippet: 'solid warm timber cabinet doors inlaid with fine octagonal woven natural cane rattan mesh' },
  { id: 'cab-woven-metal-mesh', nameZh: '古铜金属夹丝网纹高柜门', nameEn: 'Laminated Bronze Metal Mesh Glass Door', category: '定制柜体与门板', baseColor: '#695C4C', roughness: 0.25, metalness: 0.45, tileScaleMm: 600, sourceRef: 'ambientCG/MetalMesh003', unitPriceCny: 1850, promptSnippet: 'luxury laminated architectural glass cabinet doors embedded with fine woven antique bronze metallic mesh' },
  { id: 'cab-sintered-countertop', nameZh: '深灰岩板一体化厨岛台面', nameEn: 'Matte Dark Sintered Stone Island Counter', category: '定制柜体与门板', baseColor: '#2E2F31', roughness: 0.38, metalness: 0.0, tileScaleMm: 1600, sourceRef: 'ambientCG/Rock040', unitPriceCny: 1580, promptSnippet: 'monolithic matte charcoal sintered-stone waterfall kitchen island countertop with subtle mineral veining' },

  // 7. 庭院户外 (6)
  { id: 'outdoor-split-granite', nameZh: '毛面深灰花岗岩', nameEn: 'Split-Face Charcoal Granite', category: '庭院户外', baseColor: '#48494B', roughness: 0.85, metalness: 0.0, tileScaleMm: 900, sourceRef: 'ambientCG/Rock035', unitPriceCny: 420, promptSnippet: 'rough split-face dark charcoal granite garden base wall cladding' },
  { id: 'outdoor-stepping-stone', nameZh: '江南青石汀步板', nameEn: 'Jiangnan Bluestone Paver', category: '庭院户外', baseColor: '#6C7072', roughness: 0.74, metalness: 0.0, tileScaleMm: 800, sourceRef: 'ambientCG/PavingStones115', unitPriceCny: 380, promptSnippet: 'honed grey Jiangnan bluestone stepping-stone pavers bordered with river pebbles' },
  { id: 'outdoor-raked-gravel', nameZh: '枯山水细砾石', nameEn: 'Fine Grey Courtyard Gravel', category: '庭院户外', baseColor: '#9A9B99', roughness: 0.90, metalness: 0.0, tileScaleMm: 600, sourceRef: 'ambientCG/Gravel024', unitPriceCny: 140, promptSnippet: 'fine raked grey courtyard gravel and subtle moss joints' },
  { id: 'outdoor-jiangnan-tile', nameZh: '江南黛瓦灰砖', nameEn: 'Jiangnan Grey Roof Tile', category: '庭院户外', baseColor: '#3C4045', roughness: 0.72, metalness: 0.0, tileScaleMm: 500, sourceRef: 'ambientCG/RoofingTiles010', unitPriceCny: 320, promptSnippet: 'traditional Neo-Jiangnan dark grey clay pitched roof tiles' },
  { id: 'outdoor-bronze-aluminum-slat', nameZh: '深古铜户外金属隐私格栅', nameEn: 'Dark Bronze Architectural Privacy Fence Slats', category: '庭院户外', baseColor: '#3B3632', roughness: 0.45, metalness: 0.78, tileScaleMm: 600, sourceRef: 'ambientCG/Metal046', unitPriceCny: 540, promptSnippet: 'horizontal matte dark bronze aluminum architectural garden privacy fence slats paired with lush greenery' },
  { id: 'outdoor-washed-pebble', nameZh: '自然洗米石庭院墙地', nameEn: 'Exposed Washed River-Pebble Aggregate', category: '庭院户外', baseColor: '#ADA79C', roughness: 0.86, metalness: 0.0, tileScaleMm: 700, sourceRef: 'ambientCG/Gravel015', unitPriceCny: 260, promptSnippet: 'refined warm-grey washed fine river-pebble exposed aggregate courtyard wall and bench finish' }
]

export const OFFLINE_ASSET_PACKS: OfflineAssetPackSpec[] = [
  {
    id: 'pbr-core-cc0',
    title: 'CC0 建筑级 PBR 材质核心包（48 套 · ambientCG / Poly Haven）',
    version: '2.0.0',
    license: 'CC0-1.0',
    sourceEcosystem: 'ambientCG + Poly Haven',
    estimatedSizeMb: 86,
    itemCount: 48,
    description: '包含 48 套 2K 建筑室内外高频 PBR 贴图（木饰面、奢石岩板、微水泥、布艺、金属玻璃、定制柜门、庭院户外），支持 Three.js、Blender 与局部重绘同步调用。'
  },
  {
    id: 'glb-lighting-fixtures',
    title: '高定灯具与无主灯款式扩展包（28 款经典灯具）',
    version: '1.0.0',
    license: 'CC0-1.0',
    sourceEcosystem: 'Poly Haven + SweetHome3D',
    estimatedSizeMb: 44,
    itemCount: 28,
    description: '涵盖双环吊灯、线性餐吊灯、分子球灯、法式黄铜水晶灯、侘寂宣纸灯、钓鱼落地灯与磁吸轨道射灯，直接联动「局部换灯」工具。'
  },
  {
    id: 'glb-furniture-living-dining',
    title: '客餐厅高精 GLB 家具扩展包',
    version: '1.1.0',
    license: 'CC0-1.0',
    sourceEcosystem: 'SweetHome3D-Packs + architect3d',
    estimatedSizeMb: 65,
    itemCount: 60,
    description: '精选意式模块化豆腐块沙发、8 座大理石圆桌、巴塞罗那椅、胡桃木长桌与悬浮电视地台轻量 GLB 模型。'
  },
  {
    id: 'glb-furniture-bed-bath-kitchen',
    title: '厨卫卧定制柜体 GLB 扩展包',
    version: '1.0.0',
    license: 'CC0-1.0',
    sourceEcosystem: 'SweetHome3D-Packs + MakeNest',
    estimatedSizeMb: 54,
    itemCount: 55,
    description: '覆盖 U/L 型标准 600mm 橱柜、茶玻背光通顶衣柜、悬浮台盆、长虹玻璃淋浴房、悬浮皮床与书桌组合。'
  },
  {
    id: 'glb-courtyard-landscape',
    title: '新江南庭院绿植与商业门头 GLB 包',
    version: '1.1.0',
    license: 'CC0-1.0',
    sourceEcosystem: 'Poly Haven + SweetHome3D',
    estimatedSizeMb: 48,
    itemCount: 42,
    description: '含鸡爪槭、橄榄树、户外藤编躺椅、青石汀步、磨砂发光圆球景观灯与商业门店铝板门头构件。'
  }
]
