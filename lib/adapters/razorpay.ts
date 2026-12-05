// Razorpay webhook adapter.
// Docs: https://razorpay.com/docs/webhooks/  - signature header X-Razorpay-Signature =
// hex(HMAC_SHA256(raw_body, webhook_secret)).  Amounts are in the smallest unit (paise).

import { createHmac, timingSafeEqual } from "node:crypto";
import { normalizeApiInput, type NormResult } from "./generic";

export function verifyRazorpay(rawBody: string, signature: string | null, secret: string): boolean {
  if (!signature) return false;
  const expected = createHmac("sha256", secret).update(rawBody).digest("hex");
  const a = Buffer.from(expected);
  const b = Buffer.from(signature);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** Events we score: a payment that was created/authorized/captured. */
export const RAZORPAY_EVENTS = new Set(["payment.authorized", "payment.captured", "payment.created", "order.paid"]);

interface RzpPayment {
  id?: string;
  amount?: number;
  currency?: string;
  method?: string;
  email?: string;
  contact?: string;
  created_at?: number;
  card?: { id?: string; network?: string; type?: string; international?: boolean; issuer?: string };
  vpa?: string;
  bank?: string;
  notes?: Record<string, string> | unknown[];
  acquirer_data?: Record<string, unknown>;
}

export function fromRazorpay(evt: unknown): NormResult {
  const e = evt as { event?: string; payload?: { payment?: { entity?: RzpPayment } } };
  const p = e?.payload?.payment?.entity;
  if (!p || typeof p.amount !== "number") return { ok: false, errors: ["payload.payment.entity.amount missing"] };
  const notes = (p.notes && !Array.isArray(p.notes) ? p.notes : {}) as Record<string, string>;
  // For UPI / netbanking there is no card: key velocity on the payer handle or phone instead.
  const payer = p.card?.id ?? p.vpa ?? p.contact ?? p.email ?? p.id;
  return normalizeApiInput(
    {
      transaction_id: p.id,
      timestamp: p.created_at,
      amount: p.amount / 100,
      currency: p.currency ?? "INR",
      channel: p.method,
      card: {
        id: payer ? `rzp_${payer}` : undefined,
        network: p.card?.network,
        type: p.card?.type,
        country: p.card?.international ? undefined : "IN",
      },
      customer: { id: p.contact, email: p.email, account_age_days: notes.account_age_days ? Number(notes.account_age_days) : undefined, created_at: notes.customer_created_at },
      merchant: { category: notes.category, country: "IN" },
      device: { id: notes.device_id, type: notes.device_type, ip: notes.ip, user_agent: notes.user_agent, os: notes.os, browser: notes.browser, screen: notes.screen, model: notes.device_model },
      billing: { country: p.card?.international ? undefined : "IN" },
      tz_offset_minutes: 330,
    },
    "razorpay",
  );
}
