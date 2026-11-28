import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

export const API_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const envFile = path.join(API_ROOT, ".env");
if (existsSync(envFile)) process.loadEnvFile(envFile);

const env = process.env;
const isTest = env.NODE_ENV === "test";

if (!env.JWT_SECRET && env.NODE_ENV === "production") throw new Error("JWT_SECRET is required in production");

export const config = {
  port: Number(env.PORT ?? 4000),
  isProd: env.NODE_ENV === "production",
  isTest,
  databaseUrl: env.DATABASE_URL || "",
  pgliteDir: isTest ? "memory://" : path.join(API_ROOT, ".data", "pglite"),
  jwtSecret: env.JWT_SECRET || "dev-only-insecure-secret-change-me",
  accessTtlSec: 15 * 60,
  refreshTtlDays: 30,
  corsOrigins: (env.CORS_ORIGINS ?? "http://localhost:1420,http://localhost:5174,tauri://localhost,http://tauri.localhost")
    .split(",").map((s) => s.trim()).filter(Boolean),
  publicBaseUrl: (env.PUBLIC_BASE_URL ?? `http://localhost:${env.PORT ?? 4000}`).replace(/\/$/, ""),
  uploadsDir: path.join(API_ROOT, "uploads"),
  smtpUrl: env.SMTP_URL || "",
  mailFrom: env.MAIL_FROM || "Scholarity <no-reply@scholarity.local>",
  firebaseServiceAccount: env.FIREBASE_SERVICE_ACCOUNT || "",
  adminEmail: env.ADMIN_EMAIL || "admin@cmu.edu.ph",
  adminPassword: env.ADMIN_PASSWORD || "ChangeMe!2026",
};
