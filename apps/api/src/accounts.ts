import { accounts, users, type UserRole } from "@geeksja/db";
import { hashPassword } from "better-auth/crypto";
import type { Database } from "./db";

export async function insertCredentialUser(
  db: Database,
  input: { email: string; name: string; password: string; role: UserRole; emailVerified?: boolean },
) {
  const now = new Date();
  const id = crypto.randomUUID();
  const email = input.email.trim().toLowerCase();
  const password = await hashPassword(input.password);
  await db.insert(users).values({
    id,
    name: input.name.trim(),
    email,
    emailVerified: input.emailVerified ?? true,
    role: input.role,
    createdAt: now,
    updatedAt: now,
  });
  await db.insert(accounts).values({
    id: crypto.randomUUID(),
    accountId: id,
    providerId: "credential",
    userId: id,
    password,
    createdAt: now,
    updatedAt: now,
  });
  return { id, email, name: input.name.trim(), role: input.role };
}
