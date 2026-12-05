// Live accuracy & correctness check against a DEPLOYED FraudShield.
//
//   npx tsx tests/live-eval.ts <events.json> <baseUrl> <apiKey> [runTag]
//
// events.json is produced by ml/prep_live_eval.py from the untouched test window. Every event is sent to
// the live /api/v1/score exactly as a merchant would; confirmed fraud is reported through the live
// feedback API 30 days after the payment (the label delay the model was trained with). The same events
// are run through the engine locally (in-memory store) to prove the live service computes the same thing.

import { readFileSync, writeFileSync } from "node:fs";
import { MemoryStore } from "../lib/store/memory";
import { scoreTransaction } from "../lib/engine/score";
import { resolveCase } from "../lib/engine/cases";
import { normalizeApiInput } from "../lib/adapters/generic";

type Ev = { body: Record<string, unknown> & { transaction_id: string; card: { id: string } }; label: number; in_test: boolean; t: number; group: string };
type Res = { decision: string; risk: number; model: number };

const [file, base, key, tag = `r${Date.now().toString(36)}`] = process.argv.slice(2);
const events: Ev[] = JSON.parse(readFileSync(file, "utf8"));
const DELAY = 30 * 86400;
const H = { "Content-Type": "application/json", Authorization: `Bearer ${key}` };
// unique ids per run so a re-run never mixes with an earlier run's card history
for (const e of events) {
  e.body.transaction_id = `${e.body.transaction_id}_${tag}`;
  e.body.card.id = `${e.body.card.id}_${tag}`;
}

// ---- simple global rate limiter (API allows 600/min per key) ----
let next = 0;
const gap = 1000 / 8;
async function slot() {
  const now = Date.now();
  const at = Math.max(now, next);
  next = at + gap;
  if (at > now) await new Promise((r) => setTimeout(r, at - now));
}
async function call(path: string, body: unknown): Promise<any> {
  for (let attempt = 0; attempt < 6; attempt++) {
    await slot();
    try {
      const r = await fetch(base + path, { method: "POST", headers: H, body: JSON.stringify(body) });
      if (r.status === 429 || r.status >= 500) {
        await new Promise((res) => setTimeout(res, 1500 * (attempt + 1)));
        continue;
      }
      return { status: r.status, data: await r.json() };
    } catch {
      await new Promise((res) => setTimeout(res, 1500 * (attempt + 1)));
    }
  }
  throw new Error(`gave up on ${path}`);
}

async function main() {
  const local = new MemoryStore();
  const byCard = new Map<string, Ev[]>();
  for (const e of events) byCard.set(e.body.card.id, [...(byCard.get(e.body.card.id) ?? []), e]);
  const live = new Map<string, Res>();
  const loc = new Map<string, Res>();
  let done = 0;
  let errors = 0;
  const started = Date.now();

  async function runCard(evs: Ev[]) {
    const pending: Ev[] = [];
    for (const e of evs) {
      // labels of earlier payments that are known by now (30-day delay) -> feedback, live AND local
      for (const p of pending.filter((p) => p.t + DELAY <= e.t)) {
        if (p.label === 1) {
          await call(`/api/v1/transactions/${encodeURIComponent(p.body.transaction_id)}/feedback`, { label: "fraud" });
          await resolveCase(local, p.body.transaction_id, "confirm_fraud", "live-eval");
        }
        pending.splice(pending.indexOf(p), 1);
      }
      const r = await call("/api/v1/score", e.body);
      if (r.status !== 201 && r.status !== 200) {
        errors++;
        console.error("live error", r.status, JSON.stringify(r.data).slice(0, 200));
      } else live.set(e.body.transaction_id, { decision: r.data.decision, risk: r.data.risk_score, model: r.data.model_probability });
      const n = normalizeApiInput(e.body, "api");
      if (n.ok) {
        const o = await scoreTransaction(n.txn, local, { explain: false });
        loc.set(e.body.transaction_id, { decision: o.result.decision, risk: o.result.riskScore, model: o.result.modelProbability });
      }
      pending.push(e);
      if (++done % 250 === 0) console.log(`  ${done}/${events.length} sent  (${((Date.now() - started) / 1000).toFixed(0)}s, ${errors} errors)`);
    }
  }
  // several cards in parallel (cards are independent), each card strictly in time order
  const cards = [...byCard.values()];
  const lanes = 6;
  await Promise.all(Array.from({ length: lanes }, async (_, i) => {
    for (let k = i; k < cards.length; k += lanes) await runCard(cards[k]);
  }));

  // ---------------- correctness: live == local ----------------
  let same = 0, sameDecision = 0, maxModelDiff = 0, compared = 0;
  for (const [id, a] of live) {
    const b = loc.get(id);
    if (!b) continue;
    compared++;
    if (a.decision === b.decision) sameDecision++;
    if (a.decision === b.decision && a.risk === b.risk) same++;
    maxModelDiff = Math.max(maxModelDiff, Math.abs(a.model - b.model));
  }

  // ---------------- accuracy on the test window ----------------
  const auc = (s: number[], y: number[]) => {
    const idx = s.map((v, i) => [v, y[i]] as const).sort((p, q) => p[0] - q[0]);
    let rank = 0, sumPos = 0, pos = 0;
    for (let i = 0; i < idx.length; ) {
      let j = i;
      while (j < idx.length && idx[j][0] === idx[i][0]) j++;
      const avg = (i + 1 + j) / 2;
      for (let k = i; k < j; k++) if (idx[k][1]) { sumPos += avg; pos++; }
      rank = j; i = j;
    }
    const neg = idx.length - pos;
    return pos && neg ? (sumPos - (pos * (pos + 1)) / 2) / (pos * neg) : NaN;
  };
  const ap = (s: number[], y: number[]) => {
    const o = s.map((v, i) => [v, y[i]] as const).sort((p, q) => q[0] - p[0]);
    const P = y.reduce((a, b) => a + b, 0);
    let tp = 0, sum = 0;
    o.forEach(([, l], i) => { if (l) { tp++; sum += tp / (i + 1); } });
    return P ? sum / P : NaN;
  };
  const report: Record<string, unknown> = {};
  for (const group of ["random", "all"]) {
    const rows = events.filter((e) => e.in_test && (group === "all" || e.group === group) && live.has(e.body.transaction_id));
    const y = rows.map((e) => e.label);
    const risk = rows.map((e) => live.get(e.body.transaction_id)!.risk + live.get(e.body.transaction_id)!.model * 1e-3);
    const model = rows.map((e) => live.get(e.body.transaction_id)!.model);
    const cm: Record<string, Record<string, number>> = { fraud: { APPROVE: 0, REVIEW: 0, DECLINE: 0 }, genuine: { APPROVE: 0, REVIEW: 0, DECLINE: 0 } };
    rows.forEach((e) => cm[e.label ? "fraud" : "genuine"][live.get(e.body.transaction_id)!.decision]++);
    const F = cm.fraud.APPROVE + cm.fraud.REVIEW + cm.fraud.DECLINE;
    const G = cm.genuine.APPROVE + cm.genuine.REVIEW + cm.genuine.DECLINE;
    report[group] = {
      scored: rows.length, frauds: F,
      roc_auc_engine: +auc(risk, y).toFixed(4), pr_auc_engine: +ap(risk, y).toFixed(4),
      roc_auc_model_only: +auc(model, y).toFixed(4), pr_auc_model_only: +ap(model, y).toFixed(4),
      confusion: cm,
      fraud_flagged_pct: +((100 * (cm.fraud.REVIEW + cm.fraud.DECLINE)) / Math.max(F, 1)).toFixed(1),
      fraud_declined_pct: +((100 * cm.fraud.DECLINE) / Math.max(F, 1)).toFixed(1),
      genuine_declined_pct: +((100 * cm.genuine.DECLINE) / Math.max(G, 1)).toFixed(2),
      genuine_review_pct: +((100 * cm.genuine.REVIEW) / Math.max(G, 1)).toFixed(1),
    };
  }
  const summary = {
    run: tag, base, sent: events.length, http_errors: errors, seconds: Math.round((Date.now() - started) / 1000),
    correctness: { compared, identical_decision_and_score: same, identical_decision: sameDecision, max_model_probability_diff: maxModelDiff },
    accuracy_test_window: report,
  };
  writeFileSync(file.replace(/\.json$/, `_result_${tag}.json`), JSON.stringify(summary, null, 2));
  console.log(JSON.stringify(summary, null, 2));
}
main().catch((e) => { console.error(e); process.exit(1); });
