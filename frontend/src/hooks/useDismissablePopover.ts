import { useEffect, useRef, type RefObject } from "react";

/**
 * Dismiss a popover on Escape or a pointer press outside its container.
 * The returned ref goes on the element that wraps both trigger and panel.
 */
export function useDismissablePopover<T extends HTMLElement = HTMLElement>(
  open: boolean,
  onDismiss: () => void,
): RefObject<T | null> {
  const containerRef = useRef<T | null>(null);
  const onDismissRef = useRef(onDismiss);
  onDismissRef.current = onDismiss;

  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (event: MouseEvent) => {
      const container = containerRef.current;
      if (container && !container.contains(event.target as Node)) {
        onDismissRef.current();
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onDismissRef.current();
    };
    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [open]);

  return containerRef;
}
