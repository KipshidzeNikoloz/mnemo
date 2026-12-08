import { Link2 } from "lucide-react";
import type { TagOut } from "../../api/types";
import { cn } from "../../lib/utils";
import { AttachmentPicker } from "./AttachmentPicker";
import { AudioRecorder } from "./AudioRecorder";
import { LocationPicker, type LocationValue } from "./LocationPicker";
import { TagPicker } from "./TagPicker";

interface ComposerToolsProps {
  spaceId: string | null;
  files: File[];
  onFilesChange: (files: File[]) => void;
  tags: TagOut[];
  onTagsChange: (tags: TagOut[]) => void;
  location: LocationValue;
  onLocationChange: (value: LocationValue) => void;
  recordedCount: number;
  onRecorded: (file: File) => void;
  linkPickerOpen: boolean;
  onOpenLinkPicker: () => void;
  disabled: boolean;
}

export function ComposerTools({
  spaceId,
  files,
  onFilesChange,
  tags,
  onTagsChange,
  location,
  onLocationChange,
  recordedCount,
  onRecorded,
  linkPickerOpen,
  onOpenLinkPicker,
  disabled,
}: ComposerToolsProps) {
  return (
    <div
      className="mt-2 flex flex-wrap items-center gap-2 border-t border-stone-100 pt-2 dark:border-stone-800 sm:mt-2.5 sm:pt-2.5"
      role="group"
      aria-label="Add to this entry"
    >
      <AudioRecorder
        onRecorded={onRecorded}
        disabled={disabled}
        label={recordedCount ? "Record another" : "Record voice"}
      />
      <AttachmentPicker files={files} onChange={onFilesChange} disabled={disabled} />
      <TagPicker spaceId={spaceId} selected={tags} onChange={onTagsChange} disabled={disabled} />
      <LocationPicker value={location} onChange={onLocationChange} disabled={disabled} />
      <button
        type="button"
        onClick={onOpenLinkPicker}
        disabled={disabled}
        className={cn(
          "inline-flex min-h-11 items-center gap-1.5 rounded-full border px-2.5 text-xs font-medium transition disabled:cursor-not-allowed disabled:opacity-50 sm:min-h-9",
          linkPickerOpen
            ? "border-teal-300 bg-teal-50 text-teal-800 dark:border-teal-700 dark:bg-teal-900/30 dark:text-teal-300"
            : "border-stone-200 bg-white text-stone-600 hover:border-teal-300 hover:bg-teal-50 hover:text-teal-700 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-300 dark:hover:border-teal-700 dark:hover:bg-teal-900/20 dark:hover:text-teal-300",
        )}
        aria-haspopup="dialog"
      >
        <Link2 className="h-4 w-4" />
        Link note
      </button>
    </div>
  );
}
