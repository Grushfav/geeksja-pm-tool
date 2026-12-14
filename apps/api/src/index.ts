import * as schema from "@geeksja/db";
import type { ExportedHandler, R2Bucket } from "@cloudflare/workers-types";
import { drizzle } from "drizzle-orm/node-postgres";
import { Client } from "pg";
import { createApp } from "./app";
import type { ObjectStore } from "./storage";
import { readVapidConfig } from "./web-push";

type Bindings = {
  HYPERDRIVE?: { connectionString?: string };
  DATABASE_URL?: string;
  ATTACHMENTS: R2Bucket;
  BETTER_AUTH_SECRET?: string;
  APP_URL?: string;
  ADMIN_EMAILS?: string;
  VAPID_PUBLIC_KEY?: string;
  VAPID_PRIVATE_KEY?: string;
  VAPID_SUBJECT?: string;
  EMAIL_API_URL?: string;
  EMAIL_API_KEY?: string;
  EMAIL_FROM?: string;
  EMAIL_FROM_NAME?: string;
};

function connectionString(env: Bindings) {
  const hyperdrive = env.HYPERDRIVE?.connectionString?.trim();
  const direct = env.DATABASE_URL?.trim();
  if (hyperdrive) return hyperdrive;
  if (direct) return direct;
  throw new Error("Set Hyperdrive or DATABASE_URL before handling requests.");
}

function adminEmails(value: string | undefined) {
  return (value ?? "")
    .split(",")
    .map((email) => email.trim().toLowerCase())
    .filter(Boolean);
}

function r2Store(bucket: R2Bucket): ObjectStore {
  return {
    async put(key, value, options) {
      await bucket.put(key, value, { httpMetadata: options?.httpMetadata });
    },
    async get(key) {
      const object = await bucket.get(key);
      if (!object) return null;
      return {
        body: object.body,
        httpMetadata: { contentType: object.httpMetadata?.contentType },
        arrayBuffer: () => object.arrayBuffer(),
      };
    },
    async delete(key) {
      await bucket.delete(key);
    },
  };
}

function logSafe(error: unknown) {
  const message = error instanceof Error ? error.message : "Database connection failed";
  if (message.includes("://") || message.toLowerCase().includes("password")) {
    return "Database connection failed";
  }
  return message;
}

export default {
  async fetch(request, env, ctx): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === "/api/health") {
      return Response.json({ ok: true, service: "geeksja-hub-api" });
    }

    if (!env.BETTER_AUTH_SECRET || env.BETTER_AUTH_SECRET.length < 32) {
      return Response.json({ error: "BETTER_AUTH_SECRET is not configured." }, { status: 500 });
    }
    if (!env.ATTACHMENTS) {
      return Response.json({ error: "R2 bucket binding ATTACHMENTS is not configured." }, { status: 500 });
    }

    let client: Client;
    try {
      client = new Client({ connectionString: connectionString(env) });
      await client.connect();
    } catch (error) {
      console.error(JSON.stringify({ event: "db_connect_failed", message: logSafe(error) }));
      return Response.json({ error: "Database is not available." }, { status: 500 });
    }

    try {
      const app = createApp({
        db: drizzle(client, { schema }),
        store: r2Store(env.ATTACHMENTS),
        appUrl: env.APP_URL || "http://localhost:3000",
        secret: env.BETTER_AUTH_SECRET,
        adminEmails: adminEmails(env.ADMIN_EMAILS),
        vapid: readVapidConfig(env),
        email: {
          apiUrl: env.EMAIL_API_URL || "https://email-api-gateway.grushfav.workers.dev",
          apiKey: env.EMAIL_API_KEY,
          from: env.EMAIL_FROM || "gavin@geeksja.com",
          fromName: env.EMAIL_FROM_NAME || "GeeksJA Hub",
        },
      });
      return await app.fetch(request);
    } finally {
      ctx.waitUntil(client.end());
    }
  },
} satisfies ExportedHandler<Bindings>;
