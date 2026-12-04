from __future__ import annotations

import pytest
from sqlalchemy import text

from app.db.session import SessionLocal
from app.services import project_analytics


def _db_available() -> bool:
    try:
        db = SessionLocal()
        db.execute(text("select 1"))
        db.close()
        return True
    except Exception:
        return False


pytestmark = pytest.mark.skipif(not _db_available(), reason="PostgreSQL is not available")


def test_overview_kpis_reconcile() -> None:
    db = SessionLocal()
    try:
        data = project_analytics.overview(db, {})
        kpis = {k["key"]: k["value"] for k in data["kpis"]}
        assert data["totalProjects"] == kpis["total"]
        assert kpis["total"] >= 0
        # Stage KPIs are mutually exclusive subset of total stages; unknowns are preserved separately.
        assert kpis["rfi_rfp"] + kpis["pilot"] + kpis["production"] + kpis["not_started"] <= kpis["total"]
        # Status/health KPIs are independent dimensions.
        assert kpis["completed"] <= kpis["total"]
        assert kpis["on_hold"] <= kpis["total"]
        assert kpis["delayed_at_risk"] <= kpis["total"]
    finally:
        db.close()


def test_pivot_totals_reconcile() -> None:
    db = SessionLocal()
    try:
        pivot = project_analytics.pivot(db, {}, "stage", "status")
        row_sum = sum(pivot["rowTotals"].values())
        col_sum = sum(pivot["columnTotals"].values())
        cell_sum = sum(sum(cols.values()) for cols in pivot["cells"].values())
        assert pivot["grandTotal"] == row_sum == col_sum == cell_sum
    finally:
        db.close()


def test_drilldown_matches_filter() -> None:
    db = SessionLocal()
    try:
        all_data = project_analytics.drilldown(db, {})
        pilot = project_analytics.drilldown(db, {"stage": "Pilot"})
        assert pilot["total"] == len(pilot["projectIds"])
        assert pilot["total"] <= all_data["total"]
    finally:
        db.close()
