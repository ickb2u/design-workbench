---
id: pbr-assets-and-bom-schedule
name: CC0 PBR 素材库与 12 区 BOM 水电清单
description: CC0 开源 PBR 材质目录与云端免 Key 实拍检索 + 全屋 12 区家具 BOM 与水电点位汇总表一键导出（适配 Mac/Win 轻量安装包）。
triggers:
  - PBR
  - 资产包
  - BOM
  - 水电点位
  - 算量
  - 报价清单
  - 材质库
stages:
  - 检索本地 53 项 CC0 PBR 目录配置与云端 3,000+ 实拍素材库
  - 从 FloorplanSceneIR 归类 12 大功能区家具并校验 MakeNest 柜体模数
  - 生成全屋家具 BOM 明细、强弱电与给排水点位汇总
  - 导出 Excel 兼容 UTF-8 BOM .csv 与 6 表联动 .xlsx 预算表
---

# CC0 PBR 资产库 & 全屋 12 区 BOM 水电清单技能

## 核心能力
1. **轻量安装包 + 本地目录 & 云端 CC0 实拍库**（`src/shared/assets/pbrMaterialCatalog.ts` + `src/main/assets/openAssetClient.ts`）：
   - 内置 53 款目录配置（含 48 款建筑级 CC0 PBR 材质参数 + 5 套离线资产扩展包规格，覆盖 ambientCG / Poly Haven 映射），支持无网程序化回退；
   - 支持免 Key 在线直连 ambientCG & Poly Haven 3,000+ 开源实拍资产（本地自动缓存至 `userData/open-asset-cache/`，团队自建灵感归档于 `userData/studio-inspiration/`）。
2. **全屋 12 区家具 BOM 与水电点位自动算量**（`src/main/cad/bomMepGenerator.ts`）：
   - 从 `FloorplanSceneIR` 自动归类 12 大功能区、合并同尺寸家具、按 MakeNest 定制柜模数（衣柜/橱柜 600mm、餐边柜 400mm）自动核查，并一键导出 Excel 兼容的 UTF-8 BOM `.csv` 与 Markdown 汇报附表。
