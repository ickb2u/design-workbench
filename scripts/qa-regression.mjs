#!/usr/bin/env node
/**
 * Design Workbench — Permanent Automated Backend QA Regression Suite
 *
 * Zero-network, self-contained Node regression tests that bundle real TypeScript
 * backend modules with local esbuild into os.tmpdir() and clean up all temp dirs.
 *
 * Run via: npm test  (or: node scripts/qa-regression.mjs)
 */

import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { delimiter, dirname, isAbsolute, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import vm from 'node:vm'
import { deflateSync } from 'node:zlib'
import { build } from 'esbuild'
import ExcelJS from 'exceljs'
import JSZip from 'jszip'

const __filename = fileURLToPath(import.meta.url)
const __dirname = dirname(__filename)
const ROOT = resolve(__dirname, '..')
const rootRequire = createRequire(join(ROOT, 'package.json'))

// Minimal valid 1x1 WebP image (38 bytes, RIFF...WEBP VP8L)
const VALID_1X1_WEBP_BYTES = Buffer.from(
  'UklGRh4AAABXRUJQVlA4TBEAAAAvAAAAAAfQ//73v/+BiOh/AAA=',
  'base64'
)

// CRC32 lookup table for pure-Node PNG encoding (zero external dependencies)
const CRC32_TABLE = (() => {
  const table = new Uint32Array(256)
  for (let n = 0; n < 256; n++) {
    let c = n
    for (let k = 0; k < 8; k++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    }
    table[n] = c >>> 0
  }
  return table
})()

function crc32(buf) {
  let c = 0xffffffff
  for (let i = 0; i < buf.length; i++) {
    c = CRC32_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8)
  }
  return (c ^ 0xffffffff) >>> 0
}

function pngChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii')
  const lenBuf = Buffer.alloc(4)
  lenBuf.writeUInt32BE(data.length, 0)
  const crcBuf = Buffer.alloc(4)
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0)
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf])
}

/** Generate a 100% spec-compliant RGB PNG buffer of exact pixel dimensions */
function createSolidPng(width, height, r = 212, g = 180, b = 131) {
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(width, 0)
  ihdr.writeUInt32BE(height, 4)
  ihdr[8] = 8 // bit depth
  ihdr[9] = 2 // color type: RGB
  ihdr[10] = 0
  ihdr[11] = 0
  ihdr[12] = 0

  const rowLen = 1 + width * 3
  const raw = Buffer.alloc(rowLen * height)
  for (let y = 0; y < height; y++) {
    const rowOff = y * rowLen
    raw[rowOff] = 0 // filter: None
    for (let x = 0; x < width; x++) {
      const px = rowOff + 1 + x * 3
      raw[px] = r
      raw[px + 1] = g
      raw[px + 2] = b
    }
  }
  const idat = deflateSync(raw)
  return Buffer.concat([
    sig,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', idat),
    pngChunk('IEND', Buffer.alloc(0))
  ])
}

/** Detect local ffmpeg binary matching safeHttpsImageFetch search order */
function findFfmpegInEnv() {
  const binName = process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg'
  const pathDirs = (process.env.PATH || '').split(delimiter).filter(Boolean)
  const candidates = [
    ...pathDirs.map((dir) => join(dir, binName)),
    '/opt/homebrew/bin/ffmpeg',
    '/usr/local/bin/ffmpeg',
    '/usr/bin/ffmpeg'
  ]
  for (const p of candidates) {
    try {
      if (existsSync(p) && statSync(p).isFile()) {
        const probe = spawnSync(p, ['-version'], { timeout: 5000, stdio: 'ignore' })
        if (!probe.error && probe.status === 0) return p
      }
    } catch {
      // ignore inaccessible candidate
    }
  }
  return null
}

/** Recursively check whether any directory matches a predicate */
function findDirsMatching(rootDir, predicate) {
  const matches = []
  if (!existsSync(rootDir)) return matches
  for (const entry of readdirSync(rootDir, { withFileTypes: true })) {
    const fullPath = join(rootDir, entry.name)
    if (entry.isDirectory()) {
      if (predicate(entry.name, fullPath)) matches.push(fullPath)
      matches.push(...findDirsMatching(fullPath, predicate))
    }
  }
  return matches
}

/** Stub Electron module for headless Node CI runs (where ELECTRON_SKIP_BINARY_DOWNLOAD=1) */
const electronStubPlugin = {
  name: 'electron-stub',
  setup(buildApi) {
    buildApi.onResolve({ filter: /^electron$/ }, () => ({
      path: 'electron',
      namespace: 'electron-stub'
    }))
    buildApi.onLoad({ filter: /.*/, namespace: 'electron-stub' }, () => ({
      contents: `
        export const nativeImage = {
          createFromBuffer: () => ({
            isEmpty: () => true,
            getSize: () => ({ width: 0, height: 0 }),
            toPNG: () => Buffer.alloc(0),
            toJPEG: () => Buffer.alloc(0),
            resize: () => ({ toJPEG: () => Buffer.alloc(0) })
          }),
          createEmpty: () => ({ isEmpty: () => true })
        };
        export default { nativeImage };
      `,
      loader: 'js'
    }))
  }
}

/** Resolve external npm packages to absolute file:// URLs so bundles in os.tmpdir() load cleanly */
const resolveRepoPackagesPlugin = {
  name: 'resolve-repo-packages',
  setup(buildApi) {
    buildApi.onResolve({ filter: /^[^./]/ }, (args) => {
      if (args.path === 'electron' || args.path.startsWith('node:') || isAbsolute(args.path)) return null
      try {
        const resolved = rootRequire.resolve(args.path)
        return { path: pathToFileURL(resolved).href, external: true }
      } catch {
        return { path: args.path, external: true }
      }
    })
  }
}

async function bundleTsModule(bundleDir, relEntryPath, outName) {
  const outPath = join(bundleDir, `${outName}.mjs`)
  await build({
    entryPoints: [join(ROOT, relEntryPath)],
    outfile: outPath,
    bundle: true,
    platform: 'node',
    format: 'esm',
    target: 'node20',
    plugins: [electronStubPlugin, resolveRepoPackagesPlugin],
    logLevel: 'silent'
  })
  return import(pathToFileURL(outPath).href)
}

/** Create a minimal non-WebGL browser DOM sandbox for running panoramaTourBuilder script in Node VM */
function createNonWebGlPanoramaSandbox() {
  function makeClassList(el) {
    return {
      add: (c) => {
        el._classes.add(c)
      },
      remove: (c) => {
        el._classes.delete(c)
      },
      toggle: (c, force) => {
        const shouldHave = force === undefined ? !el._classes.has(c) : Boolean(force)
        if (shouldHave) el._classes.add(c)
        else el._classes.delete(c)
        return shouldHave
      },
      contains: (c) => el._classes.has(c)
    }
  }

  function makeElement(tagName, id = '') {
    const listeners = new Map()
    const el = {
      tagName: tagName.toUpperCase(),
      id,
      _classes: new Set(),
      _className: '',
      get className() {
        return this._className
      },
      set className(val) {
        this._className = String(val)
        this._classes = new Set(String(val).split(/\s+/).filter(Boolean))
      },
      style: {},
      textContent: '',
      title: '',
      src: '',
      alt: '',
      width: 0,
      height: 0,
      children: [],
      onclick: null,
      appendChild(child) {
        this.children.push(child)
        return child
      },
      querySelectorAll(selector) {
        const cls = selector.startsWith('.') ? selector.slice(1) : null
        const out = []
        const walk = (node) => {
          for (const ch of node.children) {
            if (cls && ch._classes.has(cls)) out.push(ch)
            walk(ch)
          }
        }
        walk(this)
        return out
      },
      addEventListener(type, fn) {
        if (!listeners.has(type)) listeners.set(type, [])
        listeners.get(type).push(fn)
      },
      dispatch(type, eventObj) {
        for (const fn of listeners.get(type) || []) {
          fn(eventObj)
        }
      },
      setPointerCapture() {},
      getContext() {
        // Explicitly simulate an environment where WebGL is unavailable
        return null
      }
    }
    el.classList = makeClassList(el)
    return el
  }

  const elements = {
    stage: makeElement('canvas', 'stage'),
    stage2d: makeElement('div', 'stage2d'),
    stage2dImg: makeElement('img', 'stage2dImg'),
    errorBanner: makeElement('div', 'errorBanner'),
    roomStrip: makeElement('div', 'roomStrip'),
    minimapBody: makeElement('div', 'minimapBody'),
    roomSubtitle: makeElement('div', 'roomSubtitle'),
    modeBadge: makeElement('div', 'modeBadge'),
    btnAuto: makeElement('button', 'btnAuto'),
    btnReset: makeElement('button', 'btnReset'),
    btnFull: makeElement('button', 'btnFull'),
    roomCount: makeElement('span', 'roomCount')
  }

  const windowListeners = new Map()
  const mockWindow = {
    innerWidth: 1280,
    innerHeight: 800,
    devicePixelRatio: 1,
    addEventListener(type, fn) {
      if (!windowListeners.has(type)) windowListeners.set(type, [])
      windowListeners.get(type).push(fn)
    }
  }

  const mockDocument = {
    fullscreenElement: null,
    documentElement: { requestFullscreen: () => {} },
    exitFullscreen: () => {},
    getElementById(id) {
      return elements[id] || makeElement('div', id)
    },
    createElement(tag) {
      return makeElement(tag)
    }
  }

  class MockImage {
    constructor() {
      this.naturalWidth = 1600
      this.naturalHeight = 900
      this.onload = null
      this.onerror = null
      this._src = ''
    }
    set src(val) {
      this._src = val
      if (typeof this.onload === 'function') {
        this.onload()
      }
    }
    get src() {
      return this._src
    }
  }

  let rafCount = 0
  const rafQueue = []
  const requestAnimationFrame = (cb) => {
    rafQueue.push(cb)
    if (rafCount < 2) {
      rafCount++
      const fn = rafQueue.shift()
      if (fn) fn(16 * rafCount)
    }
    return rafCount
  }

  const sandbox = {
    window: mockWindow,
    document: mockDocument,
    Image: MockImage,
    Float32Array,
    Math,
    Number,
    String,
    Array,
    Object,
    requestAnimationFrame,
    console
  }

  return { sandbox, elements, mockWindow }
}

// ============================================================================
// Main Test Runner
// ============================================================================

async function main() {
  const workRoot = mkdtempSync(join(tmpdir(), 'dw-qa-regression-'))
  const bundleDir = join(workRoot, 'bundles')
  const fixtureDir = join(workRoot, 'fixtures')
  mkdirSync(bundleDir, { recursive: true })
  mkdirSync(fixtureDir, { recursive: true })

  const results = []
  const runSuite = async (name, fn) => {
    const start = Date.now()
    try {
      const detail = await fn()
      const ms = Date.now() - start
      results.push({ name, passed: true, ms, detail })
      console.log(`  PASS  ${name} (${ms}ms)${detail ? ` — ${detail}` : ''}`)
    } catch (error) {
      const ms = Date.now() - start
      results.push({ name, passed: false, ms, error })
      console.error(`  FAIL  ${name} (${ms}ms)`)
      console.error(`        ${error instanceof Error ? error.stack || error.message : String(error)}`)
    }
  }

  console.log('\nDesign Workbench — Automated QA Regression Suite\n')

  try {
    // Bundle all backend TypeScript modules under test in parallel
    const [
      safeFetchMod,
      pptxMod,
      excelMod,
      htmlDeckMod,
      panoMod,
      bomMod,
      openAssetMod,
      workspaceMod,
      nlSceneMod,
      inpaintMod,
      sopTypesMod,
      intakeMod,
      sopReportMod,
      toolkitHelpersMod,
      clientQuestionnaireMod,
      clientReviewPackMod
    ] = await Promise.all([
      bundleTsModule(bundleDir, 'src/main/security/safeHttpsImageFetch.ts', 'safeHttpsImageFetch'),
      bundleTsModule(bundleDir, 'src/main/presentation/pptxDeckBuilder.ts', 'pptxDeckBuilder'),
      bundleTsModule(bundleDir, 'src/main/cad/excelQuoteBuilder.ts', 'excelQuoteBuilder'),
      bundleTsModule(bundleDir, 'src/main/presentation/htmlDeckBuilder.ts', 'htmlDeckBuilder'),
      bundleTsModule(bundleDir, 'src/main/presentation/panoramaTourBuilder.ts', 'panoramaTourBuilder'),
      bundleTsModule(bundleDir, 'src/main/cad/bomMepGenerator.ts', 'bomMepGenerator'),
      bundleTsModule(bundleDir, 'src/main/assets/openAssetClient.ts', 'openAssetClient'),
      bundleTsModule(bundleDir, 'src/main/workspace.ts', 'workspace'),
      bundleTsModule(bundleDir, 'src/shared/geometry/nlSceneGenerator.ts', 'nlSceneGenerator'),
      bundleTsModule(bundleDir, 'src/main/inpaint/inpaintEngine.ts', 'inpaintEngine'),
      bundleTsModule(bundleDir, 'src/shared/sop/designerSopTypes.ts', 'designerSopTypes'),
      bundleTsModule(bundleDir, 'src/shared/sop/intakeParser.ts', 'intakeParser'),
      bundleTsModule(bundleDir, 'src/main/presentation/sopReportBuilder.ts', 'sopReportBuilder'),
      bundleTsModule(bundleDir, 'src/shared/sop/studioToolkitHelpers.ts', 'studioToolkitHelpers'),
      bundleTsModule(bundleDir, 'src/main/presentation/clientQuestionnaireBuilder.ts', 'clientQuestionnaireBuilder'),
      bundleTsModule(bundleDir, 'src/main/presentation/clientReviewPackBuilder.ts', 'clientReviewPackBuilder')
    ])

    // Prepare reusable valid PNG fixtures (landscape 800x400, portrait 400x800, plain text)
    const landscapePng = createSolidPng(800, 400, 46, 54, 68)
    const portraitPng = createSolidPng(400, 800, 212, 180, 131)
    const landscapePngPath = join(fixtureDir, 'landscape_800x400.png')
    const portraitPngPath = join(fixtureDir, 'portrait_400x800.png')
    const fakeTxtPath = join(fixtureDir, 'not-an-image.txt')
    writeFileSync(landscapePngPath, landscapePng)
    writeFileSync(portraitPngPath, portraitPng)
    writeFileSync(fakeTxtPath, 'SECRET_PLAINTEXT_SHOULD_NOT_EMBED\nThis is plain text, not an image.', 'utf-8')

    // -----------------------------------------------------------------------
    // 1. safeHttpsImageFetch: 18 SSRF vectors, magic bytes, FFmpeg WebP->PNG
    // -----------------------------------------------------------------------
    await runSuite('1. safeHttpsImageFetch (18 SSRF vectors + magic bytes + FFmpeg WebP->PNG)', async () => {
      const ssrfVectors = [
        'https://[::ffff:127.0.0.1]/img.png',
        'https://[::ffff:169.254.169.254]/latest/meta-data/',
        'https://[::1]/img.png',
        'https://[::]/img.png',
        'https://[fe80::1]/img.png',
        'https://[fc00::1]/img.png',
        'https://[64:ff9b::10.0.0.1]/img.png',
        'https://[2002:7f00:0001::1]/img.png',
        'https://169.254.169.254/latest/meta-data/',
        'https://10.0.0.1/internal.png',
        'https://172.16.0.1/internal.png',
        'https://192.168.1.1/router.png',
        'https://127.0.0.1/local.png',
        'https://100.64.0.1/cgnat.png',
        'https://localhost/secret.png',
        'https://metadata.google.internal/computeMetadata/v1/',
        'http://93.184.216.34/insecure.png',
        'https://93.184.216.34:8443/alt-port.png'
      ]
      assert.equal(ssrfVectors.length, 18)

      for (const vector of ssrfVectors) {
        await assert.rejects(
          () => safeFetchMod.assertSafePublicHttpsUrl(vector),
          `Expected SSRF vector to be blocked: ${vector}`
        )
      }

      // Public IPv4 literal over HTTPS:443 must pass without DNS lookup
      const allowedUrl = await safeFetchMod.assertSafePublicHttpsUrl('https://93.184.216.34/public.png')
      assert.equal(allowedUrl.hostname, '93.184.216.34')

      // Magic-byte MIME detection
      assert.equal(safeFetchMod.detectImageMimeFromMagic(landscapePng), 'image/png')
      assert.equal(
        safeFetchMod.detectImageMimeFromMagic(Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10])),
        'image/jpeg'
      )
      assert.equal(safeFetchMod.detectImageMimeFromMagic(VALID_1X1_WEBP_BYTES), 'image/webp')
      assert.equal(
        safeFetchMod.detectImageMimeFromMagic(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>')),
        'image/svg+xml'
      )
      assert.equal(
        safeFetchMod.detectImageMimeFromMagic(Buffer.from('<?xml version="1.0"?><svg></svg>')),
        'image/svg+xml'
      )
      // Plain text, HTML & empty buffers must be rejected
      assert.equal(safeFetchMod.detectImageMimeFromMagic(readFileSync(fakeTxtPath)), null)
      assert.equal(safeFetchMod.detectImageMimeFromMagic(Buffer.from('<!doctype html><html></html>')), null)
      assert.equal(safeFetchMod.detectImageMimeFromMagic(Buffer.alloc(0)), null)

      // Real FFmpeg WebP -> PNG transcode if ffmpeg is available in PATH
      const ffmpegPath = findFfmpegInEnv()
      let ffmpegNote = 'ffmpeg not in PATH (skipped live transcode)'
      if (ffmpegPath) {
        const pngOut = safeFetchMod.transcodeWebpToPngViaFfmpeg(VALID_1X1_WEBP_BYTES)
        assert.ok(Buffer.isBuffer(pngOut) && pngOut.length > 24, 'Expected valid PNG output from FFmpeg WebP transcode')
        assert.equal(safeFetchMod.detectImageMimeFromMagic(pngOut), 'image/png')
        assert.equal(pngOut.readUInt32BE(16), 1)
        assert.equal(pngOut.readUInt32BE(20), 1)
        ffmpegNote = `FFmpeg WebP->PNG verified (${pngOut.length} bytes)`
      }
      // Invalid input always returns null
      assert.equal(safeFetchMod.transcodeWebpToPngViaFfmpeg(Buffer.from('plain text')), null)

      return `18/18 SSRF blocked, 5 magic checks passed, ${ffmpegNote}`
    })

    // -----------------------------------------------------------------------
    // 2. pptxDeckBuilder: Obsidian & Ivory, aspect ratio, areaM2, zero undefined
    // -----------------------------------------------------------------------
    await runSuite('2. pptxDeckBuilder (Obsidian/Ivory themes + aspect preservation + areaM2 + Chinese title)', async () => {
      const pptxProjectDir = join(workRoot, 'proj-pptx')

      // 2a. Obsidian theme with portrait + landscape PNGs and Chinese title
      const obsRes = await pptxMod.exportEditablePptxDeck(
        {
          projectTitle: '上海云麓别墅全案提案',
          theme: 'obsidian',
          areaM2: 240,
          renders: [
            { title: '客厅横厅全景', url: landscapePngPath, roomTag: '会客厅' },
            { title: '挑高玄关竖构图', url: portraitPngPath, roomTag: '入户玄关' }
          ]
        },
        pptxProjectDir
      )
      assert.equal(obsRes.theme, 'obsidian')
      assert.equal(obsRes.slideCount, 5)
      assert.ok(obsRes.bytes > 1000)
      assert.ok(obsRes.pptxPath.includes('上海云麓别墅全案提案'))

      const obsZip = await JSZip.loadAsync(readFileSync(obsRes.pptxPath))
      const slideNames = Object.keys(obsZip.files)
        .filter((f) => /^ppt\/slides\/slide\d+\.xml$/.test(f))
        .sort()
      assert.equal(slideNames.length, 5)

      const slideXmls = {}
      for (const sName of slideNames) {
        const xml = await obsZip.files[sName].async('string')
        assert.equal(xml.includes('undefined'), false, `${sName} must not contain "undefined"`)
        slideXmls[sName] = xml
      }
      assert.ok(slideXmls['ppt/slides/slide1.xml'].includes('111216'), 'Obsidian background hex expected')
      assert.ok(slideXmls['ppt/slides/slide1.xml'].includes('上海云麓别墅全案提案'), 'Chinese title expected on cover')
      assert.ok(slideXmls['ppt/slides/slide1.xml'].includes('240 ㎡'), 'Area 240 ㎡ expected on cover')

      // Extract image extents from Slide 3 (landscape 800x400 -> aspect 2.0) and Slide 4 (portrait 400x800 -> aspect 0.5)
      const extractPicAspect = (xml) => {
        const picMatch = xml.match(/<p:pic>[\s\S]*?<a:ext\s+cx="(\d+)"\s+cy="(\d+)"\s*\/>[\s\S]*?<\/p:pic>/)
        assert.ok(picMatch, 'Expected <p:pic> with <a:ext cx cy> in slide XML')
        return Number(picMatch[1]) / Number(picMatch[2])
      }
      const landscapeAspect = extractPicAspect(slideXmls['ppt/slides/slide3.xml'])
      const portraitAspect = extractPicAspect(slideXmls['ppt/slides/slide4.xml'])
      assert.ok(
        Math.abs(landscapeAspect - 2.0) < 0.02,
        `Landscape aspect ratio distorted: expected ~2.0, got ${landscapeAspect.toFixed(4)}`
      )
      assert.ok(
        Math.abs(portraitAspect - 0.5) < 0.02,
        `Portrait aspect ratio distorted: expected ~0.5, got ${portraitAspect.toFixed(4)}`
      )

      // 2b. Ivory theme with empty title (verifying fallback title & zero "undefined" in footer)
      const ivoryRes = await pptxMod.exportEditablePptxDeck(
        {
          projectTitle: '',
          theme: 'ivory',
          areaM2: 0,
          renders: [{ title: '餐厅视角', url: landscapePngPath }]
        },
        pptxProjectDir
      )
      assert.equal(ivoryRes.theme, 'ivory')
      const ivoryZip = await JSZip.loadAsync(readFileSync(ivoryRes.pptxPath))
      const ivorySlide1 = await ivoryZip.files['ppt/slides/slide1.xml'].async('string')
      assert.ok(ivorySlide1.includes('F7F5F0'), 'Ivory background hex expected')
      assert.ok(ivorySlide1.includes('全屋空间设计概念提案'), 'Default Chinese title expected')
      assert.ok(ivorySlide1.includes('25 ㎡'), 'areaM2=0 should normalize to 25 ㎡')
      for (const f of Object.keys(ivoryZip.files).filter((k) => /^ppt\/slides\/slide\d+\.xml$/.test(k))) {
        const xml = await ivoryZip.files[f].async('string')
        assert.equal(xml.includes('undefined'), false, `Ivory ${f} must not contain "undefined"`)
      }

      // 2c. areaM2 NaN & Infinity normalization -> 160 ㎡
      for (const badArea of [Number.NaN, Number.POSITIVE_INFINITY]) {
        const res = await pptxMod.exportEditablePptxDeck(
          {
            projectTitle: '面积归一化校验',
            theme: 'obsidian',
            areaM2: badArea,
            renders: []
          },
          pptxProjectDir
        )
        const z = await JSZip.loadAsync(readFileSync(res.pptxPath))
        const coverXml = await z.files['ppt/slides/slide1.xml'].async('string')
        const budgetXml = await z.files['ppt/slides/slide3.xml'].async('string')
        assert.ok(coverXml.includes('160 ㎡'), `Expected areaM2=${badArea} to normalize to 160 ㎡`)
        assert.equal(coverXml.includes('NaN') || coverXml.includes('Infinity'), false)
        assert.equal(budgetXml.includes('NaN') || budgetXml.includes('Infinity'), false)
      }

      return `Obsidian + Ivory OK, landscape=${landscapeAspect.toFixed(2)} portrait=${portraitAspect.toFixed(2)}, areaM2 0/NaN/Infinity normalized`
    })

    // -----------------------------------------------------------------------
    // 3. excelQuoteBuilder: 6 sheets, SUM/IF/ROUND formulas, cross-sheet refs, no _bom_cache
    // -----------------------------------------------------------------------
    await runSuite('3. excelQuoteBuilder (6 sheets + dynamic SUM/IF/ROUND + cross-sheet audit formulas + zero _bom_cache)', async () => {
      const excelProjectDir = join(workRoot, 'proj-excel')
      const res = await excelMod.exportExcelQuotationAndBom(
        {
          projectTitle: '星河湾185平大宅',
          areaM2: 185,
          styleName: '意式轻奢 · 深木奢石'
        },
        excelProjectDir
      )

      assert.deepEqual(res.sheetNames, [
        '三档造价总览',
        '核心主材估算明细',
        '12区家具BOM清单',
        '全屋水电点位表',
        '主材采购与交期表',
        '五金单列防替换表'
      ])
      assert.equal(res.areaM2, 185)
      assert.ok(res.bytes > 5000)

      // Reload persisted .xlsx via ExcelJS to verify true serialized formulas
      const wb = new ExcelJS.Workbook()
      await wb.xlsx.readFile(res.xlsxPath)
      assert.equal(wb.worksheets.length, 6)

      const s1 = wb.getWorksheet('三档造价总览')
      assert.ok(s1)
      assert.equal(s1.getCell('B4').value, 185)
      assert.equal(s1.getCell('C13').value?.formula, 'SUM(C7:C12)')
      assert.equal(s1.getCell('D13').value?.formula, 'SUM(D7:D12)')
      assert.equal(s1.getCell('E13').value?.formula, 'SUM(E7:E12)')
      assert.equal(s1.getCell('C14').value?.formula, 'IF($B$4>0,C13/$B$4,0)')
      assert.equal(s1.getCell('D14').value?.formula, 'IF($B$4>0,D13/$B$4,0)')
      assert.equal(s1.getCell('E14').value?.formula, 'IF($B$4>0,E13/$B$4,0)')

      const s2 = wb.getWorksheet('核心主材估算明细')
      assert.ok(s2)
      for (let rowIdx = 2; rowIdx <= 10; rowIdx++) {
        const qtyFormula = s2.getCell(`D${rowIdx}`).value?.formula || ''
        assert.ok(
          qtyFormula.includes("'三档造价总览'!$B$4"),
          `Sheet 2 D${rowIdx} must reference '三档造价总览'!$B$4, got: ${qtyFormula}`
        )
        const subFormula = s2.getCell(`G${rowIdx}`).value?.formula || ''
        assert.equal(subFormula, `D${rowIdx}*F${rowIdx}`)
      }
      assert.equal(s2.getCell('G11').value?.formula, 'SUM(G2:G10)')

      // Sheet 5: 主材采购与交期表 (loss-adjusted qty & subtotal formulas)
      const s5 = wb.getWorksheet('主材采购与交期表')
      assert.ok(s5)
      for (let rowIdx = 4; rowIdx <= 15; rowIdx++) {
        assert.equal(
          s5.getCell(`J${rowIdx}`).value?.formula,
          `ROUND(H${rowIdx}*(1+I${rowIdx}),1)`,
          `Sheet 5 J${rowIdx} loss-rate formula mismatch`
        )
        assert.equal(
          s5.getCell(`L${rowIdx}`).value?.formula,
          `ROUND(J${rowIdx}*K${rowIdx},0)`,
          `Sheet 5 L${rowIdx} subtotal formula mismatch`
        )
      }
      assert.equal(s5.getCell('L16').value?.formula, 'SUM(L4:L15)')

      // Sheet 6: 五金单列防替换表 (line formulas + 3-way cross-sheet audit formulas)
      const s6 = wb.getWorksheet('五金单列防替换表')
      assert.ok(s6)
      for (let rowIdx = 5; rowIdx <= 14; rowIdx++) {
        assert.equal(s6.getCell(`I${rowIdx}`).value?.formula, `G${rowIdx}*H${rowIdx}`)
      }
      assert.equal(s6.getCell('I15').value?.formula, 'SUM(I5:I14)')
      assert.equal(s6.getCell('D19').value?.formula, "'三档造价总览'!D13")
      assert.equal(s6.getCell('D20').value?.formula, "'主材采购与交期表'!L16")
      assert.equal(s6.getCell('D21').value?.formula, "'五金单列防替换表'!I15")
      assert.equal(s6.getCell('D22').value?.formula, 'D20+D21')
      assert.equal(s6.getCell('E22').value?.formula, 'IF(D19>0,D22/D19,0)')
      assert.ok(
        String(s6.getCell('F22').value?.formula || '').startsWith('IF(D22<=D19,'),
        'Sheet 6 F22 must contain cross-sheet budget audit IF formula'
      )

      // Verify zero leaked _bom_cache directories inside projectDir
      const leakedDirs = findDirsMatching(
        excelProjectDir,
        (name) => name === '_bom_cache' || name.startsWith('dw-bom-cache-')
      )
      assert.deepEqual(leakedDirs, [], `Leaked BOM cache directories found: ${leakedDirs.join(', ')}`)

      return '6 sheets verified, Sheet 1/2/5/6 & cross-sheet audit formulas intact, 0 leaked _bom_cache'
    })

    // -----------------------------------------------------------------------
    // 4. htmlDeckBuilder: async workbench-asset:// & local PNG resolution, reject .txt
    // -----------------------------------------------------------------------
    await runSuite('4. htmlDeckBuilder (async workbench-asset:// & local images + reject .txt)', async () => {
      const htmlProjectDir = join(workRoot, 'proj-html')
      const protocolCalls = []
      const res = await htmlDeckMod.exportPresentationHtml(
        {
          title: '东方静奢住宅方案汇报',
          renders: [
            { title: '协议资产渲染图', url: 'workbench-asset://proj-qa/1/asset-001/thumbnail' },
            { title: '本地真实效果图', url: landscapePngPath },
            { title: '伪装文本文件', url: fakeTxtPath }
          ],
          openInBrowser: false
        },
        htmlProjectDir,
        {
          resolveProtocolBytes: async (url) => {
            protocolCalls.push(url)
            return { bytes: new Uint8Array(portraitPng), mimeType: 'image/png' }
          }
        }
      )

      assert.ok(existsSync(res.filePath))
      assert.ok(
        protocolCalls.includes('workbench-asset://proj-qa/1/asset-001/preview'),
        'Expected thumbnail protocol URL to upgrade to /preview'
      )

      const html = readFileSync(res.filePath, 'utf-8')
      const portraitB64 = portraitPng.toString('base64')
      const landscapeB64 = landscapePng.toString('base64')
      const txtB64 = readFileSync(fakeTxtPath).toString('base64')

      assert.ok(html.includes(`data:image/png;base64,${portraitB64}`), 'Protocol PNG must be inlined as data URL')
      assert.ok(html.includes(`data:image/png;base64,${landscapeB64}`), 'Local PNG must be inlined as data URL')
      assert.equal(html.includes('workbench-asset://'), false, 'Raw workbench-asset:// URL must not leak into HTML')
      assert.equal(html.includes(txtB64), false, 'Plain text .txt must NOT be embedded as an image data URL')
      assert.ok(html.includes('图片链接无效，已拦截'), 'Rejected .txt card should render safe fallback placeholder')

      return 'protocol + local PNG inlined, .txt rejected'
    })

    // -----------------------------------------------------------------------
    // 5. panoramaTourBuilder: XSS safety, escaping, Node VM 2D fallback, NaN/Inf clamping
    // -----------------------------------------------------------------------
    await runSuite('5. panoramaTourBuilder (zero .innerHTML + XSS escaping + Node VM 2D fallback + coord clamping)', async () => {
      const panoProjectDir = join(workRoot, 'proj-pano')
      const xssTitle = '</script><img src=x onerror=alert(1)>&云\u2028邸\u2029展厅'
      const res = await panoMod.exportOfflinePanoramaTour(
        {
          projectTitle: xssTitle,
          floorplanUrl: landscapePngPath,
          scenes: [
            {
              name: '<script>alert("xss")</script>客厅',
              subtitle: '<b>&"测试"\u2028\u2029</b>',
              url: landscapePngPath,
              x: Number.NaN,
              y: Number.POSITIVE_INFINITY
            },
            {
              name: '顶层主卧',
              subtitle: '全景套房',
              url: portraitPngPath,
              x: -3.5,
              y: 12.8
            }
          ],
          openInBrowser: false
        },
        panoProjectDir
      )

      assert.equal(res.sceneCount, 2)
      const html = readFileSync(res.htmlPath, 'utf-8')

      // Zero .innerHTML anywhere in the HTML
      assert.equal(html.includes('.innerHTML'), false, 'Generated panorama HTML must never use .innerHTML')

      // Check <title> / DOM escaping
      assert.equal(html.includes('<img src=x onerror=alert(1)>'), false, 'Raw XSS payload must be escaped in HTML')

      // Extract inline <script> block and verify TOUR JSON escaping
      const scriptMatch = html.match(/<script>([\s\S]*?)<\/script>/)
      assert.ok(scriptMatch, 'Expected inline <script> block in panorama HTML')
      const scriptBody = scriptMatch[1]

      const tourLineMatch = scriptBody.match(/^const TOUR = (.+);$/m)
      assert.ok(tourLineMatch, 'Expected serialized TOUR JSON payload')
      const tourLiteral = tourLineMatch[1]
      assert.ok(tourLiteral.includes('\\u003c'), 'Expected < to be escaped as \\u003c')
      assert.ok(tourLiteral.includes('\\u003e'), 'Expected > to be escaped as \\u003e')
      assert.ok(tourLiteral.includes('\\u0026'), 'Expected & to be escaped as \\u0026')
      assert.ok(tourLiteral.includes('\\u2028'), 'Expected U+2028 to be escaped as \\u2028')
      assert.ok(tourLiteral.includes('\\u2029'), 'Expected U+2029 to be escaped as \\u2029')
      assert.equal(/[\u2028\u2029]/.test(tourLiteral), false, 'Raw U+2028/U+2029 must not appear in TOUR payload')
      assert.equal(/[<>]/.test(tourLiteral), false, 'Raw < or > must not appear in TOUR payload')

      // Execute the generated script in a non-WebGL Node VM sandbox with zero exceptions
      const { sandbox, elements } = createNonWebGlPanoramaSandbox()
      vm.runInNewContext(
        `${scriptBody}\n;globalThis.__capturedTour = TOUR;`,
        sandbox,
        { filename: 'panorama-tour-inline.js', timeout: 5000 }
      )

      const capturedTour = sandbox.__capturedTour
      assert.equal(capturedTour.scenes.length, 2)

      // Verify NaN / Infinity / out-of-range hotspot coordinates were safely clamped to [0.04, 0.96]
      const [s0, s1] = capturedTour.scenes
      assert.ok(Number.isFinite(s0.x) && s0.x >= 0.04 && s0.x <= 0.96, `Scene 0 x invalid: ${s0.x}`)
      assert.ok(Number.isFinite(s0.y) && s0.y >= 0.04 && s0.y <= 0.96, `Scene 0 y invalid: ${s0.y}`)
      assert.equal(s1.x, 0.04, 'Negative hotspot x should clamp to 0.04')
      assert.equal(s1.y, 0.96, 'Overflow hotspot y should clamp to 0.96')

      // Verify 2D fallback activated cleanly
      assert.equal(elements.stage.style.display, 'none')
      assert.equal(elements.stage2d.style.display, 'flex')
      assert.equal(elements.roomStrip.children.length, 2)
      const hotspots = elements.minimapBody.querySelectorAll('.hotspot')
      assert.equal(hotspots.length, 2)
      for (const dot of hotspots) {
        assert.equal(String(dot.style.left).includes('NaN'), false)
        assert.equal(String(dot.style.top).includes('NaN'), false)
      }

      // Exercise room switch & 2D pan/zoom/reset interactions inside VM
      elements.roomStrip.children[1].onclick()
      elements.stage2d.dispatch('pointerdown', { clientX: 100, clientY: 100, pointerId: 1 })
      elements.stage2d.dispatch('pointermove', { clientX: 160, clientY: 130, pointerId: 1 })
      elements.stage2d.dispatch('pointerup', { pointerId: 1 })
      elements.stage2d.dispatch('wheel', { deltaY: -120, preventDefault() {} })
      elements.btnReset.onclick()
      elements.btnAuto.onclick()
      assert.ok(typeof elements.stage2dImg.style.transform === 'string' && elements.stage2dImg.style.transform.includes('translate3d'))

      return '0 .innerHTML, full XSS/LS/PS escaping, VM 2D fallback 0 exceptions, NaN/Inf/bounds clamped'
    })

    // -----------------------------------------------------------------------
    // 6. bomMepGenerator: classifyZone accuracy
    // -----------------------------------------------------------------------
    await runSuite('6. bomMepGenerator (classifyZone room-priority accuracy)', async () => {
      const bomOutDir = join(workRoot, 'proj-bom')
      const mockScene = {
        schemaVersion: 1,
        sceneId: 'qa_bom_scene',
        revision: 1,
        source: { assetId: 'nl_parametric_prompt', calibrationRevision: 0 },
        coordinates: { units: 'mm', axes: 'right-handed-z-up', origin: 'world' },
        level: { levelId: '1f', elevationMm: 0 },
        vertices: [],
        walls: [],
        openings: [],
        furnitureBoxes: [
          { furnitureId: 'b1', name: '儿童床', positionMm: [0, 0, 0], sizeMm: [1200, 2000, 900], orientationXyzw: [0, 0, 0, 1] },
          { furnitureId: 'b2', name: '主卧卫浴台盆', positionMm: [0, 0, 0], sizeMm: [1400, 520, 840], orientationXyzw: [0, 0, 0, 1] },
          { furnitureId: 'b3', name: '书房沙发', positionMm: [0, 0, 0], sizeMm: [2000, 880, 780], orientationXyzw: [0, 0, 0, 1] },
          { furnitureId: 'b4', name: '玄关鞋柜', positionMm: [0, 0, 0], sizeMm: [1600, 400, 2400], orientationXyzw: [0, 0, 0, 1] },
          { furnitureId: 'b5', name: '主卧双人床', positionMm: [0, 0, 0], sizeMm: [2000, 2200, 1050], orientationXyzw: [0, 0, 0, 1] }
        ],
        cameras: []
      }

      const bomRes = bomMod.generateHouseBomAndMep(mockScene, bomOutDir, '分区分类校验')
      const zoneByName = Object.fromEntries(bomRes.bomItems.map((item) => [item.name, item.zone]))
      assert.equal(zoneByName['儿童床'], '儿童房')
      assert.equal(zoneByName['主卧卫浴台盆'], '卫生间')
      assert.equal(zoneByName['书房沙发'], '书房')
      assert.equal(zoneByName['玄关鞋柜'], '玄关')
      assert.equal(zoneByName['主卧双人床'], '主卧')
      assert.ok(existsSync(bomRes.bomCsvPath) && readFileSync(bomRes.bomCsvPath, 'utf-8').startsWith('\uFEFF'))
      assert.ok(existsSync(bomRes.mepCsvPath) && existsSync(bomRes.markdownPath) && existsSync(bomRes.jsonPath))

      return '儿童床->儿童房, 主卧卫浴台盆->卫生间, 书房沙发->书房'
    })

    // -----------------------------------------------------------------------
    // 7. openAssetClient: 5x repeated Chinese query translation (no /g regex bug)
    // -----------------------------------------------------------------------
    await runSuite('7. openAssetClient (5x repeated Chinese query translation idempotency)', async () => {
      for (let i = 1; i <= 5; i++) {
        const res = openAssetMod.translateZhArchQuery('大理石')
        assert.equal(res, 'marble', `Iteration ${i}: expected "marble", got "${res}"`)
      }
      for (let i = 1; i <= 5; i++) {
        const res = openAssetMod.translateZhArchQuery('烟熏橡木 黑白根 吊灯')
        assert.equal(res, 'marble wood chandelier', `Iteration ${i}: expected "marble wood chandelier", got "${res}"`)
      }
      assert.equal(openAssetMod.translateZhArchQuery('travertine stone'), 'travertine stone')
      return '5x 大理石 -> marble & 5x multi-token ZH -> EN consistent'
    })

    // -----------------------------------------------------------------------
    // 8. WorkspaceManager: saveParametricScene + commitScenePatch + collision guard
    // -----------------------------------------------------------------------
    await runSuite('8. WorkspaceManager (saveParametricScene + commitScenePatch + bitmap ID collision guard)', async () => {
      const wsDir = join(workRoot, 'proj-workspace')
      const ws = new workspaceMod.WorkspaceManager(wsDir)
      const session = await ws.getInfo()

      // 8a. Generate & save parametric scene
      const built = nlSceneMod.generateFloorplanFromPrompt(
        '建一个 12m×8m 三室两厅，层高 3.0m，客厅放沙发和餐桌，主卧放大床和衣柜',
        { sceneId: 'scene_qa_nl_01' }
      )
      const ref1 = await ws.saveParametricScene(built.scene, session)
      assert.equal(ref1.sceneId, 'scene_qa_nl_01')
      assert.equal(ref1.sceneRevision, 1)

      const loaded1 = await ws.readScene(ref1, session)
      assert.ok(loaded1 && loaded1.sceneId === 'scene_qa_nl_01' && loaded1.revision === 1)

      // 8b. Commit ScenePatch (add furniture box) -> revision 2
      const ref2 = await ws.commitScenePatch(
        ref1.sceneId,
        {
          schemaVersion: 1,
          baseRevision: 1,
          operations: [
            {
              type: 'putFurnitureBox',
              furnitureBox: {
                furnitureId: 'qa_added_desk',
                name: '书房定制悬浮书桌',
                positionMm: [2400, 2200, 0],
                sizeMm: [1800, 700, 750],
                orientationXyzw: [0, 0, 0, 1]
              }
            }
          ]
        },
        session
      )
      assert.equal(ref2.sceneRevision, 2)
      const loaded2 = await ws.readScene(ref2, session)
      assert.ok(loaded2?.furnitureBoxes.some((f) => f.furnitureId === 'qa_added_desk'))

      // 8c. Collision rejection against real imported bitmap asset ID
      const [importedBmp] = await ws.importFiles([landscapePngPath], 'floorplans', session)
      assert.ok(importedBmp?.id)

      const hijackedScene = {
        ...nlSceneMod.generateFloorplanFromPrompt('8m×6m 一室一厅', { sceneId: 'scene_qa_hijack_01' }).scene,
        source: { assetId: importedBmp.id, calibrationRevision: 0 }
      }
      await assert.rejects(
        () => ws.saveParametricScene(hijackedScene, session),
        /reserved assetId/,
        'saveParametricScene must reject non-reserved real bitmap assetId'
      )

      // 8d. Direct collision where an indexed bitmap asset occupies NL_PARAMETRIC_ASSET_ID
      const collisionDir = join(workRoot, 'proj-workspace-collision')
      const wsSeed = new workspaceMod.WorkspaceManager(collisionDir)
      const seedInfo = await wsSeed.getInfo()
      const indexPath = join(seedInfo.projectDir, 'project.index.json')
      const idxJson = JSON.parse(readFileSync(indexPath, 'utf-8'))
      idxJson.assets.push({
        id: workspaceMod.NL_PARAMETRIC_ASSET_ID,
        name: 'colliding_bitmap.png',
        category: 'floorplans',
        extension: '.png',
        createdAt: new Date().toISOString()
      })
      writeFileSync(indexPath, JSON.stringify(idxJson, null, 2), 'utf-8')

      const wsCollide = new workspaceMod.WorkspaceManager(collisionDir)
      const collideSession = await wsCollide.getInfo()
      const collidingScene = nlSceneMod.generateFloorplanFromPrompt('10m×7m 两室一厅', {
        sceneId: 'scene_qa_collide_02'
      }).scene
      await assert.rejects(
        () => wsCollide.saveParametricScene(collidingScene, collideSession),
        /collides with an existing project asset/,
        'saveParametricScene must reject when NL_PARAMETRIC_ASSET_ID collides with an indexed project asset'
      )

      return 'saveParametricScene rev1 -> commitScenePatch rev2 -> bitmap & reserved ID collisions rejected'
    })

    // -----------------------------------------------------------------------
    // 9. inpaintEngine: multi-zone color-coded prompt composer & single-zone backwards compatibility
    // -----------------------------------------------------------------------
    await runSuite('9. inpaintEngine (multi-zone color-coded prompt composer & single-zone backwards compatibility)', async () => {
      // Test 1: 3 active zones (A red chandelier + B blue walnut herringbone floor + C green travertine wall)
      const multiPrompt = inpaintMod.buildInpaintEditPrompt({
        prompt: '',
        mode: 'free-edit',
        blendMode: 'light-blend',
        styleBiblePrompt: 'Quiet luxury dark walnut and honed limestone palette',
        zoneInstructions: [
          {
            zone: 'A',
            colorName: 'red',
            labelZh: '客厅主灯',
            prompt: '更换为意式黄铜枝形吊灯',
            promptEnHint: 'Italian sculptural brushed brass chandelier with warm 2700K LED',
            targetTag: 'chandelier'
          },
          {
            zone: 'B',
            colorName: 'blue',
            labelZh: '客餐厅地面',
            prompt: '替换为深色美国黑胡桃鱼骨拼地板',
            promptEnHint: 'dark American walnut herringbone parquet flooring, matte oil finish',
            targetTag: 'floor'
          },
          {
            zone: 'C',
            colorName: 'green',
            labelZh: '电视背景墙',
            prompt: '更换为罗马米黄哑光洞石大板',
            promptEnHint: 'honed Roman beige travertine stone wall cladding',
            targetTag: 'wall'
          }
        ]
      })
      assert.ok(
        multiPrompt.includes('MULTI-ZONE COLOR-CODED EDITING'),
        'Expected MULTI-ZONE COLOR-CODED EDITING header'
      )
      assert.ok(multiPrompt.includes('[RED ZONE A — 客厅主灯]: 更换为意式黄铜枝形吊灯'), 'Expected [RED ZONE A directive')
      assert.ok(
        multiPrompt.includes('Italian sculptural brushed brass chandelier with warm 2700K LED'),
        'Expected Zone A English hint'
      )
      assert.ok(
        multiPrompt.includes('[BLUE ZONE B — 客餐厅地面]: 替换为深色美国黑胡桃鱼骨拼地板'),
        'Expected [BLUE ZONE B directive'
      )
      assert.ok(
        multiPrompt.includes('dark American walnut herringbone parquet flooring, matte oil finish'),
        'Expected Zone B English hint'
      )
      assert.ok(
        multiPrompt.includes('[GREEN ZONE C — 电视背景墙]: 更换为罗马米黄哑光洞石大板'),
        'Expected [GREEN ZONE C directive'
      )
      assert.ok(
        multiPrompt.includes('honed Roman beige travertine stone wall cladding'),
        'Expected Zone C English hint'
      )
      assert.ok(
        multiPrompt.includes('Strictly apply each instruction ONLY inside its matching colored zone'),
        'Expected strict per-zone spatial isolation clause'
      )
      assert.ok(
        multiPrompt.includes('keep ALL unmasked pixels outside the colored zones 100% identical'),
        'Expected strict unmasked pixel preservation clause'
      )
      assert.ok(
        multiPrompt.includes('remove all colored mask overlays/letter badges'),
        'Expected mask overlay & letter badge removal clause'
      )
      assert.ok(
        multiPrompt.includes('PROJECT STYLE HARMONY'),
        'Expected styleBiblePrompt harmony clause in multi-zone output'
      )

      // Test 2: single-zone request with no zoneInstructions -> clean backwards-compatible single-zone prompt
      const singlePrompt = inpaintMod.buildInpaintEditPrompt({
        prompt: '更换为极简黄铜线性吊灯',
        promptEnHint: 'minimalist linear brushed brass pendant light, 2700K warm glow',
        mode: 'fixture-swap',
        blendMode: 'strict-lock'
      })
      assert.ok(
        singlePrompt.includes('translucent RED painted mask region'),
        'Expected classic single-zone red highlight guidance'
      )
      assert.ok(
        singlePrompt.includes(
          'USER EDIT DIRECTIVE: 更换为极简黄铜线性吊灯 | Architectural specification: minimalist linear brushed brass pendant light, 2700K warm glow'
        ),
        'Expected classic single-zone USER EDIT DIRECTIVE format'
      )
      assert.ok(singlePrompt.includes('STRICT PIXEL & GEOMETRY LOCK'), 'Expected strict pixel lock rule')
      assert.equal(
        singlePrompt.includes('MULTI-ZONE COLOR-CODED EDITING'),
        false,
        'Single-zone prompt must not include multi-zone boilerplate'
      )
      assert.equal(singlePrompt.includes('[RED ZONE A'), false, 'Single-zone prompt must not include [RED ZONE A')
      assert.equal(singlePrompt.includes('[BLUE ZONE B'), false, 'Single-zone prompt must not include [BLUE ZONE B')
      assert.equal(singlePrompt.includes('[GREEN ZONE C'), false, 'Single-zone prompt must not include [GREEN ZONE C')

      // Test 3: empty/whitespace zones in zoneInstructions are safely ignored
      const mixedZonesPrompt = inpaintMod.buildInpaintEditPrompt({
        prompt: '',
        mode: 'material-swap',
        blendMode: 'strict-lock',
        zoneInstructions: [
          {
            zone: 'A',
            colorName: 'red',
            labelZh: '沙发背景墙',
            prompt: '替换为哑光烟熏橡木格栅护墙板'
          },
          {
            zone: 'B',
            colorName: 'blue',
            labelZh: '空白区B',
            prompt: '   \t\n  '
          },
          {
            zone: 'C',
            colorName: 'green',
            labelZh: '空白区C',
            prompt: ''
          }
        ]
      })
      assert.ok(mixedZonesPrompt.includes('[RED ZONE A — 沙发背景墙]: 替换为哑光烟熏橡木格栅护墙板'))
      assert.equal(mixedZonesPrompt.includes('[BLUE ZONE B'), false, 'Whitespace-only Zone B must be ignored')
      assert.equal(mixedZonesPrompt.includes('[GREEN ZONE C'), false, 'Empty Zone C must be ignored')

      const allWhitespaceZonesPrompt = inpaintMod.buildInpaintEditPrompt({
        prompt: '移除地面杂物并还原大理石地砖',
        mode: 'remove-object',
        blendMode: 'strict-lock',
        zoneInstructions: [
          { zone: 'A', colorName: 'red', labelZh: 'A区', prompt: '   ' },
          { zone: 'B', colorName: 'blue', labelZh: 'B区', prompt: '' }
        ]
      })
      assert.equal(
        allWhitespaceZonesPrompt.includes('MULTI-ZONE COLOR-CODED EDITING'),
        false,
        'All-empty zoneInstructions should fall back cleanly to single-zone prompt'
      )
      assert.ok(
        allWhitespaceZonesPrompt.includes('USER EDIT DIRECTIVE: 移除地面杂物并还原大理石地砖'),
        'Single-zone fallback prompt must retain user directive'
      )

      return '3-zone A/B/C directives OK, single-zone backwards-compatible, empty/whitespace zones ignored'
    })

    // -----------------------------------------------------------------------
    // 10. Designer SOP v0.4.0: intakeParser + 5-part PPTX + 6-sheet Excel with brief + A4 SOP report
    // -----------------------------------------------------------------------
    await runSuite('10. Designer SOP v0.4.0 (intakeParser + 5-part PPTX + 6-sheet Excel with brief + A4 SOP report)', async () => {
      // 10a. parseQuestionnaireToBrief on SAMPLE_LIGHT_FRENCH_QUESTIONNAIRE
      const brief = intakeMod.parseQuestionnaireToBrief(sopTypesMod.SAMPLE_LIGHT_FRENCH_QUESTIONNAIRE)
      assert.ok(
        brief.stylePalette.styleName.includes('轻法式'),
        `Expected styleName to include 轻法式, got: ${brief.stylePalette.styleName}`
      )
      assert.ok(
        brief.redlines.some((r) => r.includes('严禁开放式厨房')),
        `Expected 严禁开放式厨房 redline, got: ${JSON.stringify(brief.redlines)}`
      )
      assert.ok(
        brief.redlines.some((r) => r.includes('卧室严禁配置电视或视听设备')),
        `Expected 卧室严禁配置电视或视听设备 redline, got: ${JSON.stringify(brief.redlines)}`
      )
      assert.ok(
        brief.redlines.some((r) => r.includes('全屋严禁配置投影仪')),
        `Expected 全屋严禁配置投影仪 redline, got: ${JSON.stringify(brief.redlines)}`
      )
      assert.ok(
        brief.redlines.some((r) => r.includes('全屋严禁配置鱼缸')),
        `Expected 全屋严禁配置鱼缸 redline, got: ${JSON.stringify(brief.redlines)}`
      )
      assert.ok(
        brief.redlines.some((r) => r.includes('镜前')),
        `Expected 镜前 redline, got: ${JSON.stringify(brief.redlines)}`
      )
      assert.ok(
        brief.mustHaves.some((m) => m.includes('大酒柜')),
        `Expected 大酒柜 must-have, got: ${JSON.stringify(brief.mustHaves)}`
      )
      assert.ok(
        brief.mustHaves.some((m) => m.includes('钢琴')),
        `Expected 钢琴 must-have, got: ${JSON.stringify(brief.mustHaves)}`
      )
      assert.ok(
        brief.equipmentList.some((e) => e.includes('中央空调')),
        `Expected 中央空调 equipment, got: ${JSON.stringify(brief.equipmentList)}`
      )
      assert.ok(
        brief.equipmentList.some((e) => e.includes('地暖')),
        `Expected 地暖 equipment, got: ${JSON.stringify(brief.equipmentList)}`
      )
      assert.ok(
        brief.missingRiskItems.length >= 3,
        `Expected >= 3 missingRiskItems, got ${brief.missingRiskItems.length}`
      )

      const promptGuard = intakeMod.buildGlobalBriefPromptGuard(brief)
      assert.ok(promptGuard.includes('MANDATORY REDLINES') && promptGuard.includes('严禁开放式厨房'))

      // 10b. generateThreeConceptOptions(brief) -> 3 differentiated A/B/C options with 1 recommended
      const conceptOptions = intakeMod.generateThreeConceptOptions(brief, landscapePngPath)
      assert.equal(conceptOptions.length, 3)
      assert.deepEqual(
        conceptOptions.map((o) => o.optionId),
        ['A', 'B', 'C']
      )
      for (const opt of conceptOptions) {
        assert.ok(opt.solves.length > 0, `Option ${opt.optionId} must have solves`)
        assert.ok(opt.sacrifices.length > 0, `Option ${opt.optionId} must have sacrifices`)
        assert.ok(opt.oneLineTradeoff.trim().length > 0, `Option ${opt.optionId} must have oneLineTradeoff`)
      }
      assert.equal(
        conceptOptions.filter((o) => o.recommended).length,
        1,
        'Expected exactly 1 recommended concept option'
      )

      // 10c. Five-part commercial proposal PPTX with brief & conceptOptions
      const sopPptxDir = join(workRoot, 'proj-sop-pptx')
      const fivePartRes = await pptxMod.exportEditablePptxDeck(
        {
          projectTitle: '杭州云栖澜庭·林女士轻法式商业概念提案',
          theme: 'obsidian',
          areaM2: 195,
          mode: 'five-part-proposal',
          brief,
          conceptOptions,
          renders: [
            { title: '轻法式客厅大酒柜视角', url: landscapePngPath, roomTag: '客餐厅公区' },
            { title: '主卧步入式衣帽间视角', url: portraitPngPath, roomTag: '主卧套房' }
          ]
        },
        sopPptxDir
      )
      assert.ok(fivePartRes.slideCount >= 6, `Expected >= 6 slides in 5-part PPTX, got ${fivePartRes.slideCount}`)
      assert.ok(fivePartRes.bytes > 5000)

      const fivePartZip = await JSZip.loadAsync(readFileSync(fivePartRes.pptxPath))
      const fivePartSlideNames = Object.keys(fivePartZip.files)
        .filter((f) => /^ppt\/slides\/slide\d+\.xml$/.test(f))
        .sort()
      assert.equal(fivePartSlideNames.length, fivePartRes.slideCount)

      let allSlidesXml = ''
      for (const sName of fivePartSlideNames) {
        const xml = await fivePartZip.files[sName].async('string')
        assert.equal(xml.includes('undefined'), false, `5-part PPTX ${sName} must not contain "undefined"`)
        allSlidesXml += xml
      }
      assert.ok(allSlidesXml.includes('严禁开放式厨房'), 'Expected Chinese redline text inside 5-part PPTX slides')
      assert.ok(
        allSlidesXml.includes('方案 A') && allSlidesXml.includes('方案 B') && allSlidesXml.includes('方案 C'),
        'Expected A/B/C 3-option comparison text inside 5-part PPTX slides'
      )
      assert.ok(allSlidesXml.includes('轻法式'), 'Expected style name 轻法式 inside 5-part PPTX slides')

      // 10d. 6-sheet Excel with brief -> homeowner MEP rows on Sheet 4 & cross-sheet audit on Sheet 6
      const sopExcelDir = join(workRoot, 'proj-sop-excel')
      const sopExcelRes = await excelMod.exportExcelQuotationAndBom(
        {
          projectTitle: '云栖澜庭195平轻法式',
          areaM2: 195,
          styleName: brief.stylePalette.styleName,
          brief
        },
        sopExcelDir
      )
      assert.equal(sopExcelRes.sheetNames.length, 6)

      const sopWb = new ExcelJS.Workbook()
      await sopWb.xlsx.readFile(sopExcelRes.xlsxPath)
      const s4 = sopWb.getWorksheet('全屋水电点位表')
      assert.ok(s4)
      const s4Zones = []
      s4.eachRow((row, rowNumber) => {
        if (rowNumber >= 2) {
          const val = String(row.getCell(1).value || '')
          if (val) s4Zones.push(val)
        }
      })
      assert.ok(s4Zones.includes('专项·中央空调'), `Expected 专项·中央空调 row on Sheet 4, got: ${s4Zones.join(', ')}`)
      assert.ok(s4Zones.includes('专项·全屋地暖'), `Expected 专项·全屋地暖 row on Sheet 4, got: ${s4Zones.join(', ')}`)
      assert.ok(s4Zones.includes('专项·厨房空调'), `Expected 专项·厨房空调 row on Sheet 4, got: ${s4Zones.join(', ')}`)
      assert.ok(s4Zones.includes('专项·大酒柜'), `Expected 专项·大酒柜 row on Sheet 4, got: ${s4Zones.join(', ')}`)
      assert.ok(s4Zones.includes('专项·钢琴区'), `Expected 专项·钢琴区 row on Sheet 4, got: ${s4Zones.join(', ')}`)

      const sopS6 = sopWb.getWorksheet('五金单列防替换表')
      assert.ok(sopS6)
      assert.equal(sopS6.getCell('D19').value?.formula, "'三档造价总览'!D13")
      assert.equal(sopS6.getCell('D20').value?.formula, "'主材采购与交期表'!L16")
      assert.equal(sopS6.getCell('D21').value?.formula, "'五金单列防替换表'!I15")
      assert.equal(sopS6.getCell('D22').value?.formula, 'D20+D21')
      assert.ok(String(sopS6.getCell('F22').value?.formula || '').startsWith('IF(D22<=D19,'))

      // 10e. A4 standalone SOP report: zero CDN, XSS escaping, >= 3 change-order retrospective alert
      const sopReportDir = join(workRoot, 'proj-sop-report')
      const sopState = sopTypesMod.createDefaultSopState()
      sopState.brief = brief
      sopState.conceptOptions = conceptOptions
      sopState.changeOrders = [
        {
          id: 'co-1',
          code: 'CO-01',
          date: '2026-12-01',
          reason: '<img src=x onerror=alert(2)>增补厨房专用空调冷凝排水改道',
          impactScope: '封闭中厨天花与排水',
          costDeltaCny: 3200,
          status: 'signed',
          signedBy: '林女士'
        },
        {
          id: 'co-2',
          code: 'CO-02',
          date: '2026-12-02',
          reason: '大酒柜内部加装恒温散热格栅与层板感应灯带',
          impactScope: '餐厅高定柜体与弱电',
          costDeltaCny: 4800,
          status: 'signed',
          signedBy: '林女士'
        },
        {
          id: 'co-3',
          code: 'CO-03',
          date: '2026-12-03',
          reason: '双阴面卫生间镜前防雾灯带升级 Ra97 调光驱动',
          impactScope: '主卫/客卫照明回路',
          costDeltaCny: 2100,
          status: 'pending'
        }
      ]
      const reportRes = sopReportMod.exportSopDeliveryReport(
        {
          projectTitle: '<script>alert("sop-xss")</script>云栖澜庭轻法式全案',
          sopState
        },
        sopReportDir
      )
      assert.ok(existsSync(reportRes.htmlPath))
      assert.ok(reportRes.bytes > 3000)

      const reportHtml = readFileSync(reportRes.htmlPath, 'utf-8')
      assert.equal(
        /https?:\/\/(?:cdn|unpkg|cdnjs|fonts\.googleapis|jsdelivr)/i.test(reportHtml),
        false,
        'SOP report HTML must have zero external CDN references'
      )
      assert.equal(reportHtml.includes('<script src='), false, 'SOP report HTML must not load external scripts')
      assert.equal(reportHtml.includes('<link rel="stylesheet"'), false, 'SOP report HTML must not load external stylesheets')
      assert.equal(
        reportHtml.includes('<script>alert("sop-xss")</script>'),
        false,
        'XSS script tag in projectTitle must be escaped'
      )
      assert.equal(
        reportHtml.includes('<img src=x onerror=alert(2)>'),
        false,
        'XSS img payload in change order must be escaped'
      )
      assert.ok(reportHtml.includes('&lt;script&gt;alert(&quot;sop-xss&quot;)&lt;/script&gt;'))
      assert.ok(reportHtml.includes('&lt;img src=x onerror=alert(2)&gt;'))
      assert.ok(reportHtml.includes('@page') && reportHtml.includes('A4'), 'Expected A4 print layout styles')
      assert.ok(
        reportHtml.includes('需求遗漏复盘提醒') && reportHtml.includes('3 项预警阈值'),
        'Expected >= 3 change-order retrospective alert banner'
      )

      return `brief(${brief.redlines.length} redlines/${brief.missingRiskItems.length} risks), 3 options A/B/C, 5-part PPTX(${fivePartRes.slideCount}p), 6-sheet Excel(+${s4Zones.filter((z) => z.startsWith('专项·')).length} MEP), A4 SOP HTML(0 CDN/XSS safe/retro-alert)`
    })

    // -----------------------------------------------------------------------
    // 11. TLA+ Formal State-Machine Verification & Live Concurrency Proofs
    // -----------------------------------------------------------------------
    await runSuite('11. TLA+ Formal State-Machine Verification & Live Concurrency Proofs', async () => {
      // 11a. Verify formal TLA+ spec exists and declares all 11 invariants
      const tlaSpecPath = join(ROOT, 'specs', 'DesignWorkbench_Model.tla')
      assert.ok(existsSync(tlaSpecPath), 'Expected formal TLA+ specification at specs/DesignWorkbench_Model.tla')
      const tlaText = readFileSync(tlaSpecPath, 'utf-8')
      const requiredInvariants = [
        'Inv_TLA01_SceneRevisionMonotonic',
        'Inv_TLA02_SampleAssetUniqueness',
        'Inv_TLA03_WalkthroughIpcCorrelation',
        'Inv_TLA04_WalkthroughTerminalMonotonic',
        'Inv_TLA05_InpaintEpochGuard',
        'Inv_TLA06_Studio3DExportFloorMutex',
        'Inv_TLA07_CloudTexFloorMatch',
        'Inv_TLA08_TopmostEscOnly',
        'Inv_TLA09_SopStageGateSoundness',
        'Inv_TLA10_SopFrozenConceptImmutable',
        'Inv_TLA11_AgentActiveTaskSoundness',
        'SafetyInvariant'
      ]
      for (const invName of requiredInvariants) {
        assert.ok(tlaText.includes(invName), `TLA+ spec must declare ${invName}`)
      }

      // Generic exhaustive BFS state-space explorer matching DesignWorkbench_Model.tla
      const exploreBfs = ({ name, init, serialize, nextStates, checkInvariants, maxStates = 50000 }) => {
        const visited = new Set()
        const queue = [init]
        visited.add(serialize(init))
        let transitions = 0

        for (let head = 0; head < queue.length; head++) {
          const state = queue[head]
          const violations = checkInvariants(state)
          assert.deepEqual(
            violations,
            [],
            `TLA+ Safety violation in ${name} at state ${serialize(state)}: ${violations.join('; ')}`
          )
          for (const next of nextStates(state)) {
            transitions++
            const key = serialize(next)
            if (!visited.has(key)) {
              visited.add(key)
              assert.ok(
                visited.size <= maxStates,
                `${name} exceeded state bound ${maxStates} (check model bounds)`
              )
              queue.push(next)
            }
          }
        }
        assert.ok(visited.size > 10, `${name} explored too few states (${visited.size})`)
        return { states: visited.size, transitions }
      }

      // SM1: Walkthrough IPC Progress Correlation (TLA-03) & Terminal Monotonicity (TLA-04)
      const sm1 = exploreBfs({
        name: 'SM1_WalkthroughIPC',
        init: {
          project: 'P1',
          session: 1,
          nextRunId: 1,
          activeRun: 0,
          segStatus: 'idle',
          segOwnerProj: 'NONE',
          segTerminalRun: 0,
          inFlight: [] // sorted strings: `${proj}|${sess}|${runId}|${phase}`
        },
        serialize: (s) =>
          `${s.project}:${s.session}:${s.nextRunId}:${s.activeRun}:${s.segStatus}:${s.segOwnerProj}:${s.segTerminalRun}:[${s.inFlight.join(',')}]`,
        nextStates: (s) => {
          const out = []
          // WT_StartSegment(seg1, termPhase)
          if (s.nextRunId <= 3) {
            for (const termPhase of ['succeeded', 'failed']) {
              const r = s.nextRunId
              const msgSet = new Set(s.inFlight)
              msgSet.add(`${s.project}|${s.session}|${r}|polling`)
              msgSet.add(`${s.project}|${s.session}|${r}|${termPhase}`)
              out.push({
                ...s,
                nextRunId: r + 1,
                activeRun: r,
                segStatus: 'running',
                segOwnerProj: s.project,
                inFlight: Array.from(msgSet).sort()
              })
            }
          }
          // WT_SwitchProject(p)
          if (s.session < 2) {
            const otherProj = s.project === 'P1' ? 'P2' : 'P1'
            out.push({
              ...s,
              project: otherProj,
              session: s.session + 1,
              activeRun: 0,
              segStatus: 'idle',
              segOwnerProj: 'NONE',
              segTerminalRun: 0
            })
          }
          // WT_DeliverProgress(m) — arbitrary async IPC reordering
          for (let i = 0; i < s.inFlight.length; i++) {
            const msg = s.inFlight[i]
            const [proj, sessStr, runIdStr, phase] = msg.split('|')
            const sess = Number(sessStr)
            const runId = Number(runIdStr)
            const remaining = s.inFlight.filter((_, idx) => idx !== i)
            const correlated = proj === s.project && sess === s.session && runId === s.activeRun
            const alreadyTerminal = s.segStatus === 'succeeded' || s.segStatus === 'failed'
            if (!correlated || alreadyTerminal) {
              out.push({ ...s, inFlight: remaining })
            } else if (phase === 'succeeded' || phase === 'failed') {
              out.push({
                ...s,
                segStatus: phase,
                segOwnerProj: s.project,
                segTerminalRun: runId,
                inFlight: remaining
              })
            } else {
              out.push({
                ...s,
                segStatus: 'running',
                segOwnerProj: s.project,
                inFlight: remaining
              })
            }
          }
          return out
        },
        checkInvariants: (s) => {
          const v = []
          // Inv_TLA03_WalkthroughIpcCorrelation
          if (s.segStatus !== 'idle' && (s.segOwnerProj !== s.project || s.activeRun <= 0)) {
            v.push('TLA-03: cross-project/uncorrelated IPC corrupted segment')
          }
          // Inv_TLA04_WalkthroughTerminalMonotonic
          if (
            s.activeRun > 0 &&
            s.segTerminalRun === s.activeRun &&
            s.segStatus !== 'succeeded' &&
            s.segStatus !== 'failed'
          ) {
            v.push('TLA-04: terminal walkthrough segment regressed to non-terminal')
          }
          return v
        }
      })

      // SM2: Inpaint Studio Epoch Guard (TLA-05)
      const sm2 = exploreBfs({
        name: 'SM2_InpaintEpochGuard',
        init: {
          open: false,
          epoch: 1,
          sourceId: 'imgA',
          busy: false,
          busyEpoch: 0,
          revisions: [],
          pending: [] // sorted strings: `${epoch}|${src}`
        },
        serialize: (s) =>
          `${s.open ? 1 : 0}:${s.epoch}:${s.sourceId}:${s.busy ? 1 : 0}:${s.busyEpoch}:[${s.revisions.join(',')}]:[${s.pending.join(',')}]`,
        nextStates: (s) => {
          const out = []
          if (s.epoch < 4) {
            for (const src of ['imgA', 'imgB']) {
              out.push({
                ...s,
                open: true,
                epoch: s.epoch + 1,
                sourceId: src,
                busy: false,
                busyEpoch: 0,
                revisions: []
              })
            }
            if (s.open) {
              out.push({
                ...s,
                open: false,
                epoch: s.epoch + 1,
                busy: false,
                busyEpoch: 0,
                revisions: []
              })
            }
          }
          if (s.open && !s.busy && s.revisions.length < 2) {
            const pendSet = new Set(s.pending)
            pendSet.add(`${s.epoch}|${s.sourceId}`)
            out.push({
              ...s,
              busy: true,
              busyEpoch: s.epoch,
              pending: Array.from(pendSet).sort()
            })
          }
          for (let i = 0; i < s.pending.length; i++) {
            const [epStr, src] = s.pending[i].split('|')
            const ep = Number(epStr)
            const remaining = s.pending.filter((_, idx) => idx !== i)
            if (s.open && ep === s.epoch && src === s.sourceId) {
              out.push({
                ...s,
                revisions: [...s.revisions, src],
                busy: false,
                busyEpoch: 0,
                pending: remaining
              })
            } else {
              out.push({ ...s, pending: remaining })
            }
          }
          return out
        },
        checkInvariants: (s) => {
          const v = []
          // Inv_TLA05_InpaintEpochGuard
          if (s.revisions.some((src) => src !== s.sourceId)) {
            v.push('TLA-05: stale inpaint revision committed into mismatched source')
          }
          if (s.busy && (!s.open || s.busyEpoch !== s.epoch)) {
            v.push('TLA-05: busy indicator desynchronized from open epoch')
          }
          return v
        }
      })

      // SM3: Studio3D Scene Upsert (TLA-01), Export/Floor Mutex (TLA-06), Cloud-Tex Guard (TLA-07), Topmost Esc (TLA-08)
      const sm3a = exploreBfs({
        name: 'SM3_SceneRevisionUpsert',
        init: {
          sceneRev: 0,
          prevSceneRev: 0,
          sceneHash: 0
        },
        serialize: (s) => `${s.sceneRev}:${s.prevSceneRev}:${s.sceneHash}`,
        nextStates: (s) => {
          const out = []
          const latestRev = s.sceneRev
          const latestHash = s.sceneHash
          for (const reqRev of [1, 2, 3, 4]) {
            for (const reqHash of [1, 2]) {
              if (latestRev === 0) {
                out.push({ prevSceneRev: latestRev, sceneRev: reqRev, sceneHash: reqHash })
              } else if (reqRev < latestRev) {
                // Stale revision rejected cleanly (no-op)
                out.push({ ...s })
              } else if (reqRev === latestRev && reqHash === latestHash) {
                // Idempotent repeat save (no-op)
                out.push({ ...s })
              } else if (reqRev === latestRev && reqHash !== latestHash) {
                // Auto-bump cleanly to latestRev + 1
                if (latestRev < 4) {
                  out.push({ prevSceneRev: latestRev, sceneRev: latestRev + 1, sceneHash: reqHash })
                }
              } else {
                // reqRev > latestRev
                out.push({ prevSceneRev: latestRev, sceneRev: reqRev, sceneHash: reqHash })
              }
            }
          }
          return out
        },
        checkInvariants: (s) => {
          const v = []
          if (s.sceneRev < s.prevSceneRev) {
            v.push('TLA-01: scene revision regressed')
          }
          return v
        }
      })

      const sm3b = exploreBfs({
        name: 'SM3_Studio3D_ExportMutexCloudTex',
        init: {
          floor: '1F',
          floorEpoch: 1,
          exporting: false,
          exportFloor: 'NONE',
          cloudTexInFlight: [], // `${floor}|${floorEpoch}|${texId}`
          appliedTexFloor: { '1F': 'NONE', '2F': 'NONE' }
        },
        serialize: (s) =>
          `${s.floor}:${s.floorEpoch}:${s.exporting ? 1 : 0}:${s.exportFloor}:` +
          `t(${s.appliedTexFloor['1F']},${s.appliedTexFloor['2F']}):[${s.cloudTexInFlight.join(',')}]`,
        nextStates: (s) => {
          const out = []
          // S3D_StartExport / S3D_FinishExport
          if (!s.exporting) {
            out.push({ ...s, exporting: true, exportFloor: s.floor })
          } else {
            out.push({ ...s, exporting: false, exportFloor: 'NONE' })
          }
          // S3D_SwitchFloor (TLA-06 mutex: requires !s.exporting)
          if (!s.exporting && s.floorEpoch < 4) {
            const nextFloor = s.floor === '1F' ? '2F' : '1F'
            out.push({ ...s, floor: nextFloor, floorEpoch: s.floorEpoch + 1 })
          }
          // S3D_RequestCloudTex
          for (const tex of ['texWood', 'texMarble']) {
            const texSet = new Set(s.cloudTexInFlight)
            const key = `${s.floor}|${s.floorEpoch}|${tex}`
            if (!texSet.has(key)) {
              texSet.add(key)
              out.push({ ...s, cloudTexInFlight: Array.from(texSet).sort() })
            }
          }
          // S3D_ApplyCloudTex (TLA-07 floor+epoch guard)
          for (let i = 0; i < s.cloudTexInFlight.length; i++) {
            const [reqFloor, reqEpStr] = s.cloudTexInFlight[i].split('|')
            const reqEp = Number(reqEpStr)
            const remaining = s.cloudTexInFlight.filter((_, idx) => idx !== i)
            if (reqFloor === s.floor && reqEp === s.floorEpoch) {
              out.push({
                ...s,
                appliedTexFloor: { ...s.appliedTexFloor, [s.floor]: reqFloor },
                cloudTexInFlight: remaining
              })
            } else {
              out.push({ ...s, cloudTexInFlight: remaining })
            }
          }
          return out
        },
        checkInvariants: (s) => {
          const v = []
          for (const fl of ['1F', '2F']) {
            if (s.appliedTexFloor[fl] !== 'NONE' && s.appliedTexFloor[fl] !== fl) {
              v.push(`TLA-07: cloud texture from ${s.appliedTexFloor[fl]} applied to ${fl}`)
            }
          }
          if (s.exporting && s.exportFloor !== s.floor) {
            v.push('TLA-06: floor switched underneath an active export')
          }
          return v
        }
      })

      const sm3c = exploreBfs({
        name: 'SM3_TopmostEscStack',
        init: { stack: [], lastClosed: 'NONE', closedWasTop: true },
        serialize: (s) => `[${s.stack.join(',')}]:${s.lastClosed}:${s.closedWasTop ? 1 : 0}`,
        nextStates: (s) => {
          const out = []
          for (const m of ['sop', 'studio3d', 'inpaint', 'lightbox']) {
            if (!s.stack.includes(m)) {
              out.push({ ...s, stack: [...s.stack, m] })
            }
          }
          if (s.stack.length > 0) {
            const top = s.stack[s.stack.length - 1]
            out.push({
              stack: s.stack.slice(0, -1),
              lastClosed: top,
              closedWasTop: s.closedWasTop && top === s.stack[s.stack.length - 1]
            })
          }
          return out
        },
        checkInvariants: (s) => {
          const v = []
          if (!s.closedWasTop) v.push('TLA-08: Escape closed a non-topmost modal')
          if (new Set(s.stack).size !== s.stack.length) v.push('TLA-08: duplicate modal on stack')
          return v
        }
      })

      // SM4: Designer SOP Stage-Gate Monotonicity (TLA-09) & Frozen Concept Immutability (TLA-10)
      const sm4 = exploreBfs({
        name: 'SM4_SopStageGates',
        init: {
          briefParsed: false,
          stage: 1,
          signed: [false, false, false, false], // indices 0..3 -> stages 1..4
          selected: 'NONE',
          frozen: 'NONE',
          drawingsDone: false
        },
        serialize: (s) =>
          `${s.briefParsed ? 1 : 0}:${s.stage}:${s.signed.map((b) => (b ? 1 : 0)).join('')}:${s.selected}:${s.frozen}:${s.drawingsDone ? 1 : 0}`,
        nextStates: (s) => {
          const out = []
          if (!s.briefParsed) out.push({ ...s, briefParsed: true })
          if (s.briefParsed && !s.signed[0]) {
            out.push({ ...s, signed: [true, s.signed[1], s.signed[2], s.signed[3]] })
          }
          // TLA-10 guard: concept selection only while Stage 2 is NOT frozen
          if (s.signed[0] && !s.signed[1]) {
            for (const opt of ['A', 'B', 'C']) {
              out.push({ ...s, selected: opt })
            }
          }
          if (s.signed[0] && !s.signed[1] && s.selected !== 'NONE') {
            out.push({
              ...s,
              signed: [s.signed[0], true, s.signed[2], s.signed[3]],
              frozen: s.selected
            })
          }
          // Explicit authorized unlock clears downstream gates and clamps active stage
          if (s.signed[1]) {
            out.push({
              ...s,
              signed: [s.signed[0], false, false, false],
              frozen: 'NONE',
              stage: s.stage > 2 ? 2 : s.stage
            })
          }
          if (s.signed[1] && !s.drawingsDone) {
            out.push({ ...s, drawingsDone: true })
          }
          if (s.signed[1] && s.drawingsDone && !s.signed[2]) {
            out.push({ ...s, signed: [s.signed[0], s.signed[1], true, s.signed[3]] })
          }
          if (s.signed[2] && !s.signed[3]) {
            out.push({ ...s, signed: [s.signed[0], s.signed[1], s.signed[2], true] })
          }
          // TLA-09 guarded stage navigation
          for (const target of [1, 2, 3, 4]) {
            if (target === s.stage) continue
            if (target === 2 && !s.signed[0]) continue
            if (target === 3 && (!s.signed[0] || !s.signed[1] || s.frozen === 'NONE')) continue
            if (target === 4 && (!s.signed[0] || !s.signed[1] || !s.signed[2])) continue
            out.push({ ...s, stage: target })
          }
          return out
        },
        checkInvariants: (s) => {
          const v = []
          // Inv_TLA09_SopStageGateSoundness
          if (s.signed[0] && !s.briefParsed) v.push('TLA-09: stage 1 signed without brief')
          if (s.signed[1] && (!s.signed[0] || s.frozen === 'NONE')) v.push('TLA-09: stage 2 signed without stage 1/frozen')
          if (s.signed[2] && (!s.signed[1] || !s.drawingsDone)) v.push('TLA-09: stage 3 signed without stage 2/drawings')
          if (s.signed[3] && !s.signed[2]) v.push('TLA-09: stage 4 signed without stage 3')
          if (s.stage >= 2 && !s.signed[0]) v.push('TLA-09: entered stage >=2 before stage 1 sign-off')
          if (s.stage >= 3 && !s.signed[1]) v.push('TLA-09: entered stage >=3 before stage 2 freeze')
          if (s.stage >= 4 && !s.signed[2]) v.push('TLA-09: entered stage 4 before stage 3 sign-off')
          // Inv_TLA10_SopFrozenConceptImmutable
          if (s.signed[1] && (s.frozen === 'NONE' || s.selected !== s.frozen)) {
            v.push('TLA-10: frozen concept mutated while Stage 2 is locked')
          }
          return v
        }
      })

      // SM5a: Concurrent Code Agent activeTask Soundness (TLA-11)
      const sm5a = exploreBfs({
        name: 'SM5_CodeAgentActiveTask',
        init: {
          activeTask: 0,
          running: false,
          nextTask: 1,
          tasks: ['idle', 'idle', 'idle'], // tasks 1..3
          displayedTask: 0
        },
        serialize: (s) => `${s.activeTask}:${s.running ? 1 : 0}:${s.nextTask}:${s.displayedTask}:[${s.tasks.join(',')}]`,
        nextStates: (s) => {
          const out = []
          if (s.nextTask <= 3) {
            const t = s.nextTask
            const nextTasks = [...s.tasks]
            nextTasks[t - 1] = 'running'
            out.push({
              activeTask: t,
              running: true,
              nextTask: t + 1,
              tasks: nextTasks,
              displayedTask: t
            })
          }
          for (let t = 1; t <= 3; t++) {
            if (s.tasks[t - 1] !== 'running') continue
            // AGENT_DeliverProgress(t) with TLA-11 guard
            out.push({
              ...s,
              displayedTask: t === s.activeTask ? t : s.displayedTask
            })
            // AGENT_FinishTask(t, outcome) with TLA-11 guard
            for (const outcome of ['done', 'cancelled', 'failed']) {
              const nextTasks = [...s.tasks]
              nextTasks[t - 1] = outcome
              out.push({
                ...s,
                tasks: nextTasks,
                activeTask: t === s.activeTask ? 0 : s.activeTask,
                running: t === s.activeTask ? false : s.running
              })
            }
          }
          return out
        },
        checkInvariants: (s) => {
          const v = []
          // Inv_TLA11_AgentActiveTaskSoundness
          if ((s.activeTask === 0) !== !s.running) {
            v.push('TLA-11: running flag out of sync with activeTask')
          }
          if (s.activeTask !== 0 && s.tasks[s.activeTask - 1] !== 'running') {
            v.push('TLA-11: activeTask points to non-running task')
          }
          if (s.activeTask !== 0 && s.displayedTask !== s.activeTask) {
            v.push('TLA-11: stale task progress overwrote activeTask display')
          }
          return v
        }
      })

      // SM5b: Atomic Sample Villa Import (TLA-02)
      const sm5b = exploreBfs({
        name: 'SM5_AtomicSampleVillaImport',
        init: {
          workers: ['idle', 'idle', 'idle'],
          counts: [0, 0] // 2 sample files
        },
        serialize: (s) => `[${s.workers.join(',')}]:[${s.counts.join(',')}]`,
        nextStates: (s) => {
          const out = []
          for (let w = 0; w < s.workers.length; w++) {
            if (s.workers[w] === 'idle') {
              const nw = [...s.workers]
              nw[w] = 'staged'
              out.push({ ...s, workers: nw })
            } else if (s.workers[w] === 'staged') {
              // Single atomic WorkspaceManager.enqueue() critical section
              const nw = [...s.workers]
              nw[w] = 'done'
              const nc = s.counts.map((c) => (c === 0 ? 1 : c))
              out.push({ workers: nw, counts: nc })
            }
          }
          return out
        },
        checkInvariants: (s) => {
          const v = []
          if (s.counts.some((c) => c > 1)) {
            v.push('TLA-02: TOCTOU duplicate sample asset created')
          }
          return v
        }
      })

      const totalExploredStates =
        sm1.states + sm2.states + sm3a.states + sm3b.states + sm3c.states + sm4.states + sm5a.states + sm5b.states

      // 11b. Live runtime proof [TLA-01]: WorkspaceManager.saveScene monotonic linearizable upsert
      const tla01Dir = join(workRoot, 'proj-tla-01')
      const ws01 = new workspaceMod.WorkspaceManager(tla01Dir)
      const sess01 = await ws01.getInfo()

      const sceneV1 = nlSceneMod.generateFloorplanFromPrompt(
        '建一个 10m×8m 两室两厅，层高 3.0m，客厅放沙发',
        { sceneId: 'scene_tla01_upsert' }
      ).scene
      assert.equal(sceneV1.revision, 1)

      // 1st save @ rev 1 -> rev 1
      const ref1 = await ws01.saveScene(sceneV1, sess01)
      assert.equal(ref1.sceneRevision, 1)

      // Repeat identical save @ rev 1 -> idempotent, returns rev 1, zero duplicate write
      const ref1Repeat = await ws01.saveScene(sceneV1, sess01)
      assert.equal(ref1Repeat.sceneRevision, 1)
      const idxAfterRepeat = JSON.parse(readFileSync(join(sess01.projectDir, 'project.index.json'), 'utf-8'))
      assert.equal(
        idxAfterRepeat.scenes.filter((sc) => sc.sceneId === 'scene_tla01_upsert').length,
        1,
        'Identical repeat saveScene must not write a duplicate scene revision'
      )

      // Advance explicitly to rev 2 -> rev 2
      const sceneV2 = {
        ...sceneV1,
        revision: 2,
        furnitureBoxes: [
          ...sceneV1.furnitureBoxes,
          {
            furnitureId: 'tla01_desk_v2',
            name: '书房实木书桌',
            positionMm: [2200, 1800, 0],
            sizeMm: [1600, 750, 750],
            orientationXyzw: [0, 0, 0, 1]
          }
        ]
      }
      const ref2 = await ws01.saveScene(sceneV2, sess01)
      assert.equal(ref2.sceneRevision, 2)
      const readV2 = await ws01.readScene(ref2, sess01)
      assert.ok(readV2 && readV2.revision === 2 && readV2.furnitureBoxes.some((f) => f.furnitureId === 'tla01_desk_v2'))

      // Save modified scene STILL carrying rev 2 -> auto-bumps cleanly to rev 3!
      const modifiedAtV2 = {
        ...sceneV2,
        furnitureBoxes: [
          ...sceneV2.furnitureBoxes,
          {
            furnitureId: 'tla01_lamp_v3',
            name: '黄铜落地阅读灯',
            positionMm: [3600, 2000, 0],
            sizeMm: [450, 450, 1650],
            orientationXyzw: [0, 0, 0, 1]
          }
        ]
      }
      const ref3 = await ws01.saveScene(modifiedAtV2, sess01)
      assert.equal(ref3.sceneRevision, 3, 'Modified scene at latest revision must auto-bump cleanly to rev 3')
      const readV3 = await ws01.readScene(ref3, sess01)
      assert.ok(readV3 && readV3.revision === 3 && readV3.furnitureBoxes.some((f) => f.furnitureId === 'tla01_lamp_v3'))

      // Stale rev 1 must be rejected cleanly
      await assert.rejects(
        () => ws01.saveScene(sceneV1, sess01),
        /Stale scene revision/,
        'Stale lower scene revision must be rejected'
      )

      const idxFinal01 = JSON.parse(readFileSync(join(sess01.projectDir, 'project.index.json'), 'utf-8'))
      assert.deepEqual(
        idxFinal01.scenes.filter((sc) => sc.sceneId === 'scene_tla01_upsert').map((sc) => sc.revision),
        [1, 2, 3]
      )

      // 11c. Live runtime proof [TLA-02]: concurrent WorkspaceManager.importFilesIfMissingByName -> zero TOCTOU duplicates
      const tla02Dir = join(workRoot, 'proj-tla-02')
      const ws02 = new workspaceMod.WorkspaceManager(tla02Dir)
      const sess02 = await ws02.getInfo()

      const sampleName = '01_入户玄关轴线.png'
      const stagedCopies = [0, 1, 2].map((idx) => {
        const dir = join(workRoot, `tla02-stage-${idx}`)
        mkdirSync(dir, { recursive: true })
        const p = join(dir, sampleName)
        writeFileSync(p, landscapePng)
        return p
      })

      const concurrentRuns = await Promise.all(
        stagedCopies.map((p) => ws02.importFilesIfMissingByName([p], 'renders', sess02))
      )
      const totalImported = concurrentRuns.reduce((sum, r) => sum + r.imported.length, 0)
      const totalSkipped = concurrentRuns.reduce((sum, r) => sum + r.skippedCount, 0)
      assert.equal(totalImported, 1, `Expected totalImported === 1 under 3x concurrency, got ${totalImported}`)
      assert.equal(totalSkipped, 2, `Expected totalSkipped === 2 under 3x concurrency, got ${totalSkipped}`)
      for (const r of concurrentRuns) {
        assert.equal(r.totalAssets, 1)
      }

      const snap02 = await ws02.getSnapshot(sess02)
      assert.equal(snap02.assets.length, 1, 'Workspace index must contain exactly 1 asset')
      assert.equal(snap02.assets[0].name, sampleName)

      const rendersOnDisk = readdirSync(join(sess02.projectDir, 'renders')).filter((f) => f.endsWith('.png'))
      assert.equal(rendersOnDisk.length, 1, `Expected exactly 1 file on disk in renders/, found ${rendersOnDisk.length}`)

      return `BFS 0 violations across 11 invariants (${totalExploredStates} states: SM1=${sm1.states}, SM2=${sm2.states}, SM3=${sm3a.states + sm3b.states + sm3c.states}, SM4=${sm4.states}, SM5=${sm5a.states + sm5b.states}); live TLA-01 rev 1->1->2->3+stale-reject & TLA-02 3x concurrent import=1 disk copy`
    })

    // -----------------------------------------------------------------------
    // 12. v0.6.0 Studio Toolkit (Mobile Questionnaire & Review Loop, White-Label,
    //     Budget Trade-Offs, Site Survey Pinboard & Whole-House Batch Matrix)
    // -----------------------------------------------------------------------
    await runSuite('12. v0.6.0 Studio Toolkit (White-Label, Mobile Loop, Trade-Offs, Survey & Batch Matrix)', async () => {
      const assertZeroExternalCdnAndSafeScripts = (html, label) => {
        assert.equal(
          /<script[^>]+src\s*=\s*["']?https?:\/\//i.test(html),
          false,
          `${label}: must not load external scripts via http(s)://`
        )
        assert.equal(
          /<link[^>]+href\s*=\s*["']?https?:\/\//i.test(html),
          false,
          `${label}: must not load external stylesheets via http(s)://`
        )
        assert.equal(
          /@import\s+(?:url\()?["']?https?:\/\//i.test(html),
          false,
          `${label}: must not use external CSS @import`
        )
        assert.equal(
          /https?:\/\/(?:cdn|unpkg|cdnjs|fonts\.googleapis|jsdelivr)/i.test(html),
          false,
          `${label}: must have zero external CDN references`
        )
        assert.equal(html.includes('.innerHTML'), false, `${label}: must not use .innerHTML`)

        const scriptRegex = /<script([^>]*)>([\s\S]*?)<\/script>/gi
        let jsBlockCount = 0
        let jsonBlockCount = 0
        let match
        while ((match = scriptRegex.exec(html)) !== null) {
          const attrs = match[1] || ''
          const body = match[2] || ''
          if (/type\s*=\s*["']application\/json["']/i.test(attrs)) {
            JSON.parse(body)
            jsonBlockCount++
          } else {
            new Function(body)
            jsBlockCount++
          }
        }
        assert.ok(jsBlockCount >= 1, `${label}: expected >= 1 compilable inline <script> block`)
        return { jsBlockCount, jsonBlockCount }
      }

      // 12a. exportMobileClientQuestionnaire: XSS escaping, zero CDN, zero innerHTML, compilable JS
      const xssBrandProfile = {
        studioName: '云栖工作室</script><img src=x onerror=alert(1)>',
        tagline: 'QUIET IS NOT EMPTY · 全案设计',
        leadDesigner: '林主案',
        contactPhone: '13800138000',
        wechatId: 'yunqi_studio',
        defaultTheme: 'obsidian'
      }
      const qDir = join(workRoot, 'proj-v06-questionnaire')
      const qRes = clientQuestionnaireMod.exportMobileClientQuestionnaire(
        { projectTitle: '杭州云栖澜庭·业主调研', brandProfile: xssBrandProfile },
        qDir
      )
      assert.ok(existsSync(qRes.htmlPath), 'Mobile client questionnaire HTML must exist on disk')
      assert.ok(qRes.bytes > 5000, `Expected questionnaire bytes > 5000, got ${qRes.bytes}`)
      const qHtml = readFileSync(qRes.htmlPath, 'utf-8')
      assertZeroExternalCdnAndSafeScripts(qHtml, 'MobileQuestionnaire')
      assert.equal(
        qHtml.includes('</script><img src=x onerror=alert(1)>'),
        false,
        'MobileQuestionnaire must escape </script><img XSS payload'
      )
      assert.ok(qHtml.includes('云栖工作室') && qHtml.includes('林主案'), 'MobileQuestionnaire must embed brand studioName & leadDesigner')

      // 12b. [DW_INTAKE_V1] lossless roundtrip into parseQuestionnaireToBrief
      const intakeReceipt = toolkitHelpersMod.encodeInteractiveIntakeReceipt({
        clientName: '陈先生',
        projectLocation: '杭州云栖澜庭',
        areaM2: 180,
        budgetWan: 55,
        roomLayout: '四室两厅两卫',
        propertyType: '大平层',
        styles: ['轻法式'],
        colors: ['暖白色', '浅灰色', '胡桃木色'],
        redlines: [
          '严禁开放式厨房（必须封闭式强排烟中厨）',
          '主卧严禁电视或视听设备',
          '卫生间镜前严禁顶射灯（必须改用镜前灯带）'
        ],
        mustHaves: [
          '独立大酒柜与藏酒展示区',
          '独立钢琴摆放位',
          '封闭式易清洁中厨（强吸力烟机）'
        ],
        equipmentList: ['中央空调', '全屋地暖', '厨房专用空调', '嵌入式蒸箱', '洗碗机']
      })
      assert.ok(intakeReceipt.includes('[DW_INTAKE_V1]') && intakeReceipt.includes('[/DW_INTAKE_V1]'))

      const parsedBrief = intakeMod.parseQuestionnaireToBrief(intakeReceipt)
      assert.equal(parsedBrief.areaM2, 180, `Expected areaM2 === 180, got ${parsedBrief.areaM2}`)
      assert.equal(parsedBrief.budgetWan, 55, `Expected budgetWan === 55, got ${parsedBrief.budgetWan}`)
      assert.ok(
        parsedBrief.stylePalette.styleName.includes('轻法式'),
        `Expected styleName to include 轻法式, got ${parsedBrief.stylePalette.styleName}`
      )
      assert.ok(
        parsedBrief.redlines.some((r) => /开放式厨房|封闭/.test(r)),
        'Expected closed-kitchen redline preserved'
      )
      assert.ok(
        parsedBrief.redlines.some((r) => /电视/.test(r)),
        'Expected no-bedroom-TV redline preserved'
      )
      assert.ok(
        parsedBrief.redlines.some((r) => /镜前|射灯/.test(r)),
        'Expected mirror-light-strip redline preserved'
      )
      assert.ok(
        parsedBrief.mustHaves.some((m) => m.includes('大酒柜')),
        'Expected mustHave 大酒柜 preserved'
      )
      assert.ok(
        parsedBrief.mustHaves.some((m) => m.includes('钢琴')),
        'Expected mustHave 钢琴 preserved'
      )

      // 12c. exportClientReviewPack (Magic Bytes .txt rejection, zero CDN/innerHTML, XSS safe, compilable JS)
      //      + [DW_REVIEW_V1] roundtrip coordinate clamping & garbage rejection
      const reviewDir = join(workRoot, 'proj-v06-review')
      const reviewRes = await clientReviewPackMod.exportClientReviewPack(
        {
          projectTitle: '杭州云栖澜庭·效果图审图包',
          brandProfile: xssBrandProfile,
          renders: [
            { title: '轻法式客厅大酒柜主景', roomTag: '客厅', url: landscapePngPath },
            { title: '非法文本伪装图片', roomTag: '拦截测试', url: fakeTxtPath }
          ]
        },
        reviewDir
      )
      assert.equal(reviewRes.imageCount, 1, `Expected imageCount === 1 (fake .txt rejected), got ${reviewRes.imageCount}`)
      assert.ok(existsSync(reviewRes.htmlPath), 'Client review pack HTML must exist on disk')
      assert.ok(reviewRes.bytes > 5000, `Expected review pack bytes > 5000, got ${reviewRes.bytes}`)

      const reviewHtml = readFileSync(reviewRes.htmlPath, 'utf-8')
      assertZeroExternalCdnAndSafeScripts(reviewHtml, 'ClientReviewPack')
      assert.equal(
        reviewHtml.includes('SECRET_PLAINTEXT_SHOULD_NOT_EMBED'),
        false,
        'ClientReviewPack must never embed rejected .txt file payload'
      )
      assert.equal(
        reviewHtml.includes('</script><img src=x onerror=alert(1)>'),
        false,
        'ClientReviewPack must escape </script><img XSS payload'
      )

      const rawReviewReceipt = `[DW_REVIEW_V1]\n${JSON.stringify({
        version: 1,
        projectTitle: '杭州云栖澜庭·效果图审图包',
        reviewerName: '陈先生',
        submittedAt: '2026-12-04T08:00:00.000Z',
        overallNote: '整体氛围很满意，客厅吊灯需微调',
        items: [
          {
            index: 0,
            title: '轻法式客厅大酒柜主景',
            status: 'revise',
            comment: '吊灯太繁复，改极简线灯',
            pins: [
              { xPct: 145, yPct: -10, note: '越界坐标测试点' },
              { xPct: 48.5, yPct: 62.25, note: '酒柜层板色温再暖一点' }
            ]
          },
          {
            index: 1,
            title: '静谧主卧套房',
            status: 'approved',
            pins: []
          }
        ]
      })}\n[/DW_REVIEW_V1]`
      const parsedReview = toolkitHelpersMod.parseClientReviewReceipt(rawReviewReceipt)
      assert.ok(parsedReview, 'Expected valid ClientReviewReceipt')
      assert.equal(parsedReview.items.length, 2)
      assert.equal(parsedReview.items[0].status, 'revise')
      assert.equal(parsedReview.items[1].status, 'approved')
      assert.equal(parsedReview.items[0].pins[0].xPct, 100, 'Out-of-range xPct=145 must clamp to 100')
      assert.equal(parsedReview.items[0].pins[0].yPct, 0, 'Out-of-range yPct=-10 must clamp to 0')
      assert.equal(parsedReview.items[0].pins[1].xPct, 48.5)
      assert.equal(
        toolkitHelpersMod.parseClientReviewReceipt('not a valid review receipt at all'),
        null,
        'Garbage string must return null'
      )
      assert.equal(
        toolkitHelpersMod.parseClientReviewReceipt('[DW_REVIEW_V1]{invalid_json[/DW_REVIEW_V1]'),
        null,
        'Malformed JSON receipt must return null'
      )

      // 12d. Budget Trade-Offs + Batch Room Matrix + White-Label across ALL 4 Delivery Engines
      const studioBrand = {
        studioName: '云栖建筑室内事务所',
        tagline: '克制秩序 · 全案落地',
        leadDesigner: '林主案',
        contactPhone: '13800138000',
        wechatId: 'yunqi_design',
        defaultTheme: 'obsidian'
      }

      const tradeoffs = toolkitHelpersMod.buildDefaultBudgetTradeoffs(parsedBrief, 160)
      assert.ok(tradeoffs.length >= 12, `Expected >= 12 default trade-offs, got ${tradeoffs.length}`)
      for (const item of tradeoffs) {
        assert.ok(item.deltaCny < 0, `Expected default trade-off ${item.id} deltaCny < 0, got ${item.deltaCny}`)
      }
      tradeoffs[0].applied = true
      tradeoffs[1].applied = true
      tradeoffs[2].applied = true

      const batchMatrix = toolkitHelpersMod.buildBatchRoomMatrixFromBrief(parsedBrief)
      assert.ok(batchMatrix.length >= 8, `Expected >= 8 rooms in batch matrix, got ${batchMatrix.length}`)
      const kitchenShot = batchMatrix.find((r) => /厨/.test(r.roomName))
      const masterBedShot = batchMatrix.find((r) => /主卧/.test(r.roomName))
      assert.ok(kitchenShot && /封闭/.test(kitchenShot.prompt), 'Batch matrix kitchen prompt must enforce closed kitchen redline')
      assert.ok(masterBedShot && /严禁.*电视/.test(masterBedShot.prompt), 'Batch matrix master bedroom prompt must enforce no-TV redline')

      // (1) PPTX with brandProfile + budgetTradeoffs
      const v06PptxDir = join(workRoot, 'proj-v06-pptx')
      const conceptOptions = intakeMod.generateThreeConceptOptions(parsedBrief)
      const v06PptxRes = await pptxMod.exportEditablePptxDeck(
        {
          projectTitle: '云栖澜庭·白标与减配提案',
          theme: 'obsidian',
          areaM2: 180,
          mode: 'five-part-proposal',
          brief: parsedBrief,
          conceptOptions,
          brandProfile: studioBrand,
          budgetTradeoffs: tradeoffs,
          targetBudgetWan: 48,
          renders: [
            { title: '客厅公区主景', url: landscapePngPath, roomTag: '客厅' }
          ]
        },
        v06PptxDir
      )
      const v06PptxZip = await JSZip.loadAsync(readFileSync(v06PptxRes.pptxPath))
      const v06SlideNames = Object.keys(v06PptxZip.files)
        .filter((f) => /^ppt\/slides\/slide\d+\.xml$/.test(f))
        .sort()
      let v06PptxXml = ''
      for (const sName of v06SlideNames) {
        const xml = await v06PptxZip.files[sName].async('string')
        assert.equal(xml.includes('undefined'), false, `v0.6.0 PPTX ${sName} must not contain "undefined"`)
        v06PptxXml += xml
      }
      assert.ok(v06PptxXml.includes(studioBrand.studioName), 'PPTX XML must contain white-label studioName')
      assert.ok(
        v06PptxXml.includes(tradeoffs[0].title) || v06PptxXml.includes('减配'),
        'PPTX XML must contain applied budget trade-off slide content'
      )

      // (2) Excel with brandProfile + budgetTradeoffs -> Sheet 1 studioName, applied items & live SUM formula
      const v06ExcelDir = join(workRoot, 'proj-v06-excel')
      const v06ExcelRes = await excelMod.exportExcelQuotationAndBom(
        {
          projectTitle: '云栖澜庭180平白标报价',
          areaM2: 180,
          styleName: parsedBrief.stylePalette.styleName,
          brief: parsedBrief,
          brandProfile: studioBrand,
          budgetTradeoffs: tradeoffs,
          targetBudgetWan: 48
        },
        v06ExcelDir
      )
      const v06Wb = new ExcelJS.Workbook()
      await v06Wb.xlsx.readFile(v06ExcelRes.xlsxPath)
      const v06S1 = v06Wb.getWorksheet('三档造价总览')
      assert.ok(v06S1, 'Expected Sheet 1 三档造价总览')
      let s1TextBlob = ''
      let foundTradeoffSumFormula = false
      v06S1.eachRow((row) => {
        row.eachCell((cell) => {
          const val = cell.value
          if (val && typeof val === 'object' && typeof val.formula === 'string') {
            if (/^SUM\(E\d+:E\d+\)$/i.test(val.formula.trim())) {
              foundTradeoffSumFormula = true
            }
          } else if (val !== null && val !== undefined) {
            s1TextBlob += `${String(val)}\n`
          }
        })
      })
      assert.ok(s1TextBlob.includes(studioBrand.studioName), 'Excel Sheet 1 must include brandProfile.studioName')
      assert.ok(s1TextBlob.includes(tradeoffs[0].title), 'Excel Sheet 1 must include applied trade-off item 1')
      assert.ok(s1TextBlob.includes(tradeoffs[1].title), 'Excel Sheet 1 must include applied trade-off item 2')
      assert.ok(foundTradeoffSumFormula, 'Excel Sheet 1 must contain live SUM(E...:E...) adjustment formula')

      // (3) 720° VR Panorama with XSS-probing brandProfile -> escaped studioName, zero external CDN
      const v06PanoDir = join(workRoot, 'proj-v06-pano')
      const v06PanoRes = await panoMod.exportOfflinePanoramaTour(
        {
          projectTitle: '云栖澜庭 720 全景',
          brandProfile: xssBrandProfile,
          scenes: [{ name: '客厅全景', url: landscapePngPath }]
        },
        v06PanoDir
      )
      const v06PanoHtml = readFileSync(v06PanoRes.htmlPath, 'utf-8')
      assertZeroExternalCdnAndSafeScripts(v06PanoHtml, 'PanoramaWhiteLabel')
      assert.ok(v06PanoHtml.includes('云栖工作室'), 'Panorama HTML must include studioName')
      assert.equal(
        v06PanoHtml.includes('</script><img src=x onerror=alert(1)>'),
        false,
        'Panorama HTML must escape XSS payload in brandProfile.studioName'
      )

      // (4) A4 SOP Report with brandProfile + budgetTradeoffs + siteSurveyPins (beamHeightMm: 2320 < 2400)
      const v06SopDir = join(workRoot, 'proj-v06-sop-report')
      const v06SopState = sopTypesMod.createDefaultSopState()
      v06SopState.brief = parsedBrief
      v06SopState.conceptOptions = conceptOptions
      const surveyPins = [
        {
          id: 'pin-s1',
          code: 'S1',
          category: 'beam',
          room: '客厅过道',
          xPct: 38.5,
          yPct: 44.2,
          netHeightMm: 2820,
          beamHeightMm: 2320,
          note: '过道主梁下返明显，中央空调风口必须南移避让',
          createdAt: '2026-12-04T08:00:00.000Z'
        }
      ]
      const v06SopRes = sopReportMod.exportSopDeliveryReport(
        {
          projectTitle: '云栖澜庭·全案交付手册',
          sopState: v06SopState,
          brandProfile: studioBrand,
          budgetTradeoffs: tradeoffs,
          siteSurveyPins: surveyPins
        },
        v06SopDir
      )
      const v06SopHtml = readFileSync(v06SopRes.htmlPath, 'utf-8')
      assert.ok(v06SopHtml.includes(studioBrand.studioName), 'SOP Report must contain brandProfile.studioName')
      assert.ok(v06SopHtml.includes('1.5'), 'SOP Report must include Section 1.5 Site Survey block')
      assert.ok(v06SopHtml.includes('S1'), 'SOP Report must include site survey pin code S1')
      assert.ok(
        v06SopHtml.includes('2320') && v06SopHtml.includes('梁底净高预警'),
        'SOP Report must display <2400mm beam height warning for S1 (2320mm)'
      )
      assert.ok(
        v06SopHtml.includes('预算减配优化方案对照表') && v06SopHtml.includes(tradeoffs[0].title),
        'SOP Report must render applied budget trade-off summary'
      )

      return `Questionnaire(0 CDN/XSS safe/JS ok) + [DW_INTAKE_V1](180m2/55w) + ReviewPack(1/2 MagicBytes + clamp 145->100,-10->0) + TradeOffs(${tradeoffs.length}) + Matrix(${batchMatrix.length} rooms) + WhiteLabel 4 engines(PPTX/Excel SUM/VR/SOP 1.5 S1<2400mm)`
    })
  } finally {
    try {
      rmSync(workRoot, { recursive: true, force: true })
    } catch {
      // best-effort temp dir cleanup
    }
  }

  const passed = results.filter((r) => r.passed).length
  const failed = results.length - passed
  console.log(`\nSummary: ${passed}/${results.length} suites passed${failed > 0 ? `, ${failed} failed` : ''}.\n`)
  if (failed > 0) {
    process.exitCode = 1
  }
}

await main()
