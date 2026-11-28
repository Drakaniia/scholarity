import { Hono, type Context } from "hono";
import { verificationRequestSchema } from "@scholarity/shared";
import { requireAuth } from "./auth.js";
import { batch, one, NOW, type Statement } from "./db.js";
import { bindings, type AppEnv } from "./env.js";
import { badRequest, boundedBody, conflict, forbidden, HttpError, notFound, parse } from "./http.js";
import { sha256 } from "./password.js";
import { rateLimit } from "./rate-limit.js";

const MAX = 800_000;
const PAYLOAD_LIMIT = 450_000_000;
// Leave 50 MB for core data plus 4 MB of margin for non-upload growth and SQLite pages.
const PHYSICAL_ADMISSION_LIMIT = 446_000_000;
const uploadLimit = rateLimit("upload", 60, 3600_000);
const full = () => new HttpError(507, "upload_storage_full", "Demo attachment storage is full. Try again after space is freed. You can still publish without an image.");
const tooLarge = () => new HttpError(413, "file_too_large", "Compress the file to 800 KB or smaller.");
export const mediaUrl = (id: string | null | undefined) => id ? `/api/media/${id}` : null;
export const mediaRouter = new Hono<AppEnv>();

function detect(bytes: Uint8Array, protectedFile: boolean) {
  const prefix = (...signature: number[]) => signature.every((byte, i) => bytes[i] === byte);
  if (prefix(0xff, 0xd8, 0xff)) return "image/jpeg";
  if (prefix(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return "image/png";
  if (prefix(0x52, 0x49, 0x46, 0x46) && bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50) return "image/webp";
  if (protectedFile && prefix(0x25, 0x50, 0x44, 0x46, 0x2d)) return "application/pdf";
  throw badRequest(protectedFile ? "Use a JPEG, PNG, WebP, or PDF" : "Use a JPEG, PNG, or WebP image");
}
async function form(c: Context<AppEnv>, limit: number) {
  const type = c.req.header("Content-Type");
  if (!type?.toLowerCase().startsWith("multipart/form-data;")) throw badRequest("Expected a file form");
  const data = await boundedBody(c.req.raw, limit);
  try { return await new Response(data, { headers: { "Content-Type": type } }).formData(); }
  catch { throw badRequest("Invalid upload form"); }
}
function demoPdf() {
  const text = "BT /F1 24 Tf 48 720 Td (SCHOLARITY DEMO ID) Tj 0 -42 Td (NOT A REAL ID) Tj 0 -42 Td /F1 14 Tf (Synthetic verification fixture for the class presentation.) Tj ET\n";
  const objects = ["<< /Type /Catalog /Pages 2 0 R >>", "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
    `<< /Length ${text.length} >>\nstream\n${text}endstream`, "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>"];
  let pdf = "%PDF-1.4\n";
  const offsets = objects.map((obj, i) => { const start = pdf.length; pdf += `${i+1} 0 obj\n${obj}\nendobj\n`; return start; });
  const xref = pdf.length;
  pdf += `xref\n0 6\n0000000000 65535 f \n${offsets.map(n => `${String(n).padStart(10,"0")} 00000 n \n`).join("")}trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Uint8Array.from(new TextEncoder().encode(pdf)).buffer;
}
// Fixed synthetic PNG with visible “DEMO ID / NOT A REAL ID” lettering.
function demoPng() {
  return Uint8Array.from(atob("iVBORw0KGgoAAAANSUhEUgAAAWgAAABoCAAAAAD5+TW9AAABzklEQVR4nO3aQW7DIBBA0Zyi979purJkIWZggPzU6v8bxw4G/Lrownm9Den17Q38l4SGEhpKaCihoYSGEhpKaCihoYSGEhpKaCihobrQP03R9eu7+5j2vDdPVDZ/ZZ6/mNBQQkMJDRVC986jh+yhZPOMGt33RGyhoYSGEhrqGHR2jOaNElro5YSGEhqqDH2v933vGM0bJbTQywkNJTTU0X+Go/FCNwl9PqGhhIYSGkpoKKGhhIby5SyU0FBCQwkN5Y8coYSGEhpKaCihoYSGEhpKaCihoYSGEhpKaCihoYSGEhpKaCihoYSGEhqq9LuOd/AOMHrXl7XzLnFm3ejaaK1s3Z13mEIX1hVa6LmHqD7wzLqPge5tMPsDVB6kel80PrqvOn53vzPzCn1gv0JPjt/dr9CT43f3uwWdHXcWXLlPaKG7572EPrBfoSfH7+53G/r6/Anotsr46nWhhRa68pxCPwn6fn4SunLf7PrV/c8mtNB7G4/GC11YcOU+oWHo7PPK/mcTWui9jWfjhRY67cjL2cqCKxvN4NpWxmfrRvPPznEl9GBdoYUeJ7R9LKGhhIYSGkpoKKGhhIYSGkpoKKGhhIYSGkpoKKGhhIb6BQG3v286ViOoAAAAAElFTkSuQmCC"), char => char.charCodeAt(0)).buffer;
}
async function stableId(owner: string, key: string | undefined) {
  if (!key) return crypto.randomUUID();
  if (!/^[a-f\d-]{36}$/i.test(key)) throw badRequest("Invalid upload key");
  const hex = await sha256(`${owner}:${key}`);
  return `${hex.slice(0,8)}-${hex.slice(8,12)}-4${hex.slice(13,16)}-8${hex.slice(17,20)}-${hex.slice(20,32)}`;
}
async function store(bytes: ArrayBuffer, id: string, owner: string, mime: string, protectedFile: boolean, after: Statement[] = []) {
  if (!bytes.byteLength || bytes.byteLength > MAX) throw tooLarge();
  const env = bindings();
  const configured = Number(env.DEMO_STORAGE_BUDGET);
  const limit = Number.isSafeInteger(configured) && configured > 0 ? Math.min(configured, PAYLOAD_LIMIT) : PAYLOAD_LIMIT;
  const overhead = bytes.byteLength + 32_768;
  for (let attempt = 0; attempt < 3; attempt++) {
    const sample = await env.DEMO_DB.prepare(`SELECT h.reserved_bytes,s.used_bytes FROM upload_headroom h CROSS JOIN media_storage s WHERE h.id=1 AND s.id=1`).all<{reserved_bytes:number; used_bytes:number}>();
    const snapshot = sample.results[0];
    const physical = sample.meta.size_after;

    if (!snapshot || !Number.isSafeInteger(physical) || physical <= 0 || physical + overhead > PHYSICAL_ADMISSION_LIMIT || snapshot.used_bytes + bytes.byteLength > limit) throw full();
    try {
      const result = await batch([
        // Monotone sequence ensures the measurement did not miss a concurrent upload. A skipped UPDATE gates the inserts.
        { sql: `UPDATE upload_headroom SET observed_size=?1, reserved_bytes=reserved_bytes+1, measured_at=${NOW}
          WHERE id=1 AND reserved_bytes=?2 AND EXISTS (SELECT 1 FROM media_storage WHERE id=1 AND used_bytes<=?3)
          RETURNING id`, params: [physical, snapshot.reserved_bytes, limit - bytes.byteLength] },
        { sql: `INSERT INTO media_files(id,uploader_id,purpose,mime_type,size_bytes,visibility)
          SELECT ?1,?2,?3,?4,?5,?6 WHERE changes()=1`, params: [id,owner,protectedFile ? "verification" : "image",mime,bytes.byteLength,protectedFile ? "protected" : "public"] },
        { sql: `INSERT INTO media_blobs(media_id,bytes) SELECT ?1,?2 WHERE changes()=1`, params: [id,bytes] },
        ...after,
      ]);
      if (result[0].results.length) return result;
    } catch (error) {
      const detail = String(error);
      if (detail.includes("upload_storage_full") || /SQLITE_FULL|database or disk is full/i.test(detail)) throw full();
      if (detail.includes("upload_too_large")) throw tooLarge();
      if (detail.includes("verification_requests.user_id")) throw conflict("You already have a request under review");
      throw error;
    }
  }
  throw new HttpError(409, "upload_retry", "Other uploads are in progress. Please retry your file.");
}
export async function assertOwnPublicMedia(id: string | null | undefined, userId: string, isAdmin = false) {
  if (!id) return;
  const row = await one(`SELECT m.uploader_id FROM media_files m JOIN media_blobs b ON b.media_id=m.id WHERE m.id=? AND m.visibility='public'`, [id]);
  if (!row || (!isAdmin && row.uploader_id !== userId)) throw badRequest("Invalid image reference");
}
mediaRouter.post("/media", requireAuth(), uploadLimit, async c => {
  const user = c.get("user");
  const data = await form(c, MAX + 8192);
  const file = data.get("file") as File | string | null;
  if (file === null || typeof file === "string" || data.getAll("file").length !== 1) throw badRequest("Attach one image");
  if (file.size > MAX) throw tooLarge();
  const bytes = await file.arrayBuffer();
  const mimeType = detect(new Uint8Array(bytes), false);
  const id = await stableId(user.id, c.req.header("Idempotency-Key"));
  const existing = () => one(`SELECT m.mime_type AS mimeType FROM media_files m JOIN media_blobs b ON b.media_id=m.id WHERE m.id=? AND m.uploader_id=? AND m.visibility='public'`, [id,user.id]);
  if (!(await existing())) {
    try { await store(bytes, id, user.id, mimeType, false); }
    catch (error) { if (!await existing()) throw error; }
  }
  return c.json({ id, mimeType: (await existing())?.mimeType ?? mimeType, url: mediaUrl(id) }, 201);
});
for (const path of ["/verification", "/verification-requests"]) {
  mediaRouter.post(path, requireAuth(), uploadLimit, async c => {
    const user = c.get("user");
    const data = await form(c, 8192);

    const fixture = data.get("fixture");
    if ((fixture !== "demo-id" && fixture !== "demo-id-image") || data.has("document")) throw badRequest("Choose a provided dummy ID. Do not upload a real document.");
    const fields = Object.fromEntries([...data].filter(([name]) => ["requestedRole", "organizationId", "position"].includes(name)));
    const b = parse(verificationRequestSchema, fields);
    if (b.requestedRole === "org_rep") {
      if (user.verificationStatus !== "verified") throw badRequest("Verify your student or alumni account first");
      if (!b.organizationId || !await one(`SELECT 1 FROM organizations WHERE id=? AND status='active'`, [b.organizationId])) throw badRequest("Choose an active organization");
    } else if (user.verificationStatus === "verified") throw badRequest("Your account is already verified");
    if (await one(`SELECT 1 FROM verification_requests WHERE user_id=? AND status='pending'`, [user.id])) throw conflict("You already have a request under review");
    const bytes = fixture === "demo-id-image" ? demoPng() : demoPdf();
    const id = crypto.randomUUID();
    const result = await store(bytes, id, user.id, detect(new Uint8Array(bytes), true), true, [
      { sql: `INSERT INTO verification_requests(user_id,requested_role_id,organization_id,position,document_media_id)
        SELECT ?1,(SELECT id FROM roles WHERE name=?2),?3,?4,?5 WHERE changes()=1 RETURNING id,status,created_at`, params: [user.id,b.requestedRole,b.organizationId ?? null,b.position ?? null,id] },
      { sql: `UPDATE users SET verification_status='pending',updated_at=${NOW} WHERE id=? AND ?<>'org_rep' AND changes()=1`, params: [user.id,b.requestedRole] },
    ]);
    return c.json(result[3].results[0], 201);
  });
}
function binary(row: {bytes:number[];mime_type:string}, isProtected: boolean) {
  return new Response(Uint8Array.from(row.bytes), { headers: {
    "Content-Type": row.mime_type, "X-Content-Type-Options": "nosniff",
    "Content-Disposition": "inline", "Cross-Origin-Resource-Policy": isProtected ? "same-origin" : "cross-origin",
    "Cache-Control": isProtected ? "private, no-store" : "public, max-age=60, must-revalidate",
  } });
}
mediaRouter.get("/media/protected/:id", requireAuth(), async c => {
  const { id, role } = c.get("user");
  const media = c.req.param("id");
  const row = await one(`SELECT m.mime_type,b.bytes FROM media_files m JOIN media_blobs b ON b.media_id=m.id
    WHERE m.id=? AND m.visibility='protected' AND (m.uploader_id=? OR ?='admin')`, [media,id,role]);
  if (!row) throw notFound();
  return binary(row, true);
});
mediaRouter.get("/media/:id", async c => {
  const row = await one(`SELECT m.mime_type,b.bytes FROM media_files m JOIN media_blobs b ON b.media_id=m.id WHERE m.id=?1 AND m.visibility='public' AND (
    EXISTS(SELECT 1 FROM posts WHERE media_id=?1 AND status='active') OR
    EXISTS(SELECT 1 FROM announcements WHERE banner_media_id=?1 AND status='published') OR
    EXISTS(SELECT 1 FROM events WHERE cover_media_id=?1 AND status='published') OR
    EXISTS(SELECT 1 FROM organizations WHERE logo_media_id=?1 AND status='active') OR
    EXISTS(SELECT 1 FROM campus_locations WHERE photo_media_id=?1) OR
    EXISTS(SELECT 1 FROM users WHERE avatar_media_id=?1 AND account_status='active'))`, [c.req.param("id")]);
  if (!row) throw notFound();
  return binary(row, false);
});
