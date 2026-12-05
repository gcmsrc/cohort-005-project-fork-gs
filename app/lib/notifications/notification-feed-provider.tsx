import { lazy, Suspense, type ReactNode } from "react";
import type { FeedSession } from "./types";

// ─── NotificationFeedClientProvider ───
// Picks the client feed adapter for the session the root loader handed over,
// so `useNotificationFeed()` drives the same provider the server sends
// through. The fake's adapter is the default; Knock's is mounted here.
//
// Render it on the client only (after hydration): Knock's adapter opens a
// connection, and its code is only downloaded when Knock is configured.

const KnockFeedClientProvider = lazy(() => import("./knock/feed.client"));

export function NotificationFeedClientProvider({
  session,
  children,
}: {
  session: FeedSession;
  children: ReactNode;
}) {
  if (session.provider === "knock") {
    return (
      <Suspense fallback={null}>
        <KnockFeedClientProvider session={session}>{children}</KnockFeedClientProvider>
      </Suspense>
    );
  }
  return children;
}
