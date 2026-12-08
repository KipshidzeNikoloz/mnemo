import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  addNoteTag,
  createNote,
  deleteAttachment,
  deleteNote,
  getNote,
  listAttachments,
  listNotes,
  listTrash,
  permanentDeleteNote,
  reprocessNote,
  restoreNote,
  updateNote,
  uploadAttachments,
  removeNoteTag,
  type AddNoteTagInput,
  type AttachmentListParams,
  type TrashListParams,
} from "../endpoints/notes";
import type { NoteCreateInput, NoteListParams, NoteUpdateInput } from "../types";
import { invalidateNoteData, queryKeys } from "./shared";

export function useFeed(params: NoteListParams) {
  return useQuery({
    queryKey: queryKeys.feed(params),
    queryFn: () => listNotes(params),
    refetchOnWindowFocus: true,
    refetchInterval: (query) => {
      const items = query.state.data?.items ?? [];
      const active = items.some(
        (note) =>
          note.active_job?.status === "queued" || note.active_job?.status === "running",
      );
      return active ? 2500 : 30_000;
    },
  });
}

export function useTrash(params: TrashListParams = {}) {
  return useQuery({
    queryKey: queryKeys.trash(params),
    queryFn: () => listTrash(params),
  });
}

export function useNote(id: string | null) {
  return useQuery({
    queryKey: queryKeys.note(id ?? ""),
    queryFn: () => getNote(id as string),
    enabled: Boolean(id),
    refetchInterval: (query) => {
      const job = query.state.data?.active_job;
      return job && (job.status === "queued" || job.status === "running") ? 2500 : false;
    },
  });
}

export function useAttachments(params: AttachmentListParams = {}) {
  return useQuery({
    queryKey: queryKeys.attachments(params),
    queryFn: () => listAttachments(params),
    staleTime: 15_000,
  });
}

export function useCreateNote() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ input, files }: { input: NoteCreateInput; files?: File[] }) =>
      createNote(input, files ?? []),
    onSuccess: () => invalidateNoteData(qc),
  });
}

export function useUpdateNote() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, input }: { id: string; input: NoteUpdateInput }) =>
      updateNote(id, input),
    onSuccess: (note) => {
      qc.setQueryData(queryKeys.note(note.id), note);
      invalidateNoteData(qc);
    },
  });
}

export function usePinNote() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, pinned }: { id: string; pinned: boolean }) =>
      updateNote(id, { pinned }),
    onSuccess: (note) => {
      qc.setQueryData(queryKeys.note(note.id), note);
      invalidateNoteData(qc);
    },
  });
}

export function useDeleteNote() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => deleteNote(id),
    onSuccess: (_data, id) => {
      qc.removeQueries({ queryKey: queryKeys.note(id) });
      invalidateNoteData(qc);
      void qc.invalidateQueries({ queryKey: ["trash"] });
    },
  });
}

export function useRestoreNote() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => restoreNote(id),
    onSuccess: (note) => {
      qc.setQueryData(queryKeys.note(note.id), note);
      invalidateNoteData(qc);
      void qc.invalidateQueries({ queryKey: ["trash"] });
    },
  });
}

export function usePermanentDeleteNote() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => permanentDeleteNote(id),
    onSuccess: (_data, id) => {
      qc.removeQueries({ queryKey: queryKeys.note(id) });
      invalidateNoteData(qc);
      void qc.invalidateQueries({ queryKey: ["trash"] });
    },
  });
}

export function useUploadAttachments() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ noteId, files }: { noteId: string; files: File[] }) =>
      uploadAttachments(noteId, files),
    onSuccess: (_data, variables) => {
      void qc.invalidateQueries({ queryKey: queryKeys.note(variables.noteId) });
      invalidateNoteData(qc);
    },
  });
}

export function useDeleteAttachment() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (attachmentId: string) => deleteAttachment(attachmentId),
    onSuccess: () => invalidateNoteData(qc),
  });
}

export function useReprocessNote() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, tasks }: { id: string; tasks?: string[] }) =>
      reprocessNote(id, tasks),
    onSuccess: () => invalidateNoteData(qc),
  });
}

export function useAddNoteTag() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({
      noteId,
      ...input
    }: { noteId: string } & AddNoteTagInput) => addNoteTag(noteId, input),
    onSuccess: (note) => {
      qc.setQueryData(queryKeys.note(note.id), note);
      invalidateNoteData(qc);
      void qc.invalidateQueries({ queryKey: ["tags"] });
    },
  });
}

export function useRemoveNoteTag() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ noteId, tagId }: { noteId: string; tagId: string }) =>
      removeNoteTag(noteId, tagId),
    onSuccess: (note) => {
      qc.setQueryData(queryKeys.note(note.id), note);
      invalidateNoteData(qc);
      void qc.invalidateQueries({ queryKey: ["tags"] });
    },
  });
}
