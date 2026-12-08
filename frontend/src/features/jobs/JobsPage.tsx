import { useState } from "react";
import { Link } from "react-router-dom";
import { AlertTriangle, CheckCircle2, Clock, Loader2, RotateCw } from "lucide-react";
import { useJobs, useRetryJob } from "../../api/queries";
import type { JobOut } from "../../api/types";
import { EmptyState, ErrorBanner, PageLoader } from "../../components/ui/Feedback";
import { cn, errorMessage, relativeTime } from "../../lib/utils";

function StatusIcon({ job }: { job: JobOut }) {
  if (job.status === "failed") return <AlertTriangle className="h-4 w-4 text-red-500" />;
  if (job.status === "completed") return <CheckCircle2 className="h-4 w-4 text-emerald-500" />;
  if (job.status === "running")
    return <Loader2 className="h-4 w-4 animate-spin text-amber-500" />;
  return <Clock className="h-4 w-4 text-stone-400" />;
}

export function JobsPage() {
  const { data: jobs = [], isLoading, isError, refetch } = useJobs();
  const retryJob = useRetryJob();
  const [retryError, setRetryError] = useState<string | null>(null);
  const [retryNotice, setRetryNotice] = useState<string | null>(null);
  const active = jobs.filter((job) => job.status === "running" || job.status === "queued");
  const failed = jobs.filter((job) => job.status === "failed");
  const done = jobs.filter((job) => job.status === "completed");

  const retry = (jobId: string) => {
    if (retryJob.isPending) return;
    setRetryError(null);
    setRetryNotice(null);
    retryJob.mutate(jobId, {
      onSuccess: () => {
        setRetryNotice("Retry queued.");
        window.setTimeout(() => setRetryNotice(null), 2500);
      },
      onError: (err) => setRetryError(errorMessage(err)),
    });
  };

  return (
    <div className="space-y-4">
      <div>
        <h1 className="font-serif text-2xl font-semibold text-stone-900 dark:text-stone-50">
          AI Activity
        </h1>
        <p className="text-sm text-stone-500 dark:text-stone-400">
          Transcription and enrichment jobs, with retry for failures.
        </p>
      </div>

      <ErrorBanner message={retryError} />
      {retryNotice ? (
        <p
          role="status"
          aria-live="polite"
          className="text-xs font-medium text-teal-700 dark:text-teal-400"
        >
          {retryNotice}
        </p>
      ) : null}

      {isLoading ? <PageLoader label="Loading jobs" /> : null}
      {isError ? (
        <EmptyState
          title="Could not load jobs"
          description="The API did not respond."
          action={
            <button type="button" className="btn-secondary" onClick={() => void refetch()}>
              Retry
            </button>
          }
        />
      ) : null}

      {!isLoading && !isError ? (
        <>
          <JobSection title="In progress" jobs={active} empty="No jobs are running." />
          <JobSection
            title="Failed"
            jobs={failed}
            empty="No failed jobs. Nice."
            onRetry={retry}
            retryPending={retryJob.isPending}
            retryingId={retryJob.isPending ? retryJob.variables : undefined}
          />
          <JobSection title="Completed" jobs={done.slice(0, 20)} empty="No completed jobs yet." />
        </>
      ) : null}
    </div>
  );
}

function JobSection({
  title,
  jobs,
  empty,
  onRetry,
  retryPending,
  retryingId,
}: {
  title: string;
  jobs: JobOut[];
  empty: string;
  onRetry?: (jobId: string) => void;
  retryPending?: boolean;
  retryingId?: string;
}) {
  return (
    <section className="card overflow-hidden">
      <h2 className="border-b border-stone-100 px-4 py-2.5 text-xs font-semibold uppercase tracking-wide text-stone-400 dark:border-stone-800">
        {title} · {jobs.length}
      </h2>
      {jobs.length ? (
        <ul className="divide-y divide-stone-100 dark:divide-stone-800">
          {jobs.map((job) => (
            <li key={job.id} className="flex flex-wrap items-center gap-3 px-4 py-2.5">
              <StatusIcon job={job} />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                  <span className="text-sm font-medium capitalize text-stone-800 dark:text-stone-100">
                    {job.stage}
                  </span>
                  <span
                    className={cn(
                      "chip text-[11px]",
                      job.status === "failed"
                        ? "bg-red-50 text-red-700 dark:bg-red-950/40 dark:text-red-300"
                        : job.status === "completed"
                          ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300"
                          : "bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300",
                    )}
                  >
                    {job.status}
                  </span>
                  <span className="text-[11px] text-stone-400">
                    attempt {job.attempts} · {relativeTime(job.created_at)}
                  </span>
                </div>
                <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[11px] text-stone-400">
                  <Link to={`/notes/${job.note_id}`} className="hover:text-teal-700 dark:hover:text-teal-400">
                    Open note
                  </Link>
                  {job.provider_used ? <span>{job.provider_used}</span> : null}
                  {job.model_used ? <span className="truncate">{job.model_used}</span> : null}
                </div>
                {job.error_message ? (
                  <p className="mt-1 rounded-lg bg-red-50 px-2 py-1 text-[11px] text-red-700 dark:bg-red-950/30 dark:text-red-300">
                    {job.error_message}
                  </p>
                ) : null}
              </div>
              {onRetry && job.status === "failed" ? (
                <button
                  type="button"
                  className="btn-secondary px-2.5 py-1 text-xs"
                  onClick={() => onRetry(job.id)}
                  disabled={retryPending}
                >
                  <RotateCw
                    className={cn("h-3.5 w-3.5", retryingId === job.id && "animate-spin")}
                  />{" "}
                  {retryingId === job.id ? "Retrying…" : "Retry"}
                </button>
              ) : null}
            </li>
          ))}
        </ul>
      ) : (
        <p className="px-4 py-4 text-xs text-stone-400">{empty}</p>
      )}
    </section>
  );
}
