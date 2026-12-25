"""The text half of SigLIP2 so400m on the GPU in 8 bits, for working out many phrases ahead of time (`fp.small teach`).

About 450 MB in memory. The rows for words stay on disk, and only the ones a phrase needs are read.
    uv run --with onnx python -m fp.textmodel     builds library/models/siglip2-text/{teacher.safetensors, words.f16, words.json}
"""
import json, re, urllib.request

import numpy as np

from .embed import ONNX
from .siglip import DIM, HEADS, LAYERS, MLP, TEXT, TOKENS

PLAIN = re.compile(r"^[a-z0-9▁'\-.,!?&]+$")


def tower():
    import mlx.core as mx
    import mlx.nn as nn

    class Layer(nn.Module):
        def __init__(s):
            super().__init__()
            s.n1, s.n2 = nn.LayerNorm(DIM, eps=1e-6), nn.LayerNorm(DIM, eps=1e-6)
            s.q, s.k, s.v, s.o = (nn.Linear(DIM, DIM) for _ in range(4))
            s.a, s.b = nn.Linear(DIM, MLP), nn.Linear(MLP, DIM)

        def __call__(s, x):
            h, cut = s.n1(x), lambda y: y.reshape(*y.shape[:2], HEADS, -1).transpose(0, 2, 1, 3)
            a = mx.fast.scaled_dot_product_attention(cut(s.q(h)), cut(s.k(h)), cut(s.v(h)), scale=(DIM // HEADS) ** -0.5)
            x = x + s.o(a.transpose(0, 2, 1, 3).reshape(*x.shape))
            return x + s.b(nn.gelu_approx(s.a(s.n2(x))))

    class Tower(nn.Module):
        def __init__(s):
            super().__init__()
            s.pos, s.layers = mx.zeros((TOKENS, DIM)), [Layer() for _ in range(LAYERS)]
            s.norm, s.head = nn.LayerNorm(DIM, eps=1e-6), nn.Linear(DIM, DIM)

        def __call__(s, x):
            x = x + s.pos
            for layer in s.layers:
                x = layer(x)
            h = s.head(s.norm(x)[:, -1]).astype(mx.float32)
            return h / mx.linalg.norm(h, axis=-1, keepdims=True)

    return Tower()


class Text:
    def __init__(self):
        import mlx.core as mx
        import mlx.nn as nn
        self.mx = mx
        self.words = {t: i + 2 for i, t in enumerate(json.loads((TEXT / "words.json").read_text()))}
        self.rows = np.memmap(TEXT / "words.f16", np.float16, "r").reshape(-1, DIM)
        model = tower()
        nn.quantize(model, 64, 8)
        model.load_weights(str(TEXT / "teacher.safetensors"))
        mx.eval(model.parameters())
        self.model = mx.compile(model)

    def ids(self, text):
        """Joins letters into the longest pieces the model knows, commonest first, then the end mark and zeros up to 64."""
        p = list(re.sub(r"[^a-z0-9'\-.,!?& ]", "", text.strip().lower()).replace(" ", "▁"))
        while len(p) > 1:
            row, i = min((self.words.get(p[i] + p[i + 1], 1 << 30), i) for i in range(len(p) - 1))
            if row == 1 << 30:
                break
            p[i:i + 2] = [p[i] + p[i + 1]]
        out = [self.words[x] for x in p][:TOKENS - 1] + [1]
        return out + [0] * (TOKENS - len(out))

    def __call__(self, texts):
        x = self.rows[np.array([self.ids(t) for t in texts])]
        return np.array(self.model(self.mx.array(x)))


def build():
    import mlx.core as mx
    import mlx.nn as nn
    import onnx
    from mlx.utils import tree_flatten
    from onnx import numpy_helper
    full = TEXT / "fp16.onnx"
    if not full.exists():
        urllib.request.urlretrieve(f"{ONNX}/onnx/text_model_fp16.onnx", full)
    graph = onnx.load(str(full)).graph
    init, w = {i.name: i for i in graph.initializer}, {}
    for n in graph.node:
        for k in n.input:
            if k in init and np.prod(init[k].dims) >= DIM:
                w[n.name + ("#w" if k.endswith("weight") or "MatMul" in k else "#b")] = numpy_helper.to_array(init[k])
    vocab = json.loads((TEXT / "tokenizer.json").read_text())["model"]["vocab"]
    words = sorted((t for t in vocab if PLAIN.match(t)), key=vocab.get)
    w["/text_model/embeddings/token_embedding/Gather#w"][[0, 1] + [vocab[t] for t in words]].tofile(TEXT / "words.f16")
    (TEXT / "words.json").write_text(json.dumps(words, ensure_ascii=False))
    pad = lambda a: np.pad(a, [(0, MLP - n if n == 4304 else 0) for n in a.shape])
    out = {"pos": w["/text_model/embeddings/position_embedding/Gather#w"], "norm.weight": w["/text_model/final_layer_norm/Mul#w"],
           "norm.bias": w["/text_model/final_layer_norm/Add_1#b"], "head.weight": w["/text_model/head/Gemm#w"], "head.bias": w["/text_model/head/Gemm#b"]}
    for n in range(LAYERS):
        at = f"/text_model/encoder/layers.{n}/"
        for a, b in (("n1", "layer_norm1"), ("n2", "layer_norm2")):
            out[f"layers.{n}.{a}.weight"], out[f"layers.{n}.{a}.bias"] = w[f"{at}{b}/Mul#w"], w[f"{at}{b}/Add_1#b"]
        for a, b in (("q", "self_attn/q_proj"), ("k", "self_attn/k_proj"), ("v", "self_attn/v_proj"), ("o", "self_attn/out_proj"), ("a", "mlp/fc1"), ("b", "mlp/fc2")):
            out[f"layers.{n}.{a}.weight"], out[f"layers.{n}.{a}.bias"] = pad(w[f"{at}{b}/MatMul#w"].T), pad(w[f"{at}{b}/Add#b"])
    model = tower()
    model.load_weights([(k, mx.array(v)) for k, v in out.items()])
    nn.quantize(model, 64, 8)
    mx.save_safetensors(str(TEXT / "teacher.safetensors"), dict(tree_flatten(model.parameters())))
    full.unlink()


if __name__ == "__main__":
    build()
