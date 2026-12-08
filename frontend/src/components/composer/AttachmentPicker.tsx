import { useRef } from "react";
import { FileText, Paperclip, X } from "lucide-react";
import { cn, humanFileSize } from "../../lib/utils";

interface AttachmentPickerProps {
  files: File[];
  onChange: (files: File[]) => void;
  disabled?: boolean;
}

export function AttachmentPicker({ files, onChange, disabled }: AttachmentPickerProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);

  return (
    <div className="flex min-w-0 flex-wrap items-center gap-2">
      <input
        ref={inputRef}
        type="file"
        multiple
        className="hidden"
        onChange={(event) => {
          const picked = Array.from(event.target.files ?? []);
          if (picked.length) onChange([...files, ...picked]);
          event.target.value = "";
        }}
      />
      <button
        type="button"
        onClick={() => inputRef.current?.click()}
        disabled={disabled}
        className={cn(
          "inline-flex min-h-11 min-w-11 items-center justify-center gap-1.5 rounded-full border px-2.5 text-xs font-medium transition disabled:cursor-not-allowed disabled:opacity-50 sm:min-h-9 sm:min-w-9",
          files.length
            ? "border-teal-300 bg-teal-50 text-teal-800 dark:border-teal-700 dark:bg-teal-900/30 dark:text-teal-300"
            : "border-stone-200 bg-white text-stone-600 hover:border-teal-300 hover:bg-teal-50 hover:text-teal-700 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-300 dark:hover:border-teal-700 dark:hover:bg-teal-900/20 dark:hover:text-teal-300",
        )}
        title="Attach files"
        aria-label={files.length ? `Attach files (${files.length} attached)` : "Attach files"}
      >
        <Paperclip className="h-4 w-4 shrink-0" />
        <span>Attach</span>
      </button>
      {files.map((file, index) => (
        <span
          key={`${file.name}-${file.size}-${index}`}
          className="inline-flex max-w-[13rem] items-center gap-1.5 rounded-full border border-stone-200 bg-stone-50 py-0.5 pl-2 pr-1 text-xs text-stone-600 dark:border-stone-700 dark:bg-stone-800 dark:text-stone-300"
        >
          <FileText className="h-3 w-3 shrink-0" />
          <span className="truncate">{file.name}</span>
          <span className="shrink-0 text-xs text-stone-600 dark:text-stone-300">{humanFileSize(file.size)}</span>
          <button
            type="button"
            className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-full p-0.5 text-stone-500 transition hover:bg-stone-200 hover:text-red-600 sm:min-h-7 sm:min-w-7 dark:hover:bg-stone-700"
            onClick={() => onChange(files.filter((_, i) => i !== index))}
            aria-label={`Remove ${file.name}`}
          >
            <X className="h-3 w-3" />
          </button>
        </span>
      ))}
    </div>
  );
}
