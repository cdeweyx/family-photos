"""Find faces, embed them, and sort them into unnamed groups. Nothing here ever holds a name.

    python -m fp.faces                # photos: find, embed, group
    python -m fp.faces --group        # only group again (after changing a threshold)

Later, for video scenes:

    from fp.faces import add_frames
    add_frames({"<scene id>": path, ...}, era="now")    # joins groups nobody has answered about, or starts new ones

Writes analysis/faces/faces.json (one row per face), vectors.npy (float16, unit length, same order),
clusters.json (groups, loose faces, likely splits, cross-era likeness) and media/face/<face id>.jpg (160 px).

Groups someone has answered about (edits.jsonl, notes.json) go into the sort already settled: they keep their id and
their faces, and no other face joins them. A likeness to one is only listed, so a new face is never named here.

Two eras never share a group: "then" (the scans) and "now" (the camera photos). A likeness between
them is only listed, with its score, for a person to judge.

Models are InsightFace buffalo_l (SCRFD detector, ArcFace R50), licensed for private, non-commercial use.
"""
import argparse, contextlib, fcntl, hashlib, json, os, time
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import cv2
import numpy as np

from .paths import ANALYSIS, LIBRARY, MEDIA, ORIGINALS, read_json, write_json

OUT = ANALYSIS / "faces"
CROPS = MEDIA / "face"
MODELS = LIBRARY / "models" / "faces"
MODEL_ZIP = "https://github.com/deepinsight/insightface/releases/download/v0.7/buffalo_l.zip"
THREADS = 4

DETECT = 0.55       # detector score a face needs
MIN_PX = 28         # face width in the picture we read (up to 2560 px), below this it's noise
SURE_PX, SURE_NORM, SURE_SCORE = 44, 17.0, 0.64   # good enough to found a group: width, embedding strength, detector score
WEAK_NORM = 14.0    # below this it's the back of a head or a helmet, and joins nothing
JOIN = {"now": 0.46, "then": 0.46}     # mean likeness for two groups to merge
ATTACH = 0.44       # a weaker face joins a group at this mean likeness to its nearest three
MARGIN = 0.06       # and must beat the runner-up by this much
CROSS = 0.38        # cross-era pairs worth listing
MAYBE = 0.50        # same-era groups that might be one person

# Where the eyes, nose and mouth corners sit in the 112 px face the recognizer was trained on.
TEMPLATE = np.array([[38.2946, 51.6963], [73.5318, 51.5014], [56.0252, 71.7366], [41.5493, 92.3655], [70.7299, 92.2041]], np.float32)


def session(name):
    import onnxruntime as ort
    o = ort.SessionOptions()
    o.intra_op_num_threads = THREADS
    o.log_severity_level = 3  # the detector takes any size, and warns every time
    return ort.InferenceSession(str(MODELS / name), o, providers=["CPUExecutionProvider"])


class Finder:
    def __init__(self):
        if not (MODELS / "w600k_r50.onnx").exists():
            raise SystemExit(f"unzip det_10g.onnx and w600k_r50.onnx from {MODEL_ZIP} into {MODELS}")
        self.det, self.rec = session("det_10g.onnx"), session("w600k_r50.onnx")
        self.det_in, self.rec_in = self.det.get_inputs()[0].name, self.rec.get_inputs()[0].name

    def detect(self, rgb: np.ndarray, edge=1280):
        """[(score, box x1 y1 x2 y2, 5 points)] in the picture's own pixels."""
        h, w = rgb.shape[:2]
        k = min(1.0, edge / max(h, w))
        small = cv2.resize(rgb, (round(w * k), round(h * k)), interpolation=cv2.INTER_AREA) if k < 1 else rgb
        H, W = (-(-n // 32) * 32 for n in small.shape[:2])
        pad = np.zeros((H, W, 3), np.float32)
        pad[:small.shape[0], :small.shape[1]] = small
        out = self.det.run(None, {self.det_in: ((pad - 127.5) / 128).transpose(2, 0, 1)[None]})
        found = []
        for i, stride in enumerate((8, 16, 32)):
            s, b, p = (out[i + 3 * j].reshape(-1, n) for j, n in enumerate((1, 4, 10)))
            keep = np.flatnonzero(s[:, 0] >= DETECT)
            if not len(keep):
                continue
            cells = np.stack(np.mgrid[:H // stride, :W // stride][::-1], -1).reshape(-1, 2)
            c = np.repeat(cells, 2, axis=0)[keep] * stride
            b, p = b[keep] * stride, p[keep].reshape(-1, 5, 2) * stride
            boxes = np.concatenate([c - b[:, :2], c + b[:, 2:]], 1)
            found += [(float(s[j, 0]), boxes[n] / k, (p[n] + c[n]) / k) for n, j in enumerate(keep)]
        if not found:
            return []
        xywh = [[*f[1][:2], f[1][2] - f[1][0], f[1][3] - f[1][1]] for f in found]
        keep = cv2.dnn.NMSBoxes([list(map(float, b)) for b in xywh], [f[0] for f in found], DETECT, 0.4)
        return [found[int(i)] for i in np.array(keep).ravel()]

    def embed(self, rgb, points):
        """(unit vector, strength). Averaged with the mirrored face, which steadies weak ones."""
        M, _ = cv2.estimateAffinePartial2D(points.astype(np.float32), TEMPLATE, method=cv2.LMEDS)
        if M is None:
            return None, 0.0
        face = cv2.warpAffine(rgb, M, (112, 112), flags=cv2.INTER_AREA)
        x = np.stack([face, face[:, ::-1]]).astype(np.float32).transpose(0, 3, 1, 2) / 127.5 - 1
        v = self.rec.run(None, {self.rec_in: x})[0]
        strength = float(np.linalg.norm(v, axis=1).mean())
        v = v.sum(0)
        return v / np.linalg.norm(v), strength


def read(path: Path, edge=2560) -> np.ndarray:
    from PIL import Image, ImageFile, ImageOps
    from .photos import fit, to_srgb
    ImageFile.LOAD_TRUNCATED_IMAGES = True
    with Image.open(path) as im:
        im.draft("RGB", (edge, edge))
        return np.asarray(fit(ImageOps.exif_transpose(to_srgb(im)), edge))


def even(rgb: np.ndarray) -> np.ndarray:
    """Stretch each colour to its own range. Old slides have turned blue or purple, which hurts the match."""
    small = rgb[::8, ::8].reshape(-1, 3)
    lo, hi = np.percentile(small, 1, axis=0), np.percentile(small, 99, axis=0)
    return np.clip((rgb - lo) * (255 / np.maximum(hi - lo, 40)), 0, 255).astype(np.uint8)


def crop(rgb, box, path: Path):
    x1, y1, x2, y2 = box
    half = 0.72 * max(x2 - x1, y2 - y1)
    cx, cy = (x1 + x2) / 2, (y1 + y2) / 2 - 0.05 * (y2 - y1)
    M = np.float32([[80 / half, 0, 80 - cx * 80 / half], [0, 80 / half, 80 - cy * 80 / half]])
    # Shrink first when the face is big, so the crop isn't jagged.
    k = min(1.0, 160 / half)
    src = cv2.resize(rgb, None, fx=k, fy=k, interpolation=cv2.INTER_AREA) if k < 0.6 else rgb
    if src is not rgb:
        M[:, :2] /= k
    out = cv2.warpAffine(src, M, (160, 160), flags=cv2.INTER_CUBIC, borderMode=cv2.BORDER_REPLICATE)
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_name(f"{path.stem}.{os.getpid()}.tmp.jpg")
    cv2.imwrite(str(tmp), out[:, :, ::-1], [cv2.IMWRITE_JPEG_QUALITY, 88])
    tmp.replace(path)


@contextlib.contextmanager
def alone():
    """One writer at a time: a run over photos and a pass over video frames can overlap."""
    OUT.mkdir(parents=True, exist_ok=True)
    with open(OUT / ".lock", "w") as f:
        fcntl.flock(f, fcntl.LOCK_EX)
        yield


def load():
    d = read_json(OUT / "faces.json", {"seen": {}, "faces": []})
    n = len(d["faces"])
    v = np.load(OUT / "vectors.npy").astype(np.float32) if n else np.zeros((0, 512), np.float32)
    if len(v) != n:  # killed between the two writes
        n = min(n, len(v))
        kept = {f["item"] for f in d["faces"][:n]}
        lost = {f["item"] for f in d["faces"][n:]}
        d = {"seen": {i: e for i, e in d["seen"].items() if i not in lost}, "faces": [f for f in d["faces"][:n] if f["item"] not in lost]}
        v = v[[k for k, f in enumerate(read_json(OUT / "faces.json")["faces"][:n]) if f["item"] not in lost]]
    return d, v


def save(d, v):
    OUT.mkdir(parents=True, exist_ok=True)
    tmp = OUT / f"vectors.{os.getpid()}.tmp.npy"
    np.save(tmp, v.astype(np.float16))
    tmp.replace(OUT / "vectors.npy")
    write_json(OUT / "faces.json", d)


def settled():
    """(every group and face id someone's answers mention, the groups those rest on). Sorting leaves these groups as they are."""
    log = LIBRARY / "edits.jsonl"
    edits = [json.loads(line) for line in log.read_text().splitlines() if line.strip()] if log.exists() else []
    said = {e[k] for e in edits for k in ("group", "into", "other", "face") if e.get(k)}
    notes = read_json(OUT / "notes.json", {}) or {}
    said |= set(notes.get("people") or {})
    for a, rest in (notes.get("join") or {}).items():
        said |= {a, *rest}
    groups = read_json(OUT / "clusters.json", {"groups": []})["groups"]
    return said, [g for g in groups if g["id"] in said or not said.isdisjoint(g["faces"])]


def forget(ids):
    """Drop what was found in these images, so they're looked at again. Faces in a settled group stay, found again or not."""
    ids = set(ids)
    stay = {f for g in settled()[1] for f in g["faces"]}
    d, v = load()
    if not ids & set(d["seen"]):
        return
    keep = [n for n, f in enumerate(d["faces"]) if f["item"] not in ids or f["id"] in stay]
    d["faces"] = [d["faces"][n] for n in keep]
    d["seen"] = {i: e for i, e in d["seen"].items() if i not in ids}
    save(d, v[keep])


def find(files: dict[str, Path], era):
    """Add the faces in {id: image}. era is "then" or "now", or a function of the id."""
    d, v = load()
    todo = [(i, p) for i, p in files.items() if i not in d["seen"]]
    print(f"{len(files)} images, {len(todo)} to look at for faces", flush=True)
    if not todo:
        return
    from .people import overlap
    known = defaultdict(list)  # faces that stayed when their picture was forgotten
    for f in d["faces"]:
        known[f["item"]].append(f["box"])
    model, new, t0, last = Finder(), [], time.time(), time.time()

    def one(job):
        i, path = job
        e = era(i) if callable(era) else era
        rgb = read(path)
        if e == "then":
            rgb = even(rgb)
        H, W = rgb.shape[:2]
        rows = []
        for score, b, p in model.detect(rgb):
            box = [b[0] / W, b[1] / H, (b[2] - b[0]) / W, (b[3] - b[1]) / H]
            if b[2] - b[0] < MIN_PX or any(overlap(box, k) > 0.3 for k in known.get(i, ())):
                continue
            vec, strength = model.embed(rgb, p)
            if vec is None:
                continue
            cx, cy = (b[0] + b[2]) / 2 / W, (b[1] + b[3]) / 2 / H
            fid = f"{i}-{min(999, max(0, int(cx * 1000))):03d}{min(999, max(0, int(cy * 1000))):03d}"
            crop(rgb, b, CROPS / f"{fid}.jpg")
            eyes = np.linalg.norm(p[1] - p[0]) + 1e-6
            turn = float(np.clip((p[2][0] - (p[0][0] + p[1][0]) / 2) / eyes, -2, 2))  # nose off centre: 0 faces the camera
            rows.append(({"id": fid, "item": i, "era": e, "box": [round(float(x), 4) for x in box], "score": round(score, 3),
                          "points": [[round(float(x) / W, 5), round(float(y) / H, 5)] for x, y in p],
                          "px": round(float(b[2] - b[0])), "strength": round(strength, 2), "turn": round(turn, 2)}, vec))
        return i, e, rows

    def flush():
        save(d, np.concatenate([v, np.array(new, np.float32).reshape(-1, 512)]))

    with ThreadPoolExecutor(3) as pool:
        for n, (i, e, rows) in enumerate(pool.map(one, todo), 1):
            d["seen"][i] = e
            for r, vec in rows:
                d["faces"].append(r)
                new.append(vec)
            if time.time() - last > 30:
                flush()
                last = time.time()
                print(f"{n}/{len(todo)} {last - t0:.0f}s, {len(d['faces'])} faces", flush=True)
    flush()
    print(f"found {len(d['faces'])} faces in {len(d['seen'])} images, {time.time() - t0:.0f}s", flush=True)


def merge(S: np.ndarray, items: list[str], stop: float) -> list[list[int]]:
    """Average-link grouping that never puts two faces from one picture together."""
    n = len(items)
    A = S.astype(np.float64).copy()
    it = np.array(items)
    A[it[:, None] == it[None, :]] = -9
    np.fill_diagonal(A, -9)
    size, groups = np.ones(n), [[k] for k in range(n)]
    best = A.argmax(1)
    top = A[np.arange(n), best]
    while True:
        a = int(top.argmax())
        if top[a] < stop:
            break
        b = int(best[a])
        row = (A[a] * size[a] + A[b] * size[b]) / (size[a] + size[b])
        row[(A[a] <= -5) | (A[b] <= -5)] = -9
        row[a] = row[b] = -9
        A[a], A[:, a] = row, row
        A[b], A[:, b] = -9, -9
        size[a] += size[b]
        groups[a] += groups[b]
        groups[b] = []
        top[b] = -9
        for k in np.flatnonzero((best == a) | (best == b) | (row > top)):
            best[k] = A[k].argmax()
            top[k] = A[k, best[k]]
        best[a] = A[a].argmax()
        top[a] = A[a, best[a]]
        top[b] = -9
    return [g for g in groups if g]


def detail(fid) -> float:
    """How crisp a face crop is. Under about 0.002 it's a smear or a very soft slide."""
    g = cv2.imread(str(CROPS / f"{fid}.jpg"), cv2.IMREAD_GRAYSCALE)
    if g is None:
        return 0.0
    g = g[30:130, 30:130]
    return float(cv2.Laplacian(cv2.GaussianBlur(g, (0, 0), 1.2), cv2.CV_64F).var() / (g.std() ** 2 + 30))


# What a crop shows, judged by the picture embeddings: how far a wording must beat "a person's face" (cosine).
PERSON = ["a photo of a person's face", "a blurry photo of a person's face", "a child's face", "a man's face",
          "a woman's face in profile", "a person wearing a hat and sunglasses"]
OTHER = {"animal": (0.040, ["a dog's face", "a cat's face", "a photo of a dog"]),
         "doll": (0.030, ["a baby doll's face", "a plastic doll"]),
         "art": (0.026, ["the face of a stone statue", "a painted portrait of a face", "a printed poster of a face",
                         "a screen print of a face", "a mask"])}


def look(d):
    """Give each new face a kind: person, animal, doll or art. The detector can't tell them apart."""
    from . import siglip
    from .gpu import gpu
    todo = [f for f in d["faces"] if "kind" not in f]
    if not todo:
        return
    print(f"{len(todo)} face crops to sort into person, animal, doll or art", flush=True)
    text = siglip.TextEmbedder()
    person, other = text(PERSON), {k: (cut, text(w)) for k, (cut, w) in OTHER.items()}
    with gpu(wait=0.02):
        model = siglip.ImageEmbedder()
        vectors = [model(np.stack([siglip.pixels(CROPS / f"{f['id']}.jpg") for f in todo[n:n + 32]])) for n in range(0, len(todo), 32)]
    for n, v in enumerate(vectors):
        batch = todo[n * 32:n * 32 + 32]
        base = (v @ person.T).max(1)
        for i, f in enumerate(batch):
            over = {k: float((v[i] @ t.T).max() - base[i]) - cut for k, (cut, t) in other.items()}
            best = max(over, key=over.get)
            f["kind"] = best if over[best] > 0 else "person"
    write_json(OUT / "faces.json", d)


def not_people(faces, v) -> dict[int, str]:
    """Rows to leave out of the groups: animals, dolls, art, and one printed face repeated across a picture."""
    out = {k: f["kind"] for k, f in enumerate(faces) if f.get("kind", "person") != "person"}
    by_item = defaultdict(list)
    for k, f in enumerate(faces):
        by_item[f["item"]].append(k)
    for ks in by_item.values():
        if len(ks) >= 4:
            S = v[ks] @ v[ks].T
            twin = (S > 0.72).sum(1) >= 3  # itself and two more in one picture
            for n, k in enumerate(ks):
                if twin[n] or (twin.any() and S[n][twin].max() > 0.5):
                    out[k] = "art"
    return out


def group():
    """Sort every face into groups, era by era, and keep a group's id when its members carry over. Settled groups aren't sorted."""
    d, v = load()
    look(d)
    faces = d["faces"]
    said, held = settled()
    at = {f["id"]: k for k, f in enumerate(faces)}
    if gone := [f for g in held for f in g["faces"] if f not in at]:
        raise SystemExit(f"{len(gone)} faces someone has answered about are missing from faces.json. Put it back before sorting, or their names are lost.")
    fixed = {at[f] for g in held for f in g["faces"]}
    spare = {}
    for g in read_json(ANALYSIS / "similar.json", {"same": []})["same"]:
        spare.update({i: g["best"] for i in g["ids"] if i != g["best"]})
    tags = read_json(ANALYSIS / "tags.json", {"items": {}})["items"]
    skip = {k: why for k, why in not_people(faces, v).items() if k not in fixed}
    art = {i for i, t in tags.items()
           if any(n in ("museum", "statue or monument", "drawing or painting", "billboards", "skeleton") for n, _ in t)}
    where, groups = {}, []
    for era in ("then", "now"):
        mine = [k for k, f in enumerate(faces) if f["era"] == era and f["item"] not in spare and k not in skip and k not in fixed]
        good = [k for k in mine if faces[k]["px"] >= SURE_PX and faces[k]["strength"] >= SURE_NORM
                and faces[k]["score"] >= SURE_SCORE and abs(faces[k]["turn"]) < 0.6]
        if not good:
            continue
        found = [[good[x] for x in g] for g in merge(v[good] @ v[good].T, [faces[k]["item"] for k in good], JOIN[era])]
        rest = sorted((k for k in set(mine) - set(good) if faces[k]["strength"] >= WEAK_NORM), key=lambda k: -faces[k]["strength"])
        cores = [np.array(g) for g in found]
        for k in rest:
            s = sorted(((float(np.sort(v[c] @ v[k])[-3:].mean()), n) for n, c in enumerate(cores)
                        if len(c) > 1 and all(faces[m]["item"] != faces[k]["item"] for m in found[n])), reverse=True)
            if s and s[0][0] >= ATTACH and (len(s) == 1 or s[0][0] - s[1][0] >= MARGIN):
                found[s[0][1]].append(k)
        groups += [(era, g) for g in found if len(g) > 1]
    for n, (_, g) in enumerate(groups):
        where.update({k: n for k in g})
    # Copies of a picture follow the original's face in the same place.
    twins = defaultdict(list)
    for k, f in enumerate(faces):
        twins[f["item"]].append(k)
    for k, f in enumerate(faces):
        if f["item"] in spare and k not in fixed:
            c = [m for m in twins[spare[f["item"]]] if m in where]
            if c:
                m = max(c, key=lambda m: v[m] @ v[k])
                if v[m] @ v[k] > 0.6:
                    where[k] = where[m]
                    groups[where[m]][1].append(k)

    old = {f: g["id"] for g in read_json(OUT / "clusters.json", {"groups": []})["groups"] for f in g["faces"]}
    used, rows, center = said | {g["id"] for g in held}, [], []  # an id someone answered about never goes to other faces
    for era, g, was in sorted([(g["era"], [at[f] for f in g["faces"]], g) for g in held] + [(*g, None) for g in groups], key=lambda x: -len(x[1])):
        votes = defaultdict(int)
        for k in g:
            if faces[k]["id"] in old:
                votes[old[faces[k]["id"]]] += 1
        gid = next((o for o, n in sorted(votes.items(), key=lambda x: -x[1]) if o not in used and n * 2 >= len(g)), None)
        c = v[g].mean(0)
        c /= np.linalg.norm(c)
        if was:
            rows.append(was)
            center.append(c)
            continue
        near = v[g] @ c
        cover = max(range(len(g)), key=lambda n: near[n] + 0.02 * min(faces[g[n]]["strength"], 26) + 0.001 * min(faces[g[n]]["px"], 200)
                    - 0.3 * abs(faces[g[n]]["turn"]))
        if gid is None:
            gid = era + faces[g[cover]]["id"]
            while gid[0] != "g" or gid in used:
                gid = "g" + hashlib.sha1(gid.encode()).hexdigest()[:8]
        used.add(gid)
        order = sorted(range(len(g)), key=lambda n: -near[n])
        crisp = float(np.median([detail(faces[k]["id"]) for k in g[:40]]))
        rows.append({"id": gid, "era": era, "size": len(g), "soft": crisp < 0.002, "items": len({spare.get(faces[k]["item"], faces[k]["item"]) for k in g}),
                     "cover": faces[g[cover]]["id"], "tight": round(float(near.mean()), 3), "loosest": round(float(near.min()), 3),
                     "art": sum(faces[k]["item"] in art for k in g) > len(g) / 2, "faces": [faces[g[n]]["id"] for n in order]})
        center.append(c)
    cross, maybe = [], []
    if rows:
        C = np.array(center) @ np.array(center).T
        # Two groups of one era that may be one person at different ages or angles, unless a picture holds both.
        inside = [{f.rsplit("-", 1)[0] for f in x["faces"]} for x in rows]
        for a in range(len(rows)):
            for b in range(a + 1, len(rows)):
                if rows[a]["era"] == rows[b]["era"] and C[a, b] >= MAYBE and not inside[a] & inside[b] and not (rows[a]["art"] or rows[b]["art"]):
                    maybe.append({"a": rows[a]["id"], "b": rows[b]["id"], "score": round(float(C[a, b]), 3)})
        maybe.sort(key=lambda c: -c["score"])
        for a, x in enumerate(rows):
            for b, y in enumerate(rows):
                if x["era"] == "then" and y["era"] == "now" and not (x["art"] or y["art"]) and C[a, b] >= CROSS:
                    cross.append({"then": x["id"], "now": y["id"], "score": round(float(C[a, b]), 3)})
    cross.sort(key=lambda c: -c["score"])
    write_json(OUT / "clusters.json", {"settings": {"join": JOIN, "attach": ATTACH, "margin": MARGIN, "detect": DETECT},
                                       "groups": rows, "loose": [f["id"] for k, f in enumerate(faces) if k not in where and k not in skip and k not in fixed],
                                       "not_people": {faces[k]["id"]: why for k, why in skip.items()},
                                       "maybe_same": maybe, "cross_era": cross}, indent=0)
    for era in ("then", "now"):
        r = [x for x in rows if x["era"] == era]
        print(f"{era}: {len(r)} groups holding {sum(x['size'] for x in r)} of {sum(f['era'] == era for f in faces)} faces, "
              f"biggest {[x['size'] for x in r[:8]]}", flush=True)
    print(f"{len(maybe)} pairs that may be one person, {len(cross)} cross-era likenesses, both only listed", flush=True)


def add_frames(frames: dict[str, Path], era: str):
    """Second pass for video. frames is {id: image}; each face joins a group nobody has answered about, or starts a new one."""
    if era not in JOIN:
        raise ValueError('era is "then" or "now"')
    with alone():
        find(frames, era)
        group()


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--group", action="store_true")
    a = ap.parse_args()
    with alone():
        if not a.group:
            from .photos import load as photo_rows
            rows = {r["id"]: r for r in photo_rows()}
            find({i: ORIGINALS / r["path"] for i, r in rows.items()}, lambda i: "then" if rows[i]["kind"] == "scan" else "now")
        group()


if __name__ == "__main__":
    main()
