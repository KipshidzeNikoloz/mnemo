import { Link } from "react-router-dom";
import { ArrowUpRight, MessageCircle, RotateCw, Sparkles } from "lucide-react";
import type { NoteOut } from "../../api/types";
import { cn } from "../../lib/utils";
import { NoteCardMenu } from "./NoteCardMenu";
import { FOOTER_TARGET } from "./noteCardStyles";

interface NoteCardFooterProps {
  note: NoteOut;
  showComments: boolean;
  pinned: boolean;
  hasAudio: boolean;
  copied: boolean;
  busy: boolean;
  pinPending: boolean;
  reprocessPending: boolean;
  deletePending: boolean;
  onToggleComments: () => void;
  onReprocess: (tasks?: string[]) => void;
  onEdit: () => void;
  onTogglePin: () => void;
  onCopyLink: () => void;
  onRemove: () => void;
  onReview: () => void;
}

export function NoteCardFooter({
  note,
  showComments,
  pinned,
  hasAudio,
  copied,
  busy,
  pinPending,
  reprocessPending,
  deletePending,
  onToggleComments,
  onReprocess,
  onEdit,
  onTogglePin,
  onCopyLink,
  onRemove,
  onReview,
}: NoteCardFooterProps) {
  return (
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
            onClick={() => onReprocess()}
            disabled={reprocessPending}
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
          onClick={onToggleComments}
          aria-expanded={showComments}
          aria-label={`${showComments ? "Hide" : "Show"} ${note.comments_count} ${note.comments_count === 1 ? "comment" : "comments"}`}
          title={`${note.comments_count} ${note.comments_count === 1 ? "comment" : "comments"}`}
        >
          <MessageCircle className="h-4 w-4" />
          {note.comments_count}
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
          onClick={onReview}
        >
          <Sparkles className="h-3.5 w-3.5" />
          Review AI suggestions
        </button>
      ) : null}
    </footer>
  );
}
