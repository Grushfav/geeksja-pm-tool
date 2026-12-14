import * as schema from "@geeksja/db";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createApp } from "../src/app";
import type { Database } from "../src/db";
import { migrationsFolder } from "../src/paths";
import { generateReleaseNotes } from "../src/release-notes";
import { createMemoryBucket } from "../src/storage";
import { bytesToBase64Url, generateVapidKeys, type PushRequest } from "../src/web-push";

const appUrl = "http://localhost";
const secret = "test-secret-test-secret-test-secret";

type Session = { cookie: string; id: string };
type Release = {
  id: string;
  version: string;
  name: string | null;
  status: string;
  notes: string;
  releaseDate: string | null;
  releasedAt: string | null;
  featureIds?: string[];
  ticketIds?: string[];
};
type Note = { type: string; title: string; link: string | null };

let dbApp: ReturnType<typeof createApp>;
let pushApp: ReturnType<typeof createApp>;
let clientDb: PGlite;
let ada: Session;
let bea: Session;
let client: Session;
let sharedId: string;
let internalId: string;
const pushes: { endpoint: string; payload: string }[] = [];

async function sendPush(request: PushRequest) {
  if (request.endpoint.endsWith("/boom")) throw new Error("push service down");
  pushes.push({ endpoint: request.endpoint, payload: request.payload });
  return 201;
}

beforeAll(async () => {
  clientDb = new PGlite();
  const db = drizzle(clientDb, { schema });
  await migrate(db, { migrationsFolder });
  const keys = await generateVapidKeys();
  const base = {
    db: db as unknown as Database,
    store: createMemoryBucket(),
    appUrl,
    secret,
    adminEmails: ["owner-release@geeksja.com"],
    sendPush,
  };
  dbApp = createApp(base);
  pushApp = createApp({ ...base, vapid: { ...keys, subject: "mailto:hub@geeksja.com" } });
  ada = await signUp("ada-release@geeksja.com", "member", "Ada");
  bea = await signUp("bea-release@geeksja.com", "member", "Bea");
  client = await signUp("client-release@geeksja.com", "client", "Client");
  sharedId = await createProject(ada.cookie, "Shared hub", "shared");
  internalId = await createProject(ada.cookie, "Internal hub", "internal");
});

afterAll(async () => {
  await clientDb.close();
});

function cookieHeader(response: Response) {
  const cookies = typeof response.headers.getSetCookie === "function" ? response.headers.getSetCookie() : [];
  return cookies.map((cookie) => cookie.split(";")[0]).join("; ");
}

async function signUp(email: string, role: "member" | "client", name: string) {
  const response = await dbApp.request("/api/auth/sign-up/email", {
    method: "POST",
    headers: { "content-type": "application/json", origin: appUrl },
    body: JSON.stringify({ email, password: "password123", name, role }),
  });
  const body = (await response.json()) as { user?: { id?: string } };
  expect(response.status, JSON.stringify(body)).toBe(200);
  const cookie = cookieHeader(response);
  const session = await dbApp.request("/api/auth/get-session", { headers: { cookie, origin: appUrl } });
  const sessionBody = (await session.json()) as { user: { id: string } };
  return { cookie, id: sessionBody.user.id };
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

async function createFeature(cookie: string, projectId: string, title: string, status = "ready", description?: string) {
  const response = await dbApp.request(`/api/projects/${projectId}/features`, {
    method: "POST",
    headers: jsonHeaders(cookie),
    body: JSON.stringify({ title, status, description }),
  });
  expect(response.status).toBe(201);
  return ((await response.json()) as { feature: { id: string; status: string; release: unknown } }).feature;
}

async function createTicket(cookie: string, projectId: string, title: string, type: string) {
  const response = await dbApp.request(`/api/projects/${projectId}/tickets`, {
    method: "POST",
    headers: jsonHeaders(cookie),
    body: JSON.stringify({ title, body: "Details for the release.", type }),
  });
  expect(response.status).toBe(201);
  return ((await response.json()) as { ticket: { id: string } }).ticket.id;
}

async function notes(cookie: string) {
  const response = await dbApp.request("/api/notifications?limit=100", { headers: { cookie } });
  expect(response.status).toBe(200);
  return (await response.json()) as { notifications: Note[] };
}

function matching(list: Note[], releaseId: string) {
  return list.filter((item) => item.type === "release.published" && (item.link ?? "").includes(releaseId));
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

describe("release notes", () => {
  it("groups features and tickets into new features, improvements, and fixes", () => {
    const notes = generateReleaseNotes({
      features: [
        { title: "Export", description: null },
        { title: "Dark mode", description: "A quieter palette for night work. More later." },
      ],
      tickets: [
        { title: "CSV drops a row", type: "bug" },
        { title: "Bulk rename", type: "feature_request" },
        { title: "How do I export?", type: "question" },
      ],
    });
    expect(notes).toBe(
      [
        "## New features",
        "",
        "- **Dark mode** — A quieter palette for night work.",
        "- **Export**",
        "",
        "## Improvements",
        "",
        "- **Bulk rename**",
        "- **How do I export?**",
        "",
        "## Fixes",
        "",
        "- **CSV drops a row**",
      ].join("\n"),
    );
  });

  it("omits empty groups", () => {
    expect(generateReleaseNotes({ features: [], tickets: [{ title: "Crash on save", type: "bug" }] })).toBe(
      ["## Fixes", "", "- **Crash on save**"].join("\n"),
    );
    expect(generateReleaseNotes({ features: [], tickets: [] })).toBe("");
  });
});

describe("releases", () => {
  it("requires a session", async () => {
    expect((await dbApp.request(`/api/projects/${sharedId}/releases`)).status).toBe(401);
    expect((await dbApp.request("/api/releases")).status).toBe(401);
    const created = await dbApp.request(`/api/projects/${sharedId}/releases`, {
      method: "POST",
      headers: jsonHeaders(),
      body: JSON.stringify({ version: "1.0.0" }),
    });
    expect(created.status).toBe(401);
  });

  it("keeps drafts and scheduled releases off client and internal projects", async () => {
    const feature = await createFeature(ada.cookie, sharedId, "Quiet start", "ready");
    const draft = await dbApp.request(`/api/projects/${sharedId}/releases`, {
      method: "POST",
      headers: jsonHeaders(ada.cookie),
      body: JSON.stringify({ version: "1.0.0-draft", name: "Quiet", status: "draft", featureIds: [feature.id] }),
    });
    expect(draft.status).toBe(201);
    const draftBody = (await draft.json()) as { release: Release };
    expect(draftBody.release.releasedAt).toBeNull();

    const scheduled = await dbApp.request(`/api/projects/${sharedId}/releases`, {
      method: "POST",
      headers: jsonHeaders(ada.cookie),
      body: JSON.stringify({ version: "1.1.0", status: "scheduled", releaseDate: "2026-12-20" }),
    });
    expect(scheduled.status).toBe(201);

    const clientList = await dbApp.request(`/api/projects/${sharedId}/releases`, { headers: { cookie: client.cookie } });
    expect(clientList.status).toBe(200);
    expect(((await clientList.json()) as { releases: Release[] }).releases).toEqual([]);

    const hidden = await dbApp.request(`/api/projects/${sharedId}/releases/${draftBody.release.id}`, {
      headers: { cookie: client.cookie },
    });
    expect(hidden.status).toBe(404);

    const internalList = await dbApp.request(`/api/projects/${internalId}/releases`, { headers: { cookie: client.cookie } });
    expect(internalList.status).toBe(404);
    const internalCreate = await dbApp.request(`/api/projects/${internalId}/releases`, {
      method: "POST",
      headers: jsonHeaders(client.cookie),
      body: JSON.stringify({ version: "9.9.9" }),
    });
    expect(internalCreate.status).toBe(404);

    const denied = await dbApp.request(`/api/projects/${sharedId}/releases`, {
      method: "POST",
      headers: jsonHeaders(client.cookie),
      body: JSON.stringify({ version: "2.0.0" }),
    });
    expect(denied.status).toBe(403);
    const overview = await dbApp.request("/api/releases", { headers: { cookie: client.cookie } });
    expect(overview.status).toBe(403);

    const staff = await dbApp.request("/api/releases", { headers: { cookie: ada.cookie } });
    expect(staff.status).toBe(200);
    const overviewBody = (await staff.json()) as { releases: Array<Release & { projectName: string }> };
    expect(overviewBody.releases.some((release) => release.version === "1.0.0-draft")).toBe(true);

    const featureAfter = await dbApp.request(`/api/projects/${sharedId}/features/${feature.id}`, {
      headers: { cookie: client.cookie },
    });
    const seen = (await featureAfter.json()) as { feature: { release: unknown; status: string } };
    expect(seen.feature.status).toBe("ready");
    expect(seen.feature.release).toBeNull();
  });

  it("publishes included features, records released_at, and notifies the right people", async () => {
    const shipping = await createFeature(ada.cookie, sharedId, "Dark mode", "ready", "A quieter palette.");
    const staying = await createFeature(ada.cookie, sharedId, "Leave this", "backlog");
    const bug = await createTicket(ada.cookie, sharedId, "CSV drops a row", "bug");
    const request = await createTicket(client.cookie, sharedId, "Bulk rename", "feature_request");

    const preview = await dbApp.request(`/api/projects/${sharedId}/releases/notes`, {
      method: "POST",
      headers: jsonHeaders(ada.cookie),
      body: JSON.stringify({ featureIds: [shipping.id], ticketIds: [bug, request] }),
    });
    expect(preview.status).toBe(200);
    const previewBody = (await preview.json()) as { notes: string };
    expect(previewBody.notes).toContain("## New features");
    expect(previewBody.notes).toContain("Dark mode");
    expect(previewBody.notes).toContain("## Improvements");
    expect(previewBody.notes).toContain("Bulk rename");
    expect(previewBody.notes).toContain("## Fixes");
    expect(previewBody.notes).toContain("CSV drops a row");

    const clientNotes = await dbApp.request(`/api/projects/${sharedId}/releases/notes`, {
      method: "POST",
      headers: jsonHeaders(client.cookie),
      body: JSON.stringify({ featureIds: [shipping.id], ticketIds: [] }),
    });
    expect(clientNotes.status).toBe(403);

    const created = await dbApp.request(`/api/projects/${sharedId}/releases`, {
      method: "POST",
      headers: jsonHeaders(ada.cookie),
      body: JSON.stringify({
        version: "1.4.0",
        name: "Spring drop",
        status: "draft",
        notes: previewBody.notes,
        featureIds: [shipping.id],
        ticketIds: [bug, request],
      }),
    });
    expect(created.status).toBe(201);
    const releaseId = ((await created.json()) as { release: Release }).release.id;

    const duplicate = await dbApp.request(`/api/projects/${sharedId}/releases`, {
      method: "POST",
      headers: jsonHeaders(ada.cookie),
      body: JSON.stringify({ version: "1.4.0" }),
    });
    expect(duplicate.status).toBe(409);

    const published = await dbApp.request(`/api/projects/${sharedId}/releases/${releaseId}`, {
      method: "PATCH",
      headers: jsonHeaders(ada.cookie),
      body: JSON.stringify({ status: "released" }),
    });
    expect(published.status).toBe(200);
    const publishedBody = (await published.json()) as { release: Release };
    expect(publishedBody.release.status).toBe("released");
    expect(publishedBody.release.releasedAt).toEqual(expect.any(String));
    expect(publishedBody.release.releaseDate).toEqual(expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/));
    expect(publishedBody.release.featureIds).toEqual([shipping.id]);

    const shipped = await dbApp.request(`/api/projects/${sharedId}/features/${shipping.id}`, {
      headers: { cookie: client.cookie },
    });
    const shippedBody = (await shipped.json()) as {
      feature: { status: string; release: { id: string; version: string; status: string } | null };
    };
    expect(shippedBody.feature.status).toBe("released");
    expect(shippedBody.feature.release).toMatchObject({ id: releaseId, version: "1.4.0", status: "released" });

    const untouched = await dbApp.request(`/api/projects/${sharedId}/features/${staying.id}`, {
      headers: { cookie: ada.cookie },
    });
    expect(((await untouched.json()) as { feature: { status: string } }).feature.status).toBe("backlog");

    const clientList = await dbApp.request(`/api/projects/${sharedId}/releases`, { headers: { cookie: client.cookie } });
    const visible = ((await clientList.json()) as { releases: Release[] }).releases.map((release) => release.version);
    expect(visible).toContain("1.4.0");
    expect(visible).not.toContain("1.0.0-draft");
    expect(visible).not.toContain("1.1.0");

    const clientDetail = await dbApp.request(`/api/projects/${sharedId}/releases/${releaseId}`, {
      headers: { cookie: client.cookie },
    });
    expect(clientDetail.status).toBe(200);

    for (const person of [bea, client]) {
      expect(matching((await notes(person.cookie)).notifications, releaseId)).toHaveLength(1);
    }
    expect(matching((await notes(ada.cookie)).notifications, releaseId)).toHaveLength(0);

    const edited = await dbApp.request(`/api/projects/${sharedId}/releases/${releaseId}`, {
      method: "PATCH",
      headers: jsonHeaders(ada.cookie),
      body: JSON.stringify({ notes: `${previewBody.notes}\n\nThanks.` }),
    });
    expect(edited.status).toBe(200);
    expect(matching((await notes(bea.cookie)).notifications, releaseId)).toHaveLength(1);

    const internalFeature = await createFeature(ada.cookie, internalId, "Internal only", "ready");
    const internalRelease = await dbApp.request(`/api/projects/${internalId}/releases`, {
      method: "POST",
      headers: jsonHeaders(ada.cookie),
      body: JSON.stringify({ version: "0.9.0", status: "released", featureIds: [internalFeature.id] }),
    });
    expect(internalRelease.status).toBe(201);
    const internalIdRelease = ((await internalRelease.json()) as { release: Release }).release.id;
    expect(matching((await notes(bea.cookie)).notifications, internalIdRelease)).toHaveLength(1);
    expect(matching((await notes(client.cookie)).notifications, internalIdRelease)).toHaveLength(0);
    const internalHidden = await dbApp.request(`/api/projects/${internalId}/releases/${internalIdRelease}`, {
      headers: { cookie: client.cookie },
    });
    expect(internalHidden.status).toBe(404);

    const removed = await dbApp.request(`/api/projects/${sharedId}/releases/${releaseId}`, {
      method: "DELETE",
      headers: { cookie: client.cookie },
    });
    expect(removed.status).toBe(403);
    const gone = await dbApp.request(`/api/projects/${sharedId}/releases/${releaseId}`, {
      method: "DELETE",
      headers: { cookie: ada.cookie },
    });
    expect(gone.status).toBe(204);
    const after = await dbApp.request(`/api/projects/${sharedId}/releases/${releaseId}`, { headers: { cookie: ada.cookie } });
    expect(after.status).toBe(404);
  });

  it("respects the releases preference and still publishes when push throws", async () => {
    const feature = await createFeature(ada.cookie, sharedId, "Push me", "testing");
    await dbApp.request("/api/notification-preferences", {
      method: "PUT",
      headers: jsonHeaders(bea.cookie),
      body: JSON.stringify({ releasesInApp: false, releasesPush: true }),
    });
    const pair = await subscriptionKeys();
    pushes.length = 0;
    const subscribed = await pushApp.request("/api/push/subscriptions", {
      method: "POST",
      headers: jsonHeaders(bea.cookie),
      body: JSON.stringify({ endpoint: "https://push.example.test/bea-release", keys: pair }),
    });
    expect(subscribed.status).toBe(201);
    const boom = await pushApp.request("/api/push/subscriptions", {
      method: "POST",
      headers: jsonHeaders(client.cookie),
      body: JSON.stringify({ endpoint: "https://push.example.test/boom", keys: await subscriptionKeys() }),
    });
    expect(boom.status).toBe(201);

    const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const published = await pushApp.request(`/api/projects/${sharedId}/releases`, {
      method: "POST",
      headers: jsonHeaders(ada.cookie),
      body: JSON.stringify({ version: "1.5.0", status: "released", featureIds: [feature.id], notes: "Ship it." }),
    });
    expect(published.status).toBe(201);
    const releaseId = ((await published.json()) as { release: Release }).release.id;
    expect(matching((await notes(bea.cookie)).notifications, releaseId)).toHaveLength(0);
    expect(matching((await notes(client.cookie)).notifications, releaseId)).toHaveLength(1);
    expect(pushes.map((item) => item.endpoint)).toContain("https://push.example.test/bea-release");
    expect(error).toHaveBeenCalled();
    error.mockRestore();

    await dbApp.request("/api/notification-preferences", {
      method: "PUT",
      headers: jsonHeaders(bea.cookie),
      body: JSON.stringify({ releasesInApp: true, releasesPush: false }),
    });
    pushes.length = 0;
    const again = await pushApp.request(`/api/projects/${sharedId}/releases`, {
      method: "POST",
      headers: jsonHeaders(ada.cookie),
      body: JSON.stringify({ version: "1.6.0", status: "released" }),
    });
    expect(again.status).toBe(201);
    const againId = ((await again.json()) as { release: Release }).release.id;
    expect(matching((await notes(bea.cookie)).notifications, againId)).toHaveLength(1);
    expect(pushes.map((item) => item.endpoint)).not.toContain("https://push.example.test/bea-release");

    const prefs = await dbApp.request("/api/notification-preferences", { headers: { cookie: ada.cookie } });
    const prefBody = (await prefs.json()) as { preferences: { releasesInApp: boolean; releasesPush: boolean } };
    expect(prefBody.preferences.releasesInApp).toBe(true);
    expect(prefBody.preferences.releasesPush).toBe(true);
  });
});
