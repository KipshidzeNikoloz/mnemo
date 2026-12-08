import { Pin, PinOff, RotateCw, Trash2 } from "lucide-react";
import { cn } from "../../lib/utils";

export type BulkAction = "pin" | "unpin" | "reprocess" | "delete";

interface BulkActionBarProps {
  count: number;
  busy: boolean;
  onAction: (action: BulkAction) => void;
  onClear: () => void;
}

export function BulkActionBar({ count, busy, onAction, onClear }: BulkActionBarProps) {
  return (
    <div className="sticky bottom-4 z-20 rounded-2xl border border-stone-200 bg-white/95 p-2 shadow-lg backdrop-blur dark:border-stone-700 dark:bg-stone-900/95">
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="px-1 text-xs font-semibold text-stone-700 dark:text-stone-200">
          {count} selected
        </span>
        <button
          type="button"
          className="btn-secondary rounded-full px-2.5 py-1 text-xs"
          onClick={() => onAction("pin")}
          disabled={busy}
        >
          <Pin className="h-3.5 w-3.5" /> Pin
        </button>
        <button
          type="button"
          className="btn-secondary rounded-full px-2.5 py-1 text-xs"
          onClick={() => onAction("unpin")}
          disabled={busy}
        >
          <PinOff className="h-3.5 w-3.5" /> Unpin
        </button>
        <button
          type="button"
          className="btn-secondary rounded-full px-2.5 py-1 text-xs"
          onClick={() => onAction("reprocess")}
          disabled={busy}
        >
          <RotateCw className={cn("h-3.5 w-3.5", busy && "animate-spin")} /> Re-run AI
        </button>
        <button
          type="button"
          className="btn-secondary rounded-full px-2.5 py-1 text-xs text-red-600 dark:text-red-400"
          onClick={() => onAction("delete")}
          disabled={busy}
        >
          <Trash2 className="h-3.5 w-3.5" /> Move to Trash
        </button>
        <button
          type="button"
          className="ml-auto rounded-full px-2 py-1 text-xs text-stone-400 hover:text-stone-600"
          onClick={onClear}
          disabled={busy}
        >
          Clear
        </button>
      </div>
    </div>
  );
}
