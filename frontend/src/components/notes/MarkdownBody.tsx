import { CalendarDays, Link2 } from "lucide-react";
import { Link } from "react-router-dom";
import ReactMarkdown, { defaultUrlTransform } from "react-markdown";
import remarkGfm from "remark-gfm";
import type { DateRefOut } from "../../api/types";
import { cn, resolveDateExpression } from "../../lib/utils";

// Keep `/date ...` from swallowing adjacent `[[note:...]]` or `[label](url)`
// links: each token renders on its own.
const DATE_TOKEN =
  /\/date[ \t]+((?:(?!\[\[note:)(?!\[[^\]\n]*\]\([^)\n]+\))[^\r\n])+)/g;
const NOTE_TOKEN = /\[\[note:([0-9a-zA-Z-]+)(?:\|([^\]]+))?\]\]/g;
const DATE_HREF = "journal-date:";
const NOTE_HREF = "journal-note:";
const NOTE_ID = /^[0-9a-zA-Z-]+$/;
const CONTROL_CHARS = /[\u0000-\u001f\u007f]/;

/** Quiet, inline pills for the app's two journal links. */
const JOURNAL_PILL =
  "mx-0.5 inline-flex items-center gap-1 rounded-md border border-emerald-400/25 bg-emerald-400/10 px-1.5 py-0.5 align-baseline text-[12px] font-medium leading-none text-emerald-700 no-underline transition hover:bg-emerald-400/20 dark:border-emerald-300/20 dark:text-emerald-300 dark:hover:bg-emerald-300/15";

/** Allow the app's journal pseudo-schemes, defer everything else to react-markdown. */
function sanitizeUrl(url: string): string {
  const value = url.trim();
  const lower = value.toLowerCase();
  if (lower.startsWith(DATE_HREF) || lower.startsWith(NOTE_HREF)) {
    return CONTROL_CHARS.test(value) ? "" : value;
  }
  return defaultUrlTransform(value);
}

function parseDateHref(href: string): { date: string; label: string | null } | null {
  try {
    const url = new URL(href);
    const date = url.pathname;
    if (!date) return null;
    return { date, label: url.searchParams.get("label") };
  } catch {
    return null;
  }
}

function resolveToken(
  expression: string,
  refs: DateRefOut[],
): { date: string; label: string | null } | null {
  const cleaned = expression.trim();
  const raw = cleaned.replace(/\s+/g, " ");
  const match = refs.find(
    (ref) => ref.raw_expression.trim().replace(/\s+/g, " ") === raw,
  );
  const date = match?.target_date ?? resolveDateExpression(cleaned);
  if (!date) return null;
  return { date, label: match?.label ?? null };
}

function preprocess(body: string, refs: DateRefOut[]): string {
  return body
    .replace(DATE_TOKEN, (original, expression: string) => {
      const resolved = resolveToken(expression, refs);
      if (!resolved) return original;
      const text = expression.trim().replace(/[\[\]]/g, "");
      return `[${text}](journal-date:${resolved.date}?label=${encodeURIComponent(
        resolved.label ?? "",
      )})`;
    })
    .replace(NOTE_TOKEN, (_original, id: string, label: string | undefined) => {
      const text =
        label?.replace(/[\[\]\n]/g, " ").trim() || "Linked note";
      return `[${text}](${NOTE_HREF}${id})`;
    });
}

export function MarkdownBody({
  body,
  refs = [],
  className,
  compact,
}: {
  body: string;
  refs?: DateRefOut[];
  className?: string;
  compact?: boolean;
}) {
  return (
    <div
      className={cn(
        "reading-serif prose-journal prose prose-stone max-w-none break-words font-serif text-[16px] leading-[1.65] text-stone-700 prose-p:my-1.5 prose-a:text-emerald-700 prose-pre:rounded-xl prose-pre:bg-[#0b0d0e] prose-img:rounded-lg dark:prose-invert dark:text-stone-300 dark:prose-strong:text-stone-100 dark:prose-a:text-emerald-300",
        compact ? "prose-sm text-[13px] leading-[1.6] text-stone-500 dark:text-stone-400" : "",
        className,
      )}
    >
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        urlTransform={sanitizeUrl}
        components={{
          a({ href, children, title }) {
            if (href?.startsWith(DATE_HREF)) {
              const parsed = parseDateHref(href);
              if (!parsed) return <>{children}</>;
              const { date, label } = parsed;
              return (
                <Link
                  to={`/calendar?date=${date}`}
                  className={JOURNAL_PILL}
                  title={label ? `Entry date: ${date} (${label})` : `Entry date: ${date}`}
                >
                  <CalendarDays className="h-3 w-3 shrink-0" />
                  {children}
                </Link>
              );
            }
            if (href?.startsWith(NOTE_HREF)) {
              const noteId = href.slice(NOTE_HREF.length);
              if (!NOTE_ID.test(noteId)) return <>{children}</>;
              return (
                <Link
                  to={`/notes/${noteId}`}
                  className={JOURNAL_PILL}
                  title="Jump to linked note"
                >
                  <Link2 className="h-3 w-3 shrink-0" />
                  {children}
                </Link>
              );
            }
            const external = href?.startsWith("http");
            return (
              <a
                href={href}
                title={title}
                {...(external ? { target: "_blank", rel: "noreferrer noopener" } : {})}
              >
                {children}
              </a>
            );
          },
        }}
      >
        {preprocess(body, refs)}
      </ReactMarkdown>
    </div>
  );
}
