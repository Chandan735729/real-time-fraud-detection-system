import { resolveCase, type Resolution } from "@/lib/engine/cases";
import { apiError, json, readJson, sameOrigin } from "@/lib/http";
import { getStore } from "@/lib/store";
import { SESSION_COOKIE, readCookie, verifySession } from "@/lib/session";

export const dynamic = "force-dynamic";

export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const store = getStore();
  const rec = await store.getRecord(decodeURIComponent(id));
  if (!rec) return apiError(404, "not_found", "Transaction not found");
  const p = await store.getProfile(rec.txn.cardId);
  return json({
    record: rec,
    cardProfile: p ? { n: p.n, firstTs: p.firstTs, lastTs: p.lastTs, avgUsd: p.n ? p.amtSum / p.n : 0, maxUsd: p.amtMax, devices: p.devices.length, countries: p.countries } : null,
  });
}

export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  if (!sameOrigin(req)) return apiError(403, "forbidden", "Cross-origin request blocked");
  const body = await readJson(req);
  if (!body.ok) return body.res;
  const b = body.body as { action?: Resolution; note?: string; by?: string };
  if (!b.action || !["confirm_fraud", "mark_legit", "note"].includes(b.action)) {
    return apiError(422, "validation_failed", "action must be confirm_fraud | mark_legit | note");
  }
  const { id } = await ctx.params;
  // the signed-in analyst is recorded on the label (falls back to the client-supplied name in demo mode)
  const sessionUser = await verifySession(readCookie(req.headers.get("cookie"), SESSION_COOKIE));
  const rec = await resolveCase(getStore(), decodeURIComponent(id), b.action, (sessionUser ?? b.by ?? "analyst").slice(0, 40), b.note);
  if (!rec) return apiError(404, "not_found", "Transaction not found");
  return json({ record: rec });
}
