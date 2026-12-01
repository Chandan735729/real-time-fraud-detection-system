// Online feature computation. MUST stay numerically identical to ml/features.py
// (verified by tests/run.ts against model/parity.json).

import type { CardProfile } from "@/lib/types";
import type { ModelFile } from "./gbdt";

export const HOUR = 3600;
export const DAY = 86400;
export const WEEK = 7 * DAY;
const RECENT_CAP = 400;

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
}

const NETWORK: Record<string, number> = { visa: 0, mastercard: 1, "american express": 2, discover: 3 };
const CTYPE: Record<string, number> = { debit: 0, credit: 1 };
const DEVICE: Record<string, number> = { desktop: 0, mobile: 1 };

const lc = (s?: string | null) => (s == null || s === "" ? null : String(s).toLowerCase());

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
  };
}

/** Compute the model's feature vector (NaN = missing) for a transaction given the card's PRIOR state. */
export function computeFeatures(inp: FeatureInput, prof: CardProfile | null, meta: ModelFile): Float64Array {
  const names = meta.features;
  const out = new Float64Array(names.length).fill(NaN);
  const set = (k: string, v: number) => {
    out[names.indexOf(k)] = v;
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
    s24 = 0;
  if (prof) {
    for (const [ts, a] of prof.recent) {
      if (ts > t - HOUR) n1++;
      if (ts > t - DAY) {
        n24++;
        s24 += a;
      }
      if (ts > t - WEEK) n7++;
    }
  }
  set("n_1h", n1);
  set("n_24h", n24);
  set("n_7d", n7);
  set("sum_24h", s24);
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
  }
  set("n_dist_email_prior", prof ? prof.emails.length : 0);

  if (meta.impute !== null) for (let i = 0; i < out.length; i++) if (Number.isNaN(out[i])) out[i] = meta.impute;
  return out;
}

/** Fold a transaction into the card profile (call AFTER scoring). Pure: returns a new profile. */
export function updateProfile(
  prof: CardProfile | null,
  t: number,
  amt: number,
  extra: { email?: string | null; device?: string | null; country?: string | null; category?: string | null },
): CardProfile {
  const p: CardProfile = prof
    ? { ...prof, recent: prof.recent.slice(), emails: prof.emails.slice(), devices: prof.devices.slice(), countries: prof.countries.slice(), categories: prof.categories.slice() }
    : emptyProfile(t);
  p.n += 1;
  p.lastTs = t;
  if (p.n === 1) p.firstTs = t;
  p.amtSum += amt;
  p.amtSumSq += amt * amt;
  p.amtMax = Math.max(p.amtMax, amt);
  p.recent.push([t, amt]);
  const cutoff = t - WEEK;
  if (p.recent.length > RECENT_CAP || p.recent[0][0] <= cutoff) {
    p.recent = p.recent.filter(([ts]) => ts > cutoff).slice(-RECENT_CAP);
  }
  const push = (arr: string[], v?: string | null, cap = 24) => {
    if (v && !arr.includes(v)) {
      arr.push(v);
      if (arr.length > cap) arr.shift();
    }
  };
  // keep distinct *domains*, matching the offline n_dist_email_prior
  push(p.emails, lc(extra.email), 64);
  push(p.devices, extra.device);
  push(p.countries, extra.country);
  push(p.categories, extra.category);
  return p;
}

/** Local-clock hour & weekday on the same convention the model was trained with
 *  (day 0 = Thursday, i.e. unix-epoch aligned). */
export function clockParts(tsSeconds: number, tzOffsetMin = 0): { hour: number; dow: number } {
  const local = tsSeconds + tzOffsetMin * 60;
  return { hour: Math.floor(local / HOUR) % 24 < 0 ? (Math.floor(local / HOUR) % 24) + 24 : Math.floor(local / HOUR) % 24, dow: ((Math.floor(local / DAY) % 7) + 7) % 7 };
}
