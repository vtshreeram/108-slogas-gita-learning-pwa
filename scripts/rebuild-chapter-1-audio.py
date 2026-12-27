# Rebuilds chapter 1 verse recordings 1.20-1.37-38 in this app's (As It Is, 46-verse) numbering.
# The per-verse source videos follow the 47-verse numbering: from 1.20 on, each of their verses starts half a verse
# later. Each source file is a full recitation (F) then line-by-line practice (R); a half-verse piece takes the
# matching half of both, and an app verse plays all its F pieces, then all its R pieces. Source files are the
# recordings as they were before this rebuild (commit 77cdfa5):
#   mkdir -p /tmp/ch1-src && for r in 1.20 1.21-22 1.26 1.27 1.28 1.29 1.30 1.31 1.32-35 1.36 1.37-38 1.39; do
#     git show 77cdfa5:public/audio/$r.mp3 > /tmp/ch1-src/$r.mp3; done
#   python3 scripts/rebuild-chapter-1-audio.py /tmp/ch1-src public/audio
# (The old 1.40-1.46 files were whole verses one number too high: they became 1.39-1.45.) See docs/audio-audit.md.
import sys, subprocess, json
import numpy as np
SR = 22050
src, out = sys.argv[1], sys.argv[2]
def load(name):
    raw = subprocess.run(["ffmpeg", "-v", "error", "-i", f"{src}/{name}.mp3", "-ac", "1", "-ar", str(SR), "-f", "f32le", "-"], capture_output=True, check=True).stdout
    return np.frombuffer(raw, dtype=np.float32)
cache = {}
def audio(name):
    if name not in cache: cache[name] = load(name)
    return cache[name]
def snap(a, t, win=0.3):
    """Move a cut to the quietest 20 ms inside +-win seconds."""
    if t <= 0: return 0
    if t >= len(a) / SR: return len(a)
    f = int(0.02 * SR); lo = max(0, int((t - win) * SR)); hi = min(len(a) - f, int((t + win) * SR))
    best = min(range(lo, hi, f // 2), key=lambda i: float(np.sqrt(np.mean(a[i:i + f] ** 2))))
    return best + f // 2
# Source cut points in seconds: file -> {piece: (start, end)}; END = end of file.
END = 1e9
GP = {
    "20": ("1.20", {"F": (0, 16.6), "R": (16.6, END)}),
    "21": ("1.21-22", {"F1": (0, 7.6), "F2": (7.6, 18.8), "R1": (18.8, 33.9), "R2": (33.9, 57.0)}),
    "22": ("1.21-22", {"F": (57.0, 77.0), "R": (77.0, END)}),
    "26": ("1.26", {"F": (0, 17.7), "R": (17.7, END)}),
    "27": ("1.27", {"F1": (0, 7.2), "F2": (7.2, 17.5), "R1": (17.5, 31.6), "R2": (31.6, END)}),
    "28": ("1.28", {"F1": (0, 8.6), "F2": (8.6, 19.2), "R1": (19.2, 33.65), "R2": (33.65, END)}),
    "29": ("1.29", {"F1": (0, 7.6), "F2": (7.6, 14.6), "R1": (14.6, 28.95), "R2": (28.95, END)}),
    "30": ("1.30", {"F1": (0, 8.3), "F2": (8.3, 16.5), "R1": (16.5, 33.4), "R2": (33.4, END)}),
    "31": ("1.31", {"F1": (0, 7.8), "F2": (7.8, 15.7), "R1": (15.7, 29.4), "R2": (29.4, END)}),
    "32": ("1.32-35", {"F1": (0, 8.9), "F2": (8.9, 17.4), "R1": (17.4, 32.0), "R2": (32.0, 50.5)}),
    "33": ("1.32-35", {"F": (50.5, 68.0), "R": (68.0, 101.0)}),
    "34": ("1.32-35", {"F": (101.0, 117.3), "R": (117.3, 150.5)}),
    "35": ("1.32-35", {"F": (150.5, 167.8), "R": (167.8, END)}),
    "36": ("1.36", {"F1": (0, 9.5), "F2": (9.5, 16.8), "R1": (16.8, 33.55), "R2": (33.55, END)}),
    "37": ("1.37-38", {"F": (0, 16.0), "R": (16.0, 50.4)}),
    "38": ("1.37-38", {"F": (50.4, 71.5), "R": (71.5, END)}),
    "39": ("1.39", {"F": (0, 16.1), "R": (16.1, END)}),
}
# App verse -> source pieces ("1" = first half, "2" = second half, "" = whole verse).
PLAN = {
    "1.20": [("20", ""), ("21", "1")],
    "1.21-22": [("21", "2"), ("22", "")],
    "1.26": [("26", ""), ("27", "1")],
    "1.27": [("27", "2"), ("28", "1")],
    "1.28": [("28", "2"), ("29", "1")],
    "1.29": [("29", "2"), ("30", "1")],
    "1.30": [("30", "2"), ("31", "1")],
    "1.31": [("31", "2"), ("32", "1")],
    "1.32-35": [("32", "2"), ("33", ""), ("34", ""), ("35", ""), ("36", "1")],
    "1.36": [("36", "2"), ("37", "")],
    "1.37-38": [("38", ""), ("39", "")],
}
def piece(gp, kind, half):
    name, cuts = GP[gp]; a = audio(name)
    s, e = cuts[kind + half]
    s, e = snap(a, s), snap(a, min(e, len(a) / SR))
    seg = a[s:e].copy(); n = min(len(seg) // 4, int(0.03 * SR))
    if n: seg[:n] *= np.linspace(0, 1, n); seg[-n:] *= np.linspace(1, 0, n)
    return seg
report = {}
for ref, parts in PLAN.items():
    gap = np.zeros(int(0.25 * SR), dtype=np.float32)
    segs = []
    for kind in ("F", "R"):
        for gp, half in parts: segs += [piece(gp, kind, half), gap]
        segs.append(np.zeros(int(0.6 * SR), dtype=np.float32))
    pcm = np.concatenate(segs).astype(np.float32)
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "f32le", "-ar", str(SR), "-ac", "1", "-i", "-", "-map_metadata", "-1",
                    "-c:a", "libmp3lame", "-ac", "1", "-ar", str(SR), "-b:a", "32k", f"{out}/{ref}.mp3"], input=pcm.tobytes(), check=True)
    report[ref] = round(len(pcm) / SR, 1)
print(json.dumps(report))
