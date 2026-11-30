import assert from 'node:assert/strict'
import http from 'node:http'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)))
const tempDir = mkdtempSync(join(tmpdir(), 'step3-verify-'))

async function loadModules() {
  const outFile = join(tempDir, 'step3-bundle.mjs')
  await build({
    entryPoints: [join(ROOT, 'src/main/gateway.ts')],
    bundle: true,
    platform: 'node',
    format: 'esm',
    outfile: outFile
  })
  return import(`file://${outFile}`)
}

async function run() {
  const { ModelGateway } = await loadModules()
  const gateway = new ModelGateway(undefined, 10_000, join(ROOT, 'skills'))

  // 1. 验证 12 个 SKILL.md 正确加载（含 Ark.art + Luw.ai 融合技能包与 DraftSeal CAD 制图技能）
  const skills = gateway.listSkills()
  assert.ok(skills.length >= 12, `Expected at least 12 skills, got ${skills.length}`)
  const ids = new Set(skills.map((s) => s.id))
  for (const expected of [
    'interior-design-director',
    'style-ref-extract-zh',
    'floorplan-to-elevation',
    'consistency-qa-loop',
    'cad-layout-bomb',
    'draftseal-cad-engineering',
    'colored-floorplan',
    'rough-room-staging',
    'remove-furniture-empty',
    'multi-material-swap',
    'cmf-material-board',
    'exterior-courtyard-redesign'
  ]) {
    assert.ok(ids.has(expected), `Missing skill: ${expected}`)
  }
  console.log(`✓ ${skills.length} 个行业 SKILL.md 加载与 Frontmatter 解析通过：${Array.from(ids).join(', ')}`)

  // 2. 验证流式事件顺序与 QA 一次通过路径
  const events1 = []
  const res1 = await gateway.runAgentTask(
    {
      taskId: 'task-normal',
      prompt: '根据平面图和风格参考图生成全屋客厅效果图',
      session: { projectId: 'p1', sessionId: 1 }
    },
    (ev) => events1.push(ev)
  )
  assert.equal(res1.status, 'completed')
  assert.equal(res1.simulationStatus, 'simulated')
  assert.equal(res1.qaReport.passed, true)
  assert.equal(res1.qaReport.retries, 0)
  assert.ok(res1.loadedSkills.includes('interior-design-director'))
  assert.ok(res1.loadedSkills.includes('style-ref-extract-zh'))
  assert.ok(res1.loadedSkills.includes('consistency-qa-loop'))
  const stages1 = events1.map((e) => e.stage)
  assert.deepEqual(stages1, ['route-skills', 'plan', 'render-batch', 'consistency-qa', 'done'])
  console.log('✓ 关键词路由、流式阶段事件顺序与多图生成通过')

  // 3. 验证一致性 QA 不达标自动触发修图重试闭环
  const events2 = []
  const res2 = await gateway.runAgentTask(
    {
      taskId: 'task-qa-retry',
      prompt: '全屋效果图多角度质检',
      simulateQaRetry: true,
      session: { projectId: 'p1', sessionId: 1 }
    },
    (ev) => events2.push(ev)
  )
  assert.equal(res2.qaReport.passed, true)
  assert.equal(res2.qaReport.retries, 1)
  assert.ok(res2.images.some((img) => img.title.includes('QA修图校正')))
  assert.equal(events2.filter((e) => e.stage === 'consistency-qa').length, 2)
  console.log('✓ 多视角一致性 QA 不达标自动触发修图重试并复检通过')

  // 4. 验证任务取消隔离
  const cancelEvents = []
  const cancelPromise = gateway.runAgentTask(
    {
      taskId: 'task-to-cancel',
      prompt: '生成一套别墅方案',
      session: { projectId: 'p1', sessionId: 1 }
    },
    (ev) => {
      cancelEvents.push(ev)
      if (ev.stage === 'route-skills') {
        gateway.cancelAgentTask('task-to-cancel')
      }
    }
  )
  await assert.rejects(cancelPromise, /cancelled/i)
  assert.equal(cancelEvents[cancelEvents.length - 1]?.stage, 'cancelled')
  console.log('✓ 任务取消 AbortController 与状态隔离通过')

  // 5. 验证 live 模式下真实对接本地模拟 DeepSeek Harness + Magpie HTTP 服务
  const tinyPngB64 =
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='
  let deepseekHits = 0
  let magpieHits = 0
  const server = http.createServer((req, res) => {
    let body = ''
    req.on('data', (chunk) => {
      body += chunk
    })
    req.on('end', () => {
      if (req.url === '/v1/chat/completions') {
        deepseekHits++
        const parsed = JSON.parse(body)
        assert.ok(parsed.messages[0].content.includes('interior-design-director'))
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: JSON.stringify({
                    shots: [
                      { title: 'Live客厅主景', prompt: 'Warm walnut minimalist living room' },
                      { title: 'Live餐厅通景', prompt: 'Warm walnut dining room matching living room' }
                    ]
                  })
                }
              }
            ]
          })
        )
        return
      }
      if (req.url === '/v1/images/generations') {
        magpieHits++
        assert.equal(req.headers['authorization'], 'Bearer magpie')
        assert.equal(req.headers['x-openai-actor-authorization'], 'magpie')
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ data: [{ b64_json: tinyPngB64 }] }))
        return
      }
      res.writeHead(404)
      res.end()
    })
  })

  await new Promise((r) => server.listen(0, '127.0.0.1', r))
  const port = server.address().port
  try {
    gateway.updateConfig({
      mode: 'live',
      deepseekHarnessEndpoint: `http://127.0.0.1:${port}/v1`,
      gptPoolEndpoint: `http://127.0.0.1:${port}/v1`
    })
    const liveRes = await gateway.runAgentTask({
      taskId: 'task-live',
      prompt: '别墅客厅与餐厅效果图方案',
      session: { projectId: 'p1', sessionId: 2 }
    })
    assert.equal(liveRes.simulationStatus, 'live')
    assert.equal(liveRes.images.length, 2)
    assert.equal(deepseekHits, 1)
    assert.equal(magpieHits, 2)
    assert.ok(liveRes.images[0].url.startsWith('data:image/png;base64,'))
    console.log('✓ Live 模式端到端对接 DeepSeek Harness + Magpie GPT 号池并发出图通过')
  } finally {
    server.close()
  }
}

run()
  .catch((err) => {
    console.error(err)
    process.exitCode = 1
  })
  .finally(() => {
    rmSync(tempDir, { recursive: true, force: true })
  })
