import { notificationText, type NotificationType, type NotifyInput } from "./catalogue";
import { defaultProvider } from "./provider.server";
import type { NotificationProvider } from "./types";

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
  provider: NotificationProvider = defaultProvider()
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
