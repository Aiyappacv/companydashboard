from __future__ import annotations

from typing import Any

# Central workforce classification rule.
# Employees assigned to these Current Project / LOB values are Support Staff.
SUPPORT_STAFF_PROJECT_NAMES = {"audit team", "manager"}


def normalize_project_name(value: Any) -> str:
    if value is None:
        return ""
    return " ".join(str(value).strip().split()).casefold()


def is_support_staff_project_name(value: Any) -> bool:
    return normalize_project_name(value) in SUPPORT_STAFF_PROJECT_NAMES


def workforce_category_for_employee(employee: dict[str, Any] | None) -> str:
    """Return the central workforce category for an employee record.

    Rule: Audit Team / Manager (Current Project / LOB) => Support Staff.
    Otherwise Delivery (regular production/project delivery staff).
    """
    if not employee:
        return "Delivery"
    # Prefer normalized LOB/current project; fall back to common field names.
    project = (
        employee.get("lob")
        or employee.get("currentProject")
        or employee.get("current_project")
        or employee.get("projectName")
    )
    return "Support Staff" if is_support_staff_project_name(project) else "Delivery"


def is_support_staff_employee(employee: dict[str, Any] | None) -> bool:
    return workforce_category_for_employee(employee) == "Support Staff"
