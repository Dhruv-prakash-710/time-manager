"""Add distraction_items table for Focus Mode Distraction Parking Lot.

Revision ID: 0003_distraction_parking_lot
Revises: 0002_habits_and_profile_fields
Create Date: 2026-12-18 01:30:00
"""
from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = "0003_distraction_parking_lot"
down_revision = "0002_habits_and_profile_fields"
branch_labels = None
depends_on = None


def upgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    existing_tables = set(inspector.get_table_names())

    if "distraction_items" not in existing_tables:
        op.create_table(
            "distraction_items",
            sa.Column("id", sa.Uuid(as_uuid=True), primary_key=True),
            sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
            sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
            sa.Column("user_id", sa.Uuid(as_uuid=True), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
            sa.Column(
                "focus_session_id",
                sa.Uuid(as_uuid=True),
                sa.ForeignKey("focus_sessions.id", ondelete="SET NULL"),
                nullable=True,
            ),
            sa.Column("content", sa.String(400), nullable=False),
            sa.Column("status", sa.String(24), nullable=False, server_default="parked"),
            sa.Column(
                "converted_task_id",
                sa.Uuid(as_uuid=True),
                sa.ForeignKey("tasks.id", ondelete="SET NULL"),
                nullable=True,
            ),
        )
        op.create_index("ix_distractions_user_status", "distraction_items", ["user_id", "status"])
        op.create_index("ix_distractions_user_created", "distraction_items", ["user_id", "created_at"])

    if bind.dialect.name == "postgresql":
        op.execute(sa.text("ALTER TABLE distraction_items ENABLE ROW LEVEL SECURITY"))
        op.execute(
            sa.text(
                """
                DROP POLICY IF EXISTS distraction_items_user_isolation ON distraction_items;
                CREATE POLICY distraction_items_user_isolation ON distraction_items
                USING (user_id = NULLIF(current_setting('app.current_user_id', true), '')::uuid)
                WITH CHECK (user_id = NULLIF(current_setting('app.current_user_id', true), '')::uuid)
                """
            )
        )


def downgrade() -> None:
    bind = op.get_bind()
    if bind.dialect.name == "postgresql":
        op.execute(sa.text("DROP POLICY IF EXISTS distraction_items_user_isolation ON distraction_items"))
    op.drop_table("distraction_items")
