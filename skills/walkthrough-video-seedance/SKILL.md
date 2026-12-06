---
id: walkthrough-video-seedance
name: 房主第一视角全屋动态漫游视频
description: 房主第一视角全屋动态漫游视频生成与交付技能。基于平面图一笔画动线 + 小云雀 pippit-tool-cli（Seedance 2.5 / 2.5 Flash / 2.0 Fast VIP 首尾帧原生接口）+ 本地 FFmpeg 无缝拼接与实时动态户型小地图（PIP Minimap），自动输出 1080P 高清版、≤14MB 微信直发版与剪映可编辑草稿。
triggers:
  - 房主视角
  - 漫游视频
  - 动态视频
  - 一镜到底
  - 首尾帧
  - Seedance
  - 小云雀
stages:
  - 1. 平面图点击标定房主行走动线与眼高（1550mm）
  - 2. 防穿墙拐角自动检测与各锚点效果图绑定
  - 3. 小云雀 Seedance 首尾帧（--generate-type 1）分段生成与单段重跑
  - 4. 本地 FFmpeg 一镜到底拼接 + 右下角实时动态平面小地图 + 微信版/剪映草稿交付
---

# 房主第一视角全屋漫游视频规范（Seedance 首尾帧）

## 核心原则

1. **禁止跨墙直连**：相邻锚点跨越实墙时，必须在门洞或走廊拐角增设过渡锚点，确保首尾帧具备连续空间线索。
2. **统一房主眼高与广角**：固定 1550mm 成人站立眼高 + 24mm 建筑广角稳定器运镜，严禁视角忽高忽低。
3. **小云雀 CLI 原生首尾帧契约**：
   - 使用 `pippit-tool-cli generate-video --model <ModelKey> --prompt "<Prompt>" --image <StartFrame> --image <EndFrame> --generate-type 1 --duration <Sec> --ratio adaptive`
   - 凭据通过本机 `~/.design-workbench-xyq.env`（0600 权限）以 `XYQ_ACCESS_KEY` 注入，绝不写入代码库或明文回显。
4. **双档位交付**：
   - **L2 商用实景漫游**：Seedance 2.5 Flash / 2.5 首尾帧分段并行生片，支持单段不满意单独重跑。
   - **L1 离线极速预演（0 积分）**：本地 FFmpeg 2.5D 推进 + 实时小地图秒出预演片。
5. **一鱼三吃输出**：1080P 高清带动态小地图版 + ≤14MB 微信直发版 + 剪映草稿。
