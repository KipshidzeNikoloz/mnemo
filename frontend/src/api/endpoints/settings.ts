import { request } from "../http";
import type {
  AIModelsResponse,
  AISettingsOut,
  AISettingsUpdate,
  AITestResponse,
  AIProviderModelsInput,
  AIProviderTestInput,
  TelegramBotInput,
  TelegramPairCodeOut,
  TelegramStatusOut,
} from "../types";

export const getAISettings = () => request<AISettingsOut>("/settings/ai");

export const updateAISettings = (input: AISettingsUpdate) =>
  request<AISettingsOut>("/settings/ai", { method: "PUT", body: input });

export const testAIProvider = (input: AIProviderTestInput) =>
  request<AITestResponse>("/settings/ai/test", { method: "POST", body: input });

export const fetchAIModels = (input: AIProviderModelsInput) =>
  request<AIModelsResponse>("/settings/ai/models", { method: "POST", body: input });

export const getTelegramStatus = () =>
  request<TelegramStatusOut>("/integrations/telegram");

export const createTelegramPairCode = () =>
  request<TelegramPairCodeOut>("/integrations/telegram/pair-code", { method: "POST" });

export const unlinkTelegram = () =>
  request<{ ok: boolean }>("/integrations/telegram", { method: "DELETE" });

export const saveTelegramBot = (token: string) =>
  request<TelegramStatusOut>("/integrations/telegram/bot", {
    method: "PUT",
    body: { token } satisfies TelegramBotInput,
  });

export const removeTelegramBot = () =>
  request<{ ok: boolean }>("/integrations/telegram/bot", { method: "DELETE" });
