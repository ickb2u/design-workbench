# 造境工作台 · Design Workbench `v0.7.1`

![Version](https://img.shields.io/badge/version-0.7.1-d4b483)
![Electron](https://img.shields.io/badge/Electron-33-47848f)
![TypeScript](https://img.shields.io/badge/TypeScript-5.7-3178c6)
![TLA+](https://img.shields.io/badge/TLA%2B-25%20Invariants%20Verified-6ee7b7)
![License](https://img.shields.io/badge/license-MIT-6ee7b7)

面向室内设计、建筑与景观主案团队的 **Electron（macOS + Windows）AI 全链路空间设计工作台**。集成 **Code 智能体 + 无限节点画布 + 四阶段设计师 SOP 签单工作台 + GPU 实时光追 3D + 多区分色局部重绘 + 白标六件套商业交付（五段式 PPTX / 六表互校 Excel / 离线 720° VR / A4 SOP 手册 / 微信互动问卷与审图批注 / DraftSeal 国标 CAD）**。

## 快速开始

```bash
# Node.js >= 20（推荐 Node 22）
npm install
# 国内镜像补装 Electron 二进制（若需要）：
ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/ node node_modules/electron/install.js

npm run dev        # 启动热重载桌面端
npm run test:all   # typecheck + repo-lint (L1–L9) + 12 QA 回归 + 55 收缩属性测试与 25 项 TLA+ 不变量验证
npm run build      # 生产构建（main + preload + renderer）
npm run pack:mac   # 打包 macOS DMG/ZIP（Windows 使用 npm run pack:win）
```

可选离线国标 CAD 施工图引擎（DraftSeal，Python 3.11–3.12）：
```bash
git clone https://github.com/luomufanye-cloud/draftseal.git vendor/draftseal
uv --directory vendor/draftseal sync && node scripts/verify-draftseal.mjs
```

## 文档与工程规范
- 贡献者与 AI 编码代理规范：见 [AGENTS.md](AGENTS.md) 与 [docs/DELIVERY_UI_BRIEF.md](docs/DELIVERY_UI_BRIEF.md)
- 形式化状态机规约（25 项安全不变量）：[specs/DesignWorkbench_Model.tla](specs/DesignWorkbench_Model.tla)
- CI 流水线模板：[docs/ci.workflow.yml](docs/ci.workflow.yml)
- 完整发布历史：[CHANGELOG.md](CHANGELOG.md)

## 开源致谢（MIT / BSD-2 / CC0）
[draftseal](https://github.com/luomufanye-cloud/draftseal) (MIT) · [floorplan-3d](https://github.com/wy51ai/floorplan-3d) (MIT) · [pptxgenjs](https://github.com/gitbrent/PptxGenJS) (MIT) · [exceljs](https://github.com/exceljs/exceljs) (MIT) · [mammoth](https://github.com/mwilliamson/mammoth.js) (BSD-2) · [three-gpu-pathtracer](https://github.com/gkjohnson/three-gpu-pathtracer) (MIT) · [three-mesh-bvh](https://github.com/gkjohnson/three-mesh-bvh) (MIT) · [ambientCG](https://ambientcg.com/) & [Poly Haven](https://polyhaven.com/) (CC0).

## License
MIT License
