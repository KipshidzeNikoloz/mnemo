import { useCallback, useEffect, useRef, useState } from "react";
import { Modal } from "../ui/Modal";

interface Shortcut {
  keys: string[];
  description: string;
}

const SHORTCUTS: Shortcut[] = [
  { keys: ["Ctrl/⌘", "B"], description: "Bold (while editing)" },
  { keys: ["Ctrl/⌘", "I"], description: "Italic (while editing)" },
  { keys: ["Ctrl/⌘", "K"], description: "Insert link (while editing)" },
  { keys: ["Enter"], description: "Post a comment" },
  { keys: ["/"], description: "Focus search" },
  { keys: ["?"], description: "Open or close this help" },
  { keys: ["Esc"], description: "Close a dialog or the lightbox" },
  { keys: ["←", "→"], description: "Previous / next image in the lightbox" },
];

function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  if (target.closest("[contenteditable='true']")) return true;
  return Boolean(target.closest("input, textarea, select"));
}

function focusSearch(): boolean {
  const inputs = Array.from(
    document.querySelectorAll<HTMLInputElement>("input[aria-label='Search notes']"),
  );
  const visibleInput = inputs.find((input) => input.offsetParent !== null);
  if (visibleInput) {
    visibleInput.focus();
    const end = visibleInput.value.length;
    visibleInput.setSelectionRange(end, end);
    return true;
  }

  const trigger = Array.from(
    document.querySelectorAll<HTMLButtonElement>("button[aria-label='Search and filters']"),
  ).find((button) => button.offsetParent !== null);
  if (!trigger) return false;

  trigger.click();
  window.setTimeout(() => {
    document.querySelector<HTMLInputElement>("input[aria-label='Search notes']")?.focus();
  }, 0);
  return true;
}

export function ShortcutHelp() {
  const [open, setOpen] = useState(false);
  const previousFocus = useRef<HTMLElement | null>(null);

  const close = useCallback(() => setOpen(false), []);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.repeat || event.altKey || event.ctrlKey || event.metaKey) return;
      if (isTypingTarget(event.target)) return;

      if (event.key === "?") {
        event.preventDefault();
        if (open) {
          close();
          return;
        }
        if (document.querySelector("[role='dialog'][aria-modal='true']")) return;
        previousFocus.current =
          document.activeElement instanceof HTMLElement ? document.activeElement : null;
        setOpen(true);
        return;
      }

      if (event.key === "/" && !open) {
        if (document.querySelector("[role='dialog'][aria-modal='true']")) return;
        if (focusSearch()) event.preventDefault();
      }
    };

    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [open, close]);

  useEffect(() => {
    if (!open) return;
    const dialog = document.querySelector("[role='dialog'][aria-label='Keyboard shortcuts']");
    dialog?.querySelector<HTMLButtonElement>("button[aria-label='Close']")?.focus();

    return () => {
      const previous = previousFocus.current;
      previousFocus.current = null;
      if (previous?.isConnected) previous.focus();
    };
  }, [open]);

  return (
    <Modal open={open} onClose={close} title="Keyboard shortcuts">
      <p className="mb-4 text-sm text-stone-500 dark:text-stone-400">
        These shortcuts work outside of text fields.
      </p>
      <dl className="divide-y divide-stone-200 dark:divide-stone-800">
        {SHORTCUTS.map((shortcut) => (
          <div
            key={shortcut.description}
            className="flex flex-wrap items-center justify-between gap-2 py-2"
          >
            <dt className="text-sm text-stone-700 dark:text-stone-200">
              {shortcut.description}
            </dt>
            <dd className="flex items-center gap-1">
              {shortcut.keys.map((key) => (
                <kbd
                  key={key}
                  className="rounded border border-stone-200 bg-stone-50 px-1.5 py-0.5 text-[11px] font-medium text-stone-600 dark:border-stone-700 dark:bg-stone-800 dark:text-stone-300"
                >
                  {key}
                </kbd>
              ))}
            </dd>
          </div>
        ))}
      </dl>
    </Modal>
  );
}
