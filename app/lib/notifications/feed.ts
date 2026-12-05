import {
  foldedNotificationText,
  foldedNotificationUrl,
  notificationActorName,
  type NotificationType,
} from "./catalogue";
import type { FeedItem } from "./types";

// ─── Grouping the feed ───
// Pure functions behind `useNotificationFeed()`, kept apart from any provider
// (ADR 0014). Notifications of the same type on the same subject on the same
// calendar day fold into one row. Grouping runs over the loaded items only, so
// a group may be split across pages until Load older is clicked.

export type FeedGroup = {
  key: string;
  type: NotificationType;
  /** Every item in the group, newest first. */
  items: FeedItem[];
  /** Every item id: marking or archiving a group targets all of them. */
  ids: string[];
  /** The newest item's time; the group sits under this day's header. */
  insertedAt: string;
  unread: boolean;
  /** The single item's text, or the catalogue's folded text. */
  text: string;
  /** The single item's record, or the list filtered to the subject. */
  url: string;
  /** The people involved, newest first, each once (the avatar stack). */
  actorNames: string[];
};

/** The local calendar day an ISO timestamp falls on. */
function dayKey(iso: string): string {
  return new Date(iso).toDateString();
}

/** The loaded items after marking `ids` read (a group passes all its ids). */
export function markItemsRead(items: FeedItem[], ids: string[]): FeedItem[] {
  const toMark = new Set(ids);
  return items.map((item) =>
    toMark.has(item.id) && !item.read ? { ...item, read: true } : item
  );
}

/** The loaded items after archiving `ids` (a group passes all its ids). */
export function archiveItems(items: FeedItem[], ids: string[]): FeedItem[] {
  const toArchive = new Set(ids);
  return items.filter((item) => !toArchive.has(item.id));
}

function startOfDay(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

/**
 * The day header an item sits under: Today, Yesterday, the weekday within the
 * last week, then the date (with the year when it isn't this year).
 */
export function dayLabel(iso: string, now: Date): string {
  const date = new Date(iso);
  // Round, so a daylight-saving change doesn't knock a day off.
  const daysAgo = Math.round(
    (startOfDay(now).getTime() - startOfDay(date).getTime()) / 86_400_000
  );
  if (daysAgo <= 0) return "Today";
  if (daysAgo === 1) return "Yesterday";
  if (daysAgo < 7) {
    return date.toLocaleDateString("en-GB", { weekday: "long" });
  }
  return date.toLocaleDateString("en-GB", {
    day: "numeric",
    month: "long",
    ...(date.getFullYear() === now.getFullYear() ? {} : { year: "numeric" }),
  });
}

export function groupFeed(items: FeedItem[]): FeedGroup[] {
  const itemsByKey = new Map<string, FeedItem[]>();
  for (const item of items) {
    const key = `${item.type}|${item.subject}|${dayKey(item.insertedAt)}`;
    const grouped = itemsByKey.get(key);
    if (grouped) grouped.push(item);
    else itemsByKey.set(key, [item]);
  }

  return [...itemsByKey].map(([key, grouped]) => {
    const [newest, ...older] = grouped;
    const folded = older.length > 0;
    return {
      key,
      type: newest.type,
      items: grouped,
      ids: grouped.map((item) => item.id),
      insertedAt: newest.insertedAt,
      unread: grouped.some((item) => !item.read),
      text: folded
        ? foldedNotificationText(
            newest.type,
            grouped.map((item) => item.data)
          )
        : newest.text,
      url: folded ? foldedNotificationUrl(newest.type, newest.data) : newest.url,
      actorNames: [
        ...new Set(
          grouped.map((item) => notificationActorName(item.type, item.data))
        ),
      ],
    };
  });
}
