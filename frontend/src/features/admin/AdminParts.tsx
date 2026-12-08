import type { ReactNode } from "react";
import { CheckCircle2 } from "lucide-react";
import type { AdminAIDefaults, AdminUserOut, RegistrationInviteOut } from "../../api/types";
import { cn } from "../../lib/utils";
import { jsonModeLabel, providerLabel } from "../../lib/aiLabels";

export const CHIP_ACTIVE =
  "border border-teal-200 bg-teal-50 text-teal-700 dark:border-teal-900/60 dark:bg-teal-950/40 dark:text-teal-300";
export const CHIP_NEUTRAL =
  "border border-stone-200 bg-stone-50 text-stone-600 dark:border-stone-700 dark:bg-stone-800 dark:text-stone-300";
export const CHIP_WARNING =
  "border border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-300";
export const CHIP_DANGER =
  "border border-red-200 bg-red-50 text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300";

export function userLabel(user: AdminUserOut): string {
  return user.display_name || user.username || user.email;
}

export function InlineStatus({ children }: { children: ReactNode }) {
  return (
    <span
      role="status"
      className="inline-flex items-center gap-1 text-xs font-medium text-teal-700 dark:text-teal-400"
    >
      <CheckCircle2 className="h-3.5 w-3.5" /> {children}
    </span>
  );
}

export function StatCard({
  icon,
  label,
  value,
  hint,
}: {
  icon: ReactNode;
  label: string;
  value: string;
  hint?: string | null;
}) {
  return (
    <div className="card px-4 py-3">
      <div className="flex items-center gap-2 text-xs font-medium uppercase tracking-wide text-stone-400">
        {icon}
        {label}
      </div>
      <p className="mt-1.5 text-xl font-semibold text-stone-900 dark:text-stone-50">{value}</p>
      {hint ? <p className="mt-0.5 text-[11px] text-stone-400">{hint}</p> : null}
    </div>
  );
}

export function JobCounter({
  label,
  value,
  className,
}: {
  label: string;
  value: number;
  className?: string;
}) {
  return (
    <div className="flex items-center justify-between rounded-lg bg-stone-50 px-3 py-2 dark:bg-stone-900/60">
      <span className="text-xs text-stone-500 dark:text-stone-400">{label}</span>
      <span className={cn("text-sm font-semibold", className)}>{value}</span>
    </div>
  );
}

export function ProviderRow({ defaults }: { defaults: AdminAIDefaults }) {
  const jsonMode = defaults.json_mode;
  return (
    <dl className="grid gap-x-4 gap-y-1.5 text-sm sm:grid-cols-[8rem,1fr]">
      <dt className="text-stone-500 dark:text-stone-400">Provider</dt>
      <dd className="min-w-0 break-words text-stone-800 dark:text-stone-100">
        {defaults.provider ? providerLabel(defaults.provider) : "Not configured"}
      </dd>
      <dt className="text-stone-500 dark:text-stone-400">Base URL</dt>
      <dd className="min-w-0 break-all text-stone-800 dark:text-stone-100">
        {defaults.base_url || "Not configured"}
      </dd>
      <dt className="text-stone-500 dark:text-stone-400">Model</dt>
      <dd className="min-w-0 break-words text-stone-800 dark:text-stone-100">
        {defaults.model || "Not configured"}
      </dd>
      {jsonMode !== undefined ? (
        <>
          <dt className="text-stone-500 dark:text-stone-400">JSON mode</dt>
          <dd className="text-stone-800 dark:text-stone-100">
            {jsonModeLabel(jsonMode ?? "auto") || "auto"}
          </dd>
        </>
      ) : null}
      <dt className="text-stone-500 dark:text-stone-400">API key</dt>
      <dd className="font-mono text-xs text-stone-800 dark:text-stone-100">
        {defaults.api_key_masked || "No key configured"}
      </dd>
    </dl>
  );
}

export function inviteStatus(invite: RegistrationInviteOut): {
  label: string;
  className: string;
} {
  if (invite.revoked_at) return { label: "Revoked", className: CHIP_DANGER };
  if (invite.uses_count >= invite.max_uses)
    return { label: "Used up", className: CHIP_NEUTRAL };
  if (new Date(invite.expires_at).getTime() <= Date.now())
    return { label: "Expired", className: CHIP_WARNING };
  return { label: "Active", className: CHIP_ACTIVE };
}
