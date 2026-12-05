# Knock delivers Notifications

Cadence sends every Notification through Knock: the in-app feed, browser web push and email. Knock is the only provider we tried inside Cadence. Its React feed renders on React 19 and React Router 8, a token signed in the loader stops one user from reading another user's feed, and DevUI user switching keeps working. It also has the richest preference model, which covers both emails a recipient can turn off and emails that are always sent. Its Node SDK is typed, and a send that a preference blocks isn't billed.

## Considered Options

- **Novu.** Ranked first on paper: its prebuilt `<Inbox />` includes a preferences screen, and Pro costs $30/mo. We never tried it, because Knock passed its hands-on trial first. The Free plan allows only 5 workflows.
- **Courier.** The budget fallback: $0.005 per send with prebuilt preferences, but no first-party web push.
- **SuprSend and MagicBell.** Rejected: SuprSend only has preferences on its $250/mo plan, and MagicBell's free tier is 1k deliveries a month.

## Consequences

- **Web push goes through Firebase Cloud Messaging and is unproven.** If it doesn't work, Cadence drops the push channel and keeps Knock. The in-app feed is the required channel.
- **Cost jumps from Free (10k messages a month) to $250/mo.** We start on Free and accept that step as a known cost.
- **Cadence builds its own preferences UI.** Knock only offers a hosted page.
- **The feed mounts on the client only.** Rendering it on the server opens a Knock connection on every request.
- **Knock stays behind a Cadence-owned interface** so it can be replaced. See ADR 0014.

## Amendment

The first build (spec #15) ships the in-app feed only. Web push, email and the preferences UI are deferred, not reversed: they come back with the first Notification that needs them.
