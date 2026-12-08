import { useCallback, useId, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import {
  ChevronDown,
  Image,
  MapPin,
  Mic,
  Pin,
  SlidersHorizontal,
  Sparkles,
  X,
} from "lucide-react";
import { useTags } from "../../api/queries";
import type { TagOut } from "../../api/types";
import { useSpace } from "../../context/SpaceContext";
import { cn } from "../../lib/utils";
import { TagChip } from "../ui/TagChip";

export const FILTER_KEYS = [
  "q",
  "tags",
  "date_from",
  "date_to",
  "voice",
  "media",
  "review",
  "pinned",
  "has_location",
] as const;

const TOGGLE_KEYS = ["voice", "media", "review", "pinned", "has_location"] as const;
type ToggleKey = (typeof TOGGLE_KEYS)[number];

const FLAG_LABELS: Record<ToggleKey, string> = {
  voice: "Voice",
  media: "Media",
  review: "Needs review",
  pinned: "Pinned",
  has_location: "Has location",
};

function isOn(value: string | null) {
  return value === "1";
}

export function useActiveFilterCount() {
  const [searchParams] = useSearchParams();
  return FILTER_KEYS.reduce((count, key) => {
    const value = searchParams.get(key);
    if (!value) return count;
    if (key === "tags") {
      return count + (value.split(",").some((slug) => slug.trim()) ? 1 : 0);
    }
    if ((TOGGLE_KEYS as readonly string[]).includes(key)) {
      return count + (isOn(value) ? 1 : 0);
    }
    return count + 1;
  }, 0);
}

export function ActiveFilterBar() {
  const [searchParams, setSearchParams] = useSearchParams();
  const { selectedSpaceId } = useSpace();
  const { data: scopedTags = [] } = useTags(selectedSpaceId);
  const query = searchParams.get("q") ?? "";
  const tagsParam = searchParams.get("tags") ?? "";
  const dateFrom = searchParams.get("date_from") ?? "";
  const dateTo = searchParams.get("date_to") ?? "";
  const slugs = useMemo(
    () =>
      tagsParam
        .split(",")
        .map((slug) => slug.trim())
        .filter(Boolean),
    [tagsParam],
  );

  const removeParam = (key: (typeof FILTER_KEYS)[number]) => {
    setSearchParams(
      (current) => {
        const next = new URLSearchParams(current);
        next.delete(key);
        return next;
      },
      { replace: true },
    );
  };

  const removeTag = (slug: string) => {
    setSearchParams(
      (current) => {
        const next = new URLSearchParams(current);
        const remaining = (next.get("tags") ?? "")
          .split(",")
          .map((value) => value.trim())
          .filter(Boolean)
          .filter((value) => value !== slug);
        if (remaining.length) next.set("tags", remaining.join(","));
        else next.delete("tags");
        return next;
      },
      { replace: true },
    );
  };

  const clearAll = () => {
    setSearchParams(
      (current) => {
        const next = new URLSearchParams(current);
        FILTER_KEYS.forEach((key) => next.delete(key));
        return next;
      },
      { replace: true },
    );
  };

  const chips: { id: string; label: string; remove: () => void }[] = [];
  if (query) {
    chips.push({
      id: "q",
      label: `Search: “${query}”`,
      remove: () => removeParam("q"),
    });
  }
  slugs.forEach((slug) => {
    const name = scopedTags.find((tag) => tag.slug === slug)?.name ?? slug;
    chips.push({
      id: `tag-${slug}`,
      label: `#${name}`,
      remove: () => removeTag(slug),
    });
  });
  if (dateFrom) {
    chips.push({
      id: "date_from",
      label: `From ${dateFrom}`,
      remove: () => removeParam("date_from"),
    });
  }
  if (dateTo) {
    chips.push({
      id: "date_to",
      label: `To ${dateTo}`,
      remove: () => removeParam("date_to"),
    });
  }
  TOGGLE_KEYS.forEach((key) => {
    if (!isOn(searchParams.get(key))) return;
    chips.push({
      id: key,
      label: FLAG_LABELS[key],
      remove: () => removeParam(key),
    });
  });

  if (!chips.length) return null;

  return (
    <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-teal-200 bg-teal-50/60 px-2.5 py-2 dark:border-teal-900/60 dark:bg-teal-950/20">
      <span className="text-[11px] font-semibold uppercase tracking-wide text-teal-800 dark:text-teal-200">
        Active
      </span>
      {chips.map((chip) => (
        <button
          key={chip.id}
          type="button"
          onClick={chip.remove}
          aria-label={`Remove filter: ${chip.label}`}
          className="chip inline-flex max-w-[16rem] items-center gap-1 border border-teal-200 bg-white px-2 py-0.5 text-[11px] text-teal-900 transition hover:bg-teal-100 dark:border-teal-800 dark:bg-stone-900 dark:text-teal-100 dark:hover:bg-teal-900/40"
        >
          <span className="truncate">{chip.label}</span>
          <X className="h-3 w-3 shrink-0" />
        </button>
      ))}
      <button
        type="button"
        onClick={clearAll}
        className="ml-auto text-[11px] font-semibold text-teal-800 hover:underline dark:text-teal-200"
      >
        Clear all
      </button>
    </div>
  );
}

export function SidebarFilters({
  defaultOpen = false,
  embedded = false,
}: {
  defaultOpen?: boolean;
  embedded?: boolean;
}) {
  const { selectedSpaceId } = useSpace();
  const [searchParams, setSearchParams] = useSearchParams();
  const [open, setOpen] = useState(defaultOpen);
  const [tagQuery, setTagQuery] = useState("");
  const dateFromId = useId();
  const dateToId = useId();

  const tagsParam = searchParams.get("tags") ?? "";
  const query = searchParams.get("q") ?? "";
  const dateFrom = searchParams.get("date_from") ?? "";
  const dateTo = searchParams.get("date_to") ?? "";
  const voice = isOn(searchParams.get("voice"));
  const media = isOn(searchParams.get("media"));
  const review = isOn(searchParams.get("review"));
  const pinned = isOn(searchParams.get("pinned"));
  const hasLocation = isOn(searchParams.get("has_location"));
  const dateRangeInvalid = Boolean(dateFrom && dateTo && dateFrom > dateTo);

  const slugs = useMemo(
    () =>
      tagsParam
        .split(",")
        .map((slug) => slug.trim())
        .filter(Boolean),
    [tagsParam],
  );

  const { data: scopedTags = [] } = useTags(selectedSpaceId);
  const selectedTags = useMemo<TagOut[]>(
    () =>
      slugs.map(
        (slug) =>
          scopedTags.find((tag) => tag.slug === slug) ?? {
            id: slug,
            name: slug,
            slug,
            color: null,
          },
      ),
    [slugs, scopedTags],
  );

  const { data: tagSuggestions = [] } = useTags(
    selectedSpaceId,
    tagQuery.trim() || undefined,
  );
  const suggestions = useMemo(
    () =>
      tagSuggestions
        .filter((tag) => !slugs.includes(tag.slug))
        .slice(0, 8),
    [tagSuggestions, slugs],
  );

  const setParam = useCallback(
    (key: string, value: string | null) => {
      setSearchParams(
        (current) => {
          const next = new URLSearchParams(current);
          if (value === null || value === "") next.delete(key);
          else next.set(key, value);
          return next;
        },
        { replace: true },
      );
    },
    [setSearchParams],
  );

  const setTags = (next: string[]) => {
    setParam("tags", next.join(",") || null);
  };

  const toggleTag = (slug: string) => {
    setTags(
      slugs.includes(slug)
        ? slugs.filter((item) => item !== slug)
        : [...slugs, slug],
    );
  };

  const addSuggestion = (tag: TagOut) => {
    if (!slugs.includes(tag.slug)) setTags([...slugs, tag.slug]);
    setTagQuery("");
  };

  const toggleFlag = (key: ToggleKey) => {
    setParam(key, isOn(searchParams.get(key)) ? null : "1");
  };

  const clearFilters = () => {
    setSearchParams(
      (current) => {
        const next = new URLSearchParams(current);
        FILTER_KEYS.forEach((key) => next.delete(key));
        return next;
      },
      { replace: true },
    );
    setTagQuery("");
  };

  const activeCount =
    (query ? 1 : 0) +
    (slugs.length ? 1 : 0) +
    (dateFrom ? 1 : 0) +
    (dateTo ? 1 : 0) +
    (voice ? 1 : 0) +
    (media ? 1 : 0) +
    (review ? 1 : 0) +
    (pinned ? 1 : 0) +
    (hasLocation ? 1 : 0);

  const panel = (
    <div className="space-y-3">
      {query ? (
        <div className="flex flex-wrap items-center gap-1.5 text-xs text-stone-600 dark:text-stone-300">
          <span className="font-semibold uppercase tracking-wide text-stone-600 dark:text-stone-300">
            Search
          </span>
          <span className="chip inline-flex max-w-full items-center truncate border border-stone-200 bg-stone-50 px-2 py-0.5 text-[11px] dark:border-stone-700 dark:bg-stone-800 dark:text-stone-300">
            “{query}”
          </span>
          <button
            type="button"
            onClick={() => setParam("q", null)}
            className="shrink-0 font-medium text-teal-700 hover:underline dark:text-teal-300"
          >
            Clear
          </button>
        </div>
      ) : null}

      <div>
        <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-stone-600 dark:text-stone-300">
          Tags
        </p>
        <div className="flex flex-wrap items-center gap-1">
          {selectedTags.map((tag) => (
            <TagChip
              key={tag.id}
              tag={tag}
              size="sm"
              onRemove={() => toggleTag(tag.slug)}
            />
          ))}
          <div className="relative w-full">
            <input
              value={tagQuery}
              onChange={(event) => setTagQuery(event.target.value)}
              onKeyDown={(event) => {
                if (event.key !== "Enter") return;
                event.preventDefault();
                if (suggestions[0]) addSuggestion(suggestions[0]);
                else if (tagQuery.trim()) {
                  setTags([...new Set([...slugs, tagQuery.trim().toLowerCase()])]);
                  setTagQuery("");
                }
              }}
              placeholder={slugs.length ? "Add another tag…" : "Filter by tags…"}
              aria-label="Filter by tags"
              className="input min-h-11 w-full py-1 text-xs sm:min-h-0"
            />
            {tagQuery.trim() && suggestions.length ? (
              <div className="absolute left-0 right-0 top-full z-30 mt-1 max-h-56 overflow-y-auto rounded-xl border border-stone-200 bg-white p-1 shadow-lg dark:border-stone-700 dark:bg-stone-900">
                {suggestions.map((tag) => (
                  <button
                    key={tag.id}
                    type="button"
                    onClick={() => addSuggestion(tag)}
                    className="flex min-h-11 w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-xs hover:bg-stone-100 dark:hover:bg-stone-800 sm:min-h-0"
                  >
                    <span className="chip inline-flex items-center border text-[11px] font-medium">
                      #{tag.name}
                    </span>
                    <span className="truncate text-stone-600 dark:text-stone-300">{tag.slug}</span>
                  </button>
                ))}
              </div>
            ) : null}
          </div>
        </div>
      </div>

      <div className="space-y-2">
        <div className="flex items-center gap-2">
          <label
            htmlFor={dateFromId}
            className="w-12 shrink-0 text-xs font-medium text-stone-600 dark:text-stone-300"
          >
            From
          </label>
          <input
            id={dateFromId}
            type="date"
            value={dateFrom}
            onChange={(event) => setParam("date_from", event.target.value || null)}
            className="input min-h-11 min-w-0 flex-1 py-1 text-xs sm:min-h-0"
            aria-label="From date"
            aria-invalid={dateRangeInvalid || undefined}
          />
        </div>
        <div className="flex items-center gap-2">
          <label
            htmlFor={dateToId}
            className="w-12 shrink-0 text-xs font-medium text-stone-600 dark:text-stone-300"
          >
            To
          </label>
          <input
            id={dateToId}
            type="date"
            value={dateTo}
            onChange={(event) => setParam("date_to", event.target.value || null)}
            className="input min-h-11 min-w-0 flex-1 py-1 text-xs sm:min-h-0"
            aria-label="To date"
            aria-invalid={dateRangeInvalid || undefined}
          />
        </div>
      </div>

      {dateRangeInvalid ? (
        <p role="alert" className="text-xs font-medium text-red-600 dark:text-red-400">
          The “From” date must be on or before the “To” date.
        </p>
      ) : null}

      <div className="flex flex-wrap gap-1.5">
        <button
          type="button"
          aria-pressed={voice}
          onClick={() => toggleFlag("voice")}
          className={cn(
            "chip inline-flex h-8 items-center justify-center gap-1 whitespace-nowrap border px-2.5 text-xs transition",
            voice
              ? "border-teal-300 bg-teal-50 text-teal-800 dark:border-teal-700 dark:bg-teal-900/40 dark:text-teal-300"
              : "border-stone-200 bg-white text-stone-600 hover:bg-stone-50 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-300",
          )}
        >
          <Mic className="h-3.5 w-3.5" /> Voice
        </button>
        <button
          type="button"
          aria-pressed={media}
          onClick={() => toggleFlag("media")}
          className={cn(
            "chip inline-flex h-8 items-center justify-center gap-1 whitespace-nowrap border px-2.5 text-xs transition",
            media
              ? "border-teal-300 bg-teal-50 text-teal-800 dark:border-teal-700 dark:bg-teal-900/40 dark:text-teal-300"
              : "border-stone-200 bg-white text-stone-600 hover:bg-stone-50 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-300",
          )}
        >
          <Image className="h-3.5 w-3.5" /> Media
        </button>
        <button
          type="button"
          aria-pressed={review}
          onClick={() => toggleFlag("review")}
          className={cn(
            "chip inline-flex h-8 items-center justify-center gap-1 whitespace-nowrap border px-2.5 text-xs transition",
            review
              ? "border-violet-300 bg-violet-50 text-violet-800 dark:border-violet-700 dark:bg-violet-900/40 dark:text-violet-300"
              : "border-stone-200 bg-white text-stone-600 hover:bg-stone-50 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-300",
          )}
        >
          <Sparkles className="h-3.5 w-3.5" /> Needs review
        </button>
        <button
          type="button"
          aria-pressed={pinned}
          onClick={() => toggleFlag("pinned")}
          className={cn(
            "chip inline-flex h-8 items-center justify-center gap-1 whitespace-nowrap border px-2.5 text-xs transition",
            pinned
              ? "border-teal-300 bg-teal-50 text-teal-800 dark:border-teal-700 dark:bg-teal-900/40 dark:text-teal-300"
              : "border-stone-200 bg-white text-stone-600 hover:bg-stone-50 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-300",
          )}
        >
          <Pin className="h-3.5 w-3.5" /> Pinned
        </button>
        <button
          type="button"
          aria-pressed={hasLocation}
          onClick={() => toggleFlag("has_location")}
          className={cn(
            "chip inline-flex h-8 items-center justify-center gap-1 whitespace-nowrap border px-2.5 text-xs transition",
            hasLocation
              ? "border-teal-300 bg-teal-50 text-teal-800 dark:border-teal-700 dark:bg-teal-900/40 dark:text-teal-300"
              : "border-stone-200 bg-white text-stone-600 hover:bg-stone-50 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-300",
          )}
        >
          <MapPin className="h-3.5 w-3.5" /> Has location
        </button>
      </div>

      {activeCount > 0 ? (
        <button
          type="button"
          onClick={clearFilters}
          className="inline-flex min-h-11 min-w-11 items-center text-xs font-medium text-teal-700 hover:underline dark:text-teal-300 sm:min-h-0 sm:min-w-0"
        >
          Clear filters
        </button>
      ) : null}
    </div>
  );

  if (embedded) return panel;

  return (
    <div className="mt-2">
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        className="flex min-h-11 min-w-11 w-full items-center justify-between rounded-lg px-1.5 py-1 text-xs font-semibold uppercase tracking-wide text-stone-600 transition hover:text-stone-800 dark:text-stone-300 dark:hover:text-stone-200 sm:min-h-0 sm:min-w-0"
      >
        <span className="inline-flex items-center gap-1.5">
          <SlidersHorizontal className="h-3.5 w-3.5" /> Filters
          {activeCount > 0 ? (
            <span className="rounded-full bg-teal-600 px-1.5 py-0.5 text-[10px] font-semibold text-white">
              {activeCount}
            </span>
          ) : null}
        </span>
        <ChevronDown
          className={cn("h-3.5 w-3.5 transition", open && "rotate-180")}
        />
      </button>
      {open ? (
        <div className="mt-1.5 rounded-xl border border-stone-200 bg-white/70 p-2.5 dark:border-stone-700 dark:bg-stone-900/60">
          {panel}
        </div>
      ) : null}
    </div>
  );
}
