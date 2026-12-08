import type { ReactNode } from "react";
import { useEffect, useMemo, useState } from "react";
import { Check, Plus, Sparkles, X } from "lucide-react";
import { useApplyReview, useDismissReview } from "../../api/queries";
import type { NoteOut } from "../../api/types";
import { cn, errorMessage } from "../../lib/utils";
import { ErrorBanner } from "../ui/Feedback";
import { Modal } from "../ui/Modal";

interface ReviewModalProps {
  note: NoteOut | null;
  open: boolean;
  onClose: () => void;
}

interface Toggleable {
  enabled: boolean;
  value: string;
}

export function ReviewModal({ note, open, onClose }: ReviewModalProps) {
  const suggestion = note?.pending_suggestion ?? null;
  const applyReview = useApplyReview();
  const dismissReview = useDismissReview();

  const [title, setTitle] = useState<Toggleable>({ enabled: true, value: "" });
  const [summary, setSummary] = useState<Toggleable>({ enabled: true, value: "" });
  const [transcript, setTranscript] = useState<Toggleable>({ enabled: true, value: "" });
  const [bodyAction, setBodyAction] = useState<
    "auto" | "none" | "replace" | "append"
  >("auto");
  const [tags, setTags] = useState<string[]>([]);
  const [selectedTags, setSelectedTags] = useState<string[]>([]);
  const [extraTag, setExtraTag] = useState("");
  const [error, setError] = useState<string | null>(null);

  const proposedTags = useMemo(
    () => (suggestion?.proposed_tags ?? []).filter(Boolean),
    [suggestion],
  );

  useEffect(() => {
    if (!open || !suggestion) return;
    setTitle({ enabled: Boolean(suggestion.proposed_title), value: suggestion.proposed_title ?? "" });
    setSummary({
      enabled: Boolean(suggestion.proposed_summary),
      value: suggestion.proposed_summary ?? "",
    });
    setTranscript({
      enabled: Boolean(suggestion.proposed_transcript),
      value: suggestion.proposed_transcript ?? "",
    });
    setBodyAction("auto");
    setTags(proposedTags);
    setSelectedTags(proposedTags);
    setExtraTag("");
    setError(null);
  }, [open, suggestion, proposedTags]);

  if (!note) return null;

  const toggleTag = (tag: string) => {
    setSelectedTags((current) =>
      current.includes(tag) ? current.filter((item) => item !== tag) : [...current, tag],
    );
  };

  const addExtraTag = () => {
    const value = extraTag.trim().replace(/^#/, "");
    if (!value) return;
    setTags((current) => (current.includes(value) ? current : [...current, value]));
    setSelectedTags((current) => (current.includes(value) ? current : [...current, value]));
    setExtraTag("");
  };

  const payload = (all: boolean) => {
    const useTitle = all ? Boolean(title.value) : title.enabled && Boolean(title.value);
    const useSummary =
      all ? Boolean(summary.value) : summary.enabled && Boolean(summary.value);
    const useTranscript =
      all ? Boolean(transcript.value) : transcript.enabled && Boolean(transcript.value);
    return {
      include_title: useTitle,
      title: useTitle ? title.value : null,
      include_summary: useSummary,
      summary: useSummary ? summary.value : null,
      include_transcript: useTranscript,
      transcript: useTranscript ? transcript.value : null,
      transcript_body_action: useTranscript ? bodyAction : "none",
      include_tags: selectedTags.length > 0,
      tags:
        selectedTags.length > 0
          ? { include: true, values: selectedTags }
          : { include: false, values: [] },
    };
  };

  const apply = (all: boolean) => {
    setError(null);
    applyReview.mutate(
      { noteId: note.id, payload: payload(all) },
      {
        onSuccess: onClose,
        onError: (err) => setError(errorMessage(err)),
      },
    );
  };

  const dismiss = () => {
    setError(null);
    dismissReview.mutate(note.id, {
      onSuccess: onClose,
      onError: (err) => setError(errorMessage(err)),
    });
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Review AI suggestions"
      wide
      footer={
        <>
          <button type="button" className="btn-ghost" onClick={dismiss} disabled={dismissReview.isPending}>
            Dismiss
          </button>
          <button
            type="button"
            className="btn-secondary"
            onClick={() => apply(false)}
            disabled={applyReview.isPending}
          >
            <Check className="h-4 w-4" /> Apply selected
          </button>
          <button
            type="button"
            className="btn-primary"
            onClick={() => apply(true)}
            disabled={applyReview.isPending}
          >
            <Sparkles className="h-4 w-4" /> Accept all
          </button>
        </>
      }
    >
      {!suggestion ? (
        <p className="text-sm text-stone-500">This note no longer has pending suggestions.</p>
      ) : (
        <div className="space-y-4">
          <ErrorBanner message={error} />
          <p className="text-xs text-stone-500 dark:text-stone-400">
            Suggestions are generated from your note. Tick what you want to keep, then apply.
          </p>

          <SuggestionField
            label="Title"
            enabled={title.enabled}
            onToggle={(enabled) => setTitle((current) => ({ ...current, enabled }))}
          >
            <input
              value={title.value}
              onChange={(event) => setTitle((current) => ({ ...current, value: event.target.value }))}
              className="input"
              placeholder="Suggested title"
            />
          </SuggestionField>

          <SuggestionField
            label="Summary"
            enabled={summary.enabled}
            onToggle={(enabled) => setSummary((current) => ({ ...current, enabled }))}
          >
            <textarea
              value={summary.value}
              onChange={(event) =>
                setSummary((current) => ({ ...current, value: event.target.value }))
              }
              className="input min-h-20 resize-y"
              placeholder="Suggested summary"
            />
          </SuggestionField>

          {transcript.value ? (
            <SuggestionField
              label="Transcript"
              enabled={transcript.enabled}
              onToggle={(enabled) => setTranscript((current) => ({ ...current, enabled }))}
            >
              <textarea
                value={transcript.value}
                onChange={(event) =>
                  setTranscript((current) => ({ ...current, value: event.target.value }))
                }
                className="input min-h-24 resize-y"
                placeholder="Suggested transcript"
              />
              <div className="mt-2">
                <label className="label" htmlFor="review-transcript-action">
                  How should the transcript be applied?
                </label>
                <select
                  id="review-transcript-action"
                  value={bodyAction}
                  onChange={(event) =>
                    setBodyAction(
                      event.target.value as "auto" | "none" | "replace" | "append",
                    )
                  }
                  className="input py-1.5 text-xs"
                >
                  <option value="auto">Auto (fill an empty body)</option>
                  <option value="none">Keep transcript separate</option>
                  <option value="replace">Use as note body</option>
                  <option value="append">Append to body</option>
                </select>
                <p className="mt-1 text-[11px] text-stone-400">
                  This decides whether the transcript stays on its own or becomes part of the
                  note body when you apply.
                </p>
              </div>
            </SuggestionField>
          ) : null}

          <div>
            <p className="label mb-1.5">Tags</p>
            {tags.length ? (
              <div className="flex flex-wrap gap-1.5">
                {tags.map((tag) => {
                  const active = selectedTags.includes(tag);
                  return (
                    <button
                      key={tag}
                      type="button"
                      onClick={() => toggleTag(tag)}
                      className={cn(
                        "chip inline-flex items-center gap-1 border transition",
                        active
                          ? "border-teal-300 bg-teal-50 text-teal-800 dark:border-teal-700 dark:bg-teal-900/40 dark:text-teal-300"
                          : "border-stone-200 bg-white text-stone-500 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-400",
                      )}
                    >
                      {active ? <Check className="h-3 w-3" /> : <X className="h-3 w-3" />}
                      #{tag}
                    </button>
                  );
                })}
              </div>
            ) : (
              <p className="text-xs text-stone-400">No tags suggested.</p>
            )}
            <div className="mt-2 flex gap-1.5">
              <input
                value={extraTag}
                onChange={(event) => setExtraTag(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter") {
                    event.preventDefault();
                    addExtraTag();
                  }
                }}
                placeholder="Add a tag"
                className="input py-1.5 text-xs"
              />
              <button type="button" onClick={addExtraTag} className="btn-secondary px-2.5 py-1.5">
                <Plus className="h-4 w-4" />
              </button>
            </div>
          </div>
        </div>
      )}
    </Modal>
  );
}

function SuggestionField({
  label,
  enabled,
  onToggle,
  children,
}: {
  label: string;
  enabled: boolean;
  onToggle: (enabled: boolean) => void;
  children: ReactNode;
}) {
  return (
    <div>
      <label className="mb-1 flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-stone-500 dark:text-stone-400">
        <input
          type="checkbox"
          checked={enabled}
          onChange={(event) => onToggle(event.target.checked)}
          className="h-3.5 w-3.5 rounded border-stone-300 text-teal-600 focus:ring-teal-500"
        />
        {label}
      </label>
      <div className={cn(!enabled && "pointer-events-none opacity-50")}>{children}</div>
    </div>
  );
}
