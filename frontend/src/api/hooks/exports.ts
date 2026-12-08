import { useMutation, useQueryClient } from "@tanstack/react-query";
import { importJournal } from "../endpoints/exports";
import { invalidateNoteData } from "./shared";

export function useImportJournal() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ file, spaceId }: { file: File; spaceId?: string | null }) =>
      importJournal(file, spaceId),
    onSuccess: () => invalidateNoteData(qc),
  });
}
