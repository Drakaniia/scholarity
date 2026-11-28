import { secureStore } from "./secureStore";

/**
 * FCM device token bridge. The Rust side exposes `get_push_token`, which returns the token captured by the
 * native FCM integration (google-services.json on Android, APNs+FCM on iOS). Returns null in the browser
 * or before native push is wired up; the in-app Notification Center works regardless.
 */
export async function getPushToken(): Promise<{ token: string; platform: "android" | "ios" } | null> {
  if (!secureStore.isTauri) return null;
  const { invoke } = await import("@tauri-apps/api/core");
  const r = await invoke<{ token: string; platform: "android" | "ios" } | null>("get_push_token").catch(() => null);
  return r && r.token ? r : null;
}
