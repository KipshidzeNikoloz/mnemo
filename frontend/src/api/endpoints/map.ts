import { request } from "../http";
import type {
  CalendarDayDetailOut,
  CalendarMonthOut,
  GeocodeResult,
  MapNotesResponse,
  NoteOut,
} from "../types";

interface RawCalendarDay {
  date?: string;
  day?: string;
  has_entries?: boolean;
  has_notes?: boolean;
  has_refs?: boolean;
  has_references?: boolean;
  entry_count?: number;
  note_count?: number;
  ref_count?: number;
}

interface RawCalendarMonth {
  month?: string;
  days?: RawCalendarDay[];
}

export const getCalendar = async (
  month: string,
  spaceId?: string | null,
): Promise<CalendarMonthOut> => {
  const data = await request<RawCalendarMonth>("/calendar", {
    query: { month, space_id: spaceId ?? undefined },
  });
  const days = (data?.days ?? []).map((day) => {
    const entryCount = day.entry_count ?? day.note_count ?? 0;
    const refCount = day.ref_count ?? 0;
    return {
      date: day.date ?? day.day ?? "",
      has_entries: day.has_entries ?? day.has_notes ?? entryCount > 0,
      has_refs: day.has_refs ?? day.has_references ?? refCount > 0,
      entry_count: entryCount,
      ref_count: refCount,
    };
  });
  return { month: data?.month ?? month, days };
};

interface RawCalendarDayDetail {
  date?: string;
  entries?: NoteOut[];
  references?: NoteOut[];
  referenced?: NoteOut[];
  notes?: NoteOut[];
  refs?: NoteOut[];
}

export const getCalendarDay = async (
  date: string,
  spaceId?: string | null,
): Promise<CalendarDayDetailOut> => {
  const data = await request<RawCalendarDayDetail>("/calendar/day", {
    query: { date, space_id: spaceId ?? undefined },
  });
  return {
    date: data?.date ?? date,
    entries: data?.entries ?? data?.notes ?? [],
    referenced: data?.references ?? data?.referenced ?? data?.refs ?? [],
  };
};

export interface MapFilters {
  space_id?: string | null;
  tag?: string;
  date_from?: string;
  date_to?: string;
}

export const getMapNotes = (filters: MapFilters = {}) =>
  request<MapNotesResponse>("/map/notes", {
    query: {
      space_id: filters.space_id ?? undefined,
      tag: filters.tag,
      date_from: filters.date_from,
      date_to: filters.date_to,
    },
  });

interface RawGeocodeResult {
  display_name?: string;
  name?: string;
  lat?: number | string;
  lon?: number | string;
  latitude?: number;
  longitude?: number;
}

export const geocode = async (query: string): Promise<GeocodeResult[]> => {
  const data = await request<
    RawGeocodeResult[] | { items?: RawGeocodeResult[]; results?: RawGeocodeResult[] }
  >("/geocode", { query: { q: query } });
  const rows = Array.isArray(data) ? data : (data?.items ?? data?.results ?? []);
  return rows
    .map((row) => ({
      display_name: row.display_name ?? "",
      name: row.name,
      latitude: Number(row.latitude ?? row.lat),
      longitude: Number(row.longitude ?? row.lon),
    }))
    .filter(
      (row) => Number.isFinite(row.latitude) && Number.isFinite(row.longitude),
    );
};
