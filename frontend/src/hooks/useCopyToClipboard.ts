import { useCallback, useEffect, useRef, useState } from "react";

/** Copies text and exposes a short-lived `copied` flag for button feedback. */
export function useCopyToClipboard(resetAfterMs = 1500) {
  const [copied, setCopied] = useState(false);
  const timerRef = useRef<number | undefined>(undefined);

  useEffect(() => () => clearTimeout(timerRef.current), []);

  const copy = useCallback(
    async (text: string): Promise<boolean> => {
      clearTimeout(timerRef.current);
      timerRef.current = undefined;
      try {
        await navigator.clipboard.writeText(text);
        setCopied(true);
        timerRef.current = window.setTimeout(() => {
          timerRef.current = undefined;
          setCopied(false);
        }, resetAfterMs);
        return true;
      } catch {
        setCopied(false);
        return false;
      }
    },
    [resetAfterMs],
  );

  return { copied, copy } as const;
}
