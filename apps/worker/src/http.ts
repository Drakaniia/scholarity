import type { Context } from "hono";
import type { ZodType } from "zod";
import type { AppEnv } from "./env.js";

export class HttpError extends Error {
  constructor(public status: number, public code: string, message: string, public fields?: Record<string, string>) { super(message); }
}
export const badRequest = (m: string, fields?: Record<string, string>) => new HttpError(400, "bad_request", m, fields);
export const unauthorized = (m = "Sign in to continue") => new HttpError(401, "unauthorized", m);
export const forbidden = (m = "You don't have permission to do that") => new HttpError(403, "forbidden", m);
export const notFound = (m = "Not found") => new HttpError(404, "not_found", m);
export const conflict = (m: string) => new HttpError(409, "conflict", m);
export function parse<T>(schema: ZodType<T>, data: unknown): T {
  const result = schema.safeParse(data);
  if (result.success) return result.data;
  const fields: Record<string, string> = Object.create(null);
  for (const issue of result.error.issues) fields[issue.path.join(".") || "_"] ??= issue.message;
  throw badRequest(Object.values(fields)[0] ?? "Invalid input", fields);
}
export async function boundedBody(request: Request, limit: number): Promise<ArrayBuffer> {
  const tooLarge = () => new HttpError(413, "file_too_large", "Request is too large");
  if (Number(request.headers.get("content-length")) > limit) throw tooLarge();
  const reader = request.body?.getReader();
  if (!reader) return new ArrayBuffer(0);
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > limit) { await reader.cancel().catch(() => {}); throw tooLarge(); }
      chunks.push(value);
    }
  } finally { reader.releaseLock(); }
  if (chunks.length === 1) {
    const first = chunks[0];
    if (first.buffer instanceof ArrayBuffer && first.byteOffset === 0 && first.byteLength === first.buffer.byteLength) return first.buffer;
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) { out.set(chunk, offset); offset += chunk.byteLength; }
  return out.buffer;
}
export async function jsonBody(c: Context<AppEnv>) {
  const raw = await boundedBody(c.req.raw, 200_000);
  if (!raw.byteLength) return {};
  try { return JSON.parse(new TextDecoder().decode(raw)); }
  catch { throw new HttpError(400, "bad_json", "Malformed JSON body"); }
}
export const encodeCursor = (createdAt: Date | string, id: string) => btoa(`${new Date(createdAt).toISOString()}|${id}`).replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
export function decodeCursor(cursor: unknown) {
  if (typeof cursor !== "string" || cursor.length > 160) return null;
  try {
    const [at, id] = atob(cursor.replace(/-/g, "+").replace(/_/g, "/")).split("|");
    return at && id && !Number.isNaN(Date.parse(at)) ? { at: new Date(at).toISOString(), id } : null;
  } catch { return null; }
}
export const pageSize = (value: unknown, fallback = 20) => Math.min(50, Math.max(1, Math.floor(Number(value) || fallback)));
