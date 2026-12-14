import {
  features,
  projects,
  releaseFeatures,
  releaseTickets,
  releases,
  tickets,
  users,
  type releaseStatus,
  type UserRole,
} from "@geeksja/db";
import { and, desc, eq, inArray, isNull } from "drizzle-orm";
import type { Hono, MiddlewareHandler } from "hono";
import { z } from "zod";
import { blankToNull, findVisibleProject, readJson, UUID_RE, type SessionVariables } from "./access";
import type { Database } from "./db";
import type { Notifier } from "./notify";
import { generateReleaseNotes } from "./release-notes";
import { canWriteProjects } from "./roles";

export const releaseStatuses = ["draft", "scheduled", "released"] as const;
type ReleaseStatus = (typeof releaseStatus.enumValues)[number];

export type FeatureReleaseRef = {
  id: string;
  version: string;
  name: string | null;
  status: ReleaseStatus;
};

const versionSchema = z
  .string()
  .trim()
  .min(1, "Add a version, like 1.4.0.")
  .max(40, "Version is too long.")
  .regex(/^[A-Za-z0-9][A-Za-z0-9.+_-]*$/, "Use a version like 1.4.0.");

const isoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Use a date like 2026-06-01.")
  .refine((value) => {
    const [year, month, day] = value.split("-").map(Number);
    const date = new Date(Date.UTC(year, month - 1, day));
    return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
  }, "That date is not valid.");

const optionalDate = z.union([isoDate, z.literal(""), z.null()]).optional();
const idList = z.array(z.string()).max(200).optional();

const releaseFields = z.object({
  version: versionSchema.optional(),
  name: z.union([z.string().trim().max(120, "Name must be 120 characters or fewer."), z.literal(""), z.null()]).optional(),
  releaseDate: optionalDate,
  status: z.enum(releaseStatuses).optional(),
  notes: z.string().max(40000, "Notes are too long.").optional(),
  featureIds: idList,
  ticketIds: idList,
});

const createReleaseSchema = releaseFields.refine((value) => Boolean(value.version), {
  message: "Add a version, like 1.4.0.",
});

const updateReleaseSchema = releaseFields.refine((value) => Object.values(value).some((item) => item !== undefined), {
  message: "Provide a field to update.",
});

const notesSchema = z.object({
  featureIds: idList,
  ticketIds: idList,
});

type Authed = { Variables: SessionVariables };
type ReleaseRow = typeof releases.$inferSelect;

export function registerReleases(
  app: Hono<Authed>,
  db: Database,
  guard: MiddlewareHandler<Authed>,
  notifier: Notifier,
) {
  app.use("/api/releases", guard);

  app.get("/api/releases", async (c) => {
    if (!canWriteProjects(c.get("role"))) {
      return c.json({ error: "The releases overview is for members." }, 403);
    }
    const rows = await db
      .select({
        release: releases,
        projectName: projects.name,
        visibility: projects.visibility,
        authorName: users.name,
      })
      .from(releases)
      .innerJoin(projects, eq(releases.projectId, projects.id))
      .innerJoin(users, eq(releases.authorId, users.id))
      .where(isNull(releases.archivedAt))
      .orderBy(desc(releases.createdAt))
      .limit(200);
    const list = rows
      .map((row) => ({
        ...serializeRelease(row.release, row.authorName),
        projectName: row.projectName,
        visibility: row.visibility,
      }))
      .sort(compareReleases);
    return c.json({ releases: list });
  });

  app.post("/api/projects/:projectId/releases/notes", async (c) => {
    const visible = await findVisibleProject(db, c.req.param("projectId"), c.get("role"), c.get("userId"));
    if (!visible) return c.json({ error: "Project not found." }, 404);
    if (!canWriteProjects(c.get("role"))) {
      return c.json({ error: "You don't have permission to draft release notes." }, 403);
    }
    const body = await readJson(c.req.raw);
    if (body instanceof Response) return body;
    const parsed = notesSchema.safeParse(body);
    if (!parsed.success) return c.json({ error: parsed.error.issues[0]?.message ?? "Invalid notes request." }, 400);
    const featureIds = await idsOnProject(db, visible.project.id, "feature", parsed.data.featureIds ?? []);
    if (!featureIds) return c.json({ error: "Choose features from this project." }, 400);
    const ticketIds = await idsOnProject(db, visible.project.id, "ticket", parsed.data.ticketIds ?? []);
    if (!ticketIds) return c.json({ error: "Choose tickets from this project." }, 400);
    const notes = await draftNotes(db, featureIds, ticketIds);
    return c.json({ notes });
  });

  app.get("/api/projects/:projectId/releases", async (c) => {
    const visible = await findVisibleProject(db, c.req.param("projectId"), c.get("role"), c.get("userId"));
    if (!visible) return c.json({ error: "Project not found." }, 404);
    const rows = await db
      .select({ release: releases, authorName: users.name })
      .from(releases)
      .innerJoin(users, eq(releases.authorId, users.id))
      .where(and(eq(releases.projectId, visible.project.id), isNull(releases.archivedAt)))
      .orderBy(desc(releases.createdAt));
    const list = rows
      .map((row) => serializeRelease(row.release, row.authorName))
      .filter((release) => c.get("role") !== "client" || release.status === "released")
      .sort(compareReleases);
    return c.json({
      project: { id: visible.project.id, name: visible.project.name, visibility: visible.project.visibility },
      releases: list,
    });
  });

  app.post("/api/projects/:projectId/releases", async (c) => {
    const visible = await findVisibleProject(db, c.req.param("projectId"), c.get("role"), c.get("userId"));
    if (!visible) return c.json({ error: "Project not found." }, 404);
    if (!canWriteProjects(c.get("role"))) {
      return c.json({ error: "You don't have permission to add releases." }, 403);
    }
    const body = await readJson(c.req.raw);
    if (body instanceof Response) return body;
    const parsed = createReleaseSchema.safeParse(body);
    if (!parsed.success) return c.json({ error: parsed.error.issues[0]?.message ?? "Invalid release." }, 400);
    if (!parsed.data.version) return c.json({ error: "Add a version, like 1.4.0." }, 400);
    const featureIds = await idsOnProject(db, visible.project.id, "feature", parsed.data.featureIds ?? []);
    if (!featureIds) return c.json({ error: "Choose features from this project." }, 400);
    const ticketIds = await idsOnProject(db, visible.project.id, "ticket", parsed.data.ticketIds ?? []);
    if (!ticketIds) return c.json({ error: "Choose tickets from this project." }, 400);

    const now = new Date();
    const status = parsed.data.status ?? "draft";
    const id = crypto.randomUUID();
    const releaseDate = status === "released" ? normalizeDate(parsed.data.releaseDate) ?? utcDay(now) : normalizeDate(parsed.data.releaseDate);
    try {
      await db.transaction(async (tx) => {
        await tx.insert(releases).values({
          id,
          projectId: visible.project.id,
          authorId: c.get("userId"),
          version: parsed.data.version as string,
          name: blankToNull(parsed.data.name ?? undefined) ?? null,
          releaseDate,
          status,
          notes: normalizeNotes(parsed.data.notes),
          releasedAt: status === "released" ? now : null,
          createdAt: now,
          updatedAt: now,
        });
        await replaceLinks(tx, id, featureIds, ticketIds);
        if (status === "released") await shipFeatures(tx, visible.project.id, featureIds, now);
      });
    } catch (error) {
      if (isVersionConflict(error)) return c.json({ error: "This project already has that version." }, 409);
      throw error;
    }
    await touchProject(db, visible.project.id);
    if (status === "released") {
      await notifier.releasePublished({
        actorId: c.get("userId"),
        projectId: visible.project.id,
        releaseId: id,
        version: parsed.data.version,
        name: blankToNull(parsed.data.name ?? undefined) ?? null,
      });
    }
    const detail = await loadRelease(db, visible.project.id, id, c.get("role"));
    return c.json(detail, 201);
  });

  app.get("/api/projects/:projectId/releases/:releaseId", async (c) => {
    const visible = await findVisibleProject(db, c.req.param("projectId"), c.get("role"), c.get("userId"));
    if (!visible) return c.json({ error: "Project not found." }, 404);
    const detail = await loadRelease(db, visible.project.id, c.req.param("releaseId"), c.get("role"));
    if (!detail) return c.json({ error: "Release not found." }, 404);
    return c.json(detail);
  });

  app.patch("/api/projects/:projectId/releases/:releaseId", async (c) => {
    const visible = await findVisibleProject(db, c.req.param("projectId"), c.get("role"), c.get("userId"));
    if (!visible) return c.json({ error: "Project not found." }, 404);
    if (!canWriteProjects(c.get("role"))) {
      return c.json({ error: "You don't have permission to change releases." }, 403);
    }
    const existing = await findRelease(db, visible.project.id, c.req.param("releaseId"));
    if (!existing) return c.json({ error: "Release not found." }, 404);
    const body = await readJson(c.req.raw);
    if (body instanceof Response) return body;
    const parsed = updateReleaseSchema.safeParse(body);
    if (!parsed.success) return c.json({ error: parsed.error.issues[0]?.message ?? "Invalid release." }, 400);
    const featureIds =
      parsed.data.featureIds === undefined
        ? undefined
        : await idsOnProject(db, visible.project.id, "feature", parsed.data.featureIds);
    if (featureIds === null) return c.json({ error: "Choose features from this project." }, 400);
    const ticketIds =
      parsed.data.ticketIds === undefined
        ? undefined
        : await idsOnProject(db, visible.project.id, "ticket", parsed.data.ticketIds);
    if (ticketIds === null) return c.json({ error: "Choose tickets from this project." }, 400);

    const now = new Date();
    const status = parsed.data.status ?? existing.status;
    const publishing = status === "released" && existing.status !== "released";
    const requestedDate =
      parsed.data.releaseDate === undefined ? existing.releaseDate : normalizeDate(parsed.data.releaseDate);
    const releaseDate = status === "released" && !requestedDate ? utcDay(now) : requestedDate;
    const name =
      parsed.data.name === undefined
        ? existing.name
        : typeof parsed.data.name === "string"
          ? blankToNull(parsed.data.name) ?? null
          : null;
    const version = parsed.data.version ?? existing.version;
    try {
      await db.transaction(async (tx) => {
        await tx
          .update(releases)
          .set({
            version,
            name,
            releaseDate,
            status,
            notes: parsed.data.notes === undefined ? existing.notes : normalizeNotes(parsed.data.notes),
            releasedAt: status === "released" ? existing.releasedAt ?? now : existing.releasedAt,
            updatedAt: now,
          })
          .where(eq(releases.id, existing.id));
        await replaceLinks(tx, existing.id, featureIds, ticketIds);
        if (status === "released") {
          const linked = featureIds ?? (await linkedFeatureIds(tx, existing.id));
          await shipFeatures(tx, visible.project.id, linked, now);
        }
      });
    } catch (error) {
      if (isVersionConflict(error)) return c.json({ error: "This project already has that version." }, 409);
      throw error;
    }
    await touchProject(db, visible.project.id);
    if (publishing) {
      await notifier.releasePublished({
        actorId: c.get("userId"),
        projectId: visible.project.id,
        releaseId: existing.id,
        version,
        name,
      });
    }
    const detail = await loadRelease(db, visible.project.id, existing.id, c.get("role"));
    return c.json(detail);
  });

  app.delete("/api/projects/:projectId/releases/:releaseId", async (c) => {
    const visible = await findVisibleProject(db, c.req.param("projectId"), c.get("role"), c.get("userId"));
    if (!visible) return c.json({ error: "Project not found." }, 404);
    if (!canWriteProjects(c.get("role"))) {
      return c.json({ error: "You don't have permission to delete releases." }, 403);
    }
    const existing = await findRelease(db, visible.project.id, c.req.param("releaseId"));
    if (!existing) return c.json({ error: "Release not found." }, 404);
    await db.delete(releases).where(eq(releases.id, existing.id));
    await touchProject(db, visible.project.id);
    return c.body(null, 204);
  });

  app.post("/api/projects/:projectId/releases/:releaseId/archive", async (c) => {
    const visible = await findVisibleProject(db, c.req.param("projectId"), c.get("role"), c.get("userId"));
    if (!visible) return c.json({ error: "Project not found." }, 404);
    if (!canWriteProjects(c.get("role"))) return c.json({ error: "You don't have permission to archive releases." }, 403);
    const existing = await findRelease(db, visible.project.id, c.req.param("releaseId"));
    if (!existing) return c.json({ error: "Release not found." }, 404);
    await db.update(releases).set({ archivedAt: new Date(), updatedAt: new Date() }).where(eq(releases.id, existing.id));
    await touchProject(db, visible.project.id);
    return c.json({ ok: true });
  });
}

export async function releasesForFeatures(db: Database, featureIds: string[], role: UserRole) {
  const map = new Map<string, FeatureReleaseRef>();
  const ids = [...new Set(featureIds)].filter((id) => UUID_RE.test(id));
  if (ids.length === 0) return map;
  const rows = await db
    .select({
      featureId: releaseFeatures.featureId,
      id: releases.id,
      version: releases.version,
      name: releases.name,
      status: releases.status,
      releaseDate: releases.releaseDate,
      releasedAt: releases.releasedAt,
      createdAt: releases.createdAt,
    })
    .from(releaseFeatures)
    .innerJoin(releases, eq(releaseFeatures.releaseId, releases.id))
    .where(and(inArray(releaseFeatures.featureId, ids), isNull(releases.archivedAt)));
  const best = new Map<string, (typeof rows)[number]>();
  for (const row of rows) {
    if (role === "client" && row.status !== "released") continue;
    const current = best.get(row.featureId);
    if (!current || releaseWins(row, current)) best.set(row.featureId, row);
  }
  for (const [featureId, row] of best) {
    map.set(featureId, {
      id: row.id,
      version: row.version,
      name: row.name,
      status: row.status,
    });
  }
  return map;
}

function releaseWins(
  candidate: { status: ReleaseStatus; releasedAt: Date | null; releaseDate: string | null; createdAt: Date },
  current: { status: ReleaseStatus; releasedAt: Date | null; releaseDate: string | null; createdAt: Date },
) {
  const candidateShipped = candidate.status === "released" ? 1 : 0;
  const currentShipped = current.status === "released" ? 1 : 0;
  if (candidateShipped !== currentShipped) return candidateShipped > currentShipped;
  const candidateStamp = candidate.releasedAt?.getTime() ?? 0;
  const currentStamp = current.releasedAt?.getTime() ?? 0;
  if (candidateStamp !== currentStamp) return candidateStamp > currentStamp;
  const candidateDate = candidate.releaseDate ?? "";
  const currentDate = current.releaseDate ?? "";
  if (candidateDate !== currentDate) return candidateDate > currentDate;
  return candidate.createdAt.getTime() > current.createdAt.getTime();
}

async function draftNotes(db: Database, featureIds: string[], ticketIds: string[]) {
  const featureRows =
    featureIds.length === 0
      ? []
      : await db
          .select({ title: features.title, description: features.description })
          .from(features)
          .where(inArray(features.id, featureIds));
  const ticketRows =
    ticketIds.length === 0
      ? []
      : await db
          .select({ title: tickets.title, type: tickets.type })
          .from(tickets)
          .where(inArray(tickets.id, ticketIds));
  return generateReleaseNotes({
    features: featureRows,
    tickets: ticketRows.map((ticket) => ({ title: ticket.title, type: ticket.type })),
  });
}

async function loadRelease(db: Database, projectId: string, releaseId: string, role: UserRole) {
  const release = await findRelease(db, projectId, releaseId);
  if (!release) return null;
  if (role === "client" && release.status !== "released") return null;
  const author = await db.select({ name: users.name }).from(users).where(eq(users.id, release.authorId)).limit(1);
  const linkedFeatures = await db
    .select({
      id: features.id,
      title: features.title,
      status: features.status,
      description: features.description,
    })
    .from(releaseFeatures)
    .innerJoin(features, eq(releaseFeatures.featureId, features.id))
    .where(eq(releaseFeatures.releaseId, release.id));
  const linkedTickets = await db
    .select({
      id: tickets.id,
      title: tickets.title,
      type: tickets.type,
      status: tickets.status,
    })
    .from(releaseTickets)
    .innerJoin(tickets, eq(releaseTickets.ticketId, tickets.id))
    .where(eq(releaseTickets.releaseId, release.id));
  return {
    release: {
      ...serializeRelease(release, author[0]?.name ?? "Member"),
      featureIds: linkedFeatures.map((feature) => feature.id),
      ticketIds: linkedTickets.map((ticket) => ticket.id),
    },
    features: linkedFeatures.sort((a, b) => a.title.localeCompare(b.title)),
    tickets: linkedTickets.sort((a, b) => a.title.localeCompare(b.title)),
  };
}

async function findRelease(db: Database, projectId: string, releaseId: string) {
  if (!UUID_RE.test(releaseId)) return null;
  const rows = await db
    .select()
    .from(releases)
    .where(and(eq(releases.id, releaseId), eq(releases.projectId, projectId)))
    .limit(1);
  return rows[0] ?? null;
}

async function idsOnProject(db: Database, projectId: string, kind: "feature" | "ticket", ids: string[]) {
  const unique = [...new Set(ids)];
  if (unique.some((id) => !UUID_RE.test(id))) return null;
  if (unique.length === 0) return [];
  const rows =
    kind === "feature"
      ? await db
          .select({ id: features.id })
          .from(features)
          .where(and(eq(features.projectId, projectId), inArray(features.id, unique)))
      : await db
          .select({ id: tickets.id })
          .from(tickets)
          .where(and(eq(tickets.projectId, projectId), inArray(tickets.id, unique)));
  if (rows.length !== unique.length) return null;
  return unique;
}

async function replaceLinks(
  db: Database,
  releaseId: string,
  featureIds: string[] | undefined,
  ticketIds: string[] | undefined,
) {
  if (featureIds) {
    await db.delete(releaseFeatures).where(eq(releaseFeatures.releaseId, releaseId));
    if (featureIds.length > 0) {
      await db.insert(releaseFeatures).values(featureIds.map((featureId) => ({ releaseId, featureId })));
    }
  }
  if (ticketIds) {
    await db.delete(releaseTickets).where(eq(releaseTickets.releaseId, releaseId));
    if (ticketIds.length > 0) {
      await db.insert(releaseTickets).values(ticketIds.map((ticketId) => ({ releaseId, ticketId })));
    }
  }
}

async function linkedFeatureIds(db: Database, releaseId: string) {
  const rows = await db
    .select({ featureId: releaseFeatures.featureId })
    .from(releaseFeatures)
    .where(eq(releaseFeatures.releaseId, releaseId));
  return rows.map((row) => row.featureId);
}

async function shipFeatures(db: Database, projectId: string, featureIds: string[], now: Date) {
  if (featureIds.length === 0) return;
  const rows = await db
    .select({ id: features.id, status: features.status })
    .from(features)
    .where(and(eq(features.projectId, projectId), inArray(features.id, featureIds)));
  const moving = rows.filter((row) => row.status !== "released");
  if (moving.length === 0) return;
  const top = await db
    .select({ position: features.position })
    .from(features)
    .where(and(eq(features.projectId, projectId), eq(features.status, "released")))
    .orderBy(desc(features.position))
    .limit(1);
  let position = (top[0]?.position ?? -1) + 1;
  for (const row of moving) {
    await db
      .update(features)
      .set({ status: "released", position, updatedAt: now })
      .where(and(eq(features.id, row.id), eq(features.projectId, projectId)));
    position += 1;
  }
}

function serializeRelease(release: ReleaseRow, authorName: string) {
  return {
    id: release.id,
    projectId: release.projectId,
    version: release.version,
    name: release.name,
    releaseDate: release.releaseDate,
    status: release.status,
    notes: release.notes,
    releasedAt: release.releasedAt ? release.releasedAt.toISOString() : null,
    authorId: release.authorId,
    authorName,
    createdAt: release.createdAt.toISOString(),
    updatedAt: release.updatedAt.toISOString(),
  };
}

function compareReleases(
  a: { releaseDate: string | null; releasedAt: string | null; createdAt: string; version: string },
  b: { releaseDate: string | null; releasedAt: string | null; createdAt: string; version: string },
) {
  const aKey = a.releaseDate ?? a.releasedAt?.slice(0, 10) ?? a.createdAt.slice(0, 10);
  const bKey = b.releaseDate ?? b.releasedAt?.slice(0, 10) ?? b.createdAt.slice(0, 10);
  if (aKey !== bKey) return aKey < bKey ? 1 : -1;
  if (a.createdAt !== b.createdAt) return a.createdAt < b.createdAt ? 1 : -1;
  return b.version.localeCompare(a.version, undefined, { numeric: true });
}

function normalizeDate(value: string | null | undefined) {
  if (value === undefined || value === null || value.trim() === "") return null;
  return value;
}

function normalizeNotes(value: string | undefined) {
  if (!value) return "";
  const trimmed = value.replace(/\r\n/g, "\n").trim();
  return trimmed;
}

function utcDay(date: Date) {
  return date.toISOString().slice(0, 10);
}

function isVersionConflict(error: unknown) {
  let current: unknown = error;
  for (let depth = 0; depth < 5 && current; depth += 1) {
    if (typeof current === "object" && current && "code" in current && current.code === "23505") return true;
    if (current instanceof Error && current.message.includes("releases_project_version")) return true;
    current = typeof current === "object" && current && "cause" in current ? current.cause : null;
  }
  return false;
}

async function touchProject(db: Database, projectId: string) {
  await db.update(projects).set({ updatedAt: new Date() }).where(eq(projects.id, projectId));
}
