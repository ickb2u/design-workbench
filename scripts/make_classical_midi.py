"""
生成 30.5 秒「温暖轻快・丝滑不尖锐」的 G 大调古典钢琴与弦乐拨奏室内乐（120 BPM）
专门针对产品演示优化音色：
- 彻底去掉高频尖锐的 solo 小提琴/长笛，改用温暖圆润的中低音域（C3–G5）：
  - Track 0 (Ch 0, Program 0 Acoustic Grand Piano): 轻快流淌的古典主旋律（中音区，丝滑柔和）
  - Track 1 (Ch 1, Program 46 Orchestral Harp): 优雅清透的古典竖琴分解和弦
  - Track 2 (Ch 2, Program 45 Pizzicato Strings): 轻巧有弹性的大提琴/中提琴拨奏律动
  - Track 3 (Ch 3, Program 42 Cello): 温暖厚实的低音大提琴长音托底
  - Track 4 (Ch 4, Program 49 Slow String Ensemble): 丝绒般柔和的和声铺底
"""

import os
import struct

OUT_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "demo-output", "promo-30s"))
os.makedirs(OUT_DIR, exist_ok=True)
MIDI_PATH = os.path.join(OUT_DIR, "classical_warm_30s.mid")

PPQ = 480
BPM = 120  # 1 beat = 0.500s; 60 beats (15 bars) = 30.00s exact!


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


# 15 bars at 120 BPM = exact 30.0s, warm mid-register G major progression
CHORDS = [
    (43, [55, 59, 62, 67]),  # 0 (0-2s): G
    (42, [54, 57, 62, 66]),  # 1 (2-4s): D/F#
    (40, [52, 55, 59, 64]),  # 2 (4-6s): Em
    (47, [54, 59, 62, 66]),  # 3 (6-8s): Bm
    (48, [55, 60, 64, 67]),  # 4 (8-10s): C
    (47, [55, 59, 62, 67]),  # 5 (10-12s): G/B
    (45, [55, 57, 60, 64]),  # 6 (12-14s): Am7
    (50, [54, 57, 60, 66]),  # 7 (14-16s): D7
    (43, [55, 59, 62, 67]),  # 8 (16-18s): G
    (42, [54, 57, 62, 66]),  # 9 (18-20s): D/F#
    (40, [52, 55, 59, 64]),  # 10 (20-22s): Em
    (48, [55, 60, 64, 67]),  # 11 (22-24s): C
    (47, [55, 59, 62, 67]),  # 12 (24-26s): G/B
    (50, [54, 57, 60, 66]),  # 13 (26-28s): D7 -> Finale resolve
    (43, [55, 59, 62, 67]),  # 14 (28-30s): G major warm hold
]

# Warm, singing, non-shrill mid-register Piano melody (max pitch G5=79, mostly B4..E5)
MELODY_BARS = [
    [(67, 0.5, 84), (71, 0.5, 86), (74, 1.0, 90), (71, 0.5, 80), (67, 0.5, 78), (71, 1.0, 84)],
    [(74, 0.5, 86), (71, 0.5, 82), (69, 0.5, 80), (74, 0.5, 86), (78, 1.0, 88), (74, 1.0, 80)],
    [(71, 0.5, 84), (74, 0.5, 86), (76, 1.0, 90), (74, 0.5, 82), (71, 0.5, 80), (67, 1.0, 80)],
    [(66, 0.5, 80), (71, 0.5, 84), (74, 1.0, 88), (71, 1.5, 82), (69, 0.5, 76)],
    [(67, 0.5, 82), (72, 0.5, 86), (76, 1.0, 90), (74, 0.5, 84), (72, 0.5, 80), (67, 1.0, 80)],
    [(71, 0.5, 84), (74, 0.5, 86), (79, 1.0, 90), (74, 1.0, 84), (71, 1.0, 80)],
    [(69, 0.5, 80), (72, 0.5, 84), (76, 0.5, 88), (74, 0.5, 84), (72, 1.0, 82), (69, 1.0, 78)],
    [(74, 0.75, 86), (72, 0.25, 78), (71, 0.5, 82), (69, 0.5, 80), (74, 2.0, 88)],
    # Second half (lifted, buoyant, smooth)
    [(74, 0.5, 88), (76, 0.5, 88), (79, 1.0, 92), (74, 0.5, 84), (71, 0.5, 82), (74, 1.0, 86)],
    [(78, 0.5, 88), (74, 0.5, 84), (71, 0.5, 82), (74, 0.5, 86), (78, 1.0, 90), (74, 1.0, 82)],
    [(76, 0.5, 88), (79, 0.5, 92), (76, 0.5, 86), (74, 0.5, 84), (71, 1.0, 84), (74, 1.0, 84)],
    [(72, 0.5, 84), (76, 0.5, 88), (79, 1.0, 92), (76, 0.5, 86), (72, 0.5, 82), (76, 1.0, 86)],
    [(74, 0.5, 86), (79, 0.5, 90), (74, 0.5, 84), (71, 0.5, 82), (74, 1.0, 86), (79, 1.0, 90)],
    [(78, 0.5, 88), (76, 0.5, 84), (74, 0.5, 84), (72, 0.5, 82), (74, 1.0, 86), (78, 1.0, 88)],
    [(79, 3.8, 92)],
]

piano_notes = []
harp_notes = []
pizz_notes = []
cello_notes = []
strings_notes = []

for bar, ((bass, tones), mel) in enumerate(zip(CHORDS, MELODY_BARS)):
    b0 = bar * 4.0
    # Piano melody + warm left hand
    cur = b0
    for pitch, dur, vel in mel:
        piano_notes.append((cur, dur * 0.94, pitch, vel))
        cur += dur

    if bar < 14:
        # Silky harp broken arpeggios (8 eighth notes per bar)
        arp = [tones[0], tones[1], tones[2], tones[3], tones[2], tones[1], tones[2], tones[3]]
        for step, p in enumerate(arp):
            harp_notes.append((b0 + step * 0.5, 0.9, p, 64 if step % 4 == 0 else 50))
        # Gentle bouncy pizzicato on beats 1, 2, 3, 4
        pizz_notes.append((b0 + 0.0, 0.4, bass, 76))
        pizz_notes.append((b0 + 1.0, 0.35, tones[0], 56))
        pizz_notes.append((b0 + 2.0, 0.4, bass + 7, 68))
        pizz_notes.append((b0 + 3.0, 0.35, tones[1], 56))
        # Warm Cello foundation
        cello_notes.append((b0, 3.9, bass, 72))
        # Velvety string ensemble cushion
        s_vel = 48 if bar < 8 else 58
        for tn in [tones[0], tones[1], tones[2]]:
            strings_notes.append((b0, 3.9, tn, s_vel))
    else:
        # Final bar warm cadence
        for tn in [bass, tones[0], tones[1], tones[2], tones[3]]:
            piano_notes.append((b0, 3.8, tn, 76))
            harp_notes.append((b0 + (tn % 5) * 0.08, 3.5, tn, 66))
            strings_notes.append((b0, 3.8, tn, 62))
        cello_notes.append((b0, 3.8, bass, 76))

tempo_us = int(round(60_000_000 / BPM))
meta_track = make_track([
    (0, b"\xFF\x58\x04\x04\x02\x18\x08"),
    (0, b"\xFF\x51\x03" + struct.pack(">I", tempo_us)[1:]),
])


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
    build_inst(0, 0, piano_notes, pan=58, vol=104),   # Grand Piano
    build_inst(1, 46, harp_notes, pan=74, vol=82),    # Orchestral Harp
    build_inst(2, 45, pizz_notes, pan=48, vol=80),    # Pizzicato Strings
    build_inst(3, 42, cello_notes, pan=54, vol=84),   # Warm Cello
    build_inst(4, 49, strings_notes, pan=64, vol=62), # Slow Strings Cushion
]

header = b"MThd" + struct.pack(">IHHH", 6, 1, len(tracks), PPQ)
with open(MIDI_PATH, "wb") as f:
    f.write(header)
    for tr in tracks:
        f.write(tr)

print(f"✓ Generated warm classical chamber MIDI: {MIDI_PATH}")
