import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { BookOpen, ChevronDown, Plus, Settings, Users } from "lucide-react";
import { useSpace } from "../../context/SpaceContext";
import { cn } from "../../lib/utils";
import { CreateSpaceModal } from "./CreateSpaceModal";

export function SpaceSwitcher({ compact = false }: { compact?: boolean }) {
  const { spaces, selectedSpace, setSelectedSpaceId } = useSpace();
  const [open, setOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const ref = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const handler = (event: MouseEvent) => {
      if (ref.current && !ref.current.contains(event.target as Node)) setOpen(false);
    };
    const keyHandler = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
        triggerRef.current?.focus();
      }
    };
    document.addEventListener("mousedown", handler);
    document.addEventListener("keydown", keyHandler);
    return () => {
      document.removeEventListener("mousedown", handler);
      document.removeEventListener("keydown", keyHandler);
    };
  }, [open]);

  return (
    <div className="relative" ref={ref}>
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setOpen((value) => !value)}
        className={cn(
          "flex min-h-11 min-w-11 w-full items-center justify-between gap-1.5 rounded-xl border border-stone-200 bg-white px-2.5 py-2 text-left transition hover:bg-stone-50 dark:border-stone-700 dark:bg-stone-900 dark:hover:bg-stone-800",
          compact ? "py-1.5" : "sm:min-h-0 sm:min-w-0",
        )}
        aria-haspopup="menu"
        aria-expanded={open}
      >
        <span className="flex min-w-0 items-center gap-2">
          {selectedSpace ? (
            <Users className="h-4 w-4 shrink-0 text-teal-700 dark:text-teal-400" />
          ) : (
            <BookOpen className="h-4 w-4 shrink-0 text-teal-700 dark:text-teal-400" />
          )}
          <span className="min-w-0">
            <span className="block truncate text-sm font-semibold text-stone-800 dark:text-stone-100">
              {selectedSpace?.name ?? "My Journal"}
            </span>
            <span
              className={cn(
                "block text-xs uppercase tracking-wide text-stone-600 dark:text-stone-300",
                compact && "hidden",
              )}
            >
              {selectedSpace ? `${selectedSpace.role} space` : "Personal"}
            </span>
          </span>
        </span>
        <ChevronDown className="h-4 w-4 shrink-0 text-stone-400" />
      </button>

      {open ? (
        <div
          className="absolute left-0 right-0 top-full z-40 mt-1 min-w-[13rem] rounded-xl border border-stone-200 bg-white p-1.5 shadow-lg dark:border-stone-700 dark:bg-stone-900"
          role="menu"
          aria-label="Switch space"
        >
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setSelectedSpaceId(null);
              setOpen(false);
            }}
            className={cn(
              "flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-sm hover:bg-stone-100 dark:hover:bg-stone-800",
              !selectedSpace ? "bg-teal-50 text-teal-800 dark:bg-teal-900/30 dark:text-teal-300" : "",
            )}
          >
            <BookOpen className="h-4 w-4" /> My Journal
          </button>
          {spaces.map((space) => (
            <button
              key={space.id}
              role="menuitem"
              type="button"
              onClick={() => {
                setSelectedSpaceId(space.id);
                setOpen(false);
              }}
              className={cn(
                "flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left text-sm hover:bg-stone-100 dark:hover:bg-stone-800",
                selectedSpace?.id === space.id
                  ? "bg-teal-50 text-teal-800 dark:bg-teal-900/30 dark:text-teal-300"
                  : "",
              )}
            >
              <span className="flex min-w-0 items-center gap-2">
                <Users className="h-4 w-4 shrink-0" />
                <span className="truncate">{space.name}</span>
              </span>
              <span className="text-xs uppercase text-stone-600 dark:text-stone-300">{space.role}</span>
            </button>
          ))}
          <div className="my-1 border-t border-stone-100 dark:border-stone-800" role="separator" />
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setOpen(false);
              setCreating(true);
            }}
            className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-sm font-medium text-teal-700 hover:bg-teal-50 dark:text-teal-300 dark:hover:bg-teal-900/30"
          >
            <Plus className="h-4 w-4" /> Create space
          </button>
          <Link
            role="menuitem"
            to="/settings?tab=spaces"
            onClick={() => setOpen(false)}
            className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-sm text-stone-500 hover:bg-stone-100 dark:text-stone-400 dark:hover:bg-stone-800"
          >
            <Settings className="h-4 w-4" /> Manage spaces
          </Link>
        </div>
      ) : null}

      <CreateSpaceModal open={creating} onClose={() => setCreating(false)} />
    </div>
  );
}
