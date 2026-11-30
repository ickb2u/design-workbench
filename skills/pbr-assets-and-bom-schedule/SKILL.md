---
name: pbr-assets-and-bom-schedule
description: CC0 开源 PBR 材质目录与离线资产包自主管理 + 全屋 12 区家具 BOM 与水电点位汇总表一键导出（适配 Mac/Win 轻量安装包）。
---

# CC0 PBR 资产包管理 & 全屋 12 区 BOM 水电清单技能

## 核心能力
1. **轻量安装包 + 离线扩展包自主安装/升级**（`src/shared/assets/pbrMaterialCatalog.ts` + `src/main/assets/assetPackManager.ts`）：
   - 内置 24 款建筑级 CC0 PBR 材质参数（ambientCG / Poly Haven 映射），支持无网程序化回退；
   - 支持同事在 Mac/Win 安装基础包后，从本地目录/内网盘自主安装或升级 4 套离线资产包（PBR 材质包、客餐厅 GLB、厨卫卧定制柜 GLB、新江南庭院 GLB），或直接导入任意自定义 `.glb` 家具模型。
2. **全屋 12 区家具 BOM 与水电点位自动算量**（`src/main/cad/bomMepGenerator.ts`）：
   - 从 `FloorplanSceneIR` 自动归类 12 大功能区、合并同尺寸家具、按 MakeNest 定制柜模数（衣柜/橱柜 600mm、餐边柜 400mm）自动核查，并一键导出 Excel 兼容的 UTF-8 BOM `.csv` 与 Markdown 汇报附表。
