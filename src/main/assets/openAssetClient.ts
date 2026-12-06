import { createHash, randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, statSync, unlinkSync, utimesSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { nativeImage } from 'electron'
import type { InspirationCaseSpec, InspirationGalleryItem, OpenAssetItem, OpenAssetSearchRequest, OpenAssetSearchResult, SaveInspirationRequest } from '../../shared/assets/openAssetTypes'
import { BUNDLED_INSPIRATION_CASES } from '../../shared/assets/inspirationCatalog'
import { detectImageMimeFromMagic, isRasterImageMime, transcodeWebpToPngViaFfmpeg } from '../security/safeHttpsImageFetch'

const USER_AGENT = 'design-workbench/1.0 (https://github.com/ickb2u/design-workbench)'
const MAX_IMAGE_BYTES = 20 * 1024 * 1024
const MAX_CACHE_FILES = 200
const MAX_REDIRECTS = 5
const ALLOWED_HOSTS = new Set(['cdn.polyhaven.com', 'dl.polyhaven.org', 'ambientcg.com', 'acg-media.struffelproductions.com'])
const ALLOWED_SUFFIXES = ['polyhaven.com', 'polyhaven.org', 'ambientcg.com', 'struffelproductions.com']

function assertAllowedOpenAssetUrl(rawUrl: string): URL {
  let parsed: URL
  try { parsed = new URL(rawUrl) } catch { throw new Error('无效的开源素材图片地址') }
  if (parsed.protocol !== 'https:') throw new Error('仅支持加载受信任 CDN 的 HTTPS 开源素材图片地址')
  if (parsed.username || parsed.password) throw new Error('拒绝包含认证信息的图片地址')
  if (parsed.port && parsed.port !== '443') throw new Error(`拒绝访问非标准端口的图片地址：${parsed.port}`)
  const host = parsed.hostname.toLowerCase().replace(/\.$/, '')
  if (!ALLOWED_HOSTS.has(host) && !ALLOWED_SUFFIXES.some((d) => host === d || host.endsWith(`.${d}`))) throw new Error(`拒绝访问非白名单图片域名：${host}`)
  return parsed
}

function atomicWriteFile(filePath: string, content: Buffer | string, encoding?: BufferEncoding): void {
  const tmp = `${filePath}.${randomUUID()}.tmp`
  if (typeof content === 'string') writeFileSync(tmp, content, encoding ?? 'utf8')
  else writeFileSync(tmp, content)
  renameSync(tmp, filePath)
}

async function readResponseBufferWithLimit(resp: Response, maxBytes: number): Promise<Buffer> {
  const limitErr = () => new Error(`云端开源素材图片体积超过 ${Math.round(maxBytes / (1024 * 1024))} MB 上限`)
  const cl = Number.parseInt(resp.headers.get('content-length') || '', 10)
  if (Number.isFinite(cl) && cl > maxBytes) throw limitErr()
  if (resp.body && typeof resp.body.getReader === 'function') {
    const reader = resp.body.getReader(), chunks: Buffer[] = []
    let total = 0
    try {
      for (;;) {
        const { done, value } = await reader.read()
        if (done) break
        if (!value) continue
        total += value.byteLength
        if (total > maxBytes) { await reader.cancel().catch(() => {}); throw limitErr() }
        chunks.push(Buffer.from(value.buffer, value.byteOffset, value.byteLength))
      }
    } finally { reader.releaseLock() }
    return Buffer.concat(chunks)
  }
  const raw = Buffer.from(await resp.arrayBuffer())
  if (raw.length > maxBytes) throw limitErr()
  return raw
}

function decodeRasterNativeImage(bytes: Buffer, mime: string) {
  let img = nativeImage.createFromBuffer(bytes)
  if (img.isEmpty() && mime === 'image/webp') {
    const png = transcodeWebpToPngViaFfmpeg(bytes)
    if (png && png.length > 0) img = nativeImage.createFromBuffer(png)
  }
  return img
}

function pruneOpenAssetCache(cacheDir: string): void {
  try {
    const files = readdirSync(cacheDir).filter((n) => n.endsWith('.png')).flatMap((n) => {
      const p = join(cacheDir, n)
      try { const st = statSync(p); return st.isFile() ? [{ p, m: st.mtimeMs }] : [] } catch { return [] }
    })
    if (files.length <= MAX_CACHE_FILES) return
    files.sort((a, b) => a.m - b.m)
    for (let i = 0; i < files.length - MAX_CACHE_FILES; i++) { try { unlinkSync(files[i].p) } catch { /* ignore */ } }
  } catch { /* best-effort */ }
}

const ZH_TO_EN_DICT: Array<[RegExp, string]> = [
  [/大理石|黑白根|鱼肚白|爵士白|奢石|潘多拉/, 'marble'], [/洞石|罗马洞石/, 'travertine'], [/玉石|玛瑙/, 'onyx'],
  [/水磨石/, 'terrazzo'], [/花岗岩|毛面石/, 'granite'], [/青石|汀步|石板|石材/, 'stone'],
  [/木地板|人字拼|鱼骨拼|实木地板|地板/, 'wood floor'], [/橡木|胡桃木|柚木|木饰面|木纹|原木|格栅/, 'wood'],
  [/微水泥|艺术漆|夯土|肌理漆|灰泥|墙面/, 'plaster'], [/清水混凝土|混凝土|水泥/, 'concrete'],
  [/瓷砖|岩板|大板|地砖|砖/, 'tiles'], [/红砖|青砖|文化砖/, 'brick'], [/布艺|雪尼尔|亚麻|棉麻|窗帘|纱帘/, 'fabric'],
  [/地毯|羊毛毯/, 'carpet'], [/皮革|牛皮|鞍革/, 'leather'], [/黄铜|古铜|香槟金|铜/, 'brass'],
  [/不锈钢|金属|黑钛|铁艺/, 'metal'], [/藤编|竹编/, 'wicker'], [/庭院|户外|砾石|碎石|草坪/, 'paving'],
  [/吊灯|主灯|水晶灯|分子灯|吸顶灯/, 'chandelier'], [/落地灯|台灯|壁灯|灯具|灯光/, 'lamp'],
  [/沙发|单椅|扶手椅|餐椅|椅子/, 'chair'], [/餐桌|茶几|边几|书桌|桌子/, 'table'],
  [/衣柜|橱柜|边柜|柜子|床头柜/, 'cabinet'], [/床|卧室/, 'bed'], [/绿植|盆栽|植物|树/, 'plant'],
  [/室内|客厅|餐厅|房间/, 'indoor'], [/夜景|黄昏|蓝调|傍晚/, 'night'], [/日景|晴天|阳光|午后/, 'sun']
]

export function translateZhArchQuery(raw: string): string {
  const t = raw.trim()
  if (!t) return 'marble'
  if (!/[\u4e00-\u9fa5]/.test(t)) return t
  const hits = Array.from(new Set(ZH_TO_EN_DICT.filter(([re]) => re.test(t)).map(([, en]) => en)))
  return hits.length > 0 ? hits.join(' ') : 'interior'
}

interface PolyHavenRawEntry { name?: string; categories?: string[]; tags?: string[]; thumbnail_url?: string; download_count?: number }
type PolyKind = 'textures' | 'models' | 'hdris'
const polyHavenCache = new Map<PolyKind, { fetchedAt: number; data: Record<string, PolyHavenRawEntry> }>()
const INDOOR_MODEL_CATS = new Set(['furniture', 'lighting', 'decor', 'seating', 'table', 'appliances', 'potted plants', 'indoor'])

async function getPolyHavenCatalog(kind: PolyKind): Promise<Record<string, PolyHavenRawEntry>> {
  const c = polyHavenCache.get(kind)
  if (c && Date.now() - c.fetchedAt < 15 * 60 * 1000) return c.data
  const resp = await fetch(`https://api.polyhaven.com/assets?t=${kind}`, { headers: { 'User-Agent': USER_AGENT }, signal: AbortSignal.timeout(12_000) })
  if (!resp.ok) throw new Error(`Poly Haven API (${kind}) 返回 HTTP ${resp.status}`)
  const data = (await resp.json()) as Record<string, PolyHavenRawEntry>
  polyHavenCache.set(kind, { fetchedAt: Date.now(), data })
  return data
}

function searchPolyHavenEntries(entries: Record<string, PolyHavenRawEntry>, kind: PolyKind, queryEn: string, limit: number) {
  const tokens = queryEn.toLowerCase().split(/\s+/).filter((t) => t.length >= 2)
  const scored: Array<{ score: number; id: string; entry: PolyHavenRawEntry }> = []
  for (const [id, entry] of Object.entries(entries)) {
    const hay = [id, entry.name || '', ...(entry.categories || []), ...(entry.tags || [])].join(' ').toLowerCase()
    let score = tokens.length === 0 ? 1 : tokens.reduce((s, tok) => s + (hay.includes(tok) ? 10 : 0), 0)
    if (score === 0) continue
    if (kind === 'models' && (entry.categories || []).some((c) => INDOOR_MODEL_CATS.has(c.toLowerCase()))) score += 5
    scored.push({ score: score + Math.min(3, Math.log10(Math.max(10, entry.download_count || 10)) / 2), id, entry })
  }
  scored.sort((a, b) => b.score - a.score)
  const itemKind = kind === 'textures' ? 'material' : kind === 'models' ? 'model' : 'hdri'
  const items: OpenAssetItem[] = scored.slice(0, limit).map(({ id, entry }) => {
    const thumb = entry.thumbnail_url || `https://cdn.polyhaven.com/asset_img/thumbs/${id}.png?width=320&height=320`
    const label = entry.name || id.replace(/_/g, ' '), cats = entry.categories || []
    return {
      id: `ph_${kind}_${id}`, title: label, subtitle: `Poly Haven · ${cats.slice(0, 2).join(' / ') || kind}`,
      source: 'polyhaven', kind: itemKind, license: 'CC0-1.0', thumbnailUrl: thumb,
      highResPreviewUrl: thumb.replace(/width=\d+&height=\d+/i, 'width=768&height=768'),
      sourcePageUrl: `https://polyhaven.com/a/${id}`, categories: cats, tags: (entry.tags || []).slice(0, 6),
      promptSnippet: itemKind === 'model'
        ? `photorealistic ${label} (${cats.join(', ')}) architectural furniture/lighting piece matching exact silhouette and material finish`
        : itemKind === 'hdri' ? `natural architectural ${label} environment lighting (${cats.join(', ')})`
          : `photorealistic seamless ${label} architectural PBR surface material (${(entry.tags || []).slice(0, 4).join(', ')})`
    }
  })
  return { items, total: scored.length }
}

async function searchAmbientCg(queryEn: string, limit: number): Promise<{ items: OpenAssetItem[]; total: number }> {
  const params = new URLSearchParams({ type: 'Material', include: 'imageData,tagData', limit: String(limit), sort: 'Popular' })
  if (queryEn.trim()) params.set('q', queryEn.trim())
  const resp = await fetch(`https://ambientcg.com/api/v2/full_json?${params}`, { headers: { 'User-Agent': USER_AGENT }, signal: AbortSignal.timeout(12_000) })
  if (!resp.ok) throw new Error(`ambientCG API 返回 HTTP ${resp.status}`)
  const data = (await resp.json()) as { numberOfResults?: number; foundAssets?: Array<{ assetId?: string; displayName?: string; tags?: string[]; previewImage?: Record<string, string>; shortLink?: string }> }
  const items: OpenAssetItem[] = (Array.isArray(data.foundAssets) ? data.foundAssets : []).map((a) => {
    const id = a.assetId || 'Material', imgs = a.previewImage || {}
    const thumb = imgs['256-PNG'] || imgs['256-JPG-FFFFFF'] || imgs['256-JPG-242424'] || Object.values(imgs)[0] || `https://acg-media.struffelproductions.com/file/ambientCG-Web/media/thumbnail/256-PNG/${id}.png`
    const tags = Array.isArray(a.tags) ? a.tags.slice(0, 6) : [], title = a.displayName || id
    return {
      id: `acg_${id}`, title, subtitle: `ambientCG · CC0 PBR (${tags.slice(0, 3).join(', ') || 'architectural'})`,
      source: 'ambientcg', kind: 'material', license: 'CC0-1.0', thumbnailUrl: thumb,
      highResPreviewUrl: imgs['512-PNG'] || imgs['512-JPG-FFFFFF'] || imgs['1024-PNG'] || thumb,
      sourcePageUrl: a.shortLink || `https://ambientcg.com/view?id=${id}`, categories: tags.slice(0, 2), tags,
      promptSnippet: `photorealistic seamless architectural ${title} (${tags.slice(0, 4).join(', ')}) surface finish with natural matte grain and micro-texture`
    }
  })
  return { items, total: data.numberOfResults || items.length }
}

export async function searchOpenAssetLibrary(request: OpenAssetSearchRequest): Promise<OpenAssetSearchResult> {
  const translated = translateZhArchQuery(request.query || ''), limit = Math.max(6, Math.min(48, request.limit || 24))
  const errors: string[] = [], items: OpenAssetItem[] = [], jobs: Array<Promise<void>> = []
  let totalMatched = 0
  const run = (p: Promise<{ items: OpenAssetItem[]; total: number }>) => {
    jobs.push(p.then((r) => { items.push(...r.items); totalMatched += r.total }).catch((e) => { errors.push(e instanceof Error ? e.message : String(e)) }))
  }
  if (request.source === 'all' || request.source === 'ambientcg') run(searchAmbientCg(translated, request.source === 'all' ? Math.ceil(limit * 0.55) : limit))
  for (const [src, kind, lim] of [['polyhaven-textures', 'textures', Math.ceil(limit * 0.25)], ['polyhaven-models', 'models', Math.ceil(limit * 0.25)], ['polyhaven-hdris', 'hdris', limit]] as const) {
    if (request.source === src || (request.source === 'all' && src !== 'polyhaven-hdris')) {
      run(getPolyHavenCatalog(kind).then((cat) => searchPolyHavenEntries(cat, kind, translated, request.source === 'all' ? lim : limit)))
    }
  }
  await Promise.all(jobs)
  return { items, totalMatched, translatedQuery: translated, errors: errors.length > 0 ? errors : undefined }
}

export async function resolveOpenAssetImageDataUrl(remoteUrl: string, userDataDir: string): Promise<string> {
  const normalizedUrl = assertAllowedOpenAssetUrl(remoteUrl).toString()
  const cacheDir = join(userDataDir, 'open-asset-cache')
  mkdirSync(cacheDir, { recursive: true })
  const cachedPng = join(cacheDir, `${createHash('sha1').update(normalizedUrl).digest('hex')}.png`)
  if (existsSync(cachedPng) && statSync(cachedPng).isFile()) {
    try { const now = new Date(); utimesSync(cachedPng, now, now) } catch { /* LRU refresh */ }
    return `data:image/png;base64,${readFileSync(cachedPng).toString('base64')}`
  }

  let currentUrl = normalizedUrl, resp: Response | null = null
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    resp = await fetch(currentUrl, { headers: { 'User-Agent': USER_AGENT }, redirect: 'manual', signal: AbortSignal.timeout(20_000) })
    if (resp.status >= 300 && resp.status < 400) {
      resp.body?.cancel?.().catch(() => {})
      const loc = resp.headers.get('location')
      if (!loc) throw new Error(`云端开源素材预览图重定向缺少目标地址 (HTTP ${resp.status})`)
      if (hop === MAX_REDIRECTS) throw new Error('云端开源素材预览图重定向次数过多')
      currentUrl = assertAllowedOpenAssetUrl(new URL(loc, currentUrl).toString()).toString()
      continue
    }
    break
  }
  if (!resp) throw new Error('下载云端开源素材预览图失败')
  if (resp.url) assertAllowedOpenAssetUrl(resp.url)
  if (!resp.ok) { resp.body?.cancel?.().catch(() => {}); throw new Error(`下载云端开源素材预览图失败 (HTTP ${resp.status})`) }
  const ct = (resp.headers.get('content-type') || '').split(';')[0].trim().toLowerCase()
  if (ct === 'image/svg+xml' || (ct && !ct.startsWith('image/'))) { resp.body?.cancel?.().catch(() => {}); throw new Error(`云端返回了非光栅图片内容 (${ct})`) }

  const rawBuf = await readResponseBufferWithLimit(resp, MAX_IMAGE_BYTES)
  if (rawBuf.length === 0) throw new Error('云端开源素材返回了空图片内容')
  const rawMime = detectImageMimeFromMagic(rawBuf)
  if (!isRasterImageMime(rawMime)) throw new Error('云端返回内容不是有效的光栅图片格式，已拒绝加载')
  const img = decodeRasterNativeImage(rawBuf, rawMime)
  if (img.isEmpty()) throw new Error('云端返回内容无法解析为有效图片，已拒绝加载')
  const pngBuf = img.toPNG()
  if (pngBuf.length === 0) throw new Error('云端图片转码为标准 PNG 失败')

  atomicWriteFile(cachedPng, pngBuf)
  pruneOpenAssetCache(cacheDir)
  return `data:image/png;base64,${pngBuf.toString('base64')}`
}

export function listInspirationGallery(userDataDir: string): InspirationGalleryItem[] {
  const result: InspirationGalleryItem[] = [], customDir = join(userDataDir, 'studio-inspiration'), customIndex = join(customDir, 'index.json')
  if (existsSync(customIndex)) {
    try {
      for (const item of JSON.parse(readFileSync(customIndex, 'utf8')) as InspirationCaseSpec[]) {
        const fp = join(customDir, item.fileName)
        if (existsSync(fp)) result.push({ ...item, isCustom: true, previewUrl: `data:${/\.png$/i.test(item.fileName) ? 'image/png' : 'image/jpeg'};base64,${readFileSync(fp).toString('base64')}` })
      }
    } catch { /* ignore */ }
  }
  const bundledDir = [join(__dirname, '../../resources/inspiration'), join(process.resourcesPath || '', 'inspiration'), join(process.cwd(), 'resources/inspiration')].find((p) => existsSync(p))
  if (bundledDir) {
    for (const spec of BUNDLED_INSPIRATION_CASES) {
      const fp = join(bundledDir, spec.fileName)
      if (existsSync(fp)) result.push({ ...spec, previewUrl: `data:image/jpeg;base64,${readFileSync(fp).toString('base64')}` })
    }
  }
  return result
}

function readCappedLocalImage(filePath: string, invalidErr: string): Buffer {
  if (!existsSync(filePath)) throw new Error(invalidErr)
  const st = statSync(filePath)
  if (!st.isFile()) throw new Error(invalidErr)
  if (st.size === 0 || st.size > MAX_IMAGE_BYTES) throw new Error('本地图片文件为空或体积超过 20 MB 上限')
  return readFileSync(filePath)
}

export async function saveToInspirationGallery(
  request: SaveInspirationRequest,
  userDataDir: string,
  resolveProtocolBytes?: (url: string) => Promise<{ bytes: Uint8Array; mimeType: string } | null>
): Promise<InspirationGalleryItem> {
  const customDir = join(userDataDir, 'studio-inspiration'), customIndex = join(customDir, 'index.json')
  mkdirSync(customDir, { recursive: true })
  const src = typeof request.imageSourceUrl === 'string' ? request.imageSourceUrl.trim() : ''
  if (!src) throw new Error('图片来源地址不能为空')

  let imgBytes: Buffer
  if (src.startsWith('data:image/')) {
    const m = src.match(/^data:image\/[a-zA-Z0-9.+-]+;base64,([A-Za-z0-9+/=\s]+)$/)
    if (!m) throw new Error('无效的图片数据')
    const b64 = m[1].replace(/\s+/g, '')
    if (b64.length > Math.ceil((MAX_IMAGE_BYTES * 4) / 3) + 16) throw new Error('图片体积超过 20 MB 上限，无法写入灵感库')
    imgBytes = Buffer.from(b64, 'base64')
    if (imgBytes.length === 0 || imgBytes.length > MAX_IMAGE_BYTES) throw new Error('图片内容为空或体积超过 20 MB 上限')
  } else if (src.startsWith('file://')) {
    let localPath: string
    try { localPath = fileURLToPath(src) } catch { throw new Error('无效的本地图片文件地址') }
    imgBytes = readCappedLocalImage(localPath, '找不到本地图片文件或目标不是有效文件')
  } else if (resolveProtocolBytes && /^[a-z0-9-]+:\/\//i.test(src)) {
    const fetched = await resolveProtocolBytes(src.replace(/\/thumbnail(\?.*)?$/, '/preview$1'))
    if (!fetched) throw new Error('无法读取项目图片资源')
    if (fetched.bytes.byteLength === 0 || fetched.bytes.byteLength > MAX_IMAGE_BYTES) throw new Error('项目图片资源为空或体积超过 20 MB 上限')
    imgBytes = Buffer.from(fetched.bytes)
  } else if (existsSync(src)) {
    imgBytes = readCappedLocalImage(src, '不支持的图片来源')
  } else throw new Error('不支持的图片来源')

  const magicMime = detectImageMimeFromMagic(imgBytes)
  if (!isRasterImageMime(magicMime)) {
    throw new Error(magicMime === 'image/svg+xml' ? '暂不支持将 SVG 图片存入灵感库，仅支持 PNG / JPEG / WebP / GIF 光栅图' : '无效的图片文件，无法写入灵感库')
  }
  const nImg = decodeRasterNativeImage(imgBytes, magicMime)
  if (nImg.isEmpty()) throw new Error('无效的图片文件，无法写入灵感库')
  const id = `custom_${Date.now().toString(36)}_${randomUUID().slice(0, 10)}`, fileName = `${id}.jpg`
  const outBuf = nImg.resize({ width: Math.min(960, Math.max(320, nImg.getSize().width)) }).toJPEG(84)
  if (outBuf.length === 0) throw new Error('无效的图片文件，无法写入灵感库')
  atomicWriteFile(join(customDir, fileName), outBuf)

  const strOr = (v: unknown, fb: string) => (typeof v === 'string' && v.trim() ? v.trim() : fb)
  const title = strOr(request.title, '团队精选成片'), styleLabel = strOr(request.styleLabel, '定制风格')
  const flooringTag = strOr(request.flooringTag, '按成片实景锁定'), marbleWallTag = strOr(request.marbleWallTag, '按成片实景锁定'), lightingTag = strOr(request.lightingTag, '自然光与暖光氛围')
  const spec: InspirationCaseSpec = {
    id, title, projectLabel: strOr(request.projectLabel, '团队自建灵感库'), roomCategory: request.roomCategory, styleLabel,
    styleBibleId: request.styleBibleId || 'bible-italian-hk-luxury', flooringTag, marbleWallTag, lightingTag,
    summary: strOr(request.summary, '团队沉淀的标杆成片案例，可直接用于一键做同款或局部换灯换材演练。'),
    replicatePrompt: `参照团队灵感库「${title}」（${styleLabel} · ${request.roomCategory}）做同款：沿用其空间材质搭配（${flooringTag} / ${marbleWallTag}）与灯光氛围（${lightingTag}），保持高级建筑实拍质感。`,
    fileName, isCustom: true
  }

  let existing: InspirationCaseSpec[] = []
  if (existsSync(customIndex) && statSync(customIndex).isFile()) {
    try { existing = JSON.parse(readFileSync(customIndex, 'utf8')) as InspirationCaseSpec[] } catch { existing = [] }
  }
  atomicWriteFile(customIndex, JSON.stringify([spec, ...existing], null, 2), 'utf8')
  return { ...spec, previewUrl: `data:image/jpeg;base64,${outBuf.toString('base64')}` }
}
