import { useEffect, useRef, useState, type ClipboardEvent, type DragEvent } from "react";
import { ChevronDown, Sparkles } from "lucide-react";
import { useAISettings, useCreateNote } from "../../api/queries";
import type { NoteCreateInput, NoteOut } from "../../api/types";
import { cn, errorMessage, todayISO } from "../../lib/utils";
import { ComposerAids } from "./ComposerAids";
import { ComposerHints } from "./ComposerHints";
import { ComposerSubmit } from "./ComposerSubmit";
import { ComposerTools } from "./ComposerTools";
import { MarkdownToolbar } from "./MarkdownToolbar";
import { NoteLinkPicker } from "./NoteLinkPicker";
import { RecordedClip } from "./RecordedClip";
import { TagChip } from "../ui/TagChip";
import { WRITING_PROMPTS } from "./templates";
import { useComposerDraft } from "./useComposerDraft";
import { useMarkdownShortcuts } from "./useMarkdownShortcuts";

interface ComposerProps {
  spaceId: string | null;
  initialEntryDate?: string | null;
  initialTag?: string | null;
  onPosted?: () => void;
}

export function Composer({ spaceId, initialEntryDate, initialTag, onPosted }: ComposerProps) {
  const {
    title,
    setTitle,
    body,
    setBody,
    autoProcess,
    setAutoProcess,
    files,
    setFiles,
    tags,
    setTags,
    location,
    setLocation,
    entryDate,
    setEntryDate,
    recordedFiles,
    setRecordedFiles,
    error,
    setError,
    reset,
  } = useComposerDraft({ spaceId, initialEntryDate, initialTag });

  const [dragging, setDragging] = useState(false);
  const [aidsOpen, setAidsOpen] = useState(false);
  const [linkPickerOpen, setLinkPickerOpen] = useState(false);
  const [linkAt, setLinkAt] = useState<{ start: number; end: number } | null>(null);
  const [promptIndex, setPromptIndex] = useState(0);
  const [promptFlash, setPromptFlash] = useState(0);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const createNote = useCreateNote();
  const { data: aiSettings } = useAISettings();
  const aiUnconfigured =
    aiSettings != null &&
    aiSettings.text_configured === false &&
    aiSettings.audio_configured === false;
  const autoProcessEnabled = autoProcess && !aiUnconfigured;
  const { applyFormat, onKeyDown } = useMarkdownShortcuts(textareaRef, setBody);

  useEffect(() => {
    const element = textareaRef.current;
    if (!element) return;
    element.style.height = "auto";
    element.style.height = `${Math.min(element.scrollHeight, 360)}px`;
  }, [body]);

  useEffect(() => {
    if (!promptFlash) return;
    const timer = window.setTimeout(() => setPromptFlash(0), 1600);
    return () => window.clearTimeout(timer);
  }, [promptFlash]);

  const addFiles = (incoming: File[]) => {
    if (!incoming.length) return;
    setFiles((current) => [...current, ...incoming]);
    setError(null);
  };

  const openLinkPicker = () => {
    const element = textareaRef.current;
    setLinkAt({
      start: element?.selectionStart ?? body.length,
      end: element?.selectionEnd ?? body.length,
    });
    setLinkPickerOpen(true);
  };

  const insertNoteLink = (note: NoteOut) => {
    const raw =
      note.title?.trim() ||
      note.body.replace(/\s+/g, " ").trim().slice(0, 60) ||
      "Linked note";
    const label = raw.replace(/[\]\n]/g, " ").trim() || "Linked note";
    const snippet = `[[note:${note.id}|${label}]]`;
    const start = linkAt?.start ?? body.length;
    const end = linkAt?.end ?? body.length;
    setBody(`${body.slice(0, start)}${snippet}${body.slice(end)}`);
    setLinkPickerOpen(false);
    setLinkAt(null);
    window.requestAnimationFrame(() => {
      const element = textareaRef.current;
      if (!element) return;
      element.focus();
      const position = start + snippet.length;
      element.setSelectionRange(position, position);
    });
  };

  const insertSnippet = (snippet: string) => {
    if (!snippet) return;
    const element = textareaRef.current;
    const current = element?.value ?? body;
    const start = element?.selectionStart ?? current.length;
    const end = element?.selectionEnd ?? current.length;
    const before = current.slice(0, start);
    const after = current.slice(end);
    const leading = before.length > 0 && !before.endsWith("\n") ? "\n\n" : "";
    const trailing = after.length > 0 && !after.startsWith("\n") ? "\n" : "";
    const inserted = `${leading}${snippet}${trailing}`;
    setBody(`${before}${inserted}${after}`);
    window.requestAnimationFrame(() => {
      const next = textareaRef.current;
      if (!next) return;
      next.focus();
      const position = start + inserted.length;
      next.setSelectionRange(position, position);
    });
  };

  const insertPrompt = () => {
    const prompt = WRITING_PROMPTS[promptIndex % WRITING_PROMPTS.length];
    setPromptFlash((value) => value + 1);
    setPromptIndex((index) => (index + 1) % WRITING_PROMPTS.length);
    insertSnippet(`> **Reflect:** ${prompt}\n`);
  };

  const allFiles = [...recordedFiles, ...files];
  const canPost = (body.trim().length > 0 || allFiles.length > 0) && !createNote.isPending;

  const submit = () => {
    if (!canPost) return;
    setError(null);
    createNote.mutate(
      {
        input: {
          title: title.trim() || null,
          body: body.trim(),
          entry_date: entryDate ?? todayISO(),
          space_id: spaceId,
          // Send the visible location explicitly so clearing an auto-attached
          // account default actually clears it instead of letting the server
          // re-attach the default for omitted keys.
          location_name: location.location_name,
          latitude: location.latitude,
          longitude: location.longitude,
          location_source: location.location_source,
          tags: tags.map((tag) => tag.name),
          auto_process: autoProcessEnabled,
        } as NoteCreateInput,
        files: allFiles,
      },
      {
        onSuccess: () => {
          reset();
          onPosted?.();
        },
        onError: (err) => setError(errorMessage(err)),
      },
    );
  };

  const onPaste = (event: ClipboardEvent<HTMLTextAreaElement>) => {
    const pasted = Array.from(event.clipboardData.files);
    if (pasted.length) {
      event.preventDefault();
      addFiles(pasted);
    }
  };

  const onDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setDragging(false);
    addFiles(Array.from(event.dataTransfer.files));
  };

  return (
    <div
      className={cn(
        "card overflow-visible p-3 transition sm:p-4",
        dragging ? "ring-2 ring-teal-500/50" : "",
      )}
      onDragOver={(event) => {
        event.preventDefault();
        setDragging(true);
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={onDrop}
    >
      {spaceId ? null : (
        <div className="mb-1.5 flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wide text-stone-400 sm:mb-2">
          <Sparkles className="h-3 w-3" /> Personal journal
        </div>
      )}

      <input
        value={title}
        onChange={(event) => setTitle(event.target.value)}
        placeholder="Title (optional)"
        className="mb-1.5 min-h-11 w-full border-0 bg-transparent p-0 text-lg font-semibold text-stone-900 placeholder-stone-500 outline-none focus:ring-0 sm:mb-2 sm:min-h-0 dark:text-stone-100 dark:placeholder-stone-400"
        maxLength={200}
      />

      <MarkdownToolbar onAction={applyFormat} disabled={createNote.isPending} />

      <textarea
        ref={textareaRef}
        value={body}
        onChange={(event) => setBody(event.target.value)}
        onKeyDown={onKeyDown}
        onPaste={onPaste}
        placeholder="What happened today? Use #tag to organise, or /date to reference another date."
        rows={3}
        className="w-full resize-none border-0 bg-transparent p-0 text-[15px] leading-relaxed text-stone-800 placeholder-stone-500 outline-none focus:ring-0 dark:text-stone-200 dark:placeholder-stone-400"
      />

      <ComposerHints />

      {tags.length ? (
        <div className="mt-2 flex flex-wrap gap-1.5">
          {tags.map((tag) => (
            <TagChip
              key={tag.id}
              tag={tag}
              size="sm"
              onRemove={() => setTags(tags.filter((item) => item.id !== tag.id))}
            />
          ))}
        </div>
      ) : null}

      {recordedFiles.length ? (
        <div className="mt-2 space-y-1.5 rounded-xl bg-stone-50 p-2 dark:bg-stone-800/50">
          {recordedFiles.map((file, index) => (
            <RecordedClip
              key={`${file.name}-${index}`}
              file={file}
              disabled={createNote.isPending}
              onRemove={() =>
                setRecordedFiles((current) =>
                  current.filter((_, itemIndex) => itemIndex !== index),
                )
              }
            />
          ))}
        </div>
      ) : null}

      {dragging ? (
        <div className="mt-2 rounded-xl border-2 border-dashed border-teal-400 bg-teal-50/50 p-3 text-center text-xs font-medium text-teal-700 dark:bg-teal-900/20 dark:text-teal-300">
          Drop files to attach
        </div>
      ) : null}

      {error ? (
        <p className="mt-2 rounded-lg bg-red-50 px-2 py-1 text-xs text-red-700 dark:bg-red-950/40 dark:text-red-300">
          {error}
        </p>
      ) : null}

      <div className="mt-2 border-t border-stone-100 pt-2 dark:border-stone-800 sm:mt-3 sm:pt-3">
        <button
          type="button"
          onClick={() => setAidsOpen((value) => !value)}
          className="btn-ghost mb-0.5 inline-flex min-h-11 items-center gap-1 px-0 text-xs font-medium sm:hidden"
          aria-expanded={aidsOpen}
          aria-controls="journaling-aids"
        >
          <ChevronDown
            className={cn("h-3.5 w-3.5 text-stone-400 transition-transform", aidsOpen && "rotate-180")}
          />
          More tools
        </button>
        <ComposerAids
          open={aidsOpen}
          disabled={createNote.isPending}
          entryDate={entryDate}
          onEntryDateChange={setEntryDate}
          tags={tags}
          onTagsChange={setTags}
          onTemplate={(template) => insertSnippet(template.body)}
          onPrompt={insertPrompt}
          promptFlash={Boolean(promptFlash)}
          currentPrompt={WRITING_PROMPTS[promptIndex % WRITING_PROMPTS.length]}
        />

        <ComposerTools
          spaceId={spaceId}
          files={files}
          onFilesChange={setFiles}
          tags={tags}
          onTagsChange={setTags}
          location={location}
          onLocationChange={setLocation}
          recordedCount={recordedFiles.length}
          onRecorded={(file) => setRecordedFiles((current) => [...current, file])}
          linkPickerOpen={linkPickerOpen}
          onOpenLinkPicker={openLinkPicker}
          disabled={createNote.isPending}
        />
        <ComposerSubmit
          autoProcessChecked={autoProcessEnabled}
          onAutoProcessChange={setAutoProcess}
          aiUnconfigured={aiUnconfigured}
          disabled={createNote.isPending}
          charCount={body.trim().length}
          pending={createNote.isPending}
          canPost={canPost}
          onSubmit={submit}
        />
      </div>

      {linkPickerOpen ? (
        <NoteLinkPicker
          open
          onClose={() => {
            setLinkPickerOpen(false);
            setLinkAt(null);
          }}
          spaceId={spaceId}
          onSelect={insertNoteLink}
        />
      ) : null}
    </div>
  );
}
