// Console sessions: a signed, expiring token in an HttpOnly cookie. Web Crypto only, so it runs in the
// request proxy as well as in route handlers. Enabled by setting CONSOLE_PASSWORD; without it the console
// runs in open demo mode (the public demo deployment).

export const SESSION_COOKIE = "fs_session";
export const SESSION_HOURS = 12;

export const consoleAuthEnabled = () => !!(process.env.CONSOLE_PASSWORD ?? "").trim();

function secret(): string {
  // a dedicated SESSION_SECRET is best; otherwise derive from the password (changing it logs everyone out)
  return process.env.SESSION_SECRET || `fs-session:${process.env.CONSOLE_PASSWORD ?? ""}`;
}

const enc = new TextEncoder();
const hex = (buf: ArrayBuffer) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");

async function hmac(data: string): Promise<string> {
  const key = await crypto.subtle.importKey("raw", enc.encode(secret()), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return hex(await crypto.subtle.sign("HMAC", key, enc.encode(data)));
}

/** constant-time string comparison */
export function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}

export async function createSession(user = "analyst"): Promise<string> {
  const exp = Math.floor(Date.now() / 1000) + SESSION_HOURS * 3600;
  const body = `${encodeURIComponent(user)}.${exp}`;
  return `${body}.${await hmac(body)}`;
}

/** returns the user name for a valid, unexpired session token, else null */
export async function verifySession(token?: string | null): Promise<string | null> {
  if (!token) return null;
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  const [user, exp, sig] = parts;
  if (!/^\d+$/.test(exp) || Number(exp) < Date.now() / 1000) return null;
  const expect = await hmac(`${user}.${exp}`);
  return safeEqual(sig, expect) ? decodeURIComponent(user) : null;
}

export function readCookie(header: string | null, name: string): string | null {
  if (!header) return null;
  for (const part of header.split(";")) {
    const [k, ...v] = part.trim().split("=");
    if (k === name) return v.join("=");
  }
  return null;
}
