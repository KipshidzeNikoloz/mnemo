import {
  Bot,
  Check,
  CheckCircle2,
  Copy,
  Database,
  Download,
  FileText,
  HardDrive,
  Image,
  KeyRound,
  Loader2,
  MessageSquare,
  Paperclip,
  Save,
  ShieldCheck,
  Trash2,
  UserPlus,
  Users,
} from "lucide-react";
import { useState, type ReactNode } from "react";
import {
  useAdminInvites,
  useAdminSettings,
  useAdminStats,
  useAdminUsers,
  useCreateAdminInvite,
  useCreateUserResetToken,
  useDeleteAdminUser,
  useMe,
  useRevokeAdminInvite,
  useUpdateAdminSettings,
  useUpdateAdminUser,
} from "../../api/queries";
import type {
  AdminAIDefaults,
  AdminUserOut,
  RegistrationInviteCreatedOut,
  RegistrationInviteOut,
} from "../../api/types";
import { EmptyState, ErrorBanner, PageLoader } from "../../components/ui/Feedback";
import { cn, errorMessage, humanFileSize } from "../../lib/utils";

const PROVIDER_LABELS: Record<string, string> = {
  openai_compatible: "OpenAI-compatible",
  anthropic: "Anthropic",
  openai_compatible_audio: "OpenAI-compatible audio",
  whisper_cpp: "whisper.cpp (native)",
};

const JSON_MODE_LABELS: Record<string, string> = {
  auto: "Automatic",
  json_object: "JSON object",
  prompt_only: "Prompt only",
};

const CHIP_ACTIVE =
  "border border-teal-200 bg-teal-50 text-teal-700 dark:border-teal-900/60 dark:bg-teal-950/40 dark:text-teal-300";
const CHIP_NEUTRAL =
  "border border-stone-200 bg-stone-50 text-stone-600 dark:border-stone-700 dark:bg-stone-800 dark:text-stone-300";
const CHIP_WARNING =
  "border border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-300";
const CHIP_DANGER =
  "border border-red-200 bg-red-50 text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300";

function formatDateTime(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Unknown";
  return date.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

function userLabel(user: AdminUserOut): string {
  return user.display_name || user.username || user.email;
}

function InlineStatus({ children }: { children: ReactNode }) {
  return (
    <span
      role="status"
      className="inline-flex items-center gap-1 text-xs font-medium text-teal-700 dark:text-teal-400"
    >
      <CheckCircle2 className="h-3.5 w-3.5" /> {children}
    </span>
  );
}

function StatCard({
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

function JobCounter({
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

function ProviderRow({ defaults }: { defaults: AdminAIDefaults }) {
  return (
    <dl className="grid gap-x-4 gap-y-1.5 text-sm sm:grid-cols-[8rem,1fr]">
      <dt className="text-stone-500 dark:text-stone-400">Provider</dt>
      <dd className="min-w-0 break-words text-stone-800 dark:text-stone-100">
        {defaults.provider
          ? (PROVIDER_LABELS[defaults.provider] ??
            defaults.provider
              .replace(/_/g, " ")
              .replace(/\b\w/g, (character) => character.toUpperCase()))
          : "Not configured"}
      </dd>
      <dt className="text-stone-500 dark:text-stone-400">Base URL</dt>
      <dd className="min-w-0 break-all text-stone-800 dark:text-stone-100">
        {defaults.base_url || "Not configured"}
      </dd>
      <dt className="text-stone-500 dark:text-stone-400">Model</dt>
      <dd className="min-w-0 break-words text-stone-800 dark:text-stone-100">
        {defaults.model || "Not configured"}
      </dd>
      {defaults.json_mode !== undefined ? (
        <>
          <dt className="text-stone-500 dark:text-stone-400">JSON mode</dt>
          <dd className="text-stone-800 dark:text-stone-100">
            {JSON_MODE_LABELS[(defaults.json_mode ?? "auto").toLowerCase()] ??
              (defaults.json_mode ?? "auto")
                .toLowerCase()
                .replace(/_/g, " ")
                .replace(/\b\w/g, (character) => character.toUpperCase())}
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

function UsersSection() {
  const usersQuery = useAdminUsers();
  const me = useMe();
  const updateUser = useUpdateAdminUser();
  const deleteUser = useDeleteAdminUser();
  const resetToken = useCreateUserResetToken();

  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [resetLink, setResetLink] = useState<{
    id: string;
    email: string;
    link: string;
    expiresAt: string;
  } | null>(null);
  const [copied, setCopied] = useState(false);

  const anyPending = updateUser.isPending || deleteUser.isPending || resetToken.isPending;

  const copyResetLink = async (link: string) => {
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
    } catch {
      setError("Could not copy the link. Select it and copy it manually.");
    }
  };

  const changeRole = (user: AdminUserOut, isAdmin: boolean) => {
    setError(null);
    setNotice(null);
    updateUser.mutate(
      { id: user.id, input: { is_admin: isAdmin } },
      {
        onSuccess: () =>
          setNotice(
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
    setNotice(null);
    updateUser.mutate(
      { id: user.id, input: { is_active: nextActive } },
      {
        onSuccess: () =>
          setNotice(
            nextActive
              ? `${userLabel(user)} can sign in again.`
              : `${userLabel(user)} has been disabled and signed out.`,
          ),
        onError: (err) => setError(errorMessage(err)),
      },
    );
  };

  const removeUser = (user: AdminUserOut) => {
    if (deleteUser.isPending) return;
    const confirmed = window.confirm(
      `Permanently delete ${userLabel(user)} (${user.email})?\n\nTheir notes, attachments and sessions will be removed. This cannot be undone.`,
    );
    if (!confirmed) return;
    setError(null);
    setNotice(null);
    deleteUser.mutate(user.id, {
      onSuccess: () => {
        setNotice(`${userLabel(user)} was deleted.`);
        setResetLink((current) => (current?.id === user.id ? null : current));
      },
      onError: (err) => setError(errorMessage(err)),
    });
  };

  const createResetLink = (user: AdminUserOut) => {
    setError(null);
    setNotice(null);
    resetToken.mutate(user.id, {
      onSuccess: (data) => {
        setCopied(false);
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
                      <span
                        className={cn("chip text-[11px]", user.is_admin ? CHIP_WARNING : CHIP_NEUTRAL)}
                      >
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
                          onClick={() => removeUser(user)}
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
    </section>
  );
}

function inviteStatus(invite: RegistrationInviteOut): { label: string; className: string } {
  if (invite.revoked_at) return { label: "Revoked", className: CHIP_DANGER };
  if (invite.uses_count >= invite.max_uses)
    return { label: "Used up", className: CHIP_NEUTRAL };
  if (new Date(invite.expires_at).getTime() <= Date.now())
    return { label: "Expired", className: CHIP_WARNING };
  return { label: "Active", className: CHIP_ACTIVE };
}

function InvitesSection() {
  const invitesQuery = useAdminInvites();
  const createInvite = useCreateAdminInvite();
  const revokeInvite = useRevokeAdminInvite();

  const [maxUses, setMaxUses] = useState("1");
  const [expiresInDays, setExpiresInDays] = useState("7");
  const [createdInvite, setCreatedInvite] = useState<RegistrationInviteCreatedOut | null>(null);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const busy = createInvite.isPending || revokeInvite.isPending;

  const copyInviteLink = async (link: string) => {
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
    } catch {
      setError("Could not copy the link. Select it and copy it manually.");
    }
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
    setNotice(null);
    createInvite.mutate(
      { max_uses: uses, expires_in_days: days },
      {
        onSuccess: (invite) => {
          setCopied(false);
          setCreatedInvite(invite);
          setNotice("Invite created. Copy the link now — it is only shown once.");
        },
        onError: (err) => setError(errorMessage(err)),
      },
    );
  };

  const revoke = (invite: RegistrationInviteOut) => {
    if (revokeInvite.isPending) return;
    if (window.confirm("Revoke this invite? It can no longer be used to register.")) {
      setError(null);
      setNotice(null);
      revokeInvite.mutate(invite.id, {
        onSuccess: () => {
          setNotice("Invite revoked.");
          setCreatedInvite((current) => (current?.id === invite.id ? null : current));
        },
        onError: (err) => setError(errorMessage(err)),
      });
    }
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
                          onClick={() => revoke(invite)}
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
    </section>
  );
}

export function AdminPage() {
  const statsQuery = useAdminStats();
  const settingsQuery = useAdminSettings();
  const updateSettings = useUpdateAdminSettings();

  const stats = statsQuery.data;
  const settings = settingsQuery.data;

  const savedSendImages = settings?.send_images_to_llm ?? false;
  const [sendImagesDraft, setSendImagesDraft] = useState<boolean | null>(null);
  const sendImagesChecked = sendImagesDraft ?? savedSendImages;
  const sendImagesDirty = sendImagesDraft !== null && sendImagesDraft !== savedSendImages;

  const savedAllowRegistration = settings?.allow_registration ?? false;
  const [allowRegistrationDraft, setAllowRegistrationDraft] = useState<boolean | null>(null);
  const allowRegistrationChecked = allowRegistrationDraft ?? savedAllowRegistration;
  const allowRegistrationDirty =
    allowRegistrationDraft !== null && allowRegistrationDraft !== savedAllowRegistration;

  const [settingsFeedback, setSettingsFeedback] = useState<"images" | "registration" | null>(
    null,
  );
  const savingImages =
    updateSettings.isPending && updateSettings.variables?.send_images_to_llm !== undefined;
  const savingRegistration =
    updateSettings.isPending && updateSettings.variables?.allow_registration !== undefined;

  const applySendImages = () => {
    if (sendImagesDraft === null) return;
    setSettingsFeedback(null);
    updateSettings.mutate(
      { send_images_to_llm: sendImagesDraft },
      {
        onSuccess: () => {
          setSendImagesDraft(null);
          setSettingsFeedback("images");
        },
      },
    );
  };

  const applyRegistration = () => {
    if (allowRegistrationDraft === null) return;
    setSettingsFeedback(null);
    updateSettings.mutate(
      { allow_registration: allowRegistrationDraft },
      {
        onSuccess: () => {
          setAllowRegistrationDraft(null);
          setSettingsFeedback("registration");
        },
      },
    );
  };

  return (
    <div className="space-y-4">
      <div>
        <h1 className="flex items-center gap-2 font-serif text-2xl font-semibold text-stone-900 dark:text-stone-50">
          <ShieldCheck className="h-5 w-5 text-stone-400" /> Administration
        </h1>
        <p className="text-sm text-stone-500 dark:text-stone-400">
          Manage people, invites, server health, backups and the AI providers used for everyone.
        </p>
      </div>

      <UsersSection />
      <InvitesSection />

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

      <section className="card space-y-3 px-4 py-4">
        <div className="flex items-center gap-2">
          <Database className="h-4 w-4 text-stone-400" />
          <h2 className="text-sm font-semibold text-stone-800 dark:text-stone-100">Backup</h2>
        </div>
        <p className="text-sm text-stone-500 dark:text-stone-400">
          Download a ZIP with your journal content: notes, metadata and stored media. This is a
          content archive, not a full disaster-recovery backup — password hashes and active
          sessions are omitted, so restored accounts need a new password. For full disaster
          recovery, use `pg_dump` plus the media volume as described in the README's “Data,
          backup, and restore” section. Keep a copy somewhere safe before upgrading or moving
          servers.
        </p>
        <a
          href="/api/v1/admin/backup"
          download
          className="btn-secondary inline-flex w-fit items-center gap-1.5"
        >
          <Download className="h-4 w-4" /> Download backup
        </a>
      </section>

      <section className="card space-y-4 px-4 py-4">
        <div className="flex items-center gap-2">
          <Bot className="h-4 w-4 text-stone-400" />
          <h2 className="text-sm font-semibold text-stone-800 dark:text-stone-100">
            Server AI defaults
          </h2>
        </div>

        {settingsQuery.isLoading ? (
          <div className="flex items-center gap-2 text-sm text-stone-500 dark:text-stone-400">
            <Loader2 className="h-4 w-4 animate-spin" /> Loading settings…
          </div>
        ) : settingsQuery.isError ? (
          <div className="space-y-2">
            <ErrorBanner message={errorMessage(settingsQuery.error)} />
            <button
              type="button"
              className="btn-secondary"
              onClick={() => void settingsQuery.refetch()}
            >
              Retry
            </button>
          </div>
        ) : settings ? (
          <>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <h3 className="text-xs font-semibold uppercase tracking-wide text-stone-400">
                  Text provider
                </h3>
                <ProviderRow defaults={settings.default_text} />
              </div>
              <div className="space-y-2">
                <h3 className="text-xs font-semibold uppercase tracking-wide text-stone-400">
                  Audio provider
                </h3>
                <ProviderRow defaults={settings.default_audio} />
              </div>
            </div>

            <div className="border-t border-stone-100 pt-3 dark:border-stone-800">
              <label className="flex items-start gap-3">
                <input
                  type="checkbox"
                  checked={sendImagesChecked}
                  disabled={updateSettings.isPending}
                  onChange={(event) => {
                    updateSettings.reset();
                    setSettingsFeedback(null);
                    setSendImagesDraft(event.target.checked);
                  }}
                  className="mt-0.5 h-4 w-4 rounded border-stone-300 text-teal-600 focus:ring-teal-500 disabled:opacity-60"
                />
                <span>
                  <span className="block text-sm font-medium text-stone-800 dark:text-stone-100">
                    Send images to LLM providers
                  </span>
                  <span className="block text-xs text-stone-500 dark:text-stone-400">
                    (Not yet active) Reserved for future multimodal support — calls that use images
                    for understanding are not available yet, so this has no effect today. When off,
                    attached images stay on the server.
                  </span>
                </span>
              </label>
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  className="btn-primary"
                  onClick={applySendImages}
                  disabled={!sendImagesDirty || updateSettings.isPending}
                >
                  {savingImages ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Save className="h-4 w-4" />
                  )}
                  {savingImages ? "Applying…" : "Apply image setting"}
                </button>
                {sendImagesDirty && !updateSettings.isPending ? (
                  <span className="text-xs text-stone-500 dark:text-stone-400">
                    Unsaved change
                  </span>
                ) : null}
                {settingsFeedback === "images" &&
                !sendImagesDirty &&
                !updateSettings.isPending ? (
                  <InlineStatus>
                    Saved — will apply if multimodal support becomes available.
                  </InlineStatus>
                ) : null}
              </div>
            </div>

            <div className="border-t border-stone-100 pt-3 dark:border-stone-800">
              <label className="flex items-start gap-3">
                <input
                  type="checkbox"
                  checked={allowRegistrationChecked}
                  disabled={updateSettings.isPending}
                  onChange={(event) => {
                    updateSettings.reset();
                    setSettingsFeedback(null);
                    setAllowRegistrationDraft(event.target.checked);
                  }}
                  className="mt-0.5 h-4 w-4 rounded border-stone-300 text-teal-600 focus:ring-teal-500 disabled:opacity-60"
                />
                <span>
                  <span className="block text-sm font-medium text-stone-800 dark:text-stone-100">
                    Allow registration
                  </span>
                  <span className="block text-xs text-stone-500 dark:text-stone-400">
                    When on, anyone who can reach this server can create an account. When off,
                    new accounts need a registration invite. Saving a value here overrides the
                    ALLOW_REGISTRATION environment default at runtime.
                  </span>
                </span>
              </label>
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  className="btn-primary"
                  onClick={applyRegistration}
                  disabled={!allowRegistrationDirty || updateSettings.isPending}
                >
                  {savingRegistration ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Save className="h-4 w-4" />
                  )}
                  {savingRegistration ? "Saving…" : "Save registration setting"}
                </button>
                {allowRegistrationDirty && !updateSettings.isPending ? (
                  <span className="text-xs text-stone-500 dark:text-stone-400">
                    Unsaved change
                  </span>
                ) : null}
                {settingsFeedback === "registration" &&
                !allowRegistrationDirty &&
                !updateSettings.isPending ? (
                  <InlineStatus>
                    {savedAllowRegistration
                      ? "Saved — open registration is on."
                      : "Saved — new accounts need an invite."}
                  </InlineStatus>
                ) : null}
              </div>
            </div>

            {updateSettings.isError ? (
              <ErrorBanner message={errorMessage(updateSettings.error)} />
            ) : null}
          </>
        ) : null}
      </section>
    </div>
  );
}
