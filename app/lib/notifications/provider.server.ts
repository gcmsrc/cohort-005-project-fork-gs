import { folderFakeProvider, type FakeProvider } from "./fake.server";
import type { NotificationProvider } from "./types";

// ─── Picking the provider ───
// Knock when KNOCK_SECRET_API_KEY is set, otherwise the fake, which keeps
// Notifications in .notifications/ — the same way the mailer picks Postmark or
// .outbox/. Tests don't use this: they hand an in-memory fake to `notify`.

const FAKE_DIRECTORY = ".notifications";

function knockSecretApiKey(): string | undefined {
  return process.env.KNOCK_SECRET_API_KEY || undefined;
}

/** The fake provider, or null when a real provider is configured. */
export function activeFakeProvider(): FakeProvider | null {
  if (knockSecretApiKey()) return null;
  return folderFakeProvider(FAKE_DIRECTORY);
}

export function defaultProvider(): NotificationProvider {
  const fake = activeFakeProvider();
  if (fake) return fake;

  // The Knock adapter lands in its own ticket. Until then a configured key
  // fails loudly; `notify` logs it and the action still succeeds.
  return {
    async send() {
      throw new Error(
        "KNOCK_SECRET_API_KEY is set, but the Knock adapter is not built yet."
      );
    },
  };
}
