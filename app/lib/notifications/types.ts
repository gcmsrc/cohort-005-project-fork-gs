import type { NotificationType } from "./catalogue";

// ─── Provider-neutral Notification types ───
// Shared by the server (providers) and the client (the feed). Nothing here
// names a provider.

/**
 * One Notification as a provider receives it: already filtered (the actor is
 * never a recipient) and already worded by the catalogue.
 */
export type OutgoingNotification = {
  type: NotificationType;
  actor: number;
  recipients: number[];
  subject: string;
  text: string;
  url: string;
  data: Record<string, unknown>;
};

/** One Notification in one recipient's feed. */
export type FeedItem = {
  id: string;
  type: NotificationType;
  actor: number;
  subject: string;
  text: string;
  url: string;
  insertedAt: string;
  read: boolean;
  /**
   * The payload `notify` was given for this type. The feed hands it to the
   * catalogue's folded-text builder when this item is folded into a group.
   */
  data: Record<string, unknown>;
};

/** One page of a feed, newest first. */
export type FeedPage = {
  items: FeedItem[];
  /** How many older items are left after this page. */
  olderCount: number;
};

/**
 * The client half of the seam: what `useNotificationFeed()` needs from a
 * provider, read and written with the current user's own session.
 */
export interface FeedClient {
  /** `limit` items older than the item `before` (the newest when null). */
  fetchPage(options: { before: string | null; limit: number }): Promise<FeedPage>;
  markRead(ids: string[]): Promise<void>;
  archive(ids: string[]): Promise<void>;
  markAllRead(): Promise<void>;
}

/**
 * The Cadence-owned seam every provider implements (ADR 0014). Application
 * code never calls it directly — it goes through `notify`, which enforces the
 * actor and error rules first.
 *
 * Later operations from ADR 0014 (`identify`, `feedSession`,
 * `archiveOlderThan`) are added here as the tickets that need them land.
 */
export interface NotificationProvider {
  send(notification: OutgoingNotification): Promise<void>;
}
