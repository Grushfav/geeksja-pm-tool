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

type Ticket = {
  id: string;
  title: string;
  body?: string;
  type: string;
  priority: string;
  status: string;
  authorId: string;
  assigneeId: string | null;
  featureId: string | null;
  projectId: string;
};
type Message = { id: string; body: string; internal?: boolean; authorId: string };

let app: ReturnType<typeof createApp>;
let client: PGlite;
let member: { cookie: string; id: string };
let admin: { cookie: string; id: string };
let viewer: { cookie: string; id: string };
let other: { cookie: string; id: string };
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
    adminEmails: ["owner-tickets@geeksja.com"],
  });
  member = await signUp("ada-tickets@geeksja.com", "member", "Ada");
  admin = await signUp("owner-tickets@geeksja.com", "client", "Owner");
  viewer = await signUp("client-tickets@geeksja.com", "client", "Client");
  other = await signUp("other-tickets@geeksja.com", "client", "Other");
  expect(admin.id).toBeTruthy();
  sharedId = await createProject(member.cookie, "Shared support", "shared");
  internalId = await createProject(member.cookie, "Internal support", "internal");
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
  const body = (await response.json()) as { user?: { id?: string } };
  expect(response.status, JSON.stringify(body)).toBe(200);
  const cookie = cookieHeader(response);
  const session = await app.request("/api/auth/get-session", { headers: { cookie, origin: appUrl } });
  const sessionBody = (await session.json()) as { user: { id: string; role: string } };
  expect(sessionBody.user.role).toBe(email.startsWith("owner-") ? "admin" : role);
  return { cookie, id: sessionBody.user.id };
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

async function openTicket(
  cookie: string,
  projectId: string,
  input: { title: string; body?: string; type?: string; priority?: string },
) {
  const response = await app.request(`/api/projects/${projectId}/tickets`, {
    method: "POST",
    headers: jsonHeaders(cookie),
    body: JSON.stringify({
      title: input.title,
      body: input.body ?? "It happens every time I open the page.",
      type: input.type ?? "bug",
      priority: input.priority ?? "medium",
    }),
  });
  return { response, body: (await response.json()) as { ticket?: Ticket; error?: string } };
}

describe("tickets", () => {
  it("rejects anonymous reads and writes", async () => {
    const list = await app.request(`/api/projects/${sharedId}/tickets`);
    expect(list.status).toBe(401);
    const queue = await app.request("/api/tickets");
    expect(queue.status).toBe(401);
    const mine = await app.request("/api/tickets/mine");
    expect(mine.status).toBe(401);
    const created = await openTicket("", sharedId, { title: "Hidden ticket" });
    expect(created.response.status).toBe(401);
  });

  it("lets a client open a ticket on a shared project and hides other clients", async () => {
    const created = await openTicket(viewer.cookie, sharedId, {
      title: "Export drops a row",
      type: "bug",
      priority: "high",
    });
    expect(created.response.status).toBe(201);
    const ticket = created.body.ticket as Ticket;
    expect(ticket.status).toBe("open");
    expect(ticket.type).toBe("bug");
    expect(ticket.priority).toBe("high");
    expect(ticket.authorId).toBe(viewer.id);

    const theirs = await openTicket(other.cookie, sharedId, { title: "Other client only", type: "question" });
    expect(theirs.response.status).toBe(201);

    const list = await app.request(`/api/projects/${sharedId}/tickets`, { headers: { cookie: viewer.cookie } });
    const titles = ((await list.json()) as { tickets: Ticket[] }).tickets.map((item) => item.title);
    expect(titles).toContain("Export drops a row");
    expect(titles).not.toContain("Other client only");

    const denied = await app.request(`/api/projects/${sharedId}/tickets/${theirs.body.ticket?.id}`, {
      headers: { cookie: viewer.cookie },
    });
    expect(denied.status).toBe(404);

    const mine = await app.request("/api/tickets/mine", { headers: { cookie: viewer.cookie } });
    const mineTitles = ((await mine.json()) as { tickets: Ticket[] }).tickets.map((item) => item.title);
    expect(mineTitles).toEqual(["Export drops a row"]);

    const queue = await app.request("/api/tickets", { headers: { cookie: viewer.cookie } });
    expect(queue.status).toBe(403);
  });

  it("hides internal projects and lets members open tickets there", async () => {
    const blocked = await openTicket(viewer.cookie, internalId, { title: "Should not exist" });
    expect(blocked.response.status).toBe(404);
    const created = await openTicket(member.cookie, internalId, { title: "Internal only", type: "question" });
    expect(created.response.status).toBe(201);
    const hidden = await app.request(`/api/projects/${internalId}/tickets`, { headers: { cookie: viewer.cookie } });
    expect(hidden.status).toBe(404);
    const queue = await app.request("/api/tickets", { headers: { cookie: member.cookie } });
    const titles = ((await queue.json()) as { tickets: Ticket[] }).tickets.map((item) => item.title);
    expect(titles).toContain("Internal only");
    expect(titles).toContain("Export drops a row");
  });

  it("keeps internal notes off the client payload", async () => {
    const created = await openTicket(viewer.cookie, sharedId, { title: "Notes stay private", type: "bug" });
    const ticketId = created.body.ticket?.id as string;
    const secret = "payroll export is down internally";
    const note = await app.request(`/api/projects/${sharedId}/tickets/${ticketId}/messages`, {
      method: "POST",
      headers: jsonHeaders(member.cookie),
      body: JSON.stringify({ body: secret, internal: true }),
    });
    expect(note.status).toBe(201);
    const publicNote = await app.request(`/api/projects/${sharedId}/tickets/${ticketId}/messages`, {
      method: "POST",
      headers: jsonHeaders(member.cookie),
      body: JSON.stringify({ body: "We are looking at it." }),
    });
    expect(publicNote.status).toBe(201);

    const clientView = await app.request(`/api/projects/${sharedId}/tickets/${ticketId}`, {
      headers: { cookie: viewer.cookie },
    });
    const clientBody = await clientView.json();
    expect(JSON.stringify(clientBody)).not.toContain(secret);
    const clientMessages = (clientBody as { messages: Message[] }).messages;
    expect(clientMessages.map((message) => message.body)).toEqual(["We are looking at it."]);
    expect(clientMessages.every((message) => message.internal === undefined)).toBe(true);

    const staffView = await app.request(`/api/projects/${sharedId}/tickets/${ticketId}`, {
      headers: { cookie: member.cookie },
    });
    const staffMessages = ((await staffView.json()) as { messages: Message[] }).messages;
    expect(staffMessages.find((message) => message.body === secret)?.internal).toBe(true);

    const spoofed = await app.request(`/api/projects/${sharedId}/tickets/${ticketId}/messages`, {
      method: "POST",
      headers: jsonHeaders(viewer.cookie),
      body: JSON.stringify({ body: "I should not file this privately", internal: true }),
    });
    expect(spoofed.status).toBe(403);
    const after = await app.request(`/api/projects/${sharedId}/tickets/${ticketId}`, {
      headers: { cookie: member.cookie },
    });
    const bodies = ((await after.json()) as { messages: Message[] }).messages.map((message) => message.body);
    expect(bodies).not.toContain("I should not file this privately");
  });

  it("enforces the workflow for staff and the smaller set for clients", async () => {
    const created = await openTicket(viewer.cookie, sharedId, { title: "Workflow", type: "bug", priority: "urgent" });
    const ticketId = created.body.ticket?.id as string;
    const path = `/api/projects/${sharedId}/tickets/${ticketId}`;

    const jump = await app.request(path, {
      method: "PATCH",
      headers: jsonHeaders(member.cookie),
      body: JSON.stringify({ status: "resolved" }),
    });
    expect(jump.status).toBe(400);

    const clientMove = await app.request(path, {
      method: "PATCH",
      headers: jsonHeaders(viewer.cookie),
      body: JSON.stringify({ status: "investigating" }),
    });
    expect(clientMove.status).toBe(400);

    const assigned = await app.request(path, {
      method: "PATCH",
      headers: jsonHeaders(member.cookie),
      body: JSON.stringify({ assigneeId: member.id }),
    });
    expect(assigned.status).toBe(200);
    expect(((await assigned.json()) as { ticket: Ticket }).ticket).toMatchObject({
      status: "assigned",
      assigneeId: member.id,
    });

    const reassigned = await app.request(path, { headers: { cookie: member.cookie } });
    expect(((await reassigned.json()) as { ticket: Ticket }).ticket).toMatchObject({
      status: "assigned",
      assigneeId: member.id,
    });

    const badAssignee = await app.request(path, {
      method: "PATCH",
      headers: jsonHeaders(member.cookie),
      body: JSON.stringify({ assigneeId: viewer.id }),
    });
    expect(badAssignee.status).toBe(400);

    for (const status of ["investigating", "in_progress", "waiting_on_user", "resolved"] as const) {
      const step = await app.request(path, {
        method: "PATCH",
        headers: jsonHeaders(admin.cookie),
        body: JSON.stringify({ status }),
      });
      expect(step.status, status).toBe(200);
      expect(((await step.json()) as { ticket: Ticket }).ticket.status).toBe(status);
    }

    const reopen = await app.request(path, {
      method: "PATCH",
      headers: jsonHeaders(viewer.cookie),
      body: JSON.stringify({ status: "open" }),
    });
    expect(reopen.status).toBe(200);
    expect(((await reopen.json()) as { ticket: Ticket }).ticket.status).toBe("open");

    const closed = await app.request(path, {
      method: "PATCH",
      headers: jsonHeaders(viewer.cookie),
      body: JSON.stringify({ status: "closed" }),
    });
    expect(closed.status).toBe(200);
    expect(((await closed.json()) as { ticket: Ticket }).ticket.status).toBe("closed");

    const edit = await app.request(path, {
      method: "PATCH",
      headers: jsonHeaders(viewer.cookie),
      body: JSON.stringify({ title: "Renamed by client" }),
    });
    expect(edit.status).toBe(403);

    const message = await app.request(`${path}/messages`, {
      method: "POST",
      headers: jsonHeaders(viewer.cookie),
      body: JSON.stringify({ body: "Too late" }),
    });
    expect(message.status).toBe(400);
  });

  it("filters a project queue by status, priority, and assignee", async () => {
    const projectId = await createProject(member.cookie, "Filter desk", "internal");
    const low = await openTicket(member.cookie, projectId, { title: "Low question", type: "question", priority: "low" });
    await openTicket(member.cookie, projectId, { title: "High bug", type: "bug", priority: "high" });
    await app.request(`/api/projects/${projectId}/tickets/${low.body.ticket?.id}`, {
      method: "PATCH",
      headers: jsonHeaders(member.cookie),
      body: JSON.stringify({ assigneeId: admin.id, status: "assigned" }),
    });
    const byStatus = await app.request(`/api/projects/${projectId}/tickets?status=assigned`, {
      headers: { cookie: member.cookie },
    });
    expect(((await byStatus.json()) as { tickets: Ticket[] }).tickets.map((item) => item.title)).toEqual(["Low question"]);
    const byPriority = await app.request(`/api/projects/${projectId}/tickets?priority=high`, {
      headers: { cookie: member.cookie },
    });
    expect(((await byPriority.json()) as { tickets: Ticket[] }).tickets.map((item) => item.title)).toEqual(["High bug"]);
    const byAssignee = await app.request(`/api/projects/${projectId}/tickets?assigneeId=${admin.id}`, {
      headers: { cookie: member.cookie },
    });
    expect(((await byAssignee.json()) as { tickets: Ticket[] }).tickets.map((item) => item.title)).toEqual(["Low question"]);
    const unknown = await app.request(`/api/projects/${projectId}/tickets?status=shipped`, {
      headers: { cookie: member.cookie },
    });
    expect(unknown.status).toBe(400);
  });

  it("turns a feature request into a feature and keeps the link", async () => {
    const created = await openTicket(viewer.cookie, sharedId, {
      title: "Remember the last filter",
      body: "The list should reopen where I left it.",
      type: "feature_request",
      priority: "high",
    });
    const ticketId = created.body.ticket?.id as string;
    const blocked = await app.request(`/api/projects/${sharedId}/tickets/${ticketId}/feature`, {
      method: "POST",
      headers: jsonHeaders(viewer.cookie),
    });
    expect(blocked.status).toBe(403);

    const bug = await openTicket(member.cookie, sharedId, { title: "Not a request", type: "bug" });
    const refused = await app.request(`/api/projects/${sharedId}/tickets/${bug.body.ticket?.id}/feature`, {
      method: "POST",
      headers: jsonHeaders(member.cookie),
    });
    expect(refused.status).toBe(400);

    const converted = await app.request(`/api/projects/${sharedId}/tickets/${ticketId}/feature`, {
      method: "POST",
      headers: jsonHeaders(member.cookie),
    });
    expect(converted.status).toBe(201);
    const feature = ((await converted.json()) as { feature: { id: string; title: string; status: string } }).feature;
    expect(feature.title).toBe("Remember the last filter");
    expect(feature.status).toBe("backlog");

    const again = await app.request(`/api/projects/${sharedId}/tickets/${ticketId}/feature`, {
      method: "POST",
      headers: jsonHeaders(admin.cookie),
    });
    expect(again.status).toBe(409);

    const detail = await app.request(`/api/projects/${sharedId}/tickets/${ticketId}`, {
      headers: { cookie: member.cookie },
    });
    expect(((await detail.json()) as { ticket: Ticket }).ticket.featureId).toBe(feature.id);
    const featurePage = await app.request(`/api/projects/${sharedId}/features/${feature.id}`, {
      headers: { cookie: member.cookie },
    });
    expect(featurePage.status).toBe(200);
  });

  it("keeps ticket files off the project list and away from other clients", async () => {
    const created = await openTicket(viewer.cookie, sharedId, { title: "With a file", type: "bug" });
    const ticketId = created.body.ticket?.id as string;
    const form = new FormData();
    form.set("file", new File(["stack trace"], "trace.txt", { type: "text/plain" }));
    const uploaded = await app.request(`/api/projects/${sharedId}/tickets/${ticketId}/attachments`, {
      method: "POST",
      headers: { cookie: viewer.cookie, origin: appUrl },
      body: form,
    });
    expect(uploaded.status).toBe(201);
    const fileId = ((await uploaded.json()) as { attachment: { id: string } }).attachment.id;

    const project = await app.request(`/api/projects/${sharedId}`, { headers: { cookie: other.cookie } });
    const names = ((await project.json()) as { attachments: Array<{ filename: string }> }).attachments.map(
      (file) => file.filename,
    );
    expect(names).not.toContain("trace.txt");

    const stranger = await app.request(`/api/attachments/${fileId}`, { headers: { cookie: other.cookie } });
    expect(stranger.status).toBe(404);
    const owner = await app.request(`/api/attachments/${fileId}`, { headers: { cookie: viewer.cookie } });
    expect(owner.status).toBe(200);
    expect(await owner.text()).toBe("stack trace");
    const staff = await app.request(`/api/attachments/${fileId}`, { headers: { cookie: member.cookie } });
    expect(staff.status).toBe(200);
  });
});
