// ─── The Notification catalogue ───
// One entry per Notification type. The catalogue owns everything Cadence says
// in a Notification: the wording, what it groups under (its subject) and the
// record it opens. Providers only ever see the finished text and url, so a
// provider switch moves no copy (ADR 0014).
//
// This file is shared with the client (the feed reads it), so it must stay
// free of server-only imports.
//
// To add a Notification type: add its payload to `NotificationPayloads`, add
// its entry to `catalogue`, and add its Knock workflow folder under
// `knock/workflows/` (a test fails until you do).
//
// The feed folds Notifications of the same type on the same subject on the
// same day into one row, so every entry also says how it reads folded:
// `actorName` (for the avatar stack and "X and N others"), `foldedText`
// (built from every payload in the group, newest first, always two or more)
// and `foldedUrl` (the list filtered to the subject that a folded row opens).
// Use `foldedActors` to word the "who" the same way across entries.

export type NotificationPayloads = {
  "refund-request.raised": {
    refundRequestId: number;
    courseId: number;
    courseTitle: string;
    buyerName: string;
    reason: string;
  };
};

export type NotificationType = keyof NotificationPayloads;

/** Every Notification is in-app only for now; email and push are out of scope. */
export type NotificationChannel = "in_app";

export type CatalogueEntry<T extends NotificationType> = {
  channel: NotificationChannel;
  /** The single-item text shown in the feed. */
  text: (data: NotificationPayloads[T]) => string;
  /** The key the feed groups similar Notifications under, per day. */
  subject: (data: NotificationPayloads[T]) => string;
  /** The deep link to the exact record the Notification is about. */
  url: (data: NotificationPayloads[T]) => string;
  /** Who did it, as the avatar stack and folded text name them. */
  actorName: (data: NotificationPayloads[T]) => string;
  /**
   * The text of a folded row: two or more Notifications of this type on the
   * same subject on the same day, newest first.
   */
  foldedText: (payloads: NotificationPayloads[T][]) => string;
  /**
   * What a folded row opens: the list filtered to its subject. When the
   * subject is the record itself, this is that record's url.
   */
  foldedUrl: (data: NotificationPayloads[T]) => string;
};

/**
 * "Priya Shah", or "Priya Shah and 1 other", or "Priya Shah and 12 others":
 * the newest actor by name, then a count of the other distinct actors.
 */
export function foldedActors(actorNames: string[]): string {
  const distinct = [...new Set(actorNames)];
  const others = distinct.length - 1;
  if (others === 0) return distinct[0] ?? "";
  return `${distinct[0]} and ${others} other${others === 1 ? "" : "s"}`;
}

export const catalogue: { [T in NotificationType]: CatalogueEntry<T> } = {
  "refund-request.raised": {
    channel: "in_app",
    text: (data) =>
      `${data.buyerName} asked for a refund on ${data.courseTitle}: "${data.reason}"`,
    subject: (data) => `course-${data.courseId}`,
    url: (data) => `/admin/refunds?request=${data.refundRequestId}`,
    actorName: (data) => data.buyerName,
    foldedText: (payloads) =>
      `${foldedActors(payloads.map((data) => data.buyerName))} asked for ${payloads.length} refunds on ${payloads[0]?.courseTitle}`,
    foldedUrl: (data) => `/admin/refunds?course=${data.courseId}`,
  },
};

export const notificationTypes = Object.keys(catalogue) as NotificationType[];

/**
 * What application code hands to `notify`: Cadence names only — a type from
 * the catalogue, Cadence user ids, a subject, the typed payload and the url.
 */
export type NotifyInput<T extends NotificationType = NotificationType> = {
  type: T;
  actor: number;
  recipients: number[];
  subject: string;
  data: NotificationPayloads[T];
  url: string;
};

/** Builds a `notify` call, taking the subject and url from the catalogue. */
export function notification<T extends NotificationType>(
  type: T,
  actor: number,
  recipients: number[],
  data: NotificationPayloads[T]
): NotifyInput<T> {
  const entry: CatalogueEntry<T> = catalogue[type];
  return {
    type,
    actor,
    recipients,
    subject: entry.subject(data),
    data,
    url: entry.url(data),
  };
}

/** The single-item text for a Notification, built from its payload. */
export function notificationText<T extends NotificationType>(
  type: T,
  data: NotificationPayloads[T]
): string {
  const entry: CatalogueEntry<T> = catalogue[type];
  return entry.text(data);
}

/**
 * A payload as the feed holds it. Feed items carry back the payload `notify`
 * sent for their type, so reading it as that type's payload is safe.
 */
function payloadOf<T extends NotificationType>(
  _type: T,
  data: Record<string, unknown>
): NotificationPayloads[T] {
  return data as NotificationPayloads[T];
}

/** Who did it, for the avatar stack. */
export function notificationActorName<T extends NotificationType>(
  type: T,
  data: Record<string, unknown>
): string {
  const entry: CatalogueEntry<T> = catalogue[type];
  return entry.actorName(payloadOf(type, data));
}

/** The folded text for a group of payloads of one type, newest first. */
export function foldedNotificationText<T extends NotificationType>(
  type: T,
  payloads: Record<string, unknown>[]
): string {
  const entry: CatalogueEntry<T> = catalogue[type];
  return entry.foldedText(payloads.map((data) => payloadOf(type, data)));
}

/** What a folded row opens, from its newest payload. */
export function foldedNotificationUrl<T extends NotificationType>(
  type: T,
  data: Record<string, unknown>
): string {
  const entry: CatalogueEntry<T> = catalogue[type];
  return entry.foldedUrl(payloadOf(type, data));
}
