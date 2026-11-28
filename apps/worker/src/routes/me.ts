import { Hono } from "hono";
import { reportSchema, fcmTokenSchema } from "@scholarity/shared";
import { batch, db, one, many } from "../db.js";
import { parse, notFound, conflict, badRequest, jsonBody } from "../http.js";
import { requireAuth } from "../auth.js";
import type { AppEnv } from "../env.js";
import { rateLimit } from "../rate-limit.js";
import { dateQuery, NOW, toNotification } from "./serialize.js";

export const meRouter = new Hono<AppEnv>();
const reportLimit = rateLimit("report", 20, 3_600_000);
const writeLimit = rateLimit("me-write", 80, 600_000);
const TARGET_TABLE = { post: "posts", comment: "comments", debate_reply: "debate_replies" } as const;

meRouter.post("/reports", requireAuth(), reportLimit, async (c) => {
  const b = parse(reportSchema, await jsonBody(c));
  const uid = c.get("user")!.id;
  const table = TARGET_TABLE[b.targetType];
  const [target, inserted] = await batch([
    { sql: `SELECT author_id FROM ${table} WHERE id=?1 AND status='active'`, params: [b.targetId] },
    { sql: `INSERT INTO reports (reporter_id,target_type,target_id,reason,details)
       SELECT ?1,?2,id,?4,?5 FROM ${table} WHERE id=?3 AND status='active' AND author_id<>?1
       ON CONFLICT (reporter_id,target_type,target_id) DO NOTHING RETURNING id`,
      params: [uid, b.targetType, b.targetId, b.reason, b.details ?? null] },
  ]);
  const t = target!.results[0] as { author_id: string } | undefined;
  if (!t) throw notFound("That content no longer exists");
  if (t.author_id === uid) throw badRequest("You can't report your own content");
  const r = inserted!.results[0] as { id: string } | undefined;
  if (!r) throw conflict("You already reported this. Moderators will review it.");
  return c.json({ id: r.id }, 201);
});
meRouter.get("/notifications", requireAuth(), async (c) => {
  const rows = await many(`SELECT * FROM notifications WHERE user_id=?1 AND (?2 IS NULL OR created_at < ?2) ORDER BY created_at DESC LIMIT 50`,
    [c.get("user")!.id, dateQuery(c.req.query("before"))]);
  return c.json(rows.map(toNotification));
});
meRouter.get("/notifications/unread-count", requireAuth({ allowSuspended: true }), async (c) => {
  return c.json(await one(`SELECT count(*) AS count FROM notifications WHERE user_id=?1 AND is_read=0`, [c.get("user")!.id]));
});
meRouter.post("/notifications/read-all", requireAuth(), writeLimit, async (c) => {
  await db.query(`UPDATE notifications SET is_read=1 WHERE user_id=?1 AND is_read=0`, [c.get("user")!.id]);
  return c.body(null, 204);
});
meRouter.post("/notifications/:id/read", requireAuth(), writeLimit, async (c) => {
  await db.query(`UPDATE notifications SET is_read=1 WHERE id=?1 AND user_id=?2 AND is_read=0`, [c.req.param("id"), c.get("user")!.id]);
  return c.body(null, 204);
});

// Keep device registration compatible with existing clients; the demo does not send push.
meRouter.post("/fcm-tokens", requireAuth(), writeLimit, async (c) => {
  const b = parse(fcmTokenSchema, await jsonBody(c));
  await db.query(`INSERT INTO fcm_tokens (user_id,token,platform) VALUES (?1,?2,?3)
     ON CONFLICT (token) DO UPDATE SET user_id=excluded.user_id, platform=excluded.platform, last_seen_at=${NOW}`,
    [c.get("user")!.id, b.token, b.platform]);
  return c.body(null, 204);
});
meRouter.delete("/fcm-tokens", requireAuth({ allowSuspended: true }), writeLimit, async (c) => {
  const body = await jsonBody(c) as { token?: unknown } | null;
  if (typeof body?.token === "string" && body.token) {
    await db.query(`DELETE FROM fcm_tokens WHERE token=?1 AND user_id=?2`, [body.token, c.get("user")!.id]);
  }
  return c.body(null, 204);
});
