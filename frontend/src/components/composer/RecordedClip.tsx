import { useEffect, useState } from "react";
import { Mic, Trash2 } from "lucide-react";
import { formatDuration } from "../../lib/utils";

interface RecordedClipProps {
  file: File;
  onRemove: () => void;
  disabled?: boolean;
}

export function RecordedClip({ file, onRemove, disabled }: RecordedClipProps) {
  const [url, setUrl] = useState<string | null>(null);
  const [duration, setDuration] = useState<number | null>(null);

  useEffect(() => {
    const objectUrl = URL.createObjectURL(file);
    setUrl(objectUrl);
    setDuration(null);
    return () => URL.revokeObjectURL(objectUrl);
  }, [file]);

  return (
    <div className="flex min-w-0 items-center gap-2 rounded-xl border border-stone-200 bg-white px-2 py-1 dark:border-stone-700 dark:bg-stone-900">
      <Mic className="h-3.5 w-3.5 shrink-0 text-stone-400" />
      <span className="min-w-0 max-w-[9rem] truncate text-xs font-medium text-stone-600 dark:text-stone-300">
        {file.name}
      </span>
      <span className="shrink-0 text-xs tabular-nums text-stone-600 dark:text-stone-300">
        {duration !== null && Number.isFinite(duration) ? formatDuration(duration) : "—"}
      </span>
      <audio
        src={url ?? undefined}
        controls
        className="h-11 max-w-[12rem] sm:h-8"
        aria-label={`Preview ${file.name}`}
        onLoadedMetadata={(event) => setDuration(event.currentTarget.duration)}
      />
      <button
        type="button"
        onClick={onRemove}
        disabled={disabled}
        className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-full p-1 text-stone-500 transition hover:bg-stone-100 hover:text-red-600 disabled:cursor-not-allowed disabled:opacity-50 sm:min-h-8 sm:min-w-8 dark:hover:bg-stone-800"
        aria-label={`Remove ${file.name}`}
      >
        <Trash2 className="h-3.5 w-3.5" />
      </button>
    </div>
  );
}
