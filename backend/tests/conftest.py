import asyncio
import os
import shutil
import tempfile

os.environ.setdefault("TESTING", "1")
os.environ.setdefault(
    "DATABASE_URL",
    os.environ.get("TEST_DATABASE_URL", "postgresql://journal:journal@localhost:55432/journal"),
)
os.environ.setdefault("APP_SECRET_KEY", "test-secret-key")
MEDIA_DIR = os.environ.get("MEDIA_DIR")
if MEDIA_DIR is None:
    MEDIA_DIR = tempfile.mkdtemp(prefix="journal-media-")
    os.environ["MEDIA_DIR"] = MEDIA_DIR
os.environ.setdefault("ALLOW_REGISTRATION", "true")
os.environ.setdefault("ENVIRONMENT", "development")
os.environ.setdefault("AI_ALLOWED_HOSTS", "127.0.0.1,localhost")
os.environ.setdefault("AUTH_RATE_LIMIT_PER_MINUTE", "0")

import httpx
import pytest
import pytest_asyncio
from sqlalchemy import text

import app.db.models  # noqa: F401  -- register every table in Base.metadata
from app.db.base import Base, SessionLocal, engine
from app.main import app
from app.services.server_ai_settings import _apply as _apply_server_ai
from app.services.server_ai_settings import effective_server_ai_settings
from tests.mock_ai import start as start_mock_ai
from tests.mock_ai import state as mock_state

TABLES = [table.name for table in Base.metadata.sorted_tables if table.name != "alembic_version"]
TRUNCATE = f"TRUNCATE {', '.join(TABLES)} RESTART IDENTITY CASCADE"
_ENV_SERVER_AI = effective_server_ai_settings()


@pytest.fixture(scope="session", autouse=True)
def _temp_media():
    yield
    shutil.rmtree(MEDIA_DIR, ignore_errors=True)


@pytest.fixture(scope="session", autouse=True)
def _schema():
    async def create():
        async with engine.begin() as conn:
            await conn.run_sync(Base.metadata.drop_all)
            await conn.run_sync(Base.metadata.create_all)
        await engine.dispose()

    asyncio.run(create())
    yield
    asyncio.run(engine.dispose())


@pytest_asyncio.fixture(autouse=True)
async def _clean():
    async with engine.begin() as conn:
        await conn.execute(text(TRUNCATE))
    _apply_server_ai(_ENV_SERVER_AI)
    yield


@pytest.fixture(scope="session")
def ai_server():
    server = start_mock_ai()
    port = server.server_address[1]
    yield f"http://127.0.0.1:{port}/v1"
    server.shutdown()


@pytest.fixture(autouse=True)
def _reset_mock():
    mock_state.reset()
    yield


@pytest_asyncio.fixture
async def client():
    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://test") as c:
        yield c


@pytest_asyncio.fixture
async def make_client():
    transport = httpx.ASGITransport(app=app)
    clients: list[httpx.AsyncClient] = []

    async def factory() -> httpx.AsyncClient:
        c = httpx.AsyncClient(transport=transport, base_url="http://test")
        clients.append(c)
        return c

    yield factory
    for c in clients:
        await c.aclose()


@pytest_asyncio.fixture
async def db():
    async with SessionLocal() as session:
        yield session
