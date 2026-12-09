import { useState } from "react";
import { Sparkles, Users } from "lucide-react";
import type { TagOut } from "../../api/types";
import { cn } from "../../lib/utils";
import { EntryDateChip } from "./ComposerAids";
import { QUIET_LOCATION, QUIET_MOOD } from "./composerStyles";
import { LocationPicker, type LocationValue } from "./LocationPicker";
import { MoodMenu } from "./MoodMenu";

interface ComposerMetaProps {
  spaceId: string | null;
  location: LocationValue;
  onLocationChange: (value: LocationValue) => void;
  entryDate: string | null;
  onEntryDateChange: (value: string | null) => void;
  tags: TagOut[];
  onTagsChange: (tags: TagOut[]) => void;
  disabled: boolean;
}

export function ComposerMeta({
  spaceId,
  location,
  onLocationChange,
  entryDate,
  onEntryDateChange,
  tags,
  onTagsChange,
  disabled,
}: ComposerMetaProps) {
  const [moodOpen, setMoodOpen] = useState(false);

  return (
    <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-3 border-b border-quiet pb-6 sm:pb-8">
      <div className="meta-label flex min-w-0 items-center gap-2 pt-0.5">
        {spaceId ? (
          <Users className="h-3.5 w-3.5 shrink-0" />
        ) : (
          <Sparkles className="h-3.5 w-3.5 shrink-0" />
        )}
        <span className="truncate">{spaceId ? "Space journal" : "Personal journal"}</span>
      </div>
      <div className="flex min-w-0 flex-wrap items-center justify-end gap-x-3 gap-y-2 text-xs">
        <div
          className={cn(
            "flex min-w-0 max-w-[10rem] items-center sm:max-w-[14rem]",
            QUIET_LOCATION,
          )}
        >
          <LocationPicker value={location} onChange={onLocationChange} disabled={disabled} />
        </div>
        <EntryDateChip value={entryDate} onChange={onEntryDateChange} disabled={disabled} />
        <div className={QUIET_MOOD}>
          <MoodMenu
            open={moodOpen}
            onOpenChange={setMoodOpen}
            tags={tags}
            onTagsChange={onTagsChange}
            disabled={disabled}
          />
        </div>
      </div>
    </div>
  );
}
