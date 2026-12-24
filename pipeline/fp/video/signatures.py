"""Step 1b. Every video reduced to numbers, so nothing later has to decode it again.

Tapes: 3 frames a second. Reels: 4. (--quick reads only a tape's key frames, one every 0.2 to 1.8 seconds, about
8 times faster, for a first look. A later run without it replaces those.) Audio: loudness per half second, and 8 frequency bands at 10 Hz for lining tapes up.

sig.npz
  t        frame time in seconds
  tiny     16x12 gray, uint8 (matching)
  grid     4x3 grid of mean RGB, uint8 (light and color)
  hist     16 luma bins + 12 hue bins, uint8, fraction * 255
  luma, std, p2, p98, sat   0-255 scale
  flat     share of pixels within 10 of the median color (solid screens with VCR text still score high)
  rowdiff, coldiff          mean step between neighboring rows / columns (horizontal tearing shows as rowdiff >> coldiff)
  spike    share of pixels far from both the row above and the row below, the same way (torn tape, not a striped scene)
  sharp    Laplacian variance
  corr     correlation with the previous frame (static is near 0)
  motion   mean absolute change from the previous frame
  dhash    64-bit difference hash
  loud     dBFS per 0.5 s;  bands  dB in 8 bands per 0.1 s
Usage: python -m fp.video.signatures [name filter] [--quick]
"""
import re, subprocess, sys, tempfile

import cv2
import numpy as np

from fp import paths

from .common import VIDEO, check_disk, family, out, pool, ready_videos, save_npz, short

W, H = 160, 120
EDGES = np.geomspace(100, 3900, 9)


def frames(p, reel, quick):
    vf = ("fps=4," if reel else "" if quick else "fps=3,") + f"scale={W}:{H}:flags=area,format=bgr24,showinfo=checksum=0"
    cmd = ["nice", "-n", "10", "ffmpeg", "-nostdin", "-hide_banner", "-v", "info", "-threads", "6"]
    cmd += ["-skip_frame", "nokey"] if quick and not reel else []
    cmd += ["-i", str(p), "-an", "-vf", vf, "-fps_mode", "passthrough", "-f", "rawvideo", "-"]
    with tempfile.TemporaryFile("w+") as err:
        pr = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=err, bufsize=W * H * 3 * 8)
        fr = []
        while True:
            b = pr.stdout.read(W * H * 3)
            if len(b) < W * H * 3:
                break
            fr.append(measure(np.frombuffer(b, np.uint8).reshape(H, W, 3)))
        if pr.wait():
            raise RuntimeError("ffmpeg failed")
        err.seek(0)
        t = [float(m) for m in re.findall(r"pts_time:\s*(-?[\d.]+)", err.read())]
    if abs(len(t) - len(fr)) > 1 or not fr:
        raise RuntimeError(f"{len(t)} times for {len(fr)} frames")
    n = min(len(t), len(fr))
    return np.array(t[:n]), fr[:n]


def measure(im):
    g = cv2.cvtColor(im, cv2.COLOR_BGR2GRAY)
    core = g[6:-6, 8:-8]
    hsv = cv2.cvtColor(im, cv2.COLOR_BGR2HSV)
    gf = core.astype(np.float32)
    med = np.median(im[6:-6, 8:-8].reshape(-1, 3), axis=0)
    hl = np.histogram(core, 16, (0, 256))[0] / core.size
    s = hsv[..., 1].astype(np.float32) * hsv[..., 2] / 255
    hh = np.histogram(hsv[..., 0], 12, (0, 180), weights=s)[0] / (255.0 * g.size)
    up, dn = gf[1:-1] - gf[:-2], gf[1:-1] - gf[2:]
    d = cv2.resize(core, (9, 8), interpolation=cv2.INTER_AREA).astype(int)
    return dict(
        tiny=cv2.resize(core, (16, 12), interpolation=cv2.INTER_AREA),
        grid=cv2.resize(im, (4, 3), interpolation=cv2.INTER_AREA)[..., ::-1],
        hist=np.clip(np.concatenate([hl, hh]) * 255, 0, 255).astype(np.uint8),
        luma=gf.mean(), std=gf.std(), p2=np.percentile(core, 2), p98=np.percentile(core, 98), sat=s.mean(),
        flat=(np.abs(im[6:-6, 8:-8].astype(np.float32) - med).max(2) < 10).mean(),
        rowdiff=np.abs(np.diff(gf, axis=0)).mean(), coldiff=np.abs(np.diff(gf, axis=1)).mean(),
        spike=((np.minimum(np.abs(up), np.abs(dn)) > 18) & (up * dn > 0)).mean(),
        sharp=cv2.Laplacian(gf, cv2.CV_32F).var(),
        dhash=np.packbits(d[:, 1:] > d[:, :-1]).view(">u8")[0], _small=cv2.resize(gf, (48, 36), interpolation=cv2.INTER_AREA))


def audio(p):
    """Loudness and band energies, decoded in ten-minute pieces so memory stays small."""
    sr, hop = 8000, 800
    pr = subprocess.Popen(["nice", "-n", "10", "ffmpeg", "-nostdin", "-v", "error", "-i", str(p), "-vn", "-ac", "1", "-ar", str(sr),
                           "-f", "s16le", "-"], stdout=subprocess.PIPE)
    fb = np.fft.rfftfreq(hop, 1 / sr)
    masks = [(fb >= a) & (fb < b) for a, b in zip(EDGES, EDGES[1:])]
    win = np.hanning(hop)
    pw, bands = [], []
    while b := pr.stdout.read(sr * 2 * 600):
        x = np.frombuffer(b[: len(b) // (2 * hop) * 2 * hop], np.int16).reshape(-1, hop) / 32768
        pw.append((x ** 2).mean(1))
        f = np.abs(np.fft.rfft(x * win, axis=1)) ** 2
        bands.append(np.stack([f[:, m].mean(1) for m in masks], 1))
    if pr.wait():
        raise RuntimeError("audio decode failed")
    pw, bands = np.concatenate(pw), np.concatenate(bands)
    n = len(pw) // 5
    loud = 10 * np.log10(pw[: n * 5].reshape(n, 5).mean(1) + 1e-10)
    return loud.astype(np.float32), (10 * np.log10(bands + 1e-9)).astype(np.float16)


def done(v, p, quick):
    f = VIDEO / v / "sig.npz"
    if not f.exists():
        return False
    s = np.load(f)
    return "spike" in s and (quick or "quick" not in s)


def signature(v, p, quick=False):
    dst = out(v, "sig.npz")
    if done(v, p, quick):
        return
    check_disk()
    reel = family(p) == "reel"
    t, fr = frames(p, reel, quick)
    small = np.stack([f.pop("_small") for f in fr])
    motion, corr = np.zeros(len(fr), np.float32), np.ones(len(fr), np.float32)
    motion[1:] = np.abs(np.diff(small, axis=0)).mean((1, 2))
    z = small.reshape(len(small), -1)
    z = z - z.mean(1, keepdims=True)
    z /= np.linalg.norm(z, axis=1, keepdims=True) + 1e-3
    corr[1:] = (z[1:] * z[:-1]).sum(1)
    a = {k: np.stack([f[k] for f in fr]) for k in fr[0]}
    for k, x in a.items():
        if x.dtype.kind == "f":
            a[k] = x.astype(np.float32)
    if not reel:
        a["loud"], a["bands"] = audio(p)
    if quick and not reel:
        a["quick"] = np.array(1)
    save_npz(dst, t=t.astype(np.float32), motion=motion, corr=corr, **a)


def main():
    quick = "--quick" in sys.argv
    pick = next((a for a in sys.argv[1:] if not a.startswith("--")), "")
    todo = [(v, p, quick) for v, p in ready_videos() if pick in str(p) and not done(v, p, quick)]
    todo.sort(key=lambda j: (family(j[1]) == "numbered", j[1].stat().st_size))  # small files first: a partial rollup sooner
    if "--here" in sys.argv:
        for j in todo:
            signature(*j)
        return
    # one process per video: the measuring is Python, and threads would queue for it
    one = lambda v, p, quick: subprocess.run([sys.executable, "-m", "fp.video.signatures", paths.rel(p), "--here", *(["--quick"] if quick else [])], check=True)
    pool(one, todo, label="signatures")


if __name__ == "__main__":
    main()
