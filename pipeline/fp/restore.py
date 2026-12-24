"""Bring the faded 1960s-70s slide scans back to what they looked like fresh from the lab.

    python -m fp.restore                 # fit what's new, render what changed
    python -m fp.restore --only p01234   # just these ids (comma separated)
    python -m fp.restore --refit         # throw away the fits (not the overrides) and start again

Color, contrast and dust only. Writes media/r/{s,m,l}, analysis/restore.json (one row per id) and
analysis/restore_rolls.json (which frames share a fade). Hand corrections live in
analysis/restore_overrides.json, keyed by id:

    alone       true: don't touch the color
    strength    0-1, how much of the fitted correction to use (default: decided per frame)
    like        an id whose fit to borrow
    warm, magenta   small nudges in density, about -0.2 to 0.2 (negative is cooler, greener)
    shadows, mids, highlights   [red, blue] added to the fitted axis at that depth
    sat, gamma, black   finishing: saturation, brightness (below 1 is lighter), share of the haze removed
    stage       true: colored stage light, so only the fade in the darks is corrected
    unusable    the reason, in plain words
    rotate      degrees clockwise the viewer should turn it
    mirrored    false when readable text proves it isn't flipped (left out: no text to tell by)
    dust        false: skip the speck cleaning
    spots       [[x, y, r], ...] as shares of the width: flakes of dust someone looked at and marked, on a face for instance
    note        why
"""
import argparse, hashlib, os, re, shutil, time
from concurrent.futures import ProcessPoolExecutor, as_completed
from pathlib import Path

for k in ("OPENBLAS_NUM_THREADS", "VECLIB_MAXIMUM_THREADS", "OMP_NUM_THREADS"):
    os.environ.setdefault(k, "1")
os.environ.setdefault("OPENCV_LOG_LEVEL", "ERROR")

import cv2
import numpy as np
from PIL import Image

from . import restore_color as rc, restore_dust
from .paths import ANALYSIS, LIBRARY, MEDIA, ORIGINALS, item_id, photos, read_json, rel, write_json

FITS, OUT = ANALYSIS / "restore_fit.json", ANALYSIS / "restore.json"
ROLLS, OVERRIDES = ANALYSIS / "restore_rolls.json", ANALYSIS / "restore_overrides.json"
# https://github.com/opencv/opencv_zoo, face_detection_yunet_2023mar.onnx, 230 KB. Optional: skin is one of the checks.
YUNET = LIBRARY / "models" / "yunet.onnx"
SCAN = re.compile(r"-(\d+[SN])-(\d+)\.jpe?g$", re.I)
VERSION = 3      # of the fits
LOOK = 8         # of the rendering: raise it to render everything again
QUALITY = {"l": 86, "m": 84, "s": 82}
EDGE = {"l": 2880, "m": 1280, "s": 320}
ALLOWED = {"alone", "strength", "like", "warm", "magenta", "shadows", "mids", "highlights", "sat", "gamma", "black",
           "stage", "unusable", "rotate", "mirrored", "dust", "spots", "note"}


def scans():
    rows = []
    for p in photos():
        m = SCAN.search(p.name)
        if m and rel(p).startswith("older-photos/"):
            rows.append({"id": item_id("p", rel(p)), "path": str(p), "set": m[1].upper(), "frame": int(m[2])})
    return sorted(rows, key=lambda r: (r["set"], r["frame"]))


def small(path, edge=900):
    with Image.open(path) as im:
        size = im.size
        im.draft("RGB", (edge, edge))
        im = im.convert("RGB")
        im.thumbnail((edge, edge), Image.LANCZOS)
        return np.asarray(im), size


def find_faces(rgb8):
    """Boxes as fractions of the frame, with a score."""
    if not YUNET.exists():
        return []
    h, w = rgb8.shape[:2]
    lab = cv2.cvtColor(rgb8, cv2.COLOR_RGB2LAB)
    lab[..., 0] = cv2.createCLAHE(2.0, (8, 8)).apply(lab[..., 0])
    det = cv2.FaceDetectorYN.create(str(YUNET), "", (w, h), .7, .3, 200)
    _, f = det.detect(cv2.cvtColor(lab, cv2.COLOR_LAB2BGR))
    return [[round(float(v), 4) for v in (g[0] / w, g[1] / h, g[2] / w, g[3] / h, g[14])] for g in (f if f is not None else [])]


def boxes(faces, w, h):
    return [(x * w, y * h, fw * w, fh * h, s) for x, y, fw, fh, s in faces]


def mount(rgb8):
    """Where the picture starts inside a black slide mount, as [left, top, right, bottom] fractions, or None."""
    g = cv2.cvtColor(rgb8, cv2.COLOR_RGB2GRAY).astype(float)
    out = []
    for a in (g, g.T, g[:, ::-1], g.T[:, ::-1]):
        n, cols = a.shape[1], np.percentile(a, 75, axis=0)
        cut, k = 0, int(n * .035)
        for i in range(1, k):
            if cols[:i].max() < 45 and cols[i + 3] - cols[i - 1] > 40:
                cut = i + 3
        out.append(cut / n)
    left, top, right, bottom = out[0], out[1], out[2], out[3]
    return [round(left, 4), round(top, 4), round(1 - right, 4), round(1 - bottom, 4)] if any(out) else None


def fit_one(a):
    row, prior = a
    im, size = small(row["path"])
    h, w = im.shape[:2]
    faces = find_faces(im)
    s = rc.sample(im, boxes(faces, w, h))
    pw = 1.0 if prior is not None else 0.0
    axis, e1 = rc.fit(s, prior, pw)
    return row["id"], {"axis": np.round(axis, 4).tolist(), "z": np.round(s["z"], 4).tolist(), "faces": faces,
                       "e0": round(rc.energy(rc.ZERO, s), 3), "e1": round(rc.energy(axis, s), 3),
                       "size": size, "mount": mount(im), "version": VERSION}


def roll_prior(row, rows, fits):
    """What the neighbors in the tray say, counting only the ones that faded the same way."""
    a, total, acc = np.array(fits[row["id"]]["axis"]), 0.0, np.zeros((3, 2))
    for r in rows:
        if r["set"] != row["set"] or r is row or r["id"] not in fits:
            continue
        b = np.array(fits[r["id"]]["axis"])
        w = np.exp(-((r["frame"] - row["frame"]) / 4) ** 2) * np.exp(-(np.abs(a - b).mean() / .12) ** 2)
        total += w
        acc += w * b
    return acc / total if total > .25 else None


class LowDisk(Exception):
    pass


def pool(fn, jobs, workers, label, each):
    t0 = time.time()
    with ProcessPoolExecutor(workers) as ex:
        futures = [ex.submit(fn, j) for j in jobs]
        for n, f in enumerate(as_completed(futures), 1):
            try:
                each(*f.result())
            except LowDisk:
                ex.shutdown(wait=True, cancel_futures=True)      # finish what's in hand, start nothing new
                raise
            except Exception as e:
                print(f"{label} failed: {e!r}", flush=True)
            if n % 50 == 0 or n == len(jobs):
                print(f"{label} {n}/{len(jobs)} {time.time() - t0:.0f}s", flush=True)


def fit_all(rows, workers, refit):
    store = {} if refit else read_json(FITS, {})
    for stage in ("first", "final"):
        have = store.setdefault(stage, {})
        todo = [r for r in rows if have.get(r["id"], {}).get("version") != VERSION]
        if stage == "final":
            todo = [r for r in todo if r["id"] in store["first"]]
        if not todo:
            continue
        jobs = [(r, None if stage == "first" else roll_prior(r, rows, store["first"])) for r in todo]

        def keep(pid, fit):
            have[pid] = fit
            if len(have) % 40 == 0:
                write_json(FITS, store)
        pool(fit_one, jobs, workers, f"fit ({stage})", keep)
        write_json(FITS, store)
    return store["final"]


def plan(row, fits, over):
    """The final numbers for one frame: the fit, or what the overrides say instead."""
    o, f = over.get(row["id"], {}), fits[row["id"]]
    unknown = set(o) - ALLOWED
    if unknown:
        raise SystemExit(f"{row['id']}: unknown override {sorted(unknown)}")
    axis = np.array(fits[o["like"]]["axis"] if "like" in o else f["axis"])
    warm, mag = o.get("warm", 0), o.get("magenta", 0)
    axis = axis + np.array([[.6], [1], [.35]]) * np.array([warm + mag, mag - warm]) / 2
    for k, name in enumerate(("shadows", "mids", "highlights")):
        axis[k] += o.get(name, [0, 0])
    if o.get("stage"):
        axis = axis * np.array([[.8], [.45], [0]])
    return {"axis": axis, "z": f["z"], "faces": f["faces"], "strength": o.get("strength"), "sat": o.get("sat", 1.0),
            "gamma": o.get("gamma", 1.0), "black": o.get("black", 1.0), "stage": bool(o.get("stage")),
            "alone": bool(o.get("alone") or o.get("unusable")), "unusable": o.get("unusable"),
            "dust": o.get("dust", True) and not o.get("unusable"), **({"spots": o["spots"]} if o.get("spots") else {})}


def measure(im8, faces=()):
    h, w = im8.shape[:2]
    my, mx = int(h * .03), int(w * .03)
    lin = rc.to_linear(cv2.resize(im8[my:h - my, mx:w - mx], (200, 200), interpolation=cv2.INTER_AREA)).reshape(-1, 3)
    lab, y = rc.oklab(lin), lin.mean(1)
    pick = lambda q0, q1: (y >= np.quantile(y, q0)) & (y <= np.quantile(y, q1))
    rgb = lambda m: [int(round(v * 255)) for v in rc.to_srgb(lin[m].mean(0))]
    out = {"darks": rgb(pick(0, .04)), "mids": rgb(pick(.45, .55)), "lights": rgb(pick(.95, 1)),
           "lightness": round(float(np.median(lab[:, 0])), 3), "colorfulness": round(float(rc.hue_chroma(lab)[1].mean()), 4)}
    skin = []
    for x, y0, fw, fh, s in boxes(faces, w, h):
        p = im8[int(max(0, y0 + .3 * fh)):int(y0 + .85 * fh), int(max(0, x + .2 * fw)):int(x + .8 * fw)]
        if s >= .8 and p.size > 300:
            skin.append(np.median(rc.oklab(rc.to_linear(p.reshape(-1, 3))), 0))
    if skin:
        h_, c_ = rc.hue_chroma(np.median(skin, 0))
        out["skin_hue"], out["skin_chroma"] = round(float(h_), 1), round(float(c_), 4)
    return out


def decide(im8, p):
    """How much to use. A frame the correction would barely move is already good, so it's left alone."""
    if p["alone"]:
        return 0.0
    if p["strength"] is not None:
        return float(p["strength"])
    t = cv2.resize(im8, (160, 160), interpolation=cv2.INTER_AREA)
    u = rc.correct(t, p["axis"], p["z"], grain=False, black=0)
    moved = float(np.linalg.norm(rc.oklab(rc.to_linear(t)) - rc.oklab(rc.to_linear(u)), axis=-1).mean())
    return round(float(rc.smooth(moved, .012, .032)), 2)


def render(im8, p, strength):
    """Full pass on an image of any size. Returns the image and the speck count."""
    h, w = im8.shape[:2]
    out = im8
    if strength > .05:
        out = rc.correct(im8, p["axis"], p["z"], strength, p["sat"], p["gamma"], p["black"])
    if p.get("spots"):
        out = restore_dust.spot(out, p["spots"])
    return restore_dust.clean(out, boxes(p["faces"], w, h)) if p["dust"] else (out, 0)


def save(im, path: Path, quality):
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_name(f"{path.name}.{os.getpid()}.tmp")
    im.save(tmp, "JPEG", quality=quality)
    tmp.replace(path)


def target(size, edge):
    k = edge / max(size)
    return (max(1, round(size[0] * k)), max(1, round(size[1] * k)))


def render_one(a):
    row, p, key = a
    with Image.open(row["path"]) as im:
        im = im.convert("RGB").resize(target(im.size, EDGE["l"]), Image.LANCZOS)
    before = np.asarray(im)
    strength = decide(before, p)
    after, specks = render(before, p, strength)
    big = Image.fromarray(after)
    done = big
    for name in ("l", "m", "s"):
        if name != "l":
            plain = MEDIA / name / f"{row['id']}.jpg"          # match the unrestored version to the pixel
            size = Image.open(plain).size if plain.exists() else target(big.size, EDGE[name])
            done = done.resize(size, Image.LANCZOS)
        save(done, MEDIA / "r" / name / f"{row['id']}.jpg", QUALITY[name])
    b, c = measure(before, p["faces"]), measure(after, p["faces"])
    moved = float(np.linalg.norm(rc.oklab(rc.to_linear(before[::9, ::9])) - rc.oklab(rc.to_linear(after[::9, ::9])), axis=-1).mean())
    return row["id"], {"strength": strength, "specks": specks, "before": b, "after": c, "moved": round(moved, 4), "key": key}


def words(p, strength, specks, cast):
    did = []
    if p["unusable"]:
        return "nothing: " + p["unusable"]
    if strength > .05:
        did.append("stage light kept, faded darks corrected" if p["stage"] else
                   "partial color correction" if strength < .85 else "full color correction")
        off = rc.offsets(np.array(p["axis"]) * strength)[1]
        names = {0: "red", 1: "green", 2: "blue"}
        k = int(np.argmin(off))
        if off[k] < -.06:
            did.append(f"faded {names[k]}-blocking dye rebuilt")
    else:
        did.append("color left alone")
    if specks:
        did.append(f"{specks} dust specks cleaned")
    return ", ".join(did)


def roll_looks(rows, fits, out):
    """Group frames that faded the same way. The same look across sets hints at the same film, lab and years."""
    good = [r for r in rows if out[r["id"]]["usable"]]
    groups = []
    for r in good:
        a = np.array(fits[r["id"]]["axis"])
        shape = "x".join(map(str, sorted(fits[r["id"]]["size"])))
        near = [(np.abs(a - g["mean"]).mean(), g) for g in groups if g["shape"] == shape]
        d, g = min(near, key=lambda x: x[0], default=(9, None))
        if d > .085:
            g = {"mean": a, "shape": shape, "rows": []}
            groups.append(g)
        g["rows"].append(r)
        g["mean"] = np.mean([fits[x["id"]]["axis"] for x in g["rows"]], 0)
    groups.sort(key=lambda g: -len(g["rows"]))
    looks, by_id = [], {}
    for n, g in enumerate(groups, 1):
        name, sets = f"look-{n:02d}", {}
        for r in g["rows"]:
            sets.setdefault(r["set"], []).append(r["frame"])
            by_id[r["id"]] = name
        looks.append({"look": name, "cast": rc.describe(g["mean"]), "frames": sets, "count": len(g["rows"]),
                      "scan_size": g["shape"], "axis": np.round(g["mean"], 3).tolist()})
    per_set = {}
    for r in rows:
        s = per_set.setdefault(r["set"], {"casts": {}, "runs": []})
        c = out[r["id"]]["cast"]
        s["casts"][c] = s["casts"].get(c, 0) + 1
        k = by_id.get(r["id"])
        if s["runs"] and s["runs"][-1]["look"] == k:
            s["runs"][-1]["to"] = r["frame"]
        else:
            s["runs"].append({"look": k, "from": r["frame"], "to": r["frame"]})
    for s in per_set.values():
        s["casts"] = dict(sorted(s["casts"].items(), key=lambda x: -x[1]))
    return {"about": "Frames with the same look faded the same way, so they're likely the same film, lab and years. "
                     "Axis rows are shadow, mid, highlight: red and blue density of a gray, relative to green.",
            "sets": per_set, "looks": looks}, by_id


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--only")
    ap.add_argument("--refit", action="store_true")
    ap.add_argument("--force", action="store_true", help="render again even when nothing changed")
    ap.add_argument("--fit-only", action="store_true")
    ap.add_argument("--workers", type=int, default=2, help="each one holds about 1.5 GB while rendering")
    a = ap.parse_args()
    rows = scans()
    fits, over = fit_all(rows, min(a.workers, 5), a.refit), read_json(OVERRIDES, {})
    missing = [r["path"] for r in rows if r["id"] not in fits]
    if missing:
        raise SystemExit(f"couldn't fit {len(missing)}: {missing[:3]}")
    if a.fit_only:
        return
    stray = set(over) - {r["id"] for r in rows}
    if stray:
        raise SystemExit(f"overrides for ids that aren't scans: {sorted(stray)}")
    only = set(a.only.split(",")) if a.only else None
    out, jobs, plans = read_json(OUT, {}), [], {}
    for r in rows:
        p = plans[r["id"]] = plan(r, fits, over)
        p["axis"] = np.round(p["axis"], 4).tolist()
        key = hashlib.sha1(repr((LOOK, sorted((k, v) for k, v in p.items() if k != "unusable"))).encode()).hexdigest()[:12]
        fresh = out.get(r["id"], {}).get("key") == key and all((MEDIA / "r" / n / f"{r['id']}.jpg").exists() for n in EDGE)
        if (only is None or r["id"] in only) and (a.force or not fresh):
            jobs.append((r, p, key))
    if shutil.disk_usage(LIBRARY).free < 16e9:
        raise SystemExit("under 16 GB free, stopping")
    print(f"{len(rows)} scans, {len(jobs)} to render", flush=True)

    def keep(pid, res):
        out[pid] = {**out.get(pid, {}), **res}
        if shutil.disk_usage(LIBRARY).free < 16e9:
            raise LowDisk
        if len(out) % 40 == 0:
            write_json(OUT, out, indent=0)
    if jobs:
        try:
            pool(render_one, jobs, min(a.workers, 5), "render", keep)
        except LowDisk:
            write_json(OUT, out, indent=0)
            raise SystemExit("under 16 GB free, stopping. Run again to carry on.")
    out = {r["id"]: out[r["id"]] for r in rows if r["id"] in out}
    for r in rows:
        if r["id"] not in out:
            continue
        p, row, o = plans[r["id"]], out[r["id"]], over.get(r["id"], {})
        cast = rc.describe(p["axis"] if not p["stage"] else fits[r["id"]]["axis"])
        row |= {"set": r["set"], "frame": r["frame"], "cast": cast, "did": words(p, row["strength"], row["specks"], cast),
                "left_alone": row["strength"] <= .05, "usable": not p["unusable"], "why_unusable": p["unusable"],
                "rotate": o.get("rotate", 0), "mirrored": o.get("mirrored"), "crop": fits[r["id"]]["mount"], "stage": p["stage"],
                "axis": p["axis"], "score": [fits[r["id"]]["e0"], fits[r["id"]]["e1"]]}
        if o.get("note"):
            row["note"] = o["note"]
    if len(out) == len(rows):
        rolls, by_id = roll_looks(rows, fits, out)
        for pid, row in out.items():
            row["look"] = by_id.get(pid)
        write_json(ROLLS, rolls, indent=1)
    write_json(OUT, out, indent=0)
    n = lambda f: sum(1 for x in out.values() if f(x))
    print(f"done: {len(out)} rows, {n(lambda x: not x['left_alone'])} changed, "
          f"{n(lambda x: x['left_alone'] and x['usable'])} left alone, {n(lambda x: not x['usable'])} unusable", flush=True)


if __name__ == "__main__":
    main()
