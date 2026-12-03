# 造境工作台 · Design Workbench `v0.3.0`

[![CI](https://github.com/ickb2u/design-workbench/actions/workflows/ci.yml/badge.svg)](https://github.com/ickb2u/design-workbench/actions/workflows/ci.yml)
![Version](https://img.shields.io/badge/version-0.3.0-d4b483)
![Electron](https://img.shields.io/badge/Electron-33-47848f)
![TypeScript](https://img.shields.io/badge/TypeScript-5.7-3178c6)
![License](https://img.shields.io/badge/license-MIT-6ee7b7)

面向室内设计、建筑与景观设计师的 **AI 全链路桌面端空间设计工作台**（macOS + Windows Electron 客户端）。融合 **Code 模式智能体** 与 **无限节点画布** 双引擎，打通 **「自然语言/户型底图 → 毫米级 3D 轻建模 & GPU 路径追踪 → AI 并发渲染 & 局部画笔/魔棒精修 → 首尾帧漫游视频 → 可编辑 PPTX / 真公式 Excel 报价 BOM / 720° VR 看房 / 国标多图层 CAD 施工图」** 全案商业交付闭环。

---

## 核心旗舰能力（v0.3.0）

### 1. 双引擎协同工作流 & 1-Click 样板别墅开箱引导
- **Code 模式智能体**：场景快捷卡片、Skills 技能路由、多视角一致性自检报告、并发效果图墙、一键同步至无限画布。
- **无限节点画布（`@xyflow/react`）**：右键径向圆环菜单、7 大空间设计专用节点（图片输入与红字标注、AI 绘图并发渲染、3D 预览轻建模、球形重打光、AI 摄像机视角、分镜板与剪映草稿、平面转立面 5 步集成 Skill），项目目录资产全局共享。
- **一键加载样板别墅（`workspace:loadSampleVillaProject`）**：内置 6 张标杆别墅实景效果图（入户玄关轴线、客厅 LDK 横厅、餐厅黑白根圆桌、中西双厨岛台、顶层静奢主卧、暮色下沉庭院），支持零素材开箱即刻体验全套交付与精修流程，重复点击自动去重。

### 2. 五大商业级交付、3D、局部精修与视频引擎
1. **原生可编辑提案 PPTX 引擎（`pptxgenjs`）**
   - 内置 **Obsidian（黑金暗调）** 与 **Ivory（宣纸日间）** 双主题，封面、全屋风格圣经 & CMF 色板、逐空间大图页与三档初装预算页全部可直接在 PowerPoint / Keynote / WPS 中二次编辑。
   - 自动解析图像自然分辨率并按原始纵横比精确居中排版（横图/竖图零拉伸畸变），异常面积自动归一化防 `NaN`/`Infinity`。
2. **真公式四表造价 & 12 区 BOM 水电清单引擎（`exceljs`）**
   - 一键输出 4 工作表 `.xlsx`（`三档造价总览` / `核心主材估算明细` / `12区家具BOM清单` / `全屋水电点位表`）。
   - 修改 Sheet 1 `B4` 套内面积单元格，内置 `=SUM(...)`、`=IF($B$4>0,...)` 及跨表引用 `'三档造价总览'!$B$4` 公式自动实时重算全屋三档总造价与分项工程量；同步遵循 600mm 橱衣柜 / 400mm 餐边柜定制模数核查。
3. **零外链离线 720° VR 看房展厅（单文件 HTML）**
   - 自动识别 2:1 真全景图（360°×180° WebGL 球面环视）与 16:9 建筑效果图（沉浸式弧幕投影），内置右下角户型雷达热点跳转、自动巡航、滚轮缩放与移动端触控。
   - WebGL 不可用时自动优雅降级为 **2D 平移/缩放兼容环视舞台**，全链路纯 DOM 构造杜绝 `.innerHTML` XSS 风险。
4. **多区分色局部重绘工作室（`A 红 / B 蓝 / C 绿` 三区联动 + 迭代版本树）**
   - 支持滚轮缩放与画布平移的画笔 / 魔棒精细选区重绘，**`v0.3.0` 新增三区分色联动指令（`A 红 / B 蓝 / C 绿` 同时独立替换吊灯、地板、背景墙并自动剔除蒙版角标）** 与 **迭代版本历史树（`v0 → v1 → v2` 版本对比与分支精修）**；内置 **48 款 CMF 材质库**、**28 款灯具与家具款式**、全屋风格圣经锁定，以及交互式卷帘前后对比灯箱。
5. **GPU 路径追踪 3D 工作室（真实 PBR 建筑表面库 + 多楼层管理）& 首尾帧漫游视频引擎**
   - 基于 `three` + `three-gpu-pathtracer`（原生 `WebGLPathTracer`）+ `three-mesh-bvh` 的实时交互路径追踪，**`v0.3.0` 新增真实 PBR 建筑表面材质库（18 套高精 512×512 程序化 PBR 材质 + 实时直连 `ambientCG` / `Poly Haven` 贴图一键赋予墙面/地面/家具）** 与 **多楼层管理器（`1F / 2F / 3F / B1 / B2` 标高追踪与楼层平面一键复制）**；配套 60 项离线程序化家装模型、贴墙吸附、自然语言一键生成闭合毫米户型（`FloorplanSceneIR`）与 Blender / GLB / SketchUp 导出。
   - 内置 **Google Flow (gflow)** 与 **小云雀 Seedance** 首尾帧漫游视频渲染引擎、实景生长动效、画中画平面雷达小地图与无接缝循环展示厅 BGM 合成，以及本地剪映草稿（`pyJianYingDraft`）导出。

### 3. 云端 CC0 开源素材中心 & 18 场景视觉灵感库
- **实时 CC0 开源素材检索**：直连 **ambientCG** 与 **Poly Haven** 开源 PBR 纹理 / 3D 模型 / HDRI 库，内置建筑家装中→英专业词典自动转译、本地缓存淘汰与 FFmpeg WebP→PNG 兼容转码。
- **RAL 建筑标准色卡 & 18 套精选成片灵感库**：按空间分类浏览一键做同款，支持将任意项目成片收藏沉淀为团队自定义灵感库。

### 4. 离线国标多图层 CAD 施工图引擎（DraftSeal）
- 集成开源 MIT 协议的 **DraftSeal** 离线 Python 施工图引擎，将 `FloorplanSceneIR` 毫米单一真相源一键编译为 **平面布置图、拆改图、水电点位图、吊顶灯位图** 多图层 `DXF`、高清预览图与保存后自动重读质检报告。

### 5. 四套精工设计主题皮肤
| 皮肤标识 | 中文名称 | 视觉定位 |
| :--- | :--- | :--- |
| `obsidian-brass`（默认） | 曜石暖金 | 深邃暗室画廊 × 暖黄铜高光，聚焦渲染图色彩准确度 |
| `emerald-gallery` | 松江墨翠 | 东方静谧墨绿 × 典雅鎏金边框，沉浸式大宅提案氛围 |
| `graphite-cyan` | 工业冷灰 | Pro Display 冷灰石墨 × 冰蓝高亮，工程与 CAD 校图首选 |
| `ivory-studio` | 极简宣纸 | Sonoma 日间暖白纸感 × 琥珀焦糖点缀，明亮办公与客户汇报 |

### 6. 企业级安全与工程质量硬化
- **SSRF 全向量防线**：严格拦截 IPv4/IPv6 环回、RFC1918 私网、IPv4-mapped IPv6（`[::ffff:127.0.0.1]`）、NAT64/6to4、云元数据地址（`169.254.169.254`）、非 HTTPS 协议及非 443 端口，并对重定向每一跳逐级校验。
- **Magic Bytes 真实文件头校验**：绝不轻信扩展名或 `Content-Type`，拒绝纯文本/HTML 伪装成图片嵌入 HTML/PPTX/灵感库。
- **全局非阻塞 Toast 通知**：统一操作反馈与异常提示，不打断设计师创作心流。

---

## 工程架构

```text
design-workbench/
├── src/
│   ├── main/                 # Electron 主进程（WorkspaceManager、ModelGateway、IPC 注册）
│   │   ├── assets/           # ambientCG / Poly Haven CC0 素材检索、缓存与灵感库
│   │   ├── blender/          # Headless Blender 导出与任务管理
│   │   ├── cad/              # DraftSeal CAD 桥接、Excel 四表报价、12 区 BOM/MEP 生成
│   │   ├── comfyui/          # ComfyUI 本地网关探测
│   │   ├── inpaint/          # 局部重绘引擎
│   │   ├── presentation/     # 原生 PPTX、离线 HTML 提案与 720° VR 看房构建器
│   │   ├── security/         # 公网 HTTPS 图片安全拉取、SSRF 防护、Magic Bytes 与 FFmpeg 转码
│   │   └── video/            # Seedance / Google Flow 首尾帧渲染、漫游合成与剪映草稿导出
│   ├── preload/              # contextBridge 类型安全 IPC 桥接层
│   ├── renderer/             # React 18 + Tailwind + Zustand 前端工作台、无限画布与 3D 工作室
│   └── shared/               # bridgeApi 契约、FloorplanSceneIR 毫米几何、DXF/NL 场景解析与目录
├── resources/
│   ├── audio/                # 内置展厅背景音乐
│   └── inspiration/          # 内置 18 套标杆别墅成片与 1-Click 样板资产
├── scripts/
│   └── qa-regression.mjs     # 零网络自动化后端 QA 回归测试套件（npm test）
└── .github/workflows/ci.yml  # GitHub Actions 持续集成（typecheck + test + build）
```

---

## 快速开始

### 环境准备与本地开发

```bash
# 1. 安装依赖（Node.js >= 20，推荐 Node 22）
npm install

# 若本机 npm 启用了 allowScripts，首次启动桌面端前放行 Electron 二进制安装：
ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/ node node_modules/electron/install.js

# 2. 启动桌面端热重载开发模式
npm run dev
```

### 常用工程命令

```bash
# 运行永久自动化 QA 回归测试套件（零网络依赖，覆盖安全/导出/翻译/场景契约/多区重绘 9 大模块）
npm test

# 全仓 TypeScript 严格类型检查
npm run typecheck

# 生产构建（main + preload + renderer）
npm run build

# 打包桌面端安装包
npm run pack:mac      # macOS DMG / ZIP
npm run pack:win      # Windows NSIS 安装器
npm run pack:all      # 双平台同时打包
```

### 可选：离线国标 CAD 施工图引擎（DraftSeal）

首次使用本地多图层 DXF 施工图导出前，将 DraftSeal 克隆至 `vendor/draftseal`（已列入 `.gitignore`）并同步 Python 环境：

```bash
git clone https://github.com/luomufanye-cloud/draftseal.git vendor/draftseal
uv --directory vendor/draftseal sync

# 验证本地 DraftSeal 引擎探测与施工图实机导出
node scripts/verify-draftseal.mjs
```

---

## 自动化 QA 回归测试与 CI

本仓库内置零网络依赖的自动化后端回归测试套件 [`scripts/qa-regression.mjs`](scripts/qa-regression.mjs)（`npm test`），并在 [`.github/workflows/ci.yml`](.github/workflows/ci.yml) 中配置了每次 `push` / `pull_request` 到 `main` 的全自动流水线（`ELECTRON_SKIP_BINARY_DOWNLOAD=1 npm ci` → `npm run typecheck` → `npm run test` → `npm run build`）：

- **SSRF & 文件头安全回归**：验证 18 个高危 SSRF 向量（含 `[::ffff:127.0.0.1]`、`::1`、`169.254.169.254`、`10.0.0.1`、`http://`、`:8443`）、PNG/JPEG/WebP/SVG vs `.txt` Magic Bytes 识别，以及本机存在 `ffmpeg` 时的实时 WebP→PNG 无损转码。
- **商业交付物契约回归**：验证 PPTX 双主题/横竖图原始纵横比/异常面积归一化/中文标题零 `undefined`；验证 Excel 四表结构、`=SUM`/`=IF` 与跨表公式联动且零 `_bom_cache` 残留；验证 HTML 提案协议图内联与 `.txt` 拦截；验证 720° VR 全景零 `.innerHTML`、完整字符转义、热点坐标钳位及 Node VM 无 WebGL 2D 降级零异常执行。
- **核心引擎回归**：验证 BOM 空间归类优先级、中文开源素材检索 5 次重复翻译幂等性、`WorkspaceManager` 参数化场景保存 / Patch 提交与位图资产 ID 冲突拦截，以及 `inpaintEngine` 多区分色（`A 红 / B 蓝 / C 绿`）局部重绘指令编排、空白区过滤与单区向后兼容。

---

## 开源致谢（MIT / CC0）

本项目在尊重开源协议的前提下，集成与借鉴了以下优秀开源项目与公共素材库：

- [**draftseal**](https://github.com/luomufanye-cloud/draftseal)（MIT License）—— 离线国标多图层 CAD/DXF 施工图绘制与图面 QA 质检引擎。
- [**floorplan-3d**](https://github.com/wy51ai/floorplan-3d)（MIT License）—— 3D 轻建模工作室内置 60 项离线程序化家装/家电素材、贴墙吸附与日照/夜景参数体系参考。
- [**pptxgenjs**](https://github.com/gitbrent/PptxGenJS)（MIT License）—— 零外部依赖原生可编辑 PowerPoint (`.pptx`) 全案提案生成引擎。
- [**exceljs**](https://github.com/exceljs/exceljs)（MIT License）—— 真公式四表造价预算与 12 区家具 BOM / 水电点位 Excel (`.xlsx`) 构建引擎。
- [**three-gpu-pathtracer**](https://github.com/gkjohnson/three-gpu-pathtracer)（MIT License）—— 浏览器/桌面端实时 GPU 路径追踪物理光照渲染器。
- [**three-mesh-bvh**](https://github.com/gkjohnson/three-mesh-bvh)（MIT License）—— 高性能 BVH 加速结构，支撑 3D 空间射线拾取与路径追踪加速。
- [**ambientCG**](https://ambientcg.com/)（CC0 Public Domain）—— 高精度免费商用 PBR 建筑与室内材质贴图库。
- [**Poly Haven**](https://polyhaven.com/)（CC0 Public Domain）—— 高质量免费商用 HDRI 环境贴图、PBR 纹理与室内 3D 家具/灯具模型库。

---

## License

MIT License
