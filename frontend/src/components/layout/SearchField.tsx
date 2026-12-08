import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { Search, X } from "lucide-react";
import { cn } from "../../lib/utils";

export function SearchField({
  size = "md",
  className,
  formId,
  onSubmit,
}: {
  size?: "sm" | "md";
  className?: string;
  formId?: string;
  onSubmit?: () => void;
}) {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const urlQuery = searchParams.get("q") ?? "";
  const [query, setQuery] = useState(urlQuery);
  const lastCommitted = useRef(urlQuery);

  useEffect(() => {
    // Don't clobber an in-flight draft when our own debounce updates the URL.
    if (urlQuery === lastCommitted.current) return;
    setQuery(urlQuery);
  }, [urlQuery]);

  const commit = useCallback(
    (value: string) => {
      const next = new URLSearchParams(searchParams);
      next.delete("focus");
      next.delete("compose_date");
      const q = value.trim();
      lastCommitted.current = q;
      if (q) next.set("q", q);
      else next.delete("q");
      navigate({ pathname: "/", search: next.toString() }, { replace: true });
    },
    [navigate, searchParams],
  );

  useEffect(() => {
    if (query.trim() === urlQuery) return;
    const timer = window.setTimeout(() => commit(query), 350);
    return () => window.clearTimeout(timer);
  }, [query, urlQuery, commit]);

  const compact = size === "sm";

  return (
    <form
      id={formId}
      className={className}
      onSubmit={(event) => {
        event.preventDefault();
        commit(query);
        onSubmit?.();
      }}
    >
      <div className="relative">
        <span className="pointer-events-none absolute inset-y-0 left-2.5 flex items-center text-stone-600 dark:text-stone-300">
          <Search className={compact ? "h-3.5 w-3.5" : "h-4 w-4"} />
        </span>
        <input
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Search notes…"
          aria-label="Search notes"
          className={cn(
            "input min-h-11 pr-8 sm:min-h-0",
            compact ? "py-1.5 pl-8 text-xs" : "py-2 pl-10 text-sm",
          )}
        />
        {query ? (
          <button
            type="button"
            onClick={() => {
              setQuery("");
              commit("");
            }}
            className="absolute inset-y-0 right-0.5 flex min-h-11 min-w-8 w-8 items-center justify-center rounded-full text-stone-600 transition hover:bg-stone-100 hover:text-stone-900 dark:text-stone-300 dark:hover:bg-stone-800 dark:hover:text-stone-100 sm:min-h-7 sm:min-w-7 sm:w-7"
            aria-label="Clear search"
            title="Clear search"
          >
            <X className={compact ? "h-3.5 w-3.5" : "h-4 w-4"} />
          </button>
        ) : null}
      </div>
      <p className="mt-1 px-1 text-xs text-stone-600 dark:text-stone-300">
        Results update as you type
      </p>
    </form>
  );
}
