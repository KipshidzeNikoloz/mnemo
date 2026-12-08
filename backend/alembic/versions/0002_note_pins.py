"""note pins

Revision ID: 0002_note_pins
Revises: f0c5bd52709c
Create Date: 2026-12-08 09:00:00.000000+00:00
"""
from alembic import op
import sqlalchemy as sa

revision = "0002_note_pins"
down_revision = "f0c5bd52709c"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column(
        "notes",
        sa.Column("pinned_at", sa.DateTime(timezone=True), nullable=True),
    )
    op.create_index(
        "ix_notes_pinned",
        "notes",
        ["author_id", "space_id", "pinned_at"],
        unique=False,
    )


def downgrade():
    op.drop_index("ix_notes_pinned", table_name="notes")
    op.drop_column("notes", "pinned_at")
