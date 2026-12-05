import { notificationTypes, type NotificationType } from "../catalogue";
import type { FeedItem, OutgoingNotification } from "../types";

// ─── Cadence's data in Knock ───
// How a Notification travels through Knock and back. The server adapter puts
// the catalogue's text and url in the trigger's `data` (every workflow's
// template renders `data.text` and links to `data.url`), next to the payload
// and the type, actor and subject the feed groups by. The client adapter reads
// them back off each feed item. Every value is flat, because Knock's client
// feed drops nested data in its default compact mode. No Knock package is
// imported here.

const TYPE = "cadence_type";
const ACTOR = "cadence_actor";
const SUBJECT = "cadence_subject";
const TEXT = "text";
const URL = "url";

export function toKnockTriggerData(
  notification: OutgoingNotification
): Record<string, unknown> {
  return {
    ...notification.data,
    [TYPE]: notification.type,
    [ACTOR]: notification.actor,
    [SUBJECT]: notification.subject,
    [TEXT]: notification.text,
    [URL]: notification.url,
  };
}

/** The fields of a Knock feed item the client adapter reads. */
export type KnockFeedItemFields = {
  id: string;
  inserted_at: string;
  read_at: string | null;
  archived_at: string | null;
  data: Record<string, unknown> | null;
};

function isNotificationType(value: unknown): value is NotificationType {
  return notificationTypes.some((type) => type === value);
}

/** The feed item as Cadence shows it, or null for one Cadence can't show. */
export function fromKnockFeedItem(item: KnockFeedItemFields): FeedItem | null {
  if (item.archived_at) return null;
  const {
    [TYPE]: type,
    [ACTOR]: actor,
    [SUBJECT]: subject,
    [TEXT]: text,
    [URL]: url,
    ...payload
  } = item.data ?? {};
  if (
    !isNotificationType(type) ||
    typeof actor !== "number" ||
    typeof subject !== "string" ||
    typeof text !== "string" ||
    typeof url !== "string"
  ) {
    return null;
  }
  return {
    id: item.id,
    type,
    actor,
    subject,
    text,
    url,
    insertedAt: item.inserted_at,
    read: item.read_at !== null,
    data: payload,
  };
}
