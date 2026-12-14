import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { describe, expect, it } from "vitest";
import { migrationsFolder } from "../src/paths";

function statements(sql: string) {
  return sql
    .split("--> statement-breakpoint")
    .map((part) =>
      part
        .split("\n")
        .filter((line) => !line.trim().startsWith("--"))
        .join("\n")
        .trim(),
    )
    .filter(Boolean);
}

async function apply(client: PGlite, filename: string) {
  const sql = readFileSync(join(migrationsFolder, filename), "utf8");
  for (const statement of statements(sql)) {
    await client.exec(statement);
  }
}

describe("migration 0006 backfill", () => {
  it("keeps existing clients on the shared projects they can already see and marks accounts verified", async () => {
    const client = new PGlite();
    const files = readdirSync(migrationsFolder)
      .filter((name) => name.endsWith(".sql"))
      .sort();
    const prior = files.filter((name) => name < "0006");
    const current = files.find((name) => name.startsWith("0006"));
    expect(current).toBeTruthy();
    for (const file of prior) await apply(client, file);

    await client.exec(`
      INSERT INTO users (id, name, email, email_verified, role, created_at, updated_at) VALUES
        ('client-1', 'Existing Client', 'client@example.com', false, 'client', now(), now()),
        ('member-1', 'Existing Member', 'member@example.com', false, 'member', now(), now());
      INSERT INTO projects (id, name, slug, status, visibility, owner_id, created_at, updated_at) VALUES
        ('11111111-1111-4111-8111-111111111111', 'Shared one', 'shared-one', 'active', 'shared', 'member-1', now(), now()),
        ('22222222-2222-4222-8222-222222222222', 'Shared two', 'shared-two', 'active', 'shared', 'member-1', now(), now()),
        ('33333333-3333-4333-8333-333333333333', 'Internal', 'internal-one', 'active', 'internal', 'member-1', now(), now());
    `);

    await apply(client, current!);
    const members = await client.query<{ project_id: string; user_id: string }>(
      "SELECT project_id, user_id FROM project_members ORDER BY project_id",
    );
    expect(members.rows).toEqual([
      { project_id: "11111111-1111-4111-8111-111111111111", user_id: "client-1" },
      { project_id: "22222222-2222-4222-8222-222222222222", user_id: "client-1" },
    ]);
    const verified = await client.query<{ email: string; email_verified: boolean }>(
      "SELECT email, email_verified FROM users ORDER BY email",
    );
    expect(verified.rows).toEqual([
      { email: "client@example.com", email_verified: true },
      { email: "member@example.com", email_verified: true },
    ]);
    await client.close();
  });
});
