import {
  attachments,
  projectMembers,
  projects,
  users,
  type projectStatus,
  type projectVisibility,
} from "@geeksja/db";
import { and, desc, eq, isNull } from "drizzle-orm";
import { Hono, type Context } from "hono";
import { cors } from "hono/cors";
import { z } from "zod";
import { insertCredentialUser } from "./accounts";
import { blankToNull, clientIsMember, findVisibleProject, readJson, UUID_RE, type SessionVariables } from "./access";
import { createAuth, trustedOrigins, type Auth } from "./auth";
import type { Database } from "./db";
import { deliverEmail, type EmailGateway, type EmailMessage } from "./email";
import { registerInvites } from "./invites";
import { passwordProblem } from "./passwords";
import { canWriteProjects, normalizeRole } from "./roles";
import type { ObjectStore } from "./storage";
import { registerBoard } from "./board";
import { createNotifier, projectAudience } from "./notify";
import { registerNotifications } from "./notifications";
import { registerReleases } from "./releases";
import { registerTickets, ticketFileVisible } from "./tickets";
import { registerTracker } from "./tracker";
import { sendWebPush, usableVapid, type PushRequest, type VapidKeys } from "./web-push";

type ProjectStatus = (typeof projectStatus.enumValues)[number];
type ProjectVisibility = (typeof projectVisibility.enumValues)[number];

const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;

const allowedTypes = new Set([
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/gif",
  "application/pdf",
  "text/plain",
]);

const statusSchema = z.enum(["draft", "active", "paused", "archived"]);
const visibilitySchema = z.enum(["internal", "shared"]);

const createProjectSchema = z.object({
  name: z.string().trim().min(2, "Name must be at least 2 characters.").max(120),
  summary: z.string().trim().max(280, "Summary must be 280 characters or fewer.").optional(),
  description: z.string().trim().max(20000, "Description is too long.").optional(),
  status: statusSchema.optional(),
  visibility: visibilitySchema.optional(),
});

const updateProjectSchema = createProjectSchema
  .partial()
  .refine((value) => Object.values(value).some((item) => item !== undefined), {
    message: "Provide a field to update.",
  });

type Variables = SessionVariables;

export type AppOptions = {
  db: Database;
  store: ObjectStore;
  appUrl: string;
  secret: string;
  adminEmails: string[];
  vapid?: VapidKeys | null;
  sendPush?: (request: PushRequest) => Promise<number>;
  email?: EmailGateway;
  emails?: EmailMessage[];
};

export function createApp(options: AppOptions) {
  const email: EmailGateway = {
    apiUrl: options.email?.apiUrl || "https://email-api-gateway.grushfav.workers.dev",
    apiKey: options.email?.apiKey,
    from: options.email?.from || "gavin@geeksja.com",
    fromName: options.email?.fromName || "GeeksJA Hub",
  };
  const auth = createAuth({
    ...options,
    sendEmail: (message) => deliverEmail(email, message, options.emails).then(() => undefined),
  });
  const origins = trustedOrigins(options.appUrl);
  const app = new Hono<{ Variables: Variables }>();

  app.onError((error, c) => {
    console.error(JSON.stringify({ event: "api_error", path: c.req.path, message: error.message }));
    return c.json({ error: "Something went wrong." }, 500);
  });

  app.notFound((c) => c.json({ error: "Not found." }, 404));

  app.use(
    "/api/*",
    cors({
      origin: (origin) => (origins.includes(origin) ? origin : null),
      allowHeaders: ["Content-Type", "Authorization"],
      allowMethods: ["GET", "POST", "PATCH", "PUT", "DELETE", "OPTIONS"],
      credentials: true,
    }),
  );

  app.get("/api/health", (c) => c.json({ ok: true, service: "geeksja-hub-api" }));

  app.on(["GET", "POST"], "/api/auth/*", async (c) => {
    const pathname = new URL(c.req.url).pathname;
    let request = c.req.raw;
    if (c.req.method === "POST" && pathname.endsWith("/sign-up/email")) {
      return bootstrapOrReject(request, options, auth);
    }
    if (c.req.method === "POST" && pathname.endsWith("/reset-password")) {
      const checked = await guardResetPassword(request);
      if (checked instanceof Response) return checked;
      request = checked;
    }
    const rewritten = rewriteAuthRequest(request, options.appUrl, origins);
    if (rewritten instanceof Response) return rewritten;
    return auth.handler(rewritten);
  });

  app.use("/api/projects", (c, next) => requireUser(c, next, auth));
  app.use("/api/projects/*", (c, next) => requireUser(c, next, auth));
  app.use("/api/attachments/*", (c, next) => requireUser(c, next, auth));

  app.get("/api/projects", async (c) => {
    const role = c.get("role");
    const base = options.db
      .select({ project: projects, ownerName: users.name })
      .from(projects)
      .innerJoin(users, eq(projects.ownerId, users.id));
    const rows =
      role === "client"
        ? await base
            .innerJoin(
              projectMembers,
              and(eq(projectMembers.projectId, projects.id), eq(projectMembers.userId, c.get("userId"))),
            )
            .where(eq(projects.visibility, "shared"))
            .orderBy(desc(projects.updatedAt))
            .limit(100)
        : await base.orderBy(desc(projects.updatedAt)).limit(100);
    return c.json({ projects: rows.map((row) => serializeProject(row.project, row.ownerName)) });
  });

  app.post("/api/projects", async (c) => {
    if (!canWriteProjects(c.get("role"))) {
      return c.json({ error: "You don't have permission to add projects." }, 403);
    }
    const body = await readJson(c.req.raw);
    if (body instanceof Response) return body;
    const parsed = createProjectSchema.safeParse(body);
    if (!parsed.success) return c.json({ error: parsed.error.issues[0]?.message ?? "Invalid project." }, 400);

    const id = crypto.randomUUID();
    const slug = await uniqueSlug(options.db, parsed.data.name);
    const now = new Date();
    const [created] = await options.db
      .insert(projects)
      .values({
        id,
        name: parsed.data.name,
        slug,
        summary: blankToNull(parsed.data.summary) ?? null,
        description: blankToNull(parsed.data.description) ?? null,
        status: parsed.data.status ?? "draft",
        visibility: parsed.data.visibility ?? "internal",
        ownerId: c.get("userId"),
        createdAt: now,
        updatedAt: now,
      })
      .returning();
    await options.db
      .insert(projectMembers)
      .values({ projectId: id, userId: c.get("userId"), addedBy: c.get("userId") })
      .onConflictDoNothing();
    const owner = await options.db
      .select({ name: users.name })
      .from(users)
      .where(eq(users.id, c.get("userId")))
      .limit(1);
    return c.json({ project: serializeProject(created, owner[0]?.name ?? "Member") }, 201);
  });

  app.get("/api/projects/:id/notification-audience", async (c) => {
    const visible = await findVisibleProject(options.db, c.req.param("id"), c.get("role"), c.get("userId"));
    if (!visible) return c.json({ error: "Project not found." }, 404);
    if (!canWriteProjects(c.get("role"))) return c.json({ error: "You don't have permission to publish." }, 403);
    const ids = await projectAudience(options.db, visible.project.id, visible.project.visibility, false);
    const count = ids.filter((id) => id !== c.get("userId")).length;
    return c.json({ count });
  });

  app.get("/api/projects/:id", async (c) => {
    const project = await findVisibleProject(options.db, c.req.param("id"), c.get("role"), c.get("userId"));
    if (!project) return c.json({ error: "Project not found." }, 404);
    const files = await options.db
      .select()
      .from(attachments)
      .where(and(eq(attachments.projectId, project.project.id), isNull(attachments.ticketId)))
      .orderBy(desc(attachments.createdAt));
    return c.json({
      project: serializeProject(project.project, project.ownerName),
      attachments: files.map(serializeAttachment),
    });
  });

  app.patch("/api/projects/:id", async (c) => {
    if (!canWriteProjects(c.get("role"))) {
      return c.json({ error: "You don't have permission to change projects." }, 403);
    }
    const existing = await findVisibleProject(options.db, c.req.param("id"), c.get("role"), c.get("userId"));
    if (!existing) return c.json({ error: "Project not found." }, 404);
    const body = await readJson(c.req.raw);
    if (body instanceof Response) return body;
    const parsed = updateProjectSchema.safeParse(body);
    if (!parsed.success) return c.json({ error: parsed.error.issues[0]?.message ?? "Invalid project." }, 400);

    const [updated] = await options.db
      .update(projects)
      .set({
        name: parsed.data.name,
        summary: blankToNull(parsed.data.summary),
        description: blankToNull(parsed.data.description),
        status: parsed.data.status,
        visibility: parsed.data.visibility,
        updatedAt: new Date(),
      })
      .where(eq(projects.id, existing.project.id))
      .returning();
    return c.json({ project: serializeProject(updated, existing.ownerName) });
  });

  app.delete("/api/projects/:id", async (c) => {
    if (!canWriteProjects(c.get("role"))) {
      return c.json({ error: "You don't have permission to delete projects." }, 403);
    }
    const existing = await findVisibleProject(options.db, c.req.param("id"), c.get("role"), c.get("userId"));
    if (!existing) return c.json({ error: "Project not found." }, 404);
    const files = await options.db
      .select({ key: attachments.key })
      .from(attachments)
      .where(eq(attachments.projectId, existing.project.id));
    await options.db.delete(projects).where(eq(projects.id, existing.project.id));
    await Promise.all(
      files.map(async (file) => {
        try {
          await options.store.delete(file.key);
        } catch (error) {
          console.error(
            JSON.stringify({
              event: "attachment_delete_failed",
              message: error instanceof Error ? error.message : "delete failed",
            }),
          );
        }
      }),
    );
    return c.body(null, 204);
  });

  app.post("/api/projects/:id/attachments", async (c) => {
    if (!canWriteProjects(c.get("role"))) {
      return c.json({ error: "You don't have permission to add files." }, 403);
    }
    const existing = await findVisibleProject(options.db, c.req.param("id"), c.get("role"), c.get("userId"));
    if (!existing) return c.json({ error: "Project not found." }, 404);
    const length = Number(c.req.header("content-length") ?? "0");
    if (Number.isFinite(length) && length > MAX_UPLOAD_BYTES + 64 * 1024) {
      return c.json({ error: "File is larger than 5 MB." }, 413);
    }
    const body = await c.req.parseBody();
    const file = body.file;
    if (!(file instanceof File)) return c.json({ error: "Choose a file to upload." }, 400);
    if (file.size === 0) return c.json({ error: "That file is empty." }, 400);
    if (file.size > MAX_UPLOAD_BYTES) return c.json({ error: "File is larger than 5 MB." }, 413);
    const contentType = (file.type || "application/octet-stream").split(";")[0]?.trim().toLowerCase();
    if (!contentType || !allowedTypes.has(contentType)) {
      return c.json({ error: "Upload a PNG, JPEG, WebP, GIF, PDF, or text file." }, 415);
    }
    const filename = safeFilename(file.name);
    const id = crypto.randomUUID();
    const key = `projects/${existing.project.id}/${id}-${filename}`;
    const bytes = new Uint8Array(await file.arrayBuffer());
    await options.store.put(key, bytes, { httpMetadata: { contentType } });
    try {
      const [saved] = await options.db
        .insert(attachments)
        .values({
          id,
          projectId: existing.project.id,
          userId: c.get("userId"),
          key,
          filename,
          contentType,
          size: file.size,
        })
        .returning();
      return c.json({ attachment: serializeAttachment(saved) }, 201);
    } catch (error) {
      await options.store.delete(key).catch(() => undefined);
      throw error;
    }
  });

  app.get("/api/attachments/:id", async (c) => {
    const id = c.req.param("id");
    if (!UUID_RE.test(id)) return c.json({ error: "File not found." }, 404);
    const rows = await options.db
      .select({ attachment: attachments, visibility: projects.visibility })
      .from(attachments)
      .innerJoin(projects, eq(attachments.projectId, projects.id))
      .where(and(eq(attachments.id, id)))
      .limit(1);
    const row = rows[0];
    if (!row) return c.json({ error: "File not found." }, 404);
    if (c.get("role") === "client" && row.visibility !== "shared") {
      return c.json({ error: "File not found." }, 404);
    }
    if (c.get("role") === "client" && !(await clientIsMember(options.db, row.attachment.projectId, c.get("userId")))) {
      return c.json({ error: "File not found." }, 404);
    }
    if (row.attachment.ticketId) {
      const allowed = await ticketFileVisible(options.db, row.attachment.ticketId, c.get("role"), c.get("userId"));
      if (!allowed) return c.json({ error: "File not found." }, 404);
    }
    const object = await options.store.get(row.attachment.key);
    if (!object) return c.json({ error: "File not found." }, 404);
    const headers = new Headers();
    headers.set("content-type", row.attachment.contentType);
    headers.set("content-disposition", `${disposition(row.attachment.contentType)}; filename="${row.attachment.filename}"`);
    headers.set("cache-control", "private, max-age=0");
    headers.set("x-content-type-options", "nosniff");
    return new Response(object.body, { headers });
  });

  const guard = (c: Context<{ Variables: Variables }>, next: () => Promise<void>) => requireUser(c, next, auth);
  const vapid = usableVapid(options.vapid);
  const notifier = createNotifier({
    db: options.db,
    vapid,
    appUrl: options.appUrl,
    sendPush: options.sendPush ?? sendWebPush,
    sendEmail: (message) => deliverEmail(email, message, options.emails).then(() => undefined),
  });
  registerInvites(app, options.db, auth, { appUrl: options.appUrl, adminEmails: options.adminEmails, email, emails: options.emails });
  registerTracker(app, options.db, guard, notifier);
  registerBoard(app, options.db, notifier);
  registerTickets(app, options.db, options.store, guard, notifier);
  registerNotifications(app, options.db, guard, vapid);
  registerReleases(app, options.db, guard, notifier);

  return app;
}

async function requireUser(c: Context<{ Variables: Variables }>, next: () => Promise<void>, auth: Auth) {
  const session = await auth.api.getSession({ headers: c.req.raw.headers });
  if (!session) return c.json({ error: "Sign in required." }, 401);
  c.set("userId", session.user.id);
  c.set("role", normalizeRole(session.user.role));
  await next();
}

async function bootstrapOrReject(request: Request, options: AppOptions, auth: Auth) {
  let payload: { email?: unknown; password?: unknown; name?: unknown };
  try {
    payload = (await request.json()) as { email?: unknown; password?: unknown; name?: unknown };
  } catch {
    return Response.json({ error: "Expected JSON." }, { status: 400 });
  }
  const email = String(payload.email ?? "").trim().toLowerCase();
  const password = String(payload.password ?? "");
  const name = String(payload.name ?? "").trim();
  const admins = await options.db.select({ id: users.id }).from(users).where(eq(users.role, "admin")).limit(1);
  const bootstrap = options.adminEmails.includes(email) && admins.length === 0;
  if (!bootstrap) {
    return Response.json({ error: "GeeksJA Hub is invite-only.", code: "INVITE_ONLY" }, { status: 403 });
  }
  if (name.length < 2 || password.length < 8 || password.length > 128) {
    return Response.json({ error: "Name and a password of at least 8 characters are required." }, { status: 400 });
  }
  try {
    await insertCredentialUser(options.db, { email, name, password, role: "admin", emailVerified: true });
  } catch {
    return Response.json({ error: "Could not create the admin account." }, { status: 409 });
  }
  return auth.api.signInEmail({
    body: { email, password },
    headers: request.headers,
    asResponse: true,
  });
}

async function guardResetPassword(request: Request) {
  const raw = await request.text();
  let password = "";
  try {
    const body = JSON.parse(raw) as { newPassword?: unknown };
    password = typeof body.newPassword === "string" ? body.newPassword : "";
  } catch {
    return Response.json({ error: "Expected JSON." }, { status: 400 });
  }
  const problem = passwordProblem(password, "");
  if (problem) return Response.json({ error: problem, message: problem }, { status: 400 });
  const headers = new Headers(request.headers);
  return new Request(request.url, { method: request.method, headers, body: raw });
}

function rewriteAuthRequest(request: Request, appUrl: string, origins: string[]) {
  const origin = request.headers.get("origin");
  if (origin && !origins.includes(origin)) {
    return Response.json({ error: "Untrusted origin." }, { status: 403 });
  }
  const current = new URL(request.url);
  const rewritten = new URL(current.pathname + current.search, appUrl);
  const headers = new Headers(request.headers);
  if (!headers.has("origin")) headers.set("origin", appUrl);
  const init: RequestInit & { duplex?: "half" } = {
    method: request.method,
    headers,
    redirect: "manual",
  };
  if (request.method !== "GET" && request.method !== "HEAD") {
    init.body = request.body;
    init.duplex = "half";
  }
  return new Request(rewritten, init);
}

function slugify(name: string) {
  const base = name
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 48);
  return base || "project";
}

async function uniqueSlug(db: Database, name: string) {
  const base = slugify(name);
  let slug = base;
  for (let attempt = 2; attempt < 50; attempt += 1) {
    const existing = await db.select({ id: projects.id }).from(projects).where(eq(projects.slug, slug)).limit(1);
    if (existing.length === 0) return slug;
    slug = `${base}-${attempt}`;
  }
  return `${base}-${crypto.randomUUID().slice(0, 8)}`;
}

function serializeProject(
  project: typeof projects.$inferSelect,
  ownerName: string,
) {
  return {
    id: project.id,
    name: project.name,
    slug: project.slug,
    summary: project.summary,
    description: project.description,
    status: project.status as ProjectStatus,
    visibility: project.visibility as ProjectVisibility,
    ownerId: project.ownerId,
    ownerName,
    createdAt: project.createdAt.toISOString(),
    updatedAt: project.updatedAt.toISOString(),
  };
}

function serializeAttachment(file: typeof attachments.$inferSelect) {
  return {
    id: file.id,
    projectId: file.projectId,
    filename: file.filename,
    contentType: file.contentType,
    size: file.size,
    createdAt: file.createdAt.toISOString(),
  };
}

function safeFilename(name: string) {
  const cleaned = name.replace(/[^a-zA-Z0-9._-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 80);
  return cleaned || "file";
}

function disposition(contentType: string) {
  return contentType.startsWith("image/") ? "inline" : "attachment";
}
