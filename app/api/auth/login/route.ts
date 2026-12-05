import { apiError, json, rateLimit, readJson, sameOrigin } from "@/lib/http";
import { SESSION_COOKIE, SESSION_HOURS, consoleAuthEnabled, createSession, safeEqual } from "@/lib/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  if (!consoleAuthEnabled()) return json({ ok: true, mode: "demo" });
  if (!sameOrigin(req)) return apiError(403, "forbidden", "Cross-origin request blocked");
  // brute-force throttle: 8 attempts / 10 minutes per client address (per instance)
  const ip = (req.headers.get("x-forwarded-for") ?? "local").split(",")[0].trim();
  const rl = rateLimit(`login:${ip}`, 8, 10 * 60_000);
  if (!rl.ok) return apiError(429, "too_many_attempts", "Too many sign-in attempts, try again later");
  const body = await readJson(req, 4_000);
  if (!body.ok) return body.res;
  const b = body.body as { password?: string; user?: string };
  const expected = (process.env.CONSOLE_PASSWORD ?? "").trim();
  if (typeof b.password !== "string" || !safeEqual(b.password, expected)) {
    await new Promise((r) => setTimeout(r, 400)); // slow down guessing
    return apiError(401, "bad_credentials", "Wrong password");
  }
  const user = (typeof b.user === "string" && b.user.trim() ? b.user.trim() : "analyst").slice(0, 40);
  const token = await createSession(user);
  const res = json({ ok: true, user });
  res.cookies.set(SESSION_COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: SESSION_HOURS * 3600,
  });
  return res;
}
