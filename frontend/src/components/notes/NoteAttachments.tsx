import { useState } from "react";
import { FileText, Music, ZoomIn } from "lucide-react";
import type { AttachmentKind, AttachmentOut } from "../../api/types";
import { formatDuration, humanFileSize } from "../../lib/utils";
import { Lightbox } from "../ui/Lightbox";

const MIME_LABELS: Record<string, string> = {
  "image/jpeg": "JPEG image",
  "image/jpg": "JPEG image",
  "image/png": "PNG image",
  "image/webp": "WebP image",
  "image/gif": "GIF image",
  "image/heic": "HEIC image",
  "image/heif": "HEIF image",
  "image/avif": "AVIF image",
  "image/svg+xml": "SVG image",
  "audio/mpeg": "MP3 audio",
  "audio/mp4": "M4A audio",
  "audio/x-m4a": "M4A audio",
  "audio/m4a": "M4A audio",
  "audio/wav": "WAV audio",
  "audio/x-wav": "WAV audio",
  "audio/webm": "WebM audio",
  "audio/ogg": "Ogg audio",
  "audio/flac": "FLAC audio",
  "video/mp4": "MP4 video",
  "video/webm": "WebM video",
  "application/pdf": "PDF document",
  "application/json": "JSON file",
  "application/zip": "ZIP archive",
  "application/octet-stream": "File",
  "text/plain": "Text file",
  "text/markdown": "Markdown file",
  "text/csv": "CSV file",
  "application/msword": "Word document",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document":
    "Word document",
  "application/vnd.ms-excel": "Excel spreadsheet",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet":
    "Excel spreadsheet",
  "application/vnd.ms-powerpoint": "PowerPoint presentation",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation":
    "PowerPoint presentation",
};

const KIND_FALLBACK: Record<AttachmentKind, string> = {
  audio: "Voice memo",
  image: "Photo",
  document: "Document",
};

export function humanizeMimeType(mimeType: string): string {
  const key = mimeType.toLowerCase().split(";")[0].trim();
  const known = MIME_LABELS[key];
  if (known) return known;
  const [type, subtype = ""] = key.split("/");
  const words = subtype
    .replace(/^x-/, "")
    .replace(/^vnd\./, "")
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/[.+\-_]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/\b\w/g, (character) => character.toUpperCase());
  if (!words) return "File";
  if (type === "image") return `${words} image`;
  if (type === "audio") return `${words} audio`;
  if (type === "video") return `${words} video`;
  return `${words} file`;
}

export function displayFilename(filename: string, kind?: AttachmentKind): string {
  const fallback = kind ? KIND_FALLBACK[kind] : "Attachment";
  let value = filename.trim();
  try {
    value = decodeURIComponent(value);
  } catch {
    // Keep the raw name when it is not valid percent-encoding.
  }
  if (!value) return fallback;
  const withoutId = value.replace(
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}[ _-]*/i,
    "",
  );
  const dot = withoutId.lastIndexOf(".");
  const stem = dot > 0 ? withoutId.slice(0, dot) : withoutId;
  const cleaned = stem.replace(/[_-]+/g, " ").replace(/\s+/g, " ").trim();
  if (!cleaned || /^[0-9a-f]{16,}$/i.test(cleaned.replace(/\s/g, ""))) {
    return fallback;
  }
  const extension = dot > 0 ? withoutId.slice(dot + 1).trim().toLowerCase() : "";
  return extension && extension.length <= 6
    ? `${cleaned}.${extension}`
    : cleaned;
}

export function NoteAttachments({
  attachments,
  showTranscripts = true,
}: {
  attachments: AttachmentOut[];
  showTranscripts?: boolean;
}) {
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);

  const audio = attachments.filter((item) => item.kind === "audio");
  const images = attachments.filter((item) => item.kind === "image");
  const documents = attachments.filter((item) => item.kind === "document");

  if (!attachments.length) return null;

  return (
    <div className="space-y-3">
      {audio.map((item) => (
        <div
          key={item.id}
          className="rounded-xl border border-stone-200 bg-stone-50/70 p-2.5 dark:border-stone-700 dark:bg-stone-800/40"
        >
          <div className="flex items-center gap-2">
            <Music className="hidden h-4 w-4 shrink-0 text-teal-600 dark:text-teal-400 sm:block" />
            <audio
              controls
              preload="metadata"
              src={item.url}
              className="h-9 w-full min-w-0 flex-1"
              aria-label={displayFilename(item.original_filename, "audio")}
            />
            {item.duration_seconds !== null ? (
              <span className="hidden shrink-0 text-[11px] tabular-nums text-stone-400 sm:inline">
                {formatDuration(item.duration_seconds)}
              </span>
            ) : null}
          </div>
          {showTranscripts && item.transcript ? (
            <details className="mt-1.5 group">
              <summary className="cursor-pointer select-none text-[11px] font-medium text-stone-500 marker:content-none dark:text-stone-400">
                Transcript
              </summary>
              <p className="mt-1 whitespace-pre-wrap text-[13px] leading-relaxed text-stone-600 dark:text-stone-300">
                {item.transcript}
              </p>
            </details>
          ) : null}
        </div>
      ))}

      {images.length ? (
        <div
          className={
            images.length === 1
              ? "grid grid-cols-1"
              : images.length === 3
                ? "grid grid-cols-2 gap-2 sm:grid-cols-3"
                : "grid grid-cols-2 gap-2"
          }
        >
          {(images.length > 3 ? images.slice(0, 3) : images).map((item, index) => (
            <button
              key={item.id}
              type="button"
              className="group relative overflow-hidden rounded-xl border border-stone-200 bg-stone-100 dark:border-stone-700 dark:bg-stone-800"
              onClick={() => setLightboxIndex(index)}
              aria-label={`Open ${displayFilename(item.original_filename, "image")}`}
            >
              <img
                src={item.thumb_url ?? item.url}
                alt={displayFilename(item.original_filename, "image")}
                loading="lazy"
                className="h-40 w-full object-cover transition duration-200 group-hover:scale-[1.02] sm:h-44"
              />
              <span className="pointer-events-none absolute inset-0 flex items-center justify-center bg-stone-950/0 text-white opacity-0 transition group-hover:bg-stone-950/20 group-hover:opacity-100">
                <ZoomIn className="h-6 w-6 drop-shadow" />
              </span>
            </button>
          ))}
          {images.length > 3 ? (
            <button
              type="button"
              className="relative overflow-hidden rounded-xl border border-stone-200 bg-stone-100 dark:border-stone-700 dark:bg-stone-800"
              onClick={() => setLightboxIndex(3)}
              aria-label={`Show ${images.length - 3} more images`}
            >
              <img
                src={images[3].thumb_url ?? images[3].url}
                alt=""
                aria-hidden
                loading="lazy"
                className="h-40 w-full scale-105 object-cover brightness-75 blur-[2px] sm:h-44"
              />
              <span className="absolute inset-0 flex items-center justify-center bg-stone-950/25">
                <span className="rounded-full bg-white/90 px-3 py-1.5 text-sm font-semibold text-stone-800 shadow dark:bg-stone-800/90 dark:text-stone-100">
                  +{images.length - 3}
                </span>
              </span>
            </button>
          ) : null}
        </div>
      ) : null}

      {documents.map((item) => (
        <a
          key={item.id}
          href={item.url}
          target="_blank"
          rel="noreferrer"
          className="flex items-center gap-3 rounded-xl border border-stone-200 px-3 py-2.5 transition hover:bg-stone-50 dark:border-stone-700 dark:hover:bg-stone-800/60"
        >
          <span className="rounded-lg bg-stone-100 p-2 text-stone-500 dark:bg-stone-800 dark:text-stone-400">
            <FileText className="h-5 w-5" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm font-medium text-stone-800 dark:text-stone-100" title={item.original_filename}>
              {displayFilename(item.original_filename, "document")}
            </span>
            <span className="block text-[11px] text-stone-400">
              {humanizeMimeType(item.mime_type)} · {humanFileSize(item.size_bytes)}
            </span>
          </span>
        </a>
      ))}

      {lightboxIndex !== null ? (
        <Lightbox
          images={images}
          index={lightboxIndex}
          onIndexChange={setLightboxIndex}
          onClose={() => setLightboxIndex(null)}
        />
      ) : null}
    </div>
  );
}
