import {
  Database,
  FileText,
  HardDrive,
  Image,
  MessageSquare,
  Paperclip,
  Users,
} from "lucide-react";
import { useAdminStats } from "../../api/queries";
import { EmptyState, PageLoader } from "../../components/ui/Feedback";
import { errorMessage, humanFileSize } from "../../lib/utils";
import { JobCounter, StatCard } from "./AdminParts";

export function StatsSection() {
  const statsQuery = useAdminStats();
  const stats = statsQuery.data;

  return (
    <section className="space-y-3">
      <h2 className="text-xs font-semibold uppercase tracking-wide text-stone-400">
        Storage &amp; usage
      </h2>
      {statsQuery.isLoading ? (
        <PageLoader label="Loading statistics" />
      ) : statsQuery.isError ? (
        <EmptyState
          title="Could not load statistics"
          description={errorMessage(statsQuery.error)}
          action={
            <button
              type="button"
              className="btn-secondary"
              onClick={() => void statsQuery.refetch()}
            >
              Retry
            </button>
          }
        />
      ) : stats ? (
        <>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <StatCard
              icon={<Users className="h-3.5 w-3.5" />}
              label="Users"
              value={stats.users.toLocaleString()}
            />
            <StatCard
              icon={<FileText className="h-3.5 w-3.5" />}
              label="Notes"
              value={stats.notes.toLocaleString()}
            />
            <StatCard
              icon={<Paperclip className="h-3.5 w-3.5" />}
              label="Attachments"
              value={stats.attachments.toLocaleString()}
            />
            <StatCard
              icon={<MessageSquare className="h-3.5 w-3.5" />}
              label="Comments"
              value={stats.comments.toLocaleString()}
            />
            <StatCard
              icon={<Users className="h-3.5 w-3.5" />}
              label="Spaces"
              value={stats.spaces.toLocaleString()}
            />
            <StatCard
              icon={<Image className="h-3.5 w-3.5" />}
              label="Pending reviews"
              value={stats.pending_reviews.toLocaleString()}
            />
            <StatCard
              icon={<HardDrive className="h-3.5 w-3.5" />}
              label="Media storage"
              value={humanFileSize(stats.storage_bytes)}
            />
            <StatCard
              icon={<Database className="h-3.5 w-3.5" />}
              label="Database"
              value={
                stats.database_size_bytes === null
                  ? "—"
                  : humanFileSize(stats.database_size_bytes)
              }
              hint={stats.database_size_bytes === null ? "Unavailable" : null}
            />
          </div>
          <div className="card px-4 py-3">
            <p className="mb-2 text-xs font-medium uppercase tracking-wide text-stone-400">
              Jobs
            </p>
            <div className="grid gap-2 sm:grid-cols-3">
              <JobCounter
                label="Queued"
                value={stats.jobs_queued}
                className="text-stone-700 dark:text-stone-200"
              />
              <JobCounter
                label="Running"
                value={stats.jobs_running}
                className="text-amber-600 dark:text-amber-400"
              />
              <JobCounter
                label="Failed"
                value={stats.jobs_failed}
                className="text-red-600 dark:text-red-400"
              />
            </div>
          </div>
        </>
      ) : null}
    </section>
  );
}
