#!/bin/sh
set -eu

echo "Applying database migrations (Postgres advisory lock)..."
python - <<'PY'
"""Serialize Alembic across app replicas with a Postgres session advisory lock."""

import asyncio
import os
import subprocess
import sys

import asyncpg

LOCK_KEY = 947213502


def database_dsn() -> str:
    url = os.environ.get("DATABASE_URL", "").strip()
    if not url:
        print("DATABASE_URL is not set; cannot apply migrations", file=sys.stderr)
        raise SystemExit(1)
    for prefix in ("postgresql+asyncpg://", "postgresql+psycopg://", "postgres+asyncpg://"):
        if url.startswith(prefix):
            url = "postgresql://" + url[len(prefix) :]
            break
    return url


async def main() -> int:
    dsn = database_dsn()
    connection = None
    last_error: Exception | None = None
    for _ in range(30):
        try:
            connection = await asyncpg.connect(dsn=dsn, timeout=5)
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
        completed = subprocess.run(
            ["alembic", "upgrade", "head"],
            check=False,
        )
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


raise SystemExit(asyncio.run(main()))
PY

exec "$@"
