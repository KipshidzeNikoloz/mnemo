import { useEffect, useMemo, useState } from "react";
import { Loader2, Plus, Search } from "lucide-react";
import {
  useAddNoteTag,
  useCreateTag,
  useRemoveNoteTag,
  useTags,
} from "../../api/queries";
import type { NoteOut, TagOut } from "../../api/types";
import { errorMessage } from "../../lib/utils";
import { Modal } from "../ui/Modal";
import { TagChip } from "../ui/TagChip";

interface NoteTagsEditorProps {
  note: NoteOut;
  open: boolean;
  onClose: () => void;
}

interface NoteTagsPanelProps {
  note: NoteOut;
  /** Focus the search field as soon as the panel appears. */
  autoFocus?: boolean;
}

/**
 * Inline tag editing for a single note. Tag changes are persisted immediately
 * through the note-tag endpoints, so saving the note body is not required.
 */
export function NoteTagsPanel({ note, autoFocus = false }: NoteTagsPanelProps) {
  const [q, setQ] = useState("");
  const [selected, setSelected] = useState<TagOut[]>(note.tags);
  const [pendingKey, setPendingKey] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const { data: suggestions = [], isFetching } = useTags(
    note.space_id,
    q.trim().replace(/^#+/, "") || undefined,
  );
  const addTag = useAddNoteTag();
  const removeTag = useRemoveNoteTag();
  const createTag = useCreateTag();

  useEffect(() => {
    setSelected(note.tags);
    setQ("");
    setError(null);
    setPendingKey(null);
    // Reset only when a different note is shown; tag refreshes should not
    // clobber an in-progress search.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [note.id]);

  const selectedIds = useMemo(() => new Set(selected.map((tag) => tag.id)), [selected]);
  const trimmed = q.trim().replace(/^#+/, "");
  const exact = useMemo(
    () => suggestions.some((tag) => tag.name.toLowerCase() === trimmed.toLowerCase()),
    [suggestions, trimmed],
  );
  const visible = useMemo(
    () => suggestions.filter((tag) => !selectedIds.has(tag.id)),
    [suggestions, selectedIds],
  );

  const toggle = async (tag: TagOut) => {
    setError(null);
    setPendingKey(tag.id);
    try {
      if (selectedIds.has(tag.id)) {
        await removeTag.mutateAsync({ noteId: note.id, tagId: tag.id });
        setSelected((current) => current.filter((item) => item.id !== tag.id));
      } else {
        await addTag.mutateAsync({ noteId: note.id, tag_id: tag.id });
        setSelected((current) => [...current, tag]);
      }
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setPendingKey(null);
    }
  };

  const createAndAdd = async () => {
    if (!trimmed) return;
    setError(null);
    setPendingKey("create");
    try {
      const created = await createTag.mutateAsync({
        name: trimmed,
        spaceId: note.space_id,
      });
      await addTag.mutateAsync({ noteId: note.id, tag_id: created.id });
      setSelected((current) =>
        current.some((item) => item.id === created.id) ? current : [...current, created],
      );
      setQ("");
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setPendingKey(null);
    }
  };

  return (
    <div className="space-y-3">
      {selected.length ? (
        <div className="flex flex-wrap gap-1.5">
          {selected.map((tag) => (
            <span key={tag.id} className="inline-flex items-center gap-1">
              <TagChip
                tag={tag}
                size="sm"
                onRemove={pendingKey === null ? () => void toggle(tag) : undefined}
                className={pendingKey === tag.id ? "opacity-60" : undefined}
              />
              {pendingKey === tag.id ? (
                <Loader2 className="h-3 w-3 animate-spin text-teal-600" />
              ) : null}
            </span>
          ))}
        </div>
      ) : (
        <p className="text-xs text-stone-400">No tags yet.</p>
      )}

      <div className="relative">
        <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-stone-400" />
        <input
          autoFocus={autoFocus}
          value={q}
          onChange={(event) => setQ(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              if (visible.length === 1) void toggle(visible[0]);
              else if (trimmed && !exact) void createAndAdd();
            }
          }}
          placeholder="Search or create a tag…"
          className="input py-2 pl-8 text-sm"
          aria-label="Search tags to add"
        />
        {isFetching ? (
          <Loader2 className="absolute right-2.5 top-1/2 h-4 w-4 -translate-y-1/2 animate-spin text-stone-400" />
        ) : null}
      </div>

      <div className="max-h-64 space-y-1 overflow-y-auto">
        {visible.map((tag) => (
          <div
            key={tag.id}
            className="flex items-center justify-between gap-2 rounded-lg px-2 py-1.5 hover:bg-stone-100 dark:hover:bg-stone-800"
          >
            <TagChip tag={tag} size="sm" />
            <button
              type="button"
              onClick={() => void toggle(tag)}
              disabled={pendingKey !== null}
              className="inline-flex items-center gap-1 rounded-full px-2 py-1 text-[11px] font-medium text-teal-700 hover:bg-teal-50 disabled:opacity-60 dark:text-teal-300 dark:hover:bg-teal-900/30"
              aria-label={`Add #${tag.name}`}
            >
              {pendingKey === tag.id ? (
                <Loader2 className="h-3 w-3 animate-spin" />
              ) : (
                <Plus className="h-3 w-3" />
              )}
              Add
            </button>
          </div>
        ))}

        {trimmed && !exact ? (
          <button
            type="button"
            onClick={() => void createAndAdd()}
            disabled={pendingKey !== null}
            className="flex w-full items-center gap-1.5 rounded-lg px-2 py-1.5 text-left text-sm font-medium text-teal-700 hover:bg-teal-50 disabled:opacity-60 dark:text-teal-300 dark:hover:bg-teal-900/30"
            aria-label={`Create #${trimmed} and add it to this note`}
          >
            {pendingKey === "create" ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Plus className="h-4 w-4" />
            )}
            Create #{trimmed}
          </button>
        ) : null}

        {!visible.length && !trimmed ? (
          <p className="px-2 py-3 text-center text-xs text-stone-400">
            No more tags to add.
          </p>
        ) : null}
      </div>

      {error ? (
        <p className="rounded-lg bg-red-50 px-2 py-1.5 text-[11px] text-red-700 dark:bg-red-950/40 dark:text-red-300">
          {error}
        </p>
      ) : null}
    </div>
  );
}

export function NoteTagsEditor({ note, open, onClose }: NoteTagsEditorProps) {
  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Edit tags"
      footer={
        <button type="button" className="btn-primary" onClick={onClose}>
          Done
        </button>
      }
    >
      <NoteTagsPanel note={note} autoFocus />
    </Modal>
  );
}
