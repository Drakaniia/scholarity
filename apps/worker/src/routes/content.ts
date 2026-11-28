import { Hono } from "hono";
import { announcementSchema, eventSchema, organizationSchema, type DashboardDTO } from "@scholarity/shared";
import { one, many } from "../db.js";
import { badRequest, decodeCursor, encodeCursor, forbidden, jsonBody, notFound, pageSize, parse } from "../http.js";
import { optionalAuth, requireAuth, requireRole, requireVerified } from "../auth.js";
import type { AppEnv } from "../env.js";
import { assertOwnPublicMedia } from "../media.js";
import { rateLimit } from "../rate-limit.js";
import { dateQuery, NOW, toAnnouncement, toEvent, toInfo, toLocation, toOrg } from "./serialize.js";
import { listPosts } from "./community.js";
import { listDebates } from "./studebate.js";

export const contentRouter = new Hono<AppEnv>();
const writeLimit = rateLimit("write", 40, 600_000);

contentRouter.get("/verification-requests/mine", requireAuth(), async (c) => c.json(await many(
  `SELECT v.id, r.name AS requestedRole, v.status, v.review_notes AS reviewNotes, v.created_at AS createdAt,
          v.reviewed_at AS reviewedAt, o.name AS organizationName
   FROM verification_requests v JOIN roles r ON r.id=v.requested_role_id LEFT JOIN organizations o ON o.id=v.organization_id
   WHERE v.user_id=?1 ORDER BY v.created_at DESC LIMIT 200`, [c.get("user")!.id])));

export const ANN_SELECT = `SELECT a.*, o.id AS org_id, o.name AS org_name, o.acronym AS org_acronym, ar.name AS author_role
  FROM announcements a JOIN users au ON au.id=a.author_id JOIN roles ar ON ar.id=au.role_id LEFT JOIN organizations o ON o.id=a.organization_id`;

contentRouter.get("/announcements", async (c) => {
  const { category, q, limit, cursor } = c.req.query();
  const lim = pageSize(limit);
  const cur = decodeCursor(cursor);
  const params: unknown[] = [];
  let where = `a.status='published'`;
  if (category) { params.push(category); where += ` AND a.category=?${params.length}`; }
  if (q?.trim()) { params.push(`%${q.trim()}%`); where += ` AND (a.title LIKE ?${params.length} OR a.body LIKE ?${params.length})`; }
  if (cur) { params.push(cur.at, cur.id); where += ` AND (a.published_at, a.id) < (?${params.length - 1}, ?${params.length})`; }
  params.push(lim + 1);
  const rows = await many(`${ANN_SELECT} WHERE ${where} ORDER BY a.published_at DESC, a.id DESC LIMIT ?${params.length}`, params);
  const items = rows.slice(0, lim);
  const last = items.at(-1);
  return c.json({ items: items.map((r) => toAnnouncement(r)), nextCursor: last && rows.length > lim ? encodeCursor(last.published_at, last.id) : null });
});
contentRouter.get("/announcements/mine", requireAuth(), requireRole("org_rep", "admin"), async (c) => {
  const rows = await many(`${ANN_SELECT} WHERE a.author_id=?1 ORDER BY a.created_at DESC LIMIT 100`, [c.get("user")!.id]);
  return c.json(rows.map((r) => toAnnouncement(r, true)));
});
contentRouter.get("/announcements/:id", async (c) => {
  const row = await one(`${ANN_SELECT} WHERE a.id=?1 AND a.status='published'`, [c.req.param("id")]);
  if (!row) throw notFound("This announcement isn't available");
  return c.json(toAnnouncement(row));
});

const APPROVED_REP = `SELECT 1 FROM organization_members WHERE user_id=?1 AND organization_id=?2 AND is_rep=1 AND approved_at IS NOT NULL`;
async function assertRepOf(userId: string, orgId: string | null | undefined) {
  if (!orgId) throw badRequest("Choose the organization this is for", { organizationId: "Required" });
  if (!(await one(APPROVED_REP, [userId, orgId]))) throw forbidden("You aren't an approved representative of that organization");
}

contentRouter.post("/announcements", requireAuth(), requireVerified, requireRole("org_rep"), writeLimit, async (c) => {
  const b = parse(announcementSchema, await jsonBody(c));
  const { id } = c.get("user")!;
  await assertRepOf(id, b.organizationId);
  await assertOwnPublicMedia(b.bannerMediaId, id);
  const row = await one(
    `INSERT INTO announcements (author_id, organization_id, title, body, category, banner_media_id, publishing_authority, status)
     SELECT ?1,?2,?3,?4,?5,?6,?7,'pending_approval' WHERE EXISTS (${APPROVED_REP}) RETURNING id`,
    [id, b.organizationId, b.title, b.body, b.category, b.bannerMediaId ?? null, b.publishingAuthority ?? null]);
  if (!row) throw forbidden("You aren't an approved representative of that organization");
  return c.json(toAnnouncement(await one(`${ANN_SELECT} WHERE a.id=?1`, [row.id]), true), 201);
});

export const EVT_SELECT = `SELECT e.*, o.id AS org_id, o.name AS org_name, o.acronym AS org_acronym, l.id AS loc_id, l.name AS loc_name, l.code AS loc_code
  FROM events e LEFT JOIN organizations o ON o.id=e.organization_id LEFT JOIN campus_locations l ON l.id=e.campus_location_id`;

contentRouter.get("/events", async (c) => {
  const { from, to, category, organizationId } = c.req.query();
  const end = dateQuery(to);
  const params: unknown[] = [dateQuery(from) ?? new Date(Date.now() - 86_400_000).toISOString()];
  let where = `e.status='published' AND e.ends_at >= ?1`;
  if (end) { params.push(end); where += ` AND e.starts_at < ?${params.length}`; }
  if (category) { params.push(category); where += ` AND e.category=?${params.length}`; }
  if (organizationId) { params.push(organizationId); where += ` AND e.organization_id=?${params.length}`; }
  return c.json((await many(`${EVT_SELECT} WHERE ${where} ORDER BY e.starts_at ASC LIMIT 200`, params)).map((r) => toEvent(r)));
});
contentRouter.get("/events/mine", requireAuth(), requireRole("org_rep", "admin"), async (c) => {
  const rows = await many(`${EVT_SELECT} WHERE e.author_id=?1 ORDER BY e.created_at DESC LIMIT 100`, [c.get("user")!.id]);
  return c.json(rows.map((r) => toEvent(r, true)));
});
contentRouter.get("/events/:id", async (c) => {
  const row = await one(`${EVT_SELECT} WHERE e.id=?1 AND e.status='published'`, [c.req.param("id")]);
  if (!row) throw notFound("This event isn't available");
  return c.json(toEvent(row));
});
contentRouter.post("/events", requireAuth(), requireVerified, requireRole("org_rep"), writeLimit, async (c) => {
  const b = parse(eventSchema, await jsonBody(c));
  const { id } = c.get("user")!;
  await assertRepOf(id, b.organizationId);
  await assertOwnPublicMedia(b.coverMediaId, id);
  const row = await one(
    `INSERT INTO events (author_id, organization_id, campus_location_id, title, description, category, venue, starts_at, ends_at, cover_media_id, status)
     SELECT ?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,'pending_approval' WHERE EXISTS (${APPROVED_REP}) RETURNING id`,
    [id, b.organizationId, b.campusLocationId ?? null, b.title, b.description, b.category, b.venue ?? null,
      new Date(b.startsAt).toISOString(), new Date(b.endsAt).toISOString(), b.coverMediaId ?? null]);
  if (!row) throw forbidden("You aren't an approved representative of that organization");
  return c.json(toEvent(await one(`${EVT_SELECT} WHERE e.id=?1`, [row.id]), true), 201);
});

contentRouter.get("/campus/locations", async (c) => c.json((await many(`SELECT * FROM campus_locations ORDER BY name LIMIT 500`)).map(toLocation)));
contentRouter.get("/campus/locations/:id", async (c) => {
  const row = await one(`SELECT * FROM campus_locations WHERE id=?1`, [c.req.param("id")]);
  if (!row) throw notFound();
  const events = await many(`${EVT_SELECT} WHERE e.campus_location_id=?1 AND e.status='published' AND e.ends_at > ${NOW} ORDER BY e.starts_at LIMIT 10`, [row.id]);
  return c.json({ ...toLocation(row), upcomingEvents: events.map((r) => toEvent(r)) });
});
contentRouter.get("/campus/info", async (c) => c.json((await many(`SELECT * FROM university_information ORDER BY section, sort_order, title LIMIT 500`)).map(toInfo)));

export const ORG_SELECT = `SELECT o.*, (SELECT count(*) FROM organization_members m WHERE m.organization_id=o.id AND m.approved_at IS NOT NULL) AS member_count FROM organizations o`;
contentRouter.get("/organizations", async (c) => c.json((await many(`${ORG_SELECT} WHERE o.status='active' ORDER BY o.name LIMIT 500`)).map(toOrg)));
contentRouter.get("/organizations/:id", async (c) => {
  const row = await one(`${ORG_SELECT} WHERE o.id=?1`, [c.req.param("id")]);
  if (!row) throw notFound();
  const [ann, evt] = await Promise.all([
    many(`${ANN_SELECT} WHERE a.organization_id=?1 AND a.status='published' ORDER BY a.published_at DESC LIMIT 10`, [row.id]),
    many(`${EVT_SELECT} WHERE e.organization_id=?1 AND e.status='published' AND e.ends_at > ${NOW} ORDER BY e.starts_at LIMIT 10`, [row.id]),
  ]);
  return c.json({ ...toOrg(row), announcements: ann.map((r) => toAnnouncement(r)), events: evt.map((r) => toEvent(r)) });
});
contentRouter.patch("/organizations/:id", requireAuth(), requireRole("org_rep", "admin"), writeLimit, async (c) => {
  const user = c.get("user")!;
  const id = c.req.param("id");
  const isAdmin = user.role === "admin";
  if (!isAdmin) await assertRepOf(user.id, id);
  const b = parse(organizationSchema.pick({ description: true, logoMediaId: true }).partial(), await jsonBody(c));
  await assertOwnPublicMedia(b.logoMediaId, user.id, isAdmin);
  const row = await one(
    `UPDATE organizations SET description=COALESCE(?3, description), logo_media_id=COALESCE(?4, logo_media_id), updated_at=${NOW}
     WHERE id=?2 AND (?5=1 OR EXISTS (${APPROVED_REP})) RETURNING id`,
    [user.id, id, b.description ?? null, b.logoMediaId ?? null, Number(isAdmin)]);
  if (!row) {
    if (!isAdmin) throw forbidden("You aren't an approved representative of that organization");
    throw notFound();
  }
  return c.json(toOrg(await one(`${ORG_SELECT} WHERE o.id=?1`, [id])));
});

contentRouter.get("/dashboard", optionalAuth, async (c) => {
  const uid = c.get("user")?.id;
  c.header("Cache-Control", "private, no-store");
  const [ann, evt, debates, posts, unread] = await Promise.all([
    many(`${ANN_SELECT} WHERE a.status='published' ORDER BY a.pinned DESC, a.published_at DESC LIMIT 5`),
    many(`${EVT_SELECT} WHERE e.status='published' AND e.ends_at >= ${NOW} AND e.starts_at < strftime('%Y-%m-%dT%H:%M:%fZ','now','+7 days') ORDER BY e.starts_at LIMIT 10`),
    listDebates({ featured: true, limit: 3 }),
    uid ? listPosts({ viewerId: uid, limit: 4 }) : Promise.resolve({ items: [], nextCursor: null }),
    uid ? one<{ n: number }>(`SELECT count(*) AS n FROM notifications WHERE user_id=?1 AND is_read=0`, [uid]) : Promise.resolve({ n: 0 }),
  ]);
  const body: DashboardDTO = {
    announcements: ann.map((r) => toAnnouncement(r)), events: evt.map((r) => toEvent(r)),
    debates, posts: posts.items, unreadNotifications: unread?.n ?? 0,
  };
  return c.json(body);
});
