import { useState } from "react";
import { Link } from "react-router-dom";
import { ChevronDown, ChevronUp, Pencil, Sparkles } from "lucide-react";
import type { NoteOut } from "../../api/types";
import { cn } from "../../lib/utils";
import {
  ACCORDION_ROW,
  DISCLOSURE_PANEL,
  HAIRLINE,
  TOUCH_TARGET,
} from "./noteCardStyles";
import { MarkdownBody } from "./MarkdownBody";
import { NoteAttachments } from "./NoteAttachments";

interface NoteCardBodyProps {
  note: NoteOut;
  bodyPreview: string;
  bodyIsLong: boolean;
  onEditTranscript: () => void;
}

const EDIT_BUTTON =
  "inline-flex min-w-0 items-center gap-1 rounded-lg px-2 py-1.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-stone-400 transition hover:bg-stone-100 hover:text-emerald-700 dark:text-stone-500 dark:hover:bg-white/5 dark:hover:text-emerald-300";

export function NoteCardBody({
  note,
  bodyPreview,
  bodyIsLong,
  onEditTranscript,
}: NoteCardBodyProps) {
  const [showSummary, setShowSummary] = useState(false);
  const [showTranscript, setShowTranscript] = useState(false);
  const [showFullBody, setShowFullBody] = useState(false);
  const trimmedTranscript = note.transcript_text?.trim() ?? "";
  const hasSeparateTranscript =
    trimmedTranscript.length > 0 && trimmedTranscript !== note.body.trim();

  const disclosure = ({
    id,
    label,
    open,
    onToggle,
    onEdit,
    editLabel,
  }: {
    id: string;
    label: string;
    open: boolean;
    onToggle: () => void;
    onEdit?: () => void;
    editLabel?: string;
  }) => (
    <div className={cn("mt-3 flex min-w-0 items-center gap-1 border-t pt-2", HAIRLINE)}>
      <button
        type="button"
        onClick={onToggle}
        className={cn(ACCORDION_ROW, TOUCH_TARGET, "min-w-0 flex-1")}
        aria-expanded={open}
        aria-controls={id}
      >
        <Sparkles className="h-3.5 w-3.5 shrink-0 text-emerald-500/80" />
        <span className="truncate">{label}</span>
        {open ? (
          <ChevronUp className="ml-auto h-3.5 w-3.5 shrink-0" />
        ) : (
          <ChevronDown className="ml-auto h-3.5 w-3.5 shrink-0" />
        )}
      </button>
      {onEdit && editLabel ? (
        <button
          type="button"
          onClick={onEdit}
          aria-label={editLabel}
          title={editLabel}
          className={cn(EDIT_BUTTON, TOUCH_TARGET)}
        >
          <Pencil className="h-3 w-3" />
          <span className="hidden sm:inline">Edit</span>
        </button>
      ) : null}
    </div>
  );

  return (
    <>
      <div className="mt-3">
        {note.title ? (
          <h2 className="reading-serif mb-3 font-serif text-[26px] font-normal leading-[1.2] tracking-[-0.01em] text-stone-900 dark:text-stone-50 sm:text-[28px]">
            <Link
              to={`/notes/${note.id}`}
              className="transition hover:text-emerald-600 dark:hover:text-emerald-300"
            >
              {note.title}
            </Link>
          </h2>
        ) : null}

        {note.summary ? (
          <div>
            {disclosure({
              id: `summary-${note.id}`,
              label: "AI summary",
              open: showSummary,
              onToggle: () => setShowSummary((value) => !value),
            })}
            {showSummary ? (
              <div
                id={`summary-${note.id}`}
                className={cn(DISCLOSURE_PANEL, "reading-serif")}
              >
                <MarkdownBody body={note.summary} compact />
              </div>
            ) : null}
          </div>
        ) : null}

        <MarkdownBody
          body={bodyIsLong && !showFullBody ? bodyPreview : note.body}
          refs={note.date_refs}
          className="reading-serif mt-2 px-2 py-2 font-serif text-[16px] leading-[1.65] text-stone-700 dark:text-stone-300 sm:px-3 sm:text-[17px]"
        />

        {bodyIsLong ? (
          <button
            type="button"
            onClick={() => setShowFullBody((value) => !value)}
            aria-expanded={showFullBody}
            className={cn(
              "meta-label mt-1 inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-semibold uppercase tracking-[0.12em] text-emerald-700 transition hover:bg-emerald-50 dark:text-emerald-300 dark:hover:bg-white/5",
              TOUCH_TARGET,
            )}
          >
            {showFullBody ? (
              <ChevronUp className="h-3.5 w-3.5" />
            ) : (
              <ChevronDown className="h-3.5 w-3.5" />
            )}
            {showFullBody ? "Show less" : "Show more"}
          </button>
        ) : null}

        {hasSeparateTranscript
          ? disclosure({
              id: `transcript-${note.id}`,
              label: "Transcript",
              open: showTranscript,
              onToggle: () => setShowTranscript((value) => !value),
              onEdit: onEditTranscript,
              editLabel: "Edit transcript",
            })
          : null}
        {hasSeparateTranscript && showTranscript ? (
          <div
            id={`transcript-${note.id}`}
            className={cn(DISCLOSURE_PANEL, "reading-serif")}
          >
            <p className="whitespace-pre-wrap text-[14px] leading-[1.6] text-stone-600 dark:text-stone-300">
              {trimmedTranscript}
            </p>
          </div>
        ) : null}
      </div>

      {note.attachments.length ? (
        <div className={cn("mt-4 border-t pt-3", HAIRLINE)}>
          <NoteAttachments
            attachments={note.attachments}
            showTranscripts={!trimmedTranscript}
          />
        </div>
      ) : null}
    </>
  );
}
