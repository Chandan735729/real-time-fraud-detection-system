import type { Decision, TxnRecord } from "@/lib/types";

/** Ground truth for a record: analyst/chargeback label wins, else simulator truth, else unknown. */
export function truthOf(r: TxnRecord): boolean | undefined {
  if (r.label) return r.label.value === "fraud";
  if (r.txn.sim) return r.txn.sim.fraud;
  return undefined;
}

/** Decision the customer actually experienced (analyst resolution overrides a REVIEW). */
export function effectiveDecision(r: TxnRecord): Decision | "PENDING" {
  if (r.result.decision === "REVIEW") return r.finalDecision ?? "PENDING";
  return r.result.decision;
}

/** Stable, human labels for aggregated "why flagged" rows (individual reasons embed values, so group by code). */
const MODEL_LABELS: Record<string, string> = {
  ML_AMT: "Unusual transaction amount",
  ML_LOG_AMT: "Unusual transaction amount",
  ML_AMT_FRAC: "Amount precision pattern",
  ML_HOUR: "Time of day",
  ML_DOW: "Day of week",
  ML_CARD_NETWORK: "Card network",
  ML_CARD_TYPE: "Card type (credit)",
  ML_P_EMAIL_RISK: "Purchaser e-mail domain risk",
  ML_R_EMAIL_RISK: "Recipient e-mail domain risk",
  ML_EMAIL_MATCH: "E-mail domains differ",
  ML_DEVICE_TYPE: "Device type",
  ML_N_1H: "Many transactions in the last hour",
  ML_N_24H: "Many transactions in 24 h",
  ML_N_7D: "Transaction frequency (7 d)",
  ML_SUM_24H: "High spend in 24 h",
  ML_SEC_SINCE_LAST: "Very short time since previous transaction",
  ML_N_PRIOR: "Little card history",
  ML_CARD_AGE_SEC: "Newly seen card",
  ML_AMT_MEAN_PRIOR: "No earlier activity on this card",
  ML_AMT_RATIO: "Amount far above card average",
  ML_AMT_Z: "Amount far above card normal spend",
  ML_AMT_MAX_PRIOR: "No earlier activity on this card",
  ML_AMT_OVER_MAX: "Larger than any previous purchase",
  ML_N_DIST_EMAIL_PRIOR: "Multiple e-mail domains on one card",
  ML_N_10M: "Burst of payments in 10 minutes",
  ML_N_30D: "Card activity level (30 d)",
  ML_N_SAME_AMT_30D: "Repeated identical amounts",
  ML_AMT_DIFF_PREV: "Amount jump vs previous payment",
  ML_GAP_PREV2: "Unusual payment spacing",
  ML_MEAN_GAP: "Unusual payment spacing",
  ML_GAP_RATIO: "Payment out of the card's usual rhythm",
  ML_HOUR_DEV: "Unusual time of day for this card",
  ML_NEW_P_EMAIL: "New purchaser e-mail for this card",
  ML_NEW_R_EMAIL: "New recipient e-mail for this card",
  ML_N_DIST_REMAIL_PRIOR: "Multiple recipient e-mails on one card",
  ML_NEW_DEVICE_TYPE: "New device type for this card",
  ML_N_DIST_DTYPE_PRIOR: "Multiple device types on one card",
  ML_OS_FAMILY: "Operating system",
  ML_BROWSER_FAMILY: "Browser",
  ML_BROWSER_MOBILE: "Mobile vs desktop browser",
  ML_BROWSER_VERSION: "Browser version",
  ML_SCREEN_W: "Screen size",
  ML_SCREEN_H: "Screen size",
  ML_DEVICE_BRAND: "Device brand",
  ML_PRIOR_FRAUD_LABELS: "Card has confirmed fraud history",
  ML_PRIOR_LABELS_KNOWN: "Card's settled payment history",
};

const pct = (arr: number[], p: number) => (arr.length ? arr[Math.min(arr.length - 1, Math.floor(arr.length * p))] : 0);

export function computeStats(records: TxnRecord[], nowMs = Date.now()) {
  const n = records.length;
  const totals = { count: n, approve: 0, review: 0, decline: 0, amountUsd: 0, declinedUsd: 0, reviewUsd: 0 };
  const truth = { known: 0, fraud: 0, caught: 0, missed: 0, falsePositives: 0, legit: 0, savedUsd: 0, missedUsd: 0, flaggedLegitUsd: 0 };
  const lat: number[] = [];
  const reasons = new Map<string, { text: string; count: number }>();
  const categories = new Map<string, { total: number; flagged: number }>();
  const HOURS = 24;
  const hourMs = 3600_000;
  const start = Math.floor(nowMs / hourMs) * hourMs - (HOURS - 1) * hourMs;
  const series = Array.from({ length: HOURS }, (_, i) => ({ t: start + i * hourMs, approve: 0, review: 0, decline: 0 }));
  const hist = Array.from({ length: 20 }, (_, i) => ({ from: i * 5, to: i * 5 + 5, legit: 0, fraud: 0, unknown: 0 }));
  let tps = 0;
  let openCases = 0;

  for (const r of records) {
    const d = r.result.decision;
    const usd = r.txn.amountUsd;
    totals.amountUsd += usd;
    if (d === "APPROVE") totals.approve++;
    else if (d === "REVIEW") {
      totals.review++;
      totals.reviewUsd += usd;
    } else {
      totals.decline++;
      totals.declinedUsd += usd;
    }
    if (r.caseStatus === "open") openCases++;
    lat.push(r.result.latencyMs);
    if (nowMs - r.createdAt < 10_000) tps++;

    const b = Math.floor((r.txn.ts * 1000 - start) / hourMs);
    if (b >= 0 && b < HOURS) series[b][d.toLowerCase() as "approve" | "review" | "decline"]++;

    const t = truthOf(r);
    const flagged = d !== "APPROVE";
    const bin = Math.min(19, Math.floor(r.result.riskScore / 5));
    hist[bin][t === undefined ? "unknown" : t ? "fraud" : "legit"]++;
    if (t !== undefined) {
      truth.known++;
      if (t) {
        truth.fraud++;
        if (flagged) {
          truth.caught++;
          truth.savedUsd += usd;
        } else {
          truth.missed++;
          truth.missedUsd += usd;
        }
      } else {
        truth.legit++;
        if (flagged) {
          truth.falsePositives++;
          truth.flaggedLegitUsd += usd;
        }
      }
    }
    if (flagged) {
      for (const x of r.result.reasons) {
        if (x.direction !== "increases_risk") continue;
        // group by the human label so codes that share a label (e.g. the two "no history" features) merge into one row
        const label = x.kind === "rule" ? x.text.split(":")[0] : (MODEL_LABELS[x.code] ?? x.text.replace(/[\d.$,%]+/g, "#"));
        const cur = reasons.get(label) ?? { text: label, count: 0 };
        cur.count++;
        reasons.set(label, cur);
      }
    }
    const cat = r.txn.merchantCategory ?? "unknown";
    const cc = categories.get(cat) ?? { total: 0, flagged: 0 };
    cc.total++;
    if (flagged) cc.flagged++;
    categories.set(cat, cc);
  }
  lat.sort((a, b) => a - b);
  const fixed = (x: number) => Math.round(x * 100) / 100;
  return {
    generatedAt: nowMs,
    totals: { ...totals, amountUsd: fixed(totals.amountUsd), declinedUsd: fixed(totals.declinedUsd), reviewUsd: fixed(totals.reviewUsd) },
    rates: {
      approval: n ? totals.approve / n : 0,
      review: n ? totals.review / n : 0,
      decline: n ? totals.decline / n : 0,
    },
    truth: {
      ...truth,
      savedUsd: fixed(truth.savedUsd),
      missedUsd: fixed(truth.missedUsd),
      flaggedLegitUsd: fixed(truth.flaggedLegitUsd),
      recall: truth.fraud ? truth.caught / truth.fraud : null,
      precision: truth.caught + truth.falsePositives ? truth.caught / (truth.caught + truth.falsePositives) : null,
      falsePositiveRate: truth.legit ? truth.falsePositives / truth.legit : null,
    },
    latency: { avg: fixed(lat.reduce((a, b) => a + b, 0) / Math.max(lat.length, 1)), p50: pct(lat, 0.5), p95: pct(lat, 0.95), p99: pct(lat, 0.99) },
    tps: Math.round((tps / 10) * 10) / 10,
    openCases,
    series,
    histogram: hist,
    topReasons: [...reasons.entries()].map(([code, v]) => ({ code, text: v.text, count: v.count })).sort((a, b) => b.count - a.count).slice(0, 8),
    categories: [...categories.entries()].map(([name, v]) => ({ name, ...v })).sort((a, b) => b.flagged - a.flagged || b.total - a.total).slice(0, 8),
  };
}
