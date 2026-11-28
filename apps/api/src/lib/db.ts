import { readFileSync, readdirSync, mkdirSync } from "node:fs";
import path from "node:path";
import { config, API_ROOT } from "./config.js";

export interface Queryable {
  query<T = any>(text: string, params?: unknown[]): Promise<{ rows: T[] }>;
}

interface Driver extends Queryable {
  exec(sql: string): Promise<unknown>;
  transaction<R>(fn: (tx: Queryable) => Promise<R>): Promise<R>;
  close(): Promise<void>;
}

let impl: Driver;

async function init() {
  if (config.databaseUrl) {
    const { default: pg } = await import("pg");
    const pool = new pg.Pool({ connectionString: config.databaseUrl, max: 10 });
    impl = {
      query: (t, p) => pool.query(t, p as any[]) as any,
      exec: (sql) => pool.query(sql),
      async transaction(fn) {
        const client = await pool.connect();
        try {
          await client.query("BEGIN");
          const r = await fn({ query: (t, p) => client.query(t, p as any[]) as any });
          await client.query("COMMIT");
          return r;
        } catch (e) {
          await client.query("ROLLBACK");
          throw e;
        } finally {
          client.release();
        }
      },
      close: () => pool.end(),
    };
  } else {
    // Embedded Postgres (WASM) for local dev/tests when no DATABASE_URL is configured.
    const { PGlite } = await import("@electric-sql/pglite");
    if (!config.pgliteDir.startsWith("memory")) mkdirSync(config.pgliteDir, { recursive: true });
    const lite = await PGlite.create(config.pgliteDir);
    impl = {
      query: (t, p) => lite.query(t, p as any[]) as any,
      exec: (sql) => lite.exec(sql),
      transaction: (fn) => lite.transaction((tx) => fn({ query: (t, p) => tx.query(t, p as any[]) as any })),
      close: () => lite.close(),
    };
  }
}

export const ready = init();

export const db: Queryable = {
  async query(text, params) {
    await ready;
    return impl.query(text, params);
  },
};

export async function tx<R>(fn: (q: Queryable) => Promise<R>): Promise<R> {
  await ready;
  return impl.transaction(fn);
}

export async function one<T = any>(text: string, params?: unknown[], q: Queryable = db): Promise<T | undefined> {
  return (await q.query<T>(text, params)).rows[0];
}

export async function many<T = any>(text: string, params?: unknown[], q: Queryable = db): Promise<T[]> {
  return (await q.query<T>(text, params)).rows;
}

/** Runs every db/*.sql file in order. Files are idempotent (IF NOT EXISTS). */
export async function migrate() {
  await ready;
  const dir = path.join(API_ROOT, "db");
  for (const f of readdirSync(dir).filter((f) => f.endsWith(".sql")).sort()) {
    await impl.exec(readFileSync(path.join(dir, f), "utf8"));
  }
}

export async function closeDb() {
  await ready;
  await impl.close();
}
