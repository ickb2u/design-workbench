/**
 * RAL 国际建筑标准色卡精选库（48 种家装/商装高频乳胶漆、烤漆门板、铝板门头标准色号）
 * 严格对应 RAL Classic 工业标准色号与建筑哑光/蛋壳光表现提示词
 */

export type RalColorGroup = '白与暖奶油' | '高级灰与炭黑' | '原木咖与陶土' | '森绿与静谧蓝' | '点缀与金属漆'

export interface RalColorSpec {
  code: string
  nameZh: string
  nameEn: string
  group: RalColorGroup
  hex: string
  usage: string
  promptSnippet: string
}

export const RAL_ARCHITECTURAL_COLORS: RalColorSpec[] = [
  // 白与暖奶油 (10)
  { code: 'RAL 9010', nameZh: '经典纯白', nameEn: 'Pure White', group: '白与暖奶油', hex: '#F1ECE1', usage: '全屋顶面 / 现代极简墙面', promptSnippet: 'matte eggshell RAL 9010 Pure White architectural mineral wall paint' },
  { code: 'RAL 9016', nameZh: '画廊亮白', nameEn: 'Traffic White', group: '白与暖奶油', hex: '#F4F4F0', usage: '极简画廊白墙 / 无框门', promptSnippet: 'crisp gallery-grade matte RAL 9016 Traffic White architectural plaster finish' },
  { code: 'RAL 9001', nameZh: '法式奶油白', nameEn: 'Cream White', group: '白与暖奶油', hex: '#EFE9DB', usage: '奶油风墙面 / 法式石膏线条', promptSnippet: 'warm matte RAL 9001 Cream White eggshell wall and molding finish' },
  { code: 'RAL 9003', nameZh: '信号净白', nameEn: 'Signal White', group: '白与暖奶油', hex: '#F2F3F0', usage: '现代厨卫天花 / 极简隐形门', promptSnippet: 'clean matte RAL 9003 Signal White architectural surface coating' },
  { code: 'RAL 1013', nameZh: '珍珠贝壳白', nameEn: 'Oyster White', group: '白与暖奶油', hex: '#E6DFCE', usage: '日式原木 / 暖白定制柜门', promptSnippet: 'soft matte RAL 1013 Oyster White handleless lacquer cabinetry and wall finish' },
  { code: 'RAL 1015', nameZh: '象牙杏奶油', nameEn: 'Light Ivory', group: '白与暖奶油', hex: '#E6D6B8', usage: '奶油治愈风 / 温润护墙', promptSnippet: 'warm matte RAL 1015 Light Ivory creamy velvet wall paint' },
  { code: 'RAL 1014', nameZh: '复古象牙米', nameEn: 'Ivory', group: '白与暖奶油', hex: '#DECBA8', usage: '法式中古柜体 / 门套线条', promptSnippet: 'satin-matte RAL 1014 Ivory vintage Parisian cabinetry lacquer' },
  { code: 'RAL 9002', nameZh: '微灰白', nameEn: 'Grey White', group: '白与暖奶油', hex: '#DDDCD3', usage: '意式极简留白墙面', promptSnippet: 'subtle neutral matte RAL 9002 Grey White architectural wall finish' },
  { code: 'RAL 1001', nameZh: '暖沙米色', nameEn: 'Beige', group: '白与暖奶油', hex: '#D0B995', usage: '侘寂洞石搭配墙漆', promptSnippet: 'organic matte RAL 1001 warm sand Beige mineral limewash wall' },
  { code: 'RAL 1019', nameZh: '大象灰米', nameEn: 'Grey Beige', group: '白与暖奶油', hex: '#A39682', usage: '意式轻奢 / 侘寂主墙', promptSnippet: 'refined matte RAL 1019 Grey Beige warm taupe architectural plaster' },

  // 高级灰与炭黑 (12)
  { code: 'RAL 7047', nameZh: '云雾浅灰', nameEn: 'Telegrey 4', group: '高级灰与炭黑', hex: '#D0D0CE', usage: '现代极简客厅主墙', promptSnippet: 'clean matte RAL 7047 light mist grey interior architectural paint' },
  { code: 'RAL 7035', nameZh: '建筑浅灰', nameEn: 'Light Grey', group: '高级灰与炭黑', hex: '#C7CBC8', usage: '商业展厅 / 铝板收口', promptSnippet: 'matte RAL 7035 Light Grey architectural powder-coated wall and trim' },
  { code: 'RAL 7044', nameZh: '丝绸暖灰', nameEn: 'Silk Grey', group: '高级灰与炭黑', hex: '#BDBAB0', usage: '意式轻奢衣柜 / 护墙板', promptSnippet: 'skin-touch matte RAL 7044 Silk Warm Grey architectural lacquer panels' },
  { code: 'RAL 7032', nameZh: '卵石暖灰', nameEn: 'Pebble Grey', group: '高级灰与炭黑', hex: '#B4B0A1', usage: '微水泥通刷 / 极简橱柜', promptSnippet: 'matte RAL 7032 Pebble Warm Grey micro-cement and cabinet finish' },
  { code: 'RAL 7030', nameZh: '岩石中灰', nameEn: 'Stone Grey', group: '高级灰与炭黑', hex: '#908E85', usage: '现代别墅立面 / 书房主墙', promptSnippet: 'honed matte RAL 7030 Stone Grey architectural surface finish' },
  { code: 'RAL 7036', nameZh: '铂金雅灰', nameEn: 'Platinum Grey', group: '高级灰与炭黑', hex: '#979594', usage: '极简金属框 / 现代玄关', promptSnippet: 'matte RAL 7036 Platinum Grey fine-textured interior wall coating' },
  { code: 'RAL 7037', nameZh: '烟灰水泥', nameEn: 'Dusty Grey', group: '高级灰与炭黑', hex: '#7A7B7B', usage: '清水混凝土风 / 商业咖啡厅', promptSnippet: 'matte RAL 7037 Dusty Concrete Grey architectural finish' },
  { code: 'RAL 7015', nameZh: '页岩深灰', nameEn: 'Slate Grey', group: '高级灰与炭黑', hex: '#4F545B', usage: '现代厨房橱柜 / 影音室', promptSnippet: 'ultra-matte RAL 7015 Slate Grey anti-fingerprint lacquer cabinetry' },
  { code: 'RAL 7016', nameZh: '无烟煤炭灰', nameEn: 'Anthracite Grey', group: '高级灰与炭黑', hex: '#383E42', usage: '极窄系统窗框 / 别墅外立面', promptSnippet: 'matte powder-coated RAL 7016 Anthracite Dark Grey aluminum window frames and cladding' },
  { code: 'RAL 7021', nameZh: '黑灰曜石', nameEn: 'Black Grey', group: '高级灰与炭黑', hex: '#2E3235', usage: '意式港风深色高柜 / 门头', promptSnippet: 'deep matte RAL 7021 Black Grey architectural metal and lacquer cabinetry' },
  { code: 'RAL 9004', nameZh: '丝绒炭黑', nameEn: 'Signal Black', group: '高级灰与炭黑', hex: '#242527', usage: '磁吸轨道 / 极简铁艺扶手', promptSnippet: 'ultra-matte RAL 9004 Signal Black anodized aluminum architectural trim' },
  { code: 'RAL 9005', nameZh: '极夜哑光黑', nameEn: 'Jet Black', group: '高级灰与炭黑', hex: '#141517', usage: '黑框移门 / 商业高级门头', promptSnippet: 'deep matte RAL 9005 Jet Black minimalist steel framing and accent finish' },

  // 原木咖与陶土 (10)
  { code: 'RAL 7006', nameZh: '卡其暖褐', nameEn: 'Beige Grey', group: '原木咖与陶土', hex: '#766A5E', usage: '意式大宅护墙 / 卧室床头', promptSnippet: 'warm matte RAL 7006 Beige Grey mineral velvet architectural wall' },
  { code: 'RAL 8024', nameZh: '燕麦浅咖', nameEn: 'Beige Brown', group: '原木咖与陶土', hex: '#79553D', usage: '中古风门套 / 皮革软包', promptSnippet: 'warm matte RAL 8024 Beige Brown architectural timber and accent finish' },
  { code: 'RAL 8025', nameZh: '浅焙奶茶棕', nameEn: 'Pale Brown', group: '原木咖与陶土', hex: '#755C48', usage: '侘寂卧室 / 咖啡馆吧台', promptSnippet: 'soft matte RAL 8025 Pale Brown earthy limewash wall coating' },
  { code: 'RAL 8003', nameZh: '陶土赭棕', nameEn: 'Clay Brown', group: '原木咖与陶土', hex: '#7E4B26', usage: '南法/西班牙风局部背景墙', promptSnippet: 'matte hand-troweled RAL 8003 Clay Terracotta mineral accent wall' },
  { code: 'RAL 8011', nameZh: '胡桃实木棕', nameEn: 'Nut Brown', group: '原木咖与陶土', hex: '#5A3826', usage: '中古胡桃木柜体 / 门扇', promptSnippet: 'rich satin-matte RAL 8011 Nut Brown walnut-toned architectural joinery' },
  { code: 'RAL 8014', nameZh: '深咖棕褐', nameEn: 'Sepia Brown', group: '原木咖与陶土', hex: '#49392D', usage: '意式港风深色木作收口', promptSnippet: 'deep matte RAL 8014 Sepia Espresso Brown architectural wood trim' },
  { code: 'RAL 8017', nameZh: '黑巧醇棕', nameEn: 'Chocolate Brown', group: '原木咖与陶土', hex: '#442F29', usage: '雪茄房 / 私人酒窖 / 棋牌室', promptSnippet: 'luxurious matte RAL 8017 Chocolate Brown bespoke cabinetry and paneling' },
  { code: 'RAL 8019', nameZh: '烟熏灰褐', nameEn: 'Grey Brown', group: '原木咖与陶土', hex: '#3D3635', usage: '海上原墅同款深灰棕门框', promptSnippet: 'architectural matte RAL 8019 Smoked Grey-Brown metal and timber paneling' },
  { code: 'RAL 8022', nameZh: '焦炭深咖', nameEn: 'Black Brown', group: '原木咖与陶土', hex: '#211B1A', usage: '高定入户防盗门 / 别墅外格栅', promptSnippet: 'ultra-dark matte RAL 8022 Black Brown architectural entrance door finish' },
  { code: 'RAL 3012', nameZh: '赤陶脏粉', nameEn: 'Beige Red', group: '原木咖与陶土', hex: '#C68871', usage: '法式/南法艺术壁龛与软装', promptSnippet: 'muted matte RAL 3012 Terracotta Dusty Rose mineral plaster accent wall' },

  // 森绿与静谧蓝 (10)
  { code: 'RAL 6021', nameZh: '莫兰迪鼠尾草绿', nameEn: 'Pale Green', group: '森绿与静谧蓝', hex: '#899E83', usage: '法式/儿童房/复古橱柜', promptSnippet: 'muted matte RAL 6021 Pale Sage Green painted cabinet and wall molding' },
  { code: 'RAL 6011', nameZh: '木犀草复古绿', nameEn: 'Reseda Green', group: '森绿与静谧蓝', hex: '#6B7D5C', usage: '复古咖啡馆 / 书房门板', promptSnippet: 'satin-matte RAL 6011 Reseda Vintage Green architectural cabinetry' },
  { code: 'RAL 6003', nameZh: '橄榄灰绿', nameEn: 'Olive Green', group: '森绿与静谧蓝', hex: '#50563F', usage: '侘寂 / 自然庭院门框', promptSnippet: 'earthy matte RAL 6003 Olive Green architectural finish' },
  { code: 'RAL 6009', nameZh: '深森墨翠绿', nameEn: 'Fir Green', group: '森绿与静谧蓝', hex: '#26382E', usage: '新江南 / 复古书房主背景', promptSnippet: 'deep matte RAL 6009 Fir Forest Emerald architectural accent wall' },
  { code: 'RAL 6004', nameZh: '孔雀墨蓝绿', nameEn: 'Blue Green', group: '森绿与静谧蓝', hex: '#1B4346', usage: '轻奢复古酒吧台 / 买手店', promptSnippet: 'rich matte RAL 6004 Deep Teal Blue-Green luxury bar paneling' },
  { code: 'RAL 5024', nameZh: '雾霾莫兰迪蓝', nameEn: 'Pastel Blue', group: '森绿与静谧蓝', hex: '#688BA4', usage: '法式卧室 / 儿童房拼色', promptSnippet: 'soft matte RAL 5024 Pastel Dusty Blue mineral wall paint' },
  { code: 'RAL 5014', nameZh: '鸽羽灰蓝', nameEn: 'Pigeon Blue', group: '森绿与静谧蓝', hex: '#667B91', usage: '北欧/美式轻奢护墙板', promptSnippet: 'muted matte RAL 5014 Pigeon Slate Blue interior paneling' },
  { code: 'RAL 5008', nameZh: '暮色深灰蓝', nameEn: 'Grey Blue', group: '森绿与静谧蓝', hex: '#2C3843', usage: '静谧影音室 / 男士衣帽间', promptSnippet: 'deep matte RAL 5008 Grey Navy Blue velvet architectural wall finish' },
  { code: 'RAL 5011', nameZh: '钢蓝午夜', nameEn: 'Steel Blue', group: '森绿与静谧蓝', hex: '#1E2A3A', usage: '高定门头 / 商业旗舰店', promptSnippet: 'refined matte RAL 5011 Midnight Steel Blue storefront aluminum cladding' },
  { code: 'RAL 5020', nameZh: '深海静蓝', nameEn: 'Ocean Blue', group: '森绿与静谧蓝', hex: '#18424D', usage: '精品餐厅 / 特色卫生间', promptSnippet: 'deep matte RAL 5020 Ocean Blue architectural feature wall coating' },

  // 点缀与金属漆 (6)
  { code: 'RAL 1036', nameZh: '香槟珠光金', nameEn: 'Pearl Gold', group: '点缀与金属漆', hex: '#947B4F', usage: '门头铝板 / 别墅金属线条', promptSnippet: 'fine brushed satin RAL 1036 Pearl Champagne Gold anodized metal finish' },
  { code: 'RAL 1035', nameZh: '珍珠香槟银', nameEn: 'Pearl Beige Metallic', group: '点缀与金属漆', hex: '#8F877A', usage: '高端系统窗 / 电梯门套', promptSnippet: 'hairline brushed RAL 1035 Pearl Champagne-Silver architectural aluminum cladding' },
  { code: 'RAL 9006', nameZh: '阳极氧化铝银', nameEn: 'White Aluminium', group: '点缀与金属漆', hex: '#A5A8AA', usage: '包豪斯家具 / 商业展台', promptSnippet: 'satin anodized RAL 9006 White Aluminium architectural metal surface' },
  { code: 'RAL 9007', nameZh: '钛灰金属铝', nameEn: 'Grey Aluminium', group: '点缀与金属漆', hex: '#878581', usage: '现代别墅屋檐 / 幕墙收口', promptSnippet: 'brushed metallic RAL 9007 Grey Aluminium architectural facade cladding' },
  { code: 'RAL 3005', nameZh: '波尔多酒红', nameEn: 'Wine Red', group: '点缀与金属漆', hex: '#591F24', usage: '中古法式单椅 / 门头点缀', promptSnippet: 'deep matte RAL 3005 Bordeaux Wine Red luxury vintage accent lacquer' },
  { code: 'RAL 1024', nameZh: '暖芥末赭黄', nameEn: 'Ochre Yellow', group: '点缀与金属漆', hex: '#B88E46', usage: '意式艺术单品 / 温暖点缀', promptSnippet: 'muted matte RAL 1024 Warm Ochre architectural accent coating' }
]
