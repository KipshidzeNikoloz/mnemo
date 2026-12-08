import { request } from "../http";
import type { SessionOut, UserOut } from "../types";

export interface RegisterInput {
  email: string;
  username: string;
  password: string;
  display_name?: string;
}

export const register = (input: RegisterInput) =>
  request<UserOut>("/auth/register", { method: "POST", body: input });

export const login = (email_or_username: string, password: string) =>
  request<UserOut>("/auth/login", {
    method: "POST",
    body: { email_or_username, password },
  });

export const logout = () => request<{ ok: boolean }>("/auth/logout", { method: "POST" });

export const getMe = () => request<UserOut>("/me");

export interface ProfileUpdateInput {
  display_name?: string;
  timezone?: string;
  default_location_name?: string | null;
  default_latitude?: number | null;
  default_longitude?: number | null;
  auto_attach_location?: boolean;
}

export const updateMe = (input: ProfileUpdateInput) =>
  request<UserOut>("/me", { method: "PATCH", body: input });

export interface ChangePasswordInput {
  current_password: string;
  new_password: string;
}

export const changePassword = (input: ChangePasswordInput) =>
  request<{ ok: boolean }>("/auth/change-password", { method: "POST", body: input });

export interface ResetPasswordInput {
  token: string;
  new_password: string;
}

export const resetPassword = (input: ResetPasswordInput) =>
  request<{ ok: boolean }>("/auth/reset-password", { method: "POST", body: input });

export const listSessions = () => request<SessionOut[]>("/me/sessions");

export const revokeSession = (id: string) =>
  request<{ ok: boolean }>(`/me/sessions/${encodeURIComponent(id)}`, {
    method: "DELETE",
  });

export const revokeOtherSessions = () =>
  request<{ ok: boolean; revoked: number }>("/me/sessions/revoke-others", {
    method: "POST",
  });
