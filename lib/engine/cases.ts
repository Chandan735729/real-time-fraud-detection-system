import type { Store } from "@/lib/store/types";
import type { TxnRecord } from "@/lib/types";

export type Resolution = "confirm_fraud" | "mark_legit" | "note";

/** Analyst feedback / chargeback label. This is the feedback loop that feeds retraining (see /api/console/export). */
export async function resolveCase(store: Store, id: string, action: Resolution, by: string, note?: string): Promise<TxnRecord | null> {
  const rec = await store.getRecord(id);
  if (!rec) return null;
  const at = Date.now();
  const wasFraud = rec.label?.value === "fraud";
  if (note) rec.notes = [...(rec.notes ?? []), { by, at, text: note.slice(0, 500) }];
  if (action === "confirm_fraud") {
    rec.label = { value: "fraud", by, at, note };
    if (rec.result.decision === "REVIEW") {
      rec.finalDecision = "DECLINE";
      rec.caseStatus = "resolved";
    }
  } else if (action === "mark_legit") {
    rec.label = { value: "legit", by, at, note };
    if (rec.result.decision === "REVIEW") {
      rec.finalDecision = "APPROVE";
      rec.caseStatus = "resolved";
    }
  }
  await store.saveRecord(rec);

  // Feed the outcome back into the card's profile: later payments on this card see it as the
  // `prior_fraud_labels` model feature (the same signal the model was trained with).
  const isFraud = rec.label?.value === "fraud";
  if (isFraud !== wasFraud) {
    const prof = await store.getProfile(rec.txn.cardId);
    if (prof) {
      prof.fraudLabels = Math.max(0, (prof.fraudLabels ?? 0) + (isFraud ? 1 : -1));
      await store.putProfile(rec.txn.cardId, prof);
    }
  }
  return rec;
}
