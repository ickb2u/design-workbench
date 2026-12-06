---
id: multiview-grid-workshop
name: 2×2 / 3×2 多视角宫格一致性工作坊
description: 多视角宫格拼图同生 + 自动切分高清放大 + 暗黑画廊与原生可编辑 PPTX 商业提案一键工作流（结合造境工作台 3D 机位锁定）。
triggers:
  - 宫格
  - 多视角
  - 2x2
  - 3x2
  - 联系表
  - 同生
  - multiview
stages:
  - 从 3D 工作室导出 4 个（2×2）或 6 个（3×2）锁定相机白模底图
  - 按联系表网格规格计算宫格布局并单次同框一致性渲染
  - 裁除接缝边并放大为独立高清成品图
  - 执行交付体检并导出暗黑画廊 HTML / 原生可编辑 .pptx 提案
---

# 多视角宫格一致性工作坊技能（Multi-View Grid Workshop）

## 适用场景
- 设计师需要将同一套住宅/别墅/商业空间的 **4 个（2×2）或 6 个（3×2）3D 白模机位** 一次同框渲染，彻底消除单张分别生图时常见的木饰面色温漂移、大理石纹不统一、跨房间家具对不上问题。
- 适合快速概念汇报、多视角全屋一致出图，并自动对接**暗黑画廊风 HTML 提案（含左下角 SVG 平面小地图 + 红色扇形 FOV 视锥，支持浏览器打印 PDF）**与**原生可编辑 `.pptx` 商业汇报稿**。

## 核心工作流步骤
1. **3D 多机位白模抓取**：从 `Studio3DModal` 或 Blender 导出 4 张（2×2）或 6 张（3×2）真实相机视角白模底图，并记录每台相机的 `(x, y, targetX, targetY, fovDeg)`。
2. **联系表宫格规格计算（`computeContactSheetSpec`）**：调用 `src/shared/workflow/multiViewGrid.ts` 计算精确像素网格坐标、接缝间距与总画幅尺寸。
3. **单次同框一致性渲染**：将宫格白模送入图像编辑接口，单次渲染锁定全屋 CMF 材质、色温、自然窗景与跨视角家具连续性（成本显著降低）。
4. **宫格切分与高清放大**：按网格坐标裁除接缝边，输出 4–6 张 `1536×1024` 独立高清成品图。
5. **交付体检与多端提案导出**：
   - 调用 `src/main/cad/deliveryAuditor.ts`（`auditSceneDelivery`）执行 **房间清单 vs 效果图覆盖率 100% 对账** 与 **中英文图纸标注零错别字检查**（自动拦截 `DINNING` / `BACKYAR` / `从新` / `调空`）；
   - 调用 `src/main/presentation/htmlDeckBuilder.ts`（`exportPresentationHtml`，`theme: 'gallery-dark'`）在每页效果图左下角叠加 **SVG 平面小地图 + 红色扇形 FOV 机位视锥**（支持浏览器直接打印为 PDF）；
   - 调用 `src/main/presentation/pptxDeckBuilder.ts`（`exportEditablePptxDeck`）一键生成原生可编辑商业提案 `.pptx`。
