import { useState } from "react";
import { Link } from "react-router-dom";
import { ChevronDown, ChevronUp, Pencil, Sparkles } from "lucide-react";
import type { NoteOut } from "../../api/types";
import { cn } from "../../lib/utils";
import { ACCORDION_PILL, TOUCH_TARGET } from "./noteCardStyles";
import { MarkdownBody } from "./MarkdownBody";
import { NoteAttachments } from "./NoteAttachments";

interface NoteCardBodyProps {
  note: NoteOut;
  bodyPreview: string;
  bodyIsLong: boolean;
  onEditSummary: () => void;
  onEditTranscript: () => void;
}

export function NoteCardBody({
  note,
  bodyPreview,
  bodyIsLong,
  onEditSummary,
  onEditTranscript,
}: NoteCardBodyProps) {
  const [showSummary, setShowSummary] = useState(false);
  const [showTranscript, setShowTranscript] = useState(false);
  const [showFullBody, setShowFullBody] = useState(false);
  const trimmedTranscript = note.transcript_text?.trim() ?? "";
  const hasSeparateTranscript =
    trimmedTranscript.length > 0 && trimmedTranscript !== note.body.trim();

  return (
    <>
      <div className="mt-3">
        {note.title ? (
          <h2 className="mb-1.5 font-serif text-lg font-semibold leading-snug text-stone-900 dark:text-stone-50">
            <Link
              to={`/notes/${note.id}`}
              className="transition hover:text-teal-700 hover:underline dark:hover:text-teal-300"
            >
              {note.title}
            </Link>
          </h2>
        ) : null}

        {note.summary ? (
          <div className="mb-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => setShowSummary((value) => !value)}
                className={cn(ACCORDION_PILL, TOUCH_TARGET)}
                aria-expanded={showSummary}
              >
                <Sparkles className="h-3 w-3" />
                AI summary
                {showSummary ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
              </button>
              <button
                type="button"
                onClick={onEditSummary}
                aria-label="Edit AI summary"
                title="Edit AI summary"
                className={cn(ACCORDION_PILL, TOUCH_TARGET)}
              >
                <Pencil className="h-3 w-3" /> Edit
              </button>
            </div>
            {showSummary ? (
              <div className="mt-2 rounded-xl border border-teal-100 bg-teal-50/50 px-3 py-2 dark:border-teal-900/50 dark:bg-teal-950/20">
                <MarkdownBody body={note.summary} compact />
              </div>
            ) : null}
          </div>
        ) : null}

        <MarkdownBody
          body={bodyIsLong && !showFullBody ? bodyPreview : note.body}
          refs={note.date_refs}
        />

        {bodyIsLong ? (
          <button
            type="button"
            onClick={() => setShowFullBody((value) => !value)}
            aria-expanded={showFullBody}
            className={cn(
              "mt-1 inline-flex items-center gap-1 rounded-full px-2 py-1 text-xs font-medium text-teal-800 transition hover:bg-teal-50 dark:text-teal-200 dark:hover:bg-teal-900/30",
              TOUCH_TARGET,
            )}
          >
            {showFullBody ? (
              <ChevronUp className="h-3 w-3" />
            ) : (
              <ChevronDown className="h-3 w-3" />
            )}
            {showFullBody ? "Show less" : "Show more"}
          </button>
        ) : null}

        {hasSeparateTranscript ? (
          <div className="mt-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => setShowTranscript((value) => !value)}
                className={cn(ACCORDION_PILL, TOUCH_TARGET)}
                aria-expanded={showTranscript}
              >
                {showTranscript ? (
                  <ChevronUp className="h-3 w-3" />
                ) : (
                  <ChevronDown className="h-3 w-3" />
                )}
                Transcript
              </button>
              <button
                type="button"
                onClick={onEditTranscript}
                aria-label="Edit transcript"
                title="Edit transcript"
                className={cn(ACCORDION_PILL, TOUCH_TARGET)}
              >
                <Pencil className="h-3 w-3" /> Edit
              </button>
            </div>
            {showTranscript ? (
              <div className="mt-1 rounded-xl border border-stone-200 bg-stone-50 px-3 py-2 dark:border-stone-700 dark:bg-stone-800/50">
                <p className="whitespace-pre-wrap text-[13px] leading-relaxed text-stone-600 dark:text-stone-300">
                  {trimmedTranscript}
                </p>
              </div>
            ) : null}
          </div>
        ) : null}
      </div>

      {note.attachments.length ? (
        <div className="mt-3">
          <NoteAttachments
            attachments={note.attachments}
            showTranscripts={!trimmedTranscript}
          />
        </div>
      ) : null}
    </>
  );
}
