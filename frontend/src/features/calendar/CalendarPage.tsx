import { useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { CalendarDays, ChevronLeft, ChevronRight, Plus } from "lucide-react";
import { useCalendar, useCalendarDay } from "../../api/queries";
import type { NoteOut } from "../../api/types";
import { PageLoader } from "../../components/ui/Feedback";
import { useSpace } from "../../context/SpaceContext";
import {
  addMonths,
  monthDays,
  monthKey,
  monthLabel,
  parseISODate,
  toISODate,
} from "../../lib/utils";

const WEEKDAY_LABELS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const NOTE_LINK_RE = /\[\[note:[0-9a-zA-Z-]+(?:\|([^\]]+))?\]\]/g;
const PREVIEW_LIMIT = 70;

/** Resolve `[[note:id|Title]]` links so previews never expose raw UUID markup. */
function resolveNoteLinks(value: string): string {
  return value.replace(
    NOTE_LINK_RE,
    (_match, label: string | undefined) => label?.replace(/[\[\]\n]/g, " ").trim() || "Linked note",
  );
}

function notePreview(note: NoteOut): string {
  const title = note.title?.trim();
  if (title) return resolveNoteLinks(title);
  const line = note.body.split("\n").find((value) => value.trim()) ?? "";
  const resolved = resolveNoteLinks(line).replace(/\s+/g, " ").trim();
  return resolved.slice(0, PREVIEW_LIMIT) || "Untitled note";
}

function isValidISODate(value: string | null): value is string {
  if (!value) return false;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(year, month - 1, day, 12);
  return (
    date.getFullYear() === year &&
    date.getMonth() === month - 1 &&
    date.getDate() === day
  );
}

export function CalendarPage() {
  const { selectedSpaceId } = useSpace();
  const [searchParams, setSearchParams] = useSearchParams();
  const rawDateParam = searchParams.get("date");
  const dateParam = isValidISODate(rawDateParam) ? rawDateParam : null;
  const invalidDateParam = rawDateParam !== null && dateParam === null;
  const [month, setMonth] = useState(() =>
    dateParam ? dateParam.slice(0, 7) : monthKey(new Date()),
  );

  useEffect(() => {
    setMonth(dateParam ? dateParam.slice(0, 7) : monthKey(new Date()));
  }, [dateParam]);

  const calendar = useCalendar(month, selectedSpaceId);
  const dayDetail = useCalendarDay(dateParam, selectedSpaceId);

  const dayMap = useMemo(() => {
    const map = new Map<string, { has_entries: boolean; has_refs: boolean }>();
    for (const day of calendar.data?.days ?? []) map.set(day.date, day);
    return map;
  }, [calendar.data]);

  const cells = monthDays(month);
  const today = toISODate(new Date());

  const selectDate = (date: string) => {
    setSearchParams(
      (current) => {
        const next = new URLSearchParams(current);
        next.set("date", date);
        return next;
      },
      { replace: false },
    );
  };

  const goToday = () => {
    setMonth(monthKey(new Date()));
    selectDate(today);
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-serif text-2xl font-semibold text-stone-900 dark:text-stone-50">
            Calendar
          </h1>
          <p className="text-sm text-stone-500 dark:text-stone-400">
            Entry dates and the days your notes point to.
          </p>
        </div>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            className="btn-secondary min-h-11 min-w-11 px-2.5 py-1.5 sm:min-h-9 sm:min-w-9"
            onClick={() => setMonth((value) => addMonths(value, -1))}
            aria-label="Previous month"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
          <span className="min-w-[9.5rem] text-center text-sm font-semibold text-stone-700 dark:text-stone-200">
            {monthLabel(month)}
          </span>
          <button
            type="button"
            className="btn-secondary min-h-11 min-w-11 px-2.5 py-1.5 sm:min-h-9 sm:min-w-9"
            onClick={() => setMonth((value) => addMonths(value, 1))}
            aria-label="Next month"
          >
            <ChevronRight className="h-4 w-4" />
          </button>
          <button type="button" className="btn-secondary ml-1 min-h-11 min-w-11 px-2.5 py-1.5 sm:min-h-9 sm:min-w-9" onClick={goToday}>
            Today
          </button>
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="card p-3 sm:p-4">
          <div className="mb-2 grid grid-cols-7 gap-1">
            {WEEKDAY_LABELS.map((label) => (
              <div
                key={label}
                className="py-1 text-center text-[11px] font-semibold uppercase tracking-wide text-stone-400"
              >
                {label}
              </div>
            ))}
          </div>
          <div className="grid grid-cols-7 gap-1">
            {cells.map((date, index) => {
              if (!date) return <div key={`empty-${index}`} className="aspect-square" />;
              const info = dayMap.get(date);
              const selected = dateParam === date;
              const isToday = date === today;
              return (
                <button
                  key={date}
                  type="button"
                  onClick={() => selectDate(date)}
                  className={`relative flex aspect-square flex-col items-center justify-center rounded-xl text-sm transition ${
                    selected
                      ? "bg-teal-700 text-white shadow-sm dark:bg-teal-600"
                      : isToday
                        ? "bg-teal-50 text-teal-900 ring-1 ring-teal-300 dark:bg-teal-900/30 dark:text-teal-200 dark:ring-teal-700"
                        : "text-stone-600 hover:bg-stone-100 dark:text-stone-300 dark:hover:bg-stone-800"
                  }`}
                  aria-label={date}
                >
                  <span className={isToday && !selected ? "font-semibold" : ""}>
                    {parseISODate(date).getDate()}
                  </span>
                  <span className="absolute bottom-1.5 flex items-center gap-1">
                    {info?.has_entries ? (
                      <span
                        className={`h-1.5 w-1.5 rounded-full ${
                          selected ? "bg-white" : "bg-teal-600 dark:bg-teal-400"
                        }`}
                      />
                    ) : null}
                    {info?.has_refs ? (
                      <span
                        className={`h-1.5 w-1.5 rounded-full border ${
                          selected
                            ? "border-white"
                            : "border-stone-400 dark:border-stone-500"
                        }`}
                      />
                    ) : null}
                  </span>
                </button>
              );
            })}
          </div>
          <div className="mt-3 flex items-center gap-3 text-[11px] text-stone-400">
            <span className="inline-flex items-center gap-1">
              <span className="h-1.5 w-1.5 rounded-full bg-teal-600 dark:bg-teal-400" /> Entry date
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="h-1.5 w-1.5 rounded-full border border-stone-400" /> Referenced day
            </span>
          </div>
        </div>

        <aside className="card h-fit p-4">
          {dateParam ? (
            <>
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-stone-400">
                    Selected day
                  </p>
                  <h2 className="font-serif text-lg font-semibold text-stone-900 dark:text-stone-50">
                    {parseISODate(dateParam).toLocaleDateString(undefined, {
                      weekday: "long",
                      month: "long",
                      day: "numeric",
                      year: "numeric",
                    })}
                  </h2>
                </div>
                <Link
                  to={`/?compose_date=${dateParam}`}
                  className="btn-primary whitespace-nowrap rounded-full px-2.5 py-1.5 text-xs"
                >
                  <Plus className="h-3.5 w-3.5" /> New
                </Link>
              </div>

              {dayDetail.isLoading ? (
                <div className="py-6">
                  <PageLoader label="Loading day" />
                </div>
              ) : (
                <div className="mt-4 space-y-4">
                  <DaySection
                    title="Entries"
                    empty="No notes written for this day."
                    notes={dayDetail.data?.entries ?? []}
                  />
                  <DaySection
                    title="Referenced"
                    empty="No notes reference this day."
                    notes={dayDetail.data?.referenced ?? []}
                    referenced
                  />
                </div>
              )}
            </>
          ) : (
            <div className="flex flex-col items-center justify-center gap-2 py-10 text-center">
              <CalendarDays className="h-8 w-8 text-stone-300 dark:text-stone-600" />
              <p className="text-sm font-medium text-stone-600 dark:text-stone-300">
                Pick a day
              </p>
              <p className="max-w-[14rem] text-xs text-stone-400">
                {invalidDateParam
                  ? "That date link isn't valid, so the calendar is showing the current month. Pick a day to see its notes."
                  : "Select a date to see entries and notes that reference it."}
              </p>
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}

function DaySection({
  title,
  empty,
  notes,
  referenced = false,
}: {
  title: string;
  empty: string;
  notes: NoteOut[];
  referenced?: boolean;
}) {
  return (
    <section>
      <h3 className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-stone-400">
        {title} · {notes.length}
      </h3>
      {notes.length ? (
        <ul className="space-y-1.5">
          {notes.map((note) => (
            <li key={note.id}>
              <Link
                to={`/notes/${note.id}`}
                className="block rounded-xl border border-stone-100 px-2.5 py-2 transition hover:bg-stone-50 dark:border-stone-800 dark:hover:bg-stone-800/60"
              >
                <span className="flex items-center gap-1.5">
                  {!referenced ? (
                    <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-teal-600 dark:bg-teal-400" />
                  ) : null}
                  <span className="truncate text-sm font-medium text-stone-800 dark:text-stone-100">
                    {notePreview(note)}
                  </span>
                </span>
                <span className="mt-0.5 block text-[11px] text-stone-400">
                  {note.author.display_name} · {note.entry_date}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-xs text-stone-400">{empty}</p>
      )}
    </section>
  );
}
