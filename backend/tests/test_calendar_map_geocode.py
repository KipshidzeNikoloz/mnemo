"""Calendar entries, map pins and geocoding failure handling."""

from __future__ import annotations

import pytest

from app.services import geocode_service
from app.services.geocode_service import GeocodingUnavailableError
from tests.helpers import create_note, register


async def test_calendar_marks_entries_and_references(make_client):
    client = await make_client()
    await register(client, "cal@example.com", "cal")
    response = await create_note(
        client,
        {"body": "/date 2026-12-25 Holiday", "entry_date": "2026-12-01"},
    )
    assert response.status_code == 201, response.text

    month = (await client.get("/api/v1/calendar", params={"month": "2026-12"})).json()
    days = {day["date"]: day for day in month["days"]}
    assert days["2026-12-01"]["entry_count"] == 1
    assert days["2026-12-25"]["ref_count"] == 1

    day = (await client.get("/api/v1/calendar/day", params={"date": "2026-12-25"})).json()
    assert len(day["references"]) == 1
    assert day["references"][0]["body"] == "/date 2026-12-25 Holiday"


async def test_map_shows_located_notes(make_client):
    client = await make_client()
    await register(client, "ext@example.com", "ext")
    located = await create_note(
        client,
        {
            "body": "Tbilisi trip #travel",
            "location_name": "Tbilisi",
            "latitude": 41.7151,
            "longitude": 44.8271,
        },
    )
    assert located.status_code == 201, located.text
    pins = (await client.get("/api/v1/map/notes")).json()["items"]
    pin = next(item for item in pins if item["id"] == located.json()["id"])
    assert pin["latitude"] == 41.7151
    assert pin["location_name"] == "Tbilisi"


async def test_geocode_service_wraps_non_http_failures(monkeypatch):
    class FakeClient:
        def __init__(self, *args, **kwargs) -> None:
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, *exc) -> bool:
            return False

        async def get(self, *args, **kwargs):
            raise ValueError("upstream returned invalid JSON")

    monkeypatch.setattr(geocode_service, "_cache", {})
    monkeypatch.setattr(geocode_service, "_last_call", 0.0)
    monkeypatch.setattr(geocode_service.httpx, "AsyncClient", FakeClient)
    with pytest.raises(GeocodingUnavailableError):
        await geocode_service.search_places("Unique service failure query")


async def test_geocode_failure_is_friendly_and_empty_results_pass_through(make_client, monkeypatch):
    client = await make_client()
    await register(client, "geocode@example.com", "geocode")

    async def unavailable(_: str) -> list[dict]:
        raise GeocodingUnavailableError("upstream decoding failed")

    monkeypatch.setattr("app.api.v1.geocode.search_places", unavailable)
    failed = await client.get("/api/v1/geocode", params={"q": "Tbilisi"})
    assert failed.status_code == 502
    assert failed.json()["detail"] == "Geocoding service unavailable"

    async def empty(_: str) -> list[dict]:
        return []

    monkeypatch.setattr("app.api.v1.geocode.search_places", empty)
    ok = await client.get("/api/v1/geocode", params={"q": "Tbilisi"})
    assert ok.status_code == 200
    assert ok.json() == {"results": []}
