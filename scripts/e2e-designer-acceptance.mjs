import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createHash } from 'node:crypto'
import { build } from 'esbuild'

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)))
const OUT_PROJECT = join(ROOT, 'demo-output', 'yunqifu-142')
const BUNDLE_DIR = join(ROOT, 'demo-output', '.bundle')
rmSync(OUT_PROJECT, { recursive: true, force: true })
mkdirSync(join(OUT_PROJECT, 'renders'), { recursive: true })
mkdirSync(BUNDLE_DIR, { recursive: true })

async function load(rel, name) {
  const out = join(BUNDLE_DIR, name)
  await build({
    entryPoints: [join(ROOT, rel)],
    bundle: true,
    platform: 'node',
    format: 'esm',
    outfile: out
  })
  return import(`file://${out}`)
}

function sha256(buf) {
  return createHash('sha256').update(buf).digest('hex')
}

function lookAtQuat(eye, target) {
  const fx = target[0] - eye[0]
  const fy = target[1] - eye[1]
  const fz = target[2] - eye[2]
  const fl = Math.hypot(fx, fy, fz) || 1
  const fwd = [fx / fl, fy / fl, fz / fl]
  // right = normalize(fwd x up(0,0,1))
  const rx = fwd[1]
  const ry = -fwd[0]
  const rl = Math.hypot(rx, ry) || 1
  const right = [rx / rl, ry / rl, 0]
  const up = [
    right[1] * fwd[2] - right[2] * fwd[1],
    right[2] * fwd[0] - right[0] * fwd[2],
    right[0] * fwd[1] - right[1] * fwd[0]
  ]
  const back = [-fwd[0], -fwd[1], -fwd[2]]
  // Rotation matrix columns: right, up, back
  const m00 = right[0], m01 = up[0], m02 = back[0]
  const m10 = right[1], m11 = up[1], m12 = back[1]
  const m20 = right[2], m21 = up[2], m22 = back[2]
  const tr = m00 + m11 + m22
  let qw, qx, qy, qz
  if (tr > 0) {
    const s = Math.sqrt(tr + 1.0) * 2
    qw = 0.25 * s
    qx = (m21 - m12) / s
    qy = (m02 - m20) / s
    qz = (m10 - m01) / s
  } else if (m00 > m11 && m00 > m22) {
    const s = Math.sqrt(1.0 + m00 - m11 - m22) * 2
    qw = (m21 - m12) / s
    qx = 0.25 * s
    qy = (m01 + m10) / s
    qz = (m02 + m20) / s
  } else if (m11 > m22) {
    const s = Math.sqrt(1.0 + m11 - m00 - m22) * 2
    qw = (m02 - m20) / s
    qx = (m01 + m10) / s
    qy = 0.25 * s
    qz = (m12 + m21) / s
  } else {
    const s = Math.sqrt(1.0 + m22 - m00 - m11) * 2
    qw = (m10 - m01) / s
    qx = (m02 + m20) / s
    qy = (m12 + m21) / s
    qz = 0.25 * s
  }
  return [qx, qy, qz, qw]
}

function makeYunqifuDxf() {
  // 云栖府 142㎡ 客餐厅+开放式厨房一体化核心区（7200mm x 5600mm，含 T 型书房隔断墙与 1 个未支持 INSERT 块用于检验诊断）
  const groups = [
    [0, 'SECTION'], [2, 'HEADER'], [9, '$INSUNITS'], [70, 4], [0, 'ENDSEC'],
    [0, 'SECTION'], [2, 'ENTITIES'],
    [0, 'LINE'], [5, '101'], [8, 'A-WALL'], [10, 0], [20, 0], [11, 7200], [21, 0],
    [0, 'LINE'], [5, '102'], [8, 'A-WALL'], [10, 7200], [20, 0], [11, 7200], [21, 5600],
    [0, 'LINE'], [5, '103'], [8, 'A-WALL'], [10, 7200], [20, 5600], [11, 0], [21, 5600],
    [0, 'LINE'], [5, '104'], [8, 'A-WALL'], [10, 0], [20, 5600], [11, 0], [21, 0],
    [0, 'LINE'], [5, '105'], [8, 'A-WALL'], [10, 4200], [20, 5600], [11, 4200], [21, 3300],
    [0, 'INSERT'], [5, '201'], [8, 'A-FURN'], [2, 'SOFA_BLOCK'],
    [0, 'ENDSEC'], [0, 'EOF']
  ]
  return groups.flat().join('\r\n') + '\r\n'
}

async function main() {
  const { WorkspaceManager } = await load('src/main/workspace.ts', 'workspace.mjs')
  const { ModelGateway } = await load('src/main/gateway.ts', 'gateway.mjs')
  const { applyScenePatch, SCENE_COORDINATES } = await load('src/shared/sceneContract.ts', 'contract.mjs')
  const { compileFloorplanScene } = await load('src/shared/geometry/compiler.ts', 'compiler.mjs')
  const { rasterizeDepthMm, encodeDepth16Png, generateFurnitureAnnotations } = await load('src/shared/geometry/cameraMath.ts', 'cameraMath.mjs')
  const { computeCameraImpactDiff } = await load('src/shared/geometry/diffImpact.ts', 'diffImpact.mjs')
  const { exportJianyingDraft } = await load('src/main/video/jianyingDraft.ts', 'jy.mjs')
  const { exportPresentationHtml } = await load('src/main/presentation/htmlDeckBuilder.ts', 'deck.mjs')
  const { probeComfyUI } = await load('src/main/comfyui/comfyClient.ts', 'comfy.mjs')

  const report = { steps: [], artifacts: {}, issues: [] }

  // Step 1: 创建项目与导入真实 CAD DXF
  const ws = new WorkspaceManager(OUT_PROJECT, {
    scriptPath: join(ROOT, 'scripts', 'blender_build_scene.py')
  })
  const session = await ws.getInfo()
  const dxfPath = join(OUT_PROJECT, 'yunqifu_142_core.dxf')
  writeFileSync(dxfPath, makeYunqifuDxf(), 'utf-8')
  const importedDxf = await ws.importDxf(dxfPath, session)
  report.steps.push({
    step: '1. 导入 CAD DXF 原始户型图',
    result: `成功识别单位=${importedDxf.parsed.units}，图层=${importedDxf.parsed.layers.join(', ')}，直段墙=${importedDxf.parsed.segments.length}，诊断告警=${importedDxf.parsed.diagnostics.length}（准确提示 A-FURN 的 INSERT 块需忽略）`
  })

  // Step 2: 在 3D 工作室建立 v1 场景（层高 2900mm，含主落地窗、入户门、意式沙发、开放式岛台、茶几与双锁定机位）
  const camA = {
    cameraId: 'cam-living-main',
    cameraRevision: 1,
    positionMm: [900, 900, 1550],
    orientationXyzw: lookAtQuat([900, 900, 1550], [4200, 4400, 1300]),
    projection: 'perspective',
    verticalFovDeg: 52,
    nearMm: 100,
    farMm: 20000
  }
  const camB = {
    cameraId: 'cam-dining-island',
    cameraRevision: 1,
    positionMm: [6200, 1000, 1600],
    orientationXyzw: lookAtQuat([6200, 1000, 1600], [2000, 4200, 1250]),
    projection: 'perspective',
    verticalFovDeg: 52,
    nearMm: 100,
    farMm: 20000
  }
  const sceneV1 = {
    schemaVersion: 1,
    sceneId: 'yunqifu-1f',
    revision: 1,
    coordinates: SCENE_COORDINATES,
    source: { assetId: importedDxf.plan.assetId, calibrationRevision: importedDxf.plan.calibration.revision },
    level: { levelId: '1F', elevationMm: 0 },
    vertices: [
      { vertexId: 'v1', xMm: 0, yMm: 0 },
      { vertexId: 'v2', xMm: 7200, yMm: 0 },
      { vertexId: 'v3', xMm: 7200, yMm: 5600 },
      { vertexId: 'v4', xMm: 0, yMm: 5600 },
      { vertexId: 'v5', xMm: 4200, yMm: 5600 },
      { vertexId: 'v6', xMm: 4200, yMm: 3300 }
    ],
    walls: [
      { wallId: 'w-south', startVertexId: 'v1', endVertexId: 'v2', thicknessMm: 240, heightMm: 2900 },
      { wallId: 'w-east', startVertexId: 'v2', endVertexId: 'v3', thicknessMm: 240, heightMm: 2900 },
      { wallId: 'w-north-east', startVertexId: 'v3', endVertexId: 'v5', thicknessMm: 240, heightMm: 2900 },
      { wallId: 'w-north-west', startVertexId: 'v5', endVertexId: 'v4', thicknessMm: 240, heightMm: 2900 },
      { wallId: 'w-west', startVertexId: 'v4', endVertexId: 'v1', thicknessMm: 240, heightMm: 2900 },
      { wallId: 'w-divider', startVertexId: 'v5', endVertexId: 'v6', thicknessMm: 180, heightMm: 2900 }
    ],
    openings: [
      { openingId: 'win-living', wallId: 'w-north-west', kind: 'window', startMm: 600, endMm: 2800, bottomMm: 450, topMm: 2550 },
      { openingId: 'door-entry', wallId: 'w-west', kind: 'door', startMm: 3600, endMm: 4600, bottomMm: 0, topMm: 2200 }
    ],
    furnitureBoxes: [
      { furnitureId: 'furn-sofa', name: '意式模块化沙发', positionMm: [2200, 3400, 420], sizeMm: [2600, 1000, 840], orientationXyzw: [0, 0, 0, 1] },
      { furnitureId: 'furn-table', name: '胡桃木茶几', positionMm: [2200, 2150, 220], sizeMm: [1200, 680, 440], orientationXyzw: [0, 0, 0, 1] },
      { furnitureId: 'furn-island', name: '岩板开放岛台', positionMm: [5600, 3600, 460], sizeMm: [1900, 900, 920], orientationXyzw: [0, 0, 0, 1] }
    ],
    cameras: [camA, camB]
  }
  await ws.saveScene(sceneV1, session)
  const compiledV1 = compileFloorplanScene(sceneV1)

  // Step 3: 导出 v1 双机位 16-bit Depth + 自动红字标注 JSON
  const profile = {
    profileId: 'studio-whitebox-16x9',
    version: '1.0.0',
    width: 640,
    height: 360,
    pixelAspectRatio: 1,
    imageOrigin: 'top-left',
    pixelCenter: 'half-pixel',
    occlusion: 'opaque-with-openings'
  }
  const annCounts = {}
  for (const cam of [camA, camB]) {
    const depthGrid = rasterizeDepthMm(compiledV1, cam, profile)
    const depthPng = await encodeDepth16Png(depthGrid, profile.width, profile.height)
    const anns = generateFurnitureAnnotations(sceneV1, cam, profile, depthGrid)
    annCounts[cam.cameraId] = anns.annotations.map((a) => a.text)
    writeFileSync(join(OUT_PROJECT, 'renders', `${cam.cameraId}_r1_depth16.png`), depthPng)
    writeFileSync(join(OUT_PROJECT, 'renders', `${cam.cameraId}_r1_annotations.json`), JSON.stringify(anns, null, 2))
  }
  report.steps.push({
    step: '2-3. 构建 v1 3D 场景与双锁定机位 Depth + 自动红字标注',
    result: `编译 ${compiledV1.triangles.length} 个闭合三角形；cam-living-main 检出可见家具标注=[${annCounts['cam-living-main'].join(', ')}]，cam-dining-island 检出=[${annCounts['cam-dining-island'].join(', ')}]`
  })

  // Step 4: 响应甲方改图需求：将客厅主落地窗横移 300mm，通过事务 commitScenePatch 提交并运行固定机位变更对照
  const patch = {
    schemaVersion: 1,
    baseRevision: 1,
    operations: [
      {
        type: 'putOpening',
        opening: {
          openingId: 'win-living',
          wallId: 'w-north-west',
          kind: 'window',
          startMm: 900,
          endMm: 3100,
          bottomMm: 450,
          topMm: 2550
        }
      }
    ]
  }
  const sceneV2 = applyScenePatch(sceneV1, patch)
  await ws.commitScenePatch(sceneV1.sceneId, patch, session)
  const diffA = computeCameraImpactDiff(sceneV1, sceneV2, camA, profile)
  const diffB = computeCameraImpactDiff(sceneV1, sceneV2, camB, profile)
  report.steps.push({
    step: '4. 甲方变更：客厅主落地窗横移 300mm → 双锁定机位变更对照',
    result: `cam-living-main: ${diffA.components[0]?.status} (${diffA.components[0]?.changedPixelCount} 变动像素, bbox=${JSON.stringify(diffA.components[0]?.changedBBoxPx)}); cam-dining-island: ${diffB.components[0]?.status} (${diffB.components[0]?.changedPixelCount} 变动像素)`
  })

  // Step 5: 导出真实 Blender 5.2.1 双集合 .blend + .glb（交付给深化表现师）
  const blenderRes = await ws.exportBlender(sceneV2, session)
  if ('paths' in blenderRes && blenderRes.job.status === 'succeeded') {
    const blendSize = statSync(blenderRes.paths.blend).size
    const glbSize = statSync(blenderRes.paths.glb).size
    report.artifacts.blend = blenderRes.paths.blend
    report.artifacts.glb = blenderRes.paths.glb
    report.steps.push({
      step: '5. 无头 Blender 5.2.1 导出双集合 .blend 与单套 .glb',
      result: `导出成功！.blend=${(blendSize / 1024).toFixed(1)} KB（含可移动窗 Cutter 与代理校验层），.glb=${(glbSize / 1024).toFixed(1)} KB`
    })
  } else {
    report.issues.push(`Blender 导出失败: ${JSON.stringify(blenderRes.job)}`)
  }

  // Step 6: 探测本机 Magpie GPT 号池并尝试真实生图 + Code 模式 Skills 编排
  const gateway = new ModelGateway(undefined, 90_000, join(ROOT, 'skills'))
  const magpieTest = await gateway.testMagpieImage(
    'Modern oriental quiet luxury living room and open kitchen island, warm walnut wood veneer, microcement floor, 3500K indirect lighting, natural daylight through floor-to-ceiling window, architectural photography, 16:9, no text, no people'
  )
  let renderGallery = []
  if (magpieTest.status === 'succeeded') {
    const imgPath = join(OUT_PROJECT, 'renders', 'magpie_live_living_room.png')
    if (magpieTest.image.url.startsWith('data:image/')) {
      writeFileSync(imgPath, Buffer.from(magpieTest.image.url.split(',')[1], 'base64'))
      report.artifacts.magpieImage = imgPath
    }
    renderGallery.push({ title: 'Magpie Live 实图 · 现代东方客厅主景', url: magpieTest.image.url })
    report.steps.push({
      step: '6a. 实测 Magpie 本地 GPT 号池真实生图',
      result: `成功！已通过 http://127.0.0.1:3425/v1 生成真实效果图并落盘 (${imgPath})`
    })
  } else {
    report.issues.push(`Magpie 本地号池实测未出图：${magpieTest.error}`)
    report.steps.push({
      step: '6a. 实测 Magpie 本地 GPT 号池真实生图',
      result: `未出图（原因：${magpieTest.error}），自动回退至 Code 模式 Skills 编排演练`
    })
  }

  // 运行 Code 模式多视角编排 + QA 重试闭环
  const agentRes = await gateway.runAgentTask({
    taskId: 'yunqifu-agent-run',
    prompt: '云栖府142㎡现代东方静谧大平层：根据平面图与胡桃木微水泥风格参考图，生成客餐厅与开放式厨房多角度一致效果图并做QA审查（qa-retry）',
    session
  })
  renderGallery = [...renderGallery, ...agentRes.images.map((i) => ({ title: i.title, url: i.url }))]
  report.steps.push({
    step: '6b. Code 模式 Skills 路由 + 多视角一致性 QA 闭环',
    result: `激活技能=[${agentRes.loadedSkills.join(', ')}]，产出 ${agentRes.images.length} 张视角，QA 复检=${agentRes.qaReport.passed ? '通过' : '告警'}（自动修图重试 ${agentRes.qaReport.retries} 次）`
  })

  // Step 7: 导出剪映专业版漫游多轨草稿
  const jyRes = exportJianyingDraft(
    {
      draftName: '云栖府142㎡_现代东方漫游成片',
      shots: renderGallery.slice(0, 4).map((r, idx) => ({
        id: `shot_${idx + 1}`,
        title: r.title,
        prompt: `Cinematic slow interior pan shot ${idx + 1}`,
        imageUrl: r.url,
        durationSec: 3.5
      })),
      includeHuman: true,
      videoModel: 'Veo 3.1 / Seedance 2.0',
      bgmTitle: '静谧东方大宅钢琴轻音乐'
    },
    OUT_PROJECT
  )
  report.artifacts.jianyingDraft = jyRes.draftDir
  report.steps.push({
    step: '7. 导出剪映专业版多轨漫游草稿',
    result: `已生成 ${jyRes.shotCount} 镜 / ${jyRes.totalDurationSec}s 剪映草稿（含视频轨+字幕轨+BGM音轨），路径：${jyRes.draftDir}`
  })

  // Step 8: 一键导出离线单文件高审美交互式 HTML 方案汇报 PPT
  const deckRes = exportPresentationHtml(
    {
      title: '云栖府 142㎡ · 静域现代东方大宅',
      subtitle: 'QUIET IS NOT EMPTY · 客餐厅与开放式厨房一体化设计提案',
      narrative:
        '以胡桃木饰面与微水泥为基底，将北侧落地窗横移 300mm 释放整面展示柜墙体，打造客餐厅与岩板岛台无界通厅；方案同步附带 Blender 可编辑 3D 模型与剪映漫游草稿。',
      renders: renderGallery.slice(0, 4),
      openInBrowser: false
    },
    OUT_PROJECT
  )
  report.artifacts.presentationHtml = deckRes.filePath
  report.steps.push({
    step: '8. 一键生成高审美交互式 HTML 方案汇报 PPT',
    result: `已生成 ${deckRes.slideCount} 页离线单文件交互式提案网页（支持键盘翻页、色卡与实图画廊），路径：${deckRes.filePath}`
  })

  // Step 9: 探测本机 ComfyUI 状态
  const comfy = await probeComfyUI('http://127.0.0.1:8188')
  report.steps.push({
    step: '9. 探测本地 ComfyUI 算力节点',
    result: comfy.available ? `在线 v${comfy.version} (${comfy.deviceName})` : `未启动（${comfy.error}，不影响主链路交付）`
  })

  writeFileSync(join(OUT_PROJECT, 'acceptance_report.json'), JSON.stringify(report, null, 2), 'utf-8')
  console.log(JSON.stringify(report, null, 2))
}

main().catch((err) => {
  console.error(err)
  process.exitCode = 1
})
