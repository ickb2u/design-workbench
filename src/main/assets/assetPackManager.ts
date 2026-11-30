/**
 * 跨平台（Mac + Win）轻量离线资产包自主安装/升级管理器
 *
 * 解决桌面安装包体积痛点：基础安装包不塞 GB 级模型贴图，
 * 同事安装完软件后，可随时从本地文件夹/U盘/内网共享目录自主导入或升级 PBR 材质包与 GLB 家具模型。
 */

import { createHash } from 'node:crypto'
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { basename, extname, join, resolve } from 'node:path'
import { OFFLINE_ASSET_PACKS, type OfflineAssetPackSpec } from '../../shared/assets/pbrMaterialCatalog'

export interface InstalledPackManifest {
  packId: string
  version: string
  installedAt: string
  fileCount: number
  totalBytes: number
  files: Array<{ name: string; bytes: number; sha256: string }>
}

export interface AssetPackStatus extends OfflineAssetPackSpec {
  status: 'not-installed' | 'installed' | 'update-available'
  installedVersion?: string
  installedAt?: string
  localDir: string
  installedFileCount: number
  installedBytes: number
}

const ALLOWED_EXTS = new Set(['.glb', '.gltf', '.png', '.jpg', '.jpeg', '.webp', '.json'])

function sha256File(filePath: string): string {
  return createHash('sha256').update(readFileSync(filePath)).digest('hex').slice(0, 16)
}

export function listAssetPacks(packsRootDir: string): AssetPackStatus[] {
  mkdirSync(packsRootDir, { recursive: true })
  return OFFLINE_ASSET_PACKS.map((spec) => {
    const localDir = join(packsRootDir, spec.id)
    const manifestPath = join(localDir, 'pack.manifest.json')
    if (!existsSync(manifestPath)) {
      return {
        ...spec,
        status: 'not-installed',
        localDir,
        installedFileCount: 0,
        installedBytes: 0
      }
    }
    try {
      const m = JSON.parse(readFileSync(manifestPath, 'utf-8')) as InstalledPackManifest
      const status = m.version === spec.version ? 'installed' : 'update-available'
      return {
        ...spec,
        status,
        installedVersion: m.version,
        installedAt: m.installedAt,
        localDir,
        installedFileCount: m.fileCount,
        installedBytes: m.totalBytes
      }
    } catch {
      return {
        ...spec,
        status: 'not-installed',
        localDir,
        installedFileCount: 0,
        installedBytes: 0
      }
    }
  })
}

/**
 * 从本地离线文件夹/共享盘自主安装或升级指定扩展包
 */
export function installOfflinePackFromFolder(
  packId: string,
  sourceDir: string,
  packsRootDir: string,
  versionOverride?: string
): InstalledPackManifest {
  const spec = OFFLINE_ASSET_PACKS.find((p) => p.id === packId)
  if (!spec) throw new Error(`未知的离线资产包 ID: ${packId}`)
  if (!existsSync(sourceDir)) throw new Error(`源离线目录不存在: ${sourceDir}`)

  const targetDir = join(packsRootDir, packId)
  mkdirSync(targetDir, { recursive: true })

  const copiedFiles: InstalledPackManifest['files'] = []
  let totalBytes = 0

  for (const entry of readdirSync(sourceDir)) {
    const src = join(sourceDir, entry)
    if (!statSync(src).isFile()) continue
    const ext = extname(entry).toLowerCase()
    if (!ALLOWED_EXTS.has(ext)) continue
    const dst = join(targetDir, entry)
    copyFileSync(src, dst)
    const bytes = statSync(dst).size
    totalBytes += bytes
    copiedFiles.push({ name: entry, bytes, sha256: sha256File(dst) })
  }

  const manifest: InstalledPackManifest = {
    packId,
    version: versionOverride || spec.version,
    installedAt: new Date().toISOString(),
    fileCount: copiedFiles.length,
    totalBytes,
    files: copiedFiles
  }
  writeFileSync(join(targetDir, 'pack.manifest.json'), JSON.stringify(manifest, null, 2), 'utf-8')
  return manifest
}

/**
 * 设计师拖拽导入任意自定义 .glb 家具模型（兼容 SweetHome3D / architect3d / Sketchfab CC0）
 */
export function registerCustomGlbModel(
  glbSourcePath: string,
  meta: { nameZh: string; category: string; widthMm: number; depthMm: number; heightMm: number },
  packsRootDir: string
): { id: string; storedPath: string; catalogPath: string } {
  if (!existsSync(glbSourcePath)) throw new Error(`GLB 文件不存在: ${glbSourcePath}`)
  const customDir = join(packsRootDir, 'custom-glb')
  mkdirSync(customDir, { recursive: true })

  const safeName = basename(glbSourcePath).replace(/[^\w.\-\u4e00-\u9fa5]/g, '_')
  const storedPath = resolve(customDir, safeName)
  copyFileSync(glbSourcePath, storedPath)

  const catalogPath = join(customDir, 'custom_catalog.json')
  const existing: Array<Record<string, unknown>> = existsSync(catalogPath)
    ? JSON.parse(readFileSync(catalogPath, 'utf-8'))
    : []

  const id = `glb_${Date.now()}`
  existing.push({
    id,
    ...meta,
    fileName: safeName,
    storedPath,
    sha256: sha256File(storedPath),
    addedAt: new Date().toISOString()
  })
  writeFileSync(catalogPath, JSON.stringify(existing, null, 2), 'utf-8')
  return { id, storedPath, catalogPath }
}

export function removeAssetPack(packId: string, packsRootDir: string): boolean {
  const targetDir = join(packsRootDir, packId)
  if (!existsSync(targetDir)) return false
  rmSync(targetDir, { recursive: true, force: true })
  return true
}
