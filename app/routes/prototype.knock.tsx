// PROTOTYPE — throwaway spike for "Prototype Knock inside Cadence" (wayfinder ticket #8).
// Question: (a) does Knock's React feed mount in Cadence (React 19, RR8 SSR) with enhanced
// security, showing the DevUI-selected user's Notifications? (b) does a Knock-triggered
// Notification arrive as a browser web push via FCM?
// `?mount=ssr` (default) renders KnockProvider during SSR; `?mount=client` mounts it only
// after hydration — the fallback the ticket names if SSR breaks.
import { useEffect, useRef, useState } from "react";
import { Form, Link, useSearchParams } from "react-router";
import { eq } from "drizzle-orm";
import {
  KnockFeedProvider,
  KnockProvider,
  NotificationFeedPopover,
  NotificationIconButton,
  useKnockClient,
} from "@knocklabs/react";
import "@knocklabs/react/dist/index.css";
import type { Route } from "./+types/prototype.knock";
import { db } from "~/db";
import { users } from "~/db/schema";
import { getCurrentUserId } from "~/lib/session";
import {
  identify,
  knockConfig,
  knockUserId,
  signToken,
  triggerTestNotification,
} from "~/lib/prototype-knock.server";

export async function loader({ request }: Route.LoaderArgs) {
  const config = knockConfig();
  const userId = await getCurrentUserId(request);
  const user = userId ? db.select().from(users).where(eq(users.id, userId)).get() : null;
  if (!user) return { config, user: null, knockId: null, userToken: null, error: null };

  let error: string | null = null;
  try {
    await identify(user);
  } catch (e) {
    error = `identify failed: ${String(e)}`;
  }
  const userToken = await signToken(user.id);
  return {
    config,
    user: { id: user.id, name: user.name, role: user.role },
    knockId: knockUserId(user.id),
    userToken,
    error,
  };
}

export async function action({ request }: Route.ActionArgs) {
  const userId = await getCurrentUserId(request);
  if (!userId) return { result: "No DevUI user selected" };
  try {
    const res = await triggerTestNotification(userId, `Prototype course @ ${new Date().toLocaleTimeString()}`);
    return { result: `Triggered: ${JSON.stringify(res)}` };
  } catch (e) {
    return { result: `Trigger failed: ${String(e)}` };
  }
}

type LoaderData = Route.ComponentProps["loaderData"];

export default function PrototypeKnock({ loaderData, actionData }: Route.ComponentProps) {
  const [params] = useSearchParams();
  const mount = params.get("mount") === "client" ? "client" : "ssr";
  const [hydrated, setHydrated] = useState(false);
  useEffect(() => setHydrated(true), []);
  const { config, user, knockId, userToken, error } = loaderData;

  const shouldMount = !!user && !!config.publicKey && !!config.feedChannelId && (mount === "ssr" || hydrated);

  return (
    <div className="mx-auto max-w-3xl space-y-6 p-8">
      <div className="rounded border border-amber-400 bg-amber-50 p-3 text-sm text-amber-900">
        PROTOTYPE — throwaway Knock spike. Mount mode: <b>{mount}</b> ·{" "}
        <Link className="underline" to={`?mount=${mount === "ssr" ? "client" : "ssr"}`}>
          switch to {mount === "ssr" ? "client" : "ssr"}
        </Link>
      </div>

      <section>
        <h1 className="text-2xl font-bold">Knock inside Cadence</h1>
        <StateTable loaderData={loaderData} hydrated={hydrated} />
        {error && <p className="mt-2 text-red-600">{error}</p>}
      </section>

      {!user ? (
        <p>Select a user in the DevUI panel.</p>
      ) : shouldMount ? (
        // key forces a clean remount when DevUI switches user
        <KnockProvider
          key={knockId}
          apiKey={config.publicKey!}
          user={{ id: knockId! }}
          userToken={userToken ?? undefined}
          identificationStrategy="skip"
          logLevel="debug"
        >
          <KnockFeedProvider feedId={config.feedChannelId!}>
            <section className="space-y-4">
              <Bell />
              <Form method="post">
                <button className="rounded bg-black px-3 py-2 text-white" type="submit">
                  Trigger test-notification to {user.name}
                </button>
              </Form>
              {actionData && <pre className="whitespace-pre-wrap text-xs">{actionData.result}</pre>}
              <WebPush config={config} />
            </section>
          </KnockFeedProvider>
        </KnockProvider>
      ) : (
        <p>Waiting for hydration / config…</p>
      )}
    </div>
  );
}

function StateTable({ loaderData, hydrated }: { loaderData: LoaderData; hydrated: boolean }) {
  const { config, user, knockId, userToken } = loaderData;
  const rows: [string, string][] = [
    ["DevUI user", user ? `${user.name} (#${user.id}, ${user.role})` : "—"],
    ["Knock user id", knockId ?? "—"],
    ["Public key", config.publicKey ? `${config.publicKey.slice(0, 12)}…` : "MISSING"],
    ["Feed channel", config.feedChannelId ?? "MISSING"],
    ["Secret key", config.hasSecretKey ? "present" : "MISSING"],
    ["Signing key (enhanced security)", config.hasSigningKey ? "present" : "MISSING — token not signed"],
    ["User token", userToken ? `${userToken.slice(0, 24)}…` : "none"],
    ["FCM channel", config.fcmChannelId ?? "MISSING"],
    ["Firebase project", config.firebase.projectId ?? "MISSING"],
    ["Hydrated", String(hydrated)],
  ];
  return (
    <table className="mt-3 text-sm">
      <tbody>
        {rows.map(([k, v]) => (
          <tr key={k}>
            <td className="pr-4 font-medium">{k}</td>
            <td className="font-mono">{v}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function Bell() {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLButtonElement>(null);
  return (
    <div>
      <NotificationIconButton ref={ref} onClick={() => setOpen(!open)} />
      <NotificationFeedPopover buttonRef={ref} isVisible={open} onClose={() => setOpen(false)} />
    </div>
  );
}

function WebPush({ config }: { config: LoaderData["config"] }) {
  const knock = useKnockClient();
  const [log, setLog] = useState<string[]>([]);
  const add = (line: string) => setLog((l) => [...l, `${new Date().toLocaleTimeString()} ${line}`]);

  async function enable() {
    try {
      if (!config.fcmChannelId || !config.vapidKey || !config.firebase.projectId) {
        throw new Error("Missing KNOCK_FCM_CHANNEL_ID / FIREBASE_* / FIREBASE_VAPID_KEY in .env");
      }
      const permission = await Notification.requestPermission();
      add(`permission: ${permission}`);
      if (permission !== "granted") return;

      const { initializeApp, getApps } = await import("firebase/app");
      const { getMessaging, getToken, onMessage } = await import("firebase/messaging");
      const app = getApps()[0] ?? initializeApp(config.firebase as Record<string, string>);
      const swUrl = `/firebase-messaging-sw.js?config=${encodeURIComponent(JSON.stringify(config.firebase))}`;
      const registration = await navigator.serviceWorker.register(swUrl);
      add("service worker registered");
      const messaging = getMessaging(app);
      const token = await getToken(messaging, {
        vapidKey: config.vapidKey,
        serviceWorkerRegistration: registration,
      });
      add(`FCM token: ${token.slice(0, 24)}…`);
      onMessage(messaging, (payload) => add(`foreground message: ${JSON.stringify(payload.notification ?? payload.data)}`));

      await knock.user.setChannelData({
        channelId: config.fcmChannelId,
        channelData: { tokens: [token] },
      });
      add("token saved to Knock as channel data");
    } catch (e) {
      add(`ERROR: ${String(e)}`);
    }
  }

  return (
    <div className="rounded border p-3">
      <h2 className="font-semibold">Web push (FCM)</h2>
      <button className="mt-2 rounded border px-3 py-1" onClick={enable}>
        Enable push for this user
      </button>
      <pre className="mt-2 whitespace-pre-wrap text-xs">{log.join("\n")}</pre>
    </div>
  );
}
