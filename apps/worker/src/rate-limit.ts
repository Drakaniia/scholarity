import type { MiddlewareHandler } from "hono";
import { one } from "./db.js";
import type { AppEnv } from "./env.js";
import { HttpError } from "./http.js";

export function rateLimit(scope: string, limit: number, windowMs: number): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    const who = c.get("user")?.id ?? c.req.header("cf-connecting-ip") ?? "local";
    const time = Date.now();
    const end = new Date((Math.floor(time / windowMs) + 1) * windowMs).toISOString();
    const row = await one(`INSERT INTO rate_limits(bucket,count,expires_at) VALUES (?,1,?)
      ON CONFLICT(bucket) DO UPDATE SET
        count=CASE WHEN expires_at=excluded.expires_at THEN count+1 ELSE 1 END,
        expires_at=excluded.expires_at
      WHERE expires_at < excluded.expires_at OR (expires_at=excluded.expires_at AND count < ?)
      RETURNING count`, [`${scope}:${who.slice(0, 80)}`, end, limit]);
    if (!row) {
      c.header("Retry-After", String(Math.ceil((Date.parse(end) - time) / 1000)));
      throw new HttpError(429, "rate_limited", "Too many requests. Try again shortly.");
    }
    await next();
  };
}
