import { Router } from "express";
import {
  announcementSchema, eventSchema, resolveReportSchema, revealAuthorSchema, reviewVerificationSchema, suspendUserSchema,
  campusLocationSchema, universityInfoSchema, organizationSchema, label, EVENT_CATEGORIES,
} from "@scholarity/shared";
import { z } from "zod";
import { db, one, many, tx, type Queryable } from "../lib/db.js";
import { parse, notFound, badRequest, forbidden } from "../lib/http.js";
import { requireAuth, requireRole } from "../lib/auth.js";
import { notify } from "../lib/notify.js";
import { assertOwnPublicMedia } from "../lib/media.js";
import { toAnnouncement, toEvent, toLocation, toInfo, toOrg, toDebate } from "../lib/serialize.js";
import { ANN_SELECT, EVT_SELECT } from "./content.js";

export const adminRouter = Router();
adminRouter.use(requireAuth(), requireRole("admin"));

/** Append-only audit trail. */
async function log(q: Queryable, moderatorId: string, actionType: string, targetType: string, targetId: string | null, reason: string | null, metadata: object = {}) {
  await q.query(
    `INSERT INTO moderation_logs (moderator_id, action_type, target_type, target_id, reason, metadata) VALUES ($1,$2,$3,$4,$5,$6)`,
    [moderatorId, actionType, targetType, targetId, reason, JSON.stringify(metadata)]);
}

// ---------------- Overview ----------------
adminRouter.get("/stats", async (_req, res) => {
  const counts = await one(`SELECT
    (SELECT count(*)::int FROM users) AS users,
    (SELECT count(*)::int FROM users WHERE verification_status='verified') AS verified_users,
    (SELECT count(*)::int FROM verification_requests WHERE status='pending') AS pending_verifications,
    (SELECT count(*)::int FROM reports WHERE status='pending') AS pending_reports,
    (SELECT count(*)::int FROM announcements WHERE status='pending_approval') AS pending_announcements,
    (SELECT count(*)::int FROM events WHERE status='pending_approval') AS pending_events,
    (SELECT count(*)::int FROM posts WHERE status='active' AND created_at > now() - interval '7 days') AS posts_7d,
    (SELECT count(*)::int FROM debate_replies WHERE status='active' AND created_at > now() - interval '7 days') AS arguments_7d,
    (SELECT count(*)::int FROM users WHERE account_status='suspended') AS suspended_users`);
  const reportsByReason = await many(`SELECT reason, count(*)::int AS count FROM reports WHERE created_at > now() - interval '30 days' GROUP BY reason ORDER BY count DESC`);
  const weekly = await many(`SELECT to_char(w, 'YYYY-MM-DD') AS week,
      (SELECT count(*)::int FROM posts p WHERE p.created_at >= w AND p.created_at < w + interval '7 days') AS posts,
      (SELECT count(*)::int FROM debate_replies r WHERE r.created_at >= w AND r.created_at < w + interval '7 days') AS arguments
    FROM generate_series(date_trunc('week', now()) - interval '7 weeks', date_trunc('week', now()), interval '1 week') AS w ORDER BY w`);
  res.json({ counts, reportsByReason, weekly });
});

// ---------------- Verification ----------------
adminRouter.get("/verification-requests", async (req, res) => {
  const status = ["pending", "approved", "rejected"].includes(String(req.query.status)) ? req.query.status : "pending";
  const rows = await many(
    `SELECT v.id, v.status, v.position, v.review_notes, v.created_at, v.reviewed_at, v.document_media_id, m.mime_type,
            r.name AS requested_role, u.id AS user_id, u.email, u.display_name, u.college, u.student_id_number, u.graduation_year,
            u.email_verified_at, o.id AS org_id, o.name AS org_name, rv.display_name AS reviewer_name
     FROM verification_requests v JOIN users u ON u.id=v.user_id JOIN roles r ON r.id=v.requested_role_id
     JOIN media_files m ON m.id=v.document_media_id
     LEFT JOIN organizations o ON o.id=v.organization_id LEFT JOIN users rv ON rv.id=v.reviewed_by
     WHERE v.status=$1 ORDER BY v.created_at ${status === "pending" ? "ASC" : "DESC"} LIMIT 200`, [status]);
  res.json(rows.map((r) => ({ ...r, document_url: `/api/media/protected/${r.document_media_id}` })));
});

adminRouter.post("/verification-requests/:id/:decision", async (req, res) => {
  const decision = req.params.decision;
  if (decision !== "approve" && decision !== "reject") throw notFound();
  const { notes } = parse(reviewVerificationSchema, req.body ?? {});
  const v = await tx(async (q) => {
    const v = await one(
      `SELECT v.*, r.name AS requested_role FROM verification_requests v JOIN roles r ON r.id=v.requested_role_id WHERE v.id=$1 AND v.status='pending' FOR UPDATE`,
      [req.params.id], q);
    if (!v) throw notFound("This request was already reviewed");
    await q.query(`UPDATE verification_requests SET status=$2, reviewed_by=$3, review_notes=$4, reviewed_at=now() WHERE id=$1`,
      [v.id, decision === "approve" ? "approved" : "rejected", req.user!.id, notes ?? null]);
    if (decision === "approve") {
      if (v.requested_role === "org_rep") {
        await q.query(`UPDATE users SET role_id=$2, updated_at=now() WHERE id=$1`, [v.user_id, v.requested_role_id]);
        await q.query(
          `INSERT INTO organization_members (organization_id, user_id, position, is_rep, approved_at) VALUES ($1,$2,$3,true,now())
           ON CONFLICT (organization_id, user_id) DO UPDATE SET is_rep=true, position=EXCLUDED.position, approved_at=now()`,
          [v.organization_id, v.user_id, v.position]);
      } else {
        await q.query(`UPDATE users SET verification_status='verified', role_id=$2, updated_at=now() WHERE id=$1`, [v.user_id, v.requested_role_id]);
      }
    } else if (v.requested_role !== "org_rep") {
      await q.query(`UPDATE users SET verification_status='rejected', updated_at=now() WHERE id=$1 AND verification_status <> 'verified'`, [v.user_id]);
    }
    await log(q, req.user!.id, `verification_${decision}`, "verification_request", v.id, notes ?? null, { userId: v.user_id, role: v.requested_role });
    return v;
  });
  const roleName = v.requested_role === "org_rep" ? "Organization Representative" : label(v.requested_role);
  notify([v.user_id], {
    type: "verification",
    title: decision === "approve" ? `${roleName} verification approved` : `${roleName} verification not approved`,
    body: decision === "approve" ? "You now have full access to Scholarity." : notes || "Check your document and submit again.",
    referenceType: "verification", referenceId: v.id,
  });
  res.json({ ok: true });
});

// ---------------- Announcements ----------------
adminRouter.get("/announcements", async (req, res) => {
  const status = typeof req.query.status === "string" && req.query.status ? req.query.status : null;
  const rows = await many(`${ANN_SELECT} WHERE ($1::text IS NULL OR a.status=$1) ORDER BY a.created_at DESC LIMIT 200`, [status]);
  res.json(rows.map((r) => toAnnouncement(r, true)));
});

const adminAnnouncement = announcementSchema.extend({ status: z.enum(["draft", "pending_approval", "published", "archived"]).optional(), reviewNotes: z.string().max(500).optional().nullable() });

async function afterAnnouncementStatus(prev: any, next: any, adminId: string) {
  if (next.status === "published" && prev?.status !== "published") {
    notify("all", { type: "announcement", title: next.title, body: `${label(next.category)} · ${next.publishing_authority || "Official announcement"}`, referenceType: "announcement", referenceId: next.id });
  }
  if (prev && prev.author_id !== adminId && prev.status === "pending_approval" && next.status !== "pending_approval") {
    notify([prev.author_id], {
      type: "submission",
      title: next.status === "published" ? "Your announcement was published" : "Your announcement needs changes",
      body: next.review_notes || next.title, referenceType: next.status === "published" ? "announcement" : null, referenceId: next.status === "published" ? next.id : null,
    });
  }
}

adminRouter.post("/announcements", async (req, res) => {
  const b = parse(adminAnnouncement, req.body);
  const status = b.status ?? "published";
  const r = await one(
    `INSERT INTO announcements (author_id, organization_id, title, body, category, banner_media_id, publishing_authority, pinned, status, published_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9, CASE WHEN $9='published' THEN now() END) RETURNING *`,
    [req.user!.id, b.organizationId ?? null, b.title, b.body, b.category, b.bannerMediaId ?? null, b.publishingAuthority ?? null, b.pinned ?? false, status]);
  await log(db, req.user!.id, "announcement_create", "announcement", r.id, null, { status });
  await afterAnnouncementStatus(null, r, req.user!.id);
  res.status(201).json(toAnnouncement(await one(`${ANN_SELECT} WHERE a.id=$1`, [r.id]), true));
});

adminRouter.patch("/announcements/:id", async (req, res) => {
  const b = parse(adminAnnouncement.partial(), req.body);
  const prev = await one(`SELECT * FROM announcements WHERE id=$1`, [req.params.id]);
  if (!prev) throw notFound();
  const r = await one(
    `UPDATE announcements SET title=COALESCE($2,title), body=COALESCE($3,body), category=COALESCE($4,category),
       organization_id=CASE WHEN $11 THEN $5 ELSE organization_id END, banner_media_id=CASE WHEN $12 THEN $6 ELSE banner_media_id END,
       publishing_authority=COALESCE($7,publishing_authority), pinned=COALESCE($8,pinned), status=COALESCE($9,status),
       review_notes=COALESCE($10,review_notes),
       published_at=CASE WHEN COALESCE($9,status)='published' AND published_at IS NULL THEN now() ELSE published_at END, updated_at=now()
     WHERE id=$1 RETURNING *`,
    [prev.id, b.title ?? null, b.body ?? null, b.category ?? null, b.organizationId ?? null, b.bannerMediaId ?? null, b.publishingAuthority ?? null,
     b.pinned ?? null, b.status ?? null, b.reviewNotes ?? null, "organizationId" in b, "bannerMediaId" in b]);
  if (b.status && b.status !== prev.status) await log(db, req.user!.id, `announcement_${b.status}`, "announcement", r.id, b.reviewNotes ?? null, { from: prev.status });
  await afterAnnouncementStatus(prev, r, req.user!.id);
  res.json(toAnnouncement(await one(`${ANN_SELECT} WHERE a.id=$1`, [r.id]), true));
});

// ---------------- Events ----------------
adminRouter.get("/events", async (req, res) => {
  const status = typeof req.query.status === "string" && req.query.status ? req.query.status : null;
  const rows = await many(`${EVT_SELECT} WHERE ($1::text IS NULL OR e.status=$1) ORDER BY e.starts_at DESC LIMIT 300`, [status]);
  res.json(rows.map((r) => toEvent(r, true)));
});

const adminEventBase = z.object({ status: z.enum(["pending_approval", "published", "archived"]).optional(), reviewNotes: z.string().max(500).optional().nullable() });

async function afterEventStatus(prev: any, next: any, adminId: string) {
  if (next.status === "published" && prev?.status !== "published") {
    notify("all", { type: "event", title: `New event: ${next.title}`, body: new Date(next.starts_at).toLocaleString("en-PH", { timeZone: "Asia/Manila", dateStyle: "medium", timeStyle: "short" }), referenceType: "event", referenceId: next.id });
  }
  if (prev && prev.author_id !== adminId && prev.status === "pending_approval" && next.status !== "pending_approval") {
    notify([prev.author_id], {
      type: "submission", title: next.status === "published" ? "Your event was published" : "Your event needs changes",
      body: next.review_notes || next.title, referenceType: next.status === "published" ? "event" : null, referenceId: next.status === "published" ? next.id : null,
    });
  }
}

adminRouter.post("/events", async (req, res) => {
  const b = parse(eventSchema.and(adminEventBase), req.body);
  const status = b.status ?? "published";
  const r = await one(
    `INSERT INTO events (author_id, organization_id, campus_location_id, title, description, category, venue, starts_at, ends_at, cover_media_id, status)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING *`,
    [req.user!.id, b.organizationId ?? null, b.campusLocationId ?? null, b.title, b.description, b.category, b.venue ?? null, b.startsAt, b.endsAt, b.coverMediaId ?? null, status]);
  await log(db, req.user!.id, "event_create", "event", r.id, null, { status });
  await afterEventStatus(null, r, req.user!.id);
  res.status(201).json(toEvent(await one(`${EVT_SELECT} WHERE e.id=$1`, [r.id]), true));
});

adminRouter.patch("/events/:id", async (req, res) => {
  const prev = await one(`SELECT * FROM events WHERE id=$1`, [req.params.id]);
  if (!prev) throw notFound();
  const b = parse(z.object({
    title: z.string().trim().min(4).max(160).optional(), description: z.string().trim().min(10).max(10000).optional(),
    category: z.enum(EVENT_CATEGORIES).optional(), startsAt: z.string().datetime({ offset: true }).optional(), endsAt: z.string().datetime({ offset: true }).optional(),
    venue: z.string().max(160).optional().nullable(), campusLocationId: z.string().uuid().optional().nullable(), organizationId: z.string().uuid().optional().nullable(),
    coverMediaId: z.string().uuid().optional().nullable(),
  }).merge(adminEventBase), req.body);
  const starts = b.startsAt ?? prev.starts_at, ends = b.endsAt ?? prev.ends_at;
  if (new Date(ends) <= new Date(starts)) throw badRequest("End must be after start", { endsAt: "End must be after start" });
  const r = await one(
    `UPDATE events SET title=COALESCE($2,title), description=COALESCE($3,description), category=COALESCE($4,category), starts_at=$5, ends_at=$6,
       venue=CASE WHEN $12 THEN $7 ELSE venue END, campus_location_id=CASE WHEN $13 THEN $8 ELSE campus_location_id END,
       status=COALESCE($9,status), review_notes=COALESCE($10,review_notes), organization_id=CASE WHEN $14 THEN $11 ELSE organization_id END,
       cover_media_id=CASE WHEN $16 THEN $15 ELSE cover_media_id END,
       reminder_sent_at=CASE WHEN $5 <> starts_at THEN NULL ELSE reminder_sent_at END, updated_at=now()
     WHERE id=$1 RETURNING *`,
    [prev.id, b.title ?? null, b.description ?? null, b.category ?? null, starts, ends, b.venue ?? null, b.campusLocationId ?? null, b.status ?? null,
     b.reviewNotes ?? null, b.organizationId ?? null, "venue" in b, "campusLocationId" in b, "organizationId" in b, b.coverMediaId ?? null, "coverMediaId" in b]);
  if (b.status && b.status !== prev.status) await log(db, req.user!.id, `event_${b.status}`, "event", r.id, b.reviewNotes ?? null, { from: prev.status });
  await afterEventStatus(prev, r, req.user!.id);
  res.json(toEvent(await one(`${EVT_SELECT} WHERE e.id=$1`, [r.id]), true));
});

// ---------------- Reports & moderation ----------------
const TARGET = {
  post: { table: "posts", text: "COALESCE(t.title || E'\\n\\n', '') || t.body", anon: "t.is_anonymous", parent: "t.id" },
  comment: { table: "comments", text: "t.body", anon: "t.is_anonymous", parent: "t.post_id" },
  debate_reply: { table: "debate_replies", text: "'[' || upper(t.stance) || '] ' || t.body", anon: "false", parent: "t.debate_id" },
} as const;

async function loadTarget(type: keyof typeof TARGET, id: string, q: Queryable = db) {
  const t = TARGET[type];
  return one(
    `SELECT t.id, t.author_id, t.status, ${t.text} AS text, ${t.anon} AS is_anonymous, ${t.parent} AS parent_id, t.created_at,
            au.display_name AS author_name, au.account_status AS author_status
     FROM ${t.table} t JOIN users au ON au.id=t.author_id WHERE t.id=$1`, [id], q);
}

/** Public-safe view of a target: author omitted when anonymous. */
function targetView(type: string, t: any) {
  if (!t) return null;
  return {
    id: t.id, type, text: t.text, status: t.status, isAnonymous: t.is_anonymous, parentId: t.parent_id, createdAt: t.created_at,
    author: t.is_anonymous ? null : { id: t.author_id, displayName: t.author_name, accountStatus: t.author_status },
  };
}

adminRouter.get("/reports", async (req, res) => {
  const status = ["pending", "dismissed", "action_taken"].includes(String(req.query.status)) ? req.query.status : "pending";
  const rows = await many(
    `SELECT r.*, rp.display_name AS reporter_name, rv.display_name AS reviewer_name,
            (SELECT count(*)::int FROM reports r2 WHERE r2.target_type=r.target_type AND r2.target_id=r.target_id) AS report_count
     FROM reports r JOIN users rp ON rp.id=r.reporter_id LEFT JOIN users rv ON rv.id=r.reviewed_by
     WHERE r.status=$1 ORDER BY r.created_at ${status === "pending" ? "ASC" : "DESC"} LIMIT 200`, [status]);
  const out = [];
  for (const r of rows) out.push({ ...r, target: targetView(r.target_type, await loadTarget(r.target_type, r.target_id)) });
  res.json(out);
});

adminRouter.post("/reports/:id/resolve", async (req, res) => {
  const b = parse(resolveReportSchema, req.body);
  const result = await tx(async (q) => {
    const r = await one(`SELECT * FROM reports WHERE id=$1 AND status='pending' FOR UPDATE`, [req.params.id], q);
    if (!r) throw notFound("This report was already handled");
    const t = await loadTarget(r.target_type, r.target_id, q);
    if (!t) throw notFound("Reported content no longer exists");
    const newStatus = b.action === "dismiss" ? "dismissed" : "action_taken";
    // Resolve every pending report on the same target together.
    await q.query(`UPDATE reports SET status=$3, reviewed_by=$4, reviewed_at=now() WHERE target_type=$1 AND target_id=$2 AND status='pending'`,
      [r.target_type, r.target_id, newStatus, req.user!.id]);
    if (b.action === "remove_content") {
      await q.query(`UPDATE ${TARGET[r.target_type as keyof typeof TARGET].table} SET status='removed' WHERE id=$1`, [t.id]);
    }
    let until: Date | null = null;
    if (b.action === "suspend_user") {
      const role = await one(`SELECT ro.name FROM users u JOIN roles ro ON ro.id=u.role_id WHERE u.id=$1`, [t.author_id], q);
      if (role?.name === "admin") throw forbidden("Administrators can't be suspended from the moderation queue");
      until = b.suspendDays ? new Date(Date.now() + b.suspendDays * 86400_000) : null;
      await q.query(`UPDATE users SET account_status='suspended', suspended_until=$2, updated_at=now() WHERE id=$1`, [t.author_id, until]);
      await q.query(`UPDATE refresh_tokens SET revoked_at=now() WHERE user_id=$1 AND revoked_at IS NULL`, [t.author_id]);
    }
    // Log the subject by internal id only; metadata never exposes anonymous identities to the UI.
    await log(q, req.user!.id, b.action, r.target_type, r.target_id, b.reason, { reportId: r.id, subjectUserId: t.author_id, suspendedUntil: until, permanent: b.action === "suspend_user" && !until });
    return { r, t, until };
  });
  const { t, until } = result;
  const notices: Record<string, { title: string; body: string } | null> = {
    dismiss: null,
    remove_content: { title: "Your content was removed", body: `A moderator removed your content: ${b.reason}` },
    warn_user: { title: "Community guidelines warning", body: b.reason },
    suspend_user: { title: "Your account was suspended", body: `${until ? `Until ${until.toLocaleDateString("en-PH")}` : "Permanently"}: ${b.reason}` },
  };
  const n = notices[b.action];
  if (n) notify([t.author_id], { type: "moderation", ...n });
  res.json({ ok: true });
});

/** Audited identity reveal for anonymous content. Only path in the system that maps an anonymous item to a person. */
adminRouter.post("/reports/:id/reveal-author", async (req, res) => {
  const { reason } = parse(revealAuthorSchema, req.body);
  const out = await tx(async (q) => {
    const r = await one(`SELECT * FROM reports WHERE id=$1`, [req.params.id], q);
    if (!r) throw notFound();
    const t = await loadTarget(r.target_type, r.target_id, q);
    if (!t) throw notFound("Reported content no longer exists");
    if (!t.is_anonymous) throw badRequest("This content isn't anonymous; the author is already shown");
    const u = await one(`SELECT u.id, u.email, u.display_name, u.college, u.student_id_number, u.account_status, ro.name AS role
      FROM users u JOIN roles ro ON ro.id=u.role_id WHERE u.id=$1`, [t.author_id], q);
    await log(q, req.user!.id, "reveal_author", r.target_type, r.target_id, reason, { reportId: r.id });
    return u;
  });
  res.json(out);
});

adminRouter.get("/moderation-logs", async (req, res) => {
  const rows = await many(
    `SELECT l.id, l.action_type, l.target_type, l.target_id, l.reason, l.metadata, l.created_at, m.display_name AS moderator_name, m.email AS moderator_email
     FROM moderation_logs l JOIN users m ON m.id=l.moderator_id
     WHERE ($1::text IS NULL OR l.action_type=$1) ORDER BY l.created_at DESC LIMIT 300`,
    [typeof req.query.action === "string" && req.query.action ? req.query.action : null]);
  // subjectUserId stays server-side: it would de-anonymise without an audited reveal.
  res.json(rows.map((r) => ({ ...r, metadata: { ...r.metadata, subjectUserId: undefined } })));
});

// ---------------- Users ----------------
adminRouter.get("/users", async (req, res) => {
  const q = typeof req.query.q === "string" && req.query.q.trim() ? `%${req.query.q.trim()}%` : null;
  const rows = await many(
    `SELECT u.id, u.email, u.display_name, ro.name AS role, u.college, u.verification_status, u.account_status, u.suspended_until, u.created_at, u.email_verified_at
     FROM users u JOIN roles ro ON ro.id=u.role_id
     WHERE ($1::text IS NULL OR u.email ILIKE $1 OR u.display_name ILIKE $1)
       AND ($2::text IS NULL OR u.account_status=$2) AND ($3::text IS NULL OR u.verification_status=$3)
     ORDER BY u.created_at DESC LIMIT 200`,
    [q, req.query.status || null, req.query.verification || null]);
  res.json(rows);
});

adminRouter.post("/users/:id/suspend", async (req, res) => {
  const b = parse(suspendUserSchema, req.body);
  const u = await one(`SELECT u.id, ro.name AS role FROM users u JOIN roles ro ON ro.id=u.role_id WHERE u.id=$1`, [req.params.id]);
  if (!u) throw notFound();
  if (u.role === "admin") throw forbidden("Administrators can't be suspended here");
  const until = b.days ? new Date(Date.now() + b.days * 86400_000) : null;
  await tx(async (q) => {
    await q.query(`UPDATE users SET account_status='suspended', suspended_until=$2, updated_at=now() WHERE id=$1`, [u.id, until]);
    await q.query(`UPDATE refresh_tokens SET revoked_at=now() WHERE user_id=$1 AND revoked_at IS NULL`, [u.id]);
    await log(q, req.user!.id, "suspend_user", "user", u.id, b.reason, { suspendedUntil: until, permanent: !until });
  });
  notify([u.id], { type: "moderation", title: "Your account was suspended", body: `${until ? `Until ${until.toLocaleDateString("en-PH")}` : "Permanently"}: ${b.reason}` });
  res.json({ ok: true });
});

adminRouter.post("/users/:id/reactivate", async (req, res) => {
  const u = await one(`UPDATE users SET account_status='active', suspended_until=NULL, updated_at=now() WHERE id=$1 RETURNING id`, [req.params.id]);
  if (!u) throw notFound();
  await log(db, req.user!.id, "reactivate_user", "user", u.id, typeof req.body?.reason === "string" ? req.body.reason : null);
  notify([u.id], { type: "moderation", title: "Your account was reactivated", body: "Welcome back. Please keep to the community guidelines." });
  res.json({ ok: true });
});

// ---------------- Debates ----------------
adminRouter.get("/debates", async (_req, res) => {
  const rows = await many(`SELECT d.*, d.creator_id AS author_id, au.display_name AS author_name, ar.name AS author_role, au.avatar_media_id AS author_avatar,
      au.verification_status AS author_verified, (SELECT count(*) FROM debate_replies r WHERE r.debate_id=d.id) AS reply_count
    FROM debates d JOIN users au ON au.id=d.creator_id JOIN roles ar ON ar.id=au.role_id ORDER BY d.created_at DESC LIMIT 300`);
  res.json(rows.map(toDebate));
});
adminRouter.post("/debates/:id/status", async (req, res) => {
  const { status, reason } = parse(z.object({ status: z.enum(["open", "closed", "removed"]), reason: z.string().max(500).optional().nullable() }), req.body);
  const d = await one(`UPDATE debates SET status=$2, updated_at=now() WHERE id=$1 RETURNING id`, [req.params.id, status]);
  if (!d) throw notFound();
  await log(db, req.user!.id, `debate_${status}`, "debate", d.id, reason ?? null);
  res.json({ ok: true });
});

// ---------------- Campus & info & orgs (CRUD) ----------------
adminRouter.post("/campus/locations", async (req, res) => {
  const b = parse(campusLocationSchema, req.body);
  await assertOwnPublicMedia(b.photoMediaId, req.user!.id, true);
  const r = await one(
    `INSERT INTO campus_locations (name, code, category, description, offices, operating_hours, latitude, longitude, svg_x, svg_y, photo_media_id)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING *`,
    [b.name, b.code, b.category, b.description, b.offices ?? null, b.operatingHours ?? null, b.latitude, b.longitude, b.svgX, b.svgY, b.photoMediaId ?? null]);
  res.status(201).json(toLocation(r));
});
adminRouter.put("/campus/locations/:id", async (req, res) => {
  const b = parse(campusLocationSchema, req.body);
  await assertOwnPublicMedia(b.photoMediaId, req.user!.id, true);
  const r = await one(
    `UPDATE campus_locations SET name=$2, code=$3, category=$4, description=$5, offices=$6, operating_hours=$7, latitude=$8, longitude=$9, svg_x=$10, svg_y=$11,
       photo_media_id=$12, updated_at=now() WHERE id=$1 RETURNING *`,
    [req.params.id, b.name, b.code, b.category, b.description, b.offices ?? null, b.operatingHours ?? null, b.latitude, b.longitude, b.svgX, b.svgY, b.photoMediaId ?? null]);
  if (!r) throw notFound();
  res.json(toLocation(r));
});
adminRouter.delete("/campus/locations/:id", async (req, res) => {
  await db.query(`DELETE FROM campus_locations WHERE id=$1`, [req.params.id]);
  res.status(204).end();
});

adminRouter.post("/campus/info", async (req, res) => {
  const b = parse(universityInfoSchema, req.body);
  const r = await one(`INSERT INTO university_information (slug, title, section, content, sort_order) VALUES ($1,$2,$3,$4,$5) RETURNING *`, [b.slug, b.title, b.section, b.content, b.sortOrder]);
  res.status(201).json(toInfo(r));
});
adminRouter.put("/campus/info/:id", async (req, res) => {
  const b = parse(universityInfoSchema, req.body);
  const r = await one(`UPDATE university_information SET slug=$2, title=$3, section=$4, content=$5, sort_order=$6, updated_at=now() WHERE id=$1 RETURNING *`,
    [req.params.id, b.slug, b.title, b.section, b.content, b.sortOrder]);
  if (!r) throw notFound();
  res.json(toInfo(r));
});
adminRouter.delete("/campus/info/:id", async (req, res) => {
  await db.query(`DELETE FROM university_information WHERE id=$1`, [req.params.id]);
  res.status(204).end();
});

adminRouter.get("/organizations", async (_req, res) => {
  const rows = await many(`SELECT o.*, (SELECT count(*) FROM organization_members m WHERE m.organization_id=o.id AND m.approved_at IS NOT NULL) AS member_count FROM organizations o ORDER BY o.name`);
  res.json(rows.map(toOrg));
});
adminRouter.post("/organizations", async (req, res) => {
  const b = parse(organizationSchema, req.body);
  const r = await one(`INSERT INTO organizations (name, acronym, description, logo_media_id, status) VALUES ($1,$2,$3,$4,$5) RETURNING *`, [b.name, b.acronym ?? null, b.description, b.logoMediaId ?? null, b.status]);
  res.status(201).json(toOrg(r));
});
adminRouter.put("/organizations/:id", async (req, res) => {
  const b = parse(organizationSchema, req.body);
  const r = await one(`UPDATE organizations SET name=$2, acronym=$3, description=$4, logo_media_id=$5, status=$6, updated_at=now() WHERE id=$1 RETURNING *`,
    [req.params.id, b.name, b.acronym ?? null, b.description, b.logoMediaId ?? null, b.status]);
  if (!r) throw notFound();
  res.json(toOrg(r));
});
adminRouter.get("/organizations/:id/members", async (req, res) => {
  res.json(await many(`SELECT m.id, m.position, m.is_rep, m.approved_at, u.id AS user_id, u.display_name, u.email FROM organization_members m JOIN users u ON u.id=m.user_id WHERE m.organization_id=$1 ORDER BY m.is_rep DESC, u.display_name`, [req.params.id]));
});

