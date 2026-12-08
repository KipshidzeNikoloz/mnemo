import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import {
  AlertTriangle,
  Archive,
  BookOpen,
  CheckSquare,
  ChevronLeft,
  ChevronDown,
  ChevronRight,
  Download,
  NotebookPen,
  Pin,
  PinOff,
  RotateCcw,
  RotateCw,
  SlidersHorizontal,
  Trash2,
  X,
} from "lucide-react";
import { exportUrl } from "../../api/client";
import {
  useDeleteNote,
  useFeed,
  usePinNote,
  useReprocessNote,
  useRestoreNote,
  useTags,
} from "../../api/queries";
import type { DeleteNoteResult, NoteListParams, NoteOut } from "../../api/types";
import { Composer } from "../../components/composer/Composer";
import { EmptyState, PageLoader } from "../../components/ui/Feedback";
import { NoteCard } from "../../components/notes/NoteCard";
import { ActiveFilterBar, FILTER_KEYS } from "../../components/layout/SidebarFilters";
import { useSpace } from "../../context/SpaceContext";
import { cn, errorMessage, formatEntryDate, relativeTime } from "../../lib/utils";

type BulkAction = "pin" | "unpin" | "reprocess" | "delete";

const GHOST_UTILITY =
  "inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-1.5 text-xs font-medium text-stone-500 transition hover:bg-stone-100 hover:text-stone-800 dark:text-stone-400 dark:hover:bg-stone-800 dark:hover:text-stone-100";

export function FeedPage() {
  const { selectedSpaceId, selectedSpace } = useSpace();
  const [searchParams, setSearchParams] = useSearchParams();
  const { data: tagOptions = [] } = useTags(selectedSpaceId);

  const query = searchParams.get("q") ?? "";
  const tags = searchParams.get("tags") ?? "";
  const dateFrom = searchParams.get("date_from") ?? "";
  const dateTo = searchParams.get("date_to") ?? "";
  const voice = searchParams.get("voice") === "1";
  const media = searchParams.get("media") === "1";
  const needsReview = searchParams.get("review") === "1";
  const pinnedOnly = searchParams.get("pinned") === "1";
  const hasLocationFilter = searchParams.get("has_location") === "1";
  const focus = searchParams.get("focus");
  const composeDate = searchParams.get("compose_date");

  const [page, setPage] = useState(1);
  const [perPage, setPerPage] = useState(10);
  const [composerExpanded, setComposerExpanded] = useState(Boolean(composeDate));
  const [selectMode, setSelectMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [bulkRunning, setBulkRunning] = useState(false);
  const [bulkSummary, setBulkSummary] = useState<string | null>(null);
  const [bulkError, setBulkError] = useState<string | null>(null);
  const [undoDelete, setUndoDelete] = useState<{
    ids: string[];
    deletedAt: string | null;
  } | null>(null);
  const [undoError, setUndoError] = useState<string | null>(null);

  useEffect(() => {
    if (composeDate) setComposerExpanded(true);
  }, [composeDate]);

  const setParam = useCallback(
    (key: string, value: string | null) => {
      setSearchParams(
        (current) => {
          const next = new URLSearchParams(current);
          if (value === null || value === "") next.delete(key);
          else next.set(key, value);
          return next;
        },
        { replace: true },
      );
    },
    [setSearchParams],
  );

  const hasFilters = Boolean(
    query ||
      tags ||
      dateFrom ||
      dateTo ||
      voice ||
      media ||
      needsReview ||
      pinnedOnly ||
      hasLocationFilter,
  );
  const dateRangeInvalid = Boolean(dateFrom && dateTo && dateFrom > dateTo);

  const clearFilters = useCallback(() => {
    setSearchParams(
      (current) => {
        const next = new URLSearchParams(current);
        FILTER_KEYS.forEach((key) => next.delete(key));
        return next;
      },
      { replace: true },
    );
  }, [setSearchParams]);

  useEffect(() => {
    setPage(1);
    setSelectedIds(new Set());
    setUndoDelete(null);
    setUndoError(null);
  }, [
    selectedSpaceId,
    query,
    tags,
    dateFrom,
    dateTo,
    voice,
    media,
    needsReview,
    pinnedOnly,
    hasLocationFilter,
    perPage,
  ]);

  useEffect(() => {
    if (!undoDelete) return;
    const timer = window.setTimeout(() => setUndoDelete(null), 10000);
    return () => window.clearTimeout(timer);
  }, [undoDelete]);

  const params = useMemo<NoteListParams>(
    () => ({
      space_id: selectedSpaceId ?? undefined,
      q: query || undefined,
      tags: tags || undefined,
      date_from: dateRangeInvalid ? undefined : dateFrom || undefined,
      date_to: dateRangeInvalid ? undefined : dateTo || undefined,
      voice: voice || undefined,
      media: media || undefined,
      needs_review: needsReview || undefined,
      pinned: pinnedOnly || undefined,
      has_location: hasLocationFilter || undefined,
      include_pinned: !hasFilters,
      page,
      per_page: perPage,
    }),
    [
      selectedSpaceId,
      query,
      tags,
      dateFrom,
      dateTo,
      dateRangeInvalid,
      voice,
      media,
      needsReview,
      pinnedOnly,
      hasLocationFilter,
      hasFilters,
      page,
      perPage,
    ],
  );

  const feed = useFeed(params);
  const deleteNote = useDeleteNote();
  const restoreNote = useRestoreNote();
  const pinNote = usePinNote();
  const reprocessNote = useReprocessNote();

  const pinned = useMemo(
    () => (page === 1 ? feed.data?.pinned ?? [] : []),
    [feed.data, page],
  );
  const notes = useMemo(() => {
    const pinnedIds = new Set(pinned.map((note) => note.id));
    return (feed.data?.items ?? []).filter((note) => !pinnedIds.has(note.id));
  }, [feed.data, pinned]);

  const totalPages = Math.max(1, feed.data?.pages ?? 1);
  const total = feed.data?.total ?? null;
  const zeroResults =
    Boolean(feed.data) && !notes.length && !pinned.length && !total;
  const pinnedCount = page === 1 ? pinned.length : 0;
  const displayedTotal =
    total !== null ? total + pinnedCount : null;

  useEffect(() => {
    if (feed.data && page > totalPages) setPage(totalPages);
  }, [feed.data, page, totalPages]);

  const visibleIds = useMemo(
    () => [...pinned, ...notes].map((note) => note.id),
    [pinned, notes],
  );
  const allVisibleSelected =
    visibleIds.length > 0 && visibleIds.every((id) => selectedIds.has(id));

  useEffect(() => {
    if (!focus || (!notes.length && !pinned.length)) return;
    const element = document.getElementById(`note-${focus}`);
    if (!element) return;
    const timer = window.setTimeout(() => {
      element.scrollIntoView({ behavior: "smooth", block: "center" });
    }, 100);
    return () => window.clearTimeout(timer);
  }, [focus, notes.length, pinned.length]);

  const onComposeDateClear = () => setParam("compose_date", null);

  const toggleSelected = (id: string) => {
    setSelectedIds((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleSelectAllVisible = () => {
    setSelectedIds((current) => {
      const next = new Set(current);
      if (allVisibleSelected) {
        visibleIds.forEach((id) => next.delete(id));
      } else {
        visibleIds.forEach((id) => next.add(id));
      }
      return next;
    });
  };

  const handleDeleted = useCallback((_note: NoteOut, result: DeleteNoteResult) => {
    setUndoError(null);
    setUndoDelete({ ids: [result.id], deletedAt: result.deleted_at });
    setSelectedIds((current) => {
      if (!current.has(result.id)) return current;
      const next = new Set(current);
      next.delete(result.id);
      return next;
    });
  }, []);

  const undoTrash = async () => {
    if (!undoDelete) return;
    const ids = undoDelete.ids;
    setUndoDelete(null);
    setUndoError(null);
    const results = await Promise.allSettled(
      ids.map((id) => restoreNote.mutateAsync(id)),
    );
    const ok = results.filter((result) => result.status === "fulfilled").length;
    const failed = results.length - ok;
    if (failed) {
      const rejection = results.find(
        (result): result is PromiseRejectedResult => result.status === "rejected",
      );
      setUndoError(
        `${ok} of ${ids.length} restored. ${
          rejection ? errorMessage(rejection.reason) : "Try again from Trash."
        }`,
      );
    }
  };

  const runBulk = async (action: BulkAction) => {
    const ids = [...selectedIds];
    if (!ids.length) return;
    if (
      action === "delete" &&
      !window.confirm(
        `Move ${ids.length} note${ids.length === 1 ? "" : "s"} to Trash? You can restore them from Trash.`,
      )
    ) {
      return;
    }
    setBulkRunning(true);
    setBulkSummary(null);
    setBulkError(null);
    setUndoError(null);
    const deleted: DeleteNoteResult[] = [];
    const results = await Promise.allSettled(
      ids.map(async (id) => {
        if (action === "pin") return pinNote.mutateAsync({ id, pinned: true });
        if (action === "unpin") return pinNote.mutateAsync({ id, pinned: false });
        if (action === "reprocess") return reprocessNote.mutateAsync({ id });
        const result = await deleteNote.mutateAsync(id);
        deleted.push(result);
        return result;
      }),
    );
    const ok = results.filter((result) => result.status === "fulfilled").length;
    const failed = results.length - ok;
    setBulkSummary(
      failed
        ? `${ok} ${action === "delete" ? "moved to Trash" : "updated"}, ${failed} failed${
            action === "pin" ? " (pin limit reached?)" : ""
          }`
        : `${ok} ${action === "delete" ? "moved to Trash" : "updated"}`,
    );
    const rejection = results.find(
      (result): result is PromiseRejectedResult => result.status === "rejected",
    );
    setBulkError(rejection ? errorMessage(rejection.reason) : null);
    if (action === "delete" && failed && rejection) {
      setUndoError(
        `${ok} of ${ids.length} moved to Trash. ${errorMessage(rejection.reason)}`,
      );
    }
    if (deleted.length) {
      setUndoDelete({
        ids: deleted.map((result) => result.id),
        deletedAt: deleted[0]?.deleted_at ?? null,
      });
    }
    setBulkRunning(false);
    setSelectedIds(new Set());
  };

  const selectToggle = () => {
    setSelectMode((value) => !value);
    setSelectedIds(new Set());
    setBulkSummary(null);
    setBulkError(null);
  };

  const composer = (
    <Composer
      spaceId={selectedSpaceId}
      initialEntryDate={composeDate}
      initialTag={
        tagOptions.find((item) => item.slug === tags.split(",")[0])?.name ??
        tags.split(",")[0]
      }
      onPosted={() => {
        setParam("compose_date", null);
        window.scrollTo({ top: 0, behavior: "smooth" });
      }}
    />
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-serif text-2xl font-semibold text-stone-900 dark:text-stone-50">
            {selectedSpace?.name ?? "My Journal"}
          </h1>
          <p className="text-sm text-stone-500 dark:text-stone-400">
            {selectedSpace?.description ?? "Quiet notes, gathered over time."}
          </p>
        </div>
        <div className="flex flex-wrap items-center justify-end gap-1.5">
          <a
            href={exportUrl({ format: "zip", space_id: selectedSpaceId })}
            className={GHOST_UTILITY}
            title={
              selectedSpace
                ? `Download a ZIP of every note in ${selectedSpace.name}, including notes hidden by filters.`
                : "Download a ZIP of all notes you can access, including notes hidden by filters."
            }
          >
            <Download className="h-3.5 w-3.5" />
            {selectedSpace ? "Export space" : "Export all notes"}
          </a>
          <Link
            to="/trash"
            className={GHOST_UTILITY}
            title="Open Trash to restore or permanently delete notes"
          >
            <Archive className="h-3.5 w-3.5" />
            Trash
          </Link>
          {!dateRangeInvalid && !zeroResults ? (
            <button
              type="button"
              onClick={selectToggle}
              aria-pressed={selectMode}
              className={cn(
                "btn-secondary shrink-0 rounded-full px-3 py-1.5 text-xs",
                selectMode && "border-teal-400 text-teal-700 dark:text-teal-300",
              )}
            >
              {selectMode ? <X className="h-3.5 w-3.5" /> : <CheckSquare className="h-3.5 w-3.5" />}
              {selectMode ? "Cancel" : "Select"}
            </button>
          ) : null}
        </div>
      </div>

      {hasFilters ? <ActiveFilterBar /> : null}

      {undoError ? (
        <p
          role="alert"
          className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300"
        >
          {undoError}
        </p>
      ) : null}

      {hasFilters ? (
        <div>
          <button
            type="button"
            onClick={() => setComposerExpanded((value) => !value)}
            aria-expanded={composerExpanded}
            className="btn-secondary min-h-11 min-w-11 gap-1.5 rounded-full px-3 text-xs sm:min-h-0 sm:min-w-0"
          >
            <NotebookPen className="h-3.5 w-3.5" />
            {composerExpanded ? "Hide composer" : "Write a new note"}
            <ChevronDown
              className={cn(
                "h-3.5 w-3.5 transition",
                composerExpanded && "rotate-180",
              )}
            />
          </button>
          {composerExpanded ? <div className="mt-3">{composer}</div> : null}
        </div>
      ) : (
        composer
      )}

      {composeDate ? (
        <p className="text-xs text-stone-500 dark:text-stone-400">
          The composer is set to use {formatEntryDate(composeDate)} as the entry date.{" "}
          <button
            type="button"
            onClick={onComposeDateClear}
            className="font-medium text-teal-700 hover:underline dark:text-teal-300"
          >
            Clear date
          </button>
        </p>
      ) : null}

      {dateRangeInvalid ? (
        <div
          role="alert"
          className="flex flex-wrap items-start gap-2 rounded-xl border border-amber-300/80 bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:border-amber-700/60 dark:bg-amber-950/30 dark:text-amber-200"
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <div className="min-w-0 flex-1">
            <p className="font-semibold">Check your date range</p>
            <p className="mt-0.5">
              The “From” date must be on or before the “To” date.
            </p>
          </div>
          <button
            type="button"
            onClick={clearFilters}
            className="shrink-0 font-medium underline underline-offset-2 hover:no-underline"
          >
            Clear filters
          </button>
        </div>
      ) : null}

      {!dateRangeInvalid && pinned.length ? (
        <section className="space-y-2">
          <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-stone-400">
            <Pin className="h-3.5 w-3.5" /> Pinned
          </div>
          <div className="space-y-3">
            {pinned.map((note) => (
              <NoteCard
                key={note.id}
                note={note}
                highlight={focus === note.id}
                selectable={selectMode}
                selected={selectedIds.has(note.id)}
                onToggleSelected={() => toggleSelected(note.id)}
                onDeleted={handleDeleted}
              />
            ))}
          </div>
        </section>
      ) : null}

      {!dateRangeInvalid && feed.isLoading ? <PageLoader label="Loading notes" /> : null}

      {!dateRangeInvalid && feed.isError ? (
        <EmptyState
          icon={<BookOpen className="h-8 w-8" />}
          title="Could not load notes"
          description="Check that the API is running, then try again."
          action={
            <button type="button" className="btn-secondary" onClick={() => void feed.refetch()}>
              Retry
            </button>
          }
        />
      ) : null}

      {!dateRangeInvalid && !feed.isLoading && !feed.isError && zeroResults ? (
        hasFilters ? (
          <EmptyState
            icon={<SlidersHorizontal className="h-8 w-8" />}
            title="No notes match your filters"
            description="Try removing a tag, clearing a flag, or widening the date range."
            action={
              <button type="button" className="btn-secondary" onClick={clearFilters}>
                Clear filters
              </button>
            }
          />
        ) : (
          <EmptyState
            icon={<NotebookPen className="h-9 w-9" />}
            title="Nothing here yet"
            description="Write your first note above, or record a voice memo to let AI organise it."
          />
        )
      ) : null}

      {!dateRangeInvalid && !zeroResults && selectMode ? (
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-stone-200 bg-white/80 px-2.5 py-1.5 text-xs dark:border-stone-700 dark:bg-stone-900/80">
          <button type="button" className="font-medium text-teal-700 hover:underline dark:text-teal-300" onClick={toggleSelectAllVisible}>
            {allVisibleSelected ? "Clear visible" : "Select all visible"}
          </button>
          <span className="text-stone-400 dark:text-stone-500">
            {selectedIds.size} selected
          </span>
        </div>
      ) : null}

      {!dateRangeInvalid ? (
        <div className="space-y-3">
          {notes.map((note) => (
            <NoteCard
              key={note.id}
              note={note}
              highlight={focus === note.id}
              selectable={selectMode}
              selected={selectedIds.has(note.id)}
              onToggleSelected={() => toggleSelected(note.id)}
              onDeleted={handleDeleted}
            />
          ))}
        </div>
      ) : null}

      {!dateRangeInvalid && !feed.isLoading && !feed.isError && !zeroResults ? (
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
          <div className="flex items-center gap-2">
            {displayedTotal !== null ? (
              <span
                title={
                  hasFilters
                    ? "Pinned notes are not included while filters are active"
                    : pinnedCount
                      ? `${pinnedCount} pinned note${pinnedCount === 1 ? "" : "s"} included`
                      : undefined
                }
              >
                {displayedTotal} note{displayedTotal === 1 ? "" : "s"}
              </span>
            ) : null}
            <label className="flex items-center gap-1">
              <span className="text-stone-400">Per page</span>
              <select
                value={perPage}
                onChange={(event) => {
                  setPerPage(Number(event.target.value));
                  setPage(1);
                }}
                className="input w-auto py-1 text-xs"
                aria-label="Notes per page"
              >
                <option value={10}>10</option>
                <option value={25}>25</option>
                <option value={50}>50</option>
              </select>
            </label>
          </div>
        </div>
      ) : null}

      {!dateRangeInvalid && !zeroResults && selectMode && selectedIds.size > 0 ? (
        <div className="sticky bottom-4 z-20 rounded-2xl border border-stone-200 bg-white/95 p-2 shadow-lg backdrop-blur dark:border-stone-700 dark:bg-stone-900/95">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="px-1 text-xs font-semibold text-stone-700 dark:text-stone-200">
              {selectedIds.size} selected
            </span>
            <button
              type="button"
              className="btn-secondary rounded-full px-2.5 py-1 text-xs"
              onClick={() => void runBulk("pin")}
              disabled={bulkRunning}
            >
              <Pin className="h-3.5 w-3.5" /> Pin
            </button>
            <button
              type="button"
              className="btn-secondary rounded-full px-2.5 py-1 text-xs"
              onClick={() => void runBulk("unpin")}
              disabled={bulkRunning}
            >
              <PinOff className="h-3.5 w-3.5" /> Unpin
            </button>
            <button
              type="button"
              className="btn-secondary rounded-full px-2.5 py-1 text-xs"
              onClick={() => void runBulk("reprocess")}
              disabled={bulkRunning}
            >
              <RotateCw className={cn("h-3.5 w-3.5", bulkRunning && "animate-spin")} /> Re-run AI
            </button>
            <button
              type="button"
              className="btn-secondary rounded-full px-2.5 py-1 text-xs text-red-600 dark:text-red-400"
              onClick={() => void runBulk("delete")}
              disabled={bulkRunning}
            >
              <Trash2 className="h-3.5 w-3.5" /> Move to Trash
            </button>
            <button
              type="button"
              className="ml-auto rounded-full px-2 py-1 text-xs text-stone-400 hover:text-stone-600"
              onClick={() => setSelectedIds(new Set())}
              disabled={bulkRunning}
            >
              Clear
            </button>
          </div>
          {bulkSummary ? (
            <p className="mt-1 px-1 text-[11px] font-medium text-teal-700 dark:text-teal-300">
              {bulkSummary}
            </p>
          ) : null}
          {bulkError ? (
            <p className="mt-1 px-1 text-[11px] text-red-600 dark:text-red-300">{bulkError}</p>
          ) : null}
        </div>
      ) : null}

      {undoDelete ? (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-20 left-1/2 z-40 flex w-[calc(100%_-_1.5rem)] max-w-md -translate-x-1/2 items-center gap-2 rounded-2xl border border-stone-200 bg-white/95 p-2.5 shadow-lg backdrop-blur dark:border-stone-700 dark:bg-stone-900/95 sm:bottom-6"
        >
          <Trash2 className="h-4 w-4 shrink-0 text-stone-400" />
          <p className="min-w-0 flex-1 text-xs font-medium text-stone-700 dark:text-stone-200">
            {undoDelete.ids.length} note{undoDelete.ids.length === 1 ? "" : "s"} moved
            to Trash
            {undoDelete.deletedAt ? (
              <span className="font-normal text-stone-400">
                {" "}
                · {relativeTime(undoDelete.deletedAt)}
              </span>
            ) : null}
          </p>
          <button
            type="button"
            onClick={() => void undoTrash()}
            disabled={restoreNote.isPending}
            className="btn-secondary shrink-0 rounded-full px-2.5 py-1 text-xs text-teal-700 disabled:opacity-60 dark:text-teal-300"
          >
            <RotateCcw
              className={cn("h-3.5 w-3.5", restoreNote.isPending && "animate-spin")}
            />
            Undo
          </button>
          <button
            type="button"
            onClick={() => setUndoDelete(null)}
            className="shrink-0 rounded-full p-1 text-stone-400 transition hover:bg-stone-100 hover:text-stone-600 dark:hover:bg-stone-800 dark:hover:text-stone-300"
            aria-label="Dismiss undo"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      ) : null}
    </div>
  );
}
