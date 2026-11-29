import assert from 'node:assert/strict'
import { existsSync, mkdirSync, rmSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)))
const OUT_DIR = join(ROOT, 'demo-output', 'starbay-185-draftseal')
const BUNDLE_DIR = join(ROOT, 'demo-output', '.bundle-draftseal')
rmSync(OUT_DIR, { recursive: true, force: true })
mkdirSync(OUT_DIR, { recursive: true })
mkdirSync(BUNDLE_DIR, { recursive: true })

async function run() {
  const outFile = join(BUNDLE_DIR, 'draftseal.mjs')
  await build({
    entryPoints: [join(ROOT, 'src/main/cad/draftsealBridge.ts')],
    bundle: true,
    platform: 'node',
    format: 'esm',
    outfile: outFile
  })
  const { probeDraftSeal, exportDraftSealCad } = await import(`file://${outFile}`)

  const draftSealRoot = join(ROOT, 'vendor', 'draftseal')
  const probe = await probeDraftSeal(draftSealRoot)
  assert.equal(probe.available, true, `DraftSeal probe failed: ${probe.available ? '' : probe.error}`)
  console.log(`✓ DraftSeal 探测通过：v${probe.version} · ezdxf ${probe.ezdxfVersion} · ${probe.transport}`)

  const starbayScene = {
    schemaVersion: 1,
    sceneId: 'starbay-185',
    revision: 2,
    coordinates: { unit: 'mm', handedness: 'right', plane: 'XY', up: '+Z', origin: 'local' },
    source: { assetId: 'starbay-dxf', calibrationRevision: 1 },
    level: { levelId: '18F', elevationMm: 0 },
    vertices: [
      { vertexId: 'v1', xMm: 0, yMm: 0 },
      { vertexId: 'v2', xMm: 8600, yMm: 0 },
      { vertexId: 'v3', xMm: 8600, yMm: 6200 },
      { vertexId: 'v4', xMm: 0, yMm: 6200 },
      { vertexId: 'v-t-north', xMm: 4600, yMm: 6200 },
      { vertexId: 'v-closet-end', xMm: 4600, yMm: 2600 }
    ],
    walls: [
      { wallId: 'w-south', startVertexId: 'v1', endVertexId: 'v2', thicknessMm: 240, heightMm: 3000 },
      { wallId: 'w-east', startVertexId: 'v2', endVertexId: 'v3', thicknessMm: 240, heightMm: 3000 },
      { wallId: 'w-north', startVertexId: 'v3', endVertexId: 'v-t-north', thicknessMm: 240, heightMm: 3000 },
      { wallId: 'w-north-west', startVertexId: 'v-t-north', endVertexId: 'v4', thicknessMm: 240, heightMm: 3000 },
      { wallId: 'w-west', startVertexId: 'v4', endVertexId: 'v1', thicknessMm: 240, heightMm: 3000 },
      { wallId: 'w-closet-divider', startVertexId: 'v-t-north', endVertexId: 'v-closet-end', thicknessMm: 150, heightMm: 3000 }
    ],
    openings: [
      { openingId: 'win-bay', wallId: 'w-north', kind: 'window', startMm: 800, endMm: 3200, bottomMm: 500, topMm: 2600 },
      { openingId: 'door-main', wallId: 'w-west', kind: 'door', startMm: 4200, endMm: 5200, bottomMm: 0, topMm: 2200 }
    ],
    furnitureBoxes: [],
    cameras: []
  }

  const res = await exportDraftSealCad(
    starbayScene,
    OUT_DIR,
    '星河湾 185㎡ 18F 法式中古主卧+衣帽间改造平面施工图',
    draftSealRoot
  )
  assert.ok(existsSync(res.dxfPath), 'plan.dxf should exist')
  assert.ok(existsSync(res.previewPath), 'preview.png should exist')
  assert.ok(existsSync(res.qaPath), 'qa.json should exist')
  const dxfKb = (statSync(res.dxfPath).size / 1024).toFixed(1)
  const pngKb = (statSync(res.previewPath).size / 1024).toFixed(1)
  console.log(`✓ 星河湾 185㎡ 国标施工图实机生成通过：plan.dxf (${dxfKb} KB) · preview.png (${pngKb} KB) · QA=${res.qaPassed ? 'PASS' : `${res.qaIssueCount} issues`}`)
  console.log(`  输出目录：${res.outputDir}`)
}

run().catch((err) => {
  console.error(err)
  process.exitCode = 1
})
