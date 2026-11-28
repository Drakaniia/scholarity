import { AsyncLocalStorage } from "node:async_hooks";
import type { Role } from "@scholarity/shared";

export interface AuthUser {
  id: string;
  role: Role;
  verificationStatus: "pending" | "verified" | "rejected";
  accountStatus: "active" | "suspended";
  displayName: string;
}
export interface Bindings {
  DEMO_DB: D1Database;
  APP_ENV?: string;
  DEMO_AUTH_MODE?: string;
  DEMO_OPEN_SIGNUP?: string;
  DEMO_MAINTENANCE?: string;
  JWT_SECRET?: string;

  DEMO_STORAGE_BUDGET?: string;
}
export type AppEnv = { Bindings: Bindings; Variables: { user: AuthUser } };
export const invocation = new AsyncLocalStorage<Bindings>();
export function bindings() {
  const env = invocation.getStore();
  if (!env?.DEMO_DB) throw new Error("Missing demo database binding");
  return env;
}
