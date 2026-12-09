import { useEffect, useRef, useState, type ClipboardEvent, type DragEvent } from "react";
import { useAISettings, useCreateNote } from "../../api/queries";
import type { NoteCreateInput, NoteOut } from "../../api/types";
import { cn, errorMessage, todayISO } from "../../lib/utils";
import { TagChip } from "../ui/TagChip";
import { AudioRecorder } from "./AudioRecorder";
import { ComposerAids } from "./ComposerAids";
import { ComposerHints } from "./ComposerHints";
import { ComposerMeta } from "./ComposerMeta";
import { ComposerPost, ComposerStatus } from "./ComposerSubmit";
import { ComposerTools } from "./ComposerTools";
import { MarkdownToolbar } from "./MarkdownToolbar";
import { NoteLinkPicker } from "./NoteLinkPicker";
import { RecordedClip } from "./RecordedClip";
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
  const [recording, setRecording] = useState(false);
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
    element.style.height = `${Math.min(element.scrollHeight, 480)}px`;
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

  const postButton = (
    <ComposerPost
      pending={createNote.isPending}
      canPost={canPost}
      onSubmit={submit}
      className={recording ? "min-w-[88px] px-4" : undefined}
    />
  );

  return (
    <div
      className={cn(
        "card relative mb-4 overflow-visible rounded-3xl p-5 sm:p-8",
        dragging ? "ring-2 ring-[var(--accent-mint)]" : "",
      )}
      onDragOver={(event) => {
        event.preventDefault();
        setDragging(true);
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={onDrop}
    >
      <ComposerMeta
        spaceId={spaceId}
        location={location}
        onLocationChange={setLocation}
        entryDate={entryDate}
        onEntryDateChange={setEntryDate}
        tags={tags}
        onTagsChange={setTags}
        disabled={createNote.isPending}
      />

      <div className="pt-6 sm:pt-8">
        <input
          value={title}
          onChange={(event) => setTitle(event.target.value)}
          placeholder="Title (optional)"
          className="w-full min-w-0 border-0 bg-transparent p-0 font-serif text-[28px] leading-[1.2] text-stone-900 placeholder-stone-400 outline-none focus:ring-0 sm:text-[32px] dark:text-stone-100 dark:placeholder-stone-500"
          maxLength={200}
          aria-label="Title"
        />

        <textarea
          ref={textareaRef}
          value={body}
          onChange={(event) => setBody(event.target.value)}
          onKeyDown={onKeyDown}
          onPaste={onPaste}
          placeholder="What happened today? Use #tag to organise, or /date to reference another date."
          rows={4}
          aria-label="Journal entry"
          className="reading-serif mt-4 min-h-[220px] w-full min-w-0 resize-none border-0 bg-transparent p-0 text-[17px] text-stone-800 placeholder-stone-400 outline-none focus:ring-0 sm:min-h-[320px] sm:text-[18px] dark:text-stone-200 dark:placeholder-stone-500"
        />

        {tags.length ? (
          <div className="mt-4 flex flex-wrap gap-1.5">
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
          <div className="mt-4 space-y-2">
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
          <div className="mt-4 rounded-xl border border-dashed border-[var(--accent-mint)] bg-[var(--accent-mint-soft)] p-3 text-center text-xs font-medium text-[var(--accent-mint-text)]">
            Drop files to attach
          </div>
        ) : null}

        {error ? (
          <p
            className="mt-4 rounded-lg bg-[var(--accent-coral-soft)] px-3 py-2 text-xs text-[var(--accent-coral-text)]"
            role="alert"
          >
            {error}
          </p>
        ) : null}
      </div>

      <div className="mt-4">
        <MarkdownToolbar
          onAction={applyFormat}
          disabled={createNote.isPending}
          trailing={<ComposerHints />}
        />
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-x-2 gap-y-1">
        <ComposerAids
          disabled={createNote.isPending}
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
          linkPickerOpen={linkPickerOpen}
          onOpenLinkPicker={openLinkPicker}
          disabled={createNote.isPending}
        />
      </div>

      <div className="mt-3 border-t border-quiet pt-3 sm:mt-4 sm:pt-4">
        <div
          className={cn(
            "grid w-full items-center gap-x-3 gap-y-2",
            recording
              ? "grid-cols-1"
              : "grid-cols-[minmax(0,1fr)_auto] sm:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)]",
          )}
        >
          <div
            className={cn(
              "min-w-0",
              recording ? "col-start-1 row-start-1 w-full justify-self-stretch" : "justify-self-start",
            )}
          >
            <AudioRecorder
              onRecorded={(file) => setRecordedFiles((current) => [...current, file])}
              disabled={createNote.isPending}
              label={recordedFiles.length ? "Record another" : "Record voice"}
              onRecordingChange={setRecording}
              trailing={recording ? postButton : undefined}
            />
          </div>
          {recording ? null : (
            <>
              <div className="col-start-2 row-start-1 justify-self-end sm:col-start-3">
                {postButton}
              </div>
              <div className="col-span-2 col-start-1 row-start-2 min-w-0 w-full justify-self-stretch sm:col-span-1 sm:col-start-2 sm:row-start-1 sm:justify-self-center">
                <ComposerStatus
                  autoProcessChecked={autoProcessEnabled}
                  onAutoProcessChange={setAutoProcess}
                  aiUnconfigured={aiUnconfigured}
                  disabled={createNote.isPending}
                  charCount={body.trim().length}
                />
              </div>
            </>
          )}
        </div>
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
