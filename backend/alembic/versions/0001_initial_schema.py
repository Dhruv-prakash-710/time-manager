"""Initial TEMPO AI schema with 25 normalized tables and PostgreSQL RLS policies.

Revision ID: 0001_initial_schema
Revises:
Create Date: 2026-12-18 00:00:00
"""
from __future__ import annotations

from alembic import op
from sqlalchemy import text

from app.models import Base

revision = "0001_initial_schema"
down_revision = None
branch_labels = None
depends_on = None

USER_OWNED_TABLES = [
    "user_profiles",
    "user_preferences",
    "subscriptions",
    "categories",
    "goals",
    "goal_milestones",
    "tasks",
    "task_dependencies",
    "activities",
    "activity_tags",
    "focus_sessions",
    "daily_plans",
    "plan_items",
    "routine_patterns",
    "routine_observations",
    "ai_insights",
    "ai_conversations",
    "ai_messages",
    "simulations",
    "feedback",
    "recommendation_actions",
    "notifications",
    "agent_runs",
    "audit_logs",
]


def upgrade() -> None:
    bind = op.get_bind()
    Base.metadata.create_all(bind=bind)

    if bind.dialect.name == "postgresql":
        for table in USER_OWNED_TABLES:
            op.execute(text(f"ALTER TABLE {table} ENABLE ROW LEVEL SECURITY"))
            op.execute(
                text(
                    f"""
                    CREATE POLICY {table}_user_isolation ON {table}
                    USING (
                        user_id = NULLIF(current_setting('app.current_user_id', true), '')::uuid
                    )
                    WITH CHECK (
                        user_id = NULLIF(current_setting('app.current_user_id', true), '')::uuid
                    )
                    """
                )
            )


def downgrade() -> None:
    bind = op.get_bind()
    if bind.dialect.name == "postgresql":
        for table in USER_OWNED_TABLES:
            op.execute(text(f"DROP POLICY IF EXISTS {table}_user_isolation ON {table}"))
            op.execute(text(f"ALTER TABLE {table} DISABLE ROW LEVEL SECURITY"))
    Base.metadata.drop_all(bind=bind)
