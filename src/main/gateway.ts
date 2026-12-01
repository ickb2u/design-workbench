import { randomUUID } from 'node:crypto'
import type {
  AgentProgressEvent,
  AgentTaskRequest,
  AgentTaskResult,
  GatewayConfig,
  GeneratedImage,
  GenerateImagesRequest,
  GenerateImagesResult,
  MagpieImageTestResult,
  ProjectSession,
  RenderBundleConsumption,
  SkillSummary
} from '../shared/bridgeApi'
import { AgentOrchestrator } from './harness/agentOrchestrator'
import { validateRenderBundle, validateRenderBundleRef } from '../shared/sceneContract'
import type { RenderBundle, RenderBundleRef } from '../shared/sceneContract'
import { loadLocalSeedanceKey, saveLocalSeedanceKey } from './video/seedanceClient'

export const MOCK_RENDER_BUNDLE_CAPABILITIES = {
  supported: ['rgb', 'depth'],
  required: ['rgb', 'depth']
} as const

type BundleResolver = (
  ref: RenderBundleRef,
  session?: ProjectSession
) => RenderBundle | null | Promise<RenderBundle | null>

type ChannelReader = (
  ref: RenderBundleRef,
  type: 'rgb' | 'depth' | 'annotations' | 'annotation-overlay',
  session?: ProjectSession
) => Promise<{ bytes: Uint8Array; mimeType: string } | null>

const DEFAULT_MAGPIE_IMAGE_MODEL = 'gptfree-pool/gpt-image-2'
const MAGPIE_TIMEOUT_MS = 120_000

function magpieImageModel(model: string): string {
  const name = model.trim()
  if (/^gptfree-pool\/gpt-image-[\w.-]+$/.test(name)) return name
  if (/^gpt-image-[\w.-]+$/.test(name)) return `gptfree-pool/${name}`
  return DEFAULT_MAGPIE_IMAGE_MODEL
}

function magpieImageSize(ratio: string): string {
  return /^[1-9]\d{0,3}:[1-9]\d{0,3}$/.test(ratio) ? ratio : '1:1'
}

function magpieImageUrl(entry: { url?: unknown; b64_json?: unknown } | null): string {
  if (typeof entry?.b64_json === 'string' && /^[A-Za-z0-9+/]+={0,2}$/.test(entry.b64_json)) {
    return `data:image/png;base64,${entry.b64_json}`
  }
  if (typeof entry?.url === 'string' && /^https?:\/\//i.test(entry.url)) {
    try {
      return new URL(entry.url).href
    } catch {
      // Fall through to the common malformed response error.
    }
  }
  throw new Error('Magpie returned an invalid image URL or base64 payload')
}

function escapeXml(value: string): string {
  return value.replace(/[&<>]/g, (char) => {
    if (char === '&') return '&amp;'
    if (char === '<') return '&lt;'
    return '&gt;'
  })
}

function makeArchitecturalPlaceholderSvg(title: string, subtitle: string, hueA: number, hueB: number): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="450" viewBox="0 0 800 450">
    <defs>
      <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="hsl(${hueA}, 28%, 16%)"/>
        <stop offset="100%" stop-color="hsl(${hueB}, 32%, 10%)"/>
      </linearGradient>
    </defs>
    <rect width="800" height="450" fill="url(#bg)"/>
    <g stroke="rgba(255,255,255,0.08)" stroke-width="1">
      <line x1="0" y1="300" x2="800" y2="300"/>
      <line x1="160" y1="80" x2="160" y2="300"/>
      <line x1="640" y1="80" x2="640" y2="300"/>
      <line x1="160" y1="80" x2="640" y2="80"/>
      <line x1="0" y1="450" x2="160" y2="300"/>
      <line x1="800" y1="450" x2="640" y2="300"/>
    </g>
    <rect x="230" y="135" width="340" height="145" rx="8" fill="rgba(255,255,255,0.05)" stroke="rgba(255,255,255,0.18)"/>
    <text x="400" y="205" fill="#f8fafc" font-size="24" font-family="system-ui, sans-serif" font-weight="600" text-anchor="middle">${escapeXml(title)}</text>
    <text x="400" y="238" fill="#94a3b8" font-size="14" font-family="system-ui, sans-serif" text-anchor="middle">${escapeXml(subtitle)}</text>
    <text x="400" y="410" fill="#64748b" font-size="12" font-family="monospace" text-anchor="middle">MOCK PREVIEW · READY FOR GPT POOL &amp; DEEPSEEK HARNESS</text>
  </svg>`
  return `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`
}

export class ModelGateway {
  private config: GatewayConfig = {
    mode: 'mock',
    gptPoolEndpoint: 'http://127.0.0.1:3425/v1',
    gptPoolKeysCount: 0,
    deepseekHarnessEndpoint: 'http://127.0.0.1:8081/v1',
    deepseekModel: 'deepseek-reasoner',
    imageProvider: 'gpt-image / nano-banana-2 (可插拔)',
    videoProvider: '小云雀 Seedance 2.5 (首尾帧直连)',
    comfyuiEndpoint: 'http://127.0.0.1:8188',
    blenderMcpEndpoint: 'tcp://127.0.0.1:9876',
    jianyingDraftDir: '~/Movies/JianyingPro/User Data/Projects/com.lveditor.draft',
    seedanceModel: 'Seedance_2.5_flash',
    seedanceResolution: '720p'
  }

  private readonly orchestrator: AgentOrchestrator

  constructor(
    private readonly resolveBundle?: BundleResolver,
    private readonly imageTimeoutMs = MAGPIE_TIMEOUT_MS,
    skillsDir?: string,
    private readonly readChannel?: ChannelReader
  ) {
    this.orchestrator = new AgentOrchestrator({
      getConfig: () => this.getConfig(),
      makeMockPlaceholder: makeArchitecturalPlaceholderSvg,
      generateSingleLiveImage: async (prompt, ratio) => {
        const res = await this.generateMagpieImages(
          this.config.gptPoolEndpoint,
          prompt,
          DEFAULT_MAGPIE_IMAGE_MODEL,
          1,
          ratio,
          'CodeAgent'
        )
        return res[0]
      },
      skillsDir
    })
  }

  getConfig(): GatewayConfig {
    return {
      ...this.config,
      seedanceApiKey: undefined,
      seedanceHasKey: Boolean(loadLocalSeedanceKey())
    }
  }

  updateConfig(partial: Partial<GatewayConfig>): GatewayConfig {
    if (partial.seedanceApiKey && partial.seedanceApiKey.trim()) {
      saveLocalSeedanceKey(partial.seedanceApiKey.trim())
    }
    const { seedanceApiKey: _omit, seedanceHasKey: _omitFlag, ...rest } = partial
    this.config = { ...this.config, ...rest }
    return this.getConfig()
  }

  listSkills(): SkillSummary[] {
    return this.orchestrator.listSkills()
  }

  cancelAgentTask(taskId: string): boolean {
    return this.orchestrator.cancelTask(taskId)
  }

  async runAgentTask(
    request: AgentTaskRequest,
    onEvent?: (event: AgentProgressEvent) => void
  ): Promise<AgentTaskResult> {
    return this.orchestrator.runTask(request, onEvent)
  }

  private async validateConsumption(request: GenerateImagesRequest): Promise<RenderBundleConsumption> {
    if (request.renderBundleRef === undefined) return { status: 'not-requested' }

    let bundleId: string | undefined
    try {
      const ref = validateRenderBundleRef(request.renderBundleRef)
      bundleId = ref.bundleId
      if (!this.resolveBundle) throw new Error('Render bundle resolver is unavailable')
      const resolved = await this.resolveBundle(ref, request.session)
      if (!resolved) throw new Error(`Render bundle ${bundleId} was not found`)
      const bundle = validateRenderBundle(resolved)

      const identityFields = ['projectId', 'bundleId', 'sceneId', 'sceneRevision', 'cameraId', 'cameraRevision'] as const
      for (const field of identityFields) {
        if (bundle[field] !== ref[field]) {
          throw new Error(`Render bundle ${field} mismatch: requested ${ref[field]}, received ${bundle[field]}`)
        }
      }

      const channels = MOCK_RENDER_BUNDLE_CAPABILITIES.required.map((requiredType) => {
        const channel = bundle.channels.find(({ type }) => type === requiredType)
        if (!channel) throw new Error(`Missing required render channel: ${requiredType}`)
        return { type: channel.type, assetId: channel.assetId, sha256: channel.sha256, transform: 'none' as const }
      })

      return {
        status: 'validated',
        bundleId: bundle.bundleId,
        sceneId: bundle.sceneId,
        sceneRevision: bundle.sceneRevision,
        cameraId: bundle.cameraId,
        cameraRevision: bundle.cameraRevision,
        channels
      }
    } catch (error) {
      return {
        status: 'rejected',
        bundleId,
        reason: error instanceof Error ? error.message : 'Render bundle validation failed'
      }
    }
  }

  private async generateMagpieImages(
    endpoint: string, prompt: string, model: string, count: number, ratio: string, title: string
  ): Promise<GeneratedImage[]> {
    if (typeof prompt !== 'string' || !prompt.trim()) throw new Error('Magpie image generation requires a prompt')
    let url: URL
    try {
      url = new URL(endpoint)
      if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) {
        throw new Error('Invalid URL components')
      }
      url.pathname = `${url.pathname.replace(/\/+$/, '')}/images/generations`
    } catch {
      throw new Error('Invalid Magpie HTTP endpoint')
    }
    const signal = AbortSignal.timeout(this.imageTimeoutMs)
    try {
      const response = await fetch(url, {
        method: 'POST',
        redirect: 'error',
        headers: {
          'Authorization': 'Bearer magpie',
          'x-openai-actor-authorization': 'magpie',
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ model: magpieImageModel(model), prompt: prompt.trim(), n: count, size: magpieImageSize(ratio) }),
        signal
      })
      const raw = await response.text()
      let payload: { error?: { message?: unknown }; data?: Array<{ b64_json?: unknown; url?: unknown } | null> } | null = null
      try {
        payload = JSON.parse(raw)
      } catch {
        if (response.ok) throw new Error('Magpie returned an invalid JSON response')
      }
      const detail = typeof payload?.error?.message === 'string'
        ? payload.error.message.replace(/\s+/g, ' ').slice(0, 500)
        : ''
      if (!response.ok || payload?.error) {
        throw new Error(`Magpie image generation failed (HTTP ${response.status})${detail ? `: ${detail}` : ''}`)
      }
      if (!Array.isArray(payload?.data) || payload.data.length === 0) throw new Error('Magpie returned no images')
      return payload.data.slice(0, count).map((entry, index) => ({
        id: randomUUID(),
        title: `${title} #${index + 1}`,
        url: magpieImageUrl(entry)
      }))
    } catch (error) {
      if (signal.aborted) throw new Error(`Magpie image generation timed out after ${this.imageTimeoutMs} ms`)
      if (error instanceof TypeError) throw new Error('Could not connect to the Magpie image endpoint')
      throw error
    }
  }

  async testMagpieImage(prompt: string): Promise<MagpieImageTestResult> {
    try {
      const [image] = await this.generateMagpieImages(
        this.config.gptPoolEndpoint, prompt, DEFAULT_MAGPIE_IMAGE_MODEL, 1, '1:1', 'Magpie'
      )
      return { status: 'succeeded', image }
    } catch (error) {
      return { status: 'failed', error: error instanceof Error ? error.message : 'Magpie image generation failed' }
    }
  }

  private async editMagpieWithStructureImage(
    endpoint: string,
    prompt: string,
    model: string,
    count: number,
    ratio: string,
    title: string,
    referencePng: Uint8Array
  ): Promise<GeneratedImage[]> {
    let url: URL
    try {
      url = new URL(endpoint)
      url.pathname = `${url.pathname.replace(/\/+$/, '')}/images/edits`
    } catch {
      throw new Error('Invalid Magpie HTTP endpoint')
    }
    const form = new FormData()
    form.append('model', magpieImageModel(model))
    form.append('prompt', prompt.trim())
    form.append('n', String(count))
    form.append('size', magpieImageSize(ratio))
    const blobBytes = new Uint8Array(referencePng.byteLength)
    blobBytes.set(referencePng)
    form.append('image', new Blob([blobBytes], { type: 'image/png' }), 'whitebox_structure.png')

    const signal = AbortSignal.timeout(this.imageTimeoutMs)
    const response = await fetch(url, {
      method: 'POST',
      redirect: 'error',
      headers: {
        'Authorization': 'Bearer magpie',
        'x-openai-actor-authorization': 'magpie'
      },
      body: form,
      signal
    })
    const raw = await response.text()
    let payload: { error?: { message?: unknown }; data?: Array<{ b64_json?: unknown; url?: unknown } | null> } | null = null
    try {
      payload = JSON.parse(raw)
    } catch {
      if (response.ok) throw new Error('Magpie edits returned invalid JSON')
    }
    if (!response.ok || payload?.error || !Array.isArray(payload?.data) || payload.data.length === 0) {
      throw new Error(`Magpie /images/edits failed (HTTP ${response.status})`)
    }
    return payload.data.slice(0, count).map((entry, index) => ({
      id: randomUUID(),
      title: `${title} · 结构锁定 #${index + 1}`,
      url: magpieImageUrl(entry)
    }))
  }

  async generateImages(request: GenerateImagesRequest): Promise<GenerateImagesResult> {
    const { mode, gptPoolEndpoint } = this.config
    const count = Number.isFinite(request.count) ? Math.min(Math.max(Math.trunc(request.count), 1), 9) : 1
    if (mode === 'live') {
      if (request.renderBundleRef !== undefined) {
        const consumption = await this.validateConsumption(request)
        if (consumption.status !== 'validated') {
          return { images: [], simulationStatus: 'live', consumption }
        }
        if (!this.readChannel) {
          return {
            images: [],
            simulationStatus: 'live',
            consumption: {
              status: 'rejected',
              bundleId: consumption.bundleId,
              reason: 'Magpie image generations accepts text prompts. RGB and Depth inputs require a separate adapter.'
            }
          }
        }
        // 读取白模 RGB（优先带红字标注的叠图）与结构化家具清单，锁定空间结构生图
        const overlay = await this.readChannel(request.renderBundleRef, 'annotation-overlay', request.session)
        const rgb = overlay ?? (await this.readChannel(request.renderBundleRef, 'rgb', request.session))
        const annRaw = await this.readChannel(request.renderBundleRef, 'annotations', request.session)
        let structureHint = ''
        if (annRaw) {
          try {
            const parsed = JSON.parse(new TextDecoder().decode(annRaw.bytes)) as { annotations?: Array<{ text: string }> }
            const names = (parsed.annotations ?? []).map((a) => a.text).filter(Boolean)
            if (names.length > 0) {
              structureHint = ` Strictly preserve exact room geometry, ceiling height, window cutout position and furniture layout: ${names.join(', ')}.`
            }
          } catch {
            // ignore malformed annotation JSON
          }
        }
        const enrichedPrompt = `${request.prompt.trim()}.${structureHint} Realistic interior architectural photography, no text, no watermark.`
        if (rgb) {
          try {
            const images = await this.editMagpieWithStructureImage(
              gptPoolEndpoint, enrichedPrompt, request.model, count, request.ratio, request.nodeType, rgb.bytes
            )
            return { images, simulationStatus: 'live', consumption }
          } catch {
            // 若上游网关暂未开放 /images/edits，平滑回退到带结构锚定约束的文生图
          }
        }
        const images = await this.generateMagpieImages(
          gptPoolEndpoint, enrichedPrompt, request.model, count, request.ratio, request.nodeType
        )
        return { images, simulationStatus: 'live', consumption }
      }
      // 支持 3D 工作室「当前视角一键截图出实拍效果图」直连 /images/edits 锁定结构
      if (request.structureImageDataUrl && /^data:image\/[a-zA-Z0-9.+-]+;base64,/.test(request.structureImageDataUrl)) {
        const b64 = request.structureImageDataUrl.split(',')[1]
        if (b64) {
          try {
            const bytes = new Uint8Array(Buffer.from(b64, 'base64'))
            const images = await this.editMagpieWithStructureImage(
              gptPoolEndpoint, request.prompt, request.model, count, request.ratio, request.nodeType, bytes
            )
            return { images, simulationStatus: 'live', consumption: { status: 'not-requested' } }
          } catch {
            // 若上游暂不支持 edits，平滑回退到标准文生图
          }
        }
      }
      const images = await this.generateMagpieImages(
        gptPoolEndpoint, request.prompt, request.model, count, request.ratio, request.nodeType
      )
      return { images, simulationStatus: 'live', consumption: { status: 'not-requested' } }
    }

    await new Promise((r) => setTimeout(r, 500))
    const consumption = await this.validateConsumption(request)
    if (consumption.status === 'rejected') {
      return { images: [], simulationStatus: 'simulated', consumption }
    }

    const images = Array.from({ length: count }, (_, i) => ({
      id: `node_img_${Date.now()}_${i}`,
      title: `${request.nodeType} #${i + 1}`,
      url: makeArchitecturalPlaceholderSvg(
        `${request.nodeType} · 方案 ${i + 1}`,
        `${request.model} · ${request.ratio} · ${(request.prompt || '默认空间风格').slice(0, 18)}`,
        200 + i * 18,
        240 + i * 12
      )
    }))
    return { images, simulationStatus: 'simulated', consumption }
  }
}
