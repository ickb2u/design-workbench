# 造境工作台（Design Workbench）

面向室内设计、建筑与景观设计师的 **AI 全链路桌面端工作台**（macOS + Windows Electron 客户端），融合 **Code 模式智能体** 与 **无限节点画布** 双引擎，项目文件全局共享、双独立控制。

## 核心架构

- **桌面端框架**：Electron + `electron-vite` + React 18 + TypeScript + Tailwind CSS + Zustand
- **双引擎协同**：
  - **Code 模式**：场景快捷卡片、Skills 技能路由、多视角一致性自检日志、并发效果图墙、一键同步画布
  - **自由画布**：基于 `@xyflow/react` 打造的无限节点画布，支持右键径向圆环菜单，内置 7 大空间设计专用节点（图片输入与红字标注、AI 绘图并发渲染、3D 预览轻建模、球形重打光、AI 摄像机视角、分镜板与剪映草稿、平面转立面 5 步集成 Skill）
- **可插拔 AI 网关**（`src/main/gateway.ts`）：预留 GPT 号池、DeepSeek Harness、ComfyUI、Blender/SketchUp/3ds Max MCP 与 `pyJianYingDraft` 本地剪映草稿接入位，默认内置 Mock 演练模式。

## 快速开始

```bash
npm install
# 若本机 npm 启用了 allowScripts，首次运行前放行 Electron 二进制安装：
ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/ node node_modules/electron/install.js

# 启动桌面端开发模式
npm run dev

# 类型检查与构建
npm run typecheck
npm run build

# 打包安装包
npm run pack:mac
npm run pack:win
```
