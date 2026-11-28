import { AdminDashboard } from "../../admin-web/src/App";
import { configureSharedSession } from "../../admin-web/src/api";
import { useAuth } from "./lib/auth";
import { getAccessToken, refreshSession } from "./lib/api";

configureSharedSession({ getAccessToken, refresh: refreshSession });

export default function HostedAdmin() {
  const { user, logout } = useAuth();
  if (user?.role !== "admin" || user.accountStatus === "suspended") return null;
  return <AdminDashboard base="/admin" me={user} onLogout={logout} />;
}
