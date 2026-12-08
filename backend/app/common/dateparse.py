"""Explicit, testable `/date` grammar and hashtag/slug helpers."""
from __future__ import annotations

import hashlib
import re
from dataclasses import dataclass
from datetime import date, datetime, time, timedelta, timezone
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

import dateparser

# Stop the expression before an adjacent ``[[note:...]]`` or ``[label](url)``
# link so each token on one line is parsed (and rendered) independently.
NOTE_LINK = r"\[\[note:"
MARKDOWN_LINK = r"\[[^\]\n]*\]\([^)\n]+\)"
DATE_DIRECTIVE_RE = re.compile(
    rf"/date[ \t]+((?:(?!{NOTE_LINK})(?!{MARKDOWN_LINK})[^\r\n])+)"
)
TRAILING_PUNCTUATION = ",.;:!?"
_PUNCT_SUFFIX = r"[,.;:!?]*"
ISO_RE = re.compile(
    rf"^(\d{{4}}-\d{{2}}-\d{{2}})(?:[ \t]+(\d{{1,2}}:\d{{2}}){_PUNCT_SUFFIX})?"
    rf"{_PUNCT_SUFFIX}(?:[ \t]+(.*))?$"
)
RELATIVE_RE = re.compile(
    rf"^(today|tomorrow|yesterday){_PUNCT_SUFFIX}(?:[ \t]+(.*))?$", re.IGNORECASE
)
WEEKDAY_RE = re.compile(
    rf"^(next|last)[ \t]+(monday|tuesday|wednesday|thursday|friday|saturday|sunday|"
    rf"mon|tue|wed|thu|fri|sat|sun){_PUNCT_SUFFIX}(?:[ \t]+(.*))?$",
    re.IGNORECASE,
)
QUOTED_RE = re.compile(r'^"([^"]+)"(?:[ \t]+(.*))?$')
HASHTAG_RE = re.compile(r"(?<![\w])#([\w][\w-]{0,59})", re.UNICODE)

WEEKDAYS = {
    "monday": 0, "mon": 0, "tuesday": 1, "tue": 1, "wednesday": 2, "wed": 2,
    "thursday": 3, "thu": 3, "friday": 4, "fri": 4, "saturday": 5, "sat": 5,
    "sunday": 6, "sun": 6,
}


@dataclass(frozen=True)
class ParsedDateRef:
    target_date: date
    target_time: time | None
    label: str | None
    raw_expression: str


def _tz(name: str | None) -> ZoneInfo:
    try:
        return ZoneInfo(name or "UTC")
    except (ZoneInfoNotFoundError, ValueError, TypeError):
        return ZoneInfo("UTC")


def _clean_label(value: str | None) -> str | None:
    if not value:
        return None
    label = re.sub(r"(?:^|\s)#[^\s#]+", " ", value)
    label = re.sub(r"\s+", " ", label).strip().rstrip(TRAILING_PUNCTUATION)
    return label.strip() or None


def _parse_line(expression: str, local_anchor: datetime, timezone_name: str) -> ParsedDateRef | None:
    iso = ISO_RE.match(expression)
    if iso:
        try:
            target = date.fromisoformat(iso.group(1))
        except ValueError:
            return None
        parsed_time = None
        if iso.group(2):
            hh, mm = (int(part) for part in iso.group(2).split(":"))
            if hh > 23 or mm > 59:
                return None
            parsed_time = time(hh, mm)
        return ParsedDateRef(target, parsed_time, _clean_label(iso.group(3)), expression)

    relative = RELATIVE_RE.match(expression)
    if relative:
        word = relative.group(1).lower()
        offset = {"today": 0, "tomorrow": 1, "yesterday": -1}[word]
        return ParsedDateRef(
            local_anchor.date() + timedelta(days=offset),
            None,
            _clean_label(relative.group(2)),
            expression,
        )

    weekday = WEEKDAY_RE.match(expression)
    if weekday:
        direction = weekday.group(1).lower()
        wanted = WEEKDAYS[weekday.group(2).lower()]
        current = local_anchor.weekday()
        if direction == "next":
            delta = (wanted - current) % 7 or 7
        else:
            delta = -((current - wanted) % 7 or 7)
        return ParsedDateRef(
            local_anchor.date() + timedelta(days=delta),
            None,
            _clean_label(weekday.group(3)),
            expression,
        )

    quoted = QUOTED_RE.match(expression)
    if quoted:
        parsed = dateparser.parse(
            quoted.group(1),
            settings={
                "RELATIVE_BASE": local_anchor.replace(tzinfo=None),
                "TIMEZONE": timezone_name or "UTC",
                "RETURN_AS_TIMEZONE_AWARE": False,
                "PREFER_DATES_FROM": "future",
            },
        )
        if parsed is None:
            return None
        parsed_time = parsed.time() if (parsed.hour or parsed.minute) else None
        return ParsedDateRef(
            parsed.date(), parsed_time, _clean_label(quoted.group(2)), expression
        )
    return None


def parse_note_dates(
    body: str,
    anchor: datetime | None = None,
    timezone_name: str = "UTC",
) -> list[ParsedDateRef]:
    """Parse every supported `/date` line, anchored to note creation in the user's timezone."""
    anchor = anchor or datetime.now(timezone.utc)
    if anchor.tzinfo is None:
        anchor = anchor.replace(tzinfo=timezone.utc)
    local_anchor = anchor.astimezone(_tz(timezone_name))
    refs: list[ParsedDateRef] = []
    for match in DATE_DIRECTIVE_RE.finditer(body or ""):
        expression = match.group(1).strip()
        if not expression:
            continue
        ref = _parse_line(expression, local_anchor, timezone_name)
        if ref is not None:
            refs.append(ref)
    return refs


def extract_hashtags(body: str) -> list[str]:
    seen: set[str] = set()
    result: list[str] = []
    for match in HASHTAG_RE.finditer(body or ""):
        name = match.group(1).strip("-_")[:60]
        if name and name.casefold() not in seen:
            seen.add(name.casefold())
            result.append(name)
    return result


MAX_TAG_NAME_CHARS = 120


def normalize_tag_name(value: str) -> str:
    """Trim and strip leading ``#`` markers so all tag writers agree."""
    return str(value).strip().lstrip("#")[:MAX_TAG_NAME_CHARS]


def slugify(value: str) -> str:
    """ASCII/word slugs stay unchanged; symbol-only names get a stable hash.

    Emoji- and punctuation-only tags previously collapsed to the shared slug
    ``tag``, so distinct tags could not be created. The hash of the normalized
    input keeps the slug deterministic and unique without touching ordinary
    names.
    """
    raw = str(value).strip()
    slug = re.sub(r"[^\w\s-]", "", raw.lower(), flags=re.UNICODE)
    slug = re.sub(r"[-\s]+", "-", slug).strip("-")
    if slug:
        return slug[:MAX_TAG_NAME_CHARS]
    digest = hashlib.sha256(raw.lower().encode("utf-8")).hexdigest()[:8]
    return f"tag-{digest}"


def local_today(timezone_name: str | None) -> date:
    return datetime.now(_tz(timezone_name)).date()
