import { contextBridge, ipcRenderer } from 'electron'
import type {
  AgentProgressEvent, GeneratedImage, GenerateImagesRequest, GenerateImagesResult,
  LegacyGenerateImagesRequest, ProjectSession, WalkthroughSegmentProgressEvent, WorkbenchBridgeApi
} from '../shared/bridgeApi'

function generateImages(request: LegacyGenerateImagesRequest): Promise<GeneratedImage[]>
function generateImages(request: GenerateImagesRequest & { session: ProjectSession }): Promise<GenerateImagesResult>
async function generateImages(request: GenerateImagesRequest): Promise<GeneratedImage[] | GenerateImagesResult> {
  const result: GenerateImagesResult = await ipcRenderer.invoke('gateway:generateImages', request)
  return request.session ? result : result.images
}

const api: WorkbenchBridgeApi = {
  workspace: {
    getInfo: () => ipcRenderer.invoke('workspace:getInfo'),
    getSnapshot: (session) => ipcRenderer.invoke('workspace:getSnapshot', session),
    openFolder: () => ipcRenderer.invoke('workspace:openFolder'),
    selectProjectDir: () => ipcRenderer.invoke('workspace:selectProjectDir'),
    importImage: (category, session) => ipcRenderer.invoke('workspace:importImage', category, session),
    importDxf: (session) => ipcRenderer.invoke('workspace:importDxf', session),
    loadSampleVillaProject: (session: ProjectSession) => ipcRenderer.invoke('workspace:loadSampleVillaProject', session),
    probeBlender: () => ipcRenderer.invoke('workspace:probeBlender'),
    exportBlender: (scene, session) => ipcRenderer.invoke('workspace:exportBlender', scene, session),
    listBlenderJobs: (session) => ipcRenderer.invoke('workspace:listBlenderJobs', session),
    cancelBlenderExport: (jobId, session) => ipcRenderer.invoke('workspace:cancelBlenderExport', jobId, session),
    saveCanvas: (payload, session) => ipcRenderer.invoke('workspace:saveCanvas', payload, session),
    loadCanvas: (session) => ipcRenderer.invoke('workspace:loadCanvas', session),
    readAssetPreview: (ref, session, kind) => ipcRenderer.invoke('workspace:readAssetPreview', ref, session, kind),
    savePlanAsset: (asset, session) => ipcRenderer.invoke('workspace:savePlanAsset', asset, session),
    readPlanAsset: (ref, session) => ipcRenderer.invoke('workspace:readPlanAsset', ref, session),
    saveScene: (scene, session) => ipcRenderer.invoke('workspace:saveScene', scene, session),
    readScene: (ref, session) => ipcRenderer.invoke('workspace:readScene', ref, session),
    commitScenePatch: (sceneId, patch, session) => ipcRenderer.invoke('workspace:commitScenePatch', sceneId, patch, session),
    saveRenderBundle: (bundle, payloads, session) => ipcRenderer.invoke('workspace:saveRenderBundle', bundle, payloads, session),
    readRenderBundle: (ref, session) => ipcRenderer.invoke('workspace:readRenderBundle', ref, session),
    readRenderChannel: (ref, type, session) => ipcRenderer.invoke('workspace:readRenderChannel', ref, type, session),
    exportJianyingDraft: (request, session) => ipcRenderer.invoke('workspace:exportJianyingDraft', request, session),
    exportPresentationHtml: (request, session) => ipcRenderer.invoke('workspace:exportPresentationHtml', request, session),
    exportEditablePptx: (request, session) => ipcRenderer.invoke('workspace:exportEditablePptx', request, session),
    exportExcelQuote: (request, session) => ipcRenderer.invoke('workspace:exportExcelQuote', request, session),
    exportPanoramaTour: (request, session) => ipcRenderer.invoke('workspace:exportPanoramaTour', request, session),
    probeDraftSeal: () => ipcRenderer.invoke('workspace:probeDraftSeal'),
    exportDraftSealCad: (scene, session, intent, sheets) => ipcRenderer.invoke('workspace:exportDraftSealCad', scene, session, intent, sheets),
    generateSceneFromPrompt: (prompt, session) => ipcRenderer.invoke('workspace:generateSceneFromPrompt', prompt, session),
    renderWalkthroughSegment: (request, session) => ipcRenderer.invoke('workspace:renderWalkthroughSegment', request, session),
    onWalkthroughProgress: (listener) => {
      const handler = (_event: Electron.IpcRendererEvent, payload: WalkthroughSegmentProgressEvent) => listener(payload)
      ipcRenderer.on('workspace:walkthroughProgress', handler)
      return () => ipcRenderer.removeListener('workspace:walkthroughProgress', handler)
    },
    assembleWalkthrough: (request, session) => ipcRenderer.invoke('workspace:assembleWalkthrough', request, session),
    inpaintRegion: (request, session) => ipcRenderer.invoke('workspace:inpaintRegion', request, session),
    colorizeCadDrawing: (request, session) => ipcRenderer.invoke('workspace:colorizeCadDrawing', request, session),
    exportSopReport: (request, session) => ipcRenderer.invoke('workspace:exportSopReport', request, session),
    extractDocxText: (request) => ipcRenderer.invoke('workspace:extractDocxText', request),
    searchOpenAssetLibrary: (request) => ipcRenderer.invoke('assets:searchOpenLibrary', request),
    resolveOpenAssetImage: (remoteUrl) => ipcRenderer.invoke('assets:resolveOpenAssetImage', remoteUrl),
    listInspirationGallery: () => ipcRenderer.invoke('assets:listInspirationGallery'),
    saveToInspirationGallery: (request) => ipcRenderer.invoke('assets:saveToInspirationGallery', request),
    revealInFinder: (filePath) => ipcRenderer.invoke('workspace:revealInFinder', filePath),
    exportClientQuestionnaire: (request) => ipcRenderer.invoke('workspace:exportClientQuestionnaire', request),
    exportClientReviewPack: (request) => ipcRenderer.invoke('workspace:exportClientReviewPack', request),
    saveDataUrlAsset: (request) => ipcRenderer.invoke('workspace:saveDataUrlAsset', request)
  },
  gateway: {
    getConfig: () => ipcRenderer.invoke('gateway:getConfig'),
    updateConfig: (partial) => ipcRenderer.invoke('gateway:updateConfig', partial),
    listSkills: () => ipcRenderer.invoke('gateway:listSkills'),
    runAgentTask: (request) => ipcRenderer.invoke('gateway:runAgentTask', request),
    cancelAgentTask: (taskId) => ipcRenderer.invoke('gateway:cancelAgentTask', taskId),
    onAgentProgress: (listener) => {
      const handler = (_event: Electron.IpcRendererEvent, payload: AgentProgressEvent) => listener(payload)
      ipcRenderer.on('gateway:agentProgress', handler)
      return () => ipcRenderer.removeListener('gateway:agentProgress', handler)
    },
    testMagpieImage: (prompt) => ipcRenderer.invoke('gateway:testMagpieImage', prompt),
    probeComfyUI: () => ipcRenderer.invoke('gateway:probeComfyUI'),
    probeSeedance: (apiKeyOverride) => ipcRenderer.invoke('gateway:probeSeedance', apiKeyOverride),
    probeGflow: () => ipcRenderer.invoke('gateway:probeGflow'),
    saveSeedanceKey: (apiKey) => ipcRenderer.invoke('gateway:saveSeedanceKey', apiKey),
    generateImages
  }
}

contextBridge.exposeInMainWorld('workbenchApi', api)
