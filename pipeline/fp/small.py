"""A small copy of the text model for search, a few megabytes, that plain JavaScript can run in a few milliseconds.

The full text model needs hundreds of megabytes. This one learns from it: tens of thousands of everyday phrases go
through the full model once, on this Mac, and the small one learns to land each phrase in the same place among the
pictures. It only has to be right about these pictures, so it can be tiny. It starts from an open model that already
knows English (paraphrase-MiniLM-L3-v2, Apache 2.0), cut down to common words and four-bit numbers.

    python -m fp.small teach phrases.json   the full model's answer for each phrase, in small batches; stop and resume freely
    python -m fp.small train [minutes]      learns from them
    python -m fp.small pack                 what the site loads: library/search/{words.txt, words.bin, pictures.bin, search.json}
"""
import itertools, json, os, re, sys, time, urllib.request
from pathlib import Path

import numpy as np

from .paths import ANALYSIS, LIBRARY, read_json, write_json

WORK, OUT = ANALYSIS / "clip" / "small", LIBRARY / "search"
DIM, HEADS, LAYERS, LONG, SPACE = 384, 12, 3, 24, 256
START = LIBRARY / "models" / "minilm"
FROM = "https://huggingface.co/sentence-transformers/paraphrase-MiniLM-L3-v2/resolve/main"


def split(text: str) -> list[str]:
    """Has to match `split` in shared/small.ts."""
    return re.findall(r"[a-z0-9]+", re.sub(r"['’]s?\b", "", text.lower()))


def pieces(words: list[str], row: dict[str, int]) -> list[int]:
    """Rows of the longest pieces that make up each word. One that carries on a word has a 0 in front. Has to match `pieces` in shared/small.ts."""
    out = []
    for w in words:
        a = 0
        while a < len(w):
            b = next((b for b in range(len(w), a, -1) if (("0" if a else "") + w[a:b]) in row), 0)
            if b:
                out.append(row[("0" if a else "") + w[a:b]])
            a = b or a + 1
    return out[: LONG - 2]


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


def rough(a):
    """Rounded to four bits a number, row by row, the way it's packed. Learning goes on as if it weren't."""
    import mlx.core as mx
    k = mx.stop_gradient(mx.abs(a).max(-1, keepdims=True) / 7 + 1e-12)
    return a + mx.stop_gradient(mx.round(a / k) * k - a)


def model_class():
    import mlx.core as mx
    import mlx.nn as nn

    class Line(nn.Linear):
        def __call__(s, x):
            return x @ rough(s.weight).T + s.bias

    class Block(nn.Module):
        def __init__(s):
            super().__init__()
            s.n1, s.n2 = nn.LayerNorm(DIM), nn.LayerNorm(DIM)
            s.qkv, s.o = Line(DIM, DIM * 3), Line(DIM, DIM)
            s.a, s.b = Line(DIM, DIM * 4), Line(DIM * 4, DIM)
            s.drop = nn.Dropout(0.1)

        def __call__(s, x, mask):
            n, t, _ = x.shape
            q, k, v = (y.reshape(n, t, HEADS, -1).transpose(0, 2, 1, 3) for y in mx.split(s.qkv(x), 3, axis=-1))
            h = mx.fast.scaled_dot_product_attention(q, k, v, scale=(DIM // HEADS) ** -0.5, mask=mask)
            x = s.n1(x + s.drop(s.o(h.transpose(0, 2, 1, 3).reshape(n, t, DIM))))
            return s.n2(x + s.drop(s.b(nn.gelu_approx(s.a(x)))))

    class Small(nn.Module):
        def __init__(s, words):
            super().__init__()
            s.word = mx.zeros((words + 3, DIM))  # 0 for nothing there, then every piece, then the start and the end
            s.place = mx.zeros((LONG, DIM))
            s.first, s.blocks = nn.LayerNorm(DIM), [Block() for _ in range(LAYERS)]
            s.out = nn.Linear(DIM, SPACE)

        def __call__(s, ids):
            return s.out(feel(s, ids))

    return Small


def start(phrases):
    """The open model's own weights under our names, and the pieces worth keeping: common ones, and any these phrases use."""
    import mlx.core as mx
    START.mkdir(parents=True, exist_ok=True)
    for f in ("vocab.txt", "model.safetensors"):
        if not (START / f).exists():
            urllib.request.urlretrieve(f"{FROM}/{f}", START / f)
    vocab = (START / "vocab.txt").read_text().split("\n")
    name = {}
    for i, t in enumerate(vocab):
        k = "0" + t[2:] if t.startswith("##") else t
        if re.fullmatch(r"0?[a-z]+|0?\d", k):
            name.setdefault(k, i)
    every = {k: i for i, k in enumerate(name)}
    back = list(name)
    used = {back[r] for p in phrases for r in pieces(p, every)}
    words = [k for k, i in name.items() if i < 9000 or k in used or len(k.lstrip("0")) == 1]
    w = mx.load(str(START / "model.safetensors"))
    g = lambda k: next(w[x] for x in (k, "bert." + k) if x in w)
    e = g("embeddings.word_embeddings.weight")
    pick = lambda rows: e[mx.array(rows)]
    out = [("word", mx.concatenate([mx.zeros((1, DIM)), pick([name[k] for k in words]), pick([vocab.index("[CLS]"), vocab.index("[SEP]")])])),
           ("place", g("embeddings.position_embeddings.weight")[:LONG] + g("embeddings.token_type_embeddings.weight")[0]),
           ("first.weight", g("embeddings.LayerNorm.weight")), ("first.bias", g("embeddings.LayerNorm.bias"))]
    for n in range(LAYERS):
        at = f"encoder.layer.{n}."
        for x in ("weight", "bias"):
            out.append((f"blocks.{n}.qkv.{x}", mx.concatenate([g(f"{at}attention.self.{k}.{x}") for k in ("query", "key", "value")])))
            for a, b in (("o", "attention.output.dense"), ("n1", "attention.output.LayerNorm"), ("a", "intermediate.dense"), ("b", "output.dense"), ("n2", "output.LayerNorm")):
                out.append((f"blocks.{n}.{a}.{x}", g(f"{at}{b}.{x}")))
    return words, out


def feel(model, ids):
    """What the model makes of a phrase, before the last layer."""
    import mlx.core as mx
    real, x = ids > 0, model.first(rough(model.word[ids]) + model.place[: ids.shape[1]])
    for b in model.blocks:
        x = b(x, mx.where(real[:, None, None, :], 0.0, -1e9))
    return (x * real[..., None]).sum(1) / real.sum(1)[:, None]


def rows_of(tokens, words):
    """Phrases as an array the model takes, with the start and end marks."""
    long = max(map(len, tokens)) + 2
    ids = np.zeros((len(tokens), long), np.int32)
    for i, t in enumerate(tokens):
        ids[i, : len(t) + 2] = [words + 1, *t, words + 2]
    return ids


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


def train(minutes=13, size=512, seed=1):
    import mlx.core as mx
    import mlx.nn as nn
    import mlx.optimizers as optim
    from mlx.utils import tree_flatten
    os.nice(15)
    mx.set_cache_limit(256 << 20)
    rng = np.random.default_rng(seed)
    _, _, v, B = basis()
    T = np.memmap(WORK / "phrases.f16", np.float16, "r").reshape(-1, 1152)
    phrases = [split(p) for p in read_json(WORK / "phrases.json")[:len(T)]]
    Y = np.concatenate([T[i:i + 4096].astype(np.float32) @ B.T for i in range(0, len(T), 4096)])
    P = (v @ B.T).astype(np.float32)
    words, weights = start(phrases)
    row = {w: i + 1 for i, w in enumerate(words)}
    tokens = [pieces(p, row) for p in phrases]
    ok = rng.permutation([i for i, t in enumerate(tokens) if t])
    test, ok = ok[:2000], ok[2000:]
    model = model_class()(len(words))
    model.load_weights(weights, strict=False)
    # The last layer starts from the best straight line, so the rest has less to unlearn.
    model.eval()
    some = ok[:20000]
    H = np.concatenate([np.array(feel(model, mx.array(rows_of([tokens[i] for i in some[a:a + 500]], len(words))))) for a in range(0, len(some), 500)])
    H1 = np.c_[H, np.ones(len(H))].astype(np.float64)
    W = np.linalg.solve(H1.T @ H1 + 1.0 * np.eye(H1.shape[1]), H1.T @ Y[some])
    model.out.weight, model.out.bias = mx.array(W[:-1].T.astype(np.float32)), mx.array(W[-1].astype(np.float32))
    model.train()
    print(f"{len(words)} pieces, {len(ok)} phrases", flush=True)
    most, begun = minutes * 60, time.time()
    opt = optim.AdamW(4e-4, weight_decay=0.01)

    def loss(m, ids, y, pics):
        e, t = (m(ids) - y) @ pics.T, y @ pics.T
        # A likeness that matters is a high one, so being wrong there costs more.
        return (mx.square(e / 0.034) * (1 + 4 * mx.sigmoid((t - 0.08) / 0.012))).mean()

    state = [model.state, opt.state, mx.random.state]

    def once(*a):
        l, g = nn.value_and_grad(model, loss)(model, *a)
        opt.update(model, optim.clip_grad_norm(g, 1.0)[0])
        return l

    def check():
        model.eval()
        out = np.concatenate([np.array(model(mx.array(rows_of([tokens[i] for i in test[a:a + 500]], len(words))))) for a in range(0, len(test), 500)])
        model.train()
        a, b = out @ P.T, Y[test] @ P.T
        r = np.mean([np.corrcoef(x, y)[0, 1] for x, y in zip(a, b)])
        top = np.mean([len(set(np.argsort(-x)[:12]) & set(np.argsort(-y)[:12])) / 12 for x, y in zip(a, b)])
        return f"likeness {r:.3f}  same top 12 {top:.2f}"

    def save():
        mx.save_safetensors(str(WORK / "small.safetensors"), dict(tree_flatten(model.parameters())))
        np.save(WORK / "basis.npy", B)
        write_json(WORK / "words.json", words)

    opt.init(model.trainable_parameters())
    step = mx.compile(once, inputs=state, outputs=state)
    k, run, said, order = 0, [], begun, iter(())
    print(f"0 {check()}", flush=True)
    # It learns fast at first and slower towards the end, however many steps fit in the time.
    while (done := (time.time() - begun) / most) < 1:
        opt.learning_rate = mx.array(4e-4 * min(1, (k + 1) / 300) * (0.02 + 0.98 * 0.5 * (1 + np.cos(np.pi * done))))
        pick = list(itertools.islice(order, size))
        if len(pick) < size:
            order = iter(rng.permutation(ok))
            pick = list(itertools.islice(order, size))
        ts = []
        for i in pick:
            t = tokens[i]
            if rng.random() < 0.12:
                ws = list(phrases[i])
                j = int(rng.integers(len(ws)))
                if len(ws[j]) > 3:
                    ws[j] = slip(ws[j], rng)
                    t = pieces(ws, row) or t
            ts.append(t)
        ids = rows_of(ts, len(words))
        ids = np.pad(ids, ((0, 0), (0, -ids.shape[1] % 4)))  # a few shapes, not one for every length
        l = step(mx.array(ids), mx.array(Y[pick]), mx.array(P[rng.choice(len(P), 768)]))
        mx.eval(state, l)
        run.append(float(l))
        k += 1
        if time.time() - said > 60:
            print(f"{k} loss {np.mean(run):.3f}  {check()}  {time.time() - begun:.0f}s", flush=True)
            run, said = [], time.time()
            save()
    save()
    print(f"{k} {check()}", flush=True)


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
    put("place", m["place"])
    put("first.w", m["first.weight"])
    put("first.b", m["first.bias"])
    for n in range(LAYERS):
        for x in ("n1", "n2"):
            put(f"{n}.{x}.w", m[f"blocks.{n}.{x}.weight"])
            put(f"{n}.{x}.b", m[f"blocks.{n}.{x}.bias"])
        for x in ("qkv", "o", "a", "b"):
            put(f"{n}.{x}", m[f"blocks.{n}.{x}.weight"], bits)
            put(f"{n}.{x}.b", m[f"blocks.{n}.{x}.bias"])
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
    write_json(OUT / "search.json", {"shape": dict(dim=DIM, heads=HEADS, layers=LAYERS, long=LONG, letters=0, space=space, parts=parts), "scale": s,
                                     "items": items, "rows": row.tolist(), "times": [None if t is None else round(t, 1) for t in at], "usual": [round(float(x), 5) for x in usual]})
    print(f"{len(words)} words, {len(ids)} looks at {len(items)} pictures, {sum(f.stat().st_size for f in OUT.iterdir()) / 1e6:.1f} MB")


if __name__ == "__main__":
    a = sys.argv[1:]
    {"teach": lambda: teach(*a[1:2], most=int(a[2]) if len(a) > 2 else 0), "train": lambda: train(float(a[1]) if len(a) > 1 else 13), "pack": lambda: pack(*map(int, a[1:]))}[a[0]]()
