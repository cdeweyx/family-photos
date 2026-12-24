"""Step 3b. For every stretch that exists on two tapes, which copy to show.

Edges of each matched run are found second by second (sound over 3 s, or picture). The less damaged copy wins; on a
tie the titled tape wins, then the one with more footage. A leftover sliver under 6 s beside a repeat goes with it.

repeats.json per video: {segments: [{start, end, kind, damaged, repeat_of: null | {video, offset}}]}  (their time = ours + offset)
../repeats.json: summary by pair.  Usage: python -m fp.video.repeats
"""
import numpy as np

from .common import VIDEO, by_id, family, log, out, read_json, ready_videos, runs, short, write_json
from .match import load

SLIVER = 6


def edges(A, B, r):
    """The run's true extent in A seconds."""
    off = r["offset"]
    lo, hi = int(max(0, -off, r["start"] - 45)), int(min(A["n"], B["n"] - off, r["end"] + 45))
    ta = np.arange(lo, hi)
    same = np.zeros(len(ta), bool)
    for o in (-1, 0, 1):
        tb = np.clip(ta + int(round(off)) + o, 0, B["n"] - 1)
        same |= ((A["vec"][ta] * B["vec"][tb]).sum(1) > 0.93) & A["seen"][ta] & B["seen"][tb]
    if "aud" in A and "aud" in B:
        for k, t in enumerate(ta):
            i, j = t * 10 - 10, int(round((t + off) * 10)) - 10
            if i < 0 or j < 1 or i + 30 > len(A["aud"]) or j + 31 > len(B["aud"]):
                continue
            x = A["aud"][i:i + 30]
            c = max(float((x * B["aud"][j + d:j + d + 30]).sum()) / (np.linalg.norm(x) * np.linalg.norm(B["aud"][j + d:j + d + 30]) + 60)
                    for d in (-1, 0, 1))
            same[k] |= c > 0.45
    # bridge gaps up to 12 s, then take what touches the matched core
    ok = same.copy()
    for s, e in runs(~same):
        if e - s <= 12 and s > 0 and e < len(ok):
            ok[s:e] = True
    core = [(s, e) for s, e in runs(ok) if ta[s] < r["end"] and ta[e - 1] > r["start"]]
    if not core:
        return r["start"], r["end"]
    return float(ta[core[0][0]]), float(ta[core[-1][1] - 1] + 1)


def main():
    vids = [(v, p) for v, p in ready_videos() if (VIDEO / v / "blanks.json").exists()]
    names = {v: short(p) for v, p in vids}
    pairs = [r for r in read_json(VIDEO.parent / "match.json")["pairs"] if r["a"] in names and r["b"] in names]
    D = {v: load(v, p) for v, p in vids if any(v in (r["a"], r["b"]) for r in pairs)}
    spike = {}
    for v in D:
        s = np.load(VIDEO / v / "sig.npz")
        idx = np.clip(np.searchsorted(s["t"], np.arange(D[v]["n"]) + 0.5), 0, len(s["t"]) - 1)
        spike[v] = s["spike"][idx] if "spike" in s else np.zeros(D[v]["n"])
    footage = {v: int(D[v]["pic"].sum()) for v in D}
    lose = {v: [None] * D[v]["n"] for v in D}
    summary = []
    for r in sorted(pairs, key=lambda r: -(r["end"] - r["start"])):
        a, b = r["a"], r["b"]
        s, e = edges(D[a], D[b], r)
        s2, e2 = max(0, s + r["offset"]), min(D[b]["n"], e + r["offset"])
        da, db = float(spike[a][int(s):int(e)].mean()), float(spike[b][int(s2):int(e2)].mean())
        rank = lambda v: (family(by_id()[v]) == "titled", footage[v], v)
        if abs(da - db) > 0.03:
            win, why = (a, "less damaged") if da < db else (b, "less damaged")
        else:
            win = max(a, b, key=rank)
            why = "titled tape" if family(by_id()[win]) == "titled" else "more footage"
        l, x, y, off = (b, s2, e2, -r["offset"]) if win == a else (a, s, e, r["offset"])
        for t in range(int(round(x)), min(int(round(y)), len(lose[l]))):
            if lose[l][t] is None:
                lose[l][t] = (win, round(off, 1))
        summary.append(dict(keep=win, repeat=l, start=round(x, 1), end=round(y, 1), offset=round(off, 1), why=why,
                            damage_keep=round(min(da, db) if why == "less damaged" else (da if win == a else db), 3),
                            damage_repeat=round(db if win == a else da, 3), sound=r["sound"], picture=r["picture"]))
        log(f"keep {names[win]:16} over {names[l]:16} {x:.0f}-{y:.0f} ({why}; damage {da:.3f} / {db:.3f})")

    # Surf or wind can hide a stretch from both tests. With the same copy at the same offset on either side, what's between is the same tape.
    for v, w in lose.items():
        for s, e in runs(np.array([x is None for x in w])):
            if 0 < s and e < len(w) and e - s <= 300 and w[s - 1][0] == w[e][0] and abs(w[s - 1][1] - w[e][1]) < 1.5:
                w[s:e] = [w[s - 1]] * (e - s)

    def resolve(v, t, depth=0):
        w = lose[v][t] if v in lose and 0 <= t < len(lose[v]) else None
        if w is None:
            return None
        nxt = resolve(w[0], int(round(t + w[1])), depth + 1) if depth < 4 else None
        return (nxt[0], round(nxt[1] + w[1], 1)) if nxt and nxt[0] != v else w

    for v, p in vids:
        seg = read_json(out(v, "blanks.json"))
        rows = []
        for g in seg["segments"]:
            if g["kind"] != "footage" or v not in lose:
                rows.append(dict(start=g["start"], end=g["end"], kind=g["kind"], damaged=g["damaged"], repeat_of=None))
                continue
            t0, t1 = int(g["start"]), int(np.ceil(g["end"]))
            who = [resolve(v, t) for t in range(t0, min(t1, len(lose[v])))]
            if not who:
                continue
            # slivers join the repeat next to them
            free = np.array([w is None for w in who])
            for s, e in runs(free):
                if e - s < SLIVER and not free.all():
                    who[s:e] = [who[s - 1] if s else who[e]] * (e - s)
            i = 0
            while i < len(who):
                j = i
                while j < len(who) and (who[j] == who[i] or (who[i] and who[j] and who[j][0] == who[i][0] and abs(who[j][1] - who[i][1]) < 1.5)):
                    j += 1
                rows.append(dict(start=t0 + i if i else g["start"], end=t0 + j if j < len(who) else g["end"], kind="footage", damaged=g["damaged"],
                                 repeat_of=dict(video=who[i][0], offset=who[i][1]) if who[i] else None))
                i = j
        write_json(out(v, "repeats.json"), dict(duration=seg["duration"], segments=rows))
    write_json(VIDEO.parent / "repeats.json", summary)
    tot = dict(unique=0, repeat=0, blank=0)
    for v, _ in vids:
        for g in read_json(out(v, "repeats.json"))["segments"]:
            tot["blank" if g["kind"] != "footage" else "repeat" if g["repeat_of"] else "unique"] += g["end"] - g["start"]
    log("hours:", {k: round(x / 3600, 2) for k, x in tot.items()})


if __name__ == "__main__":
    main()
