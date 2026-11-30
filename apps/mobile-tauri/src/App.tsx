import * as React from "react";
import { Navigate, Outlet, Route, Routes, useLocation } from "react-router-dom";
import { Spinner, useTheme } from "@scholarity/ui";
import { useAuth } from "./lib/auth";
import { hostedDemo, themeKey } from "./lib/environment";
import { LogoMark } from "./components/Logo";
import { BottomNav, WorkspaceNav } from "./components/Shell";
import { Welcome, Login, Register, VerifyEmail, ForgotPassword, ResetPassword, Suspended } from "./pages/auth/AuthPages";
import { Home, Announcements, AnnouncementDetail, Calendar, EventDetail, Organizations, OrganizationDetail } from "./pages/Info";
import { Campus, LocationDetail, InfoDetail } from "./pages/Campus";
import { Community, PostDetail, ComposePost } from "./pages/Community";
import { Studebate, DebateDetail, NewDebate } from "./pages/Studebate";
import { Profile, EditProfile, Verification, SettingsPage, Notifications, OrgSubmissions, SubmitAnnouncement, SubmitEvent } from "./pages/Profile";

const HostedAdmin = React.lazy(() => import("./HostedAdmin"));

function Splash() {
  return (
    <div className="flex h-full flex-col items-center justify-center gap-4">
      <LogoMark size={64} />
      <Spinner className="text-brand" />
    </div>
  );
}

const TAB_ROUTES = new Set(["/", "/community", "/studebate", "/campus", "/profile"]);
const publicDemoPath = /^(?:\/announcements|\/calendar|\/events|\/organizations|\/campus)(?:\/|$)/;

function RequireAuth() {
  const { status, user } = useAuth();
  const loc = useLocation();
  if (status === "loading") return <Splash />;
  if (status === "guest") {
    if (hostedDemo && publicDemoPath.test(loc.pathname)) return <><div className="flex justify-between px-5 py-3 text-sm"><a href="/welcome">Scholarity</a><a href="/login">Sign in</a></div><Outlet /></>;
    return <Navigate to="/welcome" replace state={{ from: loc.pathname }} />;
  }
  if (user?.accountStatus === "suspended") return <Suspended />;
  if (user?.role === "admin" && loc.pathname === "/") return <Navigate to="/admin" replace />;
  return (
    <div className="workspace min-h-dvh lg:pl-[var(--rail-width)]">
      <WorkspaceNav />
      <Outlet />
      {TAB_ROUTES.has(loc.pathname) && <div className="lg:hidden"><BottomNav /></div>}
    </div>
  );
}

function GuestOnly() {
  const { status } = useAuth();
  if (status === "loading") return <Splash />;
  if (status === "authed") return <Navigate to="/" replace />;
  return <Outlet />;
}

function AdminOnly() {
  const { status, user } = useAuth();
  if (status === "loading") return <Splash />;
  if (status === "guest") return <Navigate to="/login" replace />;
  if (user?.accountStatus === "suspended") return <Suspended />;
  if (user?.role !== "admin") return <Navigate to="/" replace />;
  return <React.Suspense fallback={<Splash />}><HostedAdmin /></React.Suspense>;
}

function RepOnly() {
  const { user } = useAuth();
  return user?.role === "org_rep" ? <Outlet /> : <Navigate to="/profile/verification" replace />;
}

function ScrollTop() {
  const { pathname } = useLocation();
  React.useEffect(() => { window.scrollTo(0, 0); }, [pathname]);
  return null;
}

export function App() {
  useTheme(themeKey); // keeps "system" theme in sync with the OS
  return (
    <>
      <ScrollTop />
      <Routes>
        <Route element={<GuestOnly />}>
          <Route path="/welcome" element={<Welcome />} />
          <Route path="/login" element={<Login />} />
          <Route path="/register" element={<Register />} />
          {!hostedDemo && <Route path="/forgot" element={<ForgotPassword />} />}
          {!hostedDemo && <Route path="/reset" element={<ResetPassword />} />}
        </Route>
        <Route path="/admin/*" element={<AdminOnly />} />
        <Route element={<RequireAuth />}>
          <Route path="/" element={<Home />} />
          <Route path="/verify-email" element={hostedDemo ? <Navigate to="/profile/verification" replace /> : <VerifyEmail />} />
          <Route path="/announcements" element={<Announcements />} />
          <Route path="/announcements/:id" element={<AnnouncementDetail />} />
          <Route path="/calendar" element={<Calendar />} />
          <Route path="/events/:id" element={<EventDetail />} />
          <Route path="/organizations" element={<Organizations />} />
          <Route path="/organizations/:id" element={<OrganizationDetail />} />
          <Route path="/campus" element={<Campus />} />
          <Route path="/campus/info/:slug" element={<InfoDetail />} />
          <Route path="/campus/:id" element={<LocationDetail />} />
          <Route path="/community" element={<Community />} />
          <Route path="/community/new" element={<ComposePost />} />
          <Route path="/community/:id" element={<PostDetail />} />
          <Route path="/community/:id/edit" element={<ComposePost />} />
          <Route path="/studebate" element={<Studebate />} />
          <Route path="/studebate/new" element={<NewDebate />} />
          <Route path="/studebate/:id" element={<DebateDetail />} />
          <Route path="/notifications" element={<Notifications />} />
          <Route path="/profile" element={<Profile />} />
          <Route path="/profile/edit" element={<EditProfile />} />
          <Route path="/profile/verification" element={<Verification />} />
          <Route path="/profile/settings" element={<SettingsPage />} />
          <Route element={<RepOnly />}>
            <Route path="/org" element={<OrgSubmissions />} />
            <Route path="/org/announce" element={<SubmitAnnouncement />} />
            <Route path="/org/event" element={<SubmitEvent />} />
          </Route>
        </Route>
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </>
  );
}
