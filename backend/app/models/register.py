from __future__ import annotations

import uuid

from sqlalchemy import ForeignKey, Index, Integer, String, Text, UniqueConstraint
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base, TimestampMixin
from app.models.auth import new_uuid


class ProjectRegisterColumn(Base, TimestampMixin):
    """A user-defined extra column in the project register.

    Built-in register columns live on :class:`~app.models.delivery.Project`.
    These definitions are shared by every register row so that adding or
    deleting a column is a single database change.
    """

    __tablename__ = "project_register_columns"
    __table_args__ = (
        UniqueConstraint("key", name="uq_project_register_columns_key"),
        Index("ix_project_register_columns_position", "position"),
    )

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=new_uuid)
    key: Mapped[str] = mapped_column(String(80), nullable=False)
    label: Mapped[str] = mapped_column(String(120), nullable=False)
    data_type: Mapped[str] = mapped_column(String(20), nullable=False, default="text")
    position: Mapped[int] = mapped_column(Integer, nullable=False, default=0)

    values: Mapped[list["ProjectRegisterValue"]] = relationship(
        back_populates="column", cascade="all, delete-orphan"
    )


class ProjectRegisterValue(Base, TimestampMixin):
    """A value for one user-defined register column on one project row."""

    __tablename__ = "project_register_values"
    __table_args__ = (
        UniqueConstraint("project_id", "column_id", name="uq_project_register_values_project_column"),
        Index("ix_project_register_values_project", "project_id"),
        Index("ix_project_register_values_column", "column_id"),
    )

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=new_uuid)
    project_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("projects.id", ondelete="CASCADE"), nullable=False
    )
    column_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("project_register_columns.id", ondelete="CASCADE"),
        nullable=False,
    )
    value: Mapped[str | None] = mapped_column(Text)

    project: Mapped["Project"] = relationship(back_populates="register_values")
    column: Mapped[ProjectRegisterColumn] = relationship(
        back_populates="values", lazy="joined"
    )
