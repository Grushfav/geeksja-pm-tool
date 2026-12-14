import { accounts, sessions, users, verifications } from "@geeksja/db";
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { eq } from "drizzle-orm";
import type { Database } from "./db";
import { resetEmail, verificationEmail, type EmailMessage } from "./email";
import { normalizeRole, roleForSignup } from "./roles";

export function createAuth(options: {
  db: Database;
  secret: string;
  appUrl: string;
  adminEmails: string[];
  sendEmail: (message: EmailMessage) => Promise<void>;
}) {
  const secure = options.appUrl.startsWith("https://");
  return betterAuth({
    secret: options.secret,
    baseURL: options.appUrl,
    basePath: "/api/auth",
    trustedOrigins: trustedOrigins(options.appUrl),
    emailAndPassword: {
      enabled: true,
      disableSignUp: true,
      minPasswordLength: 8,
      autoSignIn: true,
      sendResetPassword: async ({ user, token }) => {
        const link = new URL("/reset-password", options.appUrl);
        link.searchParams.set("token", token);
        await options.sendEmail(resetEmail({ to: user.email, name: user.name, link: link.toString() }));
      },
    },
    emailVerification: {
      sendVerificationEmail: async ({ user, url }) => {
        await options.sendEmail(verificationEmail({ to: user.email, name: user.name, link: url }));
      },
    },
    user: {
      additionalFields: {
        role: {
          type: "string",
          required: false,
          defaultValue: "client",
          input: false,
        },
      },
    },
    databaseHooks: {
      user: {
        create: {
          before: async (user) => {
            const email = String(user.email ?? "").trim().toLowerCase();
            return {
              data: {
                ...user,
                email,
                role: roleForSignup(email, options.adminEmails),
              },
            };
          },
        },
        update: {
          before: async (user, ctx) => {
            if (!("role" in user)) return;
            const userId = ctx?.context.session?.user.id;
            if (!userId) return { data: { ...user, role: "client" } };
            const current = await options.db
              .select({ role: users.role })
              .from(users)
              .where(eq(users.id, userId))
              .limit(1);
            return { data: { ...user, role: normalizeRole(current[0]?.role) } };
          },
        },
      },
    },
    database: drizzleAdapter(options.db, {
      provider: "pg",
      schema: {
        user: users,
        session: sessions,
        account: accounts,
        verification: verifications,
      },
    }),
    rateLimit: {
      enabled: secure,
    },
    advanced: {
      useSecureCookies: secure,
      defaultCookieAttributes: {
        sameSite: "lax",
        secure,
        httpOnly: true,
      },
    },
  });
}

export function trustedOrigins(appUrl: string) {
  const url = new URL(appUrl);
  const origins = new Set([url.origin]);
  if (url.hostname === "localhost") origins.add(url.origin.replace("localhost", "127.0.0.1"));
  if (url.hostname === "127.0.0.1") origins.add(url.origin.replace("127.0.0.1", "localhost"));
  return [...origins];
}

export type Auth = ReturnType<typeof createAuth>;
