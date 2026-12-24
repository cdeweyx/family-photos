"""Step 9. analysis/videos.json: every video and every scene, from whatever steps have finished so far.

Scene dates, best evidence first: the burned-in stamp ("exact"), a spreadsheet note that names the day or event and the
tape's date range ("month"), the tape's range alone ("month", or "low" when the tape holds dates outside its range),
a neighbor's stamp on the same tape ("medium"). Spans are written the way fp.dates reads them: 2002-06/2002-07.
Usage: python -m fp.video.rollup [--clean]   (--clean also deletes the working stills)
"""
import re, shutil, sys
from datetime import date

import numpy as np

from fp import paths

from .common import VIDEO, by_id, family, log, out, read_json, ready, short, write_json
from .sheet import tapes


def month_span(a, b):
    return a[:7] if a[:7] == b[:7] else f"{a[:7]}/{b[:7]}"


def pretty(d):
    x = date.fromisoformat(d)
    return f"{x.strftime('%B')} {x.day}, {x.year}"


MONTHS = "January February March April May June July August September October November December".split()


def spoken(title):
    """A tape's name the way you'd say it: "Sept/Oct/Dec2002.mp4" is "September, October and December 2002"."""
    title, said = title.replace(".mp4", ""), []
    for part in title.split("/"):
        m = re.fullmatch(r"(\d{4})?\s*([A-Za-z]{3,9})\s*(\d{4})?", part.strip())
        word = m and (next((x for x in MONTHS if x.lower().startswith(m[2].lower()) or m[2].lower() == "sept" and x == "September"), None)
                      or (m[2].lower() if m[2].lower() in ("spring", "summer", "fall", "winter") else None))
        # Anything that isn't a time of year is a name somebody chose, so it stays as they wrote it.
        if not word:
            return title
        said.append(" ".join(x for x in (word, m[1] or m[3]) if x))
    return said[0] if len(said) == 1 else ", ".join(said[:-1]) + " and " + said[-1]


def neighbor(scenes, i, stamps):
    """The same date stamped before and after an unstamped scene, or None."""
    prev = next((stamps[s["id"]]["date"] for s in reversed(scenes[:i]) if s["id"] in stamps), None)
    nxt = next((stamps[s["id"]]["date"] for s in scenes[i + 1:] if s["id"] in stamps), None)
    return prev, nxt


def main():
    T = tapes()
    texts = read_json(VIDEO / "titles.json", {})
    noted = {}
    for n in read_json(VIDEO / "notes.json", {"notes": []})["notes"]:
        for m in n["scenes"]:
            noted.setdefault(m["id"], []).append(dict(note=n["note"], confidence=m["confidence"], evidence=m["evidence"]))
    dated = read_json(VIDEO / "dates.json", {})  # dates settled by looking: {scene: {date, confidence, evidence}}
    twins = read_json(VIDEO / "twins.json", {})
    reps = read_json(VIDEO.parent / "repeats.json", [])
    videos, scenes = [], []
    for v, p in by_id().items():
        pr = read_json(VIDEO / v / "probe.json")
        rel = paths.rel(p)
        if not pr:
            videos.append(dict(id=v, path=rel, family=family(p), status="in iCloud" if not ready(p) else "not read", duration=None, repeats=[]))
            continue
        name, fam = short(p), family(p)
        seg = read_json(VIDEO / v / "repeats.json", {"segments": []})["segments"]
        add = lambda f: round(sum(g["end"] - g["start"] for g in seg if f(g)), 1)
        info = T.get(name)
        twin = twins.get(v) if not info else None
        sc = read_json(VIDEO / v / "scenes.json", {"scenes": []})["scenes"]
        videos.append(dict(
            id=v, path=rel, family=fam, status="done" if sc or seg else "probed", duration=pr["duration"], w=pr["w"], h=pr["h"], sar=pr["sar"], bytes=pr["bytes"],
            fps=pr["fps"], silent=pr["silent"], title=info["title"] if info else None, sheet_from=info and info["from"], sheet_to=info and info["to"],
            unique_seconds=add(lambda g: g["kind"] == "footage" and not g["repeat_of"]), repeat_seconds=add(lambda g: g["kind"] == "footage" and g["repeat_of"]),
            blank_seconds=add(lambda g: g["kind"] != "footage"),
            likely_twin=twin and next((i for i, q in by_id().items() if short(q) == twin["tape"]), None),
            repeats=[dict(video=r["keep"], start=r["start"], end=r["end"], offset=r["offset"], why=r["why"]) for r in reps if r["repeat"] == v],
            repeated_by=sorted({r["repeat"] for r in reps if r["keep"] == v})))
        stamps = read_json(VIDEO / v / "stamps.json", {})
        post = read_json(VIDEO / v / "posters.json", {})
        sp = read_json(VIDEO / v / "speech.json", {})
        sig = np.load(VIDEO / v / "sig.npz") if sc and not pr["silent"] else None
        loud = sig["loud"] if sig is not None else None
        fresh = [s for s in sc if not s["repeat_of"]]
        outside = info and any(not (info["from"] <= x["date"] <= info["to"]) for x in stamps.values())
        for s in sc:
            i = s["id"]
            row = dict(id=i, video=v, start=s["start"], end=s["end"], kind="film" if fam == "reel" else "tape", damaged=s["damaged"], is_repeat_of=s["repeat_of"])
            if s["repeat_of"]:
                scenes.append(row)
                continue
            st, d = stamps.get(i), dated.get(i)
            if d:
                row.update(date=d["date"], date_confidence=d["confidence"], date_evidence=d["evidence"])
            elif st:
                row.update(date=st["date"] + (f"T{st['time']}" if st["time"] else ""), date_confidence="exact",
                           date_evidence=[f"The camcorder's own date, {pretty(st['date'])}, is burned into the picture. It was read whole in {st['read']} of {st['samples']} stills, "
                                          f"and {st['agree']} of those say this date."]
                           + (["Most readings here mistook a digit, so the scenes before and after it on the tape settled it."] if st.get("was") else []))
            else:
                a, b = neighbor(fresh, fresh.index(s), stamps)
                if a and a == b:
                    row.update(date=a, date_confidence="medium", date_evidence=[f"The scenes before and after it on this tape are both stamped {pretty(a)}."])
                elif a and b and a < b:
                    row.update(date=f"{a}/{b}", date_confidence="medium", date_evidence=[f"On the tape it sits between scenes stamped {pretty(a)} and {pretty(b)}."])
                elif info:
                    ev = f"The family spreadsheet says this tape covers {spoken(info['title'])}."
                    row.update(date=month_span(info["from"], info["to"]), date_confidence="low" if outside else "month",
                               date_evidence=[ev] + ([f"({info['note']})"] if info["note"] else []))
                elif twin:
                    x = T[twin["tape"]]
                    row.update(date=month_span(x["from"], x["to"]), date_confidence="month",
                               date_evidence=[f"This looks like a fuller copy of the tape the family spreadsheet calls {spoken(x['title'])}. {twin['evidence']}"])
                else:
                    row.update(date=None, date_confidence="none", date_evidence=["Silent film with no date on it." if fam == "reel" else "No date stamp, and this footage isn't on any tape the family spreadsheet lists."])
            t = texts.get(i, {})
            q = post.get(i, {})
            k = slice(int(s["start"] * 2), max(int(s["end"] * 2), int(s["start"] * 2) + 1))
            row.update(title=t.get("title"), title_source=t.get("source"), description=t.get("description"), junk=bool(t.get("junk")), notes=noted.get(i, []),
                       people=q.get("people"), loudness=round(float(np.median(loud[k])), 1) if loud is not None and len(loud[k]) else None,
                       transcript=f"said/{i}.json" if (paths.LIBRARY / "said" / f"{i}.json").exists() else None, words=sp.get("scenes", {}).get(i, 0),
                       poster_t=q.get("t"), focus=q.get("focus"), quality=t.get("quality", q.get("quality")))
            scenes.append(row)
    write_json(paths.ANALYSIS / "videos.json", dict(videos=videos, scenes=scenes))
    u = [s for s in scenes if not s["is_repeat_of"]]
    log(f"{len(videos)} videos ({sum(x['status'] == 'done' for x in videos)} done), {len(u)} scenes, {len(scenes) - len(u)} repeats, "
        f"{sum(bool(s.get('poster_t') is not None) for s in u)} posters, {sum(bool(s.get('title')) for s in u)} titled")
    h = lambda k: sum(x.get(k) or 0 for x in videos) / 3600
    log(f"hours: {h('unique_seconds'):.2f} unique, {h('repeat_seconds'):.2f} repeat, {h('blank_seconds'):.2f} blank, {h('duration'):.2f} in all")
    if any(s.get("junk") for s in u):
        log(f"camera left running on nothing: {sum(s['end'] - s['start'] for s in u if s.get('junk')) / 3600:.2f} hours of the unique time")
    if "--clean" in sys.argv:
        for d in VIDEO.glob("*/frames"):
            shutil.rmtree(d)


if __name__ == "__main__":
    main()
