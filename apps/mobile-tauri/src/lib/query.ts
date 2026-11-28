import { QueryClient } from "@tanstack/react-query";
import { createSyncStoragePersister } from "@tanstack/query-sync-storage-persister";
import { ApiError } from "./api";

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      gcTime: 7 * 24 * 3600_000,
      retry: (n, e) => !(e instanceof ApiError && e.status >= 400 && e.status < 500) && n < 2,
      networkMode: "offlineFirst",
    },
    mutations: { networkMode: "online" },
  },
});

/** Only the campus guide and announcements are persisted for offline reading. */
export const OFFLINE_KEYS = new Set(["campus", "announcements", "announcement", "dashboard", "events"]);

export const persister = createSyncStoragePersister({
  storage: typeof window !== "undefined" ? window.localStorage : undefined,
  key: "sch-offline-cache",
  throttleTime: 2000,
});
