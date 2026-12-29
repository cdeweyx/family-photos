"""Turns face groups into the people the app shows. Nobody gets a name here, only plain words the family can replace.

    python -m fp.people --scenes     # find faces in the scene stills first, then build
    python -m fp.people              # build again from what's there

Reads faces/clusters.json and faces/notes.json (labels, birthday guesses and groups to join, written by whoever looked).
"""
import argparse, collections, functools, shutil
from concurrent.futures import ThreadPoolExecutor
from PIL import Image, ImageOps
from fp.dates import span
from fp.paths import ANALYSIS, LIBRARY, MEDIA, ORIGINALS, read_json, write_json

FACES = ANALYSIS / "faces"


def scene_faces():
    from fp import faces, vision
    roll = read_json(ANALYSIS / "videos.json")
    silent = {v["id"] for v in roll["videos"] if v.get("silent")}
    stills = {s["id"]: MEDIA / "m" / f"{s['id']}.jpg" for s in roll["scenes"] if not s.get("is_repeat_of")}
    stills = {i: p for i, p in stills.items() if p.exists()}
    film = {i: p for i, p in stills.items() if i.split("-")[0] in silent}
    # A scene that's been given another still has to be looked at again.
    old = [i for i, p in stills.items() if (r := vision.OUT / f"{i}.json").exists() and r.stat().st_mtime < p.stat().st_mtime]
    for i in old:
        (vision.OUT / f"{i}.json").unlink()
    faces.forget(old)
    vision.analyze(stills, modes=("faces", "aesthetics", "saliency"))
    faces.add_frames(film, "then")
    faces.add_frames({i: p for i, p in stills.items() if i not in film}, "now")


def more_tape(per_scene=7, apart=6.0):
    """Extra stills from the tapes, real frames only, wherever a face is large and turned to the camera. Ids are <scene>@<ms>."""
    from fp import faces, vision
    roll = read_json(ANALYSIS / "videos.json")
    silent = {v["id"] for v in roll["videos"] if v.get("silent")}
    pick = {}
    for v in roll["videos"]:
        looks = read_json(ANALYSIS / "video" / v["id"] / "look.json", {}) or {}
        times = sorted((int(k) / 1000, k) for k in looks)
        for s in roll["scenes"]:
            if s["video"] != v["id"] or s.get("is_repeat_of"):
                continue
            good = []
            for t, k in times:
                f = max((f for f in looks[k].get("faces") or [] if abs(f.get("yaw") or 0) < 30), key=lambda f: f["box"][2] * f["box"][3], default=None)
                if s["start"] + 0.2 <= t < s["end"] - 0.2 and f and f["box"][2] > 0.05:
                    good.append((f["box"][3] * (0.4 + (f.get("quality") or 0)), t, k))
            taken = []
            for q, t, k in sorted(good, reverse=True):
                if len(taken) < per_scene and all(abs(t - x) >= apart for x in taken):
                    taken.append(t)
                    pick[f"{s['id']}@{k}"] = (ANALYSIS / "video" / v["id"] / "frames" / f"{k}.jpg", v["id"] in silent)
    pick = {i: x for i, x in pick.items() if x[0].exists()}
    print(len(pick), "more tape stills", flush=True)
    vision.analyze({i: p for i, (p, _) in pick.items()}, modes=("faces",))
    faces.add_frames({i: p for i, (p, film) in pick.items() if film}, "then")
    faces.add_frames({i: p for i, (p, film) in pick.items() if not film}, "now")


@functools.cache
def videos():
    return {v["id"]: v for v in read_json(ANALYSIS / "videos.json")["videos"]}


def cut_again(video, ms, out):
    """The working stills are deleted once a tape is read, so cut the same frame from the original, the same way."""
    from fp.video.common import ffmpeg
    from fp.video.frames import CROP
    v = videos()[video]
    vf = [] if v["family"] == "reel" else ["-vf", f"estdif=mode=frame:deint=all,{CROP},scale=640:480:flags=bicubic"]
    ffmpeg("-y", "-ss", f"{ms / 1000 - 0.001:.3f}", "-i", ORIGINALS / v["path"], "-an", *vf, "-frames:v", "1", "-q:v", "4", out, check=True)


def still_for(item):
    """A tape frame that's shown as its own picture gets a copy the app can load."""
    scene, ms = item.split("@")
    out = MEDIA / "x" / f"{scene}-{ms}.jpg"
    if not out.exists():
        out.parent.mkdir(exist_ok=True)
        video = scene.split("-")[0]
        kept = ANALYSIS / "video" / video / "frames" / f"{ms}.jpg"
        if kept.exists():
            shutil.copyfile(kept, out)
        else:
            cut_again(video, int(ms), out)
    return f"x/{out.name}", int(ms) / 1000


def overlap(a, b):
    x = max(0, min(a[0] + a[2], b[0] + b[2]) - max(a[0], b[0]))
    y = max(0, min(a[1] + a[3], b[1] + b[3]) - max(a[1], b[1]))
    both = x * y
    return both / max(1e-9, a[2] * a[3] + b[2] * b[3] - both)


def eyes_for(face, cache):
    """The two pupils, from Apple's landmarks for the same face."""
    if face.get("points"):
        p = face["points"]
        return [*p[0], *p[1]], face.get("score", 0.5)
    if face["item"] not in cache:
        cache[face["item"]] = (read_json(ANALYSIS / "vision" / f"{face['item']}.json", {}) or {}).get("faces") or []
    best, score = None, 0.25
    for v in cache[face["item"]]:
        o = overlap(face["box"], v["box"])
        m = v.get("landmarks") or {}
        if o > score and m.get("left_pupil") and m.get("right_pupil"):
            best, score = v, o
    if not best:
        return None, 0
    a, b = best["landmarks"]["left_pupil"][0], best["landmarks"]["right_pupil"][0]
    if a[0] > b[0]:
        a, b = b, a
    return [round(v, 5) for v in (*a, *b)], best.get("quality") or 0


@functools.cache
def scenes_in(video):
    return [s for s in read_json(ANALYSIS / "videos.json")["scenes"] if s["video"] == video]


def home(face):
    """The picture a face belongs to. A tape frame belongs to whichever scene holds that moment now, since scenes get split."""
    item, _, ms = face["item"].partition("@")
    if not ms:
        return item
    t = int(ms) / 1000
    return next((s["id"] for s in scenes_in(item.split("-")[0]) if s["start"] <= t < s["end"]), item)


def portrait(f, item, face):
    """A square around one face at 320 px, from the restored slide when there is one. Never reaches past the picture's edge."""
    out = MEDIA / "who" / f"{f['id']}.jpg"
    if "still" in f:
        src = MEDIA / f["still"]
    else:
        src = next((p for p in (MEDIA / "r" / "l" / f"{item['id']}.jpg", MEDIA / "r" / "m" / f"{item['id']}.jpg") if item.get("r") and p.exists()), None)
        if not src and item["k"] == "p" and face["px"] < 420:
            src = ORIGINALS / item["src"]
        src = src or MEDIA / "m" / f"{item['id']}.jpg"
    if out.exists() and out.stat().st_mtime > src.stat().st_mtime:
        return
    im = Image.open(src)
    im.draft("RGB", (2560, 2560))
    im = ImageOps.exif_transpose(im).convert("RGB")
    W, H = im.size
    x, y, w, h = f["box"]
    side = min(max(w * W, h * H) * 1.7, W, H)
    cx, cy = (x + w / 2) * W, (y + h * 0.46) * H
    left, top = min(max(0, cx - side / 2), W - side), min(max(0, cy - side / 2), H - side)
    im = im.crop([round(v) for v in (left, top, left + side, top + side)]).resize((320, 320), Image.Resampling.LANCZOS)
    if item.get("rot"):
        im = im.rotate(-item["rot"], expand=True)
    out.parent.mkdir(exist_ok=True)
    im.save(out, quality=86)


def era_of(rows, dates):
    kinds = collections.Counter("slides" if dates[home(f)] < "1980" else "camera" if dates[home(f)] > "2005" else "tapes" for f in rows if home(f) in dates)
    return kinds.most_common(1)[0][0] if kinds else None


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--scenes", action="store_true")
    ap.add_argument("--tape", action="store_true")
    a = ap.parse_args()
    if a.scenes:
        scene_faces()
    if a.tape:
        more_tape()
    notes = read_json(FACES / "notes.json", {}) or {}
    groups = read_json(FACES / "clusters.json")["groups"]
    by_face = {f["id"]: f for f in read_json(FACES / "faces.json")["faces"]}
    cat = read_json(LIBRARY / "catalog.json")
    items = {i["id"]: i for i in cat["items"]}
    dates = {i: x["d"] for i, x in items.items()}
    # Notes point at a face, so they still find the right group after the groups are sorted again.
    of = {f: g["id"] for g in groups for f in g["faces"]}
    at = lambda x: of.get(x, x)
    notes = {"people": {at(k): v for k, v in (notes.get("people") or {}).items()}, "join": {at(k): [at(x) for x in v if at(x) != at(k)] for k, v in (notes.get("join") or {}).items()},
             "ask": [[at(a), at(b)] for a, b in notes.get("ask") or []], "skip": [at(x) for x in notes.get("skip") or []]}
    joins = {b: a for a, rest in (notes.get("join") or {}).items() for b in rest}
    joined, order, meta = collections.defaultdict(list), [], {}
    for g in groups:
        if g.get("art") or g["id"] in (notes.get("skip") or []):
            continue
        pid = joins.get(g["id"], g["id"])
        if pid not in joined:
            order.append(pid)
        joined[pid] += g["faces"]
        meta.setdefault(pid, g)
    cache, people = {}, []
    for pid in order:
        rows = [by_face[f] for f in joined[pid]]
        rows = [f for f in rows if (it := items.get(home(f))) and not it.get("dup") and not it.get("bad")]
        shown = {home(f) for f in rows}
        note = (notes.get("people") or {}).get(pid) or {}
        if len(shown) < 3 and not note:
            continue
        faces = []
        for f in rows:
            eyes, q = eyes_for(f, cache)
            row = {"id": f["id"], "item": home(f), "box": f["box"], "q": round(max(0.0, min(1.0, 0.5 * q + 0.5 * min(1, f["strength"] / 25) - 0.3 * abs(f["turn"]))), 3)}
            if eyes:
                row["eyes"] = eyes
            if "@" in f["item"]:
                row["still"], row["t"] = still_for(f["item"])
            faces.append(row)
        # Someone only ever seen as a blur can't be recognized, so there's nothing to ask.
        clear = [r for r in faces if by_face[r["id"]]["px"] >= 60 and by_face[r["id"]]["strength"] >= 19 and r["q"] >= 0.34]
        # A face from the back row of a class picture is no better.
        near = [r for r in clear if by_face[r["id"]]["px"] >= 88]
        if not note and (len(clear) < 2 or (len(shown) < 5 and len(near) < 2)):
            continue
        inside = lambda b: min(b[0], b[1] - 0.25 * b[3], 1 - b[0] - b[2], 1 - b[1] - b[3]) > 0
        hero = note.get("hero") or max(faces, key=lambda r: r["q"] + 0.3 * min(1, by_face[r["id"]]["px"] / 160) + 0.25 * inside(r["box"]))["id"]
        clear.sort(key=lambda r: (items[r["item"]]["t"] + items[r["item"]]["t2"], r.get("t") or 0))
        n = min(24, len(clear))
        run = [max(clear[k * len(clear) // n:(k + 1) * len(clear) // n], key=lambda r: r["q"])["id"] for k in range(n)] if n >= 3 else []
        people.append({"id": pid, "run": run, "era": era_of(rows, dates), "hero": hero, "faces": faces, **{k: note[k] for k in ("label", "bornGuess", "bornWhy", "kid") if k in note}})
    people.sort(key=lambda p: -len({f["item"] for f in p["faces"]}))
    for p in people:
        lo = min(span(dates[f["item"]])[0] for f in p["faces"])
        p["from"] = round(lo)
    # Questions worth asking: the ones someone wrote down first, then close likenesses between people with plenty of pictures.
    big = {p["id"]: len({f["item"] for f in p["faces"]}) for p in people}
    asks = [tuple(x) for x in notes.get("ask") or []]
    for m in read_json(FACES / "clusters.json").get("maybe_same") or []:
        a, b = joins.get(m["a"], m["a"]), joins.get(m["b"], m["b"])
        if a != b and m["score"] >= 0.68 and min(big.get(a, 0), big.get(b, 0)) >= 5 and (a, b) not in asks and (b, a) not in asks:
            asks.append((a, b))
    first = {a: n for n, (a, _) in reversed(list(enumerate(asks)))}
    for p in people:
        mine = [b for a, b in asks if a == p["id"] and b in big]
        if mine:
            p["maybe"], p["askAt"] = mine, first[p["id"]]
    show = {f["id"]: f for p in people for f in p["faces"] if f["id"] == p["hero"] or f["id"] in set(p["run"])}
    with ThreadPoolExecutor(6) as ex:
        list(ex.map(lambda f: portrait(f, items[f["item"]], by_face[f["id"]]), show.values()))
    write_json(FACES / "people.json", {"people": people})
    print(len(people), "people,", sum(len(p["faces"]) for p in people), "faces,", sum(1 for p in people for f in p["faces"] if f.get("eyes")), "with eyes")


if __name__ == "__main__":
    main()
