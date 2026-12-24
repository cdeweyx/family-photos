"""Pictures saved twice, and bursts. Needs fp.vision, fp.embed and fp.tags first.

    python -m fp.similar

Writes analysis/similar.json:
  same    one shot in more than one file: a copy, a crop, a colour edit, or a slide scanned twice
  bursts  different shots of one moment (only the best of each `same` group takes part)
Every group has ids (in time or frame order), best, why, and a scores row per picture.
"""
import itertools
import math
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime

import cv2
import numpy as np

from .embed import store
from .paths import ANALYSIS, MEDIA, read_json, write_json
from .photos import load

OUT = ANALYSIS / "similar.json"
# A burst: the next shot comes within GAP seconds and looks at least this much like the one before.
BURST = ((3, 0.90), (10, 0.94), (25, 0.965))
ANCHOR = 0.86          # and still this much like the first shot, so a slow pan doesn't chain forever
SCAN_LOOK = 0.945      # slides have no times: this alike, in the same set, every one with every other
RESCAN_LOOK = 0.90     # worth a geometric check for one slide scanned twice
MIN_FACE = 36          # face height in the 1280 px version that counts when picking the best


def when(r):
    t = datetime.fromisoformat(r["taken"])
    return t.timestamp() + (int(r["subsec"]) / 10 ** len(r["subsec"]) if (r["subsec"] or "").isdigit() else 0)


def gray(i, flip=False):
    g = cv2.imread(str(MEDIA / "m" / f"{i}.jpg"), cv2.IMREAD_GRAYSCALE)
    return cv2.flip(g, 1) if flip else g


def features(i, flip=False):
    return cv2.SIFT_create(1500).detectAndCompute(cv2.createCLAHE(3, (8, 8)).apply(gray(i, flip)), None)


def one_slide(a, b, fa, fb, flip):
    """How alike two scans are once one is laid over the other: 0 if they don't line up."""
    (ka, da), (kb, db) = fa, fb
    if da is None or db is None or min(len(ka), len(kb)) < 30:
        return 0.0
    m = [x for x, y in cv2.BFMatcher().knnMatch(da, db, k=2) if x.distance < 0.72 * y.distance]
    if len(m) < 25:
        return 0.0
    H, ok = cv2.estimateAffinePartial2D(np.float32([ka[x.queryIdx].pt for x in m]),
                                        np.float32([kb[x.trainIdx].pt for x in m]), ransacReprojThreshold=2.0)
    if H is None or ok.sum() < 25 or ok.mean() < 0.55 or not 0.7 < math.hypot(H[0, 0], H[1, 0]) < 1.4:
        return 0.0
    A, B = gray(a), gray(b, flip)
    W = cv2.warpAffine(A, H, (B.shape[1], B.shape[0]))
    mask = cv2.erode(cv2.warpAffine(np.full_like(A, 255), H, (B.shape[1], B.shape[0])), np.ones((25, 25)))
    if (mask > 0).mean() < 0.5:
        return 0.0
    # Compare small tiles, and judge by the weak ones: a moved head spoils a tile, a rescan spoils none.
    W, B = (cv2.GaussianBlur(x, (0, 0), 3).astype(np.float32) for x in (W, B))
    n, scores = 80, []
    for y in range(0, B.shape[0] - n, n):
        for x in range(0, B.shape[1] - n, n):
            if mask[y:y + n, x:x + n].min() == 0:
                continue
            p, q = W[y:y + n, x:x + n], B[y:y + n, x:x + n]
            if min(p.std(), q.std()) > 6:
                scores.append(float(np.corrcoef(p.ravel(), q.ravel())[0, 1]))
    return float(np.quantile(scores, 0.1)) if len(scores) >= 12 else 0.0


def groups_of(pairs):
    parent = {}

    def find(x):
        parent.setdefault(x, x)
        while parent[x] != x:
            x = parent[x] = parent[parent[x]]
        return x

    for a, b in pairs:
        parent[find(a)] = find(b)
    out = defaultdict(list)
    for x in list(parent):
        out[find(x)].append(x)
    return list(out.values())


def eye_open(pts, roll, w, h):
    """Eye height over width, with the head's tilt taken out. About 0.3 open, under 0.15 shut."""
    if len(pts) < 5:
        return None
    a = math.radians(roll)
    p = np.array(pts) * (w, h)
    p = p @ np.array([[math.cos(a), -math.sin(a)], [math.sin(a), math.cos(a)]])
    size = np.ptp(p, axis=0)
    return float(size.min() / max(size.max(), 1e-6))


def judge(i):
    """What decides the best of a group, measured on the 1280 px version."""
    v = read_json(ANALYSIS / "vision" / f"{i}.json", {})
    g = gray(i)
    H, W = g.shape
    faces = [f for f in v.get("faces", []) if f["box"][3] * H >= MIN_FACE]
    where = [f["box"] for f in faces] or [s["box"] for s in v.get("saliency", [])[:1]] or [[0, 0, 1, 1]]
    detail = []
    for x, y, w, h in where:
        c = g[max(0, int(y * H)):int((y + h) * H) + 1, max(0, int(x * W)):int((x + w) * W) + 1]
        if min(c.shape) > 8:
            detail.append(cv2.Laplacian(c, cv2.CV_64F).var() / (c.std() ** 2 + 25))
    eyes = []
    for f in faces:
        lm = f.get("landmarks", {})
        e = [eye_open(lm.get(k, []), f.get("roll", 0), W, H) for k in ("left_eye", "right_eye")]
        e = [x for x in e if x is not None]
        if e and abs(f.get("yaw", 0)) < 40:
            eyes.append(max(e))
    return {"faces": len(faces), "face_quality": round(float(np.mean([f.get("quality", 0) for f in faces])), 3) if faces else None,
            "eyes": round(min(eyes), 3) if eyes else None, "detail": round(float(np.mean(detail)), 4) if detail else 0.0,
            "aesthetics": v.get("aesthetics", {}).get("score", 0.0)}


def pick(ids, seen):
    """(best id, a plain reason). Eyes and faces lead when there are faces, then focus, then looks."""
    rows = [seen[i] for i in ids]
    top_faces = max(r["faces"] for r in rows)
    sharpest = max(r["detail"] for r in rows) or 1.0

    def score(r):
        s = 0.9 * min(1.0, r["detail"] / sharpest) + 0.6 * r["aesthetics"]
        if top_faces:
            s += 0.5 * r["faces"] / top_faces + 1.2 * (r["face_quality"] or 0)
            if r["eyes"] is not None:
                s += 0.6 * min(1.0, r["eyes"] / 0.25)
        return s

    order = sorted(range(len(ids)), key=lambda k: -score(rows[k]))
    b, rest = rows[order[0]], [rows[k] for k in order[1:]]
    why = []
    if top_faces:
        if b["faces"] == top_faces and any(r["faces"] < top_faces for r in rest):
            why.append("shows every face" if top_faces > 1 else "the face is clear")
        if (b["eyes"] or 0) >= 0.2 and any(r["eyes"] is not None and r["eyes"] < 0.15 for r in rest):
            why.append("eyes open")
        if (b["face_quality"] or 0) >= max((r["face_quality"] or 0) for r in rows) - 0.01 and len(set(r["face_quality"] for r in rows)) > 1:
            why.append("best face capture")
    if b["detail"] >= sharpest * 0.999:
        why.append("sharpest")
    elif b["detail"] >= sharpest * 0.9:
        why.append("nearly the sharpest")
    if b["aesthetics"] >= max(r["aesthetics"] for r in rows):
        why.append("best composed by Apple's score")
    return ids[order[0]], ", ".join(why) or "best mix of focus, faces and composition"


def main():
    rows = {r["id"]: r for r in load()}
    ids, v = store()
    at = {i: k for k, i in enumerate(ids)}
    like = lambda a, b: float(v[at[a]] @ v[at[b]])
    tags = read_json(ANALYSIS / "tags.json", {"items": {}})["items"]
    blank = {i for i, t in tags.items() if any(n == "damaged film" for n, _ in t)}
    camera = [r for r in rows.values() if r["kind"] == "camera" and r["id"] in at]
    scans = [r for r in rows.values() if r["kind"] == "scan" and r["id"] in at and r["id"] not in blank]

    # One shot, several files: same camera, same second, same hundredth.
    same = []
    shots = defaultdict(list)
    for r in camera:
        if r["taken"] and r["subsec"]:
            shots[r["taken"], r["subsec"], r["model"]].append(r["id"])
    for g in shots.values():
        if len(g) > 1:
            # The original is the biggest; ties go to the folder that isn't the catch-all.
            g.sort(key=lambda i: (-rows[i]["w"] * rows[i]["h"], "everything" in rows[i]["path"], rows[i]["path"]))
            small = [cv2.resize(gray(i), (32, 32), interpolation=cv2.INTER_AREA).astype(np.float32).ravel() for i in g]
            alike = min(float(np.corrcoef(small[0], s)[0, 1]) for s in small[1:])
            shape = len({(rows[i]["w"], rows[i]["h"]) for i in g}) > 1
            how = "copy" if alike > 0.99 and not shape else "edit"
            same.append({"how": how, "ids": g, "best": g[0],
                         "why": "same shot saved twice, kept the one in its own folder" if how == "copy"
                         else "same shot, the others are crops or edits of it"})

    # One slide, several scans.
    pairs = [(a["id"], b["id"]) for a, b in itertools.combinations(scans, 2) if like(a["id"], b["id"]) >= RESCAN_LOOK]
    need = sorted({i for p in pairs for i in p})
    with ThreadPoolExecutor(4) as pool:
        plain = dict(zip(need, pool.map(features, need)))
        mirror = dict(zip(need, pool.map(lambda i: features(i, True), need)))
        got = list(pool.map(lambda p: max(one_slide(*p, plain[p[0]], plain[p[1]], False),
                                          one_slide(*p, plain[p[0]], mirror[p[1]], True)), pairs))
    checked = sorted(((round(s, 3), a, b) for s, (a, b) in zip(got, pairs) if s > 0.5), reverse=True)
    twice = [(a, b) for s, a, b in checked if s >= 0.90]
    seen = {}
    know = lambda g: [seen.setdefault(i, judge(i)) for i in g if i not in seen]
    for g in groups_of(twice):
        know(g)
        best, why = pick(g, seen)
        same.append({"how": "rescan", "ids": sorted(g, key=lambda i: rows[i]["path"]), "best": best,
                     "why": "one slide scanned twice: " + why})
    extra = {i for g in same for i in g["ids"] if i != g["best"]}

    # Bursts by the clock.
    bursts, run = [], []
    line = sorted((r for r in camera if r["taken"] and r["id"] not in extra), key=when)
    for r in line:
        if run:
            gap, s = when(r) - when(run[-1]), like(r["id"], run[-1]["id"])
            if any(gap <= g and s >= c for g, c in BURST) and like(r["id"], run[0]["id"]) >= ANCHOR and r["model"] == run[-1]["model"]:
                run.append(r)
                continue
            if len(run) > 1:
                bursts.append(run)
        run = [r]
    if len(run) > 1:
        bursts.append(run)
    out = [{"by": "time", "ids": [r["id"] for r in b], "seconds": round(when(b[-1]) - when(b[0]), 1)} for b in bursts]

    # Slides of one moment: same set, all alike.
    by_set = defaultdict(list)
    for r in scans:
        if r["id"] not in extra:
            by_set[r["set"]].append(r)
    for rs in by_set.values():
        rs.sort(key=lambda r: r["frame"])
        left = [r["id"] for r in rs]
        while left:
            g = [left.pop(0)]
            for i in list(left):
                if all(like(i, j) >= SCAN_LOOK for j in g):
                    g.append(i)
                    left.remove(i)
            if len(g) > 1:
                out.append({"by": "look", "ids": g, "seconds": None})
    for g in out:
        know(g["ids"])
        g["best"], g["why"] = pick(g["ids"], seen)
        g["scores"] = {i: seen[i] for i in g["ids"]}

    write_json(OUT, {"same": same, "bursts": out, "rescan_checks": checked}, indent=0)
    n = lambda gs: sum(len(g["ids"]) - 1 for g in gs)
    for how in ("copy", "edit", "rescan"):
        g = [x for x in same if x["how"] == how]
        print(f"same picture, {how}: {len(g)} groups, {n(g)} spare files")
    for by in ("time", "look"):
        g = [x for x in out if x["by"] == by]
        print(f"bursts by {by}: {len(g)} groups, {n(g)} spare shots, largest {max((len(x['ids']) for x in g), default=0)}")


if __name__ == "__main__":
    main()
