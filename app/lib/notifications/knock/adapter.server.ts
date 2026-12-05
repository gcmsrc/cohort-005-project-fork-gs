import Knock, { signUserToken } from "@knocklabs/node";
import type { NotificationProvider, NotificationUser } from "../types";
import { toKnockTriggerData } from "./feed-items";
import { knockUserId } from "./ids";
import { workflowKeys } from "./workflow-keys";

// ─── The Knock adapter (server) ───
// The only server file that imports Knock's Node SDK (ADR 0014). It turns the
// provider interface into Knock calls: Cadence user ids become
// `cadence-user-<id>`, Notification types become workflow keys, and the
// catalogue's text and url travel in the trigger's `data`.
//
// Knock's enhanced security must be on for the in-app channel, so the feed
// only accepts a user token signed here, and a token only reads its own
// user's feed.

/** The Knock settings, from `.env` or the environment. */
export type KnockEnv = {
  KNOCK_SECRET_API_KEY?: string;
  /** Public API key, for the client feed. */
  KNOCK_PUBLIC_KEY?: string;
  /** The in-app feed channel's id (a uuid), for the client feed and bulk archive. */
  KNOCK_FEED_CHANNEL_ID?: string;
  /** Private key for signing user tokens (PEM, or base64 PEM as Knock gives it). */
  KNOCK_SIGNING_KEY?: string;
};

/** Looks up the users Knock should know before they appear in a Notification. */
export type FindUsers = (ids: number[]) => NotificationUser[];

const USER_TOKEN_LIFETIME_SECONDS = 60 * 60;
const DAY_MS = 24 * 60 * 60 * 1000;

function requireSettings<K extends keyof KnockEnv>(env: KnockEnv, keys: K[]) {
  const missing = keys.filter((key) => !env[key]);
  if (missing.length > 0) {
    throw new Error(
      `KNOCK_SECRET_API_KEY is set, so Notifications run on Knock, but ${missing.join(", ")} ${missing.length === 1 ? "is" : "are"} not set.`
    );
  }
  const settings: Partial<Record<K, string>> = {};
  for (const key of keys) settings[key] = env[key];
  return settings as Record<K, string>;
}

function knockUser(user: NotificationUser) {
  return { id: knockUserId(user.id), name: user.name, email: user.email };
}

export function knockProvider(env: KnockEnv, findUsers: FindUsers): NotificationProvider {
  const client = () =>
    new Knock({ apiKey: requireSettings(env, ["KNOCK_SECRET_API_KEY"]).KNOCK_SECRET_API_KEY });

  return {
    async send(notification) {
      // Identify everyone involved in the same call (inline identification),
      // so the feed shows current names without a separate request each.
      const known = new Map(
        findUsers([notification.actor, ...notification.recipients]).map((user) => [
          user.id,
          knockUser(user),
        ])
      );
      const asRecipient = (id: number) => known.get(id) ?? knockUserId(id);

      await client().workflows.trigger(workflowKeys[notification.type], {
        actor: asRecipient(notification.actor),
        recipients: notification.recipients.map(asRecipient),
        data: toKnockTriggerData(notification),
      });
    },

    async identify(user) {
      const { id, ...properties } = knockUser(user);
      await client().users.update(id, properties);
    },

    async feedSession(userId) {
      const settings = requireSettings(env, [
        "KNOCK_PUBLIC_KEY",
        "KNOCK_FEED_CHANNEL_ID",
        "KNOCK_SIGNING_KEY",
      ]);
      const expiresAt = new Date(Date.now() + USER_TOKEN_LIFETIME_SECONDS * 1000);
      const userToken = await signUserToken(knockUserId(userId), {
        signingKey: settings.KNOCK_SIGNING_KEY,
        expiresInSeconds: USER_TOKEN_LIFETIME_SECONDS,
      });
      return {
        provider: "knock",
        publicKey: settings.KNOCK_PUBLIC_KEY,
        feedChannelId: settings.KNOCK_FEED_CHANNEL_ID,
        knockUserId: knockUserId(userId),
        userToken,
        expiresAt: expiresAt.toISOString(),
      };
    },

    async archiveOlderThan(days, now) {
      const { KNOCK_FEED_CHANNEL_ID } = requireSettings(env, ["KNOCK_FEED_CHANNEL_ID"]);
      // One bulk operation over every recipient's feed. Knock runs it
      // asynchronously, so items disappear shortly after it returns.
      await client().channels.bulk.updateMessageStatus(KNOCK_FEED_CHANNEL_ID, "archive", {
        older_than: new Date(now.getTime() - days * DAY_MS).toISOString(),
      });
    },
  };
}
