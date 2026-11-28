import { compressImage, type ApiErrorBody, type AuthResponse, type MeDTO } from "@scholarity/shared";
import { apiBase, apiOrigin, hostedDemo } from "./environment";

export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string, public fields?: Record<string, string>) { super(message); }
}

// Closing the admin tab ends the session on shared office machines.
const sessionKey = (key: string) => hostedDemo ? `sch-hosted:${key}` : key;
const S = {
  get: (k: string) => { try { return sessionStorage.getItem(sessionKey(k)); } catch { return null; } },
  set: (k: string, v: string | null) => { try { v === null ? sessionStorage.removeItem(sessionKey(k)) : sessionStorage.setItem(sessionKey(k), v); } catch { /* storage unavailable */ } },
};
let access: string | null = S.get("adm-access");
let refreshing: Promise<boolean> | null = null;
let onLogout: () => void = () => {};
export const setLogoutHandler = (fn: () => void) => { onLogout = fn; };

type SessionTransport = { getAccessToken(): string | null; refresh(): Promise<boolean> };
let sharedSession: SessionTransport | undefined;
export function configureSharedSession(transport: SessionTransport) { sharedSession = transport; }
const currentAccess = () => sharedSession ? sharedSession.getAccessToken() : access;

export function saveSession(r: AuthResponse | null) {
  access = r?.accessToken ?? null;
  S.set("adm-access", access);
  S.set("adm-refresh", r?.refreshToken ?? null);
  S.set("adm-me", r ? JSON.stringify(r.user) : null);
}
export const cachedMe = (): MeDTO | null => { try { const v = S.get("adm-me"); return v ? JSON.parse(v) : null; } catch { return null; } };
export const refreshToken = () => S.get("adm-refresh");

async function refresh(): Promise<boolean> {
  if (sharedSession) return sharedSession.refresh();
  refreshing ??= (async () => {
    const rt = S.get("adm-refresh");
    if (!rt) return false;
    const res = await fetch(`${apiBase}/auth/refresh`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ refreshToken: rt }) }).catch(() => null);
    if (!res?.ok) { if (res?.status === 401) { saveSession(null); onLogout(); } return false; }
    const session = await res.json().catch(() => null) as AuthResponse | null;
    if (!session?.accessToken || !session.refreshToken || session.user?.role !== "admin") return false;
    saveSession(session);
    return true;
  })().finally(() => { refreshing = null; });
  return refreshing;
}

export async function api<T = any>(path: string, o: { method?: string; body?: unknown; form?: FormData; auth?: boolean; uploadKey?: string } = {}, retried = false): Promise<T> {
  const headers: Record<string, string> = {};
  if (o.body !== undefined) headers["Content-Type"] = "application/json";
  if (o.uploadKey) headers["Idempotency-Key"] = o.uploadKey;
  const token = currentAccess();
  if (token && o.auth !== false) headers.Authorization = `Bearer ${token}`;
  let res: Response;
  try {
    res = await fetch(`${apiBase}${path}`, { method: o.method ?? (o.body !== undefined || o.form ? "POST" : "GET"), headers, body: o.form ?? (o.body !== undefined ? JSON.stringify(o.body) : undefined) });
  } catch { throw new ApiError(0, navigator.onLine ? "unreachable" : "offline", "Can't reach Scholarity. Check your connection and try again."); }
  if (res.status === 401 && !retried && o.auth !== false && (await refresh())) return api<T>(path, o, true);
  if (res.status === 204) return undefined as T;
  const data = await res.json().catch(() => null);
  if (!res.ok) { const e = (data as ApiErrorBody | null)?.error; throw new ApiError(res.status, e?.code ?? "error", e?.message ?? `Request failed (${res.status})`, e?.fields); }
  if (data === null) throw new ApiError(res.status, "invalid_response", "Scholarity returned an unavailable response. Please try again.");
  return data as T;
}

/** Protected media needs the bearer header, so fetch as a blob URL. */
export async function protectedBlobUrl(path: string): Promise<string> {
  const origin = apiOrigin || window.location.origin;
  const url = new URL(path, origin);
  if (url.origin !== new URL(origin).origin || !url.pathname.startsWith("/api/media/protected/")) throw new ApiError(400, "media", "Invalid verification document URL.");
  const go = () => {
    const token = currentAccess();
    return fetch(url, { headers: token ? { Authorization: `Bearer ${token}` } : {}, cache: "no-store" });
  };
  let res = await go();
  if (res.status === 401 && (await refresh())) res = await go();
  if (!res.ok || !/^(application\/pdf|image\/)/i.test(res.headers.get("Content-Type") ?? "")) throw new ApiError(res.status, "media", "Couldn't load the document");
  return URL.createObjectURL(await res.blob());
}

const uploadKeys = new WeakMap<File, string>();
export const uploadImage = async (file: File) => {
  const image = await compressImage(file);
  const form = new FormData(); form.append("file", image);
  let key = uploadKeys.get(file);
  if (!key && hostedDemo) { key = crypto.randomUUID(); uploadKeys.set(file, key); }
  const stored = await api<{ id: string; url: string }>("/media", { form, uploadKey: key });
  return hostedDemo ? { ...stored, url: URL.createObjectURL(image) } : stored;
};
export const errMsg = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong");
