from __future__ import annotations

import asyncio
import json
import time

from fastapi import APIRouter, Depends
from fastapi.responses import StreamingResponse
from sqlalchemy.orm import Session

from app.api.deps import require_permissions
from app.db.session import SessionLocal, get_db
from app.services.sync import get_sync_version

router = APIRouter(tags=["sync"])


@router.get("/sync/version")
def sync_version(
    db: Session = Depends(get_db),
    _user=Depends(require_permissions("dashboard.read")),
):
    """DB-backed version for cross-user/cross-instance invalidation (no in-memory bus)."""
    return {"data": {"version": get_sync_version(db)}}


@router.get("/sync/stream")
async def sync_stream(_user=Depends(require_permissions("dashboard.read"))):
    """SSE invalidation stream backed by DB polling.

    No in-memory broadcast: each poll reads app_sync_state from the DB, so it
    works across multiple app instances. Client should reconnect on close.
    """

    async def gen():
        last = None
        started = time.monotonic()
        # Bound stream lifetime for serverless; client reconnects automatically.
        max_seconds = 55
        while (time.monotonic() - started) < max_seconds:
            version = None
            try:
                db = SessionLocal()
                try:
                    version = get_sync_version(db)
                finally:
                    db.close()
            except Exception:
                version = None

            if version is not None and version != last:
                last = version
                payload = json.dumps({"version": version})
                yield f"event: sync\ndata: {payload}\n\n"
            else:
                # heartbeat keeps intermediaries alive
                yield ": ping\n\n"

            await asyncio.sleep(2)

    return StreamingResponse(
        gen(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache, no-transform",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )
