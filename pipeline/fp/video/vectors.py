"""Step 9. What each film shows, second by second, for search: one still about every 4 seconds, embedded like a photo.

One still a scene isn't enough. A birthday can be two minutes of people talking and four seconds of candles.
Near-identical stills in a row are dropped, so a long quiet shot counts once.

analysis/clip/films/<vid>.npz   scene (text), t (seconds), v (float16, unit length)
Skips videos that are done. Stop and restart freely. The stills are deleted as it goes, unless --keep says where to put them.
Usage: python -m fp.video.vectors [name filter] [--keep DIR]
"""
import argparse, os, re, shutil, subprocess, tempfile, time
from pathlib import Path

import numpy as np

from fp import siglip
from fp.gpu import gpu
from fp.paths import ANALYSIS, LIBRARY, ORIGINALS, read_json

from .common import check_disk, family, log, save_npz
from .frames import CROP

OUT = ANALYSIS / "clip" / "films"
BATCH = 4  # small on purpose: this runs while someone's using the Mac
SAME = 0.94  # stills more alike than this are one look at the same thing


def stills(path, spans, dst, every):
    """Key frames inside the scenes, a few seconds apart, as <ms>.jpg."""
    reel = family(path) == "reel"
    inside = "+".join(f"between(t,{a + 0.2:.2f},{b - 0.2:.2f})" for a, b in spans)
    vf = f"select='({inside})*(isnan(prev_selected_t)+gte(t-prev_selected_t,{1.9 if reel else every - 0.6}))',"
    vf += "" if reel else f"estdif=mode=frame:deint=all,{CROP},scale=640:480:flags=bicubic,"
    cmd = ["nice", "-n", "15", "ffmpeg", "-nostdin", "-hide_banner", "-v", "info", "-threads", "1", *([] if reel else ["-skip_frame", "nokey"]),
           "-i", str(path), "-an", "-vf", vf + "showinfo=checksum=0", "-fps_mode", "passthrough", "-q:v", "4", f"{dst}/%06d.jpg"]
    with tempfile.TemporaryFile("w+") as err:
        subprocess.run(cmd, stderr=err, check=True)
        err.seek(0)
        t = [float(m) for m in re.findall(r"pts_time:\s*(-?[\d.]+)", err.read())]
    for f, x in zip(sorted(dst.glob("??????.jpg")), t):
        f.rename(dst / f"{int(x * 1000):08d}.jpg")


def thin(v):
    """Which rows to keep, so nothing kept looks like the one kept before it."""
    keep = []
    for i in range(len(v)):
        if not keep or max(float(v[i] @ v[j]) for j in keep[-3:]) < SAME:
            keep.append(i)
    return keep


def run(pick="", keep=None, every=4.0):
    cat, files = read_json(LIBRARY / "catalog.json"), read_json(LIBRARY / "files.json")
    films = {}
    for it in cat["items"]:
        if it["k"] == "s":
            films.setdefault(it["v"], []).append(it)
    todo = [(v, sc) for v, sc in films.items() if pick in files[v] and not (OUT / f"{v}.npz").exists()]
    todo.sort(key=lambda x: (ORIGINALS / files[x[0]]).stat().st_size)
    log(f"{len(films)} films, {len(todo)} to do")
    os.nice(15)
    if todo:
        import mlx.core as mx
        mx.set_cache_limit(64 << 20)  # what it's finished with goes back to the Mac, not in a pile
    model = siglip.ImageEmbedder() if todo else None
    for n, (v, scenes) in enumerate(todo, 1):
        check_disk()
        t0, tmp = time.time(), Path(keep) / v if keep else Path(tempfile.mkdtemp(prefix="stills-"))
        try:
            if not (keep and (tmp / "done").exists()):
                shutil.rmtree(tmp, ignore_errors=True)
                tmp.mkdir(parents=True)
                stills(ORIGINALS / files[v], sorted((s["a"], s["b"]) for s in scenes), tmp, every)
                (tmp / "done").touch()
            shots = [(int(f.stem) / 1000, f) for f in sorted(tmp.glob("????????.jpg"))]
            of = [(next((s["id"] for s in scenes if s["a"] <= t < s["b"]), None), t, f) for t, f in shots]
            of = [x for x in of if x[0]]
            # A scene too short to have a key frame still has its picture.
            of += [(s["id"], s.get("pt", s["a"]), LIBRARY / "media" / "m" / f"{s['id']}.jpg") for s in scenes]
            vec = []
            for i in range(0, len(of), BATCH):
                x = np.stack([siglip.pixels(f) for *_, f in of[i:i + BATCH]])
                with gpu():
                    vec.append(model(x))
            vec, ids = np.concatenate(vec), np.array([x[0] for x in of])
            rows = np.concatenate([np.flatnonzero(ids == s)[thin(vec[ids == s])] for s in dict.fromkeys(ids)])
            OUT.mkdir(parents=True, exist_ok=True)
            save_npz(OUT / f"{v}.npz", scene=ids[rows], t=np.array([x[1] for x in of], np.float32)[rows], v=vec[rows].astype(np.float16))
            log(f"{n}/{len(todo)} {len(of)} stills, kept {len(rows)}, {time.time() - t0:.0f}s")
        finally:
            if not keep:
                shutil.rmtree(tmp, ignore_errors=True)


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("pick", nargs="?", default="")
    ap.add_argument("--keep")
    ap.add_argument("--every", type=float, default=4, help="seconds between looks at a film")
    a = ap.parse_args()
    run(a.pick, a.keep, a.every)
