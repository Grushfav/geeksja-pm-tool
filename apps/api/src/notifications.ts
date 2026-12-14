import { notificationPreferences, notifications, pushSubscriptions } from "@geeksja/db";
import { and, count, desc, eq, inArray, isNull, like, or, type SQL } from "drizzle-orm";
import type { Hono, MiddlewareHandler } from "hono";
import { z } from "zod";
import { readJson, UUID_RE, type SessionVariables } from "./access";
import type { Database } from "./db";
import { base64UrlToBytes, type VapidKeys } from "./web-push";

type Authed = { Variables: SessionVariables };

const preferenceFields = [
  "featuresInApp",
  "featuresPush",
  "updatesInApp",
  "updatesPush",
  "commentsInApp",
  "commentsPush",
  "ticketsInApp",
  "ticketsPush",
  "releasesInApp",
  "releasesPush",
  "featuresEmail",
  "updatesEmail",
  "commentsEmail",
  "ticketsEmail",
  "releasesEmail",
] as const;

const preferenceSchema = z
  .object({
    featuresInApp: z.boolean().optional(),
    featuresPush: z.boolean().optional(),
    updatesInApp: z.boolean().optional(),
    updatesPush: z.boolean().optional(),
    commentsInApp: z.boolean().optional(),
    commentsPush: z.boolean().optional(),
    ticketsInApp: z.boolean().optional(),
    ticketsPush: z.boolean().optional(),
    releasesInApp: z.boolean().optional(),
    releasesPush: z.boolean().optional(),
    featuresEmail: z.boolean().optional(),
    updatesEmail: z.boolean().optional(),
    commentsEmail: z.boolean().optional(),
    ticketsEmail: z.boolean().optional(),
    releasesEmail: z.boolean().optional(),
  })
  .refine((value) => preferenceFields.some((field) => value[field] !== undefined), {
    message: "Provide a preference to update.",
  });

const subscriptionSchema = z.object({
  endpoint: z.string().trim().min(1).max(2000),
  keys: z.object({
    p256dh: z.string().trim().min(1).max(200),
    auth: z.string().trim().min(1).max(200),
  }),
});

const unsubscribeSchema = z.object({
  endpoint: z.string().trim().min(1).max(2000),
});

const defaults = {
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

export function registerNotifications(
  app: Hono<Authed>,
  db: Database,
  guard: MiddlewareHandler<Authed>,
  vapid: VapidKeys | null,
) {
  app.use("/api/notifications", guard);
  app.use("/api/notifications/*", guard);
  app.use("/api/notification-preferences", guard);
  app.use("/api/push", guard);
  app.use("/api/push/*", guard);

  app.get("/api/notifications/unread-count", async (c) => {
    return c.json({ unreadCount: await unreadCount(db, c.get("userId")) });
  });

  app.get("/api/notifications", async (c) => {
    const limit = listLimit(c.req.query("limit"));
    const unread = c.req.query("unread") === "1" || c.req.query("unread") === "true";
    const mention = c.req.query("mention") === "1" || c.req.query("mention") === "true";
    const userId = c.get("userId");
    const where = inboxWhere(userId, {
      unread,
      mention,
      projectId: c.req.query("project"),
      category: c.req.query("type"),
    });
    const rows = await db
      .select()
      .from(notifications)
      .where(where)
      .orderBy(desc(notifications.createdAt), desc(notifications.id))
      .limit(limit);
    return c.json({
      notifications: rows.map(serializeNotification),
      unreadCount: await unreadCount(db, userId),
    });
  });

  app.post("/api/notifications/read-all", async (c) => {
    const userId = c.get("userId");
    await db
      .update(notifications)
      .set({ readAt: new Date() })
      .where(and(eq(notifications.userId, userId), isNull(notifications.readAt)));
    return c.json({ unreadCount: 0 });
  });

  app.post("/api/notifications/:id/read", async (c) => {
    const id = c.req.param("id");
    if (!UUID_RE.test(id)) return c.json({ error: "Notification not found." }, 404);
    const rows = await db
      .select()
      .from(notifications)
      .where(and(eq(notifications.id, id), eq(notifications.userId, c.get("userId"))))
      .limit(1);
    const row = rows[0];
    if (!row) return c.json({ error: "Notification not found." }, 404);
    if (!row.readAt) {
      const [updated] = await db
        .update(notifications)
        .set({ readAt: new Date() })
        .where(eq(notifications.id, row.id))
        .returning();
      return c.json({ notification: serializeNotification(updated ?? row) });
    }
    return c.json({ notification: serializeNotification(row) });
  });

  app.get("/api/notification-preferences", async (c) => {
    return c.json({ preferences: await loadPreferences(db, c.get("userId")) });
  });

  app.put("/api/notification-preferences", async (c) => {
    const body = await readJson(c.req.raw);
    if (body instanceof Response) return body;
    const parsed = preferenceSchema.safeParse(body);
    if (!parsed.success) return c.json({ error: parsed.error.issues[0]?.message ?? "Invalid preferences." }, 400);
    const patch: Partial<typeof defaults> = {};
    for (const field of preferenceFields) {
      if (parsed.data[field] !== undefined) patch[field] = parsed.data[field];
    }
    await db
      .insert(notificationPreferences)
      .values({ userId: c.get("userId"), ...patch, updatedAt: new Date() })
      .onConflictDoUpdate({
        target: notificationPreferences.userId,
        set: { ...patch, updatedAt: new Date() },
      });
    return c.json({ preferences: await loadPreferences(db, c.get("userId")) });
  });

  app.get("/api/push", (c) => {
    if (!vapid) return c.json({ enabled: false });
    return c.json({ enabled: true, publicKey: vapid.publicKey });
  });

  app.post("/api/push/subscriptions", async (c) => {
    const body = await readJson(c.req.raw);
    if (body instanceof Response) return body;
    const parsed = subscriptionSchema.safeParse(body);
    if (!parsed.success) return c.json({ error: parsed.error.issues[0]?.message ?? "Invalid subscription." }, 400);
    const endpoint = pushEndpoint(parsed.data.endpoint);
    if (!endpoint) return c.json({ error: "That push endpoint is not valid." }, 400);
    if (!subscriptionKeysValid(parsed.data.keys.p256dh, parsed.data.keys.auth)) {
      return c.json({ error: "That push subscription is not valid." }, 400);
    }
    await db
      .insert(pushSubscriptions)
      .values({
        id: crypto.randomUUID(),
        userId: c.get("userId"),
        endpoint,
        p256dh: parsed.data.keys.p256dh,
        auth: parsed.data.keys.auth,
      })
      .onConflictDoUpdate({
        target: pushSubscriptions.endpoint,
        set: {
          userId: c.get("userId"),
          p256dh: parsed.data.keys.p256dh,
          auth: parsed.data.keys.auth,
        },
      });
    return c.json({ ok: true }, 201);
  });

  app.delete("/api/push/subscriptions", async (c) => {
    const body = await readJson(c.req.raw);
    if (body instanceof Response) return body;
    const parsed = unsubscribeSchema.safeParse(body);
    if (!parsed.success) return c.json({ error: parsed.error.issues[0]?.message ?? "Invalid subscription." }, 400);
    const endpoint = pushEndpoint(parsed.data.endpoint);
    if (!endpoint) return c.body(null, 204);
    await db
      .delete(pushSubscriptions)
      .where(and(eq(pushSubscriptions.userId, c.get("userId")), eq(pushSubscriptions.endpoint, endpoint)));
    return c.body(null, 204);
  });
}

function serializeNotification(row: typeof notifications.$inferSelect) {
  return {
    id: row.id,
    type: row.type,
    title: row.title,
    body: row.body,
    link: row.link,
    readAt: row.readAt ? row.readAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
  };
}

async function unreadCount(db: Database, userId: string) {
  const rows = await db
    .select({ value: count() })
    .from(notifications)
    .where(and(eq(notifications.userId, userId), isNull(notifications.readAt)));
  return Number(rows[0]?.value ?? 0);
}

async function loadPreferences(db: Database, userId: string) {
  const rows = await db
    .select()
    .from(notificationPreferences)
    .where(eq(notificationPreferences.userId, userId))
    .limit(1);
  const row = rows[0];
  if (!row) return { ...defaults };
  return {
    featuresInApp: row.featuresInApp,
    featuresPush: row.featuresPush,
    updatesInApp: row.updatesInApp,
    updatesPush: row.updatesPush,
    commentsInApp: row.commentsInApp,
    commentsPush: row.commentsPush,
    ticketsInApp: row.ticketsInApp,
    ticketsPush: row.ticketsPush,
    releasesInApp: row.releasesInApp,
    releasesPush: row.releasesPush,
    featuresEmail: row.featuresEmail,
    updatesEmail: row.updatesEmail,
    commentsEmail: row.commentsEmail,
    ticketsEmail: row.ticketsEmail,
    releasesEmail: row.releasesEmail,
  };
}

const categoryTypes: Record<string, string[]> = {
  features: ["feature.status", "feature.assigned"],
  updates: ["feature.update"],
  comments: ["comment.created"],
  tickets: ["ticket.created", "ticket.assigned", "ticket.status", "ticket.message"],
  releases: ["release.published"],
};

function inboxWhere(
  userId: string,
  filter: { unread: boolean; mention: boolean; projectId: string | undefined; category: string | undefined },
) {
  const parts: SQL[] = [eq(notifications.userId, userId)];
  if (filter.unread) parts.push(isNull(notifications.readAt));
  if (filter.mention) parts.push(inArray(notifications.type, ["comment.created", "ticket.message"]));
  if (filter.projectId && UUID_RE.test(filter.projectId)) {
    parts.push(
      or(like(notifications.link, `/projects/${filter.projectId}/%`), eq(notifications.link, `/projects/${filter.projectId}`))!,
    );
  }
  const types = filter.category ? categoryTypes[filter.category] : undefined;
  if (types) parts.push(inArray(notifications.type, types));
  return and(...parts);
}

function listLimit(value: string | undefined) {
  const parsed = Number(value ?? "40");
  if (!Number.isFinite(parsed)) return 40;
  return Math.min(Math.max(Math.trunc(parsed), 1), 100);
}

function pushEndpoint(value: string) {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  if (url.protocol === "https:") return url.toString();
  if (url.protocol === "http:" && (url.hostname === "localhost" || url.hostname === "127.0.0.1")) return url.toString();
  return null;
}

function subscriptionKeysValid(p256dh: string, auth: string) {
  try {
    const pub = base64UrlToBytes(p256dh);
    const secret = base64UrlToBytes(auth);
    return pub.length === 65 && pub[0] === 4 && secret.length >= 16;
  } catch {
    return false;
  }
}
