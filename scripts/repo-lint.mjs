#!/usr/bin/env node
/**
 * Zero-dependency Policy-as-Code & Architecture Linter for Design Workbench.
 * Rules: L1..L9 (skills schema, cross-refs, dead paths, Apple/4-skin CSS, IPC/XSS/Esc, stale drift/CI, video/retry, strict session IPC, shared rasterDataUrl & pruned docs).
 * Usage: node scripts/repo-lint.mjs [--strict-docs]
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { basename, join, relative, resolve } from 'node:path'
import { performance } from 'node:perf_hooks'
import { fileURLToPath } from 'node:url'

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)))
const STRICT_DOCS = process.argv.includes('--strict-docs')

const violations = []
const stats = {}

function addViolation(rule, file, detail, line) {
  const rel = file ? relative(ROOT, resolve(ROOT, file)).replace(/\\/g, '/') : ''
  const loc = rel ? (line ? `${rel}:${line}` : rel) : ''
  violations.push({ rule, loc, detail })
  stats[rule] = (stats[rule] ?? 0) + 1
}

function walkFiles(dir, opts = {}) {
  const { exts = null, ignoreDirs = new Set(['node_modules', 'out', 'vendor', '.git', '.omx', 'demo-output', 'build', 'resources']) } = opts
  const absDir = resolve(ROOT, dir)
  if (!existsSync(absDir)) return []
  const out = []
  const stack = [absDir]
  while (stack.length > 0) {
    const cur = stack.pop()
    for (const ent of readdirSync(cur, { withFileTypes: true })) {
      if (ent.name === '.DS_Store') continue
      const full = join(cur, ent.name)
      if (ent.isDirectory()) {
        if (!ignoreDirs.has(ent.name)) stack.push(full)
      } else if (!exts || exts.some((e) => ent.name.endsWith(e))) {
        out.push(full)
      }
    }
  }
  return out.sort()
}

function parseFrontmatter(markdown) {
  const match = markdown.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/)
  if (!match) return null
  const meta = {}
  let currentArrayKey = null
  for (const rawLine of match[1].split(/\r?\n/)) {
    const line = rawLine.trim()
    if (!line || line.startsWith('#')) continue
    const item = line.match(/^-\s+(.*)$/)
    if (item && currentArrayKey && Array.isArray(meta[currentArrayKey])) {
      meta[currentArrayKey].push(item[1].trim().replace(/^['"]|['"]$/g, ''))
      continue
    }
    const kv = line.match(/^([a-zA-Z0-9_-]+):\s*(.*)$/)
    if (!kv) continue
    const [, key, val] = kv
    if (val === '') {
      meta[key] = []
      currentArrayKey = key
    } else {
      meta[key] = val.trim().replace(/^['"]|['"]$/g, '')
      currentArrayKey = null
    }
  }
  return { meta, body: match[2].trim() }
}

function lineNumberAt(text, index) {
  return text.slice(0, index).split('\n').length
}

// ============================================================================
// L1 · Runtime Skill Schema & Dev-Skill Isolation
// ============================================================================
const FORBIDDEN_RUNTIME_SKILLS = new Set(['apple-design-engineering'])
const validSkillIds = new Set()

function checkL1() {
  const skillsRoot = resolve(ROOT, 'skills')
  if (!existsSync(skillsRoot)) {
    addViolation('L1', 'skills', 'Missing skills/ directory')
    return
  }
  for (const ent of readdirSync(skillsRoot, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    if (!ent.isDirectory()) continue
    const dir = ent.name
    const skillFile = join(skillsRoot, dir, 'SKILL.md')
    if (FORBIDDEN_RUNTIME_SKILLS.has(dir)) {
      addViolation('L1', `skills/${dir}`, `Coding-agent dev skill "${dir}" is forbidden inside runtime skills/ (enforce rules via scripts/repo-lint.mjs instead)`)
      continue
    }
    if (!existsSync(skillFile)) {
      addViolation('L1', `skills/${dir}`, 'Missing SKILL.md inside skill directory')
      continue
    }
    const parsed = parseFrontmatter(readFileSync(skillFile, 'utf8'))
    if (!parsed) {
      addViolation('L1', skillFile, 'Missing YAML frontmatter delimited by ---', 1)
      continue
    }
    const { meta, body } = parsed
    let ok = true
    if (typeof meta.id !== 'string' || !meta.id.trim()) {
      addViolation('L1', skillFile, 'Frontmatter missing non-empty `id` field', 1); ok = false
    } else if (meta.id !== dir) {
      addViolation('L1', skillFile, `Frontmatter id "${meta.id}" must equal directory name "${dir}"`, 1); ok = false
    }
    if (typeof meta.name !== 'string' || !meta.name.trim()) {
      addViolation('L1', skillFile, 'Frontmatter missing non-empty `name` field', 1); ok = false
    }
    if (typeof meta.description !== 'string' || !meta.description.trim()) {
      addViolation('L1', skillFile, 'Frontmatter missing non-empty `description` field', 1); ok = false
    }
    if (!Array.isArray(meta.triggers) || meta.triggers.filter((t) => t.trim()).length < 1) {
      addViolation('L1', skillFile, 'Frontmatter must define `triggers` with >= 1 keyword', 1); ok = false
    }
    if (!Array.isArray(meta.stages) || meta.stages.filter((s) => s.trim()).length < 1) {
      addViolation('L1', skillFile, 'Frontmatter must define `stages` with >= 1 stage', 1); ok = false
    }
    if (!body) {
      addViolation('L1', skillFile, 'SKILL.md body must not be empty', 1); ok = false
    }
    if (ok) validSkillIds.add(dir)
    else validSkillIds.add(dir) // still exists on disk for L2 distinction unless forbidden
  }
}

// ============================================================================
// L2 · Skill ID Cross-Reference Sync
// ============================================================================
function checkL2() {
  const extractors = [
    {
      file: 'src/shared/workflow/workshopPresets.ts',
      extract(txt) {
        const refs = []
        const reRow = /,\s*'(?:多视角一致|全案交付|光影与换材|商业与门头|视频漫游)',\s*'([a-z0-9-]+)'\s*,/g
        for (const m of txt.matchAll(reRow)) refs.push({ id: m[1], line: lineNumberAt(txt, m.index) })
        const reObj = /\bskillId\s*:\s*'([a-z0-9-]+)'/g
        for (const m of txt.matchAll(reObj)) refs.push({ id: m[1], line: lineNumberAt(txt, m.index) })
        return refs
      }
    },
    {
      file: 'src/renderer/src/components/CodeModePanel.tsx',
      extract(txt) {
        const refs = []
        for (const m of txt.matchAll(/\bskill\s*:\s*'([a-z0-9-]+)'/g)) {
          refs.push({ id: m[1], line: lineNumberAt(txt, m.index) })
        }
        return refs
      }
    },
    {
      file: 'src/renderer/src/components/OnboardingGuideModal.tsx',
      extract(txt) {
        const refs = []
        const block = txt.match(/const SKILL_GROUPS[\s\S]*?\n\]\n/)
        if (block) {
          const baseIdx = block.index
          for (const m of block[0].matchAll(/\[\s*'([a-z0-9-]+)'\s*,/g)) {
            refs.push({ id: m[1], line: lineNumberAt(txt, baseIdx + m.index) })
          }
        }
        for (const m of txt.matchAll(/（([a-z0-9]+(?:-[a-z0-9]+){2,})）/g)) {
          refs.push({ id: m[1], line: lineNumberAt(txt, m.index) })
        }
        return refs
      }
    },
    {
      file: 'src/renderer/src/components/AssetPackAndBomModal.tsx',
      extract(txt) {
        const refs = []
        for (const m of txt.matchAll(/sendCodePrompt\([^)]*?,\s*'([a-z0-9-]+)'\s*\)/g)) {
          refs.push({ id: m[1], line: lineNumberAt(txt, m.index) })
        }
        return refs
      }
    },
    {
      file: 'src/renderer/src/store/useWorkbenchStore.ts',
      extract(txt) {
        const refs = []
        for (const m of txt.matchAll(/loadedSkills\s*:\s*\[([^\]]+)\]/g)) {
          const baseIdx = m.index
          for (const inner of m[1].matchAll(/'([a-z0-9-]+)'/g)) {
            refs.push({ id: inner[1], line: lineNumberAt(txt, baseIdx) })
          }
        }
        return refs
      }
    },
    {
      file: 'src/main/harness/agentOrchestrator.ts',
      extract(txt) {
        const refs = []
        for (const m of txt.matchAll(/renderShots\([^;]*?,\s*'([a-z0-9-]+)'\s*,/g)) {
          refs.push({ id: m[1], line: lineNumberAt(txt, m.index) })
        }
        for (const m of txt.matchAll(/routeSkills\([^,]+,\s*'([a-z0-9-]+)'\s*\)/g)) {
          refs.push({ id: m[1], line: lineNumberAt(txt, m.index) })
        }
        return refs
      }
    },
    {
      file: 'src/main/skills/skillRegistry.ts',
      extract(txt) {
        const refs = []
        for (const m of txt.matchAll(/byId\.get\(\s*'([a-z0-9-]+)'\s*\)/g)) {
          refs.push({ id: m[1], line: lineNumberAt(txt, m.index) })
        }
        return refs
      }
    }
  ]

  for (const { file, extract } of extractors) {
    const abs = resolve(ROOT, file)
    if (!existsSync(abs)) {
      addViolation('L2', file, 'Expected cross-reference target file does not exist')
      continue
    }
    const txt = readFileSync(abs, 'utf8')
    const refs = extract(txt)
    if (refs.length === 0) {
      addViolation('L2', file, 'Extracted 0 skill IDs — check extractor regex or file structure')
      continue
    }
    for (const ref of refs) {
      if (FORBIDDEN_RUNTIME_SKILLS.has(ref.id) || !validSkillIds.has(ref.id)) {
        addViolation('L2', file, `Referenced skill ID "${ref.id}" does not exist in runtime skills/`, ref.line)
      }
    }
  }
}

// ============================================================================
// L3 · Zero Dead Paths & Empty Orphan Dirs
// ============================================================================
function checkL3() {
  const agentsPath = resolve(ROOT, 'AGENTS.md')
  if (!existsSync(agentsPath)) {
    addViolation('L3', 'AGENTS.md', 'Root AGENTS.md is missing')
  } else {
    const bytes = statSync(agentsPath).size
    if (bytes > 1300) {
      addViolation('L3', 'AGENTS.md', `AGENTS.md is ${bytes} bytes (must be <= 1300 bytes)`)
    }
  }

  const mdFiles = walkFiles('.', { exts: ['.md'] }).filter((abs) => {
    const rel = relative(ROOT, abs).replace(/\\/g, '/')
    if (rel === 'CHANGELOG.md' || rel.startsWith('docs/manual/')) return false
    return true
  })

  for (const abs of mdFiles) {
    const lines = readFileSync(abs, 'utf8').split(/\r?\n/)
    lines.forEach((line, idx) => {
      const lineNo = idx + 1
      for (const m of line.matchAll(/`((?:src|scripts|specs)\/[^`\s,'")]+)`/g)) {
        const raw = m[1].replace(/[#:?].*$/, '').replace(/[),.;:]+$/, '')
        if (!raw) continue
        if (/[*{}]/.test(raw)) {
          const prefix = raw.split(/[*{}]/)[0].replace(/\/+$/, '')
          if (prefix && !existsSync(resolve(ROOT, prefix))) {
            addViolation('L3', abs, `Dead glob base path \`${m[1]}\``, lineNo)
          }
        } else if (!existsSync(resolve(ROOT, raw))) {
          addViolation('L3', abs, `Dead repo path \`${m[1]}\` does not exist`, lineNo)
        }
      }
      if (/`validate_white\.mjs`/.test(line)) {
        addViolation('L3', abs, 'Unqualified `validate_white.mjs` — use full path `scripts/cad-to-3d/validate_white.mjs`', lineNo)
      }
    })
  }

  // Empty orphan dirs under src/ (explicitly catches empty src/main/workflow/)
  const checkEmptyDirs = (dir) => {
    const entries = readdirSync(dir, { withFileTypes: true }).filter((e) => e.name !== '.DS_Store')
    if (entries.length === 0) {
      addViolation('L3', dir, 'Empty orphan directory under src/ — remove it')
      return
    }
    for (const ent of entries) {
      if (ent.isDirectory()) checkEmptyDirs(join(dir, ent.name))
    }
  }
  const srcRoot = resolve(ROOT, 'src')
  if (existsSync(srcRoot)) checkEmptyDirs(srcRoot)
}

// ============================================================================
// L4 · Executable Apple Design Engineering & 4-Skin CSS Discipline
// ============================================================================
function checkL4() {
  const CANVAS_DRAW_ALLOW_FILES = new Set(['MoodboardStudioModal.tsx', 'WalkthroughStudioModal.tsx'])
  const DARK_HEX_RE = /#(09090b|0e0e12|141518|15151a|1d1d24)\b/i
  const BAD_OPACITY_RE = /(?:^|[\s"'`])(?:[a-z0-9-]+:)*(?:bg|text|border|ring|from|to|via|divide|placeholder|fill|stroke|shadow|outline|decoration|accent|caret)-[a-z0-9[\]#_-]+\/(?:12|72|78|92)(?![0-9])/i
  const BAD_SPACING_RE = /\b(?:w-22|h-18|h-30|w-4\.5)\b/

  for (const abs of walkFiles('src/renderer/src', { exts: ['.ts', '.tsx', '.css'] })) {
    const fileBase = basename(abs)
    const isTsx = abs.endsWith('.tsx')
    const lines = readFileSync(abs, 'utf8').split(/\r?\n/)
    lines.forEach((line, idx) => {
      const lineNo = idx + 1
      if (/\btransition-all\b|transition\s*:\s*all\b/i.test(line)) {
        addViolation('L4', abs, 'Forbidden `transition-all` / `transition: all` — specify explicit properties (e.g. `transition-colors`, `transition-[width]`)', lineNo)
      }
      if (/\bscale-0\b|scale\(\s*0(?:\s*,\s*0)?\s*\)/.test(line)) {
        addViolation('L4', abs, 'Forbidden `scale-0` / `scale(0)` — start from >= 0.94 with opacity', lineNo)
      }
      if (/\bease-in\b(?!-out)/.test(line)) {
        addViolation('L4', abs, 'Forbidden bare `ease-in` — use `ease-out`, `ease-in-out`, or `var(--ease-out)`', lineNo)
      }
      if (isTsx && DARK_HEX_RE.test(line)) {
        const isCanvasDraw = CANVAS_DRAW_ALLOW_FILES.has(fileBase) && /\bctx\b|\bfillStyle\b|\bstrokeStyle\b|\baddColorStop\b/.test(line)
        if (!isCanvasDraw) {
          addViolation('L4', abs, `Hardcoded dark surface hex (${line.match(DARK_HEX_RE)?.[0]}) in TSX — use 4-skin CSS tokens or semantic classes`, lineNo)
        }
      }
      if (!abs.endsWith('.css')) {
        if (BAD_OPACITY_RE.test(line)) {
          addViolation('L4', abs, 'Invalid Tailwind v3 opacity scale (`/12`, `/72`, `/78`, `/92`) — use standard steps (`/10`, `/15`, `/70`, `/75`, `/80`, `/90`)', lineNo)
        }
        if (BAD_SPACING_RE.test(line)) {
          addViolation('L4', abs, 'Invalid Tailwind v3 spacing utility (`w-22`, `h-18`, `h-30`, `w-4.5`)', lineNo)
        }
      }
    })
  }

  const twPath = resolve(ROOT, 'tailwind.config.js')
  if (!existsSync(twPath) || !/darkMode\s*:\s*['"]class['"]/.test(readFileSync(twPath, 'utf8'))) {
    addViolation('L4', 'tailwind.config.js', "tailwind.config.js must declare `darkMode: 'class'`")
  }

  const cssPath = resolve(ROOT, 'src/renderer/src/index.css')
  if (!existsSync(cssPath)) {
    addViolation('L4', 'src/renderer/src/index.css', 'Missing src/renderer/src/index.css')
  } else {
    const css = readFileSync(cssPath, 'utf8')
    for (const token of [':root', 'emerald-gallery', 'graphite-cyan', 'ivory-studio', '--ease-out', '--ease-in-out', '--ease-drawer', 'prefers-reduced-motion', 'prefers-reduced-transparency']) {
      if (!css.includes(token)) {
        addViolation('L4', 'src/renderer/src/index.css', `Missing required 4-skin / Apple motion token or media query: ${token}`)
      }
    }
  }
}

// ============================================================================
// L5 · IPC Session Atomicity, Single Escape Dispatcher & Zero `.innerHTML` XSS
// ============================================================================
function checkL5() {
  for (const abs of walkFiles('src/main/presentation', { exts: ['.ts'] })) {
    const lines = readFileSync(abs, 'utf8').split(/\r?\n/)
    lines.forEach((line, idx) => {
      if (/\.innerHTML\b/.test(line)) {
        addViolation('L5', abs, 'Forbidden `.innerHTML` in presentation builder (XSS risk — use textContent / DOM APIs)', idx + 1)
      }
    })
  }

  const CAPTURE_GUARD_MODALS = new Set(['Studio3DModal.tsx', 'IntegratedWorkflowModal.tsx'])
  for (const abs of walkFiles('src/renderer/src/components', { exts: ['.tsx'] })) {
    const name = basename(abs)
    if (!name.endsWith('Modal.tsx')) continue
    const txt = readFileSync(abs, 'utf8')
    if (CAPTURE_GUARD_MODALS.has(name)) {
      if (!/window\.addEventListener\(\s*['"]keydown['"]\s*,[^)]*,\s*true\s*\)/.test(txt)) {
        addViolation('L5', abs, 'Sub-state Escape guard modal must register keydown in capture phase (`true`)')
      }
      continue
    }
    const kdRe = /window\.addEventListener\(\s*['"]keydown['"]\s*,\s*([^,)]+)(?:,\s*([^)]+))?\)/g
    for (const m of txt.matchAll(kdRe)) {
      const captureArg = (m[2] ?? '').trim()
      const isCapture = captureArg === 'true' || /capture\s*:\s*true/.test(captureArg)
      if (isCapture) continue
      const start = Math.max(0, m.index - 1500)
      const snippet = txt.slice(start, m.index + m[0].length)
      const effectStart = snippet.lastIndexOf('useEffect(')
      const scope = effectStart >= 0 ? snippet.slice(effectStart) : snippet
      if (/['"]Escape['"]/.test(scope) || /\b(?:setSopModalOpen|setDeliveryModalOpen|setMoodboardModalOpen|onClose)\s*\(/.test(scope)) {
        addViolation('L5', abs, 'Modal must not register bubble-phase Escape/close keydown listener — use single dispatcher in App.tsx', lineNumberAt(txt, m.index))
      }
    }
  }

  const appPath = resolve(ROOT, 'src/renderer/src/App.tsx')
  if (!existsSync(appPath)) {
    addViolation('L5', 'src/renderer/src/App.tsx', 'Missing src/renderer/src/App.tsx')
  } else {
    const appTxt = readFileSync(appPath, 'utf8')
    if (!/e\.key\s*!==\s*['"]Escape['"]/.test(appTxt) || !/window\.addEventListener\(\s*['"]keydown['"]/.test(appTxt)) {
      addViolation('L5', 'src/renderer/src/App.tsx', 'App.tsx must host the single global Escape keydown dispatcher')
    }
  }

  const mainIdxPath = resolve(ROOT, 'src/main/index.ts')
  if (!existsSync(mainIdxPath)) {
    addViolation('L5', 'src/main/index.ts', 'Missing src/main/index.ts')
  } else {
    const txt = readFileSync(mainIdxPath, 'utf8')
    const handleRe = /ipcMain\.handle\(\s*'([^']+)'/g
    const matches = [...txt.matchAll(handleRe)]
    let checked = 0
    for (let i = 0; i < matches.length; i++) {
      const channel = matches[i][1]
      const start = matches[i].index
      const end = i + 1 < matches.length ? matches[i + 1].index : txt.length
      const body = txt.slice(start, end)
      if (/^workspace:(?:export(?!Blender)|inpaint|assemble|colorize|renderWalkthrough)/i.test(channel)) {
        checked++
        if (!/\b(?:withVerifiedProject|resolveVerifiedProjectDir)\b/.test(body)) {
          addViolation('L5', 'src/main/index.ts', `IPC handler "${channel}" must guard project directory via withVerifiedProject or resolveVerifiedProjectDir`, lineNumberAt(txt, start))
        }
      }
    }
    if (checked < 10) {
      addViolation('L5', 'src/main/index.ts', `Expected >= 10 guarded export/inpaint/assemble/colorize IPC handlers, found ${checked}`)
    }
  }
}

// ============================================================================
// L6 · Stale UI/Skill Drift Ban & CI Sync
// ============================================================================
function checkL6() {
  const BANNED_PATTERNS = [
    { label: 'assetPackManager.ts', re: /\bassetPackManager\.ts\b/ },
    { label: 'gridProcessor.ts', re: /\bgridProcessor\.ts\b/ },
    { label: 'galleryMaquettePreset.ts', re: /\bgalleryMaquettePreset\.ts\b/ },
    { label: 'userData/asset-packs/', re: /userData\/asset-packs\// },
    { label: '≤3MB 微信 PDF', re: /≤\s*3\s*MB\s*微信(?:\s*PDF|暗黑画廊)?|3MB\s*微信(?:提案|分享版)?\s*PDF/i },
    { label: '6 大一键工坊', re: /6\s*大一键工坊/ },
    { label: '资产 & BOM', re: /资产\s*&\s*BOM/ },
    { label: '提案 PPT (non-PPTX)', re: /提案\s*PPT(?!X)/ }
  ]

  for (const dir of ['src', 'skills']) {
    for (const abs of walkFiles(dir, { exts: ['.ts', '.tsx', '.md', '.css'] })) {
      const lines = readFileSync(abs, 'utf8').split(/\r?\n/)
      lines.forEach((line, idx) => {
        for (const { label, re } of BANNED_PATTERNS) {
          if (re.test(line)) {
            addViolation('L6', abs, `Stale/deleted reference banned: "${label}"`, idx + 1)
          }
        }
      })
    }
  }

  const ciPath = resolve(ROOT, 'docs/ci.workflow.yml')
  if (!existsSync(ciPath)) {
    addViolation('L6', 'docs/ci.workflow.yml', 'Missing docs/ci.workflow.yml')
  } else {
    const ciTxt = readFileSync(ciPath, 'utf8')
    if (!/\bnpm run test:all\b/.test(ciTxt)) {
      addViolation('L6', 'docs/ci.workflow.yml', 'CI workflow must invoke `npm run test:all`')
    }
    if (!/\bnpm run build\b/.test(ciTxt)) {
      addViolation('L6', 'docs/ci.workflow.yml', 'CI workflow must invoke `npm run build`')
    }
  }
}

// ============================================================================
// L7 · Video Auto-Reveal Contract & Agent Retry Bound
// ============================================================================
function checkL7() {
  const mainIdxPath = resolve(ROOT, 'src/main/index.ts')
  if (existsSync(mainIdxPath)) {
    const txt = readFileSync(mainIdxPath, 'utf8')
    const m = txt.match(/ipcMain\.handle\(\s*'workspace:assembleWalkthrough'[\s\S]*?(?=ipcMain\.handle\(|\n\})/)
    if (!m || !/shell\.showItemInFolder\s*\(/.test(m[0])) {
      addViolation('L7', 'src/main/index.ts', '`workspace:assembleWalkthrough` must auto-reveal exported video via `shell.showItemInFolder(...)`')
    }
  }

  const orchPath = resolve(ROOT, 'src/main/harness/agentOrchestrator.ts')
  if (!existsSync(orchPath)) {
    addViolation('L7', 'src/main/harness/agentOrchestrator.ts', 'Missing agentOrchestrator.ts')
  } else {
    const txt = readFileSync(orchPath, 'utf8')
    const unbounded = /\bretries\s*(?:\+\+|\+=)|(?:maxRetries|MAX_QA_RETRIES)\s*=\s*(?:[2-9]|[1-9]\d+)|\bretries\s*=\s*(?:[2-9]|[1-9]\d+)/.exec(txt)
    if (unbounded) {
      addViolation('L7', 'src/main/harness/agentOrchestrator.ts', `Agent QA retries must be strictly bounded to <= 1 (found: ${unbounded[0]})`, lineNumberAt(txt, unbounded.index))
    }
    const bounded = /(?:maxRetries|MAX_QA_RETRIES)\s*=\s*1\b|\bretries\s*=\s*1\b/.test(txt)
    if (!bounded) {
      addViolation('L7', 'src/main/harness/agentOrchestrator.ts', 'Expected explicit bounded QA retry (`maxRetries = 1` / `retries = 1`)')
    }
  }

  const legacyRule = resolve(ROOT, '.agent/rules/auto-open-video-output.md')
  if (existsSync(legacyRule)) {
    addViolation('L7', '.agent/rules/auto-open-video-output.md', 'Legacy prose rule must be deleted (enforced by L7 in scripts/repo-lint.mjs)')
  }
}

// ============================================================================
// L8 · Strict Session Requirement on workspace: IPC Handlers (Ablation F1)
// ============================================================================
function checkL8() {
  const mainIdxPath = resolve(ROOT, 'src/main/index.ts')
  if (!existsSync(mainIdxPath)) return
  const txt = readFileSync(mainIdxPath, 'utf8')
  const LEGACY_OPT_SESSION = new Set([
    'workspace:exportClientQuestionnaire',
    'workspace:exportClientReviewPack',
  ])
  const handleRe = /ipcMain\.handle\(\s*['"](workspace:[^'"]+)['"][\s\S]*?(?=\n\s*ipcMain\.handle\(|\n\})/g
  for (const m of txt.matchAll(handleRe)) {
    const channel = m[1]
    const body = m[0]
    if (/withVerifiedProject\s*\([^,]+,\s*false\b/.test(body) && !LEGACY_OPT_SESSION.has(channel)) {
      addViolation(
        'L8',
        'src/main/index.ts',
        `IPC handler "${channel}" uses withVerifiedProject(..., false) — new workspace IPC must enforce requireSession = true (Ablation F1)`,
        lineNumberAt(txt, m.index)
      )
    }
  }
}

// ============================================================================
// L9 · Isomorphic Raster Data URL Discipline in src/shared/ (Ablation F2/F3)
// ============================================================================
function checkL9() {
  for (const abs of walkFiles('src/shared', { exts: ['.ts', '.tsx'] })) {
    const rel = relative(ROOT, abs).replace(/\\/g, '/')
    if (rel === 'src/shared/security/rasterDataUrl.ts') continue
    const lines = readFileSync(abs, 'utf8').split(/\r?\n/)
    lines.forEach((line, idx) => {
      if (/\batob\s*\(/.test(line)) {
        addViolation(
          'L9',
          abs,
          'Forbidden `atob()` in src/shared/ — use isomorphic `src/shared/security/rasterDataUrl.ts` (Ablation F2/F3)',
          idx + 1
        )
      }
    })
  }
  for (const staleDoc of ['docs/STEP2_SYNC_MEETING.md', 'docs/USER_GUIDE.md']) {
    if (existsSync(resolve(ROOT, staleDoc))) {
      addViolation('L9', staleDoc, `Pruned low-signal doc "${staleDoc}" must not be re-introduced (failed pre-registered ablation)`)
    }
  }
}

// ============================================================================
// Execute All Rules
// ============================================================================
const t0 = performance.now()
checkL1()
checkL2()
checkL3()
checkL4()
checkL5()
checkL6()
checkL7()
checkL8()
checkL9()
const elapsedMs = Math.round(performance.now() - t0)

if (violations.length === 0) {
  console.log(`✅ repo-lint PASSED (L1–L9 · ${validSkillIds.size} runtime skills · 0 violations · ${elapsedMs}ms)`)
  process.exit(0)
}

console.error(`❌ repo-lint FAILED (${violations.length} violation(s) · ${elapsedMs}ms):`)
for (const v of violations) {
  console.error(`  [${v.rule}] ${v.loc ? `${v.loc} — ` : ''}${v.detail}`)
}
const summary = Object.entries(stats).sort().map(([k, n]) => `${k}:${n}`).join(', ')
console.error(`\nBreakdown: ${summary}`)
process.exit(1)
