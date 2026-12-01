import { scoreTransaction } from "@/lib/engine/score";
import { normalizeApiInput } from "@/lib/adapters/generic";
import { apiError, authenticate, json, publicResult, rateLimit, readJson } from "@/lib/http";
import { getStore } from "@/lib/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * POST /api/v1/score
 * Real-time risk decision for one payment. Call it BEFORE you capture / fulfil the payment.
 */
export async function POST(req: Request) {
  const auth = authenticate(req);
  if (!auth.ok) return auth.res;
  const rl = rateLimit(`score:${auth.key}`);
  if (!rl.ok) return apiError(429, "rate_limited", "Too many requests", { retry_after_ms: Math.ceil(rl.resetMs) });

  const body = await readJson(req);
  if (!body.ok) return body.res;
  const norm = normalizeApiInput(body.body, "api");
  if (!norm.ok) return apiError(422, "validation_failed", "Request body failed validation", { details: norm.errors });

  const explain = new URL(req.url).searchParams.get("explain") !== "false";
  const out = await scoreTransaction(norm.txn, getStore(), {
    idempotencyKey: req.headers.get("idempotency-key") ?? undefined,
    explain,
  });
  return json(publicResult(out.record, out.replayed, explain), out.replayed ? 200 : 201, {
    "X-RateLimit-Remaining": String(rl.remaining),
    "X-Model-Version": out.result.modelVersion,
  });
}
