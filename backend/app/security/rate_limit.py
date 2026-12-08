"""In-memory rate limiting for the unauthenticated account endpoints.

Buckets are scoped to the originating IP *and* the submitted username/email so
that repeated attempts against one account are throttled without letting a
single client consume the quota of unrelated accounts.  State is process-local
and intentionally simple: the application runs as a single API process and the
limiter is a brute-force speed bump, not an authorization boundary.
"""

from __future__ import annotations

import math
import time
from collections import deque
from threading import Lock

from fastapi import HTTPException, Request, status

from app.config import get_settings

_WINDOW_SECONDS = 60.0
_PRUNE_INTERVAL_SECONDS = 60.0
_MAX_BUCKETS = 10_000

_buckets: dict[tuple[str, str, str], deque[float]] = {}
_lock = Lock()
_next_prune = 0.0


def _prune(now: float) -> None:
    global _next_prune
    if now < _next_prune and len(_buckets) <= _MAX_BUCKETS:
        return
    cutoff = now - _WINDOW_SECONDS
    for key, bucket in list(_buckets.items()):
        while bucket and bucket[0] <= cutoff:
            bucket.popleft()
        if not bucket:
            del _buckets[key]
    if len(_buckets) > _MAX_BUCKETS:
        # Hard cap so a flood of unique credentials cannot grow memory without
        # bound; dict order approximates bucket age.
        for key in list(_buckets)[: len(_buckets) - _MAX_BUCKETS]:
            del _buckets[key]
    _next_prune = now + _PRUNE_INTERVAL_SECONDS


def reset_rate_limits() -> None:
    """Drop all buckets (used by tests that need a clean limiter)."""
    global _next_prune
    with _lock:
        _buckets.clear()
        _next_prune = 0.0


def enforce_rate_limit(action: str, request: Request, identifier: str) -> None:
    """Reject the request with 429 when this IP/account pair is over quota.

    A configured limit of zero or less disables throttling entirely.  There is
    no implicit test-mode bypass: tests that need unlimited attempts must set
    ``AUTH_RATE_LIMIT_PER_MINUTE=0`` explicitly.
    """
    limit = get_settings().auth_rate_limit_per_minute
    if limit <= 0:
        return

    now = time.monotonic()
    ip = (request.client.host if request.client else "") or "unknown"
    account = identifier.strip().casefold() or "anonymous"
    key = (action, ip.casefold(), account)

    with _lock:
        bucket = _buckets.get(key)
        if bucket is None:
            bucket = deque()
            _buckets[key] = bucket
        cutoff = now - _WINDOW_SECONDS
        while bucket and bucket[0] <= cutoff:
            bucket.popleft()
        if len(bucket) >= limit:
            retry_after = max(1, math.ceil(bucket[0] + _WINDOW_SECONDS - now))
            raise HTTPException(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail="Too many authentication attempts. Try again later.",
                headers={"Retry-After": str(retry_after)},
            )
        bucket.append(now)
        _prune(now)
