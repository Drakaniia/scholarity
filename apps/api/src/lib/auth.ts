import crypto from "node:crypto";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import type { Request, Response, NextFunction } from "express";
import type { Role } from "@scholarity/shared";
import { config } from "./config.js";
import { db, one, type Queryable } from "./db.js";
import { forbidden, unauthorized, HttpError } from "./http.js";

export interface AuthUser {
  id: string;
  role: Role;
  verificationStatus: "pending" | "verified" | "rejected";
  accountStatus: "active" | "suspended";
  displayName: string;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: AuthUser;
    }
  }
}

export const hashPassword = (p: string) => bcrypt.hash(p, 12);
export const checkPassword = (p: string, h: string) => bcrypt.compare(p, h);
export const sha256 = (s: string) => crypto.createHash("sha256").update(s).digest("hex");
export const randomToken = () => crypto.randomBytes(32).toString("base64url");

export function signAccess(userId: string) {
  return jwt.sign({ sub: userId, typ: "access" }, config.jwtSecret, { expiresIn: config.accessTtlSec, algorithm: "HS256" });
}

/** Issue a refresh token. `familyId` ties rotations together for reuse detection. */
export async function issueRefresh(userId: string, deviceInfo: string | null, familyId: string = crypto.randomUUID(), q: Queryable = db) {
  const token = randomToken();
  await q.query(
    `INSERT INTO refresh_tokens (user_id, token_hash, family_id, device_info, expires_at)
     VALUES ($1,$2,$3,$4, now() + ($5 || ' days')::interval)`,
    [userId, sha256(token), familyId, deviceInfo, String(config.refreshTtlDays)],
  );
  return token;
}

const USER_SQL = `SELECT u.id, r.name AS role, u.verification_status, u.account_status, u.suspended_until, u.display_name
  FROM users u JOIN roles r ON r.id = u.role_id WHERE u.id = $1`;

/** Loads the user fresh on every request so suspensions/role changes apply immediately. */
export async function loadUser(id: string): Promise<AuthUser | null> {
  let u = await one(USER_SQL, [id]);
  if (!u) return null;
  if (u.account_status === "suspended" && u.suspended_until && new Date(u.suspended_until) <= new Date()) {
    await db.query(`UPDATE users SET account_status='active', suspended_until=NULL, updated_at=now() WHERE id=$1`, [id]);
    u = { ...u, account_status: "active" };
  }
  return { id: u.id, role: u.role, verificationStatus: u.verification_status, accountStatus: u.account_status, displayName: u.display_name };
}

function bearer(req: Request) {
  const h = req.headers.authorization;
  return h?.startsWith("Bearer ") ? h.slice(7) : null;
}

/** Attaches req.user when a valid token is present; never rejects. */
export async function optionalAuth(req: Request, _res: Response, next: NextFunction) {
  const t = bearer(req);
  if (t) {
    try {
      const p = jwt.verify(t, config.jwtSecret, { algorithms: ["HS256"] }) as jwt.JwtPayload;
      if (p.typ === "access" && p.sub) req.user = (await loadUser(p.sub)) ?? undefined;
    } catch {
      /* invalid token = anonymous */
    }
  }
  next();
}

/** Requires a signed-in user. `allowSuspended` only for /auth/me & logout so the app can show the suspension screen. */
export function requireAuth(opts: { allowSuspended?: boolean } = {}) {
  return async (req: Request, _res: Response, next: NextFunction) => {
    const t = bearer(req);
    if (!t) return next(unauthorized());
    try {
      const p = jwt.verify(t, config.jwtSecret, { algorithms: ["HS256"] }) as jwt.JwtPayload;
      if (p.typ !== "access" || !p.sub) return next(unauthorized());
      const u = await loadUser(p.sub);
      if (!u) return next(unauthorized());
      if (u.accountStatus === "suspended" && !opts.allowSuspended) return next(new HttpError(403, "suspended", "Your account is suspended"));
      req.user = u;
      next();
    } catch (e: any) {
      next(e?.name === "TokenExpiredError" ? new HttpError(401, "token_expired", "Session expired") : unauthorized());
    }
  };
}

export function requireVerified(req: Request, _res: Response, next: NextFunction) {
  if (req.user?.verificationStatus !== "verified") return next(new HttpError(403, "not_verified", "Verify your account to do this"));
  next();
}

export function requireRole(...roles: Role[]) {
  return (req: Request, _res: Response, next: NextFunction) => {
    if (!req.user || !roles.includes(req.user.role)) return next(forbidden());
    next();
  };
}

export const isInstitutional = (email: string) => email.toLowerCase().endsWith("@cmu.edu.ph");
