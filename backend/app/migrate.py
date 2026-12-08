"""Serialize Alembic migrations across app replicas with a Postgres advisory lock."""

from __future__ import annotations

import asyncio
import subprocess
import sys

import asyncpg

from app.config import get_settings

LOCK_KEY = 947213502
_CONNECT_ATTEMPTS = 30
_CONNECT_TIMEOUT = 5


async def main() -> int:
    dsn = get_settings().asyncpg_dsn
    connection = None
    last_error: Exception | None = None
    for _ in range(_CONNECT_ATTEMPTS):
        try:
            connection = await asyncpg.connect(dsn=dsn, timeout=_CONNECT_TIMEOUT)
            break
        except Exception as exc:  # database may still be starting
            last_error = exc
            await asyncio.sleep(1)
    if connection is None:
        print(f"Could not connect to the database: {last_error}", file=sys.stderr)
        return 1
    try:
        print("Waiting for the migration advisory lock...")
        await connection.execute("SELECT pg_advisory_lock($1::bigint)", LOCK_KEY)
        print("Migration lock acquired")
        completed = subprocess.run(["alembic", "upgrade", "head"], check=False)
        if completed.returncode != 0:
            print(
                f"Database migrations failed with exit code {completed.returncode}",
                file=sys.stderr,
            )
        return completed.returncode
    finally:
        try:
            await connection.execute("SELECT pg_advisory_unlock($1::bigint)", LOCK_KEY)
        finally:
            await connection.close()


if __name__ == "__main__":
    raise SystemExit(asyncio.run(main()))
