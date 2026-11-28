import { Hono } from "hono";
import { z } from "zod";
import {
  announcementSchema, eventSchema, resolveReportSchema, revealAuthorSchema, reviewVerificationSchema, suspendUserSchema,
  campusLocationSchema, universityInfoSchema, organizationSchema, label, EVENT_CATEGORIES,
} from "@scholarity/shared";
import { batch, db, one, many } from "../db.js";
import { parse, notFound, badRequest, forbidden, conflict, jsonBody } from "../http.js";
import { requireAuth, requireRole } from "../auth.js";
import type { AppEnv } from "../env.js";
import { notify } from "../notify.js";
import { assertOwnPublicMedia } from "../media.js";
import { rateLimit } from "../rate-limit.js";
import { NOW, toAnnouncement, toEvent, toLocation, toInfo, toOrg, toDebate, AUTHOR_COLS, AUTHOR_JOIN } from "./serialize.js";
import { ANN_SELECT, EVT_SELECT, ORG_SELECT } from "./content.js";

export const adminRouter = new Hono<AppEnv>();
adminRouter.use("*", requireAuth(), requireRole("admin"));
const writeLimit = rateLimit("admin-write", 60, 600_000);
const ok = { ok: true } as const;
const AUDIT = `INSERT INTO moderation_logs (moderator_id,action_type,target_type,target_id,reason,metadata)`;
const auditAfterChange = (moderator: string, action: string, type: string, id: string, reason: string | null, metadata = {}) => ({
  sql: `${AUDIT} SELECT ?1,?2,?3,?4,?5,?6 WHERE changes()>0`,
  params: [moderator, action, type, id, reason, JSON.stringify(metadata)],
});

adminRouter.get("/stats", async (c) => {
  const recent = (days: number) => `strftime('%Y-%m-%dT%H:%M:%fZ','now','-${days} days')`;
  const [counts, reportsByReason, weekly] = await Promise.all([
    one(`SELECT (SELECT count(*) FROM users) AS users,
      (SELECT count(*) FROM users WHERE verification_status='verified') AS verified_users,
      (SELECT count(*) FROM verification_requests WHERE status='pending') AS pending_verifications,
      (SELECT count(*) FROM reports WHERE status='pending') AS pending_reports,
      (SELECT count(*) FROM announcements WHERE status='pending_approval') AS pending_announcements,
      (SELECT count(*) FROM events WHERE status='pending_approval') AS pending_events,
      (SELECT count(*) FROM posts WHERE status='active' AND created_at > ${recent(7)}) AS posts_7d,
      (SELECT count(*) FROM debate_replies WHERE status='active' AND created_at > ${recent(7)}) AS arguments_7d,
      (SELECT count(*) FROM users WHERE account_status='suspended') AS suspended_users`),
    many(`SELECT reason,count(*) AS count FROM reports WHERE created_at > ${recent(30)} GROUP BY reason ORDER BY count DESC`),
    many(`WITH RECURSIVE weeks(week,n) AS (
      SELECT date('now','-6 days','weekday 1','-49 days'),1 UNION ALL SELECT date(week,'+7 days'),n+1 FROM weeks WHERE n<8
    ) SELECT week,
      (SELECT count(*) FROM posts WHERE created_at >= week AND created_at < date(week,'+7 days')) AS posts,
      (SELECT count(*) FROM debate_replies WHERE created_at >= week AND created_at < date(week,'+7 days')) AS arguments
    FROM weeks ORDER BY week`),
  ]);
  return c.json({ counts, reportsByReason, weekly });
});

adminRouter.get("/verification-requests", async (c) => {
  const q = c.req.query("status");
  const status = q === "approved" || q === "rejected" ? q : "pending";
  const rows = await many(`SELECT v.id, v.status, v.position, v.review_notes, v.created_at, v.reviewed_at, v.document_media_id, m.mime_type,
     r.name AS requested_role, u.id AS user_id, u.email, u.display_name, u.college, u.student_id_number, u.graduation_year,
     u.email_verified_at, o.id AS org_id, o.name AS org_name, rv.display_name AS reviewer_name
    FROM verification_requests v JOIN users u ON u.id=v.user_id JOIN roles r ON r.id=v.requested_role_id
    JOIN media_files m ON m.id=v.document_media_id LEFT JOIN organizations o ON o.id=v.organization_id LEFT JOIN users rv ON rv.id=v.reviewed_by
    WHERE v.status=?1 ORDER BY v.created_at ${status === "pending" ? "ASC" : "DESC"} LIMIT 200`, [status]);
  return c.json(rows.map((r) => ({ ...r, document_url: `/api/media/protected/${r.document_media_id}` })));
});

// Each review uses a fresh audit ID as a transaction-local claim. The audit INSERT
// only claims pending work; every side effect requires that same claim. A failing
// side effect rolls back the audit and all state changes with the D1 batch.
adminRouter.post("/verification-requests/:id/:decision", writeLimit, async (c) => {
  const { id, decision } = c.req.param();
  if (decision !== "approve" && decision !== "reject") throw notFound();
  const { notes } = parse(reviewVerificationSchema, (await jsonBody(c)) ?? {});
  const moderator = c.get("user")!.id;
  const auditId = crypto.randomUUID();
  const claim = `SELECT 1 FROM moderation_logs WHERE id=?1`;
  const subject = `SELECT user_id FROM verification_requests WHERE id=?2`;
  const role = `SELECT name FROM roles WHERE id=(SELECT requested_role_id FROM verification_requests WHERE id=?2)`;
  const approving = decision === "approve";
  const [claimed] = await batch([
    { sql: `INSERT INTO moderation_logs (id,moderator_id,action_type,target_type,target_id,reason,metadata)
      SELECT ?1,?3,?4,'verification_request',v.id,?5,json_object('userId',v.user_id,'role',r.name)
      FROM verification_requests v JOIN roles r ON r.id=v.requested_role_id WHERE v.id=?2 AND v.status='pending'
      RETURNING json_extract(metadata,'$.userId') AS user_id,json_extract(metadata,'$.role') AS requested_role`,
      params: [auditId, id, moderator, `verification_${decision}`, notes ?? null] },
    { sql: `UPDATE verification_requests SET status=?3,reviewed_by=?4,review_notes=?5,reviewed_at=${NOW}
      WHERE id=?2 AND EXISTS (${claim})`, params: [auditId, id, approving ? "approved" : "rejected", moderator, notes ?? null] },
    { sql: approving
      ? `UPDATE users SET role_id=(SELECT requested_role_id FROM verification_requests WHERE id=?2),
          verification_status=CASE WHEN (${role})='org_rep' THEN verification_status ELSE 'verified' END,updated_at=${NOW}
         WHERE id=(${subject}) AND EXISTS (${claim})`
      : `UPDATE users SET verification_status='rejected',updated_at=${NOW}
         WHERE id=(${subject}) AND verification_status<>'verified' AND (${role})<>'org_rep' AND EXISTS (${claim})`, params: [auditId, id] },
    ...(approving ? [{ sql: `INSERT INTO organization_members (organization_id,user_id,position,is_rep,approved_at)
      SELECT organization_id,user_id,position,1,${NOW} FROM verification_requests WHERE id=?2 AND (${role})='org_rep' AND EXISTS (${claim})
      ON CONFLICT (organization_id,user_id) DO UPDATE SET is_rep=1,position=excluded.position,approved_at=excluded.approved_at`, params: [auditId, id] }] : []),
  ]);
  const v = claimed!.results[0] as { user_id: string; requested_role: string } | undefined;
  if (!v) throw notFound("This request was already reviewed");
  const roleName = v.requested_role === "org_rep" ? "Organization Representative" : label(v.requested_role);
  await notify([v.user_id], { type: "verification", title: approving ? `${roleName} verification approved` : `${roleName} verification not approved`,
    body: approving ? "You now have full access to Scholarity." : notes || "Check your document and submit again.", referenceType: "verification", referenceId: id });
  return c.json(ok);
});

const adminAnnouncement = announcementSchema.extend({ status: z.enum(["draft", "pending_approval", "published", "archived"]).optional(), reviewNotes: z.string().max(500).optional().nullable() });
const adminEventBase = z.object({ status: z.enum(["pending_approval", "published", "archived"]).optional(), reviewNotes: z.string().max(500).optional().nullable() });
const adminEventPatch = z.object({
  title: z.string().trim().min(4).max(160).optional(), description: z.string().trim().min(10).max(10000).optional(), category: z.enum(EVENT_CATEGORIES).optional(),
  startsAt: z.string().datetime({ offset: true }).optional(), endsAt: z.string().datetime({ offset: true }).optional(),
  venue: z.string().max(160).optional().nullable(), campusLocationId: z.string().uuid().optional().nullable(),
  organizationId: z.string().uuid().optional().nullable(), coverMediaId: z.string().uuid().optional().nullable(),
}).merge(adminEventBase);

async function publicationNotice(type: "announcement" | "event", prev: any, next: any, moderator: string) {
  if (next.status === "published" && prev?.status !== "published") {
    const body = type === "announcement" ? `${label(next.category)} · ${next.publishing_authority || "Official announcement"}`
      : new Date(next.starts_at).toLocaleString("en-PH", { timeZone: "Asia/Manila", dateStyle: "medium", timeStyle: "short" });
    await notify("all", { type, title: type === "event" ? `New event: ${next.title}` : next.title, body, referenceType: type, referenceId: next.id });
  }
  if (prev?.status === "pending_approval" && next.status !== "pending_approval" && prev.author_id !== moderator) {
    const published = next.status === "published";
    await notify([prev.author_id], { type: "submission", title: published ? `Your ${type} was published` : `Your ${type} needs changes`,
      body: next.review_notes || next.title, referenceType: published ? type : null, referenceId: published ? next.id : null });
  }
}

adminRouter.get("/announcements", async (c) => {
  const rows = await many(`${ANN_SELECT} WHERE (?1 IS NULL OR a.status=?1) ORDER BY a.created_at DESC LIMIT 200`, [c.req.query("status") || null]);
  return c.json(rows.map((r) => toAnnouncement(r, true)));
});
adminRouter.post("/announcements", writeLimit, async (c) => {
  const b = parse(adminAnnouncement, await jsonBody(c));
  const uid = c.get("user")!.id;
  const status = b.status ?? "published";
  const id = crypto.randomUUID();
  await assertOwnPublicMedia(b.bannerMediaId, uid, true);
  const [created] = await batch([
    { sql: `INSERT INTO announcements (id,author_id,organization_id,title,body,category,banner_media_id,publishing_authority,pinned,status,published_at)
      VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,CASE WHEN ?10='published' THEN ${NOW} END) RETURNING *`,
      params: [id, uid, b.organizationId ?? null, b.title, b.body, b.category, b.bannerMediaId ?? null, b.publishingAuthority ?? null, Number(b.pinned ?? false), status] },
    auditAfterChange(uid, "announcement_create", "announcement", id, null, { status }),
  ]);
  await publicationNotice("announcement", null, created!.results[0], uid);
  return c.json(toAnnouncement(await one(`${ANN_SELECT} WHERE a.id=?1`, [id]), true), 201);
});
adminRouter.patch("/announcements/:id", writeLimit, async (c) => {
  const b = parse(adminAnnouncement.partial(), await jsonBody(c));
  const uid = c.get("user")!.id;
  const id = c.req.param("id");
  const prev = await one(`SELECT author_id,status FROM announcements WHERE id=?1`, [id]);
  if (!prev) throw notFound();
  await assertOwnPublicMedia(b.bannerMediaId, uid, true);
  const [updated] = await batch([
    { sql: `UPDATE announcements SET title=COALESCE(?2,title),body=COALESCE(?3,body),category=COALESCE(?4,category),
      organization_id=CASE WHEN ?11 THEN ?5 ELSE organization_id END,banner_media_id=CASE WHEN ?12 THEN ?6 ELSE banner_media_id END,
      publishing_authority=COALESCE(?7,publishing_authority),pinned=COALESCE(?8,pinned),status=COALESCE(?9,status),review_notes=COALESCE(?10,review_notes),
      published_at=CASE WHEN COALESCE(?9,status)='published' AND published_at IS NULL THEN ${NOW} ELSE published_at END,updated_at=${NOW}
      WHERE id=?1 AND status=?13 RETURNING *`, params: [id, b.title ?? null, b.body ?? null, b.category ?? null, b.organizationId ?? null, b.bannerMediaId ?? null,
      b.publishingAuthority ?? null, b.pinned === undefined ? null : Number(b.pinned), b.status ?? null, b.reviewNotes ?? null, Number("organizationId" in b), Number("bannerMediaId" in b), prev.status] },
    ...(b.status && b.status !== prev.status ? [auditAfterChange(uid, `announcement_${b.status}`, "announcement", id, b.reviewNotes ?? null, { from: prev.status })] : []),
  ]);
  const r = updated!.results[0];
  if (!r) throw conflict("This announcement changed. Refresh and try again.");
  await publicationNotice("announcement", prev, r, uid);
  return c.json(toAnnouncement(await one(`${ANN_SELECT} WHERE a.id=?1`, [id]), true));
});

adminRouter.get("/events", async (c) => {
  const rows = await many(`${EVT_SELECT} WHERE (?1 IS NULL OR e.status=?1) ORDER BY e.starts_at DESC LIMIT 300`, [c.req.query("status") || null]);
  return c.json(rows.map((r) => toEvent(r, true)));
});
adminRouter.post("/events", writeLimit, async (c) => {
  const b = parse(eventSchema.and(adminEventBase), await jsonBody(c));
  const uid = c.get("user")!.id;
  const status = b.status ?? "published";
  const id = crypto.randomUUID();
  await assertOwnPublicMedia(b.coverMediaId, uid, true);
  const [created] = await batch([
    { sql: `INSERT INTO events (id,author_id,organization_id,campus_location_id,title,description,category,venue,starts_at,ends_at,cover_media_id,status)
      VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12) RETURNING *`,
      params: [id, uid, b.organizationId ?? null, b.campusLocationId ?? null, b.title, b.description, b.category, b.venue ?? null,
        new Date(b.startsAt).toISOString(), new Date(b.endsAt).toISOString(), b.coverMediaId ?? null, status] },
    auditAfterChange(uid, "event_create", "event", id, null, { status }),
  ]);
  await publicationNotice("event", null, created!.results[0], uid);
  return c.json(toEvent(await one(`${EVT_SELECT} WHERE e.id=?1`, [id]), true), 201);
});
adminRouter.patch("/events/:id", writeLimit, async (c) => {
  const id = c.req.param("id");
  const prev = await one(`SELECT author_id,status,starts_at,ends_at FROM events WHERE id=?1`, [id]);
  if (!prev) throw notFound();
  const b = parse(adminEventPatch, await jsonBody(c));
  const start = b.startsAt ? new Date(b.startsAt).toISOString() : prev.starts_at;
  const end = b.endsAt ? new Date(b.endsAt).toISOString() : prev.ends_at;
  if (end <= start) throw badRequest("End must be after start", { endsAt: "End must be after start" });
  const uid = c.get("user")!.id;
  await assertOwnPublicMedia(b.coverMediaId, uid, true);
  const [updated] = await batch([
    { sql: `UPDATE events SET title=COALESCE(?2,title),description=COALESCE(?3,description),category=COALESCE(?4,category),starts_at=?5,ends_at=?6,
      venue=CASE WHEN ?12 THEN ?7 ELSE venue END,campus_location_id=CASE WHEN ?13 THEN ?8 ELSE campus_location_id END,
      status=COALESCE(?9,status),review_notes=COALESCE(?10,review_notes),organization_id=CASE WHEN ?14 THEN ?11 ELSE organization_id END,
      cover_media_id=CASE WHEN ?16 THEN ?15 ELSE cover_media_id END,
      reminder_sent_at=CASE WHEN ?5<>starts_at THEN NULL ELSE reminder_sent_at END,updated_at=${NOW}
      WHERE id=?1 AND status=?17 AND starts_at=?18 AND ends_at=?19 RETURNING *`,
      params: [id, b.title ?? null, b.description ?? null, b.category ?? null, start, end, b.venue ?? null, b.campusLocationId ?? null, b.status ?? null,
        b.reviewNotes ?? null, b.organizationId ?? null, Number("venue" in b), Number("campusLocationId" in b), Number("organizationId" in b),
        b.coverMediaId ?? null, Number("coverMediaId" in b), prev.status, prev.starts_at, prev.ends_at] },
    ...(b.status && b.status !== prev.status ? [auditAfterChange(uid, `event_${b.status}`, "event", id, b.reviewNotes ?? null, { from: prev.status })] : []),
  ]);
  const r = updated!.results[0];
  if (!r) throw conflict("This event changed. Refresh and try again.");
  await publicationNotice("event", prev, r, uid);
  return c.json(toEvent(await one(`${EVT_SELECT} WHERE e.id=?1`, [id]), true));
});

const TARGET = {
  post: { table: "posts", text: "COALESCE(p.title || char(10,10), '') || p.body", anon: "p.is_anonymous", parent: "p.id" },
  comment: { table: "comments", text: "p.body", anon: "p.is_anonymous", parent: "p.post_id" },
  debate_reply: { table: "debate_replies", text: "'[' || upper(p.stance) || '] ' || p.body", anon: "0", parent: "p.debate_id" },
} as const;
const targetBranches = (select: (type: string, target: (typeof TARGET)[keyof typeof TARGET]) => string) =>
  Object.entries(TARGET).map(([type, t]) => select(type, t)).join(" UNION ALL ");

adminRouter.get("/reports", async (c) => {
  const q = c.req.query("status");
  const status = q === "dismissed" || q === "action_taken" ? q : "pending";
  const order = status === "pending" ? "ASC" : "DESC";
  const reports = await many(`WITH selected AS (
    SELECT r.*, rp.display_name AS reporter_name, rv.display_name AS reviewer_name,
      (SELECT count(*) FROM reports r2 WHERE r2.target_type=r.target_type AND r2.target_id=r.target_id) AS report_count
    FROM reports r JOIN users rp ON rp.id=r.reporter_id LEFT JOIN users rv ON rv.id=r.reviewed_by
    WHERE r.status=?1 ORDER BY r.created_at ${order} LIMIT 200
  ), targets AS (${targetBranches((type,t) => `SELECT r.id AS report_id,p.id,${t.text} AS text,p.status,${t.anon} AS is_anonymous,
      ${t.parent} AS parent_id,p.created_at,p.author_id,u.display_name AS author_name,u.account_status AS author_status
    FROM selected r JOIN ${t.table} p ON r.target_type='${type}' AND p.id=r.target_id JOIN users u ON u.id=p.author_id`)})
  SELECT r.*, t.id AS content_id,t.text,t.status AS content_status,t.is_anonymous,t.parent_id,t.created_at AS content_created_at,
    CASE WHEN NOT t.is_anonymous THEN t.author_id END AS author_id,
    CASE WHEN NOT t.is_anonymous THEN t.author_name END AS author_name,
    CASE WHEN NOT t.is_anonymous THEN t.author_status END AS author_status
  FROM selected r LEFT JOIN targets t ON t.report_id=r.id ORDER BY r.created_at ${order}`, [status]);
  return c.json(reports.map(({ content_id, text, content_status, is_anonymous, parent_id, content_created_at, author_id, author_name, author_status, ...r }) => ({
    ...r, target: content_id ? { id: content_id, type: r.target_type, text, status: content_status, isAnonymous: !!is_anonymous,
      parentId: parent_id, createdAt: content_created_at, author: is_anonymous ? null : { id: author_id, displayName: author_name, accountStatus: author_status } } : null,
  })));
});

const reportSubject = `SELECT r.id,r.target_type,r.target_id,r.status,p.author_id,p.is_anonymous,ro.name AS role
  FROM reports r JOIN (${targetBranches((type,t) => `SELECT '${type}' AS target_type,p.id,p.author_id,${t.anon} AS is_anonymous
    FROM ${t.table} p JOIN reports target ON target.id=?2 AND target.target_type='${type}' AND target.target_id=p.id`)}) p
    ON p.target_type=r.target_type AND p.id=r.target_id
  JOIN users u ON u.id=p.author_id JOIN roles ro ON ro.id=u.role_id WHERE r.id=?2`;

function suspensionNotice(until: string | null, reason: string) {
  const date = until ? new Date(until).toLocaleDateString("en-PH", { timeZone: "Asia/Manila" }) : null;
  return { type: "moderation", title: "Your account was suspended", body: `${date ? `Until ${date}` : "Permanently"}: ${reason}` };
}
const suspensionEnd = (days: number | null | undefined) => days ? new Date(Date.now() + days * 86_400_000).toISOString() : null;

adminRouter.post("/reports/:id/resolve", writeLimit, async (c) => {
  const b = parse(resolveReportSchema, await jsonBody(c));
  const id = c.req.param("id");
  const moderator = c.get("user")!.id;
  const auditId = crypto.randomUUID();
  const suspend = b.action === "suspend_user";
  const until = suspend ? suspensionEnd(b.suspendDays) : null;
  const claim = `SELECT * FROM moderation_logs WHERE id=?1`;
  const claimedUser = `SELECT json_extract(metadata,'$.subjectUserId') FROM moderation_logs WHERE id=?1`;
  const [initial, eligible, claimed] = await batch([
    { sql: `SELECT status FROM reports WHERE id=?1`, params: [id] },
    { sql: `SELECT author_id,role FROM (${reportSubject}) WHERE status='pending' AND ?1 IS NOT NULL`, params: [auditId,id] },
    { sql: `INSERT INTO moderation_logs (id,moderator_id,action_type,target_type,target_id,reason,metadata)
      SELECT ?1,?3,?4,target_type,target_id,?5,json_object('reportId',id,'subjectUserId',author_id,'suspendedUntil',?6,'permanent',json(?7))
      FROM (${reportSubject}) WHERE status='pending' AND (?4<>'suspend_user' OR role<>'admin') RETURNING id`,
      params: [auditId,id,moderator,b.action,b.reason,until,JSON.stringify(suspend && !until)] },
    { sql: `UPDATE reports SET status=?3,reviewed_by=?2,reviewed_at=${NOW}
      WHERE status='pending' AND (target_type,target_id) IN (SELECT target_type,target_id FROM moderation_logs WHERE id=?1)`,
      params: [auditId,moderator,b.action === "dismiss" ? "dismissed" : "action_taken"] },
    ...(b.action === "remove_content" ? Object.entries(TARGET).map(([type,t]) => ({
      sql: `UPDATE ${t.table} SET status='removed' WHERE id IN (SELECT target_id FROM (${claim}) WHERE target_type=?2)`, params: [auditId,type],
    })) : []),
    ...(suspend ? [
      { sql: `UPDATE users SET account_status='suspended',suspended_until=?2,updated_at=${NOW} WHERE id=(${claimedUser})`, params: [auditId,until] },
      { sql: `UPDATE refresh_tokens SET revoked_at=${NOW} WHERE user_id=(${claimedUser}) AND revoked_at IS NULL`, params: [auditId] },
    ] : []),
  ]);
  const first = initial!.results[0] as { status: string } | undefined;
  const target = eligible!.results[0] as { author_id: string; role: string } | undefined;
  if (!first || first.status !== "pending") throw notFound("This report was already handled");
  if (!target) throw notFound("Reported content no longer exists");
  if (!claimed!.results.length) throw forbidden("Administrators can't be suspended from the moderation queue");
  if (suspend) await notify([target.author_id], suspensionNotice(until, b.reason));
  if (b.action === "remove_content") await notify([target.author_id], { type: "moderation", title: "Your content was removed", body: `A moderator removed your content: ${b.reason}` });
  if (b.action === "warn_user") await notify([target.author_id], { type: "moderation", title: "Community guidelines warning", body: b.reason });
  return c.json(ok);
});
adminRouter.post("/reports/:id/reveal-author", writeLimit, async (c) => {
  const { reason } = parse(revealAuthorSchema, await jsonBody(c));
  const id = c.req.param("id");
  const auditId = crypto.randomUUID();
  const [report, target, identity] = await batch([
    { sql: `SELECT id FROM reports WHERE id=?1`, params: [id] },
    { sql: `SELECT is_anonymous FROM (${reportSubject}) WHERE ?1 IS NOT NULL`, params: [auditId,id] },
    { sql: `INSERT INTO moderation_logs (id,moderator_id,action_type,target_type,target_id,reason,metadata)
      SELECT ?1,?3,'reveal_author',target_type,target_id,?4,json_object('reportId',id)
      FROM (${reportSubject}) WHERE is_anonymous=1`, params: [auditId,id,c.get("user")!.id,reason] },
    { sql: `SELECT u.id,u.email,u.display_name,u.college,u.student_id_number,u.account_status,ro.name AS role
      FROM (${reportSubject}) t JOIN users u ON u.id=t.author_id JOIN roles ro ON ro.id=u.role_id
      WHERE EXISTS (SELECT 1 FROM moderation_logs WHERE id=?1)`, params: [auditId,id] },
  ]).then(([r,t,,u]) => [r,t,u] as const);
  if (!report!.results.length) throw notFound();
  if (!target!.results.length) throw notFound("Reported content no longer exists");
  if (!identity!.results.length) throw badRequest("This content isn't anonymous; the author is already shown");
  return c.json(identity!.results[0]);
});
adminRouter.get("/moderation-logs", async (c) => {
  // Remove anonymous subject IDs in SQL before they reach the response.
  const rows = await many(`SELECT l.id,l.action_type,l.target_type,l.target_id,l.reason,json_remove(l.metadata,'$.subjectUserId') AS metadata,
    l.created_at,m.display_name AS moderator_name,m.email AS moderator_email
    FROM moderation_logs l JOIN users m ON m.id=l.moderator_id WHERE (?1 IS NULL OR l.action_type=?1) ORDER BY l.created_at DESC LIMIT 300`,
    [c.req.query("action") || null]);
  return c.json(rows.map((r) => ({ ...r, metadata: JSON.parse(r.metadata) })));
});

adminRouter.get("/users", async (c) => {
  const { q, status, verification } = c.req.query();
  return c.json(await many(`SELECT u.id,u.email,u.display_name,ro.name AS role,u.college,u.verification_status,u.account_status,u.suspended_until,u.created_at,u.email_verified_at
    FROM users u JOIN roles ro ON ro.id=u.role_id WHERE (?1 IS NULL OR u.email LIKE ?1 OR u.display_name LIKE ?1)
      AND (?2 IS NULL OR u.account_status=?2) AND (?3 IS NULL OR u.verification_status=?3) ORDER BY u.created_at DESC LIMIT 200`,
    [q?.trim() ? `%${q.trim()}%` : null,status || null,verification || null]));
});
adminRouter.post("/users/:id/suspend", writeLimit, async (c) => {
  const b = parse(suspendUserSchema, await jsonBody(c));
  const id = c.req.param("id");
  const auditId = crypto.randomUUID();
  const until = suspensionEnd(b.days);
  const claim = `(SELECT target_id FROM moderation_logs WHERE id=?1)`;
  const [user, claimed] = await batch([
    { sql: `SELECT ro.name AS role FROM users u JOIN roles ro ON ro.id=u.role_id WHERE u.id=?1`, params: [id] },
    { sql: `INSERT INTO moderation_logs (id,moderator_id,action_type,target_type,target_id,reason,metadata)
      SELECT ?1,?2,'suspend_user','user',u.id,?4,?5 FROM users u JOIN roles ro ON ro.id=u.role_id
      WHERE u.id=?3 AND ro.name<>'admin' RETURNING id`, params: [auditId,c.get("user")!.id,id,b.reason,JSON.stringify({ suspendedUntil: until, permanent: !until })] },
    { sql: `UPDATE users SET account_status='suspended',suspended_until=?2,updated_at=${NOW} WHERE id=${claim}`, params: [auditId,until] },
    { sql: `UPDATE refresh_tokens SET revoked_at=${NOW} WHERE user_id=${claim} AND revoked_at IS NULL`, params: [auditId] },
  ]);
  if (!user!.results.length) throw notFound();
  if (!claimed!.results.length) throw forbidden("Administrators can't be suspended here");
  await notify([id], suspensionNotice(until, b.reason));
  return c.json(ok);
});
adminRouter.post("/users/:id/reactivate", writeLimit, async (c) => {
  const body = await jsonBody(c) as { reason?: unknown } | null;
  const id = c.req.param("id");
  const [user] = await batch([
    { sql: `UPDATE users SET account_status='active',suspended_until=NULL,updated_at=${NOW} WHERE id=?1 RETURNING id`, params: [id] },
    auditAfterChange(c.get("user")!.id,"reactivate_user","user",id,typeof body?.reason === "string" ? body.reason : null),
  ]);
  if (!user!.results.length) throw notFound();
  await notify([id], { type: "moderation", title: "Your account was reactivated", body: "Welcome back. Please keep to the community guidelines." });
  return c.json(ok);
});

adminRouter.get("/debates", async (c) => {
  const rows = await many(`SELECT d.*,d.creator_id AS author_id,${AUTHOR_COLS},
      (SELECT count(*) FROM debate_replies r WHERE r.debate_id=d.id) AS reply_count
    FROM debates d ${AUTHOR_JOIN("d.creator_id")} ORDER BY d.created_at DESC LIMIT 300`);
  return c.json(rows.map(toDebate));
});
adminRouter.post("/debates/:id/status", writeLimit, async (c) => {
  const { status, reason } = parse(z.object({ status: z.enum(["open","closed","removed"]), reason: z.string().max(500).optional().nullable() }), await jsonBody(c));
  const id = c.req.param("id");
  const [debate] = await batch([
    { sql: `UPDATE debates SET status=?2,updated_at=${NOW} WHERE id=?1 RETURNING id`, params: [id,status] },
    auditAfterChange(c.get("user")!.id,`debate_${status}`,"debate",id,reason ?? null),
  ]);
  if (!debate!.results.length) throw notFound();
  return c.json(ok);
});

adminRouter.post("/campus/locations", writeLimit, async (c) => {
  const b = parse(campusLocationSchema, await jsonBody(c));
  await assertOwnPublicMedia(b.photoMediaId,c.get("user")!.id,true);
  return c.json(toLocation(await one(`INSERT INTO campus_locations (name,code,category,description,offices,operating_hours,latitude,longitude,svg_x,svg_y,photo_media_id)
    VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11) RETURNING *`, [b.name,b.code,b.category,b.description,b.offices ?? null,b.operatingHours ?? null,
      b.latitude,b.longitude,b.svgX,b.svgY,b.photoMediaId ?? null])),201);
});
adminRouter.put("/campus/locations/:id", writeLimit, async (c) => {
  const b = parse(campusLocationSchema, await jsonBody(c));
  await assertOwnPublicMedia(b.photoMediaId,c.get("user")!.id,true);
  const r = await one(`UPDATE campus_locations SET name=?2,code=?3,category=?4,description=?5,offices=?6,operating_hours=?7,latitude=?8,longitude=?9,
    svg_x=?10,svg_y=?11,photo_media_id=?12,updated_at=${NOW} WHERE id=?1 RETURNING *`, [c.req.param("id"),b.name,b.code,b.category,b.description,
    b.offices ?? null,b.operatingHours ?? null,b.latitude,b.longitude,b.svgX,b.svgY,b.photoMediaId ?? null]);
  if (!r) throw notFound();
  return c.json(toLocation(r));
});
adminRouter.delete("/campus/locations/:id", writeLimit, async (c) => {
  await db.query(`DELETE FROM campus_locations WHERE id=?1`, [c.req.param("id")]);
  return c.body(null,204);
});
adminRouter.post("/campus/info", writeLimit, async (c) => {
  const b = parse(universityInfoSchema, await jsonBody(c));
  return c.json(toInfo(await one(`INSERT INTO university_information (slug,title,section,content,sort_order) VALUES (?1,?2,?3,?4,?5) RETURNING *`,
    [b.slug,b.title,b.section,b.content,b.sortOrder])),201);
});
adminRouter.put("/campus/info/:id", writeLimit, async (c) => {
  const b = parse(universityInfoSchema, await jsonBody(c));
  const r = await one(`UPDATE university_information SET slug=?2,title=?3,section=?4,content=?5,sort_order=?6,updated_at=${NOW} WHERE id=?1 RETURNING *`,
    [c.req.param("id"),b.slug,b.title,b.section,b.content,b.sortOrder]);
  if (!r) throw notFound();
  return c.json(toInfo(r));
});
adminRouter.delete("/campus/info/:id", writeLimit, async (c) => {
  await db.query(`DELETE FROM university_information WHERE id=?1`, [c.req.param("id")]);
  return c.body(null,204);
});
adminRouter.get("/organizations", async (c) => c.json((await many(`${ORG_SELECT} ORDER BY o.name LIMIT 500`)).map(toOrg)));
adminRouter.post("/organizations", writeLimit, async (c) => {
  const b = parse(organizationSchema, await jsonBody(c));
  await assertOwnPublicMedia(b.logoMediaId,c.get("user")!.id,true);
  return c.json(toOrg(await one(`INSERT INTO organizations (name,acronym,description,logo_media_id,status) VALUES (?1,?2,?3,?4,?5) RETURNING *`,
    [b.name,b.acronym ?? null,b.description,b.logoMediaId ?? null,b.status])),201);
});
adminRouter.put("/organizations/:id", writeLimit, async (c) => {
  const b = parse(organizationSchema, await jsonBody(c));
  await assertOwnPublicMedia(b.logoMediaId,c.get("user")!.id,true);
  const r = await one(`UPDATE organizations SET name=?2,acronym=?3,description=?4,logo_media_id=?5,status=?6,updated_at=${NOW} WHERE id=?1 RETURNING *`,
    [c.req.param("id"),b.name,b.acronym ?? null,b.description,b.logoMediaId ?? null,b.status]);
  if (!r) throw notFound();
  return c.json(toOrg(r));
});
adminRouter.get("/organizations/:id/members", async (c) => {
  const rows = await many(`SELECT m.id,m.position,m.is_rep,m.approved_at,u.id AS user_id,u.display_name,u.email FROM organization_members m
    JOIN users u ON u.id=m.user_id WHERE m.organization_id=?1 ORDER BY m.is_rep DESC,u.display_name LIMIT 500`, [c.req.param("id")]);
  return c.json(rows.map((r) => ({ ...r,is_rep: !!r.is_rep })));
});
