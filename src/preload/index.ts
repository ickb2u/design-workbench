import { contextBridge, ipcRenderer } from 'electron'

const api = {
  workspace: {
    getInfo: () => ipcRenderer.invoke('workspace:getInfo'),
    openFolder: () => ipcRenderer.invoke('workspace:openFolder'),
    selectProjectDir: () => ipcRenderer.invoke('workspace:selectProjectDir'),
    importImage: (category: string) => ipcRenderer.invoke('workspace:importImage', category),
    saveCanvas: (payload: unknown) => ipcRenderer.invoke('workspace:saveCanvas', payload),
    loadCanvas: () => ipcRenderer.invoke('workspace:loadCanvas')
  },
  gateway: {
    getConfig: () => ipcRenderer.invoke('gateway:getConfig'),
    updateConfig: (partial: Record<string, unknown>) => ipcRenderer.invoke('gateway:updateConfig', partial),
    runAgentTask: (request: { prompt: string; skill?: string; attachments?: string[] }) =>
      ipcRenderer.invoke('gateway:runAgentTask', request),
    generateImages: (request: { prompt: string; count: number; ratio: string; model: string; nodeType: string }) =>
      ipcRenderer.invoke('gateway:generateImages', request)
  }
}

contextBridge.exposeInMainWorld('workbenchApi', api)
