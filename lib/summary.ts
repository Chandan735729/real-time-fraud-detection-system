import { effectiveDecision, truthOf } from "@/lib/engine/stats";
import type { TxnRecord } from "@/lib/types";

/** Compact row used by the console tables / live feed. */
export function summarize(r: TxnRecord) {
  const top = r.result.reasons.find((x) => x.direction === "increases_risk");
  return {
    id: r.id,
    createdAt: r.createdAt,
    ts: r.txn.ts,
    amount: r.txn.amount,
    currency: r.txn.currency,
    amountUsd: r.txn.amountUsd,
    cardId: r.txn.cardId,
    category: r.txn.merchantCategory ?? null,
    city: r.txn.geo?.city ?? null,
    country: r.txn.geo?.country ?? null,
    channel: r.txn.channel ?? null,
    source: r.txn.source,
    scenario: r.txn.sim?.scenario ?? null,
    truth: truthOf(r) ?? null,
    decision: r.result.decision,
    effective: effectiveDecision(r),
    riskScore: r.result.riskScore,
    modelProbability: r.result.modelProbability,
    topReason: top?.text ?? null,
    rules: r.result.rules.map((x) => x.id),
    latencyMs: r.result.latencyMs,
    caseStatus: r.caseStatus ?? null,
    label: r.label?.value ?? null,
  };
}
export type TxnSummary = ReturnType<typeof summarize>;
