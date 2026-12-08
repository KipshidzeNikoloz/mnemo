import { useState, type ReactNode } from "react";
import { Copy, MoreHorizontal, Pencil, Pin, PinOff, RotateCw, Trash2 } from "lucide-react";
import { useDismissablePopover } from "../../hooks/useDismissablePopover";
import { cn } from "../../lib/utils";
import { FOOTER_TARGET, TOUCH_TARGET } from "./noteCardStyles";

interface NoteCardMenuProps {
  pinned: boolean;
  copied: boolean;
  hasAudio: boolean;
  pinPending: boolean;
  reprocessPending: boolean;
  deletePending: boolean;
  onEdit: () => void;
  onTogglePin: () => void;
  onCopyLink: () => void;
  onReprocess: (tasks?: string[]) => void;
  onRemove: () => void;
}

interface MenuItemProps {
  icon: ReactNode;
  label: string;
  onClick: () => void;
  disabled?: boolean;
  danger?: boolean;
}

function MenuItem({ icon, label, onClick, disabled, danger }: MenuItemProps) {
  return (
    <button
      role="menuitem"
      onClick={onClick}
      disabled={disabled}
      className={cn(
        "flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-xs font-medium transition disabled:opacity-50",
        TOUCH_TARGET,
        danger
          ? "text-red-600 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-950/40"
          : "text-stone-700 hover:bg-stone-100 dark:text-stone-200 dark:hover:bg-stone-800",
      )}
    >
      {icon}
      {label}
    </button>
  );
}

export function NoteCardMenu({
  pinned,
  copied,
  hasAudio,
  pinPending,
  reprocessPending,
  deletePending,
  onEdit,
  onTogglePin,
  onCopyLink,
  onReprocess,
  onRemove,
}: NoteCardMenuProps) {
  const [open, setOpen] = useState(false);
  const containerRef = useDismissablePopover<HTMLDivElement>(open, () => setOpen(false));
  const run = (action: () => void) => {
    setOpen(false);
    action();
  };

  return (
    <div className="relative" ref={containerRef}>
      <button
        type="button"
        className={cn(
          FOOTER_TARGET,
          "btn-ghost inline-flex items-center justify-center gap-1.5 rounded-full px-2.5 text-xs font-medium text-stone-600 transition dark:text-stone-300",
          open ? "bg-stone-100 dark:bg-stone-800" : "",
        )}
        onClick={() => setOpen((value) => !value)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label="Note actions"
        title={copied ? "Link copied" : "Note actions"}
      >
        <MoreHorizontal className="h-4 w-4" />
        More
      </button>

      {open ? (
        <div
          role="menu"
          className="absolute bottom-full left-0 z-50 mb-1 w-56 rounded-xl border border-stone-200 bg-white p-1 shadow-lg dark:border-stone-700 dark:bg-stone-900"
        >
          <MenuItem
            icon={<Pencil className="h-3.5 w-3.5" />}
            label="Edit"
            onClick={() => run(onEdit)}
          />
          <MenuItem
            icon={pinned ? <PinOff className="h-3.5 w-3.5" /> : <Pin className="h-3.5 w-3.5" />}
            label={pinned ? "Unpin" : "Pin"}
            onClick={() => run(onTogglePin)}
            disabled={pinPending}
          />
          <MenuItem
            icon={<Copy className="h-3.5 w-3.5" />}
            label={copied ? "Link copied" : "Copy link"}
            onClick={() => run(onCopyLink)}
          />
          <div className="my-1 border-t border-stone-100 dark:border-stone-800" />
          <MenuItem
            icon={<RotateCw className="h-3.5 w-3.5" />}
            label="Re-run all AI"
            onClick={() => run(() => onReprocess())}
            disabled={reprocessPending}
          />
          <MenuItem
            icon={<RotateCw className="h-3.5 w-3.5" />}
            label="Re-run title only"
            onClick={() => run(() => onReprocess(["title"]))}
            disabled={reprocessPending}
          />
          <MenuItem
            icon={<RotateCw className="h-3.5 w-3.5" />}
            label="Re-run summary only"
            onClick={() => run(() => onReprocess(["summary"]))}
            disabled={reprocessPending}
          />
          <MenuItem
            icon={<RotateCw className="h-3.5 w-3.5" />}
            label="Re-run tags only"
            onClick={() => run(() => onReprocess(["tags"]))}
            disabled={reprocessPending}
          />
          {hasAudio ? (
            <MenuItem
              icon={<RotateCw className="h-3.5 w-3.5" />}
              label="Re-run transcription"
              onClick={() => run(() => onReprocess(["transcribe"]))}
              disabled={reprocessPending}
            />
          ) : null}
          <div className="my-1 border-t border-stone-100 dark:border-stone-800" />
          <MenuItem
            icon={<Trash2 className="h-3.5 w-3.5" />}
            label="Move to Trash"
            onClick={() => run(onRemove)}
            disabled={deletePending}
            danger
          />
        </div>
      ) : null}
    </div>
  );
}
