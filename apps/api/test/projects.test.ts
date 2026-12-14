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

let app: ReturnType<typeof createApp>;
let client: PGlite;
let database: Database;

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
});

afterAll(async () => {
  await client.close();
});

async function signUp(email: string, role: "member" | "client" | "admin", name = "Test User") {
  const session = await openSession(app, database, email, role, name, ["owner@geeksja.com"]);
  return { cookie: session.cookie, user: session.user };
}

describe("project access", () => {
  it("rejects anonymous project reads and writes", async () => {
    const list = await app.request("/api/projects");
    expect(list.status).toBe(401);
    const created = await app.request("/api/projects", {
      method: "POST",
      headers: { "content-type": "application/json", origin: appUrl },
      body: JSON.stringify({ name: "Hidden" }),
    });
    expect(created.status).toBe(401);
  });

  it("lets a member create, read, update, and delete a project", async () => {
    const { cookie } = await signUp("ada@geeksja.com", "member", "Ada");
    const created = await app.request("/api/projects", {
      method: "POST",
      headers: { "content-type": "application/json", cookie, origin: appUrl },
      body: JSON.stringify({
        name: "Portal",
        summary: "Client portal",
        description: "Tracks the rebuild.",
        status: "active",
        visibility: "internal",
      }),
    });
    expect(created.status).toBe(201);
    const createdBody = (await created.json()) as { project: { id: string; slug: string; name: string } };
    expect(createdBody.project.name).toBe("Portal");
    expect(createdBody.project.slug).toBe("portal");

    const list = await app.request("/api/projects", { headers: { cookie } });
    expect(list.status).toBe(200);
    const listed = (await list.json()) as { projects: Array<{ id: string }> };
    expect(listed.projects.some((project) => project.id === createdBody.project.id)).toBe(true);

    const updated = await app.request(`/api/projects/${createdBody.project.id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json", cookie, origin: appUrl },
      body: JSON.stringify({ visibility: "shared", summary: "Shared portal" }),
    });
    expect(updated.status).toBe(200);
    const updatedBody = (await updated.json()) as { project: { visibility: string; summary: string } };
    expect(updatedBody.project.visibility).toBe("shared");
    expect(updatedBody.project.summary).toBe("Shared portal");

    const form = new FormData();
    form.set("file", new File(["hello geeksja"], "notes.txt", { type: "text/plain" }));
    const uploaded = await app.request(`/api/projects/${createdBody.project.id}/attachments`, {
      method: "POST",
      headers: { cookie, origin: appUrl },
      body: form,
    });
    expect(uploaded.status).toBe(201);
    const uploadedBody = (await uploaded.json()) as { attachment: { id: string; filename: string } };
    expect(uploadedBody.attachment.filename).toBe("notes.txt");

    const downloaded = await app.request(`/api/attachments/${uploadedBody.attachment.id}`, {
      headers: { cookie },
    });
    expect(downloaded.status).toBe(200);
    expect(await downloaded.text()).toBe("hello geeksja");

    const removed = await app.request(`/api/projects/${createdBody.project.id}`, {
      method: "DELETE",
      headers: { cookie, origin: appUrl },
    });
    expect(removed.status).toBe(204);
    const missing = await app.request(`/api/projects/${createdBody.project.id}`, { headers: { cookie } });
    expect(missing.status).toBe(404);
  });

  it("hides internal projects from clients and blocks their writes", async () => {
    const member = await signUp("member@geeksja.com", "member", "Member");
    const internal = await app.request("/api/projects", {
      method: "POST",
      headers: { "content-type": "application/json", cookie: member.cookie, origin: appUrl },
      body: JSON.stringify({ name: "Internal only", visibility: "internal", status: "active" }),
    });
    const shared = await app.request("/api/projects", {
      method: "POST",
      headers: { "content-type": "application/json", cookie: member.cookie, origin: appUrl },
      body: JSON.stringify({ name: "Shared roadmap", visibility: "shared", status: "active" }),
    });
    const internalId = ((await internal.json()) as { project: { id: string } }).project.id;
    const sharedId = ((await shared.json()) as { project: { id: string } }).project.id;

    const client = await signUp("client@geeksja.com", "client", "Client");
    const before = await app.request("/api/projects", { headers: { cookie: client.cookie } });
    const beforeNames = ((await before.json()) as { projects: Array<{ name: string }> }).projects.map((project) => project.name);
    expect(beforeNames).not.toContain("Shared roadmap");
    expect(beforeNames).not.toContain("Internal only");

    await grantAccess(database, sharedId, client.user.id ?? "", member.user?.id ?? "");
    await grantAccess(database, internalId, client.user.id ?? "", member.user?.id ?? "");
    const list = await app.request("/api/projects", { headers: { cookie: client.cookie } });
    const names = ((await list.json()) as { projects: Array<{ name: string }> }).projects.map((project) => project.name);
    expect(names).toContain("Shared roadmap");
    expect(names).not.toContain("Internal only");

    const hidden = await app.request(`/api/projects/${internalId}`, { headers: { cookie: client.cookie } });
    expect(hidden.status).toBe(404);
    const visible = await app.request(`/api/projects/${sharedId}`, { headers: { cookie: client.cookie } });
    expect(visible.status).toBe(200);

    const denied = await app.request("/api/projects", {
      method: "POST",
      headers: { "content-type": "application/json", cookie: client.cookie, origin: appUrl },
      body: JSON.stringify({ name: "Client project" }),
    });
    expect(denied.status).toBe(403);

    const patch = await app.request(`/api/projects/${sharedId}`, {
      method: "PATCH",
      headers: { "content-type": "application/json", cookie: client.cookie, origin: appUrl },
      body: JSON.stringify({ name: "Renamed" }),
    });
    expect(patch.status).toBe(403);
  });

  it("promotes configured admin emails and ignores later role changes", async () => {
    const signed = await signUp("owner@geeksja.com", "client", "Owner");
    expect(signed.user?.role).toBe("admin");

    const update = await app.request("/api/auth/update-user", {
      method: "POST",
      headers: { "content-type": "application/json", cookie: signed.cookie, origin: appUrl },
      body: JSON.stringify({ role: "client" }),
    });
    expect(update.status).toBe(400);

    const session = await app.request("/api/auth/get-session", {
      headers: { cookie: signed.cookie, origin: appUrl },
    });
    const sessionBody = (await session.json()) as { user: { role: string } };
    expect(sessionBody.user.role).toBe("admin");
  });

  it("rejects a project with no name", async () => {
    const { cookie } = await signUp("editor@geeksja.com", "member", "Editor");
    const response = await app.request("/api/projects", {
      method: "POST",
      headers: { "content-type": "application/json", cookie, origin: appUrl },
      body: JSON.stringify({ name: " " }),
    });
    expect(response.status).toBe(400);
  });
});
