import { scoreTransaction } from "@/lib/engine/score";
import { fromRazorpay, RAZORPAY_EVENTS, verifyRazorpay } from "@/lib/adapters/razorpay";
import { apiError, DEMO_WEBHOOK_SECRET, json, publicResult, readJson } from "@/lib/http";
import { getStore } from "@/lib/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Point a Razorpay webhook (Dashboard -> Settings -> Webhooks) at this URL. */
export async function POST(req: Request) {
  const secret = process.env.RAZORPAY_WEBHOOK_SECRET ?? DEMO_WEBHOOK_SECRET;
  const body = await readJson(req, 256_000);
  if (!body.ok) return body.res;
  if (!verifyRazorpay(body.raw, req.headers.get("x-razorpay-signature"), secret)) {
    return apiError(401, "bad_signature", "X-Razorpay-Signature verification failed");
  }
  const evt = body.body as { event?: string };
  if (!evt.event || !RAZORPAY_EVENTS.has(evt.event)) return json({ received: true, ignored: evt.event ?? null });
  const norm = fromRazorpay(body.body);
  if (!norm.ok) return apiError(422, "unmappable_event", "Could not map Razorpay payload", { details: norm.errors });
  const out = await scoreTransaction(norm.txn, getStore(), { idempotencyKey: `rzp:${req.headers.get("x-razorpay-event-id") ?? norm.txn.id}` });
  return json({ received: true, provider: "razorpay", ...publicResult(out.record, out.replayed, false), recommended_action: action(out.result.decision) });
}

const action = (d: string) => (d === "DECLINE" ? "refund_or_cancel_payment" : d === "REVIEW" ? "hold_capture_for_manual_review" : "capture_payment");
