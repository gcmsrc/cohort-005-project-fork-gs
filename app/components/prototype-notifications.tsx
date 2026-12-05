// PROTOTYPE — throwaway. Never merge to main.
//
// Question (wayfinder: "Prototype the in-app notification feed"):
//   What should the in-app Notification feed look and feel like inside Cadence?
//
// Three structurally different variants, mounted in the real app layout and
// switchable with `?variant=A|B|C` (or ← / →). `?feed=empty` shows the empty
// state. All data is fake and in memory (seeded per DevUI user on mount,
// resets on reload). Nothing calls Knock.
//
//   A — Knock popover: a bell in the sidebar header opening a popover styled
//       like Knock's prebuilt NotificationFeedPopover (what we'd get for free).
//   B — Side drawer: a "Notifications" sidebar nav item opening a full-height
//       drawer with "Needs action / All / Archived" tabs, grouped by day, with
//       inline action buttons.
//   C — Inbox page: a top bar with a bell that swaps the main area for a
//       two-pane inbox (filterable list + detail pane).
import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router";
import {
  Archive,
  ArchiveRestore,
  ArrowLeft,
  Bell,
  BellOff,
  Check,
  CheckCheck,
  CircleDot,
  CreditCard,
  ExternalLink,
  Inbox,
  MessageSquare,
  Receipt,
  ShieldAlert,
  UsersRound,
  X,
  BookOpen,
} from "lucide-react";
import { cn } from "~/lib/utils";
import { UserRole } from "~/db/schema";

// ─── Fake data ──────────────────────────────────────────────────────────────

export type Category = "refunds" | "questions" | "team" | "sales" | "course" | "account";

export const CATEGORY_LABEL: Record<Category, string> = {
  refunds: "Refunds",
  questions: "Questions",
  team: "Team",
  sales: "Sales",
  course: "Courses",
  account: "Account",
};

export const CATEGORY_ICON: Record<Category, React.ComponentType<{ className?: string }>> = {
  refunds: Receipt,
  questions: MessageSquare,
  team: UsersRound,
  sales: CreditCard,
  course: BookOpen,
  account: ShieldAlert,
};

export interface FakeNotification {
  id: string;
  /** Catalogue number from "Decide which Notifications Cadence sends". */
  catalogue: number;
  category: Category;
  actor: string | null;
  /** Markdown-ish: **bold** segments only. */
  body: string;
  quote?: string;
  href: string;
  cta: string;
  /** Push-worthy: someone is waiting on the recipient to act. */
  needsAction: boolean;
  channels: string;
  insertedAt: number;
  readAt: number | null;
  archivedAt: number | null;
}

export type Template = Omit<
  FakeNotification,
  "id" | "insertedAt" | "readAt" | "archivedAt"
>;

export const T = {
  refundRaised: (buyer: string, course: string, reason: string): Template => ({
    catalogue: 1,
    category: "refunds",
    actor: buyer,
    body: `**${buyer}** asked for a refund on **${course}**`,
    quote: reason,
    href: "/admin/refunds",
    cta: "Review refund",
    needsAction: true,
    channels: "in-app · push",
  }),
  refundApproved: (course: string, amount: string): Template => ({
    catalogue: 2,
    category: "refunds",
    actor: null,
    body: `Your refund for **${course}** was approved. **${amount}** is on its way back to you.`,
    href: "/dashboard",
    cta: "View purchases",
    needsAction: false,
    channels: "in-app · email (can be turned off)",
  }),
  refundDeclined: (course: string, note: string): Template => ({
    catalogue: 3,
    category: "refunds",
    actor: null,
    body: `Your refund request for **${course}** was declined`,
    quote: note,
    href: "/dashboard",
    cta: "View purchases",
    needsAction: false,
    channels: "in-app · email (can be turned off)",
  }),
  questionAsked: (student: string, lesson: string, q: string): Template => ({
    catalogue: 4,
    category: "questions",
    actor: student,
    body: `**${student}** asked a question on **${lesson}**`,
    quote: q,
    href: "/instructor/questions",
    cta: "Answer",
    needsAction: true,
    channels: "in-app · push",
  }),
  questionAnswered: (instructor: string, lesson: string, a: string): Template => ({
    catalogue: 5,
    category: "questions",
    actor: instructor,
    body: `**${instructor}** answered your question on **${lesson}**`,
    quote: a,
    href: "/dashboard",
    cta: "Open thread",
    needsAction: false,
    channels: "in-app",
  }),
  reply: (student: string, lesson: string, r: string): Template => ({
    catalogue: 6,
    category: "questions",
    actor: student,
    body: `**${student}** replied to your comment on **${lesson}**`,
    quote: r,
    href: "/dashboard",
    cta: "Open thread",
    needsAction: false,
    channels: "in-app",
  }),
  seatClaimed: (student: string, course: string): Template => ({
    catalogue: 7,
    category: "team",
    actor: student,
    body: `**${student}** claimed a Seat on **${course}**`,
    href: "/team",
    cta: "View team",
    needsAction: false,
    channels: "in-app",
  }),
  purchase: (student: string, course: string): Template => ({
    catalogue: 8,
    category: "sales",
    actor: student,
    body: `**${student}** bought **${course}**`,
    href: "/instructor",
    cta: "View roster",
    needsAction: false,
    channels: "in-app",
  }),
  teamLicence: (teamAdmin: string, n: number, course: string): Template => ({
    catalogue: 9,
    category: "sales",
    actor: teamAdmin,
    body: `**${teamAdmin}** bought **${n} Seats** on **${course}**`,
    href: "/instructor",
    cta: "View roster",
    needsAction: false,
    channels: "in-app",
  }),
  courseStatus: (verb: string, course: string): Template => ({
    catalogue: 10,
    category: "course",
    actor: "Platform Admin",
    body: `A Platform Admin **${verb}** **${course}**`,
    href: "/instructor",
    cta: "View course",
    needsAction: false,
    channels: "in-app",
  }),
  roleChanged: (role: string): Template => ({
    catalogue: 11,
    category: "account",
    actor: "Platform Admin",
    body: `Your role was changed to **${role}**`,
    href: "/settings",
    cta: "Open settings",
    needsAction: false,
    channels: "in-app · email (always sent)",
  }),
  profileEdited: (field: string): Template => ({
    catalogue: 12,
    category: "account",
    actor: "Platform Admin",
    body: `Your **${field}** was changed by a Platform Admin`,
    href: "/settings",
    cta: "Open settings",
    needsAction: false,
    channels: "in-app · email (always sent)",
  }),
};

export const MIN = 60_000;
export const HOUR = 60 * MIN;
export const DAY = 24 * HOUR;

/** [template, age in ms, read?] */
type Seed = [Template, number, boolean];

function seedsFor(role: UserRole, isTeamAdmin: boolean): Seed[] {
  const seeds: Seed[] = [];
  if (role === UserRole.Admin) {
    seeds.push(
      [T.refundRaised("Priya Shah", "TypeScript Generics Deep Dive", "The course is more advanced than the description made it sound."), 4 * MIN, false],
      [T.refundRaised("Tom Becker", "React Server Components", "Bought it twice by accident."), 2 * HOUR, false],
      [T.refundRaised("Lena Novak", "Intro to Rust", "Didn't have time to start it."), 26 * HOUR, true],
      [T.refundRaised("Marco Rossi", "Advanced Node Patterns", "Videos won't play on my work laptop."), 4 * DAY, true],
    );
  }
  if (role === UserRole.Instructor) {
    seeds.push(
      [T.questionAsked("Olivia Martinez", "Conditional Types", "Why does `infer` only work inside the extends clause?"), 12 * MIN, false],
      [T.purchase("Sam Okafor", "TypeScript Generics Deep Dive"), 50 * MIN, false],
      [T.teamLicence("Hannah Lee", 12, "TypeScript Generics Deep Dive"), 5 * HOUR, false],
      [T.questionAsked("Jamal Wright", "Mapped Types", "Is there a way to make the keys optional only for some properties?"), 22 * HOUR, true],
      [T.courseStatus("published", "Advanced Type Patterns"), 3 * DAY, true],
      [T.purchase("Ana Silva", "Advanced Type Patterns"), 6 * DAY, true],
    );
  }
  if (role === UserRole.Student) {
    seeds.push(
      [T.questionAnswered("Matt Pocock", "Conditional Types", "Because `infer` declares a type variable that only exists in the true branch of the conditional."), 35 * MIN, false],
      [T.reply("Jamal Wright", "Mapped Types", "Same question here — the `-?` modifier solved it for me."), 3 * HOUR, false],
      [T.refundApproved("React Server Components", "$49.00"), 28 * HOUR, true],
      [T.refundDeclined("Intro to Rust", "The refund window closed 9 days ago."), 5 * DAY, true],
      [T.profileEdited("email"), 8 * DAY, true],
    );
  }
  if (isTeamAdmin) {
    seeds.push(
      [T.seatClaimed("Chris Doyle", "TypeScript Generics Deep Dive"), 20 * MIN, false],
      [T.seatClaimed("Mia Fischer", "TypeScript Generics Deep Dive"), 7 * HOUR, true],
      [T.seatClaimed("Yuki Tanaka", "React Server Components"), 2 * DAY, true],
    );
  }
  return seeds.sort((a, b) => a[1] - b[1]);
}

let idCounter = 0;
function materialise(t: Template, age: number, read: boolean): FakeNotification {
  const now = Date.now();
  return {
    ...t,
    id: `n${++idCounter}`,
    insertedAt: now - age,
    readAt: read ? now - age + MIN : null,
    archivedAt: null,
  };
}

function randomNewFor(role: UserRole, isTeamAdmin: boolean): Template {
  const pool: Template[] = [];
  if (role === UserRole.Admin)
    pool.push(T.refundRaised("Noah Kim", "Intro to Rust", "I meant to buy the team version."));
  if (role === UserRole.Instructor)
    pool.push(
      T.questionAsked("Eva Brown", "Template Literal Types", "Can these be recursive?"),
      T.purchase("Leo Garcia", "TypeScript Generics Deep Dive")
    );
  if (role === UserRole.Student)
    pool.push(
      T.questionAnswered("Matt Pocock", "Template Literal Types", "Yes — up to the recursion limit of about 1000."),
      T.roleChanged("Instructor")
    );
  if (isTeamAdmin) pool.push(T.seatClaimed("Ivy Clarke", "React Server Components"));
  return pool[Math.floor(Math.random() * pool.length)] ?? T.roleChanged("Student");
}

// ─── In-memory feed store ───────────────────────────────────────────────────

export interface FakeFeed {
  ready: boolean;
  items: FakeNotification[];
  unreadCount: number;
  markRead: (id: string) => void;
  markUnread: (id: string) => void;
  archive: (id: string) => void;
  unarchive: (id: string) => void;
  markAllRead: () => void;
  simulateNew: () => void;
}

export function useFakeFeed(
  user: { id: number; role: UserRole } | null,
  isTeamAdmin: boolean,
  empty: boolean
): FakeFeed {
  // Seeded on the client only (Knock's feed would be client-only too).
  const [items, setItems] = useState<FakeNotification[] | null>(null);

  useEffect(() => {
    if (!user || empty) {
      setItems([]);
      return;
    }
    setItems(
      seedsFor(user.role, isTeamAdmin).map(([t, age, read]) =>
        materialise(t, age, read)
      )
    );
  }, [user?.id, user?.role, isTeamAdmin, empty]);

  const list = items ?? [];
  const patch = (id: string, p: Partial<FakeNotification>) =>
    setItems((xs) => (xs ?? []).map((x) => (x.id === id ? { ...x, ...p } : x)));

  return {
    ready: items !== null,
    items: list,
    unreadCount: list.filter((x) => !x.readAt && !x.archivedAt).length,
    markRead: (id) => patch(id, { readAt: Date.now() }),
    markUnread: (id) => patch(id, { readAt: null }),
    archive: (id) => patch(id, { archivedAt: Date.now(), readAt: Date.now() }),
    unarchive: (id) => patch(id, { archivedAt: null }),
    markAllRead: () =>
      setItems((xs) =>
        (xs ?? []).map((x) => (x.readAt ? x : { ...x, readAt: Date.now() }))
      ),
    simulateNew: () => {
      if (!user) return;
      setItems((xs) => [
        materialise(randomNewFor(user.role, isTeamAdmin), 0, false),
        ...(xs ?? []),
      ]);
    },
  };
}

// ─── Small shared bits ──────────────────────────────────────────────────────

export function Body({ text, className }: { text: string; className?: string }) {
  const parts = text.split(/\*\*(.+?)\*\*/g);
  return (
    <span className={className}>
      {parts.map((p, i) =>
        i % 2 === 1 ? (
          <strong key={i} className="font-semibold">
            {p}
          </strong>
        ) : (
          <span key={i}>{p}</span>
        )
      )}
    </span>
  );
}

function ago(ts: number) {
  const d = Date.now() - ts;
  if (d < MIN) return "just now";
  if (d < HOUR) return `${Math.floor(d / MIN)}m ago`;
  if (d < DAY) return `${Math.floor(d / HOUR)}h ago`;
  if (d < 2 * DAY) return "yesterday";
  return `${Math.floor(d / DAY)}d ago`;
}

export function knockAgo(ts: number) {
  const d = Date.now() - ts;
  if (d < MIN) return "less than a minute ago";
  if (d < HOUR) return `${Math.floor(d / MIN)} minutes ago`;
  if (d < DAY) return `about ${Math.floor(d / HOUR)} hours ago`;
  return `${Math.floor(d / DAY)} days ago`;
}

export function initials(name: string | null) {
  if (!name) return "C";
  return name
    .split(" ")
    .map((w) => w[0])
    .slice(0, 2)
    .join("");
}

export function useClickOutside(
  ref: React.RefObject<HTMLElement | null>,
  open: boolean,
  onClose: () => void
) {
  useEffect(() => {
    if (!open) return;
    function onDown(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose();
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
    }
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);
}

// ─── Variant A: Knock-style popover ─────────────────────────────────────────

export function VariantA_KnockPopover({ feed }: { feed: FakeFeed }) {
  const [open, setOpen] = useState(false);
  const [filter, setFilter] = useState<"all" | "unread" | "read">("all");
  const ref = useRef<HTMLDivElement>(null);
  const navigate = useNavigate();
  useClickOutside(ref, open, () => setOpen(false));

  const visible = feed.items.filter(
    (n) =>
      !n.archivedAt &&
      (filter === "all" ||
        (filter === "unread" && !n.readAt) ||
        (filter === "read" && n.readAt))
  );

  return (
    <div ref={ref} className="relative">
      <button
        onClick={() => setOpen((o) => !o)}
        className="relative rounded-md p-1.5 text-sidebar-foreground/70 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
        title="Notifications"
      >
        <Bell className="size-5" />
        {feed.unreadCount > 0 && (
          <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-red-600 px-1 text-[10px] font-bold leading-none text-white">
            {feed.unreadCount > 9 ? "9+" : feed.unreadCount}
          </span>
        )}
      </button>

      {open && (
        <div className="absolute left-0 top-full z-50 mt-2 flex max-h-[560px] w-[400px] flex-col overflow-hidden rounded-lg border bg-white text-zinc-900 shadow-xl dark:bg-zinc-900 dark:text-zinc-100">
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

          <div className="flex-1 overflow-y-auto">
            {!feed.ready ? (
              <div className="p-6 text-center text-sm text-zinc-500">Loading…</div>
            ) : visible.length === 0 ? (
              <div className="flex flex-col items-center px-6 py-14 text-center">
                <h3 className="text-sm font-semibold">No notifications yet</h3>
                <p className="mt-1 text-sm text-zinc-500">
                  We'll let you know when we've got something new for you.
                </p>
              </div>
            ) : (
              visible.map((n) => (
                <div
                  key={n.id}
                  onClick={() => {
                    feed.markRead(n.id);
                    setOpen(false);
                    navigate(n.href);
                  }}
                  className="group relative flex cursor-pointer gap-3 border-b px-4 py-3 hover:bg-zinc-50 dark:hover:bg-zinc-800"
                >
                  <span
                    className={cn(
                      "absolute left-1.5 top-5 size-2 rounded-full",
                      n.readAt ? "bg-transparent" : "bg-blue-600"
                    )}
                  />
                  <div className="flex size-8 shrink-0 items-center justify-center rounded-full bg-zinc-200 text-xs font-semibold text-zinc-700 dark:bg-zinc-700 dark:text-zinc-200">
                    {initials(n.actor)}
                  </div>
                  <div className="min-w-0 flex-1 text-sm">
                    <Body text={n.body} />
                    {n.quote && (
                      <p className="mt-0.5 line-clamp-2 text-zinc-500">
                        "{n.quote}"
                      </p>
                    )}
                    <div className="mt-1 text-xs text-zinc-500">
                      {knockAgo(n.insertedAt)}
                    </div>
                  </div>
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      feed.archive(n.id);
                    }}
                    title="Archive this notification"
                    className="invisible self-start rounded p-1 text-zinc-400 hover:bg-zinc-200 hover:text-zinc-700 group-hover:visible dark:hover:bg-zinc-700"
                  >
                    <X className="size-4" />
                  </button>
                </div>
              ))
            )}
          </div>

          <div className="flex items-center justify-between border-t px-4 py-2 text-xs">
            <button
              onClick={feed.markAllRead}
              disabled={feed.unreadCount === 0}
              className="flex items-center gap-1 font-medium text-blue-600 disabled:text-zinc-400"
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

// ─── Variant B: Side drawer with tabs and inline actions ────────────────────

export function VariantB_NavItem({
  feed,
  onOpen,
}: {
  feed: FakeFeed;
  onOpen: () => void;
}) {
  return (
    <button
      onClick={onOpen}
      className="flex w-full items-center gap-3 rounded-md px-3 py-2 text-sm font-medium text-sidebar-foreground/70 transition-colors hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
    >
      <Bell className="size-4" />
      Notifications
      {feed.unreadCount > 0 && (
        <span className="ml-auto rounded-full bg-primary px-2 py-0.5 text-xs font-semibold text-primary-foreground">
          {feed.unreadCount}
        </span>
      )}
    </button>
  );
}

function dayGroup(ts: number) {
  const d = Date.now() - ts;
  const startOfToday = new Date();
  startOfToday.setHours(0, 0, 0, 0);
  if (ts >= startOfToday.getTime()) return "Today";
  if (ts >= startOfToday.getTime() - DAY) return "Yesterday";
  if (d < 7 * DAY) return "This week";
  return "Earlier";
}

export function VariantB_Drawer({
  feed,
  open,
  onClose,
}: {
  feed: FakeFeed;
  open: boolean;
  onClose: () => void;
}) {
  const [tab, setTab] = useState<"action" | "all" | "archived">("all");
  const navigate = useNavigate();
  const ref = useRef<HTMLDivElement>(null);
  useClickOutside(ref, open, onClose);

  if (!open) return null;

  const actionCount = feed.items.filter(
    (n) => n.needsAction && !n.archivedAt && !n.readAt
  ).length;
  const visible = feed.items.filter((n) =>
    tab === "archived"
      ? n.archivedAt
      : !n.archivedAt && (tab === "all" || (n.needsAction && !n.readAt))
  );
  const groups: [string, FakeNotification[]][] = [];
  for (const n of visible) {
    const g = dayGroup(n.insertedAt);
    const last = groups[groups.length - 1];
    if (last && last[0] === g) last[1].push(n);
    else groups.push([g, [n]]);
  }

  return (
    <div className="fixed inset-0 z-40 bg-black/30">
      <div
        ref={ref}
        className="absolute right-0 top-0 flex h-full w-[440px] flex-col border-l bg-background shadow-2xl"
      >
        <div className="flex h-14 items-center justify-between border-b px-5">
          <h2 className="text-lg font-semibold">Notifications</h2>
          <div className="flex items-center gap-1">
            <button
              onClick={feed.markAllRead}
              disabled={feed.unreadCount === 0}
              className="flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-muted-foreground hover:bg-muted disabled:opacity-40"
            >
              <CheckCheck className="size-3.5" /> Mark all read
            </button>
            <button
              onClick={onClose}
              className="rounded-md p-1.5 text-muted-foreground hover:bg-muted"
            >
              <X className="size-4" />
            </button>
          </div>
        </div>

        <div className="flex gap-1 border-b px-3">
          {(
            [
              ["action", `Needs action${actionCount ? ` (${actionCount})` : ""}`],
              ["all", `All${feed.unreadCount ? ` (${feed.unreadCount} unread)` : ""}`],
              ["archived", "Archived"],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              onClick={() => setTab(key)}
              className={cn(
                "border-b-2 px-3 py-2.5 text-sm font-medium",
                tab === key
                  ? "border-primary text-foreground"
                  : "border-transparent text-muted-foreground hover:text-foreground"
              )}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="flex-1 overflow-y-auto">
          {visible.length === 0 ? (
            <div className="flex flex-col items-center px-8 py-20 text-center text-muted-foreground">
              {tab === "archived" ? (
                <Archive className="mb-3 size-10 opacity-40" />
              ) : tab === "action" ? (
                <Check className="mb-3 size-10 opacity-40" />
              ) : (
                <BellOff className="mb-3 size-10 opacity-40" />
              )}
              <p className="font-medium text-foreground">
                {tab === "archived"
                  ? "Nothing archived"
                  : tab === "action"
                    ? "Nothing is waiting on you"
                    : "You're all caught up"}
              </p>
              <p className="mt-1 text-sm">
                {tab === "all" &&
                  "When someone does something that concerns you, it'll show up here."}
              </p>
            </div>
          ) : (
            groups.map(([g, ns]) => (
              <section key={g}>
                <h3 className="sticky top-0 bg-background/95 px-5 pb-1 pt-4 text-xs font-semibold uppercase tracking-wider text-muted-foreground backdrop-blur">
                  {g}
                </h3>
                {ns.map((n) => {
                  const Icon = CATEGORY_ICON[n.category];
                  return (
                    <div
                      key={n.id}
                      className={cn(
                        "mx-3 my-1 rounded-lg border p-3",
                        n.readAt ? "bg-background" : "border-primary/30 bg-primary/5"
                      )}
                    >
                      <div className="flex gap-3">
                        <div
                          className={cn(
                            "flex size-8 shrink-0 items-center justify-center rounded-md",
                            n.needsAction
                              ? "bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300"
                              : "bg-muted text-muted-foreground"
                          )}
                        >
                          <Icon className="size-4" />
                        </div>
                        <div className="min-w-0 flex-1 text-sm">
                          <Body text={n.body} />
                          {n.quote && (
                            <p className="mt-1 border-l-2 pl-2 text-muted-foreground">
                              {n.quote}
                            </p>
                          )}
                          <div className="mt-1 text-xs text-muted-foreground">
                            {ago(n.insertedAt)}
                          </div>
                        </div>
                      </div>
                      <div className="mt-2 flex items-center gap-1 pl-11">
                        <button
                          onClick={() => {
                            feed.markRead(n.id);
                            onClose();
                            navigate(n.href);
                          }}
                          className={cn(
                            "rounded-md px-2.5 py-1 text-xs font-medium",
                            n.needsAction
                              ? "bg-primary text-primary-foreground hover:bg-primary/90"
                              : "border hover:bg-muted"
                          )}
                        >
                          {n.cta}
                        </button>
                        <button
                          onClick={() =>
                            n.readAt ? feed.markUnread(n.id) : feed.markRead(n.id)
                          }
                          className="rounded-md p-1.5 text-muted-foreground hover:bg-muted"
                          title={n.readAt ? "Mark as unread" : "Mark as read"}
                        >
                          {n.readAt ? (
                            <CircleDot className="size-3.5" />
                          ) : (
                            <Check className="size-3.5" />
                          )}
                        </button>
                        <button
                          onClick={() =>
                            n.archivedAt ? feed.unarchive(n.id) : feed.archive(n.id)
                          }
                          className="rounded-md p-1.5 text-muted-foreground hover:bg-muted"
                          title={n.archivedAt ? "Move back to inbox" : "Archive"}
                        >
                          {n.archivedAt ? (
                            <ArchiveRestore className="size-3.5" />
                          ) : (
                            <Archive className="size-3.5" />
                          )}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </section>
            ))
          )}
        </div>
      </div>
    </div>
  );
}

// ─── Variant C: Top bar + full inbox page ───────────────────────────────────

export function VariantC_TopBar({
  feed,
  inboxOpen,
  onToggle,
}: {
  feed: FakeFeed;
  inboxOpen: boolean;
  onToggle: () => void;
}) {
  return (
    <div className="sticky top-0 z-30 flex h-14 items-center justify-end gap-2 border-b bg-background/95 px-6 backdrop-blur">
      <button
        onClick={onToggle}
        className={cn(
          "flex items-center gap-2 rounded-full border px-3 py-1.5 text-sm font-medium transition-colors",
          inboxOpen ? "bg-foreground text-background" : "hover:bg-muted"
        )}
      >
        <Inbox className="size-4" />
        Inbox
        {feed.unreadCount > 0 && (
          <span
            className={cn(
              "rounded-full px-1.5 text-xs font-bold",
              inboxOpen ? "bg-background text-foreground" : "bg-red-600 text-white"
            )}
          >
            {feed.unreadCount}
          </span>
        )}
      </button>
    </div>
  );
}

export function VariantC_InboxPage({
  feed,
  onClose,
}: {
  feed: FakeFeed;
  onClose: () => void;
}) {
  const [category, setCategory] = useState<Category | "all">("all");
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [showArchived, setShowArchived] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const navigate = useNavigate();

  const categories = useMemo(
    () => Array.from(new Set(feed.items.map((n) => n.category))),
    [feed.items]
  );
  const visible = feed.items.filter(
    (n) =>
      (showArchived ? n.archivedAt : !n.archivedAt) &&
      (category === "all" || n.category === category) &&
      (!unreadOnly || !n.readAt)
  );
  const selected =
    feed.items.find((n) => n.id === selectedId) ?? null;

  function select(n: FakeNotification) {
    setSelectedId(n.id);
    if (!n.readAt) feed.markRead(n.id);
  }

  return (
    <div className="flex h-[calc(100vh-3.5rem)]">
      {/* List */}
      <div className="flex w-[420px] shrink-0 flex-col border-r">
        <div className="space-y-3 border-b p-4">
          <div className="flex items-center justify-between">
            <button
              onClick={onClose}
              className="flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
            >
              <ArrowLeft className="size-4" /> Back
            </button>
            <h1 className="text-lg font-semibold">
              {showArchived ? "Archived" : "Inbox"}
            </h1>
            <button
              onClick={feed.markAllRead}
              disabled={feed.unreadCount === 0}
              className="text-xs font-medium text-muted-foreground hover:text-foreground disabled:opacity-40"
            >
              Mark all read
            </button>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {(["all", ...categories] as const).map((c) => (
              <button
                key={c}
                onClick={() => setCategory(c)}
                className={cn(
                  "rounded-full border px-2.5 py-0.5 text-xs font-medium",
                  category === c
                    ? "border-foreground bg-foreground text-background"
                    : "hover:bg-muted"
                )}
              >
                {c === "all" ? "All" : CATEGORY_LABEL[c]}
              </button>
            ))}
          </div>
          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <label className="flex items-center gap-1.5">
              <input
                type="checkbox"
                checked={unreadOnly}
                onChange={(e) => setUnreadOnly(e.target.checked)}
              />
              Unread only
            </label>
            <button
              onClick={() => setShowArchived((s) => !s)}
              className="hover:text-foreground"
            >
              {showArchived ? "← Inbox" : "Archived →"}
            </button>
          </div>
        </div>
        <div className="flex-1 overflow-y-auto">
          {visible.length === 0 ? (
            <div className="px-6 py-16 text-center text-sm text-muted-foreground">
              <Inbox className="mx-auto mb-3 size-10 opacity-40" />
              <p className="font-medium text-foreground">
                {showArchived ? "Nothing archived" : "Inbox zero"}
              </p>
              <p className="mt-1">
                {showArchived
                  ? "Archived notifications land here."
                  : "Nothing needs you right now."}
              </p>
            </div>
          ) : (
            visible.map((n) => {
              const Icon = CATEGORY_ICON[n.category];
              return (
                <button
                  key={n.id}
                  onClick={() => select(n)}
                  className={cn(
                    "flex w-full items-start gap-3 border-b px-4 py-3 text-left text-sm",
                    selectedId === n.id ? "bg-muted" : "hover:bg-muted/50"
                  )}
                >
                  <Icon
                    className={cn(
                      "mt-0.5 size-4 shrink-0",
                      n.readAt ? "text-muted-foreground" : "text-primary"
                    )}
                  />
                  <div className="min-w-0 flex-1">
                    <div
                      className={cn(
                        "truncate",
                        n.readAt ? "text-muted-foreground" : "font-medium"
                      )}
                    >
                      <Body
                        text={n.body.replace(/\*\*/g, "")}
                      />
                    </div>
                    {n.quote && (
                      <div className="truncate text-xs text-muted-foreground">
                        {n.quote}
                      </div>
                    )}
                  </div>
                  <div className="flex shrink-0 flex-col items-end gap-1">
                    <span className="text-xs text-muted-foreground">
                      {ago(n.insertedAt)}
                    </span>
                    {!n.readAt && (
                      <span className="size-2 rounded-full bg-primary" />
                    )}
                  </div>
                </button>
              );
            })
          )}
        </div>
      </div>

      {/* Detail */}
      <div className="flex-1 overflow-y-auto">
        {!selected ? (
          <div className="flex h-full items-center justify-center text-sm text-muted-foreground">
            Select a notification
          </div>
        ) : (
          <div className="mx-auto max-w-xl p-10">
            <div className="mb-4 flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              {(() => {
                const Icon = CATEGORY_ICON[selected.category];
                return <Icon className="size-4" />;
              })()}
              {CATEGORY_LABEL[selected.category]}
              {selected.needsAction && (
                <span className="rounded bg-amber-100 px-1.5 py-0.5 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300">
                  Needs action
                </span>
              )}
            </div>
            <h2 className="text-2xl leading-snug">
              <Body text={selected.body} />
            </h2>
            {selected.quote && (
              <blockquote className="mt-5 rounded-lg border-l-4 bg-muted/50 p-4 italic">
                {selected.quote}
              </blockquote>
            )}
            <p className="mt-4 text-sm text-muted-foreground">
              {new Date(selected.insertedAt).toLocaleString()} ·{" "}
              {ago(selected.insertedAt)}
            </p>
            <div className="mt-8 flex gap-2">
              <button
                onClick={() => {
                  onClose();
                  navigate(selected.href);
                }}
                className="flex items-center gap-2 rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90"
              >
                {selected.cta} <ExternalLink className="size-3.5" />
              </button>
              <button
                onClick={() => feed.markUnread(selected.id)}
                className="rounded-md border px-3 py-2 text-sm hover:bg-muted"
              >
                Mark unread
              </button>
              <button
                onClick={() => {
                  if (selected.archivedAt) feed.unarchive(selected.id);
                  else {
                    feed.archive(selected.id);
                    setSelectedId(null);
                  }
                }}
                className="rounded-md border px-3 py-2 text-sm hover:bg-muted"
              >
                {selected.archivedAt ? "Unarchive" : "Archive"}
              </button>
            </div>
            <p className="mt-10 border-t pt-4 text-xs text-muted-foreground">
              Prototype note — catalogue #{selected.catalogue}, channels:{" "}
              {selected.channels}
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
