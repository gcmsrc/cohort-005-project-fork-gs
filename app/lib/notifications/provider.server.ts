import { existsSync, readFileSync } from "node:fs";
import { parseEnv } from "node:util";
import { db } from "~/db";
import { findNotificationUsers } from "~/lib/users.server";
import { folderFakeProvider, type FakeProvider } from "./fake.server";
import { knockProvider, type FindUsers, type KnockEnv } from "./knock/adapter.server";
import type { NotificationProvider } from "./types";

// ─── Picking the provider ───
// Knock when KNOCK_SECRET_API_KEY is set, otherwise the fake, which keeps
// Notifications in .notifications/ — the same way the mailer picks Postmark or
// .outbox/. Tests don't use `defaultProvider`: they hand a provider in.

const FAKE_DIRECTORY = ".notifications";
const ENV_FILE = ".env";

let envFile: NodeJS.Dict<string> | undefined;

/**
 * The Knock settings, from the environment or else from the gitignored `.env`.
 * Nothing else in Cadence loads `.env`, so only the Knock keys are read from
 * it, and `process.env` is left untouched (the mailer's Postmark token keeps
 * coming from the real environment only).
 */
export function notificationEnv(): KnockEnv {
  envFile ??= existsSync(ENV_FILE) ? parseEnv(readFileSync(ENV_FILE, "utf8")) : {};
  const read = (key: keyof KnockEnv) => process.env[key] || envFile?.[key] || undefined;
  return {
    KNOCK_SECRET_API_KEY: read("KNOCK_SECRET_API_KEY"),
    KNOCK_PUBLIC_KEY: read("KNOCK_PUBLIC_KEY"),
    KNOCK_FEED_CHANNEL_ID: read("KNOCK_FEED_CHANNEL_ID"),
    KNOCK_SIGNING_KEY: read("KNOCK_SIGNING_KEY"),
  };
}

/** Knock when its secret key is set, otherwise the fake in `.notifications/`. */
export function pickProvider(env: KnockEnv, findUsers: FindUsers): NotificationProvider {
  if (env.KNOCK_SECRET_API_KEY) return knockProvider(env, findUsers);
  return folderFakeProvider(FAKE_DIRECTORY);
}

/** The fake provider, or null when Knock is configured. */
export function activeFakeProvider(): FakeProvider | null {
  if (notificationEnv().KNOCK_SECRET_API_KEY) return null;
  return folderFakeProvider(FAKE_DIRECTORY);
}

export function defaultProvider(): NotificationProvider {
  return pickProvider(notificationEnv(), (ids) => findNotificationUsers(db, ids));
}
