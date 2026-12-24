"""Step 7. One good still per scene, plus a strip of 24 small frames for hover.

Every still in the scene is scored (sharp, well lit, faces, Vision aesthetics). The best three moments are opened at full
size, five deinterlaced frames each, and scored again with eyes checked. A burned-in date only breaks ties.

media/m/<scene>.jpg   640x480: the source has no more than that, so it isn't blown up to 1280
media/s/<scene>.jpg   320x240
media/flip/<scene>.jpg   6 by 4 frames of 192x144: three lively seconds near the poster, 8 a second
<vid>/posters.json   {scene: {t, focus, score, faces, quality, flip_t}}
When the automatic pick is wrong, a line in authored/*.posters says which second to use:  video start | second | why
(the best of five frames around it, or that exact frame when the scene is damaged)
Usage: python -m fp.video.posters [name filter] [--redo]
"""
import shutil, sys, tempfile
from functools import lru_cache
from pathlib import Path

import cv2
import numpy as np

from fp import paths, vision

from .common import VIDEO, check_disk, family, ffmpeg, log, pool, read_json, ready_videos, short, write_json
from .frames import CROP
from .notes import index, rows, scene

TAPE = f"bwdif=mode=send_frame:deint=all,{CROP},scale=640:480:flags=lanczos"
REEL = "crop=616:462:12:9,scale=640:480:flags=lanczos"  # film-gate edges


def light(luma, blown, crushed):
    return float(np.clip(1 - abs(luma - 118) / 105, 0, 1) - 0.8 * min(blown, 0.5) - 0.5 * min(crushed, 0.7))


def crisp(x, reel):
    lo, hi = (1.5, 5.0) if reel else (2.0, 6.0)
    return float(np.clip((np.log(x + 1) - lo) / (hi - lo), 0, 1))


def face_score(faces):
    """Prefers one to four clear, front-facing, decent-sized faces. 0 to 1."""
    s = 0
    for f in sorted(faces, key=lambda f: -f["box"][2] * f["box"][3])[:4]:
        size = min(1, (f["box"][2] * f["box"][3]) / 0.025)
        s += (f.get("quality") or 0.2) * size * (1 - min(1, abs(f.get("yaw") or 0) / 90) * 0.5)
    return min(1.0, s / 1.2)


def eyes_open(f):
    """0 shut, 1 open, 0.6 unknown, from the height of each eye outline over its width."""
    lm = f.get("landmarks") or {}
    r = []
    for k in ("leftEye", "rightEye", "left_eye", "right_eye"):
        pts = lm.get(k)
        if pts and len(pts) >= 6:
            p = np.array(pts, float)
            p[:, 0] *= 4 / 3
            w = np.ptp(p[:, 0])
            if w > 0:
                r.append(np.ptp(p[:, 1]) / w)
    return float(np.clip((np.mean(r) - 0.12) / 0.16, 0, 1)) if r else 0.6


def candidates(v, p, s, L, look, reel):
    k = np.flatnonzero((L["t"] >= s["start"]) & (L["t"] < s["end"]))
    if not len(k):
        return [], {}
    val, parts = [], []
    for i in k:
        f = look[f"{int(round(L['t'][i] * 1000)):08d}"] if f"{int(round(L['t'][i] * 1000)):08d}" in look else {"faces": [], "stamp": []}
        a, c, g, fs = (float(L["aes"][i]) + 1) / 2, crisp(L["sharp"][i], reel), light(float(L["luma"][i]), *map(float, L["bright"][i])), face_score(f["faces"])
        t = float(L["t"][i])
        edge = 0.15 if min(t - s["start"], s["end"] - t) < 0.8 and s["end"] - s["start"] > 6 else 0
        stamp = 0.02 if any(any(ch.isdigit() for ch in x[0]) for x in f.get("stamp", [])) else 0
        val.append(0.38 * a + 0.2 * c + 0.17 * g + 0.33 * fs - edge - stamp)
        parts.append((a, c, g, fs, len(f["faces"])))
    val, parts = np.array(val), np.array(parts)
    order, pick = np.argsort(-val), []
    for i in order:
        t = float(L["t"][k[i]])
        if all(abs(t - q) > 6 for q in pick):
            pick.append(t)
        if len(pick) == 3:
            break
    top = np.sort(parts, axis=0)[-max(1, len(parts) // 4):].mean(0)
    q = 0.4 * top[0] + 0.2 * np.median(parts[:, 1]) + 0.2 * np.clip(np.median(parts[:, 2]), 0, 1) + 0.2 * top[3]
    return pick, dict(quality=float(q), faces=int(round(np.percentile(parts[:, 4], 90))))


def flip_start(sig, cuts, s, t):
    """Start of the liveliest three seconds near t with no cut inside."""
    a, b = s["start"], s["end"]
    if b - a <= 3.3:
        return a
    best, where = -1, min(max(a, t - 1.5), b - 3.1)
    for x in np.arange(max(a + 0.2, t - 20), min(b - 3.2, t + 20) + 0.01, 0.5):
        if any(x - 0.3 < c < x + 3.3 for c in cuts):
            continue
        k = slice(*np.searchsorted(sig["t"], [x + 0.2, x + 3]))
        m, c, lum = sig["motion"][k], sig["corr"][k], sig["luma"][k]
        if len(m) < 4:
            continue
        # moving people, not a whipped camera: steady frames that still change
        val = min(float(np.median(m)), 22) * (0.4 + 0.6 * np.clip(float(np.median(c)), 0, 1)) + min(float(lum.mean()), 60) / 20 - abs(x + 1.5 - t) * 0.08
        if val > best:
            best, where = val, x
    return float(where)


@lru_cache(maxsize=None)
def asked():
    ix, _ = index()
    found = [(scene(ix, r[0]), float(r[1])) for _, r in rows("*.posters")]
    return {s["id"]: t for s, t in found if s}


def posters(v, p, redo=False):
    sc = [s for s in read_json(VIDEO / v / "scenes.json")["scenes"] if not s["repeat_of"]]
    reel = family(p) == "reel"
    M, S, F = (paths.MEDIA / x for x in ("m", "s", "flip"))
    for d in (M, S, F):
        d.mkdir(parents=True, exist_ok=True)
    old = {} if redo else read_json(VIDEO / v / "posters.json", {})
    has = lambda s: s["id"] in old and old[s["id"]].get("span") == [s["start"], s["end"]] and old[s["id"]].get("asked") == asked().get(s["id"]) and all((d / f"{s['id']}.jpg").exists() for d in (M, S, F))
    todo = [s for s in sc if not has(s)]
    res = {s["id"]: old[s["id"]] for s in sc if has(s)}
    if not todo:
        return
    check_disk()
    L, look = np.load(VIDEO / v / "look.npz"), read_json(VIDEO / v / "look.json")
    L = {k: L[k] for k in ("t", "aes", "sharp", "luma", "bright")}
    sig = np.load(VIDEO / v / "sig.npz")
    sig = {k: sig[k] for k in ("t", "motion", "corr", "luma")}
    cuts = read_json(VIDEO / v / "scenes.json")["cuts"]
    tmp = Path(tempfile.mkdtemp(prefix="posters-", dir=VIDEO / v))
    try:
        shots, meta = [], {}
        for s in todo:
            pick, m = candidates(v, p, s, L, look, reel)
            pick = [asked()[s["id"]]] if s["id"] in asked() else pick or [(s["start"] + s["end"]) / 2]
            meta[s["id"]] = m
            # on a torn tape a clear picture lasts a frame or two and static scores as sharp, so take the very frame asked for
            exact = s["damaged"] and s["id"] in asked()
            for n, t in enumerate(pick):
                a = t if exact else max(s["start"] + 0.05, t - 0.4)
                ffmpeg("-y", "-threads", "3", "-ss", f"{a:.2f}", "-i", p, *(["-frames:v", "1"] if exact else ["-t", "0.9"]), "-an", "-vf",
                       (REEL if reel else TAPE) + ("" if exact else ",fps=5"), "-q:v", "2", tmp / f"{s['id']}_{n}_%d.jpg", check=True)
                shots += [(s["id"], a + (int(f.stem.split("_")[-1]) - 1) / 5, f) for f in tmp.glob(f"{s['id']}_{n}_*.jpg")]
        seen = {r["path"]: r for r in vision.run([f for *_, f in shots], ["faces", "aesthetics", "saliency"], jobs=3)}
        best = {}
        for sid, t, f in shots:
            r = seen.get(str(f), {})
            g = cv2.imread(str(f), cv2.IMREAD_GRAYSCALE)
            if g is None:
                continue
            h = cv2.resize(g, (320, 240), interpolation=cv2.INTER_AREA)
            faces = r.get("faces", [])
            c = crisp(cv2.Laplacian(cv2.GaussianBlur(h, (3, 3), 0), cv2.CV_32F).var(), reel)
            big = sorted(faces, key=lambda q: -q["box"][2] * q["box"][3])[:3]
            open_ = np.mean([eyes_open(q) for q in big]) if big else 0.6
            val = (0.38 * (r.get("aesthetics", {}).get("score", -1) + 1) / 2 + 0.2 * c + 0.17 * light(h.mean(), (h > 250).mean(), (h < 12).mean())
                   + 0.33 * face_score(faces) + 0.12 * open_)
            if sid not in best or val > best[sid][0]:
                best[sid] = (val, t, f, r)
        for s in todo:
            if s["id"] not in best:
                log("no poster for", s["id"])
                continue
            val, t, f, r = best[s["id"]]
            im = cv2.imread(str(f))
            sid = s["id"]
            for d, size, q in ((M, None, 90), (S, (320, 240), 84)):
                x = im if size is None else cv2.resize(im, size, interpolation=cv2.INTER_AREA)
                cv2.imwrite(str(d / f".{sid}.tmp.jpg"), x, [cv2.IMWRITE_JPEG_QUALITY, q])
                (d / f".{sid}.tmp.jpg").replace(d / f"{sid}.jpg")
            faces = r.get("faces", [])
            if faces:
                w = np.array([q["box"][2] * q["box"][3] for q in faces])
                xy = np.array([[q["box"][0] + q["box"][2] / 2, q["box"][1] + q["box"][3] / 2] for q in faces])
                focus = (xy * w[:, None]).sum(0) / w.sum()
            elif r.get("saliency"):
                b = r["saliency"][0]["box"]
                focus = [b[0] + b[2] / 2, b[1] + b[3] / 2]
            else:
                focus = [0.5, 0.45]
            ft = flip_start(sig, cuts, s, t)
            vf = (REEL.split(",")[0] if reel else f"yadif=deint=all,{CROP}") + ",scale=192:144:flags=area,fps=8,tpad=stop_mode=clone:stop=24,tile=6x4"
            ffmpeg("-y", "-threads", "3", "-ss", f"{ft:.2f}", "-t", f"{min(3.2, s['end'] - ft):.2f}", "-i", p, "-an", "-vf", vf, "-frames:v", "1", "-q:v", "5",
                   F / f".{sid}.tmp.jpg", check=True)
            (F / f".{sid}.tmp.jpg").replace(F / f"{sid}.jpg")
            m = meta[sid]
            q = m.get("quality", 0.3) * (0.55 if s["damaged"] else 1)
            res[sid] = dict(t=round(t, 2), focus=[round(float(x), 3) for x in focus], score=round(float(val), 3), poster_faces=len(faces),
                            people=m.get("faces", 0), quality=round(float(np.clip((q - 0.2) / 0.55, 0, 1)), 3), flip_t=round(ft, 2), span=[s["start"], s["end"]])
            if sid in asked():
                res[sid]["asked"] = asked()[sid]
        write_json(VIDEO / v / "posters.json", res)
    finally:
        shutil.rmtree(tmp, ignore_errors=True)


def tidy():
    """Drop posters whose scene no longer exists."""
    live = {s["id"] for f in VIDEO.glob("*/scenes.json") for s in read_json(f)["scenes"] if not s["repeat_of"]}
    n = 0
    for d in ("m", "s", "flip"):
        for f in (paths.MEDIA / d).glob("v*.jpg"):
            if f.stem not in live:
                f.unlink()
                n += 1
    if n:
        log(f"removed {n} old poster files")


def main():
    pick = next((a for a in sys.argv[1:] if not a.startswith("--")), "")
    vids = [(v, p, "--redo" in sys.argv) for v, p in ready_videos() if (VIDEO / v / "scenes.json").exists() and pick in str(p)]
    vids.sort(key=lambda j: j[1].stat().st_size)
    pool(posters, vids, workers=4, label="posters")
    tidy()


if __name__ == "__main__":
    main()
