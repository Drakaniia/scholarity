import { Router } from "express";
import rateLimit from "express-rate-limit";
import { debateSchema, debateReplySchema, type DebateDTO } from "@scholarity/shared";
import { db, one, many, tx } from "../lib/db.js";
import { parse, notFound, forbidden, badRequest } from "../lib/http.js";
import { requireAuth, requireVerified } from "../lib/auth.js";
import { toDebate, toReply, AUTHOR_COLS, AUTHOR_JOIN } from "../lib/serialize.js";
import { notify } from "../lib/notify.js";
import { config } from "../lib/config.js";

export const studebateRouter = Router();
const writeLimiter = rateLimit({ windowMs: 10 * 60_000, limit: config.isTest ? 1000 : 40, standardHeaders: "draft-7", legacyHeaders: false });

const DEBATE_SELECT = `SELECT d.*, d.creator_id AS author_id, ${AUTHOR_COLS},
  (SELECT count(*) FROM debate_replies r WHERE r.debate_id=d.id AND r.status='active' AND r.stance='pro') AS pro_count,
  (SELECT count(*) FROM debate_replies r WHERE r.debate_id=d.id AND r.status='active' AND r.stance='con') AS con_count,
  (SELECT count(*) FROM debate_replies r WHERE r.debate_id=d.id AND r.status='active' AND r.stance='neutral') AS neutral_count,
  (SELECT count(*) FROM debate_replies r WHERE r.debate_id=d.id AND r.status='active') AS reply_count,
  COALESCE((SELECT max(r.created_at) FROM debate_replies r WHERE r.debate_id=d.id), d.created_at) AS last_activity_at
  FROM debates d ${AUTHOR_JOIN("d.creator_id")}`;

export async function listDebates(o: { category?: unknown; status?: unknown; featured?: boolean; q?: unknown; limit?: number }): Promise<DebateDTO[]> {
  const params: unknown[] = [];
  let where = `d.status <> 'removed'`;
  if (o.status === "open" || o.status === "closed") { params.push(o.status); where += ` AND d.status=$${params.length}`; }
  if (typeof o.category === "string" && o.category) { params.push(o.category); where += ` AND d.category=$${params.length}`; }
  if (typeof o.q === "string" && o.q.trim()) { params.push(`%${o.q.trim()}%`); where += ` AND (d.topic ILIKE $${params.length} OR d.description ILIKE $${params.length})`; }
  if (o.featured) where += ` AND d.status='open'`;
  params.push(Math.min(100, o.limit ?? 50));
  // Featured = most arguments in the last 7 days; otherwise most recent activity.
  const order = o.featured
    ? `(SELECT count(*) FROM debate_replies r WHERE r.debate_id=t.id AND r.created_at > now() - interval '7 days') DESC, t.last_activity_at DESC`
    : `t.last_activity_at DESC`;
  const rows = await many(`SELECT * FROM (${DEBATE_SELECT} WHERE ${where}) t ORDER BY ${order} LIMIT $${params.length}`, params);
  return rows.map(toDebate);
}

studebateRouter.get("/debates", async (req, res) => {
  res.json(await listDebates({ category: req.query.category, status: req.query.status, q: req.query.q, featured: req.query.featured === "1" }));
});

studebateRouter.get("/debates/:id", async (req, res) => {
  const r = await one(`${DEBATE_SELECT} WHERE d.id=$1 AND d.status <> 'removed'`, [req.params.id]);
  if (!r) throw notFound("This debate isn't available");
  res.json(toDebate(r));
});

studebateRouter.post("/debates", writeLimiter, requireAuth(), requireVerified, async (req, res) => {
  const b = parse(debateSchema, req.body);
  const r = await one(`INSERT INTO debates (creator_id, topic, description, category) VALUES ($1,$2,$3,$4) RETURNING id`, [req.user!.id, b.topic, b.description, b.category]);
  res.status(201).json(toDebate(await one(`${DEBATE_SELECT} WHERE d.id=$1`, [r.id])));
});

const REPLY_SELECT = (viewer: string) => `SELECT r.*, ${AUTHOR_COLS},
  EXISTS (SELECT 1 FROM debate_reply_upvotes u WHERE u.reply_id=r.id AND u.user_id=${viewer}) AS upvoted_by_me
  FROM debate_replies r ${AUTHOR_JOIN("r.author_id")}`;

studebateRouter.get("/debates/:id/replies", requireAuth(), async (req, res) => {
  const sort = req.query.sort === "top" ? `r.upvote_count DESC, r.created_at ASC` : `r.created_at ASC`;
  const rows = await many(`${REPLY_SELECT("$2")} WHERE r.debate_id=$1 ORDER BY ${sort} LIMIT 1000`, [req.params.id, req.user!.id]);
  res.json(rows.map((r) => toReply(r, req.user!.id)));
});

studebateRouter.post("/debates/:id/replies", writeLimiter, requireAuth(), requireVerified, async (req, res) => {
  const b = parse(debateReplySchema, req.body);
  const d = await one(`SELECT id, creator_id, topic, status FROM debates WHERE id=$1 AND status <> 'removed'`, [req.params.id]);
  if (!d) throw notFound("This debate isn't available");
  if (d.status !== "open") throw badRequest("This debate is closed to new arguments");
  let parentAuthor: string | null = null;
  if (b.parentReplyId) {
    const p = await one(`SELECT author_id FROM debate_replies WHERE id=$1 AND debate_id=$2 AND status='active'`, [b.parentReplyId, d.id]);
    if (!p) throw badRequest("The argument you're replying to is gone");
    parentAuthor = p.author_id;
  }
  const r = await one(
    `INSERT INTO debate_replies (debate_id, author_id, parent_reply_id, stance, body) VALUES ($1,$2,$3,$4,$5) RETURNING id`,
    [d.id, req.user!.id, b.parentReplyId ?? null, b.stance, b.body]);
  const targets = (parentAuthor ? [parentAuthor] : [d.creator_id]).filter((x) => x !== req.user!.id);
  notify(targets, {
    type: "debate_reply",
    title: parentAuthor ? `${req.user!.displayName} responded to your argument` : `New ${b.stance.toUpperCase()} argument on your topic`,
    body: d.topic.slice(0, 120), referenceType: "debate", referenceId: d.id,
  });
  res.status(201).json(toReply(await one(`${REPLY_SELECT("$2")} WHERE r.id=$1`, [r.id, req.user!.id]), req.user!.id));
});

studebateRouter.post("/debate-replies/:id/upvote", requireAuth(), requireVerified, async (req, res) => {
  const out = await tx(async (q) => {
    const r = await one(`SELECT id, author_id FROM debate_replies WHERE id=$1 AND status='active' FOR UPDATE`, [req.params.id], q);
    if (!r) throw notFound();
    if (r.author_id === req.user!.id) throw badRequest("You can't upvote your own argument");
    const del = await one(`DELETE FROM debate_reply_upvotes WHERE reply_id=$1 AND user_id=$2 RETURNING reply_id`, [r.id, req.user!.id], q);
    if (!del) await q.query(`INSERT INTO debate_reply_upvotes (reply_id, user_id) VALUES ($1,$2)`, [r.id, req.user!.id]);
    const c = await one(`UPDATE debate_replies SET upvote_count = (SELECT count(*) FROM debate_reply_upvotes WHERE reply_id=$1) WHERE id=$1 RETURNING upvote_count`, [r.id], q);
    return { upvoted: !del, upvoteCount: c.upvote_count };
  });
  res.json(out);
});

studebateRouter.delete("/debate-replies/:id", requireAuth(), async (req, res) => {
  const r = await one(`SELECT author_id FROM debate_replies WHERE id=$1 AND status='active'`, [req.params.id]);
  if (!r) throw notFound();
  if (r.author_id !== req.user!.id) throw forbidden();
  await db.query(`UPDATE debate_replies SET status='removed' WHERE id=$1`, [req.params.id]);
  res.status(204).end();
});
