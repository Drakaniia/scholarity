import { Router } from "express";
import rateLimit from "express-rate-limit";
import { postSchema, postUpdateSchema, commentSchema, type Paged, type PostDTO } from "@scholarity/shared";
import { db, one, many } from "../lib/db.js";
import { parse, notFound, forbidden, badRequest, decodeCursor, encodeCursor, pageSize } from "../lib/http.js";
import { requireAuth, requireVerified } from "../lib/auth.js";
import { assertOwnPublicMedia } from "../lib/media.js";
import { toPost, toComment, AUTHOR_COLS, AUTHOR_JOIN } from "../lib/serialize.js";
import { notify } from "../lib/notify.js";
import { config } from "../lib/config.js";

export const communityRouter = Router();
const writeLimiter = rateLimit({ windowMs: 10 * 60_000, limit: config.isTest ? 1000 : 40, standardHeaders: "draft-7", legacyHeaders: false });

const POST_SELECT = (viewerParam: string) => `SELECT p.*, ${AUTHOR_COLS},
  (SELECT count(*) FROM post_reactions pr WHERE pr.post_id=p.id) AS like_count,
  (SELECT count(*) FROM comments c WHERE c.post_id=p.id AND c.status='active') AS comment_count,
  EXISTS (SELECT 1 FROM post_reactions pr WHERE pr.post_id=p.id AND pr.user_id=${viewerParam}) AS liked_by_me
  FROM posts p ${AUTHOR_JOIN("p.author_id")}`;

export async function listPosts(o: { viewerId: string; limit?: number; cursor?: unknown; category?: unknown; q?: unknown; sort?: unknown; mine?: boolean }): Promise<Paged<PostDTO>> {
  const lim = pageSize(o.limit);
  const params: unknown[] = [o.viewerId];
  let where = `p.status='active'`;
  if (typeof o.category === "string" && o.category) { params.push(o.category); where += ` AND p.category=$${params.length}`; }
  if (typeof o.q === "string" && o.q.trim()) { params.push(`%${o.q.trim()}%`); where += ` AND (p.body ILIKE $${params.length} OR p.title ILIKE $${params.length})`; }
  if (o.mine) where += ` AND p.author_id=$1`;
  if (o.sort === "top") {
    // Top of the last 30 days; offset-paged since score isn't a stable key.
    const offset = Number(o.cursor) || 0;
    params.push(lim + 1, offset);
    const rows = await many(`SELECT * FROM (${POST_SELECT("$1")} WHERE ${where} AND p.created_at > now() - interval '30 days') t
      ORDER BY (like_count*2 + comment_count) DESC, created_at DESC LIMIT $${params.length - 1} OFFSET $${params.length}`, params);
    return { items: rows.slice(0, lim).map((r) => toPost(r, o.viewerId)), nextCursor: rows.length > lim ? String(offset + lim) : null };
  }
  const cur = decodeCursor(o.cursor);
  if (cur) { params.push(cur.at, cur.id); where += ` AND (p.created_at, p.id) < ($${params.length - 1}::timestamptz, $${params.length}::uuid)`; }
  params.push(lim + 1);
  const rows = await many(`${POST_SELECT("$1")} WHERE ${where} ORDER BY p.created_at DESC, p.id DESC LIMIT $${params.length}`, params);
  const items = rows.slice(0, lim);
  return { items: items.map((r) => toPost(r, o.viewerId)), nextCursor: rows.length > lim ? encodeCursor(items.at(-1).created_at, items.at(-1).id) : null };
}

async function loadPost(id: string, viewerId: string) {
  const r = await one(`${POST_SELECT("$2")} WHERE p.id=$1 AND p.status='active'`, [id, viewerId]);
  if (!r) throw notFound("This post was removed or doesn't exist");
  return r;
}

communityRouter.get("/posts", requireAuth(), async (req, res) => {
  res.json(await listPosts({ viewerId: req.user!.id, limit: Number(req.query.limit), cursor: req.query.cursor, category: req.query.category, q: req.query.q, sort: req.query.sort, mine: req.query.mine === "1" }));
});

communityRouter.get("/posts/:id", requireAuth(), async (req, res) => {
  res.json(toPost(await loadPost(String(req.params.id), req.user!.id), req.user!.id));
});

communityRouter.post("/posts", writeLimiter, requireAuth(), requireVerified, async (req, res) => {
  const b = parse(postSchema, req.body);
  await assertOwnPublicMedia(b.mediaId, req.user!.id);
  const r = await one(
    `INSERT INTO posts (author_id, title, body, category, media_id, is_anonymous) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id`,
    [req.user!.id, b.title || null, b.body, b.category, b.mediaId ?? null, b.isAnonymous]);
  res.status(201).json(toPost(await loadPost(r.id, req.user!.id), req.user!.id));
});

communityRouter.patch("/posts/:id", writeLimiter, requireAuth(), requireVerified, async (req, res) => {
  const b = parse(postUpdateSchema, req.body);
  const p = await loadPost(String(req.params.id), req.user!.id);
  if (p.author_id !== req.user!.id) throw forbidden("You can only edit your own posts");
  await db.query(
    `UPDATE posts SET title=COALESCE($2, title), body=COALESCE($3, body), category=COALESCE($4, category), updated_at=now() WHERE id=$1`,
    [p.id, b.title ?? null, b.body ?? null, b.category ?? null]);
  res.json(toPost(await loadPost(p.id, req.user!.id), req.user!.id));
});

communityRouter.delete("/posts/:id", requireAuth(), async (req, res) => {
  const p = await loadPost(String(req.params.id), req.user!.id);
  if (p.author_id !== req.user!.id) throw forbidden("You can only delete your own posts");
  await db.query(`UPDATE posts SET status='removed', updated_at=now() WHERE id=$1`, [p.id]);
  res.status(204).end();
});

communityRouter.post("/posts/:id/like", requireAuth(), requireVerified, async (req, res) => {
  const p = await loadPost(String(req.params.id), req.user!.id);
  const del = await one(`DELETE FROM post_reactions WHERE post_id=$1 AND user_id=$2 RETURNING post_id`, [p.id, req.user!.id]);
  if (!del) await db.query(`INSERT INTO post_reactions (post_id, user_id) VALUES ($1,$2) ON CONFLICT DO NOTHING`, [p.id, req.user!.id]);
  const n = await one(`SELECT count(*)::int AS n FROM post_reactions WHERE post_id=$1`, [p.id]);
  res.json({ liked: !del, likeCount: n.n });
});

// ---------------- Comments ----------------
const COMMENT_SELECT = `SELECT c.*, ${AUTHOR_COLS} FROM comments c ${AUTHOR_JOIN("c.author_id")}`;

communityRouter.get("/posts/:id/comments", requireAuth(), async (req, res) => {
  await loadPost(String(req.params.id), req.user!.id);
  const rows = await many(`${COMMENT_SELECT} WHERE c.post_id=$1 ORDER BY c.created_at ASC LIMIT 500`, [req.params.id]);
  res.json(rows.map((r) => toComment(r, req.user!.id)));
});

communityRouter.post("/posts/:id/comments", writeLimiter, requireAuth(), requireVerified, async (req, res) => {
  const b = parse(commentSchema, req.body);
  const p = await loadPost(String(req.params.id), req.user!.id);
  let parentAuthor: string | null = null;
  if (b.parentCommentId) {
    const parent = await one(`SELECT author_id FROM comments WHERE id=$1 AND post_id=$2 AND status='active'`, [b.parentCommentId, p.id]);
    if (!parent) throw badRequest("The comment you're replying to is gone");
    parentAuthor = parent.author_id;
  }
  const r = await one(
    `INSERT INTO comments (post_id, author_id, parent_comment_id, body, is_anonymous) VALUES ($1,$2,$3,$4,$5) RETURNING id`,
    [p.id, req.user!.id, b.parentCommentId ?? null, b.body, b.isAnonymous]);
  const who = b.isAnonymous ? "Anonymous CMUan" : req.user!.displayName;
  const targets = [p.author_id, parentAuthor].filter((x): x is string => !!x && x !== req.user!.id);
  notify(targets, { type: "reply", title: `${who} replied`, body: b.body.slice(0, 120), referenceType: "post", referenceId: p.id });
  res.status(201).json(toComment(await one(`${COMMENT_SELECT} WHERE c.id=$1`, [r.id]), req.user!.id));
});

communityRouter.patch("/comments/:id", writeLimiter, requireAuth(), requireVerified, async (req, res) => {
  const { body } = parse(commentSchema.pick({ body: true }), req.body);
  const c = await one(`SELECT author_id FROM comments WHERE id=$1 AND status='active'`, [req.params.id]);
  if (!c) throw notFound();
  if (c.author_id !== req.user!.id) throw forbidden();
  await db.query(`UPDATE comments SET body=$2, updated_at=now() WHERE id=$1`, [req.params.id, body]);
  res.json(toComment(await one(`${COMMENT_SELECT} WHERE c.id=$1`, [req.params.id]), req.user!.id));
});

communityRouter.delete("/comments/:id", requireAuth(), async (req, res) => {
  const c = await one(`SELECT author_id FROM comments WHERE id=$1 AND status='active'`, [req.params.id]);
  if (!c) throw notFound();
  if (c.author_id !== req.user!.id) throw forbidden();
  await db.query(`UPDATE comments SET status='removed', updated_at=now() WHERE id=$1`, [req.params.id]);
  res.status(204).end();
});
