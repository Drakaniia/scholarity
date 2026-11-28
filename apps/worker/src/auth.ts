import { Hono, type MiddlewareHandler } from "hono";
import { z } from "zod";
import { sign, verify } from "hono/jwt";
import { changePasswordSchema, loginSchema, profileUpdateSchema, refreshSchema, type Role } from "@scholarity/shared";
import { batch, one, many, NOW } from "./db.js";
import { bindings, type AppEnv, type AuthUser } from "./env.js";
import { badRequest, forbidden, HttpError, jsonBody, parse, unauthorized } from "./http.js";
import { checkPassword, dummyHash, hashPassword, randomToken, sha256 } from "./password.js";
import { rateLimit } from "./rate-limit.js";
import { assertOwnPublicMedia } from "./media.js";
import { toMe } from "./routes/serialize.js";

const accessTtl = 15 * 60;
const future = () => new Date(Date.now() + 30 * 86400_000).toISOString();
const secret = () => bindings().JWT_SECRET!;

const authLimit = rateLimit("auth", 60, 15 * 60_000);
const signupLimit = rateLimit("signup", 10, 15 * 60_000);
const newPassword = z.string().min(12, "Use at least 12 characters").max(128);
const signupSchema = z.object({
  email: z.string().trim().toLowerCase().max(254).email(),
  password: newPassword,
  displayName: z.string().trim().min(2).max(60),
  role: z.literal("student").optional(),
  consent: z.literal(true, { message: "Accept the demo privacy notice to continue" }),
});
const changeSchema = changePasswordSchema.extend({ currentPassword: z.string().min(1).max(128), newPassword });
export const authRouter = new Hono<AppEnv>();

async function getMe(id: string) {
  const [user, orgs] = await Promise.all([
    one(`SELECT u.*,r.name AS role FROM users u JOIN roles r ON r.id=u.role_id WHERE u.id=?`, [id]),
    many(`SELECT o.id,o.name,o.acronym,m.is_rep,m.position FROM organization_members m JOIN organizations o ON o.id=m.organization_id
          WHERE m.user_id=? AND m.approved_at IS NOT NULL ORDER BY o.name`, [id]),
  ]);
  return toMe(user, orgs);
}
async function access(id: string, sv: number) {
  return sign({ sub: id, sv, typ: "access", exp: Math.floor(Date.now()/1000) + accessTtl }, secret(), "HS256");
}
async function authenticate(header?: string): Promise<AuthUser | undefined> {
  if (!header?.startsWith("Bearer ") || header.length > 2048) return;
  let token;
  try { token = await verify(header.slice(7), secret(), "HS256"); } catch { return; }
  if (typeof token.sub !== "string" || token.typ !== "access" || typeof token.exp !== "number" || !Number.isInteger(token.sv)) return;
  const u = await one(`SELECT u.id,r.name AS role,u.verification_status,u.account_status,u.suspended_until,u.display_name
     FROM users u JOIN roles r ON r.id=u.role_id WHERE u.id=? AND u.session_version=?`, [token.sub, token.sv]);
  if (!u) return;
  let status = u.account_status;
  if (status === "suspended" && u.suspended_until && Date.parse(u.suspended_until) <= Date.now()) status = "active";
  return { id: u.id, role: u.role, verificationStatus: u.verification_status, accountStatus: status, displayName: u.display_name };
}
export const optionalAuth: MiddlewareHandler<AppEnv> = async (c, next) => {
  const user = await authenticate(c.req.header("Authorization"));
  if (user) c.set("user", user);
  await next();
};
export function requireAuth(opts: {allowSuspended?: boolean} = {}): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    const u = await authenticate(c.req.header("Authorization"));
    if (!u) throw unauthorized();
    if (u.accountStatus === "suspended" && !opts.allowSuspended) throw new HttpError(403, "suspended", "Your account is suspended");
    c.set("user", u);
    await next();
  };
}
export const requireVerified: MiddlewareHandler<AppEnv> = async (c, next) => {
  if (c.get("user")?.verificationStatus !== "verified") throw new HttpError(403, "not_verified", "Verify your account to do this");
  await next();
};
export function requireRole(...roles: Role[]): MiddlewareHandler<AppEnv> {
  return async (c, next) => { if (!roles.includes(c.get("user")?.role)) throw forbidden(); await next(); };
}
function unavailableEmailFlow() { return new HttpError(403, "email_flow_disabled", "Email verification is not required. For a password reset, contact the administrator."); }
for (const path of ["/verify-email", "/resend-verification", "/reset-password"]) authRouter.post(path, () => { throw unavailableEmailFlow(); });
authRouter.post("/register", async (c, next) => {
  if (c.env.DEMO_OPEN_SIGNUP !== "true") throw new HttpError(403, "signup_disabled", "New accounts are not available right now.");
  await next();
}, signupLimit, async c => {
  const input = await jsonBody(c);

  const b = parse(signupSchema, input);
  if (b.email.endsWith("@scholarity.invalid")) throw badRequest("Use your own email address; that domain is reserved for system accounts.");
  const hash = await hashPassword(b.password);
  const id = crypto.randomUUID();
  const token = randomToken();
  const [created] = await batch([
    { sql: `INSERT INTO users(id,email,password_hash,role_id,display_name)
      VALUES(?1,?2,?3,(SELECT id FROM roles WHERE name='student'),?4) ON CONFLICT(email) DO NOTHING RETURNING id`, params: [id,b.email,hash,b.displayName] },
    { sql: `INSERT INTO refresh_tokens(user_id,token_hash,family_id,device_info,expires_at)
      SELECT id,?2,?3,?4,?5 FROM users WHERE id=?1`, params: [id,await sha256(token),crypto.randomUUID(),c.req.header("User-Agent")?.slice(0,250) ?? null,future()] },
  ]);
  if (!created.results.length) throw new HttpError(409, "signup_conflict", "Could not create an account with that email. Try signing in or use a different email.");
  return c.json({ accessToken: await access(id,0), refreshToken: token, user: await getMe(id) },201);
});
authRouter.post("/forgot-password", c => c.json({ ok: true, emailSent: false }, 202));

authRouter.post("/login", authLimit, async c => {
  const b = parse(loginSchema, await jsonBody(c));
  const u = await one(`SELECT id,password_hash,session_version FROM users WHERE email=?`, [b.email]);
  const ok = await checkPassword(b.password, u?.password_hash ?? dummyHash);
  if (!u || !ok) throw new HttpError(401, "invalid_credentials", "Email or password is incorrect");
  const refreshToken = randomToken();
  const created = await one(`INSERT INTO refresh_tokens(user_id,token_hash,family_id,device_info,expires_at)
    SELECT id,?2,?3,?4,?5 FROM users WHERE id=?1 AND session_version=?6 RETURNING id`,
    [u.id, await sha256(refreshToken), crypto.randomUUID(), (b.deviceInfo ?? c.req.header("User-Agent"))?.slice(0, 250) ?? null, future(), u.session_version]);
  if (!created) throw unauthorized();
  return c.json({ accessToken: await access(u.id, u.session_version), refreshToken, user: await getMe(u.id) });
});

authRouter.post("/refresh", authLimit, async c => {
  const { refreshToken } = parse(refreshSchema, await jsonBody(c));
  const hash = await sha256(refreshToken);
  const newToken = randomToken();
  const replacementHash = await sha256(newToken);
  const [reuse, rotate] = await batch([
    { sql: `UPDATE refresh_tokens SET revoked_at=${NOW} WHERE revoked_at IS NULL AND family_id=(SELECT family_id FROM refresh_tokens WHERE token_hash=? AND revoked_at IS NOT NULL)`, params: [hash] },
    { sql: `INSERT INTO refresh_tokens(user_id,token_hash,family_id,device_info,expires_at)
      SELECT user_id,?2,family_id,device_info,?3 FROM refresh_tokens WHERE token_hash=?1 AND revoked_at IS NULL AND expires_at>${NOW}
      RETURNING user_id`, params: [hash, replacementHash, future()] },
    { sql: `UPDATE refresh_tokens SET revoked_at=${NOW} WHERE token_hash=? AND changes()=1 AND EXISTS (SELECT 1 FROM refresh_tokens WHERE token_hash=?)`, params: [hash, replacementHash] },
    { sql: `SELECT u.session_version FROM refresh_tokens t JOIN users u ON u.id=t.user_id WHERE t.token_hash=?`, params: [replacementHash] },
  ]).then(results => [results[0], { userId: results[1].results[0]?.user_id as string | undefined, sv: results[3].results[0]?.session_version as number | undefined }] as const);
  if (reuse.meta.changes || !rotate.userId || rotate.sv === undefined) throw unauthorized("Session expired. Sign in again.");
  return c.json({ accessToken: await access(rotate.userId, rotate.sv), refreshToken: newToken, user: await getMe(rotate.userId) });
});
authRouter.post("/logout", async c => {
  const { refreshToken } = await jsonBody(c);
  if (typeof refreshToken === "string" && refreshToken.length <= 512) {
    await one(`UPDATE refresh_tokens SET revoked_at=${NOW} WHERE token_hash=? AND revoked_at IS NULL RETURNING id`, [await sha256(refreshToken)]);
  }
  return c.body(null, 204);
});
authRouter.get("/me", requireAuth({ allowSuspended: true }), async c => c.json(await getMe(c.get("user").id)));
authRouter.patch("/me", requireAuth(), rateLimit("profile", 30, 3600_000), async c => {
  const b = parse(profileUpdateSchema, await jsonBody(c));
  const id = c.get("user").id;
  await assertOwnPublicMedia(b.avatarMediaId, id);
  const names = { displayName: "display_name", bio: "bio", college: "college", graduationYear: "graduation_year", avatarMediaId: "avatar_media_id" } as const;
  const keys = (Object.keys(names) as (keyof typeof names)[]).filter(k => Object.hasOwn(b, k));
  if (keys.length) await one(`UPDATE users SET ${keys.map(k => `${names[k]}=?`).join(",")},updated_at=${NOW} WHERE id=? RETURNING id`, [...keys.map(k => b[k] ?? null), id]);
  return c.json(await getMe(id));
});
authRouter.post("/change-password", requireAuth(), authLimit, async c => {
  const b = parse(changeSchema, await jsonBody(c));
  const id = c.get("user").id;
  const u = await one(`SELECT password_hash FROM users WHERE id=?`, [id]);
  if (!u || !await checkPassword(b.currentPassword, u.password_hash)) throw badRequest("Current password is incorrect");
  // The session-version trigger revokes every refresh token in the same transaction.
  const changed = await one(`UPDATE users SET password_hash=?2,session_version=session_version+1,updated_at=${NOW}
    WHERE id=?1 AND password_hash=?3 RETURNING id`, [id, await hashPassword(b.newPassword), u.password_hash]);
  if (!changed) throw unauthorized("Credentials changed. Sign in again.");
  return c.json({ ok: true });
});
