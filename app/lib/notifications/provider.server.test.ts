import { generateKeyPairSync } from "node:crypto";
import { describe, expect, it } from "vitest";
import { pickProvider } from "./provider.server";

const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const signingKey = privateKey.export({ type: "pkcs8", format: "pem" }).toString();

const knockKeys = {
  KNOCK_SECRET_API_KEY: "sk_test_123",
  KNOCK_PUBLIC_KEY: "pk_test_123",
  KNOCK_FEED_CHANNEL_ID: "feed-channel-uuid",
  KNOCK_SIGNING_KEY: signingKey,
};

const noUsers = () => [];

function jwtClaims(token: string): Record<string, unknown> {
  const [, payload] = token.split(".");
  return JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
}

describe("picking the Notification provider", () => {
  it("runs on the fake when no Knock key is set", async () => {
    const provider = pickProvider({}, noUsers);

    expect(await provider.feedSession(5)).toEqual({ provider: "fake" });
  });

  it("runs on Knock when the Knock keys are set, opening only the user's own feed", async () => {
    const provider = pickProvider(knockKeys, noUsers);

    const session = await provider.feedSession(5);

    expect(session).toMatchObject({
      provider: "knock",
      publicKey: "pk_test_123",
      feedChannelId: "feed-channel-uuid",
      knockUserId: "cadence-user-5",
    });
    if (session.provider !== "knock") throw new Error("expected a Knock session");
    expect(jwtClaims(session.userToken)).toMatchObject({ sub: "cadence-user-5" });
    expect(new Date(session.expiresAt).getTime()).toBeGreaterThan(Date.now());
  });

  it("fails to open a Knock feed, naming what is missing, when only the secret key is set", async () => {
    const provider = pickProvider({ KNOCK_SECRET_API_KEY: "sk_test_123" }, noUsers);

    await expect(provider.feedSession(5)).rejects.toThrow(
      /KNOCK_PUBLIC_KEY.*KNOCK_FEED_CHANNEL_ID.*KNOCK_SIGNING_KEY/
    );
  });
});
