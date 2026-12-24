/**
 * Hasła i tokeny bez zależności — wyłącznie Web Crypto.
 *
 * - Hasło: PBKDF2-SHA256 z losową 16-bajtową solą. Workers pozwalają na
 *   najwyżej 100 000 iteracji, więc tyle używamy.
 * - Token: `<payload base64url>.<HMAC-SHA256 base64url>`, payload to
 *   { r: pokój, exp: koniec ważności w ms }. Ważny 24 h.
 */
const PBKDF2_ITERATIONS = 100_000;
export const TOKEN_TTL_MS = 24 * 60 * 60 * 1000;

const enc = new TextEncoder();

export function toB64url(bytes: Uint8Array): string {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function fromB64url(s: string): Uint8Array {
  const b = atob(s.replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(b, (c) => c.charCodeAt(0));
}

export async function hashPassword(password: string, salt: Uint8Array): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey("raw", enc.encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt, iterations: PBKDF2_ITERATIONS }, key, 256);
  return new Uint8Array(bits);
}

/** Porównanie w stałym czasie, żeby nie zdradzać długości wspólnego prefiksu. */
export function equalBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

const hmacKey = (secret: string) =>
  crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);

export async function signToken(secret: string, room: string, now = Date.now()) {
  const exp = now + TOKEN_TTL_MS;
  const payload = toB64url(enc.encode(JSON.stringify({ r: room, exp })));
  const sig = new Uint8Array(await crypto.subtle.sign("HMAC", await hmacKey(secret), enc.encode(payload)));
  return { token: `${payload}.${toB64url(sig)}`, expiresAt: exp };
}

/** true tylko dla tokenu z poprawnym podpisem, dla tego pokoju i niewygasłego. */
export async function verifyToken(secret: string, token: string | null, room: string, now = Date.now()): Promise<boolean> {
  if (!token) return false;
  const [payload, sig] = token.split(".");
  if (!payload || !sig) return false;
  try {
    const ok = await crypto.subtle.verify("HMAC", await hmacKey(secret), fromB64url(sig), enc.encode(payload));
    if (!ok) return false;
    const data = JSON.parse(new TextDecoder().decode(fromB64url(payload))) as { r?: string; exp?: number };
    return data.r === room && typeof data.exp === "number" && data.exp > now;
  } catch {
    return false;
  }
}
