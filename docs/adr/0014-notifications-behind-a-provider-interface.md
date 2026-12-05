# Notifications go through a Cadence-owned provider interface

Knock delivers Notifications (ADR 0013), but Cadence must be able to switch provider without touching application logic. So every Knock import lives in one adapter under `app/lib/notifications/`, on the server _and_ the client. Application code triggers a Notification by Cadence names only: a Notification type from the catalogue, Cadence user ids as recipients, a `subject` that the feed groups similar Notifications under, and the deep-link `url`. Only the adapter knows Knock's workflow keys and its `cadence-user-<id>` recipient ids. The feed UI is built on Cadence's own `useNotificationFeed()` hook, not on Knock's hooks or prebuilt components, so swapping provider means rewriting the adapter, not the feed.

The Notification's wording is built by Cadence's catalogue, not by provider templates. Knock's workflows are adapter config: they live as files beside the adapter, every workflow is the same single in-app feed step with the same placeholder template, and switching provider deletes them along with the adapter. Grouping per `subject` per day happens in `useNotificationFeed()`, not in the provider, because Knock's batch step holds delivery until its window closes.

The interface is deliberately small. On the server it has `notify`, `identify`, `feedSession` (an opaque value the client adapter consumes), `getPreferences`/`setPreferences` and `archiveOlderThan`. In the feed hook it has items, `loadOlder`, `markRead`, `archive`, `markAllRead` and an unread flag. When no `KNOCK_SECRET_API_KEY` is set, a fake provider stands in, the way the mailer falls back to `.outbox/`. It stores Notifications in `.notifications/` and serves them to the feed through a dev-only route, so the whole feed works locally and in tests without a Knock account.

## Considered Options

- **Seam on the server only, with the feed as one Knock component.** Rejected. The chosen feed is mostly custom code on Knock's headless hooks anyway, so a Cadence hook costs little. It also lets the fake provider drive the real feed UI.
- **Undo for Mark all as read.** Dropped. Knock's bulk mark-all doesn't report which items it changed. An exact undo needs Cadence to fetch every unread id first, then work around a one-update-per-second rate limit. Mark all as read only removes the unread dots, so a mistaken click loses nothing. If an undo is ever wanted, a `markUnread(ids)` operation can be added to the seam.
- **Batching with Knock's batch step.** Rejected. It holds delivery until the batch window closes, so a one-day window would deliver a question up to a day late. Grouping in the feed hook keeps delivery immediate, and the fake doesn't have to imitate Knock's batching.
- **Knock templates own the wording.** Rejected. The fake would have to read Knock's template files and run Liquid, and a provider switch would move all the copy.

## Consequences

- **Nobody is notified of their own action, and the interface enforces it.** Cadence's `notify` wrapper drops the actor from the recipients before any provider sees them.
- **A failed `notify` is logged and swallowed, with no retry.** The action that caused it, such as approving a Refund Request, still succeeds. Cadence has no job runner to retry with, so a lost Notification is accepted. That includes the account-security emails.
- **A grouped row can be split across pages.** Grouping happens on loaded items, so a subject's group may be incomplete until older items are loaded.

## Amendment

`getPreferences`/`setPreferences` are not built yet (spec #15). With only the in-app feed, nothing can be turned off. They join the interface with the first channel that can be.
