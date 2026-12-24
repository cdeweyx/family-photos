"""Apple Vision over every photo: text, faces, labels, aesthetics, saliency.

    python -m fp.vision                    # every photo's 1280 px version, into analysis/vision/<id>.json
    python -m fp.vision --folder DIR       # any folder of <id>.jpg (scene posters), same output folder

Other steps call run() for a stream of results or analyze() to fill analysis/vision.
The tool itself is pipeline/vision/main.swift, compiled here when it is missing or older than its source.
"""
import argparse, json, os, subprocess, threading, time
from pathlib import Path

from .paths import ANALYSIS, MEDIA, read_json, write_json

ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / "vision" / "main.swift"
BINARY = ROOT / ".build" / "fpvision"
OUT = ANALYSIS / "vision"
ALL = ("ocr", "faces", "classify", "aesthetics", "saliency")
KEYS = {"ocr": "ocr", "faces": "faces", "classify": "labels", "aesthetics": "aesthetics", "saliency": "saliency",
        "print": "print"}


def binary() -> Path:
    """The compiled tool, built if needed. Safe when two workers call it at once."""
    if not BINARY.exists() or BINARY.stat().st_mtime < SOURCE.stat().st_mtime:
        BINARY.parent.mkdir(exist_ok=True)
        tmp = BINARY.with_name(f"{BINARY.name}.{os.getpid()}")
        subprocess.run(["swiftc", "-O", str(SOURCE), "-o", str(tmp)], check=True)
        tmp.replace(BINARY)
    return BINARY


def run(items, modes=ALL, jobs=4, extra=()):
    """Yield one dict per image, in finishing order. An item is a path, or (path, (x, y, w, h)) in pixels."""
    cmd = [str(binary()), *(f"--{m}" for m in modes), "--jobs", str(jobs), *extra]
    p = subprocess.Popen(cmd, stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True)

    def feed():
        try:
            for it in items:
                path, crop = it if isinstance(it, tuple) else (it, None)
                p.stdin.write(str(path) + ("\t" + ",".join(f"{v:g}" for v in crop) if crop else "") + "\n")
            p.stdin.close()
        except BrokenPipeError:
            pass

    threading.Thread(target=feed, daemon=True).start()
    try:
        for line in p.stdout:
            yield json.loads(line)
    finally:
        p.stdout.close()
        if p.wait() not in (0, -13):
            raise RuntimeError(f"fpvision exited with {p.returncode}")


def analyze(files: dict[str, Path], modes=ALL, jobs=4, force=False):
    """Fill analysis/vision/<id>.json for {id: image}. Modes already in a file are left alone."""
    todo: dict[tuple, list] = {}
    for i, path in files.items():
        have = {} if force else read_json(OUT / f"{i}.json", {})
        need = tuple(m for m in modes if KEYS[m] not in have)
        if need:
            todo.setdefault(need, []).append((i, path))
    total = sum(map(len, todo.values()))
    print(f"{len(files)} images, {total} to do", flush=True)
    t0, n, bad = time.time(), 0, 0
    for need, group in todo.items():
        ids = {str(p): i for i, p in group}
        for row in run([p for _, p in group], need, jobs):
            i = ids[row.pop("path")]
            n += 1
            if "error" in row:
                bad += 1
                print(f"failed {i}: {row['error']}", flush=True)
                continue
            old = {} if force else read_json(OUT / f"{i}.json", {})
            write_json(OUT / f"{i}.json", {"id": i} | old | row)
            if n % 200 == 0:
                print(f"{n}/{total} {time.time() - t0:.0f}s", flush=True)
    print(f"done: {n - bad} written, {bad} failed, {time.time() - t0:.0f}s", flush=True)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--folder", type=Path)
    ap.add_argument("--jobs", type=int, default=4)
    ap.add_argument("--force", action="store_true")
    a = ap.parse_args()
    if a.folder:
        files = {p.stem: p for p in sorted(a.folder.glob("*.jpg"))}
    else:
        from .photos import load
        files = {r["id"]: MEDIA / "m" / f"{r['id']}.jpg" for r in load()}
    analyze(files, jobs=a.jobs, force=a.force)


if __name__ == "__main__":
    main()
