import { CalendarDays, MapPin, Pin, Send } from "lucide-react";
import { useJobs } from "../../api/queries";
import type { NoteOut } from "../../api/types";
import { cn, formatEntryDate, formatTime, relativeTime, toISODate } from "../../lib/utils";
import { JobPill } from "./JobPill";
import { TOUCH_TARGET } from "./noteCardStyles";

interface NoteCardHeaderProps {
  note: NoteOut;
  selectable?: boolean;
  selected?: boolean;
  onToggleSelected?: () => void;
}

export function NoteCardHeader({ note, selectable, selected, onToggleSelected }: NoteCardHeaderProps) {
  const { data: jobs = [] } = useJobs();
  const latestJob = jobs.find((job) => job.note_id === note.id);
  const failedJob = !note.active_job && latestJob?.status === "failed" ? latestJob : null;
  const job = note.active_job ?? failedJob;
  const createdDate = toISODate(new Date(note.created_at));
  const backdated = note.entry_date !== createdDate;
  const hasLocation = note.location_name !== null || note.latitude !== null;
  const pinned = note.pinned_at !== null;

  return (
    <header className="flex items-start gap-2.5">
      {selectable ? (
        <label className={cn("flex cursor-pointer items-center pt-2", TOUCH_TARGET)}>
          <input
            type="checkbox"
            checked={Boolean(selected)}
            onChange={() => onToggleSelected?.()}
            className="h-4 w-4 cursor-pointer accent-teal-600"
            aria-label="Select note"
          />
        </label>
      ) : null}
      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-teal-700/10 text-sm font-semibold text-teal-800 dark:bg-teal-400/10 dark:text-teal-300">
        {note.author.display_name.slice(0, 1).toUpperCase()}
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
          <span className="text-sm font-semibold text-stone-800 dark:text-stone-100">
            {note.author.display_name}
          </span>
          <span className="text-xs text-stone-600 dark:text-stone-300">@{note.author.username}</span>
          <span className="text-xs text-stone-400 dark:text-stone-500">·</span>
          <time
            className="text-xs text-stone-600 dark:text-stone-300"
            dateTime={note.created_at}
            title={new Date(note.created_at).toLocaleString()}
          >
            {relativeTime(note.created_at)} · {formatTime(note.created_at)}
          </time>
        </div>
        <div className="mt-1 flex flex-wrap items-center gap-1.5">
          {backdated ? (
            <span className="chip inline-flex items-center gap-1 border border-amber-300/70 bg-amber-50 text-xs text-amber-800 dark:border-amber-700/60 dark:bg-amber-900/30 dark:text-amber-300">
              <CalendarDays className="h-3 w-3" />
              {formatEntryDate(note.entry_date)}
            </span>
          ) : (
            <span className="text-xs text-stone-600 dark:text-stone-300">
              {formatEntryDate(note.entry_date)}
            </span>
          )}
          {pinned ? (
            <span className="chip inline-flex items-center gap-1 border border-teal-200 bg-teal-50 text-xs text-teal-700 dark:border-teal-900/60 dark:bg-teal-950/40 dark:text-teal-300">
              <Pin className="h-3 w-3" /> Pinned
            </span>
          ) : null}
          {note.source === "telegram" ? (
            <span className="chip inline-flex items-center gap-1 border border-sky-200 bg-sky-50 text-xs text-sky-700 dark:border-sky-900/60 dark:bg-sky-950/40 dark:text-sky-300">
              <Send className="h-3 w-3" /> Telegram
            </span>
          ) : null}
          {hasLocation ? (
            <a
              href={
                note.latitude !== null && note.longitude !== null
                  ? `https://www.openstreetmap.org/?mlat=${note.latitude}&mlon=${note.longitude}#map=15/${note.latitude}/${note.longitude}`
                  : undefined
              }
              target="_blank"
              rel="noreferrer"
              className="chip inline-flex max-w-[16rem] items-center gap-1 border border-stone-200 bg-stone-50 text-xs text-stone-600 hover:bg-stone-100 dark:border-stone-700 dark:bg-stone-800 dark:text-stone-300"
            >
              <MapPin className="h-3 w-3 shrink-0" />
              <span className="truncate">
                {note.location_name ??
                  `${note.latitude?.toFixed(3)}, ${note.longitude?.toFixed(3)}`}
              </span>
            </a>
          ) : null}
          {job ? <JobPill job={job} /> : null}
          {note.has_pending_review ? (
            <span className="chip border border-violet-200 bg-violet-50 text-xs text-violet-700 dark:border-violet-900/60 dark:bg-violet-950/40 dark:text-violet-300">
              Needs review
            </span>
          ) : null}
        </div>
      </div>
    </header>
  );
}
