"""Camera clocks that were set wrong, and what puts them right."""
import datetime as dt
from zoneinfo import ZoneInfo

HOME = ZoneInfo("America/New_York")
# Hours to add to reach standard time at home. Nobody changed this clock for daylight time, so the zone does that part.
SLOW = {"NIKON D40": 14}
WHY = "The camera wrote down {was}, but its clock ran 14 hours slow, so this date is corrected. A wall clock in one Christmas picture gave it away."
LOOSE = {"Canon PowerShot A590 IS": "The camera recorded this date, but its clock looks about half a day slow, so the real day may be the next one."}


def right(model, taken):
    """Returns (date, confidence, evidence) for a camera's own date."""
    name = (model or "unknown").title().replace("Powershot", "PowerShot").replace(" Is", " IS")
    if model in SLOW:
        t = dt.datetime.fromisoformat(taken)
        real = (t + dt.timedelta(hours=SLOW[model] + 5)).replace(tzinfo=dt.timezone.utc).astimezone(HOME).replace(tzinfo=None)
        return real.isoformat(), 4, [WHY.format(was=t.strftime("%B %-d, %Y at %-I:%M %p"))]
    if model in LOOSE:
        return taken, 3, [LOOSE[model]]
    return taken, 4, [f"The camera ({name}) recorded this date."]
