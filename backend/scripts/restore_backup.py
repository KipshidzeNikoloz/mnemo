#!/usr/bin/env python3
"""Restore a journal backup created by ``GET /api/v1/admin/backup``.

The archive is validated before anything is written.  Unless ``--yes`` is
passed, the script only prints the restore plan and exits without connecting
to the database or touching the media directory.

Examples (run from the ``backend`` directory so ``../.env`` is loaded)::

    python scripts/restore_backup.py journal-backup-20261208-120000.zip --dry-run
    python scripts/restore_backup.py journal-backup-20261208-120000.zip --yes
    python scripts/restore_backup.py backup.zip --yes --replace --overwrite-media

Safety rules:

* Archive members must be exactly ``data.json`` plus regular files below
  ``media/``.  Absolute paths, ``..`` segments, backslashes, symlink entries
  and characters invalid on the restore host are rejected.
* Media files are never overwritten unless ``--overwrite-media`` is given.
* The target tables must be empty unless ``--replace`` is given.  Replacing
  clears the journal tables plus transient authentication state (sessions,
  password-reset tokens and registration invites) in one transaction.
* The target database must already be migrated to the current schema
  (``alembic upgrade head``); the script never runs migrations itself.
* Backups deliberately omit ``users.password_hash``.  Restored accounts are
  inserted with an unusable password hash; each user must go through the
  password-reset flow before signing in again.

The script is intentionally manual: nothing in the application invokes it.
"""
from __future__ import annotations

import argparse
import asyncio
import json
import os
import shutil
import stat
import sys
import tempfile
import uuid
import zipfile
from dataclasses import dataclass, field
from datetime import date, datetime, time
from pathlib import Path, PurePosixPath
from typing import Any, Iterable

BACKEND_ROOT = Path(__file__).resolve().parents[1]
if str(BACKEND_ROOT) not in sys.path:
    sys.path.insert(0, str(BACKEND_ROOT))

import sqlalchemy as sa
from sqlalchemy import delete, func, insert, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import get_settings
from app.db.base import engine
from app.db.models import (
    AppSetting,
    Attachment,
    Comment,
    Note,
    NoteDateRef,
    NoteTag,
    PasswordResetToken,
    ProcessingJob,
    RegistrationInvite,
    Session as AuthSession,
    Space,
    SpaceMember,
    Tag,
    User,
)

DATA_MEMBER = "data.json"
MEDIA_PREFIX = "media/"
UNUSABLE_PASSWORD_HASH = "!restored-account-password-must-be-reset"

# Insert order satisfies every foreign key.  ``users`` is special-cased because
# users.telegram_active_space_id points forward at spaces.
TABLE_SPECS: tuple[tuple[str, sa.Table], ...] = (
    ("users", User.__table__),
    ("spaces", Space.__table__),
    ("members", SpaceMember.__table__),
    ("notes", Note.__table__),
    ("note_date_refs", NoteDateRef.__table__),
    ("tags", Tag.__table__),
    ("note_tags", NoteTag.__table__),
    ("comments", Comment.__table__),
    ("attachments", Attachment.__table__),
    ("processing_jobs", ProcessingJob.__table__),
    ("app_settings", AppSetting.__table__),
)
TABLE_BY_KEY = dict(TABLE_SPECS)
KEY_BY_TABLE = {table.name: key for key, table in TABLE_SPECS}

# Tables that did not exist in older backups and therefore may be absent.
OPTIONAL_KEYS = frozenset({"note_date_refs", "processing_jobs"})

# Reverse dependency order.  Auth tables are cleared because their rows are
# not part of a backup and would otherwise block deleting restored users.
CLEAR_ORDER = (
    AppSetting.__table__,
    ProcessingJob.__table__,
    Attachment.__table__,
    Comment.__table__,
    NoteTag.__table__,
    Tag.__table__,
    NoteDateRef.__table__,
    Note.__table__,
    SpaceMember.__table__,
    Space.__table__,
    User.__table__,
)
AUTH_STATE_TABLES = (
    RegistrationInvite.__table__,
    PasswordResetToken.__table__,
    AuthSession.__table__,
)


class RestoreError(Exception):
    """Archive or target-state problem detected before writing."""


@dataclass
class MediaEntry:
    member: str
    relative: PurePosixPath
    size: int


@dataclass
class RestorePlan:
    rows: dict[str, list[dict[str, Any]]]
    media: list[MediaEntry]
    warnings: list[str] = field(default_factory=list)
    user_space_links: list[tuple[uuid.UUID, uuid.UUID]] = field(default_factory=list)

    @property
    def media_bytes(self) -> int:
        return sum(entry.size for entry in self.media)


def _editable_columns(table: sa.Table) -> list[sa.Column]:
    return [column for column in table.columns if column.computed is None]


def _safe_media_relative(member: str) -> PurePosixPath:
    if "\x00" in member:
        raise RestoreError(f"unsafe archive member {member!r}: NUL byte")
    if "\\" in member:
        raise RestoreError(f"unsafe archive member {member!r}: backslash")
    if member.startswith("/") or PurePosixPath(member).is_absolute():
        raise RestoreError(f"unsafe archive member {member!r}: absolute path")
    path = PurePosixPath(member)
    if len(path.parts) < 2 or path.parts[0] != "media":
        raise RestoreError(f"unsafe archive member {member!r}: expected below media/")
    relative = PurePosixPath(*path.parts[1:])
    if not relative.parts or any(part in {"", ".", ".."} for part in relative.parts):
        raise RestoreError(f"unsafe archive member {member!r}: path traversal")
    if os.name == "nt":
        invalid = set('<>:"|?*')
        reserved = {"CON", "PRN", "AUX", "NUL"}
        reserved.update(f"COM{index}" for index in range(1, 10))
        reserved.update(f"LPT{index}" for index in range(1, 10))
        for part in relative.parts:
            if any(ord(character) < 32 for character in part):
                raise RestoreError(
                    f"unsafe archive member {member!r}: control character"
                )
            if any(character in invalid for character in part) or part.endswith((" ", ".")):
                raise RestoreError(
                    f"unsafe archive member {member!r}: invalid character for this filesystem"
                )
            if part.split(".", 1)[0].upper() in reserved:
                raise RestoreError(
                    f"unsafe archive member {member!r}: reserved device name"
                )
    elif any(ord(character) < 32 for part in relative.parts for character in part):
        raise RestoreError(f"unsafe archive member {member!r}: control character")
    return relative


def _coerce_value(table_name: str, column: sa.Column, value: Any) -> Any:
    if value is None:
        return None
    column_type = column.type
    try:
        if isinstance(column_type, sa.Uuid):
            return value if isinstance(value, uuid.UUID) else uuid.UUID(str(value))
        if isinstance(column_type, sa.DateTime):
            return value if isinstance(value, datetime) else datetime.fromisoformat(str(value))
        if isinstance(column_type, sa.Date):
            return value if isinstance(value, date) else date.fromisoformat(str(value))
        if isinstance(column_type, sa.Time):
            return value if isinstance(value, time) else time.fromisoformat(str(value))
        if isinstance(column_type, sa.Boolean):
            if not isinstance(value, bool):
                raise TypeError("expected a JSON boolean")
            return value
        if isinstance(column_type, sa.Integer):
            if isinstance(value, bool):
                raise TypeError("expected an integer, not a boolean")
            return int(value)
        if isinstance(column_type, sa.Float):
            if isinstance(value, bool):
                raise TypeError("expected a number, not a boolean")
            return float(value)
        if isinstance(column_type, sa.String) and not isinstance(value, str):
            raise TypeError("expected a string")
    except (TypeError, ValueError) as exc:
        raise RestoreError(
            f"{table_name}.{column.name} has an invalid value {value!r}: {exc}"
        ) from exc
    return value


def _required_columns(table: sa.Table) -> set[str]:
    return {
        column.name
        for column in _editable_columns(table)
        if not column.nullable
        and column.default is None
        and column.server_default is None
        and column.computed is None
    }


def _normalize_rows(key: str, table: sa.Table, raw_rows: Any) -> list[dict[str, Any]]:
    if not isinstance(raw_rows, list):
        raise RestoreError(f"data.json[{key!r}] must be a list")
    editable = {column.name: column for column in _editable_columns(table)}
    ignored = {
        column.name for column in table.columns if column.computed is not None
    }
    required = _required_columns(table)
    rows: list[dict[str, Any]] = []
    for index, raw in enumerate(raw_rows):
        if not isinstance(raw, dict):
            raise RestoreError(f"data.json[{key!r}][{index}] must be an object")
        unknown = set(raw) - set(editable) - ignored
        if unknown:
            raise RestoreError(
                f"data.json[{key!r}][{index}] has unknown columns: "
                + ", ".join(sorted(unknown))
            )
        row = {
            name: _coerce_value(key, editable[name], value)
            for name, value in raw.items()
            if name in editable
        }
        if key == "users" and not row.get("password_hash"):
            row["password_hash"] = UNUSABLE_PASSWORD_HASH
        missing = required - set(row)
        if missing:
            raise RestoreError(
                f"data.json[{key!r}][{index}] is missing required columns: "
                + ", ".join(sorted(missing))
            )
        rows.append(row)
    return rows


def _check_primary_keys(key: str, table: sa.Table, rows: list[dict[str, Any]]) -> None:
    pk_names = [column.name for column in table.primary_key.columns]
    seen: set[tuple[Any, ...]] = set()
    for index, row in enumerate(rows):
        marker = tuple(row.get(name) for name in pk_names)
        if marker in seen:
            raise RestoreError(
                f"data.json[{key!r}][{index}] duplicates primary key {marker!r}"
            )
        seen.add(marker)


def _validate_references(rows: dict[str, list[dict[str, Any]]]) -> None:
    for key, table in TABLE_SPECS:
        for column in table.columns:
            for foreign_key in column.foreign_keys:
                target_key = KEY_BY_TABLE.get(foreign_key.column.table.name)
                if target_key is None:
                    continue
                target_column = foreign_key.column.name
                available = {
                    row.get(target_column) for row in rows.get(target_key, [])
                }
                for index, row in enumerate(rows.get(key, [])):
                    value = row.get(column.name)
                    if value is not None and value not in available:
                        raise RestoreError(
                            f"data.json[{key!r}][{index}].{column.name}={value!r} "
                            f"does not reference {target_key}.{target_column}"
                        )


def _load_data(
    archive: zipfile.ZipFile,
) -> tuple[dict[str, list[dict[str, Any]]], set[str]]:
    try:
        raw = archive.read(DATA_MEMBER)
    except KeyError as exc:
        raise RestoreError(f"archive does not contain {DATA_MEMBER}") from exc
    except (OSError, RuntimeError) as exc:
        raise RestoreError(f"cannot read {DATA_MEMBER} from archive: {exc}") from exc
    try:
        data = json.loads(raw.decode("utf-8"))
    except (UnicodeDecodeError, json.JSONDecodeError) as exc:
        raise RestoreError(f"{DATA_MEMBER} is not valid UTF-8 JSON: {exc}") from exc
    if not isinstance(data, dict):
        raise RestoreError(f"{DATA_MEMBER} must contain a JSON object")
    unknown = set(data) - set(TABLE_BY_KEY)
    if unknown:
        raise RestoreError(
            f"{DATA_MEMBER} has unsupported top-level keys: " + ", ".join(sorted(unknown))
        )
    rows: dict[str, list[dict[str, Any]]] = {}
    for key, table in TABLE_SPECS:
        raw_rows = data.get(key)
        if raw_rows is None:
            if key not in OPTIONAL_KEYS:
                raise RestoreError(f"{DATA_MEMBER} is missing the {key!r} table")
            raw_rows = []
        normalized = _normalize_rows(key, table, raw_rows)
        _check_primary_keys(key, table, normalized)
        rows[key] = normalized
    _validate_references(rows)
    return rows, set(data)


def _read_media(
    archive: zipfile.ZipFile,
    media_dir: Path,
    *,
    overwrite_media: bool,
) -> tuple[list[MediaEntry], set[str]]:
    media: list[MediaEntry] = []
    seen: set[str] = set()
    seen_data = False
    root = media_dir.resolve()
    conflicts: list[str] = []
    for info in archive.infolist():
        member = info.filename
        if member == DATA_MEMBER:
            if seen_data:
                raise RestoreError(f"archive contains {DATA_MEMBER} more than once")
            seen_data = True
            continue
        if info.is_dir():
            if member not in {MEDIA_PREFIX, MEDIA_PREFIX.rstrip("/")}:
                # Directory entries are ignored, but still have to be safe.
                _safe_media_relative(member.rstrip("/") + "/placeholder")
            continue
        if not member.startswith(MEDIA_PREFIX):
            raise RestoreError(f"unexpected archive member {member!r}")
        relative = _safe_media_relative(member)
        mode = info.external_attr >> 16
        if stat.S_ISLNK(mode):
            raise RestoreError(f"archive member {member!r} is a symlink")
        rel_posix = relative.as_posix()
        if rel_posix in seen:
            raise RestoreError(f"archive member {member!r} appears more than once")
        seen.add(rel_posix)
        destination = (root / Path(*relative.parts)).resolve()
        if root not in destination.parents:
            raise RestoreError(f"archive member {member!r} escapes the media directory")
        if destination.exists() and not overwrite_media:
            conflicts.append(str(destination))
        media.append(MediaEntry(member=member, relative=relative, size=info.file_size))
    if not seen_data:
        raise RestoreError(f"archive does not contain {DATA_MEMBER}")
    if conflicts:
        preview = "\n  ".join(conflicts[:10])
        more = "" if len(conflicts) <= 10 else f"\n  ... {len(conflicts) - 10} more"
        raise RestoreError(
            "media destinations already exist (pass --overwrite-media to replace):\n  "
            + preview
            + more
        )
    return media, seen


def _attachment_media_warnings(
    rows: dict[str, list[dict[str, Any]]], media_names: set[str]
) -> list[str]:
    warnings: list[str] = []
    for index, row in enumerate(rows.get("attachments", [])):
        for column in ("storage_key", "thumb_storage_key"):
            value = row.get(column)
            if value and str(value) not in media_names:
                warnings.append(
                    f"attachments[{index}].{column}={value!r} has no file under media/"
                )
    return warnings


def _validate_archive(
    archive_path: Path,
    media_dir: Path,
    *,
    overwrite_media: bool,
) -> RestorePlan:
    if not archive_path.is_file():
        raise RestoreError(f"backup archive not found: {archive_path}")
    try:
        archive = zipfile.ZipFile(archive_path)
    except (OSError, zipfile.BadZipFile) as exc:
        raise RestoreError(f"cannot open backup archive {archive_path}: {exc}") from exc
    with archive:
        rows, present_keys = _load_data(archive)
        media, media_names = _read_media(
            archive,
            media_dir,
            overwrite_media=overwrite_media,
        )
    warnings = _attachment_media_warnings(rows, media_names)
    for key in sorted(OPTIONAL_KEYS - present_keys):
        warnings.append(f"{key!r} was absent from data.json and treated as empty")
    links: list[tuple[uuid.UUID, uuid.UUID]] = []
    for row in rows.get("users", []):
        user_id = row.get("id")
        space_id = row.get("telegram_active_space_id")
        if user_id is not None and space_id is not None:
            links.append((user_id, space_id))
    return RestorePlan(rows=rows, media=media, warnings=warnings, user_space_links=links)


def _print_plan(plan: RestorePlan, archive_path: Path, media_dir: Path, *, replace: bool) -> None:
    print(f"Archive: {archive_path}")
    print(f"Media directory: {media_dir}")
    print(f"Mode: {'replace existing rows' if replace else 'insert into empty tables'}")
    print("Rows:")
    for key, _ in TABLE_SPECS:
        print(f"  {key:16} {len(plan.rows.get(key, [])):>8}")
    total = sum(len(rows) for rows in plan.rows.values())
    print(f"  {'total':16} {total:>8}")
    print(f"Media files: {len(plan.media)} ({plan.media_bytes} bytes)")
    if plan.warnings:
        print("Warnings:")
        for warning in plan.warnings:
            print(f"  - {warning}")


async def _nonempty_tables(session: AsyncSession) -> dict[str, int]:
    counts: dict[str, int] = {}
    for key, table in TABLE_SPECS:
        count = await session.scalar(select(func.count()).select_from(table))
        if count:
            counts[key] = int(count)
    return counts


async def _clear_existing(session: AsyncSession) -> None:
    # Break the users <-> spaces cycle before deleting either side.
    await session.execute(update(User.__table__).values(telegram_active_space_id=None))
    for table in AUTH_STATE_TABLES:
        await session.execute(delete(table))
    for table in CLEAR_ORDER:
        await session.execute(delete(table))


def _copy_media(
    archive_path: Path,
    media: Iterable[MediaEntry],
    media_dir: Path,
    *,
    overwrite_media: bool,
) -> int:
    """Copy media entries, refusing to replace files unless explicitly allowed."""
    media_dir.mkdir(parents=True, exist_ok=True)
    copied = 0
    with zipfile.ZipFile(archive_path) as archive:
        for entry in media:
            destination = media_dir.joinpath(*entry.relative.parts)
            destination.parent.mkdir(parents=True, exist_ok=True)
            if overwrite_media:
                temporary = tempfile.NamedTemporaryFile(
                    dir=destination.parent, delete=False, suffix=".restore-tmp"
                )
                temporary_path = Path(temporary.name)
                try:
                    with archive.open(entry.member) as source, temporary:
                        shutil.copyfileobj(source, temporary)
                    os.replace(temporary_path, destination)
                except BaseException:
                    temporary_path.unlink(missing_ok=True)
                    raise
            else:
                try:
                    target = destination.open("xb")
                except FileExistsError as exc:
                    raise RestoreError(
                        f"media file appeared during restore: {destination}"
                    ) from exc
                try:
                    with archive.open(entry.member) as source, target:
                        shutil.copyfileobj(source, target)
                except BaseException:
                    target.close()
                    destination.unlink(missing_ok=True)
                    raise
            copied += 1
    return copied


async def _insert_rows(session: AsyncSession, plan: RestorePlan) -> None:
    for key, table in TABLE_SPECS:
        rows = plan.rows.get(key, [])
        if not rows:
            continue
        # telegram_active_space_id is filled after spaces exist.
        if key == "users":
            rows = [
                {name: value for name, value in row.items() if name != "telegram_active_space_id"}
                for row in rows
            ]
        # Group by key signature so SQLAlchemy can use consistent executemany
        # statements even when an older backup omits newer columns.
        groups: dict[tuple[str, ...], list[dict[str, Any]]] = {}
        for row in rows:
            groups.setdefault(tuple(sorted(row)), []).append(row)
        for group in groups.values():
            await session.execute(insert(table), group)


async def _link_users_to_spaces(
    session: AsyncSession, links: list[tuple[uuid.UUID, uuid.UUID]]
) -> None:
    users = User.__table__
    for user_id, space_id in links:
        await session.execute(
            update(users)
            .where(users.c.id == user_id)
            .values(telegram_active_space_id=space_id)
        )


async def _apply_restore(
    plan: RestorePlan,
    archive_path: Path,
    media_dir: Path,
    *,
    replace: bool,
    overwrite_media: bool,
) -> None:
    async with AsyncSession(bind=engine, expire_on_commit=False) as session:
        async with session.begin():
            if replace:
                await _clear_existing(session)
            else:
                counts = await _nonempty_tables(session)
                if counts:
                    detail = ", ".join(f"{key}={count}" for key, count in counts.items())
                    raise RestoreError(
                        "target tables are not empty "
                        f"({detail}); pass --replace to overwrite them"
                    )
            await _insert_rows(session, plan)
            await _link_users_to_spaces(session, plan.user_space_links)
            _copy_media(
                archive_path,
                plan.media,
                media_dir,
                overwrite_media=overwrite_media,
            )


def _parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Validate and restore a journal backup archive.",
        epilog=(
            "Without --yes this command is a dry run: it validates the archive "
            "and prints the plan without connecting to the database. Use "
            "DATABASE_URL and MEDIA_DIR to target a different environment."
        ),
    )
    parser.add_argument("archive", type=Path, help="backup .zip produced by the admin endpoint")
    parser.add_argument(
        "--dry-run",
        action="store_true",
        help="validate only; never connect to the database (same as omitting --yes)",
    )
    parser.add_argument(
        "--yes",
        action="store_true",
        help="confirm and apply the restore (required; no interactive prompt)",
    )
    parser.add_argument(
        "--replace",
        action="store_true",
        help="clear journal rows and transient auth state before inserting (destructive)",
    )
    parser.add_argument(
        "--overwrite-media",
        action="store_true",
        help="replace existing media files instead of refusing to restore",
    )
    parser.add_argument(
        "--media-dir",
        type=Path,
        default=None,
        help="override MEDIA_DIR (the directory that will receive media/)",
    )
    args = parser.parse_args(argv)
    if args.dry_run and args.yes:
        parser.error("--dry-run cannot be combined with --yes")
    return args


def main(argv: list[str] | None = None) -> int:
    args = _parse_args(argv)
    media_dir = args.media_dir if args.media_dir is not None else Path(get_settings().media_dir)
    try:
        plan = _validate_archive(
            args.archive,
            media_dir,
            overwrite_media=args.overwrite_media,
        )
    except RestoreError as exc:
        print(f"error: {exc}", file=sys.stderr)
        return 2

    _print_plan(plan, args.archive, media_dir, replace=args.replace)
    if not args.yes:
        print("\nValidation passed. No changes were made.")
        if not args.dry_run:
            print("Re-run with --yes to apply the restore.")
        return 0

    try:
        asyncio.run(
            _apply_restore(
                plan,
                args.archive,
                media_dir,
                replace=args.replace,
                overwrite_media=args.overwrite_media,
            )
        )
    except RestoreError as exc:
        print(f"error: {exc}", file=sys.stderr)
        return 1
    except Exception as exc:  # noqa: BLE001 - surface a useful CLI failure
        print(f"restore failed: {exc}", file=sys.stderr)
        return 1

    print("\nRestore complete.")
    if plan.rows.get("users"):
        print(
            "NOTE: password hashes are not included in backups. Restored users "
            "must use the password-reset flow before signing in."
        )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
