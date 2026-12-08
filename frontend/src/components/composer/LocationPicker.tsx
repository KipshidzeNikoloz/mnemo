import type { FormEvent } from "react";
import { useEffect, useRef, useState } from "react";
import { Crosshair, MapPin, Search, X } from "lucide-react";
import { useGeocode } from "../../api/queries";
import type { GeocodeResult, LocationSource } from "../../api/types";
import { cn, errorMessage } from "../../lib/utils";

export interface LocationValue {
  location_name: string | null;
  latitude: number | null;
  longitude: number | null;
  location_source: LocationSource;
}

export const EMPTY_LOCATION: LocationValue = {
  location_name: null,
  latitude: null,
  longitude: null,
  location_source: "none",
};

interface LocationPickerProps {
  value: LocationValue;
  onChange: (value: LocationValue) => void;
  disabled?: boolean;
}

export function LocationPicker({ value, onChange, disabled }: LocationPickerProps) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [manualLat, setManualLat] = useState("");
  const [manualLng, setManualLng] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [geoLoading, setGeoLoading] = useState(false);
  const [panelMaxHeight, setPanelMaxHeight] = useState<number | null>(null);
  const ref = useRef<HTMLDivElement | null>(null);
  const geocode = useGeocode();

  useEffect(() => {
    if (!open) return;
    setManualLat(value.latitude !== null ? String(value.latitude) : "");
    setManualLng(value.longitude !== null ? String(value.longitude) : "");
    const outside = (event: MouseEvent) => {
      if (ref.current && !ref.current.contains(event.target as Node)) setOpen(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setOpen(false);
    };
    document.addEventListener("mousedown", outside);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("mousedown", outside);
      document.removeEventListener("keydown", escape);
    };
  }, [open, value.latitude, value.longitude]);

  const toggleOpen = () => {
    if (open) {
      setOpen(false);
      return;
    }
    const rect = ref.current?.getBoundingClientRect();
    if (rect) {
      const spaceBelow = window.innerHeight - rect.bottom - 16;
      setPanelMaxHeight(Math.max(200, Math.min(spaceBelow, 420)));
    } else {
      setPanelMaxHeight(null);
    }
    setOpen(true);
  };

  const apply = (name: string | null, latitude: number, longitude: number, source: LocationSource) => {
    onChange({ location_name: name, latitude, longitude, location_source: source });
    setOpen(false);
    setError(null);
  };

  const runSearch = (event: FormEvent) => {
    event.preventDefault();
    const query = search.trim();
    if (!query) return;
    setError(null);
    geocode.mutate(query, {
      onSuccess: (results) => {
        if (!results.length) setError("No places found.");
      },
      onError: (err) => setError(errorMessage(err)),
    });
  };

  const useBrowserLocation = () => {
    if (!navigator.geolocation) {
      setError("Geolocation is unavailable in this browser.");
      return;
    }
    setGeoLoading(true);
    setError(null);
    navigator.geolocation.getCurrentPosition(
      (position) => {
        setGeoLoading(false);
        apply(
          null,
          Number(position.coords.latitude.toFixed(6)),
          Number(position.coords.longitude.toFixed(6)),
          "browser_geo",
        );
      },
      () => {
        setGeoLoading(false);
        setError("Unable to read your location.");
      },
      { enableHighAccuracy: true, timeout: 10_000 },
    );
  };

  const applyManual = () => {
    const latitude = Number(manualLat);
    const longitude = Number(manualLng);
    if (
      !manualLat.trim() ||
      !manualLng.trim() ||
      Number.isNaN(latitude) ||
      Number.isNaN(longitude) ||
      latitude < -90 ||
      latitude > 90 ||
      longitude < -180 ||
      longitude > 180
    ) {
      setError("Enter a valid latitude (-90–90) and longitude (-180–180).");
      return;
    }
    apply(value.location_name, Number(latitude.toFixed(6)), Number(longitude.toFixed(6)), "manual");
  };

  const label = value.location_name
    ? value.location_name
    : value.latitude !== null && value.longitude !== null
      ? `${value.latitude.toFixed(3)}, ${value.longitude.toFixed(3)}`
      : null;

  return (
    <div className="relative" ref={ref}>
      <div className="relative inline-flex min-w-0 max-w-[11.5rem]">
        <button
          type="button"
          onClick={toggleOpen}
          disabled={disabled}
          className={cn(
            "inline-flex w-full min-w-0 min-h-11 items-center gap-1.5 rounded-full border px-2.5 text-xs font-medium transition disabled:cursor-not-allowed disabled:opacity-50 sm:min-h-9",
            value.latitude !== null && value.longitude !== null && "pr-8",
            label
              ? "border-stone-200 bg-stone-50 text-stone-600 hover:bg-stone-100 dark:border-stone-700 dark:bg-stone-800 dark:text-stone-300 dark:hover:bg-stone-700"
              : "border-stone-200 bg-white text-stone-600 hover:border-teal-300 hover:bg-teal-50 hover:text-teal-700 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-300 dark:hover:border-teal-700 dark:hover:bg-teal-900/20 dark:hover:text-teal-300",
          )}
          title={
            label
              ? value.location_source === "account_default"
                ? `Location: ${label} (account default)`
                : `Location: ${label}`
              : "Add a location"
          }
          aria-label={label ? `Location: ${label}` : "Add a location"}
          aria-expanded={open}
        >
          <MapPin className="h-4 w-4 shrink-0" />
          <span className="min-w-0 truncate">{label ?? "Location"}</span>
          {value.location_source === "account_default" ? (
            <span
              className="ml-0.5 shrink-0 rounded-full bg-emerald-100 px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wide text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300"
              title="Using your account default location"
            >
              Default
            </span>
          ) : null}
        </button>
        {value.latitude !== null && value.longitude !== null ? (
          <button
            type="button"
            onClick={() => onChange(EMPTY_LOCATION)}
            disabled={disabled}
            className="absolute right-0.5 top-1/2 inline-flex min-h-11 min-w-11 -translate-y-1/2 items-center justify-center rounded-full p-0.5 hover:bg-black/10 disabled:cursor-not-allowed disabled:opacity-50 sm:min-h-6 sm:min-w-6"
            aria-label="Clear location"
            title="Clear location"
          >
            <X className="h-3 w-3 shrink-0" />
          </button>
        ) : null}
      </div>

      {open ? (
        <div
          className="absolute left-0 top-full z-30 mt-1 w-80 max-w-[90vw] overflow-y-auto rounded-xl border border-stone-200 bg-white p-3 shadow-lg dark:border-stone-700 dark:bg-stone-900"
          style={panelMaxHeight ? { maxHeight: panelMaxHeight } : undefined}
        >
          <form onSubmit={runSearch} className="flex gap-1.5">
            <input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search a place…"
              className="input min-h-11 py-1.5 text-xs sm:min-h-9"
              autoFocus
            />
            <button type="submit" className="btn-secondary inline-flex min-h-11 min-w-11 items-center justify-center px-2 py-1.5 sm:min-h-9 sm:min-w-9" aria-label="Search places">
              <Search className="h-4 w-4" />
            </button>
          </form>

          {geocode.isPending ? (
            <p className="px-1 py-2 text-xs text-stone-400">Searching…</p>
          ) : null}
          {geocode.data && geocode.data.length ? (
            <div className="mt-2 max-h-40 overflow-y-auto">
              {geocode.data.map((result: GeocodeResult, index: number) => (
                <button
                  key={`${result.latitude}-${result.longitude}-${index}`}
                  type="button"
                  className="flex min-h-11 w-full items-start gap-2 rounded-lg px-2 py-1.5 text-left text-xs transition hover:bg-stone-100 sm:min-h-9 dark:hover:bg-stone-800"
                  onClick={() =>
                    apply(
                      result.display_name || result.name || null,
                      result.latitude,
                      result.longitude,
                      "manual",
                    )
                  }
                >
                  <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-stone-400" />
                  <span className="line-clamp-2">{result.display_name || result.name}</span>
                </button>
              ))}
            </div>
          ) : null}

          <button
            type="button"
            onClick={useBrowserLocation}
            disabled={geoLoading}
            className="mt-2 flex min-h-11 w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-xs font-medium text-teal-700 hover:bg-teal-50 sm:min-h-9 dark:text-teal-300 dark:hover:bg-teal-900/30"
          >
            <Crosshair className="h-4 w-4" />
            {geoLoading ? "Reading location…" : "Use my current location"}
          </button>

          <div className="mt-2 grid grid-cols-2 gap-1.5">
            <input
              value={manualLat}
              onChange={(event) => setManualLat(event.target.value)}
              placeholder="Latitude"
              inputMode="decimal"
              className="input min-h-11 py-1.5 text-xs sm:min-h-9"
            />
            <input
              value={manualLng}
              onChange={(event) => setManualLng(event.target.value)}
              placeholder="Longitude"
              inputMode="decimal"
              className="input min-h-11 py-1.5 text-xs sm:min-h-9"
            />
          </div>
          <div className="mt-1.5 flex gap-1.5">
            <button type="button" onClick={applyManual} className="btn-secondary inline-flex min-h-11 flex-1 items-center justify-center px-2 py-1.5 text-xs sm:min-h-9">
              Set coordinates
            </button>
            <button
              type="button"
              onClick={() => {
                onChange(EMPTY_LOCATION);
                setOpen(false);
              }}
              className="btn-ghost inline-flex min-h-11 items-center justify-center px-2 py-1.5 text-xs sm:min-h-9"
            >
              Clear
            </button>
          </div>
          {error ? <p className="mt-1 text-[11px] text-red-600 dark:text-red-400">{error}</p> : null}
        </div>
      ) : null}
    </div>
  );
}
