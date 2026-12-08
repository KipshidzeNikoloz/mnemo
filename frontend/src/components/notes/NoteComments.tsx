import { useState } from "react";
import { Pencil, Send, Trash2 } from "lucide-react";
import {
  useComments,
  useCreateComment,
  useDeleteComment,
  useMe,
  useUpdateComment,
} from "../../api/queries";
import type { CommentOut } from "../../api/types";
import { cn, errorMessage } from "../../lib/utils";
import { Spinner } from "../ui/Feedback";

export function NoteComments({ noteId }: { noteId: string }) {
  const { data: comments = [], isLoading } = useComments(noteId);
  const { data: me } = useMe();
  const createComment = useCreateComment(noteId);
  const updateComment = useUpdateComment(noteId);
  const deleteComment = useDeleteComment(noteId);
  const [draft, setDraft] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const flash = (message: string) => {
    setNotice(message);
    window.setTimeout(() => setNotice(null), 2500);
  };

  const submit = () => {
    const body = draft.trim();
    if (!body || createComment.isPending) return;
    setError(null);
    createComment.mutate(body, {
      onSuccess: () => {
        setDraft("");
        flash("Comment posted");
      },
      onError: (err) => setError(errorMessage(err)),
    });
  };

  const saveEdit = (comment: CommentOut) => {
    const body = editDraft.trim();
    if (!body || updateComment.isPending) return;
    setError(null);
    updateComment.mutate(
      { id: comment.id, body },
      {
        onSuccess: () => {
          setEditingId(null);
          flash("Comment updated");
        },
        onError: (err) => setError(errorMessage(err)),
      },
    );
  };

  const remove = (comment: CommentOut) => {
    if (deleteComment.isPending) return;
    if (!window.confirm("Delete this comment?")) return;
    setError(null);
    deleteComment.mutate(comment.id, {
      onSuccess: () => flash("Comment deleted"),
      onError: (err) => setError(errorMessage(err)),
    });
  };

  return (
    <div>
      <div className="space-y-2">
        {isLoading ? (
          <div className="flex justify-center py-2">
            <Spinner className="h-4 w-4" />
          </div>
        ) : null}
        {!isLoading && !comments.length ? (
          <p className="text-xs text-stone-400">No comments yet.</p>
        ) : null}
        {comments.map((comment) => (
          <div key={comment.id} className="flex gap-2">
            <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-stone-200 text-[10px] font-semibold text-stone-600 dark:bg-stone-700 dark:text-stone-300">
              {comment.author.display_name.slice(0, 1).toUpperCase()}
            </span>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-baseline gap-x-2">
                <span className="text-xs font-medium text-stone-700 dark:text-stone-200">
                  {comment.author.display_name}
                </span>
                <span className="text-[10px] text-stone-400">
                  {new Date(comment.created_at).toLocaleString()}
                </span>
              </div>
              {editingId === comment.id ? (
                <div className="mt-1 flex gap-1.5">
                  <input
                    value={editDraft}
                    onChange={(event) => setEditDraft(event.target.value)}
                    className="input py-1 text-xs"
                    autoFocus
                  />
                  <button
                    type="button"
                    className="btn-primary px-2 py-1"
                    onClick={() => saveEdit(comment)}
                    disabled={updateComment.isPending}
                    aria-label="Save comment"
                  >
                    Save
                  </button>
                  <button
                    type="button"
                    className="btn-ghost px-2 py-1 text-xs"
                    onClick={() => setEditingId(null)}
                    disabled={updateComment.isPending}
                  >
                    Cancel
                  </button>
                </div>
              ) : (
                <p className="whitespace-pre-wrap text-[13px] text-stone-600 dark:text-stone-300">
                  {comment.body}
                </p>
              )}
              {me?.id === comment.author.id && editingId !== comment.id ? (
                <div className="mt-0.5 flex gap-1 text-stone-400">
                  <button
                    type="button"
                    className="rounded p-0.5 hover:text-stone-700 disabled:cursor-not-allowed disabled:opacity-50 dark:hover:text-stone-200"
                    onClick={() => {
                      setEditingId(comment.id);
                      setEditDraft(comment.body);
                    }}
                    disabled={deleteComment.isPending}
                    aria-label="Edit comment"
                  >
                    <Pencil className="h-3 w-3" />
                  </button>
                  <button
                    type="button"
                    className="rounded p-0.5 hover:text-red-600 disabled:cursor-not-allowed disabled:opacity-50"
                    onClick={() => remove(comment)}
                    disabled={deleteComment.isPending}
                    aria-label="Delete comment"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </div>
              ) : null}
            </div>
          </div>
        ))}
      </div>
      {error ? (
        <p role="alert" className="mt-1 text-[11px] text-red-600 dark:text-red-400">
          {error}
        </p>
      ) : null}
      {notice ? (
        <p
          role="status"
          aria-live="polite"
          className="mt-1 text-[11px] font-medium text-teal-700 dark:text-teal-400"
        >
          {notice}
        </p>
      ) : null}
      <div className="mt-2 flex gap-1.5">
        <input
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.shiftKey) {
              event.preventDefault();
              submit();
            }
          }}
          placeholder="Write a comment…"
          className="input py-1.5 text-xs"
        />
        <button
          type="button"
          onClick={submit}
          disabled={!draft.trim() || createComment.isPending}
          className={cn("btn-primary px-2.5 py-1.5")}
          aria-label="Post comment"
        >
          <Send className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
}
