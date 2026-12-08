import { useEffect, useRef, useState } from "react";
import { Check, Plus, Tag as TagIcon } from "lucide-react";
import { useCreateTag, useTags } from "../../api/queries";
import type { TagOut } from "../../api/types";
import { cn, errorMessage, TAG_COLORS } from "../../lib/utils";

interface TagPickerProps {
  spaceId: string | null;
  selected: TagOut[];
  onChange: (tags: TagOut[]) => void;
  disabled?: boolean;
}

export function TagPicker({ spaceId, selected, onChange, disabled }: TagPickerProps) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [error, setError] = useState<string | null>(null);
  const ref = useRef<HTMLDivElement | null>(null);
  const { data: tags = [] } = useTags(spaceId);
  const createTag = useCreateTag();

  useEffect(() => {
    if (!open) return;
    const outside = (event: MouseEvent) => {
      if (ref.current && !ref.current.contains(event.target as Node)) setOpen(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setOpen(false);
    };
    document.addEventListener("mousedown", outside);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("mousedown", outside);
      document.removeEventListener("keydown", escape);
    };
  }, [open]);

  const filtered = tags.filter((tag) =>
    tag.name.toLowerCase().includes(search.trim().toLowerCase()),
  );
  const exact = tags.find(
    (tag) => tag.name.toLowerCase() === search.trim().toLowerCase(),
  );
  const canCreate = search.trim().length > 0 && !exact;

  const toggle = (tag: TagOut) => {
    const exists = selected.some((item) => item.id === tag.id);
    onChange(exists ? selected.filter((item) => item.id !== tag.id) : [...selected, tag]);
  };

  const create = () => {
    const name = search.trim();
    if (!name) return;
    setError(null);
    createTag.mutate(
      {
        name,
        color: TAG_COLORS[Math.floor(Math.random() * TAG_COLORS.length)],
        spaceId,
      },
      {
        onSuccess: (tag) => {
          onChange([...selected, tag]);
          setSearch("");
          setOpen(false);
        },
        onError: (err) => setError(errorMessage(err)),
      },
    );
  };

  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        className={cn(
          "inline-flex min-h-11 min-w-11 items-center justify-center gap-1.5 rounded-full border px-2.5 text-xs font-medium transition disabled:cursor-not-allowed disabled:opacity-50 sm:min-h-9 sm:min-w-9",
          open || selected.length
            ? "border-teal-300 bg-teal-50 text-teal-800 dark:border-teal-700 dark:bg-teal-900/30 dark:text-teal-300"
            : "border-stone-200 bg-white text-stone-600 hover:border-teal-300 hover:bg-teal-50 hover:text-teal-700 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-300 dark:hover:border-teal-700 dark:hover:bg-teal-900/20 dark:hover:text-teal-300",
        )}
        onClick={() => setOpen((value) => !value)}
        disabled={disabled}
        title={selected.length ? `Add tags (${selected.length} selected)` : "Add tags"}
        aria-label="Add tags"
        aria-expanded={open}
      >
        <TagIcon className="h-4 w-4 shrink-0" />
        <span>
          {selected.length ? `Tags (${selected.length})` : "Tags"}
        </span>
      </button>
      {open ? (
        <div className="absolute left-0 top-full z-30 mt-1 w-64 rounded-xl border border-stone-200 bg-white p-2 shadow-lg dark:border-stone-700 dark:bg-stone-900">
          <input
            autoFocus
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                if (exact) toggle(exact);
                else if (canCreate) create();
              }
            }}
            placeholder="Search or create a tag"
            className="input mb-2 min-h-11 py-1.5 text-xs sm:min-h-9"
          />
          <div className="max-h-52 overflow-y-auto">
            {filtered.map((tag) => {
              const active = selected.some((item) => item.id === tag.id);
              return (
                <button
                  key={tag.id}
                  type="button"
                  onClick={() => toggle(tag)}
                  className="inline-flex min-h-11 w-full items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left text-sm transition hover:bg-stone-100 sm:min-h-9 dark:hover:bg-stone-800"
                >
                  <span className="flex min-w-0 items-center gap-2">
                    <span
                      className="h-2.5 w-2.5 shrink-0 rounded-full"
                      style={{ backgroundColor: tag.color || "#57534e" }}
                    />
                    <span className="truncate">#{tag.name}</span>
                  </span>
                  {active ? <Check className="h-4 w-4 text-teal-600" /> : null}
                </button>
              );
            })}
            {!filtered.length && !canCreate ? (
              <p className="px-2 py-3 text-center text-xs text-stone-400">No tags yet.</p>
            ) : null}
            {canCreate ? (
              <button
                type="button"
                onClick={create}
                disabled={createTag.isPending}
                className="mt-1 inline-flex min-h-11 w-full items-center gap-2 rounded-lg bg-teal-50 px-2 py-1.5 text-left text-sm font-medium text-teal-800 hover:bg-teal-100 sm:min-h-9 dark:bg-teal-900/30 dark:text-teal-300"
              >
                <Plus className="h-4 w-4" />
                <span>{`Create #${search.trim()}`}</span>
              </button>
            ) : null}
          </div>
          {error ? <p className="px-2 pt-1 text-[11px] text-red-600">{error}</p> : null}
        </div>
      ) : null}
    </div>
  );
}
