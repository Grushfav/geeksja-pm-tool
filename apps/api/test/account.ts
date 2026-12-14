import { projectMembers, type UserRole } from "@geeksja/db";
import { insertCredentialUser } from "../src/accounts";
import type { Database } from "../src/db";

const origin = "http://localhost";
export const testPassword = "password123";

type App = { request: (input: string, init?: RequestInit) => Promise<Response> | Response };

export function cookieHeader(response: Response) {
  const cookies = typeof response.headers.getSetCookie === "function" ? response.headers.getSetCookie() : [];
  return cookies.map((cookie) => cookie.split(";")[0]).join("; ");
}

export async function openSession(
  app: App,
  db: Database,
  email: string,
  role: "member" | "client" | "admin",
  name: string,
  adminEmails: string[],
) {
  const actual: UserRole = adminEmails.includes(email.trim().toLowerCase()) ? "admin" : role;
  const user = await insertCredentialUser(db, {
    email,
    name,
    password: testPassword,
    role: actual,
    emailVerified: true,
  });
  const response = await app.request("/api/auth/sign-in/email", {
    method: "POST",
    headers: { "content-type": "application/json", origin },
    body: JSON.stringify({ email, password: testPassword }),
  });
  const body = (await response.json()) as { user?: { id?: string; role?: string }; message?: string };
  if (response.status !== 200) {
    throw new Error(`sign-in failed for ${email}: ${response.status} ${JSON.stringify(body)}`);
  }
  const cookie = cookieHeader(response);
  if (!cookie.includes("session_token")) throw new Error(`missing session cookie for ${email}`);
  const session = await app.request("/api/auth/get-session", { headers: { cookie, origin } });
  const sessionBody = (await session.json()) as { user?: { role?: string } };
  if (sessionBody.user?.role !== actual) {
    throw new Error(`session role for ${email} was ${sessionBody.user?.role}, expected ${actual}`);
  }
  return { cookie, id: user.id, role: actual, user: { ...body.user, id: user.id, role: actual } };
}

export async function grantAccess(db: Database, projectId: string, userId: string, addedBy: string) {
  await db.insert(projectMembers).values({ projectId, userId, addedBy }).onConflictDoNothing();
}
