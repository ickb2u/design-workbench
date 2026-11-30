import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

const ROOT = resolve(import.meta.dirname, '..')
const tmpOut = mkdtempSync(join(tmpdir(), 'dw-mcp-verify-'))

function runMcpSession(requests) {
  return new Promise((resolvePromise, rejectPromise) => {
    const child = spawn(process.execPath, [join(ROOT, 'scripts', 'workbench-mcp.mjs')], {
      cwd: ROOT,
      stdio: ['pipe', 'pipe', 'pipe']
    })
    const responses = []
    let stderr = ''
    let buffer = ''

    child.stdout.setEncoding('utf8').on('data', (chunk) => {
      buffer += chunk
      const lines = buffer.split('\n')
      buffer = lines.pop() ?? ''
      for (const line of lines) {
        if (!line.trim()) continue
        responses.push(JSON.parse(line))
      }
      if (responses.length >= requests.filter((r) => r.id !== undefined).length) {
        child.stdin.end()
      }
    })
    child.stderr.setEncoding('utf8').on('data', (chunk) => {
      stderr += chunk
    })
    child.on('error', rejectPromise)
    child.on('close', (code) => {
      if (code !== 0) rejectPromise(new Error(`MCP exited ${code}: ${stderr}`))
      else resolvePromise(responses)
    })

    for (const req of requests) {
      child.stdin.write(JSON.stringify(req) + '\n')
    }
  })
}

try {
  // 1. 测试 MCP 协议握手 + tools/list + create_floorplan_from_prompt
  const res1 = await runMcpSession([
    { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2024-11-05', capabilities: {}, clientInfo: { name: 'verify', version: '1.0' } } },
    { jsonrpc: '2.0', method: 'notifications/initialized' },
    { jsonrpc: '2.0', id: 2, method: 'tools/list' },
    {
      jsonrpc: '2.0',
      id: 3,
      method: 'tools/call',
      params: {
        name: 'create_floorplan_from_prompt',
        arguments: {
          prompt: '建一个 12m×8m 三室两厅，层高 3.2m，客厅放转角沙发、六人餐桌和岛台，主卧放 1.8m 床和衣柜，次卧放婴儿床',
          sceneId: 'mcp_test_12x8',
          outputDir: tmpOut
        }
      }
    }
  ])

  assert.equal(res1[0].result.serverInfo.name, 'design-workbench-mcp')
  assert.equal(res1[1].result.tools.length, 4, 'MCP Server 应暴露 4 个核心建模与交付工具')
  const created = JSON.parse(res1[2].result.content[0].text)
  assert.equal(created.ok, true)
  assert.equal(created.specs.widthMm, 12000)
  assert.equal(created.specs.depthMm, 8000)
  assert.equal(created.specs.heightMm, 3200)
  assert.ok(existsSync(created.scenePath), 'MCP 生成的场景 JSON 应已落盘')
  console.log(`✓ MCP Server 握手与一句话建 3D 通过：${created.summary}`)

  // 2. 通过 MCP 调用 audit_floorplan_delivery + export_cad_construction_suite
  const res2 = await runMcpSession([
    {
      jsonrpc: '2.0',
      id: 10,
      method: 'tools/call',
      params: {
        name: 'audit_floorplan_delivery',
        arguments: { scenePath: created.scenePath, minDoorWidthMm: 850, minCorridorWidthMm: 900 }
      }
    },
    {
      jsonrpc: '2.0',
      id: 11,
      method: 'tools/call',
      params: {
        name: 'export_cad_construction_suite',
        arguments: { scenePath: created.scenePath, intent: 'MCP一句话建3D测试套图', outputDir: tmpOut }
      }
    }
  ])

  const audit = JSON.parse(res2[0].result.content[0].text)
  assert.equal(audit.overallPassed, true, `MCP 工程体检未全通过: ${JSON.stringify(audit.checks)}`)
  console.log(`✓ MCP 工程规范自动体检通过：${audit.passedCount}/${audit.totalCount} (100% PASS)`)

  const cad = JSON.parse(res2[1].result.content[0].text)
  assert.equal(cad.ok, true)
  assert.equal(cad.qaPassed, true)
  assert.ok(cad.blueprintPdfPath && existsSync(cad.blueprintPdfPath))
  assert.equal(cad.postSaveDxfAudit.every((x) => x.ok), true)
  console.log(`✓ MCP 一键导出 4 张国标 CAD + 蓝图 PDF + 4/4 保存后重读核验通过`)
} finally {
  rmSync(tmpOut, { recursive: true, force: true })
}
