import { Link } from "react-router-dom";
import {
  ArrowUpRight,
  MessageCircle,
  Pencil,
  Pin,
  PinOff,
  Plus,
  RotateCw,
  Sparkles,
} from "lucide-react";
import type { NoteOut, TagOut } from "../../api/types";
import {
  cn,
  formatDateTime,
  formatEntryDate,
  formatNumericEntryDate,
  formatTime,
  toISODate,
} from "../../lib/utils";
import { TagChip } from "../ui/TagChip";
import { NoteCardMenu } from "./NoteCardMenu";
import { FOOTER_TARGET, HAIRLINE } from "./noteCardStyles";

interface NoteCardFooterProps {
  note: NoteOut;
  tags: TagOut[];
  removingTagId: string | null;
  showComments: boolean;
  pinned: boolean;
  hasAudio: boolean;
  copied: boolean;
  busy: boolean;
  pinPending: boolean;
  reprocessPending: boolean;
  deletePending: boolean;
  onAddTag: () => void;
  onRemoveTag: (tag: TagOut) => void;
  onToggleComments: () => void;
  onReprocess: (tasks?: string[]) => void;
  onEdit: () => void;
  onTogglePin: () => void;
  onCopyLink: () => void;
  onRemove: () => void;
  onReview: () => void;
}

const ACTION =
  "rounded-lg text-[11px] font-medium uppercase tracking-[0.08em] text-stone-400 transition hover:bg-stone-100 hover:text-stone-800 disabled:opacity-50 dark:text-stone-400 dark:hover:bg-white/5 dark:hover:text-stone-100";

export function NoteCardFooter({
  note,
  tags,
  removingTagId,
  showComments,
  pinned,
  hasAudio,
  copied,
  busy,
  pinPending,
  reprocessPending,
  deletePending,
  onAddTag,
  onRemoveTag,
  onToggleComments,
  onReprocess,
  onEdit,
  onTogglePin,
  onCopyLink,
  onRemove,
  onReview,
}: NoteCardFooterProps) {
  const createdDate = toISODate(new Date(note.created_at));
  const backdated = note.entry_date !== createdDate;
  const entryLabel = formatEntryDate(note.entry_date);
  const createdLabel = formatDateTime(note.created_at);
  const dateTitle = backdated
    ? `Entry date: ${entryLabel} (backdated) · Created: ${createdLabel}`
    : `Entry date: ${entryLabel}`;
  const timeTitle = `Created: ${createdLabel}`;

  return (
    <footer className={cn("mt-4 border-t pt-3", HAIRLINE)}>
      <div className="flex flex-wrap items-center gap-1.5">
        {tags.map((tag) => (
          <TagChip
            key={tag.id}
            tag={tag}
            to={`/?tags=${encodeURIComponent(tag.slug)}`}
            size="sm"
            onRemove={removingTagId === tag.id ? undefined : () => onRemoveTag(tag)}
            className={cn(
              "text-[10px] [&>span]:text-[10px]",
              removingTagId === tag.id && "opacity-60",
            )}
          />
        ))}
        <button
          type="button"
          onClick={onAddTag}
          className={cn(
            ACTION,
            FOOTER_TARGET,
            "inline-flex items-center gap-1 border border-dashed border-stone-300 px-2 hover:border-emerald-400/60 hover:text-emerald-700 dark:border-white/15 dark:hover:text-emerald-300",
          )}
        >
          <Plus className="h-3 w-3" /> Add tag
        </button>
      </div>

      <div className={cn("mt-2 flex flex-wrap items-center gap-1 border-t pt-2", HAIRLINE)}>
        <Link
          to={`/notes/${note.id}`}
          className={cn(
            ACTION,
            FOOTER_TARGET,
            "inline-flex items-center gap-1.5 px-2 hover:text-emerald-700 dark:hover:text-emerald-300",
          )}
          title="Open note"
          aria-label={note.title ? `Open note: ${note.title}` : "Open note"}
        >
          <ArrowUpRight className="h-3.5 w-3.5" />
          Open
        </Link>

        {!note.summary &&
        !note.transcript_text &&
        !note.active_job &&
        !note.has_pending_review ? (
          <button
            type="button"
            className={cn(ACTION, FOOTER_TARGET, "inline-flex items-center gap-1.5 px-2")}
            onClick={() => onReprocess()}
            disabled={reprocessPending}
            title="Queue AI processing for this note"
          >
            <Sparkles className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Run AI</span>
          </button>
        ) : null}

        <button
          type="button"
          className={cn(
            ACTION,
            FOOTER_TARGET,
            "inline-flex items-center gap-1.5 px-2",
            showComments ? "bg-stone-100 dark:bg-white/5" : "",
          )}
          onClick={onToggleComments}
          aria-expanded={showComments}
          aria-label={`${showComments ? "Hide" : "Show"} ${note.comments_count} ${note.comments_count === 1 ? "comment" : "comments"}`}
          title={`${note.comments_count} ${note.comments_count === 1 ? "comment" : "comments"}`}
        >
          <MessageCircle className="h-3.5 w-3.5" />
          {note.comments_count}
        </button>

        <button
          type="button"
          className={cn(
            ACTION,
            FOOTER_TARGET,
            "inline-flex items-center gap-1.5 px-2",
            pinned ? "text-emerald-700 dark:text-emerald-300" : "",
          )}
          onClick={onTogglePin}
          disabled={pinPending}
          aria-pressed={pinned}
          aria-label={pinned ? "Unpin note" : "Pin note"}
          title={pinned ? "Unpin note" : "Pin note"}
        >
          {pinned ? (
            <PinOff className="h-3.5 w-3.5" />
          ) : (
            <Pin className="h-3.5 w-3.5" />
          )}
          {pinned ? "Unpin" : "Pin"}
        </button>

        <button
          type="button"
          className={cn(ACTION, FOOTER_TARGET, "inline-flex items-center gap-1.5 px-2")}
          onClick={onEdit}
          aria-label="Edit note"
          title="Edit note"
        >
          <Pencil className="h-3.5 w-3.5" />
          <span className="hidden sm:inline">Edit</span>
        </button>

        <NoteCardMenu
          pinned={pinned}
          copied={copied}
          hasAudio={hasAudio}
          pinPending={pinPending}
          reprocessPending={reprocessPending}
          deletePending={deletePending}
          onEdit={onEdit}
          onTogglePin={onTogglePin}
          onCopyLink={onCopyLink}
          onReprocess={onReprocess}
          onRemove={onRemove}
        />

        {busy ? (
          <span className="inline-flex items-center gap-1 px-1 text-[11px] text-stone-400 dark:text-stone-500">
            <RotateCw className="h-3 w-3 animate-spin" /> Working…
          </span>
        ) : null}

        {note.has_pending_review ? (
          <button
            type="button"
            className={cn(
              FOOTER_TARGET,
              "btn-mint inline-flex items-center justify-center gap-1.5 rounded-full px-3.5 text-xs font-semibold transition",
            )}
            onClick={onReview}
          >
            <Sparkles className="h-3.5 w-3.5" />
            Review AI suggestions
          </button>
        ) : null}

        <div className="ml-auto flex shrink-0 items-center gap-1.5 whitespace-nowrap pl-1 text-[11px] tabular-nums text-stone-400 dark:text-stone-500">
          <time dateTime={note.entry_date} title={dateTitle}>
            {formatNumericEntryDate(note.entry_date)}
          </time>
          <span aria-hidden="true">·</span>
          <time dateTime={note.created_at} title={timeTitle}>
            {formatTime(note.created_at)}
          </time>
        </div>
      </div>
    </footer>
  );
}
