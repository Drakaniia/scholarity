import crypto from "node:crypto";
import { Router } from "express";
import rateLimit from "express-rate-limit";
import {
  registerSchema, loginSchema, refreshSchema, verifyEmailSchema, forgotPasswordSchema, resetPasswordSchema,
  changePasswordSchema, profileUpdateSchema, type AuthResponse,
} from "@scholarity/shared";
import { db, one, many, tx } from "../lib/db.js";
import { parse, badRequest, unauthorized, conflict, HttpError } from "../lib/http.js";
import { hashPassword, checkPassword, signAccess, issueRefresh, sha256, randomToken, requireAuth, isInstitutional } from "../lib/auth.js";
import { sendMail } from "../lib/mailer.js";
import { toMe } from "../lib/serialize.js";
import { assertOwnPublicMedia } from "../lib/media.js";
import { config } from "../lib/config.js";

export const authRouter = Router();
let DUMMY_HASH: string | undefined;

const authLimiter = rateLimit({ windowMs: 15 * 60_000, limit: config.isTest ? 1000 : 30, standardHeaders: "draft-7", legacyHeaders: false });

export async function getMe(userId: string) {
  const u = await one(`SELECT u.*, r.name AS role FROM users u JOIN roles r ON r.id=u.role_id WHERE u.id=$1`, [userId]);
  const orgs = await many(
    `SELECT o.id, o.name, o.acronym, m.is_rep, m.position FROM organization_members m JOIN organizations o ON o.id=m.organization_id
     WHERE m.user_id=$1 AND m.approved_at IS NOT NULL ORDER BY o.name`, [userId]);
  return toMe(u, orgs);
}

async function sendEmailOtp(userId: string, email: string) {
  const code = String(crypto.randomInt(0, 1_000_000)).padStart(6, "0");
  await db.query(`UPDATE auth_tokens SET used_at=now() WHERE user_id=$1 AND purpose='email_verify' AND used_at IS NULL`, [userId]);
  await db.query(
    `INSERT INTO auth_tokens (user_id, purpose, token_hash, expires_at) VALUES ($1,'email_verify',$2, now() + interval '15 minutes')`,
    [userId, sha256(code)],
  );
  await sendMail({ to: email, subject: "Your Scholarity verification code", text: `Your code is ${code}. It expires in 15 minutes.\n\nIf you didn't create a Scholarity account, ignore this email.` });
}

async function session(userId: string, deviceInfo: string | null): Promise<AuthResponse> {
  return { accessToken: signAccess(userId), refreshToken: await issueRefresh(userId, deviceInfo), user: await getMe(userId) };
}

authRouter.post("/register", authLimiter, async (req, res) => {
  const b = parse(registerSchema, req.body);
  if (await one(`SELECT 1 FROM users WHERE email=$1`, [b.email])) throw conflict("An account with this email already exists");
  const role = await one(`SELECT id FROM roles WHERE name=$1`, [b.role]);
  const u = await one(
    `INSERT INTO users (email, password_hash, role_id, display_name, college, student_id_number, graduation_year, privacy_consent_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7, now()) RETURNING id`,
    [b.email, await hashPassword(b.password), role.id, b.displayName, b.college ?? null, b.studentIdNumber ?? null, b.role === "alumni" ? b.graduationYear ?? null : null],
  );
  // Students on the institutional domain verify by email OTP; everyone else via document review.
  if (b.role === "student" && isInstitutional(b.email)) await sendEmailOtp(u.id, b.email);
  res.status(201).json(await session(u.id, req.get("user-agent") ?? null));
});

authRouter.post("/login", authLimiter, async (req, res) => {
  const b = parse(loginSchema, req.body);
  const u = await one(`SELECT id, password_hash FROM users WHERE email=$1`, [b.email]);
  // Compare against a dummy hash when missing so timing doesn't reveal which emails exist.
  const ok = await checkPassword(b.password, u?.password_hash ?? (DUMMY_HASH ??= await hashPassword("timing-equaliser")));
  if (!u || !ok) throw new HttpError(401, "invalid_credentials", "Email or password is incorrect");
  res.json(await session(u.id, b.deviceInfo ?? req.get("user-agent") ?? null));
});

authRouter.post("/refresh", authLimiter, async (req, res) => {
  const { refreshToken } = parse(refreshSchema, req.body);
  const result = await tx(async (q) => {
    const t = await one(`SELECT * FROM refresh_tokens WHERE token_hash=$1 FOR UPDATE`, [sha256(refreshToken)], q);
    if (!t) return null;
    if (t.revoked_at) {
      // Reuse of a rotated token: assume theft, revoke the whole family.
      await q.query(`UPDATE refresh_tokens SET revoked_at=now() WHERE family_id=$1 AND revoked_at IS NULL`, [t.family_id]);
      return null;
    }
    if (new Date(t.expires_at) <= new Date()) return null;
    await q.query(`UPDATE refresh_tokens SET revoked_at=now() WHERE id=$1`, [t.id]);
    return { userId: t.user_id, token: await issueRefresh(t.user_id, t.device_info, t.family_id, q) };
  });
  if (!result) throw unauthorized("Session expired. Sign in again.");
  res.json({ accessToken: signAccess(result.userId), refreshToken: result.token, user: await getMe(result.userId) });
});

authRouter.post("/logout", async (req, res) => {
  const token = typeof req.body?.refreshToken === "string" ? req.body.refreshToken : null;
  if (token) {
    const t = await one(`UPDATE refresh_tokens SET revoked_at=now() WHERE token_hash=$1 AND revoked_at IS NULL RETURNING user_id`, [sha256(token)]);
    // Logout cleanup: stop pushing to this device.
    if (t && typeof req.body?.fcmToken === "string") await db.query(`DELETE FROM fcm_tokens WHERE token=$1 AND user_id=$2`, [req.body.fcmToken, t.user_id]);
  }
  res.status(204).end();
});

authRouter.get("/me", requireAuth({ allowSuspended: true }), async (req, res) => {
  res.json(await getMe(req.user!.id));
});

authRouter.patch("/me", requireAuth(), async (req, res) => {
  const b = parse(profileUpdateSchema, req.body);
  await assertOwnPublicMedia(b.avatarMediaId, req.user!.id);
  const sets: string[] = [];
  const vals: unknown[] = [];
  const map: Record<string, string> = { displayName: "display_name", bio: "bio", college: "college", graduationYear: "graduation_year", avatarMediaId: "avatar_media_id" };
  for (const [k, col] of Object.entries(map)) {
    if (k in b) {
      vals.push((b as any)[k] ?? null);
      sets.push(`${col}=$${vals.length}`);
    }
  }
  if (sets.length) {
    vals.push(req.user!.id);
    await db.query(`UPDATE users SET ${sets.join(", ")}, updated_at=now() WHERE id=$${vals.length}`, vals);
  }
  res.json(await getMe(req.user!.id));
});

authRouter.post("/verify-email", authLimiter, requireAuth(), async (req, res) => {
  const { code } = parse(verifyEmailSchema, req.body);
  const t = await one(
    `SELECT id, token_hash, attempts FROM auth_tokens WHERE user_id=$1 AND purpose='email_verify' AND used_at IS NULL AND expires_at > now()
     ORDER BY created_at DESC LIMIT 1`, [req.user!.id]);
  if (!t) throw badRequest("Code expired. Request a new one.");
  if (t.attempts >= 5) throw badRequest("Too many attempts. Request a new code.");
  if (t.token_hash !== sha256(code)) {
    await db.query(`UPDATE auth_tokens SET attempts=attempts+1 WHERE id=$1`, [t.id]);
    throw badRequest("That code is incorrect", { code: "That code is incorrect" });
  }
  await db.query(`UPDATE auth_tokens SET used_at=now() WHERE id=$1`, [t.id]);
  const u = await one(`SELECT email, r.name AS role FROM users JOIN roles r ON r.id=users.role_id WHERE users.id=$1`, [req.user!.id]);
  const autoVerify = u.role === "student" && isInstitutional(u.email);
  await db.query(
    `UPDATE users SET email_verified_at=now(), verification_status = CASE WHEN $2 THEN 'verified' ELSE verification_status END, updated_at=now() WHERE id=$1`,
    [req.user!.id, autoVerify],
  );
  res.json(await getMe(req.user!.id));
});

authRouter.post("/resend-verification", authLimiter, requireAuth(), async (req, res) => {
  const u = await one(`SELECT email, email_verified_at FROM users WHERE id=$1`, [req.user!.id]);
  if (u.email_verified_at) throw badRequest("Email already verified");
  await sendEmailOtp(req.user!.id, u.email);
  res.status(204).end();
});

authRouter.post("/forgot-password", authLimiter, async (req, res) => {
  const { email } = parse(forgotPasswordSchema, req.body);
  const u = await one(`SELECT id FROM users WHERE email=$1`, [email]);
  if (u) {
    const token = randomToken();
    await db.query(`UPDATE auth_tokens SET used_at=now() WHERE user_id=$1 AND purpose='password_reset' AND used_at IS NULL`, [u.id]);
    await db.query(`INSERT INTO auth_tokens (user_id, purpose, token_hash, expires_at) VALUES ($1,'password_reset',$2, now() + interval '30 minutes')`, [u.id, sha256(token)]);
    await sendMail({ to: email, subject: "Reset your Scholarity password", text: `Open the Scholarity app and enter this reset token:\n\n${token}\n\nIt expires in 30 minutes and works once.` });
  }
  // Same response either way: don't reveal which emails are registered.
  res.status(202).json({ ok: true });
});

authRouter.post("/reset-password", authLimiter, async (req, res) => {
  const b = parse(resetPasswordSchema, req.body);
  const t = await one(`SELECT id, user_id FROM auth_tokens WHERE token_hash=$1 AND purpose='password_reset' AND used_at IS NULL AND expires_at > now()`, [sha256(b.token)]);
  if (!t) throw badRequest("This reset token is invalid or expired");
  await tx(async (q) => {
    await q.query(`UPDATE auth_tokens SET used_at=now() WHERE id=$1`, [t.id]);
    await q.query(`UPDATE users SET password_hash=$2, updated_at=now() WHERE id=$1`, [t.user_id, await hashPassword(b.password)]);
    await q.query(`UPDATE refresh_tokens SET revoked_at=now() WHERE user_id=$1 AND revoked_at IS NULL`, [t.user_id]);
  });
  res.json({ ok: true });
});

authRouter.post("/change-password", authLimiter, requireAuth(), async (req, res) => {
  const b = parse(changePasswordSchema, req.body);
  const u = await one(`SELECT password_hash FROM users WHERE id=$1`, [req.user!.id]);
  if (!(await checkPassword(b.currentPassword, u.password_hash))) throw badRequest("Current password is incorrect", { currentPassword: "Current password is incorrect" });
  await db.query(`UPDATE users SET password_hash=$2, updated_at=now() WHERE id=$1`, [req.user!.id, await hashPassword(b.newPassword)]);
  res.json({ ok: true });
});
