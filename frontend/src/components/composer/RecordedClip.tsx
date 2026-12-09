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
    <div className="flex min-w-0 flex-wrap items-center gap-2 rounded-xl bg-white/[0.04] px-3 py-2">
      <Mic className="h-3.5 w-3.5 shrink-0 text-[var(--accent-mint-text)]" />
      <span className="min-w-0 max-w-[9rem] truncate text-xs text-quiet">{file.name}</span>
      <span className="shrink-0 text-xs tabular-nums text-quiet">
        {duration !== null && Number.isFinite(duration) ? formatDuration(duration) : "—"}
      </span>
      <audio
        src={url ?? undefined}
        controls
        className="h-9 max-w-[12rem]"
        aria-label={`Preview ${file.name}`}
        onLoadedMetadata={(event) => setDuration(event.currentTarget.duration)}
      />
      <button
        type="button"
        onClick={onRemove}
        disabled={disabled}
        className="inline-flex min-h-9 min-w-9 items-center justify-center rounded-md p-1 text-quiet transition hover:bg-white/[0.06] hover:text-[var(--accent-coral-text)] disabled:cursor-not-allowed disabled:opacity-50"
        aria-label={`Remove ${file.name}`}
      >
        <Trash2 className="h-3.5 w-3.5" />
      </button>
    </div>
  );
}
