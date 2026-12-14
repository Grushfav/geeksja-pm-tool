import * as schema from "@geeksja/db";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../src/app";
import type { Database } from "../src/db";
import { migrationsFolder } from "../src/paths";
import { createMemoryBucket } from "../src/storage";
import { grantAccess, openSession } from "./account";

const appUrl = "http://localhost";
const secret = "test-secret-test-secret-test-secret";

type Card = { id: string; title: string; status: string; position: number; release: { id: string } | null };
type Column = { status: string; features: Card[] };

let app: ReturnType<typeof createApp>;
let client: PGlite;
let database: Database;
let member: { cookie: string; id: string };
let admin: { cookie: string; id: string };
let viewer: { cookie: string; id: string };
let sharedId: string;
let internalId: string;

beforeAll(async () => {
  client = new PGlite();
  const db = drizzle(client, { schema });
  database = db as unknown as Database;
  await migrate(db, { migrationsFolder });
  app = createApp({
    db: database,
    store: createMemoryBucket(),
    appUrl,
    secret,
    adminEmails: ["owner@geeksja.com"],
  });
  member = await signUp("ada-board@geeksja.com", "member", "Ada");
  admin = await signUp("owner@geeksja.com", "client", "Owner");
  viewer = await signUp("client-board@geeksja.com", "client", "Client");
  expect(admin.id).toBeTruthy();
  sharedId = await createProject(member.cookie, "Shared board", "shared");
  internalId = await createProject(member.cookie, "Internal board", "internal");
  await grantAccess(database, sharedId, viewer.id, member.id);
});

afterAll(async () => {
  await client.close();
});

async function signUp(email: string, role: "member" | "client", name: string) {
  const session = await openSession(app, database, email, role, name, ["owner@geeksja.com"]);
  return { cookie: session.cookie, id: session.id };
}

async function createProject(cookie: string, name: string, visibility: "internal" | "shared") {
  const response = await app.request("/api/projects", {
    method: "POST",
    headers: jsonHeaders(cookie),
    body: JSON.stringify({ name, visibility, status: "active" }),
  });
  expect(response.status).toBe(201);
  return ((await response.json()) as { project: { id: string } }).project.id;
}

function jsonHeaders(cookie?: string) {
  const headers: Record<string, string> = { "content-type": "application/json", origin: appUrl };
  if (cookie) headers.cookie = cookie;
  return headers;
}

async function addFeature(projectId: string, title: string, status = "backlog") {
  const response = await app.request(`/api/projects/${projectId}/features`, {
    method: "POST",
    headers: jsonHeaders(member.cookie),
    body: JSON.stringify({ title, status, priority: "medium" }),
  });
  expect(response.status).toBe(201);
  return ((await response.json()) as { feature: Card }).feature;
}

async function board(projectId: string, cookie: string) {
  const response = await app.request(`/api/projects/${projectId}/board`, { headers: { cookie, origin: appUrl } });
  return { response, body: (await response.json()) as { columns?: Column[]; error?: string } };
}

function titles(columns: Column[] | undefined, status: string) {
  return columns?.find((column) => column.status === status)?.features.map((feature) => feature.title) ?? [];
}

async function move(projectId: string, cookie: string, featureId: string, status: string, index: number) {
  return app.request(`/api/projects/${projectId}/board/moves`, {
    method: "POST",
    headers: jsonHeaders(cookie),
    body: JSON.stringify({ featureId, status, index }),
  });
}

describe("kanban board", () => {
  it("rejects anonymous reads and moves", async () => {
    const feature = await addFeature(sharedId, "Anonymous card");
    const read = await app.request(`/api/projects/${sharedId}/board`);
    expect(read.status).toBe(401);
    const moved = await move(sharedId, "", feature.id, "planned", 0);
    expect(moved.status).toBe(401);
  });

  it("persists order inside a column and a move into another column", async () => {
    const projectId = await createProject(member.cookie, "Reorder me", "internal");
    const alpha = await addFeature(projectId, "Alpha");
    const beta = await addFeature(projectId, "Beta");
    const gamma = await addFeature(projectId, "Gamma");
    const planned = await addFeature(projectId, "Already planned", "planned");

    const initial = await board(projectId, member.cookie);
    expect(initial.response.status).toBe(200);
    expect(titles(initial.body.columns, "backlog")).toEqual(["Alpha", "Beta", "Gamma"]);
    expect(initial.body.columns?.find((column) => column.status === "backlog")?.features.map((card) => card.position)).toEqual([
      0, 1, 2,
    ]);

    const reordered = await move(projectId, member.cookie, gamma.id, "backlog", 0);
    expect(reordered.status).toBe(200);
    const afterReorder = (await reordered.json()) as { columns: Column[] };
    expect(titles(afterReorder.columns, "backlog")).toEqual(["Gamma", "Alpha", "Beta"]);

    const across = await move(projectId, member.cookie, alpha.id, "planned", 0);
    expect(across.status).toBe(200);
    const afterAcross = (await across.json()) as { columns: Column[] };
    expect(titles(afterAcross.columns, "backlog")).toEqual(["Gamma", "Beta"]);
    expect(titles(afterAcross.columns, "planned")).toEqual(["Alpha", "Already planned"]);
    expect(afterAcross.columns.find((column) => column.status === "planned")?.features[0]).toMatchObject({
      id: alpha.id,
      status: "planned",
      position: 0,
    });

    const clamped = await move(projectId, member.cookie, beta.id, "planned", 99);
    expect(clamped.status).toBe(200);
    const afterClamp = (await clamped.json()) as { columns: Column[] };
    expect(titles(afterClamp.columns, "planned")).toEqual(["Alpha", "Already planned", "Beta"]);

    const again = await board(projectId, member.cookie);
    expect(titles(again.body.columns, "backlog")).toEqual(["Gamma"]);
    expect(titles(again.body.columns, "planned")).toEqual(["Alpha", "Already planned", "Beta"]);
    expect(planned.status).toBe("planned");
  });

  it("moves a card onto another release and can clear that release", async () => {
    const projectId = await createProject(member.cookie, "Lane move", "internal");
    const card = await addFeature(projectId, "Ship me");
    const created = await app.request(`/api/projects/${projectId}/releases`, {
      method: "POST",
      headers: jsonHeaders(member.cookie),
      body: JSON.stringify({ version: "2.0.0", status: "scheduled" }),
    });
    expect(created.status).toBe(201);
    const releaseId = ((await created.json()) as { release: { id: string } }).release.id;
    const moved = await app.request(`/api/projects/${projectId}/board/moves`, {
      method: "POST",
      headers: jsonHeaders(member.cookie),
      body: JSON.stringify({ featureId: card.id, status: "planned", index: 0, releaseId }),
    });
    expect(moved.status).toBe(200);
    const placed = (await moved.json()) as { columns: Column[] };
    const onRelease = placed.columns.flatMap((column) => column.features).find((feature) => feature.id === card.id);
    expect(onRelease?.release).toMatchObject({ id: releaseId });
    const cleared = await app.request(`/api/projects/${projectId}/board/moves`, {
      method: "POST",
      headers: jsonHeaders(member.cookie),
      body: JSON.stringify({ featureId: card.id, status: "planned", index: 0, releaseId: null }),
    });
    expect(cleared.status).toBe(200);
    const loose = (await cleared.json()) as { columns: Column[] };
    const offRelease = loose.columns.flatMap((column) => column.features).find((feature) => feature.id === card.id);
    expect(offRelease?.release).toBeNull();
  });

  it("puts a feature at the end of a column when its status changes", async () => {
    const projectId = await createProject(member.cookie, "Status append", "internal");
    const first = await addFeature(projectId, "First", "planned");
    const second = await addFeature(projectId, "Second");
    const patched = await app.request(`/api/projects/${projectId}/features/${second.id}`, {
      method: "PATCH",
      headers: jsonHeaders(member.cookie),
      body: JSON.stringify({ status: "planned" }),
    });
    expect(patched.status).toBe(200);
    const loaded = await board(projectId, member.cookie);
    expect(titles(loaded.body.columns, "planned")).toEqual(["First", "Second"]);
    expect(titles(loaded.body.columns, "backlog")).toEqual([]);
    expect(first.title).toBe("First");
  });

  it("lets a client read a shared board and blocks moves", async () => {
    const feature = await addFeature(sharedId, "Client visible");
    const read = await board(sharedId, viewer.cookie);
    expect(read.response.status).toBe(200);
    expect(titles(read.body.columns, "backlog")).toContain("Client visible");

    const denied = await move(sharedId, viewer.cookie, feature.id, "development", 0);
    expect(denied.status).toBe(403);
    const after = await board(sharedId, member.cookie);
    const card = after.body.columns
      ?.flatMap((column) => column.features)
      .find((item) => item.id === feature.id);
    expect(card?.status).toBe("backlog");
  });

  it("hides an internal board from a client", async () => {
    const feature = await addFeature(internalId, "Secret card");
    const read = await board(internalId, viewer.cookie);
    expect(read.response.status).toBe(404);
    const denied = await move(internalId, viewer.cookie, feature.id, "planned", 0);
    expect(denied.status).toBe(404);
  });

  it("rejects a missing feature, a foreign feature, and a bad move", async () => {
    const other = await createProject(member.cookie, "Other board", "internal");
    const foreign = await addFeature(other, "Lives elsewhere");
    const missing = await move(sharedId, member.cookie, foreign.id, "planned", 0);
    expect(missing.status).toBe(404);

    const badStatus = await move(sharedId, member.cookie, foreign.id, "shipped", 0);
    expect(badStatus.status).toBe(400);
    const badIndex = await move(sharedId, member.cookie, foreign.id, "planned", -1);
    expect(badIndex.status).toBe(400);

    const still = await board(other, member.cookie);
    expect(titles(still.body.columns, "backlog")).toEqual(["Lives elsewhere"]);
  });

  it("lets an admin move a card", async () => {
    const projectId = await createProject(member.cookie, "Admin board", "shared");
    const feature = await addFeature(projectId, "Admin moves this");
    const moved = await move(projectId, admin.cookie, feature.id, "ready", 0);
    expect(moved.status).toBe(200);
    const loaded = await board(projectId, admin.cookie);
    expect(titles(loaded.body.columns, "ready")).toEqual(["Admin moves this"]);
  });
});
