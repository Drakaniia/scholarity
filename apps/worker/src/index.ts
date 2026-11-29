import { Hono } from "hono";
import { cors } from "hono/cors";

import type { ContentfulStatusCode } from "hono/utils/http-status";
import { invocation, type AppEnv, type Bindings } from "./env.js";
import { authRouter } from "./auth.js";
import { mediaRouter } from "./media.js";
import { adminRouter } from "./routes/admin.js";
import { communityRouter } from "./routes/community.js";
import { contentRouter } from "./routes/content.js";
import { meRouter } from "./routes/me.js";
import { studebateRouter } from "./routes/studebate.js";
import { HttpError } from "./http.js";
import { sendEventReminders } from "./notify.js";
import { batch, NOW } from "./db.js";

const app = new Hono<AppEnv>();
// The packaged Android WebView uses Tauri's default HTTP asset origin.
app.use("/api/*", cors({
  origin: ["http://tauri.localhost"],
  allowMethods: ["GET", "HEAD", "POST", "PATCH", "PUT", "DELETE", "OPTIONS"],
  allowHeaders: ["Authorization", "Content-Type", "Idempotency-Key"],
}));
const enabled = (env: Bindings) => env.APP_ENV === "demo" && env.DEMO_AUTH_MODE === "seeded";
app.use("*", async (c, next) => {
  c.header("X-Content-Type-Options", "nosniff");
  c.header("Cache-Control", "no-store");
  if (!enabled(c.env) || !c.env.DEMO_DB || (c.env.JWT_SECRET?.length ?? 0) < 32) {
    throw new HttpError(503, "demo_unavailable", "The demo is not configured");
  }
  await invocation.run(c.env, next);
});
app.get("/api/health", c => c.json({ ok: true, maintenance: c.env.DEMO_MAINTENANCE === "true" }));
app.use("/api/*", async (c, next) => {
  if (c.env.DEMO_MAINTENANCE === "true" && !["GET", "HEAD", "OPTIONS"].includes(c.req.method)) {
    throw new HttpError(503, "maintenance", "Demo maintenance is in progress. Please retry shortly.");
  }
  await next();
});
app.route("/api/auth", authRouter);
app.route("/api/admin", adminRouter);
app.route("/api", mediaRouter).route("/api", contentRouter).route("/api", communityRouter).route("/api", studebateRouter).route("/api", meRouter);
app.notFound(c => c.json({error:{code:"not_found",message:"No such endpoint"}}, 404));
app.onError((error, c) => {
  if (error instanceof HttpError) return c.json({ error: { code: error.code, message: error.message, fields: error.fields } }, error.status as ContentfulStatusCode);
  console.error("Unexpected demo API error", c.req.method, /D1_ERROR/.test(String(error)) ? "D1_ERROR" : error.name);
  return c.json({ error: { code: "server_error", message: "Something went wrong. Try again." } }, 500);
});
export default {
  fetch: app.fetch,
  scheduled(_controller: ScheduledController, env: Bindings, ctx: ExecutionContext) {
    if (!enabled(env) || !env.DEMO_DB || env.DEMO_MAINTENANCE === "true") return;
    ctx.waitUntil(invocation.run(env, async () => {
      await sendEventReminders();
      await batch([
        {sql:`DELETE FROM rate_limits WHERE bucket IN (SELECT bucket FROM rate_limits WHERE expires_at<=${NOW} LIMIT 100)`},
        {sql:`DELETE FROM media_files WHERE id IN (SELECT m.id FROM media_files m WHERE m.visibility='public' AND m.created_at<strftime('%Y-%m-%dT%H:%M:%fZ','now','-1 day') AND NOT EXISTS(SELECT 1 FROM posts WHERE media_id=m.id AND status='active') AND NOT EXISTS(SELECT 1 FROM announcements WHERE banner_media_id=m.id) AND NOT EXISTS(SELECT 1 FROM events WHERE cover_media_id=m.id) AND NOT EXISTS(SELECT 1 FROM organizations WHERE logo_media_id=m.id) AND NOT EXISTS(SELECT 1 FROM campus_locations WHERE photo_media_id=m.id) AND NOT EXISTS(SELECT 1 FROM users WHERE avatar_media_id=m.id) LIMIT 20)`},
      ]);
    }));
  },
} satisfies ExportedHandler<Bindings>;
