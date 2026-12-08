import { useEffect, useState, type FormEvent } from "react";
import { Check, Eye, EyeOff, KeyRound, Loader2, MonitorSmartphone, Save, ShieldCheck } from "lucide-react";
import {
  useChangePassword,
  useMe,
  useRevokeOtherSessions,
  useRevokeSession,
  useSessions,
  useUpdateProfile,
} from "../../api/queries";
import { LocationPicker, type LocationValue } from "../../components/composer/LocationPicker";
import { ErrorBanner, PageLoader } from "../../components/ui/Feedback";
import { useTheme } from "../../context/ThemeContext";
import { cn, errorMessage } from "../../lib/utils";

const FALLBACK_TIMEZONES = [
  "UTC",
  "Europe/London",
  "Europe/Berlin",
  "Europe/Paris",
  "Europe/Madrid",
  "Europe/Rome",
  "Europe/Amsterdam",
  "Europe/Warsaw",
  "Europe/Athens",
  "Europe/Moscow",
  "America/New_York",
  "America/Chicago",
  "America/Denver",
  "America/Los_Angeles",
  "America/Sao_Paulo",
  "Asia/Dubai",
  "Asia/Kolkata",
  "Asia/Shanghai",
  "Asia/Tokyo",
  "Asia/Singapore",
  "Australia/Sydney",
  "Pacific/Auckland",
];

const TIMEZONES: string[] = (() => {
  try {
    if (typeof Intl.supportedValuesOf === "function") {
      return Intl.supportedValuesOf("timeZone");
    }
  } catch {
    /* fall through to the curated list */
  }
  return FALLBACK_TIMEZONES;
})();

function formatSessionTime(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "unknown";
  return date.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}

function timezoneHint(value: string): string {
  const zone = value.trim();
  if (!zone) return "Choose the IANA zone your entries use, e.g. Europe/Berlin.";
  try {
    const now = new Date();
    const label = new Intl.DateTimeFormat("en-US", {
      timeZone: zone,
      timeZoneName: "long",
    })
      .formatToParts(now)
      .find((part) => part.type === "timeZoneName")?.value;
    const time = new Intl.DateTimeFormat(undefined, {
      timeZone: zone,
      hour: "2-digit",
      minute: "2-digit",
    }).format(now);
    const city = zone.split("/").pop()?.replace(/_/g, " ");
    return `Currently ${time}${city ? ` in ${city}` : ""}${label ? ` — ${label}` : ""}.`;
  } catch {
    return "Not a recognised IANA timezone. Try Europe/Berlin or America/New_York.";
  }
}

export function ProfileTab() {
  const { data: me, isLoading } = useMe();
  const updateProfile = useUpdateProfile();
  const { preference, setPreference } = useTheme();
  const [displayName, setDisplayName] = useState("");
  const [timezone, setTimezone] = useState("UTC");
  const [autoAttach, setAutoAttach] = useState(true);
  const [location, setLocation] = useState<LocationValue>({
    location_name: null,
    latitude: null,
    longitude: null,
    location_source: "none",
  });
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const changePassword = useChangePassword();
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [passwordSaved, setPasswordSaved] = useState(false);
  const [showCurrentPassword, setShowCurrentPassword] = useState(false);
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const {
    data: sessions,
    isLoading: sessionsLoading,
    error: sessionsQueryError,
  } = useSessions();
  const revokeSession = useRevokeSession();
  const revokeOtherSessions = useRevokeOtherSessions();
  const [sessionError, setSessionError] = useState<string | null>(null);
  const timezoneChoices =
    timezone && !TIMEZONES.includes(timezone) ? [timezone, ...TIMEZONES] : TIMEZONES;
  const otherSessions = sessions?.filter((session) => !session.is_current) ?? [];

  useEffect(() => {
    if (!me) return;
    setDisplayName(me.display_name);
    setTimezone(me.timezone);
    setAutoAttach(me.auto_attach_location);
    setLocation({
      location_name: me.default_location_name,
      latitude: me.default_latitude,
      longitude: me.default_longitude,
      location_source: me.default_latitude !== null ? "account_default" : "none",
    });
  }, [me]);

  if (isLoading) return <PageLoader label="Loading profile" />;

  const save = () => {
    setError(null);
    setSaved(false);
    const trimmedName = displayName.trim();
    if (!trimmedName) {
      setError("Display name can't be empty.");
      return;
    }
    const zone = timezone.trim();
    if (!zone) {
      setError("Timezone can't be empty.");
      return;
    }
    try {
      new Intl.DateTimeFormat("en-US", { timeZone: zone });
    } catch {
      setError("Pick a valid IANA timezone, e.g. Europe/Berlin.");
      return;
    }
    updateProfile.mutate(
      {
        display_name: trimmedName,
        timezone: zone,
        default_location_name: location.location_name,
        default_latitude: location.latitude,
        default_longitude: location.longitude,
        auto_attach_location: autoAttach,
      },
      {
        onSuccess: () => {
          setDisplayName(trimmedName);
          setSaved(true);
          window.setTimeout(() => setSaved(false), 2500);
        },
        onError: (err) => setError(errorMessage(err)),
      },
    );
  };

  const submitPassword = (event: FormEvent) => {
    event.preventDefault();
    setPasswordError(null);
    setPasswordSaved(false);
    if (!currentPassword || !newPassword || !confirmPassword) {
      setPasswordError("Fill in your current password and the new one twice.");
      return;
    }
    if (newPassword.length < 8) {
      setPasswordError("The new password must be at least 8 characters.");
      return;
    }
    if (newPassword !== confirmPassword) {
      setPasswordError("The new passwords don't match.");
      return;
    }
    if (newPassword === currentPassword) {
      setPasswordError("Choose a new password that differs from the current one.");
      return;
    }
    changePassword.mutate(
      { current_password: currentPassword, new_password: newPassword },
      {
        onSuccess: () => {
          setCurrentPassword("");
          setNewPassword("");
          setConfirmPassword("");
          setShowCurrentPassword(false);
          setShowNewPassword(false);
          setShowConfirmPassword(false);
          setPasswordSaved(true);
          window.setTimeout(() => setPasswordSaved(false), 4000);
        },
        onError: (err) => setPasswordError(errorMessage(err)),
      },
    );
  };

  const revoke = (id: string) => {
    setSessionError(null);
    revokeSession.mutate(id, { onError: (err) => setSessionError(errorMessage(err)) });
  };

  const revokeOthers = () => {
    if (otherSessions.length === 0) return;
    setSessionError(null);
    revokeOtherSessions.mutate(undefined, {
      onError: (err) => setSessionError(errorMessage(err)),
    });
  };

  return (
    <div className="space-y-4">
      <section className="card p-4">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-stone-400">Account</h2>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <div>
            <span className="label">Email</span>
            <input
              readOnly
              aria-label="Email (read-only)"
              value={me?.email ?? ""}
              className="input cursor-not-allowed border-stone-200 bg-stone-50 text-stone-500 focus:border-stone-200 focus:ring-0 dark:border-stone-700 dark:bg-stone-800 dark:text-stone-400"
            />
          </div>
          <div>
            <span className="label">Username</span>
            <input
              readOnly
              aria-label="Username (read-only)"
              value={me?.username ? `@${me.username}` : ""}
              className="input cursor-not-allowed border-stone-200 bg-stone-50 text-stone-500 focus:border-stone-200 focus:ring-0 dark:border-stone-700 dark:bg-stone-800 dark:text-stone-400"
            />
          </div>
          <label>
            <span className="label">Display name</span>
            <input
              value={displayName}
              onChange={(event) => setDisplayName(event.target.value)}
              className="input"
              maxLength={160}
            />
            <span className="mt-1 block text-xs text-stone-400">
              Shown on your notes, comments and space invitations.
            </span>
          </label>
          <label>
            <span className="label">Timezone</span>
            <input
              list="timezone-options"
              value={timezone}
              onChange={(event) => setTimezone(event.target.value)}
              className="input"
              placeholder="Search e.g. Europe/Berlin"
              autoComplete="off"
              spellCheck={false}
              aria-describedby="timezone-help"
            />
            <datalist id="timezone-options">
              {timezoneChoices.map((zone) => (
                <option key={zone} value={zone} label={zone.replace(/_/g, " ")} />
              ))}
            </datalist>
            <span id="timezone-help" className="mt-1 block text-xs text-stone-400">
              {timezoneHint(timezone)}
            </span>
          </label>
        </div>
      </section>

      <section className="card p-4">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-stone-400">
          Default location
        </h2>
        <p className="mt-1 text-xs text-stone-400">
          Used to snapshot a place onto new notes when your browser location is unavailable.
        </p>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <LocationPicker value={location} onChange={setLocation} />
          <span className="text-xs text-stone-500 dark:text-stone-400">
            {location.location_name ??
              (location.latitude !== null
                ? `${location.latitude.toFixed(4)}, ${location.longitude?.toFixed(4)}`
                : "No default location")}
          </span>
        </div>
        <label className="mt-3 flex items-center gap-2 text-sm text-stone-600 dark:text-stone-300">
          <input
            type="checkbox"
            checked={autoAttach}
            onChange={(event) => setAutoAttach(event.target.checked)}
            className="h-4 w-4 rounded border-stone-300 text-teal-600 focus:ring-teal-500"
          />
          Automatically attach my location to new notes
        </label>
      </section>

      <section className="card p-4">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-stone-400">Appearance</h2>
        <div className="mt-3 inline-flex rounded-xl bg-stone-100 p-1 dark:bg-stone-800">
          {(["light", "dark", "system"] as const).map((value) => (
            <button
              key={value}
              type="button"
              onClick={() => setPreference(value)}
              className={cn(
                "rounded-lg px-3 py-1.5 text-xs font-medium capitalize transition",
                preference === value
                  ? "bg-white text-stone-900 shadow-sm dark:bg-stone-900 dark:text-stone-100"
                  : "text-stone-500 dark:text-stone-400",
              )}
            >
              {value}
            </button>
          ))}
        </div>
      </section>

      <div className="flex items-center gap-3">
        <button type="button" className="btn-primary" onClick={save} disabled={updateProfile.isPending}>
          <Save className="h-4 w-4" />
          {updateProfile.isPending ? "Saving…" : "Save profile"}
        </button>
        {saved ? (
          <span className="inline-flex items-center gap-1 text-xs font-medium text-teal-700 dark:text-teal-300">
            <Check className="h-3.5 w-3.5" /> Saved
          </span>
        ) : null}
      </div>
      <ErrorBanner message={error} />

      <form className="card p-4" onSubmit={submitPassword}>
        <h2 className="flex items-center gap-2 text-sm font-semibold uppercase tracking-wide text-stone-400">
          <KeyRound className="h-4 w-4" /> Change password
        </h2>
        <p className="mt-1 text-xs text-stone-400">
          Use at least 8 characters. Your other sessions stay signed in until you revoke them.
        </p>
        <div className="mt-3 grid gap-3 sm:grid-cols-3">
          <div>
            <label className="label" htmlFor="current-password">Current password</label>
            <div className="relative">
              <input
                id="current-password"
                type={showCurrentPassword ? "text" : "password"}
                className="input pr-11"
                value={currentPassword}
                onChange={(event) => setCurrentPassword(event.target.value)}
                autoComplete="current-password"
                required
              />
              <button
                type="button"
                onClick={() => setShowCurrentPassword((value) => !value)}
                className="absolute right-2 top-1/2 -translate-y-1/2 rounded-lg p-1 text-stone-500 transition hover:bg-stone-100 hover:text-stone-700 dark:text-stone-400 dark:hover:bg-stone-800 dark:hover:text-stone-200"
                aria-label={showCurrentPassword ? "Hide current password" : "Show current password"}
                aria-pressed={showCurrentPassword}
                title={showCurrentPassword ? "Hide current password" : "Show current password"}
              >
                {showCurrentPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>
          <div>
            <label className="label" htmlFor="new-password">New password</label>
            <div className="relative">
              <input
                id="new-password"
                type={showNewPassword ? "text" : "password"}
                className="input pr-11"
                value={newPassword}
                onChange={(event) => setNewPassword(event.target.value)}
                autoComplete="new-password"
                minLength={8}
                required
              />
              <button
                type="button"
                onClick={() => setShowNewPassword((value) => !value)}
                className="absolute right-2 top-1/2 -translate-y-1/2 rounded-lg p-1 text-stone-500 transition hover:bg-stone-100 hover:text-stone-700 dark:text-stone-400 dark:hover:bg-stone-800 dark:hover:text-stone-200"
                aria-label={showNewPassword ? "Hide new password" : "Show new password"}
                aria-pressed={showNewPassword}
                title={showNewPassword ? "Hide new password" : "Show new password"}
              >
                {showNewPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>
          <div>
            <label className="label" htmlFor="confirm-password">Confirm new password</label>
            <div className="relative">
              <input
                id="confirm-password"
                type={showConfirmPassword ? "text" : "password"}
                className="input pr-11"
                value={confirmPassword}
                onChange={(event) => setConfirmPassword(event.target.value)}
                autoComplete="new-password"
                minLength={8}
                required
              />
              <button
                type="button"
                onClick={() => setShowConfirmPassword((value) => !value)}
                className="absolute right-2 top-1/2 -translate-y-1/2 rounded-lg p-1 text-stone-500 transition hover:bg-stone-100 hover:text-stone-700 dark:text-stone-400 dark:hover:bg-stone-800 dark:hover:text-stone-200"
                aria-label={showConfirmPassword ? "Hide confirm password" : "Show confirm password"}
                aria-pressed={showConfirmPassword}
                title={showConfirmPassword ? "Hide confirm password" : "Show confirm password"}
              >
                {showConfirmPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <button type="submit" className="btn-primary" disabled={changePassword.isPending}>
            {changePassword.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <KeyRound className="h-4 w-4" />}
            {changePassword.isPending ? "Changing…" : "Change password"}
          </button>
          {passwordSaved ? (
            <span
              role="status"
              className="inline-flex items-center gap-1 text-xs font-medium text-teal-700 dark:text-teal-300"
            >
              <Check className="h-3.5 w-3.5" /> Password changed
            </span>
          ) : null}
        </div>
        <div className="mt-3">
          <ErrorBanner message={passwordError} />
        </div>
      </form>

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
            className="btn-secondary !px-2.5 !py-1 text-xs"
            onClick={revokeOthers}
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
                    Signed in {formatSessionTime(session.created_at)} · expires{" "}
                    {formatSessionTime(session.expires_at)}
                  </p>
                </div>
                {session.is_current ? null : (
                  <button
                    type="button"
                    className="btn-secondary !px-2.5 !py-1 text-xs"
                    onClick={() => revoke(session.id)}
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
      </section>
    </div>
  );
}
