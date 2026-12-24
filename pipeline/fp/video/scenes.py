"""Step 4. Footage worth keeping, cut into scenes a person would call one thing.

First the places the camera stopped: a jump in color and layout that doesn't come back. Then neighbors are joined while
they look and sound alike (Vision feature print, color, light, room tone, the burned-in date), cheapest join first,
until every scene is long enough and the next join would cross a real change. A long unbroken take is split at its
biggest change. When two different things still end up in one scene, a line in authored/*.splits says where to cut it
(video start | second | why). The first half keeps its id. Repeated stretches get the same scenes projected onto them,
pointing at the copy to show.

scenes.json: {cuts: [...], scenes: [{id, start, end, damaged, shots, repeat_of}]}
Usage: python -m fp.video.scenes [name filter] [--redo]
"""
import sys
from functools import lru_cache

import numpy as np

from fp import paths

from .common import VIDEO, family, log, out, read_json, ready_videos, runs, short, write_json
from .notes import called, rows as authored

MIN, MAX = 15, 360
JOIN = 0.34  # the most a join may cost once both sides are long enough
STOP = 0.09  # added when static or black sits between them
REEL_MIN, REEL_MAX, REEL_JOIN = 8, 120, 0.30


def cuts(s, a, b):
    """Times inside [a, b) where one shot ends and the next begins."""
    t = s["t"]
    k = np.flatnonzero((t >= a) & (t < b))
    if len(k) < 5:
        return []
    h = s["hist"][k].astype(np.float32) / 255
    g = s["grid"][k].reshape(len(k), -1).astype(np.float32) / 255
    y = s["tiny"][k].reshape(len(k), -1).astype(np.float32)
    y -= y.mean(1, keepdims=True)
    y /= np.linalg.norm(y, axis=1, keepdims=True) + 20

    def d(i, j):
        return (0.35 * np.abs(h[i] - h[j]).sum(1) / 2 + 1.3 * np.abs(g[i] - g[j]).mean(1) + 0.35 * (1 - (y[i] * y[j]).sum(1)) / 2)

    n = np.arange(2, len(k) - 2)
    step = d(n - 1, n)
    lasting = np.minimum.reduce([step, d(n - 2, n), d(n - 1, n + 1), d(n - 2, n + 2)])
    # against how much the picture was already moving
    pad = np.pad(step, 6, mode="reflect") if len(step) > 6 else np.pad(step, 6, mode="edge")
    w = np.lib.stride_tricks.sliding_window_view(pad, 13).copy()
    w[:, 5:8] = np.nan
    usual = np.nanpercentile(w, 70, axis=1)
    ok = (lasting > 0.13) & (step > 1.9 * usual + 0.03)
    res = []
    for i in np.flatnonzero(ok):
        x = float(t[k[n[i]]])
        if res and x - res[-1][0] < 1.2:
            if lasting[i] > res[-1][1]:
                res[-1] = (x, float(lasting[i]))
        else:
            res.append((x, float(lasting[i])))
    return res


def snow(s, a, b, torn=()):
    """Bursts of static or nothing too short to count as blank: the camera stopped there. [(start, end)]"""
    t = s["t"]
    k = np.flatnonzero((t >= a) & (t < b))
    if len(k) < 3 or "loud" not in s:
        return []
    sat, rd, cd = s["sat"][k], s["rowdiff"][k], s["coldiff"][k]
    bad = (sat < 0.8) | ((sat < 4) & (rd > 9) & (rd > 1.4 * cd))
    bad |= (s["flat"][k] > 0.93) & (s["sat"][k] > 80)
    bad |= (s["p98"][k] < 22) & (s["std"][k] < 4)
    for x, y in torn:  # on a damaged stretch the picture is snow but the sound is real, so nothing stopped
        bad &= ~((t[k] >= x) & (t[k] < y))
    res = []
    for x, y in runs(bad):
        t0, t1 = float(t[k[x]]), float(t[k[y - 1]]) + 0.34
        if res and t0 - res[-1][1] < 1.1:
            res[-1][1] = t1
        else:
            res.append([t0, t1])
    return [(x, y) for x, y in res if y - x > 0.5 or x < t[k[0]] + 0.4 or y > t[k[-1]] - 0.1]


def unit(x):
    return x / (np.linalg.norm(x, axis=-1, keepdims=True) + 1e-6)


class Desc:
    """What a stretch looks and sounds like."""

    def __init__(self, v):
        self.s = dict(np.load(VIDEO / v / "sig.npz"))
        self.l = np.load(VIDEO / v / "look.npz")
        self.P = unit(self.l["print"].astype(np.float32)) if len(self.l["t"]) else np.zeros((0, 768), np.float32)
        self.lt = self.l["t"]
        st = read_json(VIDEO / v / "stamps_raw.json", [])
        self.dates = [(r["t"], r["date"]) for r in st if r.get("date")]

    def at(self, a, b):
        s = self.s
        k = slice(*np.searchsorted(s["t"], [a, max(b, a + 0.6)]))
        g = s["grid"][k].astype(np.float32)
        lk = np.flatnonzero((self.lt >= a - 0.1) & (self.lt < b))
        d = dict(n=b - a, a=a, b=b, hist=s["hist"][k].astype(np.float32).mean(0) / 255, grid=g.mean((0, 1, 2)) / 255 if len(g) else np.zeros(3),
                 P=self.P[lk], pt=self.lt[lk])
        if "bands" in s:
            z = s["bands"][int(a * 10):max(int(b * 10), int(a * 10) + 5)].astype(np.float32)
            d["tone"] = np.percentile(z, 15, axis=0) if len(z) else np.full(8, -80.0)
        ds = [x for t, x in self.dates if a <= t < b]
        d["date"] = max(set(ds), key=ds.count) if ds else None
        return d


def likeness(P, Q):
    """How close two sets of prints are: the average of each one's best few partners across the line."""
    if not len(P) or not len(Q):
        return None
    S = P @ Q.T
    return float(np.sort(S.max(1))[-max(1, len(P) // 2):].mean() + np.sort(S.max(0))[-max(1, len(Q) // 2):].mean()) / 2


def cost(x, y):
    """0 is the same place and moment, 1 is somewhere else entirely."""
    # nearest 90 s on each side carry the comparison, so a long scene doesn't drift into matching everything
    P = x["P"][x["pt"] > x["b"] - 90]
    Q = y["P"][y["pt"] < y["a"] + 90]
    s = likeness(P, Q)
    look = 0.5 if s is None else np.clip((0.92 - s) / 0.55, 0, 1)
    color = min(1, np.abs(x["hist"] - y["hist"]).sum() / 1.2)
    light = min(1, np.abs(x["grid"] - y["grid"]).mean() * 5)
    c = 0.62 * look + 0.2 * color + 0.18 * light
    if "tone" in x:
        c = 0.87 * c + 0.13 * min(1, np.abs(x["tone"] - y["tone"]).mean() / 14)
    if x["date"] and y["date"]:
        c += 0.5 if x["date"] != y["date"] else -0.14
    return float(c)


def split_long(D, a, b, cap):
    """Break an unbroken take at its biggest change, away from the ends."""
    if b - a <= cap * 1.15:
        return [(a, b)]
    lk = np.flatnonzero((D.lt >= a) & (D.lt < b))
    best, where = -1, (a + b) / 2
    edge = max(60, (b - a) * 0.2) if cap > 150 else 20
    loud = D.s.get("loud")
    for i in lk:
        t = float(D.lt[i])
        if t - a < edge or b - t < edge:
            continue
        L, R = D.P[(D.lt >= t - 30) & (D.lt < t)], D.P[(D.lt >= t) & (D.lt < t + 30)]
        if not len(L) or not len(R):
            continue
        x = 1 - float((L.mean(0) @ R.mean(0)))
        if loud is not None:
            j = int(t * 2)
            x += 0.004 * float(np.median(loud[max(0, j - 40):j + 40]) - loud[max(0, j - 2):j + 3].min())
        if x > best:
            best, where = x, t
    return split_long(D, a, where, cap) + split_long(D, where, b, cap)


def group(D, a, b, reel, torn=()):
    lo, hi, join = (REEL_MIN, REEL_MAX, REEL_JOIN) if reel else (MIN, MAX, JOIN)
    cs = cuts(D.s, a, b)
    gaps = snow(D.s, a, b, torn)
    pieces, at = [], a
    for x, y in gaps:
        pieces.append((at, x))
        at = y
    pieces = [(x, y) for x, y in pieces + [(at, b)] if y - x >= 1.5]
    shots = []
    for lo_, hi_ in pieces:
        edges = [lo_, *[c for c, _ in cs if lo_ + 1 < c < hi_ - 1], hi_]
        for x, y in zip(edges, edges[1:]):
            shots += split_long(D, x, y, hi)
    items = [dict(D.at(x, y), shots=1) for x, y in shots]
    link = lambda x, y: cost(x, y) + (STOP if y["a"] - x["b"] > 0.4 else 0)
    costs = [link(x, y) for x, y in zip(items, items[1:])]

    def price(i):
        x, y = items[i], items[i + 1]
        n = x["n"] + y["n"]
        c = costs[i]
        if n > hi * 1.15:
            c += 1.0
        elif n > hi * 0.6:
            c += 0.25 * (n / hi - 0.6)
        short_one = min(x["n"], y["n"])
        if short_one < lo:  # a scrap has to go somewhere: its cheaper side
            c -= 0.6 * (1 - short_one / lo) + 0.25 + (0.6 if short_one < 6 else 0)
        return c

    while len(items) > 1:
        i = min(range(len(items) - 1), key=price)
        if price(i) > join:
            break
        x, y = items[i], items[i + 1]
        items[i:i + 2] = [dict(D.at(x["a"], y["b"]), shots=x["shots"] + y["shots"])]
        costs[i:i + 1] = []
        for j in (i - 1, i):
            if 0 <= j < len(items) - 1:
                costs[j] = link(items[j], items[j + 1])
    return items, cs


def scenes(v, p):
    rep = read_json(VIDEO / v / "repeats.json")
    reel = family(p) == "reel"
    D = Desc(v)
    rows, allcuts = [], []
    # damaged and clean pieces that touch are one stretch of footage: a scene is damaged when half of it is
    spans, torn = [], []
    for g in rep["segments"]:
        if g["kind"] != "footage" or g["repeat_of"]:
            continue
        if g["damaged"]:
            torn.append((g["start"], g["end"]))
        if spans and g["start"] - spans[-1][1] < 0.6:
            spans[-1][1] = g["end"]
        else:
            spans.append([g["start"], g["end"]])
    for a, b in spans:
        items, cs = group(D, a, b, reel, torn)
        allcuts += [round(c, 2) for c, _ in cs]
        for it in items:
            if it["b"] - it["a"] < 2.5:
                continue
            dmg = sum(max(0, min(it["b"], y) - max(it["a"], x)) for x, y in torn) > 0.5 * (it["b"] - it["a"])
            rows.append(dict(id=paths.scene_id(v, it["a"]), start=round(it["a"], 2), end=round(it["b"], 2), damaged=dmg, shots=it["shots"], repeat_of=None))
    write_json(VIDEO / v / "scenes.json", dict(cuts=allcuts, scenes=rows))
    return rows


@lru_cache(maxsize=None)
def asked():
    """{video name: [seconds to cut at]}"""
    res = {}
    for _, r in authored("*.splits"):
        res.setdefault(r[0].rpartition(" ")[0], []).append(float(r[1]))
    return res


def split(v, p):
    """Cut kept scenes where someone asked. A cut that's already there does nothing, so this is safe to run every time."""
    d = read_json(VIDEO / v / "scenes.json")
    n = 0
    for t in asked().get(called(p), []):
        s = next((r for r in d["scenes"] if not r["repeat_of"] and r["start"] + 2 < t < r["end"] - 2), None)
        if not s:
            continue
        shots = lambda a, b: 1 + sum(a + 1 < c < b - 1 for c in d["cuts"])
        d["scenes"].append(dict(s, id=paths.scene_id(v, t), start=round(t, 2), shots=shots(t, s["end"])))
        s.update(end=round(t, 2), shots=shots(s["start"], t))
        n += 1
    if n:
        d["scenes"].sort(key=lambda r: r["start"])
        write_json(VIDEO / v / "scenes.json", d)
        log(f"{short(p):18} {n} scenes cut in two by hand")


def project(vids):
    """Give repeated stretches the kept copy's scenes."""
    kept = {v: read_json(VIDEO / v / "scenes.json")["scenes"] for v, _ in vids}
    for v, _ in vids:
        rows = [r for r in kept[v] if not r["repeat_of"]]
        for g in read_json(VIDEO / v / "repeats.json")["segments"]:
            w = g["repeat_of"]
            if g["kind"] != "footage" or not w:
                continue
            for r in kept.get(w["video"], []):
                a, b = max(g["start"], r["start"] - w["offset"]), min(g["end"], r["end"] - w["offset"])
                if r["repeat_of"] or b - a < 3:
                    continue
                rows.append(dict(id=paths.scene_id(v, a), start=round(a, 2), end=round(b, 2), damaged=g["damaged"], shots=r["shots"], repeat_of=r["id"]))
        d = read_json(VIDEO / v / "scenes.json")
        d["scenes"] = sorted(rows, key=lambda r: r["start"])
        write_json(VIDEO / v / "scenes.json", d)


def fits(v):
    """True while every kept scene still lies in footage that belongs to this tape. A better copy arriving later changes that."""
    own = [(g["start"], g["end"]) for g in read_json(VIDEO / v / "repeats.json")["segments"] if g["kind"] == "footage" and not g["repeat_of"]]
    return all(any(a - 0.6 <= (r["start"] + r["end"]) / 2 <= b + 0.6 for a, b in own)
               for r in read_json(VIDEO / v / "scenes.json")["scenes"] if not r["repeat_of"])


def main():
    pick = next((a for a in sys.argv[1:] if not a.startswith("--")), "")
    vids = [(v, p) for v, p in ready_videos() if (VIDEO / v / "look.json").exists() and (VIDEO / v / "repeats.json").exists()]
    for v, p in vids:
        if pick not in str(p):
            continue
        dst = VIDEO / v / "scenes.json"
        if dst.exists() and "--redo" not in sys.argv and fits(v) and all(
                dst.stat().st_mtime > (VIDEO / v / f).stat().st_mtime for f in ("look.json", "stamps_raw.json") if (VIDEO / v / f).exists()):
            continue
        r = scenes(v, p)
        L = [x["end"] - x["start"] for x in r]
        log(f"{short(p):18} {len(r):3} scenes, median {np.median(L) if L else 0:.0f} s, shortest {min(L, default=0):.0f}, longest {max(L, default=0):.0f}")
    for v, p in vids:
        if (VIDEO / v / "scenes.json").exists():
            split(v, p)
    project([(v, p) for v, p in vids if (VIDEO / v / "scenes.json").exists()])


if __name__ == "__main__":
    main()
