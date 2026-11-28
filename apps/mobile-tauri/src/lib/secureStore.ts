/**
 * Secret storage for the refresh token.
 * - Inside Tauri: encrypted Stronghold vault in the app data dir.
 * - Plain browser (vite dev): localStorage, so the UI can be developed without a device.
 */
import { hostedDemo } from "./environment";

const isTauri = !hostedDemo && typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
const prefix = hostedDemo ? "sch:hosted:" : "sch:";
const CLIENT = "scholarity";

// shortcut: vault password is app-constant, protection relies on the OS app sandbox + Stronghold encryption at rest;
// upgrade to a key from Android Keystore / iOS Keychain when a stable Tauri v2 keychain plugin is adopted.
const VAULT_PASSWORD = "scholarity-cmu-vault-v1";

type Store = { get(k: string): Promise<string | null>; set(k: string, v: string): Promise<void>; del(k: string): Promise<void> };

let storePromise: Promise<Store> | null = null;

async function strongholdStore(): Promise<Store> {
  const { Stronghold } = await import("@tauri-apps/plugin-stronghold");
  const { appDataDir } = await import("@tauri-apps/api/path");
  const sh = await Stronghold.load(`${await appDataDir()}/session.hold`, VAULT_PASSWORD);
  let client;
  try { client = await sh.loadClient(CLIENT); } catch { client = await sh.createClient(CLIENT); }
  const s = client.getStore();
  return {
    async get(k) {
      const v = await s.get(k);
      return v && v.length ? new TextDecoder().decode(new Uint8Array(v)) : null;
    },
    async set(k, v) {
      await s.insert(k, Array.from(new TextEncoder().encode(v)));
      await sh.save();
    },
    async del(k) {
      try { await s.remove(k); await sh.save(); } catch { /* missing key */ }
    },
  };
}

const localStore: Store = {
  async get(k) { try { return localStorage.getItem(`${prefix}${k}`); } catch { return null; } },
  async set(k, v) { try { localStorage.setItem(`${prefix}${k}`, v); } catch { /* storage unavailable */ } },
  async del(k) { try { localStorage.removeItem(`${prefix}${k}`); } catch { /* storage unavailable */ } },
};

function store() {
  storePromise ??= isTauri ? strongholdStore().catch((e) => { console.error("Stronghold unavailable, using memory-only session", e); return memStore(); }) : Promise.resolve(localStore);
  return storePromise;
}

function memStore(): Store {
  const m = new Map<string, string>();
  return { async get(k) { return m.get(k) ?? null; }, async set(k, v) { m.set(k, v); }, async del(k) { m.delete(k); } };
}

export const secureStore = {
  get: async (k: string) => (await store()).get(k),
  set: async (k: string, v: string) => (await store()).set(k, v),
  del: async (k: string) => (await store()).del(k),
  isTauri,
};
