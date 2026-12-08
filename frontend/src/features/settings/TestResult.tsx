import { Check } from "lucide-react";
import type { AITestResponse } from "../../api/types";
import { DISPLAY_LABELS } from "./aiPresets";
import { cn } from "../../lib/utils";

function sanitizeDiagnostic(detail: string | null): string | null {
  if (!detail) return null;
  const raw = detail.split(/\r?\n/)[0]?.trim() ?? "";
  if (!raw) return null;
  if (/^[\[{<]/.test(raw) || /<\w+[^>]*>/.test(raw)) {
    return "The provider returned an unexpected response.";
  }
  let cleaned = raw.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
  if (!cleaned) return null;
  for (const { value, label } of DISPLAY_LABELS) {
    cleaned = cleaned.split(value).join(label);
  }
  return cleaned.length > 180 ? `${cleaned.slice(0, 177)}…` : cleaned;
}

export function TestResult({ result }: { result: AITestResponse | null }) {
  if (!result) return null;
  const detail = sanitizeDiagnostic(result.detail);
  const status =
    result.status === null ? null : result.status > 0 ? `HTTP ${result.status}` : "No response";
  return (
    <div className="flex min-w-0 flex-col gap-0.5">
      <span
        className={cn(
          "chip inline-flex max-w-full items-center gap-1 border text-[11px]",
          result.ok
            ? "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-300"
            : "border-red-200 bg-red-50 text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300",
        )}
        title={detail ?? undefined}
      >
        {result.ok ? <Check className="h-3 w-3" /> : null}
        <span className="truncate">
          {result.ok ? "Connected" : "Failed"}
          {status ? ` · ${status}` : ""}
          {result.latency_ms !== null ? ` · ${result.latency_ms}ms` : ""}
          {result.models.length ? ` · ${result.models.length} models` : ""}
        </span>
      </span>
      {!result.ok && detail ? (
        <span className="max-w-md text-[11px] text-red-600 dark:text-red-400">{detail}</span>
      ) : null}
    </div>
  );
}
