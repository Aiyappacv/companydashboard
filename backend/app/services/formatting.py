from __future__ import annotations


def format_aht(seconds: float | int) -> str:
    s = int(round(float(seconds)))
    m, sec = divmod(s, 60)
    return f"{m}m {sec:02d}s"


def format_hours(hours: float | int) -> str:
    h = float(hours)
    if abs(h - round(h)) < 0.05:
        return f"{int(round(h))} hrs"
    return f"{h:.1f} hrs"


def format_number(value: float | int, compact: bool = False) -> str:
    n = float(value)
    if compact and abs(n) >= 1000:
        if abs(n) >= 1_000_000:
            return f"{n/1_000_000:.1f}M"
        return f"{n/1000:.1f}k"
    if abs(n - round(n)) < 0.001:
        return f"{int(round(n)):,}"
    return f"{n:,.1f}"
