import { useCallback, useEffect, useRef, useState } from "react";

/** A short-lived message that is always cleared on change and on unmount. */
export function useTransientNotice(durationMs = 3000) {
  const [notice, setNotice] = useState<string | null>(null);
  const timerRef = useRef<number | undefined>(undefined);

  const clearNotice = useCallback(() => {
    clearTimeout(timerRef.current);
    timerRef.current = undefined;
    setNotice(null);
  }, []);

  const showNotice = useCallback(
    (message: string) => {
      clearTimeout(timerRef.current);
      setNotice(message);
      timerRef.current = window.setTimeout(() => {
        timerRef.current = undefined;
        setNotice(null);
      }, durationMs);
    },
    [durationMs],
  );

  useEffect(() => () => clearTimeout(timerRef.current), []);

  return { notice, showNotice, clearNotice } as const;
}
