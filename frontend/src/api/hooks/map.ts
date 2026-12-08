import { useMutation, useQuery } from "@tanstack/react-query";
import {
  geocode,
  getCalendar,
  getCalendarDay,
  getMapNotes,
  type MapFilters,
} from "../endpoints/map";
import { queryKeys } from "./shared";

export function useCalendar(month: string, spaceId?: string | null) {
  return useQuery({
    queryKey: queryKeys.calendar(month, spaceId),
    queryFn: () => getCalendar(month, spaceId),
    staleTime: 15_000,
  });
}

export function useCalendarDay(date: string | null, spaceId?: string | null) {
  return useQuery({
    queryKey: queryKeys.calendarDay(date ?? "", spaceId),
    queryFn: () => getCalendarDay(date as string, spaceId),
    enabled: Boolean(date),
  });
}

export function useMapNotes(filters: MapFilters, enabled = true) {
  return useQuery({
    queryKey: queryKeys.map(filters),
    queryFn: () => getMapNotes(filters),
    enabled,
    staleTime: 15_000,
  });
}

export function useGeocode() {
  return useMutation({ mutationFn: (query: string) => geocode(query) });
}
