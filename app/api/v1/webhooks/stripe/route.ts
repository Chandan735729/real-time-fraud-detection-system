import { scoreTransaction } from "@/lib/engine/score";
import { fromStripe, STRIPE_EVENTS, verifyStripe } from "@/lib/adapters/stripe";
import { apiError, DEMO_WEBHOOK_SECRET, json, publicResult, readJson } from "@/lib/http";
import { getStore } from "@/lib/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Point a Stripe webhook endpoint (Developers -> Webhooks) at this URL. */
export async function POST(req: Request) {
  const secret = process.env.STRIPE_WEBHOOK_SECRET ?? DEMO_WEBHOOK_SECRET;
  const body = await readJson(req, 256_000);
  if (!body.ok) return body.res;
  if (!verifyStripe(body.raw, req.headers.get("stripe-signature"), secret)) {
    return apiError(401, "bad_signature", "Stripe-Signature verification failed");
  }
  const evt = body.body as { type?: string; id?: string };
  if (!evt.type || !STRIPE_EVENTS.has(evt.type)) return json({ received: true, ignored: evt.type ?? null });
  const norm = fromStripe(body.body);
  if (!norm.ok) return apiError(422, "unmappable_event", "Could not map Stripe payload", { details: norm.errors });
  const out = await scoreTransaction(norm.txn, getStore(), { idempotencyKey: `stripe:${evt.id ?? norm.txn.id}` });
  return json({ received: true, provider: "stripe", ...publicResult(out.record, out.replayed, false), recommended_action: action(out.result.decision) });
}

const action = (d: string) => (d === "DECLINE" ? "cancel_payment_intent" : d === "REVIEW" ? "request_3ds_or_manual_review" : "capture");
