import {
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
} from "@tanstack/react-query";
import * as api from "./client";
import type {
  AISettingsOut,
  AISettingsUpdate,
  AdminSettings,
  AdminSettingsUpdate,
  AdminUserUpdate,
  AIProviderModelsInput,
  AIProviderTestInput,
  CommentOut,
  NoteCreateInput,
  NoteListParams,
  NoteUpdateInput,
  RegistrationInviteCreate,
  SuggestionApplyInput,
} from "./types";
import type { AttachmentListParams, MapFilters, TrashListParams } from "./client";

export const queryKeys = {
  me: ["me"] as const,
  sessions: ["sessions"] as const,
  spaces: ["spaces"] as const,
  members: (spaceId: string) => ["spaces", spaceId, "members"] as const,
  tags: (spaceId?: string | null, q?: string) =>
    ["tags", spaceId ?? "personal", q ?? ""] as const,
  feed: (params: NoteListParams) => ["notes", params] as const,
  trash: (params: TrashListParams) => ["trash", params] as const,
  note: (id: string) => ["note", id] as const,
  comments: (noteId: string) => ["comments", noteId] as const,
  calendar: (month: string, spaceId?: string | null) =>
    ["calendar", month, spaceId ?? "personal"] as const,
  calendarDay: (date: string, spaceId?: string | null) =>
    ["calendar-day", date, spaceId ?? "personal"] as const,
  map: (filters: MapFilters) => ["map", filters] as const,
  aiSettings: ["ai-settings"] as const,
  adminStats: ["admin-stats"] as const,
  adminSettings: ["admin-settings"] as const,
  adminUsers: ["admin-users"] as const,
  adminInvites: ["admin-invites"] as const,
  jobs: ["jobs"] as const,
  reviews: (spaceId?: string | null) =>
    ["reviews", spaceId ?? "all"] as const,
  telegram: ["telegram"] as const,
  attachments: (params: AttachmentListParams) => ["attachments", params] as const,
};

function invalidateNoteData(qc: QueryClient): void {
  void qc.invalidateQueries({ queryKey: ["notes"] });
  void qc.invalidateQueries({ queryKey: ["note"] });
  void qc.invalidateQueries({ queryKey: ["reviews"] });
  void qc.invalidateQueries({ queryKey: ["jobs"] });
  void qc.invalidateQueries({ queryKey: ["calendar"] });
  void qc.invalidateQueries({ queryKey: ["calendar-day"] });
  void qc.invalidateQueries({ queryKey: ["map"] });
  void qc.invalidateQueries({ queryKey: ["attachments"] });
}

/* ------------------------------------------------------------------ */
/* Queries                                                             */
/* ------------------------------------------------------------------ */

export function useMe() {
  return useQuery({
    queryKey: queryKeys.me,
    queryFn: api.getMe,
    retry: false,
    staleTime: 60_000,
  });
}

export function useSessions() {
  return useQuery({
    queryKey: queryKeys.sessions,
    queryFn: api.listSessions,
    staleTime: 15_000,
  });
}

export function useSpaces(enabled = true) {
  return useQuery({
    queryKey: queryKeys.spaces,
    queryFn: api.listSpaces,
    enabled,
    staleTime: 30_000,
  });
}

export function useTags(spaceId?: string | null, q?: string) {
  return useQuery({
    queryKey: queryKeys.tags(spaceId, q),
    queryFn: () => api.listTags(spaceId, q),
    staleTime: 20_000,
  });
}

export function useFeed(params: NoteListParams) {
  return useQuery({
    queryKey: queryKeys.feed(params),
    queryFn: () => api.listNotes(params),
    refetchOnWindowFocus: true,
    refetchInterval: (query) => {
      const items = query.state.data?.items ?? [];
      const active = items.some(
        (note) =>
          note.active_job?.status === "queued" || note.active_job?.status === "running",
      );
      return active ? 2500 : 30_000;
    },
  });
}

export function useTrash(params: TrashListParams = {}) {
  return useQuery({
    queryKey: queryKeys.trash(params),
    queryFn: () => api.listTrash(params),
  });
}

export function useNote(id: string | null) {
  return useQuery({
    queryKey: queryKeys.note(id ?? ""),
    queryFn: () => api.getNote(id as string),
    enabled: Boolean(id),
    refetchInterval: (query) => {
      const job = query.state.data?.active_job;
      return job && (job.status === "queued" || job.status === "running") ? 2500 : false;
    },
  });
}

export function useAttachments(params: AttachmentListParams = {}) {
  return useQuery({
    queryKey: queryKeys.attachments(params),
    queryFn: () => api.listAttachments(params),
    staleTime: 15_000,
  });
}

export function useComments(noteId: string | null) {
  return useQuery({
    queryKey: queryKeys.comments(noteId ?? ""),
    queryFn: () => api.getComments(noteId as string),
    enabled: Boolean(noteId),
  });
}

export function useCalendar(month: string, spaceId?: string | null) {
  return useQuery({
    queryKey: queryKeys.calendar(month, spaceId),
    queryFn: () => api.getCalendar(month, spaceId),
    staleTime: 15_000,
  });
}

export function useCalendarDay(date: string | null, spaceId?: string | null) {
  return useQuery({
    queryKey: queryKeys.calendarDay(date ?? "", spaceId),
    queryFn: () => api.getCalendarDay(date as string, spaceId),
    enabled: Boolean(date),
  });
}

export function useMapNotes(filters: MapFilters) {
  return useQuery({
    queryKey: queryKeys.map(filters),
    queryFn: () => api.getMapNotes(filters),
    staleTime: 15_000,
  });
}

export function useAISettings() {
  return useQuery({
    queryKey: queryKeys.aiSettings,
    queryFn: api.getAISettings,
    staleTime: 30_000,
  });
}

export function useAdminStats() {
  return useQuery({
    queryKey: queryKeys.adminStats,
    queryFn: api.getAdminStats,
    refetchInterval: 30_000,
  });
}

export function useAdminSettings() {
  return useQuery({
    queryKey: queryKeys.adminSettings,
    queryFn: api.getAdminSettings,
    staleTime: 30_000,
  });
}

export function useAdminUsers() {
  return useQuery({
    queryKey: queryKeys.adminUsers,
    queryFn: api.listAdminUsers,
    staleTime: 15_000,
  });
}

export function useAdminInvites() {
  return useQuery({
    queryKey: queryKeys.adminInvites,
    queryFn: api.listAdminInvites,
    staleTime: 15_000,
  });
}

export function useJobs() {
  return useQuery({
    queryKey: queryKeys.jobs,
    queryFn: api.getJobs,
    refetchInterval: (query) => {
      const jobs = Array.isArray(query.state.data) ? query.state.data : [];
      const active = jobs.some(
        (job) => job.status === "queued" || job.status === "running",
      );
      return active ? 2500 : 30_000;
    },
  });
}

export function useReviews(spaceId?: string | null) {
  return useQuery({
    queryKey: queryKeys.reviews(spaceId),
    queryFn: () => api.getReviews(spaceId),
    refetchOnWindowFocus: true,
  });
}

export function useTelegramStatus() {
  return useQuery({
    queryKey: queryKeys.telegram,
    queryFn: api.getTelegramStatus,
    staleTime: 20_000,
  });
}

export function useMembers(spaceId: string | null) {
  return useQuery({
    queryKey: queryKeys.members(spaceId ?? ""),
    queryFn: () => api.listMembers(spaceId as string),
    enabled: Boolean(spaceId),
  });
}

export function useGeocode() {
  return useMutation({ mutationFn: (query: string) => api.geocode(query) });
}

/* ------------------------------------------------------------------ */
/* Mutations                                                           */
/* ------------------------------------------------------------------ */

export function useLogin() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ identifier, password }: { identifier: string; password: string }) =>
      api.login(identifier, password),
    onSuccess: (user) => {
      qc.setQueryData(queryKeys.me, user);
      void qc.invalidateQueries();
    },
  });
}

export function useRegister() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: api.RegisterInput) => api.register(input),
    onSuccess: (user) => {
      qc.setQueryData(queryKeys.me, user);
      void qc.invalidateQueries();
    },
  });
}

export function useLogout() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: api.logout,
    onSettled: () => {
      qc.clear();
    },
  });
}

export function useUpdateProfile() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: api.ProfileUpdateInput) => api.updateMe(input),
    onSuccess: (user) => {
      qc.setQueryData(queryKeys.me, user);
      void qc.invalidateQueries({ queryKey: queryKeys.me });
    },
  });
}

export function useChangePassword() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: api.ChangePasswordInput) => api.changePassword(input),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: queryKeys.sessions });
    },
  });
}

export function useResetPassword() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: api.ResetPasswordInput) => api.resetPassword(input),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: queryKeys.sessions });
      void qc.invalidateQueries({ queryKey: queryKeys.me });
    },
  });
}

export function useRevokeSession() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.revokeSession(id),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: queryKeys.sessions });
    },
  });
}

export function useRevokeOtherSessions() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: api.revokeOtherSessions,
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: queryKeys.sessions });
    },
  });
}

export function useCreateNote() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ input, files }: { input: NoteCreateInput; files?: File[] }) =>
      api.createNote(input, files ?? []),
    onSuccess: () => invalidateNoteData(qc),
  });
}

export function useUpdateNote() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, input }: { id: string; input: NoteUpdateInput }) =>
      api.updateNote(id, input),
    onSuccess: (note) => {
      qc.setQueryData(queryKeys.note(note.id), note);
      invalidateNoteData(qc);
    },
  });
}

export function usePinNote() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, pinned }: { id: string; pinned: boolean }) =>
      api.updateNote(id, { pinned }),
    onSuccess: (note) => {
      qc.setQueryData(queryKeys.note(note.id), note);
      invalidateNoteData(qc);
    },
  });
}

export function useDeleteNote() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.deleteNote(id),
    onSuccess: (_data, id) => {
      qc.removeQueries({ queryKey: queryKeys.note(id) });
      invalidateNoteData(qc);
      void qc.invalidateQueries({ queryKey: ["trash"] });
    },
  });
}

export function useRestoreNote() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.restoreNote(id),
    onSuccess: (note) => {
      qc.setQueryData(queryKeys.note(note.id), note);
      invalidateNoteData(qc);
      void qc.invalidateQueries({ queryKey: ["trash"] });
    },
  });
}

export function usePermanentDeleteNote() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.permanentDeleteNote(id),
    onSuccess: (_data, id) => {
      qc.removeQueries({ queryKey: queryKeys.note(id) });
      invalidateNoteData(qc);
      void qc.invalidateQueries({ queryKey: ["trash"] });
    },
  });
}

export function useImportJournal() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ file, spaceId }: { file: File; spaceId?: string | null }) =>
      api.importJournal(file, spaceId),
    onSuccess: () => invalidateNoteData(qc),
  });
}

export function useUploadAttachments() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ noteId, files }: { noteId: string; files: File[] }) =>
      api.uploadAttachments(noteId, files),
    onSuccess: (_data, variables) => {
      void qc.invalidateQueries({ queryKey: queryKeys.note(variables.noteId) });
      invalidateNoteData(qc);
    },
  });
}

export function useDeleteAttachment() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (attachmentId: string) => api.deleteAttachment(attachmentId),
    onSuccess: () => invalidateNoteData(qc),
  });
}

export function useReprocessNote() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, tasks }: { id: string; tasks?: string[] }) =>
      api.reprocessNote(id, tasks),
    onSuccess: () => invalidateNoteData(qc),
  });
}

export function useAddNoteTag() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({
      noteId,
      ...input
    }: { noteId: string } & api.AddNoteTagInput) => api.addNoteTag(noteId, input),
    onSuccess: (note) => {
      qc.setQueryData(queryKeys.note(note.id), note);
      invalidateNoteData(qc);
      void qc.invalidateQueries({ queryKey: ["tags"] });
    },
  });
}

export function useRemoveNoteTag() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ noteId, tagId }: { noteId: string; tagId: string }) =>
      api.removeNoteTag(noteId, tagId),
    onSuccess: (note) => {
      qc.setQueryData(queryKeys.note(note.id), note);
      invalidateNoteData(qc);
      void qc.invalidateQueries({ queryKey: ["tags"] });
    },
  });
}

export function useCreateComment(noteId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: string) => api.createComment(noteId, body),
    onSuccess: (comment: CommentOut) => {
      qc.setQueryData<CommentOut[]>(queryKeys.comments(noteId), (old) =>
        old ? [...old, comment] : [comment],
      );
      invalidateNoteData(qc);
    },
  });
}

export function useUpdateComment(noteId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: string }) =>
      api.updateComment(id, body),
    onSuccess: (updated) => {
      qc.setQueryData<CommentOut[]>(queryKeys.comments(noteId), (old) =>
        old?.map((comment) => (comment.id === updated.id ? updated : comment)),
      );
    },
  });
}

export function useDeleteComment(noteId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.deleteComment(id),
    onSuccess: (_data, id) => {
      qc.setQueryData<CommentOut[]>(queryKeys.comments(noteId), (old) =>
        old?.filter((comment) => comment.id !== id),
      );
      invalidateNoteData(qc);
    },
  });
}

export function useCreateTag() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({
      name,
      color,
      spaceId,
    }: {
      name: string;
      color?: string | null;
      spaceId?: string | null;
    }) => api.createTag(name, color ?? null, spaceId ?? null),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["tags"] });
    },
  });
}

export function useUpdateTag() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({
      id,
      input,
    }: {
      id: string;
      input: { name?: string; color?: string | null };
    }) => api.updateTag(id, input),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["tags"] });
      invalidateNoteData(qc);
    },
  });
}

export function useDeleteTag() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.deleteTag(id),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["tags"] });
      invalidateNoteData(qc);
    },
  });
}

export function useRetryJob() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (jobId: string) => api.retryJob(jobId),
    onSuccess: () => invalidateNoteData(qc),
  });
}

export function useApplyReview() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ noteId, payload }: { noteId: string; payload: SuggestionApplyInput }) =>
      api.applyReview(noteId, payload),
    onSuccess: () => invalidateNoteData(qc),
  });
}

export function useDismissReview() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (noteId: string) => api.dismissReview(noteId),
    onSuccess: () => invalidateNoteData(qc),
  });
}

export function useUpdateAISettings() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: AISettingsUpdate) => api.updateAISettings(input),
    onSuccess: (settings: AISettingsOut) => {
      qc.setQueryData(queryKeys.aiSettings, settings);
      void qc.invalidateQueries({ queryKey: queryKeys.aiSettings });
    },
  });
}

export function useUpdateAdminSettings() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: AdminSettingsUpdate) => api.updateAdminSettings(input),
    onSuccess: (settings: AdminSettings) => {
      qc.setQueryData(queryKeys.adminSettings, settings);
      void qc.invalidateQueries({ queryKey: queryKeys.adminSettings });
    },
  });
}

export function useUpdateAdminUser() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, input }: { id: string; input: AdminUserUpdate }) =>
      api.updateAdminUser(id, input),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: queryKeys.adminUsers });
    },
  });
}

export function useDeleteAdminUser() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.deleteAdminUser(id),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: queryKeys.adminUsers });
      void qc.invalidateQueries({ queryKey: queryKeys.adminInvites });
      void qc.invalidateQueries({ queryKey: queryKeys.adminStats });
    },
  });
}

export function useCreateUserResetToken() {
  return useMutation({
    mutationFn: (id: string) => api.createUserResetToken(id),
  });
}

export function useCreateAdminInvite() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: RegistrationInviteCreate) => api.createAdminInvite(input),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: queryKeys.adminInvites });
    },
  });
}

export function useRevokeAdminInvite() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.revokeAdminInvite(id),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: queryKeys.adminInvites });
    },
  });
}

export function useTestAIProvider() {
  return useMutation({
    mutationFn: (input: AIProviderTestInput) => api.testAIProvider(input),
  });
}

export function useFetchAIModels() {
  return useMutation({
    mutationFn: (input: AIProviderModelsInput) => api.fetchAIModels(input),
  });
}

export function useCreateSpace() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ name, description }: { name: string; description?: string | null }) =>
      api.createSpace(name, description),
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
    }) => api.updateSpace(id, input),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: queryKeys.spaces });
    },
  });
}

export function useDeleteSpace() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.deleteSpace(id),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: queryKeys.spaces });
      invalidateNoteData(qc);
    },
  });
}

export function useRegenerateInvite() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.regenerateInviteCode(id),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: queryKeys.spaces });
    },
  });
}

export function useJoinSpace() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (code: string) => api.joinSpace(code),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: queryKeys.spaces });
    },
  });
}

export function useAddMember(spaceId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ identifier, role }: { identifier: string; role: "owner" | "editor" | "viewer" }) =>
      api.addMember(spaceId, identifier, role),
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
      api.updateMemberRole(spaceId, userId, role),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: queryKeys.members(spaceId) });
    },
  });
}

export function useRemoveMember(spaceId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (userId: string) => api.removeMember(spaceId, userId),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: queryKeys.members(spaceId) });
      void qc.invalidateQueries({ queryKey: queryKeys.spaces });
    },
  });
}

export function usePairTelegram() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: api.createTelegramPairCode,
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: queryKeys.telegram });
    },
  });
}

export function useUnlinkTelegram() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: api.unlinkTelegram,
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: queryKeys.telegram });
      void qc.invalidateQueries({ queryKey: queryKeys.me });
    },
  });
}

export function useSaveTelegramBot() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (token: string) => api.saveTelegramBot(token),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: queryKeys.telegram });
      void qc.invalidateQueries({ queryKey: queryKeys.me });
    },
  });
}

export function useRemoveTelegramBot() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: api.removeTelegramBot,
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: queryKeys.telegram });
      void qc.invalidateQueries({ queryKey: queryKeys.me });
    },
  });
}
