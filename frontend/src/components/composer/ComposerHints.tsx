import { useState } from "react";
import { ChevronDown, Info } from "lucide-react";
import { cn } from "../../lib/utils";

export function ComposerHints() {
  const [open, setOpen] = useState(false);

  return (
    <>
      <div className="mt-0.5 flex items-center sm:mt-1">
        <button
          type="button"
          onClick={() => setOpen((value) => !value)}
          className="btn-ghost inline-flex min-h-11 items-center gap-1.5 px-0 text-xs sm:min-h-9"
        >
          <Info className="h-3.5 w-3.5 text-stone-400" />
          Markdown &amp; hints
          <ChevronDown
            className={cn("h-3.5 w-3.5 text-stone-400 transition-transform", open && "rotate-180")}
          />
        </button>
      </div>
      {open ? (
        <div className="mt-2 overflow-x-auto rounded-xl bg-stone-50 px-3 py-2 text-xs text-stone-500 dark:bg-stone-800/60 dark:text-stone-400">
          <p>
            Entries render as Markdown. Use the formatting toolbar above the editor, or type{" "}
            <code className="whitespace-nowrap rounded bg-stone-200 px-1 dark:bg-stone-700">**bold**</code>,{" "}
            <code className="whitespace-nowrap rounded bg-stone-200 px-1 dark:bg-stone-700">*italic*</code>,{" "}
            <code className="whitespace-nowrap rounded bg-stone-200 px-1 dark:bg-stone-700"># heading</code> and{" "}
            <code className="whitespace-nowrap rounded bg-stone-200 px-1 dark:bg-stone-700">- list</code> directly.
          </p>
          <p className="mt-1">
            <code className="whitespace-nowrap rounded bg-stone-200 px-1 dark:bg-stone-700">/date 2025-01-01 09:30 label</code>{" "}
            references another date inside your text; it does not change when this entry is filed.
            Natural forms such as{" "}
            <code className="whitespace-nowrap rounded bg-stone-200 px-1 dark:bg-stone-700">/date next friday</code> work too.
          </p>
          <p className="mt-1">
            The <span className="font-medium">entry date</span> chip at the bottom controls the day this
            note is filed under. It defaults to today (or the date chosen in the calendar); use its{" "}
            <span className="font-medium">×</span> to reset it to today.
          </p>
          <p className="mt-1">
            Inline <code className="whitespace-nowrap rounded bg-stone-200 px-1 dark:bg-stone-700">#tags</code> are pulled into
            your tag list automatically.
          </p>
          <p className="mt-1">
            Link another entry with{" "}
            <code className="whitespace-nowrap rounded bg-stone-200 px-1 dark:bg-stone-700">[[note:&lt;id&gt;|Label]]</code>{" "}
            or use the <span className="font-medium">Link note</span> button.
          </p>
        </div>
      ) : null}
    </>
  );
}
