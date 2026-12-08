import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { ChevronLeft, ChevronRight, RotateCcw, Trash2 } from "lucide-react";
import {
  usePermanentDeleteNote,
  useRestoreNote,
  useTrash,
} from "../../api/queries";
import type { NoteOut } from "../../api/types";
import { ConfirmModal } from "../../components/ui/ConfirmModal";
import { EmptyState, PageLoader } from "../../components/ui/Feedback";
import { useSpace } from "../../context/SpaceContext";
import { useTransientNotice } from "../../hooks/useTransientNotice";
import { cn, errorMessage, formatEntryDate, relativeTime } from "../../lib/utils";

const PER_PAGE = 20;

function noteTitle(note: NoteOut): string {
  return note.title?.trim() || note.body.trim().slice(0, 80) || "Untitled note";
}

export function TrashPage() {
  const { selectedSpaceId, selectedSpace, spaces } = useSpace();
  const [page, setPage] = useState(1);
  const [actionError, setActionError] = useState<string | null>(null);
  const { notice, showNotice, clearNotice } = useTransientNotice(4000);
  const [pendingDelete, setPendingDelete] = useState<NoteOut | null>(null);

  const params = useMemo(
    () => ({
      space_id: selectedSpaceId ?? undefined,
      page,
      per_page: PER_PAGE,
    }),
    [selectedSpaceId, page],
  );
  const trash = useTrash(params);
  const restoreNote = useRestoreNote();
  const permanentDelete = usePermanentDeleteNote();

  const notes = trash.data?.items ?? [];
  const total = trash.data?.total ?? 0;
  const totalPages = Math.max(1, trash.data?.pages ?? 1);
  const busy = restoreNote.isPending || permanentDelete.isPending;

  const spaceNames = useMemo(
    () => new Map(spaces.map((space) => [space.id, space.name])),
    [spaces],
  );

  useEffect(() => {
    setPage(1);
    setActionError(null);
    clearNotice();
  }, [selectedSpaceId, clearNotice]);

  useEffect(() => {
    if (trash.data && page > totalPages) setPage(totalPages);
  }, [trash.data, page, totalPages]);

  const restore = (note: NoteOut) => {
    setActionError(null);
    clearNotice();
    restoreNote.mutate(note.id, {
      onSuccess: () => showNotice(`Restored “${noteTitle(note)}”.`),
      onError: (err) => setActionError(errorMessage(err)),
    });
  };

  const removeForever = () => {
    const note = pendingDelete;
    if (!note) return;
    setActionError(null);
    clearNotice();
    permanentDelete.mutate(note.id, {
      onSuccess: () => {
        showNotice(`Deleted “${noteTitle(note)}” permanently.`);
        setPendingDelete(null);
      },
      onError: (err) => setActionError(errorMessage(err)),
    });
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-serif text-2xl font-semibold text-stone-900 dark:text-stone-50">
            Trash
          </h1>
          <p className="text-sm text-stone-500 dark:text-stone-400">
            {selectedSpace
              ? `Deleted notes from ${selectedSpace.name}. Restore them or delete them for good.`
              : "Deleted notes across all your spaces. Restore them or delete them for good."}
          </p>
        </div>
        <Link
          to="/"
          className="btn-secondary shrink-0 rounded-full px-3 py-1.5 text-xs"
        >
          Back to notes
        </Link>
      </div>

      {actionError ? (
        <p
          role="alert"
          className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300"
        >
          {actionError}
        </p>
      ) : null}

      {notice ? (
        <p
          role="status"
          aria-live="polite"
          className="text-xs font-medium text-teal-700 dark:text-teal-400"
        >
          {notice}
        </p>
      ) : null}

      {trash.isLoading ? <PageLoader label="Loading Trash" /> : null}

      {trash.isError ? (
        <EmptyState
          icon={<Trash2 className="h-8 w-8" />}
          title="Could not load Trash"
          description="The API did not respond. Try again in a moment."
          action={
            <button
              type="button"
              className="btn-secondary"
              onClick={() => void trash.refetch()}
            >
              Retry
            </button>
          }
        />
      ) : null}

      {!trash.isLoading && !trash.isError && !notes.length ? (
        <EmptyState
          icon={<Trash2 className="h-9 w-9" />}
          title="Trash is empty"
          description={
            selectedSpace
              ? `Nothing from ${selectedSpace.name} has been deleted.`
              : "Nothing has been deleted. Notes you move to Trash will appear here."
          }
          action={
            <Link to="/" className="btn-secondary">
              Back to notes
            </Link>
          }
        />
      ) : null}

      {!trash.isLoading && !trash.isError && notes.length ? (
        <div className="space-y-3">
          {notes.map((note) => {
            const restoring =
              restoreNote.isPending && restoreNote.variables === note.id;
            const deleting =
              permanentDelete.isPending &&
              permanentDelete.variables === note.id;
            const spaceName = spaceNames.get(note.space_id ?? "");
            const preview = note.summary?.trim() || note.body.trim();

            return (
              <article key={note.id} className="card p-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <h2 className="font-serif text-base font-semibold leading-snug text-stone-900 dark:text-stone-50">
                      {noteTitle(note)}
                    </h2>
                    <p className="mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] text-stone-400">
                      <span>{note.author.display_name}</span>
                      <span>·</span>
                      <span>entry {formatEntryDate(note.entry_date)}</span>
                      <span>·</span>
                      <span>
                        deleted{" "}
                        {note.deleted_at
                          ? relativeTime(note.deleted_at)
                          : "recently"}
                      </span>
                      {!selectedSpaceId ? (
                        <>
                          <span>·</span>
                          <span>
                            {note.space_id
                              ? spaceName ?? "Shared space"
                              : "Personal"}
                          </span>
                        </>
                      ) : null}
                    </p>
                    {preview ? (
                      <p className="mt-2 line-clamp-3 whitespace-pre-wrap text-sm leading-relaxed text-stone-600 dark:text-stone-300">
                        {preview}
                      </p>
                    ) : null}
                    {note.tags.length ? (
                      <div className="mt-2 flex flex-wrap gap-1">
                        {note.tags.map((tag) => (
                          <span
                            key={tag.id}
                            className="chip border border-stone-200 bg-stone-50 text-[11px] text-stone-500 dark:border-stone-700 dark:bg-stone-800 dark:text-stone-400"
                          >
                            #{tag.slug}
                          </span>
                        ))}
                      </div>
                    ) : null}
                  </div>

                  <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      className="btn-secondary rounded-full px-2.5 py-1 text-xs text-teal-700 dark:text-teal-300"
                      onClick={() => restore(note)}
                      disabled={busy}
                    >
                      <RotateCcw
                        className={cn("h-3.5 w-3.5", restoring && "animate-spin")}
                      />
                      {restoring ? "Restoring…" : "Restore"}
                    </button>
                    <button
                      type="button"
                      className="btn-secondary rounded-full px-2.5 py-1 text-xs text-red-600 dark:text-red-400"
                      onClick={() => setPendingDelete(note)}
                      disabled={busy}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      {deleting ? "Deleting…" : "Delete forever"}
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      ) : null}

      {!trash.isLoading && !trash.isError && notes.length ? (
        <div className="flex flex-wrap items-center justify-between gap-2 pb-4 text-xs text-stone-500 dark:text-stone-400">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              className="btn-secondary rounded-full px-2.5 py-1 text-xs"
              onClick={() => setPage((value) => Math.max(1, value - 1))}
              disabled={page <= 1}
            >
              <ChevronLeft className="h-3.5 w-3.5" /> Prev
            </button>
            <span className="font-medium">
              Page {page} of {totalPages}
            </span>
            <button
              type="button"
              className="btn-secondary rounded-full px-2.5 py-1 text-xs"
              onClick={() => setPage((value) => Math.min(totalPages, value + 1))}
              disabled={page >= totalPages}
            >
              Next <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>
          <span>
            {total} note{total === 1 ? "" : "s"} in Trash
          </span>
        </div>
      ) : null}

      <ConfirmModal
        open={pendingDelete !== null}
        title="Delete forever"
        destructive
        busy={permanentDelete.isPending}
        confirmLabel="Delete forever"
        onCancel={() => setPendingDelete(null)}
        onConfirm={removeForever}
      >
        <p className="text-sm text-stone-600 dark:text-stone-300">
          Permanently delete “{pendingDelete ? noteTitle(pendingDelete) : ""}”? This cannot be
          undone.
        </p>
      </ConfirmModal>
    </div>
  );
}
