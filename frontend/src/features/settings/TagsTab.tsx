import { useState } from "react";
import { Check, Pencil, Plus, Trash2, X } from "lucide-react";
import { useCreateTag, useDeleteTag, useTags, useUpdateTag } from "../../api/queries";
import type { TagOut } from "../../api/types";
import { ConfirmModal } from "../../components/ui/ConfirmModal";
import { ErrorBanner, PageLoader } from "../../components/ui/Feedback";
import { useSpace } from "../../context/SpaceContext";
import { errorMessage, TAG_COLORS } from "../../lib/utils";

export function TagsTab() {
  const { selectedSpaceId, selectedSpace } = useSpace();
  const { data: tags = [], isLoading } = useTags(selectedSpaceId);
  const createTag = useCreateTag();
  const updateTag = useUpdateTag();
  const deleteTag = useDeleteTag();
  const [newName, setNewName] = useState("");
  const [newColor, setNewColor] = useState(TAG_COLORS[0]);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState("");
  const [editColor, setEditColor] = useState(TAG_COLORS[0]);
  const [error, setError] = useState<string | null>(null);
  const [pendingDelete, setPendingDelete] = useState<TagOut | null>(null);

  const create = () => {
    const name = newName.trim();
    if (!name) return;
    setError(null);
    createTag.mutate(
      { name, color: newColor, spaceId: selectedSpaceId },
      {
        onSuccess: () => setNewName(""),
        onError: (err) => setError(errorMessage(err)),
      },
    );
  };

  const startEdit = (tag: TagOut) => {
    setEditingId(tag.id);
    setEditName(tag.name);
    setEditColor(tag.color ?? TAG_COLORS[0]);
  };

  const saveEdit = (tag: TagOut) => {
    if (!editName.trim()) return;
    setError(null);
    updateTag.mutate(
      { id: tag.id, input: { name: editName.trim(), color: editColor } },
      {
        onSuccess: () => setEditingId(null),
        onError: (err) => setError(errorMessage(err)),
      },
    );
  };

  if (isLoading) return <PageLoader label="Loading tags" />;

  return (
    <div className="space-y-4">
      <section className="card p-4">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-stone-400">
          {selectedSpace ? `Tags in ${selectedSpace.name}` : "Personal tags"}
        </h2>
        <p className="mt-1 text-xs text-stone-400">
          Rename, recolor or remove tags. Notes keep their inline #hashtags.
        </p>

        <ErrorBanner message={error} />

        <div className="mt-3 flex flex-wrap items-center gap-2">
          <span
            className="h-8 w-8 shrink-0 rounded-lg border border-stone-200 dark:border-stone-700"
            style={{ backgroundColor: newColor }}
          />
          <input
            value={newName}
            onChange={(event) => setNewName(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                create();
              }
            }}
            placeholder="New tag name"
            className="input max-w-xs"
          />
          <div className="flex flex-wrap gap-1">
            {TAG_COLORS.slice(0, 6).map((color) => (
              <button
                key={color}
                type="button"
                onClick={() => setNewColor(color)}
                className="h-6 w-6 rounded-full border border-white ring-offset-1 hover:ring-2 hover:ring-stone-300 dark:ring-offset-stone-900"
                style={{ backgroundColor: color }}
                aria-label={`Use color ${color}`}
              />
            ))}
          </div>
          <button
            type="button"
            className="btn-primary"
            onClick={create}
            disabled={!newName.trim() || createTag.isPending}
          >
            <Plus className="h-4 w-4" /> Add tag
          </button>
        </div>

        <ul className="mt-4 divide-y divide-stone-100 dark:divide-stone-800">
          {tags.map((tag) => (
            <li key={tag.id} className="flex flex-wrap items-center gap-2 py-2">
              {editingId === tag.id ? (
                <>
                  <input
                    value={editName}
                    onChange={(event) => setEditName(event.target.value)}
                    className="input max-w-[12rem] py-1.5"
                    autoFocus
                  />
                  <input
                    type="color"
                    value={/^#[0-9a-f]{6}$/i.test(editColor) ? editColor : "#57534e"}
                    onChange={(event) => setEditColor(event.target.value)}
                    className="h-8 w-10 cursor-pointer rounded border border-stone-200 bg-white p-0.5 dark:border-stone-700 dark:bg-stone-900"
                    aria-label="Tag color"
                  />
                  <button
                    type="button"
                    className="btn-primary px-2 py-1.5"
                    onClick={() => saveEdit(tag)}
                    disabled={updateTag.isPending}
                  >
                    <Check className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    className="btn-ghost px-2 py-1.5"
                    onClick={() => setEditingId(null)}
                  >
                    <X className="h-4 w-4" />
                  </button>
                </>
              ) : (
                <>
                  <span
                    className="h-3 w-3 rounded-full"
                    style={{ backgroundColor: tag.color ?? "#57534e" }}
                  />
                  <span className="min-w-0 flex-1 truncate text-sm font-medium text-stone-700 dark:text-stone-200">
                    #{tag.name}
                    <span className="ml-1.5 text-[11px] font-normal text-stone-400">
                      {tag.slug}
                    </span>
                  </span>
                  <button
                    type="button"
                    className="btn-ghost px-2 py-1 text-xs"
                    onClick={() => startEdit(tag)}
                  >
                    <Pencil className="h-3.5 w-3.5" /> Rename
                  </button>
                  <button
                    type="button"
                    className="btn-ghost px-2 py-1 text-xs text-red-600 dark:text-red-400"
                    onClick={() => setPendingDelete(tag)}
                    disabled={deleteTag.isPending}
                  >
                    <Trash2 className="h-3.5 w-3.5" /> Delete
                  </button>
                </>
              )}
            </li>
          ))}
          {!tags.length ? (
            <li className="py-4 text-center text-xs text-stone-400">No tags yet.</li>
          ) : null}
        </ul>
      </section>
      <ConfirmModal
        open={pendingDelete !== null}
        title="Delete tag"
        destructive
        busy={deleteTag.isPending}
        confirmLabel="Delete tag"
        onCancel={() => setPendingDelete(null)}
        onConfirm={() => {
          const tag = pendingDelete;
          if (!tag) return;
          setError(null);
          deleteTag.mutate(tag.id, {
            onSuccess: () => setPendingDelete(null),
            onError: (err) => setError(errorMessage(err)),
          });
        }}
      >
        <p className="text-sm text-stone-600 dark:text-stone-300">
          Delete #{pendingDelete?.name ?? "this tag"}? It will be removed from notes.
        </p>
      </ConfirmModal>
    </div>
  );
}
