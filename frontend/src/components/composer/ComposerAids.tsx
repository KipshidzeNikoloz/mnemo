import { useRef, useState } from "react";
import { CalendarDays, Lightbulb, X } from "lucide-react";
import type { TagOut } from "../../api/types";
import { cn, formatDate, todayISO } from "../../lib/utils";
import { MoodMenu } from "./MoodMenu";
import { TemplateMenu } from "./TemplateMenu";
import type { ComposerTemplate } from "./templates";

interface ComposerAidsProps {
  open: boolean;
  disabled: boolean;
  entryDate: string | null;
  onEntryDateChange: (value: string | null) => void;
  tags: TagOut[];
  onTagsChange: (tags: TagOut[]) => void;
  onTemplate: (template: ComposerTemplate) => void;
  onPrompt: () => void;
  promptFlash: boolean;
  currentPrompt: string;
}

function EntryDateChip({
  value,
  onChange,
  disabled,
}: {
  value: string | null;
  onChange: (value: string | null) => void;
  disabled: boolean;
}) {
  const inputRef = useRef<HTMLInputElement | null>(null);

  const openPicker = () => {
    const input = inputRef.current;
    if (!input) return;
    if (typeof input.showPicker === "function") {
      try {
        input.showPicker();
        return;
      } catch {
        // Fall through to focus/click on browsers that restrict the native picker.
      }
    }
    input.focus();
    input.click();
  };

  return (
    <span
      className={cn(
        "relative inline-flex min-h-11 items-center overflow-hidden rounded-full border text-xs font-medium transition sm:min-h-9",
        value
          ? "border-teal-300 bg-teal-50 text-teal-800 dark:border-teal-700 dark:bg-teal-900/30 dark:text-teal-300"
          : "border-stone-200 bg-white text-stone-600 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-300",
      )}
    >
      <input
        ref={inputRef}
        type="date"
        value={value ?? todayISO()}
        onChange={(event) => onChange(event.target.value || null)}
        disabled={disabled}
        aria-label="Entry date"
        tabIndex={-1}
        className="pointer-events-none absolute inset-0 h-full w-full opacity-0"
      />
      <button
        type="button"
        onClick={openPicker}
        disabled={disabled}
        className="inline-flex min-h-11 items-center gap-1.5 px-2.5 transition hover:bg-stone-50 disabled:cursor-not-allowed disabled:opacity-50 sm:min-h-9 dark:hover:bg-stone-800"
        title={value ? `Entry date: ${value} (filed under this day)` : "Entry date defaults to today"}
        aria-label={value ? `Entry date ${value}` : "Entry date, today"}
      >
        <CalendarDays className="h-4 w-4 text-stone-400" />
        <span>{value ? formatDate(value) : "Today"}</span>
      </button>
      {value ? (
        <button
          type="button"
          onClick={() => onChange(null)}
          disabled={disabled}
          className="inline-flex min-h-11 min-w-11 items-center justify-center border-l border-stone-200 px-1.5 text-stone-400 transition hover:bg-stone-100 hover:text-stone-600 disabled:cursor-not-allowed disabled:opacity-50 sm:min-h-9 sm:min-w-8 dark:border-stone-700 dark:hover:bg-stone-800"
          aria-label="Reset entry date to today"
          title="Reset to today"
        >
          <X className="h-3 w-3" />
        </button>
      ) : null}
    </span>
  );
}

export function ComposerAids({
  open,
  disabled,
  entryDate,
  onEntryDateChange,
  tags,
  onTagsChange,
  onTemplate,
  onPrompt,
  promptFlash,
  currentPrompt,
}: ComposerAidsProps) {
  const [templatesOpen, setTemplatesOpen] = useState(false);
  const [moodOpen, setMoodOpen] = useState(false);

  return (
    <div
      id="journaling-aids"
      className={cn("flex-wrap items-center gap-2", open ? "flex" : "hidden sm:flex")}
      role="group"
      aria-label="Journaling aids"
    >
      <EntryDateChip value={entryDate} onChange={onEntryDateChange} disabled={disabled} />
      <TemplateMenu
        open={templatesOpen}
        onOpenChange={(next) => {
          setTemplatesOpen(next);
          if (next) setMoodOpen(false);
        }}
        onSelect={onTemplate}
        disabled={disabled}
      />
      <button
        type="button"
        onClick={onPrompt}
        disabled={disabled}
        className={cn(
          "inline-flex min-h-11 items-center gap-1.5 rounded-full border px-2.5 text-xs font-medium transition disabled:cursor-not-allowed disabled:opacity-50 sm:min-h-9",
          promptFlash
            ? "border-teal-300 bg-teal-50 text-teal-800 dark:border-teal-700 dark:bg-teal-900/30 dark:text-teal-300"
            : "border-stone-200 bg-white text-stone-600 hover:border-teal-300 hover:bg-teal-50 hover:text-teal-700 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-300 dark:hover:border-teal-700 dark:hover:bg-teal-900/20 dark:hover:text-teal-300",
        )}
        title={`Insert prompt: ${currentPrompt}`}
      >
        <Lightbulb className="h-4 w-4" />
        Prompt
      </button>
      <MoodMenu
        open={moodOpen}
        onOpenChange={(next) => {
          setMoodOpen(next);
          if (next) setTemplatesOpen(false);
        }}
        tags={tags}
        onTagsChange={onTagsChange}
        disabled={disabled}
      />
    </div>
  );
}
