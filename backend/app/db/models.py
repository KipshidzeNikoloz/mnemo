"""The eleven tables of the journal. All tenant-scoped rows carry author/space scope."""
from __future__ import annotations

import uuid
from datetime import date, datetime, time
from enum import Enum
from typing import Any

from sqlalchemy import (
    BigInteger,
    Boolean,
    CheckConstraint,
    Computed,
    Date,
    DateTime,
    Float,
    ForeignKey,
    Index,
    Integer,
    String,
    Text,
    Time,
    UniqueConstraint,
    desc,
    func,
    text,
)
from sqlalchemy import Enum as SAEnum
from sqlalchemy.dialects.postgresql import JSONB, TSVECTOR, UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base


def enum_col(py_enum: type[Enum], **kwargs):
    return SAEnum(
        py_enum,
        native_enum=False,
        values_callable=lambda enum_cls: [member.value for member in enum_cls],
        **kwargs,
    )


class SpaceRole(str, Enum):
    owner = "owner"
    editor = "editor"
    viewer = "viewer"


class LocationSource(str, Enum):
    account_default = "account_default"
    manual = "manual"
    browser_geo = "browser_geo"
    bot = "bot"
    none = "none"


class NoteSource(str, Enum):
    web = "web"
    telegram = "telegram"


class AttachmentKind(str, Enum):
    audio = "audio"
    image = "image"
    document = "document"


class JobStage(str, Enum):
    transcribe = "transcribe"
    enrich = "enrich"


class JobStatus(str, Enum):
    queued = "queued"
    running = "running"
    completed = "completed"
    failed = "failed"


class TagSource(str, Enum):
    manual = "manual"
    ai = "ai"


def _pk() -> Mapped[uuid.UUID]:
    return mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)


def _fk(target: str, **kwargs) -> Mapped[uuid.UUID]:
    return mapped_column(UUID(as_uuid=True), ForeignKey(target, **kwargs))


def _now() -> Mapped[datetime]:
    return mapped_column(DateTime(timezone=True), server_default=func.now())


class User(Base):
    __tablename__ = "users"

    id: Mapped[uuid.UUID] = _pk()
    email: Mapped[str] = mapped_column(String(320), unique=True, nullable=False, index=True)
    username: Mapped[str] = mapped_column(String(80), unique=True, nullable=False, index=True)
    display_name: Mapped[str] = mapped_column(String(160), nullable=False)
    password_hash: Mapped[str] = mapped_column(Text, nullable=False)
    is_admin: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    disabled_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    timezone: Mapped[str] = mapped_column(String(64), default="UTC", nullable=False)
    default_location_name: Mapped[str | None] = mapped_column(Text)
    default_latitude: Mapped[float | None] = mapped_column(Float)
    default_longitude: Mapped[float | None] = mapped_column(Float)
    auto_attach_location: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    ai_settings: Mapped[dict] = mapped_column(JSONB, default=dict, nullable=False)
    telegram_user_id: Mapped[int | None] = mapped_column(BigInteger, unique=True)
    telegram_chat_id: Mapped[int | None] = mapped_column(BigInteger)
    telegram_username: Mapped[str | None] = mapped_column(String(160))
    telegram_active_space_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey(
            "spaces.id",
            ondelete="SET NULL",
            use_alter=True,
            name="fk_users_telegram_active_space",
        ),
    )
    telegram_pair_token_hash: Mapped[str | None] = mapped_column(String(64), unique=True)
    telegram_pair_expires_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    telegram_bot_token_encrypted: Mapped[str | None] = mapped_column(Text)
    telegram_bot_token_hash: Mapped[str | None] = mapped_column(
        String(64), unique=True, index=True
    )
    telegram_bot_username: Mapped[str | None] = mapped_column(String(160))
    created_at: Mapped[datetime] = _now()

    memberships: Mapped[list["SpaceMember"]] = relationship(
        back_populates="user", cascade="all, delete-orphan"
    )


class Session(Base):
    __tablename__ = "sessions"

    token_hash: Mapped[str] = mapped_column(String(64), primary_key=True)
    user_id: Mapped[uuid.UUID] = _fk("users.id", ondelete="CASCADE")
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    created_at: Mapped[datetime] = _now()


class Space(Base):
    __tablename__ = "spaces"

    id: Mapped[uuid.UUID] = _pk()
    name: Mapped[str] = mapped_column(String(200), nullable=False)
    slug: Mapped[str] = mapped_column(String(200), unique=True, nullable=False, index=True)
    description: Mapped[str | None] = mapped_column(Text)
    invite_code: Mapped[str] = mapped_column(String(64), unique=True, nullable=False, index=True)
    created_by: Mapped[uuid.UUID] = _fk("users.id")
    created_at: Mapped[datetime] = _now()

    members: Mapped[list["SpaceMember"]] = relationship(
        back_populates="space", cascade="all, delete-orphan"
    )


class SpaceMember(Base):
    __tablename__ = "space_members"

    space_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("spaces.id", ondelete="CASCADE"), primary_key=True
    )
    user_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), primary_key=True
    )
    role: Mapped[SpaceRole] = mapped_column(enum_col(SpaceRole), nullable=False)
    joined_at: Mapped[datetime] = _now()

    space: Mapped[Space] = relationship(back_populates="members")
    user: Mapped[User] = relationship(back_populates="memberships")


class Note(Base):
    __tablename__ = "notes"

    id: Mapped[uuid.UUID] = _pk()
    author_id: Mapped[uuid.UUID] = _fk("users.id", ondelete="CASCADE")
    space_id: Mapped[uuid.UUID | None] = _fk("spaces.id", ondelete="CASCADE")
    title: Mapped[str | None] = mapped_column(Text)
    body: Mapped[str] = mapped_column(Text, nullable=False, default="")
    summary: Mapped[str | None] = mapped_column(Text)
    transcript_text: Mapped[str | None] = mapped_column(Text)
    entry_date: Mapped[date] = mapped_column(Date, nullable=False)
    location_name: Mapped[str | None] = mapped_column(Text)
    latitude: Mapped[float | None] = mapped_column(Float)
    longitude: Mapped[float | None] = mapped_column(Float)
    location_source: Mapped[LocationSource] = mapped_column(
        enum_col(LocationSource), default=LocationSource.none, nullable=False
    )
    source: Mapped[NoteSource] = mapped_column(
        enum_col(NoteSource), default=NoteSource.web, nullable=False
    )
    telegram_chat_id: Mapped[int | None] = mapped_column(BigInteger)
    telegram_msg_id: Mapped[int | None] = mapped_column(BigInteger)
    pending_suggestion: Mapped[dict | None] = mapped_column(JSONB(none_as_null=True))
    search_vector: Mapped[str | None] = mapped_column(
        TSVECTOR,
        Computed(
            "to_tsvector('english', coalesce(title, '') || ' ' || coalesce(body, '') || ' ' || "
            "coalesce(summary, '') || ' ' || coalesce(transcript_text, ''))",
            persisted=True,
        ),
    )
    created_at: Mapped[datetime] = _now()
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now()
    )
    pinned_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    deleted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

    date_refs: Mapped[list["NoteDateRef"]] = relationship(
        back_populates="note", cascade="all, delete-orphan"
    )
    tags: Mapped[list["NoteTag"]] = relationship(
        back_populates="note", cascade="all, delete-orphan"
    )
    comments: Mapped[list["Comment"]] = relationship(
        back_populates="note", cascade="all, delete-orphan"
    )
    attachments: Mapped[list["Attachment"]] = relationship(
        back_populates="note", cascade="all, delete-orphan"
    )
    jobs: Mapped[list["ProcessingJob"]] = relationship(
        back_populates="note", cascade="all, delete-orphan"
    )

    __table_args__ = (
        Index("ix_notes_feed", "author_id", "space_id", desc("created_at")),
        Index("ix_notes_space_entry_date", "space_id", "entry_date"),
        Index("ix_notes_pinned", "author_id", "space_id", "pinned_at"),
        Index("ix_notes_author_space_deleted", "author_id", "space_id", "deleted_at"),
        Index("ix_notes_search_vector", "search_vector", postgresql_using="gin"),
        Index("ix_notes_geo", "latitude", "longitude", postgresql_where=text("latitude IS NOT NULL")),
        Index("ix_notes_telegram_message", "telegram_chat_id", "telegram_msg_id"),
    )


class NoteDateRef(Base):
    __tablename__ = "note_date_refs"

    id: Mapped[uuid.UUID] = _pk()
    note_id: Mapped[uuid.UUID] = _fk("notes.id", ondelete="CASCADE")
    target_date: Mapped[date] = mapped_column(Date, nullable=False)
    target_time: Mapped[time | None] = mapped_column(Time)
    label: Mapped[str | None] = mapped_column(Text)
    raw_expression: Mapped[str] = mapped_column(Text, nullable=False)
    created_at: Mapped[datetime] = _now()

    note: Mapped[Note] = relationship(back_populates="date_refs")
    __table_args__ = (Index("ix_date_refs_target", "target_date", "note_id"),)


class Tag(Base):
    __tablename__ = "tags"

    id: Mapped[uuid.UUID] = _pk()
    owner_user_id: Mapped[uuid.UUID | None] = _fk("users.id", ondelete="CASCADE")
    space_id: Mapped[uuid.UUID | None] = _fk("spaces.id", ondelete="CASCADE")
    name: Mapped[str] = mapped_column(String(120), nullable=False)
    slug: Mapped[str] = mapped_column(String(120), nullable=False)
    color: Mapped[str | None] = mapped_column(String(32))

    note_tags: Mapped[list["NoteTag"]] = relationship(
        back_populates="tag", cascade="all, delete-orphan"
    )

    __table_args__ = (
        CheckConstraint(
            "(owner_user_id IS NOT NULL AND space_id IS NULL) OR "
            "(owner_user_id IS NULL AND space_id IS NOT NULL)",
            name="ck_tags_scope",
        ),
        Index(
            "uq_tags_owner_slug",
            "owner_user_id",
            "slug",
            unique=True,
            postgresql_where=text("space_id IS NULL"),
        ),
        Index(
            "uq_tags_space_slug",
            "space_id",
            "slug",
            unique=True,
            postgresql_where=text("owner_user_id IS NULL"),
        ),
    )


class NoteTag(Base):
    __tablename__ = "note_tags"

    note_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("notes.id", ondelete="CASCADE"), primary_key=True
    )
    tag_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("tags.id", ondelete="CASCADE"), primary_key=True
    )
    source: Mapped[TagSource] = mapped_column(enum_col(TagSource), default=TagSource.manual)

    note: Mapped[Note] = relationship(back_populates="tags")
    tag: Mapped[Tag] = relationship(back_populates="note_tags")


class Comment(Base):
    __tablename__ = "comments"

    id: Mapped[uuid.UUID] = _pk()
    note_id: Mapped[uuid.UUID] = _fk("notes.id", ondelete="CASCADE")
    author_id: Mapped[uuid.UUID] = _fk("users.id", ondelete="CASCADE")
    body: Mapped[str] = mapped_column(Text, nullable=False)
    created_at: Mapped[datetime] = _now()
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now()
    )

    note: Mapped[Note] = relationship(back_populates="comments")
    author: Mapped[User] = relationship()

    __table_args__ = (Index("ix_comments_note_created", "note_id", "created_at"),)


class Attachment(Base):
    __tablename__ = "attachments"

    id: Mapped[uuid.UUID] = _pk()
    note_id: Mapped[uuid.UUID] = _fk("notes.id", ondelete="CASCADE")
    uploader_id: Mapped[uuid.UUID] = _fk("users.id")
    kind: Mapped[AttachmentKind] = mapped_column(enum_col(AttachmentKind), nullable=False)
    original_filename: Mapped[str] = mapped_column(Text, nullable=False)
    mime_type: Mapped[str] = mapped_column(String(160), nullable=False)
    size_bytes: Mapped[int] = mapped_column(Integer, nullable=False)
    storage_key: Mapped[str] = mapped_column(Text, nullable=False)
    thumb_storage_key: Mapped[str | None] = mapped_column(Text)
    duration_seconds: Mapped[float | None] = mapped_column(Float)
    transcript: Mapped[str | None] = mapped_column(Text)
    created_at: Mapped[datetime] = _now()

    note: Mapped[Note] = relationship(back_populates="attachments")


class ProcessingJob(Base):
    __tablename__ = "processing_jobs"

    id: Mapped[uuid.UUID] = _pk()
    note_id: Mapped[uuid.UUID] = _fk("notes.id", ondelete="CASCADE")
    attachment_id: Mapped[uuid.UUID | None] = _fk("attachments.id", ondelete="CASCADE")
    user_id: Mapped[uuid.UUID] = _fk("users.id", ondelete="CASCADE")
    stage: Mapped[JobStage] = mapped_column(enum_col(JobStage), nullable=False)
    status: Mapped[JobStatus] = mapped_column(
        enum_col(JobStatus), default=JobStatus.queued, nullable=False
    )
    provider_used: Mapped[str | None] = mapped_column(String(120))
    model_used: Mapped[str | None] = mapped_column(Text)
    attempts: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    max_attempts: Mapped[int] = mapped_column(Integer, default=3, nullable=False)
    requested_tasks: Mapped[list | None] = mapped_column(JSONB(none_as_null=True))
    run_after: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )
    error_message: Mapped[str | None] = mapped_column(Text)
    created_at: Mapped[datetime] = _now()
    started_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    finished_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

    note: Mapped[Note] = relationship(back_populates="jobs")

    __table_args__ = (
        Index("ix_jobs_claim", "status", "run_after"),
        Index("ix_jobs_note", "note_id"),
    )


class PasswordResetToken(Base):
    __tablename__ = "password_reset_tokens"

    id: Mapped[uuid.UUID] = _pk()
    user_id: Mapped[uuid.UUID] = _fk("users.id", ondelete="CASCADE")
    token_hash: Mapped[str] = mapped_column(String(64), unique=True, nullable=False)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    used_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = _now()


class RegistrationInvite(Base):
    __tablename__ = "registration_invites"

    id: Mapped[uuid.UUID] = _pk()
    token_hash: Mapped[str] = mapped_column(String(64), unique=True, nullable=False)
    created_by: Mapped[uuid.UUID] = _fk("users.id")
    max_uses: Mapped[int] = mapped_column(Integer, default=1, nullable=False)
    uses_count: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    revoked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = _now()


class AppSetting(Base):
    """Global key/value application settings stored as JSONB."""

    __tablename__ = "app_settings"

    key: Mapped[str] = mapped_column(String(100), primary_key=True)
    value: Mapped[Any | None] = mapped_column(JSONB(none_as_null=True))
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now()
    )
