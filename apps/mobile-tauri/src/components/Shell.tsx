import * as React from "react";
import { flushSync } from "react-dom";
import { NavLink, useLocation, useNavigate, Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { Home, MessagesSquare, Scale, Map, UserRound, Bell, ArrowLeft, CalendarDays, Megaphone, WifiOff, Menu, Building2, X, Plus, Settings, BadgeCheck, LogOut } from "lucide-react";
import { Avatar, cn } from "@scholarity/ui";
import { api } from "../lib/api";
import { useAuth } from "../lib/auth";
import { mediaSrc } from "../lib/environment";
import { Logo } from "./Logo";

const tabs = [
  { to: "/", label: "Home", icon: Home, end: true },
  { to: "/community", label: "Community", icon: MessagesSquare },
  { to: "/studebate", label: "Studebate", icon: Scale },
  { to: "/campus", label: "Campus", icon: Map },
];

function SignOutAction() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  if (!user) return null;
  return <button type="button" onClick={async () => { await logout(); navigate("/welcome", { replace: true }); }} className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm font-medium text-danger hover:bg-surface-2">
    <LogOut size={18} aria-hidden="true" />Sign out
  </button>;
}

export function WorkspaceNav() {
  const { user } = useAuth();
  const sections = [
    { label: "Workspace", links: tabs },
    { label: "Campus resources", links: [
      { to: "/announcements", label: "Announcements", icon: Megaphone },
      { to: "/calendar", label: "Calendar & Events", icon: CalendarDays },
      { to: "/organizations", label: "Organizations", icon: Building2 },
      ...(user?.role === "org_rep" ? [{ to: "/org", label: "Org Submissions", icon: Megaphone }] : []),
    ] },
    { label: "Account", links: [
      { to: "/profile", label: "Profile", icon: UserRound },
      { to: "/profile/verification", label: "Verification", icon: BadgeCheck },
      { to: "/profile/settings", label: "Settings", icon: Settings },
    ] },
  ];
  return <nav aria-label="Workspace navigation" className="fixed inset-y-0 left-0 hidden w-[var(--rail-width)] overflow-y-auto border-r border-border bg-surface px-4 py-6 lg:block">
    <Link to="/" className="mb-8 block px-2"><Logo /></Link>
    {sections.map(({ label, links }) => <div key={label} className="mb-5">
      <p className="mb-1 px-3 text-xs font-semibold text-muted">{label}</p>
      {links.map(({ to, label: name, icon: Icon }) => <NavLink key={to} to={to} end={to === "/" || to === "/profile"} className={({ isActive }) => cn("flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium", isActive ? "bg-brand-soft text-brand" : "hover:bg-surface-2")}>
        <Icon size={18} />{name}
      </NavLink>)}
      {label === "Account" && <SignOutAction />}
    </div>)}
  </nav>;
}

export function useOnline() {
  const [on, setOn] = React.useState(navigator.onLine);
  React.useEffect(() => {
    const a = () => setOn(true), b = () => setOn(false);
    window.addEventListener("online", a);
    window.addEventListener("offline", b);
    return () => { window.removeEventListener("online", a); window.removeEventListener("offline", b); };
  }, []);
  return on;
}

export function useUnread() {
  const { status } = useAuth();
  return useQuery({
    queryKey: ["unread"],
    queryFn: () => api<{ count: number }>("/notifications/unread-count"),
    enabled: status === "authed",
    refetchInterval: 60_000,
    refetchOnWindowFocus: true,
  }).data?.count ?? 0;
}

export function OfflineBar() {
  const online = useOnline();
  if (online) return null;
  return (
    <div role="status" className="flex items-center justify-center gap-2 bg-warn-soft px-4 py-1.5 text-xs font-medium text-fg">
      <WifiOff size={14} /> Offline. You can read previously saved public content. Changes need a connection.
    </div>
  );
}

/** Tab screens: brand top bar + bottom nav. */
export function TabScreen({ title, children, action }: { title?: string; children: React.ReactNode; action?: React.ReactNode }) {
  const unread = useUnread();
  const { user } = useAuth();
  const { pathname } = useLocation();
  const showHeaderProfile = pathname === "/community" || pathname === "/studebate" || pathname === "/campus";
  const [drawer, setDrawer] = React.useState(false);
  return (
    <div className="flex min-h-full flex-col">
      <header className="sticky top-0 z-30 border-b border-border/70 bg-bg/90 backdrop-blur-md" style={{ paddingTop: "env(safe-area-inset-top, 0px)" }}>
        <div className="workspace-header mx-auto flex h-14 w-full max-w-2xl items-center gap-1 px-4">
          <button type="button" onClick={() => setDrawer(true)} aria-label="Open quick menu" className="workspace-menu -ml-2 flex h-11 w-11 items-center justify-center rounded-full text-fg hover:bg-surface-2"><Menu size={22} /></button>
          {title ? <h1 className="min-w-0 flex-1 truncate text-xl font-bold">{title}</h1> : <div className="flex-1">{pathname !== "/" && <Logo />}</div>}
          {action}
          <Link to="/notifications" aria-label={`Notifications${unread ? `, ${unread} unread` : ""}`} className={cn("relative flex h-11 w-11 items-center justify-center rounded-full hover:bg-surface-2", !showHeaderProfile && "-mr-2")}>
            <Bell size={22} />
            {unread > 0 && (
              <span className="absolute right-1 top-1 min-w-[18px] rounded-full bg-gold px-1 text-center text-[11px] font-bold leading-[18px] text-gold-fg">
                {unread > 99 ? "99+" : unread}
              </span>
            )}
          </Link>
          {showHeaderProfile && (
            <Link to="/profile" aria-label="View profile" className="-mr-2 flex h-11 w-11 items-center justify-center rounded-full hover:bg-surface-2">
              <Avatar name={user?.displayName ?? "CMUan"} src={mediaSrc(user?.avatarUrl)} size={30} className="ring-1 ring-border" />
            </Link>
          )}
        </div>
        <OfflineBar />
      </header>
      <main className={cn("workspace-tab mx-auto w-full max-w-2xl flex-1 pb-28", pathname === "/" && "workspace-dashboard")}>{children}</main>
      <QuickDrawer open={drawer} onClose={() => setDrawer(false)} />
    </div>
  );
}

function slideTransition(update: () => void, dir: "forward" | "backward") {
  const vt = (document as any).startViewTransition;
  if (!vt || typeof CSS === "undefined" || !CSS.supports("selector(:active-view-transition-type(forward))")) {
    update();
    return;
  }
  vt.call(document, { update: () => flushSync(update), types: [dir] });
}

export function BottomNav() {
  const nav = useNavigate();
  const { pathname } = useLocation();
  const [open, setOpen] = React.useState(false);
  const currentIdx = tabs.findIndex((t) => (t.end ? pathname === t.to : pathname.startsWith(t.to)));

  React.useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);
  const menuItems = [
    { to: "/profile", label: "Profile", icon: UserRound },
    { to: "/profile/verification", label: "Verification", icon: BadgeCheck },
  ];
  const onTabClick = (e: React.MouseEvent, to: string, idx: number) => {
    e.preventDefault();
    if (idx === currentIdx) return;
    const dir = currentIdx === -1 || idx >= currentIdx ? "forward" : "backward";
    slideTransition(() => nav(to), dir);
  };
  return (
    <>
      {open && <div className="fixed inset-0 z-30 bg-black/25 animate-[fade-in_.15s_ease-out]" onClick={() => setOpen(false)} aria-hidden />}
      <div className="pointer-events-none fixed inset-x-0 bottom-0 z-40 px-4" style={{ paddingBottom: "calc(env(safe-area-inset-bottom, 0px) + 12px)", viewTransitionName: "bottom-nav" }}>
        <div className="pointer-events-auto relative mx-auto flex max-w-md items-center gap-2.5">
          {open && (
            <div role="menu" aria-label="Profile menu"
              className="absolute bottom-full right-0 mb-3.5 w-52 origin-bottom-right rounded-2xl border border-border bg-surface shadow-card animate-[pop-in_.16s_ease-out]">
              <div className="divide-y divide-border overflow-hidden rounded-2xl">
                {menuItems.map((m) => (
                  <Link key={m.to} to={m.to} role="menuitem"
                    onClick={(e) => { e.preventDefault(); setOpen(false); slideTransition(() => nav(m.to), "forward"); }}
                    className="flex items-center gap-3.5 px-4 py-3.5 text-[15px] font-medium text-fg transition hover:bg-surface-2">
                    <m.icon size={19} className="shrink-0 text-muted" />
                    <span>{m.label}</span>
                  </Link>
                ))}
              </div>
              <span aria-hidden className="absolute -bottom-1.5 right-[22px] h-3 w-3 rotate-45 border-b border-r border-border bg-surface" />
            </div>
          )}
          <nav className="flex flex-1 items-center justify-between gap-1 rounded-full border border-border bg-surface/95 p-1.5 shadow-card backdrop-blur-md" aria-label="Main">
            {tabs.map((t, idx) => (
              <NavLink key={t.to} to={t.to} end={t.end} aria-label={t.label} onClick={(e) => onTabClick(e, t.to, idx)}
                className={({ isActive }) => cn("flex items-center justify-center rounded-full transition",
                  isActive ? "gap-2 bg-brand-soft px-4 py-2.5 text-sm font-semibold text-brand" : "h-11 w-11 text-muted hover:bg-surface-2 hover:text-fg")}>
                {({ isActive }) => (
                  <>
                    <t.icon size={20} strokeWidth={isActive ? 2.3 : 1.9} />
                    {isActive && <span>{t.label}</span>}
                  </>
                )}
              </NavLink>
            ))}
          </nav>
          <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-label="Profile and quick actions"
            className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-brand text-brand-fg shadow-card transition hover:brightness-110 active:scale-95">
            <Plus size={24} className={cn("transition-transform duration-150", open && "rotate-45")} />
          </button>
        </div>
      </div>
    </>
  );
}

function QuickDrawer({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { user } = useAuth();
  const ref = React.useRef<HTMLDialogElement>(null);
  React.useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (open && !el.open) el.showModal();
    else if (!open && el.open) el.close();
  }, [open]);
  const isRep = user?.role === "org_rep";
  if (!open) return null;
  const items = [
    { to: "/calendar", label: "Calendar & Events", icon: CalendarDays },
    { to: "/announcements", label: "Announcements", icon: Megaphone },
    { to: "/organizations", label: "Organizations", icon: Building2 },
    ...(isRep ? [{ to: "/org", label: "Org Submissions", icon: Megaphone }] : []),
    { to: "/profile/settings", label: "Settings", icon: Settings },
  ];
  return (
    <dialog ref={ref} aria-label="Quick menu" onCancel={(e) => { e.preventDefault(); onClose(); }}
      onClick={(e) => { if (e.target === ref.current) onClose(); }}
      className="fixed inset-0 z-50 m-0 h-dvh max-h-none w-screen max-w-none bg-transparent p-0 text-fg backdrop:bg-black/40 backdrop:animate-[fade-in_.15s]">
      <aside className="flex h-full w-[82%] max-w-xs flex-col bg-surface p-5 animate-[pop-in_.18s]" style={{ paddingTop: "calc(env(safe-area-inset-top, 0px) + 20px)", paddingBottom: "calc(env(safe-area-inset-bottom, 0px) + 20px)" }}>
        <div className="mb-6 flex items-center justify-between">
          <Logo />
          <button type="button" onClick={onClose} aria-label="Close menu" className="rounded-full p-2 hover:bg-surface-2"><X size={20} /></button>
        </div>
        <nav className="flex flex-col gap-1">
          {items.map((i) => (
            <Link key={i.to} to={i.to} onClick={onClose} className="flex items-center gap-3 rounded-xl px-3 py-3 text-[15px] font-medium hover:bg-surface-2">
              <i.icon size={20} className="text-brand" /> {i.label}
            </Link>
          ))}
          <SignOutAction />
        </nav>
        <p className="mt-auto text-xs text-muted">Central Mindanao University · Musuan, Bukidnon</p>
      </aside>
    </dialog>
  );
}

/** Detail screens: back button header, no bottom nav. */
export function DetailScreen({ title, children, action, footer }: { title: string; children: React.ReactNode; action?: React.ReactNode; footer?: React.ReactNode }) {
  const nav = useNavigate();
  return (
    <div className="flex min-h-full flex-col">
      <header className="sticky top-0 z-30 border-b border-border/70 bg-bg/90 backdrop-blur-md" style={{ paddingTop: "env(safe-area-inset-top, 0px)" }}>
        <div className="mx-auto flex h-14 w-full max-w-2xl items-center gap-2 px-2">
          <button type="button" onClick={() => slideTransition(() => (window.history.length > 1 ? nav(-1) : nav("/")), "backward")} aria-label="Back" className="flex h-11 w-11 items-center justify-center rounded-full hover:bg-surface-2"><ArrowLeft size={22} /></button>
          <h1 className="min-w-0 flex-1 truncate text-lg font-bold">{title}</h1>
          {action}
        </div>
        <OfflineBar />
      </header>
      <main className={cn("mx-auto w-full max-w-2xl flex-1", footer ? "pb-24" : "pb-10")}>{children}</main>
      {footer && (
        <div className="workspace-footer fixed inset-x-0 bottom-0 z-30 border-t border-border bg-surface" style={{ paddingBottom: "env(safe-area-inset-bottom, 0px)" }}>
          <div className="mx-auto max-w-2xl px-4 py-3">{footer}</div>
        </div>
      )}
    </div>
  );
}

export function SectionTitle({ children, to, linkLabel = "See all" }: { children: React.ReactNode; to?: string; linkLabel?: string }) {
  return (
    <div className="flex items-baseline justify-between px-4 pb-2 pt-6">
      <h2 className="text-[17px] font-bold">{children}</h2>
      {to && <Link to={to} className="text-sm font-medium text-brand">{linkLabel}</Link>}
    </div>
  );
}
