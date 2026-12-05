import { notificationText, type NotificationType, type NotifyInput } from "./catalogue";
import { defaultProvider } from "./provider.server";
import type { FeedSession, NotificationProvider, NotificationUser } from "./types";

// ─── notify ───
// The one way application code sends a Notification. Call it in the route
// action after the write succeeds, next to `sendEmail`.
//
// It enforces two rules before any provider sees the call (ADR 0014):
// - Nobody is notified of their own action: the actor is dropped from the
//   recipients, and nothing is sent if nobody is left.
// - A failed send is logged and swallowed, with no retry, so the action that
//   caused it still succeeds.

export async function notify<T extends NotificationType>(
  input: NotifyInput<T>,
  provider: Pick<NotificationProvider, "send"> = defaultProvider()
): Promise<void> {
  const recipients = [...new Set(input.recipients)].filter(
    (recipient) => recipient !== input.actor
  );
  if (recipients.length === 0) return;

  try {
    await provider.send({
      type: input.type,
      actor: input.actor,
      recipients,
      subject: input.subject,
      text: notificationText(input.type, input.data),
      url: input.url,
      data: input.data,
    });
  } catch (error) {
    console.error(`Could not send the ${input.type} Notification`, error);
  }
}

/**
 * Tells the provider a user's current name and email. Call it after a user's
 * details change. Like `notify`, a failure is logged and swallowed.
 */
export async function identifyUser(
  user: NotificationUser,
  provider: Pick<NotificationProvider, "identify"> = defaultProvider()
): Promise<void> {
  try {
    await provider.identify(user);
  } catch (error) {
    console.error(`Could not identify user ${user.id} to the Notification provider`, error);
  }
}

/**
 * The value the root loader passes to the client feed, or null when the
 * provider can't open one (the page still renders, without the bell).
 */
export async function notificationFeedSession(
  userId: number,
  provider: Pick<NotificationProvider, "feedSession"> = defaultProvider()
): Promise<FeedSession | null> {
  try {
    return await provider.feedSession(userId);
  } catch (error) {
    console.error(`Could not open the Notification feed for user ${userId}`, error);
    return null;
  }
}

/**
 * Archives every user's Notifications older than `days` days. Cadence has no
 * scheduler, so `npm run notifications:archive` runs it by hand. Unlike
 * `notify`, a failure is thrown, so the script exits with an error.
 */
export async function archiveOlderThan(
  days: number,
  provider: Pick<NotificationProvider, "archiveOlderThan"> = defaultProvider(),
  now: Date = new Date()
): Promise<void> {
  await provider.archiveOlderThan(days, now);
}
