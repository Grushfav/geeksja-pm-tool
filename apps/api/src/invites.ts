import {
  inviteProjects,
  invites,
  notifications,
  projectMembers,
  projects,
  users,
  type InviteRole,
  type UserRole,
} from "@geeksja/db";
import { and, desc, eq, inArray, isNull } from "drizzle-orm";
import type { Context, Hono } from "hono";
import { z } from "zod";
import { insertCredentialUser } from "./accounts";
import { readJson, UUID_RE, type SessionVariables } from "./access";
import type { Auth } from "./auth";
import type { Database } from "./db";
import { deliverEmail, inviteEmail, joinedWithoutProjectsEmail, type EmailGateway, type EmailMessage } from "./email";
import { passwordProblem } from "./passwords";
import { rateLimit } from "./rate-limit";
import { roleForSignup } from "./roles";

type Authed = { Variables: SessionVariables };

const INVITE_DAYS = 7;
const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const createSchema = z.object({
  email: z.string().trim().max(200),
  role: z.enum(["client", "member"]),
  projectIds: z.array(z.string()).max(50).optional(),
  note: z.string().trim().max(500).optional(),
});

const acceptSchema = z.object({
  name: z.string().trim().min(2, "Enter your name.").max(80),
  password: z.string().min(1),
  confirm: z.string(),
});

const publicInviteLimit = rateLimit({ limit: 30, windowMs: 10 * 60 * 1000, name: "invite-public" });

export function registerInvites(
  app: Hono<Authed>,
  db: Database,
  auth: Auth,
  options: { appUrl: string; adminEmails: string[]; email: EmailGateway; emails?: EmailMessage[] },
) {
  app.use("/api/invites/preview/*", publicInviteLimit);
  app.use("/api/invites/accept/*", publicInviteLimit);

  app.post("/api/invites", async (c) => {
    const gate = await requireAdmin(c, auth);
    if (gate) return gate;
    const body = await readJson(c.req.raw);
    if (body instanceof Response) return body;
    const parsed = createSchema.safeParse(body);
    if (!parsed.success) return c.json({ error: parsed.error.issues[0]?.message ?? "Invalid invite." }, 400);
    const email = parsed.data.email.toLowerCase();
    if (!emailPattern.test(email)) return c.json({ error: "Enter a valid email address." }, 400);
    const projectIds = [...new Set(parsed.data.projectIds ?? [])];
    if (projectIds.some((id) => !UUID_RE.test(id))) return c.json({ error: "Choose a project that exists." }, 400);

    const existingUser = await db.select({ id: users.id }).from(users).where(eq(users.email, email)).limit(1);
    if (existingUser[0]) {
      return c.json({ error: "That person already has an account. Add them to a project instead." }, 409);
    }
    const pending = await db
      .select({ id: invites.id })
      .from(invites)
      .where(and(eq(invites.email, email), isNull(invites.acceptedAt), isNull(invites.revokedAt)))
      .limit(1);
    if (pending[0]) {
      return c.json({ error: "An invite is already waiting for this email. Resend it instead." }, 409);
    }
    const chosen = await loadProjects(db, projectIds);
    if (chosen.length !== projectIds.length) return c.json({ error: "Choose a project that exists." }, 400);

    const created = await saveInvite(db, {
      email,
      role: parsed.data.role,
      note: parsed.data.note?.trim() ? parsed.data.note.trim() : null,
      invitedBy: c.get("userId"),
      projectIds,
    });
    const inviter = await personName(db, c.get("userId"));
    const link = inviteLink(options.appUrl, created.token);
    const sent = await sendQuietly(
      options,
      inviteEmail({
        to: email,
        inviterName: inviter,
        projects: chosen.map((project) => project.name),
        note: created.note,
        link,
        expiresAt: created.expiresAt,
      }),
    );
    return c.json({ invite: publicInvite(created, chosen), emailed: sent.queued || sent.logged, acceptUrl: link }, 201);
  });

  app.get("/api/invites", async (c) => {
    const gate = await requireAdmin(c, auth);
    if (gate) return gate;
    const rows = await db
      .select({
        id: invites.id,
        email: invites.email,
        role: invites.role,
        note: invites.note,
        expiresAt: invites.expiresAt,
        createdAt: invites.createdAt,
        inviterName: users.name,
      })
      .from(invites)
      .innerJoin(users, eq(invites.invitedBy, users.id))
      .where(and(isNull(invites.acceptedAt), isNull(invites.revokedAt)))
      .orderBy(desc(invites.createdAt))
      .limit(100);
    const links = rows.length
      ? await db
          .select({ inviteId: inviteProjects.inviteId, projectId: projects.id, name: projects.name })
          .from(inviteProjects)
          .innerJoin(projects, eq(inviteProjects.projectId, projects.id))
          .where(inArray(inviteProjects.inviteId, rows.map((row) => row.id)))
      : [];
    return c.json({
      invites: rows.map((row) => ({
        id: row.id,
        email: row.email,
        role: row.role,
        note: row.note,
        expiresAt: row.expiresAt.toISOString(),
        createdAt: row.createdAt.toISOString(),
        inviterName: row.inviterName,
        expired: row.expiresAt.getTime() <= Date.now(),
        projects: links.filter((link) => link.inviteId === row.id).map((link) => ({ id: link.projectId, name: link.name })),
      })),
    });
  });

  app.post("/api/invites/:id/revoke", async (c) => {
    const gate = await requireAdmin(c, auth);
    if (gate) return gate;
    const id = c.req.param("id");
    if (!UUID_RE.test(id)) return c.json({ error: "Invite not found." }, 404);
    const [updated] = await db
      .update(invites)
      .set({ revokedAt: new Date() })
      .where(and(eq(invites.id, id), isNull(invites.acceptedAt), isNull(invites.revokedAt)))
      .returning({ id: invites.id });
    if (!updated) return c.json({ error: "That invite is no longer pending." }, 409);
    return c.json({ ok: true });
  });

  app.post("/api/invites/:id/resend", async (c) => {
    const gate = await requireAdmin(c, auth);
    if (gate) return gate;
    const id = c.req.param("id");
    if (!UUID_RE.test(id)) return c.json({ error: "Invite not found." }, 404);
    const rows = await db.select().from(invites).where(eq(invites.id, id)).limit(1);
    const invite = rows[0];
    if (!invite || invite.acceptedAt || invite.revokedAt) {
      return c.json({ error: "That invite is no longer pending." }, 409);
    }
    const token = await createInviteToken();
    const expiresAt = expiresIn(INVITE_DAYS);
    await db.update(invites).set({ tokenHash: token.hash, expiresAt }).where(eq(invites.id, id));
    const chosen = await projectsForInvite(db, id);
    const link = inviteLink(options.appUrl, token.token);
    const sent = await sendQuietly(
      options,
      inviteEmail({
        to: invite.email,
        inviterName: await personName(db, c.get("userId")),
        projects: chosen.map((project) => project.name),
        note: invite.note,
        link,
        expiresAt,
      }),
    );
    return c.json({
      invite: {
        id: invite.id,
        email: invite.email,
        role: invite.role,
        expiresAt: expiresAt.toISOString(),
        projects: chosen,
      },
      emailed: sent.queued || sent.logged,
      acceptUrl: link,
    });
  });

  app.get("/api/invites/preview/:token", async (c) => {
    const found = await findInvite(db, c.req.param("token"));
    if (found.error) return c.json({ error: found.error, code: found.code }, found.status);
    return c.json({ invite: found.invite });
  });

  app.post("/api/invites/accept/:token", async (c) => {
    const body = await readJson(c.req.raw);
    if (body instanceof Response) return body;
    const parsed = acceptSchema.safeParse(body);
    if (!parsed.success) return c.json({ error: parsed.error.issues[0]?.message ?? "Check the form and try again." }, 400);
    if (parsed.data.password !== parsed.data.confirm) {
      return c.json({ error: "Those passwords don't match." }, 400);
    }
    const found = await findInvite(db, c.req.param("token"));
    if (found.error || !found.record) return c.json({ error: found.error, code: found.code }, found.status);
    const problem = passwordProblem(parsed.data.password, found.record.email);
    if (problem) return c.json({ error: problem }, 400);

    const taken = await db.select({ id: users.id }).from(users).where(eq(users.email, found.record.email)).limit(1);
    if (taken[0]) return c.json({ error: "An account with this email already exists. Sign in instead.", code: "used" }, 409);

    const role = roleForSignup(found.record.email, options.adminEmails);
    const inviteRole: InviteRole = found.record.role === "member" ? "member" : "client";
    const assigned: UserRole = role === "admin" ? "admin" : inviteRole;
    let userId = "";
    try {
      const created = await db.transaction(async (tx) => {
        const fresh = await tx.select().from(invites).where(eq(invites.id, found.record!.id)).limit(1);
        const current = fresh[0];
        if (!current || !isOpen(current)) return null;
        const user = await insertCredentialUser(tx as unknown as Database, {
          email: current.email,
          name: parsed.data.name,
          password: parsed.data.password,
          role: assigned,
          emailVerified: true,
        });
        const projectIds = found.invite?.projects.map((project) => project.id) ?? [];
        if (projectIds.length > 0) {
          await tx.insert(projectMembers).values(
            projectIds.map((projectId) => ({
              projectId,
              userId: user.id,
              addedBy: current.invitedBy,
            })),
          );
        }
        const [claimed] = await tx
          .update(invites)
          .set({ acceptedAt: new Date() })
          .where(and(eq(invites.id, current.id), isNull(invites.acceptedAt), isNull(invites.revokedAt)))
          .returning({ id: invites.id });
        if (!claimed) return null;
        await tx.insert(notifications).values({
          id: crypto.randomUUID(),
          userId: current.invitedBy,
          type: "invite.accepted",
          title: `${user.name} joined GeeksJA Hub`,
          body: projectIds.length
            ? `They can see ${projectIds.length === 1 ? "1 project" : `${projectIds.length} projects`}.`
            : "No projects are shared with them yet.",
          link: "/projects",
        });
        return { user, invitedBy: current.invitedBy, projectCount: projectIds.length };
      });
      if (!created) return c.json({ error: "This invite has already been used.", code: "used" }, 410);
      userId = created.user.id;
      if (created.projectCount === 0) {
        const inviter = await db
          .select({ email: users.email, name: users.name })
          .from(users)
          .where(eq(users.id, created.invitedBy))
          .limit(1);
        if (inviter[0]) {
          await sendQuietly(
            options,
            joinedWithoutProjectsEmail({ to: inviter[0].email, name: inviter[0].name, joiner: created.user.name }),
          );
        }
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : "";
      if (message.toLowerCase().includes("unique") || message.toLowerCase().includes("duplicate")) {
        return c.json({ error: "An account with this email already exists. Sign in instead.", code: "used" }, 409);
      }
      throw error;
    }

    const signed = await auth.api.signInEmail({
      body: { email: found.record.email, password: parsed.data.password },
      headers: c.req.raw.headers,
      asResponse: true,
    });
    const projectsOut = found.invite?.projects ?? [];
    const next =
      projectsOut.length === 1 ? `/projects/${projectsOut[0]?.id}` : projectsOut.length > 1 ? "/projects" : "/";
    const headers = new Headers({ "content-type": "application/json" });
    for (const cookie of signed.headers.getSetCookie?.() ?? []) headers.append("set-cookie", cookie);
    return new Response(
      JSON.stringify({
        user: { id: userId, name: parsed.data.name, email: found.record.email, role: assigned },
        next,
      }),
      { status: signed.ok ? 200 : 201, headers },
    );
  });

  app.get("/api/account/contact", async (c) => {
    const session = await auth.api.getSession({ headers: c.req.raw.headers });
    if (!session) return c.json({ error: "Sign in required." }, 401);
    const accepted = await db
      .select({ name: users.name, email: users.email, role: users.role })
      .from(invites)
      .innerJoin(users, eq(invites.invitedBy, users.id))
      .where(and(eq(invites.email, session.user.email.toLowerCase()), isNull(invites.revokedAt)))
      .orderBy(desc(invites.acceptedAt))
      .limit(1);
    if (accepted[0]) {
      return c.json({
        contact: {
          name: accepted[0].name,
          email: accepted[0].email,
          title: accepted[0].role === "admin" ? "Account lead" : "Your GeeksJA contact",
        },
      });
    }
    const admins = await db
      .select({ name: users.name, email: users.email })
      .from(users)
      .where(eq(users.role, "admin"))
      .orderBy(users.createdAt)
      .limit(1);
    if (admins[0]) {
      return c.json({ contact: { name: admins[0].name, email: admins[0].email, title: "Account lead" } });
    }
    return c.json({
      contact: { name: options.email.fromName, email: options.email.from, title: "GeeksJA" },
    });
  });

  app.get("/api/projects/:id/access", async (c) => {
    const gate = await requireAdmin(c, auth);
    if (gate) return gate;
    const projectId = c.req.param("id");
    if (!UUID_RE.test(projectId)) return c.json({ error: "Project not found." }, 404);
    const project = await db.select({ id: projects.id }).from(projects).where(eq(projects.id, projectId)).limit(1);
    if (!project[0]) return c.json({ error: "Project not found." }, 404);
    const members = await db
      .select({ id: users.id, name: users.name, email: users.email })
      .from(projectMembers)
      .innerJoin(users, eq(projectMembers.userId, users.id))
      .where(and(eq(projectMembers.projectId, projectId), eq(users.role, "client")))
      .orderBy(users.name);
    const clients = await db
      .select({ id: users.id, name: users.name, email: users.email })
      .from(users)
      .where(eq(users.role, "client"))
      .orderBy(users.name)
      .limit(200);
    return c.json({ members, clients });
  });

  app.post("/api/projects/:id/access", async (c) => {
    const gate = await requireAdmin(c, auth);
    if (gate) return gate;
    const projectId = c.req.param("id");
    if (!UUID_RE.test(projectId)) return c.json({ error: "Project not found." }, 404);
    const body = await readJson(c.req.raw);
    if (body instanceof Response) return body;
    const parsed = z.object({ userId: z.string().trim().min(1).max(200) }).safeParse(body);
    if (!parsed.success) return c.json({ error: "Choose a client." }, 400);
    const project = await db.select({ id: projects.id, visibility: projects.visibility }).from(projects).where(eq(projects.id, projectId)).limit(1);
    if (!project[0]) return c.json({ error: "Project not found." }, 404);
    const client = await db
      .select({ id: users.id, role: users.role })
      .from(users)
      .where(eq(users.id, parsed.data.userId))
      .limit(1);
    if (!client[0] || client[0].role !== "client") return c.json({ error: "Choose a client account." }, 400);
    await db
      .insert(projectMembers)
      .values({ projectId, userId: client[0].id, addedBy: c.get("userId") })
      .onConflictDoNothing();
    return c.json({ ok: true, shared: project[0].visibility === "shared" });
  });

  app.delete("/api/projects/:id/access/:userId", async (c) => {
    const gate = await requireAdmin(c, auth);
    if (gate) return gate;
    const projectId = c.req.param("id");
    const userId = c.req.param("userId");
    if (!UUID_RE.test(projectId)) return c.json({ error: "Project not found." }, 404);
    await db.delete(projectMembers).where(and(eq(projectMembers.projectId, projectId), eq(projectMembers.userId, userId)));
    return c.body(null, 204);
  });
}

async function requireAdmin(c: Context<Authed>, auth: Auth) {
  const session = await auth.api.getSession({ headers: c.req.raw.headers });
  if (!session) return c.json({ error: "Sign in required." }, 401);
  const role = session.user.role;
  if (role !== "admin") return c.json({ error: "Only an admin can invite people." }, 403);
  c.set("userId", session.user.id);
  c.set("role", "admin");
  return null;
}

function isOpen(invite: { acceptedAt: Date | null; revokedAt: Date | null; expiresAt: Date }) {
  return !invite.acceptedAt && !invite.revokedAt && invite.expiresAt.getTime() > Date.now();
}

async function findInvite(db: Database, token: string) {
  if (!/^[A-Za-z0-9_-]{40,}$/.test(token)) {
    return { error: "This invite link is not valid.", code: "invalid" as const, status: 404 as const };
  }
  const hash = await hashInviteToken(token);
  const rows = await db
    .select({
      invite: invites,
      inviterName: users.name,
    })
    .from(invites)
    .innerJoin(users, eq(invites.invitedBy, users.id))
    .where(eq(invites.tokenHash, hash))
    .limit(1);
  const row = rows[0];
  if (!row) return { error: "This invite link is not valid.", code: "invalid" as const, status: 404 as const };
  if (row.invite.revokedAt) {
    return { error: "This invite was cancelled. Ask your GeeksJA contact for a new one.", code: "revoked" as const, status: 410 as const };
  }
  if (row.invite.acceptedAt) {
    return { error: "This invite has already been used. Sign in instead.", code: "used" as const, status: 410 as const };
  }
  if (row.invite.expiresAt.getTime() <= Date.now()) {
    return { error: "This invite has expired. Ask your GeeksJA contact to send a new one.", code: "expired" as const, status: 410 as const };
  }
  const chosen = await projectsForInvite(db, row.invite.id);
  return {
    record: row.invite,
    invite: {
      email: row.invite.email,
      role: row.invite.role as InviteRole,
      inviterName: row.inviterName,
      note: row.invite.note,
      expiresAt: row.invite.expiresAt.toISOString(),
      projects: chosen,
    },
  };
}

async function saveInvite(
  db: Database,
  input: { email: string; role: InviteRole; note: string | null; invitedBy: string; projectIds: string[] },
) {
  const token = await createInviteToken();
  const expiresAt = expiresIn(INVITE_DAYS);
  const id = crypto.randomUUID();
  await db.insert(invites).values({
    id,
    email: input.email,
    role: input.role,
    tokenHash: token.hash,
    invitedBy: input.invitedBy,
    note: input.note,
    expiresAt,
  });
  if (input.projectIds.length > 0) {
    await db.insert(inviteProjects).values(input.projectIds.map((projectId) => ({ inviteId: id, projectId })));
  }
  return { id, email: input.email, role: input.role, note: input.note, expiresAt, token: token.token };
}

function publicInvite(
  created: { id: string; email: string; role: string; note: string | null; expiresAt: Date },
  chosen: Array<{ id: string; name: string }>,
) {
  return {
    id: created.id,
    email: created.email,
    role: created.role,
    note: created.note,
    expiresAt: created.expiresAt.toISOString(),
    projects: chosen,
  };
}

async function loadProjects(db: Database, ids: string[]) {
  if (ids.length === 0) return [];
  const rows = await db.select({ id: projects.id, name: projects.name }).from(projects).where(inArray(projects.id, ids));
  const byId = new Map(rows.map((row) => [row.id, row]));
  return ids.flatMap((id) => {
    const row = byId.get(id);
    return row ? [row] : [];
  });
}

async function projectsForInvite(db: Database, inviteId: string) {
  return db
    .select({ id: projects.id, name: projects.name })
    .from(inviteProjects)
    .innerJoin(projects, eq(inviteProjects.projectId, projects.id))
    .where(eq(inviteProjects.inviteId, inviteId));
}

async function personName(db: Database, userId: string) {
  const rows = await db.select({ name: users.name }).from(users).where(eq(users.id, userId)).limit(1);
  return rows[0]?.name ?? "GeeksJA";
}

async function sendQuietly(
  options: { email: EmailGateway; emails?: EmailMessage[] },
  message: EmailMessage,
) {
  try {
    return await deliverEmail(options.email, message, options.emails);
  } catch (error) {
    console.error(JSON.stringify({ event: "email_failed", message: error instanceof Error ? "send failed" : "send failed" }));
    return { queued: false as const, logged: false as const };
  }
}

function inviteLink(appUrl: string, token: string) {
  return new URL(`/invite/${token}`, appUrl.endsWith("/") ? appUrl : `${appUrl}/`).toString();
}

function expiresIn(days: number) {
  return new Date(Date.now() + days * 24 * 60 * 60 * 1000);
}

export async function createInviteToken() {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  const token = base64Url(bytes);
  return { token, hash: await hashInviteToken(token) };
}

export async function hashInviteToken(token: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

function base64Url(bytes: Uint8Array) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
}
