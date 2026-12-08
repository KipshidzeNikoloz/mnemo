import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { createPortal } from "react-dom";
import { Link } from "react-router-dom";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import "leaflet.markercluster/dist/MarkerCluster.css";
import "leaflet.markercluster/dist/MarkerCluster.Default.css";
import "leaflet.markercluster";
import { MapPinned } from "lucide-react";
import { queryKeys, useTags } from "../../api/queries";
import { getMapNotes, type MapFilters } from "../../api/client";
import { useSpace } from "../../context/SpaceContext";
import { PageLoader } from "../../components/ui/Feedback";
import { formatEntryDate } from "../../lib/utils";

type LeafletHost = HTMLDivElement & { _leaflet_id?: number };

function clearLeafletStamp(container: HTMLDivElement): void {
  // Leaflet stamps the DOM node; React 19 StrictMode can remount before it is cleared.
  const host: LeafletHost = container;
  delete host._leaflet_id;
}

/** Convert a Markdown snippet into readable plain text for Leaflet popups. */
function stripMarkdown(value: string): string {
  return value
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/~~~[\s\S]*?~~~/g, " ")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(
      /\[\[note:[0-9a-zA-Z-]+(?:\|([^\]]+))?\]\]/g,
      (_match, label: string | undefined) => label || "linked note",
    )
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/\/date\s+([^\n]+)/g, "$1")
    .replace(/^#{1,6}\s+/gm, "")
    .replace(/^>\s?/gm, "")
    .replace(/^\s*[-*+]\s+(?:\[[ xX]\]\s*)?/gm, "")
    .replace(/^\s*\d+\.\s+/gm, "")
    .replace(/(\*\*|__)(.*?)\1/g, "$2")
    .replace(/(\*|_)(.*?)\1/g, "$2")
    .replace(/~~(.*?)~~/g, "$1")
    .replace(/<[^>]+>/g, " ")
    .replace(/[*_~`#>]+/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

export function MapPage() {
  const { selectedSpaceId } = useSpace();
  const { data: tags = [] } = useTags(selectedSpaceId);
  const [tag, setTag] = useState("");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [openPopup, setOpenPopup] = useState<{
    noteId: string;
    host: HTMLDivElement;
    popup: L.Popup;
  } | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const clusterRef = useRef<L.MarkerClusterGroup | null>(null);

  const invalidDateRange = Boolean(dateFrom && dateTo && dateFrom > dateTo);

  const filters = useMemo<MapFilters>(
    () => ({
      space_id: selectedSpaceId ?? undefined,
      tag: tag || undefined,
      date_from: invalidDateRange ? undefined : dateFrom || undefined,
      date_to: invalidDateRange ? undefined : dateTo || undefined,
    }),
    [selectedSpaceId, tag, dateFrom, dateTo, invalidDateRange],
  );

  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: queryKeys.map(filters),
    queryFn: () => getMapNotes(filters),
    enabled: !invalidDateRange,
    staleTime: 15_000,
  });

  useEffect(() => {
    const container = containerRef.current;
    if (!container || mapRef.current) return;
    clearLeafletStamp(container);
    const map = L.map(container, {
      center: [20, 0],
      zoom: 2,
      zoomControl: true,
      attributionControl: true,
    });
    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 19,
      attribution:
        '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
    }).addTo(map);
    const cluster = L.markerClusterGroup({
      maxClusterRadius: 48,
      showCoverageOnHover: false,
      spiderfyOnMaxZoom: true,
    });
    map.addLayer(cluster);
    mapRef.current = map;
    clusterRef.current = cluster;
    const resizeTimer = window.setTimeout(() => map.invalidateSize(), 150);
    return () => {
      window.clearTimeout(resizeTimer);
      map.remove();
      mapRef.current = null;
      clusterRef.current = null;
    };
  }, []);

  const notes = useMemo(
    () => (invalidDateRange ? [] : (data?.items ?? [])),
    [data, invalidDateRange],
  );

  useEffect(() => {
    const map = mapRef.current;
    const cluster = clusterRef.current;
    if (!map || !cluster) return;
    cluster.clearLayers();
    setOpenPopup(null);
    if (!notes.length) return;
    const bounds = L.latLngBounds([]);
    for (const note of notes) {
      const latitude = Number(note.latitude);
      const longitude = Number(note.longitude);
      if (Number.isNaN(latitude) || Number.isNaN(longitude)) continue;
      const marker = L.marker([latitude, longitude], {
        icon: L.divIcon({
          className: "journal-marker",
          html: '<span style="display:block;width:14px;height:14px;border-radius:9999px;background:#0f766e;border:2px solid #fff;box-shadow:0 1px 3px rgba(0,0,0,.35)"></span>',
          iconSize: [14, 14],
          iconAnchor: [7, 7],
        }),
        title: stripMarkdown(note.title ?? "") || formatEntryDate(note.entry_date),
      });

      const popup = document.createElement("div");
      popup.style.minWidth = "190px";
      popup.style.maxWidth = "240px";
      popup.style.fontFamily = "inherit";

      if (note.thumb_url) {
        const thumb = document.createElement("img");
        thumb.src = note.thumb_url;
        thumb.alt = "";
        thumb.style.cssText =
          "width:100%;height:80px;object-fit:cover;border-radius:8px;margin-bottom:8px";
        popup.appendChild(thumb);
      }

      const date = document.createElement("div");
      date.style.cssText = "font-size:11px;color:#78716c;margin-bottom:2px";
      date.textContent = formatEntryDate(note.entry_date);
      popup.appendChild(date);

      const heading = document.createElement("strong");
      heading.style.cssText = "font-size:13px;display:block;margin-bottom:3px";
      heading.textContent = stripMarkdown(note.title ?? "") || "Untitled note";
      popup.appendChild(heading);

      const snippetText = stripMarkdown(note.snippet ?? "").slice(0, 160);
      if (snippetText) {
        const snippet = document.createElement("p");
        snippet.style.cssText = "font-size:12px;color:#57534e;margin:0 0 8px";
        snippet.textContent = snippetText;
        popup.appendChild(snippet);
      }

      const linkHost = document.createElement("div");
      popup.appendChild(linkHost);

      marker.bindPopup(popup);
      const popupLayer = marker.getPopup();
      marker.on("popupopen", () => {
        if (popupLayer) {
          setOpenPopup({ noteId: note.id, host: linkHost, popup: popupLayer });
        }
      });
      marker.on("popupclose", () => {
        setOpenPopup((current) => (current?.host === linkHost ? null : current));
      });

      cluster.addLayer(marker);
      bounds.extend([latitude, longitude]);
    }
    if (bounds.isValid()) {
      map.fitBounds(bounds.pad(0.25), { maxZoom: 13 });
    }
    map.invalidateSize();
  }, [notes]);

  useLayoutEffect(() => {
    openPopup?.popup.update();
  }, [openPopup]);

  return (
    <div className="space-y-4 pb-16 lg:pb-0">
      <div>
        <h1 className="font-serif text-2xl font-semibold text-stone-900 dark:text-stone-50">Map</h1>
        <p className="text-sm text-stone-500 dark:text-stone-400">
          Places your notes were written, clustered by location.
        </p>
      </div>

      <div className="card flex flex-wrap items-end gap-2 p-3">
        <div className="min-w-[10rem]">
          <label className="label" htmlFor="map-tag">
            Tag
          </label>
          <select
            id="map-tag"
            value={tag}
            onChange={(event) => setTag(event.target.value)}
            className="input py-1.5 text-sm"
          >
            <option value="">All tags</option>
            {tags.map((item) => (
              <option key={item.id} value={item.slug}>
                #{item.name}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="label" htmlFor="map-from">
            From
          </label>
          <input
            id="map-from"
            type="date"
            value={dateFrom}
            onChange={(event) => setDateFrom(event.target.value)}
            className="input py-1.5 text-sm"
          />
        </div>
        <div>
          <label className="label" htmlFor="map-to">
            To
          </label>
          <input
            id="map-to"
            type="date"
            value={dateTo}
            onChange={(event) => setDateTo(event.target.value)}
            className="input py-1.5 text-sm"
          />
        </div>
        {invalidDateRange ? (
          <div
            role="alert"
            className="flex w-full flex-wrap items-center gap-2 text-xs text-red-700 dark:text-red-300"
          >
            <span>From date must be on or before To date.</span>
            <button
              type="button"
              className="btn-secondary px-2 py-1 text-xs"
              onClick={() => {
                setDateFrom("");
                setDateTo("");
              }}
            >
              Clear dates
            </button>
          </div>
        ) : null}
        <div className="ml-auto text-xs text-stone-400">
          {data && !invalidDateRange
            ? `${notes.length} located note${notes.length === 1 ? "" : "s"}`
            : null}
        </div>
      </div>

      <div className="relative isolate z-0 h-[60vh] min-h-[22rem] overflow-hidden rounded-2xl border border-stone-200 dark:border-stone-800">
        <div ref={containerRef} className="journal-map h-full w-full" />
        {openPopup
          ? createPortal(
              <Link
                to={`/notes/${openPopup.noteId}`}
                className="text-[12px] font-semibold text-teal-700 hover:underline dark:text-teal-300"
              >
                Open note →
              </Link>,
              openPopup.host,
            )
          : null}
        {isLoading ? (
          <div className="absolute inset-0 z-10 flex items-center justify-center bg-white/70 backdrop-blur-[1px] dark:bg-stone-900/70">
            <PageLoader label="Loading locations" />
          </div>
        ) : null}
        {!invalidDateRange && isError ? (
          <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-2 bg-white/80 dark:bg-stone-900/80">
            <p className="text-sm text-stone-600 dark:text-stone-300">Could not load map notes.</p>
            <button type="button" className="btn-secondary" onClick={() => void refetch()}>
              Retry
            </button>
          </div>
        ) : null}
        {!invalidDateRange && !isLoading && !isError && !notes.length ? (
          <div className="pointer-events-none absolute inset-0 z-10 flex flex-col items-center justify-center gap-1 text-center">
            <MapPinned className="h-8 w-8 text-stone-300 dark:text-stone-600" />
            <p className="text-sm font-medium text-stone-600 dark:text-stone-300">
              No located notes
            </p>
            <p className="text-xs text-stone-400">
              Add a location to a note to see it here.
            </p>
          </div>
        ) : null}
      </div>
    </div>
  );
}
