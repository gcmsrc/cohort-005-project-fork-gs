import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { FeedItem, NotificationProvider } from "./types";

// ─── The fake provider ───
// Stands in for Knock when no KNOCK_SECRET_API_KEY is set, the way the mailer
// falls back to .outbox/. It keeps each recipient's feed, newest first, and
// serves it to the real feed UI through the dev-only `api/notifications`
// route. Tests use the in-memory instance; local dev uses the folder one.

export interface FakeProvider extends NotificationProvider {
  /** A recipient's feed, newest first. */
  feed(userId: number): Promise<FeedItem[]>;
  markRead(userId: number, ids: string[]): Promise<void>;
}

/** Where the fake keeps each recipient's feed. */
interface FeedStore {
  load(userId: number): FeedItem[];
  save(userId: number, items: FeedItem[]): void;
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
        };
        store.save(recipient, [item, ...store.load(recipient)]);
      }
    },

    async feed(userId) {
      return store.load(userId);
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
  };
}

export function inMemoryFakeProvider(): FakeProvider {
  const feeds = new Map<number, FeedItem[]>();
  return fakeProvider({
    load: (userId) => feeds.get(userId) ?? [],
    save: (userId, items) => feeds.set(userId, items),
  });
}

/** Keeps one JSON file per recipient in `directory` (gitignored `.notifications/`). */
export function folderFakeProvider(directory: string): FakeProvider {
  const fileFor = (userId: number) => join(directory, `user-${userId}.json`);
  return fakeProvider({
    load(userId) {
      const file = fileFor(userId);
      if (!existsSync(file)) return [];
      const parsed: FeedItem[] = JSON.parse(readFileSync(file, "utf8"));
      return parsed;
    },
    save(userId, items) {
      mkdirSync(directory, { recursive: true });
      writeFileSync(fileFor(userId), JSON.stringify(items, null, 2));
    },
  });
}
