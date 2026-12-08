import { useState } from "react";
import { Bot, Database, Download, Loader2, Save } from "lucide-react";
import {
  useAdminSettings,
  useUpdateAdminSettings,
} from "../../api/queries";
import { ErrorBanner } from "../../components/ui/Feedback";
import { errorMessage } from "../../lib/utils";
import { InlineStatus, ProviderRow } from "./AdminParts";

export function ServerSettingsSection() {
  const settingsQuery = useAdminSettings();
  const updateSettings = useUpdateAdminSettings();
  const settings = settingsQuery.data;

  const savedAllowRegistration = settings?.allow_registration ?? false;
  const [allowRegistrationDraft, setAllowRegistrationDraft] = useState<boolean | null>(null);
  const allowRegistrationChecked = allowRegistrationDraft ?? savedAllowRegistration;
  const allowRegistrationDirty =
    allowRegistrationDraft !== null && allowRegistrationDraft !== savedAllowRegistration;

  const [settingsFeedback, setSettingsFeedback] = useState<"registration" | null>(null);
  const savingRegistration =
    updateSettings.isPending && updateSettings.variables?.allow_registration !== undefined;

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
    <>
      <section className="card space-y-3 px-4 py-4">
        <div className="flex items-center gap-2">
          <Database className="h-4 w-4 text-stone-400" />
          <h2 className="text-sm font-semibold text-stone-800 dark:text-stone-100">Backup</h2>
        </div>
        <p className="text-sm text-stone-500 dark:text-stone-400">
          Download a ZIP with your journal content: notes, metadata and stored media. This is a
          content archive, not a full disaster-recovery backup — password hashes and active
          sessions are omitted, so restored accounts need a new password. For full disaster
          recovery, use <code>pg_dump</code> plus the media volume as described in the README's “Data,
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
    </>
  );
}
