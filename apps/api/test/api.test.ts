process.env.NODE_ENV = "test";
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";

const { createApp } = await import("../src/app.js");
const { migrate, closeDb, db, one } = await import("../src/lib/db.js");
const { outbox } = await import("../src/lib/mailer.js");
const { hashPassword } = await import("../src/lib/auth.js");

let server: Server;
let base = "";

async function call(method: string, path: string, body?: unknown, token?: string) {
  const res = await fetch(base + path, {
    method,
    headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null, raw: text };
}

async function registerVerified(email: string, name: string) {
  const r = await call("POST", "/api/auth/register", { email, password: "Password123!", displayName: name, role: "student", consent: true });
  assert.equal(r.status, 201, r.raw);
  assert.equal(outbox.some((m) => m.to === email), false, "signup must not send an OTP");
  // These fixtures explicitly exercise optional moderation privileges, not onboarding.
  await call("POST", "/api/auth/resend-verification", {}, r.body.accessToken);
  const code = outbox.filter((m) => m.to === email).at(-1)!.text.match(/\b(\d{6})\b/)![1];
  const v = await call("POST", "/api/auth/verify-email", { code }, r.body.accessToken);
  assert.equal(v.status, 200, v.raw);
  assert.equal(v.body.verificationStatus, "verified");
  return { token: r.body.accessToken as string, refresh: r.body.refreshToken as string, id: r.body.user.id as string };
}

let admin: string;

before(async () => {
  await migrate();
  await db.query(
    `INSERT INTO users (email, password_hash, role_id, display_name, verification_status) VALUES ('admin@cmu.edu.ph',$1,(SELECT id FROM roles WHERE name='admin'),'Admin','verified')`,
    [await hashPassword("AdminPass123!")]);
  server = createApp().listen(0);
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  admin = (await call("POST", "/api/auth/login", { email: "admin@cmu.edu.ph", password: "AdminPass123!" })).body.accessToken;
});

after(async () => {
  server.close();
  await closeDb();
});

test("signup needs no OTP; optional institutional verification and moderation remain separate", async () => {
  await registerVerified("auto@cmu.edu.ph", "Auto Student");
  const alum = await call("POST", "/api/auth/register", { email: "alum@gmail.com", password: "Password123!", displayName: "Alum", role: "alumni", graduationYear: 2015, consent: true });
  assert.equal(alum.body.user.verificationStatus, "pending");
  const post = await call("POST", "/api/posts", { body: "hi", category: "general" }, alum.body.accessToken);
  assert.equal(post.status, 403);
  assert.equal(post.body.error.code, "not_verified");
});

test("anonymous posts never expose author identity, and reveal is audited", async () => {
  const author = await registerVerified("anon.author@cmu.edu.ph", "Secret Person");
  const reader = await registerVerified("reader@cmu.edu.ph", "Reader");

  const created = await call("POST", "/api/posts", { body: "Anonymous concern", category: "concerns", isAnonymous: true }, author.token);
  assert.equal(created.status, 201, created.raw);
  const postId = created.body.id;
  await call("POST", `/api/posts/${postId}/comments`, { body: "anon reply", isAnonymous: true }, author.token);

  for (const path of [`/api/posts/${postId}`, `/api/posts`, `/api/posts/${postId}/comments`, `/api/dashboard`]) {
    const r = await call("GET", path, undefined, reader.token);
    assert.equal(r.status, 200, r.raw);
    assert.ok(!r.raw.includes(author.id), `${path} leaked author id`);
    assert.ok(!r.raw.includes("Secret Person"), `${path} leaked display name`);
    assert.ok(!r.raw.includes("anon.author@"), `${path} leaked email`);
  }
  const single = await call("GET", `/api/posts/${postId}`, undefined, reader.token);
  assert.deepEqual(single.body.author, { id: null, displayName: "Anonymous CMUan", badge: "Verified", avatarUrl: null });

  // Report, check admin queue doesn't show author, then audited reveal.
  const rep = await call("POST", "/api/reports", { targetType: "post", targetId: postId, reason: "harassment" }, reader.token);
  assert.equal(rep.status, 201, rep.raw);
  const queue = await call("GET", "/api/admin/reports", undefined, admin);
  assert.ok(!queue.raw.includes(author.id), "admin queue leaked author before reveal");

  const noReason = await call("POST", `/api/admin/reports/${rep.body.id}/reveal-author`, { reason: "x" }, admin);
  assert.equal(noReason.status, 400);
  const reveal = await call("POST", `/api/admin/reports/${rep.body.id}/reveal-author`, { reason: "Credible threat reported by multiple users" }, admin);
  assert.equal(reveal.status, 200, reveal.raw);
  assert.equal(reveal.body.id, author.id);
  const logRow = await one(`SELECT * FROM moderation_logs WHERE action_type='reveal_author' AND target_id=$1`, [postId]);
  assert.ok(logRow, "reveal not logged");
  assert.ok(logRow.moderator_id);

  // Non-admins cannot reveal.
  const forbidden = await call("POST", `/api/admin/reports/${rep.body.id}/reveal-author`, { reason: "Credible threat reported" }, reader.token);
  assert.equal(forbidden.status, 403);

  // Logs endpoint must not surface subjectUserId.
  await call("POST", `/api/admin/reports/${rep.body.id}/resolve`, { action: "warn_user", reason: "Keep it civil" }, admin);
  const logs = await call("GET", "/api/admin/moderation-logs", undefined, admin);
  assert.ok(!logs.raw.includes(author.id), "moderation log list leaked subject id");
});

test("refresh tokens rotate and reuse revokes the family", async () => {
  const u = await registerVerified("rotate@cmu.edu.ph", "Rotate");
  const r1 = await call("POST", "/api/auth/refresh", { refreshToken: u.refresh });
  assert.equal(r1.status, 200);
  const reuse = await call("POST", "/api/auth/refresh", { refreshToken: u.refresh });
  assert.equal(reuse.status, 401);
  const after = await call("POST", "/api/auth/refresh", { refreshToken: r1.body.refreshToken });
  assert.equal(after.status, 401, "family should be revoked after reuse");
});

test("studebate requires stance and counts constructive upvotes once", async () => {
  const a = await registerVerified("deb.a@cmu.edu.ph", "Deb A");
  const b = await registerVerified("deb.b@cmu.edu.ph", "Deb B");
  const d = await call("POST", "/api/debates", { topic: "Should the library open on Sundays?", description: "Exam season demand is high.", category: "campus_policy" }, a.token);
  assert.equal(d.status, 201, d.raw);
  const bad = await call("POST", `/api/debates/${d.body.id}/replies`, { body: "No stance" }, b.token);
  assert.equal(bad.status, 400);
  const reply = await call("POST", `/api/debates/${d.body.id}/replies`, { stance: "pro", body: "Yes, finals week." }, b.token);
  assert.equal(reply.status, 201);
  const self = await call("POST", `/api/debate-replies/${reply.body.id}/upvote`, {}, b.token);
  assert.equal(self.status, 400);
  const up = await call("POST", `/api/debate-replies/${reply.body.id}/upvote`, {}, a.token);
  assert.deepEqual(up.body, { upvoted: true, upvoteCount: 1 });
  const undo = await call("POST", `/api/debate-replies/${reply.body.id}/upvote`, {}, a.token);
  assert.deepEqual(undo.body, { upvoted: false, upvoteCount: 0 });
  const got = await call("GET", `/api/debates/${d.body.id}`);
  assert.equal(got.body.counts.pro, 1);
});

test("suspension blocks the API immediately", async () => {
  const u = await registerVerified("bad@cmu.edu.ph", "Bad Actor");
  const s = await call("POST", `/api/admin/users/${u.id}/suspend`, { reason: "Spam", days: 3 }, admin);
  assert.equal(s.status, 200, s.raw);
  const blocked = await call("GET", "/api/posts", undefined, u.token);
  assert.equal(blocked.body.error.code, "suspended");
  const me = await call("GET", "/api/auth/me", undefined, u.token);
  assert.equal(me.body.accountStatus, "suspended");
});

test("students cannot reach admin endpoints", async () => {
  const u = await registerVerified("nosy@cmu.edu.ph", "Nosy");
  for (const p of ["/api/admin/stats", "/api/admin/users", "/api/admin/verification-requests"]) {
    assert.equal((await call("GET", p, undefined, u.token)).status, 403);
  }
});
