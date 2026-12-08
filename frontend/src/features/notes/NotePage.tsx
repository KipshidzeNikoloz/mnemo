import { ArrowLeft, FileQuestion } from "lucide-react";
import { Link, useParams } from "react-router-dom";
import { ApiError } from "../../api/client";
import { useNote } from "../../api/queries";
import { NoteCard } from "../../components/notes/NoteCard";
import { EmptyState, PageLoader } from "../../components/ui/Feedback";

export function NotePage() {
  const { noteId } = useParams<{ noteId: string }>();
  const note = useNote(noteId ?? null);
  const notFound = note.error instanceof ApiError && note.error.status === 404;
  const invalidId = note.error instanceof ApiError && note.error.status === 422;

  return (
    <div className="space-y-4">
      <h1 className="font-serif text-2xl font-semibold text-stone-900 dark:text-stone-50">Note</h1>
      <Link
        to="/"
        className="inline-flex items-center gap-1.5 text-sm font-medium text-stone-500 transition hover:text-teal-700 dark:text-stone-400 dark:hover:text-teal-300"
      >
        <ArrowLeft className="h-4 w-4" />
        Back to feed
      </Link>

      {note.isLoading ? <PageLoader label="Loading note" /> : null}

      {note.isError ? (
        <EmptyState
          icon={<FileQuestion className="h-8 w-8" />}
          title={
            invalidId
              ? "Invalid note ID"
              : notFound
                ? "Note not found"
                : "Could not load this note"
          }
          description={
            invalidId
              ? "This note link is malformed. Check the address, or head back to the feed."
              : notFound
                ? "It may have been deleted, or you no longer have access to it."
                : "Check that the API is running, then try again."
          }
          action={
            notFound || invalidId ? (
              <Link to="/" className="btn-secondary">
                Back to feed
              </Link>
            ) : (
              <button type="button" className="btn-secondary" onClick={() => void note.refetch()}>
                Retry
              </button>
            )
          }
        />
      ) : null}

      {!note.isLoading && !note.isError && !note.data ? (
        <EmptyState
          icon={<FileQuestion className="h-8 w-8" />}
          title="Note not found"
          description="This note is not available."
          action={
            <Link to="/" className="btn-secondary">
              Back to feed
            </Link>
          }
        />
      ) : null}

      {note.data ? <NoteCard note={note.data} /> : null}
    </div>
  );
}
