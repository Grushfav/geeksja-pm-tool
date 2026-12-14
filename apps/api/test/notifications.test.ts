import * as schema from "@geeksja/db";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createApp } from "../src/app";
import type { Database } from "../src/db";
import type { EmailMessage } from "../src/email";
import { clientMayReceive, guardNotify } from "../src/notify";
import { migrationsFolder } from "../src/paths";
import { createMemoryBucket } from "../src/storage";
import { bytesToBase64Url, generateVapidKeys, type PushRequest, type VapidKeys } from "../src/web-push";
import { grantAccess, openSession } from "./account";

const appUrl = "http://localhost";
const secret = "test-secret-test-secret-test-secret";

type Note = { id: string; type: string; title: string; body: string | null; link: string | null; readAt: string | null };
type Session = { cookie: string; id: string };

let dbApp: ReturnType<typeof createApp>;
let pushApp: ReturnType<typeof createApp>;
let clientDb: PGlite;
let database: Database;
let ada: Session;
let bea: Session;
let cyd: Session;
let owner: Session;
let viewer: Session;
let other: Session;
let sharedId: string;
let internalId: string;
let vapid: VapidKeys;
const pushes: { endpoint: string; payload: string }[] = [];
const sentMail: EmailMessage[] = [];

async function sendPush(request: PushRequest) {
  if (request.endpoint.endsWith("/boom")) throw new Error("push service down");
  pushes.push({ endpoint: request.endpoint, payload: request.payload });
  if (request.endpoint.endsWith("/gone")) return 410;
  if (request.endpoint.endsWith("/missing")) return 404;
  if (request.endpoint.endsWith("/down")) return 500;
  return 201;
}

beforeAll(async () => {
  clientDb = new PGlite();
  const db = drizzle(clientDb, { schema });
  database = db as unknown as Database;
  await migrate(db, { migrationsFolder });
  const keys = await generateVapidKeys();
  vapid = { ...keys, subject: "mailto:hub@geeksja.com" };
  const base = {
    db: database,
    store: createMemoryBucket(),
    appUrl,
    secret,
    adminEmails: ["owner-notes@geeksja.com"],
    sendPush,
  };
  dbApp = createApp({ ...base, emails: sentMail });
  pushApp = createApp({ ...base, vapid, emails: sentMail });
  ada = await signUp("ada-notes@geeksja.com", "member", "Ada");
  bea = await signUp("bea-notes@geeksja.com", "member", "Bea");
  cyd = await signUp("cyd-notes@geeksja.com", "member", "Cyd");
  owner = await signUp("owner-notes@geeksja.com", "client", "Owner");
  viewer = await signUp("client-notes@geeksja.com", "client", "Client");
  other = await signUp("other-notes@geeksja.com", "client", "Other");
  sharedId = await createProject(ada.cookie, "Shared hub", "shared");
  internalId = await createProject(ada.cookie, "Internal hub", "internal");
  await grantAccess(database, sharedId, viewer.id, ada.id);
  await grantAccess(database, sharedId, other.id, ada.id);
  await grantAccess(database, sharedId, bea.id, ada.id);
  await grantAccess(database, sharedId, cyd.id, ada.id);
  await grantAccess(database, internalId, bea.id, ada.id);
});

afterAll(async () => {
  await clientDb.close();
});

async function signUp(email: string, role: "member" | "client", name: string) {
  const session = await openSession(dbApp, database, email, role, name, ["owner-notes@geeksja.com"]);
  return { cookie: session.cookie, id: session.id };
}

function jsonHeaders(cookie?: string) {
  const headers: Record<string, string> = { "content-type": "application/json", origin: appUrl };
  if (cookie) headers.cookie = cookie;
  return headers;
}

async function createProject(cookie: string, name: string, visibility: "internal" | "shared") {
  const response = await dbApp.request("/api/projects", {
    method: "POST",
    headers: jsonHeaders(cookie),
    body: JSON.stringify({ name, visibility, status: "active" }),
  });
  expect(response.status).toBe(201);
  return ((await response.json()) as { project: { id: string } }).project.id;
}

async function createFeature(
  cookie: string,
  projectId: string,
  title: string,
  extra: { assigneeId?: string; status?: string } = {},
) {
  const response = await dbApp.request(`/api/projects/${projectId}/features`, {
    method: "POST",
    headers: jsonHeaders(cookie),
    body: JSON.stringify({ title, ...extra }),
  });
  expect(response.status).toBe(201);
  return ((await response.json()) as { feature: { id: string } }).feature.id;
}

async function notes(cookie: string, unread = false) {
  const response = await dbApp.request(`/api/notifications?limit=100${unread ? "&unread=1" : ""}`, {
    headers: { cookie },
  });
  expect(response.status).toBe(200);
  return (await response.json()) as { notifications: Note[]; unreadCount: number };
}

function matching(list: Note[], type: string, fragment: string) {
  return list.filter((item) => item.type === type && (item.link ?? "").includes(fragment));
}

function keyPair(value: CryptoKey | CryptoKeyPair): CryptoKeyPair {
  if ("publicKey" in value && "privateKey" in value) return value;
  throw new Error("Expected a key pair.");
}

function rawBytes(value: ArrayBuffer | JsonWebKey): Uint8Array {
  if (!(value instanceof ArrayBuffer)) throw new Error("Expected raw key bytes.");
  return new Uint8Array(value);
}

async function subscriptionKeys() {
  const pair = keyPair(await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]));
  const raw = rawBytes(await crypto.subtle.exportKey("raw", pair.publicKey));
  return { p256dh: bytesToBase64Url(raw), auth: bytesToBase64Url(crypto.getRandomValues(new Uint8Array(16))) };
}

describe("notification rules", () => {
  it("keeps clients off internal work and does not notify the actor", () => {
    expect(clientMayReceive("client", "internal", false)).toBe(false);
    expect(clientMayReceive("client", "shared", true)).toBe(false);
    expect(clientMayReceive("client", "shared", false)).toBe(true);
    expect(clientMayReceive("member", "internal", true)).toBe(true);
  });

  it("swallows a notification failure without leaking the cause", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
    await expect(guardNotify(async () => {
      throw new Error("postgres://user:secret@db.example/hub");
    })).resolves.toBeUndefined();
    expect(String(error.mock.calls[0]?.[0])).not.toContain("postgres://");
    expect(String(error.mock.calls[0]?.[0])).not.toContain("secret");
    error.mockRestore();
  });

  it("requires a session for notification routes", async () => {
    expect((await dbApp.request("/api/notifications")).status).toBe(401);
    expect((await dbApp.request("/api/notifications/unread-count")).status).toBe(401);
    expect((await dbApp.request("/api/notification-preferences")).status).toBe(401);
    expect((await dbApp.request("/api/push")).status).toBe(401);
    const read = await dbApp.request("/api/notifications/read-all", { method: "POST" });
    expect(read.status).toBe(401);
  });

  it("notifies the assignee when a feature is created, and nobody about the initial status", async () => {
    const featureId = await createFeature(ada.cookie, sharedId, "Quiet start", { assigneeId: bea.id });
    const beaNotes = await notes(bea.cookie);
    expect(matching(beaNotes.notifications, "feature.assigned", featureId)).toHaveLength(1);
    expect(matching(beaNotes.notifications, "feature.status", featureId)).toHaveLength(0);
    expect(matching((await notes(ada.cookie)).notifications, "feature.assigned", featureId)).toHaveLength(0);
    expect(matching((await notes(cyd.cookie)).notifications, "feature.assigned", featureId)).toHaveLength(0);
    const plain = await createFeature(ada.cookie, sharedId, "No assignee");
    for (const person of [ada, bea, cyd, viewer]) {
      const list = await notes(person.cookie);
      expect(matching(list.notifications, "feature.assigned", plain)).toHaveLength(0);
      expect(matching(list.notifications, "feature.status", plain)).toHaveLength(0);
    }
  });

  it("notifies project members and clients when a shared feature changes status", async () => {
    const featureId = await createFeature(ada.cookie, sharedId, "Shared status");
    const response = await dbApp.request(`/api/projects/${sharedId}/features/${featureId}`, {
      method: "PATCH",
      headers: jsonHeaders(ada.cookie),
      body: JSON.stringify({ status: "testing" }),
    });
    expect(response.status).toBe(200);
    for (const person of [bea, cyd, viewer, other]) {
      const hit = matching((await notes(person.cookie)).notifications, "feature.status", featureId);
      expect(hit, person.id).toHaveLength(1);
      expect(hit[0]?.title).toContain("Testing");
      expect(hit[0]?.link).toBe(`/projects/${sharedId}/features/${featureId}`);
    }
    expect(matching((await notes(ada.cookie)).notifications, "feature.status", featureId)).toHaveLength(0);
    expect(matching((await notes(owner.cookie)).notifications, "feature.status", featureId)).toHaveLength(0);
  });

  it("hides an internal feature status change from clients", async () => {
    const featureId = await createFeature(ada.cookie, internalId, "Internal status");
    const response = await dbApp.request(`/api/projects/${internalId}/features/${featureId}`, {
      method: "PATCH",
      headers: jsonHeaders(ada.cookie),
      body: JSON.stringify({ status: "development" }),
    });
    expect(response.status).toBe(200);
    expect(matching((await notes(bea.cookie)).notifications, "feature.status", featureId)).toHaveLength(1);
    for (const person of [cyd, owner, viewer, other, ada]) {
      expect(matching((await notes(person.cookie)).notifications, "feature.status", featureId)).toHaveLength(0);
    }
  });

  it("emails people on the project and can filter the inbox", async () => {
    sentMail.length = 0;
    const off = await dbApp.request("/api/notification-preferences", {
      method: "PUT",
      headers: jsonHeaders(cyd.cookie),
      body: JSON.stringify({ featuresEmail: false }),
    });
    expect(off.status).toBe(200);
    const featureId = await createFeature(ada.cookie, sharedId, "Members only mail");
    const changed = await dbApp.request(`/api/projects/${sharedId}/features/${featureId}`, {
      method: "PATCH",
      headers: jsonHeaders(ada.cookie),
      body: JSON.stringify({ status: "testing" }),
    });
    expect(changed.status).toBe(200);
    const tos = sentMail.map((message) => message.to);
    expect(tos).toContain("bea-notes@geeksja.com");
    expect(tos).not.toContain("cyd-notes@geeksja.com");
    expect(tos).not.toContain("owner-notes@geeksja.com");
    expect(sentMail.some((message) => message.subject.includes("Testing") && message.text.includes(sharedId))).toBe(true);

    const byProject = await dbApp.request(`/api/notifications?type=features&project=${sharedId}`, {
      headers: { cookie: bea.cookie },
    });
    expect(byProject.status).toBe(200);
    const projectNotes = (await byProject.json()) as { notifications: Note[] };
    expect(matching(projectNotes.notifications, "feature.status", featureId)).toHaveLength(1);
    expect(projectNotes.notifications.every((item) => (item.link ?? "").includes(sharedId))).toBe(true);

    const mentions = await dbApp.request(`/api/notifications?mention=1&project=${sharedId}`, {
      headers: { cookie: bea.cookie },
    });
    const mentionNotes = (await mentions.json()) as { notifications: Note[] };
    expect(matching(mentionNotes.notifications, "feature.status", featureId)).toHaveLength(0);

    await dbApp.request("/api/notification-preferences", {
      method: "PUT",
      headers: jsonHeaders(cyd.cookie),
      body: JSON.stringify({ featuresEmail: true }),
    });
  });

  it("notifies a board move only when the column changes", async () => {
    const featureId = await createFeature(ada.cookie, sharedId, "Board card");
    const same = await dbApp.request(`/api/projects/${sharedId}/board/moves`, {
      method: "POST",
      headers: jsonHeaders(ada.cookie),
      body: JSON.stringify({ featureId, status: "backlog", index: 0 }),
    });
    expect(same.status).toBe(200);
    expect(matching((await notes(bea.cookie)).notifications, "feature.status", featureId)).toHaveLength(0);
    const moved = await dbApp.request(`/api/projects/${sharedId}/board/moves`, {
      method: "POST",
      headers: jsonHeaders(ada.cookie),
      body: JSON.stringify({ featureId, status: "planned", index: 0 }),
    });
    expect(moved.status).toBe(200);
    expect(matching((await notes(bea.cookie)).notifications, "feature.status", featureId)).toHaveLength(1);
    expect(matching((await notes(viewer.cookie)).notifications, "feature.status", featureId)).toHaveLength(1);
  });

  it("notifies people involved in a feature about an update, and skips everyone else", async () => {
    const featureId = await createFeature(ada.cookie, sharedId, "Update circle", { assigneeId: bea.id });
    const comment = await dbApp.request(`/api/projects/${sharedId}/features/${featureId}/comments`, {
      method: "POST",
      headers: jsonHeaders(viewer.cookie),
      body: JSON.stringify({ body: "I care about this one." }),
    });
    expect(comment.status).toBe(201);
    const update = await dbApp.request(`/api/projects/${sharedId}/features/${featureId}/updates`, {
      method: "POST",
      headers: jsonHeaders(ada.cookie),
      body: JSON.stringify({ body: "The export path is in review." }),
    });
    expect(update.status).toBe(201);
    const beaHit = matching((await notes(bea.cookie)).notifications, "feature.update", featureId);
    const clientHit = matching((await notes(viewer.cookie)).notifications, "feature.update", featureId);
    expect(beaHit).toHaveLength(1);
    expect(clientHit).toHaveLength(1);
    expect(clientHit[0]?.body).toContain("export path");
    for (const person of [ada, cyd, other]) {
      expect(matching((await notes(person.cookie)).notifications, "feature.update", featureId)).toHaveLength(0);
    }

    const hidden = await createFeature(ada.cookie, internalId, "Hidden update", { assigneeId: bea.id });
    const posted = await dbApp.request(`/api/projects/${internalId}/features/${hidden}/updates`, {
      method: "POST",
      headers: jsonHeaders(ada.cookie),
      body: JSON.stringify({ body: "Internal progress." }),
    });
    expect(posted.status).toBe(201);
    expect(matching((await notes(bea.cookie)).notifications, "feature.update", hidden)).toHaveLength(1);
    expect(matching((await notes(viewer.cookie)).notifications, "feature.update", hidden)).toHaveLength(0);
  });

  it("notifies assignees, authors, and earlier commenters, not bystanders", async () => {
    const featureId = await createFeature(ada.cookie, sharedId, "Comment circle", { assigneeId: bea.id });
    const update = await dbApp.request(`/api/projects/${sharedId}/features/${featureId}/updates`, {
      method: "POST",
      headers: jsonHeaders(ada.cookie),
      body: JSON.stringify({ body: "First note." }),
    });
    expect(update.status).toBe(201);
    const updateId = ((await update.json()) as { update: { id: string } }).update.id;
    const onFeature = await dbApp.request(`/api/projects/${sharedId}/features/${featureId}/comments`, {
      method: "POST",
      headers: jsonHeaders(viewer.cookie),
      body: JSON.stringify({ body: "From the client." }),
    });
    expect(onFeature.status).toBe(201);
    const onUpdate = await dbApp.request(`/api/projects/${sharedId}/features/${featureId}/updates/${updateId}/comments`, {
      method: "POST",
      headers: jsonHeaders(cyd.cookie),
      body: JSON.stringify({ body: "From Cyd on the note." }),
    });
    expect(onUpdate.status).toBe(201);

    const beforeClient = matching((await notes(viewer.cookie)).notifications, "comment.created", featureId).length;
    const beforeAda = matching((await notes(ada.cookie)).notifications, "comment.created", featureId).length;
    const beforeCyd = matching((await notes(cyd.cookie)).notifications, "comment.created", featureId).length;
    const beforeBea = matching((await notes(bea.cookie)).notifications, "comment.created", featureId).length;
    const reply = await dbApp.request(`/api/projects/${sharedId}/features/${featureId}/updates/${updateId}/comments`, {
      method: "POST",
      headers: jsonHeaders(bea.cookie),
      body: JSON.stringify({ body: "Bea replies on the note." }),
    });
    expect(reply.status).toBe(201);
    expect(matching((await notes(ada.cookie)).notifications, "comment.created", featureId).length).toBe(beforeAda + 1);
    expect(matching((await notes(cyd.cookie)).notifications, "comment.created", featureId).length).toBe(beforeCyd + 1);
    expect(matching((await notes(viewer.cookie)).notifications, "comment.created", featureId).length).toBe(beforeClient);
    expect(matching((await notes(bea.cookie)).notifications, "comment.created", featureId).length).toBe(beforeBea);

    const featureReply = await dbApp.request(`/api/projects/${sharedId}/features/${featureId}/comments`, {
      method: "POST",
      headers: jsonHeaders(ada.cookie),
      body: JSON.stringify({ body: "Ada on the feature." }),
    });
    expect(featureReply.status).toBe(201);
    const featureNotes = {
      bea: matching((await notes(bea.cookie)).notifications, "comment.created", featureId),
      client: matching((await notes(viewer.cookie)).notifications, "comment.created", featureId),
      cyd: matching((await notes(cyd.cookie)).notifications, "comment.created", featureId),
      ada: matching((await notes(ada.cookie)).notifications, "comment.created", featureId),
    };
    expect(featureNotes.bea.some((item) => item.body?.includes("Ada on the feature"))).toBe(true);
    expect(featureNotes.client.some((item) => item.body?.includes("Ada on the feature"))).toBe(true);
    expect(featureNotes.cyd.some((item) => item.body?.includes("Ada on the feature"))).toBe(false);
    expect(featureNotes.ada.some((item) => item.body?.includes("Ada on the feature"))).toBe(false);

    const hidden = await createFeature(ada.cookie, internalId, "Hidden comments", { assigneeId: bea.id });
    const blocked = await dbApp.request(`/api/projects/${internalId}/features/${hidden}/comments`, {
      method: "POST",
      headers: jsonHeaders(viewer.cookie),
      body: JSON.stringify({ body: "Clients cannot see this." }),
    });
    expect(blocked.status).toBe(404);
    const staffComment = await dbApp.request(`/api/projects/${internalId}/features/${hidden}/comments`, {
      method: "POST",
      headers: jsonHeaders(ada.cookie),
      body: JSON.stringify({ body: "Staff only thread." }),
    });
    expect(staffComment.status).toBe(201);
    expect(matching((await notes(bea.cookie)).notifications, "comment.created", hidden)).toHaveLength(1);
    expect(matching((await notes(viewer.cookie)).notifications, "comment.created", hidden)).toHaveLength(0);
  });

  it("notifies people on the project when a ticket is opened, not the author", async () => {
    const opened = await dbApp.request(`/api/projects/${sharedId}/tickets`, {
      method: "POST",
      headers: jsonHeaders(viewer.cookie),
      body: JSON.stringify({ title: "Shared bug", body: "It fails on save.", type: "bug" }),
    });
    expect(opened.status).toBe(201);
    const ticketId = ((await opened.json()) as { ticket: { id: string } }).ticket.id;
    for (const person of [ada, bea, cyd]) {
      const hit = matching((await notes(person.cookie)).notifications, "ticket.created", ticketId);
      expect(hit, person.id).toHaveLength(1);
      expect(hit[0]?.link).toBe(`/projects/${sharedId}/tickets/${ticketId}`);
    }
    expect(matching((await notes(owner.cookie)).notifications, "ticket.created", ticketId)).toHaveLength(0);
    expect(matching((await notes(viewer.cookie)).notifications, "ticket.created", ticketId)).toHaveLength(0);
    expect(matching((await notes(other.cookie)).notifications, "ticket.created", ticketId)).toHaveLength(1);

    const internal = await dbApp.request(`/api/projects/${internalId}/tickets`, {
      method: "POST",
      headers: jsonHeaders(ada.cookie),
      body: JSON.stringify({ title: "Internal bug", body: "Staff only.", type: "bug" }),
    });
    expect(internal.status).toBe(201);
    const internalTicket = ((await internal.json()) as { ticket: { id: string } }).ticket.id;
    expect(matching((await notes(bea.cookie)).notifications, "ticket.created", internalTicket)).toHaveLength(1);
    for (const person of [cyd, owner]) {
      expect(matching((await notes(person.cookie)).notifications, "ticket.created", internalTicket)).toHaveLength(0);
    }
    for (const person of [ada, viewer, other]) {
      expect(matching((await notes(person.cookie)).notifications, "ticket.created", internalTicket)).toHaveLength(0);
    }
  });

  it("notifies the assignee and the creator about assignment, status, and public messages", async () => {
    const opened = await dbApp.request(`/api/projects/${sharedId}/tickets`, {
      method: "POST",
      headers: jsonHeaders(viewer.cookie),
      body: JSON.stringify({ title: "Needs an owner", body: "Please look.", type: "question" }),
    });
    const ticketId = ((await opened.json()) as { ticket: { id: string } }).ticket.id;
    const self = await dbApp.request(`/api/projects/${sharedId}/tickets/${ticketId}`, {
      method: "PATCH",
      headers: jsonHeaders(ada.cookie),
      body: JSON.stringify({ assigneeId: ada.id }),
    });
    expect(self.status).toBe(200);
    expect(matching((await notes(ada.cookie)).notifications, "ticket.assigned", ticketId)).toHaveLength(0);
    expect(matching((await notes(viewer.cookie)).notifications, "ticket.status", ticketId)).toHaveLength(1);

    const assigned = await dbApp.request(`/api/projects/${sharedId}/tickets/${ticketId}`, {
      method: "PATCH",
      headers: jsonHeaders(ada.cookie),
      body: JSON.stringify({ assigneeId: bea.id }),
    });
    expect(assigned.status).toBe(200);
    expect(matching((await notes(bea.cookie)).notifications, "ticket.assigned", ticketId)).toHaveLength(1);
    expect(matching((await notes(ada.cookie)).notifications, "ticket.assigned", ticketId)).toHaveLength(0);
    expect(matching((await notes(cyd.cookie)).notifications, "ticket.assigned", ticketId)).toHaveLength(0);

    const renamed = await dbApp.request(`/api/projects/${sharedId}/tickets/${ticketId}`, {
      method: "PATCH",
      headers: jsonHeaders(ada.cookie),
      body: JSON.stringify({ title: "Needs an owner still" }),
    });
    expect(renamed.status).toBe(200);
    const statusCount = matching((await notes(viewer.cookie)).notifications, "ticket.status", ticketId).length;

    const moved = await dbApp.request(`/api/projects/${sharedId}/tickets/${ticketId}`, {
      method: "PATCH",
      headers: jsonHeaders(bea.cookie),
      body: JSON.stringify({ status: "investigating" }),
    });
    expect(moved.status).toBe(200);
    expect(matching((await notes(viewer.cookie)).notifications, "ticket.status", ticketId).length).toBe(statusCount + 1);
    expect(matching((await notes(ada.cookie)).notifications, "ticket.status", ticketId)).toHaveLength(0);
    expect(matching((await notes(bea.cookie)).notifications, "ticket.status", ticketId)).toHaveLength(0);

    const message = await dbApp.request(`/api/projects/${sharedId}/tickets/${ticketId}/messages`, {
      method: "POST",
      headers: jsonHeaders(ada.cookie),
      body: JSON.stringify({ body: "We can reproduce the public report." }),
    });
    expect(message.status).toBe(201);
    const clientMessages = matching((await notes(viewer.cookie)).notifications, "ticket.message", ticketId);
    const beaMessages = matching((await notes(bea.cookie)).notifications, "ticket.message", ticketId);
    expect(clientMessages.some((item) => item.body?.includes("public report"))).toBe(true);
    expect(beaMessages.some((item) => item.body?.includes("public report"))).toBe(true);
    expect(matching((await notes(ada.cookie)).notifications, "ticket.message", ticketId)).toHaveLength(0);
    expect(matching((await notes(cyd.cookie)).notifications, "ticket.message", ticketId)).toHaveLength(0);

    const secret = "payroll code 9918";
    const note = await dbApp.request(`/api/projects/${sharedId}/tickets/${ticketId}/messages`, {
      method: "POST",
      headers: jsonHeaders(ada.cookie),
      body: JSON.stringify({ body: secret, internal: true }),
    });
    expect(note.status).toBe(201);
    const clientAfter = await notes(viewer.cookie);
    expect(clientAfter.notifications.some((item) => `${item.title} ${item.body ?? ""}`.includes("9918"))).toBe(false);
    expect(matching(clientAfter.notifications, "ticket.message", ticketId).some((item) => item.title.startsWith("Internal"))).toBe(
      false,
    );
    const beaAfter = matching((await notes(bea.cookie)).notifications, "ticket.message", ticketId);
    expect(beaAfter.some((item) => item.title.startsWith("Internal") && item.body?.includes("9918"))).toBe(true);
    expect(matching((await notes(cyd.cookie)).notifications, "ticket.message", ticketId)).toHaveLength(0);
  });

  it("tells a staff creator about an internal note and still hides it from clients", async () => {
    const opened = await dbApp.request(`/api/projects/${internalId}/tickets`, {
      method: "POST",
      headers: jsonHeaders(ada.cookie),
      body: JSON.stringify({ title: "Staff thread", body: "Keep it inside.", type: "bug" }),
    });
    const ticketId = ((await opened.json()) as { ticket: { id: string } }).ticket.id;
    await dbApp.request(`/api/projects/${internalId}/tickets/${ticketId}`, {
      method: "PATCH",
      headers: jsonHeaders(owner.cookie),
      body: JSON.stringify({ assigneeId: bea.id }),
    });
    const note = await dbApp.request(`/api/projects/${internalId}/tickets/${ticketId}/messages`, {
      method: "POST",
      headers: jsonHeaders(bea.cookie),
      body: JSON.stringify({ body: "Internal ledger 4412", internal: true }),
    });
    expect(note.status).toBe(201);
    expect(matching((await notes(ada.cookie)).notifications, "ticket.message", ticketId).some((item) => item.body?.includes("4412"))).toBe(
      true,
    );
    expect(matching((await notes(bea.cookie)).notifications, "ticket.message", ticketId)).toHaveLength(0);
    expect((await notes(viewer.cookie)).notifications.some((item) => `${item.title} ${item.body ?? ""}`.includes("4412"))).toBe(false);
  });

  it("lists, filters, and marks notifications read for the owner only", async () => {
    const featureId = await createFeature(ada.cookie, sharedId, "Read state");
    await dbApp.request(`/api/projects/${sharedId}/features/${featureId}`, {
      method: "PATCH",
      headers: jsonHeaders(ada.cookie),
      body: JSON.stringify({ status: "ready" }),
    });
    const beaList = await notes(bea.cookie);
    const mine = matching(beaList.notifications, "feature.status", featureId)[0];
    expect(mine?.readAt).toBeNull();
    const denied = await dbApp.request(`/api/notifications/${mine?.id}/read`, {
      method: "POST",
      headers: { cookie: ada.cookie },
    });
    expect(denied.status).toBe(404);
    const marked = await dbApp.request(`/api/notifications/${mine?.id}/read`, {
      method: "POST",
      headers: { cookie: bea.cookie },
    });
    expect(marked.status).toBe(200);
    const markedBody = (await marked.json()) as { notification: Note };
    expect(markedBody.notification.readAt).toBeTruthy();
    const unread = await notes(bea.cookie, true);
    expect(matching(unread.notifications, "feature.status", featureId)).toHaveLength(0);
    const stillThere = matching((await notes(bea.cookie)).notifications, "feature.status", featureId);
    expect(stillThere).toHaveLength(1);
    expect(stillThere[0]?.readAt).toBeTruthy();

    const again = await dbApp.request(`/api/notifications/${mine?.id}/read`, {
      method: "POST",
      headers: { cookie: bea.cookie },
    });
    expect(again.status).toBe(200);

    const adaBefore = (await notes(ada.cookie)).unreadCount;
    const all = await dbApp.request("/api/notifications/read-all", {
      method: "POST",
      headers: { cookie: bea.cookie },
    });
    expect(all.status).toBe(200);
    expect(((await all.json()) as { unreadCount: number }).unreadCount).toBe(0);
    const count = await dbApp.request("/api/notifications/unread-count", { headers: { cookie: bea.cookie } });
    expect(((await count.json()) as { unreadCount: number }).unreadCount).toBe(0);
    expect((await notes(ada.cookie)).unreadCount).toBe(adaBefore);
  });

  it("stores category preferences and skips in-app or push independently", async () => {
    const defaults = await dbApp.request("/api/notification-preferences", { headers: { cookie: cyd.cookie } });
    const initial = (await defaults.json()) as { preferences: Record<string, boolean> };
    expect(initial.preferences.featuresInApp).toBe(true);
    expect(initial.preferences.ticketsPush).toBe(true);
    const empty = await dbApp.request("/api/notification-preferences", {
      method: "PUT",
      headers: jsonHeaders(cyd.cookie),
      body: JSON.stringify({}),
    });
    expect(empty.status).toBe(400);
    const invalid = await dbApp.request("/api/notification-preferences", {
      method: "PUT",
      headers: jsonHeaders(cyd.cookie),
      body: JSON.stringify({ featuresInApp: "yes" }),
    });
    expect(invalid.status).toBe(400);

    const featureId = await createFeature(ada.cookie, sharedId, "Preference feature");
    const off = await dbApp.request("/api/notification-preferences", {
      method: "PUT",
      headers: jsonHeaders(cyd.cookie),
      body: JSON.stringify({ featuresInApp: false }),
    });
    expect(off.status).toBe(200);
    await dbApp.request(`/api/projects/${sharedId}/features/${featureId}`, {
      method: "PATCH",
      headers: jsonHeaders(ada.cookie),
      body: JSON.stringify({ status: "planned" }),
    });
    expect(matching((await notes(cyd.cookie)).notifications, "feature.status", featureId)).toHaveLength(0);
    expect(matching((await notes(bea.cookie)).notifications, "feature.status", featureId)).toHaveLength(1);

    await dbApp.request("/api/notification-preferences", {
      method: "PUT",
      headers: jsonHeaders(cyd.cookie),
      body: JSON.stringify({ featuresInApp: true, ticketsInApp: false, ticketsPush: true }),
    });
    await dbApp.request("/api/notification-preferences", {
      method: "PUT",
      headers: jsonHeaders(bea.cookie),
      body: JSON.stringify({ ticketsPush: false, ticketsInApp: true }),
    });
    const pair = await subscriptionKeys();
    pushes.length = 0;
    const cydSub = await pushApp.request("/api/push/subscriptions", {
      method: "POST",
      headers: jsonHeaders(cyd.cookie),
      body: JSON.stringify({ endpoint: "https://push.example.test/cyd", keys: pair }),
    });
    expect(cydSub.status).toBe(201);
    const beaSub = await pushApp.request("/api/push/subscriptions", {
      method: "POST",
      headers: jsonHeaders(bea.cookie),
      body: JSON.stringify({ endpoint: "https://push.example.test/bea", keys: await subscriptionKeys() }),
    });
    expect(beaSub.status).toBe(201);
    const opened = await pushApp.request(`/api/projects/${sharedId}/tickets`, {
      method: "POST",
      headers: jsonHeaders(viewer.cookie),
      body: JSON.stringify({ title: "Push split", body: "Check the channels.", type: "question" }),
    });
    expect(opened.status).toBe(201);
    const ticketId = ((await opened.json()) as { ticket: { id: string } }).ticket.id;
    expect(matching((await notes(cyd.cookie)).notifications, "ticket.created", ticketId)).toHaveLength(0);
    expect(matching((await notes(bea.cookie)).notifications, "ticket.created", ticketId)).toHaveLength(1);
    expect(pushes.map((item) => item.endpoint)).toContain("https://push.example.test/cyd");
    expect(pushes.map((item) => item.endpoint)).not.toContain("https://push.example.test/bea");
    const payload = pushes.find((item) => item.endpoint === "https://push.example.test/cyd")?.payload ?? "";
    expect(payload).toContain("Push split");
    expect(payload).toContain(`/projects/${sharedId}/tickets/${ticketId}`);

    await dbApp.request("/api/notification-preferences", {
      method: "PUT",
      headers: jsonHeaders(cyd.cookie),
      body: JSON.stringify({
        featuresInApp: true,
        featuresPush: true,
        updatesInApp: true,
        updatesPush: true,
        commentsInApp: true,
        commentsPush: true,
        ticketsInApp: true,
        ticketsPush: true,
      }),
    });
    await dbApp.request("/api/notification-preferences", {
      method: "PUT",
      headers: jsonHeaders(bea.cookie),
      body: JSON.stringify({ ticketsInApp: true, ticketsPush: true }),
    });
  });

  it("hides push setup when VAPID is unset and removes expired subscriptions", async () => {
    const disabled = await dbApp.request("/api/push", { headers: { cookie: ada.cookie } });
    expect(await disabled.json()).toEqual({ enabled: false });
    const enabled = await pushApp.request("/api/push", { headers: { cookie: ada.cookie } });
    const enabledBody = await enabled.text();
    expect(enabledBody).toContain(vapid.publicKey);
    expect(enabledBody).not.toContain(vapid.privateKey);

    const bad = await pushApp.request("/api/push/subscriptions", {
      method: "POST",
      headers: jsonHeaders(ada.cookie),
      body: JSON.stringify({ endpoint: "https://push.example.test/bad", keys: { p256dh: "aa", auth: "bb" } }),
    });
    expect(bad.status).toBe(400);
    const http = await pushApp.request("/api/push/subscriptions", {
      method: "POST",
      headers: jsonHeaders(ada.cookie),
      body: JSON.stringify({ endpoint: "http://push.example.test/nope", keys: await subscriptionKeys() }),
    });
    expect(http.status).toBe(400);

    const sharedKeys = await subscriptionKeys();
    const first = await pushApp.request("/api/push/subscriptions", {
      method: "POST",
      headers: jsonHeaders(ada.cookie),
      body: JSON.stringify({ endpoint: "https://push.example.test/device", keys: sharedKeys }),
    });
    expect(first.status).toBe(201);
    const taken = await pushApp.request("/api/push/subscriptions", {
      method: "POST",
      headers: jsonHeaders(bea.cookie),
      body: JSON.stringify({ endpoint: "https://push.example.test/device", keys: sharedKeys }),
    });
    expect(taken.status).toBe(201);

    const opened = await pushApp.request(`/api/projects/${sharedId}/tickets`, {
      method: "POST",
      headers: jsonHeaders(viewer.cookie),
      body: JSON.stringify({ title: "Device handoff", body: "Who holds the phone.", type: "question" }),
    });
    const ticketId = ((await opened.json()) as { ticket: { id: string } }).ticket.id;
    pushes.length = 0;
    const assigned = await pushApp.request(`/api/projects/${sharedId}/tickets/${ticketId}`, {
      method: "PATCH",
      headers: jsonHeaders(ada.cookie),
      body: JSON.stringify({ assigneeId: bea.id }),
    });
    expect(assigned.status).toBe(200);
    expect(pushes.some((item) => item.endpoint === "https://push.example.test/device")).toBe(true);

    await pushApp.request("/api/push/subscriptions", {
      method: "POST",
      headers: jsonHeaders(bea.cookie),
      body: JSON.stringify({ endpoint: "https://push.example.test/gone", keys: await subscriptionKeys() }),
    });
    await pushApp.request("/api/push/subscriptions", {
      method: "POST",
      headers: jsonHeaders(bea.cookie),
      body: JSON.stringify({ endpoint: "https://push.example.test/missing", keys: await subscriptionKeys() }),
    });
    await pushApp.request("/api/push/subscriptions", {
      method: "POST",
      headers: jsonHeaders(bea.cookie),
      body: JSON.stringify({ endpoint: "https://push.example.test/down", keys: await subscriptionKeys() }),
    });
    pushes.length = 0;
    const ping = await pushApp.request(`/api/projects/${sharedId}/tickets/${ticketId}/messages`, {
      method: "POST",
      headers: jsonHeaders(ada.cookie),
      body: JSON.stringify({ body: "Still with you." }),
    });
    expect(ping.status).toBe(201);
    const firstWave = pushes.map((item) => item.endpoint);
    for (const endpoint of [
      "https://push.example.test/device",
      "https://push.example.test/down",
      "https://push.example.test/gone",
      "https://push.example.test/missing",
    ]) {
      expect(firstWave).toContain(endpoint);
    }
    pushes.length = 0;
    const again = await pushApp.request(`/api/projects/${sharedId}/tickets/${ticketId}/messages`, {
      method: "POST",
      headers: jsonHeaders(viewer.cookie),
      body: JSON.stringify({ body: "Thanks, checking." }),
    });
    expect(again.status).toBe(201);
    const endpoints = pushes.map((item) => item.endpoint);
    expect(endpoints).toContain("https://push.example.test/device");
    expect(endpoints).toContain("https://push.example.test/down");
    expect(endpoints).not.toContain("https://push.example.test/gone");
    expect(endpoints).not.toContain("https://push.example.test/missing");

    const removed = await pushApp.request("/api/push/subscriptions", {
      method: "DELETE",
      headers: jsonHeaders(bea.cookie),
      body: JSON.stringify({ endpoint: "https://push.example.test/down" }),
    });
    expect(removed.status).toBe(204);
  });

  it("still accepts the ticket when push delivery throws", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
    await grantAccess(database, sharedId, owner.id, ada.id);
    await pushApp.request("/api/push/subscriptions", {
      method: "POST",
      headers: jsonHeaders(owner.cookie),
      body: JSON.stringify({ endpoint: "https://push.example.test/boom", keys: await subscriptionKeys() }),
    });
    const opened = await pushApp.request(`/api/projects/${sharedId}/tickets`, {
      method: "POST",
      headers: jsonHeaders(viewer.cookie),
      body: JSON.stringify({ title: "Push blew up", body: "The ticket should still exist.", type: "bug" }),
    });
    expect(opened.status).toBe(201);
    const ticketId = ((await opened.json()) as { ticket: { id: string } }).ticket.id;
    expect(matching((await notes(owner.cookie)).notifications, "ticket.created", ticketId)).toHaveLength(1);
    expect(error).toHaveBeenCalled();
    error.mockRestore();
  });
});
