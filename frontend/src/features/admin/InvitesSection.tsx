import { useState } from "react";
import { Check, Copy, Loader2, Trash2, UserPlus } from "lucide-react";
import {
  useAdminInvites,
  useCreateAdminInvite,
  useRevokeAdminInvite,
} from "../../api/queries";
import type { RegistrationInviteCreatedOut, RegistrationInviteOut } from "../../api/types";
import { ConfirmModal } from "../../components/ui/ConfirmModal";
import { ErrorBanner } from "../../components/ui/Feedback";
import { useCopyToClipboard } from "../../hooks/useCopyToClipboard";
import { useTransientNotice } from "../../hooks/useTransientNotice";
import { cn, errorMessage, formatDateTime } from "../../lib/utils";
import { InlineStatus, inviteStatus } from "./AdminParts";

export function InvitesSection() {
  const invitesQuery = useAdminInvites();
  const createInvite = useCreateAdminInvite();
  const revokeInvite = useRevokeAdminInvite();
  const { notice, showNotice, clearNotice } = useTransientNotice(4000);
  const { copied, copy } = useCopyToClipboard();

  const [maxUses, setMaxUses] = useState("1");
  const [expiresInDays, setExpiresInDays] = useState("7");
  const [createdInvite, setCreatedInvite] = useState<RegistrationInviteCreatedOut | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pendingRevoke, setPendingRevoke] = useState<RegistrationInviteOut | null>(null);

  const busy = createInvite.isPending || revokeInvite.isPending;

  const copyInviteLink = async (link: string) => {
    const ok = await copy(link);
    if (!ok) setError("Could not copy the link. Select it and copy it manually.");
  };

  const create = () => {
    const uses = Number(maxUses);
    const days = Number(expiresInDays);
    if (!Number.isInteger(uses) || uses < 1 || uses > 100) {
      setError("Max uses must be a whole number between 1 and 100.");
      return;
    }
    if (!Number.isInteger(days) || days < 1 || days > 90) {
      setError("Expiry must be a whole number of days between 1 and 90.");
      return;
    }
    setError(null);
    clearNotice();
    createInvite.mutate(
      { max_uses: uses, expires_in_days: days },
      {
        onSuccess: (invite) => {
          setCreatedInvite(invite);
          showNotice("Invite created. Copy the link now — it is only shown once.");
        },
        onError: (err) => setError(errorMessage(err)),
      },
    );
  };

  const revoke = () => {
    const invite = pendingRevoke;
    if (!invite || revokeInvite.isPending) return;
    setError(null);
    clearNotice();
    revokeInvite.mutate(invite.id, {
      onSuccess: () => {
        showNotice("Invite revoked.");
        setCreatedInvite((current) => (current?.id === invite.id ? null : current));
        setPendingRevoke(null);
      },
      onError: (err) => setError(errorMessage(err)),
    });
  };

  return (
    <section className="card space-y-3 px-4 py-4">
      <div className="flex items-center gap-2">
        <UserPlus className="h-4 w-4 text-stone-400" />
        <h2 className="text-sm font-semibold text-stone-800 dark:text-stone-100">
          Registration invites
        </h2>
      </div>
      <p className="text-sm text-stone-500 dark:text-stone-400">
        Create single-use or multi-use invite links. Sharing a link lets someone register even
        when open registration is off.
      </p>

      {error ? <ErrorBanner message={error} /> : null}
      {notice ? <InlineStatus>{notice}</InlineStatus> : null}

      <div className="grid gap-2 sm:grid-cols-[8rem,9rem,auto] sm:items-end">
        <label className="block">
          <span className="label">Max uses</span>
          <input
            type="number"
            min={1}
            max={100}
            value={maxUses}
            onChange={(event) => setMaxUses(event.target.value)}
            className="input"
            disabled={createInvite.isPending}
          />
        </label>
        <label className="block">
          <span className="label">Expires in (days)</span>
          <input
            type="number"
            min={1}
            max={90}
            value={expiresInDays}
            onChange={(event) => setExpiresInDays(event.target.value)}
            className="input"
            disabled={createInvite.isPending}
          />
        </label>
        <button
          type="button"
          className="btn-primary w-fit"
          onClick={create}
          disabled={createInvite.isPending}
        >
          {createInvite.isPending ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <UserPlus className="h-4 w-4" />
          )}
          {createInvite.isPending ? "Creating…" : "Create invite"}
        </button>
      </div>

      {createdInvite ? (
        <div className="rounded-xl border border-teal-200 bg-teal-50 px-3 py-3 dark:border-teal-900/60 dark:bg-teal-950/40">
          <p className="text-sm font-medium text-teal-900 dark:text-teal-200">
            New invite link
          </p>
          <p className="mt-0.5 text-xs text-teal-800/80 dark:text-teal-300/80">
            Up to {createdInvite.max_uses} use{createdInvite.max_uses === 1 ? "" : "s"} · expires{" "}
            {formatDateTime(createdInvite.expires_at)}
          </p>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <code className="min-w-0 flex-1 break-all rounded-lg bg-white/70 px-2 py-1.5 font-mono text-xs text-stone-700 dark:bg-stone-900/70 dark:text-stone-200">
              {createdInvite.link || createdInvite.invite_url}
            </code>
            <button
              type="button"
              className="btn-secondary btn-xs"
              onClick={() =>
                void copyInviteLink(createdInvite.link || createdInvite.invite_url)
              }
            >
              {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
              {copied ? "Copied" : "Copy link"}
            </button>
            <button
              type="button"
              className="btn-ghost btn-xs"
              onClick={() => setCreatedInvite(null)}
            >
              Dismiss
            </button>
          </div>
        </div>
      ) : null}

      {invitesQuery.isLoading ? (
        <div className="flex items-center gap-2 text-sm text-stone-500 dark:text-stone-400">
          <Loader2 className="h-4 w-4 animate-spin" /> Loading invites…
        </div>
      ) : invitesQuery.isError ? (
        <div className="space-y-2">
          <ErrorBanner message={errorMessage(invitesQuery.error)} />
          <button
            type="button"
            className="btn-secondary"
            onClick={() => void invitesQuery.refetch()}
          >
            Retry
          </button>
        </div>
      ) : invitesQuery.data && invitesQuery.data.length > 0 ? (
        <div className="overflow-x-auto rounded-xl border border-stone-200/80 dark:border-stone-800">
          <table className="w-full min-w-[38rem] text-left text-sm">
            <thead className="bg-stone-50 text-[11px] uppercase tracking-wide text-stone-400 dark:bg-stone-900/60">
              <tr>
                <th className="px-3 py-2 font-medium">Created</th>
                <th className="px-3 py-2 font-medium">Uses</th>
                <th className="px-3 py-2 font-medium">Expires</th>
                <th className="px-3 py-2 font-medium">Status</th>
                <th className="px-3 py-2 text-right font-medium">Actions</th>
              </tr>
            </thead>
            <tbody>
              {invitesQuery.data.map((invite) => {
                const status = inviteStatus(invite);
                const revoking =
                  revokeInvite.isPending && revokeInvite.variables === invite.id;
                return (
                  <tr
                    key={invite.id}
                    className="border-t border-stone-100 align-middle dark:border-stone-800"
                  >
                    <td className="px-3 py-2 text-stone-600 dark:text-stone-300">
                      {formatDateTime(invite.created_at)}
                    </td>
                    <td className="px-3 py-2 text-stone-800 dark:text-stone-100">
                      {invite.uses_count} / {invite.max_uses}
                    </td>
                    <td className="px-3 py-2 text-stone-600 dark:text-stone-300">
                      {formatDateTime(invite.expires_at)}
                    </td>
                    <td className="px-3 py-2">
                      <span className={cn("chip text-[11px]", status.className)}>
                        {status.label}
                      </span>
                    </td>
                    <td className="px-3 py-2 text-right">
                      {invite.revoked_at ? (
                        <span className="text-xs text-stone-400">—</span>
                      ) : (
                        <button
                          type="button"
                          className="btn-secondary btn-xs text-red-600 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-950/40"
                          onClick={() => setPendingRevoke(invite)}
                          disabled={busy}
                        >
                          {revoking ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <Trash2 className="h-3.5 w-3.5" />
                          )}
                          {revoking ? "Revoking…" : "Revoke"}
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="text-sm text-stone-500 dark:text-stone-400">No invites yet.</p>
      )}

      <ConfirmModal
        open={pendingRevoke !== null}
        title="Revoke invite"
        destructive
        busy={revokeInvite.isPending}
        confirmLabel="Revoke invite"
        onCancel={() => setPendingRevoke(null)}
        onConfirm={revoke}
      >
        <p className="text-sm text-stone-600 dark:text-stone-300">
          Revoke this invite? It can no longer be used to register.
        </p>
      </ConfirmModal>
    </section>
  );
}
