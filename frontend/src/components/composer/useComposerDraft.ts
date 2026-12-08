import { useEffect, useMemo, useRef, useState } from "react";
import { useMe } from "../../api/queries";
import type { TagOut } from "../../api/types";
import { EMPTY_LOCATION, type LocationValue } from "./LocationPicker";

export interface ComposerDraft {
  title: string;
  body: string;
  tags: TagOut[];
  entryDate: string | null;
}

export interface ComposerDraftConfig {
  spaceId: string | null;
  initialEntryDate?: string | null;
  initialTag?: string | null;
}

const DRAFT_KEY_PREFIX = "journal.composer.draft";

function draftKeyFor(spaceId: string | null): string {
  return `${DRAFT_KEY_PREFIX}:${spaceId ?? "personal"}`;
}

function isStoredTag(value: unknown): value is TagOut {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Record<string, unknown>;
  return (
    typeof candidate.id === "string" &&
    typeof candidate.name === "string" &&
    typeof candidate.slug === "string" &&
    (typeof candidate.color === "string" || candidate.color === null)
  );
}

function readDraft(spaceId: string | null): ComposerDraft | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(draftKeyFor(spaceId));
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return null;
    const record = parsed as Record<string, unknown>;
    const entryDate =
      typeof record.entryDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(record.entryDate)
        ? record.entryDate
        : null;
    return {
      title: typeof record.title === "string" ? record.title : "",
      body: typeof record.body === "string" ? record.body : "",
      tags: Array.isArray(record.tags) ? record.tags.filter(isStoredTag) : [],
      entryDate,
    };
  } catch {
    return null;
  }
}

function writeDraft(spaceId: string | null, draft: ComposerDraft): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(draftKeyFor(spaceId), JSON.stringify(draft));
  } catch {
    // Storage may be unavailable (private mode or quota); the composer still works.
  }
}

function clearDraft(spaceId: string | null): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(draftKeyFor(spaceId));
  } catch {
    // Storage may be unavailable; nothing to clear.
  }
}

function inlineTag(name: string): TagOut {
  return { id: `inline-${name}`, name, slug: name.toLowerCase(), color: null };
}

/** All persisted composer state: text, tags, date, voice/attachments, location and AI opt-in. */
export function useComposerDraft({ spaceId, initialEntryDate, initialTag }: ComposerDraftConfig) {
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [autoProcess, setAutoProcess] = useState(true);
  const [files, setFiles] = useState<File[]>([]);
  const [tags, setTags] = useState<TagOut[]>([]);
  const [location, setLocation] = useState<LocationValue>(EMPTY_LOCATION);
  const [entryDate, setEntryDate] = useState<string | null>(initialEntryDate ?? null);
  const [error, setError] = useState<string | null>(null);
  const [recordedFiles, setRecordedFiles] = useState<File[]>([]);
  const skipDraftSaveRef = useRef(false);
  const lastInitialEntryDateRef = useRef<string | null>(initialEntryDate ?? null);
  const { data: me } = useMe();

  const accountDefaultLocation = useMemo<LocationValue>(() => {
    if (
      !me ||
      !me.auto_attach_location ||
      me.default_latitude === null ||
      me.default_longitude === null
    ) {
      return EMPTY_LOCATION;
    }
    return {
      location_name: me.default_location_name,
      latitude: me.default_latitude,
      longitude: me.default_longitude,
      location_source: "account_default",
    };
  }, [me]);

  useEffect(() => {
    const draft = readDraft(spaceId);
    skipDraftSaveRef.current = true;
    setTitle(draft?.title ?? "");
    setBody(draft?.body ?? "");
    setTags(() => {
      const restored = draft?.tags ?? [];
      if (!initialTag) return restored;
      return restored.some((tag) => tag.name.toLowerCase() === initialTag.toLowerCase())
        ? restored
        : [...restored, inlineTag(initialTag)];
    });
    setEntryDate(initialEntryDate ?? draft?.entryDate ?? null);
    setLocation(accountDefaultLocation);
    setFiles([]);
    setRecordedFiles([]);
    setError(null);
    // The draft is loaded once per space; later prop changes are handled below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [spaceId]);

  useEffect(() => {
    if (skipDraftSaveRef.current) {
      skipDraftSaveRef.current = false;
      return;
    }
    if (!title.trim() && !body.trim() && !tags.length && !entryDate) {
      clearDraft(spaceId);
      return;
    }
    writeDraft(spaceId, { title, body, tags, entryDate });
  }, [spaceId, title, body, tags, entryDate]);

  useEffect(() => {
    const previous = lastInitialEntryDateRef.current;
    lastInitialEntryDateRef.current = initialEntryDate ?? null;
    if (initialEntryDate) {
      setEntryDate(initialEntryDate);
    } else if (previous) {
      // The calendar / feed cleared its compose date: fall back to today.
      setEntryDate(null);
    }
  }, [initialEntryDate]);

  useEffect(() => {
    if (!initialTag) return;
    setTags((current) =>
      current.some((tag) => tag.name.toLowerCase() === initialTag.toLowerCase())
        ? current
        : [...current, inlineTag(initialTag)],
    );
  }, [initialTag]);

  useEffect(() => {
    if (accountDefaultLocation.location_source !== "account_default") return;
    setLocation((current) =>
      current.location_source === "none" &&
      current.latitude === null &&
      current.longitude === null
        ? accountDefaultLocation
        : current,
    );
  }, [accountDefaultLocation]);

  const dirty =
    title.trim().length > 0 ||
    body.trim().length > 0 ||
    tags.length > 0 ||
    entryDate !== null ||
    (location.latitude !== null && location.location_source !== "account_default") ||
    recordedFiles.length > 0 ||
    files.length > 0;

  useEffect(() => {
    if (!dirty) return;
    const handler = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, [dirty]);

  const reset = () => {
    setTitle("");
    setBody("");
    setAutoProcess(true);
    setFiles([]);
    setTags([]);
    setLocation(accountDefaultLocation);
    setEntryDate(null);
    setRecordedFiles([]);
    setError(null);
    clearDraft(spaceId);
  };

  return {
    title,
    setTitle,
    body,
    setBody,
    autoProcess,
    setAutoProcess,
    files,
    setFiles,
    tags,
    setTags,
    location,
    setLocation,
    entryDate,
    setEntryDate,
    recordedFiles,
    setRecordedFiles,
    error,
    setError,
    reset,
  };
}
