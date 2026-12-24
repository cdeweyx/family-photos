# Typed search, offline, in Node

Pictures are embedded by SigLIP2 so400m (`fp/embed.py`). A typed query goes through the same model's text half, and the dot product of the two is the likeness. No network, no Python.

**In `library/models/siglip2-text/`:** `model_int8.onnx` (711 MB), `tokenizer.json`, `tokenizer_config.json`, `test.json` (3 phrases with their token ids and expected vectors). `python -m fp.embed --get-models` fetches them again.

**In `library/analysis/clip/`:** `ids.json` and `vectors.npy`, one row per picture in the same order, 1152 numbers each, float16, unit length. `fp.embed` adds rows, so read both files together.

**Packages:** `onnxruntime-node` and `@huggingface/tokenizers` (tested with 1.31.1 and 0.3.0 on Node 24).

```js
import { readFileSync } from "node:fs";
import * as ort from "onnxruntime-node";
import { Tokenizer } from "@huggingface/tokenizers";

export async function loadTextModel(dir) {
  const read = (f) => JSON.parse(readFileSync(`${dir}/${f}`, "utf8"));
  const tokenizer = new Tokenizer(read("tokenizer.json"), read("tokenizer_config.json"));
  const session = await ort.InferenceSession.create(`${dir}/model_int8.onnx`, { intraOpNumThreads: 4 });
  return async (text) => {
    // Lower case, the tokenizer's own padding dropped, up to 63 tokens, the end mark (1), then zeros up to 64.
    const ids = tokenizer.encode(text.trim().toLowerCase(), { add_special_tokens: false }).ids.filter((i) => i !== 0).slice(0, 63);
    ids.push(1);
    while (ids.length < 64) ids.push(0);
    const input = new ort.Tensor("int64", BigInt64Array.from(ids, BigInt), [1, 64]);
    const { pooler_output } = await session.run({ input_ids: input }, ["pooler_output"]);
    const v = Float32Array.from(pooler_output.data);
    const n = Math.hypot(...v);
    return v.map((x) => x / n);
  };
}
```

**Check it:** for each row of `test.json`, the dot product of your vector with `vector` should be over 0.999. Node gave 0.9995 for all three. First five numbers:

| Phrase | Token ids start | Vector starts |
|---|---|---|
| kids on a beach | 29894 611 476 8318 1 | -0.0151 0.0084 0.0275 0.0056 -0.0123 |
| a birthday cake with candles | 235250 10043 11514 675 37073 1 | 0.0283 0.0206 0.0172 0.0264 -0.0203 |
| snow in the woods | 35514 575 573 24350 1 | -0.0268 -0.0070 0.0179 0.0248 0.0005 |

**Reading `vectors.npy`:** skip the header (10 bytes plus the little-endian uint16 at byte 8), then float16 values. Node 24 reads them with `Float16Array`.

**Cost:** the model takes about 1.4 GB of memory and a few seconds to load, so load it on the first search and keep it. A query takes well under a second.

**Scores are small.** Here, a query the archive really holds tops out around 0.13 to 0.16, a loose match is 0.08 to 0.10, and something that isn't there at all (a submarine, a grandfather clock) still reaches 0.07. Rank by score, drop anything under about 0.08, and say "closest matches" when the best one is under 0.10.
