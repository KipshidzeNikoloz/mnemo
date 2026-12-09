"""Health probes: media diagnostics must name the cause of a broken mount."""

from __future__ import annotations

import os

import pytest

from app import main as app_main


def test_check_media_passes_for_writable_directory(tmp_path, monkeypatch):
    monkeypatch.setattr(app_main.settings, "media_dir", str(tmp_path))

    app_main._check_media()


def test_check_media_mentions_missing_directory(tmp_path, monkeypatch):
    monkeypatch.setattr(app_main.settings, "media_dir", str(tmp_path / "absent"))

    with pytest.raises(OSError) as excinfo:
        app_main._check_media()

    assert "does not exist" in str(excinfo.value)


@pytest.fixture
def unwritable_dir(tmp_path):
    """A directory this process genuinely cannot write to (skipped when it can)."""
    if os.name != "posix":
        pytest.skip("POSIX directory permissions are not enforced on this platform")
    directory = tmp_path / "media"
    directory.mkdir()
    directory.chmod(0o500)
    try:
        (directory / "probe").write_bytes(b"x")
        blocked = False
    except OSError:
        blocked = True
    if not blocked:
        directory.chmod(0o700)
        pytest.skip("this user writes to mode 0500 (root), so nothing can be asserted")
    yield directory
    directory.chmod(0o700)


def test_check_media_reports_permissions_when_unwritable(unwritable_dir, monkeypatch):
    monkeypatch.setattr(app_main.settings, "media_dir", str(unwritable_dir))

    with pytest.raises(OSError) as excinfo:
        app_main._check_media()

    message = str(excinfo.value)
    assert "not writable" in message
    assert "running as uid=" in message
    assert "PUID" in message


async def test_health_endpoint_reports_media_error(client, unwritable_dir, monkeypatch):
    monkeypatch.setattr(app_main.settings, "media_dir", str(unwritable_dir))

    response = await client.get("/api/v1/health")

    assert response.status_code == 503
    assert response.json()["checks"] == {"database": "ok", "media": "error"}
