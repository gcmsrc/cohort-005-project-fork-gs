// PROTOTYPE — throwaway spike for "Prototype Knock inside Cadence" (wayfinder ticket #8).
// Not production code. Lives on the `prototype/knock-in-cadence` branch only.
import Knock, { signUserToken } from "@knocklabs/node";

// The repo doesn't load .env into process.env, so the spike does it itself.
try {
  process.loadEnvFile(".env");
} catch {
  // no .env: the page reports what's missing
}

const env = (key: string) => process.env[key] || null;

export function knockUserId(cadenceUserId: number) {
  return `cadence-user-${cadenceUserId}`;
}

export function knockConfig() {
  return {
    publicKey: env("KNOCK_PUBLIC_KEY"),
    feedChannelId: env("KNOCK_FEED_CHANNEL_ID"),
    fcmChannelId: env("KNOCK_FCM_CHANNEL_ID"),
    hasSecretKey: !!env("KNOCK_SECRET_KEY"),
    hasSigningKey: !!env("KNOCK_SIGNING_KEY"),
    firebase: {
      apiKey: env("FIREBASE_API_KEY"),
      authDomain: env("FIREBASE_AUTH_DOMAIN"),
      projectId: env("FIREBASE_PROJECT_ID"),
      messagingSenderId: env("FIREBASE_MESSAGING_SENDER_ID"),
      appId: env("FIREBASE_APP_ID"),
    },
    vapidKey: env("FIREBASE_VAPID_KEY"),
  };
}

function client() {
  return new Knock({ apiKey: env("KNOCK_SECRET_KEY")! });
}

/** RS256 JWT for enhanced security. Null when no signing key is configured. */
export async function signToken(cadenceUserId: number) {
  const signingKey = env("KNOCK_SIGNING_KEY");
  if (!signingKey) return null;
  return signUserToken(knockUserId(cadenceUserId), {
    signingKey,
    expiresInSeconds: 60 * 60,
  });
}

/** Server-side identify, so the client never needs to write user properties. */
export async function identify(user: { id: number; name: string; email: string }) {
  await client().users.update(knockUserId(user.id), {
    name: user.name,
    email: user.email,
  });
}

export async function triggerTestNotification(cadenceUserId: number, courseTitle: string) {
  return client().workflows.trigger("test-notification", {
    recipients: [knockUserId(cadenceUserId)],
    data: { courseTitle },
  });
}
