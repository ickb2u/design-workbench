import { execFile } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { deflateSync } from 'node:zlib'
import type {
  WalkthroughAssembleRequest,
  WalkthroughAssembleResult,
  WalkthroughWaypoint
} from '../../shared/video/walkthroughTypes'
import { exportJianyingDraft } from './jianyingDraft'
import { materializeImageSourceToFile } from './seedanceClient'

const execFileAsync = promisify(execFile)

function clampUnitCoord(val: unknown): number {
  const n = typeof val === 'number' && Number.isFinite(val) ? val : 0.5
  return Math.max(0.04, Math.min(0.96, n))
}

function resolveBin(name: 'ffmpeg' | 'ffprobe'): string {
  for (const dir of ['/opt/homebrew/bin', '/usr/local/bin', '/usr/bin']) {
    const p = join(dir, name)
    if (existsSync(p)) return p
  }
  return name
}

function safeFileName(raw: string): string {
  return (raw || '全屋房主漫游')
    .replace(/[^\w\u4e00-\u9fa5-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 32) || '全屋房主漫游'
}

async function probeVideoDurationSec(videoPath: string): Promise<number> {
  try {
    const { stdout } = await execFileAsync(resolveBin('ffprobe'), [
      '-v',
      'error',
      '-show_entries',
      'format=duration',
      '-of',
      'default=noprint_wrappers=1:nokey=1',
      videoPath
    ])
    const val = Number.parseFloat(stdout.trim())
    return Number.isFinite(val) && val > 0.2 ? val : 5.0
  } catch {
    return 5.0
  }
}

/** 零依赖纯 Node RGBA PNG 编码器（兜底光栅化小地图与发光红点，跨 Mac/Win 100% 可用） */
function encodeRgbaPng(width: number, height: number, rgba: Uint8Array): Buffer {
  const crcTable = new Uint32Array(256)
  for (let n = 0; n < 256; n++) {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    crcTable[n] = c >>> 0
  }
  const crc32 = (buf: Buffer): number => {
    let c = 0xffffffff
    for (let i = 0; i < buf.length; i++) c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8)
    return (c ^ 0xffffffff) >>> 0
  }
  const chunk = (type: string, data: Buffer): Buffer => {
    const len = Buffer.alloc(4)
    len.writeUInt32BE(data.length, 0)
    const t = Buffer.from(type, 'ascii')
    const body = Buffer.concat([t, data])
    const crc = Buffer.alloc(4)
    crc.writeUInt32BE(crc32(body), 0)
    return Buffer.concat([len, body, crc])
  }
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(width, 0)
  ihdr.writeUInt32BE(height, 4)
  ihdr[8] = 8 // bit depth
  ihdr[9] = 6 // RGBA
  ihdr[10] = 0
  ihdr[11] = 0
  ihdr[12] = 0

  const stride = width * 4 + 1
  const raw = Buffer.alloc(stride * height)
  for (let y = 0; y < height; y++) {
    raw[y * stride] = 0
    raw.set(rgba.subarray(y * width * 4, (y + 1) * width * 4), y * stride + 1)
  }
  const idat = deflateSync(raw, { level: 6 })
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr),
    chunk('IDAT', idat),
    chunk('IEND', Buffer.alloc(0))
  ])
}

function buildFallbackDotPng(destPath: string): void {
  const size = 26
  const buf = new Uint8Array(size * size * 4)
  const cx = 12.5
  const cy = 12.5
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const d = Math.hypot(x - cx, y - cy)
      const i = (y * size + x) * 4
      if (d <= 5.5) {
        buf[i] = 239; buf[i + 1] = 68; buf[i + 2] = 68; buf[i + 3] = 255
      } else if (d <= 7.8) {
        buf[i] = 255; buf[i + 1] = 255; buf[i + 2] = 255; buf[i + 3] = 245
      } else if (d <= 12.2) {
        const alpha = Math.max(0, Math.round((1 - (d - 7.8) / 4.4) * 110))
        buf[i] = 239; buf[i + 1] = 68; buf[i + 2] = 68; buf[i + 3] = alpha
      }
    }
  }
  writeFileSync(destPath, encodeRgbaPng(size, size, buf))
}

function buildFallbackMinimapPng(
  destPath: string,
  mapW: number,
  mapH: number,
  innerX: number,
  innerY: number,
  innerW: number,
  innerH: number,
  waypoints: WalkthroughWaypoint[],
  layer: 'full' | 'bg-only' | 'route-only' = 'full'
): void {
  const buf = new Uint8Array(mapW * mapH * 4)
  const setPx = (x: number, y: number, r: number, g: number, b: number, a: number) => {
    const ix = Math.round(x)
    const iy = Math.round(y)
    if (ix < 0 || ix >= mapW || iy < 0 || iy >= mapH) return
    const idx = (iy * mapW + ix) * 4
    buf[idx] = r; buf[idx + 1] = g; buf[idx + 2] = b; buf[idx + 3] = a
  }
  if (layer !== 'route-only') {
    // 暗黑玻璃底板 + 暖黄铜描边
    for (let y = 0; y < mapH; y++) {
      for (let x = 0; x < mapW; x++) {
        const isBorder = x < 2 || x >= mapW - 2 || y < 2 || y >= mapH - 2
        if (isBorder) setPx(x, y, 212, 180, 131, 180)
        else setPx(x, y, 12, 12, 16, 215)
      }
    }
    // 内框线
    for (let x = innerX; x < innerX + innerW; x++) {
      setPx(x, innerY, 255, 255, 255, 36)
      setPx(x, innerY + innerH, 255, 255, 255, 36)
    }
    for (let y = innerY; y < innerY + innerH; y++) {
      setPx(innerX, y, 255, 255, 255, 36)
      setPx(innerX + innerW, y, 255, 255, 255, 36)
    }
  }
  if (layer !== 'bg-only') {
    const pts = waypoints.map((w) => ({
      x: innerX + clampUnitCoord(w.x) * innerW,
      y: innerY + clampUnitCoord(w.y) * innerH
    }))
    // 路线折线
    for (let k = 0; k < pts.length - 1; k++) {
      const a = pts[k]
      const b = pts[k + 1]
      const steps = Math.max(12, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y)))
      for (let s = 0; s <= steps; s++) {
        if (Math.floor(s / 5) % 2 === 1) continue
        const t = s / steps
        const px = a.x + (b.x - a.x) * t
        const py = a.y + (b.y - a.y) * t
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            setPx(px + dx, py + dy, 212, 180, 131, 235)
          }
        }
      }
    }
    // 锚点圆圈
    for (const p of pts) {
      for (let dy = -6; dy <= 6; dy++) {
        for (let dx = -6; dx <= 6; dx++) {
          const d = Math.hypot(dx, dy)
          if (d <= 6 && d >= 4) setPx(p.x + dx, p.y + dy, 212, 180, 131, 255)
          else if (d < 4) setPx(p.x + dx, p.y + dy, 24, 24, 30, 255)
        }
      }
    }
  }
  writeFileSync(destPath, encodeRgbaPng(mapW, mapH, buf))
}

/**
 * 构建小地图透明 PNG 与发光红色房主位置点 PNG（优先使用前端 Canvas 渲染的高清带中文字体 PNG，无则零依赖纯 Node 兜底）
 */
async function buildMinimapAssets(
  workDir: string,
  floorplanPath: string | null,
  waypoints: WalkthroughWaypoint[],
  minimapOverlayDataUrl?: string,
  dotOverlayDataUrl?: string
): Promise<{
  minimapPng: string
  dotPng: string
  mapW: number
  mapH: number
  innerX: number
  innerY: number
  innerW: number
  innerH: number
}> {
  const mapW = 300
  const mapH = 210
  const innerX = 14
  const innerY = 30
  const innerW = 272
  const innerH = 170

  const minimapPng = join(workDir, 'minimap.png')
  const dotPng = join(workDir, 'dot.png')

  if (minimapOverlayDataUrl && minimapOverlayDataUrl.startsWith('data:image/png;base64,')) {
    writeFileSync(minimapPng, Buffer.from(minimapOverlayDataUrl.split(',')[1], 'base64'))
  } else if (floorplanPath && existsSync(floorplanPath)) {
    // 分层合成：底层暗黑底板 -> 中层真实户型平面图 -> 顶层黄铜虚线路径与锚点，确保路线绝不被平面图遮盖
    const fallbackBg = join(workDir, 'minimap_bg.png')
    const fallbackRoute = join(workDir, 'minimap_route.png')
    buildFallbackMinimapPng(fallbackBg, mapW, mapH, innerX, innerY, innerW, innerH, waypoints, 'bg-only')
    buildFallbackMinimapPng(fallbackRoute, mapW, mapH, innerX, innerY, innerW, innerH, waypoints, 'route-only')
    await execFileAsync(
      resolveBin('ffmpeg'),
      [
        '-y',
        '-i',
        fallbackBg,
        '-i',
        floorplanPath,
        '-i',
        fallbackRoute,
        '-filter_complex',
        `[1:v]scale=${innerW}:${innerH}:force_original_aspect_ratio=decrease,format=rgba,colorchannelmixer=aa=0.82[fp];[0:v][fp]overlay=${innerX}+(${innerW}-overlay_w)/2:${innerY}+(${innerH}-overlay_h)/2[with_fp];[with_fp][2:v]overlay=0:0[out]`,
        '-map',
        '[out]',
        minimapPng
      ],
      { timeout: 20_000 }
    )
  } else {
    buildFallbackMinimapPng(minimapPng, mapW, mapH, innerX, innerY, innerW, innerH, waypoints, 'full')
  }

  if (dotOverlayDataUrl && dotOverlayDataUrl.startsWith('data:image/png;base64,')) {
    writeFileSync(dotPng, Buffer.from(dotOverlayDataUrl.split(',')[1], 'base64'))
  } else {
    buildFallbackDotPng(dotPng)
  }

  return { minimapPng, dotPng, mapW, mapH, innerX, innerY, innerW, innerH }
}

/**
 * 构建 FFmpeg 分段线性插值表达式：在每段 [tStart, tEnd] 内，红点从起点坐标平滑走到终点坐标
 */
function buildPiecewiseExpr(
  segments: Array<{ startSec: number; endSec: number; fromVal: number; toVal: number }>
): string {
  if (segments.length === 0) return '0'
  let expr = `${segments[segments.length - 1].toVal.toFixed(1)}`
  for (let i = segments.length - 1; i >= 0; i--) {
    const seg = segments[i]
    const span = Math.max(0.05, seg.endSec - seg.startSec)
    const delta = seg.toVal - seg.fromVal
    const interp = `${seg.fromVal.toFixed(1)}+${delta.toFixed(2)}*((t-${seg.startSec.toFixed(2)})/${span.toFixed(2)})`
    expr = `if(between(t,${seg.startSec.toFixed(2)},${seg.endSec.toFixed(2)}),${interp},${expr})`
  }
  return expr
}

/**
 * 为 L1 离线极速模式生成一段「第一视角 2.5D 推进 + 丝滑转场」的 1080p 短片
 */
async function renderL1OfflineSegment(
  startImg: string,
  endImg: string,
  durationSec: number,
  outMp4: string,
  width: number,
  height: number,
  fps: number
): Promise<void> {
  if (startImg === endImg) {
    // 单房间单图环视探索：整段连续平稳推拉+微幅横移 Ken-Burns，无中段跳切
    const totalFrames = Math.max(1, Math.round(durationSec * fps))
    const fcSingle = `[0:v]scale=${width * 2}:${height * 2}:force_original_aspect_ratio=increase,crop=${width * 2}:${height * 2},zoompan=z='min(1.12,1.04+0.08*on/${totalFrames})':x='max(0,min(iw-iw/zoom,iw/2-(iw/zoom/2)+(iw*0.015)*(2*on/${totalFrames}-1)))':y='ih/2-(ih/zoom/2)':d=${totalFrames}:s=${width}x${height}:fps=${fps},setsar=1,format=yuv420p[vout]`
    await execFileAsync(
      resolveBin('ffmpeg'),
      [
        '-y',
        '-i',
        startImg,
        '-filter_complex',
        fcSingle,
        '-map',
        '[vout]',
        '-t',
        String(durationSec),
        '-c:v',
        'libx264',
        '-preset',
        'veryfast',
        '-crf',
        '20',
        '-pix_fmt',
        'yuv420p',
        outMp4
      ],
      { timeout: 90_000 }
    )
    return
  }

  const halfDur = Math.max(1.5, durationSec * 0.56)
  const fadeDur = Math.min(0.65, halfDur * 0.45)
  const offset = Math.max(0.5, Number((halfDur - fadeDur).toFixed(2)))
  const framesA = Math.round(halfDur * fps)
  const framesB = Math.round((durationSec - offset) * fps)

  // 轻柔的前推 Ken-Burns 运镜（1.00 -> 1.07），模拟房主步入空间
  const fc = [
    `[0:v]scale=${width * 2}:${height * 2}:force_original_aspect_ratio=increase,crop=${width * 2}:${height * 2},zoompan=z='min(1.08,1+0.08*on/${framesA})':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=${framesA}:s=${width}x${height}:fps=${fps},setsar=1,format=yuv420p[va]`,
    `[1:v]scale=${width * 2}:${height * 2}:force_original_aspect_ratio=increase,crop=${width * 2}:${height * 2},zoompan=z='min(1.08,1+0.08*on/${framesB})':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=${framesB}:s=${width}x${height}:fps=${fps},setsar=1,format=yuv420p[vb]`,
    `[va][vb]xfade=transition=fade:duration=${fadeDur}:offset=${offset}[vout]`
  ].join(';')

  await execFileAsync(
    resolveBin('ffmpeg'),
    [
      '-y',
      '-i',
      startImg,
      '-i',
      endImg,
      '-filter_complex',
      fc,
      '-map',
      '[vout]',
      '-t',
      String(durationSec),
      '-c:v',
      'libx264',
      '-preset',
      'veryfast',
      '-crf',
      '20',
      '-pix_fmt',
      'yuv420p',
      outMp4
    ],
    { timeout: 90_000 }
  )
}

function resolveBundledShowroomBgm(): string | null {
  const candidates = [
    join(__dirname, '../../resources/audio/showroom_lounge_bgm.mp3'),
    join(process.resourcesPath || '', 'audio/showroom_lounge_bgm.mp3'),
    join(process.cwd(), 'resources/audio/showroom_lounge_bgm.mp3')
  ]
  for (const p of candidates) {
    if (existsSync(p)) return p
  }
  return null
}

/**
 * 准备高端房地产样板间实录轻音乐 BGM（去前奏 0.0s 直接入场 + 任意时长无上限流式循环 + 尾部优雅淡出）
 */
async function generateAmbientBgm(outWav: string, durationSec: number): Promise<void> {
  const dur = Math.max(2, durationSec)
  const fadeOutDur = dur >= 45 ? 2.4 : 1.8
  const fadeOutStart = Math.max(0.5, dur - fadeOutDur)
  const bundled = resolveBundledShowroomBgm()
  if (bundled) {
    await execFileAsync(
      resolveBin('ffmpeg'),
      [
        '-y',
        '-stream_loop',
        '-1',
        '-i',
        bundled,
        '-t',
        dur.toFixed(2),
        '-af',
        `atrim=0:${dur.toFixed(2)},asetpts=PTS-STARTPTS,afade=t=in:st=0:d=0.05,afade=t=out:st=${fadeOutStart.toFixed(2)}:d=${fadeOutDur.toFixed(1)},aresample=48000`,
        '-c:a',
        'pcm_s16le',
        outWav
      ],
      { timeout: 60_000 }
    )
    return
  }

  // 若资源文件缺失时的兜底回退
  await execFileAsync(
    resolveBin('ffmpeg'),
    [
      '-y',
      '-f',
      'lavfi',
      '-i',
      `aevalsrc=0.045*sin(2*PI*220*t)+0.032*sin(2*PI*277.18*t)+0.028*sin(2*PI*329.63*t):s=44100:d=${dur.toFixed(2)}`,
      '-af',
      `lowpass=f=850,afade=t=in:st=0:d=0.1,afade=t=out:st=${fadeOutStart.toFixed(2)}:d=1.8`,
      outWav
    ],
    { timeout: 30_000 }
  )
}

/**
 * 房主第一视角一镜到底漫游成片合成引擎：
 * - 支持 L2 Seedance 首尾帧真实片段拼接 或 L1 本地极速 2.5D 预演
 * - 自动叠加右下角实时动态户型小地图（红点随房主脚步平滑移动）
 * - 自动输出 1080P 高清版 + ≤15MB 微信直发版 + 可选剪映草稿
 */
export async function assembleHomeownerWalkthrough(
  request: WalkthroughAssembleRequest,
  projectDir: string,
  options: {
    resolveProtocolBytes?: (url: string) => Promise<{ bytes: Uint8Array; mimeType: string } | null>
    toVideoPreviewUrl: (absFilePath: string) => string
  }
): Promise<WalkthroughAssembleResult> {
  if (request.segments.length === 0) {
    throw new Error('至少需要 2 个漫游锚点（1 段路线）才能合成房主漫游视频')
  }

  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)
  const baseName = safeFileName(request.projectTitle)
  const outRoot = join(projectDir, 'videos', 'walkthroughs', `${baseName}_${stamp}_${randomUUID().slice(0, 6)}`)
  const workDir = join(outRoot, '_work')
  mkdirSync(workDir, { recursive: true })

  const width = 1920
  const height = 1080
  const fps = 30

  try {
    // 1) 准备每段规范化的 1080p/30fps MP4 片段
    const normalizedClips: Array<{
      path: string
      durationSec: number
      fromRoom: string
      toRoom: string
      title: string
      singleRoomExplore: boolean
    }> = []

    for (let i = 0; i < request.segments.length; i++) {
      const seg = request.segments[i]
      const normOut = join(workDir, `seg_${String(i + 1).padStart(2, '0')}.mp4`)

      if (request.mode === 'l2-seedance' && seg.videoPath && existsSync(seg.videoPath)) {
        // 规范化 Seedance 生成的视频为 1920x1080@30fps yuv420p，便于无缝拼接
        await execFileAsync(
          resolveBin('ffmpeg'),
          [
            '-y',
            '-i',
            seg.videoPath,
            '-vf',
            `scale=${width}:${height}:force_original_aspect_ratio=increase,crop=${width}:${height},fps=${fps},setsar=1,format=yuv420p`,
            '-an',
            '-c:v',
            'libx264',
            '-preset',
            'veryfast',
            '-crf',
            '18',
            normOut
          ],
          { timeout: 120_000 }
        )
        const actualDur = await probeVideoDurationSec(normOut)
        normalizedClips.push({
          path: normOut,
          durationSec: actualDur,
          fromRoom: seg.fromRoom,
          toRoom: seg.toRoom,
          title: seg.title,
          singleRoomExplore: Boolean(seg.singleRoomExplore)
        })
      } else {
        // L1 离线极速模式（或未生成 AI 视频的保底）
        if (!seg.startImageSource || !seg.startImageSource.trim()) {
          throw new Error(`第 ${i + 1} 段（${seg.title}）缺少首帧效果图，请先为对应锚点上传或选择效果图`)
        }
        const startFile = await materializeImageSourceToFile(
          seg.startImageSource,
          join(workDir, `l1_start_${i}`),
          options.resolveProtocolBytes
        )
        const useSingleRoom = Boolean(seg.singleRoomExplore) || !seg.endImageSource || !seg.endImageSource.trim()
        const endFile = useSingleRoom
          ? startFile
          : await materializeImageSourceToFile(
              seg.endImageSource!,
              join(workDir, `l1_end_${i}`),
              options.resolveProtocolBytes
            )
        const parsedSegDur = Number(seg.durationSec)
        const dur = Math.max(3, Math.min(8, Number.isFinite(parsedSegDur) && parsedSegDur > 0 ? parsedSegDur : 4.5))
        await renderL1OfflineSegment(startFile, endFile, dur, normOut, width, height, fps)
        normalizedClips.push({
          path: normOut,
          durationSec: dur,
          fromRoom: seg.fromRoom,
          toRoom: seg.toRoom,
          title: seg.title,
          singleRoomExplore: Boolean(seg.singleRoomExplore)
        })
      }
    }

    // 2) 无缝串联所有片段（段间 0.20s 极轻丝滑叠化，消除帧边界跳感）
    const concatRawPath = join(workDir, 'concat_raw.mp4')
    const transitionSec = normalizedClips.length > 1 ? 0.2 : 0
    let totalDurationSec = 0

    if (normalizedClips.length === 1) {
      totalDurationSec = normalizedClips[0].durationSec
      await execFileAsync(resolveBin('ffmpeg'), ['-y', '-i', normalizedClips[0].path, '-c', 'copy', concatRawPath], {
        timeout: 60_000
      })
    } else {
      const args: string[] = ['-y']
      for (const c of normalizedClips) {
        args.push('-i', c.path)
      }
      const filterParts: string[] = []
      let accDur = normalizedClips[0].durationSec
      let lastLabel = '0:v'
      for (let i = 1; i < normalizedClips.length; i++) {
        const offset = Math.max(0.2, Number((accDur - transitionSec).toFixed(3)))
        const outLabel = i === normalizedClips.length - 1 ? 'vconcat' : `xf${i}`
        filterParts.push(
          `[${lastLabel}][${i}:v]xfade=transition=fade:duration=${transitionSec}:offset=${offset}[${outLabel}]`
        )
        lastLabel = outLabel
        accDur = offset + normalizedClips[i].durationSec
      }
      totalDurationSec = Number(accDur.toFixed(2))
      args.push(
        '-filter_complex',
        filterParts.join(';'),
        '-map',
        `[${lastLabel}]`,
        '-c:v',
        'libx264',
        '-preset',
        'veryfast',
        '-crf',
        '18',
        '-pix_fmt',
        'yuv420p',
        concatRawPath
      )
      await execFileAsync(resolveBin('ffmpeg'), args, { timeout: 180_000 })
    }

    // 3) 叠加右下角实时动态平面小地图（PIP Minimap + 移动红点）+ 可选背景氛围音
    const hdVideoPath = join(outRoot, `${baseName}_房主视角漫游_1080P高清.mp4`)
    let bgmPath: string | null = null
    if (request.includeBgm) {
      bgmPath = join(workDir, 'ambient_bgm.wav')
      await generateAmbientBgm(bgmPath, totalDurationSec)
    }

    if (request.includeMinimap && request.waypoints.length >= 2) {
      let floorplanLocal: string | null = null
      if (request.floorplanImageSource) {
        try {
          floorplanLocal = await materializeImageSourceToFile(
            request.floorplanImageSource,
            join(workDir, 'floorplan_ref'),
            options.resolveProtocolBytes
          )
        } catch {
          floorplanLocal = null
        }
      }

      const mm = await buildMinimapAssets(
        workDir,
        floorplanLocal,
        request.waypoints,
        request.minimapOverlayDataUrl,
        request.dotOverlayDataUrl
      )
      const mapX = width - mm.mapW - 28
      const mapY = height - mm.mapH - 28

      // 计算每段在最终时间轴上的起止时间与红点坐标
      const xSegs: Array<{ startSec: number; endSec: number; fromVal: number; toVal: number }> = []
      const ySegs: Array<{ startSec: number; endSec: number; fromVal: number; toVal: number }> = []
      let cursor = 0
      for (let i = 0; i < normalizedClips.length; i++) {
        const clip = normalizedClips[i]
        const wpA = request.waypoints[Math.min(i, request.waypoints.length - 1)]
        // 单房探索段红点锚定在当前房间 wpA，避免误漂移到下一无关锚点
        const wpB = clip.singleRoomExplore
          ? wpA
          : request.waypoints[Math.min(i + 1, request.waypoints.length - 1)]
        const dur = clip.durationSec - (i > 0 ? transitionSec : 0)
        const endT = cursor + Math.max(0.2, dur)

        const ax = mapX + mm.innerX + clampUnitCoord(wpA.x) * mm.innerW - 13
        const ay = mapY + mm.innerY + clampUnitCoord(wpA.y) * mm.innerH - 13
        const bx = mapX + mm.innerX + clampUnitCoord(wpB.x) * mm.innerW - 13
        const by = mapY + mm.innerY + clampUnitCoord(wpB.y) * mm.innerH - 13

        xSegs.push({ startSec: cursor, endSec: endT, fromVal: ax, toVal: bx })
        ySegs.push({ startSec: cursor, endSec: endT, fromVal: ay, toVal: by })
        cursor = endT
      }

      const xExpr = buildPiecewiseExpr(xSegs)
      const yExpr = buildPiecewiseExpr(ySegs)

      const inputs = ['-y', '-i', concatRawPath, '-i', mm.minimapPng, '-i', mm.dotPng]
      if (bgmPath) inputs.push('-i', bgmPath)

      const filterComplex = `[0:v][1:v]overlay=${mapX}:${mapY}[vm];[vm][2:v]overlay=x='${xExpr}':y='${yExpr}':shortest=0[vfinal]`
      const mapArgs = ['-filter_complex', filterComplex, '-map', '[vfinal]']
      if (bgmPath) {
        mapArgs.push('-map', '3:a', '-c:a', 'aac', '-b:a', '128k', '-shortest')
      }

      await execFileAsync(
        resolveBin('ffmpeg'),
        [
          ...inputs,
          ...mapArgs,
          '-c:v',
          'libx264',
          '-preset',
          'medium',
          '-crf',
          '18',
          '-pix_fmt',
          'yuv420p',
          '-movflags',
          '+faststart',
          hdVideoPath
        ],
        { timeout: 240_000 }
      )
    } else if (bgmPath) {
      await execFileAsync(
        resolveBin('ffmpeg'),
        [
          '-y',
          '-i',
          concatRawPath,
          '-i',
          bgmPath,
          '-map',
          '0:v',
          '-map',
          '1:a',
          '-c:v',
          'copy',
          '-c:a',
          'aac',
          '-b:a',
          '128k',
          '-shortest',
          '-movflags',
          '+faststart',
          hdVideoPath
        ],
        { timeout: 120_000 }
      )
    } else {
      await execFileAsync(
        resolveBin('ffmpeg'),
        ['-y', '-i', concatRawPath, '-c', 'copy', '-movflags', '+faststart', hdVideoPath],
        { timeout: 60_000 }
      )
    }

    const hdBytes = statSync(hdVideoPath).size

    // 4) 同步输出 ≤14MB 微信直发版（720P 动态码率封顶，保证业主群秒发）
    let wechatVideoPath: string | undefined
    let wechatBytes: number | undefined
    if (request.exportWechatCopy) {
      wechatVideoPath = join(outRoot, `${baseName}_房主视角漫游_微信直发版.mp4`)
      // 目标 <= 13MB（给音频留 1MB 余量）
      const targetVideoKbps = Math.max(
        700,
        Math.min(2600, Math.floor(((12.5 * 8 * 1024) / Math.max(5, totalDurationSec)) - 128))
      )
      await execFileAsync(
        resolveBin('ffmpeg'),
        [
          '-y',
          '-i',
          hdVideoPath,
          '-vf',
          'scale=1280:720:force_original_aspect_ratio=decrease,pad=1280:720:(ow-iw)/2:(oh-ih)/2',
          '-c:v',
          'libx264',
          '-preset',
          'medium',
          '-b:v',
          `${targetVideoKbps}k`,
          '-maxrate',
          `${Math.round(targetVideoKbps * 1.25)}k`,
          '-bufsize',
          `${targetVideoKbps * 2}k`,
          '-c:a',
          'aac',
          '-b:a',
          '96k',
          '-pix_fmt',
          'yuv420p',
          '-movflags',
          '+faststart',
          wechatVideoPath
        ],
        { timeout: 180_000 }
      )
      wechatBytes = statSync(wechatVideoPath).size
    }

    // 5) 可选同步生成剪映可编辑草稿（传入真实已渲染 MP4 片段供草稿拷贝落地）
    let jianyingDraftDir: string | undefined
    if (request.exportJianyingDraft) {
      const draft = exportJianyingDraft(
        {
          draftName: `${baseName}_房主漫游`,
          shots: normalizedClips.map((c, idx) => {
            const mediaPath = existsSync(c.path) ? c.path : hdVideoPath
            return {
              id: `wt_${idx + 1}`,
              title: c.title,
              prompt: `${c.fromRoom} -> ${c.toRoom}`,
              durationSec: c.durationSec,
              videoPath: mediaPath,
              imageUrl: mediaPath
            }
          }),
          includeHuman: false,
          videoModel: request.mode === 'l2-seedance' ? 'Seedance 2.5 (小云雀)' : 'Local 2.5D Walkthrough',
          bgmTitle: '静谧空间漫游氛围音'
        },
        projectDir
      )
      jianyingDraftDir = draft.draftDir
    }

    return {
      hdVideoPath,
      hdPreviewUrl: options.toVideoPreviewUrl(hdVideoPath),
      hdBytes,
      wechatVideoPath,
      wechatBytes,
      jianyingDraftDir,
      totalDurationSec,
      segmentCount: normalizedClips.length,
      mode: request.mode
    }
  } finally {
    try {
      rmSync(workDir, { recursive: true, force: true })
    } catch {
      // best-effort temp directory cleanup
    }
  }
}
