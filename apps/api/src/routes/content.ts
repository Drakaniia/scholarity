import { createReadStream } from "node:fs";
import { Router } from "express";
import rateLimit from "express-rate-limit";
import { announcementSchema, eventSchema, verificationRequestSchema, organizationSchema, type DashboardDTO } from "@scholarity/shared";
import { db, one, many, tx } from "../lib/db.js";
import { parse, notFound, forbidden, badRequest, conflict, decodeCursor, encodeCursor, pageSize } from "../lib/http.js";
import { requireAuth, optionalAuth, requireRole, requireVerified } from "../lib/auth.js";
import { upload, saveUpload, resolveStorage, assertOwnPublicMedia } from "../lib/media.js";
import { toAnnouncement, toEvent, toLocation, toInfo, toOrg } from "../lib/serialize.js";
import { listPosts } from "./community.js";
import { listDebates } from "./studebate.js";
import { notify } from "../lib/notify.js";
import { config } from "../lib/config.js";

export const contentRouter = Router();
const uploadLimiter = rateLimit({ windowMs: 60 * 60_000, limit: config.isTest ? 1000 : 60, standardHeaders: "draft-7", legacyHeaders: false });

// ---------------- Media ----------------
contentRouter.post("/media", uploadLimiter, requireAuth(), upload.single("file"), async (req, res) => {
  res.status(201).json(await saveUpload(req.file, req.user!.id, "public"));
});

// Protected docs (IDs/CORs): admins, or the uploader themselves. Must be declared before /media/:id.
contentRouter.get("/media/protected/:id", requireAuth(), async (req, res) => {
  const m = await one(`SELECT * FROM media_files WHERE id=$1 AND visibility='protected'`, [req.params.id]);
  if (!m) throw notFound();
  if (req.user!.role !== "admin" && m.uploader_id !== req.user!.id) throw forbidden();
  res.set({ "Content-Type": m.mime_type, "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff", "Content-Disposition": "inline" });
  createReadStream(resolveStorage(m.storage_path)).on("error", () => res.status(404).end()).pipe(res);
});

contentRouter.get("/media/:id", async (req, res) => {
  const m = await one(`SELECT * FROM media_files WHERE id=$1 AND visibility='public'`, [req.params.id]);
  if (!m) throw notFound();
  res.set({ "Content-Type": m.mime_type, "Cache-Control": "public, max-age=31536000, immutable", "X-Content-Type-Options": "nosniff", "Cross-Origin-Resource-Policy": "cross-origin" });
  createReadStream(resolveStorage(m.storage_path)).on("error", () => res.status(404).end()).pipe(res);
});

// ---------------- Verification requests ----------------
contentRouter.post("/verification-requests", uploadLimiter, requireAuth(), upload.single("document"), async (req, res) => {
  const b = parse(verificationRequestSchema, req.body);
  const me = req.user!;
  if (b.requestedRole === "org_rep") {
    if (me.verificationStatus !== "verified") throw badRequest("Verify your student or alumni account first");
    if (!b.organizationId) throw badRequest("Choose the organization you represent", { organizationId: "Required" });
    if (!(await one(`SELECT 1 FROM organizations WHERE id=$1 AND status='active'`, [b.organizationId]))) throw badRequest("Unknown organization");
  } else if (me.verificationStatus === "verified") {
    throw badRequest("Your account is already verified");
  }
  if (await one(`SELECT 1 FROM verification_requests WHERE user_id=$1 AND status='pending'`, [me.id])) throw conflict("You already have a request under review");
  const row = await tx(async (q) => {
    const media = await saveUpload(req.file, me.id, "protected", q);
    return one(
      `INSERT INTO verification_requests (user_id, requested_role_id, organization_id, position, document_media_id)
       VALUES ($1, (SELECT id FROM roles WHERE name=$2), $3, $4, $5) RETURNING id, status, created_at`,
      [me.id, b.requestedRole, b.organizationId ?? null, b.position ?? null, media.id], q);
  });
  if (b.requestedRole !== "org_rep") await db.query(`UPDATE users SET verification_status='pending', updated_at=now() WHERE id=$1`, [me.id]);
  res.status(201).json(row);
});

contentRouter.get("/verification-requests/mine", requireAuth(), async (req, res) => {
  res.json(await many(
    `SELECT v.id, r.name AS "requestedRole", v.status, v.review_notes AS "reviewNotes", v.created_at AS "createdAt", v.reviewed_at AS "reviewedAt",
            o.name AS "organizationName"
     FROM verification_requests v JOIN roles r ON r.id=v.requested_role_id LEFT JOIN organizations o ON o.id=v.organization_id
     WHERE v.user_id=$1 ORDER BY v.created_at DESC`, [req.user!.id]));
});

// ---------------- Announcements ----------------
export const ANN_SELECT = `SELECT a.*, o.id AS org_id, o.name AS org_name, o.acronym AS org_acronym, ar.name AS author_role
  FROM announcements a JOIN users au ON au.id=a.author_id JOIN roles ar ON ar.id=au.role_id LEFT JOIN organizations o ON o.id=a.organization_id`;

contentRouter.get("/announcements", async (req, res) => {
  const lim = pageSize(req.query.limit);
  const cur = decodeCursor(req.query.cursor);
  const params: unknown[] = [];
  let where = `a.status='published'`;
  if (typeof req.query.category === "string" && req.query.category) { params.push(req.query.category); where += ` AND a.category=$${params.length}`; }
  if (typeof req.query.q === "string" && req.query.q.trim()) { params.push(`%${req.query.q.trim()}%`); where += ` AND (a.title ILIKE $${params.length} OR a.body ILIKE $${params.length})`; }
  if (cur) { params.push(cur.at, cur.id); where += ` AND (a.published_at, a.id) < ($${params.length - 1}::timestamptz, $${params.length}::uuid)`; }
  params.push(lim + 1);
  const rows = await many(`${ANN_SELECT} WHERE ${where} ORDER BY a.published_at DESC, a.id DESC LIMIT $${params.length}`, params);
  const more = rows.length > lim;
  const items = rows.slice(0, lim);
  res.json({ items: items.map((r) => toAnnouncement(r)), nextCursor: more ? encodeCursor(items.at(-1).published_at, items.at(-1).id) : null });
});

contentRouter.get("/announcements/mine", requireAuth(), requireRole("org_rep", "admin"), async (req, res) => {
  const rows = await many(`${ANN_SELECT} WHERE a.author_id=$1 ORDER BY a.created_at DESC LIMIT 100`, [req.user!.id]);
  res.json(rows.map((r) => toAnnouncement(r, true)));
});

contentRouter.get("/announcements/:id", async (req, res) => {
  const r = await one(`${ANN_SELECT} WHERE a.id=$1 AND a.status='published'`, [req.params.id]);
  if (!r) throw notFound("This announcement isn't available");
  res.json(toAnnouncement(r));
});

/** Org Reps can only submit for organizations they represent. */
async function assertRepOf(userId: string, orgId: string | null | undefined) {
  if (!orgId) throw badRequest("Choose the organization this is for", { organizationId: "Required" });
  if (!(await one(`SELECT 1 FROM organization_members WHERE user_id=$1 AND organization_id=$2 AND is_rep AND approved_at IS NOT NULL`, [userId, orgId]))) {
    throw forbidden("You aren't an approved representative of that organization");
  }
}

contentRouter.post("/announcements", requireAuth(), requireVerified, requireRole("org_rep"), async (req, res) => {
  const b = parse(announcementSchema, req.body);
  await assertRepOf(req.user!.id, b.organizationId);
  await assertOwnPublicMedia(b.bannerMediaId, req.user!.id);
  const r = await one(
    `INSERT INTO announcements (author_id, organization_id, title, body, category, banner_media_id, publishing_authority, status)
     VALUES ($1,$2,$3,$4,$5,$6,$7,'pending_approval') RETURNING id`,
    [req.user!.id, b.organizationId, b.title, b.body, b.category, b.bannerMediaId ?? null, b.publishingAuthority ?? null]);
  res.status(201).json(toAnnouncement(await one(`${ANN_SELECT} WHERE a.id=$1`, [r.id]), true));
});

// ---------------- Events ----------------
export const EVT_SELECT = `SELECT e.*, o.id AS org_id, o.name AS org_name, o.acronym AS org_acronym, l.id AS loc_id, l.name AS loc_name, l.code AS loc_code
  FROM events e LEFT JOIN organizations o ON o.id=e.organization_id LEFT JOIN campus_locations l ON l.id=e.campus_location_id`;

contentRouter.get("/events", async (req, res) => {
  const params: unknown[] = [];
  let where = `e.status='published'`;
  const from = typeof req.query.from === "string" && !Number.isNaN(Date.parse(req.query.from)) ? req.query.from : null;
  const to = typeof req.query.to === "string" && !Number.isNaN(Date.parse(req.query.to)) ? req.query.to : null;
  params.push(from ?? new Date(Date.now() - 86400_000).toISOString());
  where += ` AND e.ends_at >= $${params.length}`;
  if (to) { params.push(to); where += ` AND e.starts_at < $${params.length}`; }
  if (typeof req.query.category === "string" && req.query.category) { params.push(req.query.category); where += ` AND e.category=$${params.length}`; }
  if (typeof req.query.organizationId === "string" && req.query.organizationId) { params.push(req.query.organizationId); where += ` AND e.organization_id=$${params.length}::uuid`; }
  const rows = await many(`${EVT_SELECT} WHERE ${where} ORDER BY e.starts_at ASC LIMIT 200`, params);
  res.json(rows.map((r) => toEvent(r)));
});

contentRouter.get("/events/mine", requireAuth(), requireRole("org_rep", "admin"), async (req, res) => {
  const rows = await many(`${EVT_SELECT} WHERE e.author_id=$1 ORDER BY e.created_at DESC LIMIT 100`, [req.user!.id]);
  res.json(rows.map((r) => toEvent(r, true)));
});

contentRouter.get("/events/:id", async (req, res) => {
  const r = await one(`${EVT_SELECT} WHERE e.id=$1 AND e.status='published'`, [req.params.id]);
  if (!r) throw notFound("This event isn't available");
  res.json(toEvent(r));
});

contentRouter.post("/events", requireAuth(), requireVerified, requireRole("org_rep"), async (req, res) => {
  const b = parse(eventSchema, req.body);
  await assertRepOf(req.user!.id, b.organizationId);
  await assertOwnPublicMedia(b.coverMediaId, req.user!.id);
  const r = await one(
    `INSERT INTO events (author_id, organization_id, campus_location_id, title, description, category, venue, starts_at, ends_at, cover_media_id, status)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'pending_approval') RETURNING id`,
    [req.user!.id, b.organizationId, b.campusLocationId ?? null, b.title, b.description, b.category, b.venue ?? null, b.startsAt, b.endsAt, b.coverMediaId ?? null]);
  res.status(201).json(toEvent(await one(`${EVT_SELECT} WHERE e.id=$1`, [r.id]), true));
});

// ---------------- Campus ----------------
contentRouter.get("/campus/locations", async (_req, res) => {
  res.json((await many(`SELECT * FROM campus_locations ORDER BY name`)).map(toLocation));
});
contentRouter.get("/campus/locations/:id", async (req, res) => {
  const r = await one(`SELECT * FROM campus_locations WHERE id=$1`, [req.params.id]);
  if (!r) throw notFound();
  const events = await many(`${EVT_SELECT} WHERE e.campus_location_id=$1 AND e.status='published' AND e.ends_at > now() ORDER BY e.starts_at LIMIT 10`, [r.id]);
  res.json({ ...toLocation(r), upcomingEvents: events.map((e) => toEvent(e)) });
});
contentRouter.get("/campus/info", async (_req, res) => {
  res.json((await many(`SELECT * FROM university_information ORDER BY section, sort_order, title`)).map(toInfo));
});

// ---------------- Organizations ----------------
const ORG_SELECT = `SELECT o.*, (SELECT count(*) FROM organization_members m WHERE m.organization_id=o.id AND m.approved_at IS NOT NULL) AS member_count FROM organizations o`;
contentRouter.get("/organizations", async (_req, res) => {
  res.json((await many(`${ORG_SELECT} WHERE o.status='active' ORDER BY o.name`)).map(toOrg));
});
contentRouter.get("/organizations/:id", async (req, res) => {
  const r = await one(`${ORG_SELECT} WHERE o.id=$1`, [req.params.id]);
  if (!r) throw notFound();
  const [ann, evt] = await Promise.all([
    many(`${ANN_SELECT} WHERE a.organization_id=$1 AND a.status='published' ORDER BY a.published_at DESC LIMIT 10`, [r.id]),
    many(`${EVT_SELECT} WHERE e.organization_id=$1 AND e.status='published' AND e.ends_at > now() ORDER BY e.starts_at LIMIT 10`, [r.id]),
  ]);
  res.json({ ...toOrg(r), announcements: ann.map((a) => toAnnouncement(a)), events: evt.map((e) => toEvent(e)) });
});
contentRouter.patch("/organizations/:id", requireAuth(), requireRole("org_rep", "admin"), async (req, res) => {
  if (req.user!.role !== "admin") await assertRepOf(req.user!.id, String(req.params.id));
  const b = parse(organizationSchema.pick({ description: true, logoMediaId: true }).partial(), req.body);
  await assertOwnPublicMedia(b.logoMediaId, req.user!.id, req.user!.role === "admin");
  await db.query(
    `UPDATE organizations SET description=COALESCE($2, description), logo_media_id=COALESCE($3, logo_media_id), updated_at=now() WHERE id=$1`,
    [req.params.id, b.description ?? null, b.logoMediaId ?? null]);
  res.json(toOrg(await one(`${ORG_SELECT} WHERE o.id=$1`, [req.params.id])));
});

// ---------------- Dashboard ----------------
contentRouter.get("/dashboard", optionalAuth, async (req, res) => {
  const uid = req.user?.id;
  const [ann, evt, debates, posts, unread] = await Promise.all([
    many(`${ANN_SELECT} WHERE a.status='published' ORDER BY a.pinned DESC, a.published_at DESC LIMIT 5`),
    many(`${EVT_SELECT} WHERE e.status='published' AND e.ends_at >= now() AND e.starts_at < now() + interval '7 days' ORDER BY e.starts_at LIMIT 10`),
    listDebates({ featured: true, limit: 3 }),
    uid ? listPosts({ viewerId: uid, limit: 4 }) : Promise.resolve({ items: [], nextCursor: null }),
    uid ? one(`SELECT count(*)::int AS n FROM notifications WHERE user_id=$1 AND NOT is_read`, [uid]) : Promise.resolve({ n: 0 }),
  ]);
  const body: DashboardDTO = {
    announcements: ann.map((a) => toAnnouncement(a)),
    events: evt.map((e) => toEvent(e)),
    debates,
    posts: posts.items,
    unreadNotifications: unread?.n ?? 0,
  };
  res.json(body);
});

