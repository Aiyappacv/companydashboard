from __future__ import annotations

from datetime import date, datetime, timedelta, timezone
from typing import Iterable

DATA_AS_OF_ISO = "2026-12-02"
DATA_AS_OF_TIME = "2026-12-02T09:30:00+05:30"

DAY_MS = 86_400_000
MONTHS_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]
WEEKDAYS_SHORT = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"]


def parse_date(iso: str | date | None) -> date:
    if isinstance(iso, date) and not isinstance(iso, datetime):
        return iso
    s = str(iso or "").strip()
    if not s:
        raise ValueError("Empty date")
    return datetime.fromisoformat(s[:10]).date()


def to_iso_date(d: date) -> str:
    return d.isoformat()


def add_days(iso: str | date, days: int) -> str:
    d = parse_date(iso)
    return to_iso_date(d + timedelta(days=days))


def add_months(iso: str | date, months: int) -> str:
    d = parse_date(iso)
    year = d.year + (d.month - 1 + months) // 12
    month = (d.month - 1 + months) % 12 + 1
    # clamp day
    import calendar

    last = calendar.monthrange(year, month)[1]
    day = min(d.day, last)
    return to_iso_date(date(year, month, day))


def diff_days(from_iso: str | date | None, to_iso: str | date | None) -> int:
    try:
        return (parse_date(to_iso) - parse_date(from_iso)).days
    except Exception:
        return 0


def clamp(value: float, min_v: float, max_v: float) -> float:
    return min(max_v, max(min_v, value))


def working_days_between(from_iso: str | date | None, to_iso: str | date | None) -> int:
    try:
        start = parse_date(from_iso)
        end = parse_date(to_iso)
    except Exception:
        return 0
    if end <= start:
        return 0
    days = 0
    cur = start
    while cur < end:
        if cur.weekday() < 5:  # Mon-Fri
            days += 1
        cur += timedelta(days=1)
    return days


def format_date(iso: str | date, mode: str = "default") -> str:
    d = parse_date(iso)
    day = f"{d.day:02d}"
    month = MONTHS_SHORT[d.month - 1]
    year = d.year
    year2 = f"{year % 100:02d}"
    if mode == "short":
        return f"{day} {month}"
    if mode == "month-year":
        return f"{month} {year2}"
    return f"{day} {month} {year}"


def format_date_time(iso: str | datetime) -> str:
    if isinstance(iso, datetime):
        dt = iso
    else:
        dt = datetime.fromisoformat(str(iso).replace("Z", "+00:00"))
    # deterministic IST formatting
    ist = dt.astimezone(timezone(timedelta(hours=5, minutes=30)))
    day = f"{ist.day:02d}"
    month = MONTHS_SHORT[ist.month - 1]
    year = ist.year
    minutes = f"{ist.minute:02d}"
    raw_hours = ist.hour
    ampm = "pm" if raw_hours >= 12 else "am"
    hours12 = raw_hours % 12 or 12
    hours = f"{hours12:02d}"
    return f"{day} {month} {year}, {hours}:{minutes} {ampm}"


def format_month(iso: str | date) -> str:
    d = parse_date(iso)
    return f"{MONTHS_SHORT[d.month - 1]} {str(d.year)[-2:]}"


def period_ends(granularity: str, count: int, as_of: str = DATA_AS_OF_ISO) -> list[str]:
    ends: list[str] = []
    for i in range(count - 1, -1, -1):
        if granularity == "weekly":
            ends.append(add_days(as_of, -i * 7))
        elif granularity == "monthly":
            ends.append(add_months(as_of, -i))
        else:
            ends.append(add_months(as_of, -i * 3))
    return ends


def week_number(iso: str | date) -> int:
    d = parse_date(iso)
    start = date(d.year, 1, 1)
    return ((d - start).days + 1 + 6) // 7  # ceil
