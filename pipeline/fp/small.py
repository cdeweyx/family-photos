"""A small copy of the text model for search, a few megabytes, that plain JavaScript can run in a few milliseconds.

The full text model needs hundreds of megabytes. This one learns from it: tens of thousands of everyday phrases go
through the full model once, on this Mac, and the small one learns to land each phrase in the same place among the
pictures. It only has to be right about these pictures, so it can be tiny.

    python -m fp.small teach phrases.json   the full model's answer for each phrase, in small batches; stop and resume freely
    python -m fp.small train                learns from them
    python -m fp.small pack                 what the site loads: library/search/{words.txt, words.bin, pictures.bin, search.json}

A word is a learned row plus the letters it's made of (three to five at a time), so a misspelled one still lands close.
"""
import json, os, re, sys, time, zlib
from pathlib import Path

import numpy as np

from .paths import ANALYSIS, LIBRARY, read_json, write_json

WORK, OUT = ANALYSIS / "clip" / "small", LIBRARY / "search"
DIM, HEADS, LAYERS, LONG, LETTERS, SPACE = 256, 4, 2, 16, 8192, 256


def split(text: str) -> list[str]:
    """Has to match `split` in shared/small.ts."""
    return re.findall(r"[a-z0-9]+", re.sub(r"['’]s?\b", "", text.lower()))[:LONG]


def letters(word: str) -> list[int]:
    """The buckets of a word's letters, three to five at a time."""
    w = f"<{word}>"
    return sorted({zlib.crc32(w[i:i + n].encode()) % LETTERS for n in (3, 4, 5) for i in range(max(1, len(w) - n + 1))})[:24]


def basis():
    """The directions the pictures differ in, and every picture in them: row ids, times, vectors, basis."""
    ids = read_json(ANALYSIS / "clip" / "ids.json")
    v = [np.load(ANALYSIS / "clip" / "vectors.npy").astype(np.float32)[:len(ids)]]
    ids, at = list(ids), [None] * len(ids)
    for f in sorted((ANALYSIS / "clip" / "films").glob("*.npz")):
        z = np.load(f)
        ids += z["scene"].tolist()
        at += z["t"].round(1).tolist()
        v.append(z["v"].astype(np.float32))
    v = np.concatenate(v)
    v /= np.linalg.norm(v, axis=1, keepdims=True)
    # Not centered, so a likeness survives as it is.
    _, _, B = np.linalg.svd(v.T @ v)
    return ids, at, v, B[:SPACE]


def model_class():
    import mlx.core as mx
    import mlx.nn as nn

    class Block(nn.Module):
        def __init__(s):
            super().__init__()
            s.n1, s.n2 = nn.LayerNorm(DIM), nn.LayerNorm(DIM)
            s.qkv, s.o = nn.Linear(DIM, DIM * 3), nn.Linear(DIM, DIM)
            s.a, s.b = nn.Linear(DIM, DIM * 3), nn.Linear(DIM * 3, DIM)

        def __call__(s, x, mask):
            n, t, _ = x.shape
            q, k, v = (y.reshape(n, t, HEADS, -1).transpose(0, 2, 1, 3) for y in mx.split(s.qkv(s.n1(x)), 3, axis=-1))
            h = mx.fast.scaled_dot_product_attention(q, k, v, scale=(DIM // HEADS) ** -0.5, mask=mask)
            x = x + s.o(h.transpose(0, 2, 1, 3).reshape(n, t, DIM))
            return x + s.b(nn.relu(s.a(s.n2(x))))

    class Small(nn.Module):
        def __init__(s, words):
            super().__init__()
            s.word = mx.random.normal((words + 1, DIM)) * 0.05  # row 0: a word it doesn't know, all letters
            s.part = mx.random.normal((LETTERS + 1, DIM)) * 0.05
            s.place = mx.random.normal((LONG, DIM)) * 0.02
            s.blocks = [Block() for _ in range(LAYERS)]
            s.norm, s.out = nn.LayerNorm(DIM), nn.Linear(DIM, SPACE)

        def __call__(s, words, parts, many):
            """words (n, t), parts (n, t, 24) padded with the last bucket, many (n, t) how many parts; 0 where there's no word."""
            real = many > 0
            p = (s.part[parts] * (parts < LETTERS)[..., None]).sum(2) / mx.maximum(many, 1)[..., None]
            x = s.word[words] * (words > 0)[..., None] + p + s.place[: words.shape[1]]
            mask = mx.where(real[:, None, None, :], 0.0, -1e9)
            for b in s.blocks:
                x = b(x, mask)
            x = (s.norm(x) * real[..., None]).sum(1) / mx.maximum(real.sum(1), 1)[:, None]
            return s.out(x)

    return Small


def rows_of(phrases, index):
    """Phrases as arrays the model takes."""
    n = len(phrases)
    w, p, m = np.zeros((n, LONG), np.int32), np.full((n, LONG, 24), LETTERS, np.int32), np.zeros((n, LONG), np.float32)
    for i, ws in enumerate(phrases):
        for j, x in enumerate(ws[:LONG]):
            l = index.setdefault("\0" + x, letters(x))
            w[i, j], m[i, j] = index.get(x, 0), len(l)
            p[i, j, :len(l)] = l
    return w, p, m


def slip(word, rng):
    """One slip of the finger."""
    i, k = int(rng.integers(1, len(word))), int(rng.integers(4))
    if k == 0 and i + 1 < len(word):
        return word[:i] + word[i + 1] + word[i] + word[i + 2:]
    if k == 1:
        return word[:i] + word[i + 1:]
    if k == 2:
        return word[:i] + word[i] + word[i:]
    return word[:i] + "abcdefghijklmnopqrstuvwxyz"[int(rng.integers(26))] + word[i + 1:]


def teach(source, most=0, batch=16):
    """The full model's vector for every phrase, appended as it goes."""
    import mlx.core as mx

    from .textmodel import Text
    os.nice(15)
    mx.set_cache_limit(64 << 20)
    WORK.mkdir(parents=True, exist_ok=True)
    if not (WORK / "phrases.json").exists():
        write_json(WORK / "phrases.json", json.loads(Path(source).read_text()))
    phrases, f = read_json(WORK / "phrases.json"), WORK / "phrases.f16"
    have = f.stat().st_size // (1152 * 2) if f.exists() else 0
    todo = phrases[have:most or None]
    print(f"{len(phrases)} phrases, {have} done, {len(todo)} to do", flush=True)
    if not todo:
        return
    model, t0 = Text(), time.time()
    with open(f, "r+b" if f.exists() else "wb") as out:
        out.truncate(have * 2304)
        out.seek(have * 2304)
        for i in range(0, len(todo), batch):
            out.write(model(todo[i:i + batch]).astype(np.float16).tobytes())
            if i // batch % 200 == 199:
                out.flush()
                print(f"{have + i + batch} {(i + batch) / (time.time() - t0):.0f}/s", flush=True)


def train(steps=9000, size=512, seed=1):
    import mlx.core as mx
    import mlx.nn as nn
    import mlx.optimizers as optim
    from mlx.utils import tree_flatten
    os.nice(15)
    mx.set_cache_limit(256 << 20)
    rng = np.random.default_rng(seed)
    _, _, v, B = basis()
    T = np.fromfile(WORK / "phrases.f16", np.float16).reshape(-1, 1152)
    phrases = [split(p) for p in read_json(WORK / "phrases.json")[:len(T)]]
    ok = [i for i, p in enumerate(phrases) if p]
    Y = np.concatenate([T[i:i + 4096].astype(np.float32) @ B.T for i in range(0, len(T), 4096)])
    P = (v @ B.T).astype(np.float32)
    many = {}
    for i in ok:
        for w in phrases[i]:
            many[w] = many.get(w, 0) + 1
    words = sorted(w for w, n in many.items() if n > 2)
    index = {w: i + 1 for i, w in enumerate(words)}
    ok = np.array(ok)
    test, ok = ok[:2000], ok[2000:]
    model = model_class()(len(words))
    warm = max(1, min(300, steps // 10))
    opt = optim.AdamW(optim.join_schedules([optim.linear_schedule(0, 2e-3, warm), optim.cosine_decay(2e-3, steps - warm, 2e-5)], [warm]), weight_decay=0.01)

    def loss(m, w, p, n, y, pics):
        e, t = (m(w, p, n) - y) @ pics.T, y @ pics.T
        # A likeness that matters is a high one, so being wrong there costs more.
        return (mx.square(e / 0.034) * (1 + 4 * mx.sigmoid((t - 0.08) / 0.012))).mean()

    state = [model.state, opt.state]

    def once(*a):
        l, g = nn.value_and_grad(model, loss)(model, *a)
        opt.update(model, optim.clip_grad_norm(g, 1.0)[0])
        return l

    opt.init(model.trainable_parameters())
    step = mx.compile(once, inputs=state, outputs=state)
    t0, run, every = time.time(), 0, min(1000, steps)
    for k in range(1, steps + 1):
        pick = rng.choice(ok, size)
        ps = []
        for i in pick:
            ws = phrases[i]
            if rng.random() < 0.25:
                j = int(rng.integers(len(ws)))
                if len(ws[j]) > 3:
                    ws = [*ws[:j], slip(ws[j], rng), *ws[j + 1:]]
            ps.append(ws)
        w, p, n = rows_of(ps, index)
        w[rng.random(w.shape) < 0.06] = 0
        l = step(*(mx.array(x) for x in (w, p, n, Y[pick], P[rng.choice(len(P), 768)])))
        mx.eval(state, l)
        run += float(l)
        if k % every == 0:
            w, p, n = rows_of([phrases[i] for i in test], index)
            out = np.concatenate([np.array(model(*(mx.array(x[i:i + 500]) for x in (w, p, n)))) for i in range(0, len(test), 500)])
            a, b = out @ P.T, Y[test] @ P.T
            r = np.mean([np.corrcoef(x, y)[0, 1] for x, y in zip(a, b)])
            top = np.mean([len(set(np.argsort(-x)[:12]) & set(np.argsort(-y)[:12])) / 12 for x, y in zip(a, b)])
            print(f"{k} loss {run / every:.3f}  likeness {r:.3f}  same top 12 {top:.2f}  {time.time() - t0:.0f}s", flush=True)
            run = 0
    mx.save_safetensors(str(WORK / "small.safetensors"), dict(tree_flatten(model.parameters())))
    np.save(WORK / "basis.npy", B)
    write_json(WORK / "words.json", words)


def hidden():
    """What the family has hidden, going by the last thing said about each."""
    out, f = {}, LIBRARY / "edits.jsonl"
    for line in f.read_text().splitlines() if f.exists() else []:
        try:
            e = json.loads(line)
        except ValueError:
            continue
        if e.get("type") == "hide":
            out[e["item"]] = e["hidden"]
    return {k for k, v in out.items() if v}


def pack(bits=4, space=SPACE):
    """Everything search needs at run time, small whole numbers wherever it can be: `bits` for each number in the word and letter tables, and the first `space` directions of the pictures."""
    import mlx.core as mx
    m, B, words = mx.load(str(WORK / "small.safetensors")), np.load(WORK / "basis.npy"), read_json(WORK / "words.json")
    m = {k: np.array(x) for k, x in m.items()}
    parts, blob = {}, bytearray()

    def put(name, a, bits=0):
        n = int(a.size)
        if bits:
            s = np.abs(a).max(1, keepdims=True) / (127 if bits == 8 else 7) + 1e-12
            put(name + ".s", s[:, 0])
            a = np.round(a / s).astype(np.int8)
            if bits == 4:  # two to a byte, the first in the low half
                a = a.reshape(-1).astype(np.uint8)
                a = (a[::2] & 15) | (a[1::2] << 4)
        else:
            a = a.astype(np.float32)
        blob.extend(b"\0" * (-len(blob) % 4))
        parts[name] = {"at": len(blob), "n": n, **({"bits": bits} if bits else {})}
        blob.extend(a.tobytes())

    put("word", m["word"], bits)
    put("part", m["part"][:LETTERS], bits)
    put("place", m["place"])
    for n in range(LAYERS):
        for x in ("n1", "n2"):
            put(f"{n}.{x}.w", m[f"blocks.{n}.{x}.weight"])
            put(f"{n}.{x}.b", m[f"blocks.{n}.{x}.bias"])
        for x in ("qkv", "o", "a", "b"):
            put(f"{n}.{x}", m[f"blocks.{n}.{x}.weight"], 8)
            put(f"{n}.{x}.b", m[f"blocks.{n}.{x}.bias"])
    put("norm.w", m["norm.weight"])
    put("norm.b", m["norm.bias"])
    put("out", m["out.weight"][:space])
    put("out.b", m["out.bias"][:space])
    B = B[:space]
    ids, at, v, _ = basis()
    # What's been hidden stays out of anything a page can read.
    gone = hidden()
    # How far into its own scene each moment is, so it's right whether a film is played from the whole tape or on its own.
    start = {it["id"]: it.get("a", 0) for it in read_json(LIBRARY / "catalog.json")["items"]}
    keep = [i for i, x in enumerate(ids) if x in start and x not in gone]
    ids, at, v = [ids[i] for i in keep], [None if at[i] is None else max(0.0, at[i] - start[ids[i]]) for i in keep], v[keep]
    P = (v @ B.T).astype(np.float32)
    s = float(np.abs(P).max() / 127)
    # What each picture scores for anything at all. Some look a little like everything, and shouldn't win for it.
    T = np.fromfile(WORK / "phrases.f16", np.float16).reshape(-1, 1152)
    some = np.random.default_rng(0).choice(len(T), min(4000, len(T)), replace=False)
    S = (T[np.sort(some)].astype(np.float32) @ B.T) @ P.T
    items = list(dict.fromkeys(ids))
    where = {k: i for i, k in enumerate(items)}
    row = np.array([where[i] for i in ids])
    best = np.full((len(items), len(S)), -1, np.float32)
    np.maximum.at(best, row, S.T)
    usual = best.mean(1)
    OUT.mkdir(parents=True, exist_ok=True)
    for name, data in (("words.txt", "\n".join(words).encode()), ("words.bin", bytes(blob)), ("pictures.bin", np.round(P / s).astype(np.int8).tobytes())):
        tmp = OUT / (name + ".tmp")
        tmp.write_bytes(data)
        tmp.replace(OUT / name)
    write_json(OUT / "search.json", {"shape": dict(dim=DIM, heads=HEADS, layers=LAYERS, long=LONG, letters=LETTERS, space=space, parts=parts), "scale": s,
                                     "items": items, "rows": row.tolist(), "times": [None if t is None else round(t, 1) for t in at], "usual": [round(float(x), 5) for x in usual]})
    print(f"{len(words)} words, {len(ids)} looks at {len(items)} pictures, {sum(f.stat().st_size for f in OUT.iterdir()) / 1e6:.1f} MB")


if __name__ == "__main__":
    a = sys.argv[1:]
    {"teach": lambda: teach(*a[1:2], most=int(a[2]) if len(a) > 2 else 0), "train": lambda: train(int(a[1]) if len(a) > 1 else 9000), "pack": lambda: pack(*map(int, a[1:]))}[a[0]]()
