import { createHmac, randomUUID } from "node:crypto";
import { apiError, DEMO_WEBHOOK_SECRET, json, readJson, sameOrigin } from "@/lib/http";
import { POST as razorpayHandler } from "@/app/api/v1/webhooks/razorpay/route";
import { POST as stripeHandler } from "@/app/api/v1/webhooks/stripe/route";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Builds a realistic, correctly SIGNED Razorpay / Stripe webhook and delivers it to our own webhook endpoint,
 * so the full integration path (signature check -> adapter -> scoring) can be demoed without a Razorpay/Stripe account.
 */
export async function POST(req: Request) {
  if (!sameOrigin(req)) return apiError(403, "forbidden", "Cross-origin request blocked");
  const body = await readJson(req);
  if (!body.ok) return body.res;
  const b = body.body as { provider?: string; profile?: string };
  const risky = b.profile === "suspicious";
  const now = Math.floor(Date.now() / 1000);
  const id = randomUUID().replace(/-/g, "").slice(0, 14);

  if (b.provider === "razorpay") {
    const secret = process.env.RAZORPAY_WEBHOOK_SECRET ?? DEMO_WEBHOOK_SECRET;
    const payload = {
      entity: "event",
      event: "payment.authorized",
      created_at: now,
      payload: {
        payment: {
          entity: {
            id: `pay_${id}`,
            amount: risky ? 24999900 : 149900,
            currency: "INR",
            method: "card",
            status: "authorized",
            email: risky ? `buyer${id.slice(0, 4)}@anonymous.com` : "priya.sharma@gmail.com",
            contact: "+919876543210",
            card: { id: risky ? `card_new_${id}` : "card_demo_priya", network: "Visa", type: "credit", international: risky },
            notes: { category: risky ? "gift_cards" : "grocery", device_type: risky ? "desktop" : "mobile" },
            created_at: now,
          },
        },
      },
    };
    const raw = JSON.stringify(payload);
    const headers = { "content-type": "application/json", "x-razorpay-signature": createHmac("sha256", secret).update(raw).digest("hex"), "x-razorpay-event-id": `evt_${id}` };
    const res = await razorpayHandler(new Request("http://internal/api/v1/webhooks/razorpay", { method: "POST", headers, body: raw }));
    return json({ delivered: { url: "/api/v1/webhooks/razorpay", headers: { ...headers, "x-razorpay-signature": headers["x-razorpay-signature"].slice(0, 16) + "…" }, body: payload }, status: res.status, response: await res.json() });
  }

  if (b.provider === "stripe") {
    const secret = process.env.STRIPE_WEBHOOK_SECRET ?? DEMO_WEBHOOK_SECRET;
    const payload = {
      id: `evt_${id}`,
      object: "event",
      type: "payment_intent.created",
      created: now,
      data: {
        object: {
          id: `pi_${id}`,
          object: "payment_intent",
          amount: risky ? 349900 : 4250,
          currency: "usd",
          created: now,
          receipt_email: risky ? `shop${id.slice(0, 4)}@guerrillamail.com` : "alex.m@gmail.com",
          customer: risky ? `cus_new_${id}` : "cus_demo_alex",
          payment_method_details: { card: { brand: "visa", funding: risky ? "credit" : "debit", country: risky ? "NG" : "US", fingerprint: risky ? `fp_${id}` : "fp_demo_alex" } },
          billing_details: { address: { country: risky ? "NG" : "US" } },
          metadata: { category: risky ? "electronics" : "restaurants", device_type: "desktop" },
        },
      },
    };
    const raw = JSON.stringify(payload);
    const t = now;
    const headers = { "content-type": "application/json", "stripe-signature": `t=${t},v1=${createHmac("sha256", secret).update(`${t}.${raw}`).digest("hex")}` };
    const res = await stripeHandler(new Request("http://internal/api/v1/webhooks/stripe", { method: "POST", headers, body: raw }));
    return json({ delivered: { url: "/api/v1/webhooks/stripe", headers: { ...headers, "stripe-signature": headers["stripe-signature"].slice(0, 28) + "…" }, body: payload }, status: res.status, response: await res.json() });
  }
  return apiError(422, "validation_failed", 'provider must be "razorpay" or "stripe"');
}
