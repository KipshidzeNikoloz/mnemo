import { buildQuery, request } from "../http";
import type { JobOut, NoteOut, ReviewListResponse, SuggestionApplyInput } from "../types";

export const getJobs = () => request<JobOut[]>("/jobs");

export const retryJob = (jobId: string) =>
  request<JobOut>(`/jobs/${encodeURIComponent(jobId)}/retry`, { method: "POST" });

export const getReviews = (spaceId?: string | null) =>
  request<ReviewListResponse>(`/reviews${buildQuery({ space_id: spaceId })}`);

export const applyReview = (noteId: string, payload: SuggestionApplyInput) =>
  request<NoteOut>(`/notes/${encodeURIComponent(noteId)}/review/apply`, { method: "POST", body: payload });

export const dismissReview = (noteId: string) =>
  request<{ ok: boolean }>(`/notes/${encodeURIComponent(noteId)}/review/dismiss`, { method: "POST" });
