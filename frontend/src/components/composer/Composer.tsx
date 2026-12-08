import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ClipboardEvent,
  type DragEvent,
  type KeyboardEvent as ReactKeyboardEvent,
} from "react";
import {
  CalendarDays,
  LayoutTemplate,
  ChevronDown,
  Info,
  Lightbulb,
  Link2,
  Mic,
  Send,
  Smile,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import { Link } from "react-router-dom";
import { useAISettings, useCreateNote, useMe } from "../../api/queries";
import type { NoteCreateInput, NoteOut, TagOut } from "../../api/types";
import { cn, errorMessage, formatDate, todayISO } from "../../lib/utils";
import { AttachmentPicker } from "./AttachmentPicker";
import { AudioRecorder } from "./AudioRecorder";
import { EMPTY_LOCATION, LocationPicker, type LocationValue } from "./LocationPicker";
import { MarkdownToolbar, applyMarkdownFormat, type MarkdownAction } from "./MarkdownToolbar";
import { NoteLinkPicker } from "./NoteLinkPicker";
import { TagPicker } from "./TagPicker";
import { TagChip } from "../ui/TagChip";

interface ComposerDraft {
  title: string;
  body: string;
  tags: TagOut[];
  entryDate: string | null;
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

interface ComposerTemplate {
  id: string;
  label: string;
  description: string;
  body: string;
}

const NOTE_TEMPLATES: ComposerTemplate[] = [
  {
    id: "daily",
    label: "Daily reflection",
    description: "Highlights, challenges, tomorrow",
    body: "## Daily reflection\n\n**Highlights**\n\n- \n\n**Challenges**\n\n- \n\n**Tomorrow**\n\n- ",
  },
  {
    id: "gratitude",
    label: "Gratitude",
    description: "Three things you are thankful for",
    body: "### Gratitude\n\n- \n- \n- ",
  },
  {
    id: "weekly",
    label: "Weekly review",
    description: "What went well, what was hard, next week",
    body: "## Weekly review\n\n**What went well**\n\n- \n\n**What was hard**\n\n- \n\n**Next week**\n\n- ",
  },
  {
    id: "blank",
    label: "Blank",
    description: "Start from scratch",
    body: "",
  },
];

const WRITING_PROMPTS = [
  "What made you feel most alive today?",
  "What is one thing you want to remember about today?",
  "What challenged you, and how did you respond?",
  "What are you grateful for right now?",
  "What would you tell a friend who had your day?",
  "What small step can you take tomorrow?",
];

const MOOD_PREFIX = "mood-";

interface MoodOption {
  name: string;
  label: string;
  emoji: string;
}

const MOOD_OPTIONS: MoodOption[] = [
  { name: "happy", label: "Happy", emoji: "🙂" },
  { name: "calm", label: "Calm", emoji: "😌" },
  { name: "grateful", label: "Grateful", emoji: "🙏" },
  { name: "excited", label: "Excited", emoji: "🤩" },
  { name: "tired", label: "Tired", emoji: "😴" },
  { name: "stressed", label: "Stressed", emoji: "😖" },
  { name: "sad", label: "Sad", emoji: "😔" },
  { name: "anxious", label: "Anxious", emoji: "😟" },
];

interface ComposerProps {
  spaceId: string | null;
  initialEntryDate?: string | null;
  initialTag?: string | null;
  onPosted?: () => void;
}

export function Composer({ spaceId, initialEntryDate, initialTag, onPosted }: ComposerProps) {
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [autoProcess, setAutoProcess] = useState(true);
  const [files, setFiles] = useState<File[]>([]);
  const [tags, setTags] = useState<TagOut[]>([]);
  const [location, setLocation] = useState<LocationValue>(EMPTY_LOCATION);
  const [entryDate, setEntryDate] = useState<string | null>(initialEntryDate ?? null);
  const [dragging, setDragging] = useState(false);
  const [showHints, setShowHints] = useState(false);
  const [aidsOpen, setAidsOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [recordedFiles, setRecordedFiles] = useState<File[]>([]);
  const [linkPickerOpen, setLinkPickerOpen] = useState(false);
  const [linkAt, setLinkAt] = useState<{ start: number; end: number } | null>(null);
  const [templatesOpen, setTemplatesOpen] = useState(false);
  const [moodOpen, setMoodOpen] = useState(false);
  const [promptIndex, setPromptIndex] = useState(0);
  const [promptFlash, setPromptFlash] = useState(0);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const dateInputRef = useRef<HTMLInputElement | null>(null);
  const templatesRef = useRef<HTMLDivElement | null>(null);
  const moodRef = useRef<HTMLDivElement | null>(null);
  const skipDraftSaveRef = useRef(false);
  const lastInitialEntryDateRef = useRef<string | null>(initialEntryDate ?? null);
  const createNote = useCreateNote();
  const { data: me } = useMe();
  const { data: aiSettings } = useAISettings();
  const aiUnconfigured =
    aiSettings != null &&
    aiSettings.text_configured === false &&
    aiSettings.audio_configured === false;
  const autoProcessEnabled = autoProcess && !aiUnconfigured;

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
        : [
            ...restored,
            {
              id: `inline-${initialTag}`,
              name: initialTag,
              slug: initialTag.toLowerCase(),
              color: null,
            },
          ];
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
        : [
            ...current,
            {
              id: `inline-${initialTag}`,
              name: initialTag,
              slug: initialTag.toLowerCase(),
              color: null,
            },
          ],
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

  useEffect(() => {
    if (!templatesOpen && !moodOpen) return;
    const outside = (event: MouseEvent) => {
      if (
        templatesOpen &&
        templatesRef.current &&
        !templatesRef.current.contains(event.target as Node)
      ) {
        setTemplatesOpen(false);
      }
      if (moodOpen && moodRef.current && !moodRef.current.contains(event.target as Node)) {
        setMoodOpen(false);
      }
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setTemplatesOpen(false);
      setMoodOpen(false);
    };
    document.addEventListener("mousedown", outside);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("mousedown", outside);
      document.removeEventListener("keydown", escape);
    };
  }, [templatesOpen, moodOpen]);

  useEffect(() => {
    if (!promptFlash) return;
    const timer = window.setTimeout(() => setPromptFlash(0), 1600);
    return () => window.clearTimeout(timer);
  }, [promptFlash]);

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

  useEffect(() => {
    const element = textareaRef.current;
    if (!element) return;
    element.style.height = "auto";
    element.style.height = `${Math.min(element.scrollHeight, 360)}px`;
  }, [body]);

  const applyFormat = (action: MarkdownAction) => {
    const element = textareaRef.current;
    if (!element) return;
    const result = applyMarkdownFormat(
      element.value,
      element.selectionStart,
      element.selectionEnd,
      action,
    );
    setBody(result.text);
    window.requestAnimationFrame(() => {
      const next = textareaRef.current;
      if (!next) return;
      next.focus();
      next.setSelectionRange(result.selectionStart, result.selectionEnd);
    });
  };

  const onKeyDown = (event: ReactKeyboardEvent<HTMLTextAreaElement>) => {
    if (!(event.metaKey || event.ctrlKey) || event.altKey) return;
    const key = event.key.toLowerCase();
    const action = key === "b" ? "bold" : key === "i" ? "italic" : key === "k" ? "link" : null;
    if (!action) return;
    event.preventDefault();
    applyFormat(action);
  };

  const addFiles = (incoming: File[]) => {
    if (!incoming.length) return;
    setFiles((current) => [...current, ...incoming]);
    setError(null);
  };

  const reset = () => {
    setTitle("");
    setBody("");
    setAutoProcess(true);
    setFiles([]);
    setTags([]);
    setLocation(accountDefaultLocation);
    setEntryDate(null);
    setRecordedFiles([]);
    clearDraft(spaceId);
  };

  const openDatePicker = () => {
    const input = dateInputRef.current;
    if (!input) return;
    if (typeof input.showPicker === "function") {
      try {
        input.showPicker();
        return;
      } catch {
        // Fall through to focus/click on browsers that restrict the native picker.
      }
    }
    input.focus();
    input.click();
  };

  const openLinkPicker = () => {
    const element = textareaRef.current;
    setLinkAt({
      start: element?.selectionStart ?? body.length,
      end: element?.selectionEnd ?? body.length,
    });
    setLinkPickerOpen(true);
  };

  const insertNoteLink = (note: NoteOut) => {
    const raw =
      note.title?.trim() ||
      note.body.replace(/\s+/g, " ").trim().slice(0, 60) ||
      "Linked note";
    const label = raw.replace(/[\]\n]/g, " ").trim() || "Linked note";
    const snippet = `[[note:${note.id}|${label}]]`;
    const start = linkAt?.start ?? body.length;
    const end = linkAt?.end ?? body.length;
    setBody(`${body.slice(0, start)}${snippet}${body.slice(end)}`);
    setLinkPickerOpen(false);
    setLinkAt(null);
    window.requestAnimationFrame(() => {
      const element = textareaRef.current;
      if (!element) return;
      element.focus();
      const position = start + snippet.length;
      element.setSelectionRange(position, position);
    });
  };

  const insertSnippet = (snippet: string) => {
    if (!snippet) return;
    const element = textareaRef.current;
    const current = element?.value ?? body;
    const start = element?.selectionStart ?? current.length;
    const end = element?.selectionEnd ?? current.length;
    const before = current.slice(0, start);
    const after = current.slice(end);
    const leading = before.length > 0 && !before.endsWith("\n") ? "\n\n" : "";
    const trailing = after.length > 0 && !after.startsWith("\n") ? "\n" : "";
    const inserted = `${leading}${snippet}${trailing}`;
    setBody(`${before}${inserted}${after}`);
    window.requestAnimationFrame(() => {
      const next = textareaRef.current;
      if (!next) return;
      next.focus();
      const position = start + inserted.length;
      next.setSelectionRange(position, position);
    });
  };

  const applyTemplate = (template: ComposerTemplate) => {
    if (template.body) insertSnippet(template.body);
    setTemplatesOpen(false);
  };

  const insertPrompt = () => {
    const prompt = WRITING_PROMPTS[promptIndex % WRITING_PROMPTS.length];
    setPromptFlash((value) => value + 1);
    setPromptIndex((index) => (index + 1) % WRITING_PROMPTS.length);
    insertSnippet(`> **Reflect:** ${prompt}\n`);
  };

  const moodTag = tags.find((tag) => tag.name.toLowerCase().startsWith(MOOD_PREFIX));
  const moodOption = moodTag
    ? MOOD_OPTIONS.find(
        (option) => `${MOOD_PREFIX}${option.name}` === moodTag.name.toLowerCase(),
      )
    : undefined;
  const moodLabel = moodOption?.label ?? moodTag?.name;

  const selectMood = (option: MoodOption) => {
    const name = `${MOOD_PREFIX}${option.name}`;
    if (moodTag?.name.toLowerCase() !== name) {
      const withoutMoods = tags.filter(
        (tag) => !tag.name.toLowerCase().startsWith(MOOD_PREFIX),
      );
      setTags([
        ...withoutMoods,
        { id: `inline-${name}`, name, slug: name, color: null },
      ]);
    }
    setMoodOpen(false);
  };

  const clearMood = () => {
    setTags(tags.filter((tag) => !tag.name.toLowerCase().startsWith(MOOD_PREFIX)));
    setMoodOpen(false);
  };

  const allFiles = [...recordedFiles, ...files];
  const canPost = (body.trim().length > 0 || allFiles.length > 0) && !createNote.isPending;

  const submit = () => {
    if (!canPost) return;
    setError(null);
    createNote.mutate(
      {
        input: {
          title: title.trim() || null,
          body: body.trim(),
          entry_date: entryDate ?? todayISO(),
          space_id: spaceId,
          // Send the visible location explicitly so clearing an auto-attached
          // account default actually clears it instead of letting the server
          // re-attach the default for omitted keys.
          location_name: location.location_name,
          latitude: location.latitude,
          longitude: location.longitude,
          location_source: location.location_source,
          tags: tags.map((tag) => tag.name),
          auto_process: autoProcessEnabled,
        } as NoteCreateInput,
        files: allFiles,
      },
      {
        onSuccess: () => {
          reset();
          onPosted?.();
        },
        onError: (err) => setError(errorMessage(err)),
      },
    );
  };

  const onPaste = (event: ClipboardEvent<HTMLTextAreaElement>) => {
    const pasted = Array.from(event.clipboardData.files);
    if (pasted.length) {
      event.preventDefault();
      addFiles(pasted);
    }
  };

  const onDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setDragging(false);
    addFiles(Array.from(event.dataTransfer.files));
  };

  return (
    <div
      className={cn(
        "card overflow-visible p-3 transition sm:p-4",
        dragging ? "ring-2 ring-teal-500/50" : "",
      )}
      onDragOver={(event) => {
        event.preventDefault();
        setDragging(true);
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={onDrop}
    >
      {spaceId ? null : (
        <div className="mb-1.5 flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wide text-stone-400 sm:mb-2">
          <Sparkles className="h-3 w-3" /> Personal journal
        </div>
      )}

      <input
        value={title}
        onChange={(event) => setTitle(event.target.value)}
        placeholder="Title (optional)"
        className="mb-1.5 min-h-11 w-full border-0 bg-transparent p-0 text-lg font-semibold text-stone-900 placeholder-stone-500 outline-none focus:ring-0 sm:mb-2 sm:min-h-0 dark:text-stone-100 dark:placeholder-stone-400"
        maxLength={200}
      />

      <MarkdownToolbar onAction={applyFormat} disabled={createNote.isPending} />

      <textarea
        ref={textareaRef}
        value={body}
        onChange={(event) => setBody(event.target.value)}
        onKeyDown={onKeyDown}
        onPaste={onPaste}
        placeholder="What happened today? Use #tag to organise, or /date to reference another date."
        rows={3}
        className="w-full resize-none border-0 bg-transparent p-0 text-[15px] leading-relaxed text-stone-800 placeholder-stone-500 outline-none focus:ring-0 dark:text-stone-200 dark:placeholder-stone-400"
      />

      <div className="mt-0.5 flex items-center sm:mt-1">
        <button
          type="button"
          onClick={() => setShowHints((value) => !value)}
          className="btn-ghost inline-flex min-h-11 items-center gap-1.5 px-0 text-xs sm:min-h-9"
        >
          <Info className="h-3.5 w-3.5 text-stone-400" />
          Markdown &amp; hints
          <ChevronDown
            className={cn(
              "h-3.5 w-3.5 text-stone-400 transition-transform",
              showHints && "rotate-180",
            )}
          />
        </button>
      </div>

      {showHints ? (
        <div className="mt-2 overflow-x-auto rounded-xl bg-stone-50 px-3 py-2 text-xs text-stone-500 dark:bg-stone-800/60 dark:text-stone-400">
          <p>
            Entries render as Markdown. Use the formatting toolbar above the editor, or type{" "}
            <code className="whitespace-nowrap rounded bg-stone-200 px-1 dark:bg-stone-700">**bold**</code>,{" "}
            <code className="whitespace-nowrap rounded bg-stone-200 px-1 dark:bg-stone-700">*italic*</code>,{" "}
            <code className="whitespace-nowrap rounded bg-stone-200 px-1 dark:bg-stone-700"># heading</code> and{" "}
            <code className="whitespace-nowrap rounded bg-stone-200 px-1 dark:bg-stone-700">- list</code> directly.
          </p>
          <p className="mt-1">
            <code className="whitespace-nowrap rounded bg-stone-200 px-1 dark:bg-stone-700">/date 2025-01-01 09:30 label</code>{" "}
            references another date inside your text; it does not change when this entry is filed.
            Natural forms such as{" "}
            <code className="whitespace-nowrap rounded bg-stone-200 px-1 dark:bg-stone-700">/date next friday</code> work too.
          </p>
          <p className="mt-1">
            The <span className="font-medium">entry date</span> chip at the bottom controls the day this
            note is filed under. It defaults to today (or the date chosen in the calendar); use its{" "}
            <span className="font-medium">×</span> to reset it to today.
          </p>
          <p className="mt-1">
            Inline <code className="whitespace-nowrap rounded bg-stone-200 px-1 dark:bg-stone-700">#tags</code> are pulled into
            your tag list automatically.
          </p>
          <p className="mt-1">
            Link another entry with{" "}
            <code className="whitespace-nowrap rounded bg-stone-200 px-1 dark:bg-stone-700">[[note:&lt;id&gt;|Label]]</code>{" "}
            or use the <span className="font-medium">Link note</span> button.
          </p>
        </div>
      ) : null}

      {tags.length ? (
        <div className="mt-2 flex flex-wrap gap-1.5">
          {tags.map((tag) => (
            <TagChip
              key={tag.id}
              tag={tag}
              size="sm"
              onRemove={() => setTags(tags.filter((item) => item.id !== tag.id))}
            />
          ))}
        </div>
      ) : null}

      {recordedFiles.length ? (
        <div className="mt-2 space-y-1.5 rounded-xl bg-stone-50 p-2 dark:bg-stone-800/50">
          {recordedFiles.map((file, index) => (
            <RecordedClip
              key={`${file.name}-${index}`}
              file={file}
              disabled={createNote.isPending}
              onRemove={() =>
                setRecordedFiles((current) =>
                  current.filter((_, itemIndex) => itemIndex !== index),
                )
              }
            />
          ))}
        </div>
      ) : null}

      {dragging ? (
        <div className="mt-2 rounded-xl border-2 border-dashed border-teal-400 bg-teal-50/50 p-3 text-center text-xs font-medium text-teal-700 dark:bg-teal-900/20 dark:text-teal-300">
          Drop files to attach
        </div>
      ) : null}

      {error ? (
        <p className="mt-2 rounded-lg bg-red-50 px-2 py-1 text-xs text-red-700 dark:bg-red-950/40 dark:text-red-300">
          {error}
        </p>
      ) : null}

      <div className="mt-2 border-t border-stone-100 pt-2 dark:border-stone-800 sm:mt-3 sm:pt-3">
        <button
          type="button"
          onClick={() => setAidsOpen((value) => !value)}
          className="btn-ghost mb-0.5 inline-flex min-h-11 items-center gap-1 px-0 text-xs font-medium sm:hidden"
          aria-expanded={aidsOpen}
          aria-controls="journaling-aids"
        >
          <ChevronDown
            className={cn(
              "h-3.5 w-3.5 text-stone-400 transition-transform",
              aidsOpen && "rotate-180",
            )}
          />
          More tools
        </button>
        <div
          id="journaling-aids"
          className={cn("flex-wrap items-center gap-2", aidsOpen ? "flex" : "hidden sm:flex")}
          role="group"
          aria-label="Journaling aids"
        >
          <span
            className={cn(
              "relative inline-flex min-h-11 items-center overflow-hidden rounded-full border text-xs font-medium transition sm:min-h-9",
              entryDate
                ? "border-teal-300 bg-teal-50 text-teal-800 dark:border-teal-700 dark:bg-teal-900/30 dark:text-teal-300"
                : "border-stone-200 bg-white text-stone-600 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-300",
            )}
          >
            <input
              ref={dateInputRef}
              type="date"
              value={entryDate ?? todayISO()}
              onChange={(event) => setEntryDate(event.target.value || null)}
              disabled={createNote.isPending}
              aria-label="Entry date"
              tabIndex={-1}
              className="pointer-events-none absolute inset-0 h-full w-full opacity-0"
            />
            <button
              type="button"
              onClick={openDatePicker}
              disabled={createNote.isPending}
              className="inline-flex min-h-11 items-center gap-1.5 px-2.5 transition hover:bg-stone-50 disabled:cursor-not-allowed disabled:opacity-50 sm:min-h-9 dark:hover:bg-stone-800"
              title={
                entryDate
                  ? `Entry date: ${entryDate} (filed under this day)`
                  : "Entry date defaults to today"
              }
              aria-label={entryDate ? `Entry date ${entryDate}` : "Entry date, today"}
            >
              <CalendarDays className="h-4 w-4 text-stone-400" />
              <span>{entryDate ? formatDate(entryDate) : "Today"}</span>
            </button>
            {entryDate ? (
              <button
                type="button"
                onClick={() => setEntryDate(null)}
                disabled={createNote.isPending}
                className="inline-flex min-h-11 min-w-11 items-center justify-center border-l border-stone-200 px-1.5 text-stone-400 transition hover:bg-stone-100 hover:text-stone-600 disabled:cursor-not-allowed disabled:opacity-50 sm:min-h-9 sm:min-w-8 dark:border-stone-700 dark:hover:bg-stone-800"
                aria-label="Reset entry date to today"
                title="Reset to today"
              >
                <X className="h-3 w-3" />
              </button>
            ) : null}
          </span>
          <div className="relative" ref={templatesRef}>
            <button
              type="button"
              onClick={() => {
                setTemplatesOpen((value) => !value);
                setMoodOpen(false);
              }}
              disabled={createNote.isPending}
              className={cn(
                "inline-flex min-h-11 items-center gap-1.5 rounded-full border px-2.5 text-xs font-medium transition disabled:cursor-not-allowed disabled:opacity-50 sm:min-h-9",
                templatesOpen
                  ? "border-teal-300 bg-teal-50 text-teal-800 dark:border-teal-700 dark:bg-teal-900/30 dark:text-teal-300"
                  : "border-stone-200 bg-white text-stone-600 hover:border-teal-300 hover:bg-teal-50 hover:text-teal-700 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-300 dark:hover:border-teal-700 dark:hover:bg-teal-900/20 dark:hover:text-teal-300",
              )}
              aria-haspopup="menu"
              aria-expanded={templatesOpen}
              title="Insert a journaling template"
            >
              <LayoutTemplate className="h-4 w-4" />
              Template
            </button>
            {templatesOpen ? (
              <div
                role="menu"
                className="absolute left-0 top-full z-30 mt-1 w-60 rounded-xl border border-stone-200 bg-white p-1 shadow-lg dark:border-stone-700 dark:bg-stone-900"
              >
                {NOTE_TEMPLATES.map((template) => (
                  <button
                    key={template.id}
                    type="button"
                    role="menuitem"
                    onClick={() => applyTemplate(template)}
                    className="inline-flex min-h-11 w-full flex-col items-start justify-center rounded-lg px-2 py-1.5 text-left transition hover:bg-stone-100 sm:min-h-9 dark:hover:bg-stone-800"
                  >
                    <span className="font-sans font-medium text-stone-700 dark:text-stone-200">
                      {template.label}
                    </span>
                    <span className="mt-0.5 block text-[11px] text-stone-500 dark:text-stone-400">
                      {template.description}
                    </span>
                  </button>
                ))}
              </div>
            ) : null}
          </div>
          <button
            type="button"
            onClick={insertPrompt}
            disabled={createNote.isPending}
            className={cn(
              "inline-flex min-h-11 items-center gap-1.5 rounded-full border px-2.5 text-xs font-medium transition disabled:cursor-not-allowed disabled:opacity-50 sm:min-h-9",
              promptFlash
                ? "border-teal-300 bg-teal-50 text-teal-800 dark:border-teal-700 dark:bg-teal-900/30 dark:text-teal-300"
                : "border-stone-200 bg-white text-stone-600 hover:border-teal-300 hover:bg-teal-50 hover:text-teal-700 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-300 dark:hover:border-teal-700 dark:hover:bg-teal-900/20 dark:hover:text-teal-300",
            )}
            title={`Insert prompt: ${WRITING_PROMPTS[promptIndex % WRITING_PROMPTS.length]}`}
          >
            <Lightbulb className="h-4 w-4" />
            Prompt
          </button>
          <div className="relative" ref={moodRef}>
            <button
              type="button"
              onClick={() => {
                setMoodOpen((value) => !value);
                setTemplatesOpen(false);
              }}
              disabled={createNote.isPending}
              className={cn(
                "inline-flex min-h-11 items-center gap-1.5 rounded-full border px-2.5 text-xs font-medium transition disabled:cursor-not-allowed disabled:opacity-50 sm:min-h-9",
                moodOpen || moodTag
                  ? "border-teal-300 bg-teal-50 text-teal-800 dark:border-teal-700 dark:bg-teal-900/30 dark:text-teal-300"
                  : "border-stone-200 bg-white text-stone-600 hover:border-teal-300 hover:bg-teal-50 hover:text-teal-700 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-300 dark:hover:border-teal-700 dark:hover:bg-teal-900/20 dark:hover:text-teal-300",
              )}
              aria-haspopup="menu"
              aria-expanded={moodOpen}
              title={moodTag ? `Mood: #${moodTag.name}` : "Add a mood tag"}
            >
              <Smile className="h-4 w-4" />
              {moodLabel ?? "Mood"}
            </button>
            {moodOpen ? (
              <div
                role="menu"
                className="absolute left-0 top-full z-30 mt-1 w-56 rounded-xl border border-stone-200 bg-white p-2 shadow-lg dark:border-stone-700 dark:bg-stone-900"
              >
                <div className="grid grid-cols-2 gap-1">
                  {MOOD_OPTIONS.map((option) => {
                    const active =
                      moodTag?.name.toLowerCase() === `${MOOD_PREFIX}${option.name}`;
                    return (
                      <button
                        key={option.name}
                        type="button"
                        role="menuitemradio"
                        aria-checked={active}
                        onClick={() => selectMood(option)}
                        className={cn(
                          "inline-flex min-h-11 items-center gap-1.5 rounded-lg px-2 py-1.5 text-left text-xs transition sm:min-h-9",
                          active
                            ? "border border-teal-300 bg-teal-50 text-teal-800 dark:border-teal-700 dark:bg-teal-900/30 dark:text-teal-300"
                            : "border border-transparent text-stone-600 hover:bg-stone-100 dark:text-stone-300 dark:hover:bg-stone-800",
                        )}
                      >
                        <span aria-hidden="true">{option.emoji}</span>
                        <span className="truncate">{option.label}</span>
                      </button>
                    );
                  })}
                </div>
                {moodTag ? (
                  <button
                    type="button"
                    onClick={clearMood}
                    className="mt-1 inline-flex min-h-11 w-full items-center rounded-lg px-2 py-1.5 text-left text-xs text-stone-600 transition hover:bg-stone-100 sm:min-h-9 dark:text-stone-300 dark:hover:bg-stone-800"
                  >
                    Clear mood
                  </button>
                ) : null}
              </div>
            ) : null}
          </div>
        </div>

        <div
          className="mt-2 flex flex-wrap items-center gap-2 border-t border-stone-100 pt-2 dark:border-stone-800 sm:mt-2.5 sm:pt-2.5"
          role="group"
          aria-label="Add to this entry"
        >
          <AudioRecorder
            onRecorded={(file) => setRecordedFiles((current) => [...current, file])}
            disabled={createNote.isPending}
            label={recordedFiles.length ? "Record another" : "Record voice"}
          />
          <AttachmentPicker
            files={files}
            onChange={setFiles}
            disabled={createNote.isPending}
          />
          <TagPicker
            spaceId={spaceId}
            selected={tags}
            onChange={setTags}
            disabled={createNote.isPending}
          />
          <LocationPicker
            value={location}
            onChange={setLocation}
            disabled={createNote.isPending}
          />
          <button
            type="button"
            onClick={openLinkPicker}
            disabled={createNote.isPending}
            className={cn(
              "inline-flex min-h-11 items-center gap-1.5 rounded-full border px-2.5 text-xs font-medium transition disabled:cursor-not-allowed disabled:opacity-50 sm:min-h-9",
              linkPickerOpen
                ? "border-teal-300 bg-teal-50 text-teal-800 dark:border-teal-700 dark:bg-teal-900/30 dark:text-teal-300"
                : "border-stone-200 bg-white text-stone-600 hover:border-teal-300 hover:bg-teal-50 hover:text-teal-700 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-300 dark:hover:border-teal-700 dark:hover:bg-teal-900/20 dark:hover:text-teal-300",
            )}
            aria-haspopup="dialog"
          >
            <Link2 className="h-4 w-4" />
            Link note
          </button>
        </div>

        <div
          className="mt-2 flex flex-wrap items-center justify-end gap-x-3 gap-y-2 border-t border-stone-100 pt-2 dark:border-stone-800 sm:mt-2.5 sm:pt-2.5"
          role="group"
          aria-label="Posting options"
        >
          <label
            className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-full px-2 text-xs font-medium text-stone-600 transition hover:text-teal-700 sm:min-h-9 dark:text-stone-300 dark:hover:text-teal-300"
            title="Queue summary, tags and transcription after posting"
          >
            <input
              type="checkbox"
              checked={autoProcessEnabled}
              onChange={(event) => setAutoProcess(event.target.checked)}
              disabled={createNote.isPending || aiUnconfigured}
              className="h-4 w-4 shrink-0 accent-teal-600 rounded border-stone-300 text-teal-600 focus:ring-teal-500"
            />
            <Sparkles className="h-4 w-4" />
            <span>Queue AI processing</span>
          </label>
          {aiUnconfigured ? (
            <Link
              to="/settings?tab=ai"
              className="text-xs text-stone-600 underline decoration-stone-300 underline-offset-2 hover:text-teal-700 dark:text-stone-300 dark:decoration-stone-600"
            >
              No AI provider configured — set up in Settings
            </Link>
          ) : null}
          {body.trim().length ? (
            <span className="inline-flex items-center gap-2">
              <span className="h-4 w-px bg-stone-200 dark:bg-stone-700" aria-hidden="true" />
              <span
                className="text-xs tabular-nums text-stone-600 dark:text-stone-300"
                aria-label={`${body.trim().length} characters`}
              >
                {body.trim().length} chars
              </span>
            </span>
          ) : null}
          <button
            type="button"
            className="btn-primary inline-flex min-h-11 min-w-[104px] items-center justify-center gap-1.5 rounded-full px-5 text-xs font-semibold sm:min-h-10"
            onClick={submit}
            disabled={!canPost}
          >
            <Send className="h-4 w-4" />
            {createNote.isPending ? "Posting…" : "Post"}
          </button>
        </div>
      </div>

      {linkPickerOpen ? (
        <NoteLinkPicker
          open
          onClose={() => {
            setLinkPickerOpen(false);
            setLinkAt(null);
          }}
          spaceId={spaceId}
          onSelect={insertNoteLink}
        />
      ) : null}
    </div>
  );
}

function RecordedClip({
  file,
  onRemove,
  disabled,
}: {
  file: File;
  onRemove: () => void;
  disabled?: boolean;
}) {
  const [url, setUrl] = useState<string | null>(null);
  const [duration, setDuration] = useState<number | null>(null);

  useEffect(() => {
    const objectUrl = URL.createObjectURL(file);
    setUrl(objectUrl);
    setDuration(null);
    return () => URL.revokeObjectURL(objectUrl);
  }, [file]);

  return (
    <div className="flex min-w-0 items-center gap-2 rounded-xl border border-stone-200 bg-white px-2 py-1 dark:border-stone-700 dark:bg-stone-900">
      <Mic className="h-3.5 w-3.5 shrink-0 text-stone-400" />
      <span className="min-w-0 max-w-[9rem] truncate text-xs font-medium text-stone-600 dark:text-stone-300">
        {file.name}
      </span>
      <span className="shrink-0 text-xs tabular-nums text-stone-600 dark:text-stone-300">
        {duration !== null ? formatDuration(duration) : "—"}
      </span>
      <audio
        src={url ?? undefined}
        controls
        className="h-11 max-w-[12rem] sm:h-8"
        aria-label={`Preview ${file.name}`}
        onLoadedMetadata={(event) => setDuration(event.currentTarget.duration)}
      />
      <button
        type="button"
        onClick={onRemove}
        disabled={disabled}
        className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-full p-1 text-stone-500 transition hover:bg-stone-100 hover:text-red-600 disabled:cursor-not-allowed disabled:opacity-50 sm:min-h-8 sm:min-w-8 dark:hover:bg-stone-800"
        aria-label={`Remove ${file.name}`}
      >
        <Trash2 className="h-3.5 w-3.5" />
      </button>
    </div>
  );
}

function formatDuration(totalSeconds: number): string {
  if (!Number.isFinite(totalSeconds)) return "—";
  const seconds = Math.max(0, Math.round(totalSeconds));
  const mins = Math.floor(seconds / 60);
  return `${mins}:${String(seconds % 60).padStart(2, "0")}`;
}
