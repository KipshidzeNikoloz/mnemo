import { Send, Sparkles } from "lucide-react";
import { Link } from "react-router-dom";

interface ComposerSubmitProps {
  autoProcessChecked: boolean;
  onAutoProcessChange: (checked: boolean) => void;
  aiUnconfigured: boolean;
  disabled: boolean;
  charCount: number;
  pending: boolean;
  canPost: boolean;
  onSubmit: () => void;
}

export function ComposerSubmit({
  autoProcessChecked,
  onAutoProcessChange,
  aiUnconfigured,
  disabled,
  charCount,
  pending,
  canPost,
  onSubmit,
}: ComposerSubmitProps) {
  return (
    <div
      className="mt-2 flex flex-wrap items-center justify-end gap-x-3 gap-y-2 border-t border-stone-100 pt-2 dark:border-stone-800 sm:mt-2.5 sm:pt-2.5"
      role="group"
      aria-label="Posting options"
    >
      <label
        className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-full px-2 text-xs font-medium text-stone-600 transition hover:text-teal-700 sm:min-h-9 dark:text-stone-300 dark:hover:text-teal-300"
        title="Queue summary, tags and transcription after posting"
      >
        <input
          type="checkbox"
          checked={autoProcessChecked}
          onChange={(event) => onAutoProcessChange(event.target.checked)}
          disabled={disabled || aiUnconfigured}
          className="h-4 w-4 shrink-0 accent-teal-600 rounded border-stone-300 text-teal-600 focus:ring-teal-500"
        />
        <Sparkles className="h-4 w-4" />
        <span>Queue AI processing</span>
      </label>
      {aiUnconfigured ? (
        <Link
          to="/settings?tab=ai"
          className="text-xs text-stone-600 underline decoration-stone-300 underline-offset-2 hover:text-teal-700 dark:text-stone-300 dark:decoration-stone-600"
        >
          No AI provider configured — set up in Settings
        </Link>
      ) : null}
      {charCount ? (
        <span className="inline-flex items-center gap-2">
          <span className="h-4 w-px bg-stone-200 dark:bg-stone-700" aria-hidden="true" />
          <span
            className="text-xs tabular-nums text-stone-600 dark:text-stone-300"
            aria-label={`${charCount} characters`}
          >
            {charCount} chars
          </span>
        </span>
      ) : null}
      <button
        type="button"
        className="btn-primary inline-flex min-h-11 min-w-[104px] items-center justify-center gap-1.5 rounded-full px-5 text-xs font-semibold sm:min-h-10"
        onClick={onSubmit}
        disabled={!canPost}
      >
        <Send className="h-4 w-4" />
        {pending ? "Posting…" : "Post"}
      </button>
    </div>
  );
}
