import { request } from "../http";
import type {
  AttachmentKind,
  AttachmentListResponse,
  DeleteNoteResult,
  FeedResponse,
  NoteCreateInput,
  NoteListParams,
  NoteOut,
  NoteUpdateInput,
} from "../types";

export const listNotes = (params: NoteListParams = {}) =>
  request<FeedResponse>("/notes", {
    query: {
      space_id: params.space_id ?? undefined,
      q: params.q,
      tags: params.tags,
      date_from: params.date_from,
      date_to: params.date_to,
      voice: params.voice,
      media: params.media,
      needs_review: params.needs_review,
      pinned: params.pinned,
      has_location: params.has_location,
      include_pinned: params.include_pinned,
      cursor: params.cursor ?? undefined,
      limit: params.limit,
      page: params.page,
      per_page: params.per_page,
    },
  });

export const getNote = (id: string) => request<NoteOut>(`/notes/${encodeURIComponent(id)}`);

export const createNote = async (
  input: NoteCreateInput,
  files: File[] = [],
): Promise<NoteOut> => {
  if (files.length) {
    const form = new FormData();
    form.append("payload", JSON.stringify(input));
    for (const file of files) form.append("files", file, file.name);
    return request<NoteOut>("/notes", { method: "POST", body: form });
  }
  return request<NoteOut>("/notes", { method: "POST", body: input });
};

export const updateNote = (id: string, input: NoteUpdateInput) =>
  request<NoteOut>(`/notes/${encodeURIComponent(id)}`, { method: "PATCH", body: input });

export const deleteNote = (id: string) =>
  request<DeleteNoteResult>(`/notes/${encodeURIComponent(id)}`, { method: "DELETE" });

export interface TrashListParams {
  space_id?: string | null;
  page?: number;
  per_page?: number;
}

export const listTrash = (params: TrashListParams = {}) =>
  request<FeedResponse>("/notes/trash", {
    query: {
      space_id: params.space_id ?? undefined,
      page: params.page,
      per_page: params.per_page,
    },
  });

export const restoreNote = (id: string) =>
  request<NoteOut>(`/notes/${encodeURIComponent(id)}/restore`, { method: "POST" });

export const permanentDeleteNote = (id: string) =>
  request<{ ok: true }>(`/notes/${encodeURIComponent(id)}/permanent`, { method: "DELETE" });

export const uploadAttachments = (noteId: string, files: File[]) => {
  const form = new FormData();
  for (const file of files) form.append("files", file, file.name);
  return request<{ attachments?: unknown } | NoteOut>(`/notes/${encodeURIComponent(noteId)}/attachments`, {
    method: "POST",
    body: form,
  });
};

export const reprocessNote = (noteId: string, tasks?: string[]) =>
  request<NoteOut>(`/notes/${encodeURIComponent(noteId)}/reprocess`, {
    method: "POST",
    body: tasks?.length ? { tasks } : undefined,
  });

export interface AddNoteTagInput {
  tag_id?: string;
  name?: string;
  color?: string | null;
}

export const addNoteTag = (noteId: string, input: AddNoteTagInput) =>
  request<NoteOut>(`/notes/${encodeURIComponent(noteId)}/tags`, { method: "POST", body: input });

export const removeNoteTag = (noteId: string, tagId: string) =>
  request<NoteOut>(`/notes/${encodeURIComponent(noteId)}/tags/${encodeURIComponent(tagId)}`, { method: "DELETE" });

export const deleteAttachment = (attachmentId: string) =>
  request<void>(`/attachments/${encodeURIComponent(attachmentId)}`, { method: "DELETE" });

export interface AttachmentListParams {
  space_id?: string | null;
  kind?: AttachmentKind;
}

export const listAttachments = (params: AttachmentListParams = {}) =>
  request<AttachmentListResponse>("/attachments", {
    query: {
      space_id: params.space_id ?? undefined,
      kind: params.kind,
    },
  });
