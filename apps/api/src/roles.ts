import type { UserRole } from "@geeksja/db";

export type { UserRole };

export function normalizeRole(value: unknown): UserRole {
  if (value === "admin" || value === "member" || value === "client") return value;
  return "client";
}

/** Members and admins manage projects, features, and progress updates. */
export function canWriteProjects(role: UserRole) {
  return role === "admin" || role === "member";
}

/** Public sign-up never chooses a role. Listed admin emails become admin; everyone else is a client. */
export function roleForSignup(email: string, adminEmails: string[]): UserRole {
  if (adminEmails.includes(email.trim().toLowerCase())) return "admin";
  return "client";
}
