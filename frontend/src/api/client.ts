import type {
  AIModelsResponse,
  AISettingsOut,
  AISettingsUpdate,
  AITestResponse,
  AIProviderModelsInput,
  AIProviderTestInput,
  AdminSettings,
  AdminSettingsUpdate,
  AdminStats,
  AdminUserOut,
  AdminUserUpdate,
  AttachmentKind,
  AttachmentListResponse,
  CalendarDayDetailOut,
  CalendarMonthOut,
  CommentOut,
  DeleteNoteResult,
  FeedResponse,
  GeocodeResult,
  JobOut,
  MapNotesResponse,
  MemberOut,
  NoteCreateInput,
  NoteListParams,
  NoteOut,
  NoteUpdateInput,
  PasswordResetTokenOut,
  RegistrationInviteCreate,
  RegistrationInviteCreatedOut,
  RegistrationInviteOut,
  ReviewListResponse,
  SessionOut,
  SpaceOut,
  SuggestionApplyInput,
  TagOut,
  TelegramBotInput,
  TelegramPairCodeOut,
  TelegramStatusOut,
  UserOut,
} from "./types";

const API_BASE = "/api/v1";

export class ApiError extends Error {
  readonly status: number;
  readonly detail: string;

  constructor(status: number, detail: string) {
    super(detail);
    this.name = "ApiError";
    this.status = status;
    this.detail = detail;
  }
}

type QueryValue = string | number | boolean | null | undefined;

function buildQuery(params?: Record<string, QueryValue>): string {
  if (!params) return "";
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null || value === "") continue;
    search.set(key, String(value));
  }
  const qs = search.toString();
  return qs ? `?${qs}` : "";
}

function detailToMessage(detail: unknown, fallback: string): string {
  if (typeof detail === "string") return detail;
  if (Array.isArray(detail)) {
    const parts = detail
      .map((item) => {
        if (typeof item === "string") return item;
        if (item && typeof item === "object" && "msg" in item) {
          const loc =
            "loc" in item && Array.isArray(item.loc) ? item.loc.slice(-1).join(".") : "";
          return loc ? `${loc}: ${String(item.msg ?? "")}` : String(item.msg ?? "");
        }
        return "";
      })
      .filter(Boolean);
    if (parts.length) return parts.join("; ");
  }
  if (detail && typeof detail === "object") {
    try {
      return JSON.stringify(detail);
    } catch {
      return fallback;
    }
  }
  return fallback;
}

interface RequestOptions {
  method?: string;
  body?: unknown;
  query?: Record<string, QueryValue>;
  signal?: AbortSignal;
}

async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const { method = "GET", body, query, signal } = options;
  const headers: Record<string, string> = {};
  let payload: BodyInit | undefined;

  if (body instanceof FormData) {
    payload = body;
  } else if (body !== undefined) {
    headers["Content-Type"] = "application/json";
    payload = JSON.stringify(body);
  }

  let response: Response;
  try {
    response = await fetch(`${API_BASE}${path}${buildQuery(query)}`, {
      method,
      headers,
      body: payload,
      credentials: "include",
      signal,
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") throw error;
    throw new ApiError(0, "Network error. Check your connection and try again.");
  }

  if (response.status === 204) {
    return undefined as T;
  }

  const contentType = response.headers.get("content-type") ?? "";
  let data: unknown = null;
  if (contentType.includes("application/json")) {
    try {
      data = await response.json();
    } catch {
      data = null;
    }
  } else {
    const text = await response.text();
    data = text ? { detail: text } : null;
  }

  if (!response.ok) {
    const detail =
      data && typeof data === "object" && data !== null && "detail" in data
        ? detailToMessage(data.detail, response.statusText)
        : response.statusText || `Request failed (${response.status})`;
    throw new ApiError(response.status, detail);
  }

  return data as T;
}

/* ------------------------------------------------------------------ */
/* Auth & profile                                                      */
/* ------------------------------------------------------------------ */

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

/* ------------------------------------------------------------------ */
/* Notes                                                               */
/* ------------------------------------------------------------------ */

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

export const getNote = (id: string) => request<NoteOut>(`/notes/${id}`);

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
  request<NoteOut>(`/notes/${id}`, { method: "PATCH", body: input });

export const deleteNote = (id: string) =>
  request<DeleteNoteResult>(`/notes/${id}`, { method: "DELETE" });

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
  request<NoteOut>(`/notes/${id}/restore`, { method: "POST" });

export const permanentDeleteNote = (id: string) =>
  request<{ ok: true }>(`/notes/${id}/permanent`, { method: "DELETE" });

export const uploadAttachments = (noteId: string, files: File[]) => {
  const form = new FormData();
  for (const file of files) form.append("files", file, file.name);
  return request<{ attachments?: unknown } | NoteOut>(`/notes/${noteId}/attachments`, {
    method: "POST",
    body: form,
  });
};

export const reprocessNote = (noteId: string, tasks?: string[]) =>
  request<NoteOut>(`/notes/${noteId}/reprocess`, {
    method: "POST",
    body: tasks?.length ? { tasks } : undefined,
  });

export interface AddNoteTagInput {
  tag_id?: string;
  name?: string;
  color?: string | null;
}

export const addNoteTag = (noteId: string, input: AddNoteTagInput) =>
  request<NoteOut>(`/notes/${noteId}/tags`, { method: "POST", body: input });

export const removeNoteTag = (noteId: string, tagId: string) =>
  request<NoteOut>(`/notes/${noteId}/tags/${tagId}`, { method: "DELETE" });

export const deleteAttachment = (attachmentId: string) =>
  request<void>(`/attachments/${attachmentId}`, { method: "DELETE" });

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

/* Comments */

interface CommentListShape {
  items?: CommentOut[];
}

export const getComments = async (noteId: string): Promise<CommentOut[]> => {
  const data = await request<CommentOut[] | CommentListShape>(`/notes/${noteId}/comments`);
  if (Array.isArray(data)) return data;
  return data?.items ?? [];
};

export const createComment = (noteId: string, body: string) =>
  request<CommentOut>(`/notes/${noteId}/comments`, { method: "POST", body: { body } });

export const updateComment = (commentId: string, body: string) =>
  request<CommentOut>(`/comments/${commentId}`, { method: "PATCH", body: { body } });

export const deleteComment = (commentId: string) =>
  request<void>(`/comments/${commentId}`, { method: "DELETE" });

/* Tags */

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
  request<TagOut>(`/tags/${id}`, { method: "PATCH", body: input });

export const deleteTag = (id: string) =>
  request<void>(`/tags/${id}`, { method: "DELETE" });

/* ------------------------------------------------------------------ */
/* Export & import                                                     */
/* ------------------------------------------------------------------ */

export type ExportFormat = "zip" | "json" | "markdown" | "md";

interface ExportParams {
  format: ExportFormat;
  space_id?: string | null;
}

export const exportUrl = ({ format, space_id }: ExportParams): string =>
  `${API_BASE}/export${buildQuery({ format, space_id: space_id ?? undefined })}`;

export interface ImportResult {
  ok: boolean;
  imported: number;
  notes_created: number;
  attachments_created: number;
  note_ids: string[];
  space_id: string | null;
}

export const importJournal = (file: File, spaceId?: string | null) => {
  const form = new FormData();
  form.append("file", file, file.name);
  if (spaceId) form.append("space_id", spaceId);
  return request<ImportResult>("/export/import", { method: "POST", body: form });
};

/* ------------------------------------------------------------------ */
/* Calendar & map                                                      */
/* ------------------------------------------------------------------ */

interface RawCalendarDay {
  date?: string;
  day?: string;
  has_entries?: boolean;
  has_notes?: boolean;
  has_refs?: boolean;
  has_references?: boolean;
  entry_count?: number;
  note_count?: number;
  ref_count?: number;
}

interface RawCalendarMonth {
  month?: string;
  days?: RawCalendarDay[];
}

export const getCalendar = async (
  month: string,
  spaceId?: string | null,
): Promise<CalendarMonthOut> => {
  const data = await request<RawCalendarMonth>("/calendar", {
    query: { month, space_id: spaceId ?? undefined },
  });
  const days = (data?.days ?? []).map((day) => {
    const entryCount = day.entry_count ?? day.note_count ?? 0;
    const refCount = day.ref_count ?? 0;
    return {
      date: day.date ?? day.day ?? "",
      has_entries: day.has_entries ?? day.has_notes ?? entryCount > 0,
      has_refs: day.has_refs ?? day.has_references ?? refCount > 0,
      entry_count: entryCount,
      ref_count: refCount,
    };
  });
  return { month: data?.month ?? month, days };
};

interface RawCalendarDayDetail {
  date?: string;
  entries?: NoteOut[];
  references?: NoteOut[];
  referenced?: NoteOut[];
  notes?: NoteOut[];
  refs?: NoteOut[];
}

export const getCalendarDay = async (
  date: string,
  spaceId?: string | null,
): Promise<CalendarDayDetailOut> => {
  const data = await request<RawCalendarDayDetail>("/calendar/day", {
    query: { date, space_id: spaceId ?? undefined },
  });
  return {
    date: data?.date ?? date,
    entries: data?.entries ?? data?.notes ?? [],
    referenced: data?.references ?? data?.referenced ?? data?.refs ?? [],
  };
};

export interface MapFilters {
  space_id?: string | null;
  tag?: string;
  date_from?: string;
  date_to?: string;
}

export const getMapNotes = (filters: MapFilters = {}) =>
  request<MapNotesResponse>("/map/notes", {
    query: {
      space_id: filters.space_id ?? undefined,
      tag: filters.tag,
      date_from: filters.date_from,
      date_to: filters.date_to,
    },
  });

interface RawGeocodeResult {
  display_name?: string;
  name?: string;
  lat?: number | string;
  lon?: number | string;
  latitude?: number;
  longitude?: number;
}

export const geocode = async (query: string): Promise<GeocodeResult[]> => {
  const data = await request<
    RawGeocodeResult[] | { items?: RawGeocodeResult[]; results?: RawGeocodeResult[] }
  >("/geocode", { query: { q: query } });
  const rows = Array.isArray(data) ? data : (data?.items ?? data?.results ?? []);
  return rows
    .map((row) => ({
      display_name: row.display_name ?? "",
      name: row.name,
      latitude: Number(row.latitude ?? row.lat),
      longitude: Number(row.longitude ?? row.lon),
    }))
    .filter(
      (row) => Number.isFinite(row.latitude) && Number.isFinite(row.longitude),
    );
};

/* ------------------------------------------------------------------ */
/* AI settings, jobs & reviews                                         */
/* ------------------------------------------------------------------ */

export const getAISettings = () => request<AISettingsOut>("/settings/ai");

export const updateAISettings = (input: AISettingsUpdate) =>
  request<AISettingsOut>("/settings/ai", { method: "PUT", body: input });

export const testAIProvider = (input: AIProviderTestInput) =>
  request<AITestResponse>("/settings/ai/test", { method: "POST", body: input });

export const fetchAIModels = (input: AIProviderModelsInput) =>
  request<AIModelsResponse>("/settings/ai/models", { method: "POST", body: input });

export const getJobs = () => request<JobOut[]>("/jobs");

export const retryJob = (jobId: string) =>
  request<JobOut>(`/jobs/${jobId}/retry`, { method: "POST" });

export const getReviews = (spaceId?: string | null) =>
  request<ReviewListResponse>(`/reviews${buildQuery({ space_id: spaceId })}`);

export const applyReview = (noteId: string, payload: SuggestionApplyInput) =>
  request<NoteOut>(`/notes/${noteId}/review/apply`, { method: "POST", body: payload });

export const dismissReview = (noteId: string) =>
  request<{ ok: boolean }>(`/notes/${noteId}/review/dismiss`, { method: "POST" });

/* ------------------------------------------------------------------ */
/* Spaces                                                              */
/* ------------------------------------------------------------------ */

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
) => request<SpaceOut>(`/spaces/${id}`, { method: "PATCH", body: input });

export const deleteSpace = (id: string) =>
  request<void>(`/spaces/${id}`, { method: "DELETE" });

export const regenerateInviteCode = (id: string) =>
  request<SpaceOut>(`/spaces/${id}/invite-code/regenerate`, { method: "POST" });

export const joinSpace = (inviteCode: string) =>
  request<SpaceOut>(`/spaces/join/${encodeURIComponent(inviteCode)}`, {
    method: "POST",
  });

export const listMembers = async (spaceId: string): Promise<MemberOut[]> => {
  const data = await request<MemberOut[] | { items?: MemberOut[] }>(
    `/spaces/${spaceId}/members`,
  );
  if (Array.isArray(data)) return data;
  return data?.items ?? [];
};

export const addMember = (
  spaceId: string,
  identifier /* username or email */: string,
  role: MemberOut["role"],
) =>
  request<MemberOut>(`/spaces/${spaceId}/members`, {
    method: "POST",
    body: { username_or_email: identifier, role },
  });

export const updateMemberRole = (
  spaceId: string,
  userId: string,
  role: MemberOut["role"],
) =>
  request<MemberOut>(`/spaces/${spaceId}/members/${userId}`, {
    method: "PATCH",
    body: { role },
  });

export const removeMember = (spaceId: string, userId: string) =>
  request<void>(`/spaces/${spaceId}/members/${userId}`, { method: "DELETE" });

/* ------------------------------------------------------------------ */
/* Telegram                                                            */
/* ------------------------------------------------------------------ */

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

/* ------------------------------------------------------------------ */
/* Admin                                                               */
/* ------------------------------------------------------------------ */

export const getAdminStats = () => request<AdminStats>("/admin/stats");

export const getAdminSettings = () => request<AdminSettings>("/admin/settings");

export const updateAdminSettings = (input: AdminSettingsUpdate) =>
  request<AdminSettings>("/admin/settings", { method: "PUT", body: input });

export const listAdminUsers = () => request<AdminUserOut[]>("/admin/users");

export const updateAdminUser = (id: string, input: AdminUserUpdate) =>
  request<AdminUserOut>(`/admin/users/${id}`, { method: "PATCH", body: input });

export const deleteAdminUser = (id: string) =>
  request<{ ok: boolean }>(`/admin/users/${id}`, { method: "DELETE" });

export const createUserResetToken = (id: string) =>
  request<PasswordResetTokenOut>(`/admin/users/${id}/reset-password`, {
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
  request<RegistrationInviteOut>(`/admin/invites/${id}`, { method: "DELETE" });
