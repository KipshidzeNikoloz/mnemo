import { useState } from "react";
import { AlertCircle, Check, Loader2, RotateCw, Sparkles } from "lucide-react";
import { useRetryJob } from "../../api/queries";
import type { ActiveJobOut } from "../../api/types";
import { cn, errorMessage } from "../../lib/utils";

const STAGE_LABEL: Record<ActiveJobOut["stage"], string> = {
  transcribe: "Transcribing",
  enrich: "AI review",
};

export function JobPill({ job }: { job: ActiveJobOut }) {
  const retryJob = useRetryJob();
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const failed = job.status === "failed";
  const running = job.status === "running";

  const retry = () => {
    if (retryJob.isPending) return;
    setError(null);
    setNotice(null);
    retryJob.mutate(job.id, {
      onSuccess: () => {
        setNotice("Retry queued");
        window.setTimeout(() => setNotice(null), 2500);
      },
      onError: (err) => setError(errorMessage(err)),
    });
  };

  return (
    <span
      className={cn(
        "chip inline-flex items-center gap-1 border",
        failed
          ? "border-red-200 bg-red-50 text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300"
          : job.status === "completed"
            ? "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-300"
            : "border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-300",
      )}
      title={failed ? "AI job failed" : `${STAGE_LABEL[job.stage]} · ${job.status}`}
    >
      {failed ? (
        <AlertCircle className="h-3 w-3" />
      ) : running ? (
        <Loader2 className="h-3 w-3 animate-spin" />
      ) : job.status === "completed" ? (
        <Check className="h-3 w-3" />
      ) : (
        <Sparkles className="h-3 w-3" />
      )}
      {failed ? "AI failed" : running ? STAGE_LABEL[job.stage] : job.status === "queued" ? "Queued" : "AI done"}
      {failed ? (
        <button
          type="button"
          className="ml-0.5 inline-flex items-center gap-0.5 rounded-full px-1 hover:bg-red-100 disabled:cursor-not-allowed disabled:opacity-60 dark:hover:bg-red-900/40"
          onClick={retry}
          disabled={retryJob.isPending}
        >
          <RotateCw className={cn("h-3 w-3", retryJob.isPending && "animate-spin")} />
          {retryJob.isPending ? "Retrying" : "Retry"}
        </button>
      ) : null}
      {error ? (
        <span role="alert" className="text-[10px] font-medium">
          {error}
        </span>
      ) : null}
      {notice ? (
        <span role="status" aria-live="polite" className="text-[10px] font-medium">
          {notice}
        </span>
      ) : null}
    </span>
  );
}
