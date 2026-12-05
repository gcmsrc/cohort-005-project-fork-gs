import { data } from "react-router";
import { z } from "zod";
import type { Route } from "./+types/api.notifications";
import { getCurrentUserId } from "~/lib/session";
import { parseJsonBody } from "~/lib/validation";
import { activeFakeProvider } from "~/lib/notifications/provider.server";

// ─── The fake provider's feed ───
// Dev-only: serves the current user's feed from the fake provider to
// `useNotificationFeed()` a page at a time (`?before=<id>&limit=<n>`), and
// marks items read, marks all read and archives. It answers 404 in production
// and whenever a real provider is configured.

const PAGE_SIZE = 50;

const pageSchema = z.object({
  before: z.string().min(1).nullable().catch(null),
  limit: z.coerce.number().int().min(1).max(500).catch(PAGE_SIZE),
});

const feedActionSchema = z.discriminatedUnion("intent", [
  z.object({
    intent: z.literal("mark-read"),
    ids: z.array(z.string().min(1)).min(1),
  }),
  z.object({
    intent: z.literal("archive"),
    ids: z.array(z.string().min(1)).min(1),
  }),
  z.object({ intent: z.literal("mark-all-read") }),
]);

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

export async function loader({ request, url }: Route.LoaderArgs) {
  const { fake, userId } = await requireFakeFeed(request);
  const options = pageSchema.parse({
    before: url.searchParams.get("before"),
    limit: url.searchParams.get("limit") ?? undefined,
  });
  return Response.json(await fake.page(userId, options));
}

export async function action({ request }: Route.ActionArgs) {
  const { fake, userId } = await requireFakeFeed(request);

  const parsed = await parseJsonBody(request, feedActionSchema);
  if (!parsed.success) throw data("Invalid request.", { status: 400 });

  const body = parsed.data;
  if (body.intent === "mark-read") await fake.markRead(userId, body.ids);
  else if (body.intent === "archive") await fake.archive(userId, body.ids);
  else await fake.markAllRead(userId);

  return Response.json({ ok: true });
}
