"""Plain-text extraction for documents attached to notes."""

from __future__ import annotations

import zipfile
from pathlib import Path
from xml.etree import ElementTree

DOCUMENT_TEXT_LIMIT = 12_000
TEXT_MIME_TYPES = {"text/plain", "text/markdown", "text/csv"}
DOCX_MIME = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
WORD_NAMESPACE = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"


def _docx_text(path: Path) -> str | None:
    try:
        with zipfile.ZipFile(path) as archive:
            xml = archive.read("word/document.xml")
        root = ElementTree.fromstring(xml)
    except Exception:  # noqa: BLE001 - unreadable archives must not break enrichment
        return None
    parts: list[str] = []
    total = 0
    for node in root.iter():
        text = ""
        if node.tag == f"{WORD_NAMESPACE}t":
            text = node.text or ""
        elif node.tag == f"{WORD_NAMESPACE}p":
            text = "\n"
        if text:
            parts.append(text)
            total += len(text)
            if total >= DOCUMENT_TEXT_LIMIT:
                break
    text = "".join(parts).strip()
    return text[:DOCUMENT_TEXT_LIMIT] or None


def extract_document_text(
    path: str | Path, mime_type: str | None, filename: str | None
) -> str | None:
    """Return document text (capped) or ``None`` when it cannot be read."""
    mime = (mime_type or "").split(";", 1)[0].strip().lower()
    name = Path(filename or str(path)).name.lower()
    target = Path(path)
    if mime in TEXT_MIME_TYPES:
        try:
            text = target.read_text(encoding="utf-8", errors="replace")
        except OSError:
            return None
        return text[:DOCUMENT_TEXT_LIMIT] or None
    if mime == DOCX_MIME or name.endswith(".docx"):
        return _docx_text(target)
    return None
