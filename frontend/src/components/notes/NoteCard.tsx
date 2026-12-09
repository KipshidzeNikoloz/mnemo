import { useEffect, useMemo, useState } from "react";
import { RotateCcw, Trash2 } from "lucide-react";
import {
  useDeleteNote,
  usePinNote,
  useRemoveNoteTag,
  useReprocessNote,
  useRestoreNote,
} from "../../api/queries";
import type { DeleteNoteResult, NoteOut, TagOut } from "../../api/types";
import { useCopyToClipboard } from "../../hooks/useCopyToClipboard";
import { truncateBody } from "../../lib/markdown";
import { cn, errorMessage, relativeTime } from "../../lib/utils";
import { NoteCardBody } from "./NoteCardBody";
import { NoteCardFooter } from "./NoteCardFooter";
import { NoteCardHeader } from "./NoteCardHeader";
import { NoteComments } from "./NoteComments";
import { NoteEditModal } from "./NoteEditModal";
import { NoteTagsEditor } from "./NoteTagsEditor";
import { ReviewModal } from "./ReviewModal";
import {
  CARD_SURFACE,
  HAIRLINE,
  PINNED_CARD,
  SELECT_RAIL,
  TOUCH_TARGET,
} from "./noteCardStyles";

interface NoteCardProps {
  note: NoteOut;
  highlight?: boolean;
  selectable?: boolean;
  selected?: boolean;
  onToggleSelected?: () => void;
  onDeleted?: (note: NoteOut, result: DeleteNoteResult) => void;
}

const BODY_PREVIEW_LIMIT = 1200;

export function NoteCard({
  note,
  highlight,
  selectable,
  selected,
  onToggleSelected,
  onDeleted,
}: NoteCardProps) {
  const [showComments, setShowComments] = useState(false);
  const [editing, setEditing] = useState(false);
  const [reviewing, setReviewing] = useState(false);
  const [tagsOpen, setTagsOpen] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [removingTagId, setRemovingTagId] = useState<string | null>(null);
  const [trashNotice, setTrashNotice] = useState<{ deletedAt: string | null } | null>(null);
  const { copied, copy } = useCopyToClipboard();

  const deleteNote = useDeleteNote();
  const restoreNote = useRestoreNote();
  const reprocess = useReprocessNote();
  const pinNote = usePinNote();
  const removeNoteTag = useRemoveNoteTag();

  const pinned = note.pinned_at !== null;
  const hasAudio = note.attachments.some((item) => item.kind === "audio");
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
    if (!trashNotice) return;
    const timer = window.setTimeout(() => setTrashNotice(null), 8000);
    return () => window.clearTimeout(timer);
  }, [trashNotice]);

  const togglePin = () => {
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
    setActionError(null);
    reprocess.mutate(
      { id: note.id, tasks },
      { onError: (err) => setActionError(errorMessage(err)) },
    );
  };

  const remove = () => {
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
    setActionError(null);
    const ok = await copy(`${window.location.origin}/notes/${note.id}`);
    if (!ok) setActionError("Could not copy the note link.");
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
    <div
      className={cn(
        "relative flex min-w-0 flex-col sm:flex-row sm:items-start sm:gap-2",
        selectable ? "pt-14 sm:pt-0" : "",
      )}
    >
      {selectable ? (
        <label
          className={cn(
            "absolute left-1 top-2 flex cursor-pointer items-center sm:static sm:shrink-0 sm:items-start sm:pt-1.5",
            SELECT_RAIL,
          )}
        >
          <input
            type="checkbox"
            checked={Boolean(selected)}
            onChange={() => onToggleSelected?.()}
            className="h-4 w-4 cursor-pointer accent-emerald-400"
            aria-label="Select note"
          />
        </label>
      ) : null}
      <article
        id={`note-${note.id}`}
        className={cn(
          CARD_SURFACE,
          "min-w-0 w-full sm:w-auto sm:flex-1",
          pinned ? PINNED_CARD : "",
          highlight ? "ring-2 ring-emerald-400/60" : "",
          selected ? "ring-2 ring-emerald-300/80" : "",
        )}
      >
        <NoteCardHeader note={note} />

        <NoteCardBody
          note={note}
          bodyPreview={bodyPreview}
          bodyIsLong={bodyIsLong}
          onEditTranscript={() => setEditing(true)}
        />

        <NoteCardFooter
          note={note}
          tags={note.tags}
          removingTagId={removingTagId}
          showComments={showComments}
          pinned={pinned}
          hasAudio={hasAudio}
          copied={copied}
          busy={busy}
          pinPending={pinNote.isPending}
          reprocessPending={reprocess.isPending}
          deletePending={deleteNote.isPending}
          onAddTag={() => setTagsOpen(true)}
          onRemoveTag={removeTag}
          onToggleComments={() => setShowComments((value) => !value)}
          onReprocess={runReprocess}
          onEdit={() => setEditing(true)}
          onTogglePin={togglePin}
          onCopyLink={() => void copyLink()}
          onRemove={remove}
          onReview={() => setReviewing(true)}
        />

        {trashNotice ? (
          <div
            role="status"
            aria-live="polite"
            className="mt-2 flex flex-wrap items-center gap-2 rounded-lg border border-emerald-200/60 bg-emerald-50/60 px-2.5 py-1.5 text-[11px] text-emerald-800 dark:border-white/[0.06] dark:bg-white/5 dark:text-emerald-200"
          >
            <Trash2 className="h-3.5 w-3.5 shrink-0" />
            <span className="font-medium">
              Moved to Trash
              {trashNotice.deletedAt ? ` · ${relativeTime(trashNotice.deletedAt)}` : ""}.
            </span>
            <button
              type="button"
              onClick={undoDelete}
              disabled={restoreNote.isPending}
              className={cn(
                "inline-flex items-center justify-center gap-1 rounded-lg px-2 font-semibold text-emerald-700 transition hover:bg-emerald-100 disabled:opacity-60 dark:text-emerald-300 dark:hover:bg-white/10",
                TOUCH_TARGET,
              )}
            >
              <RotateCcw
                className={cn("h-3 w-3", restoreNote.isPending && "animate-spin")}
              />
              Undo
            </button>
          </div>
        ) : null}

        {actionError ? (
          <p className="mt-1.5 rounded-lg bg-red-50 px-2 py-1 text-[11px] text-red-700 dark:bg-red-950/40 dark:text-red-300">
            {actionError}
          </p>
        ) : null}

        {showComments ? (
          <div className={cn("mt-4 border-t pt-3", HAIRLINE)}>
            <NoteComments noteId={note.id} />
          </div>
        ) : null}

        {editing ? (
          <NoteEditModal note={note} open onClose={() => setEditing(false)} />
        ) : null}
        {tagsOpen ? (
          <NoteTagsEditor note={note} open onClose={() => setTagsOpen(false)} />
        ) : null}
        {reviewing ? (
          <ReviewModal note={note} open onClose={() => setReviewing(false)} />
        ) : null}
      </article>
    </div>
  );
}
