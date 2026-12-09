"""FastAPI app: API + built SPA + lifespan-owned job worker and optional Telegram bot."""

from __future__ import annotations

import asyncio
import logging
import os
import tempfile
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI, HTTPException, Request, Response
from fastapi.responses import FileResponse
from sqlalchemy import text
from uvicorn.middleware.proxy_headers import ProxyHeadersMiddleware

from app.api.v1.router import api_router
from app.bot.runner import run_bot
from app.config import get_settings
from app.db.base import SessionLocal, engine
from app.security.sessions import prune_expired_sessions_on_startup
from app.services.server_ai_settings import load_server_ai_settings
from app.worker.runner import reset_stuck_jobs, worker_loop

_STATIC_CANDIDATES = (
    Path(__file__).resolve().parents[2] / "frontend" / "dist",  # repo checkout
    Path(__file__).resolve().parents[1] / "frontend" / "dist",  # /app/frontend/dist in Docker
)
STATIC_DIR = next((path for path in _STATIC_CANDIDATES if path.is_dir()), _STATIC_CANDIDATES[0])

_TELEGRAM_POLL_LOCK_KEY = 0x54454C45  # "TELE"
_HEALTH_DB_TIMEOUT = 5.0

_SECURITY_POLICY = (
    "default-src 'self'; base-uri 'self'; object-src 'none'; frame-ancestors 'none'; "
    "form-action 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; "
    "img-src 'self' data: blob: https://*.tile.openstreetmap.org; "
    "media-src 'self' blob:; connect-src 'self'; font-src 'self' data:"
)
_PDF_SECURITY_POLICY = "sandbox"
_DOCS_SECURITY_POLICY = (
    "default-src 'self'; base-uri 'self'; object-src 'none'; frame-ancestors 'none'; "
    "form-action 'self'; script-src 'self' https://cdn.jsdelivr.net; "
    "style-src 'self' 'unsafe-inline' https://cdn.jsdelivr.net; "
    "img-src 'self' data: https://fastapi.tiangolo.com; "
    "font-src 'self' data: https://cdn.jsdelivr.net; connect-src 'self'"
)
_DOC_PATHS = frozenset({"docs", "redoc", "openapi.json"})

logger = logging.getLogger("app")
settings = get_settings()


def _configure_logging() -> None:
    level_name = (settings.log_level or "INFO").strip().upper()
    level = getattr(logging, level_name, logging.INFO)
    logging.basicConfig(
        level=level,
        format="%(asctime)s %(levelname)s [%(name)s] %(message)s",
    )
    logging.getLogger("app").setLevel(level)
    # httpx INFO lines include full request URLs (Telegram bot tokens, AI keys in query).
    logging.getLogger("httpx").setLevel(max(level, logging.WARNING))
    logging.getLogger("httpcore").setLevel(max(level, logging.WARNING))


_configure_logging()


def _warn_insecure_cookie_settings() -> None:
    if settings.is_production and not settings.cookie_secure:
        logger.warning(
            "COOKIE_SECURE is disabled while ENVIRONMENT=production: session cookies "
            "can be sent over plain HTTP. Set COOKIE_SECURE=true and serve the app "
            "behind HTTPS."
        )


async def _acquire_telegram_lock():
    """Take a Postgres session advisory lock so only one replica polls Telegram."""
    try:
        connection = await engine.connect()
        # Keep the session-level advisory lock without holding an idle transaction.
        await connection.execution_options(isolation_level="AUTOCOMMIT")
    except Exception:
        logger.exception("Could not connect to Postgres for the Telegram polling lock")
        return None
    try:
        result = await connection.execute(
            text("SELECT pg_try_advisory_lock(:key)"), {"key": _TELEGRAM_POLL_LOCK_KEY}
        )
        acquired = bool(result.scalar())
    except Exception:
        logger.exception("Could not acquire the Telegram polling lock")
        await connection.close()
        return None
    if not acquired:
        await connection.close()
        return None
    return connection


async def _release_telegram_lock(connection) -> None:
    try:
        await connection.execute(
            text("SELECT pg_advisory_unlock(:key)"), {"key": _TELEGRAM_POLL_LOCK_KEY}
        )
    except Exception:
        logger.warning("Could not release the Telegram polling lock", exc_info=True)
    finally:
        await connection.close()


async def _check_database() -> None:
    async with SessionLocal() as db:
        await db.execute(text("SELECT 1"))


def _describe_dir(path: Path) -> str:
    """Owner and mode of the media root, so the log names the actual fix."""
    try:
        status = path.stat()
    except OSError:
        return "ownership unknown"
    return f"owned by uid={status.st_uid} gid={status.st_gid} mode={status.st_mode & 0o777:o}"


_ID_GETTERS = ("geteuid", "getegid")


def _describe_process() -> str:
    """Effective uid/gid; unmapped on platforms that have no such concept (Windows dev)."""
    getters = [getattr(os, name, None) for name in _ID_GETTERS]
    if getters[0] is None or getters[1] is None:
        return "running as an unmapped user"
    return f"running as uid={getters[0]()} gid={getters[1]()}"


def _check_media() -> None:
    root = Path(settings.media_dir)
    if not root.is_dir():
        raise OSError(f"Media directory {root} does not exist")
    try:
        with tempfile.NamedTemporaryFile(prefix=".health-", dir=root, delete=True) as handle:
            handle.write(b"ok")
            handle.flush()
    except OSError as exc:
        raise OSError(
            f"{exc}: {root} is not writable by this process "
            f"({_describe_process()}; directory {_describe_dir(root)}). "
            "Set PUID/PGID to the uid/gid that owns the mounted directory, or chown the "
            "directory to the container user."
        ) from exc


async def _check_media_at_startup() -> None:
    """Surface an unwritable media mount at boot instead of on the first upload."""
    try:
        await asyncio.to_thread(_check_media)
    except OSError as exc:
        logger.error("Media storage is not writable: %s", exc)


@asynccontextmanager
async def lifespan(_: FastAPI):
    _warn_insecure_cookie_settings()
    await _check_media_at_startup()
    async with SessionLocal() as db:
        await load_server_ai_settings(db)
    await reset_stuck_jobs()
    await prune_expired_sessions_on_startup()
    workers = max(1, settings.worker_concurrency)
    worker_tasks = [asyncio.create_task(worker_loop()) for _ in range(workers)]

    bot_lock = await _acquire_telegram_lock()
    bot_task: asyncio.Task | None = None
    if bot_lock is None:
        logger.warning(
            "Telegram polling lock is held by another app replica (or Postgres is "
            "unavailable); this replica will not poll Telegram."
        )
    else:
        logger.info("Telegram polling lock acquired; starting the bot on this replica")
        bot_task = asyncio.create_task(run_bot())

    tasks = [*worker_tasks, *([bot_task] if bot_task is not None else [])]
    try:
        yield
    finally:
        for task in tasks:
            task.cancel()
        await asyncio.gather(*tasks, return_exceptions=True)
        if bot_lock is not None:
            await _release_telegram_lock(bot_lock)


app = FastAPI(
    title="Journaling API",
    version="1.0.0",
    description="Self-hosted daily journal with Postgres-backed AI jobs.",
    lifespan=lifespan,
    docs_url="/docs" if settings.docs_enabled else None,
    redoc_url="/redoc" if settings.docs_enabled else None,
    openapi_url="/openapi.json" if settings.docs_enabled else None,
)

trusted_proxies = settings.forwarded_allow_ips_list
if trusted_proxies:
    app.add_middleware(ProxyHeadersMiddleware, trusted_hosts=trusted_proxies)

app.include_router(api_router)


@app.middleware("http")
async def security_headers(request: Request, call_next):
    response = await call_next(request)
    content_type = response.headers.get("content-type", "").split(";", 1)[0].strip().lower()
    path = request.url.path
    if path.startswith("/api/v1/attachments/") and content_type == "application/pdf":
        response.headers["Content-Security-Policy"] = _PDF_SECURITY_POLICY
        response.headers["X-Frame-Options"] = "SAMEORIGIN"
    else:
        policy = _SECURITY_POLICY
        if settings.docs_enabled and path in {"/docs", "/redoc"}:
            policy = _DOCS_SECURITY_POLICY
        response.headers.setdefault("Content-Security-Policy", policy)
        response.headers.setdefault("X-Frame-Options", "DENY")
    response.headers.setdefault("X-Content-Type-Options", "nosniff")
    response.headers.setdefault("Referrer-Policy", "strict-origin-when-cross-origin")
    return response


@app.get("/api/v1/health", tags=["system"])
async def health(response: Response) -> dict:
    database, media = await asyncio.gather(
        asyncio.wait_for(_check_database(), timeout=_HEALTH_DB_TIMEOUT),
        asyncio.to_thread(_check_media),
        return_exceptions=True,
    )
    checks = {
        "database": "error" if isinstance(database, BaseException) else "ok",
        "media": "error" if isinstance(media, BaseException) else "ok",
    }
    if isinstance(database, BaseException):
        logger.warning("Health check: database unavailable: %s", database)
    if isinstance(media, BaseException):
        logger.warning("Health check: media directory not writable: %s", media)
    healthy = all(value == "ok" for value in checks.values())
    if not healthy:
        response.status_code = 503
    return {"status": "ok" if healthy else "unavailable", "checks": checks}


@app.get("/{full_path:path}", include_in_schema=False)
async def spa_fallback(full_path: str):
    if full_path.startswith("api/"):
        raise HTTPException(status_code=404, detail="Not found")
    if not settings.docs_enabled and full_path in _DOC_PATHS:
        raise HTTPException(status_code=404, detail="Not found")
    candidate = (STATIC_DIR / full_path).resolve()
    if candidate.is_file() and STATIC_DIR.resolve() in candidate.parents:
        return FileResponse(candidate)
    index = STATIC_DIR / "index.html"
    if index.is_file():
        return FileResponse(index)
    raise HTTPException(status_code=404, detail="Frontend build not present")
