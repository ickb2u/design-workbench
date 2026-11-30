---
name: multiview-grid-workshop
description: 多视角宫格拼图同生 + 自动切分高清放大 + 暗黑画廊商业提案一键工作流（融合 Lynkvis AI 橙绘核心工作坊能力与造境工作台 3D 机位锁定）。
---

# 多视角宫格一致性工作坊技能（Multi-View Grid Workshop）

## 适用场景
- 设计师需要将同一套住宅/别墅/商业空间的 **4 个（2×2）或 6 个（3×2）3D 白模机位** 一次同框渲染，彻底消除单张分别生图时常见的木饰面色温漂移、大理石纹不统一、跨房间家具对不上问题。
- 适合快速概念汇报、多视角全屋一致出图，并自动对接**暗黑画廊风 HTML/PDF 提案（含左下角 SVG 平面小地图 + 红色扇形 FOV 视锥）**与 **3MB 微信分享版 PDF 自动压缩**。

## 核心工作流步骤
1. **3D 多机位白模抓取**：从 `Studio3DModal` 或 Blender 5.2.1 导出 4 张（2×2）或 6 张（3×2）真实相机视角白模底图，并记录每台相机的 `(x, y, targetX, targetY, fovDeg)`。
2. **联系表宫格拼图（`composeContactSheetGrid`）**：按精确像素网格与暗色接缝线拼合成单张联系表 PNG（`src/main/workflow/gridProcessor.ts`）。
3. **单次同框一致性渲染（`buildMultiViewConsistencyPrompt`）**：将宫格白模送入 `/images/edits`，单次渲染锁定全屋 CMF 材质、色温、自然窗景与跨视角家具连续性（成本降低约 70%）。
4. **自动切分与 Lanczos 高清放大（`splitContactSheetGrid`）**：按网格边界裁除接缝黑边，无损锐化并放大回 4–6 张 `1536×1024` 独立高清成品图。
5. **交付体检与暗黑画廊提案导出**：
   - 调用 `auditSceneDelivery` 执行 **房间清单 vs 效果图覆盖率 100% 对账** 与 **中英文图纸标注零错别字检查**（自动拦截 `DINNING` / `BACKYAR` / `从新` / `调空`）；
   - 调用 `exportPresentationHtml`（`theme: 'gallery-dark'`）自动在每页效果图左下角叠加 **SVG 平面小地图 + 红色扇形 FOV 机位视锥**；
   - 调用 `compressPdfForWeChat` 自动生成 ~3MB 180 DPI 微信分享版 PDF。
