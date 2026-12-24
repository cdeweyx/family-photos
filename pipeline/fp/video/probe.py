"""Step 1a. Container facts per video. Usage: python -m fp.video.probe"""
import json, os, subprocess

from .common import by_id, family, log, out, pool, read_json, ready, write_json
from fp import paths


def probe(v, p):
    dst = out(v, "probe.json")
    if dst.exists():
        return
    r = subprocess.run(["ffprobe", "-v", "error", "-show_format", "-show_streams", "-of", "json", str(p)],
                       capture_output=True, text=True, check=True)
    o = json.loads(r.stdout)
    vs = next(s for s in o["streams"] if s["codec_type"] == "video")
    au = next((s for s in o["streams"] if s["codec_type"] == "audio"), None)
    num, den = map(int, vs["avg_frame_rate"].split("/"))
    write_json(dst, dict(id=v, path=paths.rel(p), family=family(p), duration=round(float(o["format"]["duration"]), 3),
                         bytes=os.stat(p).st_size, w=vs["width"], h=vs["height"], sar=vs.get("sample_aspect_ratio", "1:1"),
                         fps=round(num / den, 3), field_order=vs.get("field_order"), silent=au is None))


def main():
    items = by_id()
    pool(probe, [(v, p) for v, p in items.items() if ready(p)], label="probe")
    waiting = [paths.rel(p) for p in items.values() if not ready(p)]
    log(f"{len(items) - len(waiting)} ready, {len(waiting)} still in iCloud")


if __name__ == "__main__":
    main()
