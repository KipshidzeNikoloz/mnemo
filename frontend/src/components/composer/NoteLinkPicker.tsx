import { useEffect, useState } from "react";
import { Search } from "lucide-react";
import { useFeed } from "../../api/queries";
import type { NoteOut } from "../../api/types";
import { formatEntryDate } from "../../lib/utils";
import { PageLoader } from "../ui/Feedback";
import { Modal } from "../ui/Modal";

interface NoteLinkPickerProps {
  open: boolean;
  onClose: () => void;
  spaceId: string | null;
  onSelect: (note: NoteOut) => void;
}

export function NoteLinkPicker({ open, onClose, spaceId, onSelect }: NoteLinkPickerProps) {
  const [search, setSearch] = useState("");
  const [debounced, setDebounced] = useState("");

  useEffect(() => {
    const timer = window.setTimeout(() => setDebounced(search.trim()), 250);
    return () => window.clearTimeout(timer);
  }, [search]);

  const feed = useFeed({
    q: debounced || undefined,
    space_id: spaceId ?? undefined,
    include_pinned: false,
    limit: 10,
  });
  const notes = feed.data?.items ?? [];

  return (
    <Modal open={open} onClose={onClose} title="Link a note">
      <div className="space-y-3">
        <div className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-stone-400" />
          <input
            autoFocus
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search notes by text…"
            className="input py-2 pl-8 text-sm"
            aria-label="Search notes to link"
          />
        </div>

        {feed.isLoading ? <PageLoader label="Searching notes" /> : null}

        {feed.isError ? (
          <p className="rounded-lg bg-red-50 px-2 py-1 text-xs text-red-700 dark:bg-red-950/40 dark:text-red-300">
            Could not load notes. Close the dialog and try again.
            <button
              type="button"
              className="ml-1 font-medium underline"
              onClick={() => void feed.refetch()}
            >
              Retry
            </button>
          </p>
        ) : null}

        {!feed.isLoading && !feed.isError && !notes.length ? (
          <p className="px-1 py-4 text-center text-sm text-stone-400">
            No notes match that search.
          </p>
        ) : null}

        {notes.length ? (
          <ul className="max-h-80 space-y-1 overflow-y-auto">
            {notes.map((note) => (
              <li key={note.id}>
                <button
                  type="button"
                  onClick={() => onSelect(note)}
                  className="flex w-full flex-col gap-0.5 rounded-xl border border-transparent px-3 py-2 text-left transition hover:border-stone-200 hover:bg-stone-50 dark:hover:border-stone-700 dark:hover:bg-stone-800/60"
                >
                  <span className="truncate font-serif text-lg font-semibold leading-snug text-stone-900 dark:text-stone-50">
                    {note.title?.trim() || "Untitled note"}
                  </span>
                  <span className="w-full truncate text-[11px] text-stone-500 dark:text-stone-400">
                    {note.body.replace(/\s+/g, " ").trim().slice(0, 110) || "No text"}
                  </span>
                  <span className="text-[11px] text-stone-500 dark:text-stone-400">
                    {formatEntryDate(note.entry_date)}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        ) : null}

        <p className="text-[11px] text-stone-400">
          Inserts <code className="rounded bg-stone-100 px-1 dark:bg-stone-800">[[note:id|Title]]</code>{" "}
          at the cursor.
        </p>
      </div>
    </Modal>
  );
}
