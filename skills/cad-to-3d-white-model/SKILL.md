---
id: cad-to-3d-white-model
name: CAD 转画廊级 3D 白模与防呆门禁
description: 借鉴 Wangtielong/cad-to-3d (MIT)：支持建筑类型防呆门禁（flat/duplex/villa 严禁板楼平层脑补别墅草坪围墙）、5cm 栅格闭运算墙体提取、4cm OBB 家具朝向提取、克莱因蓝 #002FA7 建筑画廊级白模与 1:1 CAD 叠图校验。
triggers:
  - CAD转3D
  - 3D白模
  - 白模
  - 建筑类型防呆
  - 叠图核验
  - cad-to-3d
stages:
  - 判定建筑类型（flat / duplex / villa）并执行 Typology Gate 校验
  - 提取闭合墙体与家具朝向（5cm 栅格闭运算 + 4cm OBB）
  - 构建建筑画廊级 3D 白模与真实透视机位
  - 执行 1:1 CAD 叠图校验与白模验收
---

# CAD → 画廊级 3D 白模与建筑类型防呆技能（借鉴 Wangtielong/cad-to-3d）

## 四条不可妥协的工程红线
1. **建筑类型硬防呆（Typology Gate）**：动工前必须判定 `flat`（板楼平层）/ `duplex`（复式）/ `villa`（独栋别墅），调用 `src/main/cad/deliveryAuditor.ts` 中的 `checkTypologyGate` 自动拦截给平层脑补围墙、草坪、假山或下沉采光井。
2. **禁止肉眼猜坐标（Data-Driven Geometry）**：复杂 DXF/PDF 矢量优先使用 `scripts/cad-to-3d/grid.mjs`（5cm 栅格闭运算提取闭合墙体）与 `scripts/cad-to-3d/furn.mjs`（4cm OBB 家具朝向提取）。
3. **建筑画廊级 3D 白模审美**（`src/renderer/src/components/studio3d/Studio3DModal.tsx`）：精确层高与闭合墙体体块、清晰剖切边界、多机位透视/漫游切换与 GPU 实时路径光追预览。
4. **1:1 CAD 叠图核验**：交付前执行 `scripts/cad-to-3d/validate_white.mjs` 与 `scripts/cad-to-3d/overlay_check.py` 红线叠图检查，确保 0 穿墙、0 漏门、0 脑补构件。
