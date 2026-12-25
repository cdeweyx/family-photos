"""Pictures chosen by eye: which one leads each year and moment, which open the site, and which Play stops at.

Choices live in the library (analysis/leads.json), never here:
  moments {moment id: item id}, years {year: [item ids, best first]}, focus {item id: [x, y]},
  openers [{id, month?}], play {year: [item ids]}, weak [item ids],
  fronts {person id, place name or occasion key: item id},
  drops {place name or occasion key: [item ids]}, for pictures that aren't about it after all,
  titles {moment or item id: what that picture shows, where the first title named something else in it},
  ends {scene id: second of its video}, for a film that runs a few frames into the next one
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
    for i, title in picks.get("titles", {}).items():
        if i in by:
            by[i]["name"], by[i]["ns"] = title, "looking"
    for i, end in picks.get("ends", {}).items():
        # Only ever shorter, and never so short that its still is outside it.
        if i in by and by[i].get("a", end) < end < by[i].get("b", 0) and by[i].get("pt", 0) <= end:
            by[i]["b"] = end
    # A moment is known by its first picture, so a choice only counts while its picture is still inside.
    for m in cat["moments"]:
        lead = picks.get("moments", {}).get(m["id"])
        if lead and any(it["id"] == lead for it in items[m["from"]:m["to"]]):
            m["hero"] = lead
        m["title"] = picks.get("titles", {}).get(m["id"]) or m.get("title")
    for lane, name in ("people", "id"), ("places", "label"), ("traditions", "key"):
        for one in cat.get(lane) or []:
            one.pop("front", None)
            if gone := picks.get("drops", {}).get(one[name]):
                one["items"] = [i for i in one["items"] if i not in gone]
            if picks.get("fronts", {}).get(one[name]) in by:
                one["front"] = picks["fronts"][one[name]]
        # A book with every picture taken out isn't a book.
        if lane != "people" and cat.get(lane):
            cat[lane] = [one for one in cat[lane] if one["items"]]
    known = [o for o in picks.get("openers", []) if o["id"] in by]
    if known:
        cat["openers"] = known
    return cat
