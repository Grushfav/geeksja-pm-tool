import { createAuthClient } from "better-auth/react";

export const authClient = createAuthClient();

export type Role = "admin" | "member" | "client";

export function roleOf(user: object | null | undefined): Role | null {
  if (!user || !("role" in user)) return null;
  const role = user.role;
  if (role === "admin" || role === "member" || role === "client") return role;
  return null;
}

export function canWrite(role: Role | null) {
  return role === "admin" || role === "member";
}

export function roleLabel(role: Role | null) {
  if (role === "admin") return "Admin";
  if (role === "member") return "Member";
  if (role === "client") return "Client";
  return "";
}
