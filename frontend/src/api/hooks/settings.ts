import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  createTelegramPairCode,
  fetchAIModels,
  getAISettings,
  getTelegramStatus,
  removeTelegramBot,
  saveTelegramBot,
  testAIProvider,
  unlinkTelegram,
  updateAISettings,
} from "../endpoints/settings";
import type {
  AISettingsOut,
  AISettingsUpdate,
  AIProviderModelsInput,
  AIProviderTestInput,
} from "../types";
import { queryKeys } from "./shared";

export function useAISettings() {
  return useQuery({
    queryKey: queryKeys.aiSettings,
    queryFn: getAISettings,
    staleTime: 30_000,
  });
}

export function useTelegramStatus() {
  return useQuery({
    queryKey: queryKeys.telegram,
    queryFn: getTelegramStatus,
    staleTime: 20_000,
  });
}

export function useUpdateAISettings() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: AISettingsUpdate) => updateAISettings(input),
    onSuccess: (settings: AISettingsOut) => {
      qc.setQueryData(queryKeys.aiSettings, settings);
    },
  });
}

export function useTestAIProvider() {
  return useMutation({
    mutationFn: (input: AIProviderTestInput) => testAIProvider(input),
  });
}

export function useFetchAIModels() {
  return useMutation({
    mutationFn: (input: AIProviderModelsInput) => fetchAIModels(input),
  });
}

export function usePairTelegram() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: createTelegramPairCode,
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: queryKeys.telegram });
    },
  });
}

export function useUnlinkTelegram() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: unlinkTelegram,
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: queryKeys.telegram });
      void qc.invalidateQueries({ queryKey: queryKeys.me });
    },
  });
}

export function useSaveTelegramBot() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (token: string) => saveTelegramBot(token),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: queryKeys.telegram });
      void qc.invalidateQueries({ queryKey: queryKeys.me });
    },
  });
}

export function useRemoveTelegramBot() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: removeTelegramBot,
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: queryKeys.telegram });
      void qc.invalidateQueries({ queryKey: queryKeys.me });
    },
  });
}
