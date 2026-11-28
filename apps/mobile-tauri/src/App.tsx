import * as React from "react";
import { Navigate, Outlet, Route, Routes, useLocation } from "react-router-dom";
import { Spinner, useTheme } from "@scholarity/ui";
import { useAuth } from "./lib/auth";
import { LogoMark } from "./components/Logo";
import { BottomNav } from "./components/Shell";
import { Welcome, Login, Register, VerifyEmail, ForgotPassword, ResetPassword, Suspended } from "./pages/auth/AuthPages";
import { Home, Announcements, AnnouncementDetail, Calendar, EventDetail, Organizations, OrganizationDetail } from "./pages/Info";
import { Campus, LocationDetail, InfoDetail } from "./pages/Campus";
import { Community, PostDetail, ComposePost } from "./pages/Community";
import { Studebate, DebateDetail, NewDebate } from "./pages/Studebate";
import { Profile, EditProfile, Verification, SettingsPage, Notifications, OrgSubmissions, SubmitAnnouncement, SubmitEvent } from "./pages/Profile";

function Splash() {
  return (
    <div className="flex h-full flex-col items-center justify-center gap-4">
      <LogoMark size={64} />
      <Spinner className="text-brand" />
    </div>
  );
}

const TAB_ROUTES = new Set(["/", "/community", "/studebate", "/campus", "/profile"]);

function RequireAuth() {
  const { status, user } = useAuth();
  const loc = useLocation();
  if (status === "loading") return <Splash />;
  if (status === "guest") return <Navigate to="/welcome" replace state={{ from: loc.pathname }} />;
  if (user?.accountStatus === "suspended") return <Suspended />;
  return (
    <>
      <Outlet />
      {TAB_ROUTES.has(loc.pathname) && <BottomNav />}
    </>
  );
}

function GuestOnly() {
  const { status } = useAuth();
  if (status === "loading") return <Splash />;
  if (status === "authed") return <Navigate to="/" replace />;
  return <Outlet />;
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
  useTheme(); // keeps "system" theme in sync with the OS
  return (
    <>
      <ScrollTop />
      <Routes>
        <Route element={<GuestOnly />}>
          <Route path="/welcome" element={<Welcome />} />
          <Route path="/login" element={<Login />} />
          <Route path="/register" element={<Register />} />
          <Route path="/forgot" element={<ForgotPassword />} />
          <Route path="/reset" element={<ResetPassword />} />
        </Route>
        <Route element={<RequireAuth />}>
          <Route path="/" element={<Home />} />
          <Route path="/verify-email" element={<VerifyEmail />} />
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
