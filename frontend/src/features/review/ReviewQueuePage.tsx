import { Inbox, Sparkles } from "lucide-react";
import { useReviews } from "../../api/queries";
import { EmptyState, PageLoader } from "../../components/ui/Feedback";
import { NoteCard } from "../../components/notes/NoteCard";
import { useSpace } from "../../context/SpaceContext";

export function ReviewQueuePage() {
  const { selectedSpaceId, selectedSpace } = useSpace();
  const { data, isLoading, isError, refetch } = useReviews(selectedSpaceId);
  const items = data?.items ?? [];
  const viewerOnly = selectedSpace?.role === "viewer";

  return (
    <div className="space-y-4">
      <div>
        <h1 className="font-serif text-2xl font-semibold text-stone-900 dark:text-stone-50">
          Review Queue
        </h1>
        <p className="text-sm text-stone-500 dark:text-stone-400">
          AI suggestions waiting for your approval
          {selectedSpace ? ` in ${selectedSpace.name}` : ""}.
        </p>
      </div>

      <div className="card flex items-center gap-3 p-3">
        <span className="rounded-xl bg-violet-50 p-2 text-violet-700 dark:bg-violet-900/40 dark:text-violet-300">
          <Sparkles className="h-5 w-5" />
        </span>
        <div>
          <p className="text-sm font-semibold text-stone-800 dark:text-stone-100">
            {items.length} note{items.length === 1 ? "" : "s"} awaiting review
          </p>
          <p className="text-xs text-stone-400">
            Accept what sounds like you, dismiss the rest.
          </p>
        </div>
      </div>

      {isLoading ? <PageLoader label="Loading queue" /> : null}
      {isError ? (
        <EmptyState
          icon={<Inbox className="h-8 w-8" />}
          title="Could not load the review queue"
          description="The API did not respond. Try again in a moment."
          action={
            <button type="button" className="btn-secondary" onClick={() => void refetch()}>
              Retry
            </button>
          }
        />
      ) : null}
      {!isLoading && !isError && !items.length ? (
        selectedSpace ? (
          <EmptyState
            icon={<Inbox className="h-9 w-9" />}
            title={`Nothing to review in ${selectedSpace.name}`}
            description={
              viewerOnly
                ? "You have view-only access to this space, so suggestions stay with its editors."
                : "New AI suggestions in this space will appear here."
            }
          />
        ) : (
          <EmptyState
            icon={<Inbox className="h-9 w-9" />}
            title="All clear"
            description="AI suggestions will appear here after new notes are processed."
          />
        )
      ) : null}
      <div className="space-y-3">
        {items.map((note) => (
          <NoteCard key={note.id} note={note} />
        ))}
      </div>
    </div>
  );
}
