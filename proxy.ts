// Request gate for the analyst console (Next.js 16 "proxy", formerly middleware).
// - CONSOLE_PASSWORD unset  -> open demo mode, nothing is blocked.
// - CONSOLE_PASSWORD set    -> every console page and /api/console/* requires a valid session.
// The merchant API (/api/v1/*) is never gated here: it uses API keys / webhook signatures instead.

import { NextResponse, type NextRequest } from "next/server";
import { SESSION_COOKIE, consoleAuthEnabled, verifySession } from "@/lib/session";

const PUBLIC = [/^\/login$/, /^\/api\/auth\//, /^\/api\/v1\//, /^\/_next\//, /^\/favicon/, /^\/robots\.txt$/];

export async function proxy(req: NextRequest) {
  if (!consoleAuthEnabled()) return NextResponse.next();
  const { pathname, search } = req.nextUrl;
  if (PUBLIC.some((r) => r.test(pathname))) return NextResponse.next();
  const user = await verifySession(req.cookies.get(SESSION_COOKIE)?.value);
  if (user) return NextResponse.next();
  if (pathname.startsWith("/api/")) {
    return NextResponse.json({ error: { code: "unauthenticated", message: "Sign in to the console first" } }, { status: 401 });
  }
  const url = req.nextUrl.clone();
  url.pathname = "/login";
  url.search = `?next=${encodeURIComponent(pathname + search)}`;
  return NextResponse.redirect(url);
}

export const config = { matcher: ["/((?!_next/static|_next/image).*)"] };
