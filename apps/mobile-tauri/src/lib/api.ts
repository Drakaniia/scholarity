import { compressImage, type ApiErrorBody, type AuthResponse } from "@scholarity/shared";
import { secureStore } from "./secureStore";
import { apiBase, hostedDemo } from "./environment";

function isOfflineDemo() {
  return !hostedDemo && import.meta.env.VITE_OFFLINE_DEMO === "true";
}

async function runDemo<T>(path: string, method: string, body: unknown, form?: FormData): Promise<T> {
  try {
    const { offlineDemoRequest } = await import("./offlineDemo");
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

const adminRefreshKey = hostedDemo ? "sch:hosted:admin-refresh" : "sch:admin-refresh";
function readAdminRefresh() { try { return sessionStorage.getItem(adminRefreshKey); } catch { return null; } }
export const getRefreshToken = async () => readAdminRefresh() || await secureStore.get("refresh");
export const getAccessToken = () => accessToken;

export async function setSession(r: AuthResponse | null) {
  accessToken = r?.accessToken ?? null;
  try {
    if (r?.user.role === "admin") sessionStorage.setItem(adminRefreshKey, r.refreshToken);
    else sessionStorage.removeItem(adminRefreshKey);
  } catch { /* access token remains in memory */ }
  if (r && r.user.role !== "admin") await secureStore.set("refresh", r.refreshToken);
  else await secureStore.del("refresh");
  listeners.forEach((l) => l(r));
}

/** Single-flight refresh so parallel protected requests share one rotation. */
export function refreshSession(): Promise<boolean> {
  refreshing ??= (async () => {
    const rt = await getRefreshToken();
    if (!rt) return false;
    if (isOfflineDemo()) {
      try { await setSession(await runDemo<AuthResponse>("/auth/refresh", "POST", { refreshToken: rt })); return true; }
      catch { await setSession(null); return false; }
    }
    try {
      const res = await fetch(`${apiBase}/auth/refresh`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ refreshToken: rt }) });
      if (res.status === 401) { await setSession(null); return false; }
      if (!res.ok) return false; // server hiccup: keep the token, try later
      const session: AuthResponse = await res.json();
      if (!session?.accessToken || !session.refreshToken || !session.user?.id) return false;
      await setSession(session);
      return true;
    } catch {
      return false; // offline or invalid response
    }
  })().finally(() => { refreshing = null; });
  return refreshing;
}

type Opts = { method?: string; body?: unknown; form?: FormData; auth?: boolean; uploadKey?: string; cache?: RequestCache };
const uploadKeys = new WeakMap<File, string>();

export function publicApi<T>(path: string): Promise<T> {
  return api<T>(path, { auth: !hostedDemo });
}

export async function api<T = unknown>(path: string, o: Opts = {}, retried = false): Promise<T> {
  const method = o.method ?? (o.body !== undefined || o.form ? "POST" : "GET");
  if (isOfflineDemo()) return runDemo<T>(path, method, o.body, o.form);
  if (hostedDemo && o.auth !== false && !accessToken) await refreshSession();
  const headers: Record<string, string> = {};
  if (o.body !== undefined) headers["Content-Type"] = "application/json";
  if (o.uploadKey) headers["Idempotency-Key"] = o.uploadKey;
  if (accessToken && o.auth !== false) headers.Authorization = `Bearer ${accessToken}`;
  let res: Response;
  try {
    res = await fetch(`${apiBase}${path}`, { method, headers, cache: o.cache, body: o.form ?? (o.body !== undefined ? JSON.stringify(o.body) : undefined) });
  } catch {
    throw new ApiError(0, navigator.onLine ? "unreachable" : "offline", "Can't reach Scholarity. Check your connection and try again.");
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
  if (data === null) throw new ApiError(res.status, "invalid_response", "Scholarity returned an unavailable response. Please try again.");
  return data as T;
}

export const uploadImage = async (file: File) => {
  if (isOfflineDemo()) {
    const { offlineDemoUpload } = await import("./offlineDemo");
    return offlineDemoUpload(file);
  }
  const form = new FormData();
  form.append("file", await compressImage(file));
  let key = uploadKeys.get(file);
  if (!key && hostedDemo) { key = crypto.randomUUID(); uploadKeys.set(file, key); }
  const stored = await api<{ id: string; url: string }>("/media", { form, uploadKey: key });
  return hostedDemo ? { ...stored, url: URL.createObjectURL(form.get("file") as File) } : stored;
};

export const errMsg = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong");
