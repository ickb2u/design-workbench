export type RalColorGroup = '白与暖奶油' | '高级灰与炭黑' | '原木咖与陶土' | '森绿与静谧蓝' | '点缀与金属漆'
export interface RalColorSpec {
  code: string; nameZh: string; nameEn: string; group: RalColorGroup; hex: string; usage: string; promptSnippet: string
}

type RalRow = [string, string, string, RalColorGroup, string, string, string]
const RAL_ROWS: RalRow[] = [
  ['RAL 9010', '经典纯白', 'Pure White', '白与暖奶油', '#F1ECE1', '全屋顶面 / 现代极简墙面', 'matte eggshell RAL 9010 Pure White architectural mineral wall paint'],
  ['RAL 9016', '画廊亮白', 'Traffic White', '白与暖奶油', '#F4F4F0', '极简画廊白墙 / 无框门', 'crisp gallery-grade matte RAL 9016 Traffic White architectural plaster finish'],
  ['RAL 9001', '法式奶油白', 'Cream White', '白与暖奶油', '#EFE9DB', '奶油风墙面 / 法式石膏线条', 'warm matte RAL 9001 Cream White eggshell wall and molding finish'],
  ['RAL 9003', '信号净白', 'Signal White', '白与暖奶油', '#F2F3F0', '现代厨卫天花 / 极简隐形门', 'clean matte RAL 9003 Signal White architectural surface coating'],
  ['RAL 1013', '珍珠贝壳白', 'Oyster White', '白与暖奶油', '#E6DFCE', '日式原木 / 暖白定制柜门', 'soft matte RAL 1013 Oyster White handleless lacquer cabinetry and wall finish'],
  ['RAL 1015', '象牙杏奶油', 'Light Ivory', '白与暖奶油', '#E6D6B8', '奶油治愈风 / 温润护墙', 'warm matte RAL 1015 Light Ivory creamy velvet wall paint'],
  ['RAL 1014', '复古象牙米', 'Ivory', '白与暖奶油', '#DECBA8', '法式中古柜体 / 门套线条', 'satin-matte RAL 1014 Ivory vintage Parisian cabinetry lacquer'],
  ['RAL 9002', '微灰白', 'Grey White', '白与暖奶油', '#DDDCD3', '意式极简留白墙面', 'subtle neutral matte RAL 9002 Grey White architectural wall finish'],
  ['RAL 1001', '暖沙米色', 'Beige', '白与暖奶油', '#D0B995', '侘寂洞石搭配墙漆', 'organic matte RAL 1001 warm sand Beige mineral limewash wall'],
  ['RAL 1019', '大象灰米', 'Grey Beige', '白与暖奶油', '#A39682', '意式轻奢 / 侘寂主墙', 'refined matte RAL 1019 Grey Beige warm taupe architectural plaster'],
  ['RAL 7047', '云雾浅灰', 'Telegrey 4', '高级灰与炭黑', '#D0D0CE', '现代极简客厅主墙', 'clean matte RAL 7047 light mist grey interior architectural paint'],
  ['RAL 7035', '建筑浅灰', 'Light Grey', '高级灰与炭黑', '#C7CBC8', '商业展厅 / 铝板收口', 'matte RAL 7035 Light Grey architectural powder-coated wall and trim'],
  ['RAL 7044', '丝绸暖灰', 'Silk Grey', '高级灰与炭黑', '#BDBAB0', '意式轻奢衣柜 / 护墙板', 'skin-touch matte RAL 7044 Silk Warm Grey architectural lacquer panels'],
  ['RAL 7032', '卵石暖灰', 'Pebble Grey', '高级灰与炭黑', '#B4B0A1', '微水泥通刷 / 极简橱柜', 'matte RAL 7032 Pebble Warm Grey micro-cement and cabinet finish'],
  ['RAL 7030', '岩石中灰', 'Stone Grey', '高级灰与炭黑', '#908E85', '现代别墅立面 / 书房主墙', 'honed matte RAL 7030 Stone Grey architectural surface finish'],
  ['RAL 7036', '铂金雅灰', 'Platinum Grey', '高级灰与炭黑', '#979594', '极简金属框 / 现代玄关', 'matte RAL 7036 Platinum Grey fine-textured interior wall coating'],
  ['RAL 7037', '烟灰水泥', 'Dusty Grey', '高级灰与炭黑', '#7A7B7B', '清水混凝土风 / 商业咖啡厅', 'matte RAL 7037 Dusty Concrete Grey architectural finish'],
  ['RAL 7015', '页岩深灰', 'Slate Grey', '高级灰与炭黑', '#4F545B', '现代厨房橱柜 / 影音室', 'ultra-matte RAL 7015 Slate Grey anti-fingerprint lacquer cabinetry'],
  ['RAL 7016', '无烟煤炭灰', 'Anthracite Grey', '高级灰与炭黑', '#383E42', '极窄系统窗框 / 别墅外立面', 'matte powder-coated RAL 7016 Anthracite Dark Grey aluminum window frames and cladding'],
  ['RAL 7021', '黑灰曜石', 'Black Grey', '高级灰与炭黑', '#2E3235', '意式港风深色高柜 / 门头', 'deep matte RAL 7021 Black Grey architectural metal and lacquer cabinetry'],
  ['RAL 9004', '丝绒炭黑', 'Signal Black', '高级灰与炭黑', '#242527', '磁吸轨道 / 极简铁艺扶手', 'ultra-matte RAL 9004 Signal Black anodized aluminum architectural trim'],
  ['RAL 9005', '极夜哑光黑', 'Jet Black', '高级灰与炭黑', '#141517', '黑框移门 / 商业高级门头', 'deep matte RAL 9005 Jet Black minimalist steel framing and accent finish'],
  ['RAL 7006', '卡其暖褐', 'Beige Grey', '原木咖与陶土', '#766A5E', '意式大宅护墙 / 卧室床头', 'warm matte RAL 7006 Beige Grey mineral velvet architectural wall'],
  ['RAL 8024', '燕麦浅咖', 'Beige Brown', '原木咖与陶土', '#79553D', '中古风门套 / 皮革软包', 'warm matte RAL 8024 Beige Brown architectural timber and accent finish'],
  ['RAL 8025', '浅焙奶茶棕', 'Pale Brown', '原木咖与陶土', '#755C48', '侘寂卧室 / 咖啡馆吧台', 'soft matte RAL 8025 Pale Brown earthy limewash wall coating'],
  ['RAL 8003', '陶土赭棕', 'Clay Brown', '原木咖与陶土', '#7E4B26', '南法/西班牙风局部背景墙', 'matte hand-troweled RAL 8003 Clay Terracotta mineral accent wall'],
  ['RAL 8011', '胡桃实木棕', 'Nut Brown', '原木咖与陶土', '#5A3826', '中古胡桃木柜体 / 门扇', 'rich satin-matte RAL 8011 Nut Brown walnut-toned architectural joinery'],
  ['RAL 8014', '深咖棕褐', 'Sepia Brown', '原木咖与陶土', '#49392D', '意式港风深色木作收口', 'deep matte RAL 8014 Sepia Espresso Brown architectural wood trim'],
  ['RAL 8017', '黑巧醇棕', 'Chocolate Brown', '原木咖与陶土', '#442F29', '雪茄房 / 私人酒窖 / 棋牌室', 'luxurious matte RAL 8017 Chocolate Brown bespoke cabinetry and paneling'],
  ['RAL 8019', '烟熏灰褐', 'Grey Brown', '原木咖与陶土', '#3D3635', '海上原墅同款深灰棕门框', 'architectural matte RAL 8019 Smoked Grey-Brown metal and timber paneling'],
  ['RAL 8022', '焦炭深咖', 'Black Brown', '原木咖与陶土', '#211B1A', '高定入户防盗门 / 别墅外格栅', 'ultra-dark matte RAL 8022 Black Brown architectural entrance door finish'],
  ['RAL 3012', '赤陶脏粉', 'Beige Red', '原木咖与陶土', '#C68871', '法式/南法艺术壁龛与软装', 'muted matte RAL 3012 Terracotta Dusty Rose mineral plaster accent wall'],
  ['RAL 6021', '莫兰迪鼠尾草绿', 'Pale Green', '森绿与静谧蓝', '#899E83', '法式/儿童房/复古橱柜', 'muted matte RAL 6021 Pale Sage Green painted cabinet and wall molding'],
  ['RAL 6011', '木犀草复古绿', 'Reseda Green', '森绿与静谧蓝', '#6B7D5C', '复古咖啡馆 / 书房门板', 'satin-matte RAL 6011 Reseda Vintage Green architectural cabinetry'],
  ['RAL 6003', '橄榄灰绿', 'Olive Green', '森绿与静谧蓝', '#50563F', '侘寂 / 自然庭院门框', 'earthy matte RAL 6003 Olive Green architectural finish'],
  ['RAL 6009', '深森墨翠绿', 'Fir Green', '森绿与静谧蓝', '#26382E', '新江南 / 复古书房主背景', 'deep matte RAL 6009 Fir Forest Emerald architectural accent wall'],
  ['RAL 6004', '孔雀墨蓝绿', 'Blue Green', '森绿与静谧蓝', '#1B4346', '轻奢复古酒吧台 / 买手店', 'rich matte RAL 6004 Deep Teal Blue-Green luxury bar paneling'],
  ['RAL 5024', '雾霾莫兰迪蓝', 'Pastel Blue', '森绿与静谧蓝', '#688BA4', '法式卧室 / 儿童房拼色', 'soft matte RAL 5024 Pastel Dusty Blue mineral wall paint'],
  ['RAL 5014', '鸽羽灰蓝', 'Pigeon Blue', '森绿与静谧蓝', '#667B91', '北欧/美式轻奢护墙板', 'muted matte RAL 5014 Pigeon Slate Blue interior paneling'],
  ['RAL 5008', '暮色深灰蓝', 'Grey Blue', '森绿与静谧蓝', '#2C3843', '静谧影音室 / 男士衣帽间', 'deep matte RAL 5008 Grey Navy Blue velvet architectural wall finish'],
  ['RAL 5011', '钢蓝午夜', 'Steel Blue', '森绿与静谧蓝', '#1E2A3A', '高定门头 / 商业旗舰店', 'refined matte RAL 5011 Midnight Steel Blue storefront aluminum cladding'],
  ['RAL 5020', '深海静蓝', 'Ocean Blue', '森绿与静谧蓝', '#18424D', '精品餐厅 / 特色卫生间', 'deep matte RAL 5020 Ocean Blue architectural feature wall coating'],
  ['RAL 1036', '香槟珠光金', 'Pearl Gold', '点缀与金属漆', '#947B4F', '门头铝板 / 别墅金属线条', 'fine brushed satin RAL 1036 Pearl Champagne Gold anodized metal finish'],
  ['RAL 1035', '珍珠香槟银', 'Pearl Beige Metallic', '点缀与金属漆', '#8F877A', '高端系统窗 / 电梯门套', 'hairline brushed RAL 1035 Pearl Champagne-Silver architectural aluminum cladding'],
  ['RAL 9006', '阳极氧化铝银', 'White Aluminium', '点缀与金属漆', '#A5A8AA', '包豪斯家具 / 商业展台', 'satin anodized RAL 9006 White Aluminium architectural metal surface'],
  ['RAL 9007', '钛灰金属铝', 'Grey Aluminium', '点缀与金属漆', '#878581', '现代别墅屋檐 / 幕墙收口', 'brushed metallic RAL 9007 Grey Aluminium architectural facade cladding'],
  ['RAL 3005', '波尔多酒红', 'Wine Red', '点缀与金属漆', '#591F24', '中古法式单椅 / 门头点缀', 'deep matte RAL 3005 Bordeaux Wine Red luxury vintage accent lacquer'],
  ['RAL 1024', '暖芥末赭黄', 'Ochre Yellow', '点缀与金属漆', '#B88E46', '意式艺术单品 / 温暖点缀', 'muted matte RAL 1024 Warm Ochre architectural accent coating']
]

export const RAL_ARCHITECTURAL_COLORS: RalColorSpec[] = RAL_ROWS.map(
  ([code, nameZh, nameEn, group, hex, usage, promptSnippet]) => ({ code, nameZh, nameEn, group, hex, usage, promptSnippet })
)
