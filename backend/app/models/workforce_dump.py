from __future__ import annotations

import uuid
from datetime import datetime

from sqlalchemy import CheckConstraint, ForeignKey, SmallInteger, String
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base, TimestampMixin


class WorkforceDumpUpdateState(Base, TimestampMixin):
    """Single authoritative record of the last successful Workforce Dump update.

    Updated only inside the same transaction that commits an employee import or
    manual employee add/edit/delete. Never written by reads, previews, exports,
    searches, or rolled-back transactions.
    """

    __tablename__ = "workforce_dump_update_state"
    __table_args__ = (CheckConstraint("id = 1", name="ck_workforce_dump_update_state_singleton"),)

    id: Mapped[int] = mapped_column(SmallInteger, primary_key=True, default=1)
    last_updated_at: Mapped[datetime] = mapped_column(nullable=False)
    updated_by_user_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("app_users.id", ondelete="SET NULL"), nullable=True
    )
    updated_by_label: Mapped[str | None] = mapped_column(String(255), nullable=True)
    update_source: Mapped[str] = mapped_column(String(40), nullable=False, default="import")
