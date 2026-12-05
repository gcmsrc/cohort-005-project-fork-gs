import { useEffect } from "react";

/**
 * Scrolls the row a Notification's deep link focused into the middle of the
 * screen. `elementId` is null when nothing is focused. Pass `rerunKey` when
 * something else (such as a filter) can re-render the row, so it scrolls again.
 */
export function useScrollToFocused(elementId: string | null, rerunKey?: unknown) {
  useEffect(() => {
    if (elementId === null) return;
    document.getElementById(elementId)?.scrollIntoView({ block: "center" });
  }, [elementId, rerunKey]);
}
