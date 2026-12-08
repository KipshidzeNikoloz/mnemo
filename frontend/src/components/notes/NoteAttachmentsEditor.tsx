import { useRef, useState, type DragEvent } from "react";
import { Mic, Paperclip, X } from "lucide-react";
import { useDeleteAttachment, useUploadAttachments } from "../../api/queries";
import type { AttachmentOut } from "../../api/types";
import { cn, errorMessage, humanFileSize } from "../../lib/utils";

interface NoteAttachmentsEditorProps {
  noteId: string;
  attachments: AttachmentOut[];
}

export function NoteAttachmentsEditor({ noteId, attachments }: NoteAttachmentsEditorProps) {
  const [dragOver, setDragOver] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const uploadAttachments = useUploadAttachments();
  const deleteAttachment = useDeleteAttachment();

  const uploadFiles = (incoming: File[]) => {
    if (!incoming.length) return;
    setError(null);
    uploadAttachments.mutate(
      { noteId, files: incoming },
      { onError: (err) => setError(errorMessage(err)) },
    );
  };

  const removeAttachment = (attachment: AttachmentOut) => {
    setError(null);
    deleteAttachment.mutate(attachment.id, {
      onError: (err) => setError(errorMessage(err)),
    });
  };

  return (
    <div>
      {attachments.length ? (
        <div className="mb-2 flex flex-wrap gap-1.5">
          {attachments.map((attachment) => (
            <div
              key={attachment.id}
              className="flex min-w-0 max-w-full items-center gap-2 rounded-xl border border-stone-200 bg-white px-2 py-1.5 dark:border-stone-700 dark:bg-stone-900"
            >
              {attachment.kind === "image" && attachment.thumb_url ? (
                <img
                  src={attachment.thumb_url}
                  alt=""
                  className="h-8 w-8 rounded-lg object-cover"
                />
              ) : attachment.kind === "audio" ? (
                <Mic className="h-4 w-4 shrink-0 text-stone-400" />
              ) : (
                <Paperclip className="h-4 w-4 shrink-0 text-stone-400" />
              )}
              <div className="min-w-0">
                <p className="min-w-0 max-w-[10rem] truncate text-xs font-medium text-stone-700 sm:max-w-[12rem] dark:text-stone-200">
                  {attachment.original_filename}
                </p>
                <p className="text-[10px] text-stone-400">
                  {attachment.kind} · {humanFileSize(attachment.size_bytes)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => removeAttachment(attachment)}
                disabled={deleteAttachment.isPending}
                className="shrink-0 rounded-full p-1 text-stone-400 hover:bg-stone-100 hover:text-red-600 disabled:opacity-40 dark:hover:bg-stone-800"
                aria-label={`Remove ${attachment.original_filename}`}
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          ))}
        </div>
      ) : null}
      <div
        onDragOver={(event: DragEvent<HTMLDivElement>) => {
          event.preventDefault();
          setDragOver(true);
        }}
        onDragLeave={() => setDragOver(false)}
        onDrop={(event: DragEvent<HTMLDivElement>) => {
          event.preventDefault();
          setDragOver(false);
          uploadFiles(Array.from(event.dataTransfer.files));
        }}
        className={cn(
          "flex flex-wrap items-center justify-center gap-1.5 rounded-xl border-2 border-dashed px-3 py-2 text-[11px] transition",
          dragOver
            ? "border-teal-400 bg-teal-50/50 text-teal-700 dark:bg-teal-900/20 dark:text-teal-300"
            : "border-stone-200 text-stone-400 dark:border-stone-700",
        )}
      >
        <span>{dragOver ? "Drop to upload" : "Drop media here, or"}</span>
        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          disabled={uploadAttachments.isPending}
          className="btn-ghost rounded-full px-2 py-1 text-[11px] font-medium text-teal-700 disabled:opacity-40 dark:text-teal-300"
        >
          <Paperclip className="h-3.5 w-3.5" />
          {uploadAttachments.isPending ? "Uploading…" : "Attach media"}
        </button>
        <input
          ref={fileInputRef}
          type="file"
          multiple
          accept="image/*,audio/*,video/*,.pdf,.doc,.docx,.txt,.md"
          className="hidden"
          onChange={(event) => {
            uploadFiles(Array.from(event.target.files ?? []));
            event.target.value = "";
          }}
        />
      </div>
      {error ? (
        <p className="mt-1 text-[11px] text-red-600 dark:text-red-400">{error}</p>
      ) : null}
    </div>
  );
}
