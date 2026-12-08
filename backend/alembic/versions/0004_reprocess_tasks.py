"""processing job requested tasks

Revision ID: 0004_reprocess_tasks
Revises: 0003_telegram_bots
Create Date: 2026-12-08 12:00:00.000000+00:00
"""
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision = "0004_reprocess_tasks"
down_revision = "0003_telegram_bots"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column(
        "processing_jobs",
        sa.Column("requested_tasks", postgresql.JSONB(astext_type=sa.Text()), nullable=True),
    )


def downgrade():
    op.drop_column("processing_jobs", "requested_tasks")
