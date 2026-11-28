import { Hono } from "hono";
import { debateSchema, debateReplySchema, type DebateDTO } from "@scholarity/shared";
import { batch, one, many } from "../db.js";
import { parse, notFound, forbidden, badRequest, jsonBody } from "../http.js";
import { requireAuth } from "../auth.js";
import type { AppEnv } from "../env.js";
import { notify } from "../notify.js";
import { rateLimit } from "../rate-limit.js";
import { toDebate, toReply, AUTHOR_COLS, AUTHOR_JOIN } from "./serialize.js";

export const studebateRouter = new Hono<AppEnv>();
const writeLimit = rateLimit("write", 40, 600_000);
const unavailable = () => notFound("This debate isn't available");
const DEBATE_SELECT = `SELECT d.*, d.creator_id AS author_id, ${AUTHOR_COLS},
  (SELECT count(*) FROM debate_replies r WHERE r.debate_id=d.id AND r.status='active' AND r.stance='pro') AS pro_count,
  (SELECT count(*) FROM debate_replies r WHERE r.debate_id=d.id AND r.status='active' AND r.stance='con') AS con_count,
  (SELECT count(*) FROM debate_replies r WHERE r.debate_id=d.id AND r.status='active' AND r.stance='neutral') AS neutral_count,
  (SELECT count(*) FROM debate_replies r WHERE r.debate_id=d.id AND r.status='active') AS reply_count,
  COALESCE((SELECT max(r.created_at) FROM debate_replies r WHERE r.debate_id=d.id), d.created_at) AS last_activity_at
  FROM debates d ${AUTHOR_JOIN("d.creator_id")}`;

export async function listDebates(o: { category?: string; status?: string; featured?: boolean; q?: string; limit?: number }): Promise<DebateDTO[]> {
  const params: unknown[] = [];
  let where = `d.status <> 'removed'`;
  if (o.status === "open" || o.status === "closed") { params.push(o.status); where += ` AND d.status=?${params.length}`; }
  if (o.category) { params.push(o.category); where += ` AND d.category=?${params.length}`; }
  if (o.q?.trim()) { params.push(`%${o.q.trim()}%`); where += ` AND (d.topic LIKE ?${params.length} OR d.description LIKE ?${params.length})`; }
  if (o.featured) where += ` AND d.status='open'`;
  params.push(Math.min(100, o.limit ?? 50));
  const order = o.featured
    ? `(SELECT count(*) FROM debate_replies r WHERE r.debate_id=t.id AND r.created_at > strftime('%Y-%m-%dT%H:%M:%fZ','now','-7 days')) DESC, t.last_activity_at DESC`
    : `t.last_activity_at DESC`;
  return (await many(`SELECT * FROM (${DEBATE_SELECT} WHERE ${where}) t ORDER BY ${order}, t.id DESC LIMIT ?${params.length}`, params)).map(toDebate);
}

studebateRouter.get("/debates", async (c) => {
  const { category, status, q, featured } = c.req.query();
  return c.json(await listDebates({ category, status, q, featured: featured === "1" }));
});
studebateRouter.get("/debates/:id", async (c) => {
  const r = await one(`${DEBATE_SELECT} WHERE d.id=?1 AND d.status <> 'removed'`, [c.req.param("id")]);
  if (!r) throw unavailable();
  return c.json(toDebate(r));
});
studebateRouter.post("/debates", requireAuth(), writeLimit, async (c) => {
  const b = parse(debateSchema, await jsonBody(c));
  const r = await one(`INSERT INTO debates (creator_id,topic,description,category) VALUES (?1,?2,?3,?4) RETURNING id`,
    [c.get("user")!.id, b.topic, b.description, b.category]);
  return c.json(toDebate(await one(`${DEBATE_SELECT} WHERE d.id=?1`, [r!.id])), 201);
});

const REPLY_SELECT = `SELECT r.*, ${AUTHOR_COLS},
  EXISTS (SELECT 1 FROM debate_reply_upvotes u WHERE u.reply_id=r.id AND u.user_id=?2) AS upvoted_by_me
  FROM debate_replies r ${AUTHOR_JOIN("r.author_id")}`;

studebateRouter.get("/debates/:id/replies", requireAuth(), async (c) => {
  const uid = c.get("user")!.id;
  const sort = c.req.query("sort") === "top" ? `r.upvote_count DESC, r.created_at ASC` : `r.created_at ASC`;
  const rows = await many(`${REPLY_SELECT} WHERE r.debate_id=?1 ORDER BY ${sort} LIMIT 1000`, [c.req.param("id"), uid]);
  return c.json(rows.map((r) => toReply(r, uid)));
});
studebateRouter.post("/debates/:id/replies", requireAuth(), writeLimit, async (c) => {
  const b = parse(debateReplySchema, await jsonBody(c));
  const user = c.get("user")!;
  const id = c.req.param("id");
  const [debate, parent, inserted] = await batch([
    { sql: `SELECT creator_id,topic,status FROM debates WHERE id=?1 AND status <> 'removed'`, params: [id] },
    { sql: `SELECT author_id FROM debate_replies WHERE id=?1 AND debate_id=?2 AND status='active'`, params: [b.parentReplyId ?? null, id] },
    { sql: `INSERT INTO debate_replies (debate_id,author_id,parent_reply_id,stance,body)
       SELECT id,?2,?3,?4,?5 FROM debates WHERE id=?1 AND status='open'
         AND (?3 IS NULL OR EXISTS (SELECT 1 FROM debate_replies WHERE id=?3 AND debate_id=?1 AND status='active')) RETURNING id`,
      params: [id, user.id, b.parentReplyId ?? null, b.stance, b.body] },
  ]);
  const d = debate!.results[0] as { creator_id: string; topic: string; status: string } | undefined;
  if (!d) throw unavailable();
  if (d.status !== "open") throw badRequest("This debate is closed to new arguments");
  const r = inserted!.results[0] as { id: string } | undefined;
  if (!r) throw badRequest("The argument you're replying to is gone");
  const parentAuthor = (parent!.results[0] as { author_id: string } | undefined)?.author_id;
  await notify([parentAuthor ?? d.creator_id].filter((target) => target !== user.id), {
    type: "debate_reply",
    title: parentAuthor ? `${user.displayName} responded to your argument` : `New ${b.stance.toUpperCase()} argument on your topic`,
    body: d.topic.slice(0, 120), referenceType: "debate", referenceId: id,
  });
  return c.json(toReply(await one(`${REPLY_SELECT} WHERE r.id=?1`, [r.id, user.id]), user.id), 201);
});

studebateRouter.post("/debate-replies/:id/upvote", requireAuth(), writeLimit, async (c) => {
  const id = c.req.param("id");
  const uid = c.get("user")!.id;
  const canVote = `id=?1 AND author_id<>?2 AND status='active'`;
  const [, , , result] = await batch([
    { sql: `DELETE FROM debate_reply_upvotes WHERE reply_id=?1 AND user_id=?2 AND EXISTS (SELECT 1 FROM debate_replies WHERE ${canVote})`, params: [id, uid] },
    { sql: `INSERT INTO debate_reply_upvotes (reply_id,user_id) SELECT id,?2 FROM debate_replies WHERE ${canVote} AND changes()=0`, params: [id, uid] },
    { sql: `UPDATE debate_replies SET upvote_count=(SELECT count(*) FROM debate_reply_upvotes WHERE reply_id=?1) WHERE ${canVote}`, params: [id, uid] },
    { sql: `SELECT author_id,upvote_count,EXISTS (SELECT 1 FROM debate_reply_upvotes WHERE reply_id=?1 AND user_id=?2) AS upvoted
       FROM debate_replies WHERE id=?1 AND status='active'`, params: [id, uid] },
  ]);
  const r = result!.results[0] as { author_id: string; upvote_count: number; upvoted: number } | undefined;
  if (!r) throw notFound();
  if (r.author_id === uid) throw badRequest("You can't upvote your own argument");
  return c.json({ upvoted: !!r.upvoted, upvoteCount: r.upvote_count });
});
studebateRouter.delete("/debate-replies/:id", requireAuth(), writeLimit, async (c) => {
  const id = c.req.param("id");
  const r = await one(`UPDATE debate_replies SET status='removed' WHERE id=?1 AND author_id=?2 AND status='active' RETURNING id`, [id, c.get("user")!.id]);
  if (!r) {
    if (!(await one(`SELECT 1 FROM debate_replies WHERE id=?1 AND status='active'`, [id]))) throw notFound();
    throw forbidden();
  }
  return c.body(null, 204);
});
