import { app, BrowserWindow, dialog, ipcMain, nativeImage, protocol, shell } from 'electron'
import { randomUUID } from 'node:crypto'
import { copyFileSync, createReadStream, existsSync, mkdtempSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { isAbsolute, join, relative, resolve } from 'node:path'
import { Readable } from 'node:stream'
import mammoth from 'mammoth'
import type {
  AgentTaskRequest, AssetCategory, AssetPreview, AssetPreviewKind, CadColorizeRequest,
  ClientQuestionnaireExportRequest, ClientReviewPackExportRequest, ExcelQuoteExportRequest,
  ExtractDocxTextRequest, ExtractDocxTextResult, GatewayConfig, GenerateImagesRequest,
  InpaintRegionRequest, JianyingDraftExportRequest, LoadSampleVillaResult, OpenAssetSearchRequest,
  PanoramaTourExportRequest, PptxDeckExportRequest, PresentationExportRequest, ProjectSession,
  RenderChannelPayload, RenderChannelType, SaveDataUrlAssetRequest, SaveDataUrlAssetResult,
  SaveInspirationRequest, SopReportExportRequest, WalkthroughAssembleRequest,
  WalkthroughSegmentProgressEvent, WalkthroughSegmentRenderRequest
} from '../shared/bridgeApi'
import type { FloorplanSceneIR, PlanAsset, PlanAssetRef, RenderBundle, RenderBundleRef, ScenePatch, SceneRef } from '../shared/sceneContract'
import { generateFloorplanFromPrompt } from '../shared/geometry/nlSceneGenerator'
import { listInspirationGallery, resolveOpenAssetImageDataUrl, saveToInspirationGallery, searchOpenAssetLibrary } from './assets/openAssetClient'
import { probeBlender } from './blender/headlessRunner'
import { exportDraftSealCad, probeDraftSeal } from './cad/draftsealBridge'
import { exportExcelQuotationAndBom } from './cad/excelQuoteBuilder'
import { probeComfyUI } from './comfyui/comfyClient'
import { ModelGateway } from './gateway'
import { colorizeCadLineDrawing } from './inpaint/cadColorizeEngine'
import { executeInpaintRegion } from './inpaint/inpaintEngine'
import { exportMobileClientQuestionnaire } from './presentation/clientQuestionnaireBuilder'
import { exportClientReviewPack } from './presentation/clientReviewPackBuilder'
import { exportPresentationHtml } from './presentation/htmlDeckBuilder'
import { exportOfflinePanoramaTour } from './presentation/panoramaTourBuilder'
import { exportEditablePptxDeck } from './presentation/pptxDeckBuilder'
import { exportSopDeliveryReport } from './presentation/sopReportBuilder'
import { detectImageMimeFromMagic } from './security/safeHttpsImageFetch'
import { generateGflowFirstLastSegment, probeGflow } from './video/gflowClient'
import { exportJianyingDraft } from './video/jianyingDraft'
import { generateSeedanceFirstLastSegment, probeSeedance, saveLocalSeedanceKey } from './video/seedanceClient'
import { assembleHomeownerWalkthrough } from './video/walkthroughAssembler'
import { ASSET_PREVIEW_SCHEME, WorkspaceManager } from './workspace'

const CORS = { 'Access-Control-Allow-Origin': '*' }
const workspace = new WorkspaceManager(join(app.getPath('documents'), 'DesignWorkbench', 'DefaultProject'), {
  scriptPath: app.isPackaged ? join(process.resourcesPath, 'blender', 'blender_build_scene.py') : join(__dirname, '../../scripts/blender_build_scene.py')
})
const gateway = new ModelGateway(
  (ref, session) => { if (!session) throw new Error('A project session is required to consume a render bundle'); return workspace.readRenderBundle(ref, session) },
  undefined,
  undefined,
  (ref, type, session) => (session ? workspace.readRenderChannel(ref, type, session) : Promise.resolve(null))
)
let mainWindow: BrowserWindow | null = null

async function withTempDir<T>(prefix: string, fn: (dir: string) => Promise<T>): Promise<T> {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  try { return await fn(dir) } finally { try { rmSync(dir, { recursive: true, force: true }) } catch { /* ignore */ } }
}

async function readAssetPreview(ref: PlanAssetRef, session: ProjectSession, kind: AssetPreviewKind = 'thumbnail'): Promise<AssetPreview | null> {
  if (kind === 'preview') return workspace.readAssetPreview(ref, session)
  if (kind !== 'thumbnail') throw new Error('Unknown preview kind')
  const bitmap = await workspace.getBitmapPath(ref, session)
  if (!bitmap) return null
  const scale = Math.min(1, 512 / Math.max(bitmap.width, bitmap.height))
  const width = Math.max(1, Math.round(bitmap.width * scale)), height = Math.max(1, Math.round(bitmap.height * scale))
  let thumb = nativeImage.createEmpty()
  if (process.platform === 'darwin' || process.platform === 'win32') {
    thumb = await nativeImage.createThumbnailFromPath(bitmap.path, { width, height }).catch(() => nativeImage.createEmpty())
  }
  if (thumb.isEmpty() && bitmap.width * bitmap.height <= 16_000_000) thumb = nativeImage.createFromPath(bitmap.path)
  await workspace.assertSession(session)
  if (thumb.isEmpty()) return null
  const sz = thumb.getSize(), fit = Math.min(1, 512 / Math.max(sz.width, sz.height))
  const fitted = fit < 1 ? thumb.resize({ width: Math.max(1, Math.round(sz.width * fit)), height: Math.max(1, Math.round(sz.height * fit)) }) : thumb
  return { bytes: new Uint8Array(fitted.toPNG()), mimeType: 'image/png' }
}

const toLocalVideoPreviewUrl = (absPath: string): string =>
  `${ASSET_PREVIEW_SCHEME}://local-video/${Buffer.from(absPath, 'utf-8').toString('base64url')}`

async function resolveVerifiedProjectDir(session: ProjectSession | undefined, requireSession = true): Promise<string> {
  const info = await workspace.getInfo()
  if (!info?.projectDir) throw new Error('未找到活动项目工作区目录，请先打开或创建项目')
  if (requireSession || session !== undefined) {
    if (!session || session.projectId !== info.projectId || session.sessionId !== info.sessionId) throw new Error('Stale project session')
    await workspace.assertSession(session)
  }
  return info.projectDir
}

async function resolveAssetProtocolBytes(rawUrl: string): Promise<{ bytes: Uint8Array; mimeType: string } | null> {
  try {
    const url = new URL(rawUrl)
    if (url.protocol !== `${ASSET_PREVIEW_SCHEME}:` && url.protocol !== 'wb-asset:') return null
    const [, session, assetId, kind] = url.pathname.split('/')
    if (!session || !assetId || (kind !== 'preview' && kind !== 'thumbnail')) return null
    const ref = { projectId: url.hostname, assetId }, projSession = { projectId: url.hostname, sessionId: Number(session) }
    return (await readAssetPreview(ref, projSession, 'preview')) ?? (kind === 'thumbnail' ? await readAssetPreview(ref, projSession, 'thumbnail') : null)
  } catch { return null }
}

const sessionResolver = (session?: ProjectSession) => async (u: string) => {
  if (session !== undefined) await workspace.assertSession(session)
  return resolveAssetProtocolBytes(u)
}

async function withVerifiedProject<T>(session: ProjectSession | undefined, requireSession: boolean, fn: (dir: string) => Promise<T> | T): Promise<T> {
  const res = await fn(await resolveVerifiedProjectDir(session, requireSession))
  if (session !== undefined) await workspace.assertSession(session)
  return res
}

async function serveLocalVideo(request: Request, encodedToken: string): Promise<Response> {
  if (request.method !== 'GET' && request.method !== 'HEAD') return new Response(null, { status: 405, headers: CORS })
  try {
    const rawPath = Buffer.from(encodedToken, 'base64url').toString('utf-8')
    if (!rawPath || rawPath.includes('\0')) return new Response(null, { status: 404, headers: CORS })
    const { projectDir } = await workspace.getInfo()
    const realRoot = realpathSync(resolve(projectDir, 'videos')), realPath = realpathSync(resolve(rawPath))
    const rel = relative(realRoot, realPath)
    if (!rel || rel.startsWith('..') || isAbsolute(rel)) return new Response(null, { status: 404, headers: CORS })
    const st = statSync(realPath)
    if (!st.isFile()) return new Response(null, { status: 404, headers: CORS })
    const total = st.size, rangeHeader = request.headers.get('range')

    if (rangeHeader) {
      const m = rangeHeader.trim().match(/^bytes=(\d*)-(\d*)$/i)
      const err416 = () => new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${total}`, 'Accept-Ranges': 'bytes', ...CORS } })
      if (!m || (!m[1] && !m[2]) || total === 0) return err416()
      let start: number, end: number
      if (!m[1] && m[2]) {
        const suffix = Number.parseInt(m[2], 10)
        if (!Number.isFinite(suffix) || suffix <= 0) return err416()
        start = Math.max(0, total - suffix); end = total - 1
      } else {
        start = Number.parseInt(m[1], 10); end = m[2] ? Math.min(total - 1, Number.parseInt(m[2], 10)) : total - 1
      }
      if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || start >= total || start > end) return err416()
      const headers = { 'Content-Type': 'video/mp4', 'Content-Range': `bytes ${start}-${end}/${total}`, 'Accept-Ranges': 'bytes', 'Content-Length': String(end - start + 1), 'Cache-Control': 'no-store', ...CORS }
      return new Response(request.method === 'HEAD' ? null : (Readable.toWeb(createReadStream(realPath, { start, end })) as unknown as BodyInit), { status: 206, headers })
    }
    const headers = { 'Content-Type': 'video/mp4', 'Accept-Ranges': 'bytes', 'Content-Length': String(total), 'Cache-Control': 'no-store', ...CORS }
    return new Response(request.method === 'HEAD' ? null : (Readable.toWeb(createReadStream(realPath)) as unknown as BodyInit), { status: 200, headers })
  } catch { return new Response(null, { status: 404, headers: CORS }) }
}

async function serveAssetPreview(request: Request): Promise<Response> {
  const url = new URL(request.url)
  if (url.hostname === 'local-video') return serveLocalVideo(request, url.pathname.replace(/^\/+/, ''))
  const [, session, assetId, kind, ...rest] = url.pathname.split('/')
  if ((request.method !== 'GET' && request.method !== 'HEAD') || rest.length || (kind !== 'preview' && kind !== 'thumbnail')) {
    return new Response(null, { status: 400, headers: CORS })
  }
  try {
    const r = await readAssetPreview({ projectId: url.hostname, assetId }, { projectId: url.hostname, sessionId: Number(session) }, kind)
    if (!r) return new Response(null, { status: 404, headers: CORS })
    const headers = { 'Content-Type': r.mimeType, 'Content-Length': String(r.bytes.byteLength), 'Cache-Control': 'no-store', ...CORS }
    return new Response(request.method === 'HEAD' ? null : new Uint8Array(r.bytes), { status: 200, headers })
  } catch { return new Response(null, { status: 404, headers: CORS }) }
}

const SAMPLE_VILLA_RENDERS: ReadonlyArray<[string, string]> = [
  ['insp_01_foyer_axis.jpg', '01_入户玄关轴线.jpg'], ['insp_02_open_ldk.jpg', '02_客厅LDK横厅主视角.jpg'],
  ['insp_04_dining_round_table.jpg', '03_餐厅黑白根圆桌与吊灯.jpg'], ['insp_05_modern_kitchen.jpg', '04_中西双厨开放岛台.jpg'],
  ['insp_09_master_suite_3f.jpg', '05_顶层静奢主卧套房.jpg'], ['insp_16_courtyard_dusk.jpg', '06_暮色下沉庭院景观.jpg']
]

function resolveBundledInspirationDir(): string | null {
  const res = process.resourcesPath || '', appPath = app.getAppPath()
  const cands = app.isPackaged
    ? [join(res, 'inspiration'), join(res, 'resources', 'inspiration'), join(appPath, 'resources', 'inspiration'), join(__dirname, '../../resources/inspiration')]
    : [join(appPath, 'resources', 'inspiration'), join(__dirname, '../../resources/inspiration'), join(process.cwd(), 'resources', 'inspiration'), join(res, 'inspiration')]
  return cands.find((d) => d && existsSync(d)) ?? null
}

const resolveAppIconPath = (): string | undefined =>
  [join(__dirname, '../../build/icon.png'), join(process.resourcesPath || '', 'build/icon.png')].find((p) => existsSync(p))

function createWindow(): void {
  const iconPath = resolveAppIconPath(), isMac = process.platform === 'darwin'
  const win = new BrowserWindow({
    width: 1480, height: 920, minWidth: 1180, minHeight: 740, show: false,
    ...(iconPath ? { icon: iconPath } : {}),
    backgroundColor: '#09090b', titleBarStyle: isMac ? 'hiddenInset' : 'default',
    ...(isMac ? { trafficLightPosition: { x: 16, y: 17 }, vibrancy: 'under-window' as const, visualEffectState: 'active' as const } : {}),
    autoHideMenuBar: true,
    webPreferences: { preload: join(__dirname, '../preload/index.js'), sandbox: false, contextIsolation: true }
  })
  mainWindow = win
  win.on('closed', () => { if (mainWindow === win) mainWindow = null })
  win.on('ready-to-show', () => win.show())
  win.webContents.setWindowOpenHandler((d) => { if (/^https?:\/\//i.test(d.url)) void shell.openExternal(d.url); return { action: 'deny' } })
  if (process.env['ELECTRON_RENDERER_URL']) win.loadURL(process.env['ELECTRON_RENDERER_URL'])
  else win.loadFile(join(__dirname, '../renderer/index.html'))
}

function registerIpcHandlers(): void {
  ipcMain.handle('workspace:getInfo', () => workspace.getInfo())
  ipcMain.handle('workspace:getSnapshot', (_e, s?: ProjectSession) => workspace.getSnapshot(s))
  ipcMain.handle('workspace:openFolder', async () => (await shell.openPath((await workspace.getInfo()).projectDir)) === '')
  ipcMain.handle('workspace:selectProjectDir', async () => {
    const s = await workspace.getInfo(), r = await dialog.showOpenDialog({ properties: ['openDirectory', 'createDirectory'] })
    return r.canceled || r.filePaths.length === 0 ? null : workspace.selectProjectDir(r.filePaths[0], s)
  })
  ipcMain.handle('workspace:importImage', async (_e, cat: AssetCategory, s: ProjectSession) => {
    await workspace.assertSession(s)
    const r = await dialog.showOpenDialog({ properties: ['openFile', 'multiSelections'], filters: [{ name: 'Images & CAD', extensions: ['png', 'jpg', 'jpeg', 'webp', 'dwg', 'dxf'] }] })
    return r.canceled || r.filePaths.length === 0 ? [] : workspace.importFiles(r.filePaths, cat, s)
  })
  ipcMain.handle('workspace:importDxf', async (_e, s: ProjectSession) => {
    await workspace.assertSession(s)
    const r = await dialog.showOpenDialog({ properties: ['openFile'], filters: [{ name: 'DXF', extensions: ['dxf'] }] })
    return r.canceled || r.filePaths.length === 0 ? null : workspace.importDxf(r.filePaths[0], s)
  })
  ipcMain.handle('workspace:loadSampleVillaProject', async (_e, s: ProjectSession): Promise<LoadSampleVillaResult> => {
    await workspace.assertSession(s)
    const dir = resolveBundledInspirationDir()
    if (!dir) throw new Error('未找到内置样板别墅效果图资源目录 (resources/inspiration)')
    return withTempDir('dw-sample-villa-', async (stage) => {
      const paths = SAMPLE_VILLA_RENDERS.flatMap(([srcName, dstName]) => {
        const src = join(dir, srcName), dst = join(stage, dstName)
        if (!existsSync(src)) return []
        copyFileSync(src, dst)
        return [dst]
      })
      if (paths.length === 0) return { importedCount: 0, skippedCount: 0, totalAssets: (await workspace.getSnapshot(s)).assets.length }
      const r = await workspace.importFilesIfMissingByName(paths, 'renders', s)
      return { importedCount: r.imported.length, skippedCount: r.skippedCount, totalAssets: r.totalAssets }
    })
  })
  ipcMain.handle('workspace:probeBlender', () => probeBlender())
  ipcMain.handle('workspace:exportBlender', (_e, sc: FloorplanSceneIR, s: ProjectSession) => workspace.exportBlender(sc, s))
  ipcMain.handle('workspace:listBlenderJobs', (_e, s: ProjectSession) => workspace.listBlenderJobs(s))
  ipcMain.handle('workspace:cancelBlenderExport', (_e, id: string, s: ProjectSession) => workspace.cancelBlenderExport(id, s))
  ipcMain.handle('workspace:saveCanvas', (_e, p: unknown, s: ProjectSession) => workspace.saveCanvasState(p, s))
  ipcMain.handle('workspace:loadCanvas', (_e, s: ProjectSession) => workspace.loadCanvasState(s))
  ipcMain.handle('workspace:readAssetPreview', (_e, ref: PlanAssetRef, s: ProjectSession, k?: AssetPreviewKind) => readAssetPreview(ref, s, k))
  ipcMain.handle('workspace:savePlanAsset', (_e, a: PlanAsset, s: ProjectSession) => workspace.savePlanAsset(a, s))
  ipcMain.handle('workspace:readPlanAsset', (_e, ref: PlanAssetRef, s: ProjectSession) => workspace.readPlanAsset(ref, s))
  ipcMain.handle('workspace:saveScene', (_e, sc: FloorplanSceneIR, s: ProjectSession) => workspace.saveScene(sc, s))
  ipcMain.handle('workspace:readScene', (_e, ref: SceneRef, s: ProjectSession) => workspace.readScene(ref, s))
  ipcMain.handle('workspace:commitScenePatch', (_e, id: string, p: ScenePatch, s: ProjectSession) => workspace.commitScenePatch(id, p, s))
  ipcMain.handle('workspace:saveRenderBundle', (_e, b: RenderBundle, p: RenderChannelPayload[], s: ProjectSession) => workspace.saveRenderBundle(b, p, s))
  ipcMain.handle('workspace:readRenderBundle', (_e, ref: RenderBundleRef, s: ProjectSession) => workspace.readRenderBundle(ref, s))
  ipcMain.handle('workspace:readRenderChannel', (_e, ref: RenderBundleRef, t: RenderChannelType, s: ProjectSession) => workspace.readRenderChannel(ref, t, s))
  ipcMain.handle('workspace:exportJianyingDraft', (_e, req: JianyingDraftExportRequest, s: ProjectSession) =>
    withVerifiedProject(s, true, (dir) => exportJianyingDraft(req, dir)))
  ipcMain.handle('workspace:exportPresentationHtml', async (_e, req: PresentationExportRequest, s: ProjectSession) => {
    const r = await withVerifiedProject(s, true, (dir) => exportPresentationHtml(req, dir, { resolveProtocolBytes: sessionResolver(s) }))
    if (req.openInBrowser !== false) await shell.openPath(r.filePath)
    return r
  })
  ipcMain.handle('workspace:exportEditablePptx', async (_e, req: PptxDeckExportRequest, s: ProjectSession) => {
    const r = await withVerifiedProject(s, true, (dir) => exportEditablePptxDeck(req, dir, { resolveProtocolBytes: sessionResolver(s) }))
    shell.showItemInFolder(r.pptxPath)
    return r
  })
  ipcMain.handle('workspace:exportExcelQuote', async (_e, req: ExcelQuoteExportRequest, s: ProjectSession) => {
    const r = await withVerifiedProject(s, true, (dir) => exportExcelQuotationAndBom(req, dir))
    shell.showItemInFolder(r.xlsxPath)
    return r
  })
  ipcMain.handle('workspace:exportPanoramaTour', async (_e, req: PanoramaTourExportRequest, s: ProjectSession) => {
    const r = await withVerifiedProject(s, true, (dir) => exportOfflinePanoramaTour(req, dir, { resolveProtocolBytes: sessionResolver(s) }))
    if (req.openInBrowser !== false) await shell.openPath(r.htmlPath)
    shell.showItemInFolder(r.htmlPath)
    return r
  })
  ipcMain.handle('workspace:probeDraftSeal', () => probeDraftSeal())
  ipcMain.handle('workspace:exportDraftSealCad', (_e, sc: FloorplanSceneIR, s: ProjectSession, intent?: string, sheets?: Array<'plan' | 'demolition' | 'mep' | 'ceiling'>) =>
    withVerifiedProject(s, true, (dir) => exportDraftSealCad(sc, dir, intent, undefined, sheets)))
  ipcMain.handle('workspace:generateSceneFromPrompt', async (_e, prompt: string, s: ProjectSession) => {
    await workspace.assertSession(s)
    const built = generateFloorplanFromPrompt(prompt, { sceneId: `scene_nl_${Date.now().toString(36)}_${randomUUID().slice(0, 4)}` })
    return { sceneRef: await workspace.saveParametricScene(built.scene, s), scene: built.scene, summary: built.summary, specs: built.specs }
  })
  ipcMain.handle('workspace:renderWalkthroughSegment', async (event, req: WalkthroughSegmentRenderRequest, s: ProjectSession) => {
    const projectDir = await resolveVerifiedProjectDir(s, true)
    const opts = {
      resolveProtocolBytes: resolveAssetProtocolBytes, toVideoPreviewUrl: toLocalVideoPreviewUrl,
      onProgress: (ev: WalkthroughSegmentProgressEvent) => {
        if (!event.sender.isDestroyed()) event.sender.send('workspace:walkthroughProgress', { ...ev, projectId: s.projectId, sessionId: s.sessionId, clientRunId: req.clientRunId })
      }
    }
    return req.provider === 'gflow' ? generateGflowFirstLastSegment(req, projectDir, opts) : generateSeedanceFirstLastSegment(req, projectDir, opts)
  })
  ipcMain.handle('workspace:assembleWalkthrough', async (_e, req: WalkthroughAssembleRequest, s: ProjectSession) => {
    const r = await withVerifiedProject(s, true, (dir) => assembleHomeownerWalkthrough(req, dir, { resolveProtocolBytes: sessionResolver(s), toVideoPreviewUrl: toLocalVideoPreviewUrl }))
    if (req.openFolderAfterExport !== false) shell.showItemInFolder(r.hdVideoPath)
    return r
  })
  ipcMain.handle('workspace:inpaintRegion', (_e, req: InpaintRegionRequest, s: ProjectSession) =>
    withVerifiedProject(s, true, (dir) => executeInpaintRegion(req, dir, {
      magpieEndpoint: gateway.getConfig().gptPoolEndpoint, resolveProtocolBytes: sessionResolver(s),
      registerRenderAsset: async (p) => { await workspace.assertSession(s); return (await workspace.importFiles([p], 'renders', s))[0] }
    })))
  ipcMain.handle('workspace:colorizeCadDrawing', (_e, req: CadColorizeRequest, s: ProjectSession) =>
    withVerifiedProject(s, true, (dir) => colorizeCadLineDrawing(req, dir, {
      resolveProtocolBytes: sessionResolver(s), gatewayConfig: gateway.getConfig(),
      registerRenderAsset: async (p, name) => {
        await workspace.assertSession(s)
        const safe = name?.trim().replace(/[\\/]/g, '_')
        const target = safe ? (safe.toLowerCase().endsWith('.png') ? safe : `${safe}.png`) : ''
        if (!target || p.endsWith(`/${target}`) || p.endsWith(`\\${target}`)) return (await workspace.importFiles([p], 'renders', s))[0]
        return withTempDir('dw-cad-colorize-reg-', async (stage) => { const dst = join(stage, target); copyFileSync(p, dst); return (await workspace.importFiles([dst], 'renders', s))[0] })
      }
    })))
  ipcMain.handle('workspace:exportSopReport', async (_e, req: SopReportExportRequest, s: ProjectSession) => {
    const r = await withVerifiedProject(s, true, (dir) => exportSopDeliveryReport({
      projectTitle: req.projectTitle, sopState: req.sopState, brandProfile: req.brandProfile,
      budgetTradeoffs: req.budgetTradeoffs, siteSurveyPins: req.siteSurveyPins, floorplanImageUrl: req.floorplanImageUrl
    }, dir))
    if (req.openInBrowser !== false) await shell.openPath(r.htmlPath)
    return r
  })
  ipcMain.handle('workspace:exportClientQuestionnaire', (_e, req: ClientQuestionnaireExportRequest, s?: ProjectSession) =>
    withVerifiedProject(s, false, (dir) => exportMobileClientQuestionnaire(req, dir)))
  ipcMain.handle('workspace:exportClientReviewPack', (_e, req: ClientReviewPackExportRequest, s?: ProjectSession) =>
    withVerifiedProject(s, false, (dir) => exportClientReviewPack(req, dir, { resolveProtocolBytes: sessionResolver(s) })))
  ipcMain.handle('workspace:saveDataUrlAsset', async (_e, req: SaveDataUrlAssetRequest): Promise<SaveDataUrlAssetResult> => {
    const MAX = 20 * 1024 * 1024, info = await workspace.getInfo()
    if (!info?.projectDir) throw new Error('未找到活动项目工作区目录，请先打开或创建项目')
    const m = (typeof req?.dataUrl === 'string' ? req.dataUrl.trim() : '').match(/^data:image\/[a-z0-9+.-]+;base64,([A-Za-z0-9+/=\s]+)$/i)
    if (!m?.[1]) throw new Error('无效的图片 Data URL 格式（需为 data:image/*;base64,...）')
    const b64 = m[1].replace(/\s+/g, '')
    if (b64.length > Math.ceil((MAX * 4) / 3) + 16) throw new Error('图片体积超过 20 MB 上限，请压缩后重试')
    const buf = Buffer.from(b64, 'base64')
    if (buf.length === 0 || buf.length > MAX) throw new Error('图片内容为空或体积超过 20 MB 上限')
    const mime = detectImageMimeFromMagic(buf)
    if (!mime) throw new Error('文件内容校验失败：非有效图片字节头，已拒绝导入')
    const ext = ({ 'image/png': '.png', 'image/jpeg': '.jpg', 'image/webp': '.webp' } as Record<string, string>)[mime]
    if (!ext) throw new Error(`暂不支持导入 ${mime} 格式到项目资产库，仅支持 PNG / JPEG / WebP`)
    const base = (typeof req?.fileName === 'string' ? req.fileName : 'asset')
      .replace(/[\u0000-\u001f\u007f]/g, '').replace(/[\\/]+/g, '_').replace(/\.\.+/g, '_').replace(/[^\w\u4e00-\u9fa5.-]+/g, '_')
      .replace(/^\.+/, '').replace(/\.(png|jpe?g|webp|gif|svg)$/i, '').replace(/^_+|_+$/g, '').slice(0, 64) || 'asset'
    const cat: AssetCategory = req?.kind === 'cad' ? 'floorplans' : 'renders'
    return withTempDir('dw-dataurl-asset-', async (dir) => {
      const p = join(dir, `${base}${ext}`)
      writeFileSync(p, buf)
      const [asset] = await workspace.importFiles([p], cat, { projectId: info.projectId, sessionId: info.sessionId })
      if (!asset) throw new Error('导入图片资产失败：未生成资产索引记录')
      return { assetId: asset.id, fileName: asset.name, previewUrl: `${ASSET_PREVIEW_SCHEME}://${info.projectId}/${info.sessionId}/${asset.id}/preview`, storedPath: join(info.projectDir, cat, `${asset.id}${ext}`) }
    })
  })
  ipcMain.handle('workspace:extractDocxText', async (_e, req: ExtractDocxTextRequest): Promise<ExtractDocxTextResult> => {
    const MAX = 15 * 1024 * 1024, fileName = typeof req?.fileName === 'string' ? req.fileName.trim() : ''
    const rawB64 = typeof req?.base64 === 'string' ? req.base64.trim() : ''
    if (!rawB64) throw new Error('上传的文件内容为空，请重新选择问卷文档')
    const payload = rawB64.replace(/^data:[^;]+;base64,/i, '').replace(/\s+/g, '')
    if (payload.length > Math.ceil((MAX * 4) / 3) + 16) throw new Error('文件大小超过 15 MB 上限，请精简后重试')
    const buffer = Buffer.from(payload, 'base64')
    if (buffer.byteLength === 0) throw new Error('无法解码文件内容，请确认文档未损坏')
    if (buffer.byteLength > MAX) throw new Error('文件大小超过 15 MB 上限，请精简后重试')
    if (/\.(txt|md|markdown)$/i.test(fileName)) return { text: buffer.toString('utf-8').replace(/^\uFEFF/, ''), warnings: [] }
    if (/\.doc$/i.test(fileName)) throw new Error('暂仅支持 Word .docx 格式（不支持旧版 .doc 二进制文档），请另存为 .docx 或直接粘贴问卷正文')
    try {
      const res = await mammoth.extractRawText({ buffer })
      return { text: res.value, warnings: res.messages.map((m) => m.message) }
    } catch (err) { throw new Error(`解析 .docx 问卷失败：${err instanceof Error ? err.message : String(err)}`) }
  })
  ipcMain.handle('assets:searchOpenLibrary', (_e, req: OpenAssetSearchRequest) => searchOpenAssetLibrary(req))
  ipcMain.handle('assets:resolveOpenAssetImage', (_e, url: string) => resolveOpenAssetImageDataUrl(url, app.getPath('userData')))
  ipcMain.handle('assets:listInspirationGallery', () => listInspirationGallery(app.getPath('userData')))
  ipcMain.handle('assets:saveToInspirationGallery', (_e, req: SaveInspirationRequest) => saveToInspirationGallery(req, app.getPath('userData'), resolveAssetProtocolBytes))
  ipcMain.handle('workspace:revealInFinder', (_e, p: unknown) => {
    if (typeof p !== 'string' || !p.trim() || !existsSync(p)) return false
    shell.showItemInFolder(p); return true
  })

  ipcMain.handle('gateway:getConfig', () => gateway.getConfig())
  ipcMain.handle('gateway:updateConfig', (_e, partial: Partial<GatewayConfig>) => gateway.updateConfig(partial))
  ipcMain.handle('gateway:probeComfyUI', () => probeComfyUI(gateway.getConfig().comfyuiEndpoint))
  ipcMain.handle('gateway:probeSeedance', (_e, k?: string) => probeSeedance(k))
  ipcMain.handle('gateway:probeGflow', () => probeGflow())
  ipcMain.handle('gateway:saveSeedanceKey', (_e, k: string) => { saveLocalSeedanceKey(k); return true })
  ipcMain.handle('gateway:listSkills', () => gateway.listSkills())
  ipcMain.handle('gateway:cancelAgentTask', (_e, id: string) => gateway.cancelAgentTask(id))
  ipcMain.handle('gateway:runAgentTask', async (event, req: AgentTaskRequest) => {
    const s = req.session ?? (await workspace.getInfo())
    await workspace.assertSession(s)
    const r = await gateway.runAgentTask({ ...req, session: s }, (ev) => { if (!event.sender.isDestroyed()) event.sender.send('gateway:agentProgress', ev) })
    await workspace.assertSession(s)
    return r
  })
  ipcMain.handle('gateway:testMagpieImage', (_e, prompt: string) => gateway.testMagpieImage(prompt))
  ipcMain.handle('gateway:generateImages', async (_e, req: GenerateImagesRequest) => {
    if (req.renderBundleRef !== undefined && !req.session) throw new Error('A project session is required to consume a render bundle')
    const s = req.session ?? (await workspace.getInfo())
    await workspace.assertSession(s)
    const r = await gateway.generateImages({ ...req, session: s })
    await workspace.assertSession(s)
    return r
  })
}

if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  app.on('second-instance', () => {
    if (mainWindow && !mainWindow.isDestroyed()) { if (mainWindow.isMinimized()) mainWindow.restore(); mainWindow.focus() }
    else if (app.isReady()) createWindow()
  })
  protocol.registerSchemesAsPrivileged([{
    scheme: ASSET_PREVIEW_SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true }
  }])
  app.whenReady().then(() => {
    const icon = resolveAppIconPath()
    if (process.platform === 'darwin' && icon && app.dock) app.dock.setIcon(nativeImage.createFromPath(icon))
    protocol.handle(ASSET_PREVIEW_SCHEME, serveAssetPreview)
    registerIpcHandlers()
    createWindow()
    app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow() })
  })
}
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit() })
