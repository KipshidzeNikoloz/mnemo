import { Link2 } from "lucide-react";
import type { TagOut } from "../../api/types";
import { cn } from "../../lib/utils";
import { AttachmentPicker } from "./AttachmentPicker";
import { QUIET_ATTACH, QUIET_TRIGGER } from "./composerStyles";
import { TagPicker } from "./TagPicker";

interface ComposerToolsProps {
  spaceId: string | null;
  files: File[];
  onFilesChange: (files: File[]) => void;
  tags: TagOut[];
  onTagsChange: (tags: TagOut[]) => void;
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
  linkPickerOpen,
  onOpenLinkPicker,
  disabled,
}: ComposerToolsProps) {
  return (
    <div
      className="flex min-w-0 flex-wrap items-center gap-x-1 gap-y-1"
      role="group"
      aria-label="Add to this entry"
    >
      <div className={QUIET_TRIGGER}>
        <TagPicker spaceId={spaceId} selected={tags} onChange={onTagsChange} disabled={disabled} />
      </div>
      <button
        type="button"
        onClick={onOpenLinkPicker}
        disabled={disabled}
        className={cn(
          "inline-flex min-h-0 items-center gap-1.5 rounded-md px-1.5 py-1 text-xs font-normal transition disabled:cursor-not-allowed disabled:opacity-50",
          linkPickerOpen
            ? "text-[var(--accent-mint-text)]"
            : "text-quiet hover:text-stone-200 dark:hover:text-stone-100",
        )}
        aria-haspopup="dialog"
      >
        <Link2 className="h-4 w-4" />
        Link note
      </button>
      <div className={cn("min-w-0", QUIET_ATTACH)}>
        <AttachmentPicker files={files} onChange={onFilesChange} disabled={disabled} />
      </div>
    </div>
  );
}
