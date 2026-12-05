// PROTOTYPE — throwaway. Never merge to main.
//
// Question (wayfinder: "Prototype the notification feed with many Notifications"):
//   What does the in-app feed (bell + popover, the winner of "Prototype the
//   in-app notification feed") look and behave like when a user has a LOT of
//   Notifications?
//
// Four variants of the same bell + popover, switchable with `?variant=A|B|C|D`
// (or ← / →). `?n=tens|hundreds` sets the volume. All data is fake,
// in memory, seeded per DevUI user, and resets on reload. Nothing calls Knock.
// "Paging" fakes a 350ms network round trip.
//
//   A — Knock prebuilt, as-is: infinite scroll (50/page), "9+" unseen badge,
//       All/Unread/Read, Mark all as read. The baseline we get for free.
//   B — Capped popover + "See all" page: the popover shows the latest 20 and
//       links to a full page with Load more, multi-select, archive all, an
//       archived view and category filters. "99+" unread badge.
//   C — Batched + grouped by day: a Knock batch step folds similar
//       Notifications into one item per subject per day, under day headers.
//       Dot-only badge, Load more, auto-archive after 30 days.
//   D — Category tabs: tabs per category with unread counts; Mark read and
//       Archive are scoped to the open tab.
//
// The tag panel (top right) marks each behaviour "Knock prebuilt", "Custom"
// or "Server job", from §7 of docs/research/knock-feed-at-scale.md.
import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router";
import { toast } from "sonner";
import {
  Archive,
  ArrowLeft,
  Bell,
  CheckCheck,
  ChevronDown,
  ChevronRight,
  Loader2,
  X,
} from "lucide-react";
import { cn } from "~/lib/utils";
import { UserRole } from "~/db/schema";
import {
  Body,
  CATEGORY_ICON,
  CATEGORY_LABEL,
  DAY,
  MIN,
  T,
  initials,
  knockAgo,
  useClickOutside,
  type Category,
  type FakeNotification,
  type Template,
} from "~/components/prototype-notifications";

// ─── Fake data at volume ────────────────────────────────────────────────────

export type Volume = "tens" | "hundreds";
export const VOLUME_N: Record<Volume, number> = {
  tens: 24,
  hundreds: 320,
};

export interface ScaleItem extends FakeNotification {
  /** Course or lesson the Notification is about: the batching key. */
  subject: string;
  seenAt: number | null;
  /** The exact place this Notification is about (question, reply, Refund Request…). */
  target: string;
}

const slug = (s: string) =>
  s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "");
const LESSON_COURSE = "typescript-generics-deep-dive";

/** Precise deep link per catalogue entry. `ref` stands in for the row id. */
function targetFor(n: { catalogue: number; subject: string }, ref: number): string {
  const s = slug(n.subject);
  switch (n.catalogue) {
    case 1: return `/admin/refunds?request=${ref}`;
    case 2:
    case 3: return `/courses/${s}?refund=${ref}`;
    case 4:
    case 5:
    case 6: return `/courses/${LESSON_COURSE}/lessons/${s}#comment-${ref}`;
    case 7: return `/team?seat=${ref}`;
    case 8:
    case 9: return `/instructor/${s}/students?purchase=${ref}`;
    case 10: return `/instructor/${s}`;
    default: return "/settings#account";
  }
}

const PEOPLE = [
  "Priya Shah", "Tom Becker", "Lena Novak", "Marco Rossi", "Olivia Martinez",
  "Sam Okafor", "Hannah Lee", "Jamal Wright", "Ana Silva", "Chris Doyle",
  "Mia Fischer", "Yuki Tanaka", "Noah Kim", "Eva Brown", "Leo Garcia",
  "Ivy Clarke", "Omar Haddad", "Sofia Rossi", "Ben Carter", "Zara Ahmed",
  "Lucas Moreau", "Aisha Bello", "Finn O'Brien", "Nina Petrov", "Raj Patel",
];
const COURSES = [
  "TypeScript Generics Deep Dive", "React Server Components", "Intro to Rust",
  "Advanced Node Patterns", "Advanced Type Patterns", "Testing with Vitest",
];
const LESSONS = [
  "Conditional Types", "Mapped Types", "Template Literal Types", "Generic Constraints",
  "Infer and Distributivity", "Streaming with Suspense", "Ownership and Borrowing",
];
const REASONS = [
  "The course is more advanced than the description made it sound.",
  "Bought it twice by accident.",
  "Didn't have time to start it.",
  "Videos won't play on my work laptop.",
  "I meant to buy the team version.",
  "My employer is paying for it instead.",
];
const QUESTIONS = [
  "Why does `infer` only work inside the extends clause?",
  "Is there a way to make the keys optional only for some properties?",
  "Can these be recursive?",
  "Why does this widen to `string`?",
  "How does this interact with `satisfies`?",
];
const ANSWERS = [
  "Because `infer` declares a type variable that only exists in the true branch.",
  "Use the `-?` modifier with a key remapping.",
  "Yes, up to the recursion limit of about 1000.",
];

function rng(seed: number) {
  let a = seed + 0x9e3779b9;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type Gen = [weight: number, make: (pick: <X>(xs: X[]) => X) => [Template, string]];

function generatorsFor(role: UserRole, isTeamAdmin: boolean): Gen[] {
  const g: Gen[] = [];
  if (role === UserRole.Admin)
    g.push([1, (p) => { const c = p(COURSES); return [T.refundRaised(p(PEOPLE), c, p(REASONS)), c]; }]);
  if (role === UserRole.Instructor)
    g.push(
      [5, (p) => { const l = p(LESSONS); return [T.questionAsked(p(PEOPLE), l, p(QUESTIONS)), l]; }],
      [6, (p) => { const c = p(COURSES); return [T.purchase(p(PEOPLE), c), c]; }],
      [0.6, (p) => { const c = p(COURSES); return [T.teamLicence(p(PEOPLE), 5 + Math.floor(Math.random() * 20), c), c]; }],
      [0.1, (p) => { const c = p(COURSES); return [T.courseStatus("published", c), c]; }],
    );
  if (role === UserRole.Student)
    g.push(
      [3, (p) => { const l = p(LESSONS); return [T.questionAnswered("Matt Pocock", l, p(ANSWERS)), l]; }],
      [3, (p) => { const l = p(LESSONS); return [T.reply(p(PEOPLE), l, p(QUESTIONS)), l]; }],
      [0.3, (p) => { const c = p(COURSES); return [T.refundApproved(c, "$49.00"), c]; }],
      [0.3, (p) => { const c = p(COURSES); return [T.refundDeclined(c, "The refund window had closed."), c]; }],
      [0.05, () => [T.profileEdited("email"), "account"]],
    );
  if (isTeamAdmin)
    g.push([4, (p) => { const c = p(COURSES); return [T.seatClaimed(p(PEOPLE), c), c]; }]);
  if (g.length === 0) g.push([1, () => [T.roleChanged("Student"), "account"]]);
  return g;
}

let idCounter = 0;
function generate(role: UserRole, isTeamAdmin: boolean, n: number, seed: number): ScaleItem[] {
  const r = rng(seed);
  const pick = <X,>(xs: X[]) => xs[Math.floor(r() * xs.length)];
  const gens = generatorsFor(role, isTeamAdmin);
  const total = gens.reduce((s, [w]) => s + w, 0);
  const now = Date.now();
  const out: ScaleItem[] = [];
  for (let i = 0; i < n; i++) {
    let x = r() * total;
    const gen = gens.find(([w]) => (x -= w) < 0) ?? gens[0];
    const [t, subject] = gen[1](pick);
    // Denser towards now: a busy account, a year of history.
    const age = Math.floor(365 * DAY * r() ** 3) + MIN;
    const pUnread = age < DAY ? 0.85 : age < 7 * DAY ? 0.4 : age < 30 * DAY ? 0.15 : 0.03;
    const read = r() > pUnread;
    out.push({
      ...t,
      subject,
      target: targetFor({ catalogue: t.catalogue, subject }, 1000 + Math.floor(r() * 9000)),
      id: `s${++idCounter}`,
      insertedAt: now - age,
      readAt: read ? now - age + MIN : null,
      // Unread items from before the last couple of days were already seen.
      seenAt: read || age > 2 * DAY ? now - age + MIN : null,
      archivedAt: null,
    });
  }
  return out.sort((a, b) => b.insertedAt - a.insertedAt);
}

// ─── In-memory feed store (stands in for Knock's server) ────────────────────

export interface ScaleFeed {
  ready: boolean;
  /** Every item, archived included, newest first. The "server". */
  all: ScaleItem[];
  markRead: (ids: string[]) => void;
  markUnread: (ids: string[]) => void;
  markAllSeen: () => void;
  archive: (ids: string[]) => void;
  unarchive: (ids: string[]) => void;
  /** Bulk on the server: covers items never loaded into the client. */
  markReadWhere: (pred: (n: ScaleItem) => boolean) => void;
  archiveWhere: (pred: (n: ScaleItem) => boolean) => void;
  simulateNew: () => void;
}

export function useScaleFeed(
  user: { id: number; role: UserRole } | null,
  isTeamAdmin: boolean,
  volume: Volume
): ScaleFeed {
  const [items, setItems] = useState<ScaleItem[] | null>(null);

  useEffect(() => {
    if (!user) return setItems([]);
    setItems(generate(user.role, isTeamAdmin, VOLUME_N[volume], user.id * 7919));
  }, [user?.id, user?.role, isTeamAdmin, volume]);

  const now = () => Date.now();
  const mapWhere = (pred: (n: ScaleItem) => boolean, p: (n: ScaleItem) => Partial<ScaleItem>) =>
    setItems((xs) => (xs ?? []).map((x) => (pred(x) ? { ...x, ...p(x) } : x)));
  const inIds = (ids: string[]) => {
    const s = new Set(ids);
    return (n: ScaleItem) => s.has(n.id);
  };

  return {
    ready: items !== null,
    all: items ?? [],
    markRead: (ids) => mapWhere(inIds(ids), (x) => ({ readAt: x.readAt ?? now(), seenAt: x.seenAt ?? now() })),
    markUnread: (ids) => mapWhere(inIds(ids), () => ({ readAt: null })),
    markAllSeen: () => mapWhere((x) => !x.seenAt, () => ({ seenAt: now() })),
    archive: (ids) => mapWhere(inIds(ids), (x) => ({ archivedAt: now(), readAt: x.readAt ?? now(), seenAt: x.seenAt ?? now() })),
    unarchive: (ids) => mapWhere(inIds(ids), () => ({ archivedAt: null })),
    markReadWhere: (pred) => mapWhere((x) => !x.readAt && pred(x), () => ({ readAt: now(), seenAt: now() })),
    archiveWhere: (pred) => mapWhere((x) => !x.archivedAt && pred(x), (x) => ({ archivedAt: now(), readAt: x.readAt ?? now(), seenAt: x.seenAt ?? now() })),
    simulateNew: () => {
      if (!user) return;
      const r = Math.random;
      const pick = <X,>(xs: X[]) => xs[Math.floor(r() * xs.length)];
      const gens = generatorsFor(user.role, isTeamAdmin);
      const [t, subject] = pick(gens)[1](pick);
      setItems((xs) => [
        { ...t, subject, target: targetFor({ catalogue: t.catalogue, subject }, 1000 + Math.floor(r() * 9000)), id: `s${++idCounter}`, insertedAt: now(), readAt: null, seenAt: null, archivedAt: null },
        ...(xs ?? []),
      ]);
    },
  };
}

// ─── Shared bits ────────────────────────────────────────────────────────────

const fmt = (n: number) => n.toLocaleString("en-US");
const active = (xs: ScaleItem[]) => xs.filter((x) => !x.archivedAt);

export interface FeedReport {
  /** What the open view has pulled into the client so far. */
  loaded: number;
  /** How many the open view could load in total. */
  of: number;
  pages: number;
  note?: string;
}

/** Fake cursor paging: `pages` pages of `size`, next page after 350ms. */
function usePager(resetKey: string, size: number) {
  const [pages, setPages] = useState(1);
  const [loading, setLoading] = useState(false);
  useEffect(() => setPages(1), [resetKey]);
  const loadMore = () => {
    if (loading) return;
    setLoading(true);
    setTimeout(() => {
      setPages((p) => p + 1);
      setLoading(false);
    }, 350);
  };
  return { pages, limit: pages * size, loading, loadMore };
}

function Badge({ count, cap }: { count: number; cap: number }) {
  if (count <= 0) return null;
  return (
    <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-red-600 px-1 text-[10px] font-bold leading-none text-white">
      {count > cap ? `${cap}+` : count}
    </span>
  );
}

function BellButton({
  onClick,
  children,
}: {
  onClick: () => void;
  children?: React.ReactNode;
}) {
  return (
    <button
      onClick={onClick}
      className="relative rounded-md p-1.5 text-sidebar-foreground/70 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
      title="Notifications"
    >
      <Bell className="size-5" />
      {children}
    </button>
  );
}

const POPOVER =
  "absolute left-0 top-full z-50 mt-2 flex max-h-[600px] flex-col overflow-hidden rounded-lg border bg-white text-zinc-900 shadow-xl dark:bg-zinc-900 dark:text-zinc-100";

function Row({
  n,
  onOpen,
  onArchive,
  leading,
  compact,
}: {
  n: ScaleItem;
  onOpen: () => void;
  onArchive?: () => void;
  leading?: React.ReactNode;
  compact?: boolean;
}) {
  return (
    <div
      onClick={onOpen}
      className={cn(
        "group relative flex cursor-pointer gap-3 border-b px-4 hover:bg-zinc-50 dark:hover:bg-zinc-800",
        compact ? "py-2" : "py-3"
      )}
    >
      <span
        className={cn(
          "absolute left-1.5 top-5 size-2 rounded-full",
          n.readAt ? "bg-transparent" : "bg-blue-600"
        )}
      />
      {leading}
      <div className="flex size-8 shrink-0 items-center justify-center rounded-full bg-zinc-200 text-xs font-semibold text-zinc-700 dark:bg-zinc-700 dark:text-zinc-200">
        {initials(n.actor)}
      </div>
      <div className="min-w-0 flex-1 text-sm">
        <Body text={n.body} />
        {n.quote && !compact && (
          <p className="mt-0.5 line-clamp-2 text-zinc-500">"{n.quote}"</p>
        )}
        <div className="mt-1 text-xs text-zinc-500">{knockAgo(n.insertedAt)}</div>
      </div>
      {onArchive && (
        <button
          onClick={(e) => {
            e.stopPropagation();
            onArchive();
          }}
          title="Archive this notification"
          className="invisible self-start rounded p-1 text-zinc-400 hover:bg-zinc-200 hover:text-zinc-700 group-hover:visible dark:hover:bg-zinc-700"
        >
          <X className="size-4" />
        </button>
      )}
    </div>
  );
}

function Empty() {
  return (
    <div className="flex flex-col items-center px-6 py-14 text-center">
      <h3 className="text-sm font-semibold">No notifications yet</h3>
      <p className="mt-1 text-sm text-zinc-500">
        We'll let you know when we've got something new for you.
      </p>
    </div>
  );
}

function Spinner() {
  return (
    <div className="flex items-center justify-center gap-2 py-3 text-xs text-zinc-500">
      <Loader2 className="size-3.5 animate-spin" /> Loading…
    </div>
  );
}

function usePopover() {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useClickOutside(ref, open, () => setOpen(false));
  return { open, setOpen, ref };
}

// ─── Variant A: Knock prebuilt, as-is ───────────────────────────────────────

export function VariantA_Prebuilt({
  feed,
  report,
  pageTwoBug,
}: {
  feed: ScaleFeed;
  report: (r: FeedReport) => void;
  pageTwoBug: boolean;
}) {
  const { open, setOpen, ref } = usePopover();
  const [filter, setFilter] = useState<"all" | "unread" | "read">("all");
  const navigate = useNavigate();
  const pager = usePager(filter, 50);

  const all = active(feed.all);
  const filtered = all.filter(
    (n) =>
      filter === "all" ||
      (filter === "unread" && !n.readAt) ||
      (filter === "read" && n.readAt)
  );
  // Suspected client bug (findings §1): pages after the first drop the status filter.
  const visible =
    pageTwoBug && filter !== "all"
      ? [...filtered.slice(0, 50), ...all.slice(50, pager.limit)]
      : filtered.slice(0, pager.limit);
  const source = pageTwoBug && filter !== "all" ? all : filtered;
  const hasMore = pager.limit < source.length;
  const unseen = all.filter((n) => !n.seenAt).length;

  useEffect(() => {
    report({
      loaded: Math.min(visible.length, source.length),
      of: filtered.length,
      pages: pager.pages,
      note:
        pageTwoBug && filter !== "all"
          ? "Page-2 bug on: later pages ignore the filter"
          : undefined,
    });
  });

  return (
    <div ref={ref} className="relative">
      <BellButton
        onClick={() => {
          // Prebuilt popover marks everything as seen on open.
          if (!open) feed.markAllSeen();
          setOpen(!open);
        }}
      >
        <Badge count={unseen} cap={9} />
      </BellButton>
      {open && (
        <div className={cn(POPOVER, "w-[400px]")}>
          <div className="flex items-center justify-between border-b px-4 py-3">
            <h2 className="text-base font-semibold">Notifications</h2>
            <select
              value={filter}
              onChange={(e) => setFilter(e.target.value as typeof filter)}
              className="rounded border bg-transparent px-2 py-1 text-xs"
            >
              <option value="all">All</option>
              <option value="unread">Unread</option>
              <option value="read">Read</option>
            </select>
          </div>
          <div
            className="flex-1 overflow-y-auto"
            onScroll={(e) => {
              const el = e.currentTarget;
              if (hasMore && el.scrollHeight - el.scrollTop - el.clientHeight < 70)
                pager.loadMore();
            }}
          >
            {!feed.ready ? (
              <Spinner />
            ) : visible.length === 0 ? (
              <Empty />
            ) : (
              visible.map((n) => (
                <Row
                  key={n.id}
                  n={n}
                  onOpen={() => {
                    feed.markRead([n.id]);
                    setOpen(false);
                    navigate(n.href);
                  }}
                  onArchive={() => feed.archive([n.id])}
                />
              ))
            )}
            {pager.loading && <Spinner />}
          </div>
          <div className="flex items-center justify-between border-t px-4 py-2 text-xs">
            <button
              onClick={() => feed.markReadWhere(() => true)}
              className="flex items-center gap-1 font-medium text-blue-600"
            >
              <CheckCheck className="size-3.5" />
              Mark all as read
            </button>
            <span className="text-zinc-400">Powered by Knock</span>
          </div>
        </div>
      )}
    </div>
  );
}

// ─── Variant B: Capped popover + "See all" page ─────────────────────────────

export function VariantB_Capped({
  feed,
  onSeeAll,
  report,
}: {
  feed: ScaleFeed;
  onSeeAll: () => void;
  report: (r: FeedReport) => void;
}) {
  const { open, setOpen, ref } = usePopover();
  const [unreadOnly, setUnreadOnly] = useState(false);
  const navigate = useNavigate();
  const all = active(feed.all);
  const filtered = unreadOnly ? all.filter((n) => !n.readAt) : all;
  const visible = filtered.slice(0, 20);
  const unread = all.filter((n) => !n.readAt).length;

  useEffect(() => {
    if (open) report({ loaded: visible.length, of: filtered.length, pages: 1, note: "Popover capped at 20" });
  });

  return (
    <div ref={ref} className="relative">
      <BellButton onClick={() => setOpen(!open)}>
        <Badge count={unread} cap={99} />
      </BellButton>
      {open && (
        <div className={cn(POPOVER, "w-[400px]")}>
          <div className="flex items-center justify-between border-b px-4 py-3">
            <h2 className="text-base font-semibold">Notifications</h2>
            <div className="flex rounded-md border p-0.5 text-xs">
              {[false, true].map((u) => (
                <button
                  key={String(u)}
                  onClick={() => setUnreadOnly(u)}
                  className={cn(
                    "rounded px-2 py-0.5",
                    unreadOnly === u && "bg-zinc-200 font-medium dark:bg-zinc-700"
                  )}
                >
                  {u ? `Unread (${fmt(unread)})` : "All"}
                </button>
              ))}
            </div>
          </div>
          <div className="flex-1 overflow-y-auto">
            {!feed.ready ? (
              <Spinner />
            ) : visible.length === 0 ? (
              <Empty />
            ) : (
              visible.map((n) => (
                <Row
                  key={n.id}
                  n={n}
                  compact
                  onOpen={() => {
                    feed.markRead([n.id]);
                    setOpen(false);
                    navigate(n.href);
                  }}
                  onArchive={() => feed.archive([n.id])}
                />
              ))
            )}
          </div>
          <div className="flex items-center justify-between border-t px-4 py-2 text-xs">
            <button
              onClick={() => feed.markReadWhere(() => true)}
              disabled={unread === 0}
              className="flex items-center gap-1 font-medium text-blue-600 disabled:text-zinc-400"
            >
              <CheckCheck className="size-3.5" /> Mark all as read
            </button>
            <button
              onClick={() => {
                setOpen(false);
                onSeeAll();
              }}
              className="flex items-center gap-1 font-medium text-blue-600"
            >
              See all {fmt(all.length)} <ChevronRight className="size-3.5" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

export function VariantB_AllPage({
  feed,
  onClose,
  report,
}: {
  feed: ScaleFeed;
  onClose: () => void;
  report: (r: FeedReport) => void;
}) {
  const navigate = useNavigate();
  const [tab, setTab] = useState<"inbox" | "archived">("inbox");
  const [status, setStatus] = useState<"all" | "unread">("all");
  const [cat, setCat] = useState<Category | "all">("all");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const pager = usePager(`${tab}-${status}-${cat}`, 50);
  useEffect(() => setSelected(new Set()), [tab, status, cat]);

  const scope = (n: ScaleItem) =>
    (tab === "archived" ? !!n.archivedAt : !n.archivedAt) &&
    (status === "all" || !n.readAt) &&
    (cat === "all" || n.category === cat);
  const filtered = feed.all.filter(scope);
  const visible = filtered.slice(0, pager.limit);
  const cats = useMemo(
    () => [...new Set(feed.all.map((n) => n.category))],
    [feed.all]
  );
  const scopeUnread = filtered.filter((n) => !n.readAt).length;

  useEffect(() => {
    report({ loaded: visible.length, of: filtered.length, pages: pager.pages, note: `${selected.size} selected` });
  });

  const toggle = (id: string) =>
    setSelected((s) => {
      const t = new Set(s);
      t.has(id) ? t.delete(id) : t.add(id);
      return t;
    });
  const allPageSelected = visible.length > 0 && visible.every((n) => selected.has(n.id));
  const scopeLabel = [
    status === "unread" ? "unread" : null,
    cat !== "all" ? CATEGORY_LABEL[cat] : null,
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <div className="mx-auto max-w-3xl p-8 pb-64">
      <button onClick={onClose} className="mb-4 flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" /> Back
      </button>
      <div className="mb-4 flex items-end justify-between">
        <h1 className="text-2xl font-bold">Notifications</h1>
        <div className="flex gap-1 text-sm">
          {(["inbox", "archived"] as const).map((t) => (
            <button
              key={t}
              onClick={() => setTab(t)}
              className={cn("rounded-md px-3 py-1", tab === t ? "bg-muted font-medium" : "text-muted-foreground")}
            >
              {t === "inbox" ? "Inbox" : "Archived"}
            </button>
          ))}
        </div>
      </div>

      <div className="mb-3 flex flex-wrap items-center gap-2 text-xs">
        <select value={status} onChange={(e) => setStatus(e.target.value as typeof status)} className="rounded border bg-transparent px-2 py-1">
          <option value="all">All</option>
          <option value="unread">Unread</option>
        </select>
        {(["all", ...cats] as const).map((c) => (
          <button
            key={c}
            onClick={() => setCat(c)}
            className={cn("rounded-full border px-2.5 py-1", cat === c ? "border-foreground bg-foreground text-background" : "text-muted-foreground")}
          >
            {c === "all" ? "Every category" : CATEGORY_LABEL[c]}
          </button>
        ))}
      </div>

      <div className="sticky top-0 z-10 flex items-center gap-3 rounded-t-lg border bg-background px-4 py-2 text-xs">
        <input
          type="checkbox"
          checked={allPageSelected}
          onChange={() =>
            setSelected(allPageSelected ? new Set() : new Set(visible.map((n) => n.id)))
          }
          title="Select every loaded item"
        />
        {selected.size > 0 ? (
          <>
            <span className="font-medium">{selected.size} selected</span>
            {tab === "inbox" ? (
              <>
                <button className="text-blue-600" onClick={() => { feed.markRead([...selected]); setSelected(new Set()); }}>Mark read</button>
                <button className="text-blue-600" onClick={() => { feed.archive([...selected]); setSelected(new Set()); }}>Archive</button>
              </>
            ) : (
              <button className="text-blue-600" onClick={() => { feed.unarchive([...selected]); setSelected(new Set()); }}>Restore</button>
            )}
          </>
        ) : (
          <span className="text-muted-foreground">
            {fmt(filtered.length)} {scopeLabel} {tab === "archived" ? "archived" : ""} Notifications
          </span>
        )}
        {tab === "inbox" && (
          <div className="ml-auto flex gap-3">
            <button
              className="text-blue-600 disabled:text-zinc-400"
              disabled={scopeUnread === 0}
              onClick={() => feed.markReadWhere(scope)}
            >
              Mark all {scopeLabel} as read ({fmt(scopeUnread)})
            </button>
            <button
              className="text-red-600 disabled:text-zinc-400"
              disabled={filtered.length === 0}
              onClick={() => {
                if (confirm(`Archive all ${fmt(filtered.length)} ${scopeLabel} Notifications, including ones not loaded yet?`))
                  feed.archiveWhere(scope);
              }}
            >
              Archive all ({fmt(filtered.length)})
            </button>
          </div>
        )}
      </div>
      <div className="rounded-b-lg border border-t-0">
        {visible.length === 0 ? (
          <div className="p-10 text-center text-sm text-muted-foreground">Nothing here.</div>
        ) : (
          visible.map((n) => (
            <Row
              key={n.id}
              n={n}
              compact
              leading={
                <input
                  type="checkbox"
                  className="mt-2"
                  checked={selected.has(n.id)}
                  onClick={(e) => e.stopPropagation()}
                  onChange={() => toggle(n.id)}
                />
              }
              onOpen={() => {
                feed.markRead([n.id]);
                navigate(n.href);
                onClose();
              }}
              onArchive={tab === "inbox" ? () => feed.archive([n.id]) : () => feed.unarchive([n.id])}
            />
          ))
        )}
      </div>
      <div className="mt-4 flex items-center justify-between text-sm text-muted-foreground">
        <span>
          Showing {fmt(visible.length)} of {fmt(filtered.length)}
        </span>
        {visible.length < filtered.length && (
          <button onClick={pager.loadMore} disabled={pager.loading} className="rounded-md border px-4 py-1.5 font-medium text-foreground hover:bg-muted">
            {pager.loading ? "Loading…" : "Load more"}
          </button>
        )}
      </div>
    </div>
  );
}

// ─── Variant C: Batched + grouped by day ────────────────────────────────────

/** Catalogue numbers a Knock batch step would fold together. */
const BATCHABLE = new Set([1, 4, 6, 7, 8]);

interface Batch {
  key: string;
  items: ScaleItem[];
  newest: number;
  unread: boolean;
}

function batchBody(b: Batch): string {
  const first = b.items[0];
  const n = b.items.length;
  if (n === 1) return first.body;
  const actors = [...new Set(b.items.map((x) => x.actor))];
  const others = actors.length - 1;
  const who = `**${actors[0]}**${others > 0 ? ` and **${others} other${others > 1 ? "s" : ""}**` : ""}`;
  switch (first.catalogue) {
    case 1: return `${who} asked for **${n} refunds** on **${first.subject}**`;
    case 4: return `**${n} new questions** on **${first.subject}** from ${who}`;
    case 6: return `**${n} replies** on **${first.subject}** from ${who}`;
    case 7: return `${who} claimed **${n} Seats** on **${first.subject}**`;
    case 8: return `${who} bought **${first.subject}** (${n} Purchases)`;
    default: return first.body;
  }
}

/** A batch opens a list filtered to its subject; single items open their exact target. */
function batchTarget(b: Batch): string {
  const n = b.items[0];
  if (b.items.length === 1) return n.target;
  const s = slug(n.subject);
  switch (n.catalogue) {
    case 1: return `/admin/refunds?status=pending&course=${s}`;
    case 4: return `/instructor/questions?lesson=${s}`;
    case 6: return `/courses/${LESSON_COURSE}/lessons/${s}#comments`;
    case 7: return `/team?course=${s}`;
    case 8: return `/instructor/${s}/students?sort=newest`;
    default: return n.target;
  }
}

function dayLabel(ts: number) {
  const d = new Date(ts);
  const start = new Date();
  start.setHours(0, 0, 0, 0);
  const day = new Date(ts);
  day.setHours(0, 0, 0, 0);
  const diff = Math.round((start.getTime() - day.getTime()) / DAY);
  if (diff <= 0) return "Today";
  if (diff === 1) return "Yesterday";
  if (diff < 7) return d.toLocaleDateString("en-GB", { weekday: "long" });
  if (d.getFullYear() === start.getFullYear())
    return d.toLocaleDateString("en-GB", { day: "numeric", month: "long" });
  return d.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });
}

function toBatches(items: ScaleItem[]): Batch[] {
  const map = new Map<string, Batch>();
  const out: Batch[] = [];
  for (const n of items) {
    const key = BATCHABLE.has(n.catalogue)
      ? `${n.catalogue}|${n.subject}|${new Date(n.insertedAt).toDateString()}`
      : n.id;
    let b = map.get(key);
    if (!b) {
      b = { key, items: [], newest: n.insertedAt, unread: false };
      map.set(key, b);
      out.push(b);
    }
    b.items.push(n);
    if (!n.readAt) b.unread = true;
  }
  return out;
}

export function VariantC_Batched({
  feed,
  report,
  autoArchive,
}: {
  feed: ScaleFeed;
  report: (r: FeedReport) => void;
  autoArchive: boolean;
}) {
  const { open, setOpen, ref } = usePopover();
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [expanded, setExpanded] = useState<string | null>(null);
  // Ids the last "Mark all as read" changed, so it can be undone. Cleared on close.
  const [undoIds, setUndoIds] = useState<string[] | null>(null);
  useEffect(() => {
    if (!open) setUndoIds(null);
  }, [open]);
  const navigate = useNavigate();
  const pager = usePager(String(unreadOnly), 30);
  const go = (target: string, fallback: string, ids: string[]) => {
    feed.markRead(ids);
    setOpen(false);
    toast(`Opens exactly: ${target}`, {
      description: "Prototype: those anchors don't exist yet, so this lands on the nearest existing page.",
    });
    navigate(fallback);
  };

  // Stands in for a nightly Cadence job: bulk archive with older_than=30d.
  useEffect(() => {
    if (autoArchive && feed.ready)
      feed.archiveWhere((n) => Date.now() - n.insertedAt > 30 * DAY);
  }, [autoArchive, feed.ready]);

  const all = active(feed.all);
  const batches = useMemo(() => toBatches(all), [feed.all]);
  const filtered = unreadOnly ? batches.filter((b) => b.unread) : batches;
  const visible = filtered.slice(0, pager.limit);
  const hasUnread = all.some((n) => !n.readAt);

  useEffect(() => {
    if (open)
      report({
        loaded: visible.length,
        of: filtered.length,
        pages: pager.pages,
        note: `${fmt(all.length)} Notifications → ${fmt(batches.length)} feed items`,
      });
  });

  let lastDay = "";
  return (
    <div ref={ref} className="relative">
      <BellButton onClick={() => setOpen(!open)}>
        {hasUnread && (
          <span className="absolute right-1 top-1 size-2.5 rounded-full bg-red-600 ring-2 ring-sidebar" />
        )}
      </BellButton>
      {open && (
        <div className={cn(POPOVER, "w-[420px]")}>
          <div className="flex items-center justify-between border-b px-4 py-3">
            <div>
              <h2 className="text-base font-semibold">Notifications</h2>
              <p className="text-xs text-zinc-500">
                {fmt(all.length)} grouped into {fmt(batches.length)}
              </p>
            </div>
            <label className="flex items-center gap-1.5 text-xs">
              <input type="checkbox" checked={unreadOnly} onChange={(e) => setUnreadOnly(e.target.checked)} />
              Unread only
            </label>
          </div>
          <div className="flex-1 overflow-y-auto">
            {!feed.ready ? (
              <Spinner />
            ) : visible.length === 0 ? (
              <Empty />
            ) : (
              visible.map((b) => {
                const label = dayLabel(b.newest);
                const header = label !== lastDay;
                lastDay = label;
                const first = b.items[0];
                const isOpen = expanded === b.key;
                const Icon = CATEGORY_ICON[first.category];
                return (
                  <div key={b.key}>
                    {header && (
                      <div className="sticky top-0 z-10 border-b bg-zinc-50 px-4 py-1 text-[11px] font-semibold uppercase tracking-wide text-zinc-500 dark:bg-zinc-800">
                        {label}
                      </div>
                    )}
                    <div
                      title={`Opens ${batchTarget(b)}`}
                      onClick={() => go(batchTarget(b), first.href, b.items.map((x) => x.id))}
                      className="group relative flex cursor-pointer gap-3 border-b px-4 py-2.5 hover:bg-zinc-50 dark:hover:bg-zinc-800"
                    >
                      <span className={cn("absolute left-1.5 top-5 size-2 rounded-full", b.unread ? "bg-blue-600" : "bg-transparent")} />
                      {b.items.length > 1 ? (
                        <div className="flex shrink-0 -space-x-2 pt-0.5">
                          {[...new Set(b.items.map((x) => x.actor))].slice(0, 3).map((a) => (
                            <div key={a} className="flex size-7 items-center justify-center rounded-full bg-zinc-200 text-[10px] font-semibold text-zinc-700 ring-2 ring-white dark:bg-zinc-700 dark:text-zinc-200 dark:ring-zinc-900">
                              {initials(a)}
                            </div>
                          ))}
                        </div>
                      ) : (
                        <div className="flex size-7 shrink-0 items-center justify-center rounded-full bg-zinc-100 dark:bg-zinc-800">
                          <Icon className="size-3.5 text-zinc-500" />
                        </div>
                      )}
                      <div className="min-w-0 flex-1 text-sm">
                        <Body text={batchBody(b)} />
                        {b.items.length === 1 && first.quote && (
                          <p className="mt-0.5 line-clamp-1 text-zinc-500">"{first.quote}"</p>
                        )}
                        <div className="mt-0.5 flex items-center gap-2 text-xs text-zinc-500">
                          {knockAgo(b.newest)}
                          {b.items.length > 1 && (
                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                setExpanded(isOpen ? null : b.key);
                              }}
                              className="flex items-center text-blue-600"
                            >
                              {isOpen ? <ChevronDown className="size-3" /> : <ChevronRight className="size-3" />}
                              {isOpen ? "Hide" : "Show all"}
                            </button>
                          )}
                        </div>
                        {isOpen && (
                          <ul className="mt-1.5 space-y-1 border-l-2 pl-2 text-xs text-zinc-600 dark:text-zinc-400">
                            {b.items.slice(0, 10).map((x) => (
                              <li
                                key={x.id}
                                title={`Opens ${x.target}`}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  go(x.target, x.href, [x.id]);
                                }}
                                className={cn("cursor-pointer rounded px-1 hover:bg-zinc-200 hover:underline dark:hover:bg-zinc-700", !x.readAt && "font-medium text-zinc-900 dark:text-zinc-100")}
                              >
                                <Body text={x.body} />
                                {x.quote && <span className="text-zinc-400"> · "{x.quote}"</span>}
                              </li>
                            ))}
                            {b.items.length > 10 && (
                              <li className="text-zinc-400">+{b.items.length - 10} more (Knock sends at most 10 activities)</li>
                            )}
                          </ul>
                        )}
                      </div>
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          feed.archive(b.items.map((x) => x.id));
                        }}
                        title="Archive"
                        className="invisible self-start rounded p-1 text-zinc-400 hover:bg-zinc-200 group-hover:visible dark:hover:bg-zinc-700"
                      >
                        <X className="size-4" />
                      </button>
                    </div>
                  </div>
                );
              })
            )}
            {visible.length < filtered.length && (
              <button
                onClick={pager.loadMore}
                disabled={pager.loading}
                className="w-full py-2.5 text-xs font-medium text-blue-600 hover:bg-zinc-50 dark:hover:bg-zinc-800"
              >
                {pager.loading ? "Loading…" : `Load older (${fmt(filtered.length - visible.length)} more)`}
              </button>
            )}
          </div>
          <div className="flex items-center justify-between border-t px-4 py-2 text-xs">
            {undoIds ? (
              <button
                onClick={() => {
                  feed.markUnread(undoIds);
                  setUndoIds(null);
                }}
                className="flex items-center gap-1 font-medium text-blue-600"
                title="Undo: restores only the items the last Mark all as read changed"
              >
                <CheckCheck className="size-3.5" /> Mark all as unread ({fmt(undoIds.length)})
              </button>
            ) : (
              <button
                onClick={() => {
                  const ids = all.filter((n) => !n.readAt).map((n) => n.id);
                  feed.markRead(ids);
                  setUndoIds(ids);
                }}
                disabled={!hasUnread}
                className="flex items-center gap-1 font-medium text-blue-600 disabled:text-zinc-400"
              >
                <CheckCheck className="size-3.5" /> Mark all as read
              </button>
            )}
            <span className="text-zinc-400">
              {autoArchive ? "Older than 30 days are archived" : "Kept forever"}
            </span>
          </div>
        </div>
      )}
    </div>
  );
}

// ─── Variant D: Category tabs ───────────────────────────────────────────────

export function VariantD_Tabs({
  feed,
  report,
}: {
  feed: ScaleFeed;
  report: (r: FeedReport) => void;
}) {
  const { open, setOpen, ref } = usePopover();
  const [tab, setTab] = useState<Category | "all">("all");
  const navigate = useNavigate();
  const pager = usePager(tab, 50);

  const all = active(feed.all);
  const cats = useMemo(() => [...new Set(feed.all.map((n) => n.category))], [feed.all]);
  const inTab = (n: ScaleItem) => tab === "all" || n.category === tab;
  const filtered = all.filter(inTab);
  const visible = filtered.slice(0, pager.limit);
  const unreadIn = (c: Category | "all") =>
    all.filter((n) => !n.readAt && (c === "all" || n.category === c)).length;
  const tabUnread = unreadIn(tab);

  useEffect(() => {
    if (open) report({ loaded: visible.length, of: filtered.length, pages: pager.pages, note: `Tab: ${tab === "all" ? "All" : CATEGORY_LABEL[tab]}` });
  });

  return (
    <div ref={ref} className="relative">
      <BellButton onClick={() => setOpen(!open)}>
        <Badge count={unreadIn("all")} cap={99} />
      </BellButton>
      {open && (
        <div className={cn(POPOVER, "w-[440px]")}>
          <div className="border-b px-4 pt-3">
            <h2 className="text-base font-semibold">Notifications</h2>
            <div className="-mb-px mt-2 flex gap-3 overflow-x-auto text-xs">
              {(["all", ...cats] as const).map((c) => {
                const u = unreadIn(c);
                return (
                  <button
                    key={c}
                    onClick={() => setTab(c)}
                    className={cn(
                      "flex shrink-0 items-center gap-1 border-b-2 pb-2",
                      tab === c ? "border-blue-600 font-semibold" : "border-transparent text-zinc-500"
                    )}
                  >
                    {c === "all" ? "All" : CATEGORY_LABEL[c]}
                    {u > 0 && (
                      <span className="rounded-full bg-zinc-200 px-1.5 text-[10px] font-semibold dark:bg-zinc-700">
                        {u > 99 ? "99+" : u}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
          <div
            className="flex-1 overflow-y-auto"
            onScroll={(e) => {
              const el = e.currentTarget;
              if (visible.length < filtered.length && el.scrollHeight - el.scrollTop - el.clientHeight < 70)
                pager.loadMore();
            }}
          >
            {!feed.ready ? (
              <Spinner />
            ) : visible.length === 0 ? (
              <Empty />
            ) : (
              visible.map((n) => (
                <Row
                  key={n.id}
                  n={n}
                  onOpen={() => {
                    feed.markRead([n.id]);
                    setOpen(false);
                    navigate(n.href);
                  }}
                  onArchive={() => feed.archive([n.id])}
                />
              ))
            )}
            {pager.loading && <Spinner />}
          </div>
          <div className="flex items-center justify-between border-t px-4 py-2 text-xs">
            <button
              onClick={() => feed.markReadWhere(inTab)}
              disabled={tabUnread === 0}
              className="flex items-center gap-1 font-medium text-blue-600 disabled:text-zinc-400"
            >
              <CheckCheck className="size-3.5" />
              Mark {tab === "all" ? "all" : CATEGORY_LABEL[tab]} as read
            </button>
            <button
              onClick={() => {
                if (confirm(`Archive all ${fmt(filtered.length)} in ${tab === "all" ? "every category" : CATEGORY_LABEL[tab]}?`))
                  feed.archiveWhere(inTab);
              }}
              disabled={filtered.length === 0}
              className="flex items-center gap-1 text-zinc-500 hover:text-red-600 disabled:text-zinc-300"
            >
              <Archive className="size-3.5" /> Archive {tab === "all" ? "all" : "tab"}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

// ─── Tag + state panel ──────────────────────────────────────────────────────

type Tag = "prebuilt" | "custom" | "server" | "app";
const TAG_STYLE: Record<Tag, string> = {
  prebuilt: "bg-emerald-100 text-emerald-800 dark:bg-emerald-900/50 dark:text-emerald-300",
  custom: "bg-amber-100 text-amber-800 dark:bg-amber-900/50 dark:text-amber-300",
  server: "bg-sky-100 text-sky-800 dark:bg-sky-900/50 dark:text-sky-300",
  app: "bg-violet-100 text-violet-800 dark:bg-violet-900/50 dark:text-violet-300",
};
const TAG_LABEL: Record<Tag, string> = {
  prebuilt: "Knock prebuilt",
  custom: "Custom",
  server: "Server job",
  app: "Cadence app",
};

export const VARIANT_TAGS: Record<string, [string, Tag, string?][]> = {
  A: [
    ["Infinite scroll, 50 per page", "prebuilt"],
    ['Badge "9+", unseen count, clears on open', "prebuilt", "badgeCountType picks unseen / unread"],
    ["All / Unread / Read", "prebuilt", "Check the page-2 filter bug"],
    ["Mark all as read (incl. unloaded)", "prebuilt"],
    ["Archive one item", "prebuilt"],
  ],
  B: [
    ["Popover capped at 20 + See all", "custom", "useNotifications + own list"],
    ['Badge "99+" of unread', "custom", "Custom badge reading metadata.unread_count"],
    ["See all page with Load more", "custom", "feedClient.fetchNextPage()"],
    ["Multi-select, Mark read / Archive selected", "custom"],
    ["Archive all in scope", "custom", "feedClient.markAllAsArchived()"],
    ["Archived view", "custom", "Second feed with archived: only"],
    ["Category filter chips", "custom", "Swap workflow_categories"],
    ["Mark all scoped as read", "custom", "Client drops the scope: call the API"],
  ],
  C: [
    ["Batched text (“3 new questions”)", "prebuilt", "Batch step + template"],
    ["Avatar stack + Show all (max 10)", "custom", 'renderItem with mode: "rich"'],
    ["Day headers", "custom", "renderItem / custom list"],
    ["Dot-only badge", "custom"],
    ["Load older button", "custom", "fetchNextPage()"],
    ["Auto-archive after 30 days", "server", "Cadence job: bulk archive older_than"],
    ["Mark all as read \u2192 undo (Mark all as unread)", "custom", "Needs the changed ids or a time-scoped bulk 'unread' call: check the Knock API"],
    ["Item opens its exact target", "prebuilt", "onNotificationClick + url in the trigger data"],
    ["Batch opens a filtered list; Show all lines open each item", "custom", "Part of the rich renderItem"],
    ["#comment / ?request anchors on Cadence pages", "app", "Page work in Cadence, not Knock"],
  ],
  D: [
    ["Category tabs with unread counts", "custom", "renderHeader + one feed per tab"],
    ["Infinite scroll inside a tab", "prebuilt"],
    ['Badge "99+" of unread', "custom"],
    ["Mark tab as read", "custom", "Client bulk call ignores categories: unsafe"],
    ["Archive tab", "custom"],
  ],
};

export function ScalePanel({
  variant,
  feed,
  report,
  children,
}: {
  variant: string;
  feed: ScaleFeed;
  report: FeedReport | null;
  children?: React.ReactNode;
}) {
  const [collapsed, setCollapsed] = useState(false);
  if (process.env.NODE_ENV === "production") return null;
  const all = feed.all;
  const act = active(all);
  const tags = VARIANT_TAGS[variant] ?? [];
  return (
    <div className="fixed right-4 top-4 z-[60] w-80 rounded-lg border-2 border-fuchsia-500 bg-zinc-900 text-xs text-white shadow-2xl">
      <button
        onClick={() => setCollapsed((c) => !c)}
        className="flex w-full items-center justify-between px-3 py-2 font-semibold"
      >
        Prototype state: variant {variant}
        {collapsed ? <ChevronRight className="size-3.5" /> : <ChevronDown className="size-3.5" />}
      </button>
      {!collapsed && (
        <div className="space-y-3 border-t border-white/15 px-3 py-2">
          <div className="grid grid-cols-3 gap-x-2 gap-y-1">
            <Stat label="On server" value={all.length} />
            <Stat label="Unread" value={act.filter((n) => !n.readAt).length} />
            <Stat label="Unseen" value={act.filter((n) => !n.seenAt).length} />
            <Stat label="Archived" value={all.length - act.length} />
            <Stat label="Loaded" value={report?.loaded ?? 0} />
            <Stat label="Pages" value={report?.pages ?? 0} />
          </div>
          {report?.note && <div className="text-fuchsia-300">{report.note}</div>}
          <ul className="space-y-1">
            {tags.map(([what, tag, how]) => (
              <li key={what} className="flex items-start justify-between gap-2">
                <span>
                  {what}
                  {how && <span className="block text-[10px] text-white/50">{how}</span>}
                </span>
                <span className={cn("shrink-0 rounded px-1.5 py-0.5 text-[10px] font-semibold", TAG_STYLE[tag])}>
                  {TAG_LABEL[tag]}
                </span>
              </li>
            ))}
          </ul>
          {children}
        </div>
      )}
    </div>
  );
}

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <div>
      <div className="text-white/50">{label}</div>
      <div className="font-mono text-sm">{fmt(value)}</div>
    </div>
  );
}

