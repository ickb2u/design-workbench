import { app, BrowserWindow, ipcMain, dialog, shell } from 'electron'
import { join } from 'path'
import { WorkspaceManager } from './workspace'
import { ModelGateway } from './gateway'

const workspace = new WorkspaceManager()
const gateway = new ModelGateway()

function createWindow(): void {
  const mainWindow = new BrowserWindow({
    width: 1480,
    height: 920,
    minWidth: 1180,
    minHeight: 740,
    show: false,
    backgroundColor: '#0a0b0f',
    titleBarStyle: process.platform === 'darwin' ? 'hiddenInset' : 'default',
    autoHideMenuBar: true,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: false,
      contextIsolation: true
    }
  })

  mainWindow.on('ready-to-show', () => {
    mainWindow.show()
  })

  mainWindow.webContents.setWindowOpenHandler((details) => {
    shell.openExternal(details.url)
    return { action: 'deny' }
  })

  if (process.env['ELECTRON_RENDERER_URL']) {
    mainWindow.loadURL(process.env['ELECTRON_RENDERER_URL'])
  } else {
    mainWindow.loadFile(join(__dirname, '../renderer/index.html'))
  }
}

function registerIpcHandlers(): void {
  ipcMain.handle('workspace:getInfo', () => workspace.getInfo())
  ipcMain.handle('workspace:openFolder', () => {
    shell.openPath(workspace.getProjectDir())
    return true
  })
  ipcMain.handle('workspace:selectProjectDir', async () => {
    const res = await dialog.showOpenDialog({
      properties: ['openDirectory', 'createDirectory']
    })
    if (res.canceled || res.filePaths.length === 0) return null
    return workspace.setProjectDir(res.filePaths[0])
  })
  ipcMain.handle('workspace:importImage', async (_event, category: string) => {
    const res = await dialog.showOpenDialog({
      properties: ['openFile', 'multiSelections'],
      filters: [{ name: 'Images & CAD', extensions: ['png', 'jpg', 'jpeg', 'webp', 'dwg', 'dxf'] }]
    })
    if (res.canceled || res.filePaths.length === 0) return []
    return workspace.importFiles(res.filePaths, category)
  })
  ipcMain.handle('workspace:saveCanvas', (_event, payload: unknown) => {
    return workspace.saveCanvasState(payload)
  })
  ipcMain.handle('workspace:loadCanvas', () => {
    return workspace.loadCanvasState()
  })

  ipcMain.handle('gateway:getConfig', () => gateway.getConfig())
  ipcMain.handle('gateway:updateConfig', (_event, partial: Record<string, unknown>) => {
    return gateway.updateConfig(partial)
  })
  ipcMain.handle('gateway:runAgentTask', (_event, request: { prompt: string; skill?: string; attachments?: string[] }) => {
    return gateway.runAgentTask(request)
  })
  ipcMain.handle('gateway:generateImages', (_event, request: { prompt: string; count: number; ratio: string; model: string; nodeType: string }) => {
    return gateway.generateImages(request)
  })
}

app.whenReady().then(() => {
  registerIpcHandlers()
  createWindow()

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit()
  }
})
