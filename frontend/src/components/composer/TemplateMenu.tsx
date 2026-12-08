import { LayoutTemplate } from "lucide-react";
import { useDismissablePopover } from "../../hooks/useDismissablePopover";
import { cn } from "../../lib/utils";
import { NOTE_TEMPLATES, type ComposerTemplate } from "./templates";

interface TemplateMenuProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSelect: (template: ComposerTemplate) => void;
  disabled?: boolean;
}

export function TemplateMenu({ open, onOpenChange, onSelect, disabled }: TemplateMenuProps) {
  const containerRef = useDismissablePopover<HTMLDivElement>(open, () => onOpenChange(false));

  return (
    <div className="relative" ref={containerRef}>
      <button
        type="button"
        onClick={() => onOpenChange(!open)}
        disabled={disabled}
        className={cn(
          "inline-flex min-h-11 items-center gap-1.5 rounded-full border px-2.5 text-xs font-medium transition disabled:cursor-not-allowed disabled:opacity-50 sm:min-h-9",
          open
            ? "border-teal-300 bg-teal-50 text-teal-800 dark:border-teal-700 dark:bg-teal-900/30 dark:text-teal-300"
            : "border-stone-200 bg-white text-stone-600 hover:border-teal-300 hover:bg-teal-50 hover:text-teal-700 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-300 dark:hover:border-teal-700 dark:hover:bg-teal-900/20 dark:hover:text-teal-300",
        )}
        aria-haspopup="menu"
        aria-expanded={open}
        title="Insert a journaling template"
      >
        <LayoutTemplate className="h-4 w-4" />
        Template
      </button>
      {open ? (
        <div
          role="menu"
          className="absolute left-0 top-full z-30 mt-1 w-60 rounded-xl border border-stone-200 bg-white p-1 shadow-lg dark:border-stone-700 dark:bg-stone-900"
        >
          {NOTE_TEMPLATES.map((template) => (
            <button
              key={template.id}
              type="button"
              role="menuitem"
              onClick={() => {
                onSelect(template);
                onOpenChange(false);
              }}
              className="inline-flex min-h-11 w-full flex-col items-start justify-center rounded-lg px-2 py-1.5 text-left transition hover:bg-stone-100 sm:min-h-9 dark:hover:bg-stone-800"
            >
              <span className="font-sans font-medium text-stone-700 dark:text-stone-200">
                {template.label}
              </span>
              <span className="mt-0.5 block text-[11px] text-stone-500 dark:text-stone-400">
                {template.description}
              </span>
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}
