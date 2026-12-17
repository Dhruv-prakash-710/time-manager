from __future__ import annotations

import uuid
from datetime import datetime
from typing import Optional

from sqlalchemy import DateTime, Float, ForeignKey, Index, Integer, String, Text, Uuid
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.database import Base, JSONType
from app.models.base import UUIDTimestampMixin, utc_now


class RoutinePattern(UUIDTimestampMixin, Base):
    __tablename__ = "routine_patterns"
    __table_args__ = (Index("ix_routine_patterns_user_status", "user_id", "status"),)

    user_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    pattern_type: Mapped[str] = mapped_column(
        String(48), nullable=False
    )  # recurring_activity, preferred_slot, duration_bias, routine_drift, habit_correlation, completion_rate
    title: Mapped[str] = mapped_column(String(200), nullable=False)
    description: Mapped[str] = mapped_column(Text, nullable=False)
    category_name: Mapped[Optional[str]] = mapped_column(String(64), nullable=True)
    confidence: Mapped[float] = mapped_column(Float, nullable=False)  # 0.0 .. 1.0
    sample_size: Mapped[int] = mapped_column(Integer, nullable=False)
    observation_period_days: Mapped[int] = mapped_column(Integer, default=30, nullable=False)
    status: Mapped[str] = mapped_column(String(32), default="active", nullable=False)  # active, dismissed, corrected
    metrics_json: Mapped[dict] = mapped_column(JSONType, default=dict, nullable=False)
    last_computed_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)

    observations: Mapped[list["RoutineObservation"]] = relationship(
        back_populates="pattern", cascade="all, delete-orphan"
    )


class RoutineObservation(UUIDTimestampMixin, Base):
    __tablename__ = "routine_observations"

    user_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    pattern_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("routine_patterns.id", ondelete="CASCADE"), nullable=False, index=True
    )
    activity_id: Mapped[Optional[uuid.UUID]] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("activities.id", ondelete="SET NULL"), nullable=True
    )
    observation_summary: Mapped[str] = mapped_column(String(300), nullable=False)
    observed_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    evidence_json: Mapped[dict] = mapped_column(JSONType, default=dict, nullable=False)

    pattern: Mapped["RoutinePattern"] = relationship(back_populates="observations")


class AIInsight(UUIDTimestampMixin, Base):
    __tablename__ = "ai_insights"
    __table_args__ = (Index("ix_ai_insights_user_status", "user_id", "status"),)

    user_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    insight_type: Mapped[str] = mapped_column(String(48), nullable=False)
    title: Mapped[str] = mapped_column(String(200), nullable=False)
    summary: Mapped[str] = mapped_column(Text, nullable=False)
    evidence_summary: Mapped[str] = mapped_column(Text, nullable=False)
    confidence: Mapped[float] = mapped_column(Float, default=0.75, nullable=False)
    sample_size: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    observation_period: Mapped[str] = mapped_column(String(64), default="last_30_days", nullable=False)
    status: Mapped[str] = mapped_column(String(32), default="active", nullable=False)  # active, dismissed, corrected
    source: Mapped[str] = mapped_column(String(32), default="statistical", nullable=False)  # statistical, gemini
    supporting_data: Mapped[dict] = mapped_column(JSONType, default=dict, nullable=False)


class AIConversation(UUIDTimestampMixin, Base):
    __tablename__ = "ai_conversations"

    user_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    title: Mapped[str] = mapped_column(String(180), default="New TEMPO Advisor Session", nullable=False)
    context_scope: Mapped[str] = mapped_column(String(32), default="general", nullable=False)

    messages: Mapped[list["AIMessage"]] = relationship(
        back_populates="conversation", cascade="all, delete-orphan", order_by="AIMessage.created_at"
    )


class AIMessage(UUIDTimestampMixin, Base):
    __tablename__ = "ai_messages"

    user_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    conversation_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("ai_conversations.id", ondelete="CASCADE"), nullable=False, index=True
    )
    role: Mapped[str] = mapped_column(String(24), nullable=False)  # user, assistant, tool
    content: Mapped[str] = mapped_column(Text, nullable=False)
    tool_calls_json: Mapped[list] = mapped_column(JSONType, default=list, nullable=False)
    citations_json: Mapped[list] = mapped_column(JSONType, default=list, nullable=False)
    token_count: Mapped[int] = mapped_column(Integer, default=0, nullable=False)

    conversation: Mapped["AIConversation"] = relationship(back_populates="messages")


class Simulation(UUIDTimestampMixin, Base):
    __tablename__ = "simulations"

    user_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    title: Mapped[str] = mapped_column(String(200), nullable=False)
    scenario_prompt: Mapped[str] = mapped_column(Text, nullable=False)
    scenario_type: Mapped[str] = mapped_column(String(48), default="what_if", nullable=False)
    parameters_json: Mapped[dict] = mapped_column(JSONType, default=dict, nullable=False)
    baseline_json: Mapped[dict] = mapped_column(JSONType, default=dict, nullable=False)
    alternative_json: Mapped[dict] = mapped_column(JSONType, default=dict, nullable=False)
    tradeoffs_json: Mapped[list] = mapped_column(JSONType, default=list, nullable=False)
    is_saved_plan: Mapped[bool] = mapped_column(default=False, nullable=False)


class Feedback(UUIDTimestampMixin, Base):
    __tablename__ = "feedback"

    user_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    target_type: Mapped[str] = mapped_column(String(48), nullable=False)  # insight, pattern, recommendation, prediction
    target_id: Mapped[uuid.UUID] = mapped_column(Uuid(as_uuid=True), nullable=False)
    action: Mapped[str] = mapped_column(String(32), nullable=False)  # helpful, dismiss, correct
    correction_note: Mapped[Optional[str]] = mapped_column(Text, nullable=True)


class RecommendationAction(UUIDTimestampMixin, Base):
    __tablename__ = "recommendation_actions"
    __table_args__ = (Index("ix_rec_actions_user_status", "user_id", "status"),)

    user_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    action_type: Mapped[str] = mapped_column(
        String(48), nullable=False
    )  # reschedule_proposal, add_break, adjust_estimate, create_task
    title: Mapped[str] = mapped_column(String(200), nullable=False)
    explanation: Mapped[str] = mapped_column(Text, nullable=False)
    proposed_changes_json: Mapped[dict] = mapped_column(JSONType, default=dict, nullable=False)
    evidence_json: Mapped[dict] = mapped_column(JSONType, default=dict, nullable=False)
    status: Mapped[str] = mapped_column(String(32), default="pending", nullable=False)  # pending, approved, rejected
    decided_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
