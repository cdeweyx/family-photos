"""Groups items into moments: things that happened together."""
GAP_DAYS = 3.5 / 24  # a pause this long between camera photos starts a new moment
NIGHT = 4.5 / 24  # days turn over at 4:30 in the morning


def whole_day(it):
    """Sort key. Exact times sort by themselves; vaguer dates sit at the middle of what they could mean."""
    return it["t"] if it["t"] == it["t2"] else (it["t"] + it["t2"]) / 2


def key(it):
    if it.get("group"):
        return ("g", it["group"])
    if it["k"] == "s":
        return ("v", it["v"], it["d"])
    if it.get("scan"):
        return ("s", it["scan"][:3], it["d"])
    return ("d", int(it["t"] - NIGHT)) if it["t"] == it["t2"] else ("m", it["d"])


def sorter(items):
    """Groups stay together, at the middle of their dates, and pictures keep their order inside."""
    import collections
    mids = collections.defaultdict(list)
    for it in items:
        if it.get("group"):
            mids[it["group"]].append(whole_day(it))
    mid = {g: sorted(v)[len(v) // 2] for g, v in mids.items()}

    def k(it):
        g = it.get("group")
        return (mid[g] if g else whole_day(it), it.get("order") or 0, g or "", it["t"], it["src"], it.get("a", 0))
    return k


def split_moments(items, groups=None):
    groups = groups or {}
    out, cur, last, k0 = [], [], None, None
    for it in items:
        k = key(it)
        pause = last is not None and not it.get("group") and it["t"] == it["t2"] and last["t"] == last["t2"] and it["t"] - last["t"] > GAP_DAYS
        if cur and (k != k0 or pause):
            out.append(cur)
            cur = []
        cur.append(it)
        last, k0 = it, k
    if cur:
        out.append(cur)
    moments, n = [], 0
    for group in out:
        best = max(group, key=lambda i: (not i.get("dup"), not i.get("bad"), i["q"]))
        first = group[0]
        g = groups.get(first.get("group")) or {}
        ids = {i["id"] for i in group}
        hero = g.get("best") if g.get("best") in ids else best["id"]
        words = {}
        if g.get("title"):
            words = {"title": g["title"], "ts": "looking"}
            for k_ in ("place", "tradition", "trip"):
                if g.get(k_) and g[k_] != "null":
                    words[k_] = g[k_]
        nxt = {i: n_ for n_, i in enumerate(g.get("next") or [])}
        for i in group:
            if i["id"] == hero:
                i["q"] = max(i["q"], 0.95)
            elif i["id"] in nxt:
                i["q"] = round(max(i["q"], 0.9 - 0.03 * nxt[i["id"]]), 3)
            elif nxt:
                i["q"] = round(min(i["q"], 0.62), 3)
        moments.append({
            "id": "m-" + first["id"], "from": n, "to": n + len(group), "hero": hero, **words,
            "t": min(i["t"] for i in group), "t2": max(i["t2"] for i in group), "conf": min(i["conf"] for i in group),
            "_items": group,
        })
        n += len(group)
    return moments
