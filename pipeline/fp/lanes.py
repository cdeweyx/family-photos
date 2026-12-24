"""Traditions and places: what comes back, year after year. Built from titles, notes, tags and dates."""
import collections, re

TRADITIONS = [
    ("christmas", "Christmas"), ("birthday", "Birthdays"), ("beach", "The beach"), ("stage", "On stage"),
    ("baseball", "Baseball"), ("snow", "Snow"), ("camping", "Camping and hikes"), ("parade", "Parades"),
    ("halloween", "Halloween"), ("easter", "Easter"), ("thanksgiving", "Thanksgiving"), ("july4", "Fourth of July"),
]
# Tags strong enough to place a picture in a tradition without an editor's word for it.
TAGS = {
    "christmas": {"Christmas tree", "Christmas"}, "birthday": {"birthday cake", "birthday party"}, "beach": {"beach"},
    "stage": {"school stage"}, "baseball": {"baseball"}, "snow": {"snow", "sledding"}, "camping": {"camping tent", "campfire"},
    "parade": {"parade"}, "halloween": {"Halloween"}, "easter": {"Easter"}, "thanksgiving": {"Thanksgiving dinner"},
}

# The same for film and tape, from titles and notes. Speech counts only for words people hardly say otherwise.
WORDS = {
    "christmas": r"christmas|xmas|santa\b|stocking", "birthday": r"birthday|\bbday|birthday cake|pi[nñ]ata", "beach": r"\bbeach\b|sandcastle|boogie board",
    "stage": r"\brecital|nativity play|school play|\bconcert|on stage|talent show", "baseball": r"baseball(?! cap)|\bt-?ball\b|little league",
    "snow": r"\bsnow(?!-streaked|y peaks)|sledding|sleigh", "camping": r"camping|campfire|\bhik(e|ing)", "parade": r"parade", "halloween": r"halloween|trick.or.treat|pumpkin",
    "easter": r"\beaster|egg hunt", "thanksgiving": r"thanksgiving", "july4": r"4th of july|fourth of july|july 4|fireworks",
}
SAID = {"christmas": r"merry christmas", "birthday": r"happy birthday (to you|dear)", "halloween": r"trick or treat", "easter": r"happy easter", "thanksgiving": r"happy thanksgiving"}
# A cake or the song on one of these days isn't a birthday.
NOT_BIRTHDAY = r"st\.? patrick|(father|mother)['’]?s day|trophy"
DAYS = {"12-24": "christmas", "12-25": "christmas", "10-31": "halloween", "07-04": "july4"}


def from_words(it):
    """What a scene is of, from its title and notes, then what's said, then a sure date."""
    text = " ".join([it.get("name") or "", *(it.get("notes") or [])]).lower()
    more = (it.get("cap") or "").lower()
    said = (it.get("said") or "").lower()
    for where, table in ((text, WORDS), (more, WORDS), (said, SAID)):
        for k, _ in TRADITIONS:
            if k == "birthday" and re.search(NOT_BIRTHDAY, text):
                continue
            if k in table and re.search(table[k], where):
                return k
    return DAYS.get(it["d"][5:10]) if it["conf"] >= 3 and len(it["d"]) >= 10 else None


CITIES = ("New York City", "Washington, DC")


def town(place):
    """The place people would say. A museum or a trailhead rolls up to its city or park."""
    p = place.replace("(likely)", "").strip().removeprefix("Near ")
    if " and New York City" in p:
        return ""
    for c in CITIES:
        if p.endswith(c):
            return c
    parts = [x.strip() for x in p.split(",")]
    if parts[-1] == "Alaska":
        return "Alaska"
    return ", ".join(parts[-2:])


def lanes(items, groups_of):
    """Editors' groups come first. A tag only fills in where nobody has looked."""
    unsure = collections.Counter()
    trad, place = collections.defaultdict(list), collections.defaultdict(list)
    # Places people have already named, by the part they'd say out loud.
    known = {town(g["place"]).split(",")[0]: g["place"] for g in groups_of.values() if g.get("place") and town(g["place"])}
    for it in items:
        if it.get("dup") or it.get("bad") or it.get("star") == -1:
            continue
        g = groups_of.get(it.get("group")) or {}
        t = g.get("tradition") or it.get("tradition")
        if t in (None, "null") and not g:
            tags = set(it.get("tags") or [])
            t = next((k for k, s in TAGS.items() if tags & s), None)
        if t in (None, "null") and it["k"] == "s":
            t = from_words(it)
        if t and t != "null":
            trad[t].append(it["id"])
        raw = g.get("place") or it.get("place") or ""
        if not raw and it["k"] == "s":
            text = " ".join([it.get("name") or "", *(it.get("notes") or [])]).lower()
            raw = next((full for short, full in known.items() if len(short) > 5 and short.lower() in text), "")
        p = town(raw)
        if p:
            place[p].append(it["id"])
            unsure[p] += "(likely)" in raw
    years = lambda ids: len({by[i]["d"][:4] for i in ids})
    by = {it["id"]: it for it in items}
    out_t = [{"key": k, "label": label, "items": trad[k]} for k, label in TRADITIONS if len(trad[k]) >= 3]
    ranked = sorted(place.items(), key=lambda kv: (-min(3, years(kv[1])), -len(kv[1])))
    out_p = [{"key": "place-" + "".join(c if c.isalnum() else "-" for c in p.lower()), "label": p, "items": ids, **({"sub": "Best guess" if unsure[p] == len(ids) else "Some are a best guess"} if unsure[p] else {})} for p, ids in ranked if len(ids) >= 4]
    out_t = sorted(sorted(out_t, key=lambda t: -min(6, years(t["items"])))[:9], key=lambda t: [k for k, _ in TRADITIONS].index(t["key"]))
    return out_t, out_p[:9]
