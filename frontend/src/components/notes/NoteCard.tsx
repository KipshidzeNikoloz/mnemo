import { useEffect, useMemo, useState } from "react";
import { Plus, RotateCcw, Trash2 } from "lucide-react";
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
import { TagChip } from "../ui/TagChip";
import { NoteCardBody } from "./NoteCardBody";
import { NoteCardFooter } from "./NoteCardFooter";
import { NoteCardHeader } from "./NoteCardHeader";
import { NoteComments } from "./NoteComments";
import { NoteEditModal } from "./NoteEditModal";
import { NoteTagsEditor } from "./NoteTagsEditor";
import { ReviewModal } from "./ReviewModal";
import { TOUCH_TARGET } from "./noteCardStyles";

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
    <article
      id={`note-${note.id}`}
      className={cn(
        "card scroll-mt-24 p-4 sm:p-5",
        highlight ? "ring-2 ring-teal-500/60" : "",
        selected ? "ring-2 ring-teal-500/70" : "",
      )}
    >
      <NoteCardHeader
        note={note}
        selectable={selectable}
        selected={selected}
        onToggleSelected={onToggleSelected}
      />

      <NoteCardBody
        note={note}
        bodyPreview={bodyPreview}
        bodyIsLong={bodyIsLong}
        onEditSummary={() => setEditing(true)}
        onEditTranscript={() => setEditing(true)}
      />

      <div className="mt-3 flex flex-wrap items-center gap-1.5">
        {note.tags.map((tag) => (
          <TagChip
            key={tag.id}
            tag={tag}
            to={`/?tags=${encodeURIComponent(tag.slug)}`}
            size="sm"
            onRemove={removingTagId === tag.id ? undefined : () => removeTag(tag)}
            className={cn(removingTagId === tag.id && "opacity-60")}
          />
        ))}
        <button
          type="button"
          onClick={() => setTagsOpen(true)}
          className={cn(
            "chip inline-flex items-center gap-0.5 border border-dashed border-stone-300 bg-transparent px-2 py-0.5 text-xs font-medium text-stone-600 hover:bg-stone-50 dark:border-stone-700 dark:text-stone-300 dark:hover:bg-stone-800",
            TOUCH_TARGET,
          )}
        >
          <Plus className="h-3 w-3" /> Add tag
        </button>
      </div>

      <NoteCardFooter
        note={note}
        showComments={showComments}
        pinned={pinned}
        hasAudio={hasAudio}
        copied={copied}
        busy={busy}
        pinPending={pinNote.isPending}
        reprocessPending={reprocess.isPending}
        deletePending={deleteNote.isPending}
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
          className="mt-2 flex flex-wrap items-center gap-2 rounded-xl border border-teal-200 bg-teal-50 px-2.5 py-1.5 text-xs text-teal-800 dark:border-teal-900/60 dark:bg-teal-950/30 dark:text-teal-200"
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
              "inline-flex items-center justify-center gap-1 rounded-full px-2 font-semibold text-teal-700 transition hover:bg-teal-100 disabled:opacity-60 dark:text-teal-300 dark:hover:bg-teal-900/40",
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
        <p className="mt-1.5 rounded-lg bg-red-50 px-2 py-1 text-xs text-red-700 dark:bg-red-950/40 dark:text-red-300">
          {actionError}
        </p>
      ) : null}

      {showComments ? (
        <div className="mt-3 border-t border-stone-100 pt-3 dark:border-stone-800">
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
  );
}
