import { randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, writeFileSync, renameSync } from 'node:fs'
import { join } from 'node:path'
import type { JianyingDraftExportRequest, JianyingDraftExportResult } from '../../shared/bridgeApi'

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
  request: JianyingDraftExportRequest,
  projectDir: string
): JianyingDraftExportResult {
  const safeName = truncateSafeName(request.draftName)
  const draftId = `draft_${Date.now()}_${randomUUID().slice(0, 6)}`
  const draftsRoot = join(projectDir, 'videos', 'jianying_drafts')
  const draftDir = join(draftsRoot, `${safeName}_${draftId}`)
  const materialsDir = join(draftDir, 'materials')
  mkdirSync(materialsDir, { recursive: true })

  const defaultShotDurationSec = normalizeDurationSec(request.shotDurationSec, DEFAULT_SHOT_DURATION_SEC)
  const shots = request.shots.length > 0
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

    let localFilePath = join(materialsDir, `shot_${String(i + 1).padStart(2, '0')}.png`)
    if (shot.imageUrl && shot.imageUrl.startsWith('data:image/')) {
      const base64Part = shot.imageUrl.split(',')[1]
      if (base64Part) {
        const ext = shot.imageUrl.includes('svg+xml') ? 'svg' : 'png'
        localFilePath = join(materialsDir, `shot_${String(i + 1).padStart(2, '0')}.${ext}`)
        writeFileSync(localFilePath, Buffer.from(base64Part, 'base64'))
      }
    }

    videoMaterials.push({
      id: matId,
      type: 'photo',
      material_name: shot.title,
      path: localFilePath,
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
