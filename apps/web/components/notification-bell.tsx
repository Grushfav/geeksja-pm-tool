"use client";

import Link from "next/link";
import { useEffect, useId, useRef, useState } from "react";
import { ApiError, api } from "@/lib/api";
import {
  formatAgo,
  notificationHref,
  notificationsChanged,
  type HubNotification,
} from "@/lib/notifications";

export function NotificationBell() {
  const [open, setOpen] = useState(false);
  const [count, setCount] = useState(0);
  const [items, setItems] = useState<HubNotification[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const panelId = useId();

  useEffect(() => {
    let stopped = false;
    async function loadCount() {
      try {
        const body = await api<{ unreadCount: number }>("/api/notifications/unread-count");
        if (!stopped) setCount(body.unreadCount);
      } catch (caught) {
        if (stopped) return;
        if (caught instanceof ApiError && caught.status === 401) setCount(0);
      }
    }
    void loadCount();
    const timer = window.setInterval(() => void loadCount(), 30_000);
    function onFocus() {
      void loadCount();
    }
    function onVisible() {
      if (document.visibilityState === "visible") void loadCount();
    }
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("geeksja-notifications", onFocus);
    return () => {
      stopped = true;
      window.clearInterval(timer);
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("geeksja-notifications", onFocus);
    };
  }, []);

  useEffect(() => {
    if (!open) return;
    let stopped = false;
    api<{ notifications: HubNotification[] }>("/api/notifications?limit=8")
      .then((body) => {
        if (!stopped) {
          setItems(body.notifications);
          setError(null);
        }
      })
      .catch(() => {
        if (!stopped) setError("Couldn't load notifications.");
      });
    function onPointer(event: MouseEvent) {
      const target = event.target;
      if (!(target instanceof Node)) return;
      if (panelRef.current?.contains(target) || buttonRef.current?.contains(target)) return;
      setOpen(false);
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") setOpen(false);
    }
    document.addEventListener("mousedown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      stopped = true;
      document.removeEventListener("mousedown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  async function markRead(item: HubNotification) {
    if (item.readAt) return;
    await api(`/api/notifications/${item.id}/read`, { method: "POST" }).catch(() => undefined);
    setItems((current) => current?.map((entry) => (entry.id === item.id ? { ...entry, readAt: new Date().toISOString() } : entry)) ?? null);
    setCount((current) => Math.max(0, current - 1));
    notificationsChanged();
  }

  return (
    <div className="relative">
      <button
        ref={buttonRef}
        type="button"
        className="relative grid size-11 place-items-center rounded-full text-white hover:bg-white/10"
        aria-label={count > 0 ? `${count} unread notifications` : "Notifications"}
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((value) => !value)}
      >
        <BellIcon />
        {count > 0 ? (
          <span className="absolute top-1.5 right-1.5 grid h-4 min-w-4 place-items-center rounded-full bg-coral px-1 text-[11px] font-bold leading-none text-on-fill">
            {count > 9 ? "9+" : count}
          </span>
        ) : null}
      </button>
      {open ? (
        <div
          ref={panelRef}
          id={panelId}
          className="fixed inset-x-3 top-20 z-50 max-h-[70vh] overflow-y-auto rounded-xl border border-border bg-card text-card-foreground shadow-pop sm:absolute sm:inset-x-auto sm:right-0 sm:mt-2 sm:w-80"
        >
          <div className="flex items-center justify-between border-b border-border px-3 py-2">
            <p className="text-sm font-medium">Notifications</p>
            <Link href="/notifications" className="text-xs text-primary" onClick={() => setOpen(false)}>
              See all
            </Link>
          </div>
          {error ? <p className="px-3 py-4 text-sm text-destructive">{error}</p> : null}
          {!error && items === null ? <p className="px-3 py-4 text-sm text-muted-foreground">Loading…</p> : null}
          {!error && items && items.length === 0 ? (
            <p className="px-3 py-4 text-sm text-muted-foreground">You're up to date.</p>
          ) : null}
          <ul>
            {items?.map((item) => (
              <li key={item.id} className="border-b border-border last:border-b-0">
                <Link
                  href={notificationHref(item.link)}
                  className="grid grid-cols-[auto_minmax(0,1fr)] gap-2 px-3 py-3 hover:bg-secondary"
                  onClick={() => {
                    setOpen(false);
                    void markRead(item);
                  }}
                >
                  <span
                    className={`mt-1.5 size-2 rounded-full ${item.readAt ? "bg-transparent" : "bg-primary"}`}
                    aria-hidden="true"
                  />
                  <span className="min-w-0">
                    <span className={`block text-sm ${item.readAt ? "text-foreground" : "font-medium"}`}>{item.title}</span>
                    {item.body ? <span className="mt-0.5 block truncate text-xs text-muted-foreground">{item.body}</span> : null}
                    <span className="mt-1 block text-xs text-muted-foreground">{formatAgo(item.createdAt)}</span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}

function BellIcon() {
  return (
    <svg viewBox="0 0 24 24" className="size-5" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
      <path d="M6 9a6 6 0 1 1 12 0c0 7 3 7 3 7H3s3 0 3-7" strokeLinejoin="round" />
      <path d="M10 19a2 2 0 0 0 4 0" />
    </svg>
  );
}
