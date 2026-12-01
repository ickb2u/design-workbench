---
name: apple-design-engineering
description: 内化自 emilkowalski/skills（emil-design-eng + apple-design + review-animations）：苹果流体交互与极简高定 UI 工程规范（强缓动曲线、按压缩放、origin-aware 弹窗、半透明毛玻璃层次、可中断过渡与无障碍降级）。
---

# Apple 流体设计与 Emil Kowalski UI 工程规范

## 一、核心动效与交互铁律
1. **即时响应（Kill Latency）**：所有可按压按钮必须在 `:active` 给出 `transform: scale(0.97)` 与 `140–160ms var(--ease-out)` 反馈；绝不把交互等在松手之后。
2. **自定义强缓动曲线（禁止 `ease-in` / 禁止 `transition: all`）**：
   - `--ease-out: cubic-bezier(0.23, 1, 0.32, 1)`（所有进入/退出 UI 首选）
   - `--ease-in-out: cubic-bezier(0.77, 0, 0.175, 1)`（屏幕内位移变形）
   - `--ease-drawer: cubic-bezier(0.32, 0.72, 0, 1)`（iOS/macOS 右侧抽屉曲线）
   - 必须明确指定过渡属性（如 `transform` / `opacity` / `background-color`）。
3. **禁止 `scale(0)` 凭空出现 & 原点感知（Origin-Aware）**：
   - 弹出菜单使用 `.apple-glass-popover`（从 `scale(0.94) translateY(-4px)` + `opacity: 0` 进入，`transform-origin` 指向触发按钮）。
   - 居中模态框使用 `.apple-modal-panel`（从 `scale(0.96)` + `opacity: 0` 进入，`transform-origin: center`）。
   - 使用原生 CSS `@starting-style` 实现零 JS 延迟顺滑入场。

## 二、Apple 半透明材质与视觉层次
- **顶栏/抽屉/悬浮条**：使用 `backdrop-filter: blur(24px) saturate(180%)` + 顶部高光内边线 `inset 0 1px 0 var(--specular-rim)`，同时响应 `prefers-reduced-motion` 与 `prefers-reduced-transparency`。
- **四皮肤全面覆盖**：Obsidian & Brass（黑金曜石）、Ivory Studio（极简宣纸浅色）、Emerald Gallery（松江墨翠）、Graphite Cyan（工业冷灰）共享统一语义 Token，所有侧栏/对话面板/抽屉/弹窗必须使用 CSS 变量而非写死暗色 HEX。
