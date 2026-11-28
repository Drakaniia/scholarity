import * as React from "react";
import type { AuthResponse, MeDTO, RegisterInput } from "@scholarity/shared";
import { api, onSession, refreshSession, setSession } from "./api";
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
    secureStore.set("me", JSON.stringify(u));
  }, []);

  React.useEffect(() => {
    const off = onSession((r) => {
      if (r) setUser(r.user);
      else { setUserState(null); setStatus("guest"); secureStore.del("me"); }
    });
    return () => { off(); };
  }, [setUser]);

  // Boot: restore cached profile for instant/offline start, then rotate the refresh token.
  React.useEffect(() => {
    (async () => {
      const cached = await secureStore.get("me");
      const hasRefresh = !!(await secureStore.get("refresh"));
      if (!hasRefresh) return setStatus("guest");
      if (cached) { setUserState(JSON.parse(cached)); setStatus("authed"); }
      const ok = await refreshSession();
      if (ok) setStatus("authed");
      else if (!cached) setStatus("guest"); // offline first launch without a cached profile
    })();
  }, []);

  const finish = async (r: AuthResponse) => {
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
      const refreshToken = await secureStore.get("refresh");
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
