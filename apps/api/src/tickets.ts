import { attachments, features, projectMembers, projects, ticketEvents, ticketMessages, tickets, users } from "@geeksja/db";
import { alias } from "drizzle-orm/pg-core";
import { and, asc, desc, eq, isNull, max, type SQL } from "drizzle-orm";
import type { Context, Hono, MiddlewareHandler } from "hono";
import { z } from "zod";
import { clientIsMember, findVisibleProject, readJson, UUID_RE, type SessionVariables } from "./access";
import type { Database } from "./db";
import type { Notifier } from "./notify";
import { canWriteProjects } from "./roles";
import type { ObjectStore } from "./storage";

type Role = SessionVariables["role"];
type Authed = { Variables: SessionVariables };
type TicketStatus = (typeof tickets.status.enumValues)[number];
type TicketType = (typeof tickets.type.enumValues)[number];
type TicketPriority = (typeof tickets.priority.enumValues)[number];

export const ticketStatuses = ["open", "assigned", "investigating", "in_progress", "waiting_on_user", "resolved", "closed"] as const;
export const ticketTypes = ["bug", "feature_request", "question"] as const;
export const ticketPriorities = ["low", "medium", "high", "urgent"] as const;

const statusOrder: TicketStatus[] = [...ticketStatuses];

const ticketStatusLabel: Record<TicketStatus, string> = {
  open: "Open",
  assigned: "Assigned",
  investigating: "Investigating",
  in_progress: "In progress",
  waiting_on_user: "Waiting on user",
  resolved: "Resolved",
  closed: "Closed",
};

const createTicketSchema = z.object({
  title: z.string().trim().min(2, "Title must be at least 2 characters.").max(160),
  body: z.string().trim().min(1, "Describe the ticket.").max(20000, "Description is too long."),
  type: z.enum(ticketTypes),
  priority: z.enum(ticketPriorities).optional(),
});

const updateTicketSchema = z
  .object({
    title: z.string().trim().min(2, "Title must be at least 2 characters.").max(160).optional(),
    body: z.string().trim().min(1, "Describe the ticket.").max(20000, "Description is too long.").optional(),
    type: z.enum(ticketTypes).optional(),
    priority: z.enum(ticketPriorities).optional(),
    status: z.enum(ticketStatuses).optional(),
    assigneeId: z.union([z.string().trim().min(1).max(200), z.literal(""), z.null()]).optional(),
  })
  .refine((value) => Object.values(value).some((item) => item !== undefined), {
    message: "Provide a field to update.",
  });

const messageSchema = z.object({
  body: z.string().trim().min(1, "Write something first.").max(8000, "That is too long."),
  internal: z.boolean().optional(),
});

const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;
const allowedTypes = new Set(["image/png", "image/jpeg", "image/webp", "image/gif", "application/pdf", "text/plain"]);

const authorUser = alias(users, "ticket_author");
const assigneeUser = alias(users, "ticket_assignee");

export function registerTickets(
  app: Hono<Authed>,
  db: Database,
  store: ObjectStore,
  guard: MiddlewareHandler<Authed>,
  notifier: Notifier,
) {
  app.use("/api/tickets", guard);
  app.use("/api/tickets/*", guard);

  app.get("/api/tickets/mine", async (c) => {
    const rows = await listTickets(db, c.get("role"), c.get("userId"), { mine: true });
    return c.json({ tickets: rows });
  });

  app.get("/api/tickets", async (c) => {
    if (!canWriteProjects(c.get("role"))) {
      return c.json({ error: "The ticket queue is for members." }, 403);
    }
    const filters = readFilters(c);
    if (filters instanceof Response) return filters;
    const rows = await listTickets(db, c.get("role"), c.get("userId"), filters);
    return c.json({ tickets: rows });
  });

  app.get("/api/projects/:projectId/tickets", async (c) => {
    const visible = await findVisibleProject(db, c.req.param("projectId"), c.get("role"), c.get("userId"));
    if (!visible) return c.json({ error: "Project not found." }, 404);
    const filters = readFilters(c);
    if (filters instanceof Response) return filters;
    const rows = await listTickets(db, c.get("role"), c.get("userId"), {
      ...filters,
      projectId: visible.project.id,
    });
    return c.json({
      project: { id: visible.project.id, name: visible.project.name },
      tickets: rows,
    });
  });

  app.post("/api/projects/:projectId/tickets", async (c) => {
    const visible = await findVisibleProject(db, c.req.param("projectId"), c.get("role"), c.get("userId"));
    if (!visible) return c.json({ error: "Project not found." }, 404);
    const body = await readJson(c.req.raw);
    if (body instanceof Response) return body;
    const parsed = createTicketSchema.safeParse(body);
    if (!parsed.success) return c.json({ error: parsed.error.issues[0]?.message ?? "Invalid ticket." }, 400);
    const now = new Date();
    const [created] = await db
      .insert(tickets)
      .values({
        id: crypto.randomUUID(),
        projectId: visible.project.id,
        authorId: c.get("userId"),
        title: parsed.data.title,
        body: parsed.data.body,
        type: parsed.data.type,
        priority: parsed.data.priority ?? "medium",
        status: "open",
        number: await nextTicketNumber(db, visible.project.id),
        createdAt: now,
        updatedAt: now,
      })
      .returning();
    await touchProject(db, visible.project.id);
    await notifier.ticketCreated({
      actorId: c.get("userId"),
      projectId: visible.project.id,
      ticketId: created.id,
      title: created.title,
    });
    const ticket = await loadTicket(db, visible.project.id, created.id, c.get("role"), c.get("userId"));
    return c.json({ ticket: ticket?.summary }, 201);
  });

  app.get("/api/projects/:projectId/tickets/:ticketId", async (c) => {
    const loaded = await loadTicket(db, c.req.param("projectId"), c.req.param("ticketId"), c.get("role"), c.get("userId"));
    if (!loaded) return c.json({ error: "Ticket not found." }, 404);
    const messages = await loadMessages(db, loaded.ticket.id, c.get("role"));
    const events = await loadEvents(db, loaded.ticket.id);
    const files = await db
      .select()
      .from(attachments)
      .where(eq(attachments.ticketId, loaded.ticket.id))
      .orderBy(desc(attachments.createdAt));
    return c.json({
      ticket: loaded.summary,
      messages,
      events,
      attachments: files.map(serializeAttachment),
    });
  });

  app.patch("/api/projects/:projectId/tickets/:ticketId", async (c) => {
    const loaded = await loadTicket(db, c.req.param("projectId"), c.req.param("ticketId"), c.get("role"), c.get("userId"));
    if (!loaded) return c.json({ error: "Ticket not found." }, 404);
    const body = await readJson(c.req.raw);
    if (body instanceof Response) return body;
    const parsed = updateTicketSchema.safeParse(body);
    if (!parsed.success) return c.json({ error: parsed.error.issues[0]?.message ?? "Invalid ticket." }, 400);
    const staff = canWriteProjects(c.get("role"));
    if (!staff) {
      const keys = Object.keys(parsed.data).filter((key) => parsed.data[key as keyof typeof parsed.data] !== undefined);
      if (keys.some((key) => key !== "status")) {
        return c.json({ error: "You can close your ticket or reopen it once it is resolved." }, 403);
      }
    }
    const assignee = await assigneeForWrite(db, parsed.data.assigneeId);
    if (!assignee.ok) return c.json({ error: assignee.error }, 400);
    if (!staff && assignee.touched) {
      return c.json({ error: "You can close your ticket or reopen it once it is resolved." }, 403);
    }

    const previousStatus = loaded.ticket.status;
    const previousAssignee = loaded.ticket.assigneeId;
    let status = parsed.data.status as TicketStatus | undefined;
    if (status === undefined && assignee.touched && assignee.id && loaded.ticket.status === "open") status = "assigned";
    if (status === undefined && assignee.touched && assignee.id === null && loaded.ticket.status === "assigned") status = "open";
    if (status && status !== loaded.ticket.status) {
      const allowed = staff
        ? staffCanMove(loaded.ticket.status, status)
        : clientCanMove(loaded.ticket.status, status);
      if (!allowed) return c.json({ error: "That status change is not allowed." }, 400);
    }

    const now = new Date();
    await db
      .update(tickets)
      .set({
        title: staff ? parsed.data.title : undefined,
        body: staff ? parsed.data.body : undefined,
        type: staff ? parsed.data.type : undefined,
        priority: staff ? parsed.data.priority : undefined,
        status,
        assigneeId: staff && assignee.touched ? assignee.id : undefined,
        updatedAt: now,
      })
      .where(eq(tickets.id, loaded.ticket.id));
    if (status && status !== previousStatus) {
      const actor = await personName(db, c.get("userId"));
      await db.insert(ticketEvents).values({
        id: crypto.randomUUID(),
        ticketId: loaded.ticket.id,
        actorId: c.get("userId"),
        body: `${actor} moved this from ${ticketStatusLabel[previousStatus]} to ${ticketStatusLabel[status]}.`,
        createdAt: now,
      });
    }
    await touchProject(db, loaded.ticket.projectId);
    const fresh = await loadTicket(db, loaded.ticket.projectId, loaded.ticket.id, c.get("role"), c.get("userId"));
    if (fresh) {
      if (staff && assignee.touched && assignee.id && assignee.id !== previousAssignee) {
        await notifier.ticketAssigned({
          actorId: c.get("userId"),
          assigneeId: assignee.id,
          projectId: fresh.ticket.projectId,
          ticketId: fresh.ticket.id,
          title: fresh.summary.title,
        });
      }
      if (fresh.ticket.status !== previousStatus) {
        await notifier.ticketStatus({
          actorId: c.get("userId"),
          projectId: fresh.ticket.projectId,
          ticketId: fresh.ticket.id,
          title: fresh.summary.title,
          status: fresh.ticket.status,
          authorId: fresh.ticket.authorId,
          assigneeId: fresh.ticket.assigneeId,
        });
      }
    }
    return c.json({ ticket: fresh?.summary });
  });

  app.post("/api/projects/:projectId/tickets/:ticketId/messages", async (c) => {
    const loaded = await loadTicket(db, c.req.param("projectId"), c.req.param("ticketId"), c.get("role"), c.get("userId"));
    if (!loaded) return c.json({ error: "Ticket not found." }, 404);
    if (loaded.ticket.status === "closed") return c.json({ error: "This ticket is closed." }, 400);
    const body = await readJson(c.req.raw);
    if (body instanceof Response) return body;
    const parsed = messageSchema.safeParse(body);
    if (!parsed.success) return c.json({ error: parsed.error.issues[0]?.message ?? "Invalid message." }, 400);
    const internal = parsed.data.internal === true;
    if (internal && !canWriteProjects(c.get("role"))) {
      return c.json({ error: "Internal notes are for the team." }, 403);
    }
    const [created] = await db
      .insert(ticketMessages)
      .values({
        id: crypto.randomUUID(),
        ticketId: loaded.ticket.id,
        authorId: c.get("userId"),
        body: parsed.data.body,
        internal,
        createdAt: new Date(),
      })
      .returning();
    await db.update(tickets).set({ updatedAt: new Date() }).where(eq(tickets.id, loaded.ticket.id));
    await notifier.ticketMessage({
      actorId: c.get("userId"),
      projectId: loaded.ticket.projectId,
      ticketId: loaded.ticket.id,
      title: loaded.summary.title,
      authorId: loaded.ticket.authorId,
      assigneeId: loaded.ticket.assigneeId,
      internal,
      excerpt: parsed.data.body,
    });
    const name = await personName(db, created.authorId);
    return c.json({ message: serializeMessage(created, name, canWriteProjects(c.get("role"))) }, 201);
  });

  app.post("/api/projects/:projectId/tickets/:ticketId/attachments", async (c) => {
    const loaded = await loadTicket(db, c.req.param("projectId"), c.req.param("ticketId"), c.get("role"), c.get("userId"));
    if (!loaded) return c.json({ error: "Ticket not found." }, 404);
    const length = Number(c.req.header("content-length") ?? "0");
    if (Number.isFinite(length) && length > MAX_UPLOAD_BYTES + 64 * 1024) {
      return c.json({ error: "File is larger than 5 MB." }, 413);
    }
    const form = await c.req.parseBody();
    const file = form.file;
    if (!(file instanceof File)) return c.json({ error: "Choose a file to upload." }, 400);
    if (file.size === 0) return c.json({ error: "That file is empty." }, 400);
    if (file.size > MAX_UPLOAD_BYTES) return c.json({ error: "File is larger than 5 MB." }, 413);
    const contentType = (file.type || "application/octet-stream").split(";")[0]?.trim().toLowerCase();
    if (!contentType || !allowedTypes.has(contentType)) {
      return c.json({ error: "Upload a PNG, JPEG, WebP, GIF, PDF, or text file." }, 415);
    }
    const filename = safeFilename(file.name);
    const id = crypto.randomUUID();
    const key = `projects/${loaded.ticket.projectId}/tickets/${loaded.ticket.id}/${id}-${filename}`;
    await store.put(key, new Uint8Array(await file.arrayBuffer()), { httpMetadata: { contentType } });
    try {
      const [saved] = await db
        .insert(attachments)
        .values({
          id,
          projectId: loaded.ticket.projectId,
          ticketId: loaded.ticket.id,
          userId: c.get("userId"),
          key,
          filename,
          contentType,
          size: file.size,
        })
        .returning();
      return c.json({ attachment: serializeAttachment(saved) }, 201);
    } catch (error) {
      await store.delete(key).catch(() => undefined);
      throw error;
    }
  });

  app.post("/api/projects/:projectId/tickets/:ticketId/feature", async (c) => {
    const loaded = await loadTicket(db, c.req.param("projectId"), c.req.param("ticketId"), c.get("role"), c.get("userId"));
    if (!loaded) return c.json({ error: "Ticket not found." }, 404);
    if (!canWriteProjects(c.get("role"))) {
      return c.json({ error: "You don't have permission to create features." }, 403);
    }
    if (loaded.ticket.type !== "feature_request") {
      return c.json({ error: "Only a feature request can become a feature." }, 400);
    }
    if (loaded.ticket.featureId) return c.json({ error: "This ticket is already a feature." }, 409);
    const now = new Date();
    const featureId = crypto.randomUUID();
    const position = await nextFeaturePosition(db, loaded.ticket.projectId);
    const [feature] = await db
      .insert(features)
      .values({
        id: featureId,
        projectId: loaded.ticket.projectId,
        title: loaded.ticket.title,
        description: loaded.ticket.body,
        status: "backlog",
        priority: loaded.ticket.priority,
        position,
        number: await nextFeatureNumber(db, loaded.ticket.projectId),
        createdAt: now,
        updatedAt: now,
      })
      .returning();
    await db
      .update(tickets)
      .set({ featureId: feature.id, updatedAt: now })
      .where(eq(tickets.id, loaded.ticket.id));
    await touchProject(db, loaded.ticket.projectId);
    const fresh = await loadTicket(db, loaded.ticket.projectId, loaded.ticket.id, c.get("role"), c.get("userId"));
    return c.json({
      feature: { id: feature.id, title: feature.title, status: feature.status, projectId: feature.projectId },
      ticket: fresh?.summary,
    }, 201);
  });
}

export function staffCanMove(from: TicketStatus, to: TicketStatus) {
  if (from === to) return false;
  if (to === "closed") return true;
  if (from === "closed") return to === "open";
  if (from === "resolved" && to === "open") return true;
  if (from === "in_progress" && to === "resolved") return true;
  return Math.abs(statusOrder.indexOf(from) - statusOrder.indexOf(to)) === 1;
}

export function clientCanMove(from: TicketStatus, to: TicketStatus) {
  if (to === "closed" && from !== "closed") return true;
  if (from === "resolved" && to === "open") return true;
  return false;
}

export async function ticketFileVisible(db: Database, ticketId: string, role: Role, userId: string) {
  const rows = await db
    .select({ authorId: tickets.authorId, visibility: projects.visibility, projectId: projects.id })
    .from(tickets)
    .innerJoin(projects, eq(tickets.projectId, projects.id))
    .where(eq(tickets.id, ticketId))
    .limit(1);
  const row = rows[0];
  if (!row) return false;
  if (role === "client" && (row.visibility !== "shared" || row.authorId !== userId)) return false;
  if (role === "client" && !(await clientIsMember(db, row.projectId, userId))) return false;
  return true;
}

type Filters = {
  mine?: boolean;
  projectId?: string;
  status?: TicketStatus;
  priority?: TicketPriority;
  assigneeId?: string | null;
};

function readFilters(c: Context<Authed>) {
  const status = c.req.query("status");
  const priority = c.req.query("priority");
  const assignee = c.req.query("assigneeId");
  if (status !== undefined && !ticketStatuses.includes(status as TicketStatus)) {
    return c.json({ error: "Unknown status." }, 400);
  }
  if (priority !== undefined && !ticketPriorities.includes(priority as TicketPriority)) {
    return c.json({ error: "Unknown priority." }, 400);
  }
  let assigneeId: string | null | undefined;
  if (assignee === "unassigned") assigneeId = null;
  else if (assignee !== undefined && assignee !== "") {
    if (!UUID_RE.test(assignee) && assignee.length > 0 && !/^[A-Za-z0-9]+$/.test(assignee)) {
      return c.json({ error: "Unknown assignee." }, 400);
    }
    assigneeId = assignee;
  }
  return {
    status: status as TicketStatus | undefined,
    priority: priority as TicketPriority | undefined,
    assigneeId,
  } satisfies Filters;
}

async function listTickets(db: Database, role: Role, userId: string, filters: Filters) {
  const conditions: SQL[] = [];
  if (filters.projectId) conditions.push(eq(tickets.projectId, filters.projectId));
  if (filters.mine || role === "client") conditions.push(eq(tickets.authorId, userId));
  if (role === "client") {
    conditions.push(eq(projects.visibility, "shared"));
    conditions.push(eq(projectMembers.userId, userId));
  }
  if (filters.status) conditions.push(eq(tickets.status, filters.status));
  if (filters.priority) conditions.push(eq(tickets.priority, filters.priority));
  if (filters.assigneeId === null) conditions.push(isNull(tickets.assigneeId));
  else if (filters.assigneeId) conditions.push(eq(tickets.assigneeId, filters.assigneeId));
  const rows = await db
    .select({
      ticket: tickets,
      projectName: projects.name,
      authorName: authorUser.name,
      assigneeName: assigneeUser.name,
      featureTitle: features.title,
      featureNumber: features.number,
    })
    .from(tickets)
    .innerJoin(projects, eq(tickets.projectId, projects.id))
    .leftJoin(
      projectMembers,
      and(eq(projectMembers.projectId, projects.id), eq(projectMembers.userId, userId)),
    )
    .innerJoin(authorUser, eq(tickets.authorId, authorUser.id))
    .leftJoin(assigneeUser, eq(tickets.assigneeId, assigneeUser.id))
    .leftJoin(features, eq(tickets.featureId, features.id))
    .where(conditions.length ? and(...conditions) : undefined)
    .orderBy(desc(tickets.updatedAt))
    .limit(200);
  return rows.map((row) => serializeTicket(row, false));
}

async function loadTicket(db: Database, projectId: string, ticketId: string, role: Role, userId: string) {
  const visible = await findVisibleProject(db, projectId, role, userId);
  if (!visible || !UUID_RE.test(ticketId)) return null;
  const rows = await db
    .select({
      ticket: tickets,
      projectName: projects.name,
      authorName: authorUser.name,
      assigneeName: assigneeUser.name,
      featureTitle: features.title,
      featureNumber: features.number,
    })
    .from(tickets)
    .innerJoin(projects, eq(tickets.projectId, projects.id))
    .innerJoin(authorUser, eq(tickets.authorId, authorUser.id))
    .leftJoin(assigneeUser, eq(tickets.assigneeId, assigneeUser.id))
    .leftJoin(features, eq(tickets.featureId, features.id))
    .where(and(eq(tickets.id, ticketId), eq(tickets.projectId, visible.project.id)))
    .limit(1);
  const row = rows[0];
  if (!row) return null;
  if (role === "client" && row.ticket.authorId !== userId) return null;
  return { ticket: row.ticket, summary: serializeTicket(row, true) };
}

async function loadMessages(db: Database, ticketId: string, role: Role) {
  const staff = canWriteProjects(role);
  const rows = await db
    .select({ message: ticketMessages, authorName: users.name })
    .from(ticketMessages)
    .innerJoin(users, eq(ticketMessages.authorId, users.id))
    .where(
      staff
        ? eq(ticketMessages.ticketId, ticketId)
        : and(eq(ticketMessages.ticketId, ticketId), eq(ticketMessages.internal, false)),
    )
    .orderBy(asc(ticketMessages.createdAt))
    .limit(300);
  return rows.map((row) => serializeMessage(row.message, row.authorName, staff));
}

function serializeTicket(
  row: {
    ticket: typeof tickets.$inferSelect;
    projectName: string;
    authorName: string;
    assigneeName: string | null;
    featureTitle: string | null;
    featureNumber: number | null;
  },
  withBody: boolean,
) {
  return {
    id: row.ticket.id,
    projectId: row.ticket.projectId,
    projectName: row.projectName,
    title: row.ticket.title,
    body: withBody ? row.ticket.body : undefined,
    type: row.ticket.type as TicketType,
    priority: row.ticket.priority as TicketPriority,
    status: row.ticket.status as TicketStatus,
    number: row.ticket.number,
    authorId: row.ticket.authorId,
    authorName: row.authorName,
    assigneeId: row.ticket.assigneeId,
    assigneeName: row.assigneeName,
    featureId: row.ticket.featureId,
    featureTitle: row.featureTitle,
    featureNumber: row.featureNumber,
    createdAt: row.ticket.createdAt.toISOString(),
    updatedAt: row.ticket.updatedAt.toISOString(),
  };
}

function serializeMessage(message: typeof ticketMessages.$inferSelect, authorName: string, staff: boolean) {
  return {
    id: message.id,
    ticketId: message.ticketId,
    authorId: message.authorId,
    authorName,
    body: message.body,
    internal: staff ? message.internal : undefined,
    createdAt: message.createdAt.toISOString(),
  };
}

function serializeAttachment(file: typeof attachments.$inferSelect) {
  return {
    id: file.id,
    filename: file.filename,
    contentType: file.contentType,
    size: file.size,
    createdAt: file.createdAt.toISOString(),
  };
}

async function assigneeForWrite(db: Database, value: string | null | undefined) {
  if (value === undefined) return { ok: true as const, touched: false, id: undefined };
  if (value === null || value.trim() === "") return { ok: true as const, touched: true, id: null };
  const rows = await db.select({ id: users.id, role: users.role }).from(users).where(eq(users.id, value)).limit(1);
  const person = rows[0];
  if (!person || (person.role !== "admin" && person.role !== "member")) {
    return { ok: false as const, error: "Assign a member or an admin." };
  }
  return { ok: true as const, touched: true, id: person.id };
}

async function loadEvents(db: Database, ticketId: string) {
  const rows = await db
    .select({ event: ticketEvents, authorName: users.name })
    .from(ticketEvents)
    .innerJoin(users, eq(ticketEvents.actorId, users.id))
    .where(eq(ticketEvents.ticketId, ticketId))
    .orderBy(asc(ticketEvents.createdAt))
    .limit(200);
  return rows.map((row) => ({
    id: row.event.id,
    authorName: row.authorName,
    body: row.event.body,
    createdAt: row.event.createdAt.toISOString(),
  }));
}

async function nextTicketNumber(db: Database, projectId: string) {
  const rows = await db.select({ value: max(tickets.number) }).from(tickets).where(eq(tickets.projectId, projectId));
  return (rows[0]?.value ?? 0) + 1;
}

async function nextFeatureNumber(db: Database, projectId: string) {
  const rows = await db.select({ value: max(features.number) }).from(features).where(eq(features.projectId, projectId));
  return (rows[0]?.value ?? 0) + 1;
}

async function personName(db: Database, userId: string) {
  const rows = await db.select({ name: users.name }).from(users).where(eq(users.id, userId)).limit(1);
  return rows[0]?.name ?? "Member";
}

async function touchProject(db: Database, projectId: string) {
  await db.update(projects).set({ updatedAt: new Date() }).where(eq(projects.id, projectId));
}

async function nextFeaturePosition(db: Database, projectId: string) {
  const rows = await db
    .select({ position: features.position })
    .from(features)
    .where(and(eq(features.projectId, projectId), eq(features.status, "backlog")))
    .orderBy(desc(features.position))
    .limit(1);
  return (rows[0]?.position ?? -1) + 1;
}

function safeFilename(name: string) {
  const cleaned = name.replace(/[^a-zA-Z0-9._-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 80);
  return cleaned || "file";
}
