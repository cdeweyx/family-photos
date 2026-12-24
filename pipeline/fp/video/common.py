"""Shared helpers for the video steps: which files are ready, where output goes, safe writes."""
import os, re, subprocess, sys, time
from concurrent.futures import ThreadPoolExecutor, as_completed
from functools import lru_cache
from pathlib import Path

import numpy as np

from fp import paths
from fp.paths import read_json, write_json  # noqa: F401  (re-exported)

VIDEO = paths.ANALYSIS / "video"
MAX_FFMPEG = int(os.environ.get("FAMILY_FFMPEG", "5"))
MIN_FREE_GB = 15


def ready(path) -> bool:
    """Fully downloaded, not an iCloud placeholder."""
    st = os.stat(path)
    return st.st_blocks * 512 >= st.st_size * 0.98


def vid(path) -> str:
    return paths.item_id("v", paths.rel(path))


def out(video_id: str, name: str) -> Path:
    d = VIDEO / video_id
    d.mkdir(parents=True, exist_ok=True)
    return d / name


@lru_cache(maxsize=None)
def by_id():
    return {vid(p): p for p in paths.videos()}


def ready_videos():
    return [(v, p) for v, p in by_id().items() if ready(p)]


def family(path) -> str:
    """reel (silent film scan), numbered (long raw transfer) or titled (the named tapes)."""
    name = Path(path).stem
    if re.fullmatch(r"\d+-\d\d", name):
        return "reel"
    if re.fullmatch(r"\d+-\d{5}", name):
        return "numbered"
    return "titled"


def short(path) -> str:
    return Path(path).stem


def log(*a):
    print(time.strftime("%H:%M:%S"), *a, flush=True)


def check_disk():
    s = os.statvfs("/System/Volumes/Data")
    free = s.f_bavail * s.f_frsize / 1e9
    if free < MIN_FREE_GB:
        sys.exit(f"stopping: only {free:.1f} GB free")


def save_npz(path: Path, **arrays):
    tmp = path.with_name(path.name + ".tmp.npz")
    np.savez(tmp, **arrays)
    tmp.replace(path)


def ffmpeg(*args, **kw):
    return subprocess.run(["nice", "-n", "10", "ffmpeg", "-v", "error", "-nostdin", *map(str, args)], **kw)


def pool(fn, jobs, workers=MAX_FFMPEG, label="job"):
    """Run fn(*job) for each job. One failure is reported and doesn't stop the rest."""
    jobs = list(jobs)
    failed = []
    t0 = time.time()
    with ThreadPoolExecutor(workers) as ex:
        futs = {ex.submit(fn, *j): j for j in jobs}
        for n, f in enumerate(as_completed(futs), 1):
            j = futs[f]
            try:
                f.result()
                state = "ok"
            except Exception as e:
                failed.append(j)
                state = f"FAILED {type(e).__name__}: {e}"
            log(f"{label} {n}/{len(jobs)} {j[0]} {state} ({time.time() - t0:.0f}s)")
    return failed


def runs(mask):
    """[(start, end)) index runs where mask is true."""
    m = np.concatenate([[0], np.asarray(mask, dtype=np.int8), [0]])
    d = np.diff(m)
    return list(zip(np.flatnonzero(d == 1), np.flatnonzero(d == -1)))
