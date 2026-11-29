import type { ComfyProbeResult } from '../../shared/bridgeApi'

export async function probeComfyUI(endpoint: string, timeoutMs = 4000): Promise<ComfyProbeResult> {
  let url: URL
  try {
    url = new URL(endpoint)
    if (!['http:', 'https:'].includes(url.protocol)) {
      return { available: false, endpoint, error: '仅支持 http/https ComfyUI 端点' }
    }
    url.pathname = `${url.pathname.replace(/\/+$/, '')}/system_stats`
  } catch {
    return { available: false, endpoint, error: 'ComfyUI 地址格式无效' }
  }

  try {
    const res = await fetch(url, {
      method: 'GET',
      signal: AbortSignal.timeout(timeoutMs)
    })
    if (!res.ok) {
      return { available: false, endpoint, error: `ComfyUI 返回 HTTP ${res.status}` }
    }
    const data = (await res.json()) as {
      system?: { comfyui_version?: string; os?: string }
      devices?: Array<{ name?: string; type?: string; vram_total?: number }>
    }
    const gpu = data.devices?.[0]
    return {
      available: true,
      endpoint,
      version: data.system?.comfyui_version || 'unknown',
      deviceName: gpu?.name || gpu?.type || 'CPU/Unknown'
    }
  } catch (err) {
    return {
      available: false,
      endpoint,
      error: err instanceof Error ? err.message : '无法连接到 ComfyUI 服务'
    }
  }
}
