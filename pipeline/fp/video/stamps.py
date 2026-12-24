"""Step 5. The date a camcorder burned into the picture.

`--read` turns the text in each still's lower left into month, day, year and time. Eight neighboring stills are also
averaged, which washes the picture out and leaves the stamp, and read again with more weight. Look-alike characters
(O for 0, a Cyrillic C) are mapped, and each part is settled by the readings around it. Impossible dates are dropped.
Without it, each scene takes a vote: stamps.json {scene: {date, time, agree, samples, raw}}. Then ../stamps.json says,
per titled tape, whether the stamps sit inside the spreadsheet's dates.
Usage: python -m fp.video.stamps [--read [--redo]]
"""
import re, shutil, sys, tempfile
from collections import Counter
from datetime import date, timedelta
from pathlib import Path

import cv2
import numpy as np

from fp import vision

from .common import VIDEO, family, log, read_json, ready_videos, short, write_json
from .frames import STAMP

MONTHS = "JAN FEB MAR APR MAY JUN JUL AUG SEP OCT NOV DEC".split()
YEARS = range(1985, 2010)
DIGIT = str.maketrans("OQDCUoIil|!ZzSsBGbTAgqez&", "0000001111122558667499028")
LETTER = str.maketrans("0158642", "OISBGAZ")
LATIN = str.maketrans("АВСЕНКМОРТХУПасеорхуп", "ABCEHKMOPTXYOaceopxyo")  # look-alikes the reader sometimes answers in
D = r"[0-9OQDCUoIil|!ZzSsBGbTAgqez&]"


def month(s):
    s = s.upper().translate(LETTER)
    # letters this font confuses cost less than the rest
    near = {"GC", "GE", "UV", "OC", "OD", "OU", "OP", "OB", "VY", "NH", "NW", "EF", "PF", "CE", "TI", "GB", "OL", "AR", "UL"}
    def d(m):
        return sum(0 if x == y else 0.4 if x + y in near or y + x in near else 1 for x, y in zip(s, m))
    if len(s) != 3:
        return None
    best = sorted(MONTHS, key=d)
    return MONTHS.index(best[0]) + 1 if d(best[0]) <= 1 and d(best[1]) > d(best[0]) else None


def lines(boxes):
    """Words on the same row joined, left to right."""
    rows = []
    for text, conf, (x, y, w, h) in sorted(boxes, key=lambda b: b[2][1] + b[2][3] / 2):
        c = y + h / 2
        if rows and abs(rows[-1][0] - c) < 0.6 * max(h, rows[-1][1]):
            rows[-1][2].append((x, text))
        else:
            rows.append([c, h, [(x, text)]])
    return [" ".join(t for _, t in sorted(r[2])).translate(LATIN) for r in rows]


def year(s):
    y = s.translate(DIGIT)
    if not y.isdigit():
        return None
    if y[0] == "1" or y[1] == "9":
        y = "19" + y[2:]
    return int(y) if int(y) in YEARS else None


def parse(boxes):
    """(month, day, year, time) from one still, each None when it can't be read."""
    m = d = y = tm = None
    for s in lines(boxes):
        t = re.search(r"(?:\b([AP])[MNH]\s*)?\b([0-9OIl]{1,2})\s*[:;.]\s*([0-9OIlSB]{2})(?:\s*[:;.]\s*[0-9OIlSB]{2})?\s*(?:([AP])[MNH]\b)?", s)
        if t and tm is None and (t[1] or t[4]):
            h, mi = t[2].translate(DIGIT), t[3].translate(DIGIT)
            if h.isdigit() and mi.isdigit() and 1 <= int(h) <= 12 and int(mi) < 60:
                tm = f"{int(h) % 12 + (12 if (t[1] or t[4]) == 'P' else 0):02d}:{int(mi):02d}"
                continue
        x = re.sub(r"[.,'`\"_*\-–=:~]", " ", s)
        g = re.search(rf"(?:^|\s)([A-Z0-9a-z]{{3}})\s*({D}{{1,2}})?\s*((?:1|I|l|i|\||2)\s?{D}{{3}})", x) or re.search(rf"(?:^|\s)([A-Z0-9a-z]{{3}})\s+({D}{{1,2}})(?:\s|$)()", x)
        if g and month(g[1]):
            m = m or month(g[1])
            if g[3]:
                y = y or year(g[3].replace(" ", ""))
            if g[2]:
                q = g[2].translate(DIGIT)
                d = d or (int(q) if q.isdigit() and 1 <= int(q) <= 31 else None)
        elif y is None:
            g = re.search(rf"(?:^|\s)({D}{{1,2}})?\s*((?:19|I9|l9|20){D}{{2}})(?:\s|$)", x)
            if g:
                y = year(g[2])
                q = (g[1] or "").translate(DIGIT)
                if y and q.isdigit() and 1 <= int(q) <= 31:
                    d = d or int(q)
    return m, d, y, tm


def stacks(v, spans):
    """Stamps stay put while the picture moves, so averaging eight stills of one scene leaves the stamp standing alone."""
    files = sorted((VIDEO / v / "frames").glob("*.jpg"))
    T = [int(f.stem) / 1000 for f in files]
    tmp = Path(tempfile.mkdtemp(prefix="stacks-", dir=VIDEO / v))
    x, y, w, h = STAMP
    try:
        jobs = {}
        for a, b in spans:
            k = [f for f, t in zip(files, T) if a <= t < b]
            for i in range(0, max(1, len(k) - 2), 6):
                part = k[i:i + 8]
                if len(part) < 3:
                    continue
                im = np.mean([cv2.imread(str(f), cv2.IMREAD_GRAYSCALE)[y:y + h, x:x + w].astype(np.float32) for f in part], axis=0)
                flat = im - cv2.GaussianBlur(im, (0, 0), 12)  # what's left of the scene is soft, the letters aren't
                im = np.clip(128 + flat * 2.2, 0, 255).astype(np.uint8)
                out_ = tmp / f"{part[len(part) // 2].stem}.png"
                cv2.imwrite(str(out_), cv2.resize(im, None, fx=3, fy=3, interpolation=cv2.INTER_CUBIC))
                jobs[str(out_)] = int(part[len(part) // 2].stem) / 1000
        rows = []
        for r in vision.run(list(jobs), ["ocr"], jobs=4, extra=["--no-correction"]) if jobs else []:
            rows.append((jobs[r["path"]], [[o["text"], round(o["conf"], 2), o["box"]] for o in r.get("ocr", [])]))
        return rows
    finally:
        shutil.rmtree(tmp, ignore_errors=True)


def read(v, p):
    raw, lk = VIDEO / v / "stamps_raw.json", VIDEO / v / "look.json"
    if raw.exists() and raw.stat().st_mtime > lk.stat().st_mtime and "--redo" not in sys.argv:
        return
    look = read_json(VIDEO / v / "look.json", {})
    hits = sum(any(re.search(r"\d", t[0]) for t in r.get("stamp", [])) for r in look.values())
    rows = []
    src = [(int(k) / 1000, r.get("stamp", []), 1) for k, r in look.items()]
    if hits > 0.05 * len(look) and (VIDEO / v / "frames").exists():
        spans = [(g[0], g[1]) for g in read_json(VIDEO / v / "frames.json")["segments"]]
        c = read_json(VIDEO / v / "scenes.json", {}).get("cuts", [])
        cut = sorted({x for s in spans for x in s} | set(c))
        spans = [(a, b) for a, b in zip(cut, cut[1:]) if any(s <= a and b <= e for s, e in spans)]
        src += [(t, b, 3) for t, b in stacks(v, spans)]
    for t, boxes, weight in src:
        if not boxes:
            continue
        m, d, y, tm = parse(boxes)
        if m or y or tm:
            whole = date_or_none(y, m, d)
            rows.append(dict(t=t, m=m, d=d, y=y, time=tm, weight=weight, date=whole and whole.isoformat(), raw=lines(boxes)))
    rows.sort(key=lambda r: r["t"])
    # settle each reading by the weight of the readings within 25 seconds, part by part
    for r in rows:
        r["read"] = r["date"]
    out_rows = []
    for r in rows:
        near = [q for q in rows if abs(q["t"] - r["t"]) <= 25]
        part = {}
        for k in "mdy":
            c = Counter()
            for q in near:
                if q[k]:
                    c[q[k]] += q["weight"] * (2 if q is r else 1)
            part[k] = c.most_common(1)[0][0] if c else None
        whole = date_or_none(part["y"], part["m"], part["d"])
        out_rows.append(r | dict(date=whole.isoformat() if whole and any(q["date"] for q in near) else None))
    write_json(VIDEO / v / "stamps_raw.json", out_rows)
    got = [r for r in out_rows if r["date"]]
    if len(got) > 3:
        log(f"{short(p):18} {len(got)} readings dated from {len(look)} stills, {sum(r['read'] == r['date'] for r in got)} read whole, "
            f"{dict(Counter(r['date'] for r in got).most_common(12))}")


def date_or_none(y, m, d):
    try:
        return date(y, m, d)
    except (TypeError, ValueError):
        return None


MIXED = {"89", "80", "90", "68", "60", "56", "38", "17", "35", "23", "49", "27", "58"}  # digits this font confuses


def alike(a, b):
    """1 for the same date, less for each digit the reader could have mixed up, 0 otherwise."""
    odd = [x + y for x, y in zip(a, b) if x != y]
    if any(o not in MIXED and o[::-1] not in MIXED for o in odd):
        return 0.0
    return (1, 0.7, 0.45)[len(odd)] if len(odd) < 3 else 0.0


def settle(votes):
    """One date per scene for the whole tape at once. Stamps move forward along a tape, so a run of scenes that jumps
    ahead and comes back costs more than reading an 8 where the reader saw a 9, and a tie goes to the date next door."""
    days = sorted({d for c in votes for d in c})
    n = len(days)
    score = np.array([[sum(w * alike(d, e) for e, w in c.items()) / sum(c.values()) for d in days] for c in votes])
    step = np.array([[-1.5 if j < i else -0.3 if (date.fromisoformat(days[j]) - date.fromisoformat(days[i])).days > 200 else -0.1 if j != i else 0.0 for j in range(n)] for i in range(n)])
    best, back = score[0].copy(), []
    for row in score[1:]:
        m = best[:, None] + step
        back.append(m.argmax(0))
        best = m.max(0) + row
    path = [int(best.argmax())]
    for k in reversed(back):
        path.append(int(k[path[-1]]))
    return [days[i] for i in reversed(path)]


def vote(v, p):
    rows = read_json(VIDEO / v / "stamps_raw.json", [])
    look = read_json(VIDEO / v / "look.json", {})
    ids, votes, meta = [], [], []
    for s in read_json(VIDEO / v / "scenes.json", {"scenes": []})["scenes"]:
        if s["repeat_of"]:
            continue
        inside = [r for r in rows if s["start"] <= r["t"] < s["end"] and r["read"]]
        c = Counter()
        for r in inside:
            c[r["read"]] += r["weight"]
        if len(inside) < 2 and sum(c.values()) < 3:  # one lucky reading isn't a stamp
            continue
        ids.append(s["id"])
        votes.append(c)
        meta.append((s, inside, sum(s["start"] <= int(k) / 1000 < s["end"] for k in look)))
    res = {}
    for i, d, c, (s, inside, total) in zip(ids, settle(votes) if votes else [], votes, meta):
        times = [r["time"] for r in rows if s["start"] <= r["t"] < s["end"] and r["time"]]
        top = c.most_common(1)[0][0]
        res[i] = dict(date=d, time=times[0] if times else None, agree=sum(r["weight"] == 1 and r["read"] == d for r in inside),
                      read=sum(r["weight"] == 1 for r in inside), samples=total, others={k: x for k, x in c.most_common() if k != d},
                      raw=[" / ".join(r["raw"]) for r in ([r for r in inside if r["read"] == d] or inside)[:4]])
        if top != d:
            res[i]["was"] = top
    write_json(VIDEO / v / "stamps.json", res)
    return res


def compare(vids):
    from .sheet import tapes
    rows = []
    T = tapes()
    for v, p in vids:
        t = T.get(short(p))
        if not t:
            continue
        st = read_json(VIDEO / v / "stamps.json", {})
        a, b = date.fromisoformat(t["from"]), date.fromisoformat(t["to"])
        ds = [date.fromisoformat(x["date"]) for x in st.values()]
        ok = [a <= d <= b for d in ds]
        near = [a - timedelta(31) <= d <= b + timedelta(31) for d in ds]
        rows.append(dict(video=v, sheet_from=t["from"], sheet_to=t["to"], sheet_note=t["note"], stamped_scenes=len(ds), inside=sum(ok),
                         within_a_month=sum(near), first=min(ds).isoformat() if ds else None, last=max(ds).isoformat() if ds else None,
                         verdict="no stamps" if not ds else "agree" if all(ok) else "mostly agree" if sum(ok) >= 0.7 * len(ok) else "disagree"))
        log(f"{short(p):18} sheet {t['from']} to {t['to']}: {rows[-1]['verdict']}, {len(ds)} stamped scenes, {sum(ok)} inside, {rows[-1]['first']} to {rows[-1]['last']}")
    write_json(VIDEO.parent / "stamps.json", rows)


def main():
    vids = [(v, p) for v, p in ready_videos() if (VIDEO / v / "look.json").exists() and family(p) != "reel"]
    if "--read" in sys.argv:
        for v, p in vids:
            read(v, p)
        return
    n = sum(len(vote(v, p)) for v, p in vids)
    log(f"{n} scenes carry a stamp")
    compare(vids)


if __name__ == "__main__":
    main()
