import { randomUUID } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import type { FeedItem, FeedPage, NotificationProvider } from "./types";

// ─── The fake provider ───
// Stands in for Knock when no KNOCK_SECRET_API_KEY is set, the way the mailer
// falls back to .outbox/. It keeps each recipient's feed, newest first, and
// serves it to the real feed UI through the dev-only `api/notifications`
// route. Tests use the in-memory instance; local dev uses the folder one.

export interface FakeProvider extends NotificationProvider {
  /** A recipient's feed, newest first, without archived items. */
  feed(userId: number): Promise<FeedItem[]>;
  /** One page of the feed: `limit` items after the item `before`, if given. */
  page(userId: number, options: FeedPageOptions): Promise<FeedPage>;
  markRead(userId: number, ids: string[]): Promise<void>;
  markAllRead(userId: number): Promise<void>;
  archive(userId: number, ids: string[]): Promise<void>;
}

export type FeedPageOptions = { before: string | null; limit: number };

/** A feed item as the fake keeps it; archived items stay, hidden. */
type StoredItem = FeedItem & { archived?: boolean };

/** Where the fake keeps each recipient's feed. */
interface FeedStore {
  /** Every user who has a feed. */
  userIds(): number[];
  load(userId: number): StoredItem[];
  save(userId: number, items: StoredItem[]): void;
}

const DAY_MS = 24 * 60 * 60 * 1000;

function withoutArchived(items: StoredItem[]): FeedItem[] {
  return items
    .filter((item) => !item.archived)
    .map(({ archived: _archived, ...item }) => item);
}

function fakeProvider(store: FeedStore): FakeProvider {
  return {
    async send(notification) {
      const insertedAt = new Date().toISOString();
      for (const recipient of notification.recipients) {
        const item: FeedItem = {
          id: randomUUID(),
          type: notification.type,
          actor: notification.actor,
          subject: notification.subject,
          text: notification.text,
          url: notification.url,
          insertedAt,
          read: false,
          data: notification.data,
        };
        store.save(recipient, [item, ...store.load(recipient)]);
      }
    },

    // The fake shows names from the database, so there is nothing to keep
    // in step.
    async identify() {},

    async feedSession() {
      return { provider: "fake" };
    },

    async archiveOlderThan(days, now) {
      const cutoff = now.getTime() - days * DAY_MS;
      for (const userId of store.userIds()) {
        store.save(
          userId,
          store
            .load(userId)
            .map((item) =>
              new Date(item.insertedAt).getTime() < cutoff
                ? { ...item, archived: true }
                : item
            )
        );
      }
    },

    async feed(userId) {
      return withoutArchived(store.load(userId));
    },

    async page(userId, { before, limit }) {
      const items = withoutArchived(store.load(userId));
      const start =
        before === null
          ? 0
          : items.findIndex((item) => item.id === before) + 1;
      // An unknown cursor (archived meanwhile) means nothing older to show.
      if (before !== null && start === 0) return { items: [], olderCount: 0 };
      const page = items.slice(start, start + limit);
      return { items: page, olderCount: items.length - start - page.length };
    },

    async markRead(userId, ids) {
      const toMark = new Set(ids);
      store.save(
        userId,
        store
          .load(userId)
          .map((item) => (toMark.has(item.id) ? { ...item, read: true } : item))
      );
    },

    async markAllRead(userId) {
      store.save(
        userId,
        store.load(userId).map((item) => ({ ...item, read: true }))
      );
    },

    async archive(userId, ids) {
      const toArchive = new Set(ids);
      store.save(
        userId,
        store
          .load(userId)
          .map((item) =>
            toArchive.has(item.id) ? { ...item, archived: true } : item
          )
      );
    },
  };
}

export function inMemoryFakeProvider(): FakeProvider {
  const feeds = new Map<number, StoredItem[]>();
  return fakeProvider({
    userIds: () => [...feeds.keys()],
    load: (userId) => feeds.get(userId) ?? [],
    save: (userId, items) => feeds.set(userId, items),
  });
}

/** Keeps one JSON file per recipient in `directory` (gitignored `.notifications/`). */
export function folderFakeProvider(directory: string): FakeProvider {
  const fileFor = (userId: number) => join(directory, `user-${userId}.json`);
  return fakeProvider({
    userIds() {
      if (!existsSync(directory)) return [];
      return readdirSync(directory).flatMap((file) => {
        const match = /^user-(\d+)\.json$/.exec(file);
        return match ? [Number(match[1])] : [];
      });
    },
    load(userId) {
      const file = fileFor(userId);
      if (!existsSync(file)) return [];
      const parsed: Partial<StoredItem>[] = JSON.parse(
        readFileSync(file, "utf8")
      );
      // Items written before the feed kept payloads can't be folded; skip them.
      return parsed.filter(
        (item): item is StoredItem => item.data !== undefined
      );
    },
    save(userId, items) {
      mkdirSync(directory, { recursive: true });
      writeFileSync(fileFor(userId), JSON.stringify(items, null, 2));
    },
  });
}
