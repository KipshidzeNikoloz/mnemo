import { useCallback } from "react";
import { useSearchParams } from "react-router-dom";

/** URL keys owned by the feed filter controls. */
export const FEED_FILTER_KEYS = [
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

export interface FeedFilters {
  query: string;
  tags: string;
  dateFrom: string;
  dateTo: string;
  voice: boolean;
  media: boolean;
  needsReview: boolean;
  pinnedOnly: boolean;
  hasLocation: boolean;
  focus: string | null;
  composeDate: string | null;
  hasFilters: boolean;
  dateRangeInvalid: boolean;
  setParam: (key: string, value: string | null) => void;
  clearFilters: () => void;
}

/** Reads and updates the feed's URL-backed filters with one shared writer. */
export function useFeedFilters(): FeedFilters {
  const [searchParams, setSearchParams] = useSearchParams();

  const query = searchParams.get("q") ?? "";
  const tags = searchParams.get("tags") ?? "";
  const dateFrom = searchParams.get("date_from") ?? "";
  const dateTo = searchParams.get("date_to") ?? "";
  const voice = searchParams.get("voice") === "1";
  const media = searchParams.get("media") === "1";
  const needsReview = searchParams.get("review") === "1";
  const pinnedOnly = searchParams.get("pinned") === "1";
  const hasLocation = searchParams.get("has_location") === "1";
  const focus = searchParams.get("focus");
  const composeDate = searchParams.get("compose_date");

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

  const clearFilters = useCallback(() => {
    setSearchParams(
      (current) => {
        const next = new URLSearchParams(current);
        FEED_FILTER_KEYS.forEach((key) => next.delete(key));
        return next;
      },
      { replace: true },
    );
  }, [setSearchParams]);

  return {
    query,
    tags,
    dateFrom,
    dateTo,
    voice,
    media,
    needsReview,
    pinnedOnly,
    hasLocation,
    focus,
    composeDate,
    hasFilters: Boolean(
      query || tags || dateFrom || dateTo || voice || media || needsReview ||
        pinnedOnly || hasLocation,
    ),
    dateRangeInvalid: Boolean(dateFrom && dateTo && dateFrom > dateTo),
    setParam,
    clearFilters,
  };
}
