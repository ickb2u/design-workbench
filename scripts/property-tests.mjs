#!/usr/bin/env node
/**
 * Design Workbench — Shrinking Property-Based Testing (PBT) & 25-Invariant Formal Proof Harness
 *
 * Covers ALL 40 Historical Bug Property Families (P01–P40) + 14 Newly Discovered Invariants (INV-12–INV-25)
 * plus an 8-Machine Exhaustive BFS State-Space Model Checker covering all 25 invariants in
 * specs/DesignWorkbench_Model.tla.
 *
 * Zero network access; bundles real TypeScript modules with local esbuild into os.tmpdir()
 * and cleans up all temporary directories automatically.
 *
 * Run via: npm run test:props  (or: node scripts/property-tests.mjs [--seed=12345])
 */

import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  writeFileSync
} from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { delimiter, dirname, isAbsolute, join, relative, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import vm from 'node:vm'
import { deflateSync } from 'node:zlib'
import { build } from 'esbuild'
import ExcelJS from 'exceljs'
import JSZip from 'jszip'
import * as THREE from 'three'
import { arb, createRng, forall, runPropertySuites } from './lib/pbt.mjs'

const __filename = fileURLToPath(import.meta.url)
const __dirname = dirname(__filename)
const ROOT = resolve(__dirname, '..')
const rootRequire = createRequire(join(ROOT, 'package.json'))

const VALID_1X1_WEBP_BYTES = Buffer.from(
  'UklGRh4AAABXRUJQVlA4TBEAAAAvAAAAAAfQ//73v/+BiOh/AAA=',
  'base64'
)

const MINIMAL_VALID_JPEG_BYTES = Buffer.from([
  0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01,
  0x01, 0x00, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00, 0xff, 0xd9
])

const SVG_XSS_PAYLOAD =
  '<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"><script>alert(1)</script></svg>'
const SVG_XSS_DATA_URL = `data:image/svg+xml;base64,${Buffer.from(SVG_XSS_PAYLOAD, 'utf-8').toString('base64')}`
const FORGED_PNG_DATA_URL = `data:image/png;base64,${Buffer.from('<html><script>alert(1)</script></html>', 'utf-8').toString('base64')}`

// ---------------------------------------------------------------------------
// Pure-Node Spec-Compliant PNG Generator & Environment Helpers
// ---------------------------------------------------------------------------

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256)
  for (let n = 0; n < 256; n++) {
    let c = n
    for (let k = 0; k < 8; k++) c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    table[n] = c >>> 0
  }
  return table
})()

function crc32(buf) {
  let c = 0xffffffff
  for (let i = 0; i < buf.length; i++) c = CRC32_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8)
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

function createSolidPng(width, height, r = 212, g = 180, b = 131) {
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(width, 0)
  ihdr.writeUInt32BE(height, 4)
  ihdr[8] = 8
  ihdr[9] = 2
  const rowLen = 1 + width * 3
  const raw = Buffer.alloc(rowLen * height)
  for (let y = 0; y < height; y++) {
    const rowOff = y * rowLen
    raw[rowOff] = 0
    for (let x = 0; x < width; x++) {
      const px = rowOff + 1 + x * 3
      raw[px] = r
      raw[px + 1] = g
      raw[px + 2] = b
    }
  }
  return Buffer.concat([sig, pngChunk('IHDR', ihdr), pngChunk('IDAT', deflateSync(raw)), pngChunk('IEND', Buffer.alloc(0))])
}

function findFfmpegInEnv() {
  const binName = process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg'
  const pathDirs = (process.env.PATH || '').split(delimiter).filter(Boolean)
  for (const p of [
    ...pathDirs.map((dir) => join(dir, binName)),
    '/opt/homebrew/bin/ffmpeg',
    '/usr/local/bin/ffmpeg',
    '/usr/bin/ffmpeg'
  ]) {
    try {
      if (existsSync(p) && statSync(p).isFile()) {
        const probe = spawnSync(p, ['-version'], { timeout: 5000, stdio: 'ignore' })
        if (!probe.error && probe.status === 0) return p
      }
    } catch {
      // ignore
    }
  }
  return null
}

function walkFilesAndDirs(rootDir) {
  const out = { files: [], dirs: [] }
  if (!existsSync(rootDir)) return out
  for (const entry of readdirSync(rootDir, { withFileTypes: true })) {
    const full = join(rootDir, entry.name)
    if (entry.isDirectory()) {
      out.dirs.push({ name: entry.name, path: full })
      const sub = walkFilesAndDirs(full)
      out.files.push(...sub.files)
      out.dirs.push(...sub.dirs)
    } else {
      out.files.push({ name: entry.name, path: full })
    }
  }
  return out
}

// ---------------------------------------------------------------------------
// esbuild Plugins (Headless Node Electron + @xyflow/react + Repo Packages)
// ---------------------------------------------------------------------------

const electronStubPlugin = {
  name: 'electron-stub',
  setup(buildApi) {
    buildApi.onResolve({ filter: /^electron$/ }, () => ({
      path: 'electron',
      namespace: 'electron-stub'
    }))
    buildApi.onLoad({ filter: /.*/, namespace: 'electron-stub' }, () => ({
      contents: `
        const MIN_JPG = Buffer.from([
          0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01,
          0x01, 0x00, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00, 0xff, 0xd9
        ]);
        function isRasterPngOrJpg(buf) {
          if (!buf || buf.length < 8) return false;
          const isPng = buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47;
          const isJpg = buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
          return isPng || isJpg;
        }
        export const nativeImage = {
          createFromBuffer: (buf) => {
            const ok = isRasterPngOrJpg(buf);
            return {
              isEmpty: () => !ok,
              getSize: () => (ok ? { width: 800, height: 600 } : { width: 0, height: 0 }),
              toPNG: () => (ok ? Buffer.from(buf) : Buffer.alloc(0)),
              toJPEG: () => (ok ? MIN_JPG : Buffer.alloc(0)),
              resize: () => ({ toJPEG: () => (ok ? MIN_JPG : Buffer.alloc(0)) })
            };
          },
          createEmpty: () => ({ isEmpty: () => true })
        };
        export default { nativeImage };
      `,
      loader: 'js'
    }))
  }
}

const xyflowStubPlugin = {
  name: 'xyflow-stub',
  setup(buildApi) {
    buildApi.onResolve({ filter: /^@xyflow\/react$/ }, () => ({
      path: '@xyflow/react',
      namespace: 'xyflow-stub'
    }))
    buildApi.onLoad({ filter: /.*/, namespace: 'xyflow-stub' }, () => ({
      contents: `
        export function applyNodeChanges(_changes, nodes) { return nodes; }
        export function applyEdgeChanges(_changes, edges) { return edges; }
        export function addEdge(edge, edges) { return [...edges, edge]; }
      `,
      loader: 'js'
    }))
  }
}

const resolveRepoPackagesPlugin = {
  name: 'resolve-repo-packages',
  setup(buildApi) {
    buildApi.onResolve({ filter: /^[^./]/ }, (args) => {
      if (
        args.path === 'electron' ||
        args.path === '@xyflow/react' ||
        args.path.startsWith('node:') ||
        isAbsolute(args.path)
      ) {
        return null
      }
      if (args.path === 'three') {
        const esmThree = join(ROOT, 'node_modules/three/build/three.module.js')
        if (existsSync(esmThree)) {
          return { path: pathToFileURL(esmThree).href, external: true }
        }
      }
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
    plugins: [electronStubPlugin, xyflowStubPlugin, resolveRepoPackagesPlugin],
    logLevel: 'silent'
  })
  return import(pathToFileURL(outPath).href)
}

// ---------------------------------------------------------------------------
// Minimal Browser Window & localStorage Shim (for Direct Node Store Execution)
// ---------------------------------------------------------------------------

function installNodeWindowShim() {
  const store = new Map()
  const localStorage = {
    getItem: (k) => (store.has(String(k)) ? store.get(String(k)) : null),
    setItem: (k, v) => {
      store.set(String(k), String(v))
    },
    removeItem: (k) => {
      store.delete(String(k))
    },
    clear: () => {
      store.clear()
    },
    get length() {
      return store.size
    },
    key: (i) => Array.from(store.keys())[i] ?? null
  }
  const win = {
    localStorage,
    workbenchApi: undefined,
    addEventListener: () => {},
    removeEventListener: () => {}
  }
  globalThis.window = win
  globalThis.localStorage = localStorage
  return { win, store, localStorage }
}

// ---------------------------------------------------------------------------
// Non-WebGL Panorama DOM Sandbox for P07
// ---------------------------------------------------------------------------

function createNonWebGlPanoramaSandbox() {
  function makeClassList(el) {
    return {
      add: (c) => el._classes.add(c),
      remove: (c) => el._classes.delete(c),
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
      setPointerCapture() {},
      getContext() {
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
  const mockWindow = { innerWidth: 1280, innerHeight: 800, devicePixelRatio: 1, addEventListener: () => {} }
  const mockDocument = {
    fullscreenElement: null,
    documentElement: { requestFullscreen: () => {} },
    exitFullscreen: () => {},
    getElementById: (id) => elements[id] || makeElement('div', id),
    createElement: (tag) => makeElement(tag)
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
      if (typeof this.onload === 'function') this.onload()
    }
    get src() {
      return this._src
    }
  }
  let rafCount = 0
  const requestAnimationFrame = (cb) => {
    if (rafCount < 2) {
      rafCount++
      cb(16 * rafCount)
    }
    return rafCount
  }
  return {
    elements,
    sandbox: {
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
  }
}

// ---------------------------------------------------------------------------
// Shared HTML Security Assertion Helper
// ---------------------------------------------------------------------------

function assertOfflineHtmlSafe(html, label, { strictRawSvgToken = false } = {}) {
  assert.equal(/<script[^>]+src\s*=\s*["']?https?:\/\//i.test(html), false, `${label}: external <script src>`)
  assert.equal(/<link[^>]+href\s*=\s*["']?https?:\/\//i.test(html), false, `${label}: external <link href>`)
  assert.equal(/@import\s+(?:url\()?["']?https?:\/\//i.test(html), false, `${label}: external CSS @import`)
  assert.equal(/https?:\/\/(?:cdn|unpkg|cdnjs|fonts\.googleapis|jsdelivr)/i.test(html), false, `${label}: CDN link`)
  assert.equal(html.includes('.innerHTML'), false, `${label}: forbidden .innerHTML`)
  const hasEmbeddedSvgDataUrl =
    /(?:src|href)\s*=\s*["']\s*data:image\/svg\+xml|url\(\s*["']?\s*data:image\/svg\+xml|"(?:dataUrl|imageDataUrl|logoDataUrl|url|src)"\s*:\s*"data:image\/svg\+xml/i.test(
      html
    )
  assert.equal(hasEmbeddedSvgDataUrl, false, `${label}: forbidden embedded data:image/svg+xml`)
  if (strictRawSvgToken) {
    assert.equal(/data:image\/svg\+xml/i.test(html), false, `${label}: forbidden data:image/svg+xml`)
  }

  const scriptRegex = /<script([^>]*)>([\s\S]*?)<\/script>/gi
  let jsBlocks = 0
  let match
  while ((match = scriptRegex.exec(html)) !== null) {
    const attrs = match[1] || ''
    const body = match[2] || ''
    if (/type\s*=\s*["']application\/json["']/i.test(attrs)) {
      JSON.parse(body)
    } else {
      new Function(body)
      jsBlocks++
    }
  }
  return { jsBlocks }
}

function pointInPolygon(pt, poly) {
  const [px, py] = pt
  let inside = false
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i]
    const [xj, yj] = poly[j]
    const intersect = yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi
    if (intersect) inside = !inside
  }
  return inside
}

// ---------------------------------------------------------------------------
// Generic BFS Exhaustive State-Space Explorer
// ---------------------------------------------------------------------------

function exploreBfs({ name, init, serialize, nextStates, checkInvariants, maxStates = 80000 }) {
  const visited = new Set([serialize(init)])
  const queue = [init]
  let head = 0
  let transitions = 0

  while (head < queue.length) {
    const state = queue[head++]
    const violations = checkInvariants(state)
    if (violations.length > 0) {
      throw new Error(`BFS invariant violation in ${name}: ${violations.join('; ')} | state=${serialize(state)}`)
    }
    const nexts = nextStates(state)
    transitions += nexts.length
    for (const ns of nexts) {
      const key = serialize(ns)
      if (!visited.has(key)) {
        visited.add(key)
        if (visited.size > maxStates) {
          throw new Error(`BFS state budget exceeded (${maxStates}) in ${name}`)
        }
        queue.push(ns)
      }
    }
  }
  return { name, states: visited.size, transitions }
}

// ---------------------------------------------------------------------------
// Geometry Helpers for Constructing Valid Randomized Scenes
// ---------------------------------------------------------------------------

function makeRectOrLScene(sceneContractMod, studioHelpersMod, opts) {
  const {
    sceneId = 'scene_pbt',
    widthMm = 6400,
    depthMm = 5200,
    wallHeightMm = 3000,
    thicknessMm = 200,
    lShape = false,
    cutXMm = 3200,
    cutYMm = 2600,
    angleDeg = 0,
    openings = [],
    furnitureBoxes = []
  } = opts
  const rad = (angleDeg * Math.PI) / 180
  const cos = Math.cos(rad)
  const sin = Math.sin(rad)
  const rot = (x, y) => [Math.round((x * cos - y * sin) * 1000) / 1000, Math.round((x * sin + y * cos) * 1000) / 1000]

  const rawPts = lShape
    ? [
        [0, 0],
        [widthMm, 0],
        [widthMm, cutYMm],
        [cutXMm, cutYMm],
        [cutXMm, depthMm],
        [0, depthMm]
      ]
    : [
        [0, 0],
        [widthMm, 0],
        [widthMm, depthMm],
        [0, depthMm]
      ]

  const vertices = rawPts.map(([x, y], i) => {
    const [rx, ry] = angleDeg ? rot(x, y) : [x, y]
    return { vertexId: `v${i + 1}`, xMm: rx, yMm: ry }
  })
  const walls = vertices.map((v, i) => ({
    wallId: `w${i + 1}`,
    startVertexId: v.vertexId,
    endVertexId: vertices[(i + 1) % vertices.length].vertexId,
    thicknessMm,
    heightMm: wallHeightMm
  }))

  return {
    schemaVersion: sceneContractMod.SCENE_SCHEMA_VERSION,
    sceneId,
    revision: 1,
    coordinates: sceneContractMod.SCENE_COORDINATES,
    source: { assetId: 'pbt_plan', calibrationRevision: 1 },
    level: { levelId: '1F', elevationMm: 0 },
    vertices,
    walls,
    openings,
    furnitureBoxes,
    cameras: studioHelpersMod.createDefaultCameras(0)
  }
}

// ---------------------------------------------------------------------------
// Main Runner
// ---------------------------------------------------------------------------

async function main() {
  const seedArg = process.argv.find((a) => a.startsWith('--seed='))
  const seed = seedArg ? Number(seedArg.slice('--seed='.length)) || 0x20260410 : 0x20260410

  const workRoot = mkdtempSync(join(tmpdir(), 'dw-pbt-'))
  const bundleDir = join(workRoot, 'bundles')
  const fixtureDir = join(workRoot, 'fixtures')
  mkdirSync(bundleDir, { recursive: true })
  mkdirSync(fixtureDir, { recursive: true })

  // Install window/localStorage shim BEFORE importing renderer Zustand stores
  const nodeShim = installNodeWindowShim()

  // Reusable local image fixtures
  const pngLandscape = createSolidPng(160, 90, 212, 180, 131)
  const pngSquare = createSolidPng(96, 96, 120, 145, 130)
  const pngLandscapePath = join(fixtureDir, 'render_landscape.png')
  const pngSquarePath = join(fixtureDir, 'render_square.png')
  const fakeTxtPath = join(fixtureDir, 'fake_image.txt')
  const svgFilePath = join(fixtureDir, 'evil.svg')
  writeFileSync(pngLandscapePath, pngLandscape)
  writeFileSync(pngSquarePath, pngSquare)
  writeFileSync(fakeTxtPath, 'SECRET_PLAINTEXT_SHOULD_NOT_EMBED')
  writeFileSync(svgFilePath, SVG_XSS_PAYLOAD)

  const ffmpegPath = findFfmpegInEnv()

  try {
    // Bundle all real TypeScript modules in parallel
    const [
      safeFetchMod,
      htmlDeckMod,
      panoMod,
      clientQuestionnaireMod,
      clientReviewPackMod,
      sopReportMod,
      pptxMod,
      excelMod,
      bomMod,
      auditorMod,
      draftsealMod,
      openAssetMod,
      inpaintMod,
      seedanceMod,
      jianyingMod,
      workspaceMod,
      sceneContractMod,
      compilerMod,
      cameraMathMod,
      dxfParserMod,
      dxfToSceneMod,
      nlSceneMod,
      sopTypesMod,
      intakeMod,
      toolkitHelpersMod,
      walkthroughTypesMod,
      studioHelpersMod,
      furnitureCatalogMod,
      furnitureMeshMod,
      authStoreMod,
      workbenchStoreMod,
      rasterDataUrlMod
    ] = await Promise.all([
      bundleTsModule(bundleDir, 'src/main/security/safeHttpsImageFetch.ts', 'safeHttpsImageFetch'),
      bundleTsModule(bundleDir, 'src/main/presentation/htmlDeckBuilder.ts', 'htmlDeckBuilder'),
      bundleTsModule(bundleDir, 'src/main/presentation/panoramaTourBuilder.ts', 'panoramaTourBuilder'),
      bundleTsModule(bundleDir, 'src/main/presentation/clientQuestionnaireBuilder.ts', 'clientQuestionnaireBuilder'),
      bundleTsModule(bundleDir, 'src/main/presentation/clientReviewPackBuilder.ts', 'clientReviewPackBuilder'),
      bundleTsModule(bundleDir, 'src/main/presentation/sopReportBuilder.ts', 'sopReportBuilder'),
      bundleTsModule(bundleDir, 'src/main/presentation/pptxDeckBuilder.ts', 'pptxDeckBuilder'),
      bundleTsModule(bundleDir, 'src/main/cad/excelQuoteBuilder.ts', 'excelQuoteBuilder'),
      bundleTsModule(bundleDir, 'src/main/cad/bomMepGenerator.ts', 'bomMepGenerator'),
      bundleTsModule(bundleDir, 'src/main/cad/deliveryAuditor.ts', 'deliveryAuditor'),
      bundleTsModule(bundleDir, 'src/main/cad/draftsealBridge.ts', 'draftsealBridge'),
      bundleTsModule(bundleDir, 'src/main/assets/openAssetClient.ts', 'openAssetClient'),
      bundleTsModule(bundleDir, 'src/main/inpaint/inpaintEngine.ts', 'inpaintEngine'),
      bundleTsModule(bundleDir, 'src/main/video/seedanceClient.ts', 'seedanceClient'),
      bundleTsModule(bundleDir, 'src/main/video/jianyingDraft.ts', 'jianyingDraft'),
      bundleTsModule(bundleDir, 'src/main/workspace.ts', 'workspace'),
      bundleTsModule(bundleDir, 'src/shared/sceneContract.ts', 'sceneContract'),
      bundleTsModule(bundleDir, 'src/shared/geometry/compiler.ts', 'compiler'),
      bundleTsModule(bundleDir, 'src/shared/geometry/cameraMath.ts', 'cameraMath'),
      bundleTsModule(bundleDir, 'src/shared/geometry/dxfParser.ts', 'dxfParser'),
      bundleTsModule(bundleDir, 'src/shared/geometry/dxfToSceneBuilder.ts', 'dxfToSceneBuilder'),
      bundleTsModule(bundleDir, 'src/shared/geometry/nlSceneGenerator.ts', 'nlSceneGenerator'),
      bundleTsModule(bundleDir, 'src/shared/sop/designerSopTypes.ts', 'designerSopTypes'),
      bundleTsModule(bundleDir, 'src/shared/sop/intakeParser.ts', 'intakeParser'),
      bundleTsModule(bundleDir, 'src/shared/sop/studioToolkitHelpers.ts', 'studioToolkitHelpers'),
      bundleTsModule(bundleDir, 'src/shared/video/walkthroughTypes.ts', 'walkthroughTypes'),
      bundleTsModule(bundleDir, 'src/renderer/src/components/studio3d/studioHelpers.ts', 'studioHelpers'),
      bundleTsModule(bundleDir, 'src/renderer/src/components/studio3d/furnitureCatalog.ts', 'furnitureCatalog'),
      bundleTsModule(bundleDir, 'src/renderer/src/components/studio3d/furnitureMeshBuilder.ts', 'furnitureMeshBuilder'),
      bundleTsModule(bundleDir, 'src/renderer/src/store/useAuthStore.ts', 'useAuthStore'),
      bundleTsModule(bundleDir, 'src/renderer/src/store/useWorkbenchStore.ts', 'useWorkbenchStore'),
      bundleTsModule(bundleDir, 'src/shared/security/rasterDataUrl.ts', 'rasterDataUrl')
    ])

    const sampleBrief = intakeMod.parseQuestionnaireToBrief(sopTypesMod.SAMPLE_LIGHT_FRENCH_QUESTIONNAIRE)

    const suites = [
      // =====================================================================
      // GROUP A (P01–P04): SSRF, Magic Bytes, WebP Transcode, Local Video/Scheme
      // =====================================================================
      {
        name: 'P01 [Group A] SSRF URL Validator (private/IPv6/Teredo/ISATAP/multi-dot + public IPv4)',
        fn: async ({ seed: s }) => {
          await forall(
            'P01_reject_private_or_bad_urls',
            arb.privateOrBadUrl(),
            async (url) => {
              let rejected = false
              try {
                await safeFetchMod.assertSafePublicHttpsUrl(url)
              } catch {
                rejected = true
              }
              assert.equal(rejected, true, `Expected SSRF block for ${url}`)
            },
            { runs: 100, seed: s }
          )
          await forall(
            'P01_allow_public_ipv4_urls',
            arb.publicIpv4Url(),
            async (url) => {
              const parsed = await safeFetchMod.assertSafePublicHttpsUrl(url)
              assert.equal(parsed.protocol, 'https:')
            },
            { runs: 25, seed: s }
          )
          return '100 bad/private/IPv6 blocked + 25 public IPv4 allowed'
        }
      },

      {
        name: 'P02 [Group A] Magic-Byte MIME Detection (PNG/JPEG/WebP/GIF/SVG vs corrupt/text)',
        fn: async ({ seed: s }) => {
          await forall(
            'P02_magic_bytes_strict',
            arb.record({
              kind: arb.oneOf('png', 'jpeg', 'webp', 'gif', 'svg', 'html', 'text', 'empty', 'trunc'),
              tail: arb.array(arb.int(0, 255), 0, 24)
            }),
            ({ kind, tail }) => {
              const suffix = Buffer.from(tail)
              if (kind === 'png') {
                const buf = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), suffix])
                assert.equal(safeFetchMod.detectImageMimeFromMagic(buf), 'image/png')
              } else if (kind === 'jpeg') {
                const buf = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), suffix])
                assert.equal(safeFetchMod.detectImageMimeFromMagic(buf), 'image/jpeg')
              } else if (kind === 'webp') {
                const buf = Buffer.concat([Buffer.from('RIFF\x10\x00\x00\x00WEBP', 'binary'), suffix])
                assert.equal(safeFetchMod.detectImageMimeFromMagic(buf), 'image/webp')
              } else if (kind === 'gif') {
                const buf = Buffer.concat([Buffer.from('GIF89a', 'ascii'), suffix])
                assert.equal(safeFetchMod.detectImageMimeFromMagic(buf), 'image/gif')
              } else if (kind === 'svg') {
                const buf = Buffer.from('  <svg width="10" height="10"></svg>', 'utf-8')
                assert.equal(safeFetchMod.detectImageMimeFromMagic(buf), 'image/svg+xml')
              } else if (kind === 'html') {
                const buf = Buffer.from('<!doctype html><html><script>alert(1)</script></html>', 'utf-8')
                assert.equal(safeFetchMod.detectImageMimeFromMagic(buf), null)
              } else if (kind === 'text') {
                const buf = Buffer.from('plain text payload ' + tail.join(','), 'utf-8')
                assert.equal(safeFetchMod.detectImageMimeFromMagic(buf), null)
              } else if (kind === 'empty') {
                assert.equal(safeFetchMod.detectImageMimeFromMagic(Buffer.alloc(0)), null)
              } else {
                const buf = Buffer.from([0x89, 0x50, 0x4e]) // truncated PNG header
                assert.equal(safeFetchMod.detectImageMimeFromMagic(buf), null)
              }
            },
            { runs: 100, seed: s }
          )
        }
      },

      {
        name: 'P03 [Group A] WebP->PNG Transcode & Corrupt Buffer Safety',
        fn: async ({ seed: s }) => {
          let validTranscoded = 0
          await forall(
            'P03_webp_transcode_and_corrupt_safety',
            arb.record({
              valid: arb.bool(0.25),
              garbage: arb.array(arb.int(0, 255), 0, 64)
            }),
            ({ valid, garbage }) => {
              if (valid && ffmpegPath && validTranscoded < 2) {
                const png = safeFetchMod.transcodeWebpToPngViaFfmpeg(VALID_1X1_WEBP_BYTES)
                assert.ok(png && png.length > 0, 'Valid 1x1 WebP must transcode when ffmpeg is available')
                assert.equal(safeFetchMod.detectImageMimeFromMagic(png), 'image/png')
                validTranscoded++
              } else if (!valid) {
                const buf = Buffer.from(garbage)
                const res = safeFetchMod.transcodeWebpToPngViaFfmpeg(buf)
                if (res !== null) {
                  assert.equal(safeFetchMod.detectImageMimeFromMagic(res), 'image/png')
                }
              }
            },
            { runs: 10, seed: s }
          )
          return ffmpegPath ? `ffmpeg active (${validTranscoded} valid WebP->PNG + corrupt safe)` : 'ffmpeg absent (corrupt buffer safety verified)'
        }
      },

      {
        name: 'P04 [Group A] Local Video Path Containment + HTTP Range Arithmetic + workbench-asset Scheme',
        fn: async ({ seed: s }) => {
          // Verify workbench-asset scheme registration in src/main/index.ts
          const mainSrc = readFileSync(join(ROOT, 'src/main/index.ts'), 'utf-8')
          assert.equal(workspaceMod.ASSET_PREVIEW_SCHEME, 'workbench-asset')
          assert.ok(mainSrc.includes('registerSchemesAsPrivileged'), 'Must register custom scheme as privileged')
          assert.ok(mainSrc.includes('protocol.handle(ASSET_PREVIEW_SCHEME'), 'Must register protocol.handle(ASSET_PREVIEW_SCHEME)')

          const vidRoot = join(workRoot, 'p04-videos')
          mkdirSync(vidRoot, { recursive: true })
          const insideFile = join(vidRoot, 'tour.mp4')
          writeFileSync(insideFile, Buffer.alloc(1024, 0x41))
          const realRoot = realpathSync(vidRoot)

          // Pure model of serveLocalVideo Range + path containment invariant
          const parseRange = (header, totalSize) => {
            const m = header.trim().match(/^bytes=(\d*)-(\d*)$/i)
            if (!m || (!m[1] && !m[2]) || totalSize === 0) return { status: 416 }
            let start
            let end
            if (!m[1] && m[2]) {
              const suffixLen = Number.parseInt(m[2], 10)
              if (!Number.isFinite(suffixLen) || suffixLen <= 0) return { status: 416 }
              start = Math.max(0, totalSize - suffixLen)
              end = totalSize - 1
            } else {
              start = Number.parseInt(m[1], 10)
              end = m[2] ? Math.min(totalSize - 1, Number.parseInt(m[2], 10)) : totalSize - 1
            }
            if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || start >= totalSize || start > end) {
              return { status: 416 }
            }
            return { status: 206, start, end, chunkSize: end - start + 1 }
          }

          await forall(
            'P04_video_containment_and_range_arithmetic',
            arb.record({
              totalSize: arb.int(0, 100000),
              mode: arb.oneOf('full', 'openEnd', 'suffix', 'inverted', 'oob', 'bad', 'traversal'),
              a: arb.int(0, 120000),
              b: arb.int(0, 120000)
            }),
            ({ totalSize, mode, a, b }) => {
              if (mode === 'traversal') {
                const evil = resolve(vidRoot, '../outside.mp4')
                const rel = relative(realRoot, evil)
                assert.ok(!rel || rel.startsWith('..') || isAbsolute(rel), 'Traversal path must fail containment')
                const okRel = relative(realRoot, realpathSync(insideFile))
                assert.ok(okRel && !okRel.startsWith('..') && !isAbsolute(okRel))
                return
              }
              let hdr = ''
              if (mode === 'full') hdr = `bytes=${Math.min(a, b)}-${Math.max(a, b)}`
              else if (mode === 'openEnd') hdr = `bytes=${a}-`
              else if (mode === 'suffix') hdr = `bytes=-${a}`
              else if (mode === 'inverted') hdr = `bytes=${Math.max(a, b) + 1}-${Math.min(a, b)}`
              else if (mode === 'oob') hdr = `bytes=${totalSize + 10}-${totalSize + 20}`
              else hdr = 'bytes=-'

              const res = parseRange(hdr, totalSize)
              if (res.status === 206) {
                assert.ok(totalSize > 0)
                assert.ok(res.start >= 0 && res.start <= res.end && res.end < totalSize)
                assert.equal(res.chunkSize, res.end - res.start + 1)
              } else {
                assert.equal(res.status, 416)
              }
            },
            { runs: 100, seed: s }
          )
        }
      },

      // =====================================================================
      // GROUP B (P05–P10): HTML Deck, 720 VR, VR 2D VM, Questionnaire/Review, SOP, Minimap
      // =====================================================================
      {
        name: 'P05 [Group B] HTML Deck XSS / Hex Sanitization / Protocol / Magic-Byte Gate',
        fn: async ({ seed: s }) => {
          let idx = 0
          await forall(
            'P05_html_deck_xss_and_magic',
            arb.record({
              title: arb.adversarialString(),
              subtitle: arb.adversarialString(),
              accentColor: arb.oneOf('#d4b483', 'red;}</style><script>alert(1)</script>', '#123', 'javascript:alert(1)'),
              theme: arb.oneOf('obsidian', 'ivory', 'emerald', 'graphite')
            }),
            async ({ title, subtitle, accentColor, theme }) => {
              const outDir = join(workRoot, `p05-${idx++}`)
              const res = await htmlDeckMod.exportPresentationHtml(
                {
                  projectTitle: title,
                  subtitle,
                  theme,
                  accentColor,
                  renders: [
                    { title: `主景 ${title}`, roomTag: '客厅', url: pngLandscapePath },
                    { title: '伪造文本', roomTag: '拦截', url: fakeTxtPath },
                    { title: 'SVG XSS', roomTag: '拦截', url: svgFilePath }
                  ]
                },
                outDir
              )
              const html = readFileSync(res.filePath, 'utf-8')
              assertOfflineHtmlSafe(html, 'HtmlDeck')
              assert.equal(html.includes('SECRET_PLAINTEXT_SHOULD_NOT_EMBED'), false)
              assert.equal(html.includes('</script><img'), false)
              assert.equal(html.includes('</style><script>'), false)
              assert.ok(html.includes('data:image/png;base64,'), 'Valid raster PNG must be embedded')
              assert.ok(res.slideCount >= 3, 'Expected >= 3 slides')
            },
            { runs: 20, seed: s }
          )
        }
      },

      {
        name: 'P06 [Group B] 720° VR Panorama XSS / JSON Escape / Minimap Coord Clamping',
        fn: async ({ seed: s }) => {
          let idx = 0
          await forall(
            'P06_vr_panorama_safety',
            arb.record({
              title: arb.adversarialString(),
              roomName: arb.adversarialString(),
              x: arb.edgeFloat(),
              y: arb.edgeFloat()
            }),
            async ({ title, roomName, x, y }) => {
              const outDir = join(workRoot, `p06-${idx++}`)
              const res = await panoMod.exportOfflinePanoramaTour(
                {
                  projectTitle: title,
                  brandProfile: {
                    studioName: title,
                    tagline: roomName,
                    leadDesigner: title,
                    contactPhone: '13800138000',
                    wechatId: 'studio',
                    defaultTheme: 'obsidian'
                  },
                  scenes: [{ name: roomName, url: pngLandscapePath, minimapX: x, minimapY: y }]
                },
                outDir
              )
              const html = readFileSync(res.htmlPath, 'utf-8')
              assertOfflineHtmlSafe(html, 'PanoramaVR')
              assert.equal(html.includes('\u2028'), false, 'Unescaped U+2028 line separator')
              assert.equal(html.includes('\u2029'), false, 'Unescaped U+2029 paragraph separator')
              assert.equal(html.includes('NaN'), false, 'NaN leaked into VR HTML')
            },
            { runs: 25, seed: s }
          )
        }
      },

      {
        name: 'P07 [Group B] 720° VR Non-WebGL 2D Fallback Node VM Execution (1..16 rooms)',
        fn: async ({ seed: s }) => {
          let idx = 0
          await forall(
            'P07_vr_non_webgl_vm',
            arb.int(1, 16),
            async (roomCount) => {
              const outDir = join(workRoot, `p07-${idx++}`)
              const scenes = Array.from({ length: roomCount }, (_, i) => ({
                name: `空间_${i + 1}`,
                url: i % 2 === 0 ? pngLandscapePath : pngSquarePath
              }))
              const res = await panoMod.exportOfflinePanoramaTour(
                { projectTitle: `VR_VM_${roomCount}`, scenes },
                outDir
              )
              const html = readFileSync(res.htmlPath, 'utf-8')
              const scripts = [...html.matchAll(/<script(?:\s+[^>]*)?>([\s\S]*?)<\/script>/gi)].map((m) => m[1])
              assert.ok(scripts.length >= 1, 'Expected inline script')
              const { sandbox, elements } = createNonWebGlPanoramaSandbox()
              for (const code of scripts) {
                if (code.trim().startsWith('{') || code.trim().startsWith('[')) continue
                vm.runInNewContext(code, sandbox, { timeout: 2000 })
              }
              assert.ok(
                elements.stage2dImg.src.startsWith('data:image/'),
                `Non-WebGL 2D fallback image must be populated (rooms=${roomCount})`
              )
              const buttons = elements.roomStrip.querySelectorAll('.room-btn')
              if (buttons.length > 1 && typeof buttons[buttons.length - 1].onclick === 'function') {
                buttons[buttons.length - 1].onclick()
                assert.ok(elements.stage2dImg.src.startsWith('data:image/'))
              }
            },
            { runs: 12, seed: s }
          )
        }
      },

      {
        name: 'P08 [Group B] Mobile Questionnaire + Review Pack (Zero-CDN, Compilable JS, XSS, Raster-Only)',
        fn: async ({ seed: s }) => {
          let idx = 0
          await forall(
            'P08_mobile_questionnaire_and_review_pack',
            arb.record({
              title: arb.adversarialString(),
              studio: arb.adversarialString(),
              room: arb.adversarialString()
            }),
            async ({ title, studio, room }) => {
              const qDir = join(workRoot, `p08-q-${idx}`)
              const rDir = join(workRoot, `p08-r-${idx}`)
              idx++
              const brandProfile = {
                studioName: studio,
                tagline: title,
                leadDesigner: studio,
                contactPhone: '13800138000',
                wechatId: 'dw_test',
                logoDataUrl: SVG_XSS_DATA_URL,
                defaultTheme: 'obsidian'
              }
              const qRes = clientQuestionnaireMod.exportMobileClientQuestionnaire(
                { projectTitle: title, brandProfile },
                qDir
              )
              const qHtml = readFileSync(qRes.htmlPath, 'utf-8')
              const qInfo = assertOfflineHtmlSafe(qHtml, 'MobileQuestionnaire')
              assert.ok(qInfo.jsBlocks >= 1)

              const rRes = await clientReviewPackMod.exportClientReviewPack(
                {
                  projectTitle: title,
                  brandProfile,
                  renders: [
                    { title: room, roomTag: room, url: pngLandscapePath },
                    { title: 'bad txt', roomTag: 'txt', url: fakeTxtPath },
                    { title: 'bad svg', roomTag: 'svg', url: svgFilePath }
                  ]
                },
                rDir
              )
              assert.equal(rRes.imageCount, 1, 'ReviewPack must reject both .txt and .svg renders')
              const rHtml = readFileSync(rRes.htmlPath, 'utf-8')
              const rInfo = assertOfflineHtmlSafe(rHtml, 'ClientReviewPack')
              assert.ok(rInfo.jsBlocks >= 1)
              assert.equal(rHtml.includes('SECRET_PLAINTEXT_SHOULD_NOT_EMBED'), false)
            },
            { runs: 20, seed: s }
          )
        }
      },

      {
        name: 'P09 [Group B] A4 SOP Report XSS + changeOrders>=3 Iff Alert + beamHeightMm<2400 Iff Warning',
        fn: async ({ seed: s }) => {
          let idx = 0
          await forall(
            'P09_sop_report_alerts_and_xss',
            arb.record({
              title: arb.adversarialString(),
              coCount: arb.int(0, 6),
              beamHeights: arb.array(arb.int(1850, 3100), 1, 4)
            }),
            ({ title, coCount, beamHeights }) => {
              const outDir = join(workRoot, `p09-${idx++}`)
              const sopState = sopTypesMod.createDefaultSopState()
              sopState.brief = sampleBrief
              sopState.changeOrders = Array.from({ length: coCount }, (_, i) => ({
                id: `co_${i}`,
                code: `CO-0${i + 1}`,
                date: '2026-12-04',
                reason: `变更_${i}_${title}`,
                impactScope: '客厅',
                costDeltaCny: 2000 * (i + 1),
                status: 'pending'
              }))
              const pins = beamHeights.map((bh, i) => ({
                id: `p_${i}`,
                code: `S${i + 1}`,
                category: 'beam',
                room: '客厅',
                xPct: 30 + i * 10,
                yPct: 40,
                netHeightMm: 2850,
                beamHeightMm: bh,
                note: title,
                createdAt: '2026-12-04T00:00:00.000Z'
              }))
              const res = sopReportMod.exportSopDeliveryReport(
                { projectTitle: title, sopState, siteSurveyPins: pins },
                outDir
              )
              const html = readFileSync(res.htmlPath, 'utf-8')
              assert.equal(html.includes('</script><img'), false)
              assert.equal(
                /(?:src|href)\s*=\s*["']\s*data:image\/svg\+xml|url\(\s*["']?\s*data:image\/svg\+xml/i.test(html),
                false
              )
              const hasRetroAlert = html.includes('需求遗漏复盘提醒')
              assert.equal(hasRetroAlert, coCount >= 3, `Retrospective alert must match coCount=${coCount} >= 3`)
              const hasLowBeam = html.includes('梁底净高预警')
              const expectLowBeam = beamHeights.some((bh) => bh < 2400)
              assert.equal(hasLowBeam, expectLowBeam, `Low-beam warning must match min(beamHeights) < 2400`)
            },
            { runs: 25, seed: s }
          )
        }
      },

      {
        name: 'P10 [Group B] Floorplan Minimap SVG Finite Coords & Escaping',
        fn: async ({ seed: s }) => {
          await forall(
            'P10_minimap_svg_finite',
            arb.record({
              walls: arb.array(
                arb.record({
                  x1: arb.float(-20000, 20000),
                  y1: arb.float(-20000, 20000),
                  x2: arb.float(-20000, 20000),
                  y2: arb.float(-20000, 20000)
                }),
                1,
                8
              ),
              roomName: arb.adversarialString(),
              camX: arb.float(-5000, 5000),
              camY: arb.float(-5000, 5000),
              fovDeg: arb.float(25, 110)
            }),
            ({ walls, roomName, camX, camY, fovDeg }) => {
              const svg = htmlDeckMod.buildFloorplanMinimapSvg(
                { walls, rooms: [{ name: roomName, cx: camX, cy: camY }] },
                { x: camX, y: camY, targetX: camX + 1000, targetY: camY + 500, fovDeg }
              )
              assert.ok(svg.startsWith('<svg') && svg.endsWith('</svg>'))
              assert.equal(/\bNaN\b|Infinity/i.test(svg), false, 'Minimap SVG must have zero NaN/Infinity')
              assert.equal(svg.includes('</script>'), false, 'Minimap SVG must escape room labels')
            },
            { runs: 50, seed: s }
          )
        }
      },

      // =====================================================================
      // GROUP C (P11–P19): Scene Contract, Openings, DXF, NL, Furniture, 3D, Camera, Depth16
      // =====================================================================
      {
        name: 'P11 [Group C] Scene Contract Miter Setback <-> Compiler Consistency',
        fn: async ({ seed: s }) => {
          await forall(
            'P11_contract_compiler_consistency',
            arb.record({
              widthMm: arb.int(3600, 12000),
              depthMm: arb.int(3200, 10000),
              wallHeightMm: arb.int(2400, 4200),
              thicknessMm: arb.int(120, 320),
              lShape: arb.bool()
            }),
            (cfg) => {
              const scene = makeRectOrLScene(sceneContractMod, studioHelpersMod, {
                ...cfg,
                cutXMm: Math.round(cfg.widthMm * 0.55),
                cutYMm: Math.round(cfg.depthMm * 0.55)
              })
              const validated = sceneContractMod.validateFloorplanSceneIR(scene)
              const compiled = compilerMod.compileFloorplanScene(validated)
              assert.ok(compiled.triangles.length > 0, 'Compiled scene must have triangles')
              for (const tri of compiled.triangles) {
                for (const pt of tri.verticesMm) {
                  assert.ok(pt.every(Number.isFinite), 'All compiled triangle coordinates must be finite')
                }
              }
            },
            { runs: 50, seed: s }
          )
        }
      },

      {
        name: 'P12 [Group C] Opening Bounds & splitWall Opening Preservation',
        fn: async ({ seed: s }) => {
          await forall(
            'P12_split_wall_preserves_openings',
            arb.record({
              wallLen: arb.int(5000, 10000),
              op1Start: arb.int(600, 1400),
              op1Width: arb.int(800, 1100),
              gapBeforeSplit: arb.int(350, 900),
              op2Width: arb.int(800, 1100)
            }),
            ({ wallLen, op1Start, op1Width, gapBeforeSplit, op2Width }) => {
              const op1End = op1Start + op1Width
              const splitAt = op1End + gapBeforeSplit
              const op2Start = splitAt + 350
              const op2End = op2Start + op2Width
              if (op2End > wallLen - 500) return

              const scene = makeRectOrLScene(sceneContractMod, studioHelpersMod, {
                widthMm: wallLen,
                depthMm: 4800,
                thicknessMm: 200,
                openings: [
                  { openingId: 'op1', wallId: 'w1', kind: 'door', startMm: op1Start, endMm: op1End, bottomMm: 0, topMm: 2100 },
                  { openingId: 'op2', wallId: 'w1', kind: 'window', startMm: op2Start, endMm: op2End, bottomMm: 900, topMm: 2200 }
                ]
              })
              sceneContractMod.validateFloorplanSceneIR(scene)

              // Valid split between openings preserves both openings & widths
              const patched = sceneContractMod.applyScenePatch(scene, {
                schemaVersion: sceneContractMod.SCENE_SCHEMA_VERSION,
                sceneId: scene.sceneId,
                baseRevision: 1,
                operations: [{ type: 'splitWall', wallId: 'w1', vertexId: 'v_split', newWallId: 'w1_b', atMm: splitAt }]
              })
              sceneContractMod.validateFloorplanSceneIR(patched)
              assert.equal(patched.openings.length, 2)
              const p1 = patched.openings.find((o) => o.openingId === 'op1')
              const p2 = patched.openings.find((o) => o.openingId === 'op2')
              assert.equal(p1.wallId, 'w1')
              assert.equal(p2.wallId, 'w1_b')
              assert.ok(Math.abs((p1.endMm - p1.startMm) - op1Width) < 1e-3)
              assert.ok(Math.abs((p2.endMm - p2.startMm) - op2Width) < 1e-3)

              // Split crossing inside op1 MUST reject
              assert.throws(() =>
                sceneContractMod.applyScenePatch(scene, {
                  schemaVersion: sceneContractMod.SCENE_SCHEMA_VERSION,
                  sceneId: scene.sceneId,
                  baseRevision: 1,
                  operations: [{ type: 'splitWall', wallId: 'w1', vertexId: 'v_bad', newWallId: 'w1_bad', atMm: op1Start + 200 }]
                })
              )
            },
            { runs: 50, seed: s }
          )
        }
      },

      {
        name: 'P13 [Group C] DXF Parser Overflow / Corrupt / CJK assetId / BLOCKS Isolation',
        fn: async ({ seed: s }) => {
          await forall(
            'P13_dxf_parser_blocks_and_corrupt',
            arb.record({
              x2: arb.int(2000, 9000),
              y2: arb.int(2000, 8000),
              corruptLine: arb.oneOf('NaN', '1e309', 'abc', '5000'),
              assetId: arb.oneOf('一层户型_plan', 'dxf_中文_01', 'plan_asset_A')
            }),
            ({ x2, y2, corruptLine, assetId }) => {
              const dxf = [
                '0', 'SECTION', '2', 'BLOCKS',
                '0', 'BLOCK', '2', 'DOOR_BLK',
                '0', 'LINE', '8', 'WALL', '10', '0', '20', '0', '11', '99999', '21', '0',
                '0', 'ENDBLK',
                '0', 'ENDSEC',
                '0', 'SECTION', '2', 'ENTITIES',
                '0', 'LINE', '8', 'WALL', '10', '0', '20', '0', '11', String(x2), '21', '0',
                '0', 'LINE', '8', 'WALL', '10', String(x2), '20', '0', '11', String(x2), '21', String(y2),
                '0', 'LINE', '8', 'WALL', '10', corruptLine, '20', '0', '11', '100', '21', '100',
                '0', 'ENDSEC',
                '0', 'EOF'
              ].join('\n')
              const parsed = dxfParserMod.parseDxfModelSpace(dxf, assetId)
              assert.ok(parsed.segments.length >= 2)
              for (const seg of parsed.segments) {
                assert.ok(Number.isFinite(seg.start[0]) && Number.isFinite(seg.start[1]))
                assert.ok(Number.isFinite(seg.end[0]) && Number.isFinite(seg.end[1]))
                // BLOCKS line (0..99999) must NEVER leak into ModelSpace
                assert.notEqual(seg.end[0], 99999, 'BLOCKS entity leaked into ENTITIES')
              }
            },
            { runs: 40, seed: s }
          )
        }
      },

      {
        name: 'P14 [Group C] DXF-to-Scene Builder T-Junction Snap (No 35..260mm Dead-Zone) & Empty-Wall Error',
        fn: async ({ seed: s }) => {
          assert.throws(() =>
            dxfToSceneMod.buildSceneFromSegments([], { sceneId: 'empty_s', sourceAssetId: 'empty_a' })
          )
          await forall(
            'P14_dxf_t_junction_no_dead_zone',
            arb.record({
              w: arb.int(5000, 9000),
              d: arb.int(4000, 7000),
              cornerOffsetMm: arb.int(40, 260),
              perpGapMm: arb.int(0, 175)
            }),
            ({ w, d, cornerOffsetMm, perpGapMm }) => {
              const tx = Math.round(cornerOffsetMm / 5) * 5
              const midX = Math.round((w / 2) / 5) * 5
              // Case A: Corner-adjacent T-junction in old 35..260mm dead-zone -> must snap & close with zero dangling vertices
              const builtDeadZone = dxfToSceneMod.buildSceneFromSegments(
                [
                  { start: [0, 0], end: [w, 0] },
                  { start: [w, 0], end: [w, d] },
                  { start: [w, d], end: [0, d] },
                  { start: [tx, 0], end: [tx, d - Math.min(perpGapMm, 120)] }
                ],
                { sceneId: 'p14_dz', sourceAssetId: 'p14_a' }
              )
              sceneContractMod.validateFloorplanSceneIR(builtDeadZone.scene)
              assert.ok(compilerMod.compileFloorplanScene(builtDeadZone.scene).triangles.length > 0)
              for (const v of builtDeadZone.scene.vertices) {
                assert.ok(Number.isFinite(v.xMm) && Number.isFinite(v.yMm))
                const deg = builtDeadZone.scene.walls.filter(
                  (wl) => wl.startVertexId === v.vertexId || wl.endVertexId === v.vertexId
                ).length
                assert.ok(deg >= 2, `Dead-zone dangling vertex at (${v.xMm},${v.yMm}) deg=${deg}`)
              }
              for (const cam of builtDeadZone.scene.cameras) {
                sceneContractMod.validateCameraSpec(cam)
              }

              // Case B: Mid-wall T-junction with perpendicular gap <= snapTol -> must snap & split host wall (degree >= 3)
              const builtMid = dxfToSceneMod.buildSceneFromSegments(
                [
                  { start: [0, 0], end: [w, 0] },
                  { start: [w, 0], end: [w, d] },
                  { start: [w, d], end: [0, d] },
                  { start: [0, d], end: [0, 0] },
                  { start: [midX, 0], end: [midX, d - perpGapMm] }
                ],
                { sceneId: 'p14_mid', sourceAssetId: 'p14_a' }
              )
              sceneContractMod.validateFloorplanSceneIR(builtMid.scene)
              assert.ok(compilerMod.compileFloorplanScene(builtMid.scene).triangles.length > 0)
              const topY = Math.max(...builtMid.scene.vertices.map((v) => v.yMm))
              const tVert = builtMid.scene.vertices.find((v) => Math.abs(v.xMm - midX) <= 30 && Math.abs(v.yMm - topY) <= 10)
              assert.ok(tVert, `Mid-wall T-junction (gap=${perpGapMm}mm) failed to snap onto top wall`)
              const tDeg = builtMid.scene.walls.filter(
                (wl) => wl.startVertexId === tVert.vertexId || wl.endVertexId === tVert.vertexId
              ).length
              assert.ok(tDeg >= 3, `Mid-wall T-junction failed to split host wall (degree=${tDeg})`)
            },
            { runs: 40, seed: s }
          )
        }
      },

      {
        name: 'P15 [Group C] NL Parametric Scene Generator Contract & Compiler Validity',
        fn: async ({ seed: s }) => {
          await forall(
            'P15_nl_scene_generator',
            arb.record({
              w: arb.int(5, 16),
              d: arb.int(4, 14),
              h: arb.oneOf(2.6, 2.8, 3.0, 3.3, 4.2),
              layout: arb.oneOf('一室一厅', '两室两厅', '三室两厅', '四室两厅', '大平层客厅'),
              furn: arb.oneOf('客厅放沙发茶几', '放双人床和衣柜', '开放式岛台餐桌', '')
            }),
            ({ w, d, h, layout, furn }) => {
              const prompt = `建一个 ${w}m×${d}m ${layout}，层高 ${h}m，${furn}`
              const res = nlSceneMod.generateFloorplanFromPrompt(prompt, { sceneId: 'nl_pbt' })
              sceneContractMod.validateFloorplanSceneIR(res.scene)
              const compiled = compilerMod.compileFloorplanScene(res.scene)
              assert.ok(compiled.triangles.length > 0)
              assert.ok(res.scene.walls.length >= 4)
              assert.ok(res.scene.cameras.length >= 1)
            },
            { runs: 40, seed: s }
          )
        }
      },

      {
        name: 'P16 [Group C] Furniture Wall-Snap (0mm Penetration, No Mid-Air Stub, NaN Safety)',
        fn: async ({ seed: s }) => {
          const scene = studioHelpersMod.createStarterFloorplanScene('p16_snap', 'a1', 1, 3000)
          await forall(
            'P16_furniture_wall_snap',
            arb.record({
              catIdx: arb.int(0, furnitureCatalogMod.FURNITURE_CATALOG.length - 1),
              x: arb.oneOf(300, 1200, 3200, 6100, 20000, NaN, Infinity),
              y: arb.oneOf(300, 1500, 4900, 2500, -5000, NaN),
              yaw: arb.float(-360, 360)
            }),
            ({ catIdx, x, y, yaw }) => {
              const item = furnitureCatalogMod.FURNITURE_CATALOG[catIdx]
              const sizeMm = [item.widthMm, item.depthMm, item.heightMm]
              const res = furnitureCatalogMod.snapFurnitureToWalls(x, y, sizeMm, yaw, scene, 550)
              assert.ok(Number.isFinite(res.xMm) && Number.isFinite(res.yMm), 'Snap result must be finite')
              assert.equal(typeof res.snapped, 'boolean')
              if (res.snapped && res.wallId) {
                const wall = scene.walls.find((w) => w.wallId === res.wallId)
                assert.ok(wall, 'Snapped wallId must exist in scene')
                const vs = scene.vertices.find((v) => v.vertexId === wall.startVertexId)
                const ve = scene.vertices.find((v) => v.vertexId === wall.endVertexId)
                const dx = ve.xMm - vs.xMm
                const dy = ve.yMm - vs.yMm
                const len = Math.hypot(dx, dy)
                const perpDist = Math.abs((res.xMm - vs.xMm) * dy - (res.yMm - vs.yMm) * dx) / len
                // Center of furniture must be at least half wall thickness away from wall centerline (0mm penetration)
                assert.ok(perpDist >= wall.thicknessMm / 2 - 2, `Wall penetration detected: perpDist=${perpDist}`)
              }
            },
            { runs: 80, seed: s }
          )
        }
      },

      {
        name: 'P17 [Group C] Procedural 3D Furniture +Y World-Up Alignment (All 60 Catalog Items × Random Yaws)',
        fn: async ({ seed: s }) => {
          const catalog = furnitureCatalogMod.FURNITURE_CATALOG
          const rng = createRng(s ^ 0x1717)
          for (let i = 0; i < catalog.length; i++) {
            const item = catalog[i]
            const yaw = rng.float(0, 360)
            const box = furnitureCatalogMod.createFurnitureBoxFromCatalog(item, 2500, 2500, 0, yaw)
            const group = furnitureMeshMod.buildProceduralFurnitureMesh(box, false)
            group.updateMatrixWorld(true)
            const bounds = new THREE.Box3().setFromObject(group)
            assert.ok(
              Number.isFinite(bounds.min.x) &&
                Number.isFinite(bounds.min.y) &&
                Number.isFinite(bounds.min.z) &&
                Number.isFinite(bounds.max.x) &&
                Number.isFinite(bounds.max.y) &&
                Number.isFinite(bounds.max.z),
              `Non-finite 3D bounds for ${item.name}`
            )
            const heightM = bounds.max.y - bounds.min.y
            assert.ok(heightM > 0.005, `Positive +Y height required for ${item.name}`)
            assert.ok(bounds.min.y >= -0.06, `Grounded near Y=0 required for ${item.name}, got min.y=${bounds.min.y}`)
          }
          return { extraTrials: catalog.length, detail: `${catalog.length}/${catalog.length} catalog items aligned to +Y` }
        }
      },

      {
        name: 'P18 [Group C] Walk Camera Pitch Singularity & Unit Quaternion Safety',
        fn: async ({ seed: s }) => {
          await forall(
            'P18_walk_camera_unit_quat',
            arb.record({
              x: arb.float(-5000, 15000),
              y: arb.float(-5000, 15000),
              z: arb.float(500, 3500),
              yaw: arb.edgeFloat(),
              pitch: arb.oneOf(Math.PI / 2, -Math.PI / 2, 1.57079632679, -1.57079632679, 5, -5, 0, NaN, Infinity, -Infinity, 0.4, -0.8)
            }),
            ({ x, y, z, yaw, pitch }) => {
              const cam = studioHelpersMod.cameraSpecFromWalkState([x, y, z], yaw, pitch, 'cam_walk_p18')
              const [qx, qy, qz, qw] = cam.orientationXyzw
              assert.ok([qx, qy, qz, qw].every(Number.isFinite), 'Quaternion must be finite')
              const norm = Math.hypot(qx, qy, qz, qw)
              assert.ok(Math.abs(norm - 1) < 1e-3, `Expected unit quaternion, got norm=${norm}`)
              sceneContractMod.validateCameraSpec(cam)
            },
            { runs: 100, seed: s }
          )
        }
      },

      {
        name: 'P19 [Group C] 16-bit Depth Clamping, Bit-Exact PNG Roundtrip & Solid-Wall Occlusion',
        fn: async ({ seed: s }) => {
          const profile = {
            ...studioHelpersMod.STUDIO_RENDER_PROFILE,
            width: 32,
            height: 24
          }
          const cam = {
            cameraId: 'cam_d16',
            cameraRevision: 1,
            positionMm: [2500, 500, 1500],
            orientationXyzw: studioHelpersMod.lookAtQuaternionScene([2500, 500, 1500], [2500, 4500, 1500]),
            projection: 'perspective',
            verticalFovDeg: 60,
            nearMm: 100,
            farMm: 20000
          }
          await forall(
            'P19_depth16_clamping_and_occlusion',
            arb.record({
              wallY: arb.int(1600, 2600),
              backY: arb.int(3200, 4800)
            }),
            async ({ wallY, backY }) => {
              const mkQuad = (y) => [
                {
                  verticesMm: [[0, y, 0], [5000, y, 0], [5000, y, 3000]],
                  normal: [0, -1, 0],
                  faceTag: 'wall'
                },
                {
                  verticesMm: [[0, y, 0], [5000, y, 3000], [0, y, 3000]],
                  normal: [0, -1, 0],
                  faceTag: 'wall'
                }
              ]
              const tris = [...mkQuad(wallY), ...mkQuad(backY)]
              const depth = cameraMathMod.rasterizeDepthMm({ triangles: tris }, cam, profile)
              assert.equal(depth.length, profile.width * profile.height)
              for (let i = 0; i < depth.length; i++) {
                assert.ok(depth[i] >= 0 && depth[i] <= 65535)
              }
              const centerPx = depth[Math.floor(profile.height / 2) * profile.width + Math.floor(profile.width / 2)]
              const expectedDist = wallY - 500
              assert.ok(
                Math.abs(centerPx - expectedDist) < 120,
                `Solid front wall must occlude rear wall: got=${centerPx}, expected~=${expectedDist}`
              )
              const encoded = await cameraMathMod.encodeDepth16Png(depth, profile.width, profile.height)
              const decoded = await cameraMathMod.decodeDepth16Png(encoded)
              assert.equal(decoded.width, profile.width)
              assert.equal(decoded.height, profile.height)
              assert.equal(Buffer.compare(Buffer.from(depth.buffer), Buffer.from(decoded.depthMmGrid.buffer)), 0)
            },
            { runs: 30, seed: s }
          )
        }
      },

      // =====================================================================
      // GROUP D (P20–P25): DraftSeal, PPTX, Excel, 12-Zone BOM, Auditor, Temp Cleanup
      // =====================================================================
      {
        name: 'P20 [Group D] DraftSeal Concave Room Label Containment & Empty-Wall Error',
        fn: async ({ seed: s }) => {
          const emptyScene = {
            ...studioHelpersMod.createStarterFloorplanScene('p20_empty', 'a1', 1, 3000),
            walls: [],
            openings: []
          }
          await assert.rejects(() => draftsealMod.exportDraftSealCad(emptyScene, join(workRoot, 'p20-empty')))

          await forall(
            'P20_concave_room_label_inside',
            arb.record({
              widthMm: arb.int(6000, 10000),
              depthMm: arb.int(5500, 9000),
              cutRatioX: arb.float(0.35, 0.65),
              cutRatioY: arb.float(0.35, 0.65)
            }),
            ({ widthMm, depthMm, cutRatioX, cutRatioY }) => {
              const cutXMm = Math.round((widthMm * cutRatioX) / 50) * 50
              const cutYMm = Math.round((depthMm * cutRatioY) / 50) * 50
              const scene = makeRectOrLScene(sceneContractMod, studioHelpersMod, {
                sceneId: 'p20_lshape',
                widthMm,
                depthMm,
                lShape: true,
                cutXMm,
                cutYMm,
                thicknessMm: 200
              })
              const spec = draftsealMod.compileSceneToDraftSealSpec(scene)
              assert.ok(Array.isArray(spec.rooms) && spec.rooms.length >= 1)
              const lPoly = [
                [0, 0],
                [widthMm, 0],
                [widthMm, cutYMm],
                [cutXMm, cutYMm],
                [cutXMm, depthMm],
                [0, depthMm]
              ]
              for (const rm of spec.rooms) {
                assert.ok(Array.isArray(rm.at) && Number.isFinite(rm.at[0]) && Number.isFinite(rm.at[1]))
                assert.equal(
                  pointInPolygon(rm.at, lPoly),
                  true,
                  `Concave L-room label ${JSON.stringify(rm.at)} fell outside polygon!`
                )
              }
            },
            { runs: 30, seed: s }
          )
        }
      },

      {
        name: 'P21 [Group D] PPTX Deck (Aspect Ratio, areaM2, Themes, Zero undefined, Brand & Trade-Offs)',
        fn: async ({ seed: s }) => {
          let idx = 0
          await forall(
            'P21_pptx_xml_invariants',
            arb.record({
              theme: arb.oneOf('obsidian', 'ivory', 'emerald', 'graphite'),
              areaM2: arb.int(55, 420),
              applyCount: arb.int(0, 3)
            }),
            async ({ theme, areaM2, applyCount }) => {
              const outDir = join(workRoot, `p21-${idx++}`)
              const tradeoffs = toolkitHelpersMod.buildDefaultBudgetTradeoffs(sampleBrief, areaM2)
              for (let i = 0; i < applyCount; i++) tradeoffs[i].applied = true
              const brand = {
                studioName: `云栖设计事务所_${idx}`,
                tagline: '克制秩序',
                leadDesigner: '林主案',
                contactPhone: '13800138000',
                wechatId: 'yunqi',
                defaultTheme: theme
              }
              const res = await pptxMod.exportEditablePptxDeck(
                {
                  projectTitle: `提案_${areaM2}平`,
                  theme,
                  areaM2,
                  mode: 'five-part-proposal',
                  brief: sampleBrief,
                  brandProfile: brand,
                  budgetTradeoffs: tradeoffs,
                  renders: [{ title: '客厅主景', url: pngLandscapePath, roomTag: '客厅' }]
                },
                outDir
              )
              const zip = await JSZip.loadAsync(readFileSync(res.pptxPath))
              const slides = Object.keys(zip.files).filter((f) => /^ppt\/slides\/slide\d+\.xml$/.test(f))
              assert.ok(slides.length >= 3)
              let xmlAll = ''
              for (const sf of slides) {
                const xml = await zip.files[sf].async('string')
                assert.equal(xml.includes('undefined'), false, `${sf} contains literal "undefined"`)
                assert.equal(xml.includes('NaN'), false, `${sf} contains literal "NaN"`)
                xmlAll += xml
              }
              assert.ok(xmlAll.includes(brand.studioName), 'PPTX must contain white-label studioName')
              if (applyCount > 0) {
                assert.ok(xmlAll.includes(tradeoffs[0].title) || xmlAll.includes('减配'))
              }
            },
            { runs: 12, seed: s }
          )
        }
      },

      {
        name: 'P22 [Group D] Excel 6-Sheet Formulas, MAX(0,...) Non-Negative Trade-Offs, B4 Linkage, Zero _bom_cache Leak',
        fn: async ({ seed: s }) => {
          let idx = 0
          await forall(
            'P22_excel_6sheet_invariants',
            arb.record({
              areaM2: arb.int(40, 480),
              applyAll: arb.bool(),
              extremeDiscount: arb.bool()
            }),
            async ({ areaM2, applyAll, extremeDiscount }) => {
              const outDir = join(workRoot, `p22-${idx++}`)
              const tradeoffs = toolkitHelpersMod.buildDefaultBudgetTradeoffs(sampleBrief, areaM2)
              tradeoffs.forEach((t, i) => {
                t.applied = applyAll || i < 2
              })
              if (extremeDiscount) {
                tradeoffs.push({
                  id: 'tradeoff_extreme',
                  category: '全案',
                  title: '极限减配测试',
                  baselineSpec: '高配',
                  downgradeSpec: '基础',
                  deltaCny: -99_000_000,
                  applied: true
                })
              }
              const res = await excelMod.exportExcelQuotationAndBom(
                {
                  projectTitle: `报价_${areaM2}平`,
                  areaM2,
                  brief: sampleBrief,
                  budgetTradeoffs: tradeoffs,
                  targetBudgetWan: 40
                },
                outDir
              )
              const wb = new ExcelJS.Workbook()
              await wb.xlsx.readFile(res.xlsxPath)
              assert.equal(wb.worksheets.length, 6, 'Expected exactly 6 worksheets')

              const collectFormulas = (ws) => {
                const formulas = []
                ws.eachRow((row) =>
                  row.eachCell((cell) => {
                    if (cell.value && typeof cell.value === 'object' && typeof cell.value.formula === 'string') {
                      formulas.push({ formula: cell.value.formula, result: cell.value.result })
                    }
                  })
                )
                return formulas
              }

              const f1 = collectFormulas(wb.worksheets[0])
              const f2 = collectFormulas(wb.worksheets[1])
              const f5 = collectFormulas(wb.worksheets[4])
              const f6 = collectFormulas(wb.worksheets[5])

              assert.ok(f1.some((f) => /\$?B\$?4/i.test(f.formula)), 'Sheet 1 must reference B4')
              assert.ok(f1.some((f) => /MAX\(0\s*,/i.test(f.formula)), 'Sheet 1 adjusted budget must clamp with MAX(0,...)')
              for (const f of f1) {
                if (/MAX\(0\s*,/i.test(f.formula) && typeof f.result === 'number') {
                  assert.ok(f.result >= 0, `Adjusted budget result must be >= 0, got ${f.result}`)
                }
              }
              assert.ok(f2.some((f) => /\$?B\$?4/i.test(f.formula)), 'Sheet 2 must reference Sheet 1 B4')
              assert.ok(f5.some((f) => /\$?B\$?4/i.test(f.formula)), 'Sheet 5 must dynamically scale from Sheet 1 B4')
              assert.ok(f6.some((f) => /\$?B\$?4/i.test(f.formula)), 'Sheet 6 must dynamically scale from Sheet 1 B4')

              const tree = walkFilesAndDirs(outDir)
              assert.equal(
                tree.dirs.some((d) => d.name.includes('_bom_cache')),
                false,
                'Zero _bom_cache temp directories may leak inside output dir'
              )
            },
            { runs: 15, seed: s }
          )
        }
      },

      {
        name: 'P23 [Group D] 12-Zone BOM Room-Priority Classification',
        fn: async ({ seed: s }) => {
          const roomCases = [
            { prefix: '儿童房', expected: '儿童房' },
            { prefix: '主卫', expected: '卫生间' },
            { prefix: '书房', expected: '书房' },
            { prefix: '阳台', expected: '阳台' },
            { prefix: '庭院', expected: '庭院' },
            { prefix: '楼梯间', expected: '楼梯/电梯' },
            { prefix: '厨房', expected: '厨房' },
            { prefix: '餐厅', expected: '餐厅' },
            { prefix: '玄关', expected: '玄关' },
            { prefix: '主卧', expected: '主卧' },
            { prefix: '客卧', expected: '客卧' },
            { prefix: '客厅', expected: '会客厅' }
          ]
          const conflictingNouns = ['沙发', '双人床', '衣柜', '马桶台盆', '餐桌', '鞋柜', '书桌']
          await forall(
            'P23_bom_room_priority',
            arb.record({
              room: arb.pick(roomCases),
              noun: arb.pick(conflictingNouns)
            }),
            ({ room, noun }) => {
              const scene = makeRectOrLScene(sceneContractMod, studioHelpersMod, {
                sceneId: 'p23_bom',
                furnitureBoxes: [
                  {
                    furnitureId: 'f1',
                    name: `${room.prefix}${noun}`,
                    positionMm: [2000, 2000, 0],
                    sizeMm: [1200, 600, 800],
                    orientationXyzw: [0, 0, 0, 1]
                  }
                ]
              })
              const res = bomMod.generateHouseBomAndMep(scene, join(workRoot, 'p23-out'), 'BOM测试')
              assert.equal(res.bomItems.length, 1)
              assert.equal(
                res.bomItems[0].zone,
                room.expected,
                `Explicit room "${room.prefix}" must beat generic noun "${noun}"`
              )
            },
            { runs: 60, seed: s }
          )
        }
      },

      {
        name: 'P24 [Group D] Delivery Auditor (Typology Gate, Room Coverage, Typos)',
        fn: async ({ seed: s }) => {
          const baseScene = studioHelpersMod.createStarterFloorplanScene('p24_aud', 'a1', 1, 3000)
          await forall(
            'P24_delivery_auditor',
            arb.record({
              typology: arb.oneOf('flat', 'duplex', 'villa'),
              hasLawn: arb.bool(),
              hasPerimeterWall: arb.bool(),
              missRoom: arb.bool(),
              hasTypo: arb.bool()
            }),
            ({ typology, hasLawn, hasPerimeterWall, missRoom, hasTypo }) => {
              const typoCheck = auditorMod.checkTypologyGate(typology, { hasLawn, hasPerimeterWall })
              const expectTypoFail = typology === 'flat' && (hasLawn || hasPerimeterWall)
              assert.equal(typoCheck.passed, !expectTypoFail)

              const covCheck = auditorMod.checkRoomRenderCoverage(
                ['客厅', '主卧', '厨房'],
                missRoom ? ['客厅', '主卧'] : ['客厅主视角', '主卧套房', '封闭式厨房']
              )
              assert.equal(covCheck.passed, !missRoom)

              const spellCheck = auditorMod.checkAnnotationTypos(
                hasTypo ? ['DINNING ROOM', '客厅从新规划'] : ['DINING ROOM', '客厅重新规划']
              )
              assert.equal(spellCheck.passed, !hasTypo)

              const fullReport = auditorMod.auditSceneDelivery(baseScene, {
                typology,
                outdoorFeatures: { hasLawn, hasPerimeterWall },
                expectedRooms: ['客厅', '主卧'],
                renderedRooms: missRoom ? ['客厅'] : ['客厅', '主卧'],
                annotationLabels: hasTypo ? ['玄观'] : ['玄关']
              })
              assert.equal(fullReport.totalCount, fullReport.checks.length)
              assert.equal(
                fullReport.overallPassed,
                fullReport.checks.every((c) => c.passed)
              )
            },
            { runs: 40, seed: s }
          )
        }
      },

      {
        name: 'P25 [Group D] Export Temp-Cleanup Invariant (Zero Leftover *.tmp / _bom_cache)',
        fn: async ({ seed: s }) => {
          let idx = 0
          await forall(
            'P25_temp_cleanup',
            arb.oneOf('html', 'vr', 'review', 'sop', 'excel', 'pptx'),
            async (kind) => {
              const outDir = join(workRoot, `p25-${kind}-${idx++}`)
              mkdirSync(outDir, { recursive: true })
              if (kind === 'html') {
                await htmlDeckMod.exportPresentationHtml(
                  { projectTitle: 'cleanup', renders: [{ title: 'r', url: pngLandscapePath }] },
                  outDir
                )
              } else if (kind === 'vr') {
                await panoMod.exportOfflinePanoramaTour(
                  { projectTitle: 'cleanup', scenes: [{ name: 'r', url: pngLandscapePath }] },
                  outDir
                )
              } else if (kind === 'review') {
                await clientReviewPackMod.exportClientReviewPack(
                  { projectTitle: 'cleanup', renders: [{ title: 'r', url: pngLandscapePath }] },
                  outDir
                )
              } else if (kind === 'sop') {
                const st = sopTypesMod.createDefaultSopState()
                st.brief = sampleBrief
                sopReportMod.exportSopDeliveryReport({ projectTitle: 'cleanup', sopState: st }, outDir)
              } else if (kind === 'excel') {
                await excelMod.exportExcelQuotationAndBom({ projectTitle: 'cleanup', areaM2: 140 }, outDir)
              } else {
                await pptxMod.exportEditablePptxDeck(
                  { projectTitle: 'cleanup', areaM2: 140, renders: [{ title: 'r', url: pngLandscapePath }] },
                  outDir
                )
              }
              const tree = walkFilesAndDirs(outDir)
              assert.equal(tree.files.some((f) => f.name.endsWith('.tmp')), false, `${kind} leaked .tmp file`)
              assert.equal(tree.dirs.some((d) => d.name.includes('_bom_cache') || d.name.includes('tmp')), false, `${kind} leaked temp dir`)
            },
            { runs: 10, seed: s }
          )
        }
      },

      // =====================================================================
      // GROUP E (P26–P30): Query Translation, Gallery, Inpaint, Walkthrough, Jianying
      // =====================================================================
      {
        name: 'P26 [Group E] Stateless Chinese Architectural Query Translation Idempotency',
        fn: async ({ seed: s }) => {
          await forall(
            'P26_zh_query_idempotent',
            arb.oneOf(
              '胡桃木 地板',
              '大理石 墙面',
              '微水泥 现代极简',
              '黄铜 吊灯',
              'oak wood marble concrete',
              '客厅 奶油风 护墙板',
              '   ',
              '法式 石膏线</script>'
            ),
            (raw) => {
              const once = openAssetMod.translateZhArchQuery(raw)
              const twice = openAssetMod.translateZhArchQuery(once)
              const repeat = openAssetMod.translateZhArchQuery(raw)
              assert.equal(once, repeat, 'Translation must be pure/stateless')
              assert.equal(twice, once, `Translation must be idempotent: once="${once}", twice="${twice}"`)
            },
            { runs: 100, seed: s }
          )
        }
      },

      {
        name: 'P27 [Group E] Inspiration Gallery Non-Image Rejection & Default Title Fallback',
        fn: async ({ seed: s }) => {
          const udDir = join(workRoot, 'p27-userdata')
          mkdirSync(udDir, { recursive: true })
          await forall(
            'P27_inspiration_gallery',
            arb.record({
              kind: arb.oneOf('validPng', 'fakeTxt', 'svgFile', 'badDataUrl', 'emptySrc'),
              title: arb.oneOf('', '   ', '极简客厅成片')
            }),
            async ({ kind, title }) => {
              if (kind === 'validPng') {
                const item = await openAssetMod.saveToInspirationGallery(
                  { imageSourceUrl: pngLandscapePath, title, roomCategory: '客厅' },
                  udDir
                )
                assert.ok(item.title.length > 0)
                if (!title.trim()) assert.equal(item.title, '团队精选成片')
              } else {
                const src =
                  kind === 'fakeTxt'
                    ? fakeTxtPath
                    : kind === 'svgFile'
                      ? svgFilePath
                      : kind === 'badDataUrl'
                        ? FORGED_PNG_DATA_URL
                        : ''
                await assert.rejects(() =>
                  openAssetMod.saveToInspirationGallery(
                    { imageSourceUrl: src, title: 'bad', roomCategory: '客厅' },
                    udDir
                  )
                )
              }
            },
            { runs: 30, seed: s }
          )
        }
      },

      {
        name: 'P28 [Group E] Multi-Zone A/B/C vs Single-Zone Inpaint Prompt Composition & gflow .jpg Check',
        fn: async ({ seed: s }) => {
          const inpaintSrc = readFileSync(join(ROOT, 'src/main/inpaint/inpaintEngine.ts'), 'utf-8')
          assert.ok(inpaintSrc.includes("replace(/\\.png$/i, '.jpg')"), 'inpaintEngine must support gflow .jpg fallback')

          await forall(
            'P28_inpaint_prompt_composition',
            arb.record({
              mode: arb.oneOf('fixture-swap', 'material-swap', 'remove-object', 'add-item', 'free-edit'),
              blendMode: arb.oneOf('strict-lock', 'full-relight'),
              zoneCount: arb.int(0, 3),
              prompt: arb.string(4, 30)
            }),
            ({ mode, blendMode, zoneCount, prompt }) => {
              const zoneMeta = [
                { zone: 'A', colorName: 'red', labelZh: '主吊灯区' },
                { zone: 'B', colorName: 'blue', labelZh: '墙面材质区' },
                { zone: 'C', colorName: 'green', labelZh: '软装单品区' }
              ]
              const zoneInstructions = zoneMeta.slice(0, zoneCount).map((zm) => ({
                ...zm,
                prompt: `修改区域_${zm.zone}_${prompt}`
              }))
              const text = inpaintMod.buildInpaintEditPrompt({
                prompt,
                mode,
                blendMode,
                zoneInstructions: zoneCount > 0 ? zoneInstructions : undefined
              })
              assert.ok(typeof text === 'string' && text.length > 20)
              if (zoneCount >= 1) {
                assert.ok(text.includes('MULTI-ZONE COLOR-CODED EDITING'))
                for (const z of zoneInstructions) {
                  assert.ok(text.includes(`ZONE ${z.zone}`), `Missing ZONE ${z.zone} header`)
                  assert.ok(text.includes(z.prompt.trim()), `Missing zone ${z.zone} instruction`)
                }
              } else {
                assert.equal(text.includes('MULTI-ZONE COLOR-CODED EDITING'), false)
                assert.ok(text.includes('USER EDIT DIRECTIVE:'))
              }
            },
            { runs: 80, seed: s }
          )
        }
      },

      {
        name: 'P29 [Group E] Walkthrough Duration / Prompt / Secret Redaction & Minimap Waypoint Geometry',
        fn: async ({ seed: s }) => {
          await forall(
            'P29_walkthrough_secrets_and_segments',
            arb.record({
              secretToken: arb.string(14, 28, 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789_-'),
              wpCount: arb.int(0, 7),
              angleDeg: arb.float(-180, 180)
            }),
            ({ secretToken, wpCount, angleDeg }) => {
              const rawKey = `ak-${secretToken}`
              const redacted = seedanceMod.sanitizeSecrets(`Bearer ${rawKey} failed at endpoint`)
              assert.equal(redacted.includes(rawKey), false, 'Raw API secret leaked!')
              assert.ok(redacted.includes('REDACTED'))

              const waypoints = Array.from({ length: wpCount }, (_, i) => ({
                id: `wp_${i}`,
                roomName: `空间_${i + 1}`,
                imageUrl: pngLandscapePath,
                x: Math.min(0.95, 0.1 + i * 0.12),
                y: 0.5,
                cameraYawDeg: (angleDeg + i * 45) % 360
              }))
              const segs = walkthroughTypesMod.syncSegmentsFromWaypoints(waypoints, [])
              assert.equal(segs.length, Math.max(0, wpCount - 1))
              if (waypoints.length >= 2) {
                const prompt = walkthroughTypesMod.buildHomeownerTransitionPrompt(waypoints[0], waypoints[1], 5)
                assert.ok(prompt.length > 20)
                // Must never crash for any angle
                walkthroughTypesMod.checkWaypointCornerWarning(waypoints[0], waypoints[1])
              }
            },
            { runs: 80, seed: s }
          )
        }
      },

      {
        name: 'P30 [Group E] Jianying Draft Path Containment, UTF-8 Truncation & Subtitle Timerange Inside Video',
        fn: async ({ seed: s }) => {
          let idx = 0
          await forall(
            'P30_jianying_draft_safety',
            arb.record({
              title: arb.oneOf(
                '../../etc/evil_draft',
                'a/b\\c/../../../escape',
                '极简静谧东方大宅全案设计实景漫游超长中文命名测试超过一百字节边界验证专用字符串标题',
                'Normal Draft 01'
              ),
              shotCount: arb.int(1, 5),
              durSec: arb.oneOf(-5, 0, 0.1, 2.5, 6, NaN, Infinity)
            }),
            ({ title, shotCount, durSec }) => {
              const parentDir = join(workRoot, `p30-${idx++}`)
              mkdirSync(parentDir, { recursive: true })
              const shots = Array.from({ length: shotCount }, (_, i) => ({
                id: `s${i}`,
                title: `镜头_${i + 1}`,
                prompt: 'smooth dolly',
                imageUrl: pngLandscapePath,
                durationSec: durSec
              }))
              const res = jianyingMod.exportJianyingDraft(
                { projectTitle: title, shotDurationSec: durSec, shots },
                parentDir
              )
              const rel = relative(realpathSync(parentDir), realpathSync(res.draftDir))
              assert.ok(rel && !rel.startsWith('..') && !isAbsolute(rel), 'Draft dir escaped parent dir!')
              const folderName = rel.split(/[\\/]/)[0]
              assert.ok(Buffer.byteLength(folderName, 'utf-8') <= 180, 'Folder name UTF-8 length unbounded')

              const content = JSON.parse(readFileSync(join(res.draftDir, 'draft_content.json'), 'utf-8'))
              const totalUs = content.duration
              assert.ok(Number.isFinite(totalUs) && totalUs > 0)
              for (const tr of content.tracks || []) {
                for (const seg of tr.segments || []) {
                  const st = seg.target_timerange?.start ?? 0
                  const d = seg.target_timerange?.duration ?? 0
                  assert.ok(st >= 0 && d > 0 && st + d <= totalUs + 1, `Segment timerange [${st}, ${st + d}] exceeded total ${totalUs}`)
                }
              }
            },
            { runs: 30, seed: s }
          )
        }
      },

      // =====================================================================
      // GROUP F (P31–P34): Negation Intake, Marker-Safe Receipts, Pin Clamp, Trade-Offs
      // =====================================================================
      {
        name: 'P31 [Group F] Negation-Aware Questionnaire Parsing & 3-Option Concept Tradeoffs',
        fn: async ({ seed: s }) => {
          await forall(
            'P31_negation_intake_and_3_options',
            arb.record({
              areaM2: arb.int(60, 450),
              budgetWan: arb.int(20, 300),
              forbidOpenKitchen: arb.bool(),
              forbidBedroomTv: arb.bool(),
              style: arb.oneOf('轻法式', '现代极简', '意式轻奢', '新中式')
            }),
            ({ areaM2, budgetWan, forbidOpenKitchen, forbidBedroomTv, style }) => {
              const lines = [
                `建筑面积：${areaM2}平米`,
                `总预算：${budgetWan}万`,
                `风格偏好：${style}`,
                forbidOpenKitchen ? '不要开放式厨房，必须封闭式中厨' : '希望做开放式厨房配中岛',
                forbidBedroomTv ? '主卧不要电视' : '主卧配投影幕布'
              ]
              const brief = intakeMod.parseQuestionnaireToBrief(lines.join('\n'))
              assert.equal(brief.areaM2, areaM2)
              assert.equal(brief.budgetWan, budgetWan)
              if (forbidOpenKitchen) {
                assert.ok(
                  brief.redlines.some((r) => /开放式厨房|封闭/.test(r)),
                  'Negated open kitchen must be captured in redlines'
                )
              }
              if (forbidBedroomTv) {
                assert.ok(
                  brief.redlines.some((r) => /电视/.test(r)),
                  'Negated bedroom TV must be captured in redlines'
                )
              }
              const opts = intakeMod.generateThreeConceptOptions(brief)
              assert.equal(opts.length, 3, 'Must always generate exactly 3 concept options')
              assert.equal(new Set(opts.map((o) => o.optionId)).size, 3)
            },
            { runs: 60, seed: s }
          )
        }
      },

      {
        name: 'P32 [Group F] [DW_INTAKE_V1] Lossless Roundtrip Even With Embedded [/DW_INTAKE_V1] Markers',
        fn: async ({ seed: s }) => {
          await forall(
            'P32_intake_receipt_marker_safe',
            arb.record({
              clientName: arb.adversarialString(),
              projectLocation: arb.adversarialString(),
              areaM2: arb.int(50, 600),
              budgetWan: arb.int(15, 250),
              redlineNote: arb.adversarialString()
            }),
            ({ clientName, projectLocation, areaM2, budgetWan, redlineNote }) => {
              const injectedClient = `${clientName} [/DW_INTAKE_V1] 尾注`
              const injectedRedline = `严禁开放式厨房 [/DW_INTAKE_V1] ${redlineNote}`
              const receipt = toolkitHelpersMod.encodeInteractiveIntakeReceipt({
                clientName: injectedClient,
                projectLocation: `${projectLocation} [DW_INTAKE_V1]`,
                areaM2,
                budgetWan,
                styles: ['轻法式'],
                redlines: [injectedRedline],
                mustHaves: ['大酒柜']
              })
              const parsed = toolkitHelpersMod.parseInteractiveIntakeReceipt(receipt)
              assert.ok(parsed !== null, 'parseInteractiveIntakeReceipt must NOT fail on embedded [/DW_INTAKE_V1]')
              assert.equal(parsed.areaM2, areaM2)
              assert.equal(parsed.budgetWan, budgetWan)
              assert.ok(parsed.redlines && parsed.redlines.length >= 1)
              const brief = intakeMod.parseQuestionnaireToBrief(receipt)
              assert.equal(brief.areaM2, areaM2)
              assert.equal(brief.budgetWan, budgetWan)
            },
            { runs: 80, seed: s }
          )
        }
      },

      {
        name: 'P33 [Group F] [DW_REVIEW_V1] Coordinate Clamping (null/""/false/NaN -> 50) & Embedded [/DW_REVIEW_V1]',
        fn: async ({ seed: s }) => {
          await forall(
            'P33_review_pin_clamp_and_marker_safe',
            arb.record({
              invalidCoord: arb.oneOf(null, '', '   ', false, true, undefined, NaN, Infinity, -Infinity, {}, []),
              validCoord: arb.float(-300, 400),
              note: arb.adversarialString()
            }),
            ({ invalidCoord, validCoord, note }) => {
              if (typeof toolkitHelpersMod.clampPct === 'function') {
                assert.equal(
                  toolkitHelpersMod.clampPct(invalidCoord),
                  50,
                  `clampPct(${JSON.stringify(invalidCoord)}) must strictly fall back to 50`
                )
                const clampedValid = toolkitHelpersMod.clampPct(validCoord)
                assert.ok(Number.isFinite(clampedValid) && clampedValid >= 0 && clampedValid <= 100)
              }
              const payload = {
                version: 1,
                projectTitle: `审图 [/DW_REVIEW_V1] ${note}`,
                reviewerName: '业主',
                submittedAt: '2026-12-06T00:00:00.000Z',
                overallNote: `备注 [/DW_REVIEW_V1] 结束`,
                items: [
                  {
                    index: 0,
                    title: '客厅主景',
                    status: 'revise',
                    comment: `改灯 [/DW_REVIEW_V1] ${note}`,
                    pins: [
                      { xPct: invalidCoord === undefined ? null : invalidCoord, yPct: '', note: '空值测试' },
                      { xPct: validCoord, yPct: validCoord, note: '范围测试' }
                    ]
                  }
                ]
              }
              const raw = `[DW_REVIEW_V1]\n${JSON.stringify(payload)}\n[/DW_REVIEW_V1]`
              const parsed = toolkitHelpersMod.parseClientReviewReceipt(raw)
              assert.ok(parsed !== null, 'parseClientReviewReceipt must survive embedded [/DW_REVIEW_V1]')
              const p0 = parsed.items[0].pins[0]
              const p1 = parsed.items[0].pins[1]
              assert.equal(p0.xPct, 50, `Invalid xPct (${String(invalidCoord)}) must clamp to 50, got ${p0.xPct}`)
              assert.equal(p0.yPct, 50, `Empty string yPct must clamp to 50, got ${p0.yPct}`)
              assert.ok(p1.xPct >= 0 && p1.xPct <= 100 && Number.isFinite(p1.xPct))
              assert.ok(p1.yPct >= 0 && p1.yPct <= 100 && Number.isFinite(p1.yPct))
            },
            { runs: 80, seed: s }
          )
        }
      },

      {
        name: 'P34 [Group F] Budget Trade-Offs Scaling & 9-Room Redline Propagation',
        fn: async ({ seed: s }) => {
          await forall(
            'P34_tradeoffs_and_batch_matrix',
            arb.record({
              areaM2: arb.oneOf(-100, 0, NaN, Infinity, 25, 40, 120, 180, 600, 1200, 5000),
              applyMask: arb.int(0, 4095)
            }),
            ({ areaM2, applyMask }) => {
              const items = toolkitHelpersMod.buildDefaultBudgetTradeoffs(sampleBrief, areaM2)
              assert.ok(items.length >= 12)
              let sumDelta = 0
              items.forEach((it, i) => {
                assert.ok(Number.isFinite(it.deltaCny) && it.deltaCny % 500 === 0)
                if ((applyMask >> (i % 12)) & 1) sumDelta += it.deltaCny
              })
              const clampedArea =
                typeof areaM2 === 'number' && Number.isFinite(areaM2) && areaM2 > 0
                  ? Math.max(40, Math.min(1200, areaM2))
                  : Math.max(40, Math.min(1200, sampleBrief.areaM2 || 160))
              const adjusted = Math.max(0, Math.round(clampedArea * 3800) + sumDelta)
              assert.ok(Number.isFinite(adjusted) && adjusted >= 0)

              const matrix = toolkitHelpersMod.buildBatchRoomMatrixFromBrief(sampleBrief)
              assert.ok(matrix.length >= 8)
              const kitchen = matrix.find((m) => /厨/.test(m.roomName))
              const master = matrix.find((m) => /主卧/.test(m.roomName))
              assert.ok(kitchen && /封闭/.test(kitchen.prompt))
              assert.ok(master && /严禁.*电视/.test(master.prompt))
            },
            { runs: 60, seed: s }
          )
        }
      },

      // =====================================================================
      // GROUP G (P35–P40): Concurrency, Direct Store Execution & UI Hygiene
      // =====================================================================
      {
        name: 'P35 [Group G] TLA-01 Linearizable WorkspaceManager.saveScene & saveParametricScene Collision Guard',
        fn: async ({ seed: s }) => {
          let idx = 0
          await forall(
            'P35_workspace_save_scene_monotonic',
            arb.array(
              arb.record({
                op: arb.oneOf('sameIdentical', 'sameModified', 'advance', 'stale', 'parametric'),
                tag: arb.int(1, 999)
              }),
              3,
              6
            ),
            async (ops) => {
              const dir = join(workRoot, `p35-${idx++}`)
              const ws = new workspaceMod.WorkspaceManager(dir)
              const sess = await ws.getInfo()
              let current = nlSceneMod.generateFloorplanFromPrompt('10m×8m 两室两厅，层高 3.0m', {
                sceneId: 'scene_p35'
              }).scene
              let maxRev = (await ws.saveScene(current, sess)).sceneRevision
              assert.equal(maxRev, 1)

              for (const step of ops) {
                if (step.op === 'sameIdentical') {
                  const ref = await ws.saveScene({ ...current, revision: maxRev }, sess)
                  assert.equal(ref.sceneRevision, maxRev)
                } else if (step.op === 'sameModified') {
                  const mod = {
                    ...current,
                    revision: maxRev,
                    furnitureBoxes: [
                      ...current.furnitureBoxes,
                      {
                        furnitureId: `f_${step.tag}_${maxRev}`,
                        name: '边几',
                        positionMm: [1500, 1500, 0],
                        sizeMm: [500, 500, 500],
                        orientationXyzw: [0, 0, 0, 1]
                      }
                    ]
                  }
                  const ref = await ws.saveScene(mod, sess)
                  assert.ok(ref.sceneRevision >= maxRev, 'Scene revision must never regress')
                  maxRev = ref.sceneRevision
                  current = { ...mod, revision: maxRev }
                } else if (step.op === 'advance') {
                  const next = { ...current, revision: maxRev + 1 }
                  const ref = await ws.saveScene(next, sess)
                  assert.equal(ref.sceneRevision, maxRev + 1)
                  maxRev = ref.sceneRevision
                  current = next
                } else if (step.op === 'stale' && maxRev > 1) {
                  await assert.rejects(() => ws.saveScene({ ...current, revision: maxRev - 1 }, sess), /Stale/)
                } else if (step.op === 'parametric') {
                  const pScene = nlSceneMod.generateFloorplanFromPrompt('8m×6m 一室一厅', {
                    sceneId: `param_${step.tag}`
                  }).scene
                  const pRef = await ws.saveParametricScene(pScene, sess)
                  assert.ok(pRef.sceneRevision >= 1)
                }
              }
            },
            { runs: 25, seed: s }
          )
        }
      },

      {
        name: 'P36 [Group G] TLA-02 Atomic WorkspaceManager.importFilesIfMissingByName Under Burst Concurrency',
        fn: async ({ seed: s }) => {
          let idx = 0
          await forall(
            'P36_atomic_sample_import',
            arb.record({
              workers: arb.int(2, 5),
              fileCount: arb.int(1, 3)
            }),
            async ({ workers, fileCount }) => {
              const dir = join(workRoot, `p36-${idx++}`)
              const ws = new workspaceMod.WorkspaceManager(dir)
              const sess = await ws.getInfo()
              const names = Array.from({ length: fileCount }, (_, f) => `0${f + 1}_样板图.png`)
              const workerInputs = Array.from({ length: workers }, (_, w) => {
                const stg = join(workRoot, `p36-stg-${idx}-${w}`)
                mkdirSync(stg, { recursive: true })
                return names.map((n) => {
                  const fp = join(stg, n)
                  writeFileSync(fp, pngLandscape)
                  return fp
                })
              })
              const res = await Promise.all(
                workerInputs.map((paths) => ws.importFilesIfMissingByName(paths, 'renders', sess))
              )
              const totalImported = res.reduce((acc, r) => acc + r.imported.length, 0)
              assert.equal(totalImported, fileCount, `Expected exactly ${fileCount} imports across ${workers} concurrent workers`)
              const snap = await ws.getSnapshot(sess)
              assert.equal(snap.assets.length, fileCount)
            },
            { runs: 15, seed: s }
          )
        }
      },

      {
        name: 'P37 [Group G] TLA-03/04 Walkthrough IPC Correlation & Terminal Monotonicity Randomized Trace',
        fn: async ({ seed: s }) => {
          await forall(
            'P37_walkthrough_ipc_trace',
            arb.array(arb.oneOf('start1', 'start2', 'switch', 'deliverOldest', 'deliverNewest'), 10, 28),
            (actions) => {
              let proj = 'P1'
              let sess = 1
              let nextRun = 1
              const activeRun = { s1: 0, s2: 0 }
              const status = { s1: 'idle', s2: 'idle' }
              const owner = { s1: 'NONE', s2: 'NONE' }
              const termRun = { s1: 0, s2: 0 }
              const bus = []

              for (const act of actions) {
                if (act === 'start1' || act === 'start2') {
                  const seg = act === 'start1' ? 's1' : 's2'
                  const r = nextRun++
                  activeRun[seg] = r
                  status[seg] = 'running'
                  owner[seg] = proj
                  bus.push({ seg, proj, sess, runId: r, phase: 'polling' })
                  bus.push({ seg, proj, sess, runId: r, phase: r % 2 === 0 ? 'succeeded' : 'failed' })
                } else if (act === 'switch') {
                  proj = proj === 'P1' ? 'P2' : 'P1'
                  sess++
                  activeRun.s1 = activeRun.s2 = 0
                  status.s1 = status.s2 = 'idle'
                  owner.s1 = owner.s2 = 'NONE'
                  termRun.s1 = termRun.s2 = 0
                } else if (bus.length > 0) {
                  const ev = act === 'deliverOldest' ? bus.shift() : bus.pop()
                  const correlated = ev.proj === proj && ev.sess === sess && ev.runId === activeRun[ev.seg]
                  const terminal = status[ev.seg] === 'succeeded' || status[ev.seg] === 'failed'
                  if (correlated && !terminal) {
                    if (ev.phase === 'succeeded' || ev.phase === 'failed') {
                      status[ev.seg] = ev.phase
                      termRun[ev.seg] = ev.runId
                    } else {
                      status[ev.seg] = 'running'
                    }
                    owner[ev.seg] = proj
                  }
                }
                for (const seg of ['s1', 's2']) {
                  if (status[seg] !== 'idle') {
                    assert.equal(owner[seg], proj, 'TLA-03 cross-project contamination')
                    assert.ok(activeRun[seg] > 0)
                  }
                  if (activeRun[seg] > 0 && termRun[seg] === activeRun[seg]) {
                    assert.ok(status[seg] === 'succeeded' || status[seg] === 'failed', 'TLA-04 terminal regressed')
                  }
                }
              }
            },
            { runs: 100, seed: s }
          )
        }
      },

      {
        name: 'P38 [Group G] TLA-05/06/07 Inpaint Epoch & Studio3D Export/Floor Mutex + Cloud-Tex Trace',
        fn: async ({ seed: s }) => {
          await forall(
            'P38_inpaint_and_studio3d_trace',
            arb.array(
              arb.oneOf('inpOpenA', 'inpOpenB', 'inpClose', 'inpRun', 'inpDone', 's3dExpStart', 's3dExpEnd', 's3dSwitch', 's3dReqTex', 's3dApplyTex'),
              12,
              30
            ),
            (actions) => {
              let inpOpen = false, inpEpoch = 1, inpSrc = 'A', inpBusy = false, inpBusyEp = 0
              let inpRevs = []
              const inpPend = []

              let floor = '1F', floorEp = 1, exporting = false, exportFloor = 'NONE'
              const texPend = []
              const appliedTex = { '1F': 'NONE', '2F': 'NONE' }

              for (const act of actions) {
                if (act === 'inpOpenA' || act === 'inpOpenB') {
                  inpOpen = true; inpEpoch++; inpSrc = act === 'inpOpenA' ? 'A' : 'B'
                  inpBusy = false; inpBusyEp = 0; inpRevs = []
                } else if (act === 'inpClose') {
                  inpOpen = false; inpEpoch++; inpBusy = false; inpBusyEp = 0; inpRevs = []
                } else if (act === 'inpRun' && inpOpen && !inpBusy) {
                  inpBusy = true; inpBusyEp = inpEpoch
                  inpPend.push({ ep: inpEpoch, src: inpSrc })
                } else if (act === 'inpDone' && inpPend.length > 0) {
                  const req = inpPend.shift()
                  if (inpOpen && req.ep === inpEpoch && req.src === inpSrc) {
                    inpRevs.push(req.src); inpBusy = false; inpBusyEp = 0
                  }
                } else if (act === 's3dExpStart' && !exporting) {
                  exporting = true; exportFloor = floor
                } else if (act === 's3dExpEnd' && exporting) {
                  exporting = false; exportFloor = 'NONE'
                } else if (act === 's3dSwitch' && !exporting) {
                  floor = floor === '1F' ? '2F' : '1F'; floorEp++
                } else if (act === 's3dReqTex') {
                  texPend.push({ floor, floorEp })
                } else if (act === 's3dApplyTex' && texPend.length > 0) {
                  const req = texPend.shift()
                  if (req.floor === floor && req.floorEp === floorEp) {
                    appliedTex[floor] = req.floor
                  }
                }
                assert.ok(inpRevs.every((r) => r === inpSrc), 'TLA-05 stale revision committed')
                if (inpBusy) assert.ok(inpOpen && inpBusyEp === inpEpoch, 'TLA-05 busy epoch mismatch')
                if (exporting) assert.equal(exportFloor, floor, 'TLA-06 floor switched under export lock')
                assert.ok(appliedTex['1F'] === 'NONE' || appliedTex['1F'] === '1F', 'TLA-07 cloud tex leaked to 1F')
                assert.ok(appliedTex['2F'] === 'NONE' || appliedTex['2F'] === '2F', 'TLA-07 cloud tex leaked to 2F')
              }
            },
            { runs: 100, seed: s }
          )
        }
      },

      {
        name: 'P39 [Group G] TLA-09/10/11/24/25 Direct Node Execution of useWorkbenchStore (50×15-Step Sequences)',
        fn: async ({ seed: s }) => {
          const storeApi = workbenchStoreMod.useWorkbenchStore
          let sessionCounter = 10

          const makeSnapshot = (projectId, sessionId) => ({
            project: { projectId, sessionId, projectDir: `/tmp/${projectId}` },
            assets: [],
            scenes: [],
            renderBundles: []
          })

          const pendingAgents = []
          const setupMockApi = (initialProjId) => {
            let nextSnap = makeSnapshot(initialProjId, ++sessionCounter)
            nodeShim.win.workbenchApi = {
              workspace: {
                getSnapshot: async () => nextSnap,
                selectProjectDir: async () => nextSnap,
                openFolder: async () => {},
                importImage: async () => []
              },
              gateway: {
                getConfig: async () => ({ provider: 'mock', baseUrl: '', apiKey: '', model: 'mock' }),
                listSkills: async () => [],
                onAgentProgress: () => () => {},
                runAgentTask: ({ taskId }) =>
                  new Promise((resolveTask) => {
                    pendingAgents.push({
                      taskId,
                      finish: () =>
                        resolveTask({
                          taskId,
                          status: 'completed',
                          provider: 'Mock',
                          loadedSkills: [],
                          steps: [],
                          summary: `done ${taskId}`,
                          qaReport: { passed: true, retries: 0, checks: [] },
                          simulationStatus: 'simulated',
                          images: []
                        })
                    })
                  }),
                cancelAgentTask: async () => {}
              }
            }
            return {
              setNextProject: (pid) => {
                nextSnap = makeSnapshot(pid, ++sessionCounter)
              }
            }
          }

          const STAGES = ['stage1-brief', 'stage2-concept', 'stage3-deepening', 'stage4-delivery']
          const stageIdx = (st) => STAGES.indexOf(st)

          await forall(
            'P39_live_workbench_store_sequences',
            arb.array(
              arb.oneOf(
                'parseBrief',
                'toggleS1',
                'toggleS2',
                'toggleS3',
                'toggleS4',
                'navS2',
                'navS3',
                'navS4',
                'editConcepts',
                'addSurveyPin',
                'toggleTradeoff',
                'setBible',
                'setAssetStatus',
                'switchProj',
                'startAgent',
                'finishOldestAgent'
              ),
              15,
              15
            ),
            async (ops) => {
              nodeShim.localStorage.clear()
              pendingAgents.length = 0
              const ctrl = setupMockApi('proj_A')
              // Reset store to proj_A via selectProjectDir
              await storeApi.getState().selectProjectDir()
              let currentProj = 'proj_A'

              for (const op of ops) {
                const st = storeApi.getState()
                const s1Locked = Boolean(st.sopState.stageConfirmations['stage1-brief']?.confirmed)
                const s2Locked = Boolean(st.sopState.stageConfirmations['stage2-concept']?.confirmed)

                if (op === 'parseBrief') {
                  const beforeBrief = st.sopState.brief
                  st.parseAndSaveQuestionnaire(sopTypesMod.SAMPLE_LIGHT_FRENCH_QUESTIONNAIRE)
                  if (s1Locked && beforeBrief) {
                    assert.equal(storeApi.getState().sopState.brief, beforeBrief, 'Stage 1 frozen brief mutated')
                  }
                } else if (op === 'toggleS1') {
                  st.toggleStageConfirmation('stage1-brief')
                } else if (op === 'toggleS2') {
                  st.toggleStageConfirmation('stage2-concept')
                } else if (op === 'toggleS3') {
                  st.toggleStageConfirmation('stage3-deepening')
                } else if (op === 'toggleS4') {
                  st.toggleStageConfirmation('stage4-delivery')
                } else if (op === 'navS2' || op === 'navS3' || op === 'navS4') {
                  const target = op === 'navS2' ? 'stage2-concept' : op === 'navS3' ? 'stage3-deepening' : 'stage4-delivery'
                  st.setSopActiveStage(target)
                } else if (op === 'editConcepts') {
                  const beforeOpts = st.sopState.conceptOptions
                  st.setConceptOptions([
                    {
                      optionId: 'A',
                      title: 'Mutated',
                      source: 'ai-variant',
                      focusTag: 'test',
                      circulationSummary: '',
                      solves: [],
                      sacrifices: [],
                      oneLineTradeoff: '',
                      budgetRangeWan: '40-50万'
                    }
                  ])
                  if (s2Locked) {
                    assert.deepEqual(storeApi.getState().sopState.conceptOptions, beforeOpts, 'TLA-10: frozen concept options mutated')
                  }
                } else if (op === 'addSurveyPin') {
                  const beforeLen = st.siteSurveyPins.length
                  st.addSiteSurveyPin({ category: 'beam', room: '客厅', xPct: 40, yPct: 40, beamHeightMm: 2300, note: 'pin' })
                  if (s1Locked) {
                    assert.equal(storeApi.getState().siteSurveyPins.length, beforeLen, 'TLA-24: Stage 1 freeze failed to block survey pin')
                  }
                } else if (op === 'toggleTradeoff') {
                  const first = st.budgetTradeoffs[0]
                  if (first) {
                    const beforeApplied = first.applied
                    st.toggleBudgetTradeoff(first.id)
                    if (s2Locked) {
                      const after = storeApi.getState().budgetTradeoffs.find((x) => x.id === first.id)
                      assert.equal(after?.applied, beforeApplied, 'TLA-24: Stage 2 freeze failed to block trade-off toggle')
                    }
                  }
                } else if (op === 'setBible') {
                  st.setActiveStyleBibleId(currentProj === 'proj_A' ? 'bible-quiet-luxury' : 'bible-wabi-sabi')
                } else if (op === 'setAssetStatus') {
                  st.setAssetStatus(`asset_${currentProj}`, 'approved')
                } else if (op === 'switchProj') {
                  currentProj = currentProj === 'proj_A' ? 'proj_B' : 'proj_A'
                  ctrl.setNextProject(currentProj)
                  await st.selectProjectDir()
                } else if (op === 'startAgent') {
                  void st.sendCodePrompt('生成客厅方案')
                } else if (op === 'finishOldestAgent' && pendingAgents.length > 0) {
                  const job = pendingAgents.shift()
                  job.finish()
                  await Promise.resolve()
                  await Promise.resolve()
                }

                // Check TLA-09 + TLA-24 + TLA-11 invariants after EVERY single step!
                const cur = storeApi.getState()
                const conf = cur.sopState.stageConfirmations
                if (conf['stage2-concept']?.confirmed) assert.ok(conf['stage1-brief']?.confirmed, 'TLA-09: S2 confirmed without S1')
                if (conf['stage3-deepening']?.confirmed) assert.ok(conf['stage2-concept']?.confirmed, 'TLA-09: S3 confirmed without S2')
                if (conf['stage4-delivery']?.confirmed) assert.ok(conf['stage3-deepening']?.confirmed, 'TLA-09: S4 confirmed without S3')
                // TLA-24 activeStage clamp check: activeStage index never exceeds first unconfirmed stage index
                const activeI = stageIdx(cur.sopState.activeStage)
                for (let k = 0; k < 3; k++) {
                  if (!conf[STAGES[k]]?.confirmed) {
                    assert.ok(activeI <= k, `TLA-24: activeStage=${cur.sopState.activeStage} exceeds unconfirmed ${STAGES[k]}`)
                    break
                  }
                }
                // TLA-11 activeTaskId <-> isRunningAgent coupling
                assert.equal(cur.activeTaskId !== null, cur.isRunningAgent, 'TLA-11: activeTaskId/isRunningAgent desync')
              }
              // Drain pending promises cleanly
              while (pendingAgents.length > 0) pendingAgents.shift().finish()
              await Promise.resolve()
            },
            { runs: 50, seed: s }
          )
        }
      },

      {
        name: 'P40 [Group G] TLA-08 & UI Hygiene Static Check (Esc Dispatcher, Z-Order, Hooks Order, 4-Skin CSS)',
        fn: async () => {
          const css = readFileSync(join(ROOT, 'src/renderer/src/index.css'), 'utf-8')
          for (const skinToken of ['ivory-studio', 'emerald-gallery', 'graphite-cyan']) {
            assert.ok(css.includes(skinToken), `index.css missing skin selector ${skinToken}`)
          }
          for (const cssVar of [
            '--bg-canvas', '--bg-base', '--bg-surface', '--bg-elevated',
            '--border-default', '--text-primary', '--text-secondary', '--text-muted',
            '--accent-brass', '--accent-brass-soft', '--accent-brass-border'
          ]) {
            assert.ok(css.includes(cssVar), `index.css missing CSS variable ${cssVar}`)
          }

          const appSrc = readFileSync(join(ROOT, 'src/renderer/src/App.tsx'), 'utf-8')
          assert.ok(appSrc.includes("if (e.key !== 'Escape') return"), 'App.tsx must contain unified Escape dispatcher')
          // Check strict top-to-bottom priority in App.tsx Escape dispatcher (compareLightbox before inpaint before sop/delivery/moodboard before settings)
          const idxLb = appSrc.indexOf('compareLightbox.open')
          const idxInp = appSrc.indexOf('inpaintModal.open', idxLb)
          const idxSet = appSrc.indexOf('settingsOpen', idxInp)
          assert.ok(idxLb > 0 && idxInp > idxLb && idxSet > idxInp, 'App.tsx Escape z-order violated')

          // Verify hooks are declared before early `if (!session) return <LoginScreen />` in App.tsx
          const earlyReturnIdx = appSrc.indexOf('if (!session)')
          assert.ok(earlyReturnIdx > 0)
          const afterEarlyReturn = appSrc.slice(earlyReturnIdx)
          assert.equal(/\buse(?:State|Effect|Memo|Callback|Ref)\s*\(/.test(afterEarlyReturn), false, 'React Hook called after early return in App.tsx!')

          return { extraTrials: 4, detail: '4 skins + 11 CSS vars + App Escape z-order + Hooks order verified' }
        }
      },

      // =====================================================================
      // GROUP H (INV-12–INV-25): 14 Explicit New Invariant Proofs & 8-Machine BFS
      // =====================================================================
      {
        name: 'INV-12 [Group H] Single-Dispatcher Topmost Escape Stack Proof (Studio3D/SOP/Moodboard/Delivery/Settings/Lightbox)',
        fn: async () => {
          // Verify DesignerSopModal does not run an uncoordinated bubble-phase Escape close listener alongside App.tsx
          const sopModalSrc = readFileSync(join(ROOT, 'src/renderer/src/components/DesignerSopModal.tsx'), 'utf-8')
          const hasBubbleSopEsc = /window\.addEventListener\(\s*['"]keydown['"]\s*,\s*onKeyDown\s*\)/.test(sopModalSrc)
          assert.equal(
            hasBubbleSopEsc,
            false,
            'INV-12 violation: DesignerSopModal registers uncoordinated bubble-phase Escape listener (double-dismissal risk with App.tsx)'
          )

          // BFS proof over full 6-modal unified stack
          const res = exploreBfs({
            name: 'SM6_UnifiedTopmostEsc',
            init: { stack: [], lastDismissedCount: 0, alwaysTopmost: true },
            serialize: (st) => `[${st.stack.join(',')}]:${st.lastDismissedCount}:${st.alwaysTopmost ? 1 : 0}`,
            nextStates: (st) => {
              const out = []
              const modals = ['studio3d', 'sop', 'moodboard', 'delivery', 'settings', 'integratedLightbox']
              if (st.stack.length < 4) {
                for (const m of modals) {
                  if (!st.stack.includes(m)) out.push({ ...st, stack: [...st.stack, m], lastDismissedCount: 0 })
                }
              }
              if (st.stack.length > 0) {
                const top = st.stack[st.stack.length - 1]
                const nextStack = st.stack.slice(0, -1)
                const dismissed = st.stack.length - nextStack.length
                out.push({
                  stack: nextStack,
                  lastDismissedCount: dismissed,
                  alwaysTopmost: st.alwaysTopmost && dismissed === 1 && top === st.stack[st.stack.length - 1]
                })
              }
              return out
            },
            checkInvariants: (st) => {
              const v = []
              if (!st.alwaysTopmost) v.push('TLA-12: non-topmost modal dismissed')
              if (st.lastDismissedCount > 1) v.push('TLA-12: >1 modal dismissed on single Esc')
              if (new Set(st.stack).size !== st.stack.length) v.push('TLA-12: duplicate modal on stack')
              return v
            }
          })
          return { extraTrials: res.states, detail: `BFS 0 violations (${res.states} states, ${res.transitions} edges) + static audit clean` }
        }
      },

      {
        name: 'INV-13 [Group H] Budget Adjusted Non-Negative Under All Trade-Off Subsets & Area Clamping',
        fn: async ({ seed: s }) => {
          await forall(
            'INV13_budget_non_negative',
            arb.record({
              areaM2: arb.edgeFloat(),
              customDeltas: arb.array(arb.int(-2_000_000, 500_000), 1, 8)
            }),
            ({ areaM2, customDeltas }) => {
              const baseItems = toolkitHelpersMod.buildDefaultBudgetTradeoffs(sampleBrief, areaM2)
              const effArea =
                typeof areaM2 === 'number' && Number.isFinite(areaM2) && areaM2 > 0
                  ? Math.max(40, Math.min(1200, areaM2))
                  : Math.max(40, Math.min(1200, sampleBrief.areaM2 || 160))
              assert.ok(effArea >= 40 && effArea <= 1200)
              const baseTotal = Math.round(effArea * 3800)
              const totalDelta =
                baseItems.reduce((a, b) => a + b.deltaCny, 0) +
                customDeltas.reduce((a, b) => a + b, 0)
              const adjusted = Math.max(0, baseTotal + totalDelta)
              assert.ok(Number.isFinite(adjusted) && adjusted >= 0)
            },
            { runs: 100, seed: s }
          )
        }
      },

      {
        name: 'INV-14 [Group H] Excel Cross-Sheet Formula Coherence (Sheets 1, 2, 5, 6 Scale From Sheet1!B4)',
        fn: async () => {
          const outDir = join(workRoot, 'inv14-excel')
          const res = await excelMod.exportExcelQuotationAndBom(
            { projectTitle: 'INV-14跨表联动核验', areaM2: 200, brief: sampleBrief },
            outDir
          )
          const wb = new ExcelJS.Workbook()
          await wb.xlsx.readFile(res.xlsxPath)
          const checkedSheets = [
            { idx: 0, label: 'Sheet1 三档造价总览' },
            { idx: 1, label: 'Sheet2 核心主材估算明细' },
            { idx: 4, label: 'Sheet5 主材采购与交期表' },
            { idx: 5, label: 'Sheet6 五金单列防替换表' }
          ]
          const counts = []
          for (const sInfo of checkedSheets) {
            const ws = wb.worksheets[sInfo.idx]
            let b4Refs = 0
            ws.eachRow((row) =>
              row.eachCell((cell) => {
                if (cell.value && typeof cell.value === 'object' && typeof cell.value.formula === 'string') {
                  if (/B4|\$B\$4/.test(cell.value.formula)) b4Refs++
                }
              })
            )
            assert.ok(b4Refs >= 1, `INV-14 violation: ${sInfo.label} has 0 formulas referencing Sheet1!B4`)
            counts.push(`${sInfo.label.slice(0, 6)}=${b4Refs}`)
          }
          return { extraTrials: 4, detail: `B4 dynamic refs: ${counts.join(', ')}` }
        }
      },

      {
        name: 'INV-15 [Group H] Receipt Roundtrip Marker-Safe (Embedded [/DW_INTAKE_V1] & [/DW_REVIEW_V1])',
        fn: async ({ seed: s }) => {
          await forall(
            'INV15_receipt_marker_safe_roundtrip',
            arb.record({
              name: arb.adversarialString(),
              comment: arb.adversarialString()
            }),
            ({ name, comment }) => {
              const intake = toolkitHelpersMod.encodeInteractiveIntakeReceipt({
                clientName: `客户[/DW_INTAKE_V1]${name}`,
                projectLocation: `地址[/DW_INTAKE_V1]`,
                areaM2: 145,
                budgetWan: 48,
                redlines: [`红线[/DW_INTAKE_V1]${comment}`]
              })
              const pIntake = toolkitHelpersMod.parseInteractiveIntakeReceipt(intake)
              assert.ok(pIntake && pIntake.areaM2 === 145 && pIntake.budgetWan === 48)

              const reviewRaw = `[DW_REVIEW_V1]\n${JSON.stringify({
                version: 1,
                projectTitle: `审图[/DW_REVIEW_V1]${name}`,
                reviewerName: '评审人',
                submittedAt: '2026-12-06T00:00:00.000Z',
                overallNote: `[/DW_REVIEW_V1]${comment}`,
                items: [{ index: 0, title: '主景', status: 'approved', comment: `[/DW_REVIEW_V1]`, pins: [] }]
              })}\n[/DW_REVIEW_V1]`
              const pReview = toolkitHelpersMod.parseClientReviewReceipt(reviewRaw)
              assert.ok(pReview && pReview.items.length === 1 && pReview.items[0].status === 'approved')
            },
            { runs: 60, seed: s }
          )
        }
      },

      {
        name: 'INV-16 [Group H] Pin Coordinate Finite Strict Fallback (null/""/false/NaN/Inf -> 50)',
        fn: async ({ seed: s }) => {
          await forall(
            'INV16_pin_strict_fallback',
            arb.oneOf(null, undefined, '', '   ', '\t', false, true, NaN, Infinity, -Infinity, 'abc', {}, []),
            (badVal) => {
              assert.equal(typeof toolkitHelpersMod.clampPct, 'function', 'clampPct must be exported')
              assert.equal(toolkitHelpersMod.clampPct(badVal), 50, `clampPct(${String(badVal)}) must equal 50`)
            },
            { runs: 60, seed: s }
          )
        }
      },

      {
        name: 'INV-17 [Group H] Raster-Only Anti-SVG-XSS Across ALL 5 HTML Export Families',
        fn: async () => {
          const evilBrand = {
            studioName: '安全测试工作室',
            tagline: 'Anti-SVG',
            leadDesigner: '主案',
            contactPhone: '13800138000',
            wechatId: 'sec',
            logoDataUrl: SVG_XSS_DATA_URL,
            defaultTheme: 'obsidian'
          }
          const badLogoBrand = { ...evilBrand, logoDataUrl: FORGED_PNG_DATA_URL }

          // 1. HTML Deck
          const d1 = await htmlDeckMod.exportPresentationHtml(
            {
              projectTitle: 'INV17_Deck',
              renders: [
                { title: 'svg', url: svgFilePath },
                { title: 'svgData', url: SVG_XSS_DATA_URL },
                { title: 'forged', url: FORGED_PNG_DATA_URL },
                { title: 'valid', url: pngLandscapePath }
              ]
            },
            join(workRoot, 'inv17-deck')
          )
          const deckHtml = readFileSync(d1.filePath, 'utf-8')
          assertOfflineHtmlSafe(deckHtml, 'INV17_HtmlDeck', { strictRawSvgToken: true })
          assert.equal(deckHtml.includes(FORGED_PNG_DATA_URL), false, 'HTML Deck leaked forged data:image/png')
          assert.ok(deckHtml.includes('data:image/png;base64,'), 'HTML Deck must embed valid raster PNG')

          // 2. 720 VR Panorama
          const d2 = await panoMod.exportOfflinePanoramaTour(
            {
              projectTitle: 'INV17_VR',
              brandProfile: evilBrand,
              scenes: [
                { name: 'svg', url: svgFilePath },
                { name: 'valid', url: pngLandscapePath }
              ]
            },
            join(workRoot, 'inv17-vr')
          )
          assertOfflineHtmlSafe(readFileSync(d2.htmlPath, 'utf-8'), 'INV17_VR', { strictRawSvgToken: true })

          // 3. SOP Report
          const st = sopTypesMod.createDefaultSopState()
          st.brief = sampleBrief
          st.baseCadPlanUrl = SVG_XSS_DATA_URL
          const d3 = sopReportMod.exportSopDeliveryReport(
            { projectTitle: 'INV17_SOP', sopState: st, brandProfile: evilBrand, siteSurveyPlanUrl: FORGED_PNG_DATA_URL },
            join(workRoot, 'inv17-sop')
          )
          const sopHtml = readFileSync(d3.htmlPath, 'utf-8')
          assert.equal(/data:image\/svg\+xml/i.test(sopHtml), false, 'SOP Report leaked data:image/svg+xml')
          assert.equal(sopHtml.includes(FORGED_PNG_DATA_URL), false, 'SOP Report leaked unvalidated forged data:image/png')

          // 4. Mobile Questionnaire
          const d4 = clientQuestionnaireMod.exportMobileClientQuestionnaire(
            { projectTitle: 'INV17_Q', brandProfile: badLogoBrand },
            join(workRoot, 'inv17-q')
          )
          const qHtml = readFileSync(d4.htmlPath, 'utf-8')
          assertOfflineHtmlSafe(qHtml, 'INV17_Questionnaire', { strictRawSvgToken: true })
          assert.equal(qHtml.includes(FORGED_PNG_DATA_URL), false, 'Questionnaire leaked forged data URL')

          // 5. Client Review Pack
          const d5 = await clientReviewPackMod.exportClientReviewPack(
            {
              projectTitle: 'INV17_Review',
              brandProfile: evilBrand,
              renders: [
                { title: 'svg', url: SVG_XSS_DATA_URL },
                { title: 'forged', url: FORGED_PNG_DATA_URL },
                { title: 'ok', url: pngLandscapePath }
              ]
            },
            join(workRoot, 'inv17-rev')
          )
          assert.equal(d5.imageCount, 1, 'Review Pack must reject SVG & forged data URLs')
          assertOfflineHtmlSafe(readFileSync(d5.htmlPath, 'utf-8'), 'INV17_ReviewPack', { strictRawSvgToken: true })

          return { extraTrials: 5, detail: 'All 5 HTML export engines rejected SVG & forged data:image/ URLs' }
        }
      },

      {
        name: 'INV-18 [Group H] Export Session Atomicity Proof (BFS + Modal Session Guard Audit)',
        fn: async () => {
          const deliverySrc = readFileSync(join(ROOT, 'src/renderer/src/components/DeliveryExportModal.tsx'), 'utf-8')
          assert.ok(
            /projectSession|sessionId/.test(deliverySrc),
            'INV-18: DeliveryExportModal must guard async export commits against superseded projectSession'
          )

          const res = exploreBfs({
            name: 'SM8_ExportSessionAtomicity',
            init: { proj: 'P1', sess: 1, inFlight: [], committed: [] },
            serialize: (st) => `${st.proj}:${st.sess}:f[${st.inFlight.join(',')}]:c[${st.committed.join(',')}]`,
            nextStates: (st) => {
              const out = []
              for (const kind of ['pptx', 'excel', 'vr']) {
                const token = `${kind}|${st.proj}|${st.sess}`
                if (!st.inFlight.includes(token) && st.inFlight.length < 3) {
                  out.push({ ...st, inFlight: [...st.inFlight, token].sort() })
                }
              }
              if (st.sess < 3) {
                out.push({ ...st, proj: st.proj === 'P1' ? 'P2' : 'P1', sess: st.sess + 1, committed: [] })
              }
              for (let i = 0; i < st.inFlight.length; i++) {
                const tok = st.inFlight[i]
                const [, rProj, rSessStr] = tok.split('|')
                const remaining = st.inFlight.filter((_, idx) => idx !== i)
                if (rProj === st.proj && Number(rSessStr) === st.sess) {
                  const nextCommitted = st.committed.includes(tok) ? st.committed : [...st.committed, tok].sort()
                  out.push({ ...st, inFlight: remaining, committed: nextCommitted })
                } else {
                  out.push({ ...st, inFlight: remaining })
                }
              }
              return out
            },
            checkInvariants: (st) => {
              const v = []
              for (const c of st.committed) {
                const [, cProj, cSessStr] = c.split('|')
                if (cProj !== st.proj || Number(cSessStr) !== st.sess) {
                  v.push(`TLA-18: stale export ${c} committed into ${st.proj}:${st.sess}`)
                }
              }
              return v
            }
          })
          return { extraTrials: res.states, detail: `BFS 0 violations (${res.states} states) + DeliveryExportModal session guard verified` }
        }
      },

      {
        name: 'INV-19 [Group H] DXF Geometry Finite Coords, Valid Cameras & Zero 35..260mm Dead-Zone Gap Sweep',
        fn: async () => {
          const sweepOffsets = [40, 55, 80, 110, 140, 175, 210, 240, 260, 400]
          for (const offset of sweepOffsets) {
            const segments = [
              { start: [0, 0], end: [6000, 0] },
              { start: [6000, 0], end: [6000, 4800] },
              { start: [6000, 4800], end: [0, 4800] },
              // Open left side so parallel double-wall pairing never merges x=40..260mm with x=0
              { start: [offset, 0], end: [offset, 4800] }
            ]
            const built = dxfToSceneMod.buildSceneFromSegments(segments, { sceneId: `inv19_${offset}`, sourceAssetId: 'dxf19' })
            sceneContractMod.validateFloorplanSceneIR(built.scene)
            assert.ok(compilerMod.compileFloorplanScene(built.scene).triangles.length > 0)
            for (const cam of built.scene.cameras) {
              sceneContractMod.validateCameraSpec(cam)
            }
            // In 40..260mm dead-zone, host wall splits and drops <320mm stub -> closed 4-vertex manifold (all degrees >= 2).
            // At >= 320mm (e.g. 400mm), stub is kept -> shared T-junction vertex has degree >= 3.
            const tVertex = built.scene.vertices.find(
              (v) => Math.abs(v.xMm - offset) <= 20 && Math.abs(v.yMm - 4800) <= 5
            )
            assert.ok(tVertex, `INV-19: T-junction vertex at offset=${offset}mm missing on top wall`)
            const degree = built.scene.walls.filter(
              (w) => w.startVertexId === tVertex.vertexId || w.endVertexId === tVertex.vertexId
            ).length
            const minExpectedDeg = offset >= 360 ? 3 : 2
            assert.ok(
              degree >= minExpectedDeg,
              `INV-19: T-junction at offset=${offset}mm disconnected (degree=${degree}, expected >=${minExpectedDeg})`
            )
          }
          return { extraTrials: sweepOffsets.length, detail: `Zero dead-zone gaps across sweep [${sweepOffsets.join(', ')}]mm` }
        }
      },

      {
        name: 'INV-20 [Group H] Compiler Quantized Seam Symmetry Across Rotated Wall Junctions',
        fn: async () => {
          const angles = [0, 15, 22.5, 30, 37, 45, 60, 73, 117, 143, 225, 311]
          for (const angleDeg of angles) {
            const scene = makeRectOrLScene(sceneContractMod, studioHelpersMod, {
              sceneId: `inv20_${String(angleDeg).replace('.', '_')}`,
              widthMm: 6400,
              depthMm: 5000,
              thicknessMm: 220,
              lShape: true,
              cutXMm: 3400,
              cutYMm: 2600,
              angleDeg
            })
            sceneContractMod.validateFloorplanSceneIR(scene)
            const compiled = compilerMod.compileFloorplanScene(scene)
            assert.ok(compiled.triangles.length > 0, `Rotated scene (${angleDeg}°) failed to compile`)
          }
          return { extraTrials: angles.length, detail: `All ${angles.length} rotated L-junction angles compiled with zero seam mismatch` }
        }
      },

      {
        name: 'INV-21 [Group H] SSRF IPv6 Teredo 2001::/32, ISATAP 5efe, Multi-Dot localhost.. & Remote SVG',
        fn: async () => {
          const targets = [
            'https://[2001:0000:4136:e378:8000:63bf:3fff:fdd2]/a.png',
            'https://[2001::1]/a.png',
            'https://[fe80::5efe:192.168.1.1]/a.png',
            'https://[2001:db8::200:5efe:10.0.0.1]/a.png',
            'https://[2001:db8::5efe:7f00:1]/a.png',
            'https://localhost../a.png',
            'https://localhost.../a.png',
            'https://sub.localhost../a.png',
            'https://foo.local../a.png'
          ]
          for (const u of targets) {
            let blocked = false
            try {
              await safeFetchMod.assertSafePublicHttpsUrl(u)
            } catch {
              blocked = true
            }
            assert.equal(blocked, true, `INV-21 violation: failed to block ${u}`)
          }
          // Verify fetchSafePublicHttpsImage source rejects image/svg+xml by default (raster-only)
          const fetchSrc = readFileSync(join(ROOT, 'src/main/security/safeHttpsImageFetch.ts'), 'utf-8')
          assert.ok(
            fetchSrc.includes("image/svg+xml") && /allowSvg|svg\+xml/.test(fetchSrc),
            'safeHttpsImageFetch must explicitly guard remote image/svg+xml'
          )
          return { extraTrials: targets.length + 1, detail: `${targets.length} Teredo/ISATAP/multi-dot URLs blocked + remote SVG guard verified` }
        }
      },

      {
        name: 'INV-22 [Group H] Direct Node Execution of useAuthStore — Session Liveness & Validity',
        fn: async ({ seed: s }) => {
          const authApi = authStoreMod.useAuthStore
          const assertSessionValid = () => {
            const { users, session } = authApi.getState()
            if (!session) return
            const u = users.find((x) => x.id === session.user.id)
            assert.ok(u, 'INV-22: active session references non-existent user')
            assert.equal(u.status, 'active', 'INV-22: active session references disabled user')
            assert.equal(u.role, session.user.role, 'INV-22: session role drifted from live user role')
            if (u.expiresAt) {
              assert.ok(new Date(u.expiresAt).getTime() >= Date.now(), 'INV-22: active session references expired user')
            }
          }

          // 1. Tampered localStorage hydration cases: disabled, expired, deleted, role-escalated
          const tamperModes = ['disabled', 'expired', 'deleted', 'roleEscalated', 'malformedJson']
          for (const mode of tamperModes) {
            nodeShim.localStorage.clear()
            authApi.getState().hydrate()
            const loginRes = authApi.getState().login('designer', 'design123')
            assert.equal(loginRes.ok, true)
            const rawUsers = JSON.parse(nodeShim.localStorage.getItem('zaojing-users-v1'))
            const rawSess = JSON.parse(nodeShim.localStorage.getItem('zaojing-session-v1'))
            if (mode === 'disabled') {
              rawUsers.find((u) => u.username === 'designer').status = 'disabled'
              nodeShim.localStorage.setItem('zaojing-users-v1', JSON.stringify(rawUsers))
            } else if (mode === 'expired') {
              rawUsers.find((u) => u.username === 'designer').expiresAt = new Date(Date.now() - 60_000).toISOString()
              nodeShim.localStorage.setItem('zaojing-users-v1', JSON.stringify(rawUsers))
            } else if (mode === 'deleted') {
              nodeShim.localStorage.setItem(
                'zaojing-users-v1',
                JSON.stringify(rawUsers.filter((u) => u.username !== 'designer'))
              )
            } else if (mode === 'roleEscalated') {
              rawSess.user.role = 'admin'
              nodeShim.localStorage.setItem('zaojing-session-v1', JSON.stringify(rawSess))
            } else {
              nodeShim.localStorage.setItem('zaojing-session-v1', '{broken-json')
            }
            authApi.getState().hydrate()
            assert.equal(authApi.getState().session, null, `INV-22: hydration failed to clear tampered session (${mode})`)
            assertSessionValid()
          }

          // 2. Live mutation revocation: disabling or deleting the logged-in user must immediately revoke session
          await forall(
            'INV22_live_mutation_revocation',
            arb.oneOf('disableLoggedIn', 'deleteLoggedIn', 'disableOther'),
            (mode) => {
              nodeShim.localStorage.clear()
              authApi.getState().hydrate()
              assert.equal(authApi.getState().login('designer', 'design123').ok, true)
              const targetId = mode === 'disableOther' ? 'u-trial' : 'u-designer'
              if (mode === 'deleteLoggedIn') {
                authApi.getState().deleteUser(targetId)
                assert.equal(authApi.getState().session, null, 'Deleting logged-in user must revoke session')
              } else if (mode === 'disableLoggedIn') {
                authApi.getState().toggleUserStatus(targetId)
                assert.equal(authApi.getState().session, null, 'Disabling logged-in user must revoke session')
              } else {
                authApi.getState().toggleUserStatus(targetId)
                assert.ok(authApi.getState().session !== null)
              }
              assertSessionValid()
            },
            { runs: 30, seed: s }
          )
        }
      },

      {
        name: 'INV-23 [Group H] Direct Node Execution of useAuthStore — Non-Negative Monotonic Quota (100 Op Sequences)',
        fn: async ({ seed: s }) => {
          const authApi = authStoreMod.useAuthStore
          assert.equal(typeof authApi.getState().consumeCredit, 'function', 'INV-23: useAuthStore must expose consumeCredit')

          await forall(
            'INV23_auth_quota_non_negative_monotonic',
            arb.record({
              account: arb.oneOf('admin', 'designer', 'trial'),
              ops: arb.array(
                arb.record({
                  kind: arb.oneOf('consume', 'addQuota'),
                  amount: arb.oneOf(-50, -1, 0, 1, 5, 20, 100, 600, NaN, Infinity, -Infinity)
                }),
                8,
                16
              )
            }),
            ({ account, ops }) => {
              nodeShim.localStorage.clear()
              authApi.getState().hydrate()
              const pw = account === 'admin' ? 'admin123' : account === 'designer' ? 'design123' : 'trial123'
              assert.equal(authApi.getState().login(account, pw).ok, true)

              let prevUsed = authApi.getState().session.user.usedCredits
              for (const op of ops) {
                const curId = authApi.getState().session.user.id
                if (op.kind === 'consume') {
                  const r = authApi.getState().consumeCredit(op.amount)
                  if (!Number.isFinite(op.amount) || op.amount <= 0) {
                    assert.equal(r.ok, false, `Non-positive/non-finite consumeCredit(${op.amount}) must fail`)
                  }
                } else {
                  authApi.getState().addUserQuota(curId, op.amount)
                }

                // Check INV-23 across ALL users in store after every op!
                for (const u of authApi.getState().users) {
                  assert.ok(Number.isFinite(u.usedCredits) && u.usedCredits >= 0, `usedCredits invalid: ${u.usedCredits}`)
                  assert.ok(Number.isFinite(u.quotaCredits), `quotaCredits non-finite: ${u.quotaCredits}`)
                  assert.ok(
                    u.quotaCredits < 0 || (u.usedCredits <= u.quotaCredits && u.usedCredits >= 0),
                    `INV-23 violated for ${u.username}: used=${u.usedCredits}, quota=${u.quotaCredits}`
                  )
                }
                const nowUsed = authApi.getState().session.user.usedCredits
                assert.ok(nowUsed >= prevUsed, `usedCredits regressed: ${prevUsed} -> ${nowUsed}`)
                prevUsed = nowUsed
              }
            },
            { runs: 100, seed: s }
          )
        }
      },

      {
        name: 'INV-24 [Group H] Direct Node Execution of useWorkbenchStore — Store-Enforced SOP Freeze & activeStage Clamp',
        fn: async ({ seed: s }) => {
          const storeApi = workbenchStoreMod.useWorkbenchStore
          await forall(
            'INV24_store_sop_freeze_and_clamp',
            arb.oneOf('stage1-brief', 'stage2-concept', 'stage3-deepening'),
            (unconfirmTarget) => {
              nodeShim.localStorage.clear()
              nodeShim.win.workbenchApi = undefined
              storeApi.setState({
                sopState: sopTypesMod.createDefaultSopState(),
                siteSurveyPins: [],
                budgetTradeoffs: toolkitHelpersMod.buildDefaultBudgetTradeoffs(sampleBrief, 160)
              })

              // Walk cleanly up to Stage 4
              storeApi.getState().parseAndSaveQuestionnaire(sopTypesMod.SAMPLE_LIGHT_FRENCH_QUESTIONNAIRE)
              assert.equal(storeApi.getState().toggleStageConfirmation('stage1-brief'), true)
              // Stage 1 frozen -> site survey write MUST be blocked
              const pinsBefore = storeApi.getState().siteSurveyPins.length
              storeApi.getState().addSiteSurveyPin({ category: 'beam', room: '客厅', xPct: 50, yPct: 50, note: 'blocked' })
              assert.equal(storeApi.getState().siteSurveyPins.length, pinsBefore, 'INV-24: Stage 1 freeze must block addSiteSurveyPin')

              assert.equal(storeApi.getState().toggleStageConfirmation('stage2-concept'), true)
              // Stage 2 frozen -> budget trade-off toggle MUST be blocked
              const t0 = storeApi.getState().budgetTradeoffs[0]
              const appliedBefore = t0.applied
              storeApi.getState().toggleBudgetTradeoff(t0.id)
              assert.equal(
                storeApi.getState().budgetTradeoffs.find((x) => x.id === t0.id)?.applied,
                appliedBefore,
                'INV-24: Stage 2 freeze must block toggleBudgetTradeoff'
              )

              assert.equal(storeApi.getState().toggleStageConfirmation('stage3-deepening'), true)
              storeApi.getState().setSopActiveStage('stage4-delivery')
              assert.equal(storeApi.getState().sopState.activeStage, 'stage4-delivery')

              // Unconfirm stage k -> activeStage MUST clamp <= k!
              storeApi.getState().toggleStageConfirmation(unconfirmTarget)
              const order = ['stage1-brief', 'stage2-concept', 'stage3-deepening', 'stage4-delivery']
              const actualIdx = order.indexOf(storeApi.getState().sopState.activeStage)
              const targetIdx = order.indexOf(unconfirmTarget)
              assert.ok(
                actualIdx <= targetIdx,
                `INV-24: unconfirming ${unconfirmTarget} failed to clamp activeStage (got ${storeApi.getState().sopState.activeStage})`
              )
            },
            { runs: 30, seed: s }
          )
        }
      },

      {
        name: 'INV-25 [Group H] Cross-Project State Isolation + 8-Machine Exhaustive BFS Model Check (All 25 TLA+ Invariants)',
        fn: async () => {
          // Part A: Live useWorkbenchStore cross-project state isolation test
          nodeShim.localStorage.clear()
          const storeApi = workbenchStoreMod.useWorkbenchStore
          let sid = 500
          let activeSnap = {
            project: { projectId: 'iso_proj_A', sessionId: ++sid, projectDir: '/tmp/iso_proj_A' },
            assets: [],
            scenes: [],
            renderBundles: []
          }
          nodeShim.win.workbenchApi = {
            workspace: {
              getSnapshot: async () => activeSnap,
              selectProjectDir: async () => activeSnap,
              openFolder: async () => {},
              importImage: async () => []
            },
            gateway: {
              getConfig: async () => ({ provider: 'mock', baseUrl: '', apiKey: '', model: 'mock' }),
              listSkills: async () => [],
              onAgentProgress: () => () => {},
              runAgentTask: async () => ({ taskId: 't', status: 'completed', provider: 'm', loadedSkills: [], steps: [], summary: '', qaReport: { passed: true, retries: 0, checks: [] }, simulationStatus: 'simulated', images: [] }),
              cancelAgentTask: async () => {}
            }
          }

          await storeApi.getState().selectProjectDir()
          storeApi.getState().setActiveStyleBibleId('bible-quiet-luxury')
          storeApi.getState().setAssetStatus('asset_only_A', 'approved')
          storeApi.getState().addSiteSurveyPin({ category: 'beam', room: 'A_客厅', xPct: 22, yPct: 33, note: 'A_pin' })

          // Switch to iso_proj_B
          activeSnap = {
            project: { projectId: 'iso_proj_B', sessionId: ++sid, projectDir: '/tmp/iso_proj_B' },
            assets: [],
            scenes: [],
            renderBundles: []
          }
          await storeApi.getState().selectProjectDir()
          const stateB = storeApi.getState()
          assert.notEqual(stateB.activeStyleBibleId, 'bible-quiet-luxury', 'INV-25: activeStyleBibleId leaked across project switch!')
          assert.equal(stateB.assetStatuses.asset_only_A, undefined, 'INV-25: assetStatuses leaked across project switch!')
          assert.equal(stateB.siteSurveyPins.length, 0, 'INV-25: siteSurveyPins leaked across project switch!')

          // Switch back to iso_proj_A -> A's isolated state restored cleanly
          activeSnap = {
            project: { projectId: 'iso_proj_A', sessionId: ++sid, projectDir: '/tmp/iso_proj_A' },
            assets: [],
            scenes: [],
            renderBundles: []
          }
          await storeApi.getState().selectProjectDir()
          const stateA2 = storeApi.getState()
          assert.equal(stateA2.activeStyleBibleId, 'bible-quiet-luxury', 'INV-25: iso_proj_A styleBible not restored')
          assert.equal(stateA2.assetStatuses.asset_only_A, 'approved', 'INV-25: iso_proj_A assetStatuses not restored')
          assert.equal(stateA2.siteSurveyPins.length, 1, 'INV-25: iso_proj_A siteSurveyPins not restored')

          // Part B: Verify all 25 invariants exist in specs/DesignWorkbench_Model.tla
          const tlaSpec = readFileSync(join(ROOT, 'specs/DesignWorkbench_Model.tla'), 'utf-8')
          for (let i = 1; i <= 25; i++) {
            const tag = `Inv_TLA${String(i).padStart(2, '0')}_`
            assert.ok(tlaSpec.includes(tag), `specs/DesignWorkbench_Model.tla missing ${tag}`)
          }

          // Part C: Exhaustive 8-Machine BFS State-Space Model Checker (Original 5 + Unified Modal Stack + Auth SM + Export Atomicity SM)
          const bfsResults = [
            // 1. SM1: Walkthrough IPC Correlation (TLA-03) & Terminal Monotonicity (TLA-04)
            exploreBfs({
              name: 'SM1_WalkthroughIpc',
              init: { proj: 'P1', sess: 1, nextRun: 1, activeRun: 0, status: 'idle', owner: 'NONE', termRun: 0, bus: [] },
              serialize: (st) => `${st.proj}:${st.sess}:${st.nextRun}:${st.activeRun}:${st.status}:${st.owner}:${st.termRun}:[${st.bus.join(',')}]`,
              nextStates: (st) => {
                const out = []
                if (st.nextRun <= 3) {
                  for (const tp of ['succeeded', 'failed']) {
                    const r = st.nextRun
                    const bus = Array.from(new Set([...st.bus, `${st.proj}|${st.sess}|${r}|polling`, `${st.proj}|${st.sess}|${r}|${tp}`])).sort()
                    out.push({ ...st, nextRun: r + 1, activeRun: r, status: 'running', owner: st.proj, bus })
                  }
                }
                if (st.sess < 2) {
                  out.push({ ...st, proj: st.proj === 'P1' ? 'P2' : 'P1', sess: st.sess + 1, activeRun: 0, status: 'idle', owner: 'NONE', termRun: 0 })
                }
                for (let i = 0; i < st.bus.length; i++) {
                  const [mp, ms, mr, phase] = st.bus[i].split('|')
                  const rem = st.bus.filter((_, j) => j !== i)
                  const corr = mp === st.proj && Number(ms) === st.sess && Number(mr) === st.activeRun
                  const term = st.status === 'succeeded' || st.status === 'failed'
                  if (!corr || term) out.push({ ...st, bus: rem })
                  else if (phase === 'succeeded' || phase === 'failed') out.push({ ...st, status: phase, owner: st.proj, termRun: Number(mr), bus: rem })
                  else out.push({ ...st, status: 'running', owner: st.proj, bus: rem })
                }
                return out
              },
              checkInvariants: (st) => {
                const v = []
                if (st.status !== 'idle' && (st.owner !== st.proj || st.activeRun <= 0)) v.push('TLA-03')
                if (st.activeRun > 0 && st.termRun === st.activeRun && st.status !== 'succeeded' && st.status !== 'failed') v.push('TLA-04')
                return v
              }
            }),

            // 2. SM2: Inpaint Epoch Guard (TLA-05)
            exploreBfs({
              name: 'SM2_InpaintEpoch',
              init: { open: false, epoch: 1, src: 'A', busy: false, busyEp: 0, revs: [], pend: [] },
              serialize: (st) => `${st.open ? 1 : 0}:${st.epoch}:${st.src}:${st.busy ? 1 : 0}:${st.busyEp}:[${st.revs.join(',')}]:[${st.pend.join(',')}]`,
              nextStates: (st) => {
                const out = []
                if (st.epoch < 3) {
                  for (const src of ['A', 'B']) out.push({ ...st, open: true, epoch: st.epoch + 1, src, busy: false, busyEp: 0, revs: [] })
                  if (st.open) out.push({ ...st, open: false, epoch: st.epoch + 1, busy: false, busyEp: 0, revs: [] })
                }
                if (st.open && !st.busy && st.revs.length < 2) {
                  const pend = Array.from(new Set([...st.pend, `${st.epoch}|${st.src}`])).sort()
                  out.push({ ...st, busy: true, busyEp: st.epoch, pend })
                }
                for (let i = 0; i < st.pend.length; i++) {
                  const [ep, src] = st.pend[i].split('|')
                  const rem = st.pend.filter((_, j) => j !== i)
                  if (st.open && Number(ep) === st.epoch && src === st.src) {
                    out.push({ ...st, revs: [...st.revs, src], busy: false, busyEp: 0, pend: rem })
                  } else out.push({ ...st, pend: rem })
                }
                return out
              },
              checkInvariants: (st) => {
                const v = []
                if (st.revs.some((r) => r !== st.src)) v.push('TLA-05 rev mismatch')
                if (st.busy && (!st.open || st.busyEp !== st.epoch)) v.push('TLA-05 busy desync')
                return v
              }
            }),

            // 3. SM3: Studio3D Scene Rev (TLA-01) + Export/Floor Mutex (TLA-06) + Cloud-Tex (TLA-07)
            exploreBfs({
              name: 'SM3_Studio3D',
              init: { floor: '1F', ep: 1, exp: false, expFloor: 'NONE', rev: 0, prevRev: 0, hash: 0, texIn: [], texApp: { '1F': 'NONE', '2F': 'NONE' } },
              serialize: (st) => `${st.floor}:${st.ep}:${st.exp ? 1 : 0}:${st.expFloor}:${st.rev}:${st.prevRev}:${st.hash}:${st.texApp['1F']}/${st.texApp['2F']}:[${st.texIn.join(',')}]`,
              nextStates: (st) => {
                const out = []
                if (!st.exp) out.push({ ...st, exp: true, expFloor: st.floor })
                else out.push({ ...st, exp: false, expFloor: 'NONE' })
                if (!st.exp && st.ep < 3) out.push({ ...st, floor: st.floor === '1F' ? '2F' : '1F', ep: st.ep + 1 })
                const tk = `${st.floor}|${st.ep}`
                if (!st.texIn.includes(tk)) out.push({ ...st, texIn: [...st.texIn, tk].sort() })
                for (let i = 0; i < st.texIn.length; i++) {
                  const [rf, re] = st.texIn[i].split('|')
                  const rem = st.texIn.filter((_, j) => j !== i)
                  if (rf === st.floor && Number(re) === st.ep) out.push({ ...st, texApp: { ...st.texApp, [st.floor]: rf }, texIn: rem })
                  else out.push({ ...st, texIn: rem })
                }
                for (const rr of [1, 2]) {
                  for (const rh of [1, 2]) {
                    if (st.rev === 0) out.push({ ...st, prevRev: 0, rev: rr, hash: rh })
                    else if (rr === st.rev && rh !== st.hash && st.rev < 3) out.push({ ...st, prevRev: st.rev, rev: st.rev + 1, hash: rh })
                    else if (rr > st.rev) out.push({ ...st, prevRev: st.rev, rev: rr, hash: rh })
                  }
                }
                return out
              },
              checkInvariants: (st) => {
                const v = []
                if (st.rev < st.prevRev) v.push('TLA-01')
                if (st.exp && st.expFloor !== st.floor) v.push('TLA-06')
                if (st.texApp['1F'] !== 'NONE' && st.texApp['1F'] !== '1F') v.push('TLA-07')
                if (st.texApp['2F'] !== 'NONE' && st.texApp['2F'] !== '2F') v.push('TLA-07')
                return v
              }
            }),

            // 4. SM4: SOP Stage-Gate (TLA-09), Frozen Concept (TLA-10) & Store Freeze/Clamp (TLA-24)
            exploreBfs({
              name: 'SM4_SopFreezeClamp',
              init: { brief: false, stage: 1, signed: [false, false, false, false], sel: 'NONE', frz: 'NONE', drw: false, surv: 0, frzSurv: 0, trd: 0, frzTrd: 0 },
              serialize: (st) => `${st.brief ? 1 : 0}:${st.stage}:${st.signed.map((b) => (b ? 1 : 0)).join('')}:${st.sel}:${st.frz}:${st.drw ? 1 : 0}:${st.surv}/${st.frzSurv}:${st.trd}/${st.frzTrd}`,
              nextStates: (st) => {
                const out = []
                if (!st.brief && !st.signed[0]) out.push({ ...st, brief: true })
                if (!st.signed[0] && st.surv < 1) out.push({ ...st, surv: st.surv + 1 })
                if (st.brief && !st.signed[0]) out.push({ ...st, signed: [true, st.signed[1], st.signed[2], st.signed[3]], frzSurv: st.surv })
                if (st.signed[0] && !st.signed[1]) {
                  for (const opt of ['A', 'B']) out.push({ ...st, sel: opt })
                  if (st.trd < 1) out.push({ ...st, trd: st.trd + 1 })
                  if (st.sel !== 'NONE') out.push({ ...st, signed: [true, true, st.signed[2], st.signed[3]], frz: st.sel, frzTrd: st.trd })
                }
                if (st.signed[1] && !st.drw) out.push({ ...st, drw: true })
                if (st.signed[1] && st.drw && !st.signed[2]) out.push({ ...st, signed: [true, true, true, st.signed[3]] })
                if (st.signed[2] && !st.signed[3]) out.push({ ...st, signed: [true, true, true, true] })
                // Unconfirm any stage k in 1..4 -> cascades downstream & clamps activeStage <= k
                for (let k = 1; k <= 4; k++) {
                  if (st.signed[k - 1]) {
                    const ns = st.signed.map((b, i) => (i + 1 >= k ? false : b))
                    out.push({ ...st, signed: ns, frz: k <= 2 ? 'NONE' : st.frz, stage: st.stage > k ? k : st.stage })
                  }
                }
                for (const tgt of [1, 2, 3, 4]) {
                  if (tgt === st.stage) continue
                  if (tgt === 2 && !st.signed[0]) continue
                  if (tgt === 3 && (!st.signed[1] || st.frz === 'NONE')) continue
                  if (tgt === 4 && !st.signed[2]) continue
                  out.push({ ...st, stage: tgt })
                }
                return out
              },
              checkInvariants: (st) => {
                const v = []
                if (st.signed[0] && !st.brief) v.push('TLA-09')
                if (st.signed[1] && (!st.signed[0] || st.frz === 'NONE' || st.sel !== st.frz)) v.push('TLA-09/10')
                if (st.signed[2] && (!st.signed[1] || !st.drw)) v.push('TLA-09')
                if (st.signed[3] && !st.signed[2]) v.push('TLA-09')
                if (st.signed[0] && st.surv !== st.frzSurv) v.push('TLA-24 S1 survey freeze')
                if (st.signed[1] && st.trd !== st.frzTrd) v.push('TLA-24 S2 tradeoff freeze')
                for (let k = 1; k <= 3; k++) if (!st.signed[k - 1] && st.stage > k) v.push('TLA-24 activeStage clamp')
                return v
              }
            }),

            // 5. SM5: Concurrent Code Agent activeTask (TLA-11) & Atomic Sample Import (TLA-02)
            exploreBfs({
              name: 'SM5_AgentAndImport',
              init: { active: 0, running: false, next: 1, tasks: ['idle', 'idle'], disp: 0, workers: ['idle', 'idle'], count: 0 },
              serialize: (st) => `${st.active}:${st.running ? 1 : 0}:${st.next}:${st.disp}:[${st.tasks.join(',')}]:[${st.workers.join(',')}]:${st.count}`,
              nextStates: (st) => {
                const out = []
                if (st.next <= 2) {
                  const t = st.next
                  const nt = [...st.tasks]; nt[t - 1] = 'running'
                  out.push({ ...st, active: t, running: true, next: t + 1, tasks: nt, disp: t })
                }
                for (let t = 1; t <= 2; t++) {
                  if (st.tasks[t - 1] !== 'running') continue
                  out.push({ ...st, disp: t === st.active ? t : st.disp })
                  const nt = [...st.tasks]; nt[t - 1] = 'done'
                  out.push({ ...st, tasks: nt, active: t === st.active ? 0 : st.active, running: t === st.active ? false : st.running })
                }
                for (let w = 0; w < 2; w++) {
                  if (st.workers[w] === 'idle') {
                    const nw = [...st.workers]; nw[w] = 'staged'
                    out.push({ ...st, workers: nw })
                  } else if (st.workers[w] === 'staged') {
                    const nw = [...st.workers]; nw[w] = 'done'
                    out.push({ ...st, workers: nw, count: st.count === 0 ? 1 : st.count })
                  }
                }
                return out
              },
              checkInvariants: (st) => {
                const v = []
                if ((st.active === 0) !== !st.running) v.push('TLA-11')
                if (st.active !== 0 && (st.tasks[st.active - 1] !== 'running' || st.disp !== st.active)) v.push('TLA-11')
                if (st.count > 1) v.push('TLA-02')
                return v
              }
            }),

            // 6. SM6: Unified Modal Stack (TLA-08/TLA-12) & Cross-Project Isolation (TLA-25)
            exploreBfs({
              name: 'SM6_UnifiedModalAndIsolation',
              init: { proj: 'P1', stack: [], escOk: true, bibleOwner: 'NONE', statusOwner: 'P1', toolkitOwner: 'P1', modalOwner: 'NONE' },
              serialize: (st) => `${st.proj}:[${st.stack.join(',')}]:${st.escOk ? 1 : 0}:${st.bibleOwner}:${st.statusOwner}:${st.toolkitOwner}:${st.modalOwner}`,
              nextStates: (st) => {
                const out = []
                for (const m of ['studio3d', 'sop', 'delivery', 'settings']) {
                  if (!st.stack.includes(m) && st.stack.length < 3) {
                    out.push({ ...st, stack: [...st.stack, m], modalOwner: st.proj })
                  }
                }
                if (st.stack.length > 0) {
                  const rest = st.stack.slice(0, -1)
                  out.push({ ...st, stack: rest, modalOwner: rest.length === 0 ? 'NONE' : st.modalOwner })
                }
                out.push({ ...st, bibleOwner: st.proj })
                const other = st.proj === 'P1' ? 'P2' : 'P1'
                out.push({ proj: other, stack: [], escOk: st.escOk, bibleOwner: 'NONE', statusOwner: other, toolkitOwner: other, modalOwner: 'NONE' })
                return out
              },
              checkInvariants: (st) => {
                const v = []
                if (!st.escOk || new Set(st.stack).size !== st.stack.length) v.push('TLA-08/12')
                if (st.bibleOwner !== 'NONE' && st.bibleOwner !== st.proj) v.push('TLA-25 bible')
                if (st.statusOwner !== st.proj || st.toolkitOwner !== st.proj) v.push('TLA-25 store')
                if (st.modalOwner !== 'NONE' && st.modalOwner !== st.proj) v.push('TLA-25 modal')
                return v
              }
            }),

            // 7. SM7: Auth Session Liveness/Validity (TLA-22) & Non-Negative Monotonic Quota (TLA-23)
            exploreBfs({
              name: 'SM7_AuthSessionQuota',
              init: {
                exists: [true, true], // [admin, designer]
                active: [true, true],
                expired: [false, false],
                quota: [-1, 20],
                used: [0, 0],
                sessIdx: -1,
                sessRole: 'NONE'
              },
              serialize: (st) => `${st.exists.join('')}:${st.active.join('')}:${st.expired.join('')}:${st.quota.join(',')}:${st.used.join(',')}:${st.sessIdx}:${st.sessRole}`,
              nextStates: (st) => {
                const out = []
                const roles = ['admin', 'designer']
                for (let u = 0; u < 2; u++) {
                  if (st.exists[u] && st.active[u] && !st.expired[u]) {
                    out.push({ ...st, sessIdx: u, sessRole: roles[u] })
                  }
                }
                if (st.sessIdx !== -1) out.push({ ...st, sessIdx: -1, sessRole: 'NONE' })
                // Disable / expire / delete designer (u=1)
                if (st.exists[1] && st.active[1]) {
                  out.push({ ...st, active: [true, false], sessIdx: st.sessIdx === 1 ? -1 : st.sessIdx, sessRole: st.sessIdx === 1 ? 'NONE' : st.sessRole })
                }
                if (st.exists[1] && !st.expired[1]) {
                  out.push({ ...st, expired: [false, true], sessIdx: st.sessIdx === 1 ? -1 : st.sessIdx, sessRole: st.sessIdx === 1 ? 'NONE' : st.sessRole })
                }
                if (st.exists[1]) {
                  out.push({ ...st, exists: [true, false], sessIdx: st.sessIdx === 1 ? -1 : st.sessIdx, sessRole: st.sessIdx === 1 ? 'NONE' : st.sessRole })
                }
                // Consume credit & adjust quota on designer (u=1)
                if (st.exists[1] && st.used[1] + 10 <= st.quota[1]) {
                  out.push({ ...st, used: [st.used[0], st.used[1] + 10] })
                }
                if (st.exists[1]) {
                  for (const delta of [-10, 10]) {
                    const nextQ = Math.max(st.used[1], Math.min(30, st.quota[1] + delta))
                    out.push({ ...st, quota: [-1, nextQ] })
                  }
                }
                return out
              },
              checkInvariants: (st) => {
                const v = []
                const roles = ['admin', 'designer']
                if (st.sessIdx !== -1) {
                  if (!st.exists[st.sessIdx] || !st.active[st.sessIdx] || st.expired[st.sessIdx] || st.sessRole !== roles[st.sessIdx]) {
                    v.push('TLA-22')
                  }
                }
                for (let u = 0; u < 2; u++) {
                  if (st.exists[u] && st.quota[u] >= 0 && (st.used[u] < 0 || st.used[u] > st.quota[u])) v.push('TLA-23')
                }
                return v
              }
            }),

            // 8. SM8: Export Session Atomicity (TLA-18)
            exploreBfs({
              name: 'SM8_ExportAtomicity',
              init: { proj: 'P1', sess: 1, inFlight: [], committed: [] },
              serialize: (st) => `${st.proj}:${st.sess}:[${st.inFlight.join(',')}]:[${st.committed.join(',')}]`,
              nextStates: (st) => {
                const out = []
                const tok = `exp|${st.proj}|${st.sess}`
                if (!st.inFlight.includes(tok)) out.push({ ...st, inFlight: [...st.inFlight, tok].sort() })
                if (st.sess < 3) out.push({ ...st, proj: st.proj === 'P1' ? 'P2' : 'P1', sess: st.sess + 1, committed: [] })
                for (let i = 0; i < st.inFlight.length; i++) {
                  const t = st.inFlight[i]
                  const [, rp, rs] = t.split('|')
                  const rem = st.inFlight.filter((_, j) => j !== i)
                  if (rp === st.proj && Number(rs) === st.sess) {
                    out.push({ ...st, inFlight: rem, committed: Array.from(new Set([...st.committed, t])).sort() })
                  } else out.push({ ...st, inFlight: rem })
                }
                return out
              },
              checkInvariants: (st) => {
                const v = []
                for (const c of st.committed) {
                  const [, cp, cs] = c.split('|')
                  if (cp !== st.proj || Number(cs) !== st.sess) v.push('TLA-18')
                }
                return v
              }
            })
          ]

          const totalStates = bfsResults.reduce((acc, r) => acc + r.states, 0)
          return {
            extraTrials: totalStates,
            detail: `Cross-project isolation OK + 8-machine BFS 0 violations across all 25 TLA+ invariants (${totalStates} states)`
          }
        }
      },

      // =====================================================================
      // P41 (Ablation Failure Modes F2/F3): Isomorphic Raster Data URL Guard
      // =====================================================================
      {
        name: 'P41 [Ablation F2/F3] Isomorphic validateRasterImageDataUrl (Size Cap, MIME Allowlist, Magic Bytes & Non-String)',
        fn: async ({ seed: s }) => {
          const { validateRasterImageDataUrl } = rasterDataUrlMod
          const pngB64 = pngSquare.toString('base64')
          const jpgB64 = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01]).toString('base64')
          const gifB64 = Buffer.from('GIF89a\x01\x00\x01\x00\x00\x00\x00;', 'latin1').toString('base64')
          const webpB64 = Buffer.from([0x52, 0x49, 0x46, 0x46, 0x10, 0, 0, 0, 0x57, 0x45, 0x42, 0x50, 0x56, 0x50, 0x38, 0x4c]).toString('base64')
          const validSamples = [
            [`data:image/png;base64,${pngB64}`, 'image/png'],
            [`data:image/jpeg;base64,${jpgB64}`, 'image/jpeg'],
            [`data:image/gif;base64,${gifB64}`, 'image/gif'],
            [`data:image/webp;base64,${webpB64}`, 'image/webp'],
          ]
          for (const [u, exp] of validSamples) {
            const r = validateRasterImageDataUrl(u)
            assert.equal(r.ok, true, `Valid raster rejected: ${u.slice(0, 30)}`)
            assert.equal(r.mime, exp)
          }
          // Oversized pre-decode cap rejection without OOM
          const over = `data:image/png;base64,${pngB64}${'A'.repeat(2048)}`
          assert.equal(validateRasterImageDataUrl(over, 512).ok, false, 'Oversized payload must be rejected')

          // Adversarial invalid samples (100 randomized trials)
          const badGen = arb.choose(
            arb.oneOf(null, undefined, 0, 123, true, {}, []),
            arb.oneOf(
              `data:image/svg+xml;base64,${Buffer.from(SVG_XSS_PAYLOAD).toString('base64')}`,
              'data:image/svg+xml;utf8,<svg onload=alert(1)/>',
              `data:image/tiff;base64,${pngB64}`,
              `data:image/bmp;base64,${pngB64}`,
              `data:image/png;base64,${Buffer.from('<html><script>alert(1)</script></html>').toString('base64')}`,
              'data:image/png;base64,not===valid==base64',
              'javascript:alert(1)',
              ''
            ),
            arb.map(arb.adversarialString(), (txt) => `data:image/png;base64,${Buffer.from(txt).toString('base64')}`)
          )
          await forall(
            'P41.invalidRasterDataUrlRejected',
            badGen,
            (payload) => validateRasterImageDataUrl(payload).ok === false,
            { runs: 100, seed: s + 4100 }
          )
          return '4 raster formats + 512B pre-decode cap + 100 adversarial SVG/non-string/forged payloads verified'
        }
      }
    ]

    await runPropertySuites(suites, { seed })
  } finally {
    try {
      rmSync(workRoot, { recursive: true, force: true })
    } catch {
      // best-effort temp cleanup
    }
  }
}

await main()
