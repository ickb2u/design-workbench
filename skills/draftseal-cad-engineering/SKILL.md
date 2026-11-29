---
id: draftseal-cad-engineering
name: DraftSeal 国标CAD施工图与审图
description: 调用 DraftSeal (MIT) 离线内核，将毫米级 3D 场景直接编译为国标多图层 DXF 施工图、门窗表、面积表与几何质检报告
triggers:
  - 施工图
  - CAD制图
  - DXF
  - 工程图
  - 门窗表
  - 柜体三视图
  - 审图
stages:
  - route-skills
  - plan
  - render-batch
  - consistency-qa
---

# DraftSeal 国标 CAD 施工图与独立审图门禁

当设计师要求输出可交付施工的 CAD 图纸时，遵循以下工程纪律：
1. **数据唯一真相**：严格以工作区已确认标定的 `FloorplanSceneIR`（右手系毫米坐标）为几何来源，严禁编造墙厚、窗台高或净高尺寸。
2. **国标出图要素**：自动包含 `A3 1:50` 图框、承重/隔墙双线、门开启弧、窗三线图例、外围双侧尺寸链（`chains`）及门表/窗表/房间面积表（`schedules`）。
3. **独立质检门禁**：导出 `plan.dxf` 与 `preview.png` 后必须核验 `qa.json`（零长度线段、重复线、自交、洞口越界），工具返回成功不等于图纸合规，质检有告警时明确向设计师展示。
