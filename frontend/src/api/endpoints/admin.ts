import { request } from "../http";
import type {
  AdminSettings,
  AIModelsResponse,
  AIProviderModelsInput,
  AIProviderTestInput,
  AITestResponse,
  ServerAISettingsOut,
  ServerAISettingsUpdate,
  AdminSettingsUpdate,
  AdminStats,
  AdminUserOut,
  AdminUserUpdate,
  PasswordResetTokenOut,
  RegistrationInviteCreate,
  RegistrationInviteCreatedOut,
  RegistrationInviteOut,
} from "../types";

export const getAdminStats = () => request<AdminStats>("/admin/stats");

export const getServerAISettings = () => request<ServerAISettingsOut>("/admin/ai");

export const updateServerAISettings = (input: ServerAISettingsUpdate) =>
  request<ServerAISettingsOut>("/admin/ai", { method: "PUT", body: input });

export const testServerAIProvider = (input: AIProviderTestInput) =>
  request<AITestResponse>("/admin/ai/test", { method: "POST", body: input });

export const fetchServerAIModels = (input: AIProviderModelsInput) =>
  request<AIModelsResponse>("/admin/ai/models", { method: "POST", body: input });

export const getAdminSettings = () => request<AdminSettings>("/admin/settings");

export const updateAdminSettings = (input: AdminSettingsUpdate) =>
  request<AdminSettings>("/admin/settings", { method: "PUT", body: input });

export const listAdminUsers = () => request<AdminUserOut[]>("/admin/users");

export const updateAdminUser = (id: string, input: AdminUserUpdate) =>
  request<AdminUserOut>(`/admin/users/${encodeURIComponent(id)}`, { method: "PATCH", body: input });

export const deleteAdminUser = (id: string) =>
  request<{ ok: boolean }>(`/admin/users/${encodeURIComponent(id)}`, { method: "DELETE" });

export const createUserResetToken = (id: string) =>
  request<PasswordResetTokenOut>(`/admin/users/${encodeURIComponent(id)}/reset-password`, {
    method: "POST",
  });

export const listAdminInvites = () =>
  request<RegistrationInviteOut[]>("/admin/invites");

export const createAdminInvite = (input: RegistrationInviteCreate = {}) =>
  request<RegistrationInviteCreatedOut>("/admin/invites", {
    method: "POST",
    body: input,
  });

export const revokeAdminInvite = (id: string) =>
  request<RegistrationInviteOut>(`/admin/invites/${encodeURIComponent(id)}`, { method: "DELETE" });
