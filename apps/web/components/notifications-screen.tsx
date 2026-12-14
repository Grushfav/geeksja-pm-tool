"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { PageTitle } from "@/components/page-title";
import { Button } from "@/components/ui/button";
import { ApiError, api } from "@/lib/api";
import {
  base64UrlToBytes,
  formatAgo,
  notificationHref,
  notificationsChanged,
  preferenceCategories,
  type HubNotification,
  type NotificationPreferences,
  type PreferenceKey,
} from "@/lib/notifications";

const allOn: NotificationPreferences = {
  featuresInApp: true,
  featuresPush: true,
  updatesInApp: true,
  updatesPush: true,
  commentsInApp: true,
  commentsPush: true,
  ticketsInApp: true,
  ticketsPush: true,
  releasesInApp: true,
  releasesPush: true,
  featuresEmail: true,
  updatesEmail: true,
  commentsEmail: true,
  ticketsEmail: true,
  releasesEmail: true,
};

const kinds = [
  ["", "Every type"],
  ["features", "Features"],
  ["updates", "Updates"],
  ["comments", "Comments"],
  ["tickets", "Tickets"],
  ["releases", "Releases"],
] as const;

type PushConfig = { enabled: boolean; publicKey?: string };

export function NotificationsScreen() {
  const [filter, setFilter] = useState<"all" | "unread" | "mentions">("all");
  const [projectId, setProjectId] = useState("");
  const [kind, setKind] = useState("");
  const [items, setItems] = useState<HubNotification[] | null>(null);
  const [unreadCount, setUnreadCount] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [preferences, setPreferences] = useState<NotificationPreferences>(allOn);
  const [push, setPush] = useState<PushConfig>({ enabled: false });
  const [subscribed, setSubscribed] = useState(false);
  const [pushError, setPushError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => {
    let stopped = false;
    api<{ notifications: HubNotification[]; unreadCount: number }>(
      "/api/notifications?limit=100",
    )
      .then((body) => {
        if (stopped) return;
        setItems(body.notifications);
        setUnreadCount(body.unreadCount);
        setError(null);
      })
      .catch((caught: unknown) => {
        if (stopped) return;
        if (caught instanceof ApiError && caught.status === 401) {
          window.location.href = "/login?next=/notifications";
          return;
        }
        setError(caught instanceof Error ? caught.message : "Could not load notifications.");
        setItems([]);
      });
    return () => {
      stopped = true;
    };
  }, []);

  useEffect(() => {
    let stopped = false;
    api<{ preferences: NotificationPreferences }>("/api/notification-preferences")
      .then((body) => {
        if (!stopped) setPreferences(body.preferences);
      })
      .catch(() => undefined);
    api<PushConfig>("/api/push")
      .then(async (body) => {
        if (stopped) return;
        setPush(body);
        if (!body.enabled || !("serviceWorker" in navigator) || !("PushManager" in window)) return;
        const registration = await navigator.serviceWorker.ready;
        const existing = await registration.pushManager.getSubscription();
        if (!stopped) setSubscribed(Boolean(existing));
      })
      .catch(() => undefined);
    return () => {
      stopped = true;
    };
  }, []);

  async function markOne(item: HubNotification) {
    if (!item.readAt) {
      await api(`/api/notifications/${item.id}/read`, { method: "POST" }).catch(() => undefined);
      setUnreadCount((current) => Math.max(0, current - 1));
      notificationsChanged();
    }
  }

  async function markAll() {
    await api("/api/notifications/read-all", { method: "POST" });
    setUnreadCount(0);
    setItems((current) =>
      filter === "unread" ? [] : (current?.map((item) => ({ ...item, readAt: item.readAt ?? new Date().toISOString() })) ?? []),
    );
    notificationsChanged();
  }

  async function toggle(key: PreferenceKey, value: boolean) {
    const previous = preferences;
    setPreferences({ ...preferences, [key]: value });
    setBusy(key);
    try {
      const body = await api<{ preferences: NotificationPreferences }>("/api/notification-preferences", {
        method: "PUT",
        body: JSON.stringify({ [key]: value }),
      });
      setPreferences(body.preferences);
      setError(null);
    } catch (caught) {
      setPreferences(previous);
      setError(caught instanceof Error ? caught.message : "Could not save that preference.");
    } finally {
      setBusy(null);
    }
  }

  async function enablePush() {
    if (!push.enabled || !push.publicKey) return;
    setPushError(null);
    try {
      const permission = await Notification.requestPermission();
      if (permission !== "granted") {
        setPushError(permission === "denied" ? "Notifications are blocked in this browser." : "Permission was not granted.");
        return;
      }
      const registration = await navigator.serviceWorker.ready;
      const subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: base64UrlToBytes(push.publicKey),
      });
      const json = subscription.toJSON();
      if (!json.endpoint || !json.keys?.p256dh || !json.keys.auth) {
        throw new Error("This browser did not return a push subscription.");
      }
      await api("/api/push/subscriptions", {
        method: "POST",
        body: JSON.stringify({ endpoint: json.endpoint, keys: json.keys }),
      });
      setSubscribed(true);
    } catch (caught) {
      setPushError(caught instanceof Error ? caught.message : "Could not turn on browser notifications.");
    }
  }

  async function disablePush() {
    setPushError(null);
    try {
      const registration = await navigator.serviceWorker.ready;
      const subscription = await registration.pushManager.getSubscription();
      if (subscription) {
        await api("/api/push/subscriptions", {
          method: "DELETE",
          body: JSON.stringify({ endpoint: subscription.endpoint }),
        });
        await subscription.unsubscribe();
      }
      setSubscribed(false);
    } catch (caught) {
      setPushError(caught instanceof Error ? caught.message : "Could not turn off browser notifications.");
    }
  }

  return (
    <div>
      <PageTitle title="Notifications" />
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-[34px] font-extrabold leading-none tracking-tight lg:text-5xl">Notifications</h1>
          <p className="mt-2 max-w-xl text-muted-foreground">What changed on the projects you can see.</p>
        </div>
        <Button type="button" variant="outline" onClick={() => void markAll()} disabled={unreadCount === 0}>
          Mark all as read
        </Button>
      </div>
      <div className="mt-6 flex flex-wrap items-center gap-2">
        {(
          [
            ["all", "All"],
            ["unread", "Unread"],
            ["mentions", "Mentions"],
          ] as const
        ).map(([value, label]) => (
          <Button key={value} type="button" size="sm" variant={filter === value ? "default" : "outline"} aria-pressed={filter === value} onClick={() => setFilter(value)}>
            {label}
          </Button>
        ))}
        <label className="grid gap-1 text-[13px] font-medium text-muted-foreground">
          Project
          <select className="h-11 rounded-2xl border border-input bg-card px-3 text-base text-foreground" value={projectId} onChange={(event) => setProjectId(event.target.value)}>
            <option value="">Every project</option>
            {projectOptions(items ?? []).map((option) => (
              <option key={option.id} value={option.id}>
                {option.label}
              </option>
            ))}
          </select>
        </label>
        <label className="grid gap-1 text-[13px] font-medium text-muted-foreground">
          Type
          <select className="h-11 rounded-2xl border border-input bg-card px-3 text-base text-foreground" value={kind} onChange={(event) => setKind(event.target.value)}>
            {kinds.map(([value, label]) => (
              <option key={value || "all"} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
      </div>
      {error ? <p className="mt-6 text-sm text-destructive">{error}</p> : null}
      {items === null && !error ? <p className="mt-8 text-sm text-muted-foreground">Loading notifications…</p> : null}
      {items && items.filter((item) => matchesInbox(item, filter, projectId, kind)).length === 0 && !error ? (
        <p className="mt-10 text-muted-foreground">
          {filter === "unread" ? "You're caught up." : filter === "mentions" ? "No mentions." : "Nothing here yet."}
        </p>
      ) : null}
      {(["Today", "Earlier"] as const).map((label) => {
        const rows = (items ?? []).filter((item) => dayGroup(item.createdAt) === label && matchesInbox(item, filter, projectId, kind));
        if (rows.length === 0) return null;
        return (
          <section key={label} className="mt-6" aria-labelledby={`inbox-${label}`}>
            <h2 id={`inbox-${label}`} className="text-[14px] font-bold text-ink-3">
              {label}
            </h2>
            <ul className="mt-2 overflow-hidden rounded-[24px] bg-card">
              {rows.map((item) => (
                <li key={item.id} className="border-t-2 border-background first:border-t-0">
                  <Link
                    href={notificationHref(item.link)}
                    className="flex items-start gap-4 p-4 hover:bg-muted/60 lg:p-5"
                    onClick={() => void markOne(item)}
                  >
                    <span
                      className={`mt-2 size-2.5 shrink-0 rounded-full ${item.readAt ? "bg-transparent" : "bg-primary"}`}
                      aria-hidden="true"
                    >
                      {item.readAt ? null : <span className="sr-only">Unread</span>}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className={`block text-[16px] ${item.readAt ? "font-medium text-muted-foreground" : "font-bold"}`}>
                        {item.title}
                      </span>
                      {item.body ? <span className="mt-0.5 block truncate text-[15px] text-muted-foreground">{item.body}</span> : null}
                      <span className="mt-0.5 block text-[13px] text-ink-3">{formatAgo(item.createdAt)}</span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        );
      })}

      <section id="preferences" className="mt-14 border-t border-border pt-8">
        <h2 className="font-display text-[22px] font-bold leading-tight">Preferences</h2>
        <p className="mt-2 max-w-xl text-sm text-muted-foreground">
          Turn a category off and it stops arriving. In the app, email, and the browser are separate.
        </p>
        {push.enabled ? (
          <div className="mt-4 flex flex-wrap items-center gap-3">
            {subscribed ? (
              <Button type="button" variant="outline" onClick={() => void disablePush()}>
                Turn off this browser
              </Button>
            ) : (
              <Button type="button" onClick={() => void enablePush()}>
                Turn on browser notifications
              </Button>
            )}
            {typeof Notification !== "undefined" && Notification.permission === "denied" ? (
              <p className="text-sm text-muted-foreground">Notifications are blocked in this browser.</p>
            ) : null}
          </div>
        ) : null}
        {pushError ? <p className="mt-3 text-sm text-destructive">{pushError}</p> : null}
        <ul className="mt-6 divide-y divide-border border-y border-border">
          {preferenceCategories.map((category) => (
            <li key={category.id} className="grid gap-3 py-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
              <div>
                <p className="font-medium">{category.label}</p>
                <p className="text-sm text-muted-foreground">{category.hint}</p>
              </div>
              <div className="flex flex-wrap gap-4 text-sm">
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    className="size-4 accent-primary"
                    checked={preferences[category.inApp]}
                    disabled={busy === category.inApp}
                    onChange={(event) => void toggle(category.inApp, event.target.checked)}
                  />
                  In the app
                </label>
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    className="size-4 accent-primary"
                    checked={preferences[category.email]}
                    disabled={busy === category.email}
                    onChange={(event) => void toggle(category.email, event.target.checked)}
                  />
                  Email
                </label>
                {push.enabled ? (
                  <label className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      className="size-4 accent-primary"
                      checked={preferences[category.push]}
                      disabled={busy === category.push}
                      onChange={(event) => void toggle(category.push, event.target.checked)}
                    />
                    Browser
                  </label>
                ) : null}
              </div>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

function projectOptions(items: HubNotification[]) {
  const map = new Map<string, string>();
  for (const item of items) {
    const id = item.link?.match(/^\/projects\/([0-9a-f-]{36})/i)?.[1];
    if (!id || map.has(id)) continue;
    const named = item.body?.match(/ on ([^.]+)\./);
    map.set(id, named?.[1] ?? "Project");
  }
  return [...map.entries()].map(([id, label]) => ({ id, label }));
}

function matchesInbox(item: HubNotification, filter: "all" | "unread" | "mentions", projectId: string, kind: string) {
  if (filter === "unread" && item.readAt) return false;
  if (filter === "mentions" && item.type !== "comment.created" && item.type !== "ticket.message") return false;
  if (projectId && !item.link?.includes(`/projects/${projectId}`)) return false;
  if (kind === "features" && !item.type.startsWith("feature.")) return false;
  if (kind === "updates" && item.type !== "feature.update") return false;
  if (kind === "comments" && item.type !== "comment.created") return false;
  if (kind === "tickets" && !item.type.startsWith("ticket.")) return false;
  if (kind === "releases" && item.type !== "release.published") return false;
  return true;
}

function dayGroup(value: string) {
  const then = new Date(value);
  const today = new Date();
  const start = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  return then >= start ? "Today" : "Earlier";
}
