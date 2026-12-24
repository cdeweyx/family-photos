"""Step 6. What people say, scene by scene. Whisper large-v3-turbo through MLX, on this Mac only.

Whisper invents lines over silence, wind and music, so a line is dropped when the model itself doubted there was speech,
when it's one of the phrases it falls back on, or when it repeats like a stuck record. Dropped lines are kept aside in
the file, never in the text.

<vid>/speech/<scene>.json  {segments: [{start, end, text, sure}], dropped: [...]}   times in the video, private: never leaves the library
<vid>/speech.json          {scenes: {scene: word count}}
library/said/<scene>.json  [[start, end, text], ...] for the app: kept lines only, no file when nobody speaks
Usage: python -m fp.video.speech [name filter]
"""
import re, subprocess, sys, time

import numpy as np

from fp import paths
from fp.gpu import gpu

from .common import VIDEO, check_disk, family, log, read_json, ready_videos, short, write_json

MODEL = "mlx-community/whisper-large-v3-turbo"
SAID = paths.LIBRARY / "said"
SR = 16000
JUNK = re.compile(r"(thank(s| you)( so much| very much)? for (watching|listening|joining)|subscribe|subtitles? by|captions? by|transcri(bed|ption) by|"
                  r"amara\.org|like and share|see you (in the )?next (time|video|one)|www\.|\.com\b|copyright|all rights reserved|"
                  r"satsang|beadaholique|mooji|otter\.ai|zeoranger)", re.I)
FILLER = re.compile(r"^(thank you|thanks|you|bye|bye bye|okay|ok|oh|yeah|so|hmm|mm|uh|the end|i'm sorry|music|applause|silence|\W*)[.!?, ]*$", re.I)


def norm(s):
    return re.sub(r"[^a-z0-9 ]", "", s.lower()).strip()


def clean(segs, loud):
    keep, drop = [], []
    counts = {}
    for g in segs:
        counts[norm(g["text"])] = counts.get(norm(g["text"]), 0) + 1
    prev = None
    for g in segs:
        x, n = g["text"].strip(), norm(g["text"])
        words = n.split()
        why = None
        k = slice(int(g["start"] * 2), max(int(g["end"] * 2), int(g["start"] * 2) + 1))
        lv = float(loud[k].max()) if len(loud[k]) else -100
        if not re.search(r"[A-Za-z]", x) or "♪" in x or re.fullmatch(r"[\[(*].*[\])*]", x):
            why = "not words"
        elif JUNK.search(x):
            why = "stock phrase"
        elif g["no_speech_prob"] > 0.6 and g["avg_logprob"] < -0.45:
            why = "probably not speech"
        elif g["avg_logprob"] < -1.0:
            why = "too unsure"
        elif g["compression_ratio"] > 2.4 or (len(words) >= 8 and len(set(words)) / len(words) < 0.3):
            why = "stuck record"
        elif lv < -52:
            why = "silence"
        elif FILLER.match(x) and (g["no_speech_prob"] > 0.3 or g["avg_logprob"] < -0.7 or counts[n] >= 4):
            why = "filler"
        elif n == prev and counts[n] >= 3:
            why = "repeat"
        elif counts[n] >= 6 and len(words) > 2:
            why = "repeat"
        row = dict(start=round(g["start"], 2), end=round(g["end"], 2), text=x, sure=round(float(np.exp(g["avg_logprob"])), 2))
        if why:
            drop.append(row | {"why": why})
        else:
            keep.append(row)
        prev = n
    return keep, drop


class Turn:
    """Keep the GPU for a few minutes at a time. This job goes first, and the photo captions get a turn in between."""
    held = None
    since = 0.0

    @classmethod
    def take(cls):
        if cls.held is None:
            cls.held = gpu(wait=0.01)
            cls.held.__enter__()
            cls.since = time.time()

    @classmethod
    def give(cls, force=False):
        if cls.held is not None and (force or time.time() - cls.since > 240):
            cls.held.__exit__(None, None, None)
            cls.held = None
            if not force:
                time.sleep(6)  # long enough for the other job to notice


def transcribe(p, a, b):
    import mlx_whisper
    raw = subprocess.run(["nice", "-n", "10", "ffmpeg", "-nostdin", "-v", "error", "-ss", f"{a:.2f}", "-t", f"{b - a:.2f}", "-i", str(p), "-vn", "-ac", "1", "-ar", str(SR),
                          "-af", "highpass=f=90,dynaudnorm=f=250:g=21:m=12", "-f", "s16le", "-"], capture_output=True, check=True).stdout
    x = np.frombuffer(raw, np.int16).astype(np.float32) / 32768
    if len(x) < SR:
        return []
    Turn.take()
    r = mlx_whisper.transcribe(x, path_or_hf_repo=MODEL, language="en", condition_on_previous_text=False, temperature=(0.0, 0.2, 0.4), no_speech_threshold=0.6)
    return [dict(g, start=g["start"] + a, end=min(g["end"] + a, b)) for g in r["segments"] if g["text"].strip()]


def main():
    pick = next((a for a in sys.argv[1:] if not a.startswith("--")), "")
    vids = [(v, p) for v, p in ready_videos() if family(p) != "reel" and (VIDEO / v / "scenes.json").exists() and pick in str(p)]
    vids.sort(key=lambda j: (family(j[1]) == "numbered", j[1].stat().st_size))
    t0, heard = time.time(), 0.0
    shown = {s["id"] for v, _ in ready_videos() for s in read_json(VIDEO / v / "scenes.json", {"scenes": []})["scenes"] if not s["repeat_of"]}
    for f in SAID.glob("v*.json"):  # scenes that moved to a better copy
        if f.stem not in shown:
            f.unlink()
    for v, p in vids:
        sc = [s for s in read_json(VIDEO / v / "scenes.json")["scenes"] if not s["repeat_of"]]
        if not sc:
            continue
        loud = np.load(VIDEO / v / "sig.npz")["loud"]
        index, words = {}, 0
        # a camera left running in a bag records private talk nobody meant to keep: no transcript, no lines in the app
        junk = {i for i, t in read_json(VIDEO / "titles.json", {}).items() if t.get("junk")}
        for i in junk & {s["id"] for s in sc}:
            (SAID / f"{i}.json").unlink(missing_ok=True)
            (VIDEO / v / "speech" / f"{i}.json").unlink(missing_ok=True)
        sc = [s for s in sc if s["id"] not in junk]
        for s in sc:
            f = VIDEO / v / "speech" / f"{s['id']}.json"
            r = read_json(f)
            if not r or r["span"] != [s["start"], s["end"]] or "--redo" in sys.argv:
                check_disk()
                quiet = float(np.percentile(loud[int(s["start"] * 2):int(s["end"] * 2) + 1], 90)) < -58
                raw = [] if quiet else transcribe(p, s["start"], s["end"])
                r = dict(span=[s["start"], s["end"]], raw=[{k: g[k] for k in ("start", "end", "text", "avg_logprob", "no_speech_prob", "compression_ratio")} for g in raw])
                heard += s["end"] - s["start"]
                Turn.give()
            r["segments"], r["dropped"] = clean(r["raw"], loud)
            write_json(f, r)
            said = SAID / f"{s['id']}.json"
            if r["segments"]:
                write_json(said, [[g["start"], g["end"], g["text"]] for g in r["segments"]])
            else:
                said.unlink(missing_ok=True)
            index[s["id"]] = sum(len(g["text"].split()) for g in r["segments"])
            words += index[s["id"]]
        live = {s["id"] for s in sc}
        for f in (VIDEO / v / "speech").glob("*.json"):
            if f.stem not in live:
                f.unlink()
        write_json(VIDEO / v / "speech.json", dict(model=MODEL, scenes=index))
        log(f"{short(p):18} {len(sc)} scenes, {words} words ({heard / max(time.time() - t0, 1):.0f}x real time so far)")


if __name__ == "__main__":
    try:
        main()
    finally:
        Turn.give(force=True)
