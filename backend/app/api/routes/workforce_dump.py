from __future__ import annotations

import logging

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from app.api.deps import require_permissions, require_superuser
from app.db.session import get_db
from app.services.dashboard_service import serialize_alert
from app.services.workforce_dump_update import (
    ensure_workforce_dump_stale_alert,
    get_workforce_dump_update,
)

log = logging.getLogger(__name__)
router = APIRouter(prefix="/workforce-dump", tags=["workforce-dump"])


@router.get("/last-update")
def get_last_update(
    db: Session = Depends(get_db),
    _user=Depends(require_permissions("employees.read")),
):
    """Return the last successful Workforce Dump update in UTC.

    Never creates or mutates update state; no stale alert data is exposed here.
    """
    try:
        return {"data": get_workforce_dump_update(db)}
    except Exception as exc:
        log.exception("Failed to read Workforce Dump update state")
        raise HTTPException(
            status_code=503,
            detail="Workforce Dump update status is temporarily unavailable",
        ) from exc


@router.get("/stale-alert")
def get_stale_alert(
    db: Session = Depends(get_db),
    current=Depends(require_superuser()),
):
    """Superuser-only stale Workforce Dump alert, created/auto-resolved in DB."""
    try:
        alert = ensure_workforce_dump_stale_alert(db, current.role)
        if alert is None:
            return {"data": None}
        return {"data": serialize_alert(alert, "", "Operations")}
    except Exception as exc:
        log.exception("Failed to sync Workforce Dump stale alert")
        raise HTTPException(
            status_code=503,
            detail="Workforce Dump alert is temporarily unavailable",
        ) from exc
