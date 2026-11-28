import { Hono } from "hono";
import { postSchema, postUpdateSchema, commentSchema, type Paged, type PostDTO } from "@scholarity/shared";
import { batch, one, many } from "../db.js";
import { badRequest, decodeCursor, encodeCursor, forbidden, jsonBody, notFound, pageSize, parse } from "../http.js";
import { requireAuth } from "../auth.js";
import type { AppEnv } from "../env.js";
import { assertOwnPublicMedia } from "../media.js";
import { notify } from "../notify.js";
import { rateLimit } from "../rate-limit.js";
import { AUTHOR_COLS, AUTHOR_JOIN, NOW, toComment, toPost } from "./serialize.js";

export const communityRouter = new Hono<AppEnv>();
const writeLimit = rateLimit("write", 40, 600_000);
const POST_SELECT = `SELECT p.*, ${AUTHOR_COLS},
  (SELECT count(*) FROM post_reactions pr WHERE pr.post_id=p.id) AS like_count,
  (SELECT count(*) FROM comments c WHERE c.post_id=p.id AND c.status='active') AS comment_count,
  EXISTS (SELECT 1 FROM post_reactions pr WHERE pr.post_id=p.id AND pr.user_id=?1) AS liked_by_me
  FROM posts p ${AUTHOR_JOIN("p.author_id")}`;
const COMMENT_SELECT = `SELECT c.*, ${AUTHOR_COLS} FROM comments c ${AUTHOR_JOIN("c.author_id")}`;
const missingPost = () => notFound("This post was removed or doesn't exist");

export async function listPosts(o: { viewerId: string; limit?: number; cursor?: unknown; category?: string; q?: string; sort?: string; mine?: boolean }): Promise<Paged<PostDTO>> {
  const lim = pageSize(o.limit);
  const params: unknown[] = [o.viewerId];
  let where = `p.status='active'`;
  if (o.category) { params.push(o.category); where += ` AND p.category=?${params.length}`; }
  if (o.q?.trim()) { params.push(`%${o.q.trim()}%`); where += ` AND (p.body LIKE ?${params.length} OR p.title LIKE ?${params.length})`; }
  if (o.mine) where += ` AND p.author_id=?1`;
  if (o.sort === "top") {
    const parsed = Number(o.cursor);
    const offset = Number.isSafeInteger(parsed) && parsed > 0 ? parsed : 0;
    if (offset > 10_000) throw badRequest("This page is outside the supported range");
    params.push(lim + 1, offset);
    const rows = await many(`SELECT * FROM (${POST_SELECT} WHERE ${where} AND p.created_at > strftime('%Y-%m-%dT%H:%M:%fZ','now','-30 days')) t
      ORDER BY (like_count*2 + comment_count) DESC, created_at DESC, id DESC LIMIT ?${params.length - 1} OFFSET ?${params.length}`, params);
    return { items: rows.slice(0, lim).map((r) => toPost(r, o.viewerId)), nextCursor: rows.length > lim && offset + lim <= 10_000 ? String(offset + lim) : null };
  }
  const cur = decodeCursor(o.cursor);
  if (cur) { params.push(cur.at, cur.id); where += ` AND (p.created_at, p.id) < (?${params.length - 1}, ?${params.length})`; }
  params.push(lim + 1);
  const rows = await many(`${POST_SELECT} WHERE ${where} ORDER BY p.created_at DESC, p.id DESC LIMIT ?${params.length}`, params);
  const items = rows.slice(0, lim);
  const last = items.at(-1);
  return { items: items.map((r) => toPost(r, o.viewerId)), nextCursor: last && rows.length > lim ? encodeCursor(last.created_at, last.id) : null };
}

async function loadPost(id: string, viewerId: string) {
  const r = await one(`${POST_SELECT} WHERE p.id=?2 AND p.status='active'`, [viewerId, id]);
  if (!r) throw missingPost();
  return r;
}

communityRouter.get("/posts", requireAuth(), async (c) => {
  const { limit, cursor, category, q, sort, mine } = c.req.query();
  return c.json(await listPosts({ viewerId: c.get("user")!.id, limit: Number(limit), cursor, category, q, sort, mine: mine === "1" }));
});
communityRouter.get("/posts/:id", requireAuth(), async (c) => {
  const uid = c.get("user")!.id;
  return c.json(toPost(await loadPost(c.req.param("id"), uid), uid));
});
communityRouter.post("/posts", requireAuth(), writeLimit, async (c) => {
  const b = parse(postSchema, await jsonBody(c));
  const uid = c.get("user")!.id;
  await assertOwnPublicMedia(b.mediaId, uid);
  const r = await one(`INSERT INTO posts (author_id,title,body,category,media_id,is_anonymous) VALUES (?1,?2,?3,?4,?5,?6) RETURNING id`,
    [uid, b.title || null, b.body, b.category, b.mediaId ?? null, Number(b.isAnonymous)]);
  return c.json(toPost(await loadPost(r!.id, uid), uid), 201);
});
communityRouter.patch("/posts/:id", requireAuth(), writeLimit, async (c) => {
  const b = parse(postUpdateSchema, await jsonBody(c));
  const uid = c.get("user")!.id;
  const id = c.req.param("id");
  const r = await one(`UPDATE posts SET title=COALESCE(?3,title), body=COALESCE(?4,body), category=COALESCE(?5,category), updated_at=${NOW}
    WHERE id=?1 AND author_id=?2 AND status='active' RETURNING id`, [id, uid, b.title ?? null, b.body ?? null, b.category ?? null]);
  if (!r) {
    await loadPost(id, uid);
    throw forbidden("You can only edit your own posts");
  }
  return c.json(toPost(await loadPost(id, uid), uid));
});
communityRouter.delete("/posts/:id", requireAuth(), writeLimit, async (c) => {
  const uid = c.get("user")!.id;
  const id = c.req.param("id");
  const r = await one(`UPDATE posts SET status='removed', updated_at=${NOW} WHERE id=?1 AND author_id=?2 AND status='active' RETURNING id`, [id, uid]);
  if (!r) {
    await loadPost(id, uid);
    throw forbidden("You can only delete your own posts");
  }
  return c.body(null, 204);
});
communityRouter.post("/posts/:id/like", requireAuth(), writeLimit, async (c) => {
  const id = c.req.param("id");
  const uid = c.get("user")!.id;
  // changes() refers to the DELETE immediately before it within the atomic batch.
  const [, , count] = await batch([
    { sql: `DELETE FROM post_reactions WHERE post_id=?1 AND user_id=?2 AND EXISTS (SELECT 1 FROM posts WHERE id=?1 AND status='active')`, params: [id, uid] },
    { sql: `INSERT INTO post_reactions (post_id,user_id) SELECT id,?2 FROM posts WHERE id=?1 AND status='active' AND changes()=0`, params: [id, uid] },
    { sql: `SELECT EXISTS (SELECT 1 FROM post_reactions WHERE post_id=?1 AND user_id=?2) AS liked,
       (SELECT count(*) FROM post_reactions WHERE post_id=?1) AS likeCount FROM posts WHERE id=?1 AND status='active'`, params: [id, uid] },
  ]);
  const r = count?.results[0] as { liked: number; likeCount: number } | undefined;
  if (!r) throw missingPost();
  return c.json({ liked: !!r.liked, likeCount: r.likeCount });
});
communityRouter.get("/posts/:id/comments", requireAuth(), async (c) => {
  const uid = c.get("user")!.id;
  const id = c.req.param("id");
  await loadPost(id, uid);
  const rows = await many(`${COMMENT_SELECT} WHERE c.post_id=?1 ORDER BY c.created_at ASC LIMIT 500`, [id]);
  return c.json(rows.map((r) => toComment(r, uid)));
});
communityRouter.post("/posts/:id/comments", requireAuth(), writeLimit, async (c) => {
  const b = parse(commentSchema, await jsonBody(c));
  const user = c.get("user")!;
  const id = c.req.param("id");
  const [post, parent, inserted] = await batch([
    { sql: `SELECT author_id FROM posts WHERE id=?1 AND status='active'`, params: [id] },
    { sql: `SELECT author_id FROM comments WHERE id=?1 AND post_id=?2 AND status='active'`, params: [b.parentCommentId ?? null, id] },
    { sql: `INSERT INTO comments (post_id,author_id,parent_comment_id,body,is_anonymous)
       SELECT id,?2,?3,?4,?5 FROM posts WHERE id=?1 AND status='active'
         AND (?3 IS NULL OR EXISTS (SELECT 1 FROM comments WHERE id=?3 AND post_id=?1 AND status='active')) RETURNING id`,
      params: [id, user.id, b.parentCommentId ?? null, b.body, Number(b.isAnonymous)] },
  ]);
  const p = post!.results[0] as { author_id: string } | undefined;
  const r = inserted!.results[0] as { id: string } | undefined;
  if (!p) throw missingPost();
  if (!r) throw badRequest("The comment you're replying to is gone");
  const parentAuthor = (parent!.results[0] as { author_id: string } | undefined)?.author_id;
  const targets = [p.author_id, parentAuthor].filter((x): x is string => !!x && x !== user.id);
  const who = b.isAnonymous ? "Anonymous CMUan" : user.displayName;
  await notify(targets, { type: "reply", title: `${who} replied`, body: b.body.slice(0, 120), referenceType: "post", referenceId: id });
  return c.json(toComment(await one(`${COMMENT_SELECT} WHERE c.id=?1`, [r.id]), user.id), 201);
});
communityRouter.patch("/comments/:id", requireAuth(), writeLimit, async (c) => {
  const { body } = parse(commentSchema.pick({ body: true }), await jsonBody(c));
  const uid = c.get("user")!.id;
  const id = c.req.param("id");
  const r = await one(`UPDATE comments SET body=?3, updated_at=${NOW} WHERE id=?1 AND author_id=?2 AND status='active' RETURNING id`, [id, uid, body]);
  if (!r) await rejectCommentWrite(id);
  return c.json(toComment(await one(`${COMMENT_SELECT} WHERE c.id=?1`, [id]), uid));
});
communityRouter.delete("/comments/:id", requireAuth(), writeLimit, async (c) => {
  const id = c.req.param("id");
  const r = await one(`UPDATE comments SET status='removed', updated_at=${NOW} WHERE id=?1 AND author_id=?2 AND status='active' RETURNING id`, [id, c.get("user")!.id]);
  if (!r) await rejectCommentWrite(id);
  return c.body(null, 204);
});
async function rejectCommentWrite(id: string): Promise<never> {
  if (!(await one(`SELECT 1 FROM comments WHERE id=?1 AND status='active'`, [id]))) throw notFound();
  throw forbidden();
}
