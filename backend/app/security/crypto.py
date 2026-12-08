"""Fernet encryption for user-supplied third-party API keys."""

from __future__ import annotations

from cryptography.fernet import Fernet, InvalidToken

from app.config import get_settings

_fernet = Fernet(get_settings().fernet_key)


def encrypt_secret(value: str | None) -> str | None:
    if not value:
        return None
    return _fernet.encrypt(value.encode("utf-8")).decode("ascii")


def decrypt_secret(value: str | None) -> str | None:
    if not value:
        return None
    try:
        return _fernet.decrypt(value.encode("ascii")).decode("utf-8")
    except (InvalidToken, ValueError):
        return None


def mask_plain_secret(plain: str | None) -> str | None:
    if not plain:
        return None
    if len(plain) <= 8:
        return "••••"
    prefix = plain[:3] if plain.startswith("sk-") else plain[:2]
    return f"{prefix}••••{plain[-4:]}"


def mask_secret(value: str | None) -> str | None:
    if not value:
        return None
    return mask_plain_secret(decrypt_secret(value))
