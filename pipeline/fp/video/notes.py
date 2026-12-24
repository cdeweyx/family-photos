"""Step 8. Titles, descriptions and the spreadsheet's scene notes.

A person (or Claude, looking at contact sheets on this Mac) writes plain text files in <library>/analysis/video/authored/,
one scene per line, so nothing about the family sits in the repo:

  *.txt    video start | title | description [| sheet or junk]     "sheet" when the title is the spreadsheet's own wording,
                                                                "junk" for a camera left running on nothing
  *.notes  video | words from the note | starts, comma separated, or none | sure, likely or maybe | evidence
           (a start on another tape is written "05000 641")
  *.twins  numbered video | titled video | evidence       same footage, for when the titled file isn't here to compare
  *.posters  video start | second | why                         read by the posters step
  *.splits  video start | second | why                          read by the scenes step, which cuts that scene in two there.
           The first half keeps its id, the second gets its own and needs its own title
  *.dates  video start | date | exact, medium, month or low | evidence

This step checks every line against the scenes and the spreadsheet, then writes titles.json, notes.json and dates.json.
A line that points at nothing is reported, never guessed at. If a better copy of a tape turns up later, lines written for
the old copy follow the footage to the new one.
Usage: python -m fp.video.notes            check and merge
       python -m fp.video.notes --context NAME [words]    each scene with its stamp and the first words said in it
"""
import sys

from .common import VIDEO, by_id, family, log, read_json, short, write_json
from .sheet import tapes

DIR = VIDEO / "authored"


MOVED = []  # (name, start, end, the kept scene it repeats)


def called(p):
    """The name authored lines use for a video: tapes by their last five digits, reels by their last two, titled files whole."""
    return short(p) if family(p) == "titled" else short(p).split("-")[-1]


def index():
    """{(short name, start second): scene row}, kept scenes only."""
    res, names = {}, {}
    for v, p in by_id().items():
        n = called(p)
        names[n] = v
        for s in read_json(VIDEO / v / "scenes.json", {"scenes": []})["scenes"]:
            if not s["repeat_of"]:
                res[n, int(s["id"][-5:])] = s | {"video": v}
            else:
                MOVED.append((n, s["start"], s["end"], s["repeat_of"]))
    return res, names


def rows(pattern):
    for f in sorted(DIR.glob(pattern)):
        for n, line in enumerate(f.read_text().splitlines(), 1):
            if line.strip() and not line.startswith("#"):
                yield f"{f.name}:{n}", [x.strip() for x in line.split("|")]


def scene(ix, ref):
    name, _, start = ref.rpartition(" ")
    if not start.isdigit():
        return None
    # a boundary may have moved a little since the line was written
    near = [(abs(k[1] - int(start)), k) for k in ix if k[0] == name and abs(k[1] - int(start)) <= 4]
    if near:
        return ix[min(near)[1]]
    # the footage now lives on another tape: the repeat that covers most of what follows this start
    over = [(a - int(start) if a > int(start) else 0, kept) for n, a, b, kept in MOVED if n == name and a - 4 <= int(start) + 4 < b]
    return next((s for s in ix.values() if over and s["id"] == min(over)[1]), None)


def context(name, words=60):
    ix, names = index()
    v = names[name]
    st = read_json(VIDEO / v / "stamps.json", {})
    for (n, start), s in sorted(ix.items()):
        if n != name:
            continue
        r = read_json(VIDEO / v / "speech" / f"{s['id']}.json", {"segments": []})
        said = " / ".join(g["text"] for g in r["segments"]).split()
        d = st.get(s["id"])
        # the opening, then an even sample of the rest
        if len(said) > words:
            third = words // 3
            mid, end = len(said) // 2, len(said)
            said = said[:third] + ["…"] + said[mid:mid + third] + ["…"] + said[end - third:]
        print(f"{start} ({s['end'] - s['start']:.0f}s){' ' + d['date'] if d else ''}{' DAMAGED' if s['damaged'] else ''}: {' '.join(said)}")


def main():
    if "--context" in sys.argv:
        i = sys.argv.index("--context")
        return context(sys.argv[i + 1], int(sys.argv[i + 2]) if len(sys.argv) > i + 2 else 60)
    ix, names = index()
    bad = 0
    titles, dates = {}, {}
    for where, r in rows("*.txt"):
        s = scene(ix, r[0])
        if not s or len(r) < 3:
            bad += 1
            log(where, "no such scene" if not s else "needs a title and a description", r[0])
            continue
        n = len(r[1].split())
        if n > 9:
            log(where, f"title is {n} words")
        if s["id"] in titles:
            continue
        titles[s["id"]] = dict(title=r[1], description=r[2], source="spreadsheet" if len(r) > 3 and r[3] == "sheet" else "looking")
        if len(r) > 3 and r[3] == "junk":
            titles[s["id"]].update(junk=True, quality=0.0)
    for where, r in rows("*.dates"):
        s = scene(ix, r[0])
        if not s or len(r) < 4:
            bad += 1
            log(where, "no such scene", r[0])
            continue
        dates[s["id"]] = dict(date=r[1], confidence=r[2], evidence=[r[3]])
    written = {}
    for where, r in rows("*.notes"):
        written[r[0], r[1].lower()] = (where, r)
    notes = []
    for name, t in tapes().items():
        for note in t["notes"]:
            hit = [k for k in written if k[0] == name and k[1] in note.lower()]
            row = dict(video=names.get(name), tape=name, note=note, scenes=[], status="not looked at yet")
            if hit:
                where, r = written.pop(hit[0])
                found = []
                for ref in [] if r[2] == "none" else r[2].split(","):
                    ref = ref.strip()
                    s = scene(ix, ref if " " in ref else f"{name} {ref}")
                    if s:
                        found.append(dict(id=s["id"], confidence=r[3], evidence=r[4]))
                    else:
                        bad += 1
                        log(where, "no such scene", ref)
                row.update(scenes=found, status="found" if found else "not found", evidence=r[4])
            notes.append(row)
    for k, (where, _) in written.items():
        bad += 1
        log(where, "matches no note on that tape:", k)
    twins = {names[r[0]]: dict(tape=r[1], evidence=r[2]) for _, r in rows("*.twins")}
    write_json(VIDEO / "twins.json", twins)
    write_json(VIDEO / "titles.json", titles)
    write_json(VIDEO / "dates.json", dates)
    write_json(VIDEO / "notes.json", dict(notes=notes))
    untitled = [f"{k[0]} {k[1]}" for k, s in sorted(ix.items()) if s["id"] not in titles]
    log(f"{len(titles)} scenes titled, {len(untitled)} not yet, {bad} lines with problems")
    if untitled:
        log("untitled:", ", ".join(untitled[:60]))
    count = {}
    for n in notes:
        count[n["status"]] = count.get(n["status"], 0) + 1
    log("notes:", count)


if __name__ == "__main__":
    main()
