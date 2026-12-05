// Stripe webhook adapter.
// Signature header: Stripe-Signature: t=<unix>,v1=<hex>; v1 = HMAC_SHA256(`${t}.${rawBody}`, endpoint_secret).
// Amounts are in the smallest currency unit (cents). Zero-decimal currencies (JPY...) are handled.

import { createHmac, timingSafeEqual } from "node:crypto";
import { normalizeApiInput, type NormResult } from "./generic";

const ZERO_DECIMAL = new Set(["jpy", "krw", "vnd", "clp", "pyg", "ugx", "xaf", "xof"]);

export function verifyStripe(rawBody: string, header: string | null, secret: string, toleranceSec = 300): boolean {
  if (!header) return false;
  const parts = Object.fromEntries(header.split(",").map((kv) => kv.split("=") as [string, string]));
  const t = Number(parts.t);
  if (!Number.isFinite(t) || Math.abs(Date.now() / 1000 - t) > toleranceSec) return false;
  const expected = createHmac("sha256", secret).update(`${t}.${rawBody}`).digest("hex");
  const given = header
    .split(",")
    .filter((kv) => kv.startsWith("v1="))
    .map((kv) => kv.slice(3));
  return given.some((g) => g.length === expected.length && timingSafeEqual(Buffer.from(g), Buffer.from(expected)));
}

export const STRIPE_EVENTS = new Set(["payment_intent.created", "payment_intent.succeeded", "charge.succeeded", "charge.pending"]);

interface StripeObj {
  id?: string;
  amount?: number;
  currency?: string;
  created?: number;
  receipt_email?: string;
  customer?: string;
  metadata?: Record<string, string>;
  payment_method_details?: { card?: { brand?: string; funding?: string; country?: string; fingerprint?: string } };
  billing_details?: { email?: string; address?: { country?: string } };
  shipping?: { address?: { country?: string } };
  outcome?: { risk_level?: string };
}

export function fromStripe(evt: unknown): NormResult {
  const e = evt as { type?: string; data?: { object?: StripeObj } };
  const o = e?.data?.object;
  if (!o || typeof o.amount !== "number") return { ok: false, errors: ["data.object.amount missing"] };
  const cur = (o.currency ?? "usd").toLowerCase();
  const major = ZERO_DECIMAL.has(cur) ? o.amount : o.amount / 100;
  const card = o.payment_method_details?.card;
  const md = o.metadata ?? {};
  return normalizeApiInput(
    {
      transaction_id: o.id,
      timestamp: o.created,
      amount: major,
      currency: cur.toUpperCase(),
      card: { id: card?.fingerprint ? `stp_${card.fingerprint}` : o.customer ? `stp_${o.customer}` : o.id, network: card?.brand, type: card?.funding, country: card?.country },
      customer: { id: o.customer, email: o.receipt_email ?? o.billing_details?.email, account_age_days: md.account_age_days ? Number(md.account_age_days) : undefined, created_at: md.customer_created_at },
      merchant: { category: md.category },
      device: { id: md.device_id, type: md.device_type, ip: md.ip, user_agent: md.user_agent, os: md.os, browser: md.browser, screen: md.screen, model: md.device_model },
      billing: { country: o.billing_details?.address?.country },
      recipient: { country: o.shipping?.address?.country },
    },
    "stripe",
  );
}
