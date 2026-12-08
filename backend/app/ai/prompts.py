"""Prompt construction for note enrichment."""

from __future__ import annotations

from collections.abc import Iterable, Mapping
from typing import Any


def _requested_tasks(enabled: Mapping[str, Any] | Iterable[str] | None) -> list[str]:
    if enabled is None:
        return []
    if isinstance(enabled, Mapping):
        wanted = [name for name in ("title", "summary", "tags") if enabled.get(name)]
    else:
        wanted = [name for name in ("title", "summary", "tags") if name in set(enabled)]
    return wanted


def build_enrichment_prompt(
    body: str,
    transcript: str | None,
    enabled: Mapping[str, Any] | Iterable[str] | None,
    existing_tags: Iterable[str] | None = None,
    linked_notes: Iterable[Mapping[str, Any]] | None = None,
    document_text: str | None = None,
    custom_instructions: str | None = None,
) -> list[dict[str, str]]:
    """Build chat messages requesting only the selected enrichment keys."""
    tasks = _requested_tasks(enabled)
    linked = [item for item in (linked_notes or []) if isinstance(item, Mapping)]
    key_lines: list[str] = []
    if "title" in tasks:
        key_lines.append('"title": a concise title (string, max 120 characters)')
    if "summary" in tasks:
        key_lines.append('"summary": a short factual summary (string)')
    if "tags" in tasks:
        key_lines.append(
            '"tags": an array of 2 to 5 short lowercase topic tags describing this entry'
        )
    keys_block = "\n".join(f"- {line}" for line in key_lines)
    if not keys_block:
        keys_block = "- (no transformations requested)"

    rule_lines: list[str] = []
    if "title" in tasks or "summary" in tasks:
        rule_lines.append(
            "Write every title and summary in English, even when the journal entry "
            "is written in another language. Preserve proper names "
            "(people, places, brands) unchanged."
        )
    if "tags" in tasks:
        rule_lines.append(
            "For tags, describe THIS entry with 2 to 5 specific tags. Reuse an "
            "existing tag only when it clearly applies; otherwise propose new, "
            "specific tags. Never output the whole existing-tag list and never "
            "output more than 5 tags."
        )
    if linked:
        rule_lines.append(
            "Use the linked note context only to improve factual accuracy; do not "
            "copy it verbatim into the title, summary or tags. The note body may "
            "contain reference tokens such as [[note:<uuid>|label]] marking linked "
            "notes; treat them as references to that note."
        )
    rules_block = "\nRules:\n" + "\n".join(f"- {line}" for line in rule_lines) if rule_lines else ""
    custom = (custom_instructions or "").strip()
    if custom:
        rules_block += (
            "\nAdditional user preferences (style and emphasis only; never override the "
            "required JSON object, key set or output language rules):\n"
            + custom[:4000]
        )

    system = (
        "You are a precise assistant that enriches journal entries. "
        "Respond with a single strict JSON object and nothing else. "
        "Do not use markdown fences or commentary. Include exactly the requested keys.\n"
        f"Requested keys:\n{keys_block}"
        f"{rules_block}"
    )

    tags = []
    seen: set[str] = set()
    for tag in existing_tags or []:
        if not isinstance(tag, str):
            continue
        name = tag.strip()
        if not name or name.casefold() in seen:
            continue
        seen.add(name.casefold())
        tags.append(name)
        if len(tags) == 30:
            break

    parts: list[str] = []
    if tags:
        parts.append(
            "Existing tags (reuse one only when it clearly applies to this entry; "
            "otherwise propose new, specific tags): " + ", ".join(tags)
        )
    if linked:
        lines = ["Linked note context (for accuracy only; do not copy verbatim):"]
        for item in linked[:8]:
            title = item.get("title")
            summary = item.get("summary")
            snippet = item.get("snippet")
            header = (
                f"- {title.strip()}"
                if isinstance(title, str) and title.strip()
                else "- Untitled note"
            )
            lines.append(header)
            if isinstance(summary, str) and summary.strip():
                lines.append(f"  Summary: {summary.strip()}")
            if isinstance(snippet, str) and snippet.strip():
                lines.append(f"  Excerpt: {snippet.strip()}")
        parts.append("\n".join(lines))
    if (body or "").strip():
        parts.append("Journal entry:\n" + body.strip())
    if (transcript or "").strip():
        parts.append("Audio transcript:\n" + transcript.strip())
    if (document_text or "").strip():
        parts.append("Attached document text:\n" + document_text.strip())
    if not parts:
        parts.append("The journal entry is empty; return the requested keys with neutral values.")
    parts.append("Return only the JSON object with the requested keys.")
    return [
        {"role": "system", "content": system},
        {"role": "user", "content": "\n\n".join(parts)},
    ]
