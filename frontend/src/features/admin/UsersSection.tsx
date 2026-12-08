import { useState } from "react";
import {
  Check,
  Copy,
  KeyRound,
  Loader2,
  ShieldCheck,
  Trash2,
  Users,
} from "lucide-react";
import {
  useAdminUsers,
  useCreateUserResetToken,
  useDeleteAdminUser,
  useMe,
  useUpdateAdminUser,
} from "../../api/queries";
import type { AdminUserOut } from "../../api/types";
import { ConfirmModal } from "../../components/ui/ConfirmModal";
import { ErrorBanner } from "../../components/ui/Feedback";
import { useCopyToClipboard } from "../../hooks/useCopyToClipboard";
import { useTransientNotice } from "../../hooks/useTransientNotice";
import { cn, errorMessage, formatDateTime } from "../../lib/utils";
import {
  CHIP_ACTIVE,
  CHIP_DANGER,
  CHIP_NEUTRAL,
  CHIP_WARNING,
  InlineStatus,
  userLabel,
} from "./AdminParts";

interface ResetLink {
  id: string;
  email: string;
  link: string;
  expiresAt: string;
}

export function UsersSection() {
  const usersQuery = useAdminUsers();
  const me = useMe();
  const updateUser = useUpdateAdminUser();
  const deleteUser = useDeleteAdminUser();
  const resetToken = useCreateUserResetToken();
  const { notice, showNotice, clearNotice } = useTransientNotice(4000);
  const { copied, copy } = useCopyToClipboard();

  const [error, setError] = useState<string | null>(null);
  const [resetLink, setResetLink] = useState<ResetLink | null>(null);
  const [pendingDelete, setPendingDelete] = useState<AdminUserOut | null>(null);

  const anyPending = updateUser.isPending || deleteUser.isPending || resetToken.isPending;

  const copyResetLink = async (link: string) => {
    const ok = await copy(link);
    if (!ok) setError("Could not copy the link. Select it and copy it manually.");
  };

  const changeRole = (user: AdminUserOut, isAdmin: boolean) => {
    setError(null);
    clearNotice();
    updateUser.mutate(
      { id: user.id, input: { is_admin: isAdmin } },
      {
        onSuccess: () =>
          showNotice(
            isAdmin
              ? `${userLabel(user)} is now an administrator.`
              : `${userLabel(user)} is no longer an administrator.`,
          ),
        onError: (err) => setError(errorMessage(err)),
      },
    );
  };

  const toggleActive = (user: AdminUserOut) => {
    const nextActive = !user.is_active;
    setError(null);
    clearNotice();
    updateUser.mutate(
      { id: user.id, input: { is_active: nextActive } },
      {
        onSuccess: () =>
          showNotice(
            nextActive
              ? `${userLabel(user)} can sign in again.`
              : `${userLabel(user)} has been disabled and signed out.`,
          ),
        onError: (err) => setError(errorMessage(err)),
      },
    );
  };

  const removeUser = () => {
    const user = pendingDelete;
    if (!user || deleteUser.isPending) return;
    setError(null);
    clearNotice();
    deleteUser.mutate(user.id, {
      onSuccess: () => {
        showNotice(`${userLabel(user)} was deleted.`);
        setResetLink((current) => (current?.id === user.id ? null : current));
        setPendingDelete(null);
      },
      onError: (err) => setError(errorMessage(err)),
    });
  };

  const createResetLink = (user: AdminUserOut) => {
    setError(null);
    clearNotice();
    resetToken.mutate(user.id, {
      onSuccess: (data) => {
        setResetLink({
          id: user.id,
          email: user.email,
          link: data.reset_url || data.link,
          expiresAt: data.expires_at,
        });
      },
      onError: (err) => setError(errorMessage(err)),
    });
  };

  return (
    <section className="card space-y-3 px-4 py-4">
      <div className="flex items-center gap-2">
        <Users className="h-4 w-4 text-stone-400" />
        <h2 className="text-sm font-semibold text-stone-800 dark:text-stone-100">Users</h2>
      </div>
      <p className="text-sm text-stone-500 dark:text-stone-400">
        Enable or disable accounts, manage administrator access, and issue one-time password
        reset links.
      </p>

      {error ? <ErrorBanner message={error} /> : null}
      {notice ? <InlineStatus>{notice}</InlineStatus> : null}

      {usersQuery.isLoading ? (
        <div className="flex items-center gap-2 text-sm text-stone-500 dark:text-stone-400">
          <Loader2 className="h-4 w-4 animate-spin" /> Loading users…
        </div>
      ) : usersQuery.isError ? (
        <div className="space-y-2">
          <ErrorBanner message={errorMessage(usersQuery.error)} />
          <button
            type="button"
            className="btn-secondary"
            onClick={() => void usersQuery.refetch()}
          >
            Retry
          </button>
        </div>
      ) : usersQuery.data && usersQuery.data.length > 0 ? (
        <div className="overflow-x-auto rounded-xl border border-stone-200/80 dark:border-stone-800">
          <table className="w-full min-w-[42rem] text-left text-sm">
            <thead className="bg-stone-50 text-[11px] uppercase tracking-wide text-stone-400 dark:bg-stone-900/60">
              <tr>
                <th className="px-3 py-2 font-medium">Email</th>
                <th className="px-3 py-2 font-medium">Username</th>
                <th className="px-3 py-2 font-medium">Status</th>
                <th className="px-3 py-2 font-medium">Role</th>
                <th className="px-3 py-2 text-right font-medium">Actions</th>
              </tr>
            </thead>
            <tbody>
              {usersQuery.data.map((user) => {
                const updateVariables =
                  updateUser.isPending && updateUser.variables?.id === user.id
                    ? updateUser.variables.input
                    : null;
                const promoting = updateVariables?.is_admin !== undefined;
                const toggling = updateVariables?.is_active !== undefined;
                const deleting = deleteUser.isPending && deleteUser.variables === user.id;
                const resetting = resetToken.isPending && resetToken.variables === user.id;
                const isSelf = me.data?.id === user.id;
                return (
                  <tr
                    key={user.id}
                    className="border-t border-stone-100 align-middle dark:border-stone-800"
                  >
                    <td className="px-3 py-2">
                      <span className="break-all font-medium text-stone-800 dark:text-stone-100">
                        {user.email}
                      </span>
                      {isSelf ? (
                        <span className="ml-1.5 text-[11px] text-stone-400">(you)</span>
                      ) : null}
                    </td>
                    <td className="px-3 py-2 text-stone-600 dark:text-stone-300">
                      {user.username}
                    </td>
                    <td className="px-3 py-2">
                      <span className={cn("chip text-[11px]", user.is_active ? CHIP_ACTIVE : CHIP_DANGER)}>
                        {user.is_active ? "Active" : "Disabled"}
                      </span>
                    </td>
                    <td className="px-3 py-2">
                      <span className={cn("chip text-[11px]", user.is_admin ? CHIP_WARNING : CHIP_NEUTRAL)}>
                        {user.is_admin ? "Administrator" : "Member"}
                      </span>
                    </td>
                    <td className="px-3 py-2">
                      <div className="flex flex-wrap justify-end gap-1.5">
                        <button
                          type="button"
                          className="btn-secondary btn-xs"
                          onClick={() => changeRole(user, !user.is_admin)}
                          disabled={anyPending}
                        >
                          {promoting ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <ShieldCheck className="h-3.5 w-3.5" />
                          )}
                          {user.is_admin ? "Demote" : "Promote"}
                        </button>
                        <button
                          type="button"
                          className="btn-secondary btn-xs"
                          onClick={() => toggleActive(user)}
                          disabled={anyPending}
                        >
                          {toggling ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <Users className="h-3.5 w-3.5" />
                          )}
                          {user.is_active ? "Disable" : "Enable"}
                        </button>
                        <button
                          type="button"
                          className="btn-secondary btn-xs"
                          onClick={() => createResetLink(user)}
                          disabled={anyPending}
                        >
                          {resetting ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <KeyRound className="h-3.5 w-3.5" />
                          )}
                          {resetting ? "Generating…" : "Reset password"}
                        </button>
                        <button
                          type="button"
                          className="btn-secondary btn-xs text-red-600 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-950/40"
                          onClick={() => setPendingDelete(user)}
                          disabled={anyPending}
                        >
                          {deleting ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <Trash2 className="h-3.5 w-3.5" />
                          )}
                          {deleting ? "Deleting…" : "Delete"}
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="text-sm text-stone-500 dark:text-stone-400">No users yet.</p>
      )}

      {resetLink ? (
        <div className="rounded-xl border border-teal-200 bg-teal-50 px-3 py-3 dark:border-teal-900/60 dark:bg-teal-950/40">
          <p className="text-sm font-medium text-teal-900 dark:text-teal-200">
            One-time password reset link for {resetLink.email}
          </p>
          <p className="mt-0.5 text-xs text-teal-800/80 dark:text-teal-300/80">
            Share it directly with the user. It expires {formatDateTime(resetLink.expiresAt)}.
          </p>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <code className="min-w-0 flex-1 break-all rounded-lg bg-white/70 px-2 py-1.5 font-mono text-xs text-stone-700 dark:bg-stone-900/70 dark:text-stone-200">
              {resetLink.link}
            </code>
            <button
              type="button"
              className="btn-secondary btn-xs"
              onClick={() => void copyResetLink(resetLink.link)}
            >
              {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
              {copied ? "Copied" : "Copy link"}
            </button>
            <button
              type="button"
              className="btn-ghost btn-xs"
              onClick={() => setResetLink(null)}
            >
              Dismiss
            </button>
          </div>
        </div>
      ) : null}

      <ConfirmModal
        open={pendingDelete !== null}
        title="Delete user"
        destructive
        busy={deleteUser.isPending}
        confirmLabel="Delete user"
        onCancel={() => setPendingDelete(null)}
        onConfirm={removeUser}
      >
        <p className="text-sm text-stone-600 dark:text-stone-300">
          Permanently delete {pendingDelete ? userLabel(pendingDelete) : ""} (
          {pendingDelete?.email})? Their notes, attachments and sessions will be removed. This
          cannot be undone.
        </p>
      </ConfirmModal>
    </section>
  );
}
