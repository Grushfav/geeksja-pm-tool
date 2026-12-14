import * as schema from "@geeksja/db";
import { serve } from "@hono/node-server";
import { PGlite } from "@electric-sql/pglite";
import { drizzle as drizzlePg } from "drizzle-orm/node-postgres";
import { migrate as migratePg } from "drizzle-orm/node-postgres/migrator";
import { drizzle as drizzlePglite } from "drizzle-orm/pglite";
import { migrate as migratePglite } from "drizzle-orm/pglite/migrator";
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import pg from "pg";
import { createApp } from "./app";
import { readVapidConfig } from "./web-push";
import type { Database } from "./db";
import { createFileBucket } from "./file-store";
import { migrationsFolder, repoRoot } from "./paths";

const LOCAL_SECRET = "local-dev-only-secret-do-not-deploy-01";

function loadEnvFile(path: string) {
  if (!existsSync(path)) return;
  for (const line of readFileSync(path, "utf8").split("\n")) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq === -1) continue;
    const key = trimmed.slice(0, eq).trim();
    let value = trimmed.slice(eq + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (process.env[key] === undefined) process.env[key] = value;
  }
}

loadEnvFile(resolve(repoRoot, ".env"));
loadEnvFile(resolve(repoRoot, ".env.local"));

const secret = process.env.BETTER_AUTH_SECRET || LOCAL_SECRET;
if (!process.env.BETTER_AUTH_SECRET) {
  console.warn("BETTER_AUTH_SECRET is unset. Using the local development fallback. Do not deploy it.");
}
if (secret.length < 32) {
  console.error("BETTER_AUTH_SECRET must be at least 32 characters.");
  process.exit(1);
}

const databaseUrl = process.env.DATABASE_URL;
let db: Database;
if (databaseUrl) {
  if (databaseUrl.includes("-pooler")) {
    console.warn("DATABASE_URL points at a Neon pooler host. Migrations want the direct host in DATABASE_URL_UNPOOLED.");
  }
  const pool = new pg.Pool({ connectionString: databaseUrl });
  const pgDb = drizzlePg(pool, { schema });
  const client = await pool.connect();
  try {
    await migratePg(drizzlePg(client, { schema }), { migrationsFolder });
  } finally {
    client.release();
  }
  db = pgDb;
  console.log("API database: Postgres from DATABASE_URL");
} else {
  const dataDir = resolve(repoRoot, ".data/pglite");
  mkdirSync(dataDir, { recursive: true });
  const client = new PGlite(dataDir);
  const pgliteDb = drizzlePglite(client, { schema });
  await migratePglite(pgliteDb, { migrationsFolder });
  db = pgliteDb as unknown as Database;
  console.log(`API database: local PGlite at ${dataDir}`);
}

const app = createApp({
  db,
  store: createFileBucket(resolve(repoRoot, ".data/r2")),
  appUrl: process.env.APP_URL || "http://localhost:3000",
  secret,
  adminEmails: (process.env.ADMIN_EMAILS ?? "")
    .split(",")
    .map((email) => email.trim().toLowerCase())
    .filter(Boolean),
  vapid: readVapidConfig({
    VAPID_PUBLIC_KEY: process.env.VAPID_PUBLIC_KEY,
    VAPID_PRIVATE_KEY: process.env.VAPID_PRIVATE_KEY,
    VAPID_SUBJECT: process.env.VAPID_SUBJECT,
  }),
  email: {
    apiUrl: process.env.EMAIL_API_URL || "https://email-api-gateway.grushfav.workers.dev",
    apiKey: process.env.EMAIL_API_KEY,
    from: process.env.EMAIL_FROM || "gavin@geeksja.com",
    fromName: process.env.EMAIL_FROM_NAME || "GeeksJA Hub",
  },
});

const port = Number(process.env.PORT ?? 8787);
serve({ fetch: app.fetch, port, hostname: "127.0.0.1" }, (info) => {
  console.log(`GeeksJA API listening on http://127.0.0.1:${info.port}`);
});
