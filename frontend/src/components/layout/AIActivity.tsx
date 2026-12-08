import { Link } from "react-router-dom";
import { AlertTriangle, Sparkles } from "lucide-react";
import { useJobs } from "../../api/queries";
import { cn } from "../../lib/utils";

export function AIActivity({ compact }: { compact?: boolean }) {
  const { data: jobs = [] } = useJobs();
  const active = jobs.filter((job) => job.status === "running" || job.status === "queued").length;
  const failed = jobs.filter((job) => job.status === "failed").length;
  const hasIssue = failed > 0;

  return (
    <Link
      to="/jobs"
      className={cn(
        "flex items-center gap-1.5 rounded-full border px-2 py-1 text-[11px] font-medium transition",
        hasIssue
          ? "border-red-200 bg-red-50 text-red-700 hover:bg-red-100 dark:border-red-900/60 dark:bg-red-950/30 dark:text-red-300"
          : active
            ? "border-amber-200 bg-amber-50 text-amber-700 hover:bg-amber-100 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-300"
            : "border-stone-200 bg-stone-50 text-stone-500 hover:bg-stone-100 dark:border-stone-700 dark:bg-stone-800 dark:text-stone-400",
      )}
      title={
        hasIssue
          ? `${failed} AI job${failed === 1 ? "" : "s"} failed — open to retry`
          : active
            ? "AI is working on your notes"
            : "AI is idle"
      }
    >
      {hasIssue ? (
        <AlertTriangle className="h-3.5 w-3.5" />
      ) : (
        <Sparkles className={cn("h-3.5 w-3.5", active ? "animate-pulse" : "")} />
      )}
      {compact
        ? null
        : hasIssue
          ? `${failed} failed`
          : active
            ? `${active} working`
            : "AI idle"}
    </Link>
  );
}
