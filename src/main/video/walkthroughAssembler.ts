import { randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { deflateSync } from 'node:zlib'
import type { WalkthroughAssembleRequest, WalkthroughAssembleResult, WalkthroughWaypoint } from '../../shared/video/walkthroughTypes'
import { resolveBin, runExecFile, safeSlugName } from '../shared/cliAndImageUtils'
import { exportJianyingDraft } from './jianyingDraft'
import { materializeImageSourceToFile } from './seedanceClient'

const clampUnitCoord = (val: unknown): number => Math.max(0.04, Math.min(0.96, typeof val === 'number' && Number.isFinite(val) ? val : 0.5))

async function probeVideoDurationSec(videoPath: string): Promise<number> {
  try {
    const { stdout } = await runExecFile(resolveBin('ffprobe'), ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=noprint_wrappers=1:nokey=1', videoPath])
    const v = Number.parseFloat(stdout.trim())
    return Number.isFinite(v) && v > 0.2 ? v : 5.0
  } catch { return 5.0 }
}

const PNG_CRC_TABLE = Uint32Array.from({ length: 256 }, (_, n) => {
  let c = n
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  return c >>> 0
})

function encodeRgbaPng(width: number, height: number, rgba: Uint8Array): Buffer {
  const chunk = (type: string, data: Buffer): Buffer => {
    const len = Buffer.alloc(4), crc = Buffer.alloc(4)
    len.writeUInt32BE(data.length, 0)
    const body = Buffer.concat([Buffer.from(type, 'ascii'), data])
    let c = 0xffffffff
    for (let i = 0; i < body.length; i++) c = PNG_CRC_TABLE[(c ^ body[i]) & 0xff] ^ (c >>> 8)
    crc.writeUInt32BE((c ^ 0xffffffff) >>> 0, 0)
    return Buffer.concat([len, body, crc])
  }
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(width, 0); ihdr.writeUInt32BE(height, 4); ihdr[8] = 8; ihdr[9] = 6
  const stride = width * 4 + 1, raw = Buffer.alloc(stride * height)
  for (let y = 0; y < height; y++) raw.set(rgba.subarray(y * width * 4, (y + 1) * width * 4), y * stride + 1)
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw, { level: 6 })), chunk('IEND', Buffer.alloc(0))])
}

function buildFallbackDotPng(destPath: string): void {
  const size = 26, buf = new Uint8Array(size * size * 4)
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const d = Math.hypot(x - 12.5, y - 12.5), i = (y * size + x) * 4
      if (d <= 5.5) buf.set([239, 68, 68, 255], i)
      else if (d <= 7.8) buf.set([255, 255, 255, 245], i)
      else if (d <= 12.2) buf.set([239, 68, 68, Math.max(0, Math.round((1 - (d - 7.8) / 4.4) * 110))], i)
    }
  }
  writeFileSync(destPath, encodeRgbaPng(size, size, buf))
}

function buildFallbackMinimapPng(
  destPath: string, mapW: number, mapH: number, innerX: number, innerY: number, innerW: number, innerH: number,
  waypoints: WalkthroughWaypoint[], layer: 'full' | 'bg-only' | 'route-only' = 'full'
): void {
  const buf = new Uint8Array(mapW * mapH * 4)
  const setPx = (x: number, y: number, r: number, g: number, b: number, a: number) => {
    const ix = Math.round(x), iy = Math.round(y)
    if (ix >= 0 && ix < mapW && iy >= 0 && iy < mapH) buf.set([r, g, b, a], (iy * mapW + ix) * 4)
  }
  if (layer !== 'route-only') {
    for (let y = 0; y < mapH; y++) {
      for (let x = 0; x < mapW; x++) {
        const b = x < 2 || x >= mapW - 2 || y < 2 || y >= mapH - 2
        setPx(x, y, b ? 212 : 12, b ? 180 : 12, b ? 131 : 16, b ? 180 : 215)
      }
    }
    for (let x = innerX; x < innerX + innerW; x++) { setPx(x, innerY, 255, 255, 255, 36); setPx(x, innerY + innerH, 255, 255, 255, 36) }
    for (let y = innerY; y < innerY + innerH; y++) { setPx(innerX, y, 255, 255, 255, 36); setPx(innerX + innerW, y, 255, 255, 255, 36) }
  }
  if (layer !== 'bg-only') {
    const pts = waypoints.map((w) => ({ x: innerX + clampUnitCoord(w.x) * innerW, y: innerY + clampUnitCoord(w.y) * innerH }))
    for (let k = 0; k < pts.length - 1; k++) {
      const a = pts[k], b = pts[k + 1], steps = Math.max(12, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y)))
      for (let s = 0; s <= steps; s++) {
        if (Math.floor(s / 5) % 2 === 1) continue
        const px = a.x + (b.x - a.x) * (s / steps), py = a.y + (b.y - a.y) * (s / steps)
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) setPx(px + dx, py + dy, 212, 180, 131, 235)
      }
    }
    for (const p of pts) {
      for (let dy = -6; dy <= 6; dy++) for (let dx = -6; dx <= 6; dx++) {
        const d = Math.hypot(dx, dy)
        if (d <= 6 && d >= 4) setPx(p.x + dx, p.y + dy, 212, 180, 131, 255)
        else if (d < 4) setPx(p.x + dx, p.y + dy, 24, 24, 30, 255)
      }
    }
  }
  writeFileSync(destPath, encodeRgbaPng(mapW, mapH, buf))
}

async function buildMinimapAssets(workDir: string, floorplanPath: string | null, waypoints: WalkthroughWaypoint[], minimapOverlayDataUrl?: string, dotOverlayDataUrl?: string) {
  const mapW = 300, mapH = 210, innerX = 14, innerY = 30, innerW = 272, innerH = 170
  const minimapPng = join(workDir, 'minimap.png'), dotPng = join(workDir, 'dot.png')
  if (minimapOverlayDataUrl?.startsWith('data:image/png;base64,')) {
    writeFileSync(minimapPng, Buffer.from(minimapOverlayDataUrl.split(',')[1], 'base64'))
  } else if (floorplanPath && existsSync(floorplanPath)) {
    const bg = join(workDir, 'minimap_bg.png'), route = join(workDir, 'minimap_route.png')
    buildFallbackMinimapPng(bg, mapW, mapH, innerX, innerY, innerW, innerH, waypoints, 'bg-only')
    buildFallbackMinimapPng(route, mapW, mapH, innerX, innerY, innerW, innerH, waypoints, 'route-only')
    const fc = `[1:v]scale=${innerW}:${innerH}:force_original_aspect_ratio=decrease,format=rgba,colorchannelmixer=aa=0.82[fp];[0:v][fp]overlay=${innerX}+(${innerW}-overlay_w)/2:${innerY}+(${innerH}-overlay_h)/2[with_fp];[with_fp][2:v]overlay=0:0[out]`
    await runExecFile(resolveBin('ffmpeg'), ['-y', '-i', bg, '-i', floorplanPath, '-i', route, '-filter_complex', fc, '-map', '[out]', minimapPng], { timeout: 20_000 })
  } else {
    buildFallbackMinimapPng(minimapPng, mapW, mapH, innerX, innerY, innerW, innerH, waypoints, 'full')
  }
  if (dotOverlayDataUrl?.startsWith('data:image/png;base64,')) writeFileSync(dotPng, Buffer.from(dotOverlayDataUrl.split(',')[1], 'base64'))
  else buildFallbackDotPng(dotPng)
  return { minimapPng, dotPng, mapW, mapH, innerX, innerY, innerW, innerH }
}

function buildPiecewiseExpr(segments: Array<{ startSec: number; endSec: number; fromVal: number; toVal: number }>): string {
  if (segments.length === 0) return '0'
  let expr = segments[segments.length - 1].toVal.toFixed(1)
  for (let i = segments.length - 1; i >= 0; i--) {
    const s = segments[i], span = Math.max(0.05, s.endSec - s.startSec)
    const interp = `${s.fromVal.toFixed(1)}+${(s.toVal - s.fromVal).toFixed(2)}*((t-${s.startSec.toFixed(2)})/${span.toFixed(2)})`
    expr = `if(between(t,${s.startSec.toFixed(2)},${s.endSec.toFixed(2)}),${interp},${expr})`
  }
  return expr
}

async function renderL1OfflineSegment(startImg: string, endImg: string, dur: number, outMp4: string, width: number, height: number, fps: number): Promise<void> {
  const tail = ['-map', '[vout]', '-t', String(dur), '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-pix_fmt', 'yuv420p', outMp4]
  if (startImg === endImg) {
    const n = Math.max(1, Math.round(dur * fps))
    const fc = `[0:v]scale=${width * 2}:${height * 2}:force_original_aspect_ratio=increase,crop=${width * 2}:${height * 2},zoompan=z='min(1.12,1.04+0.08*on/${n})':x='max(0,min(iw-iw/zoom,iw/2-(iw/zoom/2)+(iw*0.015)*(2*on/${n}-1)))':y='ih/2-(ih/zoom/2)':d=${n}:s=${width}x${height}:fps=${fps},setsar=1,format=yuv420p[vout]`
    await runExecFile(resolveBin('ffmpeg'), ['-y', '-i', startImg, '-filter_complex', fc, ...tail], { timeout: 90_000 })
    return
  }
  const half = Math.max(1.5, dur * 0.56), fade = Math.min(0.65, half * 0.45), offset = Math.max(0.5, Number((half - fade).toFixed(2)))
  const kb = (idx: number, f: number, lbl: string) =>
    `[${idx}:v]scale=${width * 2}:${height * 2}:force_original_aspect_ratio=increase,crop=${width * 2}:${height * 2},zoompan=z='min(1.08,1+0.08*on/${f})':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=${f}:s=${width}x${height}:fps=${fps},setsar=1,format=yuv420p[${lbl}]`
  const fc = `${kb(0, Math.round(half * fps), 'va')};${kb(1, Math.round((dur - offset) * fps), 'vb')};[va][vb]xfade=transition=fade:duration=${fade}:offset=${offset}[vout]`
  await runExecFile(resolveBin('ffmpeg'), ['-y', '-i', startImg, '-i', endImg, '-filter_complex', fc, ...tail], { timeout: 90_000 })
}

async function generateAmbientBgm(outWav: string, durationSec: number): Promise<void> {
  const dur = Math.max(2, durationSec), fadeDur = dur >= 45 ? 2.4 : 1.8, fadeStart = Math.max(0.5, dur - fadeDur)
  const bundled = [
    join(__dirname, '../../resources/audio/showroom_lounge_bgm.mp3'),
    join(process.resourcesPath || '', 'audio/showroom_lounge_bgm.mp3'),
    join(process.cwd(), 'resources/audio/showroom_lounge_bgm.mp3')
  ].find((p) => existsSync(p))
  if (bundled) {
    await runExecFile(resolveBin('ffmpeg'), [
      '-y', '-stream_loop', '-1', '-i', bundled, '-t', dur.toFixed(2),
      '-af', `atrim=0:${dur.toFixed(2)},asetpts=PTS-STARTPTS,afade=t=in:st=0:d=0.05,afade=t=out:st=${fadeStart.toFixed(2)}:d=${fadeDur.toFixed(1)},aresample=48000`,
      '-c:a', 'pcm_s16le', outWav
    ], { timeout: 60_000 })
    return
  }
  await runExecFile(resolveBin('ffmpeg'), [
    '-y', '-f', 'lavfi', '-i', `aevalsrc=0.045*sin(2*PI*220*t)+0.032*sin(2*PI*277.18*t)+0.028*sin(2*PI*329.63*t):s=44100:d=${dur.toFixed(2)}`,
    '-af', `lowpass=f=850,afade=t=in:st=0:d=0.1,afade=t=out:st=${fadeStart.toFixed(2)}:d=1.8`, outWav
  ], { timeout: 30_000 })
}

export async function assembleHomeownerWalkthrough(
  request: WalkthroughAssembleRequest,
  projectDir: string,
  options: { resolveProtocolBytes?: (url: string) => Promise<{ bytes: Uint8Array; mimeType: string } | null>; toVideoPreviewUrl: (absFilePath: string) => string }
): Promise<WalkthroughAssembleResult> {
  if (request.segments.length === 0) throw new Error('至少需要 2 个漫游锚点（1 段路线）才能合成房主漫游视频')
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)
  const baseName = safeSlugName(request.projectTitle, '全屋房主漫游', 32)
  const outRoot = join(projectDir, 'videos', 'walkthroughs', `${baseName}_${stamp}_${randomUUID().slice(0, 6)}`)
  const workDir = join(outRoot, '_work')
  mkdirSync(workDir, { recursive: true })
  const width = 1920, height = 1080, fps = 30, ffmpeg = resolveBin('ffmpeg')

  try {
    const clips: Array<{ path: string; durationSec: number; fromRoom: string; toRoom: string; title: string; singleRoomExplore: boolean }> = []
    for (let i = 0; i < request.segments.length; i++) {
      const seg = request.segments[i], normOut = join(workDir, `seg_${String(i + 1).padStart(2, '0')}.mp4`)
      let durationSec: number
      if (request.mode === 'l2-seedance' && seg.videoPath && existsSync(seg.videoPath)) {
        await runExecFile(ffmpeg, ['-y', '-i', seg.videoPath, '-vf', `scale=${width}:${height}:force_original_aspect_ratio=increase,crop=${width}:${height},fps=${fps},setsar=1,format=yuv420p`, '-an', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '18', normOut], { timeout: 120_000 })
        durationSec = await probeVideoDurationSec(normOut)
      } else {
        if (!seg.startImageSource?.trim()) throw new Error(`第 ${i + 1} 段（${seg.title}）缺少首帧效果图，请先为对应锚点上传或选择效果图`)
        const startFile = await materializeImageSourceToFile(seg.startImageSource, join(workDir, `l1_start_${i}`), options.resolveProtocolBytes)
        const useSingle = Boolean(seg.singleRoomExplore) || !seg.endImageSource?.trim()
        const endFile = useSingle ? startFile : await materializeImageSourceToFile(seg.endImageSource!, join(workDir, `l1_end_${i}`), options.resolveProtocolBytes)
        const p = Number(seg.durationSec)
        durationSec = Math.max(3, Math.min(8, Number.isFinite(p) && p > 0 ? p : 4.5))
        await renderL1OfflineSegment(startFile, endFile, durationSec, normOut, width, height, fps)
      }
      clips.push({ path: normOut, durationSec, fromRoom: seg.fromRoom, toRoom: seg.toRoom, title: seg.title, singleRoomExplore: Boolean(seg.singleRoomExplore) })
    }

    const concatRawPath = join(workDir, 'concat_raw.mp4')
    const transitionSec = clips.length > 1 ? 0.2 : 0
    let totalDurationSec = clips[0].durationSec
    if (clips.length === 1) {
      await runExecFile(ffmpeg, ['-y', '-i', clips[0].path, '-c', 'copy', concatRawPath], { timeout: 60_000 })
    } else {
      const filters: string[] = []
      let accDur = clips[0].durationSec, lastLabel = '0:v'
      for (let i = 1; i < clips.length; i++) {
        const offset = Math.max(0.2, Number((accDur - transitionSec).toFixed(3)))
        const outLabel = i === clips.length - 1 ? 'vconcat' : `xf${i}`
        filters.push(`[${lastLabel}][${i}:v]xfade=transition=fade:duration=${transitionSec}:offset=${offset}[${outLabel}]`)
        lastLabel = outLabel; accDur = offset + clips[i].durationSec
      }
      totalDurationSec = Number(accDur.toFixed(2))
      await runExecFile(ffmpeg, ['-y', ...clips.flatMap((c) => ['-i', c.path]), '-filter_complex', filters.join(';'), '-map', `[${lastLabel}]`, '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '18', '-pix_fmt', 'yuv420p', concatRawPath], { timeout: 180_000 })
    }

    const hdVideoPath = join(outRoot, `${baseName}_房主视角漫游_1080P高清.mp4`)
    let bgmPath: string | null = null
    if (request.includeBgm) { bgmPath = join(workDir, 'ambient_bgm.wav'); await generateAmbientBgm(bgmPath, totalDurationSec) }

    if (request.includeMinimap && request.waypoints.length >= 2) {
      let fpLocal: string | null = null
      if (request.floorplanImageSource) {
        try { fpLocal = await materializeImageSourceToFile(request.floorplanImageSource, join(workDir, 'floorplan_ref'), options.resolveProtocolBytes) } catch { fpLocal = null }
      }
      const mm = await buildMinimapAssets(workDir, fpLocal, request.waypoints, request.minimapOverlayDataUrl, request.dotOverlayDataUrl)
      const mapX = width - mm.mapW - 28, mapY = height - mm.mapH - 28
      const xSegs: Array<{ startSec: number; endSec: number; fromVal: number; toVal: number }> = []
      const ySegs: Array<{ startSec: number; endSec: number; fromVal: number; toVal: number }> = []
      let cursor = 0
      for (let i = 0; i < clips.length; i++) {
        const clip = clips[i], wpA = request.waypoints[Math.min(i, request.waypoints.length - 1)]
        const wpB = clip.singleRoomExplore ? wpA : request.waypoints[Math.min(i + 1, request.waypoints.length - 1)]
        const endT = cursor + Math.max(0.2, clip.durationSec - (i > 0 ? transitionSec : 0))
        xSegs.push({ startSec: cursor, endSec: endT, fromVal: mapX + mm.innerX + clampUnitCoord(wpA.x) * mm.innerW - 13, toVal: mapX + mm.innerX + clampUnitCoord(wpB.x) * mm.innerW - 13 })
        ySegs.push({ startSec: cursor, endSec: endT, fromVal: mapY + mm.innerY + clampUnitCoord(wpA.y) * mm.innerH - 13, toVal: mapY + mm.innerY + clampUnitCoord(wpB.y) * mm.innerH - 13 })
        cursor = endT
      }
      const fc = `[0:v][1:v]overlay=${mapX}:${mapY}[vm];[vm][2:v]overlay=x='${buildPiecewiseExpr(xSegs)}':y='${buildPiecewiseExpr(ySegs)}':shortest=0[vfinal]`
      await runExecFile(ffmpeg, [
        '-y', '-i', concatRawPath, '-i', mm.minimapPng, '-i', mm.dotPng, ...(bgmPath ? ['-i', bgmPath] : []),
        '-filter_complex', fc, '-map', '[vfinal]', ...(bgmPath ? ['-map', '3:a', '-c:a', 'aac', '-b:a', '128k', '-shortest'] : []),
        '-c:v', 'libx264', '-preset', 'medium', '-crf', '18', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', hdVideoPath
      ], { timeout: 240_000 })
    } else if (bgmPath) {
      await runExecFile(ffmpeg, ['-y', '-i', concatRawPath, '-i', bgmPath, '-map', '0:v', '-map', '1:a', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '128k', '-shortest', '-movflags', '+faststart', hdVideoPath], { timeout: 120_000 })
    } else {
      await runExecFile(ffmpeg, ['-y', '-i', concatRawPath, '-c', 'copy', '-movflags', '+faststart', hdVideoPath], { timeout: 60_000 })
    }

    const hdBytes = statSync(hdVideoPath).size
    let wechatVideoPath: string | undefined, wechatBytes: number | undefined
    if (request.exportWechatCopy) {
      wechatVideoPath = join(outRoot, `${baseName}_房主视角漫游_微信直发版.mp4`)
      const kbps = Math.max(700, Math.min(2600, Math.floor((12.5 * 8 * 1024) / Math.max(5, totalDurationSec) - 128)))
      await runExecFile(ffmpeg, [
        '-y', '-i', hdVideoPath, '-vf', 'scale=1280:720:force_original_aspect_ratio=decrease,pad=1280:720:(ow-iw)/2:(oh-ih)/2',
        '-c:v', 'libx264', '-preset', 'medium', '-b:v', `${kbps}k`, '-maxrate', `${Math.round(kbps * 1.25)}k`, '-bufsize', `${kbps * 2}k`,
        '-c:a', 'aac', '-b:a', '96k', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', wechatVideoPath
      ], { timeout: 180_000 })
      wechatBytes = statSync(wechatVideoPath).size
    }

    let jianyingDraftDir: string | undefined
    if (request.exportJianyingDraft) {
      jianyingDraftDir = exportJianyingDraft({
        draftName: `${baseName}_房主漫游`, includeHuman: false,
        videoModel: request.mode === 'l2-seedance' ? 'Seedance 2.5 (小云雀)' : 'Local 2.5D Walkthrough', bgmTitle: '静谧空间漫游氛围音',
        shots: clips.map((c, idx) => {
          const mp = existsSync(c.path) ? c.path : hdVideoPath
          return { id: `wt_${idx + 1}`, title: c.title, prompt: `${c.fromRoom} -> ${c.toRoom}`, durationSec: c.durationSec, videoPath: mp, imageUrl: mp }
        })
      }, projectDir).draftDir
    }
    return { hdVideoPath, hdPreviewUrl: options.toVideoPreviewUrl(hdVideoPath), hdBytes, wechatVideoPath, wechatBytes, jianyingDraftDir, totalDurationSec, segmentCount: clips.length, mode: request.mode }
  } finally {
    try { rmSync(workDir, { recursive: true, force: true }) } catch { /* best-effort cleanup */ }
  }
}
