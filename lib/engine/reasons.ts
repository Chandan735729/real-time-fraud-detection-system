// Turns SHAP contributions into analyst-friendly reason codes.

import type { Contribution, Reason, RuleHit } from "@/lib/types";

const dur = (s: number) => {
  if (s < 90) return `${Math.round(s)} s`;
  if (s < 5400) return `${Math.round(s / 60)} min`;
  if (s < 172800) return `${(s / 3600).toFixed(1)} h`;
  return `${(s / 86400).toFixed(1)} days`;
};
const usd = (v: number) => `$${v.toLocaleString("en-US", { maximumFractionDigits: 2 })}`;

type Tpl = (v: number) => string;
const TEMPLATES: Record<string, Tpl> = {
  amt: (v) => `Transaction amount ${usd(v)}`,
  log_amt: (v) => `Transaction amount ${usd(Math.expm1(v))}`,
  amt_frac: (v) => `Amount precision pattern (.${String(Math.round(v * 100)).padStart(2, "0")})`,
  hour: (v) => `Transaction time-of-day ${String(v).padStart(2, "0")}:00`,
  dow: () => `Day-of-week pattern`,
  card_network: (v) => `Card network: ${["Visa", "Mastercard", "Amex", "Discover", "other"][v] ?? "unknown"}`,
  card_type: (v) => `Card type: ${["debit", "credit", "other"][v] ?? "unknown"}`,
  p_email_risk: (v) => `Purchaser e-mail domain historical fraud rate ${(v * 100).toFixed(1)}%`,
  r_email_risk: (v) => `Recipient e-mail domain historical fraud rate ${(v * 100).toFixed(1)}%`,
  email_match: (v) => (v ? "Purchaser and recipient e-mail domains match" : "Purchaser and recipient e-mail domains differ"),
  device_type: (v) => `Device type: ${v ? "mobile" : "desktop"}`,
  n_1h: (v) => `${v} prior transaction${v === 1 ? "" : "s"} on this card in the last hour`,
  n_24h: (v) => `${v} prior transaction${v === 1 ? "" : "s"} on this card in 24 h`,
  n_7d: (v) => `${v} prior transaction${v === 1 ? "" : "s"} on this card in 7 days`,
  sum_24h: (v) => `${usd(v)} already spent on this card in 24 h`,
  sec_since_last: (v) => `${dur(v)} since this card's previous transaction`,
  n_prior: (v) => (v === 0 ? "First transaction seen on this card" : `Card has ${v} prior transaction${v === 1 ? "" : "s"}`),
  card_age_sec: (v) => `Card first seen ${dur(v)} ago`,
  amt_mean_prior: (v) => `Card's average spend is ${usd(v)}`,
  amt_ratio: (v) => `Amount is ${v.toFixed(1)}× this card's average`,
  amt_z: (v) => `Amount is ${v.toFixed(1)}σ from this card's normal spend`,
  amt_max_prior: (v) => `Card's previous largest purchase was ${usd(v)}`,
  amt_over_max: (v) => `Amount is ${v.toFixed(1)}× the card's previous largest purchase`,
  n_dist_email_prior: (v) => `${v} distinct e-mail domain${v === 1 ? "" : "s"} seen on this card`,
  n_10m: (v) => `${v} prior transaction${v === 1 ? "" : "s"} on this card in the last 10 minutes`,
  n_30d: (v) => `${v} prior transaction${v === 1 ? "" : "s"} on this card in 30 days`,
  n_same_amt_30d: (v) => (v ? `Same amount charged ${v} time${v === 1 ? "" : "s"} before on this card (30 d)` : "Amount not seen before on this card"),
  amt_diff_prev: (v) => `Amount ${v >= 0 ? "up" : "down"} ${usd(Math.abs(v))} vs the previous payment`,
  gap_prev2: (v) => `${dur(v)} spanned by this card's last two payments`,
  mean_gap: (v) => `Card normally transacts every ${dur(v)}`,
  gap_ratio: (v) => (v < 1 ? `Payment came ${(1 / Math.max(v, 1e-6)).toFixed(1)}× sooner than this card's usual rhythm` : `Payment came ${v.toFixed(1)}× later than this card's usual rhythm`),
  hour_dev: (v) => (v > 1 ? "Unusual time of day for this card" : "Usual time of day for this card"),
  new_p_email: (v) => (v ? "New purchaser e-mail domain for this card" : "Known purchaser e-mail domain for this card"),
  new_r_email: (v) => (v ? "New recipient e-mail domain for this card" : "Known recipient e-mail domain for this card"),
  n_dist_remail_prior: (v) => `${v} distinct recipient e-mail domain${v === 1 ? "" : "s"} seen on this card`,
  new_device_type: (v) => (v ? "First time this card is used from this device type" : "Device type used before by this card"),
  n_dist_dtype_prior: (v) => `${v} device type${v === 1 ? "" : "s"} seen on this card`,
  os_family: (v) => `Operating system: ${["Windows", "iOS", "macOS", "Android", "Linux", "other"][v] ?? "unknown"}`,
  browser_family: (v) => `Browser: ${["Chrome", "Safari", "Firefox", "Edge", "Internet Explorer", "Samsung", "Opera", "other"][v] ?? "unknown"}`,
  browser_mobile: (v) => (v ? "Mobile browser" : "Desktop browser"),
  browser_version: (v) => `Browser version ${v}`,
  screen_w: (v) => `Screen width ${v}px`,
  screen_h: (v) => `Screen height ${v}px`,
  device_brand: (v) => `Device brand: ${["Windows PC", "Apple iOS", "Mac", "Samsung", "Motorola", "Huawei", "Firefox/other", "LG", "other"][v] ?? "unknown"}`,
  prior_fraud_labels: (v) => (v ? `${v} earlier payment${v === 1 ? "" : "s"} on this card confirmed as fraud` : "No confirmed fraud on this card's history"),
  prior_labels_known: (v) => `${v} earlier payment${v === 1 ? "" : "s"} on this card already settled`,
};

export function modelReasons(contribs: Contribution[], max = 5): Reason[] {
  const sig = contribs.filter((c) => Math.abs(c.contrib) >= 0.04).sort((a, b) => Math.abs(b.contrib) - Math.abs(a.contrib));
  const pos = sig.filter((c) => c.contrib > 0).slice(0, max);
  const neg = sig.filter((c) => c.contrib < 0).slice(0, 2);
  const out: Reason[] = [];
  for (const c of [...pos, ...neg]) {
    const text =
      c.value === null
        ? HISTORY_FEATURES.has(c.feature)
          ? "No earlier activity on this card (new / unseen card)"
          : (MISSING_TEXT[c.feature] ?? `${c.feature.replace(/_/g, " ")} not provided`)
        : (TEMPLATES[c.feature]?.(c.value) ?? `${c.feature} = ${c.value}`);
    // features that share the same wording (e.g. all "no history" ones) merge into ONE reason with the net effect
    const dup = out.find((r) => r.text === text);
    if (dup) dup.impact = Math.round((dup.impact + c.contrib) * 1000) / 1000;
    else out.push({ code: `ML_${c.feature.toUpperCase()}`, kind: "model", direction: "increases_risk", text, impact: Math.round(c.contrib * 1000) / 1000 });
  }
  for (const r of out) r.direction = r.impact >= 0 ? "increases_risk" : "decreases_risk";
  return out.filter((r) => Math.abs(r.impact) >= 0.04).sort((a, b) => Math.abs(b.impact) - Math.abs(a.impact));
}

const MISSING_TEXT: Record<string, string> = {
  r_email_risk: "No recipient e-mail supplied",
  p_email_risk: "No purchaser e-mail supplied",
  email_match: "Purchaser / recipient e-mail comparison not possible",
  device_type: "Device type not supplied",
  card_network: "Card network not supplied",
  card_type: "Card type not supplied",
};

const HISTORY_FEATURES =new Set(["sec_since_last", "card_age_sec", "amt_mean_prior", "amt_ratio", "amt_z", "amt_max_prior", "amt_over_max"]);

export function ruleReasons(hits: RuleHit[]): Reason[] {
  return hits.map((h) => ({
    code: `RULE_${h.id.toUpperCase()}`,
    kind: "rule" as const,
    direction: "increases_risk" as const,
    text: `${h.name}: ${h.message}`,
    impact: h.weight,
  }));
}
