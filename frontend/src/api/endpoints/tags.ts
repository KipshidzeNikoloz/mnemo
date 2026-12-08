import { request } from "../http";
import type { CommentOut, TagOut } from "../types";

interface CommentListShape {
  items?: CommentOut[];
}

export const getComments = async (noteId: string): Promise<CommentOut[]> => {
  const data = await request<CommentOut[] | CommentListShape>(`/notes/${encodeURIComponent(noteId)}/comments`);
  if (Array.isArray(data)) return data;
  return data?.items ?? [];
};

export const createComment = (noteId: string, body: string) =>
  request<CommentOut>(`/notes/${encodeURIComponent(noteId)}/comments`, { method: "POST", body: { body } });

export const updateComment = (commentId: string, body: string) =>
  request<CommentOut>(`/comments/${encodeURIComponent(commentId)}`, { method: "PATCH", body: { body } });

export const deleteComment = (commentId: string) =>
  request<void>(`/comments/${encodeURIComponent(commentId)}`, { method: "DELETE" });

interface TagListShape {
  items?: TagOut[];
}

export const listTags = async (
  spaceId?: string | null,
  q?: string,
): Promise<TagOut[]> => {
  const data = await request<TagOut[] | TagListShape>("/tags", {
    query: { space_id: spaceId ?? undefined, q },
  });
  if (Array.isArray(data)) return data;
  return data?.items ?? [];
};

export const createTag = (name: string, color?: string | null, spaceId?: string | null) =>
  request<TagOut>("/tags", {
    method: "POST",
    body: { name, color: color ?? null, space_id: spaceId ?? null },
  });

export const updateTag = (id: string, input: { name?: string; color?: string | null }) =>
  request<TagOut>(`/tags/${encodeURIComponent(id)}`, { method: "PATCH", body: input });

export const deleteTag = (id: string) =>
  request<void>(`/tags/${encodeURIComponent(id)}`, { method: "DELETE" });
