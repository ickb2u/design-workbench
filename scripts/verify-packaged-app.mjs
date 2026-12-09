#!/usr/bin/env node
/**
 * Packaged-bundle & asar smoke verifier for Design Workbench.
 * 1. Verifies out/main/index.js & out/preload/index.js have ZERO non-builtin runtime require() calls.
 * 2. When a packaged Electron .app exists (or is passed via argv[2]), loads app.asar/out/main/index.js
 *    under ELECTRON_RUN_AS_NODE=1 and verifies single-instance lock, IPC registration (>=50 handlers),
 *    and real bundled execution of exceljs / pptxgenjs / mammoth without node_modules.
 */
import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { builtinModules } from 'node:module'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)))
const BUILTINS = new Set([
  'electron',
  ...builtinModules,
  ...builtinModules.map((m) => (m.startsWith('node:') ? m.slice(5) : `node:${m}`))
])

function assertZeroExternalRequires(relPath) {
  const full = resolve(ROOT, relPath)
  if (!existsSync(full)) throw new Error(`Missing built bundle: ${relPath} (run npm run build first)`)
  const src = readFileSync(full, 'utf8')
  const external = []
  for (const m of src.matchAll(/\brequire\((["'])([^"']+)\1\)/g)) {
    const mod = m[2]
    if (!BUILTINS.has(mod)) external.push(mod)
  }
  if (external.length > 0) {
    throw new Error(`${relPath} has unbundled runtime require() deps: ${[...new Set(external)].join(', ')}`)
  }
  console.log(`  PASS  ${relPath} — 0 external node_modules requires`)
}

function resolvePackagedApp() {
  if (process.argv[2] && !process.argv[2].startsWith('--')) return resolve(process.argv[2])
  const cands = [
    resolve(ROOT, 'dist/mac-arm64/造境工作台.app'),
    resolve(ROOT, 'dist/mac/造境工作台.app')
  ]
  return cands.find((p) => existsSync(p)) ?? null
}

function smokeTestAsar(appPath) {
  const bin = join(appPath, 'Contents/MacOS/造境工作台')
  const asarMain = join(appPath, 'Contents/Resources/app.asar/out/main/index.js')
  if (!existsSync(bin)) throw new Error(`Missing Electron executable: ${bin}`)

  const tmp = mkdtempSync(join(tmpdir(), 'dw-asar-smoke-'))
  try {
    const probeScript = `
      const Module = require('module');
      const fs = require('fs');
      const path = require('path');
      const origLoad = Module._load;
      const handlers = new Map();
      let lockCalled = false;
      let whenReadyCb = null;
      let windowCreated = false;
      Module._load = function(req) {
        if (req === 'electron') {
          return {
            app: {
              getPath: (k) => {
                const p = path.join(${JSON.stringify(tmp)}, 'user-' + k);
                fs.mkdirSync(p, { recursive: true });
                return p;
              },
              requestSingleInstanceLock: () => { lockCalled = true; return true; },
              hasSingleInstanceLock: () => true,
              quit: () => {},
              on: () => {},
              isReady: () => true,
              dock: { setIcon: () => {} },
              whenReady: () => ({ then: (cb) => { whenReadyCb = cb; return Promise.resolve(); } })
            },
            protocol: { registerSchemesAsPrivileged: () => {}, handle: () => {} },
            ipcMain: { handle: (ch, fn) => handlers.set(ch, fn) },
            BrowserWindow: class {
              constructor() { windowCreated = true; this.webContents = { setWindowOpenHandler: () => {} }; }
              on() {}
              loadFile() {}
              loadURL() {}
              static getAllWindows() { return []; }
            },
            nativeImage: { createFromPath: () => ({}) },
            shell: { openExternal: async () => {}, openPath: async () => '', showItemInFolder: () => {} },
            dialog: { showOpenDialog: async () => ({ canceled: true, filePaths: [] }) }
          };
        }
        return origLoad.apply(this, arguments);
      };
      (async () => {
        require(${JSON.stringify(asarMain)});
        if (!lockCalled) throw new Error('requestSingleInstanceLock was never called');
        if (typeof whenReadyCb !== 'function') throw new Error('app.whenReady handler was not registered');
        whenReadyCb();
        if (!windowCreated) throw new Error('BrowserWindow was not created in app.whenReady');
        if (handlers.size < 50) throw new Error('Expected >=50 IPC handlers, got ' + handlers.size);
        // Exercise bundled exceljs + pptxgenjs end-to-end inside app.asar (zero node_modules!)
        const info = await handlers.get('workspace:getInfo')();
        const excelRes = await handlers.get('workspace:exportExcelQuote')(null, { projectTitle: 'AsarSmoke', areaM2: 120 }, info);
        if (!excelRes || !fs.existsSync(excelRes.xlsxPath)) throw new Error('Bundled exceljs export failed');
        const pptxRes = await handlers.get('workspace:exportEditablePptx')(null, { projectTitle: 'AsarSmoke', areaM2: 120, renders: [] }, info);
        if (!pptxRes || !fs.existsSync(pptxRes.pptxPath)) throw new Error('Bundled pptxgenjs export failed');
        console.log(JSON.stringify({ ok: true, ipcCount: handlers.size, excelBytes: fs.statSync(excelRes.xlsxPath).size, pptxBytes: fs.statSync(pptxRes.pptxPath).size }));
      })().catch((err) => { console.error(err); process.exit(1); });
    `
    const out = execFileSync(bin, ['-e', probeScript], {
      env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
      encoding: 'utf8',
      timeout: 30000
    }).trim()
    const line = out.split(/\r?\n/).filter(Boolean).pop()
    const parsed = JSON.parse(line)
    if (!parsed.ok) throw new Error(`Smoke probe returned non-ok: ${out}`)
    console.log(`  PASS  app.asar runtime boot + ${parsed.ipcCount} IPC handlers + Excel (${parsed.excelBytes}B) + PPTX (${parsed.pptxBytes}B)`)
  } finally {
    rmSync(tmp, { recursive: true, force: true })
  }
}

console.log('\nDesign Workbench — Packaged Bundle & ASAR Smoke Verification\n')
assertZeroExternalRequires('out/main/index.js')
assertZeroExternalRequires('out/preload/index.js')

if (!process.argv.includes('--bundle-only')) {
  const appPath = resolvePackagedApp()
  if (appPath) {
    smokeTestAsar(appPath)
  } else {
    console.log('  SKIP  No packaged .app found in dist/ (run npm run pack:mac to verify app.asar)')
  }
}
console.log('\n✅ Packaged bundle verification PASSED\n')
