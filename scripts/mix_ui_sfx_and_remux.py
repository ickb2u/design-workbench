"""
精确对齐 0.00s 入场（自动裁掉 MIDI 前置静音）+ 叠加丝滑柔和的 Apple 级 UI 动效微音效
（点击「建 3D」轻触声、场景切屏柔和气流声、4 阶段出图轻脆提示音、6 项 PASS 递升微叮声）
并经暖色高频柔化滤波，彻底告别尖锐生硬感，无损重新封装 1080p 与微信版 MP4。
"""

import os
import subprocess
import wave
import numpy as np

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
OUT_DIR = os.path.join(ROOT, "demo-output", "promo-30s")
FFMPEG = "/opt/homebrew/bin/ffmpeg"

RAW_WAV = os.path.join(OUT_DIR, "classical_warm_raw.wav")
PCM_WAV = os.path.join(OUT_DIR, "classical_warm_pcm16.wav")
FINAL_WAV = os.path.join(OUT_DIR, "classical_synced_master.wav")
MP4_1080 = os.path.join(OUT_DIR, "造境工作台_30秒软件实机演示_1080p.mp4")
MP4_WX = os.path.join(OUT_DIR, "造境工作台_30秒软件实机演示_微信版.mp4")

SR = 44100
TOTAL_N = SR * 30

# Convert float WAV from AVAudioFile to clean 16-bit PCM with warm EQ (cut harsh 3-6kHz, gentle lowpass)
subprocess.run(
    [
        FFMPEG, "-y", "-i", RAW_WAV,
        "-af", "silenceremove=start_periods=1:start_threshold=-55dB,lowpass=f=4800,equalizer=f=3200:t=q:w=1.4:g=-4,equalizer=f=180:t=q:w=1.0:g=+2.5,apad=whole_dur=30",
        "-t", "30", "-ar", str(SR), "-ac", "2", "-c:a", "pcm_s16le",
        PCM_WAV,
    ],
    check=True,
    stdout=subprocess.DEVNULL,
    stderr=subprocess.DEVNULL,
)

with wave.open(PCM_WAV, "rb") as wf:
    raw = np.frombuffer(wf.readframes(wf.getnframes()), dtype=np.int16).astype(np.float64)
audio = raw.reshape(-1, 2) / 32768.0
if len(audio) < TOTAL_N:
    audio = np.pad(audio, ((0, TOTAL_N - len(audio)), (0, 0)))
audio = audio[:TOTAL_N]

# Normalize BGM cleanly to comfortable level so SFX sit naturally inside it
peak = np.max(np.abs(audio)) + 1e-9
audio = audio * (0.62 / peak)

# Tiny 0.08s micro fade-in so 0.00s starts immediately with zero click
fi = int(0.08 * SR)
audio[:fi] *= np.linspace(0, 1, fi)[:, None]


def add_soft_click(buf, t_sec, gain=0.14):
    """Silky macOS tactile pop (low-mid sine drop, zero harshness)"""
    i0 = int(t_sec * SR)
    n = int(0.045 * SR)
    if i0 + n >= len(buf):
        return
    t = np.linspace(0, 0.045, n, endpoint=False)
    freq = 680 * np.exp(-t * 48) + 210
    phase = 2 * np.pi * np.cumsum(freq) / SR
    sig = np.sin(phase) * np.exp(-t * 85) * gain
    buf[i0:i0 + n, 0] += sig
    buf[i0:i0 + n, 1] += sig


def add_silky_whoosh(buf, t_sec, dur=0.38, gain=0.075):
    """Warm filtered air swell synced to scene transitions"""
    i0 = max(0, int((t_sec - dur * 0.45) * SR))
    n = int(dur * SR)
    if i0 + n >= len(buf):
        return
    rng = np.random.default_rng(int(t_sec * 100))
    noise = rng.standard_normal(n)
    # Smooth 3-pass moving average lowpass for warm velvety air (no hiss!)
    k = np.ones(45) / 45.0
    for _ in range(3):
        noise = np.convolve(noise, k, mode="same")
    t = np.linspace(0, 1, n)
    env = np.sin(np.pi * t) ** 1.6
    sig = (noise / (np.max(np.abs(noise)) + 1e-9)) * env * gain
    buf[i0:i0 + n, 0] += sig
    buf[i0:i0 + n, 1] += sig


def add_warm_chime(buf, t_sec, freq=587.33, gain=0.10):
    """Warm marimba/celesta micro-ding for PASS badges & render reveals"""
    i0 = int(t_sec * SR)
    n = int(0.35 * SR)
    if i0 + n >= len(buf):
        return
    t = np.linspace(0, 0.35, n, endpoint=False)
    sig = (np.sin(2 * np.pi * freq * t) + 0.2 * np.sin(2 * np.pi * freq * 2 * t)) * np.exp(-t * 14) * gain
    buf[i0:i0 + n, 0] += sig * 0.95
    buf[i0:i0 + n, 1] += sig * 1.05


# Sync SFX to exact animation timestamps of render-software-demo-30s.py!
add_soft_click(audio, 2.90, 0.16)       # Act 1: Click 「建 3D」
add_silky_whoosh(audio, 4.50, 0.40)     # Act 1 -> Act 2 (3D Studio)
add_soft_click(audio, 8.90, 0.16)       # Act 2: Click 「锁定 3D 机位直出效果图」
add_silky_whoosh(audio, 10.00, 0.42)    # Act 2 -> Act 3 (4-Stage Integrated Flow)
add_warm_chime(audio, 13.00, 587.33, 0.09)  # Act 3: Stage 3 Style Render wipe starts
add_warm_chime(audio, 15.10, 783.99, 0.10)  # Act 3: Stage 4 Anti-CG GI Refine
add_silky_whoosh(audio, 16.50, 0.42)    # Act 3 -> Act 4 (Infinite Node Canvas)
add_silky_whoosh(audio, 21.50, 0.42)    # Act 4 -> Act 5 (Delivery Audit Scorecard)

# 6 soft ascending G-major pentatonic chimes synced to the 6 PASS badges!
pass_freqs = [392.0, 440.0, 493.88, 587.33, 659.25, 783.99]
for i, pf in enumerate(pass_freqs):
    add_warm_chime(audio, 21.55 + i * 0.55, pf, 0.085)

add_silky_whoosh(audio, 26.50, 0.48, 0.08)  # Act 5 -> Finale

# Final gentle fade-out at 28.6..30.0s & soft limiter
fo = int(1.4 * SR)
audio[-fo:] *= np.linspace(1, 0, fo)[:, None]
audio = np.tanh(audio * 1.15) * 0.88

pcm_out = (audio * 32767).astype(np.int16)
with wave.open(FINAL_WAV, "wb") as wf:
    wf.setnchannels(2)
    wf.setsampwidth(2)
    wf.setframerate(SR)
    wf.writeframes(pcm_out.tobytes())

for mp4, br in [(MP4_1080, "192k"), (MP4_WX, "128k")]:
    tmp = mp4 + ".tmp.mp4"
    subprocess.run(
        [
            FFMPEG, "-y", "-i", mp4, "-i", FINAL_WAV,
            "-map", "0:v:0", "-map", "1:a:0",
            "-c:v", "copy", "-c:a", "aac", "-ar", "44100", "-b:a", br,
            "-movflags", "+faststart", "-shortest", tmp,
        ],
        check=True,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )
    os.replace(tmp, mp4)

print("✓ 温暖古典室内乐 + 精准动效微音效已完成 0.00s 对齐并无损封装！")
