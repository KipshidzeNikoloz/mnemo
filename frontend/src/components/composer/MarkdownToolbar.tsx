import type { LucideIcon } from "lucide-react";
import {
  Bold,
  Code,
  Heading1,
  Heading2,
  Heading3,
  Italic,
  Link,
  List,
  ListOrdered,
  Quote,
  SquareCode,
  Strikethrough,
} from "lucide-react";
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
  icon: LucideIcon;
  shortcut?: string;
}

const GROUPS: ToolbarItem[][] = [
  [
    { action: "bold", label: "Bold", icon: Bold, shortcut: "Ctrl+B" },
    { action: "italic", label: "Italic", icon: Italic, shortcut: "Ctrl+I" },
    { action: "strikethrough", label: "Strikethrough", icon: Strikethrough },
  ],
  [
    { action: "h1", label: "Heading 1", icon: Heading1 },
    { action: "h2", label: "Heading 2", icon: Heading2 },
    { action: "h3", label: "Heading 3", icon: Heading3 },
  ],
  [
    { action: "quote", label: "Blockquote", icon: Quote },
    { action: "bullet", label: "Bulleted list", icon: List },
    { action: "ordered", label: "Numbered list", icon: ListOrdered },
  ],
  [
    { action: "inlineCode", label: "Inline code", icon: Code },
    { action: "codeBlock", label: "Code block", icon: SquareCode },
    { action: "link", label: "Link", icon: Link, shortcut: "Ctrl+K" },
  ],
];

interface MarkdownToolbarProps {
  onAction: (action: MarkdownAction) => void;
  disabled?: boolean;
}

export function MarkdownToolbar({ onAction, disabled }: MarkdownToolbarProps) {
  return (
    <div className="mb-1 border-b border-stone-100 pb-1.5 dark:border-stone-800">
      <div className="px-1.5 py-1">
        <div
          role="toolbar"
          aria-label="Markdown formatting"
          className="flex flex-wrap items-center gap-1"
        >
          {GROUPS.map((group, groupIndex) => (
            <div key={groupIndex} className="flex items-center gap-0.5 sm:gap-1">
              {groupIndex > 0 ? (
                <span
                  role="separator"
                  aria-orientation="vertical"
                  className="mx-0.5 hidden h-4 w-px shrink-0 bg-stone-200 dark:bg-stone-700 sm:mx-1 sm:inline"
                />
              ) : null}
              {group.map((item) => {
                const Icon = item.icon;
                const label = item.shortcut ? `${item.label} (${item.shortcut})` : item.label;
                return (
                  <button
                    key={item.action}
                    type="button"
                    title={label}
                    aria-label={label}
                    disabled={disabled}
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => onAction(item.action)}
                    className={cn(
                      "inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-md text-stone-600 transition hover:bg-stone-100 hover:text-stone-800 sm:h-auto sm:w-auto sm:p-1.5",
                      "disabled:opacity-40 dark:text-stone-300 dark:hover:bg-stone-800 dark:hover:text-stone-50",
                    )}
                  >
                    <Icon className="h-4 w-4" />
                  </button>
                );
              })}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
