import {
  comments,
  featureUpdates,
  features,
  notificationPreferences,
  notifications,
  projectMembers,
  projects,
  pushSubscriptions,
  users,
  type NotificationCategory,
  type UserRole,
} from "@geeksja/db";
import { and, eq, inArray } from "drizzle-orm";
import type { Database } from "./db";
import { normalizeRole } from "./roles";
import { sendWebPush, type PushRequest, type VapidKeys } from "./web-push";

export const notificationTypes = [
  "feature.status",
  "feature.assigned",
  "feature.update",
  "comment.created",
  "ticket.created",
  "ticket.assigned",
  "ticket.status",
  "ticket.message",
  "release.published",
] as const;

export type NotificationType = (typeof notificationTypes)[number];

const featureStatusLabel: Record<string, string> = {
  backlog: "Backlog",
  planned: "Planned",
  development: "Development",
  testing: "Testing",
  ready: "Ready",
  released: "Released",
};

const ticketStatusLabel: Record<string, string> = {
  open: "Open",
  assigned: "Assigned",
  investigating: "Investigating",
  in_progress: "In progress",
  waiting_on_user: "Waiting on user",
  resolved: "Resolved",
  closed: "Closed",
};

type Visibility = "internal" | "shared";

type Draft = {
  userId: string;
  type: NotificationType;
  category: NotificationCategory;
  title: string;
  body: string;
  link: string;
};

type NotifyContext = {
  db: Database;
  vapid: VapidKeys | null;
  sendPush: (request: PushRequest) => Promise<number>;
};

export type FeatureEvent = { actorId: string; featureId: string; status: string };
export type AssignFeatureEvent = { actorId: string; featureId: string; assigneeId: string };
export type UpdateEvent = { actorId: string; featureId: string; excerpt: string };
export type CommentEvent = { actorId: string; featureId: string; updateId?: string | null; excerpt: string };
export type TicketEvent = { actorId: string; projectId: string; ticketId: string; title: string };
export type AssignTicketEvent = TicketEvent & { assigneeId: string };
export type TicketStatusEvent = TicketEvent & { status: string; authorId: string; assigneeId: string | null };
export type TicketMessageEvent = TicketEvent & {
  authorId: string;
  assigneeId: string | null;
  internal: boolean;
  excerpt: string;
};
export type ReleaseEvent = {
  actorId: string;
  projectId: string;
  releaseId: string;
  version: string;
  name: string | null;
};

export type Notifier = {
  featureStatus: (event: FeatureEvent) => Promise<void>;
  featureAssigned: (event: AssignFeatureEvent) => Promise<void>;
  featureUpdate: (event: UpdateEvent) => Promise<void>;
  comment: (event: CommentEvent) => Promise<void>;
  ticketCreated: (event: TicketEvent) => Promise<void>;
  ticketAssigned: (event: AssignTicketEvent) => Promise<void>;
  ticketStatus: (event: TicketStatusEvent) => Promise<void>;
  ticketMessage: (event: TicketMessageEvent) => Promise<void>;
  releasePublished: (event: ReleaseEvent) => Promise<void>;
};

export function clientMayReceive(role: UserRole, visibility: Visibility, internalNote: boolean) {
  if (role !== "client") return true;
  if (visibility !== "shared") return false;
  if (internalNote) return false;
  return true;
}

export function safeMessage(error: unknown) {
  const message = error instanceof Error ? error.message : "notification failed";
  if (message.includes("://") || message.toLowerCase().includes("password") || message.toLowerCase().includes("secret")) {
    return "notification failed";
  }
  return message.slice(0, 300);
}

export async function guardNotify(task: () => Promise<void>) {
  try {
    await task();
  } catch (error) {
    console.error(JSON.stringify({ event: "notification_failed", message: safeMessage(error) }));
  }
}

export function createNotifier(input: {
  db: Database;
  vapid: VapidKeys | null;
  sendPush?: (request: PushRequest) => Promise<number>;
}): Notifier {
  const ctx: NotifyContext = {
    db: input.db,
    vapid: input.vapid,
    sendPush: input.sendPush ?? sendWebPush,
  };
  return {
    featureStatus: (event) => guardNotify(() => notifyFeatureStatus(ctx, event)),
    featureAssigned: (event) => guardNotify(() => notifyFeatureAssigned(ctx, event)),
    featureUpdate: (event) => guardNotify(() => notifyFeatureUpdate(ctx, event)),
    comment: (event) => guardNotify(() => notifyComment(ctx, event)),
    ticketCreated: (event) => guardNotify(() => notifyTicketCreated(ctx, event)),
    ticketAssigned: (event) => guardNotify(() => notifyTicketAssigned(ctx, event)),
    ticketStatus: (event) => guardNotify(() => notifyTicketStatus(ctx, event)),
    ticketMessage: (event) => guardNotify(() => notifyTicketMessage(ctx, event)),
    releasePublished: (event) => guardNotify(() => notifyReleasePublished(ctx, event)),
  };
}

async function notifyFeatureStatus(ctx: NotifyContext, event: FeatureEvent) {
  const loaded = await loadFeature(ctx.db, event.featureId);
  if (!loaded) return;
  const recipients = await staffIds(ctx.db);
  if (loaded.project.visibility === "shared") recipients.push(...(await clientIds(ctx.db, loaded.project.id)));
  const actor = await personName(ctx.db, event.actorId);
  const label = featureStatusLabel[event.status] ?? event.status;
  await deliver(
    ctx,
    event.actorId,
    recipients.map((userId) => ({
      userId,
      type: "feature.status",
      category: "features",
      title: `${loaded.feature.title} is now ${label}`,
      body: `${actor} moved it on ${loaded.project.name}.`,
      link: featureLink(loaded.project.id, loaded.feature.id),
    })),
  );
}

async function notifyFeatureAssigned(ctx: NotifyContext, event: AssignFeatureEvent) {
  const loaded = await loadFeature(ctx.db, event.featureId);
  if (!loaded) return;
  const assignee = await person(ctx.db, event.assigneeId);
  if (!assignee || assignee.role === "client") return;
  if (!clientMayReceive(assignee.role, loaded.project.visibility, false)) return;
  const actor = await personName(ctx.db, event.actorId);
  await deliver(ctx, event.actorId, [
    {
      userId: assignee.id,
      type: "feature.assigned",
      category: "features",
      title: `You were assigned ${loaded.feature.title}`,
      body: `${actor} assigned you on ${loaded.project.name}.`,
      link: featureLink(loaded.project.id, loaded.feature.id),
    },
  ]);
}

async function notifyFeatureUpdate(ctx: NotifyContext, event: UpdateEvent) {
  const loaded = await loadFeature(ctx.db, event.featureId);
  if (!loaded) return;
  const ids = new Set<string>();
  if (loaded.feature.assigneeId) ids.add(loaded.feature.assigneeId);
  const updateRows = await ctx.db
    .select({ id: featureUpdates.id, authorId: featureUpdates.authorId })
    .from(featureUpdates)
    .where(eq(featureUpdates.featureId, loaded.feature.id));
  for (const row of updateRows) ids.add(row.authorId);
  const featureCommenters = await ctx.db
    .select({ authorId: comments.authorId })
    .from(comments)
    .where(eq(comments.featureId, loaded.feature.id));
  for (const row of featureCommenters) ids.add(row.authorId);
  const updateIds = updateRows.map((row) => row.id);
  if (updateIds.length > 0) {
    const updateCommenters = await ctx.db
      .select({ authorId: comments.authorId })
      .from(comments)
      .where(inArray(comments.featureUpdateId, updateIds));
    for (const row of updateCommenters) ids.add(row.authorId);
  }
  const recipients = await allowedIds(ctx.db, [...ids], loaded.project.id, loaded.project.visibility, false);
  await deliver(
    ctx,
    event.actorId,
    recipients.map((userId) => ({
      userId,
      type: "feature.update",
      category: "updates",
      title: `Update on ${loaded.feature.title}`,
      body: excerpt(event.excerpt),
      link: featureLink(loaded.project.id, loaded.feature.id),
    })),
  );
}

async function notifyComment(ctx: NotifyContext, event: CommentEvent) {
  const loaded = await loadFeature(ctx.db, event.featureId);
  if (!loaded) return;
  const ids = new Set<string>();
  if (loaded.feature.assigneeId) ids.add(loaded.feature.assigneeId);
  if (event.updateId) {
    const update = await ctx.db
      .select({ authorId: featureUpdates.authorId, featureId: featureUpdates.featureId })
      .from(featureUpdates)
      .where(eq(featureUpdates.id, event.updateId))
      .limit(1);
    const row = update[0];
    if (!row || row.featureId !== loaded.feature.id) return;
    ids.add(row.authorId);
    const thread = await ctx.db
      .select({ authorId: comments.authorId })
      .from(comments)
      .where(eq(comments.featureUpdateId, event.updateId));
    for (const comment of thread) ids.add(comment.authorId);
  } else {
    const thread = await ctx.db
      .select({ authorId: comments.authorId })
      .from(comments)
      .where(eq(comments.featureId, loaded.feature.id));
    for (const comment of thread) ids.add(comment.authorId);
  }
  const recipients = await allowedIds(ctx.db, [...ids], loaded.project.id, loaded.project.visibility, false);
  await deliver(
    ctx,
    event.actorId,
    recipients.map((userId) => ({
      userId,
      type: "comment.created",
      category: "comments",
      title: `Comment on ${loaded.feature.title}`,
      body: excerpt(event.excerpt),
      link: featureLink(loaded.project.id, loaded.feature.id),
    })),
  );
}

async function notifyTicketCreated(ctx: NotifyContext, event: TicketEvent) {
  const project = await loadProject(ctx.db, event.projectId);
  if (!project) return;
  const actor = await personName(ctx.db, event.actorId);
  const staff = await ctx.db
    .select({ id: users.id, role: users.role })
    .from(users)
    .where(inArray(users.role, ["admin", "member"]));
  await deliver(
    ctx,
    event.actorId,
    staff
      .filter((member) => clientMayReceive(normalizeRole(member.role), project.visibility, false))
      .map((member) => ({
        userId: member.id,
        type: "ticket.created" as const,
        category: "tickets" as const,
        title: `New ticket: ${event.title}`,
        body: `${actor} opened it on ${project.name}.`,
        link: ticketLink(project.id, event.ticketId),
      })),
  );
}

async function notifyTicketAssigned(ctx: NotifyContext, event: AssignTicketEvent) {
  const project = await loadProject(ctx.db, event.projectId);
  if (!project) return;
  const assignee = await person(ctx.db, event.assigneeId);
  if (!assignee || assignee.role === "client") return;
  if (!clientMayReceive(assignee.role, project.visibility, false)) return;
  const actor = await personName(ctx.db, event.actorId);
  await deliver(ctx, event.actorId, [
    {
      userId: assignee.id,
      type: "ticket.assigned",
      category: "tickets",
      title: `Ticket assigned to you: ${event.title}`,
      body: `${actor} assigned it on ${project.name}.`,
      link: ticketLink(project.id, event.ticketId),
    },
  ]);
}

async function notifyTicketStatus(ctx: NotifyContext, event: TicketStatusEvent) {
  const project = await loadProject(ctx.db, event.projectId);
  if (!project) return;
  const recipients = await allowedIds(
    ctx.db,
    [event.authorId, event.assigneeId].filter((id): id is string => Boolean(id)),
    project.id,
    project.visibility,
    false,
  );
  const actor = await personName(ctx.db, event.actorId);
  const label = ticketStatusLabel[event.status] ?? event.status;
  await deliver(
    ctx,
    event.actorId,
    recipients.map((userId) => ({
      userId,
      type: "ticket.status",
      category: "tickets",
      title: `${event.title} is now ${label}`,
      body: `${actor} changed it on ${project.name}.`,
      link: ticketLink(project.id, event.ticketId),
    })),
  );
}

async function notifyTicketMessage(ctx: NotifyContext, event: TicketMessageEvent) {
  const project = await loadProject(ctx.db, event.projectId);
  if (!project) return;
  const recipients = await allowedIds(
    ctx.db,
    [event.authorId, event.assigneeId].filter((id): id is string => Boolean(id)),
    project.id,
    project.visibility,
    event.internal,
  );
  await deliver(
    ctx,
    event.actorId,
    recipients.map((userId) => ({
      userId,
      type: "ticket.message",
      category: "tickets",
      title: event.internal ? `Internal note on ${event.title}` : `New message on ${event.title}`,
      body: excerpt(event.excerpt),
      link: ticketLink(project.id, event.ticketId),
    })),
  );
}

async function notifyReleasePublished(ctx: NotifyContext, event: ReleaseEvent) {
  const project = await loadProject(ctx.db, event.projectId);
  if (!project) return;
  const recipients = await staffIds(ctx.db);
  if (project.visibility === "shared") recipients.push(...(await clientIds(ctx.db, project.id)));
  const actor = await personName(ctx.db, event.actorId);
  const label = event.name ? `${event.version} ${event.name}` : event.version;
  await deliver(
    ctx,
    event.actorId,
    recipients.map((userId) => ({
      userId,
      type: "release.published",
      category: "releases",
      title: `${label} is out`,
      body: `${actor} published it on ${project.name}.`,
      link: `/projects/${project.id}/releases/${event.releaseId}`,
    })),
  );
}

async function deliver(ctx: NotifyContext, actorId: string, drafts: Draft[]) {
  const unique = new Map<string, Draft>();
  for (const draft of drafts) {
    if (!draft.userId || draft.userId === actorId || unique.has(draft.userId)) continue;
    unique.set(draft.userId, draft);
  }
  const list = [...unique.values()];
  if (list.length === 0) return;

  const prefRows = await ctx.db
    .select()
    .from(notificationPreferences)
    .where(
      inArray(
        notificationPreferences.userId,
        list.map((draft) => draft.userId),
      ),
    );
  const prefs = new Map(prefRows.map((row) => [row.userId, row]));
  const inApp = list.filter((draft) => channelOn(prefs.get(draft.userId), draft.category, "inApp"));
  if (inApp.length > 0) {
    await ctx.db.insert(notifications).values(
      inApp.map((draft) => ({
        id: crypto.randomUUID(),
        userId: draft.userId,
        type: draft.type,
        title: draft.title,
        body: draft.body,
        link: draft.link,
      })),
    );
  }
  if (!ctx.vapid) return;
  const pushDrafts = list.filter((draft) => channelOn(prefs.get(draft.userId), draft.category, "push"));
  if (pushDrafts.length === 0) return;
  const subs = await ctx.db
    .select()
    .from(pushSubscriptions)
    .where(
      inArray(
        pushSubscriptions.userId,
        pushDrafts.map((draft) => draft.userId),
      ),
    );
  await Promise.all(
    pushDrafts.map(async (draft) => {
      const payload = JSON.stringify({ title: draft.title, body: draft.body, url: draft.link });
      const mine = subs.filter((sub) => sub.userId === draft.userId);
      for (const sub of mine) {
        try {
          const status = await ctx.sendPush({
            endpoint: sub.endpoint,
            p256dh: sub.p256dh,
            auth: sub.auth,
            payload,
            vapid: ctx.vapid as VapidKeys,
          });
          if (status === 404 || status === 410) {
            await ctx.db.delete(pushSubscriptions).where(eq(pushSubscriptions.id, sub.id));
          }
        } catch (error) {
          console.error(JSON.stringify({ event: "push_failed", message: safeMessage(error) }));
        }
      }
    }),
  );
}

function channelOn(
  row: typeof notificationPreferences.$inferSelect | undefined,
  category: NotificationCategory,
  channel: "inApp" | "push",
) {
  if (!row) return true;
  if (category === "features") return channel === "inApp" ? row.featuresInApp : row.featuresPush;
  if (category === "updates") return channel === "inApp" ? row.updatesInApp : row.updatesPush;
  if (category === "comments") return channel === "inApp" ? row.commentsInApp : row.commentsPush;
  if (category === "tickets") return channel === "inApp" ? row.ticketsInApp : row.ticketsPush;
  return channel === "inApp" ? row.releasesInApp : row.releasesPush;
}

async function staffIds(db: Database) {
  const rows = await db
    .select({ id: users.id })
    .from(users)
    .where(inArray(users.role, ["admin", "member"]));
  return rows.map((row) => row.id);
}

async function clientIds(db: Database, projectId: string) {
  const rows = await db
    .select({ id: users.id })
    .from(users)
    .innerJoin(projectMembers, and(eq(projectMembers.userId, users.id), eq(projectMembers.projectId, projectId)))
    .where(eq(users.role, "client"));
  return rows.map((row) => row.id);
}

async function allowedIds(
  db: Database,
  ids: string[],
  projectId: string,
  visibility: Visibility,
  internalNote: boolean,
) {
  const people = await loadPeople(db, ids);
  const unique = [...people.keys()];
  const memberRows =
    unique.length === 0
      ? []
      : await db
          .select({ userId: projectMembers.userId })
          .from(projectMembers)
          .where(and(eq(projectMembers.projectId, projectId), inArray(projectMembers.userId, unique)));
  const members = new Set(memberRows.map((row) => row.userId));
  return [...people.values()]
    .filter((member) => {
      if (!clientMayReceive(member.role, visibility, internalNote)) return false;
      if (member.role === "client" && !members.has(member.id)) return false;
      return true;
    })
    .map((member) => member.id);
}

async function loadPeople(db: Database, ids: string[]) {
  const unique = [...new Set(ids.filter(Boolean))];
  const map = new Map<string, { id: string; role: UserRole; name: string }>();
  if (unique.length === 0) return map;
  const rows = await db
    .select({ id: users.id, role: users.role, name: users.name })
    .from(users)
    .where(inArray(users.id, unique));
  for (const row of rows) map.set(row.id, { id: row.id, role: normalizeRole(row.role), name: row.name });
  return map;
}

async function person(db: Database, id: string) {
  const people = await loadPeople(db, [id]);
  return people.get(id) ?? null;
}

async function personName(db: Database, id: string) {
  const found = await person(db, id);
  return found?.name ?? "Someone";
}

async function loadProject(db: Database, projectId: string) {
  const rows = await db
    .select({ id: projects.id, name: projects.name, visibility: projects.visibility })
    .from(projects)
    .where(eq(projects.id, projectId))
    .limit(1);
  return rows[0] ?? null;
}

async function loadFeature(db: Database, featureId: string) {
  const rows = await db
    .select({
      id: features.id,
      projectId: features.projectId,
      title: features.title,
      assigneeId: features.assigneeId,
    })
    .from(features)
    .where(eq(features.id, featureId))
    .limit(1);
  const feature = rows[0];
  if (!feature) return null;
  const project = await loadProject(db, feature.projectId);
  if (!project) return null;
  return { feature, project };
}

function featureLink(projectId: string, featureId: string) {
  return `/projects/${projectId}/features/${featureId}`;
}

function ticketLink(projectId: string, ticketId: string) {
  return `/projects/${projectId}/tickets/${ticketId}`;
}

function excerpt(value: string) {
  const flat = value.replace(/\s+/g, " ").trim();
  if (flat.length <= 160) return flat;
  return `${flat.slice(0, 157)}…`;
}
