# How Knock's feed handles large numbers of Notifications

_Researched 2026-12-05 from primary sources only: docs.knock.app (fetched as Markdown via `docs.knock.app/llms.txt`), the Knock API reference, and the `knocklabs/javascript` source at commit [`c9108fc`](https://github.com/knocklabs/javascript/tree/c9108fc4a23533eee8dc0f23dec6a93874c4325a) (`@knocklabs/react` 0.15.2, `@knocklabs/react-core` 0.17.2, `@knocklabs/client` 0.23.2). Source links below point at `main`. Line-level behaviour can change between releases, so re-check it against the version Cadence pins._

## Question

([issue #9](https://github.com/gcmsrc/cohort-005-project-fork-gs/issues/9)) What does Knock give Cadence for a feed with hundreds or thousands of Notifications? The issue asks about paging, counts, bulk actions, retention, batching and filtering, and which of these the prebuilt `NotificationIconButton` + `NotificationFeedPopover` support versus which need a custom feed built on `useNotifications` / `useNotificationStore` / the feed client.

## TL;DR

- The prebuilt feed **pages with cursors and infinite scroll**: 50 items per page, and the next page loads when the user scrolls within 70px of the bottom. There is no "Load more" button, no prop to change the trigger, and no virtualization, so every loaded item stays in the DOM.
- **Badge counts are computed by the server** across the whole feed, not the loaded page. They come back as `meta.unseen_count` / `unread_count` / `total_count`. The API doesn't document a cap. The prebuilt badge displays anything above 9 as **"9+"**, and that is hard-coded.
- **Mark all as read / seen / archived are server-side bulk operations.** They apply to every item in the feed's scope, including items that haven't been loaded. They are asynchronous ("deferred"). The prebuilt header only has **Mark all as read**.
- **In-app feed items never expire.** Message *logs* are kept for 30 days (90 on Enterprise), but the feed items themselves stay fetchable and updatable indefinitely. Knock has no auto-archive setting, so Cadence would have to run a scheduled bulk-archive call with `older_than`.
- **Batching** collapses many triggers into one feed item, but only when the batch window closes. The prebuilt cell renders the server-rendered `body` block and shows one avatar. The client defaults to `mode: "compact"`, which drops `activities` / `total_activities` from feed items.
- **Filtering** is server-side through feed options: status, archived, tenant, has_tenant, source (workflow), workflow_categories, flat `trigger_data` and date range. The filters also scope the counts and real-time updates. The prebuilt UI only exposes an All / Unread / Read dropdown. Every other filter is fixed through `defaultFeedOptions` on the provider.

## 1. Paging

**API.** `GET /v1/users/{user_id}/feeds/{channel_id}` returns items newest first. It takes cursors (`after` and `before`, each "The cursor to fetch entries after/before") and a `page_size` ("The number of items per page (defaults to 50)"). **No maximum `page_size` is documented**, so the prototype should test it. The response carries `page_info` (`after`, `before`, `page_size`) and each item carries a `__cursor`. The endpoint is rate-limit **tier 2**. When the request uses a signed user token, the limit is scoped per user and per environment.
Sources: [List feed items](https://docs.knock.app/api-reference/users/feeds/list_items), [Rate limits](https://docs.knock.app/api-reference/overview/rate-limits), [API overview](https://docs.knock.app/in-app-ui/api-overview).

**Feed client.** `feedClient.fetch(options)` makes the first request. `feedClient.fetchNextPage()` re-requests with `after: pageInfo.after`, does nothing when `pageInfo.after` is null, and appends to the store. The store de-duplicates items by `id` and re-sorts them by `inserted_at` after every page. It never evicts anything, so memory grows with every page loaded. When a real-time socket message arrives, the client sets `metadata` from the socket payload and then fetches `before` the current head cursor, which prepends the new items.
Sources: [`feed.ts` fetch / fetchNextPage / onNewMessageReceived](https://github.com/knocklabs/javascript/blob/main/packages/client/src/clients/feed/feed.ts), [`store.ts`](https://github.com/knocklabs/javascript/blob/main/packages/client/src/clients/feed/store.ts), [`utils.ts` dedupe/sort](https://github.com/knocklabs/javascript/blob/main/packages/client/src/clients/feed/utils.ts), [FeedClient reference](https://docs.knock.app/in-app-ui/javascript/sdk/feed-client).

**Prebuilt `NotificationFeed` (rendered inside `NotificationFeedPopover`).**
- It loads more pages by **infinite scroll only**. `useOnBottomScroll({ offset: 70 })` on the scroll container calls `feedClient.fetchNextPage()` through a 200ms debounce, and only when no request is in flight and `pageInfo.after` is set. ([`NotificationFeed.tsx`](https://github.com/knocklabs/javascript/blob/main/packages/react/src/modules/feed/components/NotificationFeed/NotificationFeed.tsx), [`useOnBottomScroll.ts`](https://github.com/knocklabs/javascript/blob/main/packages/react/src/modules/core/hooks/useOnBottomScroll.ts))
- **Configurable:** page size, through `<KnockFeedProvider defaultFeedOptions={{ page_size }}>`. The spinner shown while the next page loads, through `renderLoading`.
- **Not configurable:** the scroll threshold, a "Load more" button, a page cap, virtualization or windowing, and "jump to older". The component maps every `items` entry to a cell, so 1,000 loaded items means 1,000 DOM cells.
- **Possible quirk (read in the source, not verified at runtime):** the status dropdown calls `feedClient.fetch({ status })` as a per-call option, but `fetchNextPage()` is called without it. Only `defaultFeedOptions` is merged into every request. Page 2+ under the "Unread" filter may therefore come back unfiltered, unless the cursor carries the filter. **The prototype should check this.**

## 2. Counts

- **The server computes the counts.** Each feed response includes `meta: { total_count, unread_count, unseen_count }`. The docs define `unread_count` as "The total number of unread items the user has on the in-app channel", so the counts don't depend on how many items are loaded. The feed's filters (tenant, source, trigger_data and so on) also apply to the counts: "These filters apply to all feed results, including real-time updates and badge counts." ([API overview](https://docs.knock.app/in-app-ui/api-overview), [Filtering feeds](https://docs.knock.app/in-app-ui/feeds/filtering-in-app-feeds))
- **The API doesn't document a cap.** The API reference shows only example values. A very large count should come back as the real number, but that is not verified.
- **Real-time:** socket events carry fresh `metadata`, which the client writes into the store. Single-item mark-as-read/seen updates the counts optimistically in the client (`optimisticallyPerformStatusUpdate`). "Mark all" sets the count to 0 optimistically. A race comment in the source says a message arriving during the bulk call can be counted wrongly. ([`feed.ts`](https://github.com/knocklabs/javascript/blob/main/packages/client/src/clients/feed/feed.ts))
- **Prebuilt badge (`NotificationIconButton` → `UnseenBadge`):** the `badgeCountType` prop chooses `"unseen"` (the default), `"unread"` or `"all"` (`total_count`). The display is hard-coded by `formatBadgeCount`: `count > 9 ? "9+" : count`. The aria-label still announces the exact number. The badge is hidden at 0. **"99+", or showing an exact number, needs a custom badge.** A custom badge is small: read `useFeedStore(s => s.metadata.unread_count)` and render it. ([`UnseenBadge.tsx`](https://github.com/knocklabs/javascript/blob/main/packages/react/src/modules/feed/components/UnseenBadge/UnseenBadge.tsx), [`react-core core/utils.ts`](https://github.com/knocklabs/javascript/blob/main/packages/react-core/src/modules/core/utils.ts), [React feed docs](https://docs.knock.app/in-app-ui/react/feed))
- **Unseen vs unread:** the popover's default `onOpen` calls `markAllAsSeen()` when `unseen_count > 0`, so an unseen badge clears every time the popover opens. Passing `onOpen` overrides this, for example to mark items read instead. ([`NotificationFeedPopover.tsx`](https://github.com/knocklabs/javascript/blob/main/packages/react/src/modules/feed/components/NotificationFeedPopover/NotificationFeedPopover.tsx), [In-app feed channel](https://docs.knock.app/integrations/in-app/feeds))

## 3. Bulk actions

- **The client calls the server-side bulk endpoint.** `markAllAsRead()`, `markAllAsSeen()` and `markAllAsArchived()` call `POST /v1/channels/{channel_id}/messages/bulk/{read|seen|archive}`, scoped to the user. The docs say they act on "**all items on the feed in the current scope**", not only the loaded page, and that "this operation is deferred and may take some time to process all items in the feed". The endpoint returns an async `BulkOperation`. ([FeedClient reference](https://docs.knock.app/in-app-ui/javascript/sdk/feed-client), [Bulk update message statuses for channel](https://docs.knock.app/api-reference/channels/bulk/update_message_status), [Bulk endpoints](https://docs.knock.app/api-reference/overview/bulk-endpoints))
- **Scope caveat (read in the source):** `makeBulkStatusUpdate` forwards only `status`, `archived`, `has_tenant`, `tenant` and `trigger_data` from the feed's default options. It does **not** forward `source` / `workflow_categories` / `inserted_at` date range. A feed scoped by workflow or category in `defaultFeedOptions` would therefore mark *all* of the user's in-app messages as read, not only the ones in view. The REST endpoint itself accepts `workflows`, `newer_than`, `older_than`, `delivery_status`, `tenants` and more. A precise "mark all in this category as read" means calling it from Cadence's server. ([`feed.ts` makeBulkStatusUpdate](https://github.com/knocklabs/javascript/blob/main/packages/client/src/clients/feed/feed.ts), [`messages/interfaces.ts`](https://github.com/knocklabs/javascript/blob/main/packages/client/src/clients/messages/interfaces.ts))
- **Optimistic updates cover only loaded items.** The client sets `read_at` / `archived_at` on the items in the store and zeroes the count. Unloaded items are fixed on the server and arrive correct when they're fetched.
- **Prebuilt UI:** the header has a single **"Mark all as read"** button (`MarkAsRead`), disabled when `unread_count === 0`. The `onMarkAllAsReadClick(e, unreadItems)` callback receives only the *loaded* unread items, but the server action covers everything. Each cell has an archive "x" (`ArchiveButton`). **Archive-all, mark-all-seen, multi-select, and a view of archived items have no prebuilt UI.** The docs say: "The in-app feed component doesn't give users a way to see their archived notifications out-of-the-box", and point to `archived: "only"`. ([`MarkAsRead.tsx`](https://github.com/knocklabs/javascript/blob/main/packages/react/src/modules/feed/components/NotificationFeed/MarkAsRead.tsx), [In-app feed channel](https://docs.knock.app/integrations/in-app/feeds))
- Avoid `markAllReadAsArchived()`. Its source selects *unread* items for the optimistic update, then sends a bulk `archive` scoped only by the feed's default `status`. That looks inconsistent with its name, and it is not in the reference docs.

## 4. Retention

- **Feed items never expire.** "In-app feed notifications are available indefinitely. Even after your message log data has expired, you can still fetch the associated `FeedItem` data from the Show feed endpoint … You can also still use the message status update endpoints." ([Data retention](https://docs.knock.app/manage-your-account/data-retention))
- **What does expire is message *log* data:** the dashboard view of message contents, events, delivery logs and activities. It is kept for **30 days on non-Enterprise plans and 90 days on Enterprise**. Custom retention windows are "not currently supported". (same page)
- **Knock has no auto-archive or TTL setting.** The bulk endpoint says "For in-app channels, messages can be updated indefinitely via this operation" and accepts `older_than`. Auto-archiving old Notifications therefore means a **Cadence-side scheduled job** that calls `POST /v1/channels/{in_app_channel_id}/messages/bulk/archive` with `older_than` (and `recipient_ids`). ([Bulk update message statuses](https://docs.knock.app/api-reference/channels/bulk/update_message_status))
- **Client-side alternative:** pass `inserted_at_date_range: { start }` in `defaultFeedOptions` to *hide* old items. This is a server-side filter, so the counts follow it too. The items stay in Knock. ([`interfaces.ts`](https://github.com/knocklabs/javascript/blob/main/packages/client/src/clients/feed/interfaces.ts))
- **Pricing:** usage is metered per message *delivered* ("A workflow that notifies a user by both email and in-app results in two messages"). Batching therefore lowers usage, and a large stored backlog costs nothing extra. ([Knock plans](https://docs.knock.app/manage-your-account/knock-plans))

## 5. Batching

- **How it works:** a workflow batch step collects triggers for each recipient (and optional **batch key**, e.g. `{{data.question_id}}`) as `activities` during a window. The window can be fixed, sliding with a max extension, or dynamic, and lasts at most 90 days. An optional activity limit between 2 and 1000 closes the window early. **The in-app message is created only when the window closes.** An "Immediately flush leading item" option sends the first trigger straight away and batches the rest. ([Batch function](https://docs.knock.app/designing-workflows/batch-function))
- **Template variables:** `total_activities`, `total_actors`, `activities` (up to 10, the first or last 10) and `actors` (up to 10 unique). A render limit above 10 is **Enterprise-only**. So "3 people asked a question" is written in the template, e.g. `{{ actors[0].name }} and {{ total_actors | minus: 1 }} others…`, and arrives in the item's `body` markdown block already rendered. (same page, [Knock plans](https://docs.knock.app/manage-your-account/knock-plans))
- **In the feed:** a batched item is a single `FeedItem`, counted as 1 in unread/unseen and marked read as one. Feed content can't be changed after it's generated, so a batch does not update an existing feed item. ([In-app feed channel FAQ](https://docs.knock.app/integrations/in-app/feeds))
- **Rendering by the prebuilt cell:** `NotificationCell` renders `blocks.body` as HTML, one `Avatar` for `actors[0]`, a relative timestamp, any `actions` buttons, and the archive button. It ignores `total_actors` / `activities`, so it shows no avatar stack and no "+N" chip. Because the text comes from the template, a batched item still *reads* correctly in the prebuilt cell. ([`NotificationCell.tsx`](https://github.com/knocklabs/javascript/blob/main/packages/react/src/modules/feed/components/NotificationCell/NotificationCell.tsx))
- **Compact mode:** the JS client defaults to `mode: "compact"`, while the raw API defaults to `rich`. In compact mode `activities` and `total_activities` are absent, `actors` holds at most one entry, and nested `data` is stripped. A custom cell that shows an avatar stack or expands a batch must set `defaultFeedOptions={{ mode: "rich" }}`. ([`feed.ts` feedClientDefaults](https://github.com/knocklabs/javascript/blob/main/packages/client/src/clients/feed/feed.ts), [List feed items `mode`](https://docs.knock.app/api-reference/users/feeds/list_items), [API overview](https://docs.knock.app/in-app-ui/api-overview))

## 6. Filtering

**Server-side filters** (`FeedClientOptions`, sent on every fetch and applied to counts and real-time updates):

| Option | Meaning |
|---|---|
| `status` | `unread` / `read` / `unseen` / `seen` / `all` |
| `archived` | `exclude` (default) / `include` / `only` |
| `tenant`, `has_tenant` | `tenant` alone also includes items sent *without* a tenant. Add `has_tenant: true` for that tenant's items only |
| `source` | one workflow key ("filtering by multiple sources is not supported") |
| `workflow_categories` | any of the given categories |
| `trigger_data` | flat key/value, exact match, AND logic, top-level keys only |
| `inserted_at_date_range` | `start` / `end` / `inclusive` → `inserted_at.gte/lte/gt/lt` |

Sources: [`interfaces.ts`](https://github.com/knocklabs/javascript/blob/main/packages/client/src/clients/feed/interfaces.ts), [Filtering feeds](https://docs.knock.app/in-app-ui/feeds/filtering-in-app-feeds), [List feed items](https://docs.knock.app/api-reference/users/feeds/list_items).

- **Prebuilt:** the header dropdown offers **All / Unread / Read** (`initialFilterStatus` sets the starting value), and each change triggers a fresh server fetch. Every other filter is **fixed for the provider** through `<KnockFeedProvider defaultFeedOptions={…}>`. Changing those options re-creates the feed client (`useNotifications` re-inits when its options change). Building tabs such as "Questions / Refunds / All" therefore means swapping `defaultFeedOptions`, or mounting several providers / `useNotifications` instances, plus a custom header through `renderHeader`.
- **Client-side filtering** of a loaded page (e.g. `items.filter(...)` in a `renderItem` that returns null) only hides items. It breaks the counts and infinite-scroll pacing, so avoid it at scale.

## 7. Prebuilt vs custom: the prototype's tags

| Variant | Tag | How |
|---|---|---|
| Infinite scroll, 50/page | **Knock prebuilt does this** | Default `NotificationFeed` behaviour |
| Different page size | **Knock prebuilt does this** | `defaultFeedOptions.page_size` (max undocumented) |
| "Load more" button / capped pages / virtualized list | **Needs a custom feed** | `useNotifications` + `useNotificationStore` + `feedClient.fetchNextPage()` (and a virtualizer) |
| Badge of unseen / unread / total, server-accurate | **Knock prebuilt does this** | `badgeCountType` |
| Badge showing "99+" or the exact count | **Needs a custom feed** (custom badge only) | Read `metadata.*_count` from the store |
| Mark all as read (all items, incl. unloaded) | **Knock prebuilt does this** | Header button. Unsafe when scoped by `source`/`workflow_categories` (see §3) |
| Archive all / mark all seen button / multi-select | **Needs a custom feed** | `feedClient.markAllAsArchived()` etc. via `renderHeader`/custom UI |
| View archived items | **Needs a custom feed** | Second feed with `archived: "only"` |
| Auto-archive / expire old items | **Neither** (Cadence server job) | Bulk archive endpoint with `older_than` |
| Hide items older than N days | **Knock prebuilt does this** | `defaultFeedOptions.inserted_at_date_range` |
| Batched "3 people asked…" item, text only | **Knock prebuilt does this** | Batch step + template. Cell renders `body` |
| Batched item with avatar stack / expandable activities | **Needs a custom feed** (custom `renderItem` cell is enough) | `mode: "rich"` + `renderItem` |
| All / Unread / Read filter | **Knock prebuilt does this** | Built-in dropdown (check the page-2 quirk, §1) |
| Category / workflow / tenant tabs | **Needs a custom feed** (at least a custom header) | `renderHeader` + swap `defaultFeedOptions`, or a headless feed |

"Needs a custom feed" ranges from a `renderItem` / `renderHeader` override inside the prebuilt `NotificationFeed`, through a custom badge, to a fully headless feed. The `How` column says which.

## Open questions for the prototype

1. What is the largest `page_size` the API accepts?
2. Does `fetchNextPage()` keep the dropdown's `status` filter? See §1.
3. How do counts behave for very large backlogs (thousands of items), and are they ever capped or approximate?
4. How long does a bulk mark-all on thousands of items take before a refetch shows the change?
