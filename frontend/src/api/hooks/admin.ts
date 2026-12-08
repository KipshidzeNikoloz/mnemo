import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  createAdminInvite,
  createUserResetToken,
  deleteAdminUser,
  fetchServerAIModels,
  getAdminSettings,
  getAdminStats,
  getServerAISettings,
  listAdminInvites,
  listAdminUsers,
  revokeAdminInvite,
  testServerAIProvider,
  updateAdminSettings,
  updateAdminUser,
  updateServerAISettings,
} from "../endpoints/admin";
import type {
  AdminSettings,
  AdminSettingsUpdate,
  AdminUserUpdate,
  AIProviderModelsInput,
  AIProviderTestInput,
  RegistrationInviteCreate,
  ServerAISettingsOut,
  ServerAISettingsUpdate,
} from "../types";
import { queryKeys } from "./shared";

export function useAdminStats() {
  return useQuery({
    queryKey: queryKeys.adminStats,
    queryFn: getAdminStats,
    refetchInterval: 30_000,
  });
}

export function useAdminSettings() {
  return useQuery({
    queryKey: queryKeys.adminSettings,
    queryFn: getAdminSettings,
    staleTime: 30_000,
  });
}

export function useServerAISettings() {
  return useQuery({
    queryKey: queryKeys.serverAISettings,
    queryFn: getServerAISettings,
    staleTime: 30_000,
  });
}

export function useUpdateServerAISettings() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: ServerAISettingsUpdate) => updateServerAISettings(input),
    onSuccess: (settings: ServerAISettingsOut) => {
      qc.setQueryData(queryKeys.serverAISettings, settings);
      void qc.invalidateQueries({ queryKey: queryKeys.aiSettings });
    },
  });
}

export function useTestServerAIProvider() {
  return useMutation({
    mutationFn: (input: AIProviderTestInput) => testServerAIProvider(input),
  });
}

export function useFetchServerAIModels() {
  return useMutation({
    mutationFn: (input: AIProviderModelsInput) => fetchServerAIModels(input),
  });
}

export function useAdminUsers() {
  return useQuery({
    queryKey: queryKeys.adminUsers,
    queryFn: listAdminUsers,
    staleTime: 15_000,
  });
}

export function useAdminInvites() {
  return useQuery({
    queryKey: queryKeys.adminInvites,
    queryFn: listAdminInvites,
    staleTime: 15_000,
  });
}

export function useUpdateAdminSettings() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: AdminSettingsUpdate) => updateAdminSettings(input),
    onSuccess: (settings: AdminSettings) => {
      qc.setQueryData(queryKeys.adminSettings, settings);
    },
  });
}

export function useUpdateAdminUser() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, input }: { id: string; input: AdminUserUpdate }) =>
      updateAdminUser(id, input),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: queryKeys.adminUsers });
    },
  });
}

export function useDeleteAdminUser() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => deleteAdminUser(id),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: queryKeys.adminUsers });
      void qc.invalidateQueries({ queryKey: queryKeys.adminInvites });
      void qc.invalidateQueries({ queryKey: queryKeys.adminStats });
    },
  });
}

export function useCreateUserResetToken() {
  return useMutation({
    mutationFn: (id: string) => createUserResetToken(id),
  });
}

export function useCreateAdminInvite() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: RegistrationInviteCreate) => createAdminInvite(input),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: queryKeys.adminInvites });
    },
  });
}

export function useRevokeAdminInvite() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => revokeAdminInvite(id),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: queryKeys.adminInvites });
    },
  });
}
