import crypto from "node:crypto";
import { writeFile, mkdir } from "node:fs/promises";
import path from "node:path";
import multer from "multer";
import { fileTypeFromBuffer } from "file-type";
import { LIMITS } from "@scholarity/shared";
import { config } from "./config.js";
import { db, one, type Queryable } from "./db.js";
import { badRequest } from "./http.js";

const IMAGE_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);

/** Memory storage: we inspect magic bytes before anything touches disk. */
export const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: LIMITS.pdfBytes, files: 1 } });

/**
 * Validates by magic bytes (never the client-supplied mimetype/filename) and stores under a UUID name.
 * PDFs are only accepted for protected verification documents.
 */
export async function saveUpload(
  file: Express.Multer.File | undefined,
  uploaderId: string,
  visibility: "public" | "protected",
  q: Queryable = db,
) {
  if (!file) throw badRequest("Attach a file");
  const ft = await fileTypeFromBuffer(file.buffer);
  const mime = ft?.mime;
  const isPdf = mime === "application/pdf";
  if (!mime || !(IMAGE_TYPES.has(mime) || (isPdf && visibility === "protected"))) {
    throw badRequest(visibility === "protected" ? "Upload a JPG, PNG, WEBP or PDF file" : "Upload a JPG, PNG or WEBP image");
  }
  if (!isPdf && file.size > LIMITS.imageBytes) throw badRequest("Images must be 5 MB or smaller");
  if (isPdf && file.size > LIMITS.pdfBytes) throw badRequest("PDFs must be 10 MB or smaller");

  const id = crypto.randomUUID();
  const rel = path.posix.join(visibility, `${id}.${ft!.ext}`);
  const abs = path.join(config.uploadsDir, rel);
  await mkdir(path.dirname(abs), { recursive: true });
  await writeFile(abs, file.buffer, { flag: "wx" });
  await q.query(
    `INSERT INTO media_files (id, uploader_id, storage_path, mime_type, size_bytes, visibility) VALUES ($1,$2,$3,$4,$5,$6)`,
    [id, uploaderId, rel, mime, file.size, visibility],
  );
  return { id, mimeType: mime, url: visibility === "public" ? mediaUrl(id) : null };
}

export const mediaUrl = (id: string | null | undefined) => (id ? `${config.publicBaseUrl}/api/media/${id}` : null);

/** Ensures a media id referenced in a body is the caller's own public upload. */
export async function assertOwnPublicMedia(mediaId: string | null | undefined, userId: string, isAdmin = false) {
  if (!mediaId) return;
  const m = await one(`SELECT uploader_id, visibility FROM media_files WHERE id=$1`, [mediaId]);
  if (!m || m.visibility !== "public" || (!isAdmin && m.uploader_id !== userId)) throw badRequest("Invalid image reference");
}

/** Resolve a stored relative path safely inside uploadsDir. */
export function resolveStorage(rel: string) {
  const abs = path.resolve(config.uploadsDir, rel);
  if (!abs.startsWith(path.resolve(config.uploadsDir) + path.sep)) throw badRequest("Invalid path");
  return abs;
}
