import { useEffect, useRef, useState } from "react";
import { ChevronDown, ChevronRight, RotateCw, Save } from "lucide-react";
import { useReprocessNote, useUpdateNote } from "../../api/queries";
import type { NoteOut } from "../../api/types";
import { cn, errorMessage } from "../../lib/utils";
import { MarkdownToolbar } from "../composer/MarkdownToolbar";
import { useMarkdownShortcuts } from "../composer/useMarkdownShortcuts";
import { ErrorBanner } from "../ui/Feedback";
import { Modal } from "../ui/Modal";
import { NoteAttachmentsEditor } from "./NoteAttachmentsEditor";
import { NoteTagsPanel } from "./NoteTagsEditor";

interface NoteEditModalProps {
  note: NoteOut | null;
  open: boolean;
  onClose: () => void;
}

export function NoteEditModal({ note, open, onClose }: NoteEditModalProps) {
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [summary, setSummary] = useState("");
  const [transcript, setTranscript] = useState("");
  const [entryDate, setEntryDate] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [reprocessError, setReprocessError] = useState<string | null>(null);
  const [summaryOpen, setSummaryOpen] = useState(false);
  const [transcriptOpen, setTranscriptOpen] = useState(false);
  const bodyRef = useRef<HTMLTextAreaElement | null>(null);
  const updateNote = useUpdateNote();
  const reprocess = useReprocessNote();

  const noteId = note?.id ?? null;
  const { applyFormat, onKeyDown } = useMarkdownShortcuts(bodyRef, setBody);

  useEffect(() => {
    if (!open || !note) return;
    setTitle(note.title ?? "");
    setBody(note.body);
    setSummary(note.summary ?? "");
    setTranscript(note.transcript_text ?? "");
    setEntryDate(note.entry_date);
    setError(null);
    setReprocessError(null);
    setSummaryOpen(false);
    setTranscriptOpen(false);
    // Only re-seed when a different note is opened, so attachment refreshes
    // and background updates do not clobber unsaved edits.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, noteId]);

  if (!note) return null;

  const rerun = (tasks: string[]) => {
    setReprocessError(null);
    reprocess.mutate(
      { id: note.id, tasks },
      { onError: (err) => setReprocessError(errorMessage(err)) },
    );
  };

  const pendingTasks = reprocess.isPending ? reprocess.variables?.tasks ?? [] : [];
  const hasAudio = note.attachments.some((item) => item.kind === "audio");
  const summaryPreview = summary.trim().replace(/\s+/g, " ") || "No summary yet";
  const transcriptPreview =
    transcript.trim().replace(/\s+/g, " ") || "No transcript yet";

  const useTranscriptAsBody = () => {
    const text = transcript.trim();
    if (!text) return;
    setBody(text);
  };

  const appendTranscriptToBody = () => {
    const text = transcript.trim();
    if (!text) return;
    const current = body.replace(/\s+$/, "");
    setBody(current ? `${current}\n\n${text}` : text);
  };

  const save = () => {
    if (!entryDate) {
      setError("Entry date is required.");
      return;
    }
    setError(null);
    updateNote.mutate(
      {
        id: note.id,
        input: {
          title: title.trim() || null,
          body,
          summary: summary.trim() || null,
          transcript_text: transcript.trim() || null,
          entry_date: entryDate,
        },
      },
      { onSuccess: onClose, onError: (err) => setError(errorMessage(err)) },
    );
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Edit note"
      wide
      footer={
        <div className="flex w-full flex-wrap items-center justify-end gap-2 border-t border-stone-200 pt-4 dark:border-stone-800">
          <button type="button" className="btn-secondary" onClick={onClose}>
            Cancel
          </button>
          <button
            type="button"
            className="btn-primary"
            onClick={save}
            disabled={updateNote.isPending}
          >
            <Save className="h-4 w-4" /> Save changes
          </button>
        </div>
      }
    >
      {/* The modal header and footer stay put; only the editor body scrolls. */}
      <div className="max-h-[calc(92vh_-_11rem)] space-y-3 overflow-y-auto overscroll-contain pb-4 pr-1">
        <ErrorBanner message={error} />
        <div>
          <label className="label" htmlFor="edit-title">
            Title
          </label>
          <input
            id="edit-title"
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            className="input"
            placeholder="Optional title"
          />
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label className="label" htmlFor="edit-date">
              Entry date
            </label>
            <input
              id="edit-date"
              type="date"
              value={entryDate}
              onChange={(event) => setEntryDate(event.target.value)}
              className="input"
            />
          </div>
          <div>
            <p className="label">Location</p>
            <p className="flex min-h-11 items-center text-sm text-stone-500 dark:text-stone-400">
              {note.location_name ??
                (note.latitude !== null && note.longitude !== null
                  ? `${note.latitude.toFixed(4)}, ${note.longitude.toFixed(4)}`
                  : "No location")}
            </p>
          </div>
        </div>
        <div>
          <label className="label" htmlFor="edit-body">
            Body
          </label>
          <div className="overflow-hidden rounded-xl border border-stone-200 bg-white dark:border-stone-700 dark:bg-stone-900">
            <MarkdownToolbar onAction={applyFormat} disabled={updateNote.isPending} />
            <textarea
              id="edit-body"
              ref={bodyRef}
              value={body}
              onChange={(event) => setBody(event.target.value)}
              onKeyDown={onKeyDown}
              rows={9}
              className="w-full resize-y border-0 bg-transparent px-3 py-2 font-sans text-[15px] leading-relaxed text-stone-800 placeholder-stone-500 outline-none focus:ring-0 dark:text-stone-200 dark:placeholder-stone-400"
            />
          </div>
          <p className="mt-1 text-[11px] text-stone-400">
            Markdown supported. /date references and #hashtags resync when you save.
          </p>
        </div>

        <div>
          <p className="label mb-1.5">Attachments</p>
          <NoteAttachmentsEditor noteId={note.id} attachments={note.attachments} />
        </div>

        <div className="rounded-xl border border-stone-200 dark:border-stone-800">
          <button
            type="button"
            onClick={() => setSummaryOpen((value) => !value)}
            aria-expanded={summaryOpen}
            aria-label={summaryOpen ? "Collapse AI summary editor" : "Edit AI summary"}
            title={summaryOpen ? "Collapse AI summary editor" : "Edit AI summary"}
            className="flex w-full items-center gap-2 px-3 py-2 text-left"
          >
            {summaryOpen ? (
              <ChevronDown className="h-4 w-4 shrink-0 text-stone-400" />
            ) : (
              <ChevronRight className="h-4 w-4 shrink-0 text-stone-400" />
            )}
            <span className="text-xs font-semibold uppercase tracking-wide text-stone-500 dark:text-stone-400">
              AI summary
            </span>
            {!summaryOpen ? (
              <span className="min-w-0 flex-1 truncate text-right text-xs text-stone-400">
                {summaryPreview}
              </span>
            ) : null}
          </button>
          {summaryOpen ? (
            <div className="space-y-2 border-t border-stone-200 px-3 py-2 dark:border-stone-800">
              <div className="flex justify-end">
                <button
                  type="button"
                  className="btn-ghost rounded-full px-2 py-1 text-[11px]"
                  onClick={() => rerun(["summary"])}
                  disabled={reprocess.isPending}
                >
                  <RotateCw
                    className={cn(
                      "h-3.5 w-3.5",
                      pendingTasks[0] === "summary" && "animate-spin",
                    )}
                  />
                  {pendingTasks[0] === "summary" ? "Re-running…" : "Re-run summary"}
                </button>
              </div>
              <textarea
                id="edit-summary"
                aria-label="AI summary"
                value={summary}
                onChange={(event) => setSummary(event.target.value)}
                rows={3}
                className="input resize-y text-[13px] leading-relaxed"
                placeholder="Optional summary shown in previews"
              />
              <p className="text-[11px] text-stone-400">Leave blank to clear the summary.</p>
            </div>
          ) : null}
        </div>

        <div className="rounded-xl border border-stone-200 dark:border-stone-800">
          <button
            type="button"
            onClick={() => setTranscriptOpen((value) => !value)}
            aria-expanded={transcriptOpen}
            aria-label={transcriptOpen ? "Collapse transcript editor" : "Edit transcript"}
            title={transcriptOpen ? "Collapse transcript editor" : "Edit transcript"}
            className="flex w-full items-center gap-2 px-3 py-2 text-left"
          >
            {transcriptOpen ? (
              <ChevronDown className="h-4 w-4 shrink-0 text-stone-400" />
            ) : (
              <ChevronRight className="h-4 w-4 shrink-0 text-stone-400" />
            )}
            <span className="text-xs font-semibold uppercase tracking-wide text-stone-500 dark:text-stone-400">
              Transcription
            </span>
            {!transcriptOpen ? (
              <span className="min-w-0 flex-1 truncate text-right text-xs text-stone-400">
                {transcriptPreview}
              </span>
            ) : null}
          </button>
          {transcriptOpen ? (
            <div className="space-y-2 border-t border-stone-200 px-3 py-2 dark:border-stone-800">
              <div className="flex flex-wrap justify-end gap-1.5">
                <button
                  type="button"
                  className="btn-ghost rounded-full px-2 py-1 text-[11px]"
                  onClick={useTranscriptAsBody}
                  disabled={!transcript.trim()}
                >
                  Use as body
                </button>
                <button
                  type="button"
                  className="btn-ghost rounded-full px-2 py-1 text-[11px]"
                  onClick={appendTranscriptToBody}
                  disabled={!transcript.trim()}
                >
                  Append to body
                </button>
                <button
                  type="button"
                  className="btn-ghost rounded-full px-2 py-1 text-[11px]"
                  onClick={() => setTranscript("")}
                  disabled={!transcript}
                >
                  Clear transcript
                </button>
                {hasAudio ? (
                  <button
                    type="button"
                    className="btn-ghost rounded-full px-2 py-1 text-[11px]"
                    onClick={() => rerun(["transcribe"])}
                    disabled={reprocess.isPending}
                  >
                    <RotateCw
                      className={cn(
                        "h-3.5 w-3.5",
                        pendingTasks[0] === "transcribe" && "animate-spin",
                      )}
                    />
                    {pendingTasks[0] === "transcribe"
                      ? "Re-running…"
                      : "Re-run transcription"}
                  </button>
                ) : null}
              </div>
              <textarea
                id="edit-transcript"
                aria-label="Transcript"
                value={transcript}
                onChange={(event) => setTranscript(event.target.value)}
                rows={5}
                className="input resize-y text-[13px] leading-relaxed"
                placeholder="No transcript yet"
              />
              <p className="text-[11px] text-stone-400">
                The audio transcript. Keep it here, or copy it into the body with the actions
                above.
              </p>
            </div>
          ) : null}
        </div>

        <div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="label mb-1.5">Tags</p>
            <button
              type="button"
              className="btn-ghost rounded-full px-2 py-1 text-[11px]"
              onClick={() => rerun(["tags"])}
              disabled={reprocess.isPending}
            >
              <RotateCw
                className={cn("h-3.5 w-3.5", pendingTasks[0] === "tags" && "animate-spin")}
              />
              {pendingTasks[0] === "tags" ? "Re-running…" : "Re-run tags"}
            </button>
          </div>
          <div className="mt-1">
            <NoteTagsPanel note={note} />
          </div>
          <p className="mt-2 text-[11px] text-stone-400">
            Tag changes save immediately. New #hashtags in the body are added on save; use × above to remove tags.
          </p>
        </div>

        {reprocessError ? (
          <p className="rounded-lg bg-red-50 px-2 py-1 text-xs text-red-700 dark:bg-red-950/40 dark:text-red-300">
            {reprocessError}
          </p>
        ) : null}
      </div>
    </Modal>
  );
}

