"""Shared employment-lifecycle rules for the workforce dashboard.

The source workbooks do not carry an explicit "Inactive" flag. An employee
leaves when their last working day (LWD) has passed; the staged LWD columns
(1st -> 2nd -> 3rd) and the directory-template "End date" can each carry a
later extension of that date, so the latest recorded date is authoritative.

Keeping this rule in one place means the dashboard summary, the status panels,
the employee directory and the contractor tools all agree on who is inactive.
"""

from __future__ import annotations

from datetime import date, datetime
from typing import Any

_EMPTY_VALUES = {"", "-", "na", "n/a", "none", "null"}


def _to_date(value: Any) -> date | None:
    if value is None:
        return None
    if isinstance(value, datetime):
        return value.date()
    if isinstance(value, date):
        return value
    text = str(value).strip()
    if text.casefold() in _EMPTY_VALUES:
        return None
    try:
        return date.fromisoformat(text[:10])
    except ValueError:
        return None


def effective_last_working_date(
    *,
    first_lwd: Any = None,
    second_lwd: Any = None,
    third_lwd: Any = None,
    employment_end_date: Any = None,
) -> date | None:
    """Return the latest known last-working/exit date for an employee.

    Extensions can be recorded either as a later staged LWD or as the directory
    template's ``End date``. Taking the maximum of every recorded date means an
    older LWD can never make a still-extended contract look exited. When no date
    is recorded the employee has no known exit and remains active.
    """
    candidates = [
        parsed
        for parsed in (
            _to_date(first_lwd),
            _to_date(second_lwd),
            _to_date(third_lwd),
            _to_date(employment_end_date),
        )
        if parsed is not None
    ]
    return max(candidates) if candidates else None


def employment_ended(
    *,
    first_lwd: Any = None,
    second_lwd: Any = None,
    third_lwd: Any = None,
    employment_end_date: Any = None,
    as_of: date | None = None,
) -> bool:
    """True when the employee's last working day is before ``as_of``.

    The LWD itself is treated as a working day, so the employee becomes
    inactive the day after their last working day.
    """
    last_day = effective_last_working_date(
        first_lwd=first_lwd,
        second_lwd=second_lwd,
        third_lwd=third_lwd,
        employment_end_date=employment_end_date,
    )
    if last_day is None:
        return False
    return last_day < (as_of or date.today())


def lifecycle_for_dates(
    *,
    stored: Any = "ACTIVE",
    first_lwd: Any = None,
    second_lwd: Any = None,
    third_lwd: Any = None,
    employment_end_date: Any = None,
    as_of: date | None = None,
) -> str:
    """Resolve the display lifecycle, preserving an explicit EXITED status."""
    status = str(getattr(stored, "value", stored) or "ACTIVE").upper()
    if status == "EXITED":
        return "EXITED"
    if employment_ended(
        first_lwd=first_lwd,
        second_lwd=second_lwd,
        third_lwd=third_lwd,
        employment_end_date=employment_end_date,
        as_of=as_of,
    ):
        return "EXITED"
    return status


def lifecycle_for_orm_employee(employee: Any, *, as_of: date | None = None) -> str:
    """Resolve the display lifecycle for a SQLAlchemy ``Employee`` row."""
    return lifecycle_for_dates(
        stored=getattr(employee, "employment_status", None),
        first_lwd=getattr(employee, "first_lwd", None),
        second_lwd=getattr(employee, "second_lwd", None),
        third_lwd=getattr(employee, "third_lwd", None),
        employment_end_date=getattr(employee, "employment_end_date", None),
        as_of=as_of,
    )


def employee_has_exited(employee: Any, *, as_of: date | None = None) -> bool:
    """True when an ORM employee (or mapping) is inactive/EXITED."""
    return lifecycle_for_orm_employee(employee, as_of=as_of) == "EXITED"
