"""SigLIP2 so400m (patch 16, 384 px): the image tower in MLX, the text tower in ONNX.

Image and text vectors share one 1152-number space, unit length. A dot product is the likeness.
Weights live in library/models: siglip2-vision/ (MLX) and siglip2-text/ (ONNX plus tokenizer.json).
"""
import json
from pathlib import Path

import numpy as np
from PIL import Image

from .paths import LIBRARY

MODELS = LIBRARY / "models"
VISION, TEXT = MODELS / "siglip2-vision", MODELS / "siglip2-text"
EDGE, PATCH, DIM, HEADS, LAYERS, TOKENS = 384, 16, 1152, 16, 27, 64
MLP = 4352  # 4304 in the published model, padded with zeros so the weights quantize in groups of 64


def vision_class():
    import mlx.core as mx
    import mlx.nn as nn

    class Attention(nn.Module):
        def __init__(self):
            super().__init__()
            self.q_proj, self.k_proj = nn.Linear(DIM, DIM), nn.Linear(DIM, DIM)
            self.v_proj, self.out_proj = nn.Linear(DIM, DIM), nn.Linear(DIM, DIM)

        def __call__(self, q, kv=None):
            kv = q if kv is None else kv
            split = lambda x: x.reshape(*x.shape[:2], HEADS, -1).transpose(0, 2, 1, 3)
            a = mx.fast.scaled_dot_product_attention(split(self.q_proj(q)), split(self.k_proj(kv)),
                                                     split(self.v_proj(kv)), scale=(DIM // HEADS) ** -0.5)
            return self.out_proj(a.transpose(0, 2, 1, 3).reshape(*q.shape))

    class MLPBlock(nn.Module):
        def __init__(self):
            super().__init__()
            self.fc1, self.fc2 = nn.Linear(DIM, MLP), nn.Linear(MLP, DIM)

        def __call__(self, x):
            return self.fc2(nn.gelu_approx(self.fc1(x)))

    class Layer(nn.Module):
        def __init__(self):
            super().__init__()
            self.layer_norm1, self.layer_norm2 = nn.LayerNorm(DIM, eps=1e-6), nn.LayerNorm(DIM, eps=1e-6)
            self.self_attn, self.mlp = Attention(), MLPBlock()

        def __call__(self, x):
            x = x + self.self_attn(self.layer_norm1(x))
            return x + self.mlp(self.layer_norm2(x))

    class Vision(nn.Module):
        def __init__(self):
            super().__init__()
            self.patch = nn.Conv2d(3, DIM, PATCH, PATCH)
            self.position = mx.zeros(((EDGE // PATCH) ** 2, DIM))
            self.layers = [Layer() for _ in range(LAYERS)]
            self.post_layernorm = nn.LayerNorm(DIM, eps=1e-6)
            self.probe = mx.zeros((1, 1, DIM))
            self.pool, self.pool_norm, self.pool_mlp = Attention(), nn.LayerNorm(DIM, eps=1e-6), MLPBlock()

        def __call__(self, x):
            x = self.patch(x)
            x = x.reshape(x.shape[0], -1, DIM) + self.position
            for layer in self.layers:
                x = layer(x)
            x = self.post_layernorm(x)
            h = self.pool(mx.broadcast_to(self.probe, (x.shape[0], 1, DIM)), x)
            h = (h + self.pool_mlp(self.pool_norm(h)))[:, 0].astype(mx.float32)
            return h / mx.linalg.norm(h, axis=-1, keepdims=True)

    return Vision


def rename(weights: dict) -> dict:
    """The published names to ours, with the pooling head's packed attention split in three."""
    import mlx.core as mx
    out = {}
    for k, v in weights.items():
        if not k.startswith("vision_model."):
            continue
        while k.startswith("vision_model."):
            k = k.removeprefix("vision_model.")
        for a, b in (("embeddings.patch_embedding", "patch"), ("embeddings.position_embedding.weight", "position"),
                     ("encoder.layers", "layers"), ("head.probe", "probe"), ("head.attention", "pool"),
                     ("head.layernorm", "pool_norm"), ("head.mlp", "pool_mlp")):
            k = k.replace(a, b)
        if k == "patch.weight" and v.shape[1] == 3:
            v = v.transpose(0, 2, 3, 1)
        k = k.replace("in_proj_", "in_proj.")
        if k.startswith("pool.in_proj."):
            for name, part in zip(("q_proj", "k_proj", "v_proj"), mx.split(v, 3, axis=0)):
                out[f"pool.{name}.{k.removeprefix('pool.in_proj.')}"] = part
            continue
        if "mlp.fc" in k:
            pad = [(0, MLP - n if n == 4304 else 0) for n in v.shape]
            v = mx.pad(v, pad) if any(p[1] for p in pad) else v
        out[k] = v
    return out


def quantize(source: Path, bits: int, group=64):
    """Build siglip2-vision/ from a full checkpoint. Run once."""
    import mlx.core as mx
    import mlx.nn as nn
    from mlx.utils import tree_flatten
    model = vision_class()()
    model.load_weights(list(rename(mx.load(str(source))).items()))
    if bits < 16:
        nn.quantize(model, group_size=group, bits=bits)
    VISION.mkdir(parents=True, exist_ok=True)
    tmp = VISION / "tmp.safetensors"
    mx.save_safetensors(str(tmp), dict(tree_flatten(model.parameters())))
    tmp.replace(VISION / "model.safetensors")
    (VISION / "config.json").write_text(json.dumps({"bits": bits, "group": group, "edge": EDGE}))


def pixels(path) -> np.ndarray:
    with Image.open(path) as im:
        im = im.convert("RGB").resize((EDGE, EDGE), Image.BILINEAR)
    return np.asarray(im, np.float32) / 127.5 - 1


class ImageEmbedder:
    def __init__(self):
        import mlx.core as mx
        import mlx.nn as nn
        self.mx = mx
        c = json.loads((VISION / "config.json").read_text())
        self.model = vision_class()()
        if c["bits"] < 16:
            nn.quantize(self.model, group_size=c["group"], bits=c["bits"])
        self.model.load_weights(str(VISION / "model.safetensors"))
        self.model.eval()
        mx.eval(self.model.parameters())

    def __call__(self, batch: np.ndarray) -> np.ndarray:
        return np.array(self.model(self.mx.array(batch).astype(self.mx.float16)))


class TextEmbedder:
    def __init__(self, threads=4, file="model_int8.onnx"):
        import onnxruntime as ort
        from tokenizers import Tokenizer
        o = ort.SessionOptions()
        o.intra_op_num_threads = threads
        self.session = ort.InferenceSession(str(TEXT / file), o, providers=["CPUExecutionProvider"])
        self.tokenizer = Tokenizer.from_file(str(TEXT / "tokenizer.json"))
        self.tokenizer.no_padding()
        self.tokenizer.no_truncation()

    def ids(self, text: str) -> list[int]:
        """Lower case, up to 63 tokens, then the end mark (1), then zeros up to 64."""
        t = [i for i in self.tokenizer.encode(text.strip().lower(), add_special_tokens=False).ids][:TOKENS - 1] + [1]
        return t + [0] * (TOKENS - len(t))

    def __call__(self, texts) -> np.ndarray:
        rows = []
        for i in range(0, len(texts), 32):
            ids = np.array([self.ids(t) for t in texts[i:i + 32]], np.int64)
            rows.append(self.session.run(["pooler_output"], {"input_ids": ids})[0])
        v = np.concatenate(rows).astype(np.float32)
        return v / np.linalg.norm(v, axis=1, keepdims=True)
