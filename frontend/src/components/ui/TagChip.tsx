import { X } from "lucide-react";
import { Link } from "react-router-dom";
import type { TagOut } from "../../api/types";
import { cn, CUSTOM_TAG_DARK_TEXT_CLASS, DEFAULT_TAG_TONE_CLASSES, hasCustomTagColor, tagStyle } from "../../lib/utils";

interface TagChipProps {
  tag: Pick<TagOut, "name" | "color">;
  active?: boolean;
  onClick?: () => void;
  onRemove?: () => void;
  /** Internal route the chip label links to. */
  to?: string;
  size?: "sm" | "md";
  className?: string;
}

export function TagChip({ tag, active, onClick, onRemove, to, size = "md", className }: TagChipProps) {
  const hasCustomColor = hasCustomTagColor(tag.color);
  const interactive = Boolean(to || onClick);
  const label = <span className="truncate">#{tag.name}</span>;
  const labelClasses = cn(
    "inline-flex min-w-0 items-center rounded-full text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-400/80 focus-visible:ring-offset-2",
    size === "sm" ? "px-2 py-0.5" : "px-2.5 py-1",
    interactive && "hover:bg-black/5 active:bg-black/10 dark:hover:bg-white/10 dark:active:bg-white/15",
  );

  const wrapperClasses = cn(
    "inline-flex max-w-[12rem] items-center rounded-full border font-medium transition",
    hasCustomColor ? CUSTOM_TAG_DARK_TEXT_CLASS : DEFAULT_TAG_TONE_CLASSES,
    active ? "ring-2 ring-teal-500/40" : "",
    interactive ? "hover:brightness-95 active:brightness-90" : "",
    className,
  );

  return (
    <span className={wrapperClasses} style={hasCustomColor ? tagStyle(tag.color) : undefined}>
      {to ? (
        <Link to={to} className={cn(labelClasses, "hover:underline")}>
          {label}
        </Link>
      ) : onClick ? (
        <button type="button" onClick={onClick} className={labelClasses}>
          {label}
        </button>
      ) : (
        <span className={labelClasses}>{label}</span>
      )}
      {onRemove ? (
        <button
          type="button"
          aria-label={`Remove #${tag.name}`}
          className={cn(
            "relative ml-0.5 mr-1 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-current transition-colors",
            "hover:bg-black/10 active:bg-black/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-400/80 focus-visible:ring-offset-2 dark:hover:bg-white/10 dark:active:bg-white/20",
            "before:absolute before:-inset-2 before:content-[''] sm:before:inset-0",
          )}
          onClick={(event) => {
            event.stopPropagation();
            onRemove();
          }}
        >
          <X className="h-3 w-3" aria-hidden="true" />
        </button>
      ) : null}
    </span>
  );
}
