"""Add habits, habit_completions, and user_profiles productivity preferences.

Revision ID: 0002_habits_and_profile_fields
Revises: 0001_initial_schema
Create Date: 2026-12-18 00:50:00
"""
from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = "0002_habits_and_profile_fields"
down_revision = "0001_initial_schema"
branch_labels = None
depends_on = None


def upgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)

    profile_cols = {c["name"] for c in inspector.get_columns("user_profiles")}
    with op.batch_alter_table("user_profiles") as batch_op:
        if "daily_available_hours" not in profile_cols:
            batch_op.add_column(sa.Column("daily_available_hours", sa.Float(), nullable=False, server_default="6.0"))
        if "preferred_time" not in profile_cols:
            batch_op.add_column(sa.Column("preferred_time", sa.String(32), nullable=False, server_default="morning"))

    existing_tables = set(inspector.get_table_names())
    if "habits" not in existing_tables:
        op.create_table(
            "habits",
            sa.Column("id", sa.Uuid(as_uuid=True), primary_key=True),
            sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
            sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
            sa.Column("user_id", sa.Uuid(as_uuid=True), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
            sa.Column("category_id", sa.Uuid(as_uuid=True), sa.ForeignKey("categories.id", ondelete="SET NULL"), nullable=True),
            sa.Column("title", sa.String(160), nullable=False),
            sa.Column("description", sa.Text(), nullable=True),
            sa.Column("frequency", sa.String(24), nullable=False, server_default="daily"),
            sa.Column("target_days_per_week", sa.Integer(), nullable=False, server_default="7"),
            sa.Column("color", sa.String(16), nullable=False, server_default="#6366F1"),
            sa.Column("is_active", sa.Boolean(), nullable=False, server_default=sa.true()),
        )
        op.create_index("ix_habits_user_active", "habits", ["user_id", "is_active"])

    if "habit_completions" not in existing_tables:
        op.create_table(
            "habit_completions",
            sa.Column("id", sa.Uuid(as_uuid=True), primary_key=True),
            sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
            sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
            sa.Column("user_id", sa.Uuid(as_uuid=True), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
            sa.Column("habit_id", sa.Uuid(as_uuid=True), sa.ForeignKey("habits.id", ondelete="CASCADE"), nullable=False),
            sa.Column("completed_date", sa.Date(), nullable=False),
            sa.Column("notes", sa.String(300), nullable=True),
        )
        op.create_index("ix_habit_completions_unique", "habit_completions", ["habit_id", "completed_date"], unique=True)

    if bind.dialect.name == "postgresql":
        for table in ("habits", "habit_completions"):
            op.execute(sa.text(f"ALTER TABLE {table} ENABLE ROW LEVEL SECURITY"))
            op.execute(
                sa.text(
                    f"""
                    DROP POLICY IF EXISTS {table}_user_isolation ON {table};
                    CREATE POLICY {table}_user_isolation ON {table}
                    USING (user_id = NULLIF(current_setting('app.current_user_id', true), '')::uuid)
                    WITH CHECK (user_id = NULLIF(current_setting('app.current_user_id', true), '')::uuid)
                    """
                )
            )


def downgrade() -> None:
    bind = op.get_bind()
    if bind.dialect.name == "postgresql":
        for table in ("habit_completions", "habits"):
            op.execute(sa.text(f"DROP POLICY IF EXISTS {table}_user_isolation ON {table}"))
    op.drop_table("habit_completions")
    op.drop_table("habits")
    with op.batch_alter_table("user_profiles") as batch_op:
        batch_op.drop_column("preferred_time")
        batch_op.drop_column("daily_available_hours")
