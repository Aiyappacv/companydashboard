from app.services.calculations import compute_capacity_plan, compute_project_metrics, compute_summary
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
    assert summary["totalActiveProjects"] >= 1
    assert len(plans) == 10
    assert any(m["rag"] in {"on_track", "at_risk", "delayed"} for m in metrics)
