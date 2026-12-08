import { API_BASE, buildQuery, request } from "../http";

export type ExportFormat = "zip" | "json" | "markdown";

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
