// ─── Knock's feed session ───
// What the Knock adapter hands the client through the root loader: the
// public key and feed channel to open, the user's Knock id and the user token
// signed for enhanced security, so the token can only read this user's feed.
// Type only: no Knock package is imported here.

export type KnockFeedSession = {
  provider: "knock";
  publicKey: string;
  feedChannelId: string;
  knockUserId: string;
  userToken: string;
  /** When `userToken` expires, as an ISO timestamp. */
  expiresAt: string;
};
