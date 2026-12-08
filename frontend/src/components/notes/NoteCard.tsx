import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import {
  AlertCircle,
  ArrowUpRight,
  CalendarDays,
  ChevronDown,
  ChevronUp,
  Copy,
  MapPin,
  MessageCircle,
  MoreHorizontal,
  Pencil,
  Pin,
  PinOff,
  Plus,
  RotateCcw,
  RotateCw,
  Send,
  Sparkles,
  Trash2,
} from "lucide-react";
import {
  useDeleteNote,
  useJobs,
  usePinNote,
  useRemoveNoteTag,
  useReprocessNote,
  useRestoreNote,
  useRetryJob,
} from "../../api/queries";
import type { DeleteNoteResult, NoteOut, TagOut } from "../../api/types";
import {
  cn,
  errorMessage,
  formatEntryDate,
  formatTime,
  relativeTime,
  toISODate,
} from "../../lib/utils";
import { TagChip } from "../ui/TagChip";
import { MarkdownBody } from "./MarkdownBody";
import { NoteAttachments } from "./NoteAttachments";
import { NoteComments } from "./NoteComments";
import { NoteEditModal } from "./NoteEditModal";
import { NoteTagsEditor } from "./NoteTagsEditor";
import { JobPill } from "./JobPill";
import { ReviewModal } from "./ReviewModal";

interface NoteCardProps {
  note: NoteOut;
  highlight?: boolean;
  selectable?: boolean;
  selected?: boolean;
  onToggleSelected?: () => void;
  onDeleted?: (note: NoteOut, result: DeleteNoteResult) => void;
}

interface MenuItemProps {
  icon: ReactNode;
  label: string;
  onClick: () => void;
  disabled?: boolean;
  danger?: boolean;
}

const TOUCH_TARGET =
  "min-h-11 min-w-11 sm:min-h-0 sm:min-w-0 focus-visible:ring-2 focus-visible:ring-teal-400/80 focus-visible:ring-offset-2";
const FOOTER_TARGET =
  "min-h-11 min-w-11 sm:min-h-8 sm:min-w-0 focus-visible:ring-2 focus-visible:ring-teal-400/80 focus-visible:ring-offset-2";

const ACCORDION_PILL =
  "inline-flex items-center gap-1 rounded-full border border-stone-200 bg-white/70 px-2.5 py-1 text-xs font-medium text-stone-700 transition hover:bg-stone-50 dark:border-stone-700 dark:bg-stone-900/50 dark:text-stone-200 dark:hover:bg-stone-800";

function MenuItem({ icon, label, onClick, disabled, danger }: MenuItemProps) {
  return (
    <button
      type="button"
      role="menuitem"
      onClick={onClick}
      disabled={disabled}
      className={cn(
        "flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-xs font-medium transition disabled:opacity-50",
        TOUCH_TARGET,
        danger
          ? "text-red-600 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-950/40"
          : "text-stone-700 hover:bg-stone-100 dark:text-stone-200 dark:hover:bg-stone-800",
      )}
    >
      {icon}
      {label}
    </button>
  );
}

const BODY_PREVIEW_LIMIT = 1200;
const JOURNAL_TOKEN =
  /\[\[note:[0-9a-zA-Z-]+(?:\|[^\]]*)?\]\]|\/date\s+[^\n]+/g;

/**
 * Trim long Markdown without slicing through `/date` or `[[note:…]]` tokens
 * (they would stop rendering as links) or through inline Markdown links.
 */
function truncateBody(body: string, limit: number): string {
  if (body.length <= limit) return body;

  const tokens: Array<[number, number]> = [];
  for (const match of body.matchAll(JOURNAL_TOKEN)) {
    const start = match.index ?? 0;
    tokens.push([start, start + match[0].length]);
  }

  let cut = limit;
  const crossing = tokens.find(([start, end]) => start < cut && cut < end);
  if (crossing) cut = crossing[0];

  const newline = body.lastIndexOf("\n", cut - 1);
  const space = body.lastIndexOf(" ", cut - 1);
  for (const candidate of [newline, space]) {
    const insideToken = tokens.some(
      ([start, end]) => start < candidate && candidate < end,
    );
    if (candidate > limit / 2 && !insideToken) {
      cut = candidate;
      break;
    }
  }

  // Step back out of a partially written inline link, if the cut landed inside one.
  for (let attempt = 0; attempt < 5 && cut > 0; attempt += 1) {
    const lineStart = body.lastIndexOf("\n", cut - 1) + 1;
    const segment = body.slice(lineStart, cut);
    const openBracket = segment.lastIndexOf("[");
    if (openBracket > segment.lastIndexOf("]")) {
      cut = lineStart + openBracket;
      continue;
    }
    const destination = segment.lastIndexOf("](");
    if (destination >= 0 && segment.indexOf(")", destination) === -1) {
      const linkStart = segment.lastIndexOf("[", destination);
      cut = lineStart + (linkStart >= 0 ? linkStart : destination);
      continue;
    }
    break;
  }

  const trimmed = body.slice(0, cut).trimEnd();
  return trimmed ? `${trimmed}…` : "";
}

export function NoteCard({
  note,
  highlight,
  selectable,
  selected,
  onToggleSelected,
  onDeleted,
}: NoteCardProps) {
  const [showSummary, setShowSummary] = useState(false);
  const [showComments, setShowComments] = useState(false);
  const [editing, setEditing] = useState(false);
  const [reviewing, setReviewing] = useState(false);
  const [showTranscript, setShowTranscript] = useState(false);
  const [showFullBody, setShowFullBody] = useState(false);
  const [tagsOpen, setTagsOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [removingTagId, setRemovingTagId] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [trashNotice, setTrashNotice] = useState<{
    deletedAt: string | null;
  } | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);

  const deleteNote = useDeleteNote();
  const restoreNote = useRestoreNote();
  const reprocess = useReprocessNote();
  const retryJob = useRetryJob();
  const pinNote = usePinNote();
  const removeNoteTag = useRemoveNoteTag();
  const { data: jobs = [] } = useJobs();
  const latestJob = jobs.find((job) => job.note_id === note.id);
  const failedJob =
    !note.active_job && latestJob?.status === "failed" ? latestJob : null;

  const createdDate = toISODate(new Date(note.created_at));
  const backdated = note.entry_date !== createdDate;
  const hasLocation = note.location_name !== null || note.latitude !== null;
  const pinned = note.pinned_at !== null;
  const hasAudio = note.attachments.some((item) => item.kind === "audio");
  const trimmedTranscript = note.transcript_text?.trim() ?? "";
  const hasSeparateTranscript =
    trimmedTranscript.length > 0 && trimmedTranscript !== note.body.trim();
  const bodyIsLong = note.body.trim().length > BODY_PREVIEW_LIMIT;
  const bodyPreview = useMemo(
    () => truncateBody(note.body, BODY_PREVIEW_LIMIT),
    [note.body],
  );
  const busy =
    pinNote.isPending ||
    reprocess.isPending ||
    deleteNote.isPending ||
    restoreNote.isPending;

  useEffect(() => {
    if (!menuOpen) return;
    const onPointerDown = (event: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        setMenuOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMenuOpen(false);
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [menuOpen]);

  useEffect(() => {
    if (!trashNotice) return;
    const timer = window.setTimeout(() => setTrashNotice(null), 8000);
    return () => window.clearTimeout(timer);
  }, [trashNotice]);

  const togglePin = () => {
    setMenuOpen(false);
    setActionError(null);
    pinNote.mutate(
      { id: note.id, pinned: !pinned },
      {
        onSuccess: () => setActionError(null),
        onError: (err) => setActionError(errorMessage(err)),
      },
    );
  };

  const runReprocess = (tasks?: string[]) => {
    setMenuOpen(false);
    setActionError(null);
    reprocess.mutate(
      { id: note.id, tasks },
      { onError: (err) => setActionError(errorMessage(err)) },
    );
  };

  const remove = () => {
    setMenuOpen(false);
    setActionError(null);
    deleteNote.mutate(note.id, {
      onSuccess: (result) => {
        if (!onDeleted) setTrashNotice({ deletedAt: result.deleted_at });
        onDeleted?.(note, result);
      },
      onError: (err) => setActionError(errorMessage(err)),
    });
  };

  const undoDelete = () => {
    setActionError(null);
    restoreNote.mutate(note.id, {
      onSuccess: () => setTrashNotice(null),
      onError: (err) => setActionError(errorMessage(err)),
    });
  };

  const copyLink = async () => {
    setMenuOpen(false);
    setActionError(null);
    try {
      await navigator.clipboard.writeText(
        `${window.location.origin}/notes/${note.id}`,
      );
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch (err) {
      setActionError(errorMessage(err));
    }
};

  const removeTag = (tag: TagOut) => {
    setActionError(null);
    setRemovingTagId(tag.id);
    removeNoteTag.mutate(
      { noteId: note.id, tagId: tag.id },
      {
        onError: (err) => setActionError(errorMessage(err)),
        onSettled: () => setRemovingTagId(null),
      },
    );
  };

  return (
    <article
      id={`note-${note.id}`}
      className={cn(
        "card scroll-mt-24 p-4 sm:p-5",
        highlight ? "ring-2 ring-teal-500/60" : "",
        selected ? "ring-2 ring-teal-500/70" : "",
      )}
    >
      <header className="flex items-start gap-2.5">
        {selectable ? (
          <label className={cn("flex cursor-pointer items-center pt-2", TOUCH_TARGET)}>
            <input
              type="checkbox"
              checked={Boolean(selected)}
              onChange={() => onToggleSelected?.()}
              className="h-4 w-4 cursor-pointer accent-teal-600"
              aria-label="Select note"
            />
          </label>
        ) : null}
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-teal-700/10 text-sm font-semibold text-teal-800 dark:bg-teal-400/10 dark:text-teal-300">
          {note.author.display_name.slice(0, 1).toUpperCase()}
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
            <span className="text-sm font-semibold text-stone-800 dark:text-stone-100">
              {note.author.display_name}
            </span>
            <span className="text-xs text-stone-600 dark:text-stone-300">@{note.author.username}</span>
            <span className="text-xs text-stone-400 dark:text-stone-500">·</span>
            <time
              className="text-xs text-stone-600 dark:text-stone-300"
              dateTime={note.created_at}
              title={new Date(note.created_at).toLocaleString()}
            >
              {relativeTime(note.created_at)} · {formatTime(note.created_at)}
            </time>
          </div>
          <div className="mt-1 flex flex-wrap items-center gap-1.5">
            {backdated ? (
              <span className="chip inline-flex items-center gap-1 border border-amber-300/70 bg-amber-50 text-xs text-amber-800 dark:border-amber-700/60 dark:bg-amber-900/30 dark:text-amber-300">
                <CalendarDays className="h-3 w-3" />
                {formatEntryDate(note.entry_date)}
              </span>
            ) : (
              <span className="text-xs text-stone-600 dark:text-stone-300">{formatEntryDate(note.entry_date)}</span>
            )}
            {pinned ? (
              <span className="chip inline-flex items-center gap-1 border border-teal-200 bg-teal-50 text-xs text-teal-700 dark:border-teal-900/60 dark:bg-teal-950/40 dark:text-teal-300">
                <Pin className="h-3 w-3" /> Pinned
              </span>
            ) : null}
            {note.source === "telegram" ? (
              <span className="chip inline-flex items-center gap-1 border border-sky-200 bg-sky-50 text-xs text-sky-700 dark:border-sky-900/60 dark:bg-sky-950/40 dark:text-sky-300">
                <Send className="h-3 w-3" /> Telegram
              </span>
            ) : null}
            {hasLocation ? (
              <a
                href={
                  note.latitude !== null && note.longitude !== null
                    ? `https://www.openstreetmap.org/?mlat=${note.latitude}&mlon=${note.longitude}#map=15/${note.latitude}/${note.longitude}`
                    : undefined
                }
                target="_blank"
                rel="noreferrer"
                className="chip inline-flex max-w-[16rem] items-center gap-1 border border-stone-200 bg-stone-50 text-xs text-stone-600 hover:bg-stone-100 dark:border-stone-700 dark:bg-stone-800 dark:text-stone-300"
              >
                <MapPin className="h-3 w-3 shrink-0" />
                <span className="truncate">
                  {note.location_name ??
                    `${note.latitude?.toFixed(3)}, ${note.longitude?.toFixed(3)}`}
                </span>
              </a>
            ) : null}
            {note.active_job ? <JobPill job={note.active_job} /> : null}
            {failedJob ? (
              <span className="chip inline-flex items-center gap-1 border border-red-200 bg-red-50 text-xs text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300">
                <AlertCircle className="h-3 w-3" /> AI failed
                <button
                  type="button"
                  className={cn("ml-0.5 inline-flex items-center gap-0.5 rounded-full px-1 hover:bg-red-100 dark:hover:bg-red-900/40", TOUCH_TARGET)}
                  onClick={() => retryJob.mutate(failedJob.id)}
                  disabled={retryJob.isPending}
                >
                  <RotateCw className="h-3 w-3" /> Retry
                </button>
              </span>
            ) : null}
            {note.has_pending_review ? (
              <span className="chip border border-violet-200 bg-violet-50 text-xs text-violet-700 dark:border-violet-900/60 dark:bg-violet-950/40 dark:text-violet-300">
                Needs review
              </span>
            ) : null}
          </div>
        </div>
      </header>

      <div className="mt-3">
        {note.title ? (
          <h2 className="mb-1.5 font-serif text-lg font-semibold leading-snug text-stone-900 dark:text-stone-50">
            <Link
              to={`/notes/${note.id}`}
              className="transition hover:text-teal-700 hover:underline dark:hover:text-teal-300"
            >
              {note.title}
            </Link>
          </h2>
        ) : null}

        {note.summary ? (
          <div className="mb-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => setShowSummary((value) => !value)}
                className={cn(ACCORDION_PILL, TOUCH_TARGET)}
                aria-expanded={showSummary}
              >
                <Sparkles className="h-3 w-3" />
                AI summary
                {showSummary ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
              </button>
              <button
                type="button"
                onClick={() => setEditing(true)}
                aria-label="Edit AI summary"
                title="Edit AI summary"
                className={cn(ACCORDION_PILL, TOUCH_TARGET)}
              >
                <Pencil className="h-3 w-3" /> Edit
              </button>
            </div>
            {showSummary ? (
              <div className="mt-2 rounded-xl border border-teal-100 bg-teal-50/50 px-3 py-2 dark:border-teal-900/50 dark:bg-teal-950/20">
                <MarkdownBody body={note.summary} compact />
              </div>
            ) : null}
          </div>
        ) : null}

        <MarkdownBody
          body={bodyIsLong && !showFullBody ? bodyPreview : note.body}
          refs={note.date_refs}
        />

        {bodyIsLong ? (
          <button
            type="button"
            onClick={() => setShowFullBody((value) => !value)}
            aria-expanded={showFullBody}
            className={cn("mt-1 inline-flex items-center gap-1 rounded-full px-2 py-1 text-xs font-medium text-teal-800 transition hover:bg-teal-50 dark:text-teal-200 dark:hover:bg-teal-900/30", TOUCH_TARGET)}
          >
            {showFullBody ? (
              <ChevronUp className="h-3 w-3" />
            ) : (
              <ChevronDown className="h-3 w-3" />
            )}
            {showFullBody ? "Show less" : "Show more"}
          </button>
        ) : null}

        {hasSeparateTranscript ? (
          <div className="mt-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => setShowTranscript((value) => !value)}
                className={cn(ACCORDION_PILL, TOUCH_TARGET)}
                aria-expanded={showTranscript}
              >
                {showTranscript ? (
                  <ChevronUp className="h-3 w-3" />
                ) : (
                  <ChevronDown className="h-3 w-3" />
                )}
                Transcript
              </button>
              <button
                type="button"
                onClick={() => setEditing(true)}
                aria-label="Edit transcript"
                title="Edit transcript"
                className={cn(ACCORDION_PILL, TOUCH_TARGET)}
              >
                <Pencil className="h-3 w-3" /> Edit
              </button>
            </div>
            {showTranscript ? (
              <div className="mt-1 rounded-xl border border-stone-200 bg-stone-50 px-3 py-2 dark:border-stone-700 dark:bg-stone-800/50">
                <p className="whitespace-pre-wrap text-[13px] leading-relaxed text-stone-600 dark:text-stone-300">
                  {trimmedTranscript}
                </p>
              </div>
            ) : null}
          </div>
        ) : null}
      </div>

      {note.attachments.length ? (
        <div className="mt-3">
          <NoteAttachments
            attachments={note.attachments}
            showTranscripts={!trimmedTranscript}
          />
        </div>
      ) : null}

      <div className="mt-3 flex flex-wrap items-center gap-1.5">
        {note.tags.map((tag) => (
          <TagChip
            key={tag.id}
            tag={tag}
            to={`/?tags=${encodeURIComponent(tag.slug)}`}
            size="sm"
            onRemove={
              removingTagId === tag.id ? undefined : () => removeTag(tag)
            }
            className={cn(removingTagId === tag.id && "opacity-60")}
          />
        ))}
        <button
          type="button"
          onClick={() => setTagsOpen(true)}
          className={cn("chip inline-flex items-center gap-0.5 border border-dashed border-stone-300 bg-transparent px-2 py-0.5 text-xs font-medium text-stone-600 hover:bg-stone-50 dark:border-stone-700 dark:text-stone-300 dark:hover:bg-stone-800", TOUCH_TARGET)}
        >
          <Plus className="h-3 w-3" /> Add tag
        </button>
      </div>

      <footer className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-stone-200 pt-2 dark:border-stone-800">
        <div className="flex flex-wrap items-center gap-2 sm:gap-2.5">
          <Link
            to={`/notes/${note.id}`}
            className={cn(
              FOOTER_TARGET,
              "inline-flex items-center justify-center gap-1.5 rounded-full px-3 text-xs font-semibold transition",
              note.has_pending_review
                ? "border border-stone-200 bg-transparent text-stone-600 hover:bg-stone-100 dark:border-stone-700 dark:text-stone-300 dark:hover:bg-stone-800"
                : "border border-teal-200 bg-teal-50 text-teal-800 hover:bg-teal-100 dark:border-teal-800 dark:bg-teal-950/40 dark:text-teal-200 dark:hover:bg-teal-900/50",
            )}
            title="Open note"
            aria-label={note.title ? `Open note: ${note.title}` : "Open note"}
          >
            <ArrowUpRight className="h-4 w-4" />
            Open
          </Link>
          {!note.summary &&
          !note.transcript_text &&
          !note.active_job &&
          !note.has_pending_review ? (
            <button
              type="button"
              className={cn(
                FOOTER_TARGET,
                "btn-ghost inline-flex items-center justify-center gap-1.5 rounded-full px-2.5 text-xs font-medium text-stone-600 dark:text-stone-300",
              )}
              onClick={() => runReprocess()}
              disabled={reprocess.isPending}
              title="Queue AI processing for this note"
            >
              <Sparkles className="h-4 w-4" />
              Run AI
            </button>
          ) : null}
          <button
            type="button"
            className={cn(
              FOOTER_TARGET,
              "btn-ghost inline-flex items-center justify-center gap-1.5 rounded-full px-2.5 text-xs font-medium text-stone-600 transition dark:text-stone-300",
              showComments ? "bg-stone-100 dark:bg-stone-800" : "",
            )}
            onClick={() => setShowComments((value) => !value)}
            aria-expanded={showComments}
            aria-label={`${showComments ? "Hide" : "Show"} ${note.comments_count} ${note.comments_count === 1 ? "comment" : "comments"}`}
            title={`${note.comments_count} ${note.comments_count === 1 ? "comment" : "comments"}`}
          >
            <MessageCircle className="h-4 w-4" />
            {note.comments_count}
          </button>

          <div className="relative" ref={menuRef}>
            <button
              type="button"
              className={cn(
                FOOTER_TARGET,
                "btn-ghost inline-flex items-center justify-center gap-1.5 rounded-full px-2.5 text-xs font-medium text-stone-600 transition dark:text-stone-300",
                menuOpen ? "bg-stone-100 dark:bg-stone-800" : "",
              )}
              onClick={() => setMenuOpen((value) => !value)}
              aria-haspopup="menu"
              aria-expanded={menuOpen}
              aria-label="Note actions"
              title={copied ? "Link copied" : "Note actions"}
            >
              <MoreHorizontal className="h-4 w-4" />
              More
            </button>

            {menuOpen ? (
              <div
                role="menu"
                className="absolute bottom-full left-0 z-50 mb-1 w-56 rounded-xl border border-stone-200 bg-white p-1 shadow-lg dark:border-stone-700 dark:bg-stone-900"
              >
                <MenuItem
                  icon={<Pencil className="h-3.5 w-3.5" />}
                  label="Edit"
                  onClick={() => {
                    setMenuOpen(false);
                    setEditing(true);
                  }}
                />
                <MenuItem
                  icon={
                    pinned ? <PinOff className="h-3.5 w-3.5" /> : <Pin className="h-3.5 w-3.5" />
                  }
                  label={pinned ? "Unpin" : "Pin"}
                  onClick={togglePin}
                  disabled={pinNote.isPending}
                />
                <MenuItem
                  icon={<Copy className="h-3.5 w-3.5" />}
                  label={copied ? "Link copied" : "Copy link"}
                  onClick={() => void copyLink()}
                />
                <div className="my-1 border-t border-stone-100 dark:border-stone-800" />
                <MenuItem
                  icon={<RotateCw className="h-3.5 w-3.5" />}
                  label="Re-run all AI"
                  onClick={() => runReprocess()}
                  disabled={reprocess.isPending}
                />
                <MenuItem
                  icon={<RotateCw className="h-3.5 w-3.5" />}
                  label="Re-run title only"
                  onClick={() => runReprocess(["title"])}
                  disabled={reprocess.isPending}
                />
                <MenuItem
                  icon={<RotateCw className="h-3.5 w-3.5" />}
                  label="Re-run summary only"
                  onClick={() => runReprocess(["summary"])}
                  disabled={reprocess.isPending}
                />
                <MenuItem
                  icon={<RotateCw className="h-3.5 w-3.5" />}
                  label="Re-run tags only"
                  onClick={() => runReprocess(["tags"])}
                  disabled={reprocess.isPending}
                />
                {hasAudio ? (
                  <MenuItem
                    icon={<RotateCw className="h-3.5 w-3.5" />}
                    label="Re-run transcription"
                    onClick={() => runReprocess(["transcribe"])}
                    disabled={reprocess.isPending}
                  />
                ) : null}
                <div className="my-1 border-t border-stone-100 dark:border-stone-800" />
                <MenuItem
                  icon={<Trash2 className="h-3.5 w-3.5" />}
                  label="Move to Trash"
                  onClick={remove}
                  disabled={deleteNote.isPending}
                  danger
                />
              </div>
            ) : null}
          </div>

          {busy ? (
            <span className="inline-flex items-center gap-1 px-1 text-xs text-stone-600 dark:text-stone-300">
              <RotateCw className="h-3 w-3 animate-spin" /> Working…
            </span>
          ) : null}
        </div>

        {note.has_pending_review ? (
          <button
            type="button"
            className={cn(
              FOOTER_TARGET,
              "btn-primary inline-flex items-center justify-center gap-1.5 rounded-full px-3 text-xs font-semibold",
            )}
            onClick={() => setReviewing(true)}
          >
            <Sparkles className="h-3.5 w-3.5" />
            Review AI suggestions
          </button>
        ) : null}
      </footer>

      {trashNotice ? (
        <div
          role="status"
          aria-live="polite"
          className="mt-2 flex flex-wrap items-center gap-2 rounded-xl border border-teal-200 bg-teal-50 px-2.5 py-1.5 text-xs text-teal-800 dark:border-teal-900/60 dark:bg-teal-950/30 dark:text-teal-200"
        >
          <Trash2 className="h-3.5 w-3.5 shrink-0" />
          <span className="font-medium">
            Moved to Trash
            {trashNotice.deletedAt
              ? ` · ${relativeTime(trashNotice.deletedAt)}`
              : ""}
            .
          </span>
          <button
            type="button"
            onClick={undoDelete}
            disabled={restoreNote.isPending}
            className={cn("inline-flex items-center justify-center gap-1 rounded-full px-2 font-semibold text-teal-700 transition hover:bg-teal-100 disabled:opacity-60 dark:text-teal-300 dark:hover:bg-teal-900/40", TOUCH_TARGET)}
          >
            <RotateCcw
              className={cn("h-3 w-3", restoreNote.isPending && "animate-spin")}
            />
            Undo
          </button>
        </div>
      ) : null}

      {actionError ? (
        <p className="mt-1.5 rounded-lg bg-red-50 px-2 py-1 text-xs text-red-700 dark:bg-red-950/40 dark:text-red-300">
          {actionError}
        </p>
      ) : null}

      {showComments ? (
        <div className="mt-3 border-t border-stone-100 pt-3 dark:border-stone-800">
          <NoteComments noteId={note.id} />
        </div>
      ) : null}

      <NoteEditModal note={note} open={editing} onClose={() => setEditing(false)} />
      <NoteTagsEditor note={note} open={tagsOpen} onClose={() => setTagsOpen(false)} />
      <ReviewModal note={note} open={reviewing} onClose={() => setReviewing(false)} />
    </article>
  );
}
