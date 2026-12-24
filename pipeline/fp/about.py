"""What's missing, damaged or unsure, in plain words. Writes about.json and gaps.json."""
import collections, datetime as dt, re
from fp.paths import ANALYSIS, ORIGINALS, on_disk, read_json, rel, videos, write_json

JUNK = {".DS_Store", "Thumbs.db", "Picasa.ini", ".picasa.ini"}


def is_empty(d):
    return not any(p.is_file() and p.name not in JUNK for p in d.rglob("*"))


def empty_folders():
    """The topmost folders with nothing in them, as (year, words)."""
    out, seen = [], set()
    for d in sorted(p for p in ORIGINALS.rglob("*") if p.is_dir()):
        if any(up in seen for up in d.parents) or not is_empty(d):
            continue
        seen.add(d)
        leaves = [x for x in [d, *d.rglob("*")] if x.is_dir() and not any(c.is_dir() for c in x.iterdir())]
        for leaf in leaves:
            out.append(describe(rel(leaf)))
    return out


def describe(path):
    card = re.search(r"_(\d\d)_(\d\d)_(\d\d)_\d\d", path)
    if card:
        y, m, d = map(int, card.groups())
        return 2000 + y, f"{dt.date(2000 + y, m, d):%B %-d, %Y} (a camera card)"
    parts = [p for p in path.split("/") if p not in ("DCIM", "101MSDCF", "New Folder")]
    year = next((int(y) for p in reversed(parts) for y in re.findall(r"(?:19|20)\d\d", p)), None)
    last = parts[-1]
    if re.fullmatch(r"\d{4}-\d\d-\d\d", last):
        last = f"{dt.date.fromisoformat(last):%B %-d, %Y}"
    elif year and str(year) not in last:
        last = f"{last}, {year}"
    return year, last[0].upper() + last[1:]


def main():
    empty = empty_folders()
    folders = collections.Counter(y for y, _ in empty if y)
    write_json(ANALYSIS / "gaps.json", [{"year": y, "folders": n} for y, n in sorted(folders.items())])
    lost = []
    for v in videos():
        if not on_disk(v):
            lost.append({"what": rel(v), "why": f"still in iCloud, not on this Mac ({v.stat().st_size / 1e6:.0f} MB)"})
    roll = read_json(ANALYSIS / "videos.json", {}) or {}
    for v in roll.get("videos", []):
        if v.get("status") in ("unreadable", "blank", "error"):
            lost.append({"what": v["path"], "why": v.get("why") or v["status"]})
    notes = []
    write_json(ANALYSIS / "about.json", {
        "counts": {}, "empty": [w for _, w in sorted(empty, key=lambda e: (e[0] or 0))],
        "unreadable": lost, "notFound": roll.get("notes_not_found") or [], "notes": notes,
    })
    print(len(empty), "empty folders", dict(folders), len(lost), "videos not shown")


if __name__ == "__main__":
    main()
