"""per-user telegram bots

Revision ID: 0003_telegram_bots
Revises: 0002_note_pins
Create Date: 2026-12-08 10:00:00.000000+00:00
"""
from alembic import op
import sqlalchemy as sa

revision = "0003_telegram_bots"
down_revision = "0002_note_pins"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column(
        "users",
        sa.Column("telegram_bot_token_encrypted", sa.Text(), nullable=True),
    )
    op.add_column(
        "users",
        sa.Column("telegram_bot_token_hash", sa.String(length=64), nullable=True),
    )
    op.add_column(
        "users",
        sa.Column("telegram_bot_username", sa.String(length=160), nullable=True),
    )
    op.create_index(
        "ix_users_telegram_bot_token_hash",
        "users",
        ["telegram_bot_token_hash"],
        unique=True,
    )


def downgrade():
    op.drop_index("ix_users_telegram_bot_token_hash", table_name="users")
    op.drop_column("users", "telegram_bot_username")
    op.drop_column("users", "telegram_bot_token_hash")
    op.drop_column("users", "telegram_bot_token_encrypted")
