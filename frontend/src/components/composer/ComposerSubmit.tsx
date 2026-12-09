import { Send, Sparkles } from "lucide-react";
import { Link } from "react-router-dom";
import { cn } from "../../lib/utils";

interface ComposerStatusProps {
  autoProcessChecked: boolean;
  onAutoProcessChange: (checked: boolean) => void;
  aiUnconfigured: boolean;
  disabled: boolean;
  charCount: number;
}

export function ComposerStatus({
  autoProcessChecked,
  onAutoProcessChange,
  aiUnconfigured,
  disabled,
  charCount,
}: ComposerStatusProps) {
  return (
    <div
      className="flex min-w-0 items-center justify-center gap-x-2 whitespace-nowrap text-xs text-quiet"
      role="group"
      aria-label="Posting options"
    >
      {aiUnconfigured ? (
        <span className="inline-flex min-w-0 items-center gap-1.5">
          <span className="truncate">AI processing is off.</span>
          <span aria-hidden="true">·</span>
          <Link
            to="/settings?tab=ai"
            aria-label="Set up a provider in Settings"
            title="Set up a provider in Settings"
            className="shrink-0 underline decoration-stone-400 underline-offset-2 transition hover:text-[var(--accent-mint-text)] dark:decoration-stone-600"
          >
            Set up a provider
          </Link>
        </span>
      ) : (
        <label
          className="inline-flex min-h-9 cursor-pointer items-center gap-2 text-xs text-quiet transition hover:text-stone-200 dark:hover:text-stone-100"
          title="Queue summary, tags and transcription after posting"
        >
          <input
            type="checkbox"
            checked={autoProcessChecked}
            onChange={(event) => onAutoProcessChange(event.target.checked)}
            disabled={disabled || aiUnconfigured}
            className="h-4 w-4 shrink-0 rounded border-stone-300 accent-[var(--accent-mint)]"
          />
          <Sparkles className="h-3.5 w-3.5 shrink-0 text-[var(--accent-mint-text)]" />
          <span className="truncate">Queue AI processing</span>
        </label>
      )}
      {charCount ? (
        <span
          className="shrink-0 text-[11px] tabular-nums text-quiet"
          aria-label={`${charCount} characters`}
        >
          {charCount} chars
        </span>
      ) : null}
    </div>
  );
}

interface ComposerPostProps {
  pending: boolean;
  canPost: boolean;
  onSubmit: () => void;
  className?: string;
}

export function ComposerPost({ pending, canPost, onSubmit, className }: ComposerPostProps) {
  return (
    <button
      type="button"
      className={cn(
        "inline-flex min-h-11 min-w-[104px] shrink-0 items-center justify-center gap-2 rounded-full border border-quiet bg-stone-100 px-5 text-xs font-semibold text-stone-500 shadow-none transition hover:text-stone-800 disabled:cursor-not-allowed disabled:opacity-60 sm:min-h-10 dark:bg-white/[0.06] dark:text-stone-300 dark:hover:bg-white/[0.1] dark:hover:text-stone-100",
        className,
      )}
      onClick={onSubmit}
      disabled={!canPost}
    >
      <Send className="h-4 w-4" />
      {pending ? "Posting…" : "Post"}
    </button>
  );
}
