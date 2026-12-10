from app.services.calculations import (
    compute_capacity_plan,
    compute_project_metrics,
    compute_summary,
    employee_status_counts,
    is_inactive_employee,
)
from app.services.demo_data import DEFAULT_CAPACITY_ASSUMPTIONS, create_base_snapshot


def test_demo_snapshot_counts():
    snap = create_base_snapshot()
    assert len(snap["projects"]) == 10
    assert len(snap["employees"]) == 104
    assert len(snap["movements"]) >= 16
    assert len(snap["assignments"]) == 88


def test_metrics_and_summary():
    snap = create_base_snapshot()
    metrics = [compute_project_metrics(p, snap["employees"], "2026-12-02", DEFAULT_CAPACITY_ASSUMPTIONS) for p in snap["projects"]]
    plans = [compute_capacity_plan(p, m, "2026-12-02", DEFAULT_CAPACITY_ASSUMPTIONS) for p, m in zip(snap["projects"], metrics)]
    summary = compute_summary(snap["projects"], snap["employees"], metrics, DEFAULT_CAPACITY_ASSUMPTIONS)
    assert summary["totalWorkforce"] == 104
    assert summary["activeEmployees"] + summary["inactiveEmployees"] == summary["totalWorkforce"]
    assert summary["activeEmployees"] == 104
    assert summary["inactiveEmployees"] == 0
    assert summary["totalActiveProjects"] >= 1
    assert len(plans) == 10
    assert any(m["rag"] in {"on_track", "at_risk", "delayed"} for m in metrics)


def test_employee_status_counts_treat_on_leave_as_active():
    employees = [
        {"employmentLifecycle": "ACTIVE"},
        {"employmentLifecycle": "ON_LEAVE"},
        {"employmentLifecycle": "EXITED"},
        {},
    ]
    active, inactive = employee_status_counts(employees)
    assert (active, inactive) == (3, 1)
    assert is_inactive_employee({"employmentLifecycle": "EXITED"}) is True
    assert is_inactive_employee({"employmentLifecycle": "ON_LEAVE"}) is False
    assert is_inactive_employee({}) is False
