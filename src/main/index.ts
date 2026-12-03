import { app, BrowserWindow, dialog, ipcMain, nativeImage, protocol, shell } from 'electron'
import { randomUUID } from 'node:crypto'
import { copyFileSync, createReadStream, existsSync, mkdtempSync, realpathSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { isAbsolute, join, relative, resolve } from 'node:path'
import { Readable } from 'node:stream'
import mammoth from 'mammoth'
import type {
  AgentTaskRequest, AssetCategory, AssetPreview, AssetPreviewKind, CadColorizeRequest,
  ExcelQuoteExportRequest, ExtractDocxTextRequest, ExtractDocxTextResult, GatewayConfig,
  GenerateImagesRequest, InpaintRegionRequest, JianyingDraftExportRequest, LoadSampleVillaResult,
  OpenAssetSearchRequest, PanoramaTourExportRequest, PptxDeckExportRequest, PresentationExportRequest,
  ProjectSession, RenderChannelPayload, RenderChannelType, SaveInspirationRequest,
  SopReportExportRequest, WalkthroughAssembleRequest, WalkthroughSegmentRenderRequest
} from '../shared/bridgeApi'
import type { FloorplanSceneIR, PlanAsset, PlanAssetRef, RenderBundle, RenderBundleRef, ScenePatch, SceneRef } from '../shared/sceneContract'
import { ASSET_PREVIEW_SCHEME, WorkspaceManager } from './workspace'
import { ModelGateway } from './gateway'
import { probeBlender } from './blender/headlessRunner'
import { exportJianyingDraft } from './video/jianyingDraft'
import { generateSeedanceFirstLastSegment, probeSeedance, saveLocalSeedanceKey } from './video/seedanceClient'
import { generateGflowFirstLastSegment, probeGflow } from './video/gflowClient'
import { assembleHomeownerWalkthrough } from './video/walkthroughAssembler'
import { executeInpaintRegion } from './inpaint/inpaintEngine'
import { colorizeCadLineDrawing } from './inpaint/cadColorizeEngine'
import {
  listInspirationGallery,
  resolveOpenAssetImageDataUrl,
  saveToInspirationGallery,
  searchOpenAssetLibrary
} from './assets/openAssetClient'
import { exportPresentationHtml } from './presentation/htmlDeckBuilder'
import { exportEditablePptxDeck } from './presentation/pptxDeckBuilder'
import { exportOfflinePanoramaTour } from './presentation/panoramaTourBuilder'
import { exportSopDeliveryReport } from './presentation/sopReportBuilder'
import { exportExcelQuotationAndBom } from './cad/excelQuoteBuilder'
import { probeComfyUI } from './comfyui/comfyClient'
import { exportDraftSealCad, probeDraftSeal } from './cad/draftsealBridge'
import { generateFloorplanFromPrompt } from '../shared/geometry/nlSceneGenerator'

const workspace = new WorkspaceManager(join(app.getPath('documents'), 'DesignWorkbench', 'DefaultProject'), {
  scriptPath: app.isPackaged
    ? join(process.resourcesPath, 'blender', 'blender_build_scene.py')
    : join(__dirname, '../../scripts/blender_build_scene.py')
})
const gateway = new ModelGateway(
  (ref, session) => {
    if (!session) throw new Error('A project session is required to consume a render bundle')
    return workspace.readRenderBundle(ref, session)
  },
  undefined,
  undefined,
  (ref, type, session) => {
    if (!session) return Promise.resolve(null)
    return workspace.readRenderChannel(ref, type, session)
  }
)

async function readAssetPreview(ref: PlanAssetRef, session: ProjectSession, kind: AssetPreviewKind = 'thumbnail'): Promise<AssetPreview | null> {
  if (kind === 'preview') return workspace.readAssetPreview(ref, session)
  if (kind !== 'thumbnail') throw new Error('Unknown preview kind')
  const bitmap = await workspace.getBitmapPath(ref, session)
  if (!bitmap) return null

  const scale = Math.min(1, 512 / Math.max(bitmap.width, bitmap.height))
  const width = Math.max(1, Math.round(bitmap.width * scale))
  const height = Math.max(1, Math.round(bitmap.height * scale))
  let thumbnail = nativeImage.createEmpty()
  if (process.platform === 'darwin' || process.platform === 'win32') {
    thumbnail = await nativeImage.createThumbnailFromPath(bitmap.path, { width, height }).catch(() => nativeImage.createEmpty())
  }
  if (thumbnail.isEmpty() && bitmap.width * bitmap.height <= 16_000_000) {
    thumbnail = nativeImage.createFromPath(bitmap.path)
  }
  await workspace.assertSession(session)
  if (thumbnail.isEmpty()) return null
  const size = thumbnail.getSize()
  const fit = Math.min(1, 512 / Math.max(size.width, size.height))
  const fitted = fit < 1
    ? thumbnail.resize({ width: Math.max(1, Math.round(size.width * fit)), height: Math.max(1, Math.round(size.height * fit)) })
    : thumbnail
  return { bytes: new Uint8Array(fitted.toPNG()), mimeType: 'image/png' }
}

function toLocalVideoPreviewUrl(absFilePath: string): string {
  const token = Buffer.from(absFilePath, 'utf-8').toString('base64url')
  return `${ASSET_PREVIEW_SCHEME}://local-video/${token}`
}

let mainWindow: BrowserWindow | null = null

async function resolveAssetProtocolBytes(rawUrl: string): Promise<{ bytes: Uint8Array; mimeType: string } | null> {
  try {
    const url = new URL(rawUrl)
    if (url.protocol !== `${ASSET_PREVIEW_SCHEME}:` && url.protocol !== 'wb-asset:') return null
    const [, session, assetId, kind] = url.pathname.split('/')
    if (!session || !assetId || (kind !== 'preview' && kind !== 'thumbnail')) return null
    const projectId = url.hostname
    const projectSession = { projectId, sessionId: Number(session) }
    const preview = await readAssetPreview({ projectId, assetId }, projectSession, 'preview')
    if (preview) return preview
    if (kind === 'thumbnail') {
      return await readAssetPreview({ projectId, assetId }, projectSession, 'thumbnail')
    }
    return null
  } catch {
    return null
  }
}

async function serveLocalVideo(request: Request, encodedToken: string): Promise<Response> {
  const corsHeaders = { 'Access-Control-Allow-Origin': '*' }
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return new Response(null, { status: 405, headers: corsHeaders })
  }
  try {
    const rawPath = Buffer.from(encodedToken, 'base64url').toString('utf-8')
    if (!rawPath || rawPath.includes('\0')) {
      return new Response(null, { status: 404, headers: corsHeaders })
    }
    const absPath = resolve(rawPath)
    const { projectDir } = await workspace.getInfo()
    const allowedVideosRoot = resolve(projectDir, 'videos')
    const realRoot = realpathSync(allowedVideosRoot)
    const realPath = realpathSync(absPath)
    const rel = relative(realRoot, realPath)
    if (!rel || rel.startsWith('..') || isAbsolute(rel)) {
      return new Response(null, { status: 404, headers: corsHeaders })
    }
    const stat = statSync(realPath)
    if (!stat.isFile()) {
      return new Response(null, { status: 404, headers: corsHeaders })
    }
    const totalSize = stat.size
    const rangeHeader = request.headers.get('range')

    if (rangeHeader) {
      const m = rangeHeader.trim().match(/^bytes=(\d*)-(\d*)$/i)
      const unsatisfiable = () =>
        new Response(null, {
          status: 416,
          headers: {
            'Content-Range': `bytes */${totalSize}`,
            'Accept-Ranges': 'bytes',
            ...corsHeaders
          }
        })
      if (!m || (!m[1] && !m[2]) || totalSize === 0) {
        return unsatisfiable()
      }
      let start: number
      let end: number
      if (!m[1] && m[2]) {
        const suffixLen = Number.parseInt(m[2], 10)
        if (!Number.isFinite(suffixLen) || suffixLen <= 0) {
          return unsatisfiable()
        }
        start = Math.max(0, totalSize - suffixLen)
        end = totalSize - 1
      } else {
        start = Number.parseInt(m[1], 10)
        end = m[2] ? Math.min(totalSize - 1, Number.parseInt(m[2], 10)) : totalSize - 1
      }
      if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || start >= totalSize || start > end) {
        return unsatisfiable()
      }
      const chunkSize = end - start + 1
      const headers = {
        'Content-Type': 'video/mp4',
        'Content-Range': `bytes ${start}-${end}/${totalSize}`,
        'Accept-Ranges': 'bytes',
        'Content-Length': String(chunkSize),
        'Cache-Control': 'no-store',
        ...corsHeaders
      }
      if (request.method === 'HEAD') {
        return new Response(null, { status: 206, headers })
      }
      const webStream = Readable.toWeb(createReadStream(realPath, { start, end })) as unknown as BodyInit
      return new Response(webStream, { status: 206, headers })
    }

    const headers = {
      'Content-Type': 'video/mp4',
      'Accept-Ranges': 'bytes',
      'Content-Length': String(totalSize),
      'Cache-Control': 'no-store',
      ...corsHeaders
    }
    if (request.method === 'HEAD') {
      return new Response(null, { status: 200, headers })
    }
    const webStream = Readable.toWeb(createReadStream(realPath)) as unknown as BodyInit
    return new Response(webStream, { status: 200, headers })
  } catch {
    return new Response(null, { status: 404, headers: corsHeaders })
  }
}

async function serveAssetPreview(request: Request): Promise<Response> {
  const corsHeaders = { 'Access-Control-Allow-Origin': '*' }
  const url = new URL(request.url)
  if (url.hostname === 'local-video') {
    const token = url.pathname.replace(/^\/+/, '')
    return serveLocalVideo(request, token)
  }
  const [, session, assetId, kind, ...rest] = url.pathname.split('/')
  if ((request.method !== 'GET' && request.method !== 'HEAD') || rest.length || (kind !== 'preview' && kind !== 'thumbnail')) {
    return new Response(null, { status: 400, headers: corsHeaders })
  }
  const projectId = url.hostname
  const projectSession = { projectId, sessionId: Number(session) }
  try {
    const result = await readAssetPreview({ projectId, assetId }, projectSession, kind)
    if (!result) return new Response(null, { status: 404, headers: corsHeaders })
    const headers = {
      'Content-Type': result.mimeType,
      'Content-Length': String(result.bytes.byteLength),
      'Cache-Control': 'no-store',
      ...corsHeaders
    }
    if (request.method === 'HEAD') {
      return new Response(null, { status: 200, headers })
    }
    return new Response(new Uint8Array(result.bytes), { status: 200, headers })
  } catch {
    return new Response(null, { status: 404, headers: corsHeaders })
  }
}

const SAMPLE_VILLA_RENDERS: ReadonlyArray<{ sourceFile: string; displayName: string }> = [
  { sourceFile: 'insp_01_foyer_axis.jpg', displayName: '01_入户玄关轴线.jpg' },
  { sourceFile: 'insp_02_open_ldk.jpg', displayName: '02_客厅LDK横厅主视角.jpg' },
  { sourceFile: 'insp_04_dining_round_table.jpg', displayName: '03_餐厅黑白根圆桌与吊灯.jpg' },
  { sourceFile: 'insp_05_modern_kitchen.jpg', displayName: '04_中西双厨开放岛台.jpg' },
  { sourceFile: 'insp_09_master_suite_3f.jpg', displayName: '05_顶层静奢主卧套房.jpg' },
  { sourceFile: 'insp_16_courtyard_dusk.jpg', displayName: '06_暮色下沉庭院景观.jpg' }
]

function resolveBundledInspirationDir(): string | null {
  const candidates = app.isPackaged
    ? [
        join(process.resourcesPath || '', 'inspiration'),
        join(process.resourcesPath || '', 'resources', 'inspiration'),
        join(app.getAppPath(), 'resources', 'inspiration'),
        join(__dirname, '../../resources/inspiration')
      ]
    : [
        join(app.getAppPath(), 'resources', 'inspiration'),
        join(__dirname, '../../resources/inspiration'),
        join(process.cwd(), 'resources', 'inspiration'),
        join(process.resourcesPath || '', 'inspiration')
      ]
  for (const dir of candidates) {
    if (dir && existsSync(dir)) return dir
  }
  return null
}

function resolveAppIconPath(): string | undefined {
  const candidates = [
    join(__dirname, '../../build/icon.png'),
    join(process.resourcesPath || '', 'build/icon.png')
  ]
  return candidates.find((p) => existsSync(p))
}

function createWindow(): void {
  const iconPath = resolveAppIconPath()
  const win = new BrowserWindow({
    width: 1480,
    height: 920,
    minWidth: 1180,
    minHeight: 740,
    show: false,
    ...(iconPath ? { icon: iconPath } : {}),
    backgroundColor: '#09090b',
    titleBarStyle: process.platform === 'darwin' ? 'hiddenInset' : 'default',
    ...(process.platform === 'darwin'
      ? {
          trafficLightPosition: { x: 16, y: 17 },
          vibrancy: 'under-window' as const,
          visualEffectState: 'active' as const
        }
      : {}),
    autoHideMenuBar: true,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: false,
      contextIsolation: true
    }
  })
  mainWindow = win

  win.on('closed', () => {
    if (mainWindow === win) {
      mainWindow = null
    }
  })

  win.on('ready-to-show', () => {
    win.show()
  })

  win.webContents.setWindowOpenHandler((details) => {
    if (/^https?:\/\//i.test(details.url)) {
      void shell.openExternal(details.url)
    }
    return { action: 'deny' }
  })

  if (process.env['ELECTRON_RENDERER_URL']) {
    win.loadURL(process.env['ELECTRON_RENDERER_URL'])
  } else {
    win.loadFile(join(__dirname, '../renderer/index.html'))
  }
}

function registerIpcHandlers(): void {
  ipcMain.handle('workspace:getInfo', () => workspace.getInfo())
  ipcMain.handle('workspace:getSnapshot', (_event, session?: ProjectSession) => workspace.getSnapshot(session))
  ipcMain.handle('workspace:openFolder', async () => {
    const { projectDir } = await workspace.getInfo()
    return (await shell.openPath(projectDir)) === ''
  })
  ipcMain.handle('workspace:selectProjectDir', async () => {
    const session = await workspace.getInfo()
    const res = await dialog.showOpenDialog({
      properties: ['openDirectory', 'createDirectory']
    })
    if (res.canceled || res.filePaths.length === 0) return null
    return workspace.selectProjectDir(res.filePaths[0], session)
  })
  ipcMain.handle('workspace:importImage', async (_event, category: AssetCategory, session: ProjectSession) => {
    await workspace.assertSession(session)
    const res = await dialog.showOpenDialog({
      properties: ['openFile', 'multiSelections'],
      filters: [{ name: 'Images & CAD', extensions: ['png', 'jpg', 'jpeg', 'webp', 'dwg', 'dxf'] }]
    })
    if (res.canceled || res.filePaths.length === 0) return []
    return workspace.importFiles(res.filePaths, category, session)
  })
  ipcMain.handle('workspace:importDxf', async (_event, session: ProjectSession) => {
    await workspace.assertSession(session)
    const res = await dialog.showOpenDialog({
      properties: ['openFile'],
      filters: [{ name: 'DXF', extensions: ['dxf'] }]
    })
    if (res.canceled || res.filePaths.length === 0) return null
    return workspace.importDxf(res.filePaths[0], session)
  })
  ipcMain.handle('workspace:loadSampleVillaProject', async (_event, session: ProjectSession): Promise<LoadSampleVillaResult> => {
    await workspace.assertSession(session)
    const bundledDir = resolveBundledInspirationDir()
    if (!bundledDir) {
      throw new Error('未找到内置样板别墅效果图资源目录 (resources/inspiration)')
    }
    const snapshot = await workspace.getSnapshot(session)
    const existingNames = new Set(snapshot.assets.map((asset) => asset.name))
    let skippedCount = 0
    const pending: Array<{ srcPath: string; displayName: string }> = []

    for (const item of SAMPLE_VILLA_RENDERS) {
      if (existingNames.has(item.displayName)) {
        skippedCount++
        continue
      }
      const srcPath = join(bundledDir, item.sourceFile)
      if (!existsSync(srcPath)) continue
      pending.push({ srcPath, displayName: item.displayName })
    }

    if (pending.length === 0) {
      return {
        importedCount: 0,
        skippedCount,
        totalAssets: snapshot.assets.length
      }
    }

    const stageDir = mkdtempSync(join(tmpdir(), 'dw-sample-villa-'))
    try {
      const stagedPaths: string[] = []
      for (const { srcPath, displayName } of pending) {
        const stagedPath = join(stageDir, displayName)
        copyFileSync(srcPath, stagedPath)
        stagedPaths.push(stagedPath)
      }
      const imported = await workspace.importFiles(stagedPaths, 'renders', session)
      const updated = await workspace.getSnapshot(session)
      return {
        importedCount: imported.length,
        skippedCount,
        totalAssets: updated.assets.length
      }
    } finally {
      try {
        rmSync(stageDir, { recursive: true, force: true })
      } catch {
        // best-effort temp cleanup
      }
    }
  })
  ipcMain.handle('workspace:probeBlender', () => probeBlender())
  ipcMain.handle('workspace:exportBlender', (_event, scene: FloorplanSceneIR, session: ProjectSession) =>
    workspace.exportBlender(scene, session))
  ipcMain.handle('workspace:listBlenderJobs', (_event, session: ProjectSession) => workspace.listBlenderJobs(session))
  ipcMain.handle('workspace:cancelBlenderExport', (_event, jobId: string, session: ProjectSession) =>
    workspace.cancelBlenderExport(jobId, session))
  ipcMain.handle('workspace:saveCanvas', (_event, payload: unknown, session: ProjectSession) => workspace.saveCanvasState(payload, session))
  ipcMain.handle('workspace:loadCanvas', (_event, session: ProjectSession) => workspace.loadCanvasState(session))
  ipcMain.handle('workspace:readAssetPreview', (_event, ref: PlanAssetRef, session: ProjectSession, kind?: AssetPreviewKind) =>
    readAssetPreview(ref, session, kind))
  ipcMain.handle('workspace:savePlanAsset', (_event, asset: PlanAsset, session: ProjectSession) => workspace.savePlanAsset(asset, session))
  ipcMain.handle('workspace:readPlanAsset', (_event, ref: PlanAssetRef, session: ProjectSession) => workspace.readPlanAsset(ref, session))
  ipcMain.handle('workspace:saveScene', (_event, scene: FloorplanSceneIR, session: ProjectSession) => workspace.saveScene(scene, session))
  ipcMain.handle('workspace:readScene', (_event, ref: SceneRef, session: ProjectSession) => workspace.readScene(ref, session))
  ipcMain.handle('workspace:commitScenePatch', (_event, sceneId: string, patch: ScenePatch, session: ProjectSession) =>
    workspace.commitScenePatch(sceneId, patch, session))
  ipcMain.handle('workspace:saveRenderBundle', (_event, bundle: RenderBundle, payloads: RenderChannelPayload[], session: ProjectSession) =>
    workspace.saveRenderBundle(bundle, payloads, session))
  ipcMain.handle('workspace:readRenderBundle', (_event, ref: RenderBundleRef, session: ProjectSession) =>
    workspace.readRenderBundle(ref, session))
  ipcMain.handle('workspace:readRenderChannel', (_event, ref: RenderBundleRef, type: RenderChannelType, session: ProjectSession) =>
    workspace.readRenderChannel(ref, type, session))
  ipcMain.handle('workspace:exportJianyingDraft', async (_event, request: JianyingDraftExportRequest, session: ProjectSession) => {
    await workspace.assertSession(session)
    const { projectDir } = await workspace.getInfo()
    return exportJianyingDraft(request, projectDir)
  })
  ipcMain.handle('workspace:exportPresentationHtml', async (_event, request: PresentationExportRequest, session: ProjectSession) => {
    await workspace.assertSession(session)
    const { projectDir } = await workspace.getInfo()
    const res = await exportPresentationHtml(request, projectDir, {
      resolveProtocolBytes: (u) => resolveAssetProtocolBytes(u)
    })
    if (request.openInBrowser !== false) {
      await shell.openPath(res.filePath)
    }
    return res
  })
  ipcMain.handle('workspace:exportEditablePptx', async (_event, request: PptxDeckExportRequest, session: ProjectSession) => {
    await workspace.assertSession(session)
    const { projectDir } = await workspace.getInfo()
    const res = await exportEditablePptxDeck(request, projectDir, {
      resolveProtocolBytes: resolveAssetProtocolBytes
    })
    shell.showItemInFolder(res.pptxPath)
    return res
  })
  ipcMain.handle('workspace:exportExcelQuote', async (_event, request: ExcelQuoteExportRequest, session: ProjectSession) => {
    await workspace.assertSession(session)
    const { projectDir } = await workspace.getInfo()
    const res = await exportExcelQuotationAndBom(request, projectDir)
    shell.showItemInFolder(res.xlsxPath)
    return res
  })
  ipcMain.handle('workspace:exportPanoramaTour', async (_event, request: PanoramaTourExportRequest, session: ProjectSession) => {
    await workspace.assertSession(session)
    const { projectDir } = await workspace.getInfo()
    const res = await exportOfflinePanoramaTour(request, projectDir, {
      resolveProtocolBytes: resolveAssetProtocolBytes
    })
    if (request.openInBrowser !== false) {
      await shell.openPath(res.htmlPath)
    }
    shell.showItemInFolder(res.htmlPath)
    return res
  })
  ipcMain.handle('workspace:probeDraftSeal', () => probeDraftSeal())
  ipcMain.handle('workspace:exportDraftSealCad', async (_event, scene: FloorplanSceneIR, session: ProjectSession, intent?: string, sheets?: Array<'plan' | 'demolition' | 'mep' | 'ceiling'>) => {
    await workspace.assertSession(session)
    const { projectDir } = await workspace.getInfo()
    return exportDraftSealCad(scene, projectDir, intent, undefined, sheets)
  })
  ipcMain.handle('workspace:generateSceneFromPrompt', async (_event, prompt: string, session: ProjectSession) => {
    await workspace.assertSession(session)
    const built = generateFloorplanFromPrompt(prompt, {
      sceneId: `scene_nl_${Date.now().toString(36)}_${randomUUID().slice(0, 4)}`
    })
    const sceneRef = await workspace.saveParametricScene(built.scene, session)
    return {
      sceneRef,
      scene: built.scene,
      summary: built.summary,
      specs: built.specs
    }
  })
  ipcMain.handle('workspace:renderWalkthroughSegment', async (event, request: WalkthroughSegmentRenderRequest, session: ProjectSession) => {
    await workspace.assertSession(session)
    const { projectDir } = await workspace.getInfo()
    const commonOpts = {
      resolveProtocolBytes: resolveAssetProtocolBytes,
      toVideoPreviewUrl: toLocalVideoPreviewUrl,
      onProgress: (progress: Parameters<NonNullable<Parameters<typeof generateSeedanceFirstLastSegment>[2]['onProgress']>>[0]) => {
        if (!event.sender.isDestroyed()) {
          event.sender.send('workspace:walkthroughProgress', progress)
        }
      }
    }
    if (request.provider === 'gflow') {
      return generateGflowFirstLastSegment(request, projectDir, commonOpts)
    }
    return generateSeedanceFirstLastSegment(request, projectDir, commonOpts)
  })
  ipcMain.handle('workspace:assembleWalkthrough', async (_event, request: WalkthroughAssembleRequest, session: ProjectSession) => {
    await workspace.assertSession(session)
    const { projectDir } = await workspace.getInfo()
    const res = await assembleHomeownerWalkthrough(request, projectDir, {
      resolveProtocolBytes: resolveAssetProtocolBytes,
      toVideoPreviewUrl: toLocalVideoPreviewUrl
    })
    if (request.openFolderAfterExport !== false) {
      shell.showItemInFolder(res.hdVideoPath)
    }
    return res
  })
  ipcMain.handle('workspace:inpaintRegion', async (_event, request: InpaintRegionRequest, session: ProjectSession) => {
    await workspace.assertSession(session)
    const { projectDir } = await workspace.getInfo()
    const cfg = gateway.getConfig()
    return executeInpaintRegion(request, projectDir, {
      magpieEndpoint: cfg.gptPoolEndpoint,
      resolveProtocolBytes: resolveAssetProtocolBytes,
      registerRenderAsset: async (absPngPath) => {
        const imported = await workspace.importFiles([absPngPath], 'renders', session)
        return imported[0]
      }
    })
  })
  ipcMain.handle('workspace:colorizeCadDrawing', async (_event, request: CadColorizeRequest, session: ProjectSession) => {
    await workspace.assertSession(session)
    const { projectDir } = await workspace.getInfo()
    const gatewayConfig = gateway.getConfig()
    return colorizeCadLineDrawing(request, projectDir, {
      resolveProtocolBytes: resolveAssetProtocolBytes,
      registerRenderAsset: async (absPngPath, displayName) => {
        let fileToImport = absPngPath
        let tempStageDir: string | null = null
        try {
          if (displayName && displayName.trim()) {
            const safeDisplay = displayName.trim().replace(/[\\/]/g, '_')
            const targetName = safeDisplay.toLowerCase().endsWith('.png') ? safeDisplay : `${safeDisplay}.png`
            if (!absPngPath.endsWith(`/${targetName}`) && !absPngPath.endsWith(`\\${targetName}`)) {
              tempStageDir = mkdtempSync(join(tmpdir(), 'dw-cad-colorize-reg-'))
              const stagedPath = join(tempStageDir, targetName)
              copyFileSync(absPngPath, stagedPath)
              fileToImport = stagedPath
            }
          }
          const imported = await workspace.importFiles([fileToImport], 'renders', session)
          return imported[0]
        } finally {
          if (tempStageDir) {
            try {
              rmSync(tempStageDir, { recursive: true, force: true })
            } catch {
              // best-effort temp cleanup
            }
          }
        }
      },
      gatewayConfig
    })
  })
  ipcMain.handle('workspace:exportSopReport', async (_event, request: SopReportExportRequest, session: ProjectSession) => {
    await workspace.assertSession(session)
    const { projectDir } = await workspace.getInfo()
    const res = exportSopDeliveryReport(
      { projectTitle: request.projectTitle, sopState: request.sopState },
      projectDir
    )
    if (request.openInBrowser !== false) {
      await shell.openPath(res.htmlPath)
    }
    return res
  })
  ipcMain.handle('workspace:extractDocxText', async (_event, request: ExtractDocxTextRequest): Promise<ExtractDocxTextResult> => {
    const MAX_DOCX_BYTES = 15 * 1024 * 1024
    const fileName = typeof request?.fileName === 'string' ? request.fileName.trim() : ''
    const rawBase64 = typeof request?.base64 === 'string' ? request.base64.trim() : ''
    if (!rawBase64) {
      throw new Error('上传的文件内容为空，请重新选择问卷文档')
    }
    const base64Payload = rawBase64.replace(/^data:[^;]+;base64,/i, '').replace(/\s+/g, '')
    if (base64Payload.length > Math.ceil((MAX_DOCX_BYTES * 4) / 3) + 16) {
      throw new Error('文件大小超过 15 MB 上限，请精简后重试')
    }
    const buffer = Buffer.from(base64Payload, 'base64')
    if (buffer.byteLength === 0) {
      throw new Error('无法解码文件内容，请确认文档未损坏')
    }
    if (buffer.byteLength > MAX_DOCX_BYTES) {
      throw new Error('文件大小超过 15 MB 上限，请精简后重试')
    }
    if (/\.(txt|md|markdown)$/i.test(fileName)) {
      return {
        text: buffer.toString('utf-8').replace(/^\uFEFF/, ''),
        warnings: []
      }
    }
    if (/\.doc$/i.test(fileName)) {
      throw new Error('暂仅支持 Word .docx 格式（不支持旧版 .doc 二进制文档），请另存为 .docx 或直接粘贴问卷正文')
    }
    try {
      const res = await mammoth.extractRawText({ buffer })
      return {
        text: res.value,
        warnings: res.messages.map((m) => m.message)
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      throw new Error(`解析 .docx 问卷失败：${msg}`)
    }
  })
  ipcMain.handle('assets:searchOpenLibrary', async (_event, request: OpenAssetSearchRequest) => {
    return searchOpenAssetLibrary(request)
  })
  ipcMain.handle('assets:resolveOpenAssetImage', async (_event, remoteUrl: string) => {
    return resolveOpenAssetImageDataUrl(remoteUrl, app.getPath('userData'))
  })
  ipcMain.handle('assets:listInspirationGallery', () => {
    return listInspirationGallery(app.getPath('userData'))
  })
  ipcMain.handle('assets:saveToInspirationGallery', async (_event, request: SaveInspirationRequest) => {
    return saveToInspirationGallery(request, app.getPath('userData'), resolveAssetProtocolBytes)
  })
  ipcMain.handle('workspace:revealInFinder', (_event, filePath: unknown) => {
    if (typeof filePath !== 'string' || filePath.trim().length === 0 || !existsSync(filePath)) return false
    shell.showItemInFolder(filePath)
    return true
  })

  ipcMain.handle('gateway:getConfig', () => gateway.getConfig())
  ipcMain.handle('gateway:updateConfig', (_event, partial: Partial<GatewayConfig>) => {
    return gateway.updateConfig(partial)
  })
  ipcMain.handle('gateway:probeComfyUI', () => probeComfyUI(gateway.getConfig().comfyuiEndpoint))
  ipcMain.handle('gateway:probeSeedance', (_event, apiKeyOverride?: string) => probeSeedance(apiKeyOverride))
  ipcMain.handle('gateway:probeGflow', () => probeGflow())
  ipcMain.handle('gateway:saveSeedanceKey', (_event, apiKey: string) => {
    saveLocalSeedanceKey(apiKey)
    return true
  })
  ipcMain.handle('gateway:listSkills', () => gateway.listSkills())
  ipcMain.handle('gateway:cancelAgentTask', (_event, taskId: string) => gateway.cancelAgentTask(taskId))
  ipcMain.handle('gateway:runAgentTask', async (event, request: AgentTaskRequest) => {
    const session = request.session ?? await workspace.getInfo()
    await workspace.assertSession(session)
    const result = await gateway.runAgentTask({ ...request, session }, (progressEvent) => {
      if (!event.sender.isDestroyed()) {
        event.sender.send('gateway:agentProgress', progressEvent)
      }
    })
    await workspace.assertSession(session)
    return result
  })
  ipcMain.handle('gateway:testMagpieImage', (_event, prompt: string) => gateway.testMagpieImage(prompt))
  ipcMain.handle('gateway:generateImages', async (_event, request: GenerateImagesRequest) => {
    if (request.renderBundleRef !== undefined && !request.session) {
      throw new Error('A project session is required to consume a render bundle')
    }
    const session = request.session ?? await workspace.getInfo()
    await workspace.assertSession(session)
    const result = await gateway.generateImages({ ...request, session })
    await workspace.assertSession(session)
    return result
  })
}

if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  app.on('second-instance', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      if (mainWindow.isMinimized()) mainWindow.restore()
      mainWindow.focus()
    } else if (app.isReady()) {
      createWindow()
    }
  })
  protocol.registerSchemesAsPrivileged([
    {
      scheme: ASSET_PREVIEW_SCHEME,
      privileges: {
        standard: true,
        secure: true,
        supportFetchAPI: true,
        corsEnabled: true,
        stream: true
      }
    }
  ])
  app.whenReady().then(() => {
    const iconPath = resolveAppIconPath()
    if (process.platform === 'darwin' && iconPath && app.dock) {
      app.dock.setIcon(nativeImage.createFromPath(iconPath))
    }
    protocol.handle(ASSET_PREVIEW_SCHEME, serveAssetPreview)
    registerIpcHandlers()
    createWindow()

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow()
    })
  })
}

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit()
  }
})
