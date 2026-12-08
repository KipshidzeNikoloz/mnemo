import { request } from "../http";
import type { MemberOut, SpaceOut } from "../types";

interface SpaceListShape {
  items?: SpaceOut[];
}

export const listSpaces = async (): Promise<SpaceOut[]> => {
  const data = await request<SpaceOut[] | SpaceListShape>("/spaces");
  if (Array.isArray(data)) return data;
  return data?.items ?? [];
};

export const createSpace = (name: string, description?: string | null) =>
  request<SpaceOut>("/spaces", { method: "POST", body: { name, description: description ?? null } });

export const updateSpace = (
  id: string,
  input: { name?: string; description?: string | null },
) => request<SpaceOut>(`/spaces/${encodeURIComponent(id)}`, { method: "PATCH", body: input });

export const deleteSpace = (id: string) =>
  request<void>(`/spaces/${encodeURIComponent(id)}`, { method: "DELETE" });

export const regenerateInviteCode = (id: string) =>
  request<SpaceOut>(`/spaces/${encodeURIComponent(id)}/invite-code/regenerate`, { method: "POST" });

export const joinSpace = (inviteCode: string) =>
  request<SpaceOut>(`/spaces/join/${encodeURIComponent(inviteCode)}`, {
    method: "POST",
  });

export const listMembers = async (spaceId: string): Promise<MemberOut[]> => {
  const data = await request<MemberOut[] | { items?: MemberOut[] }>(
    `/spaces/${encodeURIComponent(spaceId)}/members`,
  );
  if (Array.isArray(data)) return data;
  return data?.items ?? [];
};

export const addMember = (
  spaceId: string,
  identifier /* username or email */: string,
  role: MemberOut["role"],
) =>
  request<MemberOut>(`/spaces/${encodeURIComponent(spaceId)}/members`, {
    method: "POST",
    body: { username_or_email: identifier, role },
  });

export const updateMemberRole = (
  spaceId: string,
  userId: string,
  role: MemberOut["role"],
) =>
  request<MemberOut>(`/spaces/${encodeURIComponent(spaceId)}/members/${encodeURIComponent(userId)}`, {
    method: "PATCH",
    body: { role },
  });

export const removeMember = (spaceId: string, userId: string) =>
  request<void>(`/spaces/${encodeURIComponent(spaceId)}/members/${encodeURIComponent(userId)}`, { method: "DELETE" });
