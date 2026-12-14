import * as schema from "@geeksja/db";
import { invites, users } from "@geeksja/db";
import { PGlite } from "@electric-sql/pglite";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { insertCredentialUser } from "../src/accounts";
import { createApp } from "../src/app";
import type { Database } from "../src/db";
import type { EmailMessage } from "../src/email";
import { migrationsFolder } from "../src/paths";
import { createMemoryBucket } from "../src/storage";
import { cookieHeader, openSession } from "./account";

const appUrl = "http://localhost";
const secret = "test-secret-test-secret-test-secret";
const adminEmails = ["owner@geeksja.com"];
const strong = "correct-horse-9";

let app: ReturnType<typeof createApp>;
let client: PGlite;
let database: Database;
let admin: { cookie: string; id: string };
let member: { cookie: string; id: string };
const emails: EmailMessage[] = [];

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
    adminEmails,
    emails,
  });
  admin = await openSession(app, database, "owner@geeksja.com", "client", "Gavin", adminEmails);
  member = await openSession(app, database, "ada@geeksja.com", "member", "Ada", adminEmails);
});

afterAll(async () => {
  await client.close();
});

function json(cookie?: string) {
  const headers: Record<string, string> = { "content-type": "application/json", origin: appUrl };
  if (cookie) headers.cookie = cookie;
  return headers;
}

describe("invite-only accounts", () => {
  it("rejects sign-up that asks for member or admin when an admin already exists", async () => {
    for (const role of ["member", "admin"] as const) {
      const response = await app.request("/api/auth/sign-up/email", {
        method: "POST",
        headers: json(),
        body: JSON.stringify({
          email: `${role}-escalation@example.com`,
          password: "password123",
          name: "Escalation",
          role,
        }),
      });
      expect(response.status).toBe(403);
      const body = (await response.json()) as { code?: string };
      expect(body.code).toBe("INVITE_ONLY");
    }
    const rows = await database
      .select({ email: users.email })
      .from(users)
      .where(eq(users.email, "member-escalation@example.com"));
    expect(rows).toHaveLength(0);
    const admins = await database.select({ email: users.email }).from(users).where(eq(users.email, "admin-escalation@example.com"));
    expect(admins).toHaveLength(0);
  });

  it("lets the first listed admin email sign up and ignores a requested role", async () => {
    const fresh = new PGlite();
    const db = drizzle(fresh, { schema });
    await migrate(db, { migrationsFolder });
    const isolated = createApp({
      db: db as unknown as Database,
      store: createMemoryBucket(),
      appUrl,
      secret,
      adminEmails,
    });
    const blocked = await isolated.request("/api/auth/sign-up/email", {
      method: "POST",
      headers: json(),
      body: JSON.stringify({ email: "stranger@example.com", password: "password123", name: "Stranger", role: "admin" }),
    });
    expect(blocked.status).toBe(403);

    const created = await isolated.request("/api/auth/sign-up/email", {
      method: "POST",
      headers: json(),
      body: JSON.stringify({ email: "owner@geeksja.com", password: "password123", name: "Owner", role: "member" }),
    });
    expect(created.status).toBe(200);
    const cookie = cookieHeader(created);
    const session = await isolated.request("/api/auth/get-session", { headers: { cookie, origin: appUrl } });
    const body = (await session.json()) as { user: { role: string; email: string } };
    expect(body.user.role).toBe("admin");
    expect(body.user.email).toBe("owner@geeksja.com");

    const second = await isolated.request("/api/auth/sign-up/email", {
      method: "POST",
      headers: json(),
      body: JSON.stringify({ email: "owner@geeksja.com", password: "password123", name: "Again", role: "admin" }),
    });
    expect(second.status).toBe(403);
    await fresh.close();
  });
});

describe("invites", () => {
  it("lets an admin invite a client, and only stores a hash of the token", async () => {
    const project = await createProject(admin.cookie, "Package Boss", "shared");
    emails.length = 0;
    const response = await app.request("/api/invites", {
      method: "POST",
      headers: json(admin.cookie),
      body: JSON.stringify({
        email: "client@example.com",
        role: "client",
        projectIds: [project],
        note: "Follow along.",
      }),
    });
    expect(response.status).toBe(201);
    const body = (await response.json()) as { acceptUrl: string; emailed: boolean; invite: { id: string } };
    expect(body.emailed).toBe(true);
    const token = tokenFrom(body.acceptUrl);
    const stored = await database.select().from(invites).where(eq(invites.id, body.invite.id));
    expect(stored[0]?.tokenHash).toHaveLength(64);
    expect(stored[0]?.tokenHash).not.toBe(token);
    expect(emails.some((message) => message.to === "client@example.com" && message.text.includes(token))).toBe(true);
    expect(emails[0]?.html).toContain("Accept invite");

    const preview = await app.request(`/api/invites/preview/${token}`);
    expect(preview.status).toBe(200);
    const previewBody = (await preview.json()) as { invite: { email: string; inviterName: string; projects: Array<{ name: string }> } };
    expect(previewBody.invite.email).toBe("client@example.com");
    expect(previewBody.invite.inviterName).toBe("Gavin");
    expect(previewBody.invite.projects.map((item) => item.name)).toEqual(["Package Boss"]);

    const weak = await app.request(`/api/invites/accept/${token}`, {
      method: "POST",
      headers: json(),
      body: JSON.stringify({ name: "Marcia", password: "password123", confirm: "password123" }),
    });
    expect(weak.status).toBe(400);

    const accepted = await app.request(`/api/invites/accept/${token}`, {
      method: "POST",
      headers: json(),
      body: JSON.stringify({ name: "Marcia Henry", password: strong, confirm: strong }),
    });
    expect(accepted.status).toBe(200);
    const cookie = cookieHeader(accepted);
    const session = await app.request("/api/auth/get-session", { headers: { cookie, origin: appUrl } });
    const sessionBody = (await session.json()) as { user: { role: string; emailVerified: boolean } };
    expect(sessionBody.user.role).toBe("client");
    expect(sessionBody.user.emailVerified).toBe(true);

    const list = await app.request("/api/projects", { headers: { cookie } });
    const names = ((await list.json()) as { projects: Array<{ name: string }> }).projects.map((item) => item.name);
    expect(names).toEqual(["Package Boss"]);

    const reused = await app.request(`/api/invites/preview/${token}`);
    expect(reused.status).toBe(410);
    const again = await app.request(`/api/invites/accept/${token}`, {
      method: "POST",
      headers: json(),
      body: JSON.stringify({ name: "Marcia Henry", password: strong, confirm: strong }),
    });
    expect(again.status).toBe(410);
  });

  it("hides a shared project from a client who is not a member", async () => {
    const hidden = await createProject(admin.cookie, "Other shared", "shared");
    const signed = await app.request("/api/auth/sign-in/email", {
      method: "POST",
      headers: json(),
      body: JSON.stringify({ email: "client@example.com", password: strong }),
    });
    expect(signed.status).toBe(200);
    const read = await app.request(`/api/projects/${hidden}`, { headers: { cookie: cookieHeader(signed) } });
    expect(read.status).toBe(404);
  });

  it("creates a member from an invite and blocks a client-supplied admin role", async () => {
    emails.length = 0;
    const response = await app.request("/api/invites", {
      method: "POST",
      headers: json(admin.cookie),
      body: JSON.stringify({ email: "new-member@geeksja.com", role: "member", projectIds: [] }),
    });
    const body = (await response.json()) as { acceptUrl: string };
    const token = tokenFrom(body.acceptUrl);
    const accepted = await app.request(`/api/invites/accept/${token}`, {
      method: "POST",
      headers: json(),
      body: JSON.stringify({ name: "Andre", password: strong, confirm: "nope" }),
    });
    expect(accepted.status).toBe(400);
    const ok = await app.request(`/api/invites/accept/${token}`, {
      method: "POST",
      headers: json(),
      body: JSON.stringify({ name: "Andre", password: strong, confirm: strong, role: "admin" }),
    });
    expect(ok.status).toBe(200);
    const session = await app.request("/api/auth/get-session", { headers: { cookie: cookieHeader(ok), origin: appUrl } });
    expect(((await session.json()) as { user: { role: string } }).user.role).toBe("member");
  });

  it("rejects expired, revoked, and replaced tokens", async () => {
    const created = await app.request("/api/invites", {
      method: "POST",
      headers: json(admin.cookie),
      body: JSON.stringify({ email: "later@example.com", role: "client" }),
    });
    const body = (await created.json()) as { acceptUrl: string; invite: { id: string } };
    const token = tokenFrom(body.acceptUrl);
    await database.update(invites).set({ expiresAt: new Date(Date.now() - 60_000) }).where(eq(invites.id, body.invite.id));
    const expired = await app.request(`/api/invites/preview/${token}`);
    expect(expired.status).toBe(410);
    expect(((await expired.json()) as { code: string }).code).toBe("expired");

    const resent = await app.request(`/api/invites/${body.invite.id}/resend`, {
      method: "POST",
      headers: json(admin.cookie),
    });
    expect(resent.status).toBe(200);
    const next = tokenFrom(((await resent.json()) as { acceptUrl: string }).acceptUrl);
    expect(next).not.toBe(token);
    const oldToken = await app.request(`/api/invites/preview/${token}`);
    expect(oldToken.status).toBe(404);

    const revoked = await app.request(`/api/invites/${body.invite.id}/revoke`, {
      method: "POST",
      headers: json(admin.cookie),
    });
    expect(revoked.status).toBe(200);
    const after = await app.request(`/api/invites/preview/${next}`);
    expect(after.status).toBe(410);
    expect(((await after.json()) as { code: string }).code).toBe("revoked");

    const denied = await app.request("/api/invites", {
      method: "POST",
      headers: json(member.cookie),
      body: JSON.stringify({ email: "nope@example.com", role: "admin" }),
    });
    expect(denied.status).toBe(403);
  });

  it("sends password reset and verification mail, and rejects a weak reset", async () => {
    emails.length = 0;
    const reset = await app.request("/api/auth/request-password-reset", {
      method: "POST",
      headers: json(),
      body: JSON.stringify({ email: "ada@geeksja.com", redirectTo: `${appUrl}/reset-password` }),
    });
    expect(reset.status).toBe(200);
    const message = emails.find((item) => item.subject.includes("password"));
    expect(message?.text).toContain("/reset-password?token=");
    const token = new URL(message?.text.match(/https?:\/\/\S+/)?.[0] ?? "").searchParams.get("token");
    expect(token).toBeTruthy();
    const weak = await app.request("/api/auth/reset-password", {
      method: "POST",
      headers: json(),
      body: JSON.stringify({ newPassword: "password123", token }),
    });
    expect(weak.status).toBe(400);
    const strongReset = await app.request("/api/auth/reset-password", {
      method: "POST",
      headers: json(),
      body: JSON.stringify({ newPassword: strong, token }),
    });
    expect(strongReset.status).toBe(200);
    const signed = await app.request("/api/auth/sign-in/email", {
      method: "POST",
      headers: json(),
      body: JSON.stringify({ email: "ada@geeksja.com", password: strong }),
    });
    expect(signed.status).toBe(200);

    emails.length = 0;
    await insertCredentialUser(database, {
      email: "unverified@example.com",
      name: "Uno",
      password: strong,
      role: "client",
      emailVerified: false,
    });
    const verify = await app.request("/api/auth/send-verification-email", {
      method: "POST",
      headers: json(),
      body: JSON.stringify({ email: "unverified@example.com", callbackURL: `${appUrl}/` }),
    });
    expect(verify.status).toBe(200);
    expect(emails.some((item) => item.subject.toLowerCase().includes("confirm") && item.text.includes("http"))).toBe(true);
  });

  it("rate-limits public invite lookups", async () => {
    const limited = createApp({
      db: database,
      store: createMemoryBucket(),
      appUrl,
      secret,
      adminEmails,
    });
    let blocked = 0;
    for (let attempt = 0; attempt < 31; attempt += 1) {
      const response = await limited.request("/api/invites/preview/not-a-real-token-not-a-real-token-not-a-real");
      if (response.status === 429) blocked += 1;
    }
    expect(blocked).toBeGreaterThan(0);
  });
});

async function createProject(cookie: string, name: string, visibility: "internal" | "shared") {
  const response = await app.request("/api/projects", {
    method: "POST",
    headers: json(cookie),
    body: JSON.stringify({ name, visibility, status: "active" }),
  });
  expect(response.status).toBe(201);
  return ((await response.json()) as { project: { id: string } }).project.id;
}

function tokenFrom(url: string) {
  const parts = new URL(url).pathname.split("/");
  return parts[parts.length - 1] ?? "";
}
