"""Image embeddings for search, tags and look-alikes.

    python -m fp.embed                  # every photo
    python -m fp.embed --folder DIR     # any folder of <id>.jpg (scene posters), added to the same store
    python -m fp.embed --search "kids on a beach"
    python -m fp.embed --get-models     # fetch and build the models if library/models is empty

Writes analysis/clip/ids.json and vectors.npy (float16, unit length, same order).
"""
import argparse, os, shutil, time, urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import numpy as np

from . import siglip
from .gpu import gpu
from .paths import ANALYSIS, MEDIA, read_json, write_json

OUT = ANALYSIS / "clip"
HUB = "https://huggingface.co"
FULL = f"{HUB}/mlx-community/siglip2-so400m-patch16-384/resolve/main/model.safetensors"
ONNX = f"{HUB}/onnx-community/siglip2-so400m-patch16-384-ONNX/resolve/main"


def get_models():
    def fetch(url, path):
        if path.exists():
            return
        path.parent.mkdir(parents=True, exist_ok=True)
        tmp = path.with_name(path.name + ".part")
        with urllib.request.urlopen(url) as r, open(tmp, "wb") as f:
            shutil.copyfileobj(r, f, 1 << 22)
        tmp.replace(path)
        print(f"got {path.name}", flush=True)

    fetch(f"{ONNX}/onnx/text_model_int8.onnx", siglip.TEXT / "model_int8.onnx")
    for name in ("tokenizer.json", "tokenizer_config.json"):
        fetch(f"{ONNX}/{name}", siglip.TEXT / name)
    if not (siglip.VISION / "config.json").exists():
        full = siglip.MODELS / ".tmp" / "full.safetensors"
        fetch(FULL, full)
        siglip.quantize(full, 8)
        full.unlink()


def store():
    """(ids, vectors as float32). Empty if nothing is embedded yet."""
    ids = read_json(OUT / "ids.json", [])
    if not ids:
        return [], np.zeros((0, siglip.DIM), np.float32)
    v = np.load(OUT / "vectors.npy").astype(np.float32)
    n = min(len(ids), len(v))  # killed between the two writes
    return ids[:n], v[:n]


def save(ids, vectors):
    OUT.mkdir(parents=True, exist_ok=True)
    tmp = OUT / f"vectors.{os.getpid()}.tmp.npy"
    np.save(tmp, vectors.astype(np.float16))
    tmp.replace(OUT / "vectors.npy")
    write_json(OUT / "ids.json", ids)


def embed(files: dict[str, Path], batch=16):
    """Add {id: image} to the store, skipping ids already there."""
    ids, vectors = store()
    have = set(ids)
    todo = [(i, p) for i, p in files.items() if i not in have]
    print(f"{len(files)} images, {len(todo)} to do", flush=True)
    if not todo:
        return
    model, new, t0, last = siglip.ImageEmbedder(), [], time.time(), time.time()

    def flush():
        save(ids, np.concatenate([vectors, *new]))

    with ThreadPoolExecutor(4) as pool:
        chunks = [todo[i:i + batch] for i in range(0, len(todo), batch)]
        ready = pool.map(lambda c: np.stack([siglip.pixels(p) for _, p in c]), chunks)
        for n, (chunk, x) in enumerate(zip(chunks, ready), 1):
            with gpu():
                new.append(model(x))
            ids.extend(i for i, _ in chunk)
            if time.time() - last > 20:
                flush()
                last = time.time()
                print(f"{min(n * batch, len(todo))}/{len(todo)} {last - t0:.0f}s", flush=True)
    flush()
    print(f"done: {len(ids)} in the store, {time.time() - t0:.0f}s", flush=True)


def embed_text(texts) -> np.ndarray:
    return siglip.TextEmbedder()(list(texts))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--folder", type=Path)
    ap.add_argument("--search")
    ap.add_argument("--get-models", action="store_true")
    a = ap.parse_args()
    if a.get_models:
        return get_models()
    if a.search:
        ids, v = store()
        s = v @ embed_text([a.search])[0]
        for i in np.argsort(-s)[:12]:
            print(f"{s[i]:.3f} {ids[i]}")
        return
    if a.folder:
        files = {p.stem: p for p in sorted(a.folder.glob("*.jpg"))}
    else:
        from .photos import load
        files = {r["id"]: MEDIA / "m" / f"{r['id']}.jpg" for r in load()}
    embed(files)


if __name__ == "__main__":
    main()
