import { useEffect, useState } from "react";
import { Check, Save } from "lucide-react";
import { useMe, useUpdateProfile } from "../../api/queries";
import { LocationPicker, type LocationValue } from "../../components/composer/LocationPicker";
import { ErrorBanner } from "../../components/ui/Feedback";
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

export function AccountSection() {
  const { data: me } = useMe();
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
  const timezoneChoices =
    timezone && !TIMEZONES.includes(timezone) ? [timezone, ...TIMEZONES] : TIMEZONES;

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

  return (
    <>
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
    </>
  );
}
