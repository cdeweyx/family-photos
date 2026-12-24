# fpvision

Apple's Vision framework over many images at once. One Swift file, no packages. Runs offline.

`fp/vision.py` compiles it on first use into `pipeline/.build/fpvision` and again whenever `main.swift` changes. By hand: `swiftc -O vision/main.swift -o .build/fpvision`.

## From Python (the usual way)

```python
from fp.vision import run, analyze

# A stream of dicts, in finishing order (match on row["path"]).
for row in run(paths, modes=["ocr"], jobs=4, extra=["--no-correction"]):
    ...

# With a crop, in pixels from the top left. Boxes come back relative to the crop.
run([(path, (0, 380, 300, 100))], modes=["ocr"], extra=["--no-correction"])

# Write analysis/vision/<id>.json for any images. Skips modes already there.
analyze({"v0123456789-00412": poster_path})
```

## From a shell

```
printf '%s\n' a.jpg b.jpg | .build/fpvision --ocr --faces --jobs 4
printf 'a.jpg\t0,380,300,100\n' | .build/fpvision --ocr --no-correction
```

One path per line on stdin, with an optional tab and `x,y,w,h`. One JSON object per line on stdout, flushed as each finishes, so order isn't kept. A bad image gives `{"path", "error"}` and the run carries on.

| Flag | Adds |
|---|---|
| `--ocr` | `ocr`: list of `{text, conf, box}`. Accurate mode. |
| `--no-correction` | Turns off language correction. Use it for date stamps, numbers and signs. |
| `--fast` | The fast text reader: quicker, much weaker. |
| `--min-text-height F` | Ignores text shorter than this share of the image height. |
| `--faces` | `faces`: list of `{box, conf, roll, yaw, pitch, quality, landmarks, landmarks_conf}`. Angles in degrees. `quality` is capture quality, 0 to 1. |
| `--no-landmarks` | Skips landmarks (smaller output, a little quicker). |
| `--classify` | `labels`: list of `[name, conf]` at or over 0.15 (`--min-label F`). |
| `--aesthetics` | `aesthetics`: `{score, utility}`. Score runs -1 to 1. Utility means receipts, screenshots and the like. |
| `--saliency` | `saliency`: list of `{box, conf}`, best first. Where the eye goes, for cropping. |
| `--print` | `print`: Apple's 768-number feature print. |
| `--jobs N` | Images at a time, 4 unless set. |

- **Boxes and points** are 0 to 1 with the origin at the top left: `[x, y, w, h]` and `[x, y]`. (Vision itself counts from the bottom left; the tool flips it.)
- **EXIF rotation is ignored.** Give it upright images, such as `media/m`.
- `w` and `h` are the size of the image, or of the crop.
