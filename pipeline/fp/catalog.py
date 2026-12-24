"""Builds catalog.json, the one file the app loads, from whatever analysis exists so far."""
import functools, collections, datetime as dt, hashlib, math, re, sys
import numpy as np
from PIL import Image
from fp.paths import ANALYSIS, LIBRARY, MEDIA, read_json, write_json
from fp.moments import sorter, split_moments
from fp.dates import day_number, span
from fp.lanes import lanes
from fp.leads import choose
from fp.clocks import right

CELL, PAGE = 64, 2048
PER_PAGE = (PAGE // CELL) ** 2
# The stills leave out the tape's black edge and torn bottom lines, or the film gate. These make the playing video match.
TRIM = {"tape": [0.025, 0.0042, 0.025, 0.025], "reel": [0.0188, 0.0188, 0.0188, 0.0188]}


def photo_items():
    vision, restore = ANALYSIS / "vision", read_json(ANALYSIS / "restore.json", {}) or {}
    dating = read_json(ANALYSIS / "dating.json", {}) or {}
    tags = (read_json(ANALYSIS / "tags.json", {}) or {}).get("items", {})
    caps = captions()
    editing = read_json(ANALYSIS / "editing.json", {}) or {}
    dup_hidden = duplicate_ids()
    out = []
    for r in read_json(ANALYSIS / "photos.json", []):
        v = read_json(vision / f"{r['id']}.json", {}) or {}
        it = {"id": r["id"], "k": "p", "w": r["w"], "h": r["h"], "src": r["path"]}
        if r["kind"] == "scan":
            d = dating.get("items", {}).get(r["id"]) or dating.get("sets", {}).get(r["set"])
            it["scan"] = f"{r['set']}-{r['frame']:03d}"
            if d:
                it.update(d=d["date"], conf=d["conf"], ev=d["evidence"])
                if d.get("group"):
                    it["group"] = d["group"]
            else:
                it.update(d="1969", conf=0, ev=["Undated slide. The clothes, cars and film look like the late 1960s or early 1970s."])
            rr = restore.get(r["id"])
            if rr:
                touched = rr.get("moved", 1) > 0.003 or rr.get("specks", 0) > 3
                if touched and not rr.get("left_alone") and (MEDIA / "r" / "m" / f"{r['id']}.jpg").exists():
                    it["r"] = 1
                if rr.get("usable") is False:
                    it["bad"] = 1
                if rr.get("rotate"):
                    it["rot"] = rr["rotate"]
        elif r["taken"]:
            d, conf, ev = right(r["model"], r["taken"])
            it.update(d=d, conf=conf, ev=ev)
        else:
            it.update(d=None, conf=0, ev=["The camera didn't record a date."])
        a = v.get("aesthetics") or {}
        it["q"] = round(quality(a.get("score", a.get("overall", 0)) or 0, r["sharpness"], v), 3)
        f = focus(v)
        if f:
            it["fx"], it["fy"] = f
        e = editing.get("items", {}).get(r["id"])
        if e and e.get("group"):
            it["group"] = e["group"]
        if r["id"] in editing.get("skip", {}):
            it["bad"] = 1
        if r["id"] in (dating.get("unusable") or {}):
            it["bad"] = 1
        fix = (dating.get("fix") or {}).get(r["id"])
        if fix and fix.get("rotate"):
            it["rot"] = fix["rotate"]
        if r["id"] in dup_hidden:
            it["dup"] = dup_hidden[r["id"]]
        if r["id"] in caps:
            it["cap"] = caps[r["id"]]["caption"]
            it["name"] = caps[r["id"]].get("title")
        if tags.get(r["id"]):
            it["tags"] = tag_names(tags[r["id"]])
        out.append(it)
    fill_missing_dates(out)
    return out


def tag_names(t):
    if isinstance(t, dict):
        return [k for k, _ in sorted(t.items(), key=lambda kv: -kv[1])][:8]
    return [x if isinstance(x, str) else x[0] if isinstance(x, list) else x.get("tag") for x in t][:8]


def captions():
    import json
    out, f = {}, ANALYSIS / "captions.jsonl"
    if f.exists():
        for line in f.read_text().splitlines():
            try:
                row = json.loads(line)
                out[row["id"]] = row
            except (ValueError, KeyError):
                pass
    return out


def duplicate_ids():
    """Exact copies are hidden behind the one we keep."""
    sim = read_json(ANALYSIS / "similar.json", {}) or {}
    out = {}
    for g in sim.get("same", sim.get("same_picture", [])) or []:
        best = g.get("best") or g.get("keep")
        for i in g.get("ids", g.get("items", [])):
            if i != best:
                out[i] = best
    return out


def quality(aes, sharp, v):
    faces = v.get("faces") or []
    face = max((f.get("quality") or f.get("capture_quality") or 0 for f in faces), default=0)
    s = 1 / (1 + math.exp(-(math.log(max(sharp, 1)) - 5.2)))
    return max(0.0, min(1.0, 0.45 * (aes + 1) / 2 + 0.25 * s + 0.3 * min(1, face * 1.4)))


def focus(v):
    """Where the eye goes: faces first, then Apple's attention map."""
    faces = [f["box"] for f in v.get("faces") or [] if f.get("box")]
    if faces:
        x0, y0 = min(b[0] for b in faces), min(b[1] for b in faces)
        x1, y1 = max(b[0] + b[2] for b in faces), max(b[1] + b[3] for b in faces)
        return round((x0 + x1) / 2, 3), round((y0 + y1) / 2, 3)
    s = v.get("saliency")
    b = s.get("box") if isinstance(s, dict) else s
    if b and len(b) == 4:
        return round(b[0] + b[2] / 2, 3), round(b[1] + b[3] / 2, 3)


def fill_missing_dates(items):
    """A photo without a camera date takes its neighbor's in the same folder, one step less sure."""
    by_dir = collections.defaultdict(list)
    for it in items:
        by_dir[it["src"].rsplit("/", 1)[0]].append(it)
    for it in items:
        if it["d"]:
            continue
        near = sorted((x for x in by_dir[it["src"].rsplit("/", 1)[0]] if x["d"] and x["conf"] >= 3), key=lambda x: abs_name(x["src"], it["src"]))
        it["d"], it["conf"] = (near[0]["d"][:7], 2) if near else ("1969", 0)
        it["ev"] = ["No camera date. This is the month of the photos beside it in the same folder."] if near else it["ev"]


def abs_name(a, b):
    n = lambda s: int("".join(c for c in s.rsplit("/", 1)[1] if c.isdigit())[-6:] or 0)
    return abs(n(a) - n(b))


def scene_items():
    roll = read_json(ANALYSIS / "videos.json")
    if not roll:
        return [], []
    dating = read_json(ANALYSIS / "dating.json", {}) or {}
    loud = read_json(ANALYSIS / "levels.json", {}) or {}
    vids, out = [], []
    titled = {v["id"]: v for v in roll["videos"]}
    for v in roll["videos"]:
        vids.append({"id": v["id"], "src": v["path"], "dur": v["duration"], "w": 640, "h": 480, "silent": bool(v.get("silent"))})
    for s in roll["scenes"]:
        if s.get("is_repeat_of") or not (MEDIA / "s" / f"{s['id']}.jpg").exists():
            continue
        v = titled[s["video"]]
        w, h = Image.open(MEDIA / "m" / f"{s['id']}.jpg").size
        a, b = lit(s["video"], s["start"], s["end"])
        it = {"id": s["id"], "k": "s", "w": w, "h": h, "v": s["video"], "a": round(a, 2), "b": round(b, 2), "src": v["path"]}
        d = dating.get("items", {}).get(s["id"]) or dating.get("videos", {}).get(s["video"])
        if s.get("date") and not (d and d["conf"] > conf_level(s.get("date_confidence"))):
            it.update(d=s["date"], conf=conf_level(s.get("date_confidence")), ev=listify(s.get("date_evidence")))
        elif d:
            it.update(d=d["date"], conf=d["conf"], ev=d["evidence"])
        else:
            it.update(d="1970" if v.get("silent") else "2002", conf=0, ev=["No date found on this footage yet."])
        if d and d.get("group"):
            it["group"] = d["group"]
        it["q"] = round(s.get("quality") or 0.5, 3)
        fp = s.get("focus") or s.get("poster_focus")
        if fp:
            it["fx"], it["fy"] = round(fp[0], 3), round(fp[1], 3)
        if s.get("title"):
            it["name"], it["ns"] = apostrophes(s["title"]), s.get("title_source") or "looking"
        if s.get("description"):
            it["cap"] = s["description"]
        if s.get("junk"):
            it["bad"] = 1
        if s.get("damaged"):
            it["dmg"] = 1
            it["q"] = min(it["q"], 0.2)
            if not s.get("words"):
                it["bad"] = 1
        if not v.get("silent"):
            it["comb"] = 1
        it["trim"] = TRIM.get(s.get("kind"), TRIM["reel"] if v.get("silent") else TRIM["tape"])
        if s.get("notes"):
            it["notes"] = [n if isinstance(n, str) else n.get("text") or n.get("note") for n in s["notes"]]
        lines = read_json(LIBRARY / "said" / f"{s['id']}.json")
        if lines:
            it["said"] = " ".join(x[2].strip() for x in lines)
        if v.get("silent"):
            it["quiet"] = 1
        level = loud.get(s["id"], {})
        if level.get("g"):
            it["db"] = level["g"]
        if level.get("mono"):
            it["mono"] = 1
        if (MEDIA / "flip" / f"{s['id']}.jpg").exists():
            it["flip"] = 1
            post = posters(s["video"]).get(s["id"]) or {}
            if a <= (post.get("t") or -1) <= b:
                it["pt"] = round(post["t"], 2)
            at = round(((post.get("t") or 0) - (post.get("flip_t") or 1e9)) * 8)
            if 0 <= at < 24:
                it["fs"] = at
        out.append(it)
    return out, vids


def apostrophes(t):
    """The spreadsheet's own words, with the marks it left out."""
    return re.sub(r"\b(Father|Mother|Dad|Mom|Grandma|Grandpa|New Year)s (day|birthday|\d+th|house|Day|Eve)\b", lambda m: f"{m[1]}'s {m[2][0].upper() + m[2][1:] if m[2] in ('day',) else m[2]}", t)


def lit(video, a, b, cache={}):
    """Skips the dark leader at either end, so a scene starts on a picture."""
    if video not in cache:
        f = ANALYSIS / "video" / video / "sig.npz"
        z = np.load(f) if f.exists() else None
        cache[video] = (z["t"], (z["luma"] > 26) & (z["std"] > 9)) if z else None
    if not cache[video]:
        return a, b
    t, ok = cache[video]
    good = t[(t >= a) & (t < b) & ok]
    if not len(good):
        return a, b
    most = min(12, (b - a) * 0.4)
    first, last = float(good[0]), float(good[-1])
    return (a + min(most, first - a) if first - a > 0.4 else a), (b - min(most, b - last - 0.3) if b - last > 0.8 else b)


@functools.cache
def posters(video):
    return read_json(ANALYSIS / "video" / video / "posters.json", {}) or {}


def listify(e):
    return e if isinstance(e, list) else [e] if e else []


def conf_level(c):
    if isinstance(c, (int, float)) and not isinstance(c, bool):
        return int(c) if c > 1 else 4 if c >= 0.9 else 3 if c >= 0.7 else 2 if c >= 0.4 else 1
    return {"exact": 4, "high": 4, "certain": 4, "medium": 3, "good": 3, "low": 1, "guess": 1, "month": 2}.get(str(c).lower(), 1)


def micro_atlas(items):
    """Every item at 64 px, in pages the graphics card keeps loaded, so scrubbing never shows a hole."""
    key = hashlib.sha1()
    paths = []
    for it in items:
        p = MEDIA / "r" / "s" / f"{it['id']}.jpg" if it.get("r") else MEDIA / "s" / f"{it['id']}.jpg"
        if not p.exists():
            p = MEDIA / "s" / f"{it['id']}.jpg"
        paths.append(p)
        key.update(f"{p}{p.stat().st_mtime_ns}{it.get('rot', 0)}".encode())
    stamp = key.hexdigest()[:12]
    old = read_json(LIBRARY / "micro.json", {}) or {}
    pages = math.ceil(len(items) / PER_PAGE)
    if old.get("stamp") != stamp:
        from concurrent.futures import ThreadPoolExecutor

        def cell(a):
            p, rot = a
            im = Image.open(p).convert("RGB")
            if rot:
                im = im.rotate(-rot, expand=True)
            return np.asarray(im.resize((CELL, CELL), Image.Resampling.BOX if min(im.size) > 200 else Image.Resampling.LANCZOS))

        with ThreadPoolExecutor(6) as ex:
            cells = list(ex.map(cell, zip(paths, (it.get("rot", 0) for it in items))))
        colors = [c.reshape(-1, 3).astype(np.float32).mean(0).astype(int).tolist() for c in cells]
        for n in range(pages):
            page = np.zeros((PAGE, PAGE, 3), np.uint8)
            for j, c in enumerate(cells[n * PER_PAGE:(n + 1) * PER_PAGE]):
                y, x = divmod(j, PAGE // CELL)
                page[y * CELL:(y + 1) * CELL, x * CELL:(x + 1) * CELL] = c
            tmp = MEDIA / f"micro-{n}.tmp.jpg"
            Image.fromarray(page).save(tmp, quality=90, subsampling=0)
            tmp.replace(MEDIA / f"micro-{n}.jpg")
        old = {"stamp": stamp, "pages": pages, "colors": ["%02x%02x%02x" % tuple(c) for c in colors]}
        write_json(LIBRARY / "micro.json", old)
    return old


def faces_seen():
    """How well someone's face can be seen in each picture, 0 to 1: large, sharp and turned this way is best."""
    out = {}
    for f in (read_json(ANALYSIS / "faces" / "faces.json", {}) or {}).get("faces", []):
        if "@" in f["item"] or f["strength"] < 15:
            continue
        tall = f["box"][3]
        v = min(1, tall / 0.3) * (1 if tall < 0.6 else 0.6) * min(1, f["strength"] / 23) * (1 - 0.5 * min(1, abs(f["turn"])))
        out[f["item"]] = max(out.get(f["item"], 0), round(v, 2))
    return out


def main():
    groups = {}
    for f in ("dating.json", "editing.json"):
        groups |= (read_json(ANALYSIS / f, {}) or {}).get("groups", {})
    photos = photo_items()
    scenes, vids = scene_items()
    items = photos + scenes
    for it in items:
        it["t"], it["t2"] = span(it["d"])
        g = groups.get(it.get("group"))
        if g:
            it["order"] = g.get("order")
        if it.get("rot") in (90, 270):
            it["w"], it["h"] = it["h"], it["w"]
    items.sort(key=sorter(items))
    for it in items:
        it.pop("order", None)
    moments = split_moments(items, groups)
    order = [i for m in moments for i in m.pop("_items")]
    index = {it["id"]: n for n, it in enumerate(order)}
    for m in moments:
        m["items"] = [m["from"], m["to"]]
    micro = micro_atlas(order)
    for it, c in zip(order, micro["colors"]):
        it["c"] = c
    seen = faces_seen()
    for it in order:
        if seen.get(it["id"]):
            it["face"] = seen[it["id"]]
    people = read_json(ANALYSIS / "faces" / "people.json", {}) or {}
    traditions, places = lanes(order, groups)
    cat = {
        "made": dt.datetime.now().isoformat(timespec="seconds"),
        "micro": {"stamp": micro["stamp"], "pages": micro["pages"], "cell": CELL, "page": PAGE},
        "items": order, "moments": moments, "videos": vids,
        "people": people.get("people", []),
        "gaps": read_json(ANALYSIS / "gaps.json", []) or [],
        "traditions": traditions, "places": places,
        "about": read_json(ANALYSIS / "about.json"), "openers": read_json(ANALYSIS / "openers.json", []) or [],
    }
    choose(cat)
    write_json(LIBRARY / "catalog.json", cat, separators=(",", ":"))
    files = {it["id"]: it["src"] for it in order if it["k"] == "p"} | {v["id"]: v["src"] for v in vids}
    write_json(LIBRARY / "files.json", files)
    print(f"{len(order)} items ({len(photos)} photos, {len(scenes)} scenes), {len(moments)} moments, {len(index)} ids, {micro['pages']} micro pages")


if __name__ == "__main__":
    main()
