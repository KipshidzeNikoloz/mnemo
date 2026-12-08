import { Smile } from "lucide-react";
import { useDismissablePopover } from "../../hooks/useDismissablePopover";
import type { TagOut } from "../../api/types";
import { cn } from "../../lib/utils";
import {
  MOOD_OPTIONS,
  MOOD_PREFIX,
  moodLabelFor,
  moodTagFor,
  type MoodOption,
} from "./templates";

interface MoodMenuProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  tags: TagOut[];
  onTagsChange: (tags: TagOut[]) => void;
  disabled?: boolean;
}

export function MoodMenu({ open, onOpenChange, tags, onTagsChange, disabled }: MoodMenuProps) {
  const containerRef = useDismissablePopover<HTMLDivElement>(open, () => onOpenChange(false));
  const moodTag = moodTagFor(tags);
  const moodLabel = moodLabelFor(tags);

  const selectMood = (option: MoodOption) => {
    const name = `${MOOD_PREFIX}${option.name}`;
    if (moodTag?.name.toLowerCase() !== name) {
      const withoutMoods = tags.filter(
        (tag) => !tag.name.toLowerCase().startsWith(MOOD_PREFIX),
      );
      onTagsChange([
        ...withoutMoods,
        { id: `inline-${name}`, name, slug: name, color: null },
      ]);
    }
    onOpenChange(false);
  };

  const clearMood = () => {
    onTagsChange(tags.filter((tag) => !tag.name.toLowerCase().startsWith(MOOD_PREFIX)));
    onOpenChange(false);
  };

  return (
    <div className="relative" ref={containerRef}>
      <button
        type="button"
        onClick={() => onOpenChange(!open)}
        disabled={disabled}
        className={cn(
          "inline-flex min-h-11 items-center gap-1.5 rounded-full border px-2.5 text-xs font-medium transition disabled:cursor-not-allowed disabled:opacity-50 sm:min-h-9",
          open || moodTag
            ? "border-teal-300 bg-teal-50 text-teal-800 dark:border-teal-700 dark:bg-teal-900/30 dark:text-teal-300"
            : "border-stone-200 bg-white text-stone-600 hover:border-teal-300 hover:bg-teal-50 hover:text-teal-700 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-300 dark:hover:border-teal-700 dark:hover:bg-teal-900/20 dark:hover:text-teal-300",
        )}
        aria-haspopup="menu"
        aria-expanded={open}
        title={moodTag ? `Mood: #${moodTag.name}` : "Add a mood tag"}
      >
        <Smile className="h-4 w-4" />
        {moodLabel ?? "Mood"}
      </button>
      {open ? (
        <div
          role="menu"
          className="absolute left-0 top-full z-30 mt-1 w-56 rounded-xl border border-stone-200 bg-white p-2 shadow-lg dark:border-stone-700 dark:bg-stone-900"
        >
          <div className="grid grid-cols-2 gap-1">
            {MOOD_OPTIONS.map((option) => {
              const active = moodTag?.name.toLowerCase() === `${MOOD_PREFIX}${option.name}`;
              return (
                <button
                  key={option.name}
                  type="button"
                  role="menuitemradio"
                  aria-checked={active}
                  onClick={() => selectMood(option)}
                  className={cn(
                    "inline-flex min-h-11 items-center gap-1.5 rounded-lg px-2 py-1.5 text-left text-xs transition sm:min-h-9",
                    active
                      ? "border border-teal-300 bg-teal-50 text-teal-800 dark:border-teal-700 dark:bg-teal-900/30 dark:text-teal-300"
                      : "border border-transparent text-stone-600 hover:bg-stone-100 dark:text-stone-300 dark:hover:bg-stone-800",
                  )}
                >
                  <span aria-hidden="true">{option.emoji}</span>
                  <span className="truncate">{option.label}</span>
                </button>
              );
            })}
          </div>
          {moodTag ? (
            <button
              type="button"
              onClick={clearMood}
              className="mt-1 inline-flex min-h-11 w-full items-center rounded-lg px-2 py-1.5 text-left text-xs text-stone-600 transition hover:bg-stone-100 sm:min-h-9 dark:text-stone-300 dark:hover:bg-stone-800"
            >
              Clear mood
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
