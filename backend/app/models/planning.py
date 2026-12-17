from __future__ import annotations

import uuid
from datetime import date, datetime
from typing import Optional

from sqlalchemy import Boolean, Date, DateTime, Float, ForeignKey, Index, Integer, String, Text, Uuid
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.database import Base, JSONType
from app.models.base import UUIDTimestampMixin


class DailyPlan(UUIDTimestampMixin, Base):
    __tablename__ = "daily_plans"
    __table_args__ = (Index("ix_daily_plans_user_date", "user_id", "plan_date", unique=True),)

    user_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    plan_date: Mapped[date] = mapped_column(Date, nullable=False)
    total_planned_minutes: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    feasibility_score: Mapped[float] = mapped_column(Float, default=1.0, nullable=False)
    status: Mapped[str] = mapped_column(String(32), default="active", nullable=False)  # draft, active, archived
    notes: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    metadata_json: Mapped[dict] = mapped_column(JSONType, default=dict, nullable=False)

    items: Mapped[list["PlanItem"]] = relationship(
        back_populates="daily_plan", cascade="all, delete-orphan", order_by="PlanItem.start_time"
    )


class PlanItem(UUIDTimestampMixin, Base):
    __tablename__ = "plan_items"
    __table_args__ = (Index("ix_plan_items_user_time", "user_id", "start_time", "end_time"),)

    user_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    daily_plan_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("daily_plans.id", ondelete="CASCADE"), nullable=False, index=True
    )
    task_id: Mapped[Optional[uuid.UUID]] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("tasks.id", ondelete="SET NULL"), nullable=True
    )
    category_id: Mapped[Optional[uuid.UUID]] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("categories.id", ondelete="SET NULL"), nullable=True
    )
    title: Mapped[str] = mapped_column(String(200), nullable=False)
    item_type: Mapped[str] = mapped_column(
        String(32), default="task", nullable=False
    )  # task, fixed_commitment, break, buffer
    start_time: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    end_time: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    is_locked: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    status: Mapped[str] = mapped_column(
        String(32), default="planned", nullable=False
    )  # planned, completed, missed, rescheduled
    rationale: Mapped[Optional[str]] = mapped_column(Text, nullable=True)

    daily_plan: Mapped["DailyPlan"] = relationship(back_populates="items")
