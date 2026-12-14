import type { Context, Next } from "hono";

type Bucket = { count: number; reset: number };

/** In-isolate window. Enough to slow token guessing on the public invite routes. */
export function rateLimit(options: { limit: number; windowMs: number; name: string }) {
  const buckets = new Map<string, Bucket>();
  return async (c: Context, next: Next) => {
    const forwarded = c.req.header("cf-connecting-ip") || c.req.header("x-forwarded-for")?.split(",")[0]?.trim();
    const key = `${options.name}:${forwarded || "local"}`;
    const now = Date.now();
    const current = buckets.get(key);
    if (!current || current.reset <= now) {
      buckets.set(key, { count: 1, reset: now + options.windowMs });
      if (buckets.size > 5000) {
        for (const [id, bucket] of buckets) {
          if (bucket.reset <= now) buckets.delete(id);
        }
      }
      return next();
    }
    if (current.count >= options.limit) {
      c.header("retry-after", String(Math.max(1, Math.ceil((current.reset - now) / 1000))));
      return c.json({ error: "Too many attempts. Try again in a few minutes." }, 429);
    }
    current.count += 1;
    return next();
  };
}
