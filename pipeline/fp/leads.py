"""Pictures chosen by eye: which one leads each year and moment, which open the site, and which Play stops at.

Choices live in the library (analysis/leads.json), never here:
  moments {moment id: item id}, years {year: [item ids, best first]}, focus {item id: [x, y]},
  openers [{id, month?}], play {year: [item ids]}, weak [item ids]
"""
from fp.paths import ANALYSIS, read_json


def choose(cat, picks=None):
    picks = picks if picks is not None else read_json(ANALYSIS / "leads.json", {}) or {}
    if not picks:
        return cat
    items = cat["items"]
    by = {it["id"]: it for it in items}
    for it in items:
        it.pop("star", None)
        it.pop("pl", None)
    for i in picks.get("weak", []):
        if i in by:
            by[i]["star"] = -1
    for ids in picks.get("years", {}).values():
        for n, i in enumerate(ids):
            if i in by:
                by[i]["star"] = len(ids) - n
    for ids in picks.get("play", {}).values():
        for i in ids:
            if i in by:
                by[i]["pl"] = 1
    for i, (x, y) in picks.get("focus", {}).items():
        if i in by:
            by[i]["fx"], by[i]["fy"] = x, y
    # A moment is known by its first picture, so a choice only counts while its picture is still inside.
    for m in cat["moments"]:
        lead = picks.get("moments", {}).get(m["id"])
        if lead and any(it["id"] == lead for it in items[m["from"]:m["to"]]):
            m["hero"] = lead
    known = [o for o in picks.get("openers", []) if o["id"] in by]
    if known:
        cat["openers"] = known
    return cat
