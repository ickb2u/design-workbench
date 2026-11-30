/**
 * CC0 开源 PBR 建筑材质目录 + 轻量离线扩展包清单
 * 架构设计：Electron Mac/Win 基础安装包保持极简（零大体积贴图/模型），
 * 同事可按需从本地目录 / 内网 NAS / 云端自主安装或升级离线 PBR 与 GLB 资产包。
 */

export type MaterialCategory = '木饰面与地板' | '石材与岩板' | '墙面与微水泥' | '布艺与皮革' | '金属与玻璃' | '庭院户外'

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
  // 木饰面与地板
  { id: 'wood-smoked-oak', nameZh: '烟熏深灰直纹橡木', nameEn: 'Smoked Straight-Grain Oak', category: '木饰面与地板', baseColor: '#4A3C31', roughness: 0.62, metalness: 0.0, tileScaleMm: 1200, sourceRef: 'ambientCG/Wood066', promptSnippet: 'matte open-pore smoked dark-espresso straight-grain oak wood veneer' },
  { id: 'wood-walnut-herringbone', nameZh: '北美黑胡桃鱼骨拼', nameEn: 'Walnut Herringbone Parquet', category: '木饰面与地板', baseColor: '#6E4F3A', roughness: 0.52, metalness: 0.0, tileScaleMm: 900, sourceRef: 'ambientCG/WoodFloor043', promptSnippet: 'matte American black walnut herringbone engineered wood flooring' },
  { id: 'wood-natural-oak', nameZh: '原木浅橡木饰面', nameEn: 'Natural Matte White Oak', category: '木饰面与地板', baseColor: '#B89B78', roughness: 0.65, metalness: 0.0, tileScaleMm: 1200, sourceRef: 'ambientCG/Wood051', promptSnippet: 'natural matte light white oak vertical wood paneling' },
  { id: 'wood-teak-slats', nameZh: '户外防腐柚木格栅', nameEn: 'Exterior Thermo-Teak Slats', category: '木饰面与地板', baseColor: '#8B6242', roughness: 0.72, metalness: 0.0, tileScaleMm: 800, sourceRef: 'PolyHaven/weathered_planks', promptSnippet: 'warm exterior thermo-treated teak wood deck slats' },

  // 石材与岩板
  { id: 'stone-nero-marquina', nameZh: '黑白根奢石大理石', nameEn: 'Nero Marquina Veined Marble', category: '石材与岩板', baseColor: '#1E1D1A', roughness: 0.24, metalness: 0.0, tileScaleMm: 1600, sourceRef: 'ambientCG/Marble016', promptSnippet: 'honed dramatic black-and-white veined Nero Marquina luxury marble' },
  { id: 'stone-charcoal-slate', nameZh: '哑光深灰石灰岩大板', nameEn: 'Honed Charcoal Limestone', category: '石材与岩板', baseColor: '#3A3B3D', roughness: 0.58, metalness: 0.0, tileScaleMm: 1200, sourceRef: 'ambientCG/Tiles107', promptSnippet: 'large-format matte dark charcoal honed limestone floor slabs' },
  { id: 'stone-roman-travertine', nameZh: '罗马米黄洞石', nameEn: 'Roman Cream Travertine', category: '石材与岩板', baseColor: '#D9CEBC', roughness: 0.64, metalness: 0.0, tileScaleMm: 1200, sourceRef: 'ambientCG/Rock030', promptSnippet: 'natural open-pore Roman cream travertine horizontal stone cladding' },
  { id: 'stone-wavy-landscape', nameZh: '山水纹奢石岩板', nameEn: 'Bookmatched Landscape Quartzite', category: '石材与岩板', baseColor: '#4E5052', roughness: 0.28, metalness: 0.0, tileScaleMm: 1800, sourceRef: 'ambientCG/Marble021', promptSnippet: 'bookmatched wavy ink-landscape veined dark quartzite feature slab' },

  // 墙面与微水泥
  { id: 'wall-greige-microcement', nameZh: '暖米灰微水泥', nameEn: 'Warm Greige Micro-Cement', category: '墙面与微水泥', baseColor: '#D8D2C5', roughness: 0.78, metalness: 0.0, tileScaleMm: 1500, sourceRef: 'ambientCG/Plaster003', promptSnippet: 'seamless hand-troweled warm greige micro-cement plaster walls' },
  { id: 'wall-bone-plaster', nameZh: '蛋壳光米白艺术漆', nameEn: 'Bone White Eggshell Plaster', category: '墙面与微水泥', baseColor: '#ECE9E2', roughness: 0.82, metalness: 0.0, tileScaleMm: 1500, sourceRef: 'ambientCG/Plaster001', promptSnippet: 'matte bone-white limewash architectural plaster ceiling and walls' },
  { id: 'wall-cool-concrete', nameZh: '清水混凝土肌理', nameEn: 'Architectural Fair-Faced Concrete', category: '墙面与微水泥', baseColor: '#98999B', roughness: 0.76, metalness: 0.0, tileScaleMm: 1200, sourceRef: 'ambientCG/Concrete034', promptSnippet: 'refined matte architectural fair-faced concrete panel texture' },
  { id: 'wall-emerald-accent', nameZh: '深森墨绿艺术漆', nameEn: 'Deep Forest Emerald Matte', category: '墙面与微水泥', baseColor: '#1A4331', roughness: 0.75, metalness: 0.0, tileScaleMm: 1200, sourceRef: 'ambientCG/Plaster007', promptSnippet: 'deep forest emerald matte mineral accent wall finish' },

  // 布艺与皮革
  { id: 'fabric-oatmeal-boucle', nameZh: '燕麦米灰粗麻雪尼尔', nameEn: 'Oatmeal Linen Bouclé', category: '布艺与皮革', baseColor: '#DFD9CE', roughness: 0.92, metalness: 0.0, tileScaleMm: 450, sourceRef: 'ambientCG/Fabric051', promptSnippet: 'tactile coarse-weave oatmeal-greige linen bouclé upholstery' },
  { id: 'fabric-taupe-leather', nameZh: '暖棕鞍革头层牛皮', nameEn: 'Warm Taupe Saddle Leather', category: '布艺与皮革', baseColor: '#7A5B47', roughness: 0.45, metalness: 0.0, tileScaleMm: 600, sourceRef: 'ambientCG/Leather028', promptSnippet: 'supple matte warm taupe-cognac Italian saddle leather' },
  { id: 'fabric-sheer-white', nameZh: '透光柔白梦幻纱帘', nameEn: 'Translucent White Sheer Linen', category: '布艺与皮革', baseColor: '#FAF9F6', roughness: 0.88, metalness: 0.0, tileScaleMm: 500, sourceRef: 'ambientCG/Fabric030', promptSnippet: 'translucent pure white pleated sheer linen drapery filtering daylight' },
  { id: 'fabric-charcoal-wool', nameZh: '深炭灰手工羊毛地毯', nameEn: 'Charcoal Woven Wool Rug', category: '布艺与皮革', baseColor: '#3E3E40', roughness: 0.95, metalness: 0.0, tileScaleMm: 800, sourceRef: 'ambientCG/Carpet012', promptSnippet: 'hand-tufted dark charcoal textured wool area rug' },

  // 金属与玻璃
  { id: 'metal-champagne-bronze', nameZh: '拉丝香槟古铜', nameEn: 'Brushed Champagne Bronze', category: '金属与玻璃', baseColor: '#B7AA88', roughness: 0.30, metalness: 0.88, tileScaleMm: 400, sourceRef: 'ambientCG/Metal038', promptSnippet: 'fine hairline brushed champagne-bronze architectural metal trim' },
  { id: 'metal-black-steel', nameZh: '哑光黑钛拉丝钢', nameEn: 'Matte Gunmetal Black Steel', category: '金属与玻璃', baseColor: '#222326', roughness: 0.36, metalness: 0.85, tileScaleMm: 400, sourceRef: 'ambientCG/Metal042', promptSnippet: 'ultra-slim matte black anodized aluminum and brushed gunmetal steel' },
  { id: 'glass-fluted-reeded', nameZh: '超白长虹压花玻璃', nameEn: 'Low-Iron Fluted Reeded Glass', category: '金属与玻璃', baseColor: '#DCE6E8', roughness: 0.14, metalness: 0.05, tileScaleMm: 300, sourceRef: 'PolyHaven/fluted_glass', promptSnippet: 'low-iron architectural vertical fluted reeded glass partition' },
  { id: 'glass-clear-lowiron', nameZh: '超白无框采光玻璃', nameEn: 'Frameless Low-Iron Glass', category: '金属与玻璃', baseColor: '#E6F0F2', roughness: 0.06, metalness: 0.05, tileScaleMm: 1000, sourceRef: 'PolyHaven/clear_glass', promptSnippet: 'crystal-clear frameless low-iron architectural glazing with subtle natural reflection' },

  // 庭院户外
  { id: 'outdoor-split-granite', nameZh: '毛面深灰花岗岩', nameEn: 'Split-Face Charcoal Granite', category: '庭院户外', baseColor: '#48494B', roughness: 0.85, metalness: 0.0, tileScaleMm: 900, sourceRef: 'ambientCG/Rock035', promptSnippet: 'rough split-face dark charcoal granite garden base wall cladding' },
  { id: 'outdoor-stepping-stone', nameZh: '江南青石汀步板', nameEn: 'Jiangnan Bluestone Paver', category: '庭院户外', baseColor: '#6C7072', roughness: 0.74, metalness: 0.0, tileScaleMm: 800, sourceRef: 'ambientCG/PavingStones115', promptSnippet: 'honed grey Jiangnan bluestone stepping-stone pavers bordered with river pebbles' },
  { id: 'outdoor-raked-gravel', nameZh: '枯山水细砾石', nameEn: 'Fine Grey Courtyard Gravel', category: '庭院户外', baseColor: '#9A9B99', roughness: 0.90, metalness: 0.0, tileScaleMm: 600, sourceRef: 'ambientCG/Gravel024', promptSnippet: 'fine raked grey courtyard gravel and subtle moss joints' },
  { id: 'outdoor-jiangnan-tile', nameZh: '江南黛瓦灰砖', nameEn: 'Jiangnan Grey Roof Tile', category: '庭院户外', baseColor: '#3C4045', roughness: 0.72, metalness: 0.0, tileScaleMm: 500, sourceRef: 'ambientCG/RoofingTiles010', promptSnippet: 'traditional Neo-Jiangnan dark grey clay pitched roof tiles' }
]

export const OFFLINE_ASSET_PACKS: OfflineAssetPackSpec[] = [
  {
    id: 'pbr-core-cc0',
    title: 'CC0 建筑级 PBR 材质核心包（ambientCG / Poly Haven）',
    version: '1.0.0',
    license: 'CC0-1.0',
    sourceEcosystem: 'ambientCG + Poly Haven',
    estimatedSizeMb: 48,
    itemCount: 24,
    description: '包含 24 套 2K 建筑室内外高频 PBR 贴图（木饰面、奢石、微水泥、布艺、金属、庭院石材），支持 Three.js 与 Blender 同步渲染。'
  },
  {
    id: 'glb-furniture-living-dining',
    title: '客餐厅高精 GLB 家具扩展包',
    version: '1.0.0',
    license: 'CC0-1.0',
    sourceEcosystem: 'SweetHome3D-Packs + architect3d',
    estimatedSizeMb: 65,
    itemCount: 60,
    description: '精选意式模块化沙发、8 座大理石圆桌、餐椅、茶几、电视柜与环形吊灯轻量 GLB 模型。'
  },
  {
    id: 'glb-furniture-bed-bath-kitchen',
    title: '厨卫卧定制柜体 GLB 扩展包',
    version: '1.0.0',
    license: 'CC0-1.0',
    sourceEcosystem: 'SweetHome3D-Packs + MakeNest',
    estimatedSizeMb: 54,
    itemCount: 55,
    description: '覆盖 U/L 型标准 600mm 橱柜、通顶衣柜、悬浮台盆、长虹玻璃淋浴房、双人床与书桌组合。'
  },
  {
    id: 'glb-courtyard-landscape',
    title: '新江南庭院绿植与户外家具 GLB 包',
    version: '1.0.0',
    license: 'CC0-1.0',
    sourceEcosystem: 'Poly Haven + SweetHome3D',
    estimatedSizeMb: 42,
    itemCount: 35,
    description: '含鸡爪槭、竹林、八角遮阳伞、户外藤编躺椅、青石汀步与石钵水景，补齐别墅庭院 3D 建模。'
  }
]
