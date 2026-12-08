import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  applyReview,
  dismissReview,
  getJobs,
  getReviews,
  retryJob,
} from "../endpoints/jobs";
import type { SuggestionApplyInput } from "../types";
import { invalidateNoteData, queryKeys } from "./shared";

export function useJobs() {
  return useQuery({
    queryKey: queryKeys.jobs,
    queryFn: getJobs,
    refetchInterval: (query) => {
      const jobs = Array.isArray(query.state.data) ? query.state.data : [];
      const active = jobs.some(
        (job) => job.status === "queued" || job.status === "running",
      );
      return active ? 2500 : 30_000;
    },
  });
}

export function useReviews(spaceId?: string | null) {
  return useQuery({
    queryKey: queryKeys.reviews(spaceId),
    queryFn: () => getReviews(spaceId),
    refetchOnWindowFocus: true,
  });
}

export function useRetryJob() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (jobId: string) => retryJob(jobId),
    onSuccess: () => invalidateNoteData(qc),
  });
}

export function useApplyReview() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ noteId, payload }: { noteId: string; payload: SuggestionApplyInput }) =>
      applyReview(noteId, payload),
    onSuccess: () => invalidateNoteData(qc),
  });
}

export function useDismissReview() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (noteId: string) => dismissReview(noteId),
    onSuccess: () => invalidateNoteData(qc),
  });
}
