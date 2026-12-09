import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { Copy, MoreHorizontal, Pencil, Pin, PinOff, RotateCw, Trash2 } from "lucide-react";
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
          : "text-stone-700 hover:bg-stone-100 dark:text-stone-200 dark:hover:bg-white/5",
      )}
    >
      {icon}
      {label}
    </button>
  );
}

interface Position {
  top: number;
  left: number;
  width: number;
  maxHeight: number;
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
  const [portalTarget, setPortalTarget] = useState<HTMLElement | null>(null);
  const [position, setPosition] = useState<Position | null>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const menuId = useId();

  const measure = useCallback(() => {
    const trigger = triggerRef.current;
    if (!trigger) return;
    const rect = trigger.getBoundingClientRect();
    const margin = 8;
    const width = Math.max(200, Math.min(288, window.innerWidth - margin * 2));
    const below = window.innerHeight - rect.bottom - margin;
    const above = rect.top - margin;
    const openUp = below < 300 && above > below;
    const available = openUp ? above : below;
    const maxHeight = Math.max(96, Math.min(360, available));
    const top = Math.min(
      Math.max(margin, openUp ? rect.top - maxHeight - margin : rect.bottom + margin),
      Math.max(margin, window.innerHeight - maxHeight - margin),
    );
    const left = Math.min(
      Math.max(margin, rect.right - width),
      Math.max(margin, window.innerWidth - width - margin),
    );
    setPosition((current) =>
      current &&
      current.top === top &&
      current.left === left &&
      current.width === width &&
      current.maxHeight === maxHeight
        ? current
        : { top, left, width, maxHeight },
    );
  }, []);

  useLayoutEffect(() => {
    if (!open) return;
    measure();
    window.addEventListener("resize", measure);
    window.addEventListener("scroll", measure, true);
    return () => {
      window.removeEventListener("resize", measure);
      window.removeEventListener("scroll", measure, true);
    };
  }, [open, measure]);

  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (event: MouseEvent) => {
      const target = event.target as Node;
      if (triggerRef.current?.contains(target) || panelRef.current?.contains(target)) return;
      setOpen(false);
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setOpen(false);
      triggerRef.current?.focus();
    };
    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const frame = window.requestAnimationFrame(() => {
      panelRef.current?.querySelector<HTMLButtonElement>('[role="menuitem"]')?.focus();
    });
    return () => window.cancelAnimationFrame(frame);
  }, [open]);

  const run = (action: () => void) => {
    setOpen(false);
    action();
  };

  const handlePanelKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
    const items = Array.from(
      panelRef.current?.querySelectorAll<HTMLButtonElement>(
        '[role="menuitem"]:not(:disabled)',
      ) ?? [],
    );
    if (!items.length) return;
    event.preventDefault();
    const current = items.indexOf(document.activeElement as HTMLButtonElement);
    const next =
      event.key === "Home"
        ? 0
        : event.key === "End"
          ? items.length - 1
          : event.key === "ArrowDown"
            ? (current + 1) % items.length
            : (current - 1 + items.length) % items.length;
    items[next]?.focus();
  };

  const toggle = () => {
    if (open) {
      setOpen(false);
      return;
    }
    // Portaling into the card keeps DOM scoping intact for callers and tests,
    // while fixed positioning keeps the panel out of the card's layout/clipping.
    setPortalTarget(triggerRef.current?.closest("article") ?? document.body);
    setOpen(true);
  };

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        className={cn(
          FOOTER_TARGET,
          "inline-flex items-center gap-1.5 px-2 text-[11px] font-medium uppercase tracking-[0.08em] text-stone-400 transition hover:bg-stone-100 hover:text-stone-800 dark:text-stone-400 dark:hover:bg-white/5 dark:hover:text-stone-100",
          open ? "bg-stone-100 dark:bg-white/5" : "",
        )}
        onClick={toggle}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        aria-label="Note actions"
        title={copied ? "Link copied" : "Note actions"}
      >
        <MoreHorizontal className="h-4 w-4" />
        More
      </button>

      {open && portalTarget && position
        ? createPortal(
            <div
              id={menuId}
              ref={panelRef}
              role="menu"
              aria-label="Note actions"
              onKeyDown={handlePanelKeyDown}
              style={{
                top: position.top,
                left: position.left,
                width: position.width,
                maxHeight: position.maxHeight,
              }}
              className="border-quiet fixed z-[1250] overflow-y-auto rounded-xl border border-stone-200 bg-white p-1 shadow-2xl dark:border-white/[0.08] dark:bg-[#1c1f21]"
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
              <div className={cn("my-1 border-t", "border-stone-100 dark:border-white/[0.06]")} />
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
              <div className={cn("my-1 border-t", "border-stone-100 dark:border-white/[0.06]")} />
              <MenuItem
                icon={<Trash2 className="h-3.5 w-3.5" />}
                label="Move to Trash"
                onClick={() => run(onRemove)}
                disabled={deletePending}
                danger
              />
            </div>,
            portalTarget,
          )
        : null}
    </>
  );
}
