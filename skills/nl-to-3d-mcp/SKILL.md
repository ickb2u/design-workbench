---
id: nl-to-3d-mcp
name: 一句话自动建 3D 户型与 MCP 建模
description: 用一句自然语言（开间尺寸/面积/层高/房型/家具）直接生成毫米级闭合 3D 户型、自动贴墙摆场、写入画布并支持外部 MCP 协同。
triggers:
  - 一句话建3D
  - 建一个户型
  - 生成3D户型
  - 自动建模
  - MCP建模
  - 三室两厅
  - 两室一厅
stages:
  - 解析自然语言中的尺寸/面积、层高、功能分区与家具清单
  - 自动生成共享 T/L 接头顶点的毫米级闭合 FloorplanSceneIR
  - 自动完成 60+ 家具库贴墙零碰撞摆场与双机位布设
  - 原子落盘并同步至 3D 轻建模工作室与无限画布
---

# 一句话自动建 3D 户型与 MCP 原生建模

> 致谢：Agent 原生 3D 建筑建模与 MCP 协议接口设计借鉴自 `pascalorg/editor` (MIT License)。

## 典型用法
- **工作台内（Code 模式）**：输入如「建一个 12m×8m 三室两厅，层高 3.2m，主卧放 1.8m 床和衣柜，客厅放转角沙发和六人餐桌」，点击「一键建 3D」即可直接落盘并创建 3D 轻建模节点。
- **外部 Agent 接入（MCP stdio）**：启动 `node scripts/workbench-mcp.mjs`，通过标准 MCP 调用 `create_floorplan_from_prompt`、`audit_floorplan_delivery`、`export_cad_construction_suite` 与 `export_3d_handoff_pack`。
