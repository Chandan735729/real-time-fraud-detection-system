// Validation + normalisation of the public FraudShield payload.
// Hand-rolled (no zod) to keep the serverless bundle tiny and error messages friendly.

import { randomUUID } from "node:crypto";
import { clockParts } from "@/lib/model/features";
import type { NormTxn, Source } from "@/lib/types";
import { parseUserAgent } from "./useragent";

/** Static FX table (to USD). The model works in USD; replace with a live feed in production. */
export const FX_TO_USD: Record<string, number> = {
  USD: 1, EUR: 1.08, GBP: 1.27, INR: 0.012, AUD: 0.65, CAD: 0.73, JPY: 0.0067, SGD: 0.74, AED: 0.272,
  CNY: 0.14, BRL: 0.18, MXN: 0.055, ZAR: 0.055, NGN: 0.00065, CHF: 1.12, SEK: 0.095, NZD: 0.6, HKD: 0.128,
  IDR: 0.000063, PHP: 0.0175, THB: 0.028, MYR: 0.21, PKR: 0.0036, BDT: 0.0084, LKR: 0.0033, NPR: 0.0075,
};

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);

function str(v: unknown, max = 128): string | undefined {
  if (v === undefined || v === null) return undefined;
  if (typeof v !== "string" && typeof v !== "number") return undefined;
  // strip control characters, trim, cap length
  // eslint-disable-next-line no-control-regex
  const s = String(v).replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(0, max);
  return s || undefined;
}
const cc = (v: unknown) => {
  const s = str(v, 3)?.toUpperCase();
  return s && /^[A-Z]{2}$/.test(s) ? s : undefined;
};
const num = (v: unknown): number | undefined => (typeof v === "number" && Number.isFinite(v) ? v : undefined);

export type NormResult = { ok: true; txn: NormTxn } | { ok: false; errors: string[] };

export function toUsd(amount: number, currency: string): number | null {
  const r = FX_TO_USD[currency.toUpperCase()];
  return r === undefined ? null : Math.round(amount * r * 100) / 100;
}

export function normalizeApiInput(body: unknown, source: Source = "api"): NormResult {
  const errors: string[] = [];
  if (!isObj(body)) return { ok: false, errors: ["body must be a JSON object"] };

  const amount = num(body.amount);
  if (amount === undefined || amount <= 0 || amount > 1e9) errors.push("amount: required, positive number (major units, e.g. 129.99)");
  const currency = (str(body.currency, 3) ?? "USD").toUpperCase();
  if (!(currency in FX_TO_USD)) errors.push(`currency: unsupported "${currency}" (supported: ${Object.keys(FX_TO_USD).join(", ")})`);

  const card = isObj(body.card) ? body.card : {};
  const cardId = str(card.id, 80);
  if (!cardId) errors.push("card.id: required - a stable card fingerprint / token (never send the raw PAN)");

  let ts = Date.now() / 1000;
  if (body.timestamp !== undefined) {
    const t = typeof body.timestamp === "number" ? (body.timestamp > 1e12 ? body.timestamp / 1000 : body.timestamp) : Date.parse(String(body.timestamp)) / 1000;
    if (!Number.isFinite(t) || t < 946684800 || t > Date.now() / 1000 + 86400 * 2) errors.push("timestamp: must be ISO-8601 or unix seconds, not in the far future");
    else ts = t;
  }
  if (errors.length) return { ok: false, errors };

  const customer = isObj(body.customer) ? body.customer : {};
  const merchant = isObj(body.merchant) ? body.merchant : {};
  const device = isObj(body.device) ? body.device : {};
  const geoIn = isObj(body.geo) ? body.geo : undefined;
  const billing = isObj(body.billing) ? body.billing : {};
  const recipient = isObj(body.recipient) ? body.recipient : {};

  let geo: NormTxn["geo"];
  if (geoIn) {
    const lat = num(geoIn.lat);
    const lon = num(geoIn.lon);
    if (lat !== undefined && lon !== undefined && Math.abs(lat) <= 90 && Math.abs(lon) <= 180) {
      geo = { lat, lon, country: cc(geoIn.country), city: str(geoIn.city, 60) };
    }
  }
  const tz = num(body.tz_offset_minutes) ?? 0;
  const email = str(customer.email, 120)?.toLowerCase();
  // account age: explicit days, or derived from the customer's sign-up time
  let accountAgeDays: number | undefined;
  const ageIn = num(customer.account_age_days);
  if (ageIn !== undefined && ageIn >= 0) accountAgeDays = Math.floor(ageIn);
  else if (customer.created_at !== undefined) {
    const c = typeof customer.created_at === "number" ? (customer.created_at > 1e12 ? customer.created_at / 1000 : customer.created_at) : Date.parse(String(customer.created_at)) / 1000;
    if (Number.isFinite(c) && c <= ts) accountAgeDays = Math.floor((ts - c) / 86400);
  }
  const rEmail = str(recipient.email, 120)?.toLowerCase();
  const ua = parseUserAgent(str(device.user_agent, 512));
  const devType = str(device.type, 12)?.toLowerCase() ?? ua.type;

  const txn: NormTxn = {
    id: str(body.transaction_id, 64) ?? `txn_${randomUUID().replace(/-/g, "").slice(0, 20)}`,
    ts,
    tzOffsetMin: Math.max(-840, Math.min(840, tz)),
    amount: amount as number,
    currency,
    amountUsd: toUsd(amount as number, currency) as number,
    cardId: cardId as string,
    cardNetwork: normNetwork(str(card.network, 24)),
    cardType: str(card.type, 12)?.toLowerCase(),
    cardCountry: cc(card.country),
    customerId: str(customer.id, 80),
    accountAgeDays,
    email,
    recipientEmail: rEmail,
    merchantId: str(merchant.id, 80),
    merchantCategory: str(merchant.category, 40)?.toLowerCase().replace(/\s+/g, "_"),
    merchantCountry: cc(merchant.country),
    deviceId: str(device.id, 80),
    deviceType: devType === "mobile" || devType === "desktop" ? devType : devType === "tablet" ? "mobile" : undefined,
    deviceOs: str(device.os, 60) ?? ua.os,
    deviceBrowser: str(device.browser, 60) ?? ua.browser,
    deviceScreen: str(device.screen, 20),
    deviceModel: str(device.model, 80) ?? ua.model,
    ip: str(device.ip, 45),
    geo,
    billingCountry: cc(billing.country),
    shippingCountry: cc(recipient.country),
    channel: str(body.channel, 24)?.toLowerCase(),
    source,
  };
  return { ok: true, txn };
}

export function normNetwork(n?: string): string | undefined {
  if (!n) return undefined;
  const s = n.toLowerCase();
  if (s.includes("amex") || s.includes("american")) return "american express";
  if (s.includes("master") || s === "mc") return "mastercard";
  if (s.includes("visa")) return "visa";
  if (s.includes("discover") || s.includes("diners")) return "discover";
  return s; // rupay, unionpay, jcb... -> model "other"
}

export function localClock(t: NormTxn) {
  return clockParts(t.ts, t.tzOffsetMin);
}
