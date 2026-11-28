import type { ApiErrorBody, AuthResponse, MeDTO } from "@scholarity/shared";

export const API_URL = (import.meta.env.VITE_API_URL as string | undefined)?.replace(/\/$/, "") || "http://localhost:4000";

export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string, public fields?: Record<string, string>) { super(message); }
}

// Admin sessions live in sessionStorage: closing the tab ends the session on shared office machines.
const S = {
  get: (k: string) => { try { return sessionStorage.getItem(k); } catch { return null; } },
  set: (k: string, v: string | null) => { try { v === null ? sessionStorage.removeItem(k) : sessionStorage.setItem(k, v); } catch { /* storage unavailable */ } },
};
let access: string | null = S.get("adm-access");
let refreshing: Promise<boolean> | null = null;
let onLogout: () => void = () => {};
export const setLogoutHandler = (fn: () => void) => { onLogout = fn; };

export function saveSession(r: AuthResponse | null) {
  access = r?.accessToken ?? null;
  S.set("adm-access", access);
  S.set("adm-refresh", r?.refreshToken ?? null);
  S.set("adm-me", r ? JSON.stringify(r.user) : null);
}
export const cachedMe = (): MeDTO | null => { const v = S.get("adm-me"); return v ? JSON.parse(v) : null; };
export const refreshToken = () => S.get("adm-refresh");

async function refresh(): Promise<boolean> {
  refreshing ??= (async () => {
    const rt = S.get("adm-refresh");
    if (!rt) return false;
    const res = await fetch(`${API_URL}/api/auth/refresh`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ refreshToken: rt }) }).catch(() => null);
    if (!res?.ok) { if (res?.status === 401) { saveSession(null); onLogout(); } return false; }
    saveSession(await res.json());
    return true;
  })().finally(() => { refreshing = null; });
  return refreshing;
}

export async function api<T = any>(path: string, o: { method?: string; body?: unknown; form?: FormData } = {}, retried = false): Promise<T> {
  const headers: Record<string, string> = {};
  if (o.body !== undefined) headers["Content-Type"] = "application/json";
  if (access) headers.Authorization = `Bearer ${access}`;
  let res: Response;
  try {
    res = await fetch(`${API_URL}/api${path}`, { method: o.method ?? (o.body !== undefined || o.form ? "POST" : "GET"), headers, body: o.form ?? (o.body !== undefined ? JSON.stringify(o.body) : undefined) });
  } catch { throw new ApiError(0, "offline", "Can't reach the Scholarity API. Check your connection."); }
  if (res.status === 401 && !retried && (await refresh())) return api<T>(path, o, true);
  if (res.status === 204) return undefined as T;
  const data = await res.json().catch(() => null);
  if (!res.ok) { const e = (data as ApiErrorBody | null)?.error; throw new ApiError(res.status, e?.code ?? "error", e?.message ?? `Request failed (${res.status})`, e?.fields); }
  return data as T;
}

/** Protected media needs the bearer header, so fetch as a blob URL. */
export async function protectedBlobUrl(path: string): Promise<string> {
  const go = () => fetch(`${API_URL}${path}`, { headers: access ? { Authorization: `Bearer ${access}` } : {} });
  let res = await go();
  if (res.status === 401 && (await refresh())) res = await go();
  if (!res.ok) throw new ApiError(res.status, "media", "Couldn't load the document");
  return URL.createObjectURL(await res.blob());
}

export const uploadImage = (file: File) => { const f = new FormData(); f.append("file", file); return api<{ id: string; url: string }>("/media", { form: f }); };
export const errMsg = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong");
