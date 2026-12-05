import { useCallback, useEffect, useRef, useState } from "react";
import { useLocation } from "react-router";
import type { FeedItem } from "./types";

// ─── useNotificationFeed ───
// The Cadence-owned feed hook the bell is built on (ADR 0014). The feed UI
// never talks to a provider directly, so swapping provider rewrites what is
// behind this hook, not the UI.
//
// For now it reads the fake provider through the dev-only `api/notifications`
// route. It refetches on every navigation, so a Notification raised on one
// page shows up on the next.

const FEED_URL = "/api/notifications";

export type NotificationFeed = {
  /** The current user's Notifications, newest first. */
  items: FeedItem[];
  hasUnread: boolean;
  markRead: (ids: string[]) => void;
};

async function fetchFeed(): Promise<FeedItem[]> {
  const response = await fetch(FEED_URL, { headers: { Accept: "application/json" } });
  if (!response.ok) return [];
  const body: { items: FeedItem[] } = await response.json();
  return body.items;
}

export function useNotificationFeed(): NotificationFeed {
  const location = useLocation();
  const [items, setItems] = useState<FeedItem[]>([]);
  // Ids marked read in this session. Clicking an item marks it read and
  // navigates at once, so the refetch can overtake the write; these keep the
  // dot from coming back.
  const readIds = useRef(new Set<string>());

  useEffect(() => {
    let cancelled = false;
    fetchFeed()
      .then((loaded) => {
        if (cancelled) return;
        setItems(
          loaded.map((item) =>
            readIds.current.has(item.id) ? { ...item, read: true } : item
          )
        );
      })
      .catch((error) => console.error("Could not load Notifications", error));
    return () => {
      cancelled = true;
    };
  }, [location.key]);

  const markRead = useCallback((ids: string[]) => {
    if (ids.length === 0) return;
    const toMark = new Set(ids);
    for (const id of ids) readIds.current.add(id);
    setItems((current) =>
      current.map((item) => (toMark.has(item.id) ? { ...item, read: true } : item))
    );
    fetch(FEED_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ intent: "mark-read", ids }),
    }).catch((error) => console.error("Could not mark Notifications read", error));
  }, []);

  return {
    items,
    hasUnread: items.some((item) => !item.read),
    markRead,
  };
}
