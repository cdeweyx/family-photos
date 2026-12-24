"""Step 3a. Where the same footage appears on more than one tape.

Sound first: every 20-second window of one tape is slid along the whole of another (8 frequency bands, 10 Hz) and the
best place kept. Then picture: 16x12 frames compared at that place, plus their own search for silent or muted parts.
Windows that agree on one time offset are chained into runs, so a dropout that shifts the clock starts a new run.

../match.json: {pairs: [{a, b, start, end, offset, sound, picture}]}   (b time = a time + offset)
Usage: python -m fp.video.match
"""
import os, sys, zlib
from concurrent.futures import ProcessPoolExecutor, as_completed
from itertools import combinations

import numpy as np

from .common import VIDEO, family, log, out, read_json, ready_videos, short, write_json

WIN, STEP = 200, 50  # audio samples at 10 Hz: 20 s windows every 5 s
NFFT = 1 << 17


def load(v, p):
    s = np.load(VIDEO / v / "sig.npz")
    seg = read_json(out(v, "blanks.json"))["segments"]
    n = int(s["t"][-1]) + 1
    pic = np.zeros(n, bool)
    dmg = np.zeros(n, bool)
    for g in seg:
        if g["kind"] == "footage":
            pic[int(g["start"]):int(np.ceil(g["end"]))] = True
            if g["damaged"]:
                dmg[int(g["start"]):int(np.ceil(g["end"]))] = True
    idx = np.clip(np.searchsorted(s["t"], np.arange(n) + 0.5), 0, len(s["t"]) - 1)
    tiny = s["tiny"][idx].reshape(n, -1).astype(np.float32)
    tiny -= tiny.mean(1, keepdims=True)
    norm = np.linalg.norm(tiny, axis=1)
    d = dict(id=v, name=short(p), n=n, pic=pic, dmg=dmg, vec=tiny / (norm[:, None] + 1e-3), seen=pic & (norm > 14 * 5))
    if "bands" in s:
        b = s["bands"].astype(np.float32)
        x = np.diff(np.maximum(b, -75), axis=0, prepend=b[:1])
        x = np.clip(x, -12, 12)
        x[:, x.std(0) < 1e-3] = 0
        d["aud"] = x
        d["afft"] = np.conj(np.fft.rfft(x, NFFT, axis=0))
        e = np.concatenate([[0], np.cumsum((x ** 2).sum(1))])
        d["en"] = np.sqrt(np.maximum(e[WIN:] - e[:-WIN], 1e-3))
    return d


def sound_hits(A, B, step=STEP):
    """Per window of A: (second in A, second in B, normalized correlation)."""
    if "aud" not in A or "aud" not in B:
        return []
    rows = []
    x = A["aud"]
    m = len(B["en"])
    for i in range(0, len(x) - WIN, step):
        if A["en"][i] < 120 or not A["pic"][min(i // 10, A["n"] - 1):min((i + WIN) // 10, A["n"])].any():
            continue
        f = np.fft.rfft(x[i:i + WIN], NFFT, axis=0)
        c = np.fft.irfft((f * B["afft"]).sum(1), NFFT)
        c = c[(-np.arange(m)) % NFFT] / (A["en"][i] * np.maximum(B["en"], 60))
        j = int(c.argmax())
        rows.append((i / 10, j / 10, float(c[j])))
    return rows


def picture_at(A, B, t0, t1, off):
    """Median likeness over A[t0:t1] at this offset, allowing a second of slack either way."""
    best = -1.0
    ta = np.arange(int(t0), int(t1))
    ta = ta[(ta < A["n"]) & (ta >= 0)]
    for o in (-1, 0, 1):
        tb = ta + int(round(off)) + o
        ok = (tb >= 0) & (tb < B["n"])
        x, y = ta[ok], tb[ok]
        ok = A["seen"][x] & B["seen"][y]
        if ok.sum() >= 4:
            best = max(best, float(np.median((A["vec"][x[ok]] * B["vec"][y[ok]]).sum(1))))
    return best


def picture_hits(A, B):
    """Offsets where many well-lit frames look the same, from a full second-by-second comparison."""
    ia, ib = np.flatnonzero(A["seen"] & ~A["dmg"]), np.flatnonzero(B["seen"] & ~B["dmg"])
    if len(ia) < 5 or len(ib) < 5:
        return []
    ia = ia if len(ia) < 1500 else ia[::3]
    S = A["vec"][ia] @ B["vec"][ib].T
    a, b = np.nonzero(S > 0.965)
    if len(a) == 0:
        return []
    off = ib[b] - ia[a]
    vals, cnt = np.unique(off, return_counts=True)
    vals, cnt = vals[cnt >= 3], cnt[cnt >= 3]
    hits = []
    for o in vals[np.argsort(-cnt)][:15]:
        ta = np.arange(max(0, -o), min(A["n"], B["n"] - o))
        good = (A["vec"][ta] * B["vec"][ta + o]).sum(1) * (A["seen"][ta] & B["seen"][ta + o])
        k = np.convolve((good > 0.93).astype(float), np.ones(11) / 11, "same")
        varied = np.convolve((np.abs(np.diff(good, prepend=0)) > 0).astype(float), np.ones(11) / 11, "same")
        for i in np.flatnonzero((k > 0.8) & (varied > 0)):
            hits.append((float(ta[i]), float(ta[i] + o)))
    return hits


def pair(A, B):
    cand = []
    # A quick look at one window in every 40 s first: unrelated tapes never score above about 0.2
    look = sound_hits(A, B, STEP * 8)
    fine = any(c > 0.3 for *_, c in look)
    for ta, tb, c in sound_hits(A, B) if fine else []:
        off = tb - ta
        p = picture_at(A, B, ta, ta + WIN / 10, off)
        if c > 0.42 or (c > 0.22 and p > 0.93):
            cand.append((ta, ta + WIN / 10, off, c, p))
    for ta, tb in picture_hits(A, B):
        cand.append((ta - 1, ta + 1, tb - ta, None, 1.0))
    # chain by offset
    cand.sort(key=lambda r: r[0])
    open_, done = [], []
    for r in cand:
        for q in open_:
            if abs(q["off"][-1] - r[2]) <= 1.01 and r[0] <= q["end"] + 30:
                q["end"] = max(q["end"], r[1])
                q["off"].append(r[2] if r[3] is not None else q["off"][-1])
                q["true"] += [r[2]] if r[3] is not None else []
                q["s"] += [r[3]] if r[3] is not None else []
                q["n"] += 1
                break
        else:
            open_.append(dict(start=r[0], end=r[1], off=[r[2]], true=[r[2]] if r[3] is not None else [], s=[r[3]] if r[3] is not None else [], n=1))
        for q in [q for q in open_ if q["end"] + 30 < r[0]]:
            open_.remove(q)
            done.append(q)
    res = []
    for q in done + open_:
        off = float(np.median(q["true"] or q["off"]))
        s = float(np.median(q["s"])) if q["s"] else None
        p = picture_at(A, B, q["start"], q["end"], off)
        L = q["end"] - q["start"]
        strong = (s is not None and len(q["s"]) >= 3 and (s > 0.4 or p > 0.9)) or (p > 0.95 and L >= 12)
        if strong:
            res.append(dict(a=A["id"], b=B["id"], start=round(max(0, q["start"]), 1), end=round(min(q["end"], A["n"], B["n"] - off), 1),
                            offset=round(off, 1), sound=None if s is None else round(s, 3), picture=round(p, 3)))
    # two runs over the same seconds: keep the better supported one
    res.sort(key=lambda r: -(r["end"] - r["start"]) * ((r["sound"] or 0) + max(r["picture"], 0)))
    keep = []
    for r in res:
        if all(min(r["end"], k["end"]) - max(r["start"], k["start"]) < 0.5 * (r["end"] - r["start"]) for k in keep):
            keep.append(r)
    return sorted(keep, key=lambda r: r["start"])


_cache = {}


def _job(x, y):
    for v, p in (x, y):
        if v not in _cache:
            _cache[v] = load(v, p)
    return x, y, pair(_cache[x[0]], _cache[y[0]])


def main():
    if not os.getpriority(os.PRIO_PROCESS, 0):  # already low when the all step runs it, and macOS refuses to go past the end
        os.nice(10)
    vids = [(v, p) for v, p in ready_videos() if (VIDEO / v / "blanks.json").exists()]
    dst = VIDEO.parent / "match.json"
    old = read_json(dst, {"pairs": [], "done": {}})
    stamp = {v: zlib.crc32((VIDEO / v / "blanks.json").read_bytes()) for v, _ in vids}
    order = sorted(vids, key=lambda j: (family(j[1]), short(j[1])))
    result, done, todo = [], {}, []
    for x, y in combinations(order, 2):
        if (family(x[1]) == "reel") != (family(y[1]) == "reel"):
            continue
        key, st = f"{x[0]}|{y[0]}", f"{stamp[x[0]]}|{stamp[y[0]]}"
        if old["done"].get(key) == st and "--redo" not in sys.argv:
            result += [q for q in old["pairs"] if (q["a"], q["b"]) == (x[0], y[0])]
            done[key] = st
        else:
            todo.append((x, y))
    with ProcessPoolExecutor(4) as ex:
        futs = [ex.submit(_job, x, y) for x, y in todo]
        for n, f in enumerate(as_completed(futs), 1):
            x, y, r = f.result()
            result += r
            done[f"{x[0]}|{y[0]}"] = f"{stamp[x[0]]}|{stamp[y[0]]}"
            if r:
                log(f"{n}/{len(todo)} {short(x[1])} ~ {short(y[1])}: {len(r)} runs, {sum(q['end'] - q['start'] for q in r):.0f} s")
            if r or n % 50 == 0:
                write_json(dst, dict(pairs=result, done=done))
    write_json(dst, dict(pairs=result, done=done))
    log(f"{len(todo)} pairs compared, {len(result)} runs in all")


if __name__ == "__main__":
    main()
