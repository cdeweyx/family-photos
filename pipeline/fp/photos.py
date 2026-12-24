"""Index every photo and make its two thumbnails.

    python -m fp.photos            # index new or changed photos
    python -m fp.photos --force    # redo all of them

Writes analysis/photos.json, media/s (320 px) and media/m (1280 px).
"""
import argparse, io, os, re, time
from concurrent.futures import ProcessPoolExecutor, as_completed
from datetime import datetime
from pathlib import Path

import cv2
import numpy as np
from PIL import Image, ImageCms, ImageFile, ImageOps

from .paths import ANALYSIS, MEDIA, ORIGINALS, item_id, photos, read_json, rel, write_json

OUT = ANALYSIS / "photos.json"
SIZES = {"s": (320, 82), "m": (1280, 84)}
SCAN = re.compile(r"-(\d+[SN])-(\d+)\.jpe?g$", re.I)
SRGB = ImageCms.createProfile("sRGB")
EXIF_IFD, ORIENTATION, DATETIME, MAKE, MODEL = 0x8769, 274, 306, 271, 272
ORIGINAL, DIGITIZED, SUBSEC = 36867, 36868, 37521


def iso(value):
    """'2008:11:03 10:20:30' to ISO, or None for blanks and the all-zero date."""
    if not isinstance(value, str):
        return None
    try:
        d = datetime.strptime(value.strip("\0 ")[:19], "%Y:%m:%d %H:%M:%S")
    except ValueError:
        return None
    return d.isoformat() if d.year > 1980 else None


def text(value):
    return value.strip("\0 ") or None if isinstance(value, str) else None


def save_jpeg(im, path: Path, quality: int):
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_name(f"{path.name}.{os.getpid()}.tmp")
    im.save(tmp, "JPEG", quality=quality, progressive=False, optimize=False)
    tmp.replace(path)


def to_srgb(im):
    icc = im.info.get("icc_profile")
    if icc:
        try:
            src = ImageCms.ImageCmsProfile(io.BytesIO(icc))
            if "sRGB" not in (ImageCms.getProfileDescription(src) or ""):
                return ImageCms.profileToProfile(im, src, SRGB, outputMode="RGB")
        except ImageCms.PyCMSError:
            pass
    return im.convert("RGB")


def fit(im, edge):
    scale = edge / max(im.size)
    if scale >= 1:
        return im.copy()
    return im.resize((max(1, round(im.width * scale)), max(1, round(im.height * scale))), Image.LANCZOS)


def one(path_str: str) -> dict:
    """Index one photo. A file cut short is still read, and its row says so."""
    try:
        return index(path_str)
    except OSError as e:
        if "truncated" not in str(e):
            raise
    ImageFile.LOAD_TRUNCATED_IMAGES = True
    try:
        return index(path_str) | {"truncated": True}
    finally:
        ImageFile.LOAD_TRUNCATED_IMAGES = False


def index(path_str: str) -> dict:
    path = Path(path_str)
    r = rel(path)
    pid = item_id("p", r)
    st = path.stat()
    row = {"id": pid, "path": r, "bytes": st.st_size}
    with Image.open(path) as im:
        w, h = im.size
        ex = im.getexif()
        sub = ex.get_ifd(EXIF_IFD)
        orientation = ex.get(ORIENTATION) or 1
        if orientation in (5, 6, 7, 8):
            w, h = h, w
        im.draft("RGB", (SIZES["m"][0], SIZES["m"][0]))
        up = ImageOps.exif_transpose(to_srgb(im))
    m = fit(up, SIZES["m"][0])
    s = fit(m, SIZES["s"][0])
    for name, img in (("m", m), ("s", s)):
        save_jpeg(img, MEDIA / name / f"{pid}.jpg", SIZES[name][1])
    gray = cv2.cvtColor(np.asarray(s), cv2.COLOR_RGB2GRAY)

    taken = iso(sub.get(ORIGINAL))
    other = {k: v for k, v in (("digitized", iso(sub.get(DIGITIZED))), ("modified", iso(ex.get(DATETIME))))
             if v and v != taken}
    subsec = text(sub.get(SUBSEC))
    scan = SCAN.search(r) if r.startswith("older-photos/") else None
    row |= {"w": w, "h": h, "orientation": orientation, "make": text(ex.get(MAKE)), "model": text(ex.get(MODEL)),
            "taken": taken, "subsec": subsec, "other_dates": other,
            "sharpness": round(float(cv2.Laplacian(gray, cv2.CV_64F).var()), 1), "luma": round(float(gray.mean()), 1),
            "kind": "scan" if scan else "camera"}
    if scan:
        row |= {"set": scan[1].upper(), "frame": int(scan[2])}
    return row


def load() -> list[dict]:
    """The rows other steps read."""
    rows = read_json(OUT)
    if rows is None:
        raise SystemExit("run fp.photos first")
    return rows


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--force", action="store_true")
    ap.add_argument("--workers", type=int, default=6)
    a = ap.parse_args()
    paths = photos()
    done = {} if a.force else {r["path"]: r for r in read_json(OUT, [])}
    rows, todo = {}, []
    for p in paths:
        r = done.get(rel(p))
        if r and r["bytes"] == p.stat().st_size and all((MEDIA / n / f"{r['id']}.jpg").exists() for n in SIZES):
            rows[r["path"]] = r
        else:
            todo.append(str(p))
    print(f"{len(paths)} photos, {len(todo)} to do", flush=True)
    flush = lambda: write_json(OUT, [rows[k] for k in sorted(rows)], indent=0)
    t0, failed = time.time(), []
    with ProcessPoolExecutor(a.workers) as ex:
        jobs = {ex.submit(one, p): p for p in todo}
        for n, f in enumerate(as_completed(jobs), 1):
            try:
                r = f.result()
                rows[r["path"]] = r
            except Exception as e:
                failed.append(jobs[f])
                print(f"failed {rel(jobs[f])}: {e!r}", flush=True)
            if n % 200 == 0:
                flush()
                print(f"{n}/{len(todo)} {time.time() - t0:.0f}s", flush=True)
    flush()
    print(f"done: {len(rows)} rows, {len(failed)} failed, {time.time() - t0:.0f}s", flush=True)


if __name__ == "__main__":
    main()
