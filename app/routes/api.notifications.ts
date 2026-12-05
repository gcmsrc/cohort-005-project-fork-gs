import { data } from "react-router";
import { z } from "zod";
import type { Route } from "./+types/api.notifications";
import { getCurrentUserId } from "~/lib/session";
import { parseJsonBody } from "~/lib/validation";
import { activeFakeProvider } from "~/lib/notifications/provider.server";

// ─── The fake provider's feed ───
// Dev-only: serves the current user's feed from the fake provider to
// `useNotificationFeed()`, and marks items read. It answers 404 in production
// and whenever a real provider is configured.

const markReadSchema = z.object({
  intent: z.literal("mark-read"),
  ids: z.array(z.string().min(1)).min(1),
});

async function requireFakeFeed(request: Request) {
  const fake =
    process.env.NODE_ENV === "production" ? null : activeFakeProvider();
  if (!fake) throw data("Not found", { status: 404 });

  const userId = await getCurrentUserId(request);
  if (!userId) {
    throw data("Select a user from the DevUI panel.", { status: 401 });
  }

  return { fake, userId };
}

export async function loader({ request }: Route.LoaderArgs) {
  const { fake, userId } = await requireFakeFeed(request);
  return Response.json({ items: await fake.feed(userId) });
}

export async function action({ request }: Route.ActionArgs) {
  const { fake, userId } = await requireFakeFeed(request);

  const parsed = await parseJsonBody(request, markReadSchema);
  if (!parsed.success) throw data("Invalid request.", { status: 400 });

  await fake.markRead(userId, parsed.data.ids);
  return Response.json({ ok: true });
}
