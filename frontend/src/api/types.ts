export type SpaceRole = "owner" | "editor" | "viewer";
export type NoteSource = "web" | "telegram";
export type AttachmentKind = "audio" | "image" | "document";
export type JobStage = "transcribe" | "enrich";
export type JobStatus = "queued" | "running" | "completed" | "failed";
export type LocationSource =
  | "account_default"
  | "manual"
  | "browser_geo"
  | "bot"
  | "none";

export interface AuthorOut {
  id: string;
  display_name: string;
  username: string;
}

export interface UserOut {
  id: string;
  email: string;
  username: string;
  display_name: string;
  is_admin: boolean;
  timezone: string;
  default_location_name: string | null;
  default_latitude: number | null;
  default_longitude: number | null;
  auto_attach_location: boolean;
  telegram_linked: boolean;
}

export interface SessionOut {
  id: string;
  created_at: string;
  expires_at: string;
  is_current: boolean;
}

export interface TagOut {
  id: string;
  name: string;
  slug: string;
  color: string | null;
}

export interface AttachmentOut {
  id: string;
  kind: AttachmentKind;
  mime_type: string;
  original_filename: string;
  size_bytes: number;
  duration_seconds: number | null;
  transcript: string | null;
  url: string;
  thumb_url: string | null;
}

export interface AttachmentNoteRef {
  id: string;
  title: string | null;
  snippet?: string | null;
  entry_date: string;
  space_id: string | null;
}

export interface AttachmentListItem {
  id: string;
  kind: AttachmentKind;
  mime_type: string;
  original_filename: string;
  size_bytes: number;
  duration_seconds: number | null;
  transcript: string | null;
  url: string;
  thumb_url: string | null;
  created_at: string;
  note: AttachmentNoteRef;
}

export interface AttachmentListResponse {
  items: AttachmentListItem[];
}

export interface DateRefOut {
  target_date: string;
  target_time: string | null;
  label: string | null;
  raw_expression: string;
}

export interface ActiveJobOut {
  id: string;
  stage: JobStage;
  status: JobStatus;
}

export interface PendingSuggestion {
  proposed_title?: string | null;
  proposed_summary?: string | null;
  proposed_tags?: string[] | null;
  proposed_transcript?: string | null;
  created_at?: string | null;
}

export interface NoteOut {
  id: string;
  author: AuthorOut;
  space_id: string | null;
  title: string | null;
  body: string;
  summary: string | null;
  transcript_text: string | null;
  entry_date: string;
  location_name: string | null;
  latitude: number | null;
  longitude: number | null;
  location_source: LocationSource;
  source: NoteSource;
  tags: TagOut[];
  attachments: AttachmentOut[];
  date_refs: DateRefOut[];
  comments_count: number;
  active_job: ActiveJobOut | null;
  has_pending_review: boolean;
  pending_suggestion: PendingSuggestion | null;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
  telegram_msg_id: number | null;
  pinned_at: string | null;
}

export interface DeleteNoteResult {
  ok: true;
  id: string;
  note_id: string;
  deleted: true;
  deleted_at: string | null;
  restore_url: string;
  permanent_delete_url: string;
  undo: {
    restore_url: string;
    permanent_delete_url: string;
  };
}

export interface FeedResponse {
  items: NoteOut[];
  next_cursor: string | null;
  pinned: NoteOut[];
  page?: number | null;
  per_page?: number | null;
  total?: number | null;
  pages?: number | null;
}

export interface SpaceOut {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  invite_code: string;
  role: SpaceRole;
  created_by: string;
  created_at: string;
}

export interface MemberOut {
  user_id: string;
  username: string;
  display_name: string;
  role: SpaceRole;
  joined_at: string;
}

export interface JobOut {
  id: string;
  note_id: string;
  attachment_id: string | null;
  stage: JobStage;
  status: JobStatus;
  attempts: number;
  error_message: string | null;
  provider_used: string | null;
  model_used: string | null;
  created_at: string;
  started_at: string | null;
  finished_at: string | null;
}

export interface CommentOut {
  id: string;
  note_id: string;
  author: AuthorOut;
  body: string;
  created_at: string;
  updated_at: string;
}

export interface ReviewListResponse {
  items: NoteOut[];
}

export interface AITestResponse {
  ok: boolean;
  status: number | null;
  latency_ms: number | null;
  detail: string | null;
  models: string[];
}

export interface AIModelsResponse {
  models: string[];
}

export interface SuggestionApplyInput {
  title?: string | null;
  summary?: string | null;
  transcript?: string | null;
  tags?: string[] | { include: boolean; values: string[] };
  include_title?: boolean;
  include_summary?: boolean;
  include_transcript?: boolean;
 include_tags?: boolean;
  transcript_body_action?: "auto" | "none" | "replace" | "append";
}

export interface GeocodeResult {
  display_name: string;
  name?: string;
  latitude: number;
  longitude: number;
  country?: string | null;
}

export interface CalendarDayOut {
  date: string;
  has_entries: boolean;
  has_refs: boolean;
  entry_count: number;
  ref_count: number;
}

export interface CalendarMonthOut {
  month: string;
  days: CalendarDayOut[];
}

export interface CalendarDayDetailOut {
  date: string;
  entries: NoteOut[];
  referenced: NoteOut[];
}

export interface MapNoteOut {
  id: string;
  title: string | null;
  snippet: string | null;
  entry_date: string;
  latitude: number;
  longitude: number;
  location_name: string | null;
  thumb_url: string | null;
}

export interface MapNotesResponse {
  items: MapNoteOut[];
}

export interface AISettingsOut {
  auto_transcribe: boolean;
  auto_title: boolean;
  auto_summary: boolean;
  auto_tags: boolean;
  review_mode: string;
  custom_prompt: string;
  text_configured?: boolean;
  audio_configured?: boolean;
}

export type AISettingsUpdate = Partial<AISettingsOut>;

export interface ServerAISettingsOut {
  text_provider: string;
  text_base_url: string;
  text_api_key: string | null;
  text_model: string;
  text_json_mode: string;
  text_custom_headers: Record<string, string>;
  audio_provider: string;
  audio_base_url: string;
  audio_api_key: string | null;
  audio_model: string;
  audio_language: string;
  audio_custom_headers: Record<string, string>;
  text_configured?: boolean;
  audio_configured?: boolean;
}

export type ServerAISettingsUpdate = Partial<ServerAISettingsOut>;

export interface AdminAIDefaults {
  provider: string;
  base_url: string;
  model: string;
  json_mode?: string | null;
  api_key_masked: string | null;
}

export interface AdminStats {
  users: number;
  notes: number;
  attachments: number;
  comments: number;
  spaces: number;
  pending_reviews: number;
  jobs_queued: number;
  jobs_running: number;
  jobs_failed: number;
  storage_bytes: number;
  database_size_bytes: number | null;
}

export interface AdminSettings {
  send_images_to_llm: boolean;
  allow_registration: boolean;
  worker_concurrency: number;
  default_text: AdminAIDefaults;
  default_audio: AdminAIDefaults;
}

export interface AdminSettingsUpdate {
  send_images_to_llm?: boolean;
  allow_registration?: boolean;
}

export interface AdminUserOut {
  id: string;
  email: string;
  username: string;
  display_name: string;
  is_admin: boolean;
  is_active: boolean;
  disabled_at: string | null;
  telegram_linked: boolean;
  created_at: string;
}

export interface AdminUserUpdate {
  is_active?: boolean;
  is_admin?: boolean;
}

export interface RegistrationInviteOut {
  id: string;
  created_by: string;
  max_uses: number;
  uses_count: number;
  expires_at: string;
  revoked_at: string | null;
  created_at: string;
}

export interface RegistrationInviteCreatedOut extends RegistrationInviteOut {
  token: string;
  link: string;
  invite_url: string;
}

export interface RegistrationInviteCreate {
  max_uses?: number;
  expires_in_days?: number;
}

export interface PasswordResetTokenOut {
  token: string;
  link: string;
  reset_url: string;
  expires_at: string;
}

export interface AIProviderTestInput {
  kind: "text" | "audio";
  provider: string;
  base_url: string;
  api_key: string | null;
  model: string;
  json_mode?: string;
  language?: string;
  custom_headers?: Record<string, string>;
}

export interface AIProviderModelsInput {
  kind: "text" | "audio";
  provider: string;
  base_url: string;
  api_key: string | null;
  custom_headers?: Record<string, string>;
}

export interface TelegramStatusOut {
  linked?: boolean;
  telegram_linked?: boolean;
  telegram_username?: string | null;
  username?: string | null;
  telegram_user_id?: number | null;
  pair_code?: string | null;
  pair_expires_at?: string | null;
  bot_configured?: boolean;
  bot_username?: string | null;
  bot_source?: "user" | "server" | "none";
  user_bot_configured?: boolean;
  bot_token_masked?: string | null;
}

export interface TelegramBotInput {
  token: string;
}

export interface TelegramPairCodeOut {
  code?: string;
  pair_code?: string;
  expires_at?: string | null;
  bot_username?: string | null;
  deep_link?: string | null;
}

export interface NoteCreateInput {
  title?: string | null;
  body: string;
  entry_date?: string | null;
  space_id?: string | null;
  location_name?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  location_source?: LocationSource;
  tags?: string[];
  auto_process?: boolean;
}

export type NoteUpdateInput = Partial<{
  title: string | null;
  body: string;
  summary: string | null;
  entry_date: string;
  location_name: string | null;
  latitude: number | null;
  longitude: number | null;
  location_source: LocationSource;
  pinned: boolean;
  transcript_text: string | null;
}>;

export interface NoteListParams {
  space_id?: string | null;
  q?: string;
  tags?: string;
  date_from?: string;
  date_to?: string;
  voice?: boolean;
  media?: boolean;
  needs_review?: boolean;
  pinned?: boolean;
  has_location?: boolean;
  include_pinned?: boolean;
  cursor?: string | null;
  limit?: number;
  page?: number;
  per_page?: number;
}
