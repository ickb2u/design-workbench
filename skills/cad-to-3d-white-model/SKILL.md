---
name: cad-to-3d-white-model
description: 借鉴 Wangtielong/cad-to-3d (MIT)：支持建筑类型防呆门禁（flat/duplex/villa 严禁板楼平层脑补别墅草坪围墙）、5cm 栅格闭运算墙体提取、4cm OBB 家具朝向提取、克莱因蓝 #002FA7 建筑画廊级白模与 1:1 CAD 叠图校验。
---

# CAD → 画廊级 3D 白模与建筑类型防呆技能（借鉴 Wangtielong/cad-to-3d）

## 四条不可妥协的工程红线
1. **建筑类型硬防呆（Typology Gate）**：动工前必须判定 `flat`（板楼平层）/ `duplex`（复式）/ `villa`（独栋别墅），调用 `checkTypologyGate` 自动拦截给平层脑补围墙、草坪、假山或下沉采光井。
2. **禁止肉眼猜坐标（Data-Driven Geometry）**：复杂 DXF/PDF 矢量优先使用 `scripts/cad-to-3d/grid.mjs`（5cm 栅格闭运算提取闭合墙体）与 `scripts/cad-to-3d/furn.mjs`（4cm OBB 家具朝向提取）。
3. **建筑画廊级 3D 白模审美**（`src/shared/geometry/galleryMaquettePreset.ts`）：长焦 `FOV 6°` 轴测视角、克莱因蓝 `#002FA7` 剖切顶面、28° 发丝轮廓线、4 通道灯光场景（全屋/会客/就寝/展陈）与 `H` 键纯净录屏模式。
4. **1:1 CAD 叠图核验**：交付前执行 `validate_white.mjs` + CAD 红线叠图检查，确保 0 穿墙、0 漏门、0 脑补构件。
