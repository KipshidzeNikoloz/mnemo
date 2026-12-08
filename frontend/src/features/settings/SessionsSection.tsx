import { useState } from "react";
import { MonitorSmartphone, ShieldCheck } from "lucide-react";
import {
  useRevokeOtherSessions,
  useRevokeSession,
  useSessions,
} from "../../api/queries";
import { ConfirmModal } from "../../components/ui/ConfirmModal";
import { ErrorBanner } from "../../components/ui/Feedback";
import { errorMessage, formatDateTime } from "../../lib/utils";

export function SessionsSection() {
  const {
    data: sessions,
    isLoading: sessionsLoading,
    error: sessionsQueryError,
  } = useSessions();
  const revokeSession = useRevokeSession();
  const revokeOtherSessions = useRevokeOtherSessions();
  const [sessionError, setSessionError] = useState<string | null>(null);
  const [pendingRevoke, setPendingRevoke] = useState<
    { id: string; label: string } | "others" | null
  >(null);

  const otherSessions = sessions?.filter((session) => !session.is_current) ?? [];

  const revoke = () => {
    if (!pendingRevoke || pendingRevoke === "others") return;
    setSessionError(null);
    revokeSession.mutate(pendingRevoke.id, {
      onError: (err) => setSessionError(errorMessage(err)),
      onSettled: () => setPendingRevoke(null),
    });
  };

  const revokeOthers = () => {
    if (otherSessions.length === 0) return;
    setSessionError(null);
    revokeOtherSessions.mutate(undefined, {
      onError: (err) => setSessionError(errorMessage(err)),
      onSettled: () => setPendingRevoke(null),
    });
  };

  return (
    <section className="card p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="flex items-center gap-2 text-sm font-semibold uppercase tracking-wide text-stone-400">
            <ShieldCheck className="h-4 w-4" /> Active sessions
          </h2>
          <p className="mt-1 text-xs text-stone-400">
            Devices currently signed in to your account.
          </p>
        </div>
        <button
          type="button"
          className="btn-secondary btn-xs"
          onClick={() => setPendingRevoke("others")}
          disabled={otherSessions.length === 0 || revokeOtherSessions.isPending}
        >
          {revokeOtherSessions.isPending ? "Revoking…" : "Revoke others"}
        </button>
      </div>
      {sessionsLoading ? (
        <p className="mt-3 text-sm text-stone-500 dark:text-stone-400">Loading sessions…</p>
      ) : null}
      {!sessionsLoading && sessions && sessions.length === 0 ? (
        <p className="mt-3 text-sm text-stone-500 dark:text-stone-400">
          No active sessions found.
        </p>
      ) : null}
      <ul className="mt-2 divide-y divide-stone-200 dark:divide-stone-700">
        {(sessions ?? [])
          .slice()
          .sort((a, b) => Number(b.is_current) - Number(a.is_current))
          .map((session) => (
            <li
              key={session.id}
              className="flex flex-wrap items-center justify-between gap-2 py-2.5"
            >
              <div>
                <p className="flex items-center gap-2 text-sm font-medium text-stone-700 dark:text-stone-200">
                  <MonitorSmartphone className="h-4 w-4 text-stone-400" />
                  {session.is_current ? "This device" : "Session"}
                  {session.is_current ? (
                    <span className="rounded-full bg-teal-100 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-teal-700 dark:bg-teal-900/50 dark:text-teal-300">
                      Current
                    </span>
                  ) : null}
                </p>
                <p className="text-xs text-stone-400">
                  Signed in {formatDateTime(session.created_at)} · expires{" "}
                  {formatDateTime(session.expires_at)}
                </p>
              </div>
              {session.is_current ? null : (
                <button
                  type="button"
                  className="btn-secondary btn-xs"
                  onClick={() =>
                    setPendingRevoke({
                      id: session.id,
                      label: `this session (signed in ${formatDateTime(session.created_at)})`,
                    })
                  }
                  disabled={revokeSession.isPending}
                >
                  Revoke
                </button>
              )}
            </li>
          ))}
      </ul>
      <div className="mt-3">
        <ErrorBanner
          message={sessionError ?? (sessionsQueryError ? errorMessage(sessionsQueryError) : null)}
        />
      </div>

      <ConfirmModal
        open={pendingRevoke !== null}
        title={pendingRevoke === "others" ? "Revoke other sessions" : "Revoke session"}
        destructive
        busy={revokeSession.isPending || revokeOtherSessions.isPending}
        confirmLabel={pendingRevoke === "others" ? "Revoke others" : "Revoke"}
        onCancel={() => setPendingRevoke(null)}
        onConfirm={pendingRevoke === "others" ? revokeOthers : revoke}
      >
        <p className="text-sm text-stone-600 dark:text-stone-300">
          {pendingRevoke === "others"
            ? `Sign out of ${otherSessions.length} other session${otherSessions.length === 1 ? "" : "s"}?`
            : `Sign out of ${pendingRevoke?.label ?? "this session"}?`}
        </p>
      </ConfirmModal>
    </section>
  );
}
