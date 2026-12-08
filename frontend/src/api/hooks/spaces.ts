import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  addMember,
  createSpace,
  deleteSpace,
  joinSpace,
  listMembers,
  listSpaces,
  regenerateInviteCode,
  removeMember,
  updateMemberRole,
  updateSpace,
} from "../endpoints/spaces";
import { invalidateNoteData, queryKeys } from "./shared";

export function useSpaces(enabled = true) {
  return useQuery({
    queryKey: queryKeys.spaces,
    queryFn: listSpaces,
    enabled,
    staleTime: 30_000,
  });
}

export function useMembers(spaceId: string | null) {
  return useQuery({
    queryKey: queryKeys.members(spaceId ?? ""),
    queryFn: () => listMembers(spaceId as string),
    enabled: Boolean(spaceId),
  });
}

export function useCreateSpace() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ name, description }: { name: string; description?: string | null }) =>
      createSpace(name, description),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: queryKeys.spaces });
    },
  });
}

export function useUpdateSpace() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({
      id,
      input,
    }: {
      id: string;
      input: { name?: string; description?: string | null };
    }) => updateSpace(id, input),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: queryKeys.spaces });
    },
  });
}

export function useDeleteSpace() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => deleteSpace(id),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: queryKeys.spaces });
      invalidateNoteData(qc);
    },
  });
}

export function useRegenerateInvite() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => regenerateInviteCode(id),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: queryKeys.spaces });
    },
  });
}

export function useJoinSpace() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (code: string) => joinSpace(code),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: queryKeys.spaces });
    },
  });
}

export function useAddMember(spaceId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ identifier, role }: { identifier: string; role: "owner" | "editor" | "viewer" }) =>
      addMember(spaceId, identifier, role),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: queryKeys.members(spaceId) });
      void qc.invalidateQueries({ queryKey: queryKeys.spaces });
    },
  });
}

export function useUpdateMemberRole(spaceId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ userId, role }: { userId: string; role: "owner" | "editor" | "viewer" }) =>
      updateMemberRole(spaceId, userId, role),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: queryKeys.members(spaceId) });
    },
  });
}

export function useRemoveMember(spaceId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (userId: string) => removeMember(spaceId, userId),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: queryKeys.members(spaceId) });
      void qc.invalidateQueries({ queryKey: queryKeys.spaces });
    },
  });
}
