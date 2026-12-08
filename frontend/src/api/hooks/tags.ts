import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  createComment,
  createTag,
  deleteComment,
  deleteTag,
  getComments,
  listTags,
  updateComment,
  updateTag,
} from "../endpoints/tags";
import type { CommentOut } from "../types";
import { invalidateCommentData, invalidateNoteData, queryKeys } from "./shared";

export function useTags(spaceId?: string | null, q?: string) {
  return useQuery({
    queryKey: queryKeys.tags(spaceId, q),
    queryFn: () => listTags(spaceId, q),
    staleTime: 20_000,
  });
}

export function useComments(noteId: string | null) {
  return useQuery({
    queryKey: queryKeys.comments(noteId ?? ""),
    queryFn: () => getComments(noteId as string),
    enabled: Boolean(noteId),
  });
}

export function useCreateComment(noteId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: string) => createComment(noteId, body),
    onSuccess: (comment: CommentOut) => {
      qc.setQueryData<CommentOut[]>(queryKeys.comments(noteId), (old) =>
        old ? [...old, comment] : [comment],
      );
      invalidateCommentData(qc);
    },
  });
}

export function useUpdateComment(noteId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: string }) =>
      updateComment(id, body),
    onSuccess: (updated) => {
      qc.setQueryData<CommentOut[]>(queryKeys.comments(noteId), (old) =>
        old?.map((comment) => (comment.id === updated.id ? updated : comment)),
      );
    },
  });
}

export function useDeleteComment(noteId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => deleteComment(id),
    onSuccess: (_data, id) => {
      qc.setQueryData<CommentOut[]>(queryKeys.comments(noteId), (old) =>
        old?.filter((comment) => comment.id !== id),
      );
      invalidateCommentData(qc);
    },
  });
}

export function useCreateTag() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({
      name,
      color,
      spaceId,
    }: {
      name: string;
      color?: string | null;
      spaceId?: string | null;
    }) => createTag(name, color ?? null, spaceId ?? null),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["tags"] });
    },
  });
}

export function useUpdateTag() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({
      id,
      input,
    }: {
      id: string;
      input: { name?: string; color?: string | null };
    }) => updateTag(id, input),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["tags"] });
      invalidateNoteData(qc);
    },
  });
}

export function useDeleteTag() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => deleteTag(id),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["tags"] });
      invalidateNoteData(qc);
    },
  });
}
