"""Environment-driven application configuration."""

from __future__ import annotations

import base64
import hashlib
import re
from functools import lru_cache
from pathlib import Path
from urllib.parse import urlsplit

from pydantic import Field, ValidationError, field_validator, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

_DEFAULT_SECRET = "dev-only-secret-change-me"
_DEFAULT_DATABASE_URL = "postgresql://journal:journal@postgres:5432/journal"

_PLACEHOLDER_SECRETS = frozenset(
    {
        "",
        _DEFAULT_SECRET,
        "change-this-fernet-key-before-deploying",
        "replace-with-a-real-random-32-byte-fernet-key",
        "replace-me",
        "changeme",
    }
)
_WEAK_DATABASE_PASSWORDS = frozenset(
    {
        "",
        "journal",
        "postgres",
        "password",
        "changeme",
        "change-me",
        "secret",
        "replace-with-a-strong-db-password",
    }
)
_MIN_SECRET_LENGTH = 32

_DEFAULT_AI_ALLOWED_HOSTS = (
    "localhost,127.0.0.0/8,10.0.0.0/8,172.16.0.0/12,192.168.0.0/16,"
    "::1/128,fc00::/7"
)


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=Path(__file__).resolve().parents[2] / ".env",
        env_file_encoding="utf-8",
        case_sensitive=False,
        extra="ignore",
    )

    environment: str = "development"
    database_url: str = _DEFAULT_DATABASE_URL
    app_secret_key: str = _DEFAULT_SECRET
    allow_registration: bool = False
    max_upload_mb: int = 25
    max_files_per_note: int = 12
    storage_quota_mb: int = 0
    auth_rate_limit_per_minute: int = 10
    worker_concurrency: int = 2
    cookie_secure: bool = False
    forwarded_allow_ips: str = ""
    docs_enabled: bool = False
    log_level: str = "INFO"
    ai_http_timeout: float = 180.0
    ai_allowed_hosts: str = _DEFAULT_AI_ALLOWED_HOSTS
    media_dir: str = "/data/media"
    telegram_bot_token: str = ""
    geocode_user_agent: str = "DailyJournalApp/1.0 (self-hosted)"

    default_text_provider: str = "openai_compatible"
    default_text_base_url: str = ""
    default_text_api_key: str = ""
    default_text_model: str = ""
    default_text_json_mode: str = "auto"

    default_audio_provider: str = "openai_compatible_audio"
    default_audio_base_url: str = ""
    default_audio_api_key: str = ""
    default_audio_model: str = ""
    default_audio_language: str = ""
    default_text_custom_headers: dict[str, str] = Field(default_factory=dict)
    default_audio_custom_headers: dict[str, str] = Field(default_factory=dict)

    @field_validator(
        "environment",
        "default_text_provider",
        "default_audio_provider",
        "default_text_json_mode",
        "log_level",
    )
    @classmethod
    def _lower(cls, value: str) -> str:
        return value.strip().lower()

    @model_validator(mode="after")
    def _validate_production(self) -> Settings:
        if self.environment != "production":
            return self

        secret = self.app_secret_key.strip()
        if secret in _PLACEHOLDER_SECRETS or len(secret) < _MIN_SECRET_LENGTH:
            raise ValueError(
                "APP_SECRET_KEY must be set to a real value of at least "
                f"{_MIN_SECRET_LENGTH} characters in production; generate one with "
                '`python -c "from cryptography.fernet import Fernet; '
                'print(Fernet.generate_key().decode())"`.'
            )

        if "database_url" not in self.model_fields_set:
            raise ValueError(
                "DATABASE_URL must be set explicitly in production "
                "(for example postgresql://journal:<strong-password>@postgres:5432/journal)."
            )

        password = self._database_password()
        if password in _WEAK_DATABASE_PASSWORDS:
            raise ValueError(
                "DATABASE_URL must contain a strong, non-default database password in production."
            )

        return self

    def _database_password(self) -> str:
        try:
            return urlsplit(self.database_url).password or ""
        except ValueError:
            return ""

    @property
    def is_production(self) -> bool:
        return self.environment == "production"

    @property
    def forwarded_allow_ips_list(self) -> list[str]:
        return [
            item.strip() for item in re.split(r"[,\s]+", self.forwarded_allow_ips) if item.strip()
        ]

    @property
    def sqlalchemy_database_url(self) -> str:
        url = self.database_url.strip()
        if url.startswith("postgresql+asyncpg://"):
            return url
        if url.startswith("postgresql://"):
            return "postgresql+asyncpg://" + url[len("postgresql://") :]
        if url.startswith("postgres://"):
            return "postgresql+asyncpg://" + url[len("postgres://") :]
        return url

    @property
    def asyncpg_dsn(self) -> str:
        """Return DATABASE_URL normalized to a DSN asyncpg accepts."""
        url = self.database_url.strip()
        for prefix in (
            "postgresql+asyncpg://",
            "postgresql+psycopg://",
            "postgres+asyncpg://",
            "postgres://",
        ):
            if url.startswith(prefix):
                return "postgresql://" + url[len(prefix) :]
        return url

    @property
    def fernet_key(self) -> bytes:
        key = self.app_secret_key.strip()
        try:
            raw = base64.urlsafe_b64decode(key.encode("ascii"))
            if len(raw) == 32:
                return key.encode("ascii")
        except Exception:
            pass
        return base64.urlsafe_b64encode(hashlib.sha256(key.encode("utf-8")).digest())

    @property
    def max_upload_bytes(self) -> int:
        return self.max_upload_mb * 1024 * 1024


@lru_cache
def get_settings() -> Settings:
    try:
        return Settings()
    except ValidationError as exc:
        # Do not echo input values (they include secrets) into startup logs.
        details = "; ".join(
            f"{'.'.join(str(part) for part in error['loc']) or 'config'}: {error['msg']}"
            for error in exc.errors(include_input=False, include_url=False)
        )
        raise RuntimeError(f"Invalid application configuration: {details}") from exc
    except Exception as exc:  # malformed env file, unreadable settings source, ...
        raise RuntimeError(f"Invalid application configuration: {exc}") from exc
