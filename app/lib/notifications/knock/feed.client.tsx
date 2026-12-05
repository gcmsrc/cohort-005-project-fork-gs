import { useMemo, type ReactNode } from "react";
import { KnockFeedProvider, KnockProvider, useKnockFeed } from "@knocklabs/react";
import type { FeedClient, FeedItem } from "../types";
import { FeedClientContext } from "../use-notification-feed";
import type { KnockFeedSession } from "./feed-session";
import { fromKnockFeedItem } from "./feed-items";

// ─── The Knock adapter (client) ───
// The only client file that imports Knock's React package (ADR 0014). It opens
// the user's own feed with the token the root loader signed, takes Knock's
// headless feed client from `useKnockFeed()`, and hands it to
// `useNotificationFeed()` as a Cadence `FeedClient`. Read, archive and
// mark-all-read go straight from the browser to Knock with the user's token.
//
// `.client.tsx`: never part of the server bundle, so server rendering never
// opens a Knock connection. `NotificationFeedClientProvider` loads it lazily,
// after hydration.

const SESSION_URL = "/api/notifications/session";

type KnockFeed = ReturnType<typeof useKnockFeed>["feedClient"];

/** Fetches a freshly signed token before the current one expires. */
async function refreshUserToken(): Promise<string | void> {
  const response = await fetch(SESSION_URL, { headers: { Accept: "application/json" } });
  if (!response.ok) return;
  const session: { provider?: unknown; userToken?: unknown } = await response.json();
  if (session.provider === "knock" && typeof session.userToken === "string") {
    return session.userToken;
  }
}

function toFeedItems(knockItems: Parameters<typeof fromKnockFeedItem>[0][]): FeedItem[] {
  return knockItems.flatMap((item) => {
    const feedItem = fromKnockFeedItem(item);
    return feedItem ? [feedItem] : [];
  });
}

/** Cadence's `FeedClient` on Knock's feed client. */
function knockFeedClient(feed: KnockFeed): FeedClient {
  const loaded = (ids: string[]) => {
    const wanted = new Set(ids);
    return feed.getState().items.filter((item) => wanted.has(item.id));
  };

  return {
    async fetchPage({ before, limit }) {
      if (before === null) {
        // Replaces what Knock's store holds with the newest page.
        await feed.fetch({ page_size: limit });
        const { items, metadata } = feed.getState();
        const page = items.slice(0, limit);
        return {
          items: toFeedItems(page),
          olderCount: Math.max(0, metadata.total_count - page.length),
        };
      }

      const cursorItem = feed.getState().items.find((item) => item.id === before);
      if (!cursorItem) return { items: [], olderCount: 0 };
      // Appends the page after `before` to Knock's store.
      await feed.fetch({ page_size: limit, after: cursorItem.__cursor });
      const { items, metadata } = feed.getState();
      const start = items.findIndex((item) => item.id === before) + 1;
      const page = items.slice(start, start + limit);
      return {
        items: toFeedItems(page),
        olderCount: Math.max(0, metadata.total_count - start - page.length),
      };
    },

    async markRead(ids) {
      const unread = loaded(ids).filter((item) => item.read_at === null);
      if (unread.length > 0) await feed.markAsRead(unread);
    },

    async archive(ids) {
      const items = loaded(ids);
      if (items.length > 0) await feed.markAsArchived(items);
    },

    async markAllRead() {
      await feed.markAllAsRead();
    },
  };
}

export default function KnockFeedClientProvider({
  session,
  children,
}: {
  session: KnockFeedSession;
  children: ReactNode;
}) {
  return (
    <KnockProvider
      // A different user (DevUI switching) gets a fresh client and feed.
      key={session.knockUserId}
      apiKey={session.publicKey}
      user={{ id: session.knockUserId }}
      userToken={session.userToken}
      onUserTokenExpiring={refreshUserToken}
      // The server identifies users; the client never writes user properties.
      identificationStrategy="skip"
    >
      <KnockFeedProvider feedId={session.feedChannelId}>
        <KnockFeedClientBridge>{children}</KnockFeedClientBridge>
      </KnockFeedProvider>
    </KnockProvider>
  );
}

function KnockFeedClientBridge({ children }: { children: ReactNode }) {
  const { feedClient } = useKnockFeed();
  const client = useMemo(() => knockFeedClient(feedClient), [feedClient]);
  return <FeedClientContext.Provider value={client}>{children}</FeedClientContext.Provider>;
}
