import type { Request, Response, NextFunction } from "express";
import { ZodError, type ZodType } from "zod";

export class HttpError extends Error {
  constructor(public status: number, public code: string, message: string, public fields?: Record<string, string>) {
    super(message);
  }
}

export const badRequest = (m: string, fields?: Record<string, string>) => new HttpError(400, "bad_request", m, fields);
export const unauthorized = (m = "Sign in to continue") => new HttpError(401, "unauthorized", m);
export const forbidden = (m = "You don't have permission to do that") => new HttpError(403, "forbidden", m);
export const notFound = (m = "Not found") => new HttpError(404, "not_found", m);
export const conflict = (m: string) => new HttpError(409, "conflict", m);

export function parse<T>(schema: ZodType<T>, data: unknown): T {
  const r = schema.safeParse(data);
  if (r.success) return r.data;
  throw zodToHttp(r.error);
}

function zodToHttp(e: ZodError) {
  const fields: Record<string, string> = {};
  for (const i of e.issues) fields[i.path.join(".") || "_"] ??= i.message;
  return badRequest(Object.values(fields)[0] ?? "Invalid input", fields);
}

export function errorHandler(err: any, _req: Request, res: Response, _next: NextFunction) {
  if (err instanceof HttpError) {
    return res.status(err.status).json({ error: { code: err.code, message: err.message, fields: err.fields } });
  }
  if (err instanceof ZodError) {
    const h = zodToHttp(err);
    return res.status(400).json({ error: { code: h.code, message: h.message, fields: h.fields } });
  }
  if (err?.code === "LIMIT_FILE_SIZE") return res.status(413).json({ error: { code: "file_too_large", message: "File is too large" } });
  if (err?.type === "entity.parse.failed") return res.status(400).json({ error: { code: "bad_json", message: "Malformed JSON body" } });
  // Postgres invalid uuid text representation
  if (err?.code === "22P02") return res.status(404).json({ error: { code: "not_found", message: "Not found" } });
  console.error(err);
  res.status(500).json({ error: { code: "server_error", message: "Something went wrong on our side. Try again." } });
}

/** Keyset cursor: base64("<iso>|<id>") */
export const encodeCursor = (createdAt: string | Date, id: string) =>
  Buffer.from(`${new Date(createdAt).toISOString()}|${id}`).toString("base64url");
export function decodeCursor(c: unknown): { at: string; id: string } | null {
  if (typeof c !== "string" || !c) return null;
  const [at, id] = Buffer.from(c, "base64url").toString().split("|");
  if (!at || !id || Number.isNaN(Date.parse(at))) return null;
  return { at, id };
}
export const pageSize = (v: unknown, def = 20) => Math.min(50, Math.max(1, Number(v) || def));
