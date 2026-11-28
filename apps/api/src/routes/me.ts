import { Router } from "express";
import rateLimit from "express-rate-limit";
import { reportSchema, fcmTokenSchema } from "@scholarity/shared";
import { db, one, many } from "../lib/db.js";
import { parse, notFound, conflict, badRequest } from "../lib/http.js";
import { requireAuth } from "../lib/auth.js";
import { toNotification } from "../lib/serialize.js";
import { config } from "../lib/config.js";

export const meRouter = Router();
const reportLimiter = rateLimit({ windowMs: 60 * 60_000, limit: config.isTest ? 1000 : 20, standardHeaders: "draft-7", legacyHeaders: false });

const TARGET_TABLE = { post: "posts", comment: "comments", debate_reply: "debate_replies" } as const;

meRouter.post("/reports", reportLimiter, requireAuth(), async (req, res) => {
  const b = parse(reportSchema, req.body);
  const t = await one(`SELECT author_id FROM ${TARGET_TABLE[b.targetType]} WHERE id=$1 AND status='active'`, [b.targetId]);
  if (!t) throw notFound("That content no longer exists");
  if (t.author_id === req.user!.id) throw badRequest("You can't report your own content");
  const r = await one(
    `INSERT INTO reports (reporter_id, target_type, target_id, reason, details) VALUES ($1,$2,$3,$4,$5)
     ON CONFLICT (reporter_id, target_type, target_id) DO NOTHING RETURNING id`,
    [req.user!.id, b.targetType, b.targetId, b.reason, b.details ?? null]);
  if (!r) throw conflict("You already reported this. Moderators will review it.");
  res.status(201).json({ id: r.id });
});

meRouter.get("/notifications", requireAuth(), async (req, res) => {
  const before = typeof req.query.before === "string" && !Number.isNaN(Date.parse(req.query.before)) ? req.query.before : null;
  const rows = await many(
    `SELECT * FROM notifications WHERE user_id=$1 AND ($2::timestamptz IS NULL OR created_at < $2) ORDER BY created_at DESC LIMIT 50`,
    [req.user!.id, before]);
  res.json(rows.map(toNotification));
});

meRouter.get("/notifications/unread-count", requireAuth({ allowSuspended: true }), async (req, res) => {
  res.json(await one(`SELECT count(*)::int AS count FROM notifications WHERE user_id=$1 AND NOT is_read`, [req.user!.id]));
});

meRouter.post("/notifications/read-all", requireAuth(), async (req, res) => {
  await db.query(`UPDATE notifications SET is_read=true WHERE user_id=$1 AND NOT is_read`, [req.user!.id]);
  res.status(204).end();
});

meRouter.post("/notifications/:id/read", requireAuth(), async (req, res) => {
  await db.query(`UPDATE notifications SET is_read=true WHERE id=$1 AND user_id=$2`, [req.params.id, req.user!.id]);
  res.status(204).end();
});

meRouter.post("/fcm-tokens", requireAuth(), async (req, res) => {
  const b = parse(fcmTokenSchema, req.body);
  // A device token belongs to whoever signed in last on that device.
  await db.query(
    `INSERT INTO fcm_tokens (user_id, token, platform) VALUES ($1,$2,$3)
     ON CONFLICT (token) DO UPDATE SET user_id=EXCLUDED.user_id, platform=EXCLUDED.platform, last_seen_at=now()`,
    [req.user!.id, b.token, b.platform]);
  res.status(204).end();
});

meRouter.delete("/fcm-tokens", requireAuth({ allowSuspended: true }), async (req, res) => {
  const token = typeof req.body?.token === "string" ? req.body.token : null;
  if (token) await db.query(`DELETE FROM fcm_tokens WHERE token=$1 AND user_id=$2`, [token, req.user!.id]);
  res.status(204).end();
});
