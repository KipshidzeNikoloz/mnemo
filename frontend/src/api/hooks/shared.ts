import type { QueryClient } from "@tanstack/react-query";
import type { AttachmentListParams, TrashListParams } from "../endpoints/notes";
import type { MapFilters } from "../endpoints/map";
import type { NoteListParams } from "../types";

export const queryKeys = {
  me: ["me"] as const,
  sessions: ["sessions"] as const,
  spaces: ["spaces"] as const,
  members: (spaceId: string) => ["spaces", spaceId, "members"] as const,
  tags: (spaceId?: string | null, q?: string) =>
    ["tags", spaceId ?? "personal", q ?? ""] as const,
  feed: (params: NoteListParams) => ["notes", params] as const,
  trash: (params: TrashListParams) => ["trash", params] as const,
  note: (id: string) => ["note", id] as const,
  comments: (noteId: string) => ["comments", noteId] as const,
  calendar: (month: string, spaceId?: string | null) =>
    ["calendar", month, spaceId ?? "personal"] as const,
  calendarDay: (date: string, spaceId?: string | null) =>
    ["calendar-day", date, spaceId ?? "personal"] as const,
  map: (filters: MapFilters) => ["map", filters] as const,
  aiSettings: ["ai-settings"] as const,
  serverAISettings: ["server-ai-settings"] as const,
  adminStats: ["admin-stats"] as const,
  adminSettings: ["admin-settings"] as const,
  adminUsers: ["admin-users"] as const,
  adminInvites: ["admin-invites"] as const,
  jobs: ["jobs"] as const,
  reviews: (spaceId?: string | null) =>
    ["reviews", spaceId ?? "all"] as const,
  telegram: ["telegram"] as const,
  attachments: (params: AttachmentListParams) => ["attachments", params] as const,
};

export function invalidateCommentData(qc: QueryClient): void {
  void qc.invalidateQueries({ queryKey: ["notes"] });
  void qc.invalidateQueries({ queryKey: ["note"] });
}

export function invalidateNoteData(qc: QueryClient): void {
  invalidateCommentData(qc);
  void qc.invalidateQueries({ queryKey: ["reviews"] });
  void qc.invalidateQueries({ queryKey: ["jobs"] });
  void qc.invalidateQueries({ queryKey: ["calendar"] });
  void qc.invalidateQueries({ queryKey: ["calendar-day"] });
  void qc.invalidateQueries({ queryKey: ["map"] });
  void qc.invalidateQueries({ queryKey: ["attachments"] });
}
