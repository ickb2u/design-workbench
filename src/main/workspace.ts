import { app } from 'electron'
import { existsSync, mkdirSync, readFileSync, writeFileSync, copyFileSync } from 'fs'
import { basename, extname, join } from 'path'

export interface LocalAsset {
  id: string
  name: string
  category: string
  filePath: string
  previewUrl?: string
  createdAt: string
}

export class WorkspaceManager {
  private projectDir: string

  constructor() {
    const baseDir = join(app.getPath('documents'), 'DesignWorkbench', 'DefaultProject')
    this.projectDir = baseDir
    this.ensureStructure()
  }

  private ensureStructure(): void {
    const dirs = [
      this.projectDir,
      join(this.projectDir, 'floorplans'),
      join(this.projectDir, 'models3d'),
      join(this.projectDir, 'renders'),
      join(this.projectDir, 'videos'),
      join(this.projectDir, 'presentations')
    ]
    for (const dir of dirs) {
      if (!existsSync(dir)) {
        mkdirSync(dir, { recursive: true })
      }
    }
  }

  getProjectDir(): string {
    return this.projectDir
  }

  setProjectDir(newDir: string): { projectDir: string; projectName: string } {
    this.projectDir = newDir
    this.ensureStructure()
    return this.getInfo()
  }

  getInfo(): { projectDir: string; projectName: string } {
    return {
      projectDir: this.projectDir,
      projectName: basename(this.projectDir)
    }
  }

  importFiles(filePaths: string[], category = 'floorplans'): LocalAsset[] {
    this.ensureStructure()
    const targetFolder = join(this.projectDir, category)
    if (!existsSync(targetFolder)) {
      mkdirSync(targetFolder, { recursive: true })
    }

    const imported: LocalAsset[] = []
    for (const src of filePaths) {
      const name = basename(src)
      const dest = join(targetFolder, `${Date.now()}_${name}`)
      copyFileSync(src, dest)
      const ext = extname(src).toLowerCase()
      let previewUrl: string | undefined
      if (['.png', '.jpg', '.jpeg', '.webp'].includes(ext)) {
        const mime = ext === '.png' ? 'image/png' : ext === '.webp' ? 'image/webp' : 'image/jpeg'
        const b64 = readFileSync(dest).toString('base64')
        previewUrl = `data:${mime};base64,${b64}`
      }
      imported.push({
        id: `asset_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        name,
        category,
        filePath: dest,
        previewUrl,
        createdAt: new Date().toISOString()
      })
    }
    return imported
  }

  saveCanvasState(payload: unknown): boolean {
    this.ensureStructure()
    const file = join(this.projectDir, 'canvas.workbench.json')
    writeFileSync(file, JSON.stringify(payload, null, 2), 'utf-8')
    return true
  }

  loadCanvasState(): unknown | null {
    const file = join(this.projectDir, 'canvas.workbench.json')
    if (!existsSync(file)) return null
    try {
      return JSON.parse(readFileSync(file, 'utf-8'))
    } catch {
      return null
    }
  }
}
