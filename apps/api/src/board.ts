import { features, projects, releaseFeatures, releases } from "@geeksja/db";
import { and, eq, isNull } from "drizzle-orm";
import type { Hono } from "hono";
import { z } from "zod";
import { findVisibleProject, readJson, UUID_RE, type SessionVariables } from "./access";
import type { Database } from "./db";
import type { Notifier } from "./notify";
import { canWriteProjects } from "./roles";
import { featureStatuses, loadBoard } from "./tracker";

type Authed = { Variables: SessionVariables };

const moveSchema = z.object({
  featureId: z.string().trim(),
  status: z.enum(featureStatuses),
  index: z.number().int().min(0, "That place on the board is not valid.").max(500),
  releaseId: z.string().trim().nullable().optional(),
});

export function registerBoard(app: Hono<Authed>, db: Database, notifier: Notifier) {
  app.get("/api/projects/:projectId/board", async (c) => {
    const visible = await findVisibleProject(db, c.req.param("projectId"), c.get("role"), c.get("userId"));
    if (!visible) return c.json({ error: "Project not found." }, 404);
    return c.json({
      project: { id: visible.project.id, name: visible.project.name, visibility: visible.project.visibility },
      columns: await loadBoard(db, visible.project.id, c.get("role")),
    });
  });

  app.post("/api/projects/:projectId/board/moves", async (c) => {
    const visible = await findVisibleProject(db, c.req.param("projectId"), c.get("role"), c.get("userId"));
    if (!visible) return c.json({ error: "Project not found." }, 404);
    if (!canWriteProjects(c.get("role"))) {
      return c.json({ error: "You don't have permission to move cards." }, 403);
    }
    const body = await readJson(c.req.raw);
    if (body instanceof Response) return body;
    const parsed = moveSchema.safeParse(body);
    if (!parsed.success) return c.json({ error: parsed.error.issues[0]?.message ?? "Invalid move." }, 400);
    if (!UUID_RE.test(parsed.data.featureId)) return c.json({ error: "Feature not found." }, 404);
    const releaseId = parsed.data.releaseId;
    if (releaseId !== undefined && releaseId !== null && !UUID_RE.test(releaseId)) {
      return c.json({ error: "Release not found." }, 404);
    }
    if (releaseId) {
      const found = await db
        .select({ id: releases.id })
        .from(releases)
        .where(and(eq(releases.id, releaseId), eq(releases.projectId, visible.project.id), isNull(releases.archivedAt)))
        .limit(1);
      if (!found[0]) return c.json({ error: "Release not found." }, 404);
    }

    const current = await db
      .select({ status: features.status })
      .from(features)
      .where(and(eq(features.id, parsed.data.featureId), eq(features.projectId, visible.project.id)))
      .limit(1);
    const moved = await moveCard(
      db,
      visible.project.id,
      parsed.data.featureId,
      parsed.data.status,
      parsed.data.index,
      releaseId,
    );
    if (!moved) return c.json({ error: "Feature not found." }, 404);
    await db.update(projects).set({ updatedAt: new Date() }).where(eq(projects.id, visible.project.id));
    if (current[0] && current[0].status !== parsed.data.status) {
      await notifier.featureStatus({
        actorId: c.get("userId"),
        featureId: parsed.data.featureId,
        status: parsed.data.status,
      });
    }
    return c.json({
      project: { id: visible.project.id, name: visible.project.name, visibility: visible.project.visibility },
      columns: await loadBoard(db, visible.project.id, c.get("role")),
    });
  });
}

async function moveCard(
  db: Database,
  projectId: string,
  featureId: string,
  status: (typeof featureStatuses)[number],
  index: number,
  releaseId?: string | null,
) {
  const rows = await db
    .select({
      id: features.id,
      status: features.status,
      position: features.position,
      createdAt: features.createdAt,
    })
    .from(features)
    .where(eq(features.projectId, projectId));
  const feature = rows.find((row) => row.id === featureId);
  if (!feature) return false;

  const columns = new Map<string, typeof rows>();
  for (const column of featureStatuses) columns.set(column, []);
  const ordered = [...rows].sort((a, b) => {
    if (a.position !== b.position) return a.position - b.position;
    if (a.createdAt.getTime() !== b.createdAt.getTime()) return a.createdAt.getTime() - b.createdAt.getTime();
    return a.id.localeCompare(b.id);
  });
  for (const row of ordered) columns.get(row.status)?.push(row);

  const source = columns.get(feature.status);
  if (!source) return false;
  const from = source.findIndex((row) => row.id === featureId);
  if (from < 0) return false;
  const [moved] = source.splice(from, 1);
  const destination = columns.get(status);
  if (!destination || !moved) return false;
  const at = Math.min(index, destination.length);
  destination.splice(at, 0, moved);

  const now = new Date();
  const affected = feature.status === status ? [status] : [feature.status, status];
  await db.transaction(async (tx) => {
    for (const column of affected) {
      const list = columns.get(column) ?? [];
      for (let place = 0; place < list.length; place += 1) {
        const item = list[place];
        if (!item) continue;
        await tx
          .update(features)
          .set({
            position: place,
            status: item.id === featureId ? status : undefined,
            updatedAt: item.id === featureId ? now : undefined,
          })
          .where(and(eq(features.id, item.id), eq(features.projectId, projectId)));
      }
    }
    if (releaseId !== undefined) {
      await tx.delete(releaseFeatures).where(eq(releaseFeatures.featureId, featureId));
      if (releaseId) await tx.insert(releaseFeatures).values({ releaseId, featureId });
    }
  });
  return true;
}
