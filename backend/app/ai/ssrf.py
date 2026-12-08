"""SSRF guard for user-controlled AI provider base URLs.

The check is deliberately fail-closed: anything that is not a public unicast
address is rejected unless the host name or one of the resolved addresses is
explicitly allowlisted through ``AI_ALLOWED_HOSTS`` (comma separated host
names, IP addresses or CIDR blocks).  This keeps intentional self-hosted
providers (ollama, whisper.cpp, ...) usable while blocking metadata services,
loopback and the surrounding private network by default.
"""
from __future__ import annotations

import ipaddress
import os
import socket
from urllib.parse import urlsplit

ALLOWED_HOSTS_ENV = "AI_ALLOWED_HOSTS"

# Host names that resolve to cloud metadata services (or are traditionally
# used as such) are rejected even before DNS resolution.
_METADATA_HOSTS = {
    "metadata",
    "metadata.google.internal",
    "metadata.googleusercontent.com",
    "instance-data",
    "instance-data.ec2.internal",
    "metadata.azure.internal",
}


def _allowed_entries() -> list[str]:
    raw = os.getenv(ALLOWED_HOSTS_ENV, "")
    return [
        entry.strip().lower().rstrip(".")
        for entry in raw.split(",")
        if entry.strip()
    ]


def _host_allowed(host: str, entries: list[str]) -> bool:
    return host in entries


def _addresses_allowed(
    ip: ipaddress.IPv4Address | ipaddress.IPv6Address, entries: list[str]
) -> bool:
    for entry in entries:
        try:
            network = ipaddress.ip_network(entry, strict=False)
        except ValueError:
            continue
        try:
            if ip in network:
                return True
        except TypeError:
            # Different IP versions; ipaddress raises when comparing.
            continue
    return False


def _is_blocked(ip: ipaddress.IPv4Address | ipaddress.IPv6Address) -> bool:
    if ip.version == 6 and ip.ipv4_mapped is not None:
        ip = ip.ipv4_mapped
    return bool(
        ip.is_loopback
        or ip.is_link_local
        or ip.is_private
        or ip.is_reserved
        or ip.is_multicast
        or ip.is_unspecified
        or getattr(ip, "is_site_local", False)
    )


def _check_address(
    ip: ipaddress.IPv4Address | ipaddress.IPv6Address, host: str, entries: list[str]
) -> None:
    if _is_blocked(ip) and not _addresses_allowed(ip, entries):
        raise ValueError(
            f"Base URL host '{host}' resolves to a disallowed internal address "
            f"({ip}). Add it to {ALLOWED_HOSTS_ENV} to allow this provider."
        )


def validate_url(url: str) -> str:
    """Validate an http(s) URL for outbound provider requests.

    Returns the URL unchanged; raises ``ValueError`` with a user facing message
    when the scheme, host or resolved address is not acceptable.
    """
    parsed = urlsplit(url)
    if parsed.scheme not in ("http", "https"):
        raise ValueError("Base URL must start with http:// or https://")
    host = (parsed.hostname or "").strip().lower().rstrip(".")
    if not host:
        raise ValueError("Base URL must include a host")
    if parsed.username or parsed.password:
        raise ValueError("Base URL must not contain credentials")

    entries = _allowed_entries()
    if _host_allowed(host, entries):
        return url
    if host in _METADATA_HOSTS or host == "localhost" or host.endswith(".localhost"):
        raise ValueError(
            f"Base URL host '{host}' is not allowed. Add it to {ALLOWED_HOSTS_ENV} "
            "to allow this provider."
        )

    literal = host.split("%", 1)[0]
    try:
        address = ipaddress.ip_address(literal)
    except ValueError:
        address = None

    if address is not None:
        _check_address(address, host, entries)
        return url

    try:
        port = parsed.port
    except ValueError as exc:
        raise ValueError("Base URL contains an invalid port") from exc
    if port is None:
        port = 443 if parsed.scheme == "https" else 80
    try:
        infos = socket.getaddrinfo(host, port, type=socket.SOCK_STREAM)
    except socket.gaierror as exc:
        raise ValueError(f"Could not resolve Base URL host '{host}'") from exc

    resolved = False
    for info in infos:
        sockaddr = info[4]
        if not sockaddr:
            continue
        try:
            ip = ipaddress.ip_address(sockaddr[0].split("%", 1)[0])
        except ValueError:
            continue
        resolved = True
        _check_address(ip, host, entries)
    if not resolved:
        raise ValueError(f"Could not resolve Base URL host '{host}'")
    return url
