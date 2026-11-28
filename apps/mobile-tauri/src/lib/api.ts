import type { ApiErrorBody, AuthResponse } from "@scholarity/shared";
import { secureStore } from "./secureStore";
import { offlineDemoRequest, offlineDemoUpload } from "./offlineDemo";

export const API_URL = (import.meta.env.VITE_API_URL as string | undefined)?.replace(/\/$/, "") || "http://localhost:4000";
const forceDemo = import.meta.env.VITE_OFFLINE_DEMO === "true";
const isDemo = () => forceDemo || (typeof localStorage !== "undefined" && localStorage.getItem("sch:offline-demo") === "1");
function enableDemo() { try { localStorage.setItem("sch:offline-demo", "1"); } catch { /* ignore */ } }

async function runDemo<T>(path: string, method: string, body: unknown, form?: FormData): Promise<T> {
  try {
    return await offlineDemoRequest<T>(path, method, body, form);
  } catch (e: any) {
    throw new ApiError(e?.status ?? 500, e?.code ?? "error", e?.message ?? "Demo error", e?.fields);
  }
}

export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string, public fields?: Record<string, string>) {
    super(message);
  }
}

let accessToken: string | null = null;
let refreshing: Promise<boolean> | null = null;
const listeners = new Set<(r: AuthResponse | null) => void>();

/** Subscribe to session changes (refresh success or forced sign-out). */
export const onSession = (fn: (r: AuthResponse | null) => void) => { listeners.add(fn); return () => listeners.delete(fn); };

export async function setSession(r: AuthResponse | null) {
  accessToken = r?.accessToken ?? null;
  if (r) await secureStore.set("refresh", r.refreshToken);
  else await secureStore.del("refresh");
  listeners.forEach((l) => l(r));
}

/** Single-flight refresh so parallel 401s share one rotation. */
export function refreshSession(): Promise<boolean> {
  refreshing ??= (async () => {
    const rt = await secureStore.get("refresh");
    if (!rt) return false;
    if (isDemo() || rt.startsWith("demo-refresh-")) {
      try { await setSession(await runDemo<AuthResponse>("/auth/refresh", "POST", { refreshToken: rt })); return true; }
      catch { await setSession(null); return false; }
    }
    try {
      const res = await fetch(`${API_URL}/api/auth/refresh`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ refreshToken: rt }) });
      if (res.status === 401) { await setSession(null); return false; }
      if (!res.ok) return false; // server hiccup: keep the token, try later
      await setSession(await res.json());
      return true;
    } catch {
      return false; // offline
    }
  })().finally(() => { refreshing = null; });
  return refreshing;
}

type Opts = { method?: string; body?: unknown; form?: FormData; auth?: boolean };

export async function api<T = unknown>(path: string, o: Opts = {}, retried = false): Promise<T> {
  const method = o.method ?? (o.body || o.form ? "POST" : "GET");
  if (isDemo()) return runDemo<T>(path, method, o.body, o.form);
  const headers: Record<string, string> = {};
  if (o.body !== undefined) headers["Content-Type"] = "application/json";
  if (accessToken && o.auth !== false) headers.Authorization = `Bearer ${accessToken}`;
  let res: Response;
  try {
    res = await fetch(`${API_URL}/api${path}`, { method, headers, body: o.form ?? (o.body !== undefined ? JSON.stringify(o.body) : undefined) });
  } catch {
    enableDemo();
    return runDemo<T>(path, method, o.body, o.form);
  }
  if (res.status === 401 && !retried && o.auth !== false && path !== "/auth/refresh") {
    if (await refreshSession()) return api<T>(path, o, true);
  }
  if (res.status === 204) return undefined as T;
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    const e = (data as ApiErrorBody | null)?.error;
    throw new ApiError(res.status, e?.code ?? "error", e?.message ?? `Request failed (${res.status})`, e?.fields);
  }
  return data as T;
}

export const uploadImage = async (file: File) => {
  if (isDemo()) return offlineDemoUpload(file);
  const f = new FormData();
  f.append("file", file);
  try {
    return await api<{ id: string; url: string }>("/media", { form: f });
  } catch (e) {
    if (e instanceof ApiError && e.status === 0) {
      enableDemo();
      return offlineDemoUpload(file);
    }
    throw e;
  }
};

export const errMsg = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong");
