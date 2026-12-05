// Configurable rules + policy. Rules capture domain knowledge the statistical
// model cannot learn from a static dataset (impossible travel, blocklists, ...).

import type { CardProfile, NormTxn, Policy, RuleConfig, RuleHit } from "@/lib/types";
import { getModel } from "@/lib/model/gbdt";
import calibration from "@/model/engine_calibration.json";

/** Rule weights and engine thresholds fitted on real labelled data by ml/calibrate_engine.py. */
const CAL = calibration as unknown as {
  rule_weights: Record<string, number>;
  thresholds: { review: number; decline: number };
  disposable_email_excluded: string[];
};

export const DISPOSABLE_EMAIL_DOMAINS = new Set([
  "mailinator.com", "guerrillamail.com", "10minutemail.com", "tempmail.com", "yopmail.com",
  "trashmail.com", "sharklasers.com", "throwawaymail.com", "dispostable.com", "getnada.com", "maildrop.cc",
]);

export function defaultRules(): RuleConfig[] {
  // data-driven weights override the hand-set ones wherever real data could test the rule
  return handSetRules().map((r) => (r.id in CAL.rule_weights ? { ...r, weight: CAL.rule_weights[r.id], calibrated: true } : r));
}

function handSetRules(): RuleConfig[] {
  return [
    {
      id: "velocity_burst",
      name: "Velocity burst",
      description: "Too many transactions on one card inside one hour.",
      enabled: true,
      weight: 0.45,
      params: { count: 6 },
    },
    {
      id: "card_testing",
      name: "Card-testing pattern",
      description: "Several tiny-value attempts in a short time - typical of stolen-card validation.",
      enabled: true,
      weight: 0.6,
      params: { minCount: 3, maxAmountUsd: 10 },
    },
    {
      id: "impossible_travel",
      name: "Impossible travel",
      description: "Implied travel speed between two card uses is physically impossible.",
      enabled: true,
      weight: 0.65,
      params: { kmh: 900, minKm: 250 },
    },
    {
      id: "amount_spike",
      name: "Amount spike",
      description: "Amount far above this card's normal spending.",
      enabled: true,
      weight: 0.3,
      params: { ratio: 6, minHistory: 3 },
    },
    {
      id: "new_card_high_value",
      name: "New card, high value",
      description: "First time we see this card and the amount is large.",
      enabled: true,
      weight: 0.22,
      params: { amountUsd: 400 },
    },
    {
      id: "country_mismatch",
      name: "Geo / billing country mismatch",
      description: "Transaction location differs from the card's billing country.",
      enabled: true,
      weight: 0.2,
      params: {},
    },
    {
      id: "high_risk_merchant",
      name: "High-risk merchant category",
      description: "Large purchase in a category that is commonly cashed out (gift cards, crypto...).",
      enabled: true,
      weight: 0.18,
      params: { amountUsd: 150 },
    },
    {
      id: "new_device_night",
      name: "New device at night",
      description: "Unfamiliar device used between 00:00 and 05:00 local time.",
      enabled: true,
      weight: 0.22,
      params: { minHistory: 2 },
    },
    {
      id: "risky_email",
      name: "Disposable / anonymous e-mail",
      description: "Purchaser e-mail domain is a known throw-away or anonymising service.",
      enabled: true,
      weight: 0.2,
      params: {},
    },
    {
      id: "high_risk_country",
      name: "High-risk country",
      description: "Transaction originates from a country on your watch-list.",
      enabled: true,
      weight: 0.15,
      params: {},
    },
    {
      id: "shared_identity",
      name: "Device / IP / e-mail shared across cards",
      description: "The same device, IP address or e-mail was used with several different cards in 24 h - typical of card-testing bots and fraud rings.",
      enabled: true,
      weight: 0.35,
      params: { minCards: 3 },
    },
  ];
}

/** Policies saved before a rule existed get the new rule (with defaults) instead of silently ignoring it. */
export function withDefaultRules(p: Policy): Policy {
  const have = new Set(p.rules.map((r) => r.id));
  const missing = defaultRules().filter((r) => !have.has(r.id));
  return missing.length ? { ...p, rules: [...p.rules, ...missing] } : p;
}

export function defaultPolicy(): Policy {
  const m = getModel().meta;
  return {
    version: 1,
    updatedAt: Date.now(),
    thresholds: {
      review: round(CAL.thresholds?.review ?? m.thresholds.review, 3),
      decline: round(Math.min(CAL.thresholds?.decline ?? m.thresholds.decline, 0.55), 3),
    },
    rules: defaultRules(),
    highRiskCountries: ["NG", "RO", "RU", "ID", "VN"],
    highRiskCategories: ["gift_cards", "crypto", "money_transfer", "gambling", "electronics"],
    blocklist: { cards: [], emails: [], ips: [], devices: [] },
    allowlist: { cards: [], customers: [] },
  };
}

const round = (x: number, d: number) => Math.round(x * 10 ** d) / 10 ** d;

export function haversineKm(a: { lat: number; lon: number }, b: { lat: number; lon: number }): number {
  const R = 6371;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLon = toRad(b.lon - a.lon);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function emailDomain(email?: string | null): string | null {
  if (!email) return null;
  const i = email.lastIndexOf("@");
  if (i < 0) return null;
  const d = email.slice(i + 1).trim().toLowerCase();
  return d || null;
}

export interface RuleContext {
  txn: NormTxn;
  profile: CardProfile | null;
  features: Record<string, number | null>;
  hour: number;
  policy: Policy;
  /** distinct OTHER cards seen with this device / IP / e-mail in the last 24 h (lib/engine/links.ts) */
  links?: { device?: number; ip?: number; email?: number };
  linkLabels?: { device?: string; ip?: string; email?: string };
}

const usd = (v: number) => `$${v.toLocaleString("en-US", { maximumFractionDigits: 2 })}`;

export function evaluateRules(ctx: RuleContext): RuleHit[] {
  const { txn, profile, features: f, hour, policy } = ctx;
  const hits: RuleHit[] = [];
  const get = (id: string) => policy.rules.find((r) => r.id === id);
  const fire = (r: RuleConfig | undefined, message: string) => {
    // a rule with weight 0 has no effect, so it does not fire (no misleading "+0%" reasons)
    if (r && r.enabled && r.weight > 0) hits.push({ id: r.id, name: r.name, weight: r.weight, message });
  };
  const n1 = f.n_1h ?? 0;

  // 1. velocity
  const rv = get("velocity_burst");
  if (rv && n1 >= (rv.params.count ?? 6)) fire(rv, `${n1} earlier transactions on this card in the last hour`);

  // 2. card testing
  const rc = get("card_testing");
  if (rc && n1 + 1 >= (rc.params.minCount ?? 3) && txn.amountUsd <= (rc.params.maxAmountUsd ?? 10)) {
    const recent = (profile?.recent ?? []).filter(([ts]) => ts > txn.ts - 3600);
    const small = recent.filter(([, a]) => a <= (rc.params.maxAmountUsd ?? 10)).length;
    if (small + 1 >= (rc.params.minCount ?? 3)) fire(rc, `${small + 1} low-value attempts (≤ ${usd(rc.params.maxAmountUsd ?? 10)}) within an hour`);
  }

  // 3. impossible travel
  const rt = get("impossible_travel");
  if (rt && txn.geo && profile?.lastGeo) {
    const km = haversineKm(txn.geo, profile.lastGeo);
    const hrs = Math.max((txn.ts - profile.lastGeo.ts) / 3600, 1 / 3600);
    const speed = km / hrs;
    if (km >= (rt.params.minKm ?? 250) && speed >= (rt.params.kmh ?? 900)) {
      const from = profile.lastGeo.city ?? profile.lastGeo.country ?? "previous location";
      const to = txn.geo.city ?? txn.geo.country ?? "this location";
      fire(rt, `${from} → ${to}: ${Math.round(km).toLocaleString()} km in ${Math.max(1, Math.round(hrs * 60))} min (${Math.round(speed).toLocaleString()} km/h)`);
    }
  }

  // 4. amount spike
  const ra = get("amount_spike");
  if (ra && profile && profile.n >= (ra.params.minHistory ?? 3)) {
    const ratio = f.amt_ratio ?? 0;
    const over = f.amt_over_max ?? 0;
    if (ratio >= (ra.params.ratio ?? 6) && over >= 1.5) fire(ra, `Amount ${usd(txn.amountUsd)} is ${ratio.toFixed(1)}× this card's average`);
  }

  // 5. new card + big
  const rn = get("new_card_high_value");
  if (rn && (!profile || profile.n === 0) && txn.amountUsd >= (rn.params.amountUsd ?? 400)) {
    fire(rn, `First transaction ever seen on this card, ${usd(txn.amountUsd)}`);
  }

  // 6. country mismatch
  const rm = get("country_mismatch");
  const bill = txn.billingCountry ?? txn.cardCountry;
  if (rm && txn.geo?.country && bill && txn.geo.country !== bill) {
    fire(rm, `Transaction from ${txn.geo.country}, card billed in ${bill}`);
  }

  // 7. high-risk merchant category
  const rh = get("high_risk_merchant");
  if (rh && txn.merchantCategory && policy.highRiskCategories.includes(txn.merchantCategory) && txn.amountUsd >= (rh.params.amountUsd ?? 150)) {
    fire(rh, `${usd(txn.amountUsd)} in high-risk category “${txn.merchantCategory}”`);
  }

  // 8. new device at night
  const rd = get("new_device_night");
  if (rd && txn.deviceId && profile && profile.n >= (rd.params.minHistory ?? 2) && !profile.devices.includes(txn.deviceId) && hour >= 0 && hour < 5) {
    fire(rd, `Unrecognised device at ${String(hour).padStart(2, "0")}:00 local time`);
  }

  // 9. risky email
  const re = get("risky_email");
  const dom = emailDomain(txn.email);
  if (re && dom && DISPOSABLE_EMAIL_DOMAINS.has(dom)) fire(re, `Purchaser e-mail uses throw-away domain ${dom}`);

  // 10. watch-list country
  const rhc = get("high_risk_country");
  if (rhc && txn.geo?.country && policy.highRiskCountries.includes(txn.geo.country)) {
    fire(rhc, `Transaction originates from watch-listed country ${txn.geo.country}`);
  }

  // 11. one device / IP / e-mail used by many different cards
  const rs = get("shared_identity");
  if (rs && ctx.links) {
    const min = rs.params.minCards ?? 3;
    const top = (Object.entries(ctx.links) as [keyof NonNullable<RuleContext["links"]>, number][])
      .filter(([, n]) => n >= min)
      .sort((a, b) => b[1] - a[1])[0];
    if (top) {
      const what = top[0] === "ip" ? "IP address" : top[0] === "email" ? "E-mail" : "Device";
      fire(rs, `${what} ${ctx.linkLabels?.[top[0]] ?? ""} used with ${top[1]} other card${top[1] === 1 ? "" : "s"} in 24 h`.replace("  ", " "));
    }
  }
  return hits;
}

export function matchLists(txn: NormTxn, policy: Policy): { list: "block" | "allow"; field: string } | null {
  const b = policy.blocklist;
  if (b.cards.includes(txn.cardId)) return { list: "block", field: "card" };
  if (txn.email && b.emails.includes(txn.email.toLowerCase())) return { list: "block", field: "email" };
  if (txn.ip && b.ips.includes(txn.ip)) return { list: "block", field: "ip" };
  if (txn.deviceId && b.devices.includes(txn.deviceId)) return { list: "block", field: "device" };
  const a = policy.allowlist;
  if (a.cards.includes(txn.cardId)) return { list: "allow", field: "card" };
  if (txn.customerId && a.customers.includes(txn.customerId)) return { list: "allow", field: "customer" };
  return null;
}

/** Noisy-OR combination: independent evidence sources each "vote" for fraud. */
export function combine(modelP: number, hits: RuleHit[]): number {
  let keep = 1 - modelP;
  for (const h of hits) keep *= 1 - h.weight;
  return Math.min(0.999, Math.max(0, 1 - keep));
}
