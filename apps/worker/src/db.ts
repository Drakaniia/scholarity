import { bindings } from "./env.js";

export type Statement = { sql: string; params?: unknown[] };
function statement(sql: string, params: unknown[] = []) {
  return bindings().DEMO_DB.prepare(sql.replace(/\$(\d+)/g, "?$1")).bind(...params.map(v => typeof v === "boolean" ? Number(v) : v));
}
export const db = {
  async query<T = any>(sql: string, params?: unknown[]) {
    return { rows: (await statement(sql, params).all<T>()).results };
  },
};
export async function one<T = any>(sql: string, params?: unknown[]): Promise<T | undefined> {
  return (await statement(sql, params).first<T>()) ?? undefined;
}
export async function many<T = any>(sql: string, params?: unknown[]) {
  return (await db.query<T>(sql, params)).rows;
}
export function batch<T = any>(entries: Statement[]) {
  return bindings().DEMO_DB.batch<T>(entries.map(({ sql, params }) => statement(sql, params)));
}
export const NOW = "strftime('%Y-%m-%dT%H:%M:%fZ','now')";
