"""Global key/value server settings backed by the ``app_settings`` table."""

from __future__ import annotations

from typing import Any

from sqlalchemy import func, select
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.models import AppSetting


async def get_setting(db: AsyncSession, key: str, default: Any = None) -> Any:
    value = await db.scalar(select(AppSetting.value).where(AppSetting.key == key))
    return default if value is None else value


async def set_setting(db: AsyncSession, key: str, value: Any) -> None:
    stmt = pg_insert(AppSetting).values(key=key, value=value)
    stmt = stmt.on_conflict_do_update(
        index_elements=[AppSetting.key],
        set_={"value": stmt.excluded.value, "updated_at": func.now()},
    )
    await db.execute(stmt)
    await db.flush()
