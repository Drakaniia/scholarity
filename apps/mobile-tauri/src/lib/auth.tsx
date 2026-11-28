import * as React from "react";
import type { AuthResponse, MeDTO, RegisterInput } from "@scholarity/shared";
import { api, ApiError, getRefreshToken, onSession, refreshSession, setSession } from "./api";


import { secureStore } from "./secureStore";
import { queryClient } from "./query";
import { getPushToken } from "./push";

type Status = "loading" | "guest" | "authed";
interface AuthCtx {
  status: Status;
  user: MeDTO | null;
  login(email: string, password: string): Promise<void>;
  register(input: RegisterInput): Promise<void>;
  logout(): Promise<void>;
  setUser(u: MeDTO): void;
  reload(): Promise<void>;
}

const Ctx = React.createContext<AuthCtx>(null!);
export const useAuth = () => React.useContext(Ctx);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [status, setStatus] = React.useState<Status>("loading");
  const [user, setUserState] = React.useState<MeDTO | null>(null);

  const setUser = React.useCallback((u: MeDTO) => {
    setUserState(u);
    if (u.role === "admin") void secureStore.del("me");
    else void secureStore.set("me", JSON.stringify(u));
  }, []);

  React.useEffect(() => {
    const off = onSession((r) => {
      if (r) { setUser(r.user); setStatus("authed"); }
      else { setUserState(null); setStatus("guest"); void secureStore.del("me"); queryClient.clear(); }
    });
    return () => { off(); };
  }, [setUser]);

  // Boot: restore cached profile for instant/offline start, then rotate the refresh token.
  React.useEffect(() => {
    (async () => {
      const cached = await secureStore.get("me");
      const hasRefresh = !!(await getRefreshToken());
      if (!hasRefresh) return setStatus("guest");
      let cachedUser: MeDTO | null = null;
      try { cachedUser = cached ? JSON.parse(cached) : null; } catch { /* ignore invalid stored profile */ }
      if (cachedUser?.role === "admin") {
        // Discard persistent admin sessions written by older local builds.
        await Promise.all([secureStore.del("me"), secureStore.del("refresh")]);
        if (!(await getRefreshToken())) return setStatus("guest");
      }
      const canRestore = cachedUser?.id && cachedUser.role !== "admin";
      if (canRestore && cachedUser) { setUserState(cachedUser); setStatus("authed"); }
      const ok = await refreshSession();
      if (ok) setStatus("authed");
      else if (!canRestore) setStatus("guest");
    })();
  }, []);

  const finish = async (r: AuthResponse) => {
    if (!r?.accessToken || !r.refreshToken || !r.user?.id) throw new ApiError(200, "invalid_response", "Scholarity could not start your session. Please try again.");
    await setSession(r);
    setStatus("authed");
    registerPush();
  };

  const value: AuthCtx = {
    status,
    user,
    setUser,
    async login(email, password) {
      await finish(await api<AuthResponse>("/auth/login", { body: { email, password, deviceInfo: navigator.userAgent.slice(0, 200) }, auth: false }));
    },
    async register(input) {

      await finish(await api<AuthResponse>("/auth/register", { body: input, auth: false }));
    },
    async logout() {
      const refreshToken = await getRefreshToken();
      const fcmToken = await getPushToken().then((t) => t?.token).catch(() => undefined);
      await api("/auth/logout", { body: { refreshToken, fcmToken }, auth: false }).catch(() => {});
      await setSession(null);
      queryClient.clear();
    },
    async reload() {
      setUser(await api<MeDTO>("/auth/me"));
    },
  };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

async function registerPush() {
  try {
    const t = await getPushToken();
    if (t) await api("/fcm-tokens", { body: t });
  } catch { /* push is best-effort */ }
}
