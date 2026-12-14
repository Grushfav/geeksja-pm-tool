import {
  comments,
  featureUpdates,
  features,
  projects,
  users,
  type featurePriority,
  type featureStatus,
  type UserRole,
} from "@geeksja/db";
import { and, asc, desc, eq, inArray, isNull, max, or, type SQL } from "drizzle-orm";
import type { Context, Hono, MiddlewareHandler } from "hono";
import { alias } from "drizzle-orm/pg-core";
import { z } from "zod";
import { blankToNull, findVisibleProject, readJson, UUID_RE, type SessionVariables } from "./access";
import type { Database } from "./db";
import type { Notifier } from "./notify";
import { releasesForFeatures, type FeatureReleaseRef } from "./releases";
import { canWriteProjects } from "./roles";

type FeatureStatus = (typeof featureStatus.enumValues)[number];
type FeaturePriority = (typeof featurePriority.enumValues)[number];

export const featureStatuses = ["backlog", "planned", "development", "testing", "ready", "released"] as const;
export const featurePriorities = ["low", "medium", "high", "urgent"] as const;

const priorityRank: Record<FeaturePriority, number> = { urgent: 0, high: 1, medium: 2, low: 3 };
const highlightStatuses = new Set<FeatureStatus>(["planned", "development", "testing", "ready"]);

const isoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Use a date like 2026-06-01.")
  .refine((value) => {
    const [year, month, day] = value.split("-").map(Number);
    const date = new Date(Date.UTC(year, month - 1, day));
    return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
  }, "That date is not valid.");

const optionalDate = z.union([isoDate, z.literal(""), z.null()]).optional();
const optionalAssignee = z.union([z.string().trim().min(1).max(200), z.literal(""), z.null()]).optional();

const createFeatureSchema = z.object({
  title: z.string().trim().min(2, "Title must be at least 2 characters.").max(160),
  description: z.string().trim().max(20000, "Description is too long.").optional(),
  status: z.enum(featureStatuses).optional(),
  priority: z.enum(featurePriorities).optional(),
  targetDate: optionalDate,
  assigneeId: optionalAssignee,
});

const updateFeatureSchema = createFeatureSchema.partial().refine((value) => Object.keys(value).length > 0, {
  message: "Provide a field to update.",
});

const textBodySchema = z.object({
  body: z.string().trim().min(1, "Write something first.").max(8000, "That is too long."),
});

const assigneeUser = alias(users, "feature_assignee");

type Authed = { Variables: SessionVariables };

export function registerTracker(
  app: Hono<Authed>,
  db: Database,
  guard: MiddlewareHandler<Authed>,
  notifier: Notifier,
) {
  app.use("/api/members", guard);
  app.use("/api/roadmap", guard);
  app.use("/api/comments/*", guard);

  app.get("/api/members", async (c) => {
    if (!canWriteProjects(c.get("role"))) {
      return c.json({ error: "You don't have permission to view members." }, 403);
    }
    const rows = await db
      .select({ id: users.id, name: users.name, role: users.role })
      .from(users)
      .where(inArray(users.role, ["admin", "member"]))
      .orderBy(asc(users.name));
    return c.json({
      members: rows.map((person) => ({ id: person.id, name: person.name, role: person.role })),
    });
  });

  app.get("/api/roadmap", async (c) => {
    if (!canWriteProjects(c.get("role"))) {
      return c.json({ error: "The roadmap overview is for members." }, 403);
    }
    const projectRows = await db.select().from(projects).orderBy(desc(projects.updatedAt)).limit(100);
    const ids = projectRows.map((project) => project.id);
    const featureRows = ids.length === 0 ? [] : await loadFeatures(db, inArray(features.projectId, ids), c.get("role"));
    const byProject = new Map<string, FeatureDto[]>();
    for (const feature of featureRows) {
      const list = byProject.get(feature.projectId) ?? [];
      list.push(feature);
      byProject.set(feature.projectId, list);
    }
    const totals = emptyCounts();
    const overview = projectRows.map((project) => {
      const list = (byProject.get(project.id) ?? []).sort(compareFeatures);
      const counts = emptyCounts();
      for (const feature of list) counts[feature.status] += 1;
      for (const status of featureStatuses) totals[status] += counts[status];
      return {
        id: project.id,
        name: project.name,
        visibility: project.visibility,
        updatedAt: project.updatedAt.toISOString(),
        counts,
        highlights: list.filter((feature) => highlightStatuses.has(feature.status)).slice(0, 6),
      };
    });
    return c.json({ totals, projects: overview });
  });

  app.get("/api/projects/:projectId/roadmap", async (c) => {
    const visible = await findVisibleProject(db, c.req.param("projectId"), c.get("role"), c.get("userId"));
    if (!visible) return c.json({ error: "Project not found." }, 404);
    const list = (await loadFeatures(db, eq(features.projectId, visible.project.id), c.get("role"))).sort(compareFeatures);
    return c.json({
      project: { id: visible.project.id, name: visible.project.name, visibility: visible.project.visibility },
      columns: featureStatuses.map((status) => ({
        status,
        features: list.filter((feature) => feature.status === status),
      })),
    });
  });

  app.get("/api/projects/:projectId/updates", async (c) => {
    const visible = await findVisibleProject(db, c.req.param("projectId"), c.get("role"), c.get("userId"));
    if (!visible) return c.json({ error: "Project not found." }, 404);
    const updates = await loadProjectUpdates(db, visible.project.id, feedLimit(c));
    return c.json({ updates });
  });

  app.get("/api/projects/:projectId/features", async (c) => {
    const visible = await findVisibleProject(db, c.req.param("projectId"), c.get("role"), c.get("userId"));
    if (!visible) return c.json({ error: "Project not found." }, 404);
    const statusQuery = c.req.query("status");
    if (statusQuery !== undefined && !isFeatureStatus(statusQuery)) {
      return c.json({ error: "Unknown status." }, 400);
    }
    const status = statusQuery !== undefined && isFeatureStatus(statusQuery) ? statusQuery : undefined;
    const where = status
      ? and(eq(features.projectId, visible.project.id), eq(features.status, status))
      : eq(features.projectId, visible.project.id);
    const list = (await loadFeatures(db, where, c.get("role"))).sort(compareFeatures);
    return c.json({ features: list });
  });

  app.post("/api/projects/:projectId/features", async (c) => {
    const visible = await findVisibleProject(db, c.req.param("projectId"), c.get("role"), c.get("userId"));
    if (!visible) return c.json({ error: "Project not found." }, 404);
    if (!canWriteProjects(c.get("role"))) {
      return c.json({ error: "You don't have permission to add features." }, 403);
    }
    const body = await readJson(c.req.raw);
    if (body instanceof Response) return body;
    const parsed = createFeatureSchema.safeParse(body);
    if (!parsed.success) return c.json({ error: parsed.error.issues[0]?.message ?? "Invalid feature." }, 400);
    const assignee = await assigneeForWrite(db, parsed.data.assigneeId, "create");
    if (!assignee.ok) return c.json({ error: assignee.error }, 400);

    const now = new Date();
    const id = crypto.randomUUID();
    const status = parsed.data.status ?? "backlog";
    const [created] = await db
      .insert(features)
      .values({
        id,
        projectId: visible.project.id,
        title: parsed.data.title,
        description: blankToNull(parsed.data.description) ?? null,
        status,
        priority: parsed.data.priority ?? "medium",
        targetDate: normalizeDate(parsed.data.targetDate),
        assigneeId: assignee.id,
        position: await nextPosition(db, visible.project.id, status),
        number: await nextFeatureNumber(db, visible.project.id),
        createdAt: now,
        updatedAt: now,
      })
      .returning();
    await touchProject(db, visible.project.id);
    if (assignee.id) {
      await notifier.featureAssigned({
        actorId: c.get("userId"),
        featureId: created.id,
        assigneeId: assignee.id,
      });
    }
    const name = await assigneeName(db, created.assigneeId);
    return c.json({ feature: serializeFeature(created, name) }, 201);
  });

  app.get("/api/projects/:projectId/features/:featureId", async (c) => {
    const loaded = await loadFeature(db, c.req.param("projectId"), c.req.param("featureId"), c.get("role"), c.get("userId"));
    if (!loaded) return c.json({ error: "Feature not found." }, 404);
    const updates = await loadFeatureUpdates(db, loaded.feature.id);
    const thread = await loadComments(db, loaded.feature.id, updates.map((update) => update.id));
    const release = await releaseRef(db, loaded.feature.id, c.get("role"));
    return c.json({
      feature: { ...loaded.dto, release },
      updates: updates.map((update) => ({ ...update, comments: thread.byUpdate.get(update.id) ?? [] })),
      comments: thread.featureComments,
    });
  });

  app.patch("/api/projects/:projectId/features/:featureId", async (c) => {
    const loaded = await loadFeature(db, c.req.param("projectId"), c.req.param("featureId"), c.get("role"), c.get("userId"));
    if (!loaded) return c.json({ error: "Feature not found." }, 404);
    if (!canWriteProjects(c.get("role"))) {
      return c.json({ error: "You don't have permission to change features." }, 403);
    }
    const body = await readJson(c.req.raw);
    if (body instanceof Response) return body;
    const parsed = updateFeatureSchema.safeParse(body);
    if (!parsed.success) return c.json({ error: parsed.error.issues[0]?.message ?? "Invalid feature." }, 400);
    const assignee = await assigneeForWrite(db, parsed.data.assigneeId, "patch");
    if (!assignee.ok) return c.json({ error: assignee.error }, 400);
    const statusChanged = parsed.data.status !== undefined && parsed.data.status !== loaded.feature.status;
    const position = statusChanged
      ? await nextPosition(db, loaded.feature.projectId, parsed.data.status ?? loaded.feature.status)
      : undefined;

    const [updated] = await db
      .update(features)
      .set({
        title: parsed.data.title,
        description: blankToNull(parsed.data.description),
        status: parsed.data.status,
        priority: parsed.data.priority,
        targetDate: parsed.data.targetDate === undefined ? undefined : normalizeDate(parsed.data.targetDate),
        assigneeId: assignee.id,
        position,
        updatedAt: new Date(),
      })
      .where(eq(features.id, loaded.feature.id))
      .returning();
    await touchProject(db, loaded.feature.projectId);
    if (typeof assignee.id === "string" && assignee.id !== loaded.feature.assigneeId) {
      await notifier.featureAssigned({
        actorId: c.get("userId"),
        featureId: updated.id,
        assigneeId: assignee.id,
      });
    }
    if (statusChanged && parsed.data.status) {
      await notifier.featureStatus({
        actorId: c.get("userId"),
        featureId: updated.id,
        status: parsed.data.status,
      });
    }
    const name = await assigneeName(db, updated.assigneeId);
    const release = await releaseRef(db, updated.id, c.get("role"));
    return c.json({ feature: serializeFeature(updated, name, release) });
  });

  app.delete("/api/projects/:projectId/features/:featureId", async (c) => {
    const loaded = await loadFeature(db, c.req.param("projectId"), c.req.param("featureId"), c.get("role"), c.get("userId"));
    if (!loaded) return c.json({ error: "Feature not found." }, 404);
    if (!canWriteProjects(c.get("role"))) {
      return c.json({ error: "You don't have permission to delete features." }, 403);
    }
    await db.delete(features).where(eq(features.id, loaded.feature.id));
    await touchProject(db, loaded.feature.projectId);
    return c.body(null, 204);
  });

  app.post("/api/projects/:projectId/features/:featureId/archive", async (c) => {
    const loaded = await loadFeature(db, c.req.param("projectId"), c.req.param("featureId"), c.get("role"), c.get("userId"));
    if (!loaded) return c.json({ error: "Feature not found." }, 404);
    if (!canWriteProjects(c.get("role"))) return c.json({ error: "You don't have permission to archive features." }, 403);
    const now = new Date();
    await db.update(features).set({ archivedAt: now, updatedAt: now }).where(eq(features.id, loaded.feature.id));
    return c.json({ ok: true });
  });

  app.post("/api/projects/:projectId/features/:featureId/updates", async (c) => {
    const loaded = await loadFeature(db, c.req.param("projectId"), c.req.param("featureId"), c.get("role"), c.get("userId"));
    if (!loaded) return c.json({ error: "Feature not found." }, 404);
    if (!canWriteProjects(c.get("role"))) {
      return c.json({ error: "You don't have permission to post updates." }, 403);
    }
    const body = await readJson(c.req.raw);
    if (body instanceof Response) return body;
    const parsed = textBodySchema.safeParse(body);
    if (!parsed.success) return c.json({ error: parsed.error.issues[0]?.message ?? "Invalid update." }, 400);
    const now = new Date();
    const [created] = await db
      .insert(featureUpdates)
      .values({
        id: crypto.randomUUID(),
        featureId: loaded.feature.id,
        authorId: c.get("userId"),
        body: parsed.data.body,
        createdAt: now,
        updatedAt: now,
      })
      .returning();
    await db.update(features).set({ updatedAt: now }).where(eq(features.id, loaded.feature.id));
    await touchProject(db, loaded.feature.projectId);
    await notifier.featureUpdate({
      actorId: c.get("userId"),
      featureId: loaded.feature.id,
      excerpt: parsed.data.body,
    });
    const author = await authorName(db, created.authorId);
    return c.json({ update: serializeUpdate(created, author, loaded.feature.title) }, 201);
  });

  app.patch("/api/projects/:projectId/features/:featureId/updates/:updateId", async (c) => {
    const found = await findUpdate(db, c);
    if (found instanceof Response) return found;
    if (found.update.authorId !== c.get("userId")) {
      return c.json({ error: "You can only edit your own update." }, 403);
    }
    const body = await readJson(c.req.raw);
    if (body instanceof Response) return body;
    const parsed = textBodySchema.safeParse(body);
    if (!parsed.success) return c.json({ error: parsed.error.issues[0]?.message ?? "Invalid update." }, 400);
    const now = new Date();
    const [updated] = await db
      .update(featureUpdates)
      .set({ body: parsed.data.body, updatedAt: now })
      .where(eq(featureUpdates.id, found.update.id))
      .returning();
    return c.json({ update: serializeUpdate(updated, found.authorName, found.featureTitle) });
  });

  app.delete("/api/projects/:projectId/features/:featureId/updates/:updateId", async (c) => {
    const found = await findUpdate(db, c);
    if (found instanceof Response) return found;
    if (found.update.authorId !== c.get("userId") && c.get("role") !== "admin") {
      return c.json({ error: "You don't have permission to delete this update." }, 403);
    }
    await db.delete(featureUpdates).where(eq(featureUpdates.id, found.update.id));
    return c.body(null, 204);
  });

  app.post("/api/projects/:projectId/features/:featureId/updates/:updateId/archive", async (c) => {
    const found = await findUpdate(db, c);
    if (found instanceof Response) return found;
    if (found.update.authorId !== c.get("userId") && c.get("role") !== "admin") {
      return c.json({ error: "You don't have permission to archive this update." }, 403);
    }
    await db.update(featureUpdates).set({ archivedAt: new Date(), updatedAt: new Date() }).where(eq(featureUpdates.id, found.update.id));
    return c.json({ ok: true });
  });

  app.post("/api/projects/:projectId/features/:featureId/comments", async (c) => {
    const loaded = await loadFeature(db, c.req.param("projectId"), c.req.param("featureId"), c.get("role"), c.get("userId"));
    if (!loaded) return c.json({ error: "Feature not found." }, 404);
    const body = await readJson(c.req.raw);
    if (body instanceof Response) return body;
    const parsed = textBodySchema.safeParse(body);
    if (!parsed.success) return c.json({ error: parsed.error.issues[0]?.message ?? "Invalid comment." }, 400);
    const comment = await insertComment(db, {
      authorId: c.get("userId"),
      body: parsed.data.body,
      featureId: loaded.feature.id,
    });
    await notifier.comment({
      actorId: c.get("userId"),
      featureId: loaded.feature.id,
      excerpt: parsed.data.body,
    });
    return c.json({ comment }, 201);
  });

  app.post("/api/projects/:projectId/features/:featureId/updates/:updateId/comments", async (c) => {
    const found = await findUpdate(db, c);
    if (found instanceof Response) return found;
    const body = await readJson(c.req.raw);
    if (body instanceof Response) return body;
    const parsed = textBodySchema.safeParse(body);
    if (!parsed.success) return c.json({ error: parsed.error.issues[0]?.message ?? "Invalid comment." }, 400);
    const comment = await insertComment(db, {
      authorId: c.get("userId"),
      body: parsed.data.body,
      featureUpdateId: found.update.id,
    });
    await notifier.comment({
      actorId: c.get("userId"),
      featureId: found.update.featureId,
      updateId: found.update.id,
      excerpt: parsed.data.body,
    });
    return c.json({ comment }, 201);
  });

  app.patch("/api/comments/:commentId", async (c) => {
    const found = await findComment(db, c.req.param("commentId"), c.get("role"), c.get("userId"));
    if (!found) return c.json({ error: "Comment not found." }, 404);
    if (found.comment.authorId !== c.get("userId")) {
      return c.json({ error: "You can only edit your own comment." }, 403);
    }
    const body = await readJson(c.req.raw);
    if (body instanceof Response) return body;
    const parsed = textBodySchema.safeParse(body);
    if (!parsed.success) return c.json({ error: parsed.error.issues[0]?.message ?? "Invalid comment." }, 400);
    const [updated] = await db
      .update(comments)
      .set({ body: parsed.data.body, updatedAt: new Date() })
      .where(eq(comments.id, found.comment.id))
      .returning();
    return c.json({ comment: serializeComment(updated, found.authorName) });
  });

  app.delete("/api/comments/:commentId", async (c) => {
    const found = await findComment(db, c.req.param("commentId"), c.get("role"), c.get("userId"));
    if (!found) return c.json({ error: "Comment not found." }, 404);
    if (found.comment.authorId !== c.get("userId") && c.get("role") !== "admin") {
      return c.json({ error: "You don't have permission to delete this comment." }, 403);
    }
    await db.delete(comments).where(eq(comments.id, found.comment.id));
    return c.body(null, 204);
  });

  app.post("/api/comments/:commentId/archive", async (c) => {
    const found = await findComment(db, c.req.param("commentId"), c.get("role"), c.get("userId"));
    if (!found) return c.json({ error: "Comment not found." }, 404);
    if (found.comment.authorId !== c.get("userId") && c.get("role") !== "admin") {
      return c.json({ error: "You don't have permission to archive this comment." }, 403);
    }
    await db.update(comments).set({ archivedAt: new Date(), updatedAt: new Date() }).where(eq(comments.id, found.comment.id));
    return c.json({ ok: true });
  });
}

type FeatureDto = ReturnType<typeof serializeFeature>;

function serializeFeature(
  feature: typeof features.$inferSelect,
  assigneeName: string | null,
  release: FeatureReleaseRef | null = null,
) {
  return {
    id: feature.id,
    projectId: feature.projectId,
    title: feature.title,
    description: feature.description,
    status: feature.status as FeatureStatus,
    priority: feature.priority as FeaturePriority,
    targetDate: feature.targetDate,
    assigneeId: feature.assigneeId,
    assigneeName,
    position: feature.position,
    number: feature.number,
    release,
    createdAt: feature.createdAt.toISOString(),
    updatedAt: feature.updatedAt.toISOString(),
  };
}

function serializeUpdate(
  update: typeof featureUpdates.$inferSelect,
  authorName: string,
  featureTitle: string,
) {
  return {
    id: update.id,
    featureId: update.featureId,
    featureTitle,
    authorId: update.authorId,
    authorName,
    body: update.body,
    createdAt: update.createdAt.toISOString(),
    updatedAt: update.updatedAt.toISOString(),
  };
}

function serializeComment(comment: typeof comments.$inferSelect, authorName: string) {
  return {
    id: comment.id,
    authorId: comment.authorId,
    authorName,
    body: comment.body,
    featureId: comment.featureId,
    featureUpdateId: comment.featureUpdateId,
    createdAt: comment.createdAt.toISOString(),
    updatedAt: comment.updatedAt.toISOString(),
  };
}

function compareFeatures(a: FeatureDto, b: FeatureDto) {
  const rank = priorityRank[a.priority] - priorityRank[b.priority];
  if (rank !== 0) return rank;
  if (a.targetDate && b.targetDate && a.targetDate !== b.targetDate) {
    return a.targetDate < b.targetDate ? -1 : 1;
  }
  if (a.targetDate && !b.targetDate) return -1;
  if (!a.targetDate && b.targetDate) return 1;
  if (a.updatedAt !== b.updatedAt) return a.updatedAt < b.updatedAt ? 1 : -1;
  return a.title.localeCompare(b.title);
}

function emptyCounts(): Record<FeatureStatus, number> {
  return { backlog: 0, planned: 0, development: 0, testing: 0, ready: 0, released: 0 };
}

function isFeatureStatus(value: string): value is FeatureStatus {
  return (featureStatuses as readonly string[]).includes(value);
}

function normalizeDate(value: string | null | undefined) {
  if (value === undefined || value === null || value.trim() === "") return null;
  return value;
}

function feedLimit(c: Context) {
  const raw = Number(c.req.query("limit") ?? "12");
  if (!Number.isFinite(raw)) return 12;
  return Math.min(Math.max(Math.trunc(raw), 1), 50);
}

async function nextFeatureNumber(db: Database, projectId: string) {
  const rows = await db.select({ value: max(features.number) }).from(features).where(eq(features.projectId, projectId));
  return (rows[0]?.value ?? 0) + 1;
}

async function nextPosition(db: Database, projectId: string, status: FeatureStatus) {
  const rows = await db
    .select({ position: features.position })
    .from(features)
    .where(and(eq(features.projectId, projectId), eq(features.status, status)))
    .orderBy(desc(features.position))
    .limit(1);
  return (rows[0]?.position ?? -1) + 1;
}

export async function loadBoard(db: Database, projectId: string, role: UserRole) {
  const list = await loadFeatures(db, eq(features.projectId, projectId), role);
  return featureStatuses.map((status) => ({
    status,
    features: list.filter((feature) => feature.status === status).sort(compareBoard),
  }));
}

function compareBoard(a: FeatureDto, b: FeatureDto) {
  if (a.position !== b.position) return a.position - b.position;
  if (a.createdAt !== b.createdAt) return a.createdAt < b.createdAt ? -1 : 1;
  return a.id.localeCompare(b.id);
}

async function assigneeForWrite(db: Database, value: string | null | undefined, mode: "create" | "patch") {
  if (value === undefined) {
    return mode === "create" ? { ok: true as const, id: null } : { ok: true as const, id: undefined };
  }
  if (value === null || value.trim() === "") return { ok: true as const, id: null };
  const rows = await db
    .select({ id: users.id, role: users.role })
    .from(users)
    .where(eq(users.id, value))
    .limit(1);
  const person = rows[0];
  if (!person || (person.role !== "admin" && person.role !== "member")) {
    return { ok: false as const, error: "Assign a member or an admin." };
  }
  return { ok: true as const, id: person.id };
}

async function assigneeName(db: Database, assigneeId: string | null) {
  if (!assigneeId) return null;
  const rows = await db.select({ name: users.name }).from(users).where(eq(users.id, assigneeId)).limit(1);
  return rows[0]?.name ?? null;
}

async function authorName(db: Database, authorId: string) {
  const rows = await db.select({ name: users.name }).from(users).where(eq(users.id, authorId)).limit(1);
  return rows[0]?.name ?? "Member";
}

async function touchProject(db: Database, projectId: string) {
  await db.update(projects).set({ updatedAt: new Date() }).where(eq(projects.id, projectId));
}

async function loadFeatures(db: Database, where: SQL | undefined, role: UserRole) {
  const rows = await db
    .select({ feature: features, assigneeName: assigneeUser.name })
    .from(features)
    .leftJoin(assigneeUser, eq(features.assigneeId, assigneeUser.id))
    .where(where ? and(where, isNull(features.archivedAt)) : isNull(features.archivedAt))
    .orderBy(desc(features.updatedAt))
    .limit(500);
  const refs = await releasesForFeatures(
    db,
    rows.map((row) => row.feature.id),
    role,
  );
  return rows.map((row) => serializeFeature(row.feature, row.assigneeName, refs.get(row.feature.id) ?? null));
}

async function releaseRef(db: Database, featureId: string, role: UserRole) {
  const refs = await releasesForFeatures(db, [featureId], role);
  return refs.get(featureId) ?? null;
}

async function loadFeature(
  db: Database,
  projectId: string,
  featureId: string,
  role: SessionVariables["role"],
  userId: string,
) {
  const visible = await findVisibleProject(db, projectId, role, userId);
  if (!visible || !UUID_RE.test(featureId)) return null;
  const rows = await db
    .select({ feature: features, assigneeName: assigneeUser.name })
    .from(features)
    .leftJoin(assigneeUser, eq(features.assigneeId, assigneeUser.id))
    .where(and(eq(features.id, featureId), eq(features.projectId, visible.project.id)))
    .limit(1);
  const row = rows[0];
  if (!row) return null;
  return { feature: row.feature, dto: serializeFeature(row.feature, row.assigneeName) };
}

async function loadFeatureUpdates(db: Database, featureId: string) {
  const rows = await db
    .select({ update: featureUpdates, authorName: users.name, featureTitle: features.title })
    .from(featureUpdates)
    .innerJoin(users, eq(featureUpdates.authorId, users.id))
    .innerJoin(features, eq(featureUpdates.featureId, features.id))
    .where(and(eq(featureUpdates.featureId, featureId), isNull(featureUpdates.archivedAt)))
    .orderBy(desc(featureUpdates.createdAt))
    .limit(100);
  return rows.map((row) => serializeUpdate(row.update, row.authorName, row.featureTitle));
}

async function loadProjectUpdates(db: Database, projectId: string, limit: number) {
  const rows = await db
    .select({ update: featureUpdates, authorName: users.name, featureTitle: features.title })
    .from(featureUpdates)
    .innerJoin(features, eq(featureUpdates.featureId, features.id))
    .innerJoin(users, eq(featureUpdates.authorId, users.id))
    .where(and(eq(features.projectId, projectId), isNull(features.archivedAt), isNull(featureUpdates.archivedAt)))
    .orderBy(desc(featureUpdates.createdAt))
    .limit(limit);
  return rows.map((row) => serializeUpdate(row.update, row.authorName, row.featureTitle));
}

async function loadComments(db: Database, featureId: string, updateIds: string[]) {
  const where =
    updateIds.length > 0
      ? or(eq(comments.featureId, featureId), inArray(comments.featureUpdateId, updateIds))
      : eq(comments.featureId, featureId);
  const rows = await db
    .select({ comment: comments, authorName: users.name })
    .from(comments)
    .innerJoin(users, eq(comments.authorId, users.id))
    .where(and(where, isNull(comments.archivedAt)))
    .orderBy(asc(comments.createdAt))
    .limit(300);
  const featureComments = [];
  const byUpdate = new Map<string, ReturnType<typeof serializeComment>[]>();
  for (const row of rows) {
    const comment = serializeComment(row.comment, row.authorName);
    if (comment.featureUpdateId) {
      const list = byUpdate.get(comment.featureUpdateId) ?? [];
      list.push(comment);
      byUpdate.set(comment.featureUpdateId, list);
    } else {
      featureComments.push(comment);
    }
  }
  return { featureComments, byUpdate };
}

async function insertComment(
  db: Database,
  input: { authorId: string; body: string; featureId?: string; featureUpdateId?: string },
) {
  const now = new Date();
  const [created] = await db
    .insert(comments)
    .values({
      id: crypto.randomUUID(),
      authorId: input.authorId,
      body: input.body,
      featureId: input.featureId ?? null,
      featureUpdateId: input.featureUpdateId ?? null,
      createdAt: now,
      updatedAt: now,
    })
    .returning();
  const name = await authorName(db, created.authorId);
  return serializeComment(created, name);
}

async function findUpdate(db: Database, c: Context<Authed>) {
  const loaded = await loadFeature(
    db,
    c.req.param("projectId") ?? "",
    c.req.param("featureId") ?? "",
    c.get("role"),
    c.get("userId"),
  );
  if (!loaded) return c.json({ error: "Feature not found." }, 404);
  const updateId = c.req.param("updateId") ?? "";
  if (!UUID_RE.test(updateId)) return c.json({ error: "Update not found." }, 404);
  const rows = await db
    .select({ update: featureUpdates, authorName: users.name })
    .from(featureUpdates)
    .innerJoin(users, eq(featureUpdates.authorId, users.id))
    .where(and(eq(featureUpdates.id, updateId), eq(featureUpdates.featureId, loaded.feature.id)))
    .limit(1);
  const row = rows[0];
  if (!row) return c.json({ error: "Update not found." }, 404);
  return { update: row.update, authorName: row.authorName, featureTitle: loaded.feature.title };
}

async function findComment(db: Database, commentId: string, role: SessionVariables["role"], userId: string) {
  if (!UUID_RE.test(commentId)) return null;
  const rows = await db
    .select({ comment: comments, authorName: users.name })
    .from(comments)
    .innerJoin(users, eq(comments.authorId, users.id))
    .where(eq(comments.id, commentId))
    .limit(1);
  const row = rows[0];
  if (!row) return null;
  const projectId = await projectIdForComment(db, row.comment);
  if (!projectId) return null;
  const visible = await findVisibleProject(db, projectId, role, userId);
  if (!visible) return null;
  return row;
}

async function projectIdForComment(db: Database, comment: typeof comments.$inferSelect) {
  if (comment.featureId) {
    const rows = await db
      .select({ projectId: features.projectId })
      .from(features)
      .where(eq(features.id, comment.featureId))
      .limit(1);
    return rows[0]?.projectId ?? null;
  }
  if (comment.featureUpdateId) {
    const rows = await db
      .select({ projectId: features.projectId })
      .from(featureUpdates)
      .innerJoin(features, eq(featureUpdates.featureId, features.id))
      .where(eq(featureUpdates.id, comment.featureUpdateId))
      .limit(1);
    return rows[0]?.projectId ?? null;
  }
  return null;
}
