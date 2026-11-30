"""
生成 75 秒温暖轻快古典钢琴与弦乐室内乐（120 BPM, G 大调 A-B-C-A' 完整乐章）
+ 经 Apple DLS 真实交响乐采样音源渲染 + 叠加 8 章节毫秒级柔和 UI 动效微音效
"""

import os
import struct
import subprocess
import wave
import numpy as np

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
OUT_DIR = os.path.join(ROOT, "demo-output", "promo-75s")
os.makedirs(OUT_DIR, exist_ok=True)

FFMPEG = "/opt/homebrew/bin/ffmpeg"
SWIFT_RENDER = os.path.join(ROOT, "scripts", "render_classical_75s.swift")
MIDI_PATH = os.path.join(OUT_DIR, "classical_75s.mid")
RAW_WAV = os.path.join(OUT_DIR, "classical_75s_raw.wav")
PCM_WAV = os.path.join(OUT_DIR, "classical_75s_pcm16.wav")
MASTER_WAV = os.path.join(OUT_DIR, "classical_75s_master.wav")

PPQ = 480
BPM = 120  # 1 bar (4 beats) = 2.0s; 38 bars = 76.0s -> trimmed cleanly to 75.0s
SR = 44100
TOTAL_SEC = 75
TOTAL_N = SR * TOTAL_SEC


def vlq(val: int) -> bytes:
    out = [val & 0x7F]
    val >>= 7
    while val:
        out.append((val & 0x7F) | 0x80)
        val >>= 7
    return bytes(reversed(out))


def make_track(events):
    events.sort(key=lambda x: x[0])
    data = bytearray()
    last = 0
    for tick, payload in events:
        delta = max(0, tick - last)
        last = tick
        data.extend(vlq(delta))
        data.extend(payload)
    data.extend(b"\x00\xFF\x2F\x00")
    return b"MTrk" + struct.pack(">I", len(data)) + bytes(data)


def note_events(ch, notes):
    ev = []
    for sb, db, pitch, vel in notes:
        t0 = int(round(sb * PPQ))
        t1 = int(round((sb + db) * PPQ))
        ev.append((t0, bytes([0x90 | ch, pitch, max(1, min(127, vel))])))
        ev.append((t1, bytes([0x80 | ch, pitch, 0])))
    return ev


# 8-bar sections for rich musical development across 75 seconds (no boring 8s loop!)
SEC_A_CHORDS = [
    (43, [55, 59, 62, 67]),  # G
    (42, [54, 57, 62, 66]),  # D/F#
    (40, [52, 55, 59, 64]),  # Em
    (47, [54, 59, 62, 66]),  # Bm
    (48, [55, 60, 64, 67]),  # C
    (47, [55, 59, 62, 67]),  # G/B
    (45, [55, 57, 60, 64]),  # Am7
    (50, [54, 57, 60, 66]),  # D7
]
SEC_B_CHORDS = [
    (48, [55, 60, 64, 67]),  # C
    (50, [54, 57, 62, 66]),  # D
    (43, [55, 59, 62, 67]),  # G
    (40, [52, 55, 59, 64]),  # Em
    (45, [55, 57, 60, 64]),  # Am7
    (50, [54, 57, 60, 66]),  # D7
    (43, [55, 59, 62, 67]),  # G
    (50, [54, 57, 62, 66]),  # D
]

SEC_A_MEL = [
    [(67, 0.5, 82), (71, 0.5, 84), (74, 1.0, 88), (71, 0.5, 78), (67, 0.5, 76), (71, 1.0, 82)],
    [(74, 0.5, 84), (71, 0.5, 80), (69, 0.5, 78), (74, 0.5, 84), (78, 1.0, 86), (74, 1.0, 78)],
    [(71, 0.5, 82), (74, 0.5, 84), (76, 1.0, 88), (74, 0.5, 80), (71, 0.5, 78), (67, 1.0, 78)],
    [(66, 0.5, 78), (71, 0.5, 82), (74, 1.0, 86), (71, 1.5, 80), (69, 0.5, 74)],
    [(67, 0.5, 80), (72, 0.5, 84), (76, 1.0, 88), (74, 0.5, 82), (72, 0.5, 78), (67, 1.0, 78)],
    [(71, 0.5, 82), (74, 0.5, 84), (79, 1.0, 88), (74, 1.0, 82), (71, 1.0, 78)],
    [(69, 0.5, 78), (72, 0.5, 82), (76, 0.5, 86), (74, 0.5, 82), (72, 1.0, 80), (69, 1.0, 76)],
    [(74, 0.75, 84), (72, 0.25, 76), (71, 0.5, 80), (69, 0.5, 78), (74, 2.0, 86)],
]
SEC_B_MEL = [
    [(72, 0.5, 84), (76, 0.5, 86), (79, 1.0, 90), (76, 0.5, 84), (72, 0.5, 80), (76, 1.0, 84)],
    [(74, 0.5, 84), (78, 0.5, 88), (74, 0.5, 82), (71, 0.5, 80), (74, 1.5, 86), (72, 0.5, 78)],
    [(71, 0.5, 84), (74, 0.5, 86), (79, 1.0, 90), (78, 0.5, 84), (74, 0.5, 82), (71, 1.0, 82)],
    [(76, 0.5, 86), (74, 0.5, 82), (71, 0.5, 80), (74, 0.5, 84), (76, 1.5, 88), (74, 0.5, 80)],
    [(72, 0.5, 82), (74, 0.5, 84), (76, 0.5, 86), (79, 0.5, 88), (76, 1.0, 84), (72, 1.0, 80)],
    [(74, 0.5, 84), (76, 0.5, 86), (78, 1.0, 90), (76, 0.5, 84), (74, 0.5, 82), (72, 1.0, 80)],
    [(71, 0.5, 84), (74, 0.5, 86), (79, 1.0, 90), (74, 1.0, 84), (71, 1.0, 80)],
    [(74, 0.5, 84), (78, 0.5, 88), (76, 0.5, 84), (74, 0.5, 82), (74, 2.0, 86)],
]

# Full 38-bar sequence: A (8) + B (8) + A' (8) + B' (8) + Coda (6) = 38 bars = 76s
ALL_CHORDS = SEC_A_CHORDS + SEC_B_CHORDS + SEC_A_CHORDS + SEC_B_CHORDS + [
    (48, [55, 60, 64, 67]),  # C
    (47, [55, 59, 62, 67]),  # G/B
    (45, [55, 57, 60, 64]),  # Am7
    (50, [54, 57, 60, 66]),  # D7
    (43, [55, 59, 62, 67]),  # G
    (43, [55, 59, 62, 67]),  # G hold
]
ALL_MEL = SEC_A_MEL + SEC_B_MEL + SEC_A_MEL + SEC_B_MEL + [
    [(72, 0.5, 86), (76, 0.5, 88), (79, 1.0, 92), (76, 1.0, 86), (72, 1.0, 82)],
    [(74, 0.5, 86), (79, 0.5, 90), (74, 1.0, 86), (71, 1.0, 82), (74, 1.0, 86)],
    [(72, 0.5, 84), (74, 0.5, 86), (76, 1.0, 88), (74, 1.0, 84), (72, 1.0, 80)],
    [(74, 0.5, 86), (78, 0.5, 88), (76, 0.5, 84), (74, 0.5, 84), (78, 2.0, 90)],
    [(79, 3.8, 92)],
    [(79, 3.8, 86)],
]

piano_notes, harp_notes, pizz_notes, cello_notes, strings_notes = [], [], [], [], []
for bar, ((bass, tones), mel) in enumerate(zip(ALL_CHORDS, ALL_MEL)):
    b0 = bar * 4.0
    cur = b0
    for pitch, dur, vel in mel:
        piano_notes.append((cur, dur * 0.94, pitch, vel))
        cur += dur

    if bar < 36:
        arp = [tones[0], tones[1], tones[2], tones[3], tones[2], tones[1], tones[2], tones[3]]
        for step, p in enumerate(arp):
            harp_notes.append((b0 + step * 0.5, 0.88, p, 62 if step % 4 == 0 else 48))
        pizz_notes.append((b0 + 0.0, 0.4, bass, 74))
        pizz_notes.append((b0 + 1.0, 0.35, tones[0], 54))
        pizz_notes.append((b0 + 2.0, 0.4, bass + 7, 66))
        pizz_notes.append((b0 + 3.0, 0.35, tones[1], 54))
        cello_notes.append((b0, 3.9, bass, 70))
        s_vel = 46 if bar < 8 else (56 if bar < 24 else 62)
        for tn in [tones[0], tones[1], tones[2]]:
            strings_notes.append((b0, 3.9, tn, s_vel))
    else:
        for tn in [bass, tones[0], tones[1], tones[2], tones[3]]:
            piano_notes.append((b0, 3.8, tn, 74 if bar == 36 else 64))
            strings_notes.append((b0, 3.8, tn, 62 if bar == 36 else 52))
        cello_notes.append((b0, 3.8, bass, 72))

tempo_us = int(round(60_000_000 / BPM))
meta_track = make_track([(0, b"\xFF\x58\x04\x04\x02\x18\x08"), (0, b"\xFF\x51\x03" + struct.pack(">I", tempo_us)[1:])])


def build_inst(ch, prog, notes, pan=64, vol=95):
    ev = [
        (0, bytes([0xC0 | ch, prog])),
        (0, bytes([0xB0 | ch, 7, vol])),
        (0, bytes([0xB0 | ch, 10, pan])),
        (0, bytes([0xB0 | ch, 91, 52])),
    ]
    ev.extend(note_events(ch, notes))
    return make_track(ev)


tracks = [
    meta_track,
    build_inst(0, 0, piano_notes, pan=58, vol=104),
    build_inst(1, 46, harp_notes, pan=74, vol=80),
    build_inst(2, 45, pizz_notes, pan=48, vol=78),
    build_inst(3, 42, cello_notes, pan=54, vol=82),
    build_inst(4, 49, strings_notes, pan=64, vol=60),
]
with open(MIDI_PATH, "wb") as f:
    f.write(b"MThd" + struct.pack(">IHHH", 6, 1, len(tracks), PPQ))
    for tr in tracks:
        f.write(tr)

# Write 75s Swift DLS offline renderer
swift_code = """import Foundation
import AVFoundation
let args = CommandLine.arguments
let midiURL = URL(fileURLWithPath: args[1])
let outURL = URL(fileURLWithPath: args[2])
let dlsURL = URL(fileURLWithPath: "/System/Library/Components/CoreAudio.component/Contents/Resources/gs_instruments.dls")
let engine = AVAudioEngine()
let programs: [(UInt8, Float)] = [(0,0.95),(46,0.72),(45,0.70),(42,0.78),(49,0.56)]
let reverb = AVAudioUnitReverb()
reverb.loadFactoryPreset(.largeHall2)
reverb.wetDryMix = 28
engine.attach(reverb)
engine.connect(reverb, to: engine.mainMixerNode, format: nil)
var samplers: [AVAudioUnitSampler] = []
for (prog, vol) in programs {
    let s = AVAudioUnitSampler()
    engine.attach(s)
    engine.connect(s, to: reverb, format: nil)
    try s.loadSoundBankInstrument(at: dlsURL, program: prog, bankMSB: UInt8(kAUSampler_DefaultMelodicBankMSB), bankLSB: UInt8(kAUSampler_DefaultBankLSB))
    s.volume = vol
    samplers.append(s)
}
let format = AVAudioFormat(standardFormatWithSampleRate: 44100, channels: 2)!
let maxFrames: AVAudioFrameCount = 4096
try engine.enableManualRenderingMode(.offline, format: format, maximumFrameCount: maxFrames)
let sequencer = AVAudioSequencer(audioEngine: engine)
try sequencer.load(from: midiURL, options: [])
for i in 0..<min(sequencer.tracks.count, samplers.count) { sequencer.tracks[i].destinationAudioUnit = samplers[i] }
try engine.start()
sequencer.prepareToPlay()
try sequencer.start()
let outFile = try AVAudioFile(forWriting: outURL, settings: format.settings)
let buffer = AVAudioPCMBuffer(pcmFormat: engine.manualRenderingFormat, frameCapacity: maxFrames)!
let totalFrames: AVAudioFramePosition = 44100 * 76
while engine.manualRenderingSampleTime < totalFrames {
    let rem = totalFrames - engine.manualRenderingSampleTime
    let status = try engine.renderOffline(AVAudioFrameCount(min(AVAudioFramePosition(maxFrames), rem)), to: buffer)
    if status == .success { try outFile.write(from: buffer) } else if status == .error { exit(1) }
}
sequencer.stop(); engine.stop()
"""
with open(SWIFT_RENDER, "w") as f:
    f.write(swift_code)

subprocess.run(["/usr/bin/swift", SWIFT_RENDER, MIDI_PATH, RAW_WAV], check=True)
subprocess.run(
    [
        FFMPEG, "-y", "-i", RAW_WAV,
        "-af", "silenceremove=start_periods=1:start_threshold=-55dB,lowpass=f=4800,equalizer=f=3200:t=q:w=1.4:g=-4,equalizer=f=180:t=q:w=1.0:g=+2.5,apad=whole_dur=75",
        "-t", "75", "-ar", str(SR), "-ac", "2", "-c:a", "pcm_s16le", PCM_WAV,
    ],
    check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
)

with wave.open(PCM_WAV, "rb") as wf:
    raw = np.frombuffer(wf.readframes(wf.getnframes()), dtype=np.int16).astype(np.float64)
audio = raw.reshape(-1, 2)[:TOTAL_N] / 32768.0
if len(audio) < TOTAL_N:
    audio = np.pad(audio, ((0, TOTAL_N - len(audio)), (0, 0)))
audio *= 0.62 / (np.max(np.abs(audio)) + 1e-9)
audio[:int(0.08 * SR)] *= np.linspace(0, 1, int(0.08 * SR))[:, None]


def add_click(buf, t_sec, gain=0.14):
    i0, n = int(t_sec * SR), int(0.045 * SR)
    if i0 + n >= len(buf): return
    t = np.linspace(0, 0.045, n, endpoint=False)
    phase = 2 * np.pi * np.cumsum(680 * np.exp(-t * 48) + 210) / SR
    s = np.sin(phase) * np.exp(-t * 85) * gain
    buf[i0:i0 + n, 0] += s; buf[i0:i0 + n, 1] += s


def add_whoosh(buf, t_sec, dur=0.42, gain=0.07):
    i0, n = max(0, int((t_sec - dur * 0.45) * SR)), int(dur * SR)
    if i0 + n >= len(buf): return
    noise = np.random.default_rng(int(t_sec * 100)).standard_normal(n)
    k = np.ones(45) / 45.0
    for _ in range(3): noise = np.convolve(noise, k, mode="same")
    s = (noise / (np.max(np.abs(noise)) + 1e-9)) * (np.sin(np.pi * np.linspace(0, 1, n)) ** 1.6) * gain
    buf[i0:i0 + n, 0] += s; buf[i0:i0 + n, 1] += s


def add_chime(buf, t_sec, freq=587.33, gain=0.085):
    i0, n = int(t_sec * SR), int(0.35 * SR)
    if i0 + n >= len(buf): return
    t = np.linspace(0, 0.35, n, endpoint=False)
    s = (np.sin(2 * np.pi * freq * t) + 0.18 * np.sin(2 * np.pi * freq * 2 * t)) * np.exp(-t * 14) * gain
    buf[i0:i0 + n, 0] += s * 0.95; buf[i0:i0 + n, 1] += s * 1.05


# Sync SFX to exact 8-chapter beats!
for wt in [7.5, 16.0, 25.5, 37.5, 47.5, 55.5, 67.0]:
    add_whoosh(audio, wt)
for ct in [11.2, 14.5, 24.4, 30.2, 33.8, 51.0]:
    add_click(audio, ct)
add_chime(audio, 31.2, 587.33)
add_chime(audio, 35.0, 783.99)
for i, pf in enumerate([392.0, 440.0, 493.88, 587.33, 659.25]):
    add_chime(audio, 56.2 + i * 0.65, pf)

fo = int(2.2 * SR)
audio[-fo:] *= np.linspace(1, 0, fo)[:, None]
audio = np.tanh(audio * 1.15) * 0.88
with wave.open(MASTER_WAV, "wb") as wf:
    wf.setnchannels(2); wf.setsampwidth(2); wf.setframerate(SR)
    wf.writeframes((audio * 32767).astype(np.int16).tobytes())
print(f"✓ 75 秒温暖古典室内乐 + 精准 UI 动效母带完成：{MASTER_WAV}")
