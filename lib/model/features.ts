// Online feature computation. MUST stay numerically identical to ml/features.py
// (verified by tests/run.ts against model/parity.json).

import type { CardProfile } from "@/lib/types";
import type { ModelFile } from "./gbdt";

export const HOUR = 3600;
export const DAY = 86400;
export const WEEK = 7 * DAY;
export const MONTH = 30 * DAY;
/** recent [ts, amount] events kept per card: 30-day window, capped */
const RECENT_CAP = 600;

export interface FeatureInput {
  /** seconds; windows are measured on this clock */
  t: number;
  amt: number;
  hour: number;
  dow: number;
  cardNetwork?: string | null;
  cardType?: string | null;
  pEmail?: string | null;
  rEmail?: string | null;
  deviceType?: string | null;
  /** device context, raw strings as a checkout gets them (see lib/adapters/generic.ts) */
  os?: string | null;
  browser?: string | null;
  screen?: string | null;
  model?: string | null;
  /** whole days since the customer account / card relationship started */
  accountAgeDays?: number | null;
}

const NETWORK: Record<string, number> = { visa: 0, mastercard: 1, "american express": 2, discover: 3 };
const CTYPE: Record<string, number> = { debit: 0, credit: 1 };
const DEVICE: Record<string, number> = { desktop: 0, mobile: 1 };
// first matching rule wins; anything else present -> rules.length; missing -> NaN  (== ml/features.py)
const OS_RULES = [/windows/, /ios/, /mac/, /android/, /linux/];
const BROWSER_RULES = [/chrome/, /safari/, /firefox/, /edge/, /ie /, /samsung/, /opera/];
const BRAND_RULES = [/windows/, /ios/, /mac/, /sm-|samsung/, /moto/, /huawei|-l[0-9]/, /rv:/, /lg-/];
const MOBILE_RE = /mobile|android|ios|samsung/;

const lc = (s?: string | null) => (s == null || s === "" ? null : String(s).toLowerCase());
const cents = (a: number) => Math.floor(a * 100 + 0.5);
const family = (raw: string | null | undefined, rules: RegExp[]) => {
  const s = lc(raw);
  if (s === null) return NaN;
  const i = rules.findIndex((r) => r.test(s));
  return i === -1 ? rules.length : i;
};

export function emptyProfile(ts: number): CardProfile {
  return {
    n: 0,
    firstTs: ts,
    lastTs: ts,
    amtSum: 0,
    amtSumSq: 0,
    amtMax: 0,
    recent: [],
    emails: [],
    devices: [],
    countries: [],
    categories: [],
    remails: [],
    dtypes: [],
    hsSum: 0,
    hcSum: 0,
  };
}

/** Compute the model's feature vector (NaN = missing) for a transaction given the card's PRIOR state. */
export function computeFeatures(inp: FeatureInput, prof: CardProfile | null, meta: ModelFile): Float64Array {
  const names = meta.features;
  const out = new Float64Array(names.length).fill(NaN);
  const idx = new Map(names.map((k, i) => [k, i]));
  // features the loaded model does not use are simply skipped
  const set = (k: string, v: number) => {
    const i = idx.get(k);
    if (i !== undefined) out[i] = v;
  };
  const { t, amt } = inp;
  set("amt", amt);
  set("log_amt", Math.log1p(amt));
  set("amt_frac", Math.round((amt - Math.floor(amt)) * 1e4) / 1e4);
  set("hour", inp.hour);
  set("dow", inp.dow);

  const net = lc(inp.cardNetwork);
  if (net !== null) set("card_network", net in NETWORK ? NETWORK[net] : 4);
  const ct = lc(inp.cardType);
  if (ct !== null) set("card_type", ct in CTYPE ? CTYPE[ct] : 2);
  const pe = lc(inp.pEmail);
  const re = lc(inp.rEmail);
  if (pe !== null) set("p_email_risk", meta.email_risk.p[pe] ?? meta.email_risk.prior);
  if (re !== null) set("r_email_risk", meta.email_risk.r[re] ?? meta.email_risk.prior);
  if (pe !== null && re !== null) set("email_match", pe === re ? 1 : 0);
  const dv = lc(inp.deviceType);
  if (dv !== null && dv in DEVICE) set("device_type", DEVICE[dv]);

  const n = prof?.n ?? 0;
  let n1 = 0,
    n24 = 0,
    n7 = 0,
    s24 = 0,
    n10m = 0,
    n30 = 0,
    sameAmt = 0;
  const myCents = cents(amt);
  if (prof) {
    for (const [ts, a] of prof.recent) {
      if (ts > t - 600) n10m++;
      if (ts > t - HOUR) n1++;
      if (ts > t - DAY) {
        n24++;
        s24 += a;
      }
      if (ts > t - WEEK) n7++;
      if (ts > t - MONTH) {
        n30++;
        if (cents(a) === myCents) sameAmt++;
      }
    }
  }
  set("n_1h", n1);
  set("n_24h", n24);
  set("n_7d", n7);
  set("sum_24h", s24);
  set("n_10m", n10m);
  set("n_30d", n30);
  set("n_same_amt_30d", sameAmt);
  set("n_prior", n);
  if (prof && n > 0) {
    set("sec_since_last", Math.max(0, t - prof.lastTs));
    set("card_age_sec", t - prof.firstTs);
    const mean = prof.amtSum / n;
    set("amt_mean_prior", mean);
    if (mean > 0) set("amt_ratio", amt / mean);
    if (n >= 2) {
      const std = Math.sqrt(Math.max(prof.amtSumSq / n - mean * mean, 0));
      if (std > 1e-6) set("amt_z", (amt - mean) / std);
    }
    set("amt_max_prior", prof.amtMax);
    if (prof.amtMax > 0) set("amt_over_max", amt / prof.amtMax);

    // v2 behaviour
    const lastAmt = prof.lastAmt ?? prof.recent[prof.recent.length - 1]?.[1];
    if (lastAmt !== undefined) set("amt_diff_prev", amt - lastAmt);
    if (n >= 2 && prof.prevTs !== undefined) set("gap_prev2", t - prof.prevTs);
    const meanGap = (t - prof.firstTs) / n;
    set("mean_gap", meanGap);
    if (meanGap > 0) set("gap_ratio", (t - prof.lastTs) / meanGap);
    const hs = Math.sin((2 * Math.PI * inp.hour) / 24);
    const hc = Math.cos((2 * Math.PI * inp.hour) / 24);
    // rounded like ml/features.py so summation-order float noise cannot flip a split
    set("hour_dev", Math.round((1 - (hs * ((prof.hsSum ?? 0) / n) + hc * ((prof.hcSum ?? 0) / n))) * 1e6) / 1e6);
    set("new_p_email", pe !== null && !prof.emails.includes(pe) ? 1 : 0);
    set("new_r_email", re !== null && !(prof.remails ?? []).includes(re) ? 1 : 0);
    set("new_device_type", dv !== null && !(prof.dtypes ?? []).includes(dv) ? 1 : 0);
  }
  set("n_dist_email_prior", prof ? prof.emails.length : 0);
  // v3 feedback: confirmed fraud on this card's earlier payments; payments older than the chargeback
  // window count as settled (== ml/features.py, LABEL_DELAY_DAYS = 30)
  set("prior_fraud_labels", prof?.fraudLabels ?? 0);
  set("prior_labels_known", n - n30);
  set("n_dist_remail_prior", prof ? (prof.remails ?? []).length : 0);
  set("n_dist_dtype_prior", prof ? (prof.dtypes ?? []).length : 0);

  // v2 device context
  set("os_family", family(inp.os, OS_RULES));
  set("browser_family", family(inp.browser, BROWSER_RULES));
  const br = lc(inp.browser);
  if (br !== null) {
    set("browser_mobile", MOBILE_RE.test(br) ? 1 : 0);
    const v = br.match(/(\d+)/);
    if (v) set("browser_version", parseFloat(v[1]));
  }
  const wh = (inp.screen ?? "").match(/(\d+)x(\d+)/);
  if (wh) {
    set("screen_w", parseFloat(wh[1]));
    set("screen_h", parseFloat(wh[2]));
  }
  set("device_brand", family(inp.model, BRAND_RULES));
  if (inp.accountAgeDays != null && Number.isFinite(inp.accountAgeDays)) set("account_age_days", inp.accountAgeDays);

  if (meta.impute !== null) for (let i = 0; i < out.length; i++) if (Number.isNaN(out[i])) out[i] = meta.impute;
  return out;
}

/** Fold a transaction into the card profile (call AFTER scoring). Pure: returns a new profile. */
export function updateProfile(
  prof: CardProfile | null,
  t: number,
  amt: number,
  extra: {
    email?: string | null;
    recipientEmail?: string | null;
    deviceType?: string | null;
    hour?: number;
    device?: string | null;
    country?: string | null;
    category?: string | null;
  },
): CardProfile {
  const p: CardProfile = prof
    ? {
        ...prof,
        recent: prof.recent.slice(),
        emails: prof.emails.slice(),
        devices: prof.devices.slice(),
        countries: prof.countries.slice(),
        categories: prof.categories.slice(),
        remails: (prof.remails ?? []).slice(),
        dtypes: (prof.dtypes ?? []).slice(),
      }
    : emptyProfile(t);
  if (p.n >= 1) p.prevTs = p.lastTs;
  p.n += 1;
  p.lastTs = t;
  p.lastAmt = amt;
  if (p.n === 1) p.firstTs = t;
  p.amtSum += amt;
  p.amtSumSq += amt * amt;
  p.amtMax = Math.max(p.amtMax, amt);
  if (extra.hour !== undefined) {
    p.hsSum = (p.hsSum ?? 0) + Math.sin((2 * Math.PI * extra.hour) / 24);
    p.hcSum = (p.hcSum ?? 0) + Math.cos((2 * Math.PI * extra.hour) / 24);
  }
  p.recent.push([t, amt]);
  const cutoff = t - MONTH;
  if (p.recent.length > RECENT_CAP || p.recent[0][0] <= cutoff) {
    p.recent = p.recent.filter(([ts]) => ts > cutoff).slice(-RECENT_CAP);
  }
  const push = (arr: string[], v?: string | null, cap = 24) => {
    if (v && !arr.includes(v)) {
      arr.push(v);
      if (arr.length > cap) arr.shift();
    }
  };
  // distinct values seen on this card, matching the offline n_dist_* / new_* features
  push(p.emails, lc(extra.email), 64);
  push(p.remails!, lc(extra.recipientEmail), 64);
  push(p.dtypes!, lc(extra.deviceType), 8);
  push(p.devices, extra.device);
  push(p.countries, extra.country);
  push(p.categories, extra.category);
  return p;
}

/** Local-clock hour & weekday on the same convention the model was trained with
 *  (day 0 = Thursday, i.e. unix-epoch aligned). */
export function clockParts(tsSeconds: number, tzOffsetMin = 0): { hour: number; dow: number } {
  const local = tsSeconds + tzOffsetMin * 60;
  const h = Math.floor(local / HOUR) % 24;
  return { hour: h < 0 ? h + 24 : h, dow: ((Math.floor(local / DAY) % 7) + 7) % 7 };
}
