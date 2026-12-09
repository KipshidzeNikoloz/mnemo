import type { ReactNode } from "react";
import { MapPin, Pin, Send } from "lucide-react";
import { useJobs } from "../../api/queries";
import type { NoteOut } from "../../api/types";
import { JobPill } from "./JobPill";

interface NoteCardHeaderProps {
  note: NoteOut;
}

const DOT =
  "shrink-0 select-none text-stone-300 dark:text-stone-700";

export function NoteCardHeader({ note }: NoteCardHeaderProps) {
  const { data: jobs = [] } = useJobs();
  const latestJob = jobs.find((job) => job.note_id === note.id);
  const failedJob = !note.active_job && latestJob?.status === "failed" ? latestJob : null;
  const job = note.active_job ?? failedJob;
  const hasLocation = note.location_name !== null || note.latitude !== null;
  const pinned = note.pinned_at !== null;
  const locationLabel =
    note.location_name ??
    (note.latitude !== null && note.longitude !== null
      ? `${note.latitude.toFixed(3)}, ${note.longitude.toFixed(3)}`
      : null);
  const locationHref =
    note.latitude !== null && note.longitude !== null
      ? `https://www.openstreetmap.org/?mlat=${note.latitude}&mlon=${note.longitude}#map=15/${note.latitude}/${note.longitude}`
      : undefined;

  // Quiet metadata that wraps rather than clipping the review state.
  const items: ReactNode[] = [];
  const add = (key: string, node: ReactNode) => {
    items.push(
      <span key={key} className="inline-flex items-center gap-1.5">
        {items.length ? (
          <span className={DOT} aria-hidden="true">
            ·
          </span>
        ) : null}
        {node}
      </span>,
    );
  };

  add(
    "author",
    <span className="inline-flex min-w-0 shrink-0 items-center gap-1.5">
      <span className="font-semibold uppercase tracking-[0.1em] text-stone-700 dark:text-stone-200">
        {note.author.display_name}
      </span>
      <span className="hidden text-stone-400 dark:text-stone-500 sm:inline">
        @{note.author.username}
      </span>
    </span>,
  );

  if (hasLocation && locationLabel) {
    add(
      "location",
      locationHref ? (
        <a
          href={locationHref}
          target="_blank"
          rel="noreferrer"
          className="inline-flex min-w-0 items-center gap-1 text-stone-400 transition hover:text-emerald-600 dark:text-stone-500 dark:hover:text-emerald-300"
          title={locationLabel}
        >
          <MapPin className="h-3 w-3 shrink-0" />
          <span className="max-w-[6rem] truncate sm:max-w-[12rem]">{locationLabel}</span>
        </a>
      ) : (
        <span className="inline-flex min-w-0 items-center gap-1 text-stone-400 dark:text-stone-500">
          <MapPin className="h-3 w-3 shrink-0" />
          <span className="max-w-[6rem] truncate sm:max-w-[12rem]">{locationLabel}</span>
        </span>
      ),
    );
  }

  if (note.source === "telegram") {
    add(
      "source",
      <span className="inline-flex shrink-0 items-center gap-1 text-stone-400 dark:text-stone-500">
        <Send className="h-3 w-3" /> Telegram
      </span>,
    );
  }

  if (job) {
    add(
      "job",
      <span className="inline-flex shrink-0 items-center text-stone-400 [&_.chip]:border-0 [&_.chip]:bg-transparent [&_.chip]:px-0 [&_.chip]:py-0 [&_.chip]:font-normal [&_.chip]:normal-case [&_.chip]:tracking-normal dark:text-stone-500">
        <JobPill job={job} />
      </span>,
    );
  }

  if (pinned) {
    add(
      "pinned",
      <span className="inline-flex shrink-0 items-center gap-1 font-semibold uppercase tracking-[0.1em] text-emerald-600 dark:text-emerald-300">
        <Pin className="h-3 w-3" /> Pinned
      </span>,
    );
  }

  if (note.has_pending_review) {
    add(
      "review",
      <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap text-amber-600 dark:text-amber-200">
        <span className="h-1.5 w-1.5 rounded-full bg-amber-500" aria-hidden="true" />
        Needs review
      </span>,
    );
  }

  return (
    <header className="meta-label flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-1 text-[11px] leading-5 text-stone-400 dark:text-stone-500">
      {items}
    </header>
  );
}
