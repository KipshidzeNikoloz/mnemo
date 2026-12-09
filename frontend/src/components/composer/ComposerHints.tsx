import { useId, useState } from "react";
import { Info } from "lucide-react";

export function ComposerHints() {
  const [open, setOpen] = useState(false);
  const panelId = useId();

  return (
    <div className="relative flex shrink-0 justify-end">
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-label="Markdown & hints"
        title="Markdown & hints"
        aria-expanded={open}
        aria-controls={panelId}
        className="inline-flex min-h-9 min-w-9 items-center justify-center rounded-md px-1.5 text-quiet transition hover:bg-white/[0.06] hover:text-stone-200 dark:hover:bg-white/[0.06] dark:hover:text-stone-100"
      >
        <Info className="h-4 w-4 opacity-80" aria-hidden="true" />
      </button>
      {open ? (
        <div
          id={panelId}
          className="absolute right-0 top-full z-30 mt-2 w-[min(28rem,calc(100vw-3.5rem))] rounded-xl border border-quiet bg-[var(--surface-card)] p-3 text-xs leading-relaxed text-quiet shadow-xl"
        >
          <p>
            Entries render as Markdown. Use the formatting toolbar below the editor, or type{" "}
            <code className="whitespace-nowrap rounded bg-white/[0.06] px-1 text-[11px]">**bold**</code>,{" "}
            <code className="whitespace-nowrap rounded bg-white/[0.06] px-1 text-[11px]">*italic*</code>,{" "}
            <code className="whitespace-nowrap rounded bg-white/[0.06] px-1 text-[11px]"># heading</code> and{" "}
            <code className="whitespace-nowrap rounded bg-white/[0.06] px-1 text-[11px]">- list</code> directly.
          </p>
          <p className="mt-1">
            <code className="whitespace-nowrap rounded bg-white/[0.06] px-1 text-[11px]">/date 2025-01-01 09:30 label</code>{" "}
            Natural forms such as{" "}
            <code className="whitespace-nowrap rounded bg-white/[0.06] px-1 text-[11px]">/date next friday</code> work too.
          </p>
          <p className="mt-1">
            The <span className="font-medium">entry date</span> control at the top sets the day this
            note is filed under. It defaults to today (or the date chosen in the calendar); use its{" "}
            <span className="font-medium">×</span> to reset it to today.
          </p>
          <p className="mt-1">
            Inline <code className="whitespace-nowrap rounded bg-white/[0.06] px-1 text-[11px]">#tags</code> are pulled into
            your tag list automatically.
          </p>
          <p className="mt-1">
            Link another entry with{" "}
            <code className="whitespace-nowrap rounded bg-white/[0.06] px-1 text-[11px]">[[note:&lt;id&gt;|Label]]</code>{" "}
            or use the <span className="font-medium">Link note</span> button.
          </p>
        </div>
      ) : null}
    </div>
  );
}
