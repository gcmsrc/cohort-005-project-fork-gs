import { data } from "react-router";
import type { Route } from "./+types/api.notifications.session";
import { getCurrentUserId } from "~/lib/session";
import { notificationFeedSession } from "~/lib/notifications/notify.server";

// ─── A fresh feed session ───
// The client feed adapter calls this when the current user's feed token is
// about to expire. It only ever opens the signed-in user's own feed.

export async function loader({ request }: Route.LoaderArgs) {
  const userId = await getCurrentUserId(request);
  if (!userId) {
    throw data("Select a user from the DevUI panel.", { status: 401 });
  }

  const session = await notificationFeedSession(userId);
  if (!session) throw data("The Notification feed is unavailable.", { status: 503 });

  return Response.json(session);
}
