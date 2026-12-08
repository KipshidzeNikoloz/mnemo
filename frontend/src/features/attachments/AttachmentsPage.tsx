import { useState } from "react";
import { Link } from "react-router-dom";
import {
  ChevronDown,
  Download,
  FileText,
  Image as ImageIcon,
  Mic,
  Paperclip,
} from "lucide-react";
import { useAttachments } from "../../api/queries";
import type { AttachmentKind, AttachmentListItem } from "../../api/types";
import { EmptyState, PageLoader } from "../../components/ui/Feedback";
import {
  displayFilename,
  humanizeMimeType,
} from "../../components/notes/NoteAttachments";
import { useSpace } from "../../context/SpaceContext";
import { cn, formatDuration, formatEntryDate, humanFileSize } from "../../lib/utils";

type Filter = "all" | AttachmentKind;

const KIND_LABELS: Record<AttachmentKind, string> = {
  audio: "Voice",
  image: "Photo",
  document: "Document",
};

const FILTERS: Array<{ key: Filter; label: string }> = [
  { key: "all", label: "All" },
  { key: "audio", label: "Voice" },
  { key: "image", label: "Images" },
  { key: "document", label: "Documents" },
];

function AttachmentCard({ item }: { item: AttachmentListItem }) {
  return (
    <article
      className={cn(
        "card flex min-w-0 flex-col gap-2 p-3",
        item.kind === "audio" ? "sm:col-span-2" : "",
      )}
    >
      {item.kind === "image" ? (
        <a
          href={item.url}
          target="_blank"
          rel="noreferrer"
          className="group block overflow-hidden rounded-xl border border-stone-200 bg-stone-100 dark:border-stone-700 dark:bg-stone-800"
          aria-label={`Open ${displayFilename(item.original_filename, "image")} in a new tab`}
        >
          <img
            src={item.thumb_url ?? item.url}
            alt={displayFilename(item.original_filename, "image")}
            loading="lazy"
            className="h-40 w-full object-cover transition duration-200 group-hover:scale-[1.02]"
          />
        </a>
      ) : null}

      {item.kind === "audio" ? (
        <div className="rounded-xl border border-stone-200 bg-stone-50/70 p-2.5 dark:border-stone-700 dark:bg-stone-800/40">
          <div className="flex items-center gap-2">
            <Mic className="h-4 w-4 shrink-0 text-teal-600 dark:text-teal-400" />
            <audio
              controls
              preload="metadata"
              src={item.url}
              className="h-9 w-full max-w-full min-w-0 flex-1"
              aria-label={displayFilename(item.original_filename, "audio")}
            />
            {item.duration_seconds !== null ? (
              <span className="hidden shrink-0 text-[11px] tabular-nums text-stone-400 sm:inline">
                {formatDuration(item.duration_seconds)}
              </span>
            ) : null}
          </div>
          <p
            className="mt-1 truncate text-[11px] text-stone-400"
            title={item.original_filename}
          >
            {displayFilename(item.original_filename, "audio")} ·{" "}
            {humanizeMimeType(item.mime_type)}
          </p>
          {item.transcript ? (
            <details className="mt-1.5 [&[open]_svg]:rotate-180">
              <summary className="inline-flex cursor-pointer select-none items-center gap-1 rounded-full border border-stone-300 px-2 py-1 text-[11px] font-medium text-stone-600 transition hover:border-teal-500 hover:bg-teal-50 hover:text-teal-800 marker:content-none dark:border-stone-600 dark:text-stone-300 dark:hover:border-teal-500 dark:hover:bg-teal-900/30 dark:hover:text-teal-200">
                Transcript
                <ChevronDown className="h-3 w-3 shrink-0 transition-transform" />
              </summary>
              <p className="mt-1 whitespace-pre-wrap text-[13px] leading-relaxed text-stone-600 dark:text-stone-300">
                {item.transcript}
              </p>
            </details>
          ) : null}
        </div>
      ) : null}

      {item.kind === "document" ? (
        <a
          href={item.url}
          download={item.original_filename}
          className="flex items-center gap-3 rounded-xl border border-stone-200 px-3 py-2.5 transition hover:bg-stone-50 dark:border-stone-700 dark:hover:bg-stone-800/60"
        >
          <span className="rounded-lg bg-stone-100 p-2 text-stone-500 dark:bg-stone-800 dark:text-stone-400">
            <FileText className="h-5 w-5" />
          </span>
          <span className="min-w-0 flex-1">
            <span
              className="block truncate text-sm font-medium text-stone-800 dark:text-stone-100"
              title={item.original_filename}
            >
              {displayFilename(item.original_filename, "document")}
            </span>
            <span className="block text-[11px] text-stone-400">
              {humanizeMimeType(item.mime_type)} · {humanFileSize(item.size_bytes)}
            </span>
          </span>
          <Download className="h-4 w-4 shrink-0 text-stone-400" />
        </a>
      ) : null}

      {item.kind === "image" ? (
        <div className="min-w-0">
          <p
            className="truncate text-sm font-medium text-stone-800 dark:text-stone-100"
            title={item.original_filename}
          >
            {displayFilename(item.original_filename, "image")}
          </p>
          <p className="text-[11px] text-stone-400">
            {humanizeMimeType(item.mime_type)} · {humanFileSize(item.size_bytes)}
          </p>
        </div>
      ) : null}

      <div className="mt-auto flex items-end justify-between gap-2 border-t border-stone-100 pt-2 dark:border-stone-800">
        <Link
          to={`/notes/${item.note.id}`}
          className="min-w-0 text-teal-700 hover:underline dark:text-teal-300"
        >
          <span className="block truncate text-xs font-medium">
            {item.note.title?.trim() || item.note.snippet?.trim() || "Untitled note"}
          </span>
          <span className="block text-[10px] text-stone-400">
            {formatEntryDate(item.note.entry_date)}
          </span>
        </Link>
        <span className="shrink-0 text-[10px] uppercase tracking-wide text-stone-400">
          {KIND_LABELS[item.kind]}
        </span>
      </div>
    </article>
  );
}

export function AttachmentsPage() {
  const { selectedSpaceId, selectedSpace } = useSpace();
  const [filter, setFilter] = useState<Filter>("all");
  const kind = filter === "all" ? undefined : filter;
  const attachments = useAttachments({
    space_id: selectedSpaceId ?? undefined,
    kind,
  });
  const items = attachments.data?.items ?? [];

  return (
    <div className="space-y-4">
      <div>
        <h1 className="font-serif text-2xl font-semibold text-stone-900 dark:text-stone-50">
          Attachments
        </h1>
        <p className="text-sm text-stone-500 dark:text-stone-400">
          {selectedSpace?.name ?? "My Journal"} — voice memos, images, and documents.
        </p>
      </div>

      <div className="card flex flex-wrap items-center gap-1.5 p-2">
        {FILTERS.map((option) => {
          const active = filter === option.key;
          return (
            <button
              key={option.key}
              type="button"
              aria-pressed={active}
              onClick={() => setFilter(option.key)}
              className={cn(
                "chip min-h-11 border transition sm:min-h-0",
                active
                  ? "border-teal-700 bg-teal-700 text-white dark:border-teal-600 dark:bg-teal-700 dark:text-white"
                  : "border-stone-200 bg-white text-stone-500 hover:bg-stone-50 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-400",
              )}
            >
              {option.label}
            </button>
          );
        })}
      </div>

      {attachments.isLoading ? <PageLoader label="Loading attachments" /> : null}

      {attachments.isError ? (
        <EmptyState
          icon={<Paperclip className="h-8 w-8" />}
          title="Could not load attachments"
          description="Check that the API is running, then try again."
          action={
            <button
              type="button"
              className="btn-secondary"
              onClick={() => void attachments.refetch()}
            >
              Retry
            </button>
          }
        />
      ) : null}

      {!attachments.isLoading && !attachments.isError && !items.length ? (
        <EmptyState
          icon={
            filter === "audio" ? (
              <Mic className="h-8 w-8" />
            ) : filter === "image" ? (
              <ImageIcon className="h-8 w-8" />
            ) : filter === "document" ? (
              <FileText className="h-8 w-8" />
            ) : (
              <Paperclip className="h-8 w-8" />
            )
          }
          title={
            filter === "all"
              ? "No attachments yet"
              : `No ${filter === "audio" ? "voice" : filter} attachments`
          }
          description="Attach a voice memo, photo, or file to a note and it will show up here."
        />
      ) : null}

      {items.length ? (
        <div className="grid grid-flow-dense gap-3 sm:grid-cols-2 [&>*]:min-w-0">
          {items.map((item) => (
            <AttachmentCard key={item.id} item={item} />
          ))}
        </div>
      ) : null}
    </div>
  );
}
