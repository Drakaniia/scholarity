import * as React from "react";
import { NavLink, Navigate, Route, Routes, useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { themeKey } from "./environment";
import { LayoutDashboard, BadgeCheck, Flag, Megaphone, CalendarDays, Users, Scale, Map, Building2, ScrollText, LogOut, Moon, Sun } from "lucide-react";
import { Alert, Button, Card, Field, Input, PasswordInput, cn, useTheme } from "@scholarity/ui";
import type { AuthResponse, MeDTO } from "@scholarity/shared";
import { api, cachedMe, errMsg, refreshToken, saveSession, setLogoutHandler } from "./api";
import { Overview } from "./pages/Overview";
import { Reports, Verifications, UsersPage, DebatesPage, AuditLog } from "./pages/Moderation";
import { AnnouncementsPage, EventsPage, CampusPage, OrganizationsPage } from "./pages/Content";

const AuthCtx = React.createContext<{ me: MeDTO | null; setMe: (m: MeDTO | null) => void }>(null!);
export const useMe = () => React.useContext(AuthCtx);

export interface Stats { counts: Record<string, number>; reportsByReason: { reason: string; count: number }[]; weekly: { week: string; posts: number; arguments: number }[] }
export const useStats = () => useQuery({ queryKey: ["stats"], queryFn: () => api<Stats>("/admin/stats"), refetchInterval: 60_000 });

function Login({ onDone }: { onDone: (m: MeDTO) => void }) {
  const [email, setEmail] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [err, setErr] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [theme, setTheme] = useTheme(themeKey);
  const isDark = theme === "dark" || (theme === "system" && typeof window !== "undefined" && window.matchMedia("(prefers-color-scheme: dark)").matches);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setErr(""); setBusy(true);
    try {
      const r = await api<AuthResponse>("/auth/login", { body: { email, password, deviceInfo: "admin-web" }, auth: false });
      if (!r?.user || !r.accessToken || !r.refreshToken) throw new Error("Scholarity could not start your session. Please try again.");
      if (r.user.role !== "admin") { setErr("This console is for Scholarity administrators only."); return; }
      saveSession(r); onDone(r.user);
    } catch (e) { setErr(errMsg(e)); } finally { setBusy(false); }
  };
  return (
    <div className="flex min-h-dvh items-center justify-center p-6">
      <Card className="relative w-full max-w-sm p-7">
        <div className="flex items-start justify-between">
          <img src="/app-icon.png" alt="" width={44} height={44} className="rounded-xl object-cover" />
          <Button type="button" variant="ghost" size="icon" onClick={() => setTheme(isDark ? "light" : "dark")} aria-label={isDark ? "Switch to light mode" : "Switch to dark mode"}>
            {isDark ? <Sun size={18} /> : <Moon size={18} />}
          </Button>
        </div>
        <h1 className="mt-4 text-2xl font-extrabold">Scholarity Admin</h1>
        <p className="mt-1 text-sm text-muted">Moderation and publishing console for CMU.</p>
        <form onSubmit={submit} className="mt-6 flex flex-col gap-4">
          {err && <Alert tone="danger">{err}</Alert>}
          <Field label="Email" htmlFor="adm-email"><Input id="adm-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required autoComplete="username" placeholder="admin@cmu.edu.ph" /></Field>
          <Field label="Password" htmlFor="adm-password"><PasswordInput id="adm-password" value={password} onChange={(e) => setPassword(e.target.value)} required autoComplete="current-password" placeholder="Enter your password" /></Field>
          <Button type="submit" loading={busy}>Sign in</Button>

        </form>
      </Card>
    </div>
  );
}

function Shell({ children, base, onLogout }: { children: React.ReactNode; base: string; onLogout?: () => Promise<void> }) {
  const { me, setMe } = useMe();
  const stats = useStats();
  const c = stats.data?.counts ?? {};
  const [theme, setTheme] = useTheme(themeKey);
  const nav = useNavigate();
  const groups: { title: string; items: { to: string; label: string; icon: React.ElementType; count?: number }[] }[] = [
    { title: "", items: [{ to: "/", label: "Overview", icon: LayoutDashboard }] },
    { title: "Safety", items: [
      { to: "/reports", label: "Reports", icon: Flag, count: c.pending_reports },
      { to: "/verifications", label: "Verifications", icon: BadgeCheck, count: c.pending_verifications },
      { to: "/users", label: "Users", icon: Users },
      { to: "/debates", label: "Studebate", icon: Scale },
      { to: "/audit", label: "Audit log", icon: ScrollText },
    ] },
    { title: "Publishing", items: [
      { to: "/announcements", label: "Announcements", icon: Megaphone, count: c.pending_announcements },
      { to: "/events", label: "Events", icon: CalendarDays, count: c.pending_events },
      { to: "/campus", label: "Campus & guide", icon: Map },
      { to: "/organizations", label: "Organizations", icon: Building2 },
    ] },
  ];
  const logout = async () => {
    if (onLogout) { await onLogout(); return; }
    await api("/auth/logout", { body: { refreshToken: refreshToken() } }).catch(() => {});
    saveSession(null); setMe(null); nav("/");
  };
  return (
    <div className="flex min-h-full flex-col md:flex-row">
      <aside className="border-b border-border bg-surface md:sticky md:top-0 md:flex md:h-screen md:w-64 md:shrink-0 md:flex-col md:border-b-0 md:border-r">
        <div className="flex items-center gap-2.5 px-5 py-4">
          <img src="/app-icon.png" alt="" width={30} height={30} className="rounded-lg object-cover" />
          <span className="font-display text-lg font-extrabold">Scholarity <span className="text-muted">Admin</span></span>
          <div className="ml-auto flex items-center gap-1 md:hidden">
            <Button variant="ghost" size="icon" onClick={() => setTheme(theme === "dark" ? "light" : "dark")} aria-label="Toggle theme">{theme === "dark" ? <Sun size={16} /> : <Moon size={16} />}</Button>
            <Button variant="ghost" size="icon" onClick={logout} aria-label="Sign out"><LogOut size={16} /></Button>
          </div>
        </div>
        <nav className="no-scrollbar flex gap-1 overflow-x-auto px-3 pb-3 md:flex-1 md:flex-col md:overflow-y-auto" aria-label="Admin">
          {groups.map((g) => (
            <div key={g.title} className="flex gap-1 md:flex-col">
              {g.title && <p className="hidden px-3 pb-1 pt-4 text-[11px] font-semibold uppercase tracking-wider text-muted md:block">{g.title}</p>}
              {g.items.map((i) => (
                <NavLink key={i.to} to={i.to === "/" ? base || "/" : base + i.to} end={i.to === "/"} className={({ isActive }) => cn("flex shrink-0 items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium", isActive ? "bg-brand-soft text-brand" : "text-fg hover:bg-surface-2")}>
                  <i.icon size={17} /> {i.label}
                  {!!i.count && <span className="ml-auto rounded-full bg-gold px-1.5 text-xs font-bold tabular-nums text-gold-fg">{i.count}</span>}
                </NavLink>
              ))}
            </div>
          ))}
        </nav>
        <div className="hidden border-t border-border p-3 md:block">
          <p className="truncate px-2 text-sm font-semibold">{me?.displayName}</p>
          <p className="truncate px-2 text-xs text-muted">{me?.email}</p>
          <div className="mt-2 flex gap-1">
            <Button variant="ghost" size="sm" onClick={() => setTheme(theme === "dark" ? "light" : "dark")} aria-label="Toggle theme">{theme === "dark" ? <Sun size={15} /> : <Moon size={15} />}</Button>
            <Button variant="ghost" size="sm" className="flex-1" onClick={logout}><LogOut size={15} /> Sign out</Button>
          </div>
        </div>
      </aside>
      <main className="min-w-0 flex-1 px-4 py-6 md:px-8">{children}</main>
    </div>
  );
}

export function PageHead({ title, sub, action }: { title: string; sub?: string; action?: React.ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
      <div><h1 className="text-2xl font-extrabold">{title}</h1>{sub && <p className="mt-1 max-w-[65ch] text-sm text-muted">{sub}</p>}</div>
      {action}
    </div>
  );
}

export function QueryUnavailable({ error, retry }: { error: unknown; retry: () => unknown }) {
  return <Alert tone="danger" title="Couldn't load this">{errMsg(error)} <Button variant="outline" size="sm" onClick={() => retry()}>Try again</Button></Alert>;
}

export function App() {
  const [me, setMe] = React.useState<MeDTO | null>(() => cachedMe());
  React.useEffect(() => setLogoutHandler(() => setMe(null)), []);
  const [online, setOnline] = React.useState(navigator.onLine);
  React.useEffect(() => {
    const update = () => setOnline(navigator.onLine);
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    return () => { window.removeEventListener("online", update); window.removeEventListener("offline", update); };
  }, []);
  const offline = !online && <div role="status" className="bg-warn-soft px-4 py-2 text-center text-sm">Offline. Reconnect to load data or save changes.</div>;
  if (!me) return <>{offline}<Login onDone={setMe} /></>;
  return <AdminDashboard me={me} setMe={setMe} offline={offline} />;
}

export function AdminDashboard({ base = "", me, setMe = () => {}, onLogout, offline }: {
  base?: string; me: MeDTO; setMe?: (m: MeDTO | null) => void; onLogout?: () => Promise<void>; offline?: React.ReactNode;
}) {
  return (
    <AuthCtx.Provider value={{ me, setMe }}>
      {offline}
      <Shell base={base} onLogout={onLogout}>
        <Routes>
          <Route index element={<Overview />} />
          <Route path="/reports" element={<Reports />} />
          <Route path="/verifications" element={<Verifications />} />
          <Route path="/users" element={<UsersPage />} />
          <Route path="/debates" element={<DebatesPage />} />
          <Route path="/audit" element={<AuditLog />} />
          <Route path="/announcements" element={<AnnouncementsPage />} />
          <Route path="/events" element={<EventsPage />} />
          <Route path="/campus" element={<CampusPage />} />
          <Route path="/organizations" element={<OrganizationsPage />} />
          <Route path="*" element={<Navigate to={base || "/"} replace />} />
        </Routes>
      </Shell>
    </AuthCtx.Provider>
  );
}
