import { useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { Bold, Italic, Link as LinkIcon, Strikethrough, type LucideIcon } from "lucide-react";
import { cn } from "../../lib/utils";

export type MarkdownAction =
  | "bold"
  | "italic"
  | "strikethrough"
  | "h1"
  | "h2"
  | "h3"
  | "quote"
  | "bullet"
  | "ordered"
  | "inlineCode"
  | "codeBlock"
  | "link";

export interface FormatResult {
  text: string;
  selectionStart: number;
  selectionEnd: number;
}

const WRAP: Partial<Record<MarkdownAction, { token: string; placeholder: string }>> = {
  bold: { token: "**", placeholder: "bold text" },
  italic: { token: "*", placeholder: "italic text" },
  strikethrough: { token: "~~", placeholder: "strikethrough" },
  inlineCode: { token: "`", placeholder: "code" },
};

const LINE: Partial<
  Record<MarkdownAction, { prefix: string; placeholder: string; numbered?: boolean }>
> = {
  h1: { prefix: "# ", placeholder: "Heading" },
  h2: { prefix: "## ", placeholder: "Heading" },
  h3: { prefix: "### ", placeholder: "Heading" },
  quote: { prefix: "> ", placeholder: "Quote" },
  bullet: { prefix: "- ", placeholder: "List item" },
  ordered: { prefix: "1. ", placeholder: "List item", numbered: true },
};

/**
 * Apply a Markdown formatting action to a plain text value and selection.
 * Returns the new text plus the selection that should be restored afterwards.
 */
export function applyMarkdownFormat(
  text: string,
  start: number,
  end: number,
  action: MarkdownAction,
): FormatResult {
  const selection = text.slice(start, end);

  const wrap = WRAP[action];
  if (wrap) {
    if (!selection) {
      const insert = `${wrap.token}${wrap.placeholder}${wrap.token}`;
      return {
        text: text.slice(0, start) + insert + text.slice(end),
        selectionStart: start + wrap.token.length,
        selectionEnd: start + wrap.token.length + wrap.placeholder.length,
      };
    }
    return {
      text: text.slice(0, start) + wrap.token + selection + wrap.token + text.slice(end),
      selectionStart: start + wrap.token.length,
      selectionEnd: end + wrap.token.length,
    };
  }

  if (action === "codeBlock") {
    const inner = selection || "code";
    const leading = start > 0 && text[start - 1] !== "\n" ? "\n" : "";
    const trailing = end < text.length && text[end] !== "\n" ? "\n" : "";
    const block = `\`\`\`\n${inner}\n\`\`\``;
    const innerStart = start + leading.length + 4;
    return {
      text: text.slice(0, start) + leading + block + trailing + text.slice(end),
      selectionStart: innerStart,
      selectionEnd: innerStart + inner.length,
    };
  }

  if (action === "link") {
    const label = (selection || "text").replace(/\s*\n\s*/g, " ").trim() || "text";
    const url = "https://";
    const inserted = `[${label}](${url})`;
    const urlStart = start + 1 + label.length + 2;
    return {
      text: text.slice(0, start) + inserted + text.slice(end),
      selectionStart: urlStart,
      selectionEnd: urlStart + url.length,
    };
  }

  const line = LINE[action];
  if (!line) {
    return { text, selectionStart: start, selectionEnd: end };
  }

  if (!selection) {
    const inserted = `${line.prefix}${line.placeholder}`;
    return {
      text: text.slice(0, start) + inserted + text.slice(end),
      selectionStart: start + line.prefix.length,
      selectionEnd: start + inserted.length,
    };
  }

  const lineStart = text.lastIndexOf("\n", start - 1) + 1;
  const endsWithNewline = text[end - 1] === "\n";
  const nextNewline = text.indexOf("\n", end);
  const blockEnd = endsWithNewline ? end : nextNewline === -1 ? text.length : nextNewline;
  const raw = text.slice(lineStart, blockEnd);
  const trailing = raw.endsWith("\n") ? "\n" : "";
  const block = trailing ? raw.slice(0, -1) : raw;
  const formatted = block
    .split("\n")
    .map((value, index) =>
      line.numbered ? `${index + 1}. ${value}` : `${line.prefix}${value}`,
    )
    .join("\n");

  return {
    text: text.slice(0, lineStart) + formatted + trailing + text.slice(blockEnd),
    selectionStart: lineStart,
    selectionEnd: lineStart + formatted.length,
  };
}

interface ToolbarItem {
  action: MarkdownAction;
  label: string;
  glyph?: string;
  glyphClass?: string;
  icon?: LucideIcon;
  shortcut?: string;
}

const GROUPS: ToolbarItem[][] = [
  [
    { action: "bold", label: "Bold", icon: Bold, shortcut: "Ctrl+B" },
    { action: "italic", label: "Italic", icon: Italic, shortcut: "Ctrl+I" },
    { action: "strikethrough", label: "Strikethrough", icon: Strikethrough },
  ],
  [
    { action: "h1", label: "Heading 1", glyph: "H1", glyphClass: "text-[10px] font-bold tracking-tight" },
    { action: "h2", label: "Heading 2", glyph: "H2", glyphClass: "text-[10px] font-bold tracking-tight" },
    { action: "h3", label: "Heading 3", glyph: "H3", glyphClass: "text-[10px] font-bold tracking-tight" },
  ],
  [
    { action: "quote", label: "Blockquote", glyph: "“", glyphClass: "text-[18px] leading-none" },
    { action: "bullet", label: "Bulleted list", glyph: "•", glyphClass: "text-[17px] leading-none" },
    { action: "ordered", label: "Numbered list", glyph: "1.", glyphClass: "text-[11px] font-semibold" },
  ],
  [
    { action: "inlineCode", label: "Inline code", glyph: "</>", glyphClass: "text-[10px] font-semibold" },
    { action: "codeBlock", label: "Code block", glyph: "{}", glyphClass: "text-[13px] font-semibold" },
    { action: "link", label: "Link", glyph: "", icon: LinkIcon, shortcut: "Ctrl+K" },
  ],
];

const ITEMS = GROUPS.flat();

interface MarkdownToolbarProps {
  onAction: (action: MarkdownAction) => void;
  disabled?: boolean;
  trailing?: ReactNode;
}

export function MarkdownToolbar({ onAction, disabled, trailing }: MarkdownToolbarProps) {
  const [activeIndex, setActiveIndex] = useState(0);
  const buttonsRef = useRef<Array<HTMLButtonElement | null>>([]);

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (disabled || !ITEMS.length) return;
    const focused = ITEMS.findIndex((_, index) => buttonsRef.current[index] === document.activeElement);
    const from = focused >= 0 ? focused : activeIndex;
    let next: number;
    if (event.key === "ArrowRight" || event.key === "ArrowDown") next = (from + 1) % ITEMS.length;
    else if (event.key === "ArrowLeft" || event.key === "ArrowUp") next = (from - 1 + ITEMS.length) % ITEMS.length;
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = ITEMS.length - 1;
    else return;
    event.preventDefault();
    setActiveIndex(next);
    buttonsRef.current[next]?.focus();
  };

  return (
    <div className="flex items-start gap-x-3 border-t border-quiet pt-3">
      <div
        role="toolbar"
        aria-label="Markdown formatting"
        aria-orientation="horizontal"
        onKeyDown={handleKeyDown}
        className="flex min-w-0 flex-1 flex-wrap items-center gap-0.5"
      >
        {GROUPS.map((group, groupIndex) => (
          <div key={groupIndex} className="flex items-center gap-0.5">
            {groupIndex > 0 ? (
              <span
                role="separator"
                aria-orientation="vertical"
                className="mx-1 h-4 w-px shrink-0 bg-[var(--divider)]"
              />
            ) : null}
            {group.map((item) => {
              const index = ITEMS.findIndex((candidate) => candidate.action === item.action);
              const Icon = item.icon;
              const label = item.shortcut ? `${item.label} (${item.shortcut})` : item.label;
              return (
                <button
                  key={item.action}
                  ref={(node) => {
                    buttonsRef.current[index] = node;
                  }}
                  type="button"
                  title={label}
                  aria-label={label}
                  tabIndex={!disabled && index === activeIndex ? 0 : -1}
                  disabled={disabled}
                  onFocus={() => setActiveIndex(index)}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => {
                    setActiveIndex(index);
                    onAction(item.action);
                  }}
                  className="inline-flex h-9 min-w-9 shrink-0 items-center justify-center rounded-md px-1.5 text-xs text-quiet transition hover:bg-white/[0.06] hover:text-stone-200 disabled:cursor-not-allowed disabled:opacity-40 dark:hover:bg-white/[0.06] dark:hover:text-stone-100"
                >
                  {Icon ? (
                    <Icon className="h-4 w-4" />
                  ) : (
                    <span className={cn("leading-none", item.glyphClass)} aria-hidden="true">
                      {item.glyph}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        ))}
      </div>
      {trailing ? <div className="ml-auto shrink-0">{trailing}</div> : null}
    </div>
  );
}
