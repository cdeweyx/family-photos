"""Step 2. What each stretch is: footage, damaged footage, solid color, black, static, or empty film.

Each frame gets a class from its own numbers, each second takes a vote over its neighbors, and runs too short to be a
real gap are folded into what surrounds them. Torn or snowy picture over real sound stays footage, marked damaged.

blanks.json: {duration, segments: [{start, end, kind, damaged, damage, loud}]}
Usage: python -m fp.video.blanks [--redo]
"""
import sys

import numpy as np

from .common import VIDEO, family, log, out, pool, read_json, ready_videos, runs, write_json

KINDS = ["footage", "damaged", "solid", "black", "static", "empty"]
FOOTAGE, DAMAGED, SOLID, BLACK, STATIC, EMPTY = range(6)
SOUND = -58  # dBFS: tape hiss with the picture gone sits near -70, a quiet room near -55


def med(x, k):
    """Running median over 2k+1 samples."""
    p = np.pad(x, k, mode="edge")
    return np.median(np.lib.stride_tricks.sliding_window_view(p, 2 * k + 1), axis=1)


def per_second(s, reel):
    t = s["t"]
    n = int(np.ceil(t[-1])) + 1
    idx = np.clip(np.searchsorted(t, np.arange(n) + 0.5), 1, len(t) - 1)
    a = {k: med(s[k], 3 if reel else 4)[idx] for k in
         ("luma", "std", "p2", "p98", "sat", "flat", "rowdiff", "coldiff", "corr")}
    y = s["tiny"].astype(np.float32)
    corners = np.stack([y[:, :2, :2], y[:, :2, -2:], y[:, -2:, :2], y[:, -2:, -2:]]).mean((2, 3)).max(0)
    middle = y[:, 4:8, 5:11].mean((1, 2))
    smooth = s["coldiff"] / (s["std"] + 1)
    a["lamp"] = med(((corners < 45) & (middle > corners + 6) & (smooth < 0.3 - 0.0022 * np.minimum(middle, 100)) & (s["sat"] < 30)
                     & (s["corr"] > 0.97)).astype(np.float32), 3)[idx]
    # Water, fences and grass are stripy too, but only torn tape scores this high, and it comes and goes frame by frame
    torn = ((s["spike"] > 0.09) & (s["rowdiff"] > 2.2 * (s["coldiff"] + 0.5))).astype(np.float32)
    cs = np.concatenate([[0], np.cumsum(torn)])
    lo, hi = np.searchsorted(t, np.arange(n) - 9.5), np.searchsorted(t, np.arange(n) + 10.5)
    a["torn"] = (cs[hi] - cs[lo]) / np.maximum(hi - lo, 1)
    if "loud" in s:
        l = s["loud"]
        l = l[: len(l) // 2 * 2].reshape(-1, 2).max(1)
        l = np.pad(l, (0, max(0, n - len(l))), constant_values=-100)[:n]
        a["loud"] = np.convolve(np.pad(l, 2, mode="edge"), np.ones(5) / 5, "valid")
    else:
        a["loud"] = np.full(n, -100.0)
    return a


def classify(a, reel):
    n = len(a["luma"])
    c = np.full(n, FOOTAGE)
    ratio = a["rowdiff"] / (a["coldiff"] + 0.5)
    if reel:
        c[(a["std"] < 11) & (a["luma"] > 165) & (a["flat"] > 0.55)] = EMPTY  # clear leader
        c[a["lamp"] > 0.5] = EMPTY  # bare projector lamp
        c[(a["p98"] < 34) | ((a["luma"] < 16) & (a["std"] < 6))] = BLACK
        return c
    gray = a["sat"] < 4
    c[a["torn"] > 0.33] = DAMAGED
    snow = gray & (ratio > 1.3) & (a["rowdiff"] > 8) & (a["corr"] < 0.75)
    c[snow] = np.where(a["loud"][snow] > SOUND, DAMAGED, STATIC)
    c[(a["flat"] > 0.93) & (a["rowdiff"] < 1.5) & (a["luma"] >= 14)] = SOLID
    c[(a["flat"] > 0.8) & (a["sat"] > 60) & (a["rowdiff"] < 6) & (a["corr"] > 0.8)] = SOLID  # VCR menus on blue
    dark = (a["p98"] < 26) & (a["std"] < 6) & (c != SOLID)
    c[(a["flat"] > 0.93) & (a["sat"] > 80)] = SOLID  # dark blue
    dark &= a["sat"] <= 80
    c[dark] = np.where(a["loud"][dark] > SOUND + 8, FOOTAGE, BLACK)
    return c


def smooth(c, reel):
    """Fold away runs too short to matter: 3 s of anything inside footage, 12 s of footage between blanks."""
    c = c.copy()
    pic = np.isin(c, (FOOTAGE, DAMAGED))
    for s, e in runs(~pic):
        if e - s < (2 if reel else 4) and s > 0 and e < len(c):
            c[s:e] = c[s - 1]
    for _ in range(2):  # damage flickers: look at a 20 s neighborhood
        d = (c == DAMAGED).astype(float)
        share = np.convolve(np.pad(d, 10, mode="edge"), np.ones(21) / 21, "valid")
        pic = np.isin(c, (FOOTAGE, DAMAGED))
        c[pic] = np.where(share[pic] > 0.5, DAMAGED, FOOTAGE)
    pic = np.isin(c, (FOOTAGE, DAMAGED))
    for s, e in runs(pic):
        blue = not reel and s and e < len(c) and c[s - 1] == SOLID and c[e] == SOLID
        if e - s < (3 if blue else 6):  # between blue screens even a few seconds is a real clip, beside static it's a glitch
            c[s:e] = c[s - 1] if s else c[min(e, len(c) - 1)]
    return c


def blanks(v, p):
    dst = out(v, "blanks.json")
    sig = VIDEO / v / "sig.npz"
    if dst.exists() and dst.stat().st_mtime > sig.stat().st_mtime and "--redo" not in sys.argv:
        return
    s = np.load(sig)
    if "spike" not in s:  # an old quick pass
        return
    s = dict(s)
    reel = family(p) == "reel"
    a = per_second(s, reel)
    raw = classify(a, reel)
    c = smooth(raw, reel)
    dur = read_json(out(v, "probe.json"))["duration"]
    seg = []
    b = [0, *(np.flatnonzero(np.diff(c)) + 1), len(c)]
    for x, y in zip(b, b[1:]):
        k = KINDS[c[x]]
        if x >= dur:
            continue
        seg.append(dict(start=int(x), end=round(min(float(y), dur), 2), kind="footage" if k == "damaged" else k, damaged=k == "damaged",
                        damage=round(float((raw[x:y] == DAMAGED).mean()), 3), loud=round(float(a["loud"][x:y].mean()), 1)))
    write_json(dst, dict(duration=dur, segments=seg))


def main():
    vids = [(v, p) for v, p in ready_videos() if (VIDEO / v / "sig.npz").exists()]
    pool(blanks, vids, label="blanks")
    tot = {}
    for v, p in vids:
        if not (VIDEO / v / "blanks.json").exists():
            continue
        for g in read_json(out(v, "blanks.json"))["segments"]:
            k = "damaged" if g["damaged"] else g["kind"]
            tot[k] = tot.get(k, 0) + g["end"] - g["start"]
    log("hours:", {k: round(x / 3600, 2) for k, x in tot.items()})


if __name__ == "__main__":
    main()
