import { pbkdf2, timingSafeEqual } from "node:crypto";

// Cloudflare's managed crypto rejects PBKDF2 above 100,000 rounds.
// The format records its rounds so legacy 600,000-round hashes remain verifiable
// on capable runtimes, while all new passwords use the hosted-compatible work factor.
const iterations = 100_000;
const encoder = new TextEncoder();
export const hex = (a: ArrayBuffer | Uint8Array) => Array.from(a instanceof Uint8Array ? a : new Uint8Array(a), n => n.toString(16).padStart(2, "0")).join("");
const unhex = (s: string) => Uint8Array.from(s.match(/../g) ?? [], n => Number.parseInt(n, 16));
// Keep the standard v1 format. No lower-cost fallback if the hosting runtime cannot run it.
function derive(password: string, salt: Uint8Array, rounds: number): Promise<Uint8Array> {
  return new Promise((resolve, reject) => pbkdf2(password, salt, rounds, 32, "sha256",
    (error, key) => error ? reject(error) : resolve(key)));
}
export async function hashPassword(password: string) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  return `pbkdf2-sha256-v1$${iterations}$${hex(salt)}$${hex(await derive(password, salt, iterations))}`;
}
export const dummyHash = `pbkdf2-sha256-v1$${iterations}$${"00".repeat(16)}$${"00".repeat(32)}`;
export async function sha256(value: string) { return hex(await crypto.subtle.digest("SHA-256", encoder.encode(value))); }
export const randomToken = () => hex(crypto.getRandomValues(new Uint8Array(32)));
export async function checkPassword(password: string, stored: string) {
  const match = /^pbkdf2-sha256-v1\$(100000|600000)\$([a-f0-9]{32})\$([a-f0-9]{64})$/.exec(stored);
  const rounds = Number(match?.[1] ?? iterations);
  let candidate: Uint8Array | null = null;
  try { candidate = await derive(password, unhex(match?.[2] ?? "00".repeat(16)), rounds); }
  catch (error) {
    // A hosted request cannot reproduce a legacy high-cost hash. Reject the
    // credential normally instead of turning an old account into a 500 response.
    if (!(error instanceof Error && error.name === "NotSupportedError")) throw error;
  }
  return !!candidate && timingSafeEqual(candidate, unhex(match?.[3] ?? "00".repeat(32))) && !!match;
}
