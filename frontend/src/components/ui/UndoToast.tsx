import { RotateCcw, Trash2, X } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "../../lib/utils";

interface UndoToastProps {
  message: ReactNode;
  detail?: ReactNode;
  error?: string | null;
  busy?: boolean;
  className?: string;
  onUndo: () => void;
  onDismiss: () => void;
}

export function UndoToast({
  message,
  detail,
  error,
  busy = false,
  className,
  onUndo,
  onDismiss,
}: UndoToastProps) {
  return (
    <div
      role="status"
      aria-live="polite"
      className={cn(
        "fixed bottom-20 left-1/2 z-[1250] flex w-[calc(100%_-_1.5rem)] max-w-md -translate-x-1/2 items-center gap-2 rounded-2xl border border-stone-200 bg-white/95 p-2.5 shadow-lg backdrop-blur dark:border-stone-700 dark:bg-stone-900/95 sm:bottom-6",
        className,
      )}
    >
      <Trash2 className="h-4 w-4 shrink-0 text-stone-400" />
      <p className="min-w-0 flex-1 text-xs font-medium text-stone-700 dark:text-stone-200">
        {message}
        {detail ? <span className="font-normal text-stone-400"> {detail}</span> : null}
        {error ? (
          <span className="block text-red-600 dark:text-red-300">{error}</span>
        ) : null}
      </p>
      <button
        type="button"
        onClick={onUndo}
        disabled={busy}
        className="btn-secondary shrink-0 rounded-full px-2.5 py-1 text-xs text-teal-700 disabled:opacity-60 dark:text-teal-300"
      >
        <RotateCcw className={cn("h-3.5 w-3.5", busy && "animate-spin")} />
        Undo
      </button>
      <button
        type="button"
        onClick={onDismiss}
        className="shrink-0 rounded-full p-1 text-stone-400 transition hover:bg-stone-100 hover:text-stone-600 dark:hover:bg-stone-800 dark:hover:text-stone-300"
        aria-label="Dismiss undo"
      >
        <X className="h-3.5 w-3.5" />
      </button>
    </div>
  );
}
