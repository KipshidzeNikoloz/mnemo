"""Authenticated Nominatim place lookup used by the map picker."""

from __future__ import annotations

import httpx
from fastapi import APIRouter, Depends, HTTPException, Query, status

from app.db.models import User
from app.security.deps import get_current_user
from app.services.geocode_service import GeocodingUnavailableError, search_places

router = APIRouter(prefix="/geocode", tags=["map"])

GEOCODE_UNAVAILABLE = "Geocoding service unavailable"


@router.get("")
async def geocode(
    q: str = Query(default=""),
    _: User = Depends(get_current_user),
) -> dict:
    query = (q or "").strip()
    if not query:
        return {"results": []}
    try:
        results = await search_places(query)
    except (GeocodingUnavailableError, httpx.HTTPError) as exc:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail=GEOCODE_UNAVAILABLE,
        ) from exc
    return {"results": results}
