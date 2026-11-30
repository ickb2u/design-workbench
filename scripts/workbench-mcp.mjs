#!/usr/bin/env node
/**
 * 造境工作台（Design Workbench）标准 stdio MCP Server
 *
 * 借鉴 pascalorg/editor (MIT) 的 Agent 原生建筑建模生态，
 * 向 Codex / Claude Code / Antigravity / Cursor 暴露 4 大毫米级 3D 与施工图工具：
 *   1. create_floorplan_from_prompt  —— 一句话自动建闭合 3D 户型 + 贴墙摆家具并落盘
 *   2. audit_floorplan_delivery      —— 工程规范自动体检（门洞净宽/家具碰撞/门扇碰撞）
 *   3. export_cad_construction_suite —— 一键输出 4 张国标 CAD + 多页蓝图 PDF + 保存后重读
 *   4. export_3d_handoff_pack        —— 一键输出 SU/D5/Blender 5 件套 (.blend/.glb/.obj/.fbx/.rb)
 */

import { build } from 'esbuild'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { createInterface } from 'node:readline'
import { pathToFileURL } from 'node:url'

const ROOT = resolve(import.meta.dirname, '..')
const DEFAULT_OUT = join(ROOT, 'demo-output', 'mcp-sessions')
mkdirSync(DEFAULT_OUT, { recursive: true })

const bundleDir = mkdtempSync(join(tmpdir(), 'dw-mcp-'))
process.on('exit', () => {
  try {
    rmSync(bundleDir, { recursive: true, force: true })
  } catch {
    // ignore cleanup errors
  }
})

let modulesPromise = null
async function loadModules() {
  if (modulesPromise) return modulesPromise
  modulesPromise = (async () => {
    const load = async (rel, name) => {
      const out = join(bundleDir, `${name}.mjs`)
      await build({
        entryPoints: [join(ROOT, rel)],
        outfile: out,
        bundle: true,
        platform: 'node',
        format: 'esm',
        target: 'node20',
        packages: 'external'
      })
      return import(pathToFileURL(out).href)
    }
    return {
      nlGen: await load('src/shared/geometry/nlSceneGenerator.ts', 'nlGen'),
      auditor: await load('src/main/cad/deliveryAuditor.ts', 'auditor'),
      draftseal: await load('src/main/cad/draftsealBridge.ts', 'draftseal'),
      blender: await load('src/main/blender/headlessRunner.ts', 'blender')
    }
  })()
  return modulesPromise
}

const TOOLS = [
  {
    name: 'create_floorplan_from_prompt',
    description: '根据一句自然语言（尺寸/面积/层高/房型/家具需求）自动构建毫米级闭合 3D 户型 FloorplanSceneIR 并保存 JSON。',
    inputSchema: {
      type: 'object',
      properties: {
        prompt: { type: 'string', description: '如：建一个 12m×8m 三室两厅，层高 3.2m，主卧放 1.8m 床和衣柜，客厅放转角沙发和六人餐桌' },
        sceneId: { type: 'string', description: '可选场景 ID' },
        outputDir: { type: 'string', description: '可选输出目录' }
      },
      required: ['prompt']
    }
  },
  {
    name: 'audit_floorplan_delivery',
    description: '对指定 FloorplanSceneIR JSON 文件执行工程规范自动体检（门洞净宽、家具 0 碰撞、门扇开启 0 碰撞、主通道包络）。',
    inputSchema: {
      type: 'object',
      properties: {
        scenePath: { type: 'string', description: 'FloorplanSceneIR JSON 文件路径' },
        minDoorWidthMm: { type: 'number', description: '最小门洞净宽红线，默认 850' },
        minCorridorWidthMm: { type: 'number', description: '最小主通道净宽红线，默认 900' }
      },
      required: ['scenePath']
    }
  },
  {
    name: 'export_cad_construction_suite',
    description: '对指定 FloorplanSceneIR JSON 一键调用 DraftSeal 导出 4 张国标 CAD（平面/拆改/水电/吊顶）+ 多页蓝图 PDF + 保存后重读核验。',
    inputSchema: {
      type: 'object',
      properties: {
        scenePath: { type: 'string', description: 'FloorplanSceneIR JSON 文件路径' },
        intent: { type: 'string', description: '图纸标题说明' },
        outputDir: { type: 'string', description: '输出目录' }
      },
      required: ['scenePath']
    }
  },
  {
    name: 'export_3d_handoff_pack',
    description: '对指定 FloorplanSceneIR JSON 一键调用 Blender 导出 .blend / .glb / .obj / .fbx / import_to_sketchup.rb 全生态模型包。',
    inputSchema: {
      type: 'object',
      properties: {
        scenePath: { type: 'string', description: 'FloorplanSceneIR JSON 文件路径' },
        outputDir: { type: 'string', description: '输出目录' }
      },
      required: ['scenePath']
    }
  }
]

async function callTool(name, args = {}) {
  const mods = await loadModules()
  if (name === 'create_floorplan_from_prompt') {
    const outDir = args.outputDir ? resolve(String(args.outputDir)) : DEFAULT_OUT
    mkdirSync(outDir, { recursive: true })
    const res = mods.nlGen.generateFloorplanFromPrompt(String(args.prompt || ''), {
      sceneId: args.sceneId ? String(args.sceneId) : undefined
    })
    const scenePath = join(outDir, `${res.scene.sceneId}.json`)
    writeFileSync(scenePath, JSON.stringify(res.scene, null, 2), 'utf-8')
    return {
      ok: true,
      scenePath,
      sceneId: res.scene.sceneId,
      specs: res.specs,
      summary: res.summary
    }
  }

  if (name === 'audit_floorplan_delivery') {
    const scenePath = resolve(String(args.scenePath || ''))
    if (!existsSync(scenePath)) throw new Error(`场景文件不存在: ${scenePath}`)
    const scene = JSON.parse(readFileSync(scenePath, 'utf-8'))
    const report = mods.auditor.auditSceneDelivery(scene, {
      minDoorWidthMm: typeof args.minDoorWidthMm === 'number' ? args.minDoorWidthMm : 850,
      minCorridorWidthMm: typeof args.minCorridorWidthMm === 'number' ? args.minCorridorWidthMm : 900
    })
    return report
  }

  if (name === 'export_cad_construction_suite') {
    const scenePath = resolve(String(args.scenePath || ''))
    if (!existsSync(scenePath)) throw new Error(`场景文件不存在: ${scenePath}`)
    const scene = JSON.parse(readFileSync(scenePath, 'utf-8'))
    const outDir = args.outputDir ? resolve(String(args.outputDir)) : DEFAULT_OUT
    const res = await mods.draftseal.exportDraftSealCad(
      scene,
      outDir,
      args.intent ? String(args.intent) : undefined,
      join(ROOT, 'vendor', 'draftseal'),
      ['plan', 'demolition', 'mep', 'ceiling']
    )
    return {
      ok: true,
      outputDir: res.outputDir,
      dxfPath: res.dxfPath,
      blueprintPdfPath: res.blueprintPdfPath,
      qaPassed: res.qaPassed,
      postSaveDxfAudit: res.postSaveDxfAudit,
      specialtySheets: (res.specialtySheets ?? []).map((s) => ({
        kind: s.kind,
        title: s.title,
        dxfPath: s.dxfPath,
        summary: s.summary
      }))
    }
  }

  if (name === 'export_3d_handoff_pack') {
    const scenePath = resolve(String(args.scenePath || ''))
    if (!existsSync(scenePath)) throw new Error(`场景文件不存在: ${scenePath}`)
    const scene = JSON.parse(readFileSync(scenePath, 'utf-8'))
    const outDir = args.outputDir ? resolve(String(args.outputDir)) : join(DEFAULT_OUT, 'blender')
    const res = await mods.blender.exportBlender(scene, {
      projectId: scene.sceneId || 'mcp_project',
      sessionId: 1,
      outputDir: outDir,
      scriptPath: join(ROOT, 'scripts', 'blender_build_scene.py')
    })
    return res
  }

  throw new Error(`Unknown tool: ${name}`)
}

function send(msg) {
  process.stdout.write(JSON.stringify(msg) + '\n')
}

const rl = createInterface({ input: process.stdin, crlfDelay: Infinity })
rl.on('line', async (line) => {
  const trimmed = line.trim()
  if (!trimmed) return
  let req
  try {
    req = JSON.parse(trimmed)
  } catch {
    return
  }
  const id = req.id
  try {
    if (req.method === 'initialize') {
      send({
        jsonrpc: '2.0',
        id,
        result: {
          protocolVersion: '2024-11-05',
          capabilities: { tools: {} },
          serverInfo: { name: 'design-workbench-mcp', version: '1.0.0' }
        }
      })
      return
    }
    if (req.method === 'notifications/initialized') {
      return
    }
    if (req.method === 'tools/list') {
      send({ jsonrpc: '2.0', id, result: { tools: TOOLS } })
      return
    }
    if (req.method === 'tools/call') {
      const result = await callTool(req.params?.name, req.params?.arguments ?? {})
      send({
        jsonrpc: '2.0',
        id,
        result: { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] }
      })
      return
    }
    if (id !== undefined) {
      send({ jsonrpc: '2.0', id, error: { code: -32601, message: `Method not found: ${req.method}` } })
    }
  } catch (err) {
    if (id !== undefined) {
      send({
        jsonrpc: '2.0',
        id,
        error: { code: -32000, message: err instanceof Error ? err.message : String(err) }
      })
    }
  }
})
