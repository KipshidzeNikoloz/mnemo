"""Nominatim geocoding proxy with serialized calls and a small in-memory TTL cache."""
from __future__ import annotations

import asyncio
import logging
import time

import httpx

from app.config import get_settings

logger = logging.getLogger(__name__)

NOMINATIM_SEARCH_URL = "https://nominatim.openstreetmap.org/search"
MIN_INTERVAL_SECONDS = 1.0
CACHE_TTL_SECONDS = 10 * 60
CACHE_MAX_ENTRIES = 200
REQUEST_LIMIT = 5
REQUEST_TIMEOUT = 15.0

_lock = asyncio.Lock()
_last_call = 0.0
_cache: dict[str, tuple[float, list[dict]]] = {}


class GeocodingUnavailableError(RuntimeError):
    """The upstream geocoding service failed or returned an unusable payload."""


def _log_upstream_failure(
    query_length: int,
    error_type: str,
    *,
    status_code: int | None = None,
    malformed_payload: bool = False,
) -> None:
    # Only aggregate context is logged; the raw query stays out of the logs.
    logger.warning(
        "geocode upstream failure",
        extra={
            "event": "geocode_upstream_failure",
            "error_type": error_type,
            "status_code": status_code,
            "malformed_payload": malformed_payload,
            "query_length": query_length,
        },
    )


def _cache_key(query: str) -> str:
    return query.strip().casefold()


def _cache_get(key: str, now: float) -> list[dict] | None:
    entry = _cache.get(key)
    if entry is None:
        return None
    stored_at, results = entry
    if now - stored_at >= CACHE_TTL_SECONDS:
        _cache.pop(key, None)
        return None
    return [dict(item) for item in results]


def _cache_put(key: str, results: list[dict], now: float) -> None:
    if key not in _cache and len(_cache) >= CACHE_MAX_ENTRIES:
        oldest = min(_cache, key=lambda item: _cache[item][0])
        _cache.pop(oldest, None)
    _cache[key] = (now, [dict(item) for item in results])


def _parse_results(payload: list[object]) -> list[dict]:
    results: list[dict] = []
    for item in payload[:REQUEST_LIMIT]:
        if not isinstance(item, dict):
            continue
        try:
            lat = float(item["lat"])
            lon = float(item["lon"])
        except (KeyError, TypeError, ValueError):
            continue
        display_name = str(item.get("display_name") or "").strip()
        name = str(item.get("name") or "").strip()
        if not name:
            name = display_name.split(",")[0].strip() if display_name else ""
        results.append(
            {
                "display_name": display_name,
                "name": name,
                "lat": lat,
                "lon": lon,
            }
        )
    return results


async def search_places(q: str) -> list[dict]:
    """Return up to five Nominatim matches for ``q``.

    Calls are serialized so at most one outbound request happens per second, and
    identical queries are served from a 10-minute TTL cache (max 200 entries).
    Transport, decoding, and malformed-payload failures raise
    :class:`GeocodingUnavailableError`; nothing is cached on failure, while the
    throttle timestamp is still advanced so failures cannot hammer the upstream.
    """
    global _last_call

    query = (q or "").strip()
    if not query:
        return []

    key = _cache_key(query)
    cached = _cache_get(key, time.monotonic())
    if cached is not None:
        return cached

    settings = get_settings()
    async with _lock:
        # Another caller may have populated the cache while we waited for the lock.
        now = time.monotonic()
        cached = _cache_get(key, now)
        if cached is not None:
            return cached

        wait = MIN_INTERVAL_SECONDS - (now - _last_call)
        if wait > 0:
            await asyncio.sleep(wait)

        try:
            async with httpx.AsyncClient(timeout=REQUEST_TIMEOUT) as client:
                response = await client.get(
                    NOMINATIM_SEARCH_URL,
                    params={
                        "q": query,
                        "format": "jsonv2",
                        "limit": REQUEST_LIMIT,
                        "addressdetails": 1,
                    },
                    headers={"User-Agent": settings.geocode_user_agent},
                )
                response.raise_for_status()
                payload = response.json()
        except httpx.HTTPStatusError as exc:
            _log_upstream_failure(
                len(query),
                type(exc).__name__,
                status_code=exc.response.status_code,
            )
            raise GeocodingUnavailableError(
                "geocoding upstream request failed"
            ) from exc
        except Exception as exc:  # noqa: BLE001 - transport boundary, surfaced as 502
            _log_upstream_failure(len(query), type(exc).__name__)
            raise GeocodingUnavailableError(
                "geocoding upstream request failed"
            ) from exc
        finally:
            _last_call = time.monotonic()

        if not isinstance(payload, list):
            _log_upstream_failure(
                len(query), "MalformedPayload", malformed_payload=True
            )
            raise GeocodingUnavailableError(
                "geocoding upstream returned an unexpected payload"
            )

        results = _parse_results(payload)
        _cache_put(key, results, time.monotonic())
        return results
