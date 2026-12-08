import { useCallback, type KeyboardEvent, type RefObject } from "react";
import { applyMarkdownFormat, type MarkdownAction } from "./MarkdownToolbar";

/**
 * Shared formatting entry point for composer and note-editor textareas:
 * toolbar action and Ctrl/Cmd+B, I, K all restore the edited selection.
 */
export function useMarkdownShortcuts(
  textareaRef: RefObject<HTMLTextAreaElement | null>,
  setText: (text: string) => void,
) {
  const applyFormat = useCallback(
    (action: MarkdownAction) => {
      const element = textareaRef.current;
      if (!element) return;
      const result = applyMarkdownFormat(
        element.value,
        element.selectionStart,
        element.selectionEnd,
        action,
      );
      setText(result.text);
      window.requestAnimationFrame(() => {
        const next = textareaRef.current;
        if (!next) return;
        next.focus();
        next.setSelectionRange(result.selectionStart, result.selectionEnd);
      });
    },
    [textareaRef, setText],
  );

  const onKeyDown = useCallback(
    (event: KeyboardEvent<HTMLTextAreaElement>) => {
      if (!(event.metaKey || event.ctrlKey) || event.altKey) return;
      const key = event.key.toLowerCase();
      const action =
        key === "b" ? "bold" : key === "i" ? "italic" : key === "k" ? "link" : null;
      if (!action) return;
      event.preventDefault();
      applyFormat(action);
    },
    [applyFormat],
  );

  return { applyFormat, onKeyDown };
}
