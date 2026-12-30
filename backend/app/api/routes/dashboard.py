from __future__ import annotations

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.api.deps import require_permissions
from app.db.session import get_db
from app.services.dashboard_service import build_dashboard_model

router = APIRouter(tags=["dashboard"])


@router.get("/dashboard")
def get_dashboard(
    dateRange: str = "all",
    projectId: str = "all",
    designation: str = "all",
    managerId: str = "all",
    employmentType: str = "all",
    search: str = "",
    db: Session = Depends(get_db),
    current=Depends(require_permissions("projects.read")),
):
    filters = {
        "dateRange": dateRange,
        "projectId": projectId,
        "designation": designation,
        "managerId": managerId,
        "employmentType": employmentType,
        "search": search,
    }
    return {"data": build_dashboard_model(db, filters, role=current.role)}


@router.get("/dashboard/summary")
def get_dashboard_summary(
    dateRange: str = "all",
    projectId: str = "all",
    designation: str = "all",
    managerId: str = "all",
    employmentType: str = "all",
    search: str = "",
    db: Session = Depends(get_db),
    _user=Depends(require_permissions("projects.read")),
):
    model = build_dashboard_model(db, {
        "dateRange": dateRange, "projectId": projectId, "designation": designation,
        "managerId": managerId, "employmentType": employmentType, "search": search,
    })
    return {"data": model["summary"]}
