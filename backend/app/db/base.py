"""Async SQLAlchemy engine, session factory and FastAPI dependency."""
from __future__ import annotations

import os
from collections.abc import AsyncIterator

from sqlalchemy import event
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine
from sqlalchemy.orm import DeclarativeBase
from sqlalchemy.pool import NullPool

from app.config import get_settings

settings = get_settings()

_engine_kwargs: dict = {"echo": False, "pool_pre_ping": True, "pool_size": 10, "max_overflow": 20}
if os.getenv("TESTING") == "1":
    _engine_kwargs = {"echo": False, "poolclass": NullPool}

engine = create_async_engine(settings.sqlalchemy_database_url, **_engine_kwargs)
SessionLocal = async_sessionmaker(engine, expire_on_commit=False, autoflush=False)


class Base(DeclarativeBase):
    pass


def request_wake_after_commit(db: AsyncSession) -> None:
    """Wake the job worker only once this session's transaction commits.

    Registering the wake-up on ``after_commit`` prevents the worker from
    claiming rows that are still invisible to other transactions.
    """
    from app.worker.runner import wake_worker

    session = db.sync_session
    if not session.info.get("wake_listener_installed"):
        session.info["wake_listener_installed"] = True

        def on_commit(_session) -> None:
            if _session.info.pop("wake_after_commit", False):
                wake_worker()

        def on_rollback(_session) -> None:
            _session.info.pop("wake_after_commit", None)

        event.listen(session, "after_commit", on_commit)
        event.listen(session, "after_rollback", on_rollback)
    session.info["wake_after_commit"] = True


async def get_db() -> AsyncIterator[AsyncSession]:
    async with SessionLocal() as session:
        try:
            yield session
        except Exception:
            await session.rollback()
            raise


async def session_scope() -> AsyncIterator[AsyncSession]:
    """Async context manager for non-FastAPI code (worker, bot)."""
    async with SessionLocal() as session:
        try:
            yield session
            await session.commit()
        except Exception:
            await session.rollback()
            raise
