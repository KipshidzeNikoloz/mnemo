import { useRef, useState } from "react";
import { CalendarDays, Lightbulb, X } from "lucide-react";
import { cn, formatDate, todayISO } from "../../lib/utils";
import { QUIET_TRIGGER } from "./composerStyles";
import { TemplateMenu } from "./TemplateMenu";
import type { ComposerTemplate } from "./templates";

interface EntryDateChipProps {
  value: string | null;
  onChange: (value: string | null) => void;
  disabled: boolean;
}

export function EntryDateChip({ value, onChange, disabled }: EntryDateChipProps) {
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
    <span className="relative inline-flex min-h-0 items-center gap-1.5 text-xs text-quiet">
      <input
        ref={inputRef}
        type="date"
        value={value ?? todayISO()}
        onChange={(event) => onChange(event.target.value || null)}
        disabled={disabled}
        aria-label="Entry date"
        tabIndex={-1}
        className="pointer-events-none absolute inset-0 h-full w-full cursor-pointer opacity-0"
      />
      <button
        type="button"
        onClick={openPicker}
        disabled={disabled}
        className="inline-flex min-h-0 items-center gap-1.5 whitespace-nowrap py-0.5 transition hover:text-stone-200 disabled:cursor-not-allowed disabled:opacity-50 dark:hover:text-stone-100"
        title={value ? `Entry date: ${value} (filed under this day)` : "Entry date defaults to today"}
        aria-label={value ? `Entry date ${value}` : "Entry date, today"}
      >
        <CalendarDays className="h-3.5 w-3.5 opacity-70" />
        <span>{value ? formatDate(value) : "Today"}</span>
        {value ? null : (
          <span className="hidden font-serif text-[11px] text-stone-500 sm:inline dark:text-stone-400">
            {formatDate(todayISO())}
          </span>
        )}
      </button>
      {value ? (
        <button
          type="button"
          onClick={() => onChange(null)}
          disabled={disabled}
          className="inline-flex min-h-0 min-w-0 items-center justify-center p-0.5 text-stone-500 transition hover:text-[var(--accent-coral-text)] disabled:cursor-not-allowed disabled:opacity-50"
          aria-label="Reset entry date to today"
          title="Reset to today"
        >
          <X className="h-3 w-3" />
        </button>
      ) : null}
    </span>
  );
}

interface ComposerAidsProps {
  disabled: boolean;
  onTemplate: (template: ComposerTemplate) => void;
  onPrompt: () => void;
  promptFlash: boolean;
  currentPrompt: string;
}

export function ComposerAids({
  disabled,
  onTemplate,
  onPrompt,
  promptFlash,
  currentPrompt,
}: ComposerAidsProps) {
  const [templatesOpen, setTemplatesOpen] = useState(false);

  return (
    <div
      className={cn(
        "flex flex-wrap items-center gap-x-1 gap-y-1",
        QUIET_TRIGGER,
      )}
      role="group"
      aria-label="Journaling aids"
    >
      <TemplateMenu
        open={templatesOpen}
        onOpenChange={setTemplatesOpen}
        onSelect={onTemplate}
        disabled={disabled}
      />
      <button
        type="button"
        onClick={onPrompt}
        disabled={disabled}
        className={cn(
          "inline-flex min-h-0 items-center gap-1.5 rounded-md px-1.5 py-1 text-xs font-normal transition disabled:cursor-not-allowed disabled:opacity-50",
          promptFlash
            ? "text-[var(--accent-mint-text)]"
            : "text-quiet hover:text-stone-200 dark:hover:text-stone-100",
        )}
        title={`Insert prompt: ${currentPrompt}`}
      >
        <Lightbulb className="h-4 w-4" />
        Prompt
      </button>
    </div>
  );
}
