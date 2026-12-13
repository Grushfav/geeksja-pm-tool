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

export function roleForSignup(email: string, requested: unknown, adminEmails: string[]): UserRole {
  if (adminEmails.includes(email.trim().toLowerCase())) return "admin";
  if (requested === "member") return "member";
  return "client";
}
