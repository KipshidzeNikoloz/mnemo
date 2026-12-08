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
  const label = <span className="truncate">#{tag.name}</span>;
  const labelClasses = cn(
    "inline-flex min-w-0 items-center text-xs focus-visible:ring-2 focus-visible:ring-teal-400/80 focus-visible:ring-offset-2",
    size === "sm" ? "px-2 py-0.5" : "px-2.5 py-1",
  );

  const wrapperClasses = cn(
    "inline-flex max-w-[12rem] items-center rounded-full border font-medium transition",
    hasCustomColor ? CUSTOM_TAG_DARK_TEXT_CLASS : DEFAULT_TAG_TONE_CLASSES,
    active ? "ring-2 ring-teal-500/40" : "",
    onClick || to ? "hover:brightness-95" : "",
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
          className="ml-0.5 mr-1 inline-flex shrink-0 rounded-full p-0.5 hover:bg-black/10 focus-visible:ring-2 focus-visible:ring-teal-400/80 focus-visible:ring-offset-2 dark:hover:bg-white/10"
          onClick={(event) => {
            event.stopPropagation();
            onRemove();
          }}
        >
          <X className="h-3 w-3" />
        </button>
      ) : null}
    </span>
  );
}
