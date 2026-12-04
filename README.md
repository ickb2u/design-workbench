# 造境工作台 · Design Workbench `v0.6.0`

[![CI](https://github.com/ickb2u/design-workbench/actions/workflows/ci.yml/badge.svg)](https://github.com/ickb2u/design-workbench/actions/workflows/ci.yml)
![Version](https://img.shields.io/badge/version-0.6.0-d4b483)
![Electron](https://img.shields.io/badge/Electron-33-47848f)
![TypeScript](https://img.shields.io/badge/TypeScript-5.7-3178c6)
![TLA+](https://img.shields.io/badge/TLA%2B-11%20Invariants%20Verified-6ee7b7)
![License](https://img.shields.io/badge/license-MIT-6ee7b7)

面向室内设计、建筑与景观设计师的 **AI 全链路桌面端空间设计工作台**（macOS + Windows Electron 客户端）。融合 **全流程设计师 SOP 四阶段工作台**、**v0.6.0 设计师日常签单与交付效率套件**、**Code 模式智能体** 与 **无限节点画布** 引擎，打通 **「白标品牌配置 & 微信互动问卷 → 现场量房梁位钉板 & 红线锁 → A/B/C 三案取舍、1080P 物料情绪板 & 预算实时减配试算 → 毫米级 3D 轻建模 & 全屋 9 空间列队出图、CAD 彩平着色 & 局部多区精修 → 业主手机审图点位批注闭环 → 房主情景漫游视频 → 五段式商业 PPTX / 6 表互校 Excel 报价与防替换五金 / 720° VR 看房 / A4 可打印 SOP 交底手册 / 国标多图层 CAD 施工图」** 全案商业交付闭环。

---

## 核心旗舰能力（v0.6.0）

### ✨ 设计师日常签单与交付效率套件（`v0.6.0` Studio Toolkit 全新上线）
- **白标工作室品牌配置（White-Label Brand Profile）**：一次配置工作室名称、Slogan、主案设计师、联系电话、微信号、Logo 与二维码，全自动写入五段式提案 PPTX、六表互校 Excel、720° VR 看房、A4 SOP 手册、微信手机互动问卷与审图批注包，零水印专业交付。
- **1080P 空间物料情绪板（CMF Moodboard Studio）**：可视化编排项目色板、核心主材贴图、灯具/软装意向与灯光策略，一键导出 1920×1080 高清 PNG 情绪板并直存项目资产，支持从 SOP 阶段二一键直达。
- **微信手机互动问卷 & 业主审图点位批注闭环（零外链离线 HTML）**：
  - **阶段一手机问卷**：一键导出带工作室 Logo 与二维码的离线手机端互动问卷（`.html`），业主微信打开点选风格/色系/红线/厨电后一键复制 `[DW_INTAKE_V1]` 结构化回执，粘贴回阶段一 100% 无损解析入库。
  - **业主审图批注包**：一键导出离线手机审图包，业主直接在效果图上点选满意/需修改并钉点批注，发回 `[DW_REVIEW_V1]` 回执自动钳位坐标并回灌工作台审图修改清单。
- **阶段一 · 现场量房照片与梁位/管井钉板（Site Survey Pinboard）**：在户型平面图上交互式落点标注强弱电箱、给排水立管、梁底标高（`< 2400mm` 自动标红矮梁预警）、承重墙与压缩现场实拍图，一键将最低梁高与强弱电约束同步写入《设计任务书》，并随 A4 SOP 手册 1.5 节打印归档。
- **阶段二 · 预算超支实时减配试算器（Budget Trade-Off Simulator）**：按面积与任务书自动生成 12 项高性价比减配杠杆（地面 / 木作定制 / 五金卫浴 / 暖通设备 / 智能灯光 / 软装石材），实时对照业主心理红线目标试算并支持自定义增减项，勾选结果自动联动写入 **六表 Excel Sheet 1（含实时 `SUM` 调整公式）** 与 **五段式提案 PPTX 减配对照页**。
- **阶段三 · 全屋 9 空间一键列队出图矩阵（Whole-House Batch Render Matrix）**：基于《设计任务书》红线（封闭中厨、主卧无电视、镜前灯带等）与风格圣经自动生成入户、客厅、餐厅、中厨、主卧、衣帽间、书房、主卫、阳台 9 空间定制分镜提示词，支持逐镜编辑、单空间派发或一键打包发给 Code 智能体批量渲染。

### 0. 全流程室内设计师 SOP 四阶段工作台 & TLA+ 形式化并发验证（`v0.5.0` 硬化）
- **阶段一 · 需求定向 & 客户问卷一键解析**：支持粘贴文本、Markdown 表格或直接上传 `.docx`（`mammoth` 本地离线解析）客户需求问卷，自动提取九维度《设计任务书》、风格色系与灯光策略、绝对底线红线（如严禁开放式厨房、卧室严禁电视、镜前忌顶射灯等）、刚需功能、专项设备清单与缺失风险项追问话术。
- **全局红线强约束（Global Redline Lock）**：一键开启后自动将《设计任务书》与业主底线红线注入 **Code 智能体** 与 **局部重绘工作室** 的每次出图提示词，杜绝 AI 越线发挥。
- **阶段二 · A/B/C 三案概念对比与冻结**：自动围绕需求痛点生成「基准均衡 / 极致收纳大酒柜衣帽间 / 双暗卫扩容钢琴书房」3 套取舍清晰的对比方案，支持 CAD 基准图关联与阶段签字门控冻结。
- **阶段三 · 9 项施工图深化打卡 & AI 彩平/水电/立面着色**：完整追踪原始结构、拆改、平面、地面、天花、水电、立面、大样、材料与单列五金表 9 项施工图清单，支持在线线稿保留度可控的 AI 彩平/水电/立面着色辅助。
- **阶段四 · 变更签证台账 & A4 随图交付手册**：自动编号 `CO-01/CO-02...` 签证记录（累计 `≥ 3` 项自动触发需求遗漏复盘预警）、交付前 6 项自查单、漫游工作室入户情景对话脚本与业主数字人书面授权强约束，以及零 CDN 可离线 A4 打印的《设计任务书 + 开工交底 + 6 项自查单》全案手册。

### 1. 双引擎协同工作流 & 1-Click 样板别墅开箱引导
- **Code 模式智能体**：场景快捷卡片、Skills 技能路由、全局业主红线自动注入、多视角一致性自检报告、并发效果图墙、一键同步至无限画布。
- **无限节点画布（`@xyflow/react`）**：右键径向圆环菜单、7 大空间设计专用节点（图片输入与红字标注、AI 绘图并发渲染、3D 预览轻建模、球形重打光、AI 摄像机视角、分镜板与剪映草稿、平面转立面 5 步集成 Skill），项目目录资产全局共享。
- **一键加载样板别墅（`workspace:loadSampleVillaProject`）**：内置 6 张标杆别墅实景效果图（入户玄关轴线、客厅 LDK 横厅、餐厅黑白根圆桌、中西双厨岛台、顶层静奢主卧、暮色下沉庭院），支持零素材开箱即刻体验全套交付与精修流程，重复点击自动去重。

### 2. 五大商业级交付、3D、局部精修与视频引擎
1. **原生可编辑提案 PPTX 引擎（`pptxgenjs`）**
   - **`v0.4.0` 新增「五段式商业概念提案」模式**（封面 → 客户九维度需求与红线 → A/B/C 三案对比取舍矩阵 → CMF 风格圣经与逐空间实景 → 预算与里程碑推进）并完整保留「效果图画廊版」双模式切换。
   - 内置 **Obsidian（黑金暗调）** 与 **Ivory（宣纸日间）** 双主题，自动解析图像自然分辨率并按原始纵横比精确居中排版（横图/竖图零拉伸畸变），异常面积自动归一化防 `NaN`/`Infinity`。
2. **真公式六表互校造价 · 主材交期 & 单列防替换五金引擎（`exceljs`）**
   - **`v0.4.0` 升级为 6 工作表互校 `.xlsx`**（`三档造价总览` / `核心主材估算明细` / `12区家具BOM清单` / `全屋水电点位表` / `主材采购与交期表` / `五金单列防替换表`）。
   - 修改 Sheet 1 `B4` 套内面积，全表 `=SUM(...)`、`=IF($B$4>0,...)`、`=ROUND(...)` 及 Sheet 6 底部「图纸—材料—预算三件套互校汇总块」跨表公式自动重算；同步根据《设计任务书》在 Sheet 4 自动附加中央空调/地暖/厨房空调/大酒柜/钢琴等业主专项水电点位。
3. **零外链离线 720° VR 看房展厅（单文件 HTML）**
   - 自动识别 2:1 真全景图（360°×180° WebGL 球面环视）与 16:9 建筑效果图（沉浸式弧幕投影），内置右下角户型雷达热点跳转、自动巡航、滚轮缩放与移动端触控。
   - WebGL 不可用时自动优雅降级为 **2D 平移/缩放兼容环视舞台**，全链路纯 DOM 构造杜绝 `.innerHTML` XSS 风险。
4. **多区分色局部重绘工作室（`A 红 / B 蓝 / C 绿` 三区联动 + 迭代版本树 + 红线联动）**
   - 支持滚轮缩放与画布平移的画笔 / 魔棒精细选区重绘，三区分色联动指令（`A 红 / B 蓝 / C 绿` 同时独立替换吊灯、地板、背景墙并自动剔除蒙版角标）、迭代版本历史树（`v0 → v1 → v2`）、**`v0.4.0` 新增全局业主红线锁定联动提示与自动注入**；内置 **48 款 CMF 材质库**、**28 款灯具与家具款式**、全屋风格圣经锁定，以及交互式卷帘前后对比灯箱。
5. **GPU 路径追踪 3D 工作室（真实 PBR 建筑表面库 + 多楼层管理）& 首尾帧漫游视频引擎**
   - 基于 `three` + `three-gpu-pathtracer`（原生 `WebGLPathTracer`）+ `three-mesh-bvh` 的实时交互路径追踪，内置 18 套高精 512×512 程序化 PBR 材质 + 实时直连 `ambientCG` / `Poly Haven` 贴图与多楼层管理器（`1F / 2F / 3F / B1 / B2`）；配套 60 项离线程序化家装模型、贴墙吸附、自然语言一键生成闭合毫米户型（`FloorplanSceneIR`）与 Blender / GLB / SketchUp 导出。
   - 内置 **Google Flow (gflow)** 与 **小云雀 Seedance** 首尾帧漫游视频渲染引擎、实景生长动效、画中画平面雷达小地图、**`v0.4.0` 新增入户情景对话脚本自动生成与业主数字人书面授权 SOP 强约束**，以及无接缝循环展示厅 BGM 与本地剪映草稿导出。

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

### 6. 企业级安全与 TLA+ 形式化状态机验证（`v0.5.0`）
- **TLA+ 形式化建模与 11 项并发安全不变量验证（[`specs/DesignWorkbench_Model.tla`](specs/DesignWorkbench_Model.tla)）**：
  - 对 5 大高并发异步子系统建立形式化 TLA+ 规范，并通过 BFS 全状态空间穷举校验（`5,083` 个可达状态、**11 项 Safety Invariants 零违规**）与真实 `WorkspaceManager` 实机并发证明：
    1. **`TLA-01` 场景版本单调可线性化 Upsert**：`WorkspaceManager.saveScene` 在 `withSession` 内对同版本同内容幂等返回零重复落盘、同版本修改自动递增 `rev+1`、高版本直写、旧版本严拒，根治 3D 工作室二次双机位/Blender 导出崩溃。
    2. **`TLA-02` 样板别墅并发导入原子去重**：`importFilesIfMissingByName` 将重名检查、落盘与索引持久化合并进单个 `enqueue()` 临界区，彻底消除多击并发 TOCTOU 重复资产。
    3. **`TLA-03` / `TLA-04` 漫游视频 IPC 关联隔离与终态单调性**：主进程在每条 `workspace:walkthroughProgress` 事件注入 `{ projectId, sessionId, clientRunId }`，隔离跨项目/旧运行迟到事件，防止 `succeeded`/`failed` 终态被迟到 `polling` 倒退。
    4. **`TLA-05` 局部重绘 Epoch 守卫**：关闭/重开或切换原图递增 epoch，彻底拦截过期异步重绘回写。
    5. **`TLA-06` / `TLA-07` / `TLA-08` 3D 工作室导出-切层互斥、云端贴图楼层绑定与顶层 Esc 栈**：阻止导出期间切层、异步 PBR 贴图串层以及 `Escape` 误关底层弹窗。
    6. **`TLA-09` / `TLA-10` / `TLA-11` SOP 门控单调性、冻结方案不可变性与 Code 智能体 `activeTask` 健壮性**：确保前置签字门控、阶段二冻结方案防静默篡改，以及并发智能体迟到回调不覆盖新活跃任务。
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
│   │   ├── cad/              # DraftSeal CAD 桥接、Excel 六表互校报价/五金、12 区 BOM/MEP 生成
│   │   ├── comfyui/          # ComfyUI 本地网关探测
│   │   ├── inpaint/          # 局部重绘引擎
│   │   ├── presentation/     # 原生五段式 PPTX、离线 HTML 提案、720° VR 看房与 A4 SOP 手册构建器
│   │   ├── security/         # 公网 HTTPS 图片安全拉取、SSRF 防护、Magic Bytes 与 FFmpeg 转码
│   │   └── video/            # Seedance / Google Flow 首尾帧渲染、漫游合成与剪映草稿导出
│   ├── preload/              # contextBridge 类型安全 IPC 桥接层
│   ├── renderer/             # React 18 + Tailwind + Zustand 前端工作台、SOP 四阶段台账与 3D 工作室
│   └── shared/               # bridgeApi 契约、FloorplanSceneIR 毫米几何、SOP 需求解析与目录
├── specs/
│   └── DesignWorkbench_Model.tla  # 5 大并发状态机与 11 项安全不变量 TLA+ 形式化规范
├── resources/
│   ├── audio/                # 内置展厅背景音乐
│   └── inspiration/          # 内置 18 套标杆别墅成片与 1-Click 样板资产
├── scripts/
│   └── qa-regression.mjs     # 零网络自动化 12 套件 QA 回归测试（含 TLA+ BFS 与 v0.6.0 Studio Toolkit，npm test）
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
# 运行永久自动化 QA 回归测试套件（零网络依赖，覆盖安全/导出/翻译/场景契约/多区重绘/全流程 SOP/TLA+ 形式化验证/v0.6.0 效率套件 12 大套件）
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

本仓库内置零网络依赖的自动化 12 套件回归测试 [`scripts/qa-regression.mjs`](scripts/qa-regression.mjs)（`npm test`），并在 [`.github/workflows/ci.yml`](.github/workflows/ci.yml) 中配置了每次 `push` / `pull_request` 到 `main` 的全自动流水线（`ELECTRON_SKIP_BINARY_DOWNLOAD=1 npm ci` → `npm run typecheck` → `npm run test` → `npm run build`）：

- **SSRF & 文件头安全回归**：验证 18 个高危 SSRF 向量（含 `[::ffff:127.0.0.1]`、`::1`、`169.254.169.254`、`10.0.0.1`、`http://`、`:8443`）、PNG/JPEG/WebP/SVG vs `.txt` Magic Bytes 识别，以及本机存在 `ffmpeg` 时的实时 WebP→PNG 无损转码。
- **商业交付物契约回归**：验证 PPTX 双主题/横竖图原始纵横比/异常面积归一化/中文标题零 `undefined`；验证 Excel 六表互校结构、`=SUM`/`=IF`/`=ROUND` 与跨表三件套互校公式联动且零 `_bom_cache` 残留；验证 HTML 提案协议图内联与 `.txt` 拦截；验证 720° VR 全景零 `.innerHTML`、完整字符转义、热点坐标钳位及 Node VM 无 WebGL 2D 降级零异常执行。
- **核心引擎与全流程 SOP 回归**：验证 BOM 空间归类优先级、中文开源素材检索 5 次重复翻译幂等性、`WorkspaceManager` 参数化场景保存 / Patch 提交与位图资产 ID 冲突拦截、`inpaintEngine` 多区分色（`A 红 / B 蓝 / C 绿`）局部重绘指令编排，以及 **Suite 10 全流程 SOP**（客户问卷解析与红线提取、A/B/C 三案取舍生成、五段式商业 PPTX XML 内容、6 表含任务书水电点位 Excel 互校、A4 SOP 手册零 CDN/XSS 转义与 `≥ 3` 变更复盘预警）。
- **Suite 11 · TLA+ 形式化状态机验证与实时并发证明**：校验 [`specs/DesignWorkbench_Model.tla`](specs/DesignWorkbench_Model.tla) 11 项安全不变量声明，运行 5 大状态机全空间 BFS 穷举验证（`5,083` 状态、**0 违规**），并在真实 `WorkspaceManager` 上实测 `TLA-01`（`saveScene` `rev 1 → 1(幂等) → 2 → 3(自动递增)` + 过期版本拦截）与 `TLA-02`（3 路并发 `importFilesIfMissingByName` 磁盘严格仅落盘 1 份，零 TOCTOU 重复）。
- **Suite 12 · v0.6.0 Studio Toolkit 效率套件回归**：验证微信手机互动问卷与审图批注包零 CDN / 零 `.innerHTML` / XSS 转义 / 内联脚本可编译与 Magic Bytes 拦截、`[DW_INTAKE_V1]` 与 `[DW_REVIEW_V1]`（含越界坐标钳位）无损往返、12 项减配试算与 9 空间红线分镜矩阵，以及白标工作室品牌、减配公式与量房梁高预警在 PPTX / Excel / 720° VR / A4 SOP 手册四引擎中的全链路透传。

---

## 开源致谢（MIT / BSD-2 / CC0）

本项目在尊重开源协议的前提下，集成与借鉴了以下优秀开源项目与公共素材库：

- [**draftseal**](https://github.com/luomufanye-cloud/draftseal)（MIT License）—— 离线国标多图层 CAD/DXF 施工图绘制与图面 QA 质检引擎。
- [**floorplan-3d**](https://github.com/wy51ai/floorplan-3d)（MIT License）—— 3D 轻建模工作室内置 60 项离线程序化家装/家电素材、贴墙吸附与日照/夜景参数体系参考。
- [**pptxgenjs**](https://github.com/gitbrent/PptxGenJS)（MIT License）—— 零外部依赖原生可编辑 PowerPoint (`.pptx`) 五段式商业提案与画廊生成引擎。
- [**exceljs**](https://github.com/exceljs/exceljs)（MIT License）—— 真公式六表互校造价预算、主材交期、防替换五金与 12 区 BOM/MEP Excel (`.xlsx`) 构建引擎。
- [**mammoth**](https://github.com/mwilliamson/mammoth.js)（BSD-2-Clause License）—— 本地离线 `.docx` 客户需求调研问卷文本提取引擎。
- [**three-gpu-pathtracer**](https://github.com/gkjohnson/three-gpu-pathtracer)（MIT License）—— 浏览器/桌面端实时 GPU 路径追踪物理光照渲染器。
- [**three-mesh-bvh**](https://github.com/gkjohnson/three-mesh-bvh)（MIT License）—— 高性能 BVH 加速结构，支撑 3D 空间射线拾取与路径追踪加速。
- [**ambientCG**](https://ambientcg.com/)（CC0 Public Domain）—— 高精度免费商用 PBR 建筑与室内材质贴图库。
- [**Poly Haven**](https://polyhaven.com/)（CC0 Public Domain）—— 高质量免费商用 HDRI 环境贴图、PBR 纹理与室内 3D 家具/灯具模型库。

---

## License

MIT License
