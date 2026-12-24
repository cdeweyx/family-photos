"""Step 3c. One decode of the footage worth keeping, into small upright stills the later steps share.

Tapes: a key frame about every 4 s, one field only (no combing), cropped to clean 4:3. Reels: one every 2 s.
Then Apple Vision over them: feature print, faces, aesthetics, labels, and the date-stamp corner read as text.

<vid>/frames/<ms, 8 digits>.jpg   (deleted by `rollup --clean` once everything is done)
<vid>/look.npz    t, print (float16), aes, sharp, luma, bright
<vid>/look.json   per frame: faces, labels, stamp text
Usage: python -m fp.video.frames
"""
import re, shutil, subprocess, sys, tempfile

import cv2
import numpy as np

from fp import vision

from .common import VIDEO, check_disk, family, log, out, pool, read_json, ready_videos, save_npz, short, write_json

CROP = "crop=684:466:18:2"  # drops the black edge and the torn bottom lines of a 720x480 tape frame, leaves 4:3 in square pixels
STAMP = (50, 270, 330, 150)  # where camcorders burn the date, in a 640x480 frame


def wanted(v):
    f = VIDEO / v / "repeats.json"
    return [(g["start"], g["end"]) for g in read_json(f, {"segments": []})["segments"] if g["kind"] == "footage" and not g["repeat_of"]]


def extract(v, p):
    dst = VIDEO / v / "frames"
    key = [[round(a, 1), round(b, 1)] for a, b in wanted(v)]
    if read_json(VIDEO / v / "frames.json", {}).get("segments") == key and (dst.exists() or (VIDEO / v / "look.json").exists()):
        return
    check_disk()
    tmp = VIDEO / v / "frames.tmp"
    shutil.rmtree(tmp, ignore_errors=True)
    tmp.mkdir(parents=True)
    n = 0
    if key:
        reel = family(p) == "reel"
        gap = 1.9 if reel else 3.4
        inside = "+".join(f"between(t,{a},{b})" for a, b in key)
        vf = f"select='({inside})*(isnan(prev_selected_t)+gte(t-prev_selected_t,{gap}))',"
        vf += "" if reel else f"estdif=mode=frame:deint=all,{CROP},scale=640:480:flags=bicubic,"
        vf += "showinfo=checksum=0"
        cmd = ["nice", "-n", "10", "ffmpeg", "-nostdin", "-hide_banner", "-v", "info", "-threads", "4", *([] if reel else ["-skip_frame", "nokey"]),
               "-i", str(p), "-an", "-vf", vf, "-fps_mode", "passthrough", "-q:v", "4", f"{tmp}/%06d.jpg"]
        with tempfile.TemporaryFile("w+") as err:
            subprocess.run(cmd, stderr=err, check=True)
            err.seek(0)
            t = [float(m) for m in re.findall(r"pts_time:\s*(-?[\d.]+)", err.read())]
        files = sorted(tmp.glob("*.jpg"))
        if abs(len(files) - len(t)) > 1:
            raise RuntimeError(f"{len(files)} files, {len(t)} times")
        for f, x in zip(files, t):
            f.rename(tmp / f"{int(x * 1000):08d}.jpg")
        n = len(files)
    shutil.rmtree(dst, ignore_errors=True)
    tmp.rename(dst)
    (VIDEO / v / "look.json").unlink(missing_ok=True)
    write_json(VIDEO / v / "frames.json", dict(segments=key, count=n))


def look(v, p):
    if (VIDEO / v / "look.json").exists():
        return
    files = sorted((VIDEO / v / "frames").glob("*.jpg"))
    rows = {f.stem: {} for f in files}
    if files:
        for r in vision.run(files, ["print", "faces", "aesthetics", "classify"], jobs=4, extra=["--no-landmarks"]):
            rows[r["path"][-12:-4]].update(r)
        if family(p) != "reel":
            for r in vision.run([(f, STAMP) for f in files], ["ocr"], jobs=4, extra=["--no-correction"]):
                rows[r["path"][-12:-4]]["stamp"] = [[o["text"], round(o["conf"], 2), [round(x, 3) for x in o["box"]]] for o in r.get("ocr", [])]
    pr, sharp, luma, bright, light = [], [], [], [], []
    for f in files:
        g = cv2.imread(str(f), cv2.IMREAD_GRAYSCALE)
        g = cv2.resize(g, (320, 240), interpolation=cv2.INTER_AREA)
        pr.append(rows[f.stem].get("print") or np.zeros(768))
        sharp.append(cv2.Laplacian(cv2.GaussianBlur(g, (3, 3), 0), cv2.CV_32F).var())
        luma.append(g.mean())
        bright.append(((g > 250).mean(), (g < 12).mean()))
    save_npz(VIDEO / v / "look.npz", t=np.array([int(f.stem) / 1000 for f in files]), print=np.array(pr, np.float16),
             aes=np.array([rows[f.stem].get("aesthetics", {}).get("score", -1) for f in files], np.float32),
             sharp=np.array(sharp, np.float32), luma=np.array(luma, np.float32), bright=np.array(bright, np.float32).reshape(-1, 2))
    write_json(VIDEO / v / "look.json", {f.stem: dict(
        faces=[dict(box=[round(x, 4) for x in q["box"]], conf=round(q.get("conf", 1), 2), quality=q.get("quality"), yaw=q.get("yaw")) for q in rows[f.stem].get("faces", [])],
        labels=rows[f.stem].get("labels", [])[:12], stamp=rows[f.stem].get("stamp", [])) for f in files})


def main():
    pick = next((a for a in sys.argv[1:] if not a.startswith("--")), "")
    vids = [(v, p) for v, p in ready_videos() if (VIDEO / v / "repeats.json").exists() and pick in str(p)]
    vids.sort(key=lambda j: (family(j[1]) == "numbered", j[1].stat().st_size))
    pool(extract, vids, workers=4, label="stills")
    pool(look, vids, workers=2, label="vision")


if __name__ == "__main__":
    main()
