import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useLocation } from "react-router";
import { fakeFeedClient } from "./fake-client";
import { archiveItems, groupFeed, markItemsRead, type FeedGroup } from "./feed";
import type { FeedClient, FeedItem } from "./types";

// ─── useNotificationFeed ───
// The Cadence-owned feed hook the bell is built on (ADR 0014). The feed UI
// never talks to a provider directly: the hook drives a `FeedClient`, so
// swapping provider swaps the client adapter, not the UI.
//
// It loads 50 items at a time; Load older fetches the next page. Items are
// grouped per type, subject and calendar day over what is loaded, so a group
// may be split across pages until Load older is clicked. It refetches what is
// loaded on every navigation, so a Notification raised on one page shows up on
// the next.

const PAGE_SIZE = 50;

export type NotificationFeed = {
  /** Loaded Notifications grouped per type, subject and day, newest first. */
  groups: FeedGroup[];
  hasUnread: boolean;
  /** How many older Notifications Load older can still bring in. */
  olderCount: number;
  loadingOlder: boolean;
  loadOlder: () => void;
  /** Marks items read; a group passes all of its ids. */
  markRead: (ids: string[]) => void;
  /** Archives items; a group passes all of its ids. */
  archive: (ids: string[]) => void;
  markAllRead: () => Promise<void>;
};

function logError(what: string) {
  return (error: unknown) => console.error(`Could not ${what}`, error);
}

/**
 * The client adapter of the provider the root loader picked. The fake's is the
 * default; `NotificationFeedClientProvider` swaps in Knock's.
 */
export const FeedClientContext = createContext<FeedClient>(fakeFeedClient);

export function useNotificationFeed(client?: FeedClient): NotificationFeed {
  const contextClient = useContext(FeedClientContext);
  return useFeedWith(client ?? contextClient);
}

function useFeedWith(client: FeedClient): NotificationFeed {
  const location = useLocation();
  const [items, setItems] = useState<FeedItem[]>([]);
  const [olderCount, setOlderCount] = useState(0);
  const [loadingOlder, setLoadingOlder] = useState(false);
  // How many items are loaded, so a refetch keeps the pages already shown.
  const loadedCount = useRef(0);
  // Changes made in this session. Clicking an item marks it read and
  // navigates at once, so the refetch can overtake the write; these keep the
  // dot (or the archived item) from coming back.
  const readIds = useRef(new Set<string>());
  const archivedIds = useRef(new Set<string>());
  // Mark all as read covers what had arrived by then, not later arrivals.
  const allReadUpTo = useRef<string | null>(null);

  const applyLocalChanges = useCallback(
    (loaded: FeedItem[]) =>
      loaded
        .filter((item) => !archivedIds.current.has(item.id))
        .map((item) =>
          readIds.current.has(item.id) ||
          (allReadUpTo.current !== null &&
            item.insertedAt <= allReadUpTo.current)
            ? { ...item, read: true }
            : item
        ),
    []
  );

  useEffect(() => {
    let cancelled = false;
    client
      .fetchPage({
        before: null,
        limit: Math.max(PAGE_SIZE, loadedCount.current),
      })
      .then((page) => {
        if (cancelled) return;
        loadedCount.current = page.items.length;
        setItems(applyLocalChanges(page.items));
        setOlderCount(page.olderCount);
      })
      .catch(logError("load Notifications"));
    return () => {
      cancelled = true;
    };
  }, [client, applyLocalChanges, location.key]);

  const loadOlder = useCallback(() => {
    const oldest = items.at(-1);
    if (!oldest || loadingOlder) return;
    setLoadingOlder(true);
    client
      .fetchPage({ before: oldest.id, limit: PAGE_SIZE })
      .then((page) => {
        loadedCount.current += page.items.length;
        setItems((current) => [...current, ...applyLocalChanges(page.items)]);
        setOlderCount(page.olderCount);
      })
      .catch(logError("load older Notifications"))
      .finally(() => setLoadingOlder(false));
  }, [client, items, loadingOlder, applyLocalChanges]);

  const markRead = useCallback(
    (ids: string[]) => {
      if (ids.length === 0) return;
      for (const id of ids) readIds.current.add(id);
      setItems((current) => markItemsRead(current, ids));
      client.markRead(ids).catch(logError("mark Notifications read"));
    },
    [client]
  );

  const archive = useCallback(
    (ids: string[]) => {
      if (ids.length === 0) return;
      for (const id of ids) archivedIds.current.add(id);
      setItems((current) => archiveItems(current, ids));
      client.archive(ids).catch(logError("archive Notifications"));
    },
    [client]
  );

  const markAllRead = useCallback(async () => {
    allReadUpTo.current = new Date().toISOString();
    setItems((current) => current.map((item) => ({ ...item, read: true })));
    await client.markAllRead().catch(logError("mark all Notifications read"));
  }, [client]);

  const groups = useMemo(() => groupFeed(items), [items]);

  return {
    groups,
    hasUnread: items.some((item) => !item.read),
    olderCount,
    loadingOlder,
    loadOlder,
    markRead,
    archive,
    markAllRead,
  };
}
