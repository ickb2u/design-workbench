/**
 * KAKA 全长板补齐自动化验收测试：
 * 1. 4 阶段集成式多列工作流引擎（结构白模 → 软装体量深化 → 风格参考「排除布局」+ 单列覆写 → 反 CG / 色彩渗透 GI 精修 + 图1同步）
 * 2. 本地 ffmpeg 空间漫游混剪视频合成（0.5s 叠化转场）+ 智能抽帧拆解 & 批量分镜前缀
 * 3. 18 个行业标准 SKILL.md 完整就绪核验
 */

import assert from 'node:assert/strict'
import { build } from 'esbuild'
import { existsSync, mkdirSync, readdirSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const ROOT = resolve(import.meta.dirname, '..')
const BUNDLE_DIR = join(ROOT, 'demo-output', '.bundle-kaka-parity')
const OUT_DIR = join(ROOT, 'demo-output', 'kaka-parity-verify')
mkdirSync(BUNDLE_DIR, { recursive: true })
mkdirSync(OUT_DIR, { recursive: true })

async function loadTs(entryRel, name) {
  const out = join(BUNDLE_DIR, `${name}.mjs`)
  await build({
    entryPoints: [join(ROOT, entryRel)],
    outfile: out,
    bundle: true,
    platform: 'node',
    format: 'esm',
    target: 'node20',
    packages: 'external'
  })
  return import(pathToFileURL(out).href)
}

const pipe = await loadTs('src/shared/workflow/integratedPipeline.ts', 'pipe')
const vid = await loadTs('src/main/video/videoBreakdown.ts', 'vid')

// 1. 验证 4 阶段集成工作流引擎
const cols = pipe.createInitialColumns(6)
assert.equal(cols.length, 6)
const clayP = pipe.buildClayPrompt('客厅', [{ id: 1, label: '落地窗', x: 0.2, y: 0.2, w: 0.2, h: 0.2 }])
assert.ok(clayP.includes('素模白膜渲染') && clayP.includes('#1 落地窗'))
const softP = pipe.buildSoftFurnishingClayPrompt('客厅', '梦幻帘、人字拼木地板、线性灯')
assert.ok(softP.includes('梦幻帘') && softP.includes('monochrome matte clay'))
const styleP = pipe.buildStyleExtractNoLayoutPrompt('烟熏橡木与黑白根奢石', '厨房', '厨房偏冷灰岩板')
assert.ok(styleP.includes('排除参考图布局') && styleP.includes('厨房偏冷灰岩板'))
const giP = pipe.buildAntiCgRefinementPrompt('客厅')
assert.ok(giP.includes('ELIMINATE all CG') && giP.includes('色彩渗透'))
cols[0].styleOverrideNote = '统一冷灰岩板'
const synced = pipe.syncGlobalSettingsFromFirstColumn(cols)
assert.equal(synced[5].styleOverrideNote, '统一冷灰岩板')
console.log('✓ [1/3] 4 阶段集成工作流引擎 + 标记模式 + 排除布局 + 反 CG/GI 精修 + 图1同步全部通过')

// 2. 验证真实 ffmpeg 0.5s 叠化空间漫游视频合成 + 视频智能抽帧拆解 + 批量前缀
const rendersDir = join(ROOT, 'demo-output', 'villa-1f-challenge', 'renders')
const imgs = [
  join(rendersDir, '01_reception.png'),
  join(rendersDir, '02_dining.png'),
  join(rendersDir, '03_kitchen.png'),
  join(rendersDir, '07_front_courtyard.png')
]
for (const p of imgs) assert.ok(existsSync(p), `缺少效果图: ${p}`)

const mp4Out = join(OUT_DIR, 'villa_1f_walkthrough_0.5s_xfade.mp4')
const assembled = await vid.assembleWalkthroughVideo(imgs, mp4Out, {
  shotDurationSec: 2.5,
  fadeSec: 0.5,
  width: 1280,
  height: 720
})
assert.ok(existsSync(mp4Out) && statSync(mp4Out).size > 50_000)
assert.equal(assembled.shotCount, 4)

const kfDir = join(OUT_DIR, 'extracted_keyframes')
const broken = await vid.extractVideoKeyframes(mp4Out, kfDir, { intervalSec: 2, maxFrames: 6 })
assert.ok(broken.shots.length >= 3, `应至少抽帧 3 张，实际 ${broken.shots.length}`)
const prefixed = vid.applyStoryboardBatchPrefix(broken.shots, '【意式轻奢·3000K暖光】')
assert.ok(prefixed.every((s) => s.prompt.startsWith('【意式轻奢·3000K暖光】')))
console.log(
  `✓ [2/3] ffmpeg 0.5s 叠化漫游成片 (${(assembled.fileBytes / 1024).toFixed(0)} KB, ${assembled.totalDurationSec}s) + 智能抽帧 (${broken.shots.length} 帧) + 批量前缀通过`
)

// 3. 验证 18 个行业技能齐全
const skillDirs = readdirSync(join(ROOT, 'skills')).filter((d) => existsSync(join(ROOT, 'skills', d, 'SKILL.md')))
assert.ok(skillDirs.length >= 18, `应至少有 18 个 SKILL.md，当前 ${skillDirs.length}`)
console.log(`✓ [3/3] 行业技能库已扩充至 ${skillDirs.length} 个标准 SKILL.md`)

console.log('\n🎉 3/3 全部通过！KAKA 全部长板已完整内化并超越。')
