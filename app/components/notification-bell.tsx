import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router";
import { Bell } from "lucide-react";
import { cn } from "~/lib/utils";
import { useNotificationFeed } from "~/lib/notifications/use-notification-feed";
import type { FeedItem } from "~/lib/notifications/types";

// ─── The Notification bell ───
// Sits in the sidebar header. A dot shows when there are unread
// Notifications; clicking opens a popover listing them newest first. Clicking
// an item marks it read, closes the popover and opens its record.
//
// The feed mounts on the client only (ADR 0013), so the bell appears after
// hydration.

export function NotificationBell() {
  const [hydrated, setHydrated] = useState(false);
  useEffect(() => setHydrated(true), []);
  if (!hydrated) return null;
  return <NotificationFeedPopover />;
}

function NotificationFeedPopover() {
  const feed = useNotificationFeed();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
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

  function openItem(item: FeedItem) {
    feed.markRead([item.id]);
    setOpen(false);
    navigate(item.url);
  }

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
          <div className="border-b px-4 py-3 text-sm font-semibold">
            Notifications
          </div>
          {feed.items.length === 0 ? (
            <div className="px-4 py-10 text-center">
              <p className="text-sm font-medium">No notifications yet</p>
              <p className="mt-1 text-sm text-muted-foreground">
                We'll let you know when someone does something that concerns
                you.
              </p>
            </div>
          ) : (
            <ul className="overflow-y-auto">
              {feed.items.map((item) => (
                <li key={item.id}>
                  <button
                    type="button"
                    onClick={() => openItem(item)}
                    className={cn(
                      "relative w-full border-b px-4 py-3 pl-7 text-left text-sm hover:bg-accent",
                      !item.read && "bg-accent/40"
                    )}
                  >
                    {!item.read && (
                      <span
                        aria-label="Unread"
                        className="absolute left-2.5 top-4.5 size-2 rounded-full bg-blue-600"
                      />
                    )}
                    <span className="block">{item.text}</span>
                    <span className="mt-1 block text-xs text-muted-foreground">
                      {formatWhen(item.insertedAt)}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}

function formatWhen(iso: string) {
  return new Date(iso).toLocaleString("en-GB", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}
