import type { NotificationType } from "./catalogue";
import type { KnockFeedSession } from "./knock/feed-session";

// ─── Provider-neutral Notification types ───
// Shared by the server (providers) and the client (the feed). Nothing here
// imports a provider package.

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

/** What a provider keeps about a user. */
export type NotificationUser = {
  id: number;
  name: string;
  email: string;
};

/**
 * What the root loader hands the client so it can open the user's own feed.
 * Opaque to everything but the client feed adapter of the same provider.
 */
export type FeedSession = { provider: "fake" } | KnockFeedSession;

/**
 * The Cadence-owned seam every provider implements (ADR 0014). Application
 * code never calls it directly: it goes through the wrappers in
 * `notify.server.ts`, which enforce the actor and error rules first.
 *
 * `getPreferences` / `setPreferences` from ADR 0014 are not built: with email
 * and push out of scope, nothing can be turned off.
 */
export interface NotificationProvider {
  send(notification: OutgoingNotification): Promise<void>;
  /** Upserts the user's name and email in the provider. */
  identify(user: NotificationUser): Promise<void>;
  /** Opens one user's feed for the client, and only theirs. */
  feedSession(userId: number): Promise<FeedSession>;
  /** Archives every recipient's Notifications older than `days` days at `now`. */
  archiveOlderThan(days: number, now: Date): Promise<void>;
}
