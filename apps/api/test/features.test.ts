import * as schema from "@geeksja/db";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../src/app";
import type { Database } from "../src/db";
import { migrationsFolder } from "../src/paths";
import { createMemoryBucket } from "../src/storage";

const appUrl = "http://localhost";
const secret = "test-secret-test-secret-test-secret";

type Feature = {
  id: string;
  title: string;
  status: string;
  priority: string;
  targetDate: string | null;
  assigneeId: string | null;
  assigneeName: string | null;
  description: string | null;
};

type Update = { id: string; body: string; featureTitle: string; authorName: string };
type Comment = { id: string; body: string; authorId: string; featureId: string | null; featureUpdateId: string | null };

let app: ReturnType<typeof createApp>;
let client: PGlite;
let member: { cookie: string; id: string };
let colleague: { cookie: string; id: string };
let viewer: { cookie: string; id: string };
let admin: { cookie: string; id: string };
let sharedId: string;
let internalId: string;

beforeAll(async () => {
  client = new PGlite();
  const db = drizzle(client, { schema });
  await migrate(db, { migrationsFolder });
  app = createApp({
    db: db as unknown as Database,
    store: createMemoryBucket(),
    appUrl,
    secret,
    adminEmails: ["owner@geeksja.com"],
  });

  member = await signUp("ada@geeksja.com", "member", "Ada");
  colleague = await signUp("grace@geeksja.com", "member", "Grace");
  viewer = await signUp("client@geeksja.com", "client", "Client");
  admin = await signUp("owner@geeksja.com", "client", "Owner");
  expect(admin.id).toBeTruthy();

  sharedId = await createProject(member.cookie, "Shared portal", "shared");
  internalId = await createProject(member.cookie, "Internal ledger", "internal");
});

afterAll(async () => {
  await client.close();
});

function cookieHeader(response: Response) {
  const cookies = typeof response.headers.getSetCookie === "function" ? response.headers.getSetCookie() : [];
  return cookies.map((cookie) => cookie.split(";")[0]).join("; ");
}

async function signUp(email: string, role: "member" | "client", name: string) {
  const response = await app.request("/api/auth/sign-up/email", {
    method: "POST",
    headers: { "content-type": "application/json", origin: appUrl },
    body: JSON.stringify({ email, password: "password123", name, role }),
  });
  const body = (await response.json()) as { user?: { id?: string; role?: string } };
  expect(response.status, JSON.stringify(body)).toBe(200);
  const cookie = cookieHeader(response);
  const session = await app.request("/api/auth/get-session", { headers: { cookie, origin: appUrl } });
  const sessionBody = (await session.json()) as { user: { id: string; role: string } };
  return { cookie, id: sessionBody.user.id, role: sessionBody.user.role };
}

async function createProject(cookie: string, name: string, visibility: "internal" | "shared") {
  const response = await app.request("/api/projects", {
    method: "POST",
    headers: { "content-type": "application/json", cookie, origin: appUrl },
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

describe("feature tracker", () => {
  it("rejects anonymous reads and writes", async () => {
    const list = await app.request(`/api/projects/${sharedId}/features`);
    expect(list.status).toBe(401);
    const created = await app.request(`/api/projects/${sharedId}/features`, {
      method: "POST",
      headers: jsonHeaders(),
      body: JSON.stringify({ title: "Hidden" }),
    });
    expect(created.status).toBe(401);
    const roadmap = await app.request("/api/roadmap");
    expect(roadmap.status).toBe(401);
    const projectRoadmap = await app.request(`/api/projects/${sharedId}/roadmap`);
    expect(projectRoadmap.status).toBe(401);
    const comment = await app.request("/api/comments/00000000-0000-4000-8000-000000000000", { method: "DELETE" });
    expect(comment.status).toBe(401);
  });

  it("lets a member create, edit, list, and delete a feature", async () => {
    const created = await app.request(`/api/projects/${sharedId}/features`, {
      method: "POST",
      headers: jsonHeaders(member.cookie),
      body: JSON.stringify({
        title: "Offline drafts",
        description: "Save a draft without a connection.",
        status: "development",
        priority: "high",
        targetDate: "2026-06-01",
        assigneeId: member.id,
      }),
    });
    expect(created.status).toBe(201);
    const feature = ((await created.json()) as { feature: Feature }).feature;
    expect(feature.priority).toBe("high");
    expect(feature.targetDate).toBe("2026-06-01");
    expect(feature.assigneeId).toBe(member.id);
    expect(feature.assigneeName).toBe("Ada");
    expect(feature.status).toBe("development");

    const list = await app.request(`/api/projects/${sharedId}/features?status=development`, {
      headers: { cookie: member.cookie },
    });
    const titles = ((await list.json()) as { features: Feature[] }).features.map((item) => item.title);
    expect(titles).toContain("Offline drafts");

    const updated = await app.request(`/api/projects/${sharedId}/features/${feature.id}`, {
      method: "PATCH",
      headers: jsonHeaders(member.cookie),
      body: JSON.stringify({ status: "testing", priority: "urgent", assigneeId: null, targetDate: null }),
    });
    expect(updated.status).toBe(200);
    const edited = ((await updated.json()) as { feature: Feature }).feature;
    expect(edited.status).toBe("testing");
    expect(edited.priority).toBe("urgent");
    expect(edited.assigneeId).toBeNull();
    expect(edited.targetDate).toBeNull();

    const removed = await app.request(`/api/projects/${sharedId}/features/${feature.id}`, {
      method: "DELETE",
      headers: jsonHeaders(member.cookie),
    });
    expect(removed.status).toBe(204);
    const missing = await app.request(`/api/projects/${sharedId}/features/${feature.id}`, {
      headers: { cookie: member.cookie },
    });
    expect(missing.status).toBe(404);
  });

  it("orders features by priority and then target date", async () => {
    const projectId = await createProject(member.cookie, "Sort order", "internal");
    await app.request(`/api/projects/${projectId}/features`, {
      method: "POST",
      headers: jsonHeaders(member.cookie),
      body: JSON.stringify({ title: "Later", priority: "medium", targetDate: "2026-12-01" }),
    });
    await app.request(`/api/projects/${projectId}/features`, {
      method: "POST",
      headers: jsonHeaders(member.cookie),
      body: JSON.stringify({ title: "Soon", priority: "medium", targetDate: "2026-03-01" }),
    });
    await app.request(`/api/projects/${projectId}/features`, {
      method: "POST",
      headers: jsonHeaders(member.cookie),
      body: JSON.stringify({ title: "First", priority: "urgent" }),
    });
    const list = await app.request(`/api/projects/${projectId}/features`, { headers: { cookie: member.cookie } });
    const titles = ((await list.json()) as { features: Feature[] }).features.map((item) => item.title);
    expect(titles).toEqual(["First", "Soon", "Later"]);
  });

  it("rejects an invalid feature and a client assignee", async () => {
    const bad = await app.request(`/api/projects/${sharedId}/features`, {
      method: "POST",
      headers: jsonHeaders(member.cookie),
      body: JSON.stringify({ title: " " }),
    });
    expect(bad.status).toBe(400);

    const assigned = await app.request(`/api/projects/${sharedId}/features`, {
      method: "POST",
      headers: jsonHeaders(member.cookie),
      body: JSON.stringify({ title: "Client owned", assigneeId: viewer.id }),
    });
    expect(assigned.status).toBe(400);

    const unknown = await app.request(`/api/projects/${sharedId}/features?status=shipped`, {
      headers: { cookie: member.cookie },
    });
    expect(unknown.status).toBe(400);
  });

  it("hides internal work from clients and blocks their writes", async () => {
    const created = await app.request(`/api/projects/${sharedId}/features`, {
      method: "POST",
      headers: jsonHeaders(member.cookie),
      body: JSON.stringify({ title: "Shared billing", status: "planned", priority: "medium" }),
    });
    const featureId = ((await created.json()) as { feature: Feature }).feature.id;
    await app.request(`/api/projects/${internalId}/features`, {
      method: "POST",
      headers: jsonHeaders(member.cookie),
      body: JSON.stringify({ title: "Secret import", status: "backlog" }),
    });

    const hidden = await app.request(`/api/projects/${internalId}/features`, { headers: { cookie: viewer.cookie } });
    expect(hidden.status).toBe(404);
    const hiddenRoadmap = await app.request(`/api/projects/${internalId}/roadmap`, {
      headers: { cookie: viewer.cookie },
    });
    expect(hiddenRoadmap.status).toBe(404);

    const visible = await app.request(`/api/projects/${sharedId}/features`, { headers: { cookie: viewer.cookie } });
    expect(visible.status).toBe(200);
    const titles = ((await visible.json()) as { features: Feature[] }).features.map((item) => item.title);
    expect(titles).toContain("Shared billing");
    expect(titles).not.toContain("Secret import");

    const denied = await app.request(`/api/projects/${sharedId}/features`, {
      method: "POST",
      headers: jsonHeaders(viewer.cookie),
      body: JSON.stringify({ title: "Client feature" }),
    });
    expect(denied.status).toBe(403);
    const patch = await app.request(`/api/projects/${sharedId}/features/${featureId}`, {
      method: "PATCH",
      headers: jsonHeaders(viewer.cookie),
      body: JSON.stringify({ title: "Renamed" }),
    });
    expect(patch.status).toBe(403);
    const remove = await app.request(`/api/projects/${sharedId}/features/${featureId}`, {
      method: "DELETE",
      headers: jsonHeaders(viewer.cookie),
    });
    expect(remove.status).toBe(403);
  });

  it("lists members for assignment without exposing clients or emails", async () => {
    const allowed = await app.request("/api/members", { headers: { cookie: member.cookie } });
    expect(allowed.status).toBe(200);
    const people = ((await allowed.json()) as { members: Array<{ name: string; email?: string }> }).members;
    expect(people.map((person) => person.name)).toEqual(expect.arrayContaining(["Ada", "Grace", "Owner"]));
    expect(people.map((person) => person.name)).not.toContain("Client");
    expect(people.every((person) => person.email === undefined)).toBe(true);

    const denied = await app.request("/api/members", { headers: { cookie: viewer.cookie } });
    expect(denied.status).toBe(403);
  });
});

describe("updates and comments", () => {
  it("posts a timeline and a project feed, and lets clients comment but not update", async () => {
    const created = await app.request(`/api/projects/${sharedId}/features`, {
      method: "POST",
      headers: jsonHeaders(member.cookie),
      body: JSON.stringify({ title: "Invoice export", status: "development", priority: "high" }),
    });
    const featureId = ((await created.json()) as { feature: Feature }).feature.id;

    const first = await app.request(`/api/projects/${sharedId}/features/${featureId}/updates`, {
      method: "POST",
      headers: jsonHeaders(member.cookie),
      body: JSON.stringify({ body: "Started the exporter." }),
    });
    expect(first.status).toBe(201);
    const firstUpdate = ((await first.json()) as { update: Update }).update;

    const second = await app.request(`/api/projects/${sharedId}/features/${featureId}/updates`, {
      method: "POST",
      headers: jsonHeaders(colleague.cookie),
      body: JSON.stringify({ body: "CSV columns are in." }),
    });
    expect(second.status).toBe(201);

    const clientUpdate = await app.request(`/api/projects/${sharedId}/features/${featureId}/updates`, {
      method: "POST",
      headers: jsonHeaders(viewer.cookie),
      body: JSON.stringify({ body: "I will write this." }),
    });
    expect(clientUpdate.status).toBe(403);

    const detail = await app.request(`/api/projects/${sharedId}/features/${featureId}`, {
      headers: { cookie: viewer.cookie },
    });
    expect(detail.status).toBe(200);
    const detailBody = (await detail.json()) as { updates: Update[] };
    expect(detailBody.updates.map((update) => update.body)).toEqual(["CSV columns are in.", "Started the exporter."]);
    expect(detailBody.updates[0]?.featureTitle).toBe("Invoice export");

    const feed = await app.request(`/api/projects/${sharedId}/updates`, { headers: { cookie: viewer.cookie } });
    const feedBody = ((await feed.json()) as { updates: Update[] }).updates;
    expect(feedBody[0]?.body).toBe("CSV columns are in.");
    expect(feedBody[0]?.authorName).toBe("Grace");

    const hiddenFeed = await app.request(`/api/projects/${internalId}/updates`, { headers: { cookie: viewer.cookie } });
    expect(hiddenFeed.status).toBe(404);

    const edited = await app.request(`/api/projects/${sharedId}/features/${featureId}/updates/${firstUpdate.id}`, {
      method: "PATCH",
      headers: jsonHeaders(member.cookie),
      body: JSON.stringify({ body: "Started the exporter yesterday." }),
    });
    expect(edited.status).toBe(200);

    const colleagueEdit = await app.request(`/api/projects/${sharedId}/features/${featureId}/updates/${firstUpdate.id}`, {
      method: "PATCH",
      headers: jsonHeaders(colleague.cookie),
      body: JSON.stringify({ body: "Overwritten." }),
    });
    expect(colleagueEdit.status).toBe(403);

    const colleagueDelete = await app.request(`/api/projects/${sharedId}/features/${featureId}/updates/${firstUpdate.id}`, {
      method: "DELETE",
      headers: jsonHeaders(colleague.cookie),
    });
    expect(colleagueDelete.status).toBe(403);

    const featureComment = await app.request(`/api/projects/${sharedId}/features/${featureId}/comments`, {
      method: "POST",
      headers: jsonHeaders(viewer.cookie),
      body: JSON.stringify({ body: "Can this include tax?" }),
    });
    expect(featureComment.status).toBe(201);
    const comment = ((await featureComment.json()) as { comment: Comment }).comment;
    expect(comment.featureId).toBe(featureId);
    expect(comment.featureUpdateId).toBeNull();

    const updateComment = await app.request(
      `/api/projects/${sharedId}/features/${featureId}/updates/${firstUpdate.id}/comments`,
      {
        method: "POST",
        headers: jsonHeaders(viewer.cookie),
        body: JSON.stringify({ body: "Thanks for the note." }),
      },
    );
    expect(updateComment.status).toBe(201);

    const changed = await app.request(`/api/comments/${comment.id}`, {
      method: "PATCH",
      headers: jsonHeaders(viewer.cookie),
      body: JSON.stringify({ body: "Can this include tax and currency?" }),
    });
    expect(changed.status).toBe(200);

    const stranger = await app.request(`/api/comments/${comment.id}`, {
      method: "PATCH",
      headers: jsonHeaders(colleague.cookie),
      body: JSON.stringify({ body: "No." }),
    });
    expect(stranger.status).toBe(403);
    const strangerDelete = await app.request(`/api/comments/${comment.id}`, {
      method: "DELETE",
      headers: jsonHeaders(colleague.cookie),
    });
    expect(strangerDelete.status).toBe(403);

    const removedByAdmin = await app.request(`/api/comments/${comment.id}`, {
      method: "DELETE",
      headers: jsonHeaders(admin.cookie),
    });
    expect(removedByAdmin.status).toBe(204);

    const after = await app.request(`/api/projects/${sharedId}/features/${featureId}`, {
      headers: { cookie: member.cookie },
    });
    const afterBody = (await after.json()) as {
      comments: Comment[];
      updates: Array<Update & { comments: Comment[] }>;
    };
    expect(afterBody.comments.map((item) => item.body)).not.toContain("Can this include tax and currency?");
    const thread = afterBody.updates.find((update) => update.id === firstUpdate.id);
    expect(thread?.comments.map((item) => item.body)).toEqual(["Thanks for the note."]);
    expect(thread?.body).toBe("Started the exporter yesterday.");

    const removedUpdate = await app.request(`/api/projects/${sharedId}/features/${featureId}/updates/${firstUpdate.id}`, {
      method: "DELETE",
      headers: jsonHeaders(admin.cookie),
    });
    expect(removedUpdate.status).toBe(204);
  });

  it("lets an author delete their own comment", async () => {
    const created = await app.request(`/api/projects/${sharedId}/features`, {
      method: "POST",
      headers: jsonHeaders(member.cookie),
      body: JSON.stringify({ title: "Comment host", status: "ready" }),
    });
    const featureId = ((await created.json()) as { feature: Feature }).feature.id;
    const posted = await app.request(`/api/projects/${sharedId}/features/${featureId}/comments`, {
      method: "POST",
      headers: jsonHeaders(viewer.cookie),
      body: JSON.stringify({ body: "Looks good." }),
    });
    const commentId = ((await posted.json()) as { comment: Comment }).comment.id;
    const removed = await app.request(`/api/comments/${commentId}`, {
      method: "DELETE",
      headers: jsonHeaders(viewer.cookie),
    });
    expect(removed.status).toBe(204);
  });

  it("groups a project roadmap by status and limits the overview to members", async () => {
    const created = await app.request(`/api/projects/${sharedId}/features`, {
      method: "POST",
      headers: jsonHeaders(member.cookie),
      body: JSON.stringify({ title: "Release checklist", status: "ready", priority: "low" }),
    });
    expect(created.status).toBe(201);

    const roadmap = await app.request(`/api/projects/${sharedId}/roadmap`, { headers: { cookie: viewer.cookie } });
    expect(roadmap.status).toBe(200);
    const columns = ((await roadmap.json()) as { columns: Array<{ status: string; features: Feature[] }> }).columns;
    expect(columns.map((column) => column.status)).toEqual([
      "backlog",
      "planned",
      "development",
      "testing",
      "ready",
      "released",
    ]);
    const ready = columns.find((column) => column.status === "ready");
    expect(ready?.features.some((feature) => feature.title === "Release checklist")).toBe(true);

    const denied = await app.request("/api/roadmap", { headers: { cookie: viewer.cookie } });
    expect(denied.status).toBe(403);

    const overview = await app.request("/api/roadmap", { headers: { cookie: member.cookie } });
    expect(overview.status).toBe(200);
    const body = (await overview.json()) as {
      totals: { ready: number };
      projects: Array<{ name: string; counts: { ready: number }; highlights: Feature[] }>;
    };
    const names = body.projects.map((project) => project.name);
    expect(names).toContain("Shared portal");
    expect(names).toContain("Internal ledger");
    const shared = body.projects.find((project) => project.name === "Shared portal");
    expect(shared?.highlights.some((feature) => feature.title === "Release checklist")).toBe(true);
    expect(body.totals.ready).toBeGreaterThan(0);
  });
});
