import { projects, users, type UserRole } from "@geeksja/db";
import { eq } from "drizzle-orm";
import type { Database } from "./db";

export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export type SessionVariables = {
  userId: string;
  role: UserRole;
};

export async function readJson(request: Request) {
  try {
    return (await request.json()) as unknown;
  } catch {
    return Response.json({ error: "Expected JSON." }, { status: 400 });
  }
}

export function blankToNull(value: string | undefined) {
  if (value === undefined) return undefined;
  const trimmed = value.trim();
  return trimmed.length ? trimmed : null;
}

export async function findVisibleProject(db: Database, id: string, role: UserRole) {
  if (!UUID_RE.test(id)) return null;
  const rows = await db
    .select({ project: projects, ownerName: users.name })
    .from(projects)
    .innerJoin(users, eq(projects.ownerId, users.id))
    .where(eq(projects.id, id))
    .limit(1);
  const row = rows[0];
  if (!row) return null;
  if (role === "client" && row.project.visibility !== "shared") return null;
  return row;
}
