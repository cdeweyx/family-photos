"""Partial dates. '1969', '1969-07', '1969-07-04' and '1969-07-04T10:20:00' all mean a span of time."""
import calendar, datetime as dt

EPOCH = dt.datetime(1900, 1, 1)


def day_number(t: dt.datetime) -> float:
    return round((t - EPOCH).total_seconds() / 86400, 5)


def span(d: str) -> tuple[float, float]:
    """First and last moment a date could mean, in days since 1900."""
    if "T" in d:
        t = day_number(dt.datetime.fromisoformat(d))
        return t, t
    if "/" in d:
        a, b = d.split("/")
        return span(a)[0], span(b)[1]
    p = [int(x) for x in d.split("-")]
    if len(p) == 1:
        a, b = dt.datetime(p[0], 1, 1), dt.datetime(p[0], 12, 31, 23, 59)
    elif len(p) == 2:
        a, b = dt.datetime(p[0], p[1], 1), dt.datetime(p[0], p[1], calendar.monthrange(p[0], p[1])[1], 23, 59)
    else:
        a, b = dt.datetime(*p), dt.datetime(*p, 23, 59)
    return day_number(a), day_number(b)
