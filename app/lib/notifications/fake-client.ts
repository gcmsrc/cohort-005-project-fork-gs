import type { FeedClient, FeedPage } from "./types";

// ─── The fake provider's client adapter ───
// Reads and updates the fake store through the dev-only `api/notifications`
// route. The Knock client adapter implements the same `FeedClient`.

const FEED_URL = "/api/notifications";

async function post(body: unknown): Promise<void> {
  const response = await fetch(FEED_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!response.ok) {
    throw new Error(`The feed answered ${response.status}`);
  }
}

export const fakeFeedClient: FeedClient = {
  async fetchPage({ before, limit }) {
    const params = new URLSearchParams({ limit: String(limit) });
    if (before !== null) params.set("before", before);
    const response = await fetch(`${FEED_URL}?${params}`, {
      headers: { Accept: "application/json" },
    });
    if (!response.ok) return { items: [], olderCount: 0 };
    const page: FeedPage = await response.json();
    return page;
  },
  markRead: (ids) => post({ intent: "mark-read", ids }),
  archive: (ids) => post({ intent: "archive", ids }),
  markAllRead: () => post({ intent: "mark-all-read" }),
};
