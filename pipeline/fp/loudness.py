"""How loud each film or tape scene is, and the gain that evens them out in the browser. The originals are only read.

    nice -n 15 python -m fp.loudness          # measure what's new, print the spread and write the gains
    nice -n 15 python -m fp.loudness --redo   # measure everything again

Writes analysis/loudness.json, one row per scene, saved as it goes so a stopped run picks up where it left off, and
analysis/levels.json, which the catalog reads.

A level is {g, lufs, peak, floor, kind, mono?}: gain in dB, then the loudness, true peak and hiss before that gain.
With mono, only one channel carries sound: play 0.5 * (left + right) on both sides. Its numbers are for that sum.
"""
import argparse, json, os, re, subprocess, time
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path

import numpy as np

from .paths import ANALYSIS, LIBRARY, ORIGINALS, read_json, write_json

OUT = ANALYSIS / "loudness.json"
SR = 48000
WORKERS = 3
ROOT = Path(__file__).resolve().parents[1]
SOURCE, BINARY = ROOT / "sound" / "main.swift", ROOT / ".build" / "fpsound"
FRAME = re.compile(rb"t: *([\d.]+) .*?M: *(-?[\d.]+|-?inf|nan) S: *(-?[\d.]+|-?inf|nan) +I: *(-?[\d.]+) LUFS +LRA: *([\d.]+) LU .*? TPK: *(\S+) +(\S+) dBFS")
TARGET = -24.0         # LUFS, the broadcast level. At -20 the old tapes' hiss stops them 6 dB short of the new ones
PEAK = -1.5            # dBFS, true peak after the gain
FLOOR = -50.0          # LUFS: hiss is never raised past this
BOOST = 12.0
ONE_SIDE = 12          # dB between left and right before it's a dead channel and not just where people stood
SUM = "pan=stereo|c0=0.5*c0+0.5*c1|c1=0.5*c0+0.5*c1"


def binary() -> Path:
    if not BINARY.exists() or BINARY.stat().st_mtime < SOURCE.stat().st_mtime:
        BINARY.parent.mkdir(exist_ok=True)
        subprocess.run(["swiftc", "-O", str(SOURCE), "-o", str(BINARY)], check=True)
    return BINARY


def db(x):
    return round(float(20 * np.log10(max(float(x), 1e-6))), 1)


def listen(path, a, b, mono=False):
    """Samples (n, 2) and what ebur128 made of them."""
    r = subprocess.run(["ffmpeg", "-hide_banner", "-nostats", "-nostdin", "-ss", f"{a:.3f}", "-t", f"{b - a:.3f}", "-i", str(path), "-vn", "-ar", str(SR), "-ac", "2",
                        "-af", (SUM + "," if mono else "") + "ebur128=peak=true:framelog=info", "-f", "f32le", "-"], capture_output=True, check=True)
    rows = [[float(v) for v in m] for m in FRAME.findall(r.stderr)]
    f = np.array(rows)
    if len(f) < 10:
        raise RuntimeError("no loudness frames")
    m, s = f[f[:, 0] >= 0.4, 1], f[f[:, 0] >= 3.0, 2]
    pct = lambda x, *q: [round(float(v), 1) for v in np.percentile(np.maximum(x, -90), q)] if len(x) else None
    return np.frombuffer(r.stdout, np.float32).reshape(-1, 2), dict(
        lufs=float(f[-1, 3]), lra=float(f[-1, 4]), peak=float(max(f[-1, 5:7].max(), -120)), m=pct(m, 1, 5, 10, 50, 95), s=pct(s, 10, 50, 95))


def hum(x):
    """dB of mains hum (60 Hz and its next harmonics) against everything else, in the quietest tenth."""
    n = SR
    w = np.array([x[i:i + n] for i in range(0, len(x) - n, n // 2)])
    if len(w) < 4:
        return None
    w = w[np.argsort(w.std(axis=1))[:max(4, len(w) // 10)]]
    p = (np.abs(np.fft.rfft(w * np.hanning(n), axis=1)) ** 2).mean(axis=0)
    lines = sum(max(p[h - 1:h + 2].sum() - 3 * np.median(p[h - 8:h + 9]), 0) for h in (60, 120, 180, 240, 300, 360))
    return round(float(10 * np.log10(lines / max(p[30:].sum() - lines, 1e-20) + 1e-6)), 1)


def classify(x):
    """Brought to one level first, so a far-off voice is still heard as a voice."""
    up = min(0.1 / max(float(np.sqrt((x ** 2).mean())), 1e-6), 30)
    r = subprocess.run([str(BINARY)], input=np.clip(x * up, -1, 1).astype(np.float32).tobytes(), capture_output=True, check=True)
    heard = json.loads(r.stdout)["labels"]
    keep = sorted(heard, key=lambda k: -heard[k][0])[:6]
    return {k: heard[k] for k in heard if k in keep or k in ("speech", "music", "singing", "wind", "wind_noise_microphone", "silence")}


def measure(it, path):
    x, r = listen(path, it["a"], it["b"])
    r["span"] = [it["a"], it["b"]]
    l, g = (float(np.sqrt((x[:, c] ** 2).mean())) for c in (0, 1))
    r["lr"] = [db(l), db(g)]
    r["same"] = round(float(np.corrcoef(x[::4].T)[0, 1]), 3) if min(l, g) > 1e-5 else None
    if abs(r["lr"][0] - r["lr"][1]) >= ONE_SIDE and max(r["lr"]) > -75:
        x, again = listen(path, it["a"], it["b"], mono=True)
        r |= again | {"mono": True}
    top = np.abs(x).max(axis=1)
    r["flat"] = round(float((top > top.max() * 0.89).mean()) * 1e6)      # samples in a million within 1 dB of the peak: many means clipped
    y = x.mean(axis=1)
    f = np.abs(np.fft.rfft(y[:len(y) // 2 * 2])) ** 2
    hz = np.fft.rfftfreq(len(y) // 2 * 2, 1 / SR)
    r["low"] = round(float(f[(hz > 15) & (hz < 160)].sum() / max(f[hz > 15].sum(), 1e-20)), 3)   # rumble's share: wind is nearly all of it
    r["hum"] = hum(y)
    r["heard"] = classify(y)
    return r


def scenes():
    files = read_json(LIBRARY / "files.json")
    probe = lambda v: read_json(ANALYSIS / "video" / v / "probe.json", {})
    for it in read_json(LIBRARY / "catalog.json")["items"]:
        if it["k"] == "s":
            yield it, ORIGINALS / files[it["v"]], bool(probe(it["v"]).get("silent"))


def hiss(rows, video):
    """{scene: noise floor}. Hiss is the same all through a tape, so it's read where the tape is quietest: in a full room
    a scene's own quietest moment is people, not noise."""
    tapes = defaultdict(list)
    for i, r in rows.items():
        tapes[video[i]].append(next((m for m in r["m"] if m > -70), r["m"][-1]))      # lower than that is a gap in the tape
    return {i: round(float(np.percentile(tapes[video[i]], 20)), 1) for i in rows}


def level(r, floor, words):
    """The gain for one scene, and what kind of sound it is."""
    h = lambda *k: max(r["heard"].get(x, [0])[0] for x in k)
    speech, music = h("speech"), h("music", "singing")
    kind = ("none" if r["lufs"] < -65 else "music" if music >= 0.5 and music > speech else "voice" if speech >= 0.3 or words and speech >= 0.1
            else "hiss" if r["lufs"] < floor + 6 or r["lufs"] < -40 and r["m"][3] - r["m"][0] < 3 else "room")      # faint and steady
    rough = 3 if h("wind_noise_microphone") >= 0.4 else 2 if r["flat"] > 300 else 0
    g = min(TARGET - rough - r["lufs"], PEAK - r["peak"], BOOST, max(0.0, FLOOR - floor))
    g = 0.0 if kind == "none" else min(g, 0.0) if kind == "hiss" else g
    return {"g": round(g, 1), "lufs": r["lufs"], "peak": r["peak"], "floor": floor, "kind": kind} | ({"mono": True} if r.get("mono") else {})


def levels(rows):
    out, items = {}, {it["id"]: (it, silent) for it, _, silent in scenes()}
    rows = {i: r for i, r in rows.items() if i in items}
    floor = hiss(rows, {i: it["v"] for i, (it, _) in items.items()})
    for i, (it, silent) in items.items():
        if silent:
            out[i] = {"g": 0, "lufs": None, "peak": None, "floor": None, "kind": "none"}
        elif i in rows:
            out[i] = level(rows[i], floor[i], bool(it.get("said")))
    return out


def spread(name, x):
    p = np.percentile(x, [5, 50, 95])
    print(f"{name}: {min(x):.1f} to {max(x):.1f} LUFS, middle 90% {p[0]:.1f} to {p[2]:.1f} ({p[2] - p[0]:.1f} dB), median {p[1]:.1f}, sd {np.std(x):.1f}")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--redo", action="store_true")
    a = ap.parse_args()
    os.nice(max(0, 15 - os.nice(0)))
    binary()
    rows = {} if a.redo else read_json(OUT, {})
    todo = [(it, p) for it, p, silent in scenes() if not silent and rows.get(it["id"], {}).get("span") != [it["a"], it["b"]]]
    print(f"{len(todo)} scenes to measure", flush=True)
    t0, bad = time.time(), 0
    with ThreadPoolExecutor(WORKERS) as pool:
        jobs = {pool.submit(measure, *j): j[0]["id"] for j in todo}
        for n, f in enumerate(as_completed(jobs), 1):
            try:
                rows[jobs[f]] = f.result()
            except Exception as e:
                bad += 1
                print(f"failed {jobs[f]}: {type(e).__name__} {e}", flush=True)
            if n % 20 == 0 or n == len(todo):
                write_json(OUT, rows)
                print(f"{n}/{len(todo)} {time.time() - t0:.0f}s", flush=True)
    print(f"{len(rows)} measured, {bad} failed", flush=True)
    got = levels(rows)
    heard = [v for v in got.values() if v["kind"] != "none"]
    spread("before", [v["lufs"] for v in heard])
    spread("after ", [v["lufs"] + v["g"] for v in heard])
    write_json(ANALYSIS / "levels.json", got)


if __name__ == "__main__":
    main()
