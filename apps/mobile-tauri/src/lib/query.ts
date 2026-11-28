import { QueryClient } from "@tanstack/react-query";
import { createSyncStoragePersister } from "@tanstack/query-sync-storage-persister";
import { ApiError } from "./api";
import { hostedDemo } from "./environment";

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      gcTime: 7 * 24 * 3600_000,
      retry: (n, e) => !(e instanceof ApiError && (e.status === 0 || (e.status >= 400 && e.status < 500))) && n < 2,
      networkMode: "offlineFirst",
    },
    mutations: { networkMode: hostedDemo ? "always" : "online" },
  },
});

/** Only public reads are persisted in hosted mode; dashboard includes authenticated community content. */
export const OFFLINE_KEYS = new Set(["campus", "announcements", "announcement", "events", ...(hostedDemo ? ["event", "orgs", "org"] : ["dashboard"])]);

const getStorage = () => { try { return window.localStorage; } catch { return undefined; } };
export const persister = createSyncStoragePersister({
  storage: getStorage(),
  key: hostedDemo ? "sch-hosted-public-cache" : "sch-offline-cache",
  throttleTime: 2000,
});
