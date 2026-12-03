import { randomUUID } from 'node:crypto'
import { copyFileSync, existsSync, mkdirSync, renameSync, statSync, writeFileSync } from 'node:fs'
import { extname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { JianyingDraftExportRequest, JianyingDraftExportResult } from '../../shared/bridgeApi'

export type JianyingDraftShotInput = JianyingDraftExportRequest['shots'][number] & {
  videoPath?: string
}

export type JianyingDraftExportInput = Omit<JianyingDraftExportRequest, 'shots'> & {
  shots: JianyingDraftShotInput[]
}

const VIDEO_EXTENSIONS = new Set(['.mp4', '.mov', '.m4v', '.mkv', '.webm', '.avi'])

function resolveExistingLocalFile(source: string): string | null {
  if (!source) return null
  let candidate = source
  if (source.startsWith('file://')) {
    try {
      candidate = fileURLToPath(source)
    } catch {
      return null
    }
  } else if (/^[a-z][a-z0-9+.-]*:\/\//i.test(source)) {
    return null
  }
  try {
    if (existsSync(candidate) && statSync(candidate).isFile()) {
      return candidate
    }
  } catch {
    return null
  }
  return null
}

function atomicWriteJson(filePath: string, data: unknown): void {
  const tmp = `${filePath}.${randomUUID()}.tmp`
  writeFileSync(tmp, JSON.stringify(data, null, 2), 'utf-8')
  renameSync(tmp, filePath)
}

const MIN_SHOT_DURATION_SEC = 0.5
const DEFAULT_SHOT_DURATION_SEC = 3.5

function truncateSafeName(rawName: string | undefined, maxBytes = 100, maxChars = 36): string {
  const cleaned =
    (rawName || '漫游成片草稿').replace(/[^\w\u4e00-\u9fa5-]+/g, '_').replace(/^_+|_+$/g, '') ||
    '漫游成片草稿'
  let out = ''
  let bytes = 0
  let chars = 0
  for (const ch of cleaned) {
    const chBytes = Buffer.byteLength(ch, 'utf8')
    if (chars + 1 > maxChars || bytes + chBytes > maxBytes) break
    out += ch
    bytes += chBytes
    chars += 1
  }
  return out || '漫游成片草稿'
}

function normalizeDurationSec(value: number | undefined, fallbackSec: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return Math.max(MIN_SHOT_DURATION_SEC, fallbackSec)
  }
  return Math.max(MIN_SHOT_DURATION_SEC, value)
}

export function exportJianyingDraft(
  request: JianyingDraftExportInput,
  projectDir: string
): JianyingDraftExportResult {
  const safeName = truncateSafeName(request.draftName)
  const draftId = `draft_${Date.now()}_${randomUUID().slice(0, 6)}`
  const draftsRoot = join(projectDir, 'videos', 'jianying_drafts')
  const draftDir = join(draftsRoot, `${safeName}_${draftId}`)
  const materialsDir = join(draftDir, 'materials')
  mkdirSync(materialsDir, { recursive: true })

  const defaultShotDurationSec = normalizeDurationSec(request.shotDurationSec, DEFAULT_SHOT_DURATION_SEC)
  const shots: JianyingDraftShotInput[] = request.shots.length > 0
    ? request.shots
    : [
        { id: 'shot_1', title: '客厅主视角慢推', prompt: 'slow dolly in living room', durationSec: 3.5 },
        { id: 'shot_2', title: '客餐厅横移联动', prompt: 'smooth pan across dining area', durationSec: 3.5 },
        { id: 'shot_3', title: '自然采光窗景特写', prompt: 'sunlight detail shot on wood texture', durationSec: 3.5 }
      ]

  const videoMaterials: Array<Record<string, unknown>> = []
  const videoSegments: Array<Record<string, unknown>> = []
  const textMaterials: Array<Record<string, unknown>> = []
  const textSegments: Array<Record<string, unknown>> = []

  let cursorUs = 0
  for (let i = 0; i < shots.length; i++) {
    const shot = shots[i]
    const shotDurationSec = normalizeDurationSec(shot.durationSec, defaultShotDurationSec)
    const durUs = Math.round(shotDurationSec * 1_000_000)
    const matId = randomUUID()
    const segId = randomUUID()
    const textMatId = randomUUID()
    const textSegId = randomUUID()
    const padIdx = String(i + 1).padStart(2, '0')

    let localFilePath = ''
    let materialType: 'video' | 'photo' = 'photo'
    const rawMedia = (shot.videoPath || shot.imageUrl || '').trim()

    if (rawMedia.startsWith('data:image/')) {
      const match = rawMedia.match(/^data:image\/([a-zA-Z0-9.+-]+);base64,(.+)$/)
      if (match && match[2]) {
        const mimeSub = match[1].toLowerCase()
        const ext = mimeSub.includes('svg')
          ? 'svg'
          : mimeSub === 'jpeg' || mimeSub === 'jpg'
            ? 'jpg'
            : mimeSub === 'webp'
              ? 'webp'
              : 'png'
        const destPath = join(materialsDir, `shot_${padIdx}.${ext}`)
        writeFileSync(destPath, Buffer.from(match[2], 'base64'))
        localFilePath = destPath
        materialType = 'photo'
      }
    } else if (rawMedia) {
      const existingLocal = resolveExistingLocalFile(rawMedia)
      if (existingLocal) {
        const rawExt = extname(existingLocal).toLowerCase()
        if (VIDEO_EXTENSIONS.has(rawExt)) {
          const destPath = join(materialsDir, `shot_${padIdx}${rawExt}`)
          copyFileSync(existingLocal, destPath)
          localFilePath = destPath
          materialType = 'video'
        } else {
          const safeExt = rawExt || '.png'
          const destPath = join(materialsDir, `shot_${padIdx}${safeExt}`)
          copyFileSync(existingLocal, destPath)
          localFilePath = destPath
          materialType = 'photo'
        }
      }
    }

    videoMaterials.push({
      id: matId,
      type: materialType,
      material_name: shot.title,
      path: localFilePath && existsSync(localFilePath) ? localFilePath : '',
      width: 1920,
      height: 1080,
      duration: durUs
    })

    videoSegments.push({
      id: segId,
      material_id: matId,
      target_timerange: { start: cursorUs, duration: durUs },
      source_timerange: { start: 0, duration: durUs },
      speed: 1.0,
      volume: 1.0,
      extra_material_refs: [],
      clip: {
        scale: { x: 1.04, y: 1.04 },
        transform: { x: 0, y: 0 },
        alpha: 1.0
      }
    })

    textMaterials.push({
      id: textMatId,
      type: 'text',
      content: JSON.stringify({
        text: shot.title,
        styles: [{ fill: { content: { solid: { color: [1, 1, 1] } } }, size: 7.5 }]
      })
    })

    const textLeadInUs = Math.min(200_000, Math.floor(durUs * 0.2))
    const textLeadOutUs = Math.min(200_000, Math.floor(durUs * 0.2))
    const textDurationUs = Math.min(
      durUs - textLeadInUs,
      Math.max(100_000, durUs - textLeadInUs - textLeadOutUs)
    )
    textSegments.push({
      id: textSegId,
      material_id: textMatId,
      target_timerange: { start: cursorUs + textLeadInUs, duration: textDurationUs }
    })

    cursorUs += durUs
  }

  const audioMaterials: Array<Record<string, unknown>> = []
  const audioSegments: Array<Record<string, unknown>> = []
  if (request.bgmTitle) {
    const bgmId = randomUUID()
    audioMaterials.push({
      id: bgmId,
      type: 'music',
      name: request.bgmTitle,
      duration: cursorUs,
      path: ''
    })
    audioSegments.push({
      id: randomUUID(),
      material_id: bgmId,
      target_timerange: { start: 0, duration: cursorUs },
      source_timerange: { start: 0, duration: cursorUs },
      volume: 0.45
    })
  }

  const draftContent = {
    id: draftId,
    name: request.draftName || '漫游成片草稿',
    version: 360000,
    fps: 30,
    duration: cursorUs,
    canvas_config: {
      width: 1920,
      height: 1080,
      ratio: '16:9'
    },
    materials: {
      videos: videoMaterials,
      texts: textMaterials,
      audios: audioMaterials
    },
    tracks: [
      { id: randomUUID(), type: 'video', segments: videoSegments },
      { id: randomUUID(), type: 'text', segments: textSegments },
      ...(audioSegments.length > 0 ? [{ id: randomUUID(), type: 'audio', segments: audioSegments }] : [])
    ],
    workbench_meta: {
      includeHuman: Boolean(request.includeHuman),
      videoModel: request.videoModel || 'Veo 3.1 / Seedance 2.0',
      exportedAt: new Date().toISOString()
    }
  }

  const draftMeta = {
    draft_id: draftId,
    draft_name: request.draftName || '漫游成片草稿',
    draft_fold_path: draftDir,
    tm_draft_create: Date.now() * 1000,
    tm_draft_modified: Date.now() * 1000,
    tm_duration: cursorUs
  }

  const draftContentPath = join(draftDir, 'draft_content.json')
  const draftMetaPath = join(draftDir, 'draft_meta_info.json')
  atomicWriteJson(draftContentPath, draftContent)
  atomicWriteJson(draftMetaPath, draftMeta)

  if (!existsSync(draftContentPath) || !existsSync(draftMetaPath)) {
    throw new Error('Failed to verify generated Jianying draft files')
  }

  return {
    draftId,
    draftDir,
    draftContentPath,
    draftMetaPath,
    shotCount: shots.length,
    totalDurationSec: Number((cursorUs / 1_000_000).toFixed(2))
  }
}
