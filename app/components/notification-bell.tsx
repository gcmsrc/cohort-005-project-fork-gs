import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router";
import { Bell, CheckCheck, ChevronDown, ChevronRight, X } from "lucide-react";
import { cn } from "~/lib/utils";
import { useNotificationFeed } from "~/lib/notifications/use-notification-feed";
import { NotificationFeedClientProvider } from "~/lib/notifications/notification-feed-provider";
import type { FeedSession } from "~/lib/notifications/types";
import { dayLabel, type FeedGroup } from "~/lib/notifications/feed";

// ─── The Notification bell ───
// Sits in the sidebar header. A dot shows when there are unread
// Notifications; clicking opens a popover listing them newest first under day
// headers. Similar Notifications on the same subject on the same day fold
// into one row with an avatar stack and Show all (up to 10 entries, each
// opening its own record). Clicking a row or an entry marks it read, closes
// the popover and opens its record; a folded row marks all of its items read
// and opens the list filtered to its subject.
//
// The feed mounts on the client only (ADR 0013), so the bell appears after
// hydration.

const SHOW_ALL_LIMIT = 10;

export function NotificationBell({ session }: { session: FeedSession }) {
  const [hydrated, setHydrated] = useState(false);
  useEffect(() => setHydrated(true), []);
  if (!hydrated) return null;
  return (
    <NotificationFeedClientProvider session={session}>
      <NotificationFeedPopover />
    </NotificationFeedClientProvider>
  );
}

function NotificationFeedPopover() {
  const feed = useNotificationFeed();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [expanded, setExpanded] = useState<string | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    function onMouseDown(event: MouseEvent) {
      if (
        event.target instanceof Node &&
        !containerRef.current?.contains(event.target)
      ) {
        setOpen(false);
      }
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") setOpen(false);
    }
    document.addEventListener("mousedown", onMouseDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onMouseDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  function go(url: string, ids: string[]) {
    feed.markRead(ids);
    setOpen(false);
    navigate(url);
  }

  const now = new Date();
  const groups = unreadOnly
    ? feed.groups.filter((group) => group.unread)
    : feed.groups;

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        aria-label={feed.hasUnread ? "Notifications (unread)" : "Notifications"}
        aria-expanded={open}
        onClick={() => setOpen((current) => !current)}
        className="relative rounded-md p-2 text-sidebar-foreground/70 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
      >
        <Bell className="size-4" />
        {feed.hasUnread && (
          <span className="absolute right-1 top-1 size-2.5 rounded-full bg-red-600 ring-2 ring-sidebar" />
        )}
      </button>

      {open && (
        <div className="absolute left-0 top-full z-50 mt-2 flex max-h-[600px] w-[420px] flex-col overflow-hidden rounded-lg border bg-popover text-popover-foreground shadow-lg">
          <div className="flex items-center justify-between border-b px-4 py-3">
            <h2 className="text-sm font-semibold">Notifications</h2>
            <label className="flex items-center gap-1.5 text-xs">
              <input
                type="checkbox"
                checked={unreadOnly}
                onChange={(event) => setUnreadOnly(event.target.checked)}
              />
              Unread only
            </label>
          </div>

          <div className="flex-1 overflow-y-auto">
            {groups.length === 0 ? (
              <EmptyFeed unreadOnly={unreadOnly} />
            ) : (
              groups.map((group, index) => {
                const label = dayLabel(group.insertedAt, now);
                const previous = groups[index - 1];
                const showHeader =
                  !previous || dayLabel(previous.insertedAt, now) !== label;
                return (
                  <div key={group.key}>
                    {showHeader && (
                      <div className="sticky top-0 z-10 border-b bg-muted px-4 py-1 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                        {label}
                      </div>
                    )}
                    <FeedRow
                      group={group}
                      expanded={expanded === group.key}
                      onToggleExpanded={() =>
                        setExpanded((current) =>
                          current === group.key ? null : group.key
                        )
                      }
                      onOpen={go}
                      onArchive={() => feed.archive(group.ids)}
                    />
                  </div>
                );
              })
            )}
            {feed.olderCount > 0 && (
              <button
                type="button"
                onClick={feed.loadOlder}
                disabled={feed.loadingOlder}
                className="w-full py-2.5 text-xs font-medium text-blue-600 hover:bg-accent"
              >
                {feed.loadingOlder
                  ? "Loading…"
                  : `Load older (${feed.olderCount} more)`}
              </button>
            )}
          </div>

          <div className="flex items-center border-t px-4 py-2 text-xs">
            <button
              type="button"
              onClick={() => void feed.markAllRead()}
              disabled={!feed.hasUnread}
              className="flex items-center gap-1 font-medium text-blue-600 disabled:text-muted-foreground"
            >
              <CheckCheck className="size-3.5" /> Mark all as read
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function FeedRow({
  group,
  expanded,
  onToggleExpanded,
  onOpen,
  onArchive,
}: {
  group: FeedGroup;
  expanded: boolean;
  onToggleExpanded: () => void;
  onOpen: (url: string, ids: string[]) => void;
  onArchive: () => void;
}) {
  const folded = group.items.length > 1;
  return (
    <div
      role="button"
      tabIndex={0}
      onClick={() => onOpen(group.url, group.ids)}
      onKeyDown={(event) => {
        if (event.target === event.currentTarget && event.key === "Enter") {
          onOpen(group.url, group.ids);
        }
      }}
      className={cn(
        "group relative flex cursor-pointer gap-3 border-b px-4 py-2.5 pl-6 text-sm hover:bg-accent",
        group.unread && "bg-accent/40"
      )}
    >
      {group.unread && (
        <span
          aria-label="Unread"
          className="absolute left-2 top-5 size-2 rounded-full bg-blue-600"
        />
      )}
      <div className="flex shrink-0 -space-x-2 pt-0.5">
        {group.actorNames.slice(0, 3).map((name) => (
          <div
            key={name}
            title={name}
            className="flex size-7 items-center justify-center rounded-full bg-muted text-[10px] font-semibold text-muted-foreground ring-2 ring-popover"
          >
            {initials(name)}
          </div>
        ))}
      </div>
      <div className="min-w-0 flex-1">
        <p>{group.text}</p>
        <div className="mt-0.5 flex items-center gap-2 text-xs text-muted-foreground">
          {formatTime(group.insertedAt)}
          {folded && (
            <button
              type="button"
              onClick={(event) => {
                event.stopPropagation();
                onToggleExpanded();
              }}
              className="flex items-center text-blue-600"
            >
              {expanded ? (
                <ChevronDown className="size-3" />
              ) : (
                <ChevronRight className="size-3" />
              )}
              {expanded ? "Hide" : "Show all"}
            </button>
          )}
        </div>
        {folded && expanded && (
          <ul className="mt-1.5 space-y-1 border-l-2 pl-2 text-xs text-muted-foreground">
            {group.items.slice(0, SHOW_ALL_LIMIT).map((item) => (
              <li key={item.id}>
                <button
                  type="button"
                  onClick={(event) => {
                    event.stopPropagation();
                    onOpen(item.url, [item.id]);
                  }}
                  className={cn(
                    "w-full rounded px-1 text-left hover:bg-muted hover:underline",
                    !item.read && "font-medium text-foreground"
                  )}
                >
                  {item.text}
                </button>
              </li>
            ))}
            {group.items.length > SHOW_ALL_LIMIT && (
              <li className="px-1">
                +{group.items.length - SHOW_ALL_LIMIT} more
              </li>
            )}
          </ul>
        )}
      </div>
      <button
        type="button"
        aria-label="Archive"
        title="Archive"
        onClick={(event) => {
          event.stopPropagation();
          onArchive();
        }}
        className="invisible self-start rounded p-1 text-muted-foreground hover:bg-muted group-hover:visible focus:visible"
      >
        <X className="size-4" />
      </button>
    </div>
  );
}

function EmptyFeed({ unreadOnly }: { unreadOnly: boolean }) {
  return (
    <div className="px-4 py-10 text-center">
      <p className="text-sm font-medium">
        {unreadOnly ? "No unread notifications" : "No notifications yet"}
      </p>
      <p className="mt-1 text-sm text-muted-foreground">
        We'll let you know when someone does something that concerns you.
      </p>
    </div>
  );
}

function initials(name: string) {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("");
}

function formatTime(iso: string) {
  return new Date(iso).toLocaleTimeString("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
  });
}
