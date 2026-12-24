"""The spreadsheet that came with the tapes: title, dates, comma-separated scene notes."""
import calendar, datetime, re
from functools import lru_cache

import openpyxl

from fp import paths

from .common import by_id, family

M = {m.lower(): i for i, m in enumerate(calendar.month_abbr) if m}


def _key(title):
    return re.sub(r"[^a-z0-9]", "", title.lower().replace(".mp4", ""))


def _month(word, year, end=False):
    m = M[word[:3].lower()]
    return datetime.date(year, m, calendar.monthrange(year, m)[1] if end else 1)


@lru_cache(maxsize=1)
def tapes():
    """{file stem: {title, from, to, note, notes: [...]}}"""
    stems = {_key(p.stem): p.stem for p in by_id().values() if family(p) == "titled"}
    res = {}
    ws = openpyxl.load_workbook(next(paths.ORIGINALS.glob("*.xlsx")), read_only=True).worksheets[0]
    for title, dates, notes, *_ in ws.iter_rows(min_row=2, max_col=5, values_only=True):
        if not title:
            continue
        note = None
        if isinstance(dates, (datetime.datetime, datetime.date)):
            a, b = datetime.date(dates.year, dates.month, 1), _month(calendar.month_abbr[dates.month], dates.year, True)
        else:
            words, years = re.findall(r"[A-Z][a-z]+", dates), [int(y) for y in re.findall(r"\d{4}", dates)]
            y0, y1 = years[0], years[-1]
            a, b = _month(words[0], y0), _month(words[-1], y1, True)
            if b < a:  # December to January typed with one year twice
                b = _month(words[-1], y1 + 1, True)
                note = f"the sheet says {dates!r}, read as ending in {b.year}"
        res[stems.get(_key(title), title)] = dict(title=title, note=note, notes=[n.strip() for n in re.split(r",", notes or "") if n.strip()],
                                                  **{"from": a.isoformat(), "to": b.isoformat()})
    return res
