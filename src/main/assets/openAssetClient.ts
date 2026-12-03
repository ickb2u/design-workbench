import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { nativeImage } from 'electron'
import type {
  InspirationCaseSpec,
  InspirationGalleryItem,
  OpenAssetItem,
  OpenAssetSearchRequest,
  OpenAssetSearchResult,
  SaveInspirationRequest
} from '../../shared/assets/openAssetTypes'
import { BUNDLED_INSPIRATION_CASES } from '../../shared/assets/inspirationCatalog'

const USER_AGENT = 'design-workbench/1.0 (https://github.com/ickb2u/design-workbench)'

/** 中文建筑/家装关键词 → 英文开源库高精度检索词典 */
const ZH_TO_EN_DICT: Array<[RegExp, string]> = [
  [/大理石|黑白根|鱼肚白|爵士白|奢石|潘多拉/g, 'marble'],
  [/洞石|罗马洞石/g, 'travertine'],
  [/玉石|玛瑙/g, 'onyx'],
  [/水磨石/g, 'terrazzo'],
  [/花岗岩|毛面石/g, 'granite'],
  [/青石|汀步|石板|石材/g, 'stone'],
  [/木地板|人字拼|鱼骨拼|实木地板|地板/g, 'wood floor'],
  [/橡木|胡桃木|柚木|木饰面|木纹|原木|格栅/g, 'wood'],
  [/微水泥|艺术漆|夯土|肌理漆|灰泥|墙面/g, 'plaster'],
  [/清水混凝土|混凝土|水泥/g, 'concrete'],
  [/瓷砖|岩板|大板|地砖|砖/g, 'tiles'],
  [/红砖|青砖|文化砖/g, 'brick'],
  [/布艺|雪尼尔|亚麻|棉麻|窗帘|纱帘/g, 'fabric'],
  [/地毯|羊毛毯/g, 'carpet'],
  [/皮革|牛皮|鞍革/g, 'leather'],
  [/黄铜|古铜|香槟金|铜/g, 'brass'],
  [/不锈钢|金属|黑钛|铁艺/g, 'metal'],
  [/藤编|竹编/g, 'wicker'],
  [/庭院|户外|砾石|碎石|草坪/g, 'paving'],
  [/吊灯|主灯|水晶灯|分子灯|吸顶灯/g, 'chandelier'],
  [/落地灯|台灯|壁灯|灯具|灯光/g, 'lamp'],
  [/沙发|单椅|扶手椅|餐椅|椅子/g, 'chair'],
  [/餐桌|茶几|边几|书桌|桌子/g, 'table'],
  [/衣柜|橱柜|边柜|柜子|床头柜/g, 'cabinet'],
  [/床|卧室/g, 'bed'],
  [/绿植|盆栽|植物|树/g, 'plant'],
  [/室内|客厅|餐厅|房间/g, 'indoor'],
  [/夜景|黄昏|蓝调|傍晚/g, 'night'],
  [/日景|晴天|阳光|午后/g, 'sun']
]

export function translateZhArchQuery(raw: string): string {
  const trimmed = raw.trim()
  if (!trimmed) return 'marble'
  // 若本身已是英文，直接返回
  if (!/[\u4e00-\u9fa5]/.test(trimmed)) return trimmed
  const hits: string[] = []
  for (const [pattern, en] of ZH_TO_EN_DICT) {
    if (pattern.test(trimmed)) {
      hits.push(en)
    }
  }
  const unique = Array.from(new Set(hits))
  return unique.length > 0 ? unique.join(' ') : 'interior'
}

interface PolyHavenRawEntry {
  name?: string
  categories?: string[]
  tags?: string[]
  thumbnail_url?: string
  download_count?: number
}

const polyHavenCache = new Map<'textures' | 'models' | 'hdris', { fetchedAt: number; data: Record<string, PolyHavenRawEntry> }>()
const POLYHAVEN_TTL_MS = 15 * 60 * 1000

async function getPolyHavenCatalog(kind: 'textures' | 'models' | 'hdris'): Promise<Record<string, PolyHavenRawEntry>> {
  const cached = polyHavenCache.get(kind)
  if (cached && Date.now() - cached.fetchedAt < POLYHAVEN_TTL_MS) {
    return cached.data
  }
  const resp = await fetch(`https://api.polyhaven.com/assets?t=${kind}`, {
    headers: { 'User-Agent': USER_AGENT },
    signal: AbortSignal.timeout(12_000)
  })
  if (!resp.ok) throw new Error(`Poly Haven API (${kind}) 返回 HTTP ${resp.status}`)
  const data = (await resp.json()) as Record<string, PolyHavenRawEntry>
  polyHavenCache.set(kind, { fetchedAt: Date.now(), data })
  return data
}

function searchPolyHavenEntries(
  entries: Record<string, PolyHavenRawEntry>,
  kind: 'textures' | 'models' | 'hdris',
  queryEn: string,
  limit: number
): OpenAssetItem[] {
  const tokens = queryEn
    .toLowerCase()
    .split(/\s+/)
    .filter((t) => t.length >= 2)

  // 对 3D 模型优先突出室内家具/灯具/软装
  const indoorCategories = new Set(['furniture', 'lighting', 'decor', 'seating', 'table', 'appliances', 'potted plants', 'indoor'])

  const scored: Array<{ score: number; id: string; entry: PolyHavenRawEntry }> = []
  for (const [id, entry] of Object.entries(entries)) {
    const hay = [
      id,
      entry.name || '',
      ...(entry.categories || []),
      ...(entry.tags || [])
    ]
      .join(' ')
      .toLowerCase()

    let score = 0
    if (tokens.length === 0) {
      score = 1
    } else {
      for (const tok of tokens) {
        if (hay.includes(tok)) score += 10
      }
      if (score === 0) continue
    }
    if (kind === 'models' && (entry.categories || []).some((c) => indoorCategories.has(c.toLowerCase()))) {
      score += 5
    }
    score += Math.min(3, Math.log10(Math.max(10, entry.download_count || 10)) / 2)
    scored.push({ score, id, entry })
  }

  scored.sort((a, b) => b.score - a.score)
  return scored.slice(0, limit).map(({ id, entry }) => {
    const thumb = entry.thumbnail_url || `https://cdn.polyhaven.com/asset_img/thumbs/${id}.png?width=320&height=320`
    const highRes = thumb.replace(/width=\d+&height=\d+/i, 'width=768&height=768')
    const itemKind = kind === 'textures' ? 'material' : kind === 'models' ? 'model' : 'hdri'
    const label = entry.name || id.replace(/_/g, ' ')
    const cats = entry.categories || []
    return {
      id: `ph_${kind}_${id}`,
      title: label,
      subtitle: `Poly Haven · ${cats.slice(0, 2).join(' / ') || kind}`,
      source: 'polyhaven',
      kind: itemKind,
      license: 'CC0-1.0',
      thumbnailUrl: thumb,
      highResPreviewUrl: highRes,
      sourcePageUrl: `https://polyhaven.com/a/${id}`,
      categories: cats,
      tags: (entry.tags || []).slice(0, 6),
      promptSnippet:
        itemKind === 'model'
          ? `photorealistic ${label} (${cats.join(', ')}) architectural furniture/lighting piece matching exact silhouette and material finish`
          : itemKind === 'hdri'
            ? `natural architectural ${label} environment lighting (${cats.join(', ')})`
            : `photorealistic seamless ${label} architectural PBR surface material (${(entry.tags || []).slice(0, 4).join(', ')})`
    }
  })
}

async function searchAmbientCg(queryEn: string, limit: number): Promise<{ items: OpenAssetItem[]; total: number }> {
  const params = new URLSearchParams({
    type: 'Material',
    include: 'imageData,tagData',
    limit: String(limit),
    sort: 'Popular'
  })
  if (queryEn.trim()) {
    params.set('q', queryEn.trim())
  }
  const resp = await fetch(`https://ambientcg.com/api/v2/full_json?${params.toString()}`, {
    headers: { 'User-Agent': USER_AGENT },
    signal: AbortSignal.timeout(12_000)
  })
  if (!resp.ok) throw new Error(`ambientCG API 返回 HTTP ${resp.status}`)
  const data = (await resp.json()) as {
    numberOfResults?: number
    foundAssets?: Array<{
      assetId?: string
      displayName?: string
      tags?: string[]
      previewImage?: Record<string, string>
      shortLink?: string
    }>
  }

  const assets = Array.isArray(data.foundAssets) ? data.foundAssets : []
  const items: OpenAssetItem[] = assets.map((a) => {
    const assetId = a.assetId || 'Material'
    const imgs = a.previewImage || {}
    const thumb =
      imgs['256-PNG'] ||
      imgs['256-JPG-FFFFFF'] ||
      imgs['256-JPG-242424'] ||
      Object.values(imgs)[0] ||
      `https://acg-media.struffelproductions.com/file/ambientCG-Web/media/thumbnail/256-PNG/${assetId}.png`
    const highRes =
      imgs['512-PNG'] ||
      imgs['512-JPG-FFFFFF'] ||
      imgs['1024-PNG'] ||
      thumb
    const tags = Array.isArray(a.tags) ? a.tags.slice(0, 6) : []
    const displayName = a.displayName || assetId
    return {
      id: `acg_${assetId}`,
      title: displayName,
      subtitle: `ambientCG · CC0 PBR (${tags.slice(0, 3).join(', ') || 'architectural'})`,
      source: 'ambientcg',
      kind: 'material',
      license: 'CC0-1.0',
      thumbnailUrl: thumb,
      highResPreviewUrl: highRes,
      sourcePageUrl: a.shortLink || `https://ambientcg.com/view?id=${assetId}`,
      categories: tags.slice(0, 2),
      tags,
      promptSnippet: `photorealistic seamless architectural ${displayName} (${tags.slice(0, 4).join(', ')}) surface finish with natural matte grain and micro-texture`
    }
  })

  return { items, total: data.numberOfResults || items.length }
}

export async function searchOpenAssetLibrary(request: OpenAssetSearchRequest): Promise<OpenAssetSearchResult> {
  const translated = translateZhArchQuery(request.query || '')
  const limit = Math.max(6, Math.min(48, request.limit || 24))
  const errors: string[] = []
  const items: OpenAssetItem[] = []
  let totalMatched = 0

  const jobs: Array<Promise<void>> = []

  if (request.source === 'all' || request.source === 'ambientcg') {
    const acgLimit = request.source === 'all' ? Math.ceil(limit * 0.55) : limit
    jobs.push(
      searchAmbientCg(translated, acgLimit)
        .then((res) => {
          items.push(...res.items)
          totalMatched += res.total
        })
        .catch((err) => {
          errors.push(err instanceof Error ? err.message : String(err))
        })
    )
  }

  if (request.source === 'all' || request.source === 'polyhaven-textures') {
    const phLimit = request.source === 'all' ? Math.ceil(limit * 0.25) : limit
    jobs.push(
      getPolyHavenCatalog('textures')
        .then((cat) => {
          const found = searchPolyHavenEntries(cat, 'textures', translated, phLimit)
          items.push(...found)
          totalMatched += Object.keys(cat).length
        })
        .catch((err) => {
          errors.push(err instanceof Error ? err.message : String(err))
        })
    )
  }

  if (request.source === 'all' || request.source === 'polyhaven-models') {
    const phLimit = request.source === 'all' ? Math.ceil(limit * 0.25) : limit
    jobs.push(
      getPolyHavenCatalog('models')
        .then((cat) => {
          const found = searchPolyHavenEntries(cat, 'models', translated, phLimit)
          items.push(...found)
          totalMatched += Object.keys(cat).length
        })
        .catch((err) => {
          errors.push(err instanceof Error ? err.message : String(err))
        })
    )
  }

  if (request.source === 'polyhaven-hdris') {
    jobs.push(
      getPolyHavenCatalog('hdris')
        .then((cat) => {
          const found = searchPolyHavenEntries(cat, 'hdris', translated, limit)
          items.push(...found)
          totalMatched += Object.keys(cat).length
        })
        .catch((err) => {
          errors.push(err instanceof Error ? err.message : String(err))
        })
    )
  }

  await Promise.all(jobs)

  return {
    items,
    totalMatched,
    translatedQuery: translated,
    errors: errors.length > 0 ? errors : undefined
  }
}

/**
 * 在主进程安全拉取并缓存云端 CC0 实拍图，自动转为无 CORS、全引擎兼容的 PNG Data URL
 * 供「局部重绘工作室」直接作为 --ref 真实材质/灯具参考图使用！
 */
export async function resolveOpenAssetImageDataUrl(remoteUrl: string, userDataDir: string): Promise<string> {
  if (!/^https?:\/\//i.test(remoteUrl)) {
    throw new Error('仅支持加载 HTTPS/HTTP 开源素材图片地址')
  }
  const cacheDir = join(userDataDir, 'open-asset-cache')
  mkdirSync(cacheDir, { recursive: true })
  const key = createHash('sha1').update(remoteUrl).digest('hex')
  const cachedPng = join(cacheDir, `${key}.png`)
  if (existsSync(cachedPng)) {
    return `data:image/png;base64,${readFileSync(cachedPng).toString('base64')}`
  }

  const resp = await fetch(remoteUrl, {
    headers: { 'User-Agent': USER_AGENT },
    signal: AbortSignal.timeout(20_000)
  })
  if (!resp.ok) {
    throw new Error(`下载云端开源素材预览图失败 (HTTP ${resp.status})`)
  }
  const rawBuf = Buffer.from(await resp.arrayBuffer())
  // 用 Electron nativeImage 统一转成标准 PNG（解决 webp 兼容性问题）
  const img = nativeImage.createFromBuffer(rawBuf)
  if (!img.isEmpty()) {
    const pngBuf = img.toPNG()
    writeFileSync(cachedPng, pngBuf)
    return `data:image/png;base64,${pngBuf.toString('base64')}`
  }

  const ct = resp.headers.get('content-type') || 'image/jpeg'
  return `data:${ct};base64,${rawBuf.toString('base64')}`
}

function resolveInspirationDir(): string | null {
  const candidates = [
    join(__dirname, '../../resources/inspiration'),
    join(process.resourcesPath || '', 'inspiration'),
    join(process.cwd(), 'resources/inspiration')
  ]
  for (const p of candidates) {
    if (existsSync(p)) return p
  }
  return null
}

/**
 * 读取内置 18 套精选成片方案 + 用户收藏进团队灵感库的自定义成片
 */
export function listInspirationGallery(userDataDir: string): InspirationGalleryItem[] {
  const result: InspirationGalleryItem[] = []

  // 1. 先加载团队/用户自定义收藏成片（排在最前，越用越丰富）
  const customDir = join(userDataDir, 'studio-inspiration')
  const customIndex = join(customDir, 'index.json')
  if (existsSync(customIndex)) {
    try {
      const saved = JSON.parse(readFileSync(customIndex, 'utf8')) as InspirationCaseSpec[]
      for (const item of saved) {
        const fp = join(customDir, item.fileName)
        if (existsSync(fp)) {
          const mime = /\.png$/i.test(item.fileName) ? 'image/png' : 'image/jpeg'
          result.push({
            ...item,
            isCustom: true,
            previewUrl: `data:${mime};base64,${readFileSync(fp).toString('base64')}`
          })
        }
      }
    } catch {
      // ignore corrupted custom index
    }
  }

  // 2. 加载内置 18 套标杆成片
  const bundledDir = resolveInspirationDir()
  if (bundledDir) {
    for (const spec of BUNDLED_INSPIRATION_CASES) {
      const fp = join(bundledDir, spec.fileName)
      if (!existsSync(fp)) continue
      result.push({
        ...spec,
        previewUrl: `data:image/jpeg;base64,${readFileSync(fp).toString('base64')}`
      })
    }
  }

  return result
}

export async function saveToInspirationGallery(
  request: SaveInspirationRequest,
  userDataDir: string,
  resolveProtocolBytes?: (url: string) => Promise<{ bytes: Uint8Array; mimeType: string } | null>
): Promise<InspirationGalleryItem> {
  const customDir = join(userDataDir, 'studio-inspiration')
  mkdirSync(customDir, { recursive: true })
  const customIndex = join(customDir, 'index.json')

  let imgBytes: Buffer
  const src = request.imageSourceUrl.trim()
  if (src.startsWith('data:image/')) {
    const m = src.match(/^data:image\/[a-zA-Z0-9.+-]+;base64,(.+)$/)
    if (!m) throw new Error('无效的图片数据')
    imgBytes = Buffer.from(m[1], 'base64')
  } else if (resolveProtocolBytes && /^[a-z0-9-]+:\/\//i.test(src)) {
    const fetched = await resolveProtocolBytes(src.replace(/\/thumbnail(\?.*)?$/, '/preview$1'))
    if (!fetched) throw new Error('无法读取项目图片资源')
    imgBytes = Buffer.from(fetched.bytes)
  } else if (existsSync(src)) {
    imgBytes = readFileSync(src)
  } else {
    throw new Error('不支持的图片来源')
  }

  // 压缩至清晰 960px 宽的轻量 JPEG 存入团队灵感库
  const id = `custom_${Date.now().toString(36)}`
  const fileName = `${id}.jpg`
  const nImg = nativeImage.createFromBuffer(imgBytes)
  const outBuf = !nImg.isEmpty()
    ? nImg.resize({ width: Math.min(960, Math.max(320, nImg.getSize().width)) }).toJPEG(84)
    : imgBytes
  writeFileSync(join(customDir, fileName), outBuf)

  const spec: InspirationCaseSpec = {
    id,
    title: request.title.trim() || '团队精选成片',
    projectLabel: request.projectLabel?.trim() || '团队自建灵感库',
    roomCategory: request.roomCategory,
    styleLabel: request.styleLabel.trim() || '定制风格',
    styleBibleId: request.styleBibleId || 'bible-italian-hk-luxury',
    flooringTag: request.flooringTag?.trim() || '按成片实景锁定',
    marbleWallTag: request.marbleWallTag?.trim() || '按成片实景锁定',
    lightingTag: request.lightingTag?.trim() || '自然光与暖光氛围',
    summary: request.summary?.trim() || '团队沉淀的标杆成片案例，可直接用于一键做同款或局部换灯换材演练。',
    replicatePrompt: `参照团队灵感库「${request.title}」（${request.styleLabel} · ${request.roomCategory}）做同款：沿用其空间材质搭配（${request.flooringTag || '地板'} / ${request.marbleWallTag || '墙面石材'}）与灯光氛围（${request.lightingTag || '暖光'}），保持高级建筑实拍质感。`,
    fileName,
    isCustom: true
  }

  let existing: InspirationCaseSpec[] = []
  if (existsSync(customIndex)) {
    try {
      existing = JSON.parse(readFileSync(customIndex, 'utf8')) as InspirationCaseSpec[]
    } catch {
      existing = []
    }
  }
  writeFileSync(customIndex, JSON.stringify([spec, ...existing], null, 2), 'utf8')

  return {
    ...spec,
    previewUrl: `data:image/jpeg;base64,${outBuf.toString('base64')}`
  }
}
